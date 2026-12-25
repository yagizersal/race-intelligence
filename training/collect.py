"""Fetch historical educational data from OpenF1; cache raw responses, pace requests."""
import json, time, urllib.request, pathlib, sys
BASE=pathlib.Path(__file__).resolve().parent
RAW=BASE/'raw'; RAW.mkdir(exist_ok=True)
API='https://api.openf1.org/v1'
def get(endpoint, query, name):
    path=RAW/(name+'.json')
    if path.exists(): return json.loads(path.read_text())
    url=f'{API}/{endpoint}?{query}'
    for a in range(4):
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'RaceIntelligence-educational/1.0'})
            with urllib.request.urlopen(req,timeout=75) as response: data=json.load(response)
            if not isinstance(data,list): raise ValueError(str(data)[:200])
            path.write_text(json.dumps(data,separators=(',',':')))
            print(name,len(data),flush=True); time.sleep(2.2); return data
        except Exception as ex:
            print('retry',name,repr(ex),flush=True); time.sleep(8*(a+1))
    raise RuntimeError(url)
def main():
    sessions=json.loads((BASE/'sessions.json').read_text())
    selected=sessions[:8]
    for s in selected:
        k=s['session_key']
        for ep in ('laps','stints'):
            get(ep,f'session_key={k}',f'{k}_{ep}')
    # Three showcase races, with factual driver identity and actual pit stops.
    for s in [selected[0], selected[3], selected[7]]:
        k=s['session_key']
        for ep in ('drivers','pit','position'):
            get(ep,f'session_key={k}',f'{k}_{ep}')
        laps=json.loads((RAW/f'{k}_laps.json').read_text())
        drivers=json.loads((RAW/f'{k}_drivers.json').read_text())
        for d in drivers:
            if d['driver_number'] not in [1,4,16,44]: continue
            num=d['driver_number']
            candidates=[l for l in laps if l['driver_number']==num and l.get('lap_duration') and l.get('date_start') and l['lap_number']>5 and not l.get('is_pit_out_lap')]
            if not candidates: continue
            lap=min(candidates,key=lambda x:x['lap_duration'])
            from datetime import datetime,timedelta
            from urllib.parse import quote
            start=datetime.fromisoformat(lap['date_start'].replace('Z','+00:00'))
            end=start+timedelta(seconds=lap['lap_duration'])
            q=f'session_key={k}&driver_number={num}&date%3E={quote(start.isoformat())}&date%3C={quote(end.isoformat())}'
            for ep in ('car_data','location'):
                get(ep,q,f'{k}_{num}_{lap["lap_number"]}_{ep}')
if __name__=='__main__': main()
