"""Train a portable next-clean-lap Gradient Boosting model and produce real-data dashboard."""
import json, pathlib, math, statistics, datetime as dt
from collections import defaultdict
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.linear_model import HuberRegressor
from sklearn.metrics import mean_absolute_error,mean_squared_error
import sklearn
BASE=pathlib.Path(__file__).resolve().parent
RAW=BASE/'raw'; OUT=BASE.parent/'docs'; OUT.mkdir(exist_ok=True)
COMPOUNDS=['SOFT','MEDIUM','HARD','INTERMEDIATE','WET']
FEATURES=['last_lap_delta','pace_trend','recent_pace_range','tire_age_next','race_progress','soft','medium','hard','intermediate','wet']
def read(k,ep):
 p=RAW/f'{k}_{ep}.json'
 return json.loads(p.read_text()) if p.exists() else []
def ts(x):
 if not x:return None
 return dt.datetime.fromisoformat(x.replace('Z','+00:00')).timestamp()
def clean_race(k):
 ls=read(k,'laps'); st=read(k,'stints')
 if not ls or not st:return None
 spans=defaultdict(list)
 for s in st:spans[s['driver_number']].append(s)
 by=defaultdict(list)
 for l in ls:by[l['driver_number']].append(l)
 race_max=max(l['lap_number'] for l in ls)
 res={}
 for d,records in by.items():
  records.sort(key=lambda r:r['lap_number'])
  good=[r['lap_duration'] for r in records if r['lap_number']>1 and r.get('lap_duration') and not r.get('is_pit_out_lap')]
  if not good:continue
  med=statistics.median(good) # used only as a fallback for drivers without eligible past laps
  history=[]
  result=[]
  for l in records:
   n=l['lap_number']; s=next((s for s in spans[d] if s['lap_start']<=n<=(s['lap_end'] or race_max)),None)
   c=s['compound'] if s else None
   a=(s.get('tyre_age_at_start') or 0)+n-s['lap_start']+1 if s else None
   t=l.get('lap_duration')
   # Retrospective clean-lap screen, excludes laps immediately before recorded stint switch.
   inlap=any(x['lap_start']==n+1 for x in spans[d])
   eligible=bool(t and n>1 and not l.get('is_pit_out_lap') and not inlap and c in COMPOUNDS)
   reference=statistics.median(history[-10:]) if history else t
   clean=bool(eligible and .90*reference<=t<=1.07*reference)
   if eligible:history.append(t)
   result.append(dict(n=n,t=t,s=[l.get('duration_sector_1'),l.get('duration_sector_2'),l.get('duration_sector_3')],v=l.get('st_speed'),c=c,a=a,st=s['stint_number'] if s else None,clean=clean,out=bool(l.get('is_pit_out_lap')),start=ts(l.get('date_start'))))
  res[d]=result
 return res,race_max,spans
def features(prior,next_age,progress,c):
 t=[l['t'] for l in prior]; med=statistics.median(t)
 return [t[-1]-med,t[-1]-t[0],max(t)-min(t),next_age,progress]+[int(c==x) for x in COMPOUNDS],med
def examples(res,maxlap):
 for d,rows in res.items():
  for i in range(3,len(rows)):
   target=rows[i]; prior=rows[i-3:i]
   if not (target['clean'] and all(x['clean'] and x['st']==target['st'] for x in prior)):continue
   if [x['n'] for x in prior]!=list(range(target['n']-3,target['n'])):continue
   x,base=features(prior,target['a'],target['n']/maxlap,target['c'])
   yield x,target['t']-base,base,d,target['n']
def serialize_tree(est):
 t=est.tree_
 return dict(f=t.feature.tolist(),th=t.threshold.tolist(),l=t.children_left.tolist(),r=t.children_right.tolist(),v=np.round(t.value[:,0,0],9).tolist())
