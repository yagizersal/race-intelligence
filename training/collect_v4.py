"""Download historical OpenF1 only; respect 30/min limit. Cache lap/stint JSON and
timestamped one-per-2s observed car/GPS samples; no generated/interpolated samples."""
from pathlib import Path
import json, datetime as dt, urllib.request, urllib.parse, time, threading, csv, io, gzip, sys, random
from concurrent.futures import ThreadPoolExecutor,as_completed
BASE=Path(__file__).resolve().parent;RAW=BASE/'raw';RAW.mkdir(exist_ok=True);CACHE=RAW/'v4';CACHE.mkdir(exist_ok=True)
S=json.loads((BASE/'sessions.json').read_text());SHOW=[9472,9496,9515,9523];lock=threading.Lock();next_request=0
API='https://api.openf1.org/v1/'
def ts(v):return dt.datetime.fromisoformat(v.replace('Z','+00:00')).timestamp()
def stamp(t):return dt.datetime.fromtimestamp(t,dt.timezone.utc).isoformat()
def throttled(url):
 global next_request
 for n in range(4):
  with lock:
   now=time.monotonic();time.sleep(max(0,next_request-now));next_request=time.monotonic()+2.12
  try:
   r=urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'RaceIntelligence-educational/1.0','Accept-Encoding':'gzip'}),timeout=110)
   b=r.read()
   if r.headers.get('Content-Encoding')=='gzip':b=gzip.decompress(b)
   return b
  except Exception as e:
   print('RETRY',url.split('?')[0],str(e),flush=True);time.sleep(10*(n+1))
 raise RuntimeError(url)
def timing(k,ep):
 path=RAW/f'{k}_{ep}.json'
 if path.exists():return
 b=throttled(API+ep+'?session_key='+str(k));data=json.loads(b)
 if not isinstance(data,list) or not data:raise RuntimeError(str(data)[:100])
 path.write_text(json.dumps(data,separators=(',',':')));print('TIMING',k,ep,len(data),flush=True)
def chunk(k,ep,orig,a,b):
 path=CACHE/f'{k}_{ep}_{int(a-orig)}.json.gz'
 if path.exists():return
 q=f'session_key={k}&date%3E={urllib.parse.quote(stamp(a))}&date%3C={urllib.parse.quote(stamp(b))}&csv=true'
 content=throttled(API+ep+'?'+q)
 try:
  if content.startswith(b'['):
   rows=json.loads(content)
  else:
   rows=csv.DictReader(io.StringIO(content.decode('utf-8-sig')))
  fields=['x','y'] if ep=='location' else ['speed','throttle','brake','n_gear','rpm','drs']
  # Preserve the timestamp of each observed point. Select the first valid sample in each two-second bucket.
  out={}; last={}
  for r in rows:
   def number(x):
    if x is None or x=='':return None
    try:return int(float(x))
    except:return None
   d=int(r['driver_number']);t=round((ts(r['date'])-orig)*1000);bucket=t//2000
   if last.get(d)==bucket:continue
   vals=[number(r.get(f)) for f in fields]
   if vals[0] is None or (ep=='location' and vals[1] is None):continue
   out.setdefault(str(d),[]).append([t,*vals]);last[d]=bucket
  if not out:raise ValueError('No samples')
  with gzip.open(path,'wt') as f:json.dump(out,f,separators=(',',':'))
  print('CAPTURE',k,ep,int(a-orig),sum(map(len,out.values())),flush=True)
 except Exception:
  print(content[:200],flush=True);raise
def main():
 jobs=[]
 # Timing fetches are small and allow training to start immediately.
 for s in S:
  for ep in ['laps','stints']:
   if not (RAW/f"{s['session_key']}_{ep}.json").exists():jobs.append((timing,(s['session_key'],ep)))
 # Ensure timing first on a fresh checkout, then download full captures.
 for k in SHOW:
  for ep in ['intervals','position','pit']:
   if not (RAW/f'{k}_{ep}.json').exists():jobs.append((timing,(k,ep)))
 with ThreadPoolExecutor(max_workers=5) as p:
  for f in as_completed([p.submit(fn,*args) for fn,args in jobs]):f.result()
 jobs=[]
 # Race time spans from timed lap records. Include scheduled session start, opening and red flag periods.
 for k in SHOW:
  s=next(s for s in S if s['session_key']==k);orig=ts(s['date_start'])
  laps=json.loads((RAW/f'{k}_laps.json').read_text())
  end=max(ts(l['date_start'])+l['lap_duration'] for l in laps if l.get('date_start') and l.get('lap_duration'))+5
  for i in range(0,int(end-orig)+1,1200):
   for ep in ['location','car_data']:
    jobs.append((chunk,(k,ep,orig,orig+i,min(end,orig+i+1200))))
 errors=[]
 with ThreadPoolExecutor(max_workers=5) as p:
  fs={p.submit(fn,*args):(fn.__name__,args) for fn,args in jobs}
  for f in as_completed(fs):
   try:f.result()
   except Exception as e:errors.append((fs[f],str(e)));print('ERROR',fs[f],str(e),flush=True)
 print('DONE',len(jobs),'errors',errors,flush=True)
 if errors:sys.exit(1)
if __name__=='__main__':main()
