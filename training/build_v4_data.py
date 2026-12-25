"""Pack compact static replay/telemetry assets and season careers, preserving observed timestamps."""
import json,gzip,csv,datetime as dt,re,math,statistics,sys
from pathlib import Path
from collections import defaultdict
BASE=Path(__file__).resolve().parent;RAW=BASE/'raw';CACHE=RAW/'v4'
OUT=Path(sys.argv[1]) if len(sys.argv)>1 else BASE.parent/'docs';OUT.mkdir(parents=True,exist_ok=True)
SESS=json.loads((BASE/'sessions.json').read_text())
def ts(s):return dt.datetime.fromisoformat(s.replace('Z','+00:00')).timestamp()
def read(k,e):return json.loads((RAW/f'{k}_{e}.json').read_text())
def compact(p,data):
 p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(data,separators=(',',':'),ensure_ascii=False))
def group(k,e):
 result=defaultdict(list)
 for p in sorted(CACHE.glob(f'{k}_{e}_*.json.gz'),key=lambda p:int(p.stem.split('_')[-1].split('.')[0])):
  with gzip.open(p,'rt') as f:a=json.load(f)
  for d,rows in a.items():result[d].extend(rows)
 for d,v in result.items():
  by={r[0]//2000:r for r in sorted(v,key=lambda r:r[0],reverse=True)}
  result[d]=sorted(by.values(),key=lambda r:r[0])
 return result
def last_before(a,t):
 return next((x for x in reversed(a) if x[0]<=t),None)
def career():
 ids={'VER':'max-verstappen','SAR':'logan-sargeant','RIC':'daniel-ricciardo','NOR':'lando-norris','GAS':'pierre-gasly','PER':'sergio-perez','ALO':'fernando-alonso','LEC':'charles-leclerc','STR':'lance-stroll','MAG':'kevin-magnussen','TSU':'yuki-tsunoda','ALB':'alexander-albon','ZHO':'guanyu-zhou','HUL':'nico-hulkenberg','OCO':'esteban-ocon','HAM':'lewis-hamilton','SAI':'carlos-sainz-jr','RUS':'george-russell','BOT':'valtteri-bottas','PIA':'oscar-piastri'}
 fields={'entries':'totalRaceEntries','starts':'totalRaceStarts','wins':'totalRaceWins','podiums':'totalPodiums','poles':'totalPolePositions','points':'totalPoints','fastest':'totalFastestLaps'}
 source=RAW/'f1db-seasons-drivers.csv'
 if not source.exists():
  import urllib.request,io,zipfile
  url='https://github.com/f1db/f1db/releases/download/v2026.23.0/f1db-csv.zip'
  with urllib.request.urlopen(url,timeout=90) as f:z=zipfile.ZipFile(io.BytesIO(f.read()))
  source.write_bytes(z.read('f1db-seasons-drivers.csv'))
 rows=list(csv.DictReader(source.open()))
 out={}
 for code,id in ids.items():
  selected=[x for x in rows if x['driverId']==id and int(x['year'])<=2024]
  assert selected,code
  seasons={r['year']:{key:float(r[field] or 0) for key,field in fields.items()} for r in selected}
  out[code]={'total':{key:round(sum(v[key] for v in seasons.values()),2) for key in fields},'seasons':seasons}
 compact(OUT/'career.json',{'source':'F1DB v2026.23.0, seasons through 2024; CC BY 4.0','url':'https://github.com/f1db/f1db','license':'https://creativecommons.org/licenses/by/4.0/','drivers':out})
def main():
 data=json.loads((OUT/'data.json').read_text());coverage=[]
 for r in data:
  k=r['key'];s=next(x for x in SESS if x['session_key']==k);start=ts(s['date_start'])
  bycar=group(k,'car_data');byxy=group(k,'location');laps=read(k,'laps');pos=read(k,'position');pit=read(k,'pit')
  ints=read(k,'intervals') if (RAW/f'{k}_intervals.json').exists() else []
  end=max(ts(l['date_start'])+l['lap_duration'] for l in laps if l.get('date_start') and l.get('lap_duration'))
  duration=round((end-start)*1000);clock_candidates=defaultdict(list);entries={}
  for d in r['drivers']:
   num=d['number'];key=str(num);car=bycar[key];xy=byxy[key];assert len(car)>10 and len(xy)>10,(k,key)
   own=sorted([l for l in laps if l['driver_number']==num],key=lambda l:l['lap_number'])
   # Lap windows only if genuinely timed and duration exists; very long red-flag windows excluded from telemetry.
   windows=[];ends=[]
   for l in own:
    if not l.get('date_start') or not l.get('lap_duration'):continue
    a=round((ts(l['date_start'])-start)*1000);b=round(a+l['lap_duration']*1000)
    ends.append([l['lap_number'],b])
    clock_candidates[l['lap_number']].append(b)
    if 35<=l['lap_duration']<=240 and a>=0 and b<=duration+6000 and any(a<=row[0]<=b for row in car) and any(a<=row[0]<=b for row in xy):windows.append([l['lap_number'],a,b])
   # Position feed state before scheduled start and actual subsequent position events.
   events=sorted([[round((ts(p['date'])-start)*1000),p['position']] for p in pos if p['driver_number']==num and p.get('position') is not None])
   before=last_before(events,0);events=([[0,before[1]]] if before else [])+[x for x in events if x[0]>0 and x[0]<=duration+5000]
   gap={};last=None
   for p in ints:
    if p['driver_number']!=num:continue
    t=round((ts(p['date'])-start)*1000)
    if t<0 or t>duration+5000:continue
    gap[t//5000]=[t,p.get('gap_to_leader'),p.get('interval')]
   pe=sorted([[round((ts(p['date'])-start)*1000),p['lap_number'],p.get('pit_duration'),p.get('stop_duration')] for p in pit if p['driver_number']==num and p.get('date')])
   active=max((x[0] for x in car if x[1] is not None and x[1]>=20),default=duration)
   # Keep original samples but exclude post-session observations.
   xy=[a for a in xy if 0<=a[0]<=duration+5000];car=[a for a in car if 0<=a[0]<=duration+5000]
   entries[key]={'xy':xy,'rank':events,'gaps':sorted(gap.values()),'lapEnds':ends,'pit':pe,'lastMoving':active}
   compact(OUT/'captures'/str(k)/(key+'.json'),{'car':car,'xy':xy,'laps':windows,'step_ms':2000})
   d['captureLaps']=[x[0] for x in windows];d['captureSamples']={'car':len(car),'gps':len(xy)}
   coverage.append((k,d['code'],len(car),len(xy),len(windows)))
  # Enforce monotonic lap completion without inventing a timestamp: red-flag
  # records can contain a later numbered lap timestamp before lap 1.
  clocks={};previous=-1
  for n,ends in sorted(clock_candidates.items()):
   eligible=[t for t in ends if t>previous]
   if eligible:clocks[n]=previous=min(eligible)
  # Source position at the same global timestamp, including lapped/retired
  # drivers' last reported feed positions, not just pilots with a same-numbered lap.
  r['ranks']={str(n):{str(d['number']):(last_before(entries[str(d['number'])]['rank'],clocks[n]) or [None,None])[1] if n in clocks else None for d in r['drivers']} for n in range(1,r['maxlap']+1)}
  for d in r['drivers']:
   for l in d['laps']:l['p']=r['ranks'][str(l['n'])][str(d['number'])]
  compact(OUT/'replay'/f'{k}.json',{'startUTC':s['date_start'],'duration':duration,'clocks':[[n,t] for n,t in clocks.items()],'drivers':entries,'step_ms':2000})
  r['split']='Training race'
  r['replayCoverage']={'drivers':len(entries),'samples':sum(len(d['xy']) for d in entries.values()),'minutes':round(duration/60000,1),'gapDrivers':sum(bool(d['gaps']) for d in entries.values())}
 compact(OUT/'data.json',data);career()
 print('coverage',len(coverage),'car',sum(x[2] for x in coverage),'gps',sum(x[3] for x in coverage),'lap windows',sum(x[4] for x in coverage))
 print([(r['name'],r['replayCoverage']) for r in data])
if __name__=='__main__':main()