def best_telemetry(k,d,rows):
 results=[]
 for fp in sorted(RAW.glob(f'{k}_{d}_*_car_data.json')):
  n=int(fp.stem.split('_')[2]); lp=next((x for x in rows if x['n']==n),None)
  if not lp:continue
  raw=json.loads(fp.read_text()); lf=RAW/f'{k}_{d}_{n}_location.json'
  loc=json.loads(lf.read_text()) if lf.exists() else []
  if not raw:continue
  start=lp['start'] or ts(raw[0]['date'])
  car=[[round(ts(x['date'])-start,3),x.get('speed'),x.get('throttle'),x.get('brake'),x.get('n_gear'),x.get('rpm'),x.get('drs')] for x in raw if x.get('speed') is not None]
  car.sort()
  xy=[[round(ts(x['date'])-start,3),x['x'],x['y']] for x in loc if x.get('x') is not None and x.get('y') is not None];xy.sort()
  results.append(dict(lap=n,car=car,xy=xy))
 return results[0] if results else None
def main():
 sessions=json.loads((BASE/'sessions.json').read_text())[:8]
 races={s['session_key']:clean_race(s['session_key']) for s in sessions}
 races={k:v for k,v in races.items() if v}
 assert len(races)>=4,'Need >=4 races'
 keys=list(races); train=keys[:-2]; test=keys[-2:]
 def matrix(keys):
  return [(*item,k) for k in keys for item in examples(*races[k][:2])]
 tr=matrix(train); te=matrix(test)
 X=np.array([x[0] for x in tr]); y=np.array([x[1] for x in tr]); Xt=np.array([x[0] for x in te]); yt=np.array([x[1] for x in te])
 model=GradientBoostingRegressor(n_estimators=90,max_depth=3,learning_rate=.04,min_samples_leaf=18,loss='huber',random_state=42)
 model.fit(X,y); pred=model.predict(Xt)
 names={s['session_key']:s['country_name'] for s in sessions}
 def scores(a,b):return dict(mae=round(float(mean_absolute_error(a,b)),3),rmse=round(float(np.sqrt(mean_squared_error(a,b))),3),n=len(a))
 metrics=dict(train_rows=len(tr),test_rows=len(te),train_races=[names[k] for k in train],test_races=[names[k] for k in test],model=scores(yt,pred),baseline=scores(yt,np.zeros_like(yt)),per_race=[])
 for k in test:
  ix=[i for i,z in enumerate(te) if z[-1]==k]
  metrics['per_race'].append(dict(race=names[k],model=scores(yt[ix],pred[ix]),baseline=scores(yt[ix],np.zeros(len(ix)))))
 # Separate interpretable robust degradation fit: within-stint centered age/time, per dry compound.
 deg={}; deg_meta={}
 for c in COMPOUNDS[:3]:
  ax=[]; ay=[]
  for k in train:
   for rows in races[k][0].values():
    groups=defaultdict(list)
    for l in rows:
     if l['clean'] and l['c']==c:groups[l['st']].append(l)
    for g in groups.values():
     if len(g)<6:continue
     ages=np.array([l['a'] for l in g]); times=np.array([l['t'] for l in g])
     ax.extend(ages-ages.mean()); ay.extend(times-times.mean())
  if ax:
   reg=HuberRegressor(fit_intercept=False).fit(np.array(ax).reshape(-1,1),ay)
   raw=float(reg.coef_[0]); deg[c]=round(raw,5); deg_meta[c]={'rows':len(ax),'raw_slope':round(raw,5)}
  else:deg[c]=0;deg_meta[c]={'rows':0,'raw_slope':0}
 portable=dict(features=FEATURES,init=float(model.init_.constant_[0,0]),rate=model.learning_rate,trees=[serialize_tree(e[0]) for e in model.estimators_],metrics=metrics,degradation=deg,degradation_meta=deg_meta,version=sklearn.__version__,importances=dict(zip(FEATURES,np.round(model.feature_importances_,4).tolist())))
 # Test exported JSON inference, not merely sklearn prediction.
 def predict_portable(row):
  row=np.asarray(row,dtype=np.float32)
  v=portable['init']
  for t in portable['trees']:
   i=0
   while t['l'][i]!=-1:
    i=t['l'][i] if row[t['f'][i]]<=t['th'][i] else t['r'][i]
   v+=portable['rate']*t['v'][i]
  return v
 error=max(abs(predict_portable(row)-p) for row,p in zip(Xt,pred))
 assert error<1e-5,error
 portable['export_max_abs_error']=error
 (OUT/'model.json').write_text(json.dumps(portable,separators=(',',':')))
 dashboard=[]
 for s in sessions:
  k=s['session_key']
  if k not in races:continue
  res,maxlap,spans=races[k]
  drivers=read(k,'drivers')
  if not drivers: continue
  pit=read(k,'pit')
  pos=read(k,'position')
  bypos=defaultdict(list)
  for p in pos:bypos[p['driver_number']].append((ts(p['date']),p['position']))
  for v in bypos.values():v.sort()
  # Rank at the first valid lap completion across the race: actual position event feed as of that timestamp.
  clocks={}
  for n in range(1,maxlap+1):
   ends=[l['start']+l['t'] for rows in res.values() for l in rows if l['n']==n and l['start'] and l['t']]
   if ends:clocks[n]=min(ends)
  for d in drivers:
   num=d['driver_number']; rows=res.get(num)
   if not rows:continue
   for l in rows:
    t=clocks.get(l['n']); valid=[v for at,v in bypos[num] if t and at<=t]
    l['p']=valid[-1] if valid else None
    l.pop('start',None) if False else None
  dr=[]
  for d in drivers:
   num=d['driver_number']; rows=res.get(num)
   if not rows:continue
   tel=best_telemetry(k,num,rows)
   st=[dict(start=x['lap_start'],end=x['lap_end'] or maxlap,c=x['compound'],age=x.get('tyre_age_at_start')) for x in spans[num]]
   for l in rows:l.pop('start',None)
   dr.append(dict(number=num,code=d['name_acronym'],name=d['full_name'],team=d['team_name'],color='#'+(d.get('team_colour') or '8D99AE'),laps=rows,stints=st,pits=[dict(lap=p['lap_number'],duration=p.get('pit_duration'),stop=p.get('stop_duration')) for p in pit if p['driver_number']==num],telemetry=tel))
  ranks={str(n):{str(d['number']):next((l['p'] for l in d['laps'] if l['n']==n),None) for d in dr} for n in range(1,maxlap+1)}
  dashboard.append(dict(key=k,name=s['country_name'],circuit=s['circuit_short_name'],date=s['date_start'][:10],maxlap=maxlap,split='Training race' if k in train else 'Holdout test race',drivers=dr,ranks=ranks,has_positions=bool(pos)))
 assert dashboard,'No showcase races with drivers'
 (OUT/'data.json').write_text(json.dumps(dashboard,separators=(',',':')))
 # Minimal Qlik data model exchange (all races, cleaned factual lap grain).
 records=[]
 for k,(res,maxlap,spans) in races.items():
  for d,rows in res.items():
   for l in rows:records.append(dict(SessionKey=k,DriverNumber=d,LapNumber=l['n'],LapSeconds=l['t'],Sector1Seconds=l['s'][0],Sector2Seconds=l['s'][1],Sector3Seconds=l['s'][2],SpeedTrapKmh=l['v'],Compound=l['c'],TyreAge=l['a'],StintNumber=l['st'],CleanFlag=int(l['clean']),RaceMaxLap=maxlap,MLSplit='TRAIN' if k in train else 'TEST'))
 q=BASE.parent/'qlik';q.mkdir(exist_ok=True)
 pd.DataFrame(records).to_csv(q/'race_laps.csv',index=False)
 pd.DataFrame([dict(SessionKey=s['session_key'],Race=s['country_name'],Circuit=s['circuit_short_name'],RaceDate=s['date_start'][:10]) for s in sessions if s['session_key'] in races]).to_csv(q/'races.csv',index=False)
 pd.DataFrame([dict(SessionKey=z[-1],DriverNumber=z[3],LapNumber=z[4],ActualSeconds=round(z[2]+z[1],6),PredictionSeconds=round(z[2]+p,6),BaselineSeconds=round(z[2],6),AbsoluteErrorSeconds=round(abs(p-z[1]),6),BaselineAbsErrorSeconds=round(abs(z[1]),6)) for z,p in zip(te,pred)]).to_csv(q/'holdout_predictions.csv',index=False)
 (BASE/'metrics.json').write_text(json.dumps(metrics,indent=2))
 print(json.dumps(metrics,indent=2));print('degradation',deg,'export parity',error,'showcase',[(r['name'],len(r['drivers']),sum(bool(d['telemetry']) for d in r['drivers'])) for r in dashboard])
if __name__=='__main__':main()
