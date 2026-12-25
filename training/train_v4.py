"""Race-grouped train/validation/calibration/holdout benchmark. Export winner with
browser inference parity, calibrated empirical intervals, and factual held-out errors."""
import json, pathlib, statistics, math, csv, sys
from collections import defaultdict
import numpy as np
import sklearn
from sklearn.ensemble import GradientBoostingRegressor,RandomForestRegressor
from sklearn.linear_model import HuberRegressor
from sklearn.metrics import mean_absolute_error,mean_squared_error
from xgboost import XGBRegressor
import xgboost
from train import clean_race,examples,serialize_tree,FEATURES,COMPOUNDS
BASE=pathlib.Path(__file__).resolve().parent
OUT=pathlib.Path(sys.argv[1]) if len(sys.argv)>1 else BASE.parent/'docs';OUT.mkdir(parents=True,exist_ok=True)
S=json.loads((BASE/'sessions.json').read_text());keys=[s['session_key'] for s in S]
R={k:clean_race(k) for k in keys}
assert all(R.values()),'missing season archive'
train=keys[:14];valid=keys[14:17];calib=keys[17:19];test=keys[19:]
def name(k):return next(s['circuit_short_name'] for s in S if s['session_key']==k)
def matrix(ks):return [(*row,k) for k in ks for row in examples(*R[k][:2])]
def xy(rows):return np.asarray([r[0] for r in rows],np.float32),np.asarray([r[1] for r in rows],float)
tr,va,ca,te=map(matrix,[train,valid,calib,test]);X,y=xy(tr);V,yv=xy(va);C,yc=xy(ca);T,yt=xy(te)
models={
'Gradient Boosting':GradientBoostingRegressor(n_estimators=110,max_depth=3,learning_rate=.045,min_samples_leaf=18,loss='huber',random_state=42),
'Random Forest':RandomForestRegressor(n_estimators=64,max_depth=8,min_samples_leaf=18,n_jobs=4,random_state=42),
'XGBoost':XGBRegressor(n_estimators=120,max_depth=3,learning_rate=.045,subsample=.85,colsample_bytree=.9,min_child_weight=12,reg_lambda=3,base_score=0,objective='reg:squarederror',n_jobs=4,random_state=42)}
def score(actual,p):return {'mae':round(float(mean_absolute_error(actual,p)),4),'rmse':round(float(np.sqrt(mean_squared_error(actual,p))),4),'n':len(actual)}
benchmark=[]
for label,m in models.items():
 m.fit(X,y);v=m.predict(V);p=m.predict(T);benchmark.append({'name':label,'validation':score(yv,v),'holdout':score(yt,p)});print(label,benchmark[-1],flush=True)
benchmark.append({'name':'Median baseline','validation':score(yv,np.zeros_like(yv)),'holdout':score(yt,np.zeros_like(yt))})
winner=min(benchmark[:3],key=lambda x:x['validation']['mae'])['name'];m=models[winner];pred=m.predict(T);cp=m.predict(C)
# Split conformal style absolute residual rank, calibrated on two independent races.
errors=np.sort(abs(yc-cp));q=float(errors[min(len(errors)-1,math.ceil(.90*(len(errors)+1))-1)])
coverage=float(np.mean(np.abs(yt-pred)<=q))
def xgb_tree(tree):
 arr={'f':[],'th':[],'l':[],'r':[],'v':[]}
 def visit(n):
  ix=len(arr['f']);arr['f'].append(-2);arr['th'].append(0);arr['l'].append(-1);arr['r'].append(-1);arr['v'].append(0)
  if 'leaf' in n:arr['v'][ix]=n['leaf'];return ix
  arr['f'][ix]=int(n['split'].lstrip('f'));arr['th'][ix]=float(np.float32(n['split_condition']))
  child={x['nodeid']:x for x in n['children']};arr['l'][ix]=visit(child[n['yes']]);arr['r'][ix]=visit(child[n['no']]);return ix
 visit(tree);return arr
if winner=='Gradient Boosting':
 trees=[serialize_tree(t[0]) for t in m.estimators_];init=float(m.init_.constant_[0,0]);rate=m.learning_rate;strict=False
