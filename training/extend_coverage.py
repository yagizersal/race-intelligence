"""Cache real OpenF1 telemetry/location windows and add captures to existing dashboard.
No synthetic samples; full timed laps preferred, early session excerpt for retirees."""
import json, datetime as dt, pathlib, urllib.request, urllib.parse, sys, time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
BASE=pathlib.Path(__file__).resolve().parent; RAW=BASE/'raw'; RAW.mkdir(exist_ok=True)
OUT=pathlib.Path(sys.argv[1]) if len(sys.argv)>1 else BASE.parent/'docs'/'data.json'
def ts(v):return dt.datetime.fromisoformat(v.replace('Z','+00:00')).timestamp()
def iso(t):return dt.datetime.fromtimestamp(t,dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S')
def get(k,ep,start,end,tag):
 p=RAW/f'{k}_window_{tag}_{ep}.json'
 if p.exists():return json.loads(p.read_text())
 url=f'https://api.openf1.org/v1/{ep}?session_key={k}&date%3E={iso(start)}&date%3C={iso(end)}'
 for i in range(3):
  try:
   req=urllib.request.Request(url,headers={'User-Agent':'RaceIntelligence-educational/1.0'})
   with urllib.request.urlopen(req,timeout=100) as f: rows=json.load(f)
   if not isinstance(rows,list):raise ValueError(str(rows)[:200])
   p.write_text(json.dumps(rows,separators=(',',':')))
   print(k,tag,ep,len(rows),flush=True);return rows
  except Exception as e:print(k,ep,'retry',e,flush=True);time.sleep(5*(i+1))
 return []
def grouped(rows):
 g=defaultdict(list)
 for r in rows:g[r['driver_number']].append((ts(r['date']),r))
 for d in g:g[d].sort(key=lambda x:x[0])
 return g
def capture(cars,loc,start,end,n,kind):
 car=[[round(t-start,3),r['speed'],r.get('throttle'),r.get('brake'),r.get('n_gear'),r.get('rpm'),r.get('drs')] for t,r in cars if start<=t<=end and r.get('speed') is not None]
 xy=[[round(t-start,3),r['x'],r['y']] for t,r in loc if start<=t<=end and r.get('x') is not None and r.get('y') is not None]
 if len(car)<5 or len(xy)<5:return None
 return dict(lap=n,kind=kind,car=car,xy=xy)
def work(r):
 k=r['key']; raw=json.loads((RAW/f'{k}_laps.json').read_text()); dmap={d['number']:d for d in r['drivers']}
 # Restore starters excluded from model training because they have no eligible clean lap.
 identities=json.loads((RAW/f'{k}_drivers.json').read_text())
 stints=json.loads((RAW/f'{k}_stints.json').read_text())
 pits=json.loads((RAW/f'{k}_pit.json').read_text())
 for identity in identities:
  num=identity['driver_number']
  if num in dmap:continue
  spans=[s for s in stints if s['driver_number']==num]
  laps=[]
  for l in sorted((l for l in raw if l['driver_number']==num),key=lambda l:l['lap_number']):
   n=l['lap_number'];span=next((s for s in spans if s['lap_start']<=n<=(s['lap_end'] or r['maxlap'])),None)
   laps.append(dict(n=n,t=l.get('lap_duration'),s=[l.get('duration_sector_1'),l.get('duration_sector_2'),l.get('duration_sector_3')],v=l.get('st_speed'),c=span['compound'] if span else None,a=(span.get('tyre_age_at_start') or 0)+n-span['lap_start']+1 if span else None,st=span['stint_number'] if span else None,clean=False,out=bool(l.get('is_pit_out_lap')),p=None))
  entry=dict(number=num,code=identity['name_acronym'],name=identity['full_name'],team=identity['team_name'],color='#'+(identity.get('team_colour') or '8D99AE'),laps=laps,stints=[dict(start=x['lap_start'],end=x['lap_end'] or max([l['n'] for l in laps],default=1),c=x['compound'],age=x.get('tyre_age_at_start')) for x in spans],pits=[dict(lap=p['lap_number'],duration=p.get('pit_duration'),stop=p.get('stop_duration')) for p in pits if p['driver_number']==num],telemetry=None)
  r['drivers'].append(entry);dmap[num]=entry

 pool=defaultdict(list)
 for a in raw:
  n=a['lap_number'];d=a['driver_number']; dur=a.get('lap_duration'); date=a.get('date_start')
  if d not in dmap or not date or not dur or not 55<=dur<=155 or n<3 or a.get('is_pit_out_lap'):continue
  t=ts(date);lp=next((l for l in dmap[d]['laps'] if l['n']==n),None)
  if lp and lp.get('clean'):pool[d].append((t,t+dur,n,dur))
 # Maximize full clean lap coverage, then prefer earlier windows (short-lived drivers).
 size=230; candidates=sorted(set(int(a[0])-1 for ls in pool.values() for a in ls))
 def eligible(s):return {d:[a for a in ls if s<=a[0] and a[1]<=s+size] for d,ls in pool.items()}
 def score(s):
  e=eligible(s);return sum(bool(ls) for ls in e.values())
 start=max(candidates,key=score); e=eligible(start); print(k,'window',iso(start),score(start),flush=True)
 car=grouped(get(k,'car_data',start,start+size,'main')); time.sleep(1.5);loc=grouped(get(k,'location',start,start+size,'main'))
 for d in r['drivers']:
  if d.get('telemetry',None):d['telemetry'].setdefault('kind','fastest');continue
  n=d['number']
  for a,b,l,_ in sorted(e.get(n,[]),key=lambda x:x[3]):
   c=capture(car[n],loc[n],a,b,l,'full')
   if c and c['car'][-1][0]>=.8*(b-a) and c['xy'][-1][0]>=.8*(b-a):d['telemetry']=c;break
 missing=[d for d in r['drivers'] if not d.get('telemetry')]
 if missing:
  # Start-of-session excerpt, not labeled as a completed lap.
  sessions=json.loads((BASE/'sessions.json').read_text());start=ts(next(s['date_start'] for s in sessions if s['session_key']==k))
  time.sleep(1.5);car=grouped(get(k,'car_data',start,start+330,'opening'));time.sleep(1.5);loc=grouped(get(k,'location',start,start+330,'opening'))
  for d in missing:
   n=d['number']; moving=[t for t,row in car[n] if (row.get('speed') or 0)>90]
   if not moving:continue
   # Earliest moving sample to last available movement, up to 90s.
   a=max(start,moving[0]-3);b=min(start+330,a+90)
   c=capture(car[n],loc[n],a,b,None,'partial')
   if c:d['telemetry']=c
 print(k,'COVERAGE',[(d['code'],(d.get('telemetry') or {}).get('kind'),len((d.get('telemetry') or {}).get('car',[])),len((d.get('telemetry') or {}).get('xy',[]))) for d in r['drivers']],flush=True)
 return r
def main():
 data=json.loads(OUT.read_text())
 with ThreadPoolExecutor(max_workers=2) as pool:res=list(pool.map(work,data))
 OUT.write_text(json.dumps(res,separators=(',',':'),ensure_ascii=False))
 print('UPDATED',OUT,flush=True)
if __name__=='__main__':main()
