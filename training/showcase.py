from collect import get,RAW,BASE
from datetime import datetime,timedelta
from urllib.parse import quote
import json,time
def main():
 for k in [9472,9515]:
  # Wait for training collector to cache the selected race's lap data.
  f=RAW/f'{k}_laps.json'
  while not f.exists(): time.sleep(5)
  laps=json.loads(f.read_text())
  for ep in ('drivers','pit','position'):
   get(ep,f'session_key={k}',f'{k}_{ep}')
  for num in [1,16,4,44]:
   a=[l for l in laps if l['driver_number']==num and l.get('lap_duration') and l.get('date_start') and l['lap_number']>5 and not l.get('is_pit_out_lap')]
   if not a:continue
   lap=min(a,key=lambda x:x['lap_duration'])
   start=datetime.fromisoformat(lap['date_start'].replace('Z','+00:00'))
   end=start+timedelta(seconds=lap['lap_duration'])
   q=f'session_key={k}&driver_number={num}&date%3E={quote(start.isoformat())}&date%3C={quote(end.isoformat())}'
   for ep in ('car_data','location'):
    get(ep,q,f'{k}_{num}_{lap["lap_number"]}_{ep}')
if __name__=='__main__':main()