elif winner=='Random Forest':
 trees=[serialize_tree(t) for t in m.estimators_];init=0;rate=1/len(trees);strict=False
else:
 trees=[xgb_tree(json.loads(t)) for t in m.get_booster().get_dump(dump_format='json')];init=0;rate=1;strict=True
def infer(row):
 z=init
 for t in trees:
  i=0
  while t['l'][i]!=-1:
   a=float(row[t["f"][i]]);threshold=t['th'][i];i=t['l'][i] if (a<threshold if strict else a<=threshold) else t['r'][i]
  z+=rate*t['v'][i]
 return z
error=max(abs(infer(row)-p) for row,p in zip(T,pred));assert error<3e-5,error
# Net age slopes learned from within-stint, driver-specific centered clean observations.
deg={};degmeta={}
for c in COMPOUNDS[:3]:
 ax=[];ay=[]
 for k in train:
  for rows in R[k][0].values():
   g=defaultdict(list)
   for l in rows:
    if l['clean'] and l['c']==c:g[l['st']].append(l)
   for v in g.values():
    if len(v)<6:continue
    age=np.array([l['a'] for l in v]);time=np.array([l['t'] for l in v]);ax.extend(age-age.mean());ay.extend(time-time.mean())
 fit=HuberRegressor(fit_intercept=False).fit(np.array(ax).reshape(-1,1),ay);deg[c]=round(float(fit.coef_[0]),5);degmeta[c]={'rows':len(ax)}
metrics=dict(train_rows=len(tr),validation_rows=len(va),calibration_rows=len(ca),test_rows=len(te),train_races=list(map(name,train)),validation_races=list(map(name,valid)),calibration_races=list(map(name,calib)),test_races=list(map(name,test)),model=score(yt,pred),baseline=score(yt,np.zeros_like(yt)),per_race=[])
for k in test:
 ix=[i for i,z in enumerate(te) if z[-1]==k];metrics['per_race'].append({'race':name(k),'model':score(yt[ix],pred[ix]),'baseline':score(yt[ix],np.zeros(len(ix)))})
represent=[]
for k in test:
 ix=[i for i,z in enumerate(te) if z[-1]==k];groups=defaultdict(list)
 for i in ix:groups[te[i][3]].append(i)
 d,items=max(groups.items(),key=lambda x:len(x[1]))
 represent.append({'race':name(k),'driverNumber':d,'records':[[te[i][4],round(float(te[i][2]+yt[i]),3),round(float(te[i][2]+pred[i]),3),round(float(yt[i]-pred[i]),3)] for i in items]})
model=dict(name=winner,features=FEATURES,init=init,rate=rate,strict=strict,trees=trees,metrics=metrics,benchmark=benchmark,interval={'level':.90,'half_width':round(q,4),'calibration_rows':len(ca),'holdout_coverage':round(coverage,4)},holdout_series=represent,degradation=deg,degradation_meta=degmeta,version=sklearn.__version__,xgboost_version=xgboost.__version__,importances=dict(zip(FEATURES,np.round(m.feature_importances_,5).tolist())),export_max_abs_error=error,split_keys={'train':train,'validation':valid,'calibration':calib,'test':test})
(OUT/'model.json').write_text(json.dumps(model,separators=(',',':')))
(BASE/'metrics_v4.json').write_text(json.dumps({k:v for k,v in model.items() if k not in ['trees','holdout_series']},indent=2))
with (BASE/'holdout_v4.csv').open('w') as f:
 writer=csv.writer(f);writer.writerow(['session_key','driver_number','lap','actual_seconds','predicted_seconds','median_baseline_seconds','abs_error_seconds','interval_low','interval_high'])
 for i,z in enumerate(te):writer.writerow([z[-1],z[3],z[4],round(z[2]+yt[i],4),round(z[2]+pred[i],4),round(z[2],4),round(abs(yt[i]-pred[i]),4),round(z[2]+pred[i]-q,4),round(z[2]+pred[i]+q,4)])
print('WINNER',winner,'metrics',metrics,'interval',model['interval'],'parity',error,flush=True)
