'use strict';
// All extra assets are static and fetched locally only when their race/driver is selected.
let careerData=null,overviewCapture=null,overviewKey='',overviewPending='',captureRequest=0,teleSync=true,manualTeleLap=null;
let replayData=null,replayKey=null,replayTime=0,replayTimer=null,replayLoaded=false,replayRequest=0;
const capCache=new Map(), replayCache=new Map();
const pairColors=['#6fbbff','#ffc16d'];
const formatNumber=x=>Number.isFinite(x)?x.toLocaleString('en-US',{maximumFractionDigits:1}):'—';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const latest=(arr,t)=>{if(!arr?.length||arr[0][0]>t)return null;let lo=0,hi=arr.length-1;while(lo<hi){let m=Math.ceil((lo+hi)/2);if(arr[m][0]<=t)lo=m;else hi=m-1}return arr[lo]};
const near=(arr,t)=>{if(!arr?.length)return null;let lo=0,hi=arr.length-1;while(lo<hi){let m=(lo+hi)>>1;if(arr[m][0]<t)lo=m+1;else hi=m}return arr[lo-1]&&Math.abs(arr[lo-1][0]-t)<Math.abs(arr[lo][0]-t)?arr[lo-1]:arr[lo]};
const localJSON=url=>fetch(url).then(r=>{if(!r.ok)throw Error('Archive load failed '+r.status);return r.json()});
function loadCap(k,n){let key=k+'/'+n;if(!capCache.has(key)){capCache.set(key,localJSON('captures/'+key+'.json?v=4').catch(e=>{capCache.delete(key);throw e}));if(capCache.size>8)capCache.delete(capCache.keys().next().value)}return capCache.get(key)}
function loadReplay(k){if(!replayCache.has(k)){replayCache.set(k,localJSON('replay/'+k+'.json?v=5').catch(e=>{replayCache.delete(k);throw e}));if(replayCache.size>2)replayCache.delete(replayCache.keys().next().value)}return replayCache.get(k)}
function timedCapture(raw,n,d){
 if(d.telemetry?.lap===n&&d.telemetry?.kind!=='partial')return {...d.telemetry,highFrequency:true};
 let w=raw?.laps?.find(x=>x[0]===n);if(!w)return null;
 let [l,a,b]=w,car=raw.car.filter(x=>x[0]>=a&&x[0]<=b).map(x=>[(x[0]-a)/1000,...x.slice(1)]),xy=raw.xy.filter(x=>x[0]>=a&&x[0]<=b).map(x=>[(x[0]-a)/1000,...x.slice(1)]);
 if(car.length<5||xy.length<5)return null;
 return {lap:l,kind:'full',car,xy,highFrequency:false};
}
function nearestLap(d,n){let ls=d.captureLaps||[];return ls.length?ls.reduce((a,b)=>Math.abs(a-n)<=Math.abs(b-n)?a:b):null}
function capturedLabel(t){return t?.kind==='partial'?'opening-session excerpt':t?.lap?'lap '+t.lap:'no capture'}
function captureFrom(raw,d,n){const exact=timedCapture(raw,n,d);if(exact)return exact;for(const m of [...(d.captureLaps||[])].sort((a,b)=>Math.abs(a-n)-Math.abs(b-n)||a-b)){const q=timedCapture(raw,m,d);if(q)return q}return d.telemetry?{...d.telemetry,highFrequency:true}:null}
const originalChoose=chooseRace,originalSelect=selectDriver,originalSetLap=setLap,originalGo=go;
function resetTeleSelection(){teleSync=true;manualTeleLap=null;captureRequest++;teleRenderKey='';teleDisplayed=null}
chooseRace=function(k){stopFullReplay();replayData=null;replayKey=null;replayLoaded=false;replayTime=0;replayRequest++;overviewCapture=null;overviewKey='';overviewPending='';resetTeleSelection();resetDualSelection();originalChoose(k)};
selectDriver=function(num){overviewCapture=null;overviewKey='';overviewPending='';resetTeleSelection();resetDualSelection();originalSelect(num)};
setLap=function(n){stopFullReplay();const next=clamp(Math.round(Number(n)||1),1,race.maxlap);if(replayData&&replayKey===race.key)replayTime=lapTime(replayData,next);originalSetLap(next)};
go=function(t){if(t!=='replay')stopFullReplay();if(tab==='telemetry'&&t!=='telemetry'){captureRequest++;teleRenderKey=''}if(t==='model')stopRace();originalGo(t);q('.controlbar').hidden=tab==='model';q('.hero').hidden=tab==='model'};
const originalPredHTML=predHTML;
predHTML=function(p){let s=originalPredHTML(p);if(!p||!model.interval)return s;const q=model.interval.half_width;return s+'<div class="mini-stat"><span>90% target empirical range</span><strong>'+timefmt(p.pred-q)+' – '+timefmt(p.pred+q)+'</strong></div><div class="small-note">Holdout coverage '+val(model.interval.holdout_coverage*100,1)+'%; calibrated on separate races.</div>'};
function miniMetric(label,value,note=''){return '<div class="v4-stat"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong>'+(note?'<small>'+esc(note)+'</small>':'')+'</div>'}
const originalOverview=renderOverview;
renderOverview=function(){
 let key=race.key+'/'+driver.number+'/'+lap;
 if(key!==overviewKey){overviewCapture=null;overviewPending='';overviewKey=key;stopCar()}
 originalOverview();renderForecastEval();
 if(overviewCapture)return;
 const k=race.key,n=driver.number,sel=lap,d=driver;
 if(overviewPending===key){$('carCaption').textContent='Loading requested lap '+sel+' · original archive '+capturedLabel(d.telemetry)+' shown temporarily.';return}
 overviewPending=key;
 $('carCaption').textContent='Loading selected-lap archive; showing '+capturedLabel(d.telemetry)+' until ready.';
 loadCap(k,n).then(raw=>{
  if(overviewPending===key)overviewPending='';if(overviewKey!==key||race.key!==k||driver.number!==n||lap!==sel)return;
  const picked=captureFrom(raw,d,sel);if(!picked)return;
  overviewCapture=picked;carIndex=picked.car.reduce((b,x,i)=>x[1]>picked.car[b][1]?i:b,0);stopCar();if(tab==='overview')renderCarSample();
 }).catch(e=>{if(overviewPending===key)overviewPending='';if(tab==='overview'&&overviewKey===key&&race.key===k&&driver.number===n&&lap===sel)$('carCaption').textContent='Additional archive unavailable; displaying original measured '+capturedLabel(d.telemetry)+'.';console.error(e)});
};
function renderForecastEval(){
 let records=[];
 for(let n=4;n<=lap;n++){const p=prediction(driver,n-1),actual=current(driver,n),prev=current(driver,n-1);if(p&&actual?.clean&&actual.st===prev?.st&&Number.isFinite(actual.t))records.push([n,actual.t,p.pred,actual.t-p.pred])}
 let p=prediction(),actual=current(driver,lap+1),prev=current(driver),paired=Boolean(p&&actual?.clean&&actual.st===prev?.st&&Number.isFinite(actual.t)),q=model.interval?.half_width;
 let e=records.map(x=>Math.abs(x[3]));$('forecastEvalKpis').innerHTML=miniMetric('Eligible observed comparisons',records.length,'Through lap '+lap)+miniMetric('Archive MAE',e.length?val(avg(e),3)+' s':'—','In-sample, not holdout')+miniMetric('Next observed clean lap',paired?timefmt(actual.t):'—',paired?'Historical outcome; not used as input':'No comparable next lap');
 $('forecastUncertainty').innerHTML=miniMetric('Predicted range',p&&q?timefmt(p.pred-q)+' – '+timefmt(p.pred+q):'—')+miniMetric('Calibration half-width',Number.isFinite(q)?'±'+val(q,3)+' s':'—')+miniMetric('Next observed error',paired?signed(actual.t-p.pred,3)+' s':'—','Actual minus prediction');
 $('coverageChip').textContent='OBSERVED '+val(model.interval?.holdout_coverage*100,1)+'% COVERAGE';
 drawLine($('forecastActualChart'),[{color:'#ff535a',values:records.map(x=>[x[0],x[2]])},{color:'#9ce0bd',values:records.map(x=>[x[0],x[1]])}],{height:250,xMin:1,xMax:Math.max(2,lap),unit:'s',empty:'No eligible completed lap pairs yet'});
 const bounds=records.length&&Number.isFinite(q)?[{color:'#637181',values:[[records[0][0],q],[lap,q]]},{color:'#637181',values:[[records[0][0],-q],[lap,-q]]}]:[];
 drawLine($('forecastErrorChart'),[{color:'#ffbc68',values:records.map(x=>[x[0],x[3]])},...bounds],{height:250,xMin:1,xMax:Math.max(2,lap),unit:'s',includeZero:true,empty:'No eligible error observations yet'});
}
// Historical career summaries and race-relative radar.
const originalComparison=renderComparison;
renderComparison=function(){originalComparison();renderCareer();renderPaceProfile()};
function renderCareer(){
 const a=careerData?.drivers?.[driver.code],b=careerData?.drivers?.[compare.code];
 if(!a||!b){$('careerComparison').innerHTML='<div class="unavailable">Career archive unavailable.</div>';drawLine($('careerChart'),[],{height:285});return}
 const metrics=[['GP starts','starts'],['Wins','wins'],['Podiums','podiums'],['Pole positions','poles'],['Championship points','points'],['Fastest laps','fastest']];
 $('careerComparison').innerHTML='<div class="duel-row career-head"><strong style="color:'+pairColors[0]+'">'+esc(driver.code)+'</strong><span>THROUGH 2024</span><strong style="color:'+pairColors[1]+'">'+esc(compare.code)+'</strong></div>'+metrics.map(([label,key])=>'<div class="duel-row"><strong>'+formatNumber(a.total[key])+'</strong><span>'+label+'</span><strong>'+formatNumber(b.total[key])+'</strong></div>').join('');
 const years=[...new Set([...Object.keys(a.seasons),...Object.keys(b.seasons)])].map(Number).sort((x,y)=>x-y);
 $('careerLegend').innerHTML='<span><i style="--c:'+pairColors[0]+'"></i>'+esc(driver.code)+'</span><span><i style="--c:'+pairColors[1]+'"></i>'+esc(compare.code)+'</span>';
 drawLine($('careerChart'),[a,b].map((x,i)=>({color:pairColors[i],values:Array.from({length:years.at(-1)-years[0]+1},(_,j)=>[years[0]+j,x.seasons[years[0]+j]?.points??null])})),{height:285,xMin:years[0],xMax:Math.max(years[0]+1,years.at(-1)),gap:true,yMin:0});
}
// Compare observed seconds directly, rather than normalizing close lap times to ~100%.
function paceProfileRows(a,b,n){
 const metricValues=d=>{
  const c=clean(d,n).map(l=>l.t),fastest=best(d,n);
  return [fastest?.t,c.length?median(c):null,...[0,1,2].map(i=>fastest?.s?.[i])]
 };
 const A=metricValues(a),B=metricValues(b),names=['Best clean lap','Median clean pace','Sector 1','Sector 2','Sector 3'];
 return names.map((name,i)=>{
  const left=A[i],right=B[i],valid=Number.isFinite(left)&&left>0&&Number.isFinite(right)&&right>0;
  const delta=valid?Math.sign(right-left)*Math.round(Math.abs(right-left)*1000)/1000:null;
  return {name,left,right,delta,valid,sector:i>=2}
 });
}
function paceProfileScale(rows){
 const largest=Math.max(0,...rows.filter(r=>r.valid).map(r=>Math.abs(r.delta)));
 if(!largest)return .01;
 const order=10**Math.floor(Math.log10(largest));
 return ([1,2,5,10].map(x=>x*order).find(x=>x>=largest-1e-10)||10*order);
}
function renderPaceProfile(){
 const rows=paceProfileRows(driver,compare,lap),scale=paceProfileScale(rows);
 const wins=rows.filter(r=>r.valid&&r.delta>0).length,losses=rows.filter(r=>r.valid&&r.delta<0).length,ties=rows.filter(r=>r.valid&&r.delta===0).length,available=rows.filter(r=>r.valid).length;
 const fmt=(v,sector)=>Number.isFinite(v)&&v>0?(sector?val(v,3)+' s':timefmt(v)):'—';
 const axis=scale.toFixed(scale<.1?3:scale<1?2:1)+' s';
 $('paceProfile').innerHTML='<div class="pace-profile-head"><div class="pace-profile-driver primary"><strong>'+esc(driver.code)+'</strong><small>'+wins+' '+(wins===1?'metric':'metrics')+' faster</small></div><div class="pace-profile-meta"><strong>LAP '+lap+'</strong><small>'+available+'/5 comparable'+(ties?' · '+ties+' equal':'')+'</small></div><div class="pace-profile-driver rival"><strong>'+esc(compare.code)+'</strong><small>'+losses+' '+(losses===1?'metric':'metrics')+' faster</small></div></div>'
 +'<div class="pace-profile-rows">'+rows.map(r=>{
  const side=r.delta>0?'primary':r.delta<0?'rival':'neutral',gap=r.valid?Math.abs(r.delta):0,percent=gap/scale*50;
  const result=!r.valid?'Insufficient clean-lap data':r.delta===0?'Equal at 1 ms precision':esc(r.delta>0?driver.code:compare.code)+' faster by '+val(gap,3)+' s';
  return '<div class="pace-profile-row" data-metric="'+esc(r.name)+'"><div class="pace-profile-values"><strong class="primary">'+fmt(r.left,r.sector)+'</strong><span>'+esc(r.name)+'</span><strong class="rival">'+fmt(r.right,r.sector)+'</strong></div><div class="pace-profile-bar" role="img" aria-label="'+esc(r.name+': '+result)+'"><span class="pace-profile-fill '+side+'" style="width:'+percent+'%"></span></div><div class="pace-profile-result '+side+'">'+result+'</div></div>';
 }).join('')+'</div><div class="pace-profile-axis"><span>'+axis+' · '+esc(driver.code)+' faster</span><span>0</span><span>'+axis+' · '+esc(compare.code)+' faster</span></div>';
}
// Synchronized whole-grid replay using actual timestamps, no invented positions.
const originalReplay=renderReplay;
function lapTime(data,n){const row=data.clocks.find(x=>x[0]===n);if(row)return clamp(row[1],0,data.duration);const prev=data.clocks.filter(x=>x[0]<n).at(-1);return prev?clamp(prev[1],0,data.duration):0}
function clockfmt(ms){let s=Math.max(0,Math.floor(ms/1000));return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(x=>String(x).padStart(2,'0')).join(':')}
function stopFullReplay(){if(replayTimer)clearInterval(replayTimer);replayTimer=null;if($('fullReplayPlay'))$('fullReplayPlay').textContent='▶ Play race'}
function playFullReplay(){
 if(!replayData)return;
 if(replayTimer){stopFullReplay();return}
 stopRace();stopDual();if(replayTime>=replayData.duration)replayTime=0;
 $('fullReplayPlay').textContent='Ⅱ Pause';let last=performance.now();
 replayTimer=setInterval(()=>{let now=performance.now();replayTime=Math.min(replayData.duration,replayTime+(now-last)*Number($('fullReplaySpeed').value));last=now;renderSynchronizedReplay(true);if(replayTime>=replayData.duration)stopFullReplay()},180);
}
let dualKey='',dualPending='',dualCaptures=null,dualRequest=0;
function resetDualSelection(){dualKey='';dualPending='';dualCaptures=null;dualRequest++;stopDual();dualTime=0}
function dualCaptureFor(d){return dualCaptures?.[d.number]||d.telemetry}
function renderReplayDetails(){
 const k=race.key,d=driver,c=compare,n=lap,key=k+'/'+d.number+'/'+c.number+'/'+n;
 if(dualKey!==key){resetDualSelection();dualKey=key}
 originalReplay();
 const label=()=>{const a=dualCaptureFor(d),b=dualCaptureFor(c);$('dualCaptureStatus').textContent='Requested race lap '+n+' · '+d.code+' '+capturedLabel(a)+' / '+c.code+' '+capturedLabel(b)+' · separate traces aligned by elapsed capture time, not synchronous race positions.'};
 label();
 if(dualCaptures)return;
 $('dualCaptureStatus').textContent='Loading selected-lap traces · '+d.code+' '+capturedLabel(d.telemetry)+' / '+c.code+' '+capturedLabel(c.telemetry)+' shown temporarily.';
 if(dualPending===key)return;
 dualPending=key;const ticket=++dualRequest;
 Promise.all([loadCap(k,d.number),loadCap(k,c.number)]).then(([a,b])=>{
  if(ticket!==dualRequest||dualKey!==key||race.key!==k||driver.number!==d.number||compare.number!==c.number||lap!==n)return;
  dualPending='';dualCaptures={[d.number]:captureFrom(a,d,n),[c.number]:captureFrom(b,c,n)};stopDual();dualTime=0;
  if(tab==='replay'){renderDualMap();label()}
 }).catch(e=>{if(ticket===dualRequest){dualPending='';if(tab==='replay'&&dualKey===key){$('dualCaptureStatus').textContent='Selected-lap traces unavailable; original measured captures shown.';renderDualMap()}}console.error(e)});
}
renderReplay=function(){
 renderReplayDetails();const k=race.key;
 if(replayData&&replayKey===k){renderSynchronizedReplay();return}
 $('fullReplayCoverage').textContent='LOADING ARCHIVE';$('fullReplayTitle').textContent=race.circuit+' · whole grid';$('fullReplayPlay').disabled=true;$('fullReplaySlider').disabled=true;
 $('fullReplayOrder').innerHTML='<div class="unavailable">Loading actual timestamped position and gap samples…</div>';$('fullReplayClock').textContent='—';$('fullReplayUTC').textContent='UTC';$('fullReplayLap').textContent='LOADING';$('replayEvents').innerHTML='';const blank=canvasCtx($('fullReplayTrack'),495);labelEmpty(blank.ctx,blank.w,blank.h,'Loading selected race archive…');
 if(replayKey===k)return;replayKey=k;const ticket=++replayRequest;
 loadReplay(k).then(data=>{if(race.key!==k||ticket!==replayRequest)return;replayData=data;replayLoaded=true;replayTime=lapTime(data,lap);if(tab==='replay')renderSynchronizedReplay()}).catch(e=>{if(race.key!==k||ticket!==replayRequest)return;replayKey=null;$('fullReplayCoverage').textContent='LOAD FAILED';$('fullReplayOrder').innerHTML='<div class="unavailable">Replay archive could not be loaded. Switch races or refresh to retry.</div>';console.error(e)})
};
function layoutMap(canvas,reference,height){
 const {ctx,w,h}=canvasCtx(canvas,height);
 ctx.strokeStyle='#202631';ctx.lineWidth=1;
 for(let x=0;x<w;x+=28){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke()}
 for(let y=0;y<h;y+=28){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke()}
 if(!reference?.length)return{ctx,w,h,pt:null};
 const xs=reference.map(x=>x[1]),ys=reference.map(x=>x[2]),minx=Math.min(...xs),maxx=Math.max(...xs),miny=Math.min(...ys),maxy=Math.max(...ys),sc=Math.min((w-96)/Math.max(1,maxx-minx),(h-84)/Math.max(1,maxy-miny)),mx=(w-(maxx-minx)*sc)/2,my=(h-(maxy-miny)*sc)/2;
 const pt=x=>[mx+(x[1]-minx)*sc,h-my-(x[2]-miny)*sc];
 const trace=()=>{ctx.beginPath();reference.forEach((p,i)=>i?ctx.lineTo(...pt(p)):ctx.moveTo(...pt(p)))};
 ctx.lineJoin='round';ctx.lineCap='round';trace();ctx.strokeStyle='#56616f';ctx.lineWidth=17;ctx.stroke();trace();ctx.strokeStyle='#0c1015';ctx.lineWidth=12;ctx.stroke();trace();ctx.strokeStyle='#bec6d1';ctx.lineWidth=1.4;ctx.stroke();
 const sf=pt(reference[0]);ctx.fillStyle='#fff';ctx.fillRect(sf[0]-3,sf[1]-3,6,6);ctx.font='11px system-ui';ctx.fillText('S/F',sf[0]+7,sf[1]-8);return{ctx,w,h,pt}
}
function replayStatus(d,entry,t){
 const xy=latest(entry?.xy,t),pos=latest(entry?.rank,t),gap=latest(entry?.gaps,t);
 const moving=Number.isFinite(entry?.lastMoving)?t<=entry.lastMoving+90000:true;
 let active=Boolean(xy&&t-xy[0]<=6500&&moving);
 return {d,entry,xy,pos:pos?.[1],gap:gap&&t-gap[0]<=45000?gap[1]:null,active}
}
function renderSynchronizedReplay(fromTime=false){
 if(!replayData||replayKey!==race.key)return;
 let t=clamp(replayTime,0,replayData.duration);replayTime=t;
 let at=replayData.clocks.filter(x=>x[1]<=t).at(-1),oldLap=lap;if(fromTime)lap=Math.max(1,at?.[0]||1);if(lap!==oldLap)renderReplayDetails();$('lapSlider').value=lap;$('lapLabel').textContent=lap+' / '+race.maxlap;
 $('fullReplayTitle').textContent=race.circuit+' · synchronized race session';$('fullReplayCoverage').textContent=race.drivers.length+'/'+race.drivers.length+' FEEDS · 2 s';
 $('fullReplaySlider').max=Math.ceil(replayData.duration/1000);$('fullReplaySlider').value=t/1000;$('fullReplaySlider').disabled=false;$('fullReplayPlay').disabled=false;
 $('fullReplayClock').textContent=clockfmt(t);$('fullReplayUTC').textContent=new Date(new Date(replayData.startUTC).getTime()+t).toISOString().slice(11,19)+' UTC';$('fullReplayLap').textContent=at?'LAP '+at[0]:'BEFORE FIRST TIMED LAP';
 const state=race.drivers.map(d=>replayStatus(d,replayData.drivers[d.number],t)).sort((a,b)=>(a.pos??99)-(b.pos??99)||a.d.number-b.d.number);
 const gapfmt=(g,p)=>p===1?'LEADER':typeof g==='number'?signed(g,2)+' s':g?String(g):'—';
 $('fullReplayOrder').innerHTML=state.map(({d,pos,gap,active})=>'<button class="replay-order-line '+(d.number===driver.number?'selected':'')+'" data-replay-driver="'+d.number+'"><strong>'+esc(pos??'—')+'</strong><i style="--team:'+esc(displayColor(d))+'"></i><span>'+esc(d.code)+'<small>'+esc(d.team)+(active?'':' · no recent active sample')+'</small></span><b>'+esc(gapfmt(gap,pos))+'</b></button>').join('');
 const {ctx,w,h,pt}=layoutMap($('fullReplayTrack'),completeRef(),495);if(pt){
  const drawn=[];
  // Selected driver is drawn last, all sampled locations remain actual.
  [...state].sort((a,b)=>(a.d.number===driver.number?1:0)-(b.d.number===driver.number?1:0)).forEach(x=>{if(!x.active)return;const [px,py]=pt(x.xy);if(px<8||px>w-8||py<8||py>h-8)return;let selected=x.d.number===driver.number,other=x.d.number===compare.number;ctx.beginPath();ctx.arc(px,py,selected?7:other?6:4.5,0,2*Math.PI);ctx.fillStyle=displayColor(x.d);ctx.fill();ctx.strokeStyle=selected||other?'#fff':'#101821';ctx.lineWidth=selected?2:1;ctx.stroke();
   let label=selected||other?x.d.code:String(x.d.number),dy=-10;
   if(drawn.some(a=>Math.abs(a[0]-px)<26&&Math.abs(a[1]-py)<15))dy=13;
   drawn.push([px,py]);ctx.font=(selected?'bold 13px':'10px')+' system-ui';ctx.textAlign='center';ctx.strokeStyle='#080b10';ctx.lineWidth=3;ctx.strokeText(label,px,py+dy);ctx.fillStyle='#f1f4f7';ctx.fillText(label,px,py+dy)
  });
 }
 const pitEvents=[];for(let x of state){for(let p of x.entry?.pit||[])if(p[0]<=t&&t-p[0]<20000)pitEvents.push({d:x.d,p})}
 $('replayEvents').innerHTML=pitEvents.length?pitEvents.map(({d,p})=>'<span class="event-pill">'+esc(d.code)+' · recorded pit · L'+p[1]+' · '+val(p[2],1)+' s lane</span>').join(''):'<span class="small-note">'+state.filter(x=>x.active).length+' recent active GPS locations · move the time cursor or play the session.</span>';
}
// Enhanced lap-selectable telemetry and distance-aligned driver comparison.
const originalTelemetry=renderTelemetry;
let teleDisplayed=null,teleRenderKey='';
function displayTelemetry(a,b,desired,primary,secondary){
 if(!a){originalTelemetry();renderHeatmap(null);renderDistanceComparison(null,b,primary,secondary);return}
 const old=driver.telemetry;driver.telemetry=a;try{originalTelemetry()}finally{driver.telemetry=old}
 const matched=a.lap===desired;
 $('telemetryInfo').innerHTML='<strong>'+esc(driver.name)+'</strong> · '+(matched&&a.kind!=='partial'?'Recorded lap '+a.lap+(teleSync?'':' (independent of race cursor)'):'Requested lap '+desired+' unavailable; showing '+capturedLabel(a))+' · '+a.car.length+' car / '+a.xy.length+' GPS points · '+(a.kind==='partial'?'recorded opening-session excerpt':a.highFrequency?'high-frequency capture':'observed archive samples at ~2 s')+'.';
 $('teleLap').textContent=a.kind==='partial'?'OPENING EXCERPT':'LAP '+a.lap;
 $('telemetryCircuit').textContent=race.circuit+' · '+driver.code;
 renderHeatmap(a);
 renderDistanceComparison(a,b,primary,secondary)
}
renderTelemetry=function(){
 const d=driver,c=compare,k=race.key,desired=teleSync?lap:manualTeleLap||lap,nearest=nearestLap(d,desired),key=k+'/'+d.number+'/'+c.number+'/'+desired;
 const options=(d.captureLaps||[]).map(n=>[n,'Lap '+n]);
 if(!options.length)options.push(['excerpt','Opening-session excerpt']);
 setupSelect($('captureLapSelect'),options,nearest??'excerpt');
 $('captureLapSelect').disabled=options.length<2;
 if(teleDisplayed&&teleDisplayed.key===key){displayTelemetry(teleDisplayed.a,teleDisplayed.b,desired,d,c);return}
 if(teleRenderKey===key)return;
 teleRenderKey=key;let ticket=++captureRequest;stopTele();teleIndex=0;
 displayTelemetry(d.telemetry,c.telemetry,desired,d,c);$('telemetryInfo').textContent='Loading selected lap '+desired+' · '+d.code+' '+capturedLabel(d.telemetry)+' shown temporarily.';
 Promise.all([loadCap(k,d.number),loadCap(k,c.number)]).then(([ra,rb])=>{
  if(ticket!==captureRequest)return;teleRenderKey='';if(tab!=='telemetry'||race.key!==k||driver.number!==d.number||compare.number!==c.number)return;
  let a=captureFrom(ra,d,desired),b=captureFrom(rb,c,desired);teleDisplayed={key,a,b};stopTele();teleIndex=0;displayTelemetry(a,b,desired,d,c);
 }).catch(e=>{if(ticket===captureRequest){teleRenderKey='';if(tab==='telemetry'&&race.key===k&&driver.number===d.number&&compare.number===c.number){displayTelemetry(d.telemetry,c.telemetry,desired,d,c);$('telemetryInfo').textContent='Additional archive unavailable; original measured capture displayed.';}}console.error(e)});
};
function speedColor(s){let x=clamp((s-55)/270,0,1);return 'hsl('+Math.round(220*(1-x))+' 93% 59%)'}
function matchedSamples(tel){if(!tel?.car?.length||!tel?.xy?.length)return[];return tel.xy.map(p=>{const a=near(tel.car,p[0]);return a&&Math.abs(a[0]-p[0])<=2.5?[p,a]:null}).filter(Boolean)}
function renderHeatmap(tel){
 const ref=completeRef()||tel?.xy,{ctx,w,h,pt}=layoutMap($('speedHeatmap'),ref,355);
 const samples=matchedSamples(tel);$('heatmapBadge').textContent=samples.length+' MATCHED POINTS';
 if(!pt||!samples.length){labelEmpty(ctx,w,h,'No timestamp-matched archive samples');return}
 ctx.lineCap='round';ctx.lineWidth=5;
 for(let i=1;i<samples.length;i++){const [a,car]=samples[i],b=samples[i-1][0];if(a[0]-b[0]>6)continue;ctx.beginPath();ctx.moveTo(...pt(b));ctx.lineTo(...pt(a));ctx.strokeStyle=speedColor(car[1]||0);ctx.stroke()}
 for(const [p,a] of samples){if(a[3]===100){const [x,y]=pt(p);ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.fillStyle='#ff3b47';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=.6;ctx.stroke()}}
}
function trackProjection(ref){
 if(!ref?.length||ref.length<3)return null;
 let segments=[],len=0;
 for(let i=1;i<ref.length;i++){let a=ref[i-1],b=ref[i],dx=b[1]-a[1],dy=b[2]-a[2],l=Math.hypot(dx,dy);if(l<1)continue;segments.push({a,dx,dy,l,base:len});len+=l}
 if(!len)return null;
 return p=>{let best=Infinity,progress=0;for(let s of segments){let x=p[1]-s.a[1],y=p[2]-s.a[2],u=clamp((x*s.dx+y*s.dy)/(s.l*s.l),0,1),dist=(x-u*s.dx)**2+(y-u*s.dy)**2;if(dist<best){best=dist;progress=(s.base+u*s.l)/len}}return best<350**2?progress:null}
}
function distanceBins(tel,project,N=24){
 const bins=Array.from({length:N},()=>({s:[],th:[],br:[]}));
 for(const [p,car] of matchedSamples(tel)){let f=project(p);if(!Number.isFinite(f))continue;let b=bins[Math.min(N-1,Math.floor(f*N))];if(Number.isFinite(car[1]))b.s.push(car[1]);if(Number.isFinite(car[2]))b.th.push(car[2]);if(Number.isFinite(car[3]))b.br.push(car[3])}
 return bins.map((b,i)=>({x:(i+.5)/N*100,s:b.s.length?median(b.s):null,th:avg(b.th),br:avg(b.br)}))
}
function renderDistanceComparison(a,b,d,c){
 const project=trackProjection(completeRef());if(!project||!a||!b){for(let id of ['trackCompareChart','throttleCompare','brakeCompare'])drawLine($(id),[],{height:240});$('trackCompareBadge').textContent='NO COMPARABLE CAPTURE';$('trackCompareLegend').innerHTML='';$('segmentSummary').innerHTML='<div class="unavailable">No comparable measured telemetry.</div>';return}
 const bins=[distanceBins(a,project),distanceBins(b,project)];
 $('trackCompareBadge').textContent=d.code+' · '+capturedLabel(a)+' / '+c.code+' · '+capturedLabel(b);
 $('trackCompareLegend').innerHTML=[d,c].map((x,i)=>'<span><i style="--c:'+pairColors[i]+'"></i>'+esc(x.code)+'</span>').join('');
 const chart=(id,field,h,ymin,ymax,unit)=>drawLine($(id),bins.map((ls,i)=>({color:pairColors[i],values:ls.map(x=>[x.x,x[field]])})),{height:h,xMin:0,xMax:100,yMin:ymin,yMax:ymax,unit,gap:true,empty:'No overlapping measured distance bins'});
 chart('trackCompareChart','s',275,0,360,'');chart('throttleCompare','th',240,0,100,'%');chart('brakeCompare','br',240,0,100,'%');
 let both=bins[0].map((x,i)=>({a:x.s,b:bins[1][i].s,x:x.x})).filter(x=>Number.isFinite(x.a)&&Number.isFinite(x.b));
 let low=both.filter(x=>(x.a+x.b)/2<160),high=both.filter(x=>(x.a+x.b)/2>=240);
 const diff=ls=>ls.length?signed(avg(ls.map(x=>x.a-x.b)),1)+' km/h':'—';
 $('segmentSummary').innerHTML=miniMetric('Lower-speed bins (<160 km/h)',diff(low),d.code+' minus '+c.code+' · '+low.length+' bins')+miniMetric('Higher-speed bins (≥240 km/h)',diff(high),d.code+' minus '+c.code+' · '+high.length+' bins')+miniMetric('Overlapping distance bins',both.length+'/24','Measured positions; no official corner labels');
}
// Pit strategy: compare stay-out, one stop and two stops using the same scenario assumptions.
let pitProxy=null,strategyKey='',strategyHorizonMode='finish',pitLossMode='proxy';
function observedPitProxy(){
 const values=[];
 for(let d of race.drivers)for(let p of d.pits){
  const n=p.lap;if(n+1>lap)continue;
  const inlap=current(d,n),outlap=current(d,n+1);
  const base=d.laps.filter(x=>x.n>=n-6&&x.n<n&&x.clean&&Number.isFinite(x.t)).map(x=>x.t);
  if(base.length<2||!Number.isFinite(inlap?.t)||!Number.isFinite(outlap?.t))continue;
  const loss=inlap.t+outlap.t-2*median(base);
  if(loss>=5&&loss<=60)values.push(loss)
 }
 return {value:values.length?median(values):null,count:values.length}
}
function buildStrategySimulator(p,l,h,loss){
 const old=l.c,age=l.a,pace=p.pred,off={SOFT:-.55,MEDIUM:0,HARD:.60};
 const slope=c=>Math.max(0,Math.min(.15,model.degradation[c]||0));
 const oldSlope=slope(old);
 function simulate(stops,detail=false){
  let stay=0,total=0,diff=[],lastStop=null,lastC=old,ix=0;
  for(let i=1;i<=h;i++){
   const n=lap+i,base=pace+oldSlope*(i-1);stay+=base;
   if(ix<stops.length&&n>stops[ix].lap){lastStop=stops[ix].lap;lastC=stops[ix].c;ix++}
   if(lastStop===null)total+=base;
   else total+=pace-oldSlope*Math.max(0,age-1)+off[lastC]-off[old]+slope(lastC)*(n-lastStop-1)+(n===lastStop+1?loss:0);
   if(detail)diff.push([n,total-stay])
  }
  return{stay,total,delta:total-stay,diff,stops}
 }
 return simulate
}
function renderStrategy(){
 const p=prediction(),l=current(driver);$('strategyForecast').innerHTML=predHTML(p);renderTireSlopes();
 const pitRecords=[driver,compare].flatMap(d=>d.pits.map(x=>({...x,code:d.code}))).sort((a,b)=>a.lap-b.lap);
 $('pitHistory').innerHTML=pitRecords.length?'<table class="table"><thead><tr><th>Driver</th><th>Lap</th><th>Pit lane (s)</th><th>Stationary (s)</th><th>Status</th></tr></thead><tbody>'+pitRecords.map(x=>'<tr><td>'+esc(x.code)+'</td><td>'+x.lap+'</td><td>'+val(x.duration,3)+'</td><td>'+val(x.stop,3)+'</td><td>'+(x.lap<=lap?'Completed':'Later in archive')+'</td></tr>').join('')+'</tbody></table>':'<div class="unavailable">No pit records for these drivers.</div>';
 pitProxy=observedPitProxy();$('pitLossData').innerHTML=Number.isFinite(pitProxy.value)?'Observed pit-in/out pair proxy: <strong>'+val(pitProxy.value,1)+' s</strong> · '+pitProxy.count+' prior eligible pairs across the grid. Not a causal pit loss measurement.':'No eligible prior pit-in/out pair for this cursor; use an explicit scenario assumption.';
 const remain=Math.max(0,race.maxlap-lap);
 $('horizonSlider').max=Math.max(1,remain);$('horizonSlider').min=1;
 let key=race.key+'/'+driver.number,fresh=strategyKey!==key;if(fresh){strategyKey=key;strategyHorizonMode='finish';pitLossMode='proxy'}
 if(pitLossMode==='proxy')$('lossSlider').value=Number.isFinite(pitProxy.value)?clamp(pitProxy.value,5,60):22;
 let h=strategyHorizonMode==='finish'?remain:clamp(Number($('horizonSlider').value),1,Math.max(1,remain));h=Math.min(remain,h);$('horizonSlider').value=Math.max(1,h);$('horizonLabel').textContent=h+' laps'+(h===remain&&remain>0?' · to finish':'');
 const stopN=Number($('stopCount').value),two=stopN===2&&h>=2; if(stopN===2&&!two)$('stopCount').value=1;
 const firstMax=Math.max(lap,lap+h-(two?2:1));$('pitSlider').min=lap;$('pitSlider').max=firstMax;
 let s1=clamp(fresh?lap+3:Number($('pitSlider').value),lap,firstMax);$('pitSlider').value=s1;$('pitLabel').textContent=s1;
 $('pit2Slider').min=Math.min(lap+h-1,s1+1);$('pit2Slider').max=Math.max(s1+1,lap+h-1);let s2=clamp(fresh?s1+Math.ceil(Math.max(1,lap+h-s1)/2):Number($('pit2Slider').value),s1+1,Math.max(s1+1,lap+h-1));$('pit2Slider').value=s2;$('pit2Label').textContent=two?s2:'—';
 const loss=Number($('lossSlider').value);$('lossLabel').textContent=val(loss,1)+' s · '+(pitLossMode==='manual'?'manual':Number.isFinite(pitProxy.value)?'archive proxy (rounded)':'default assumption');
 const valid=!!(p&&l&&remain>0&&['SOFT','MEDIUM','HARD'].includes(l.c));$('usePitLoss').disabled=!valid||!Number.isFinite(pitProxy.value);['stopCount','compoundSelect','horizonSlider','lossSlider','pitSlider'].forEach(id=>$(id).disabled=!valid);$('compound2Select').disabled=!valid||!two;$('pit2Slider').disabled=!valid||!two;
 if(!valid){const msg='<div class="unavailable">Select a dry-tire lap with a qualified next-lap forecast and remaining race laps.</div>';$('strategyKpis').innerHTML=msg;$('strategyRecommendation').innerHTML=msg;$('actualStrategy').innerHTML=msg;drawLine($('strategyChart'),[],{height:245,empty:'No eligible scenario'});return}
 const c=$('compoundSelect').value,c2=$('compound2Select').value,simulate=buildStrategySimulator(p,l,h,loss),selected=simulate(two?[{lap:s1,c},{lap:s2,c:c2}]:[{lap:s1,c}],true),all=['SOFT','MEDIUM','HARD'];
 // Exhaustive one- and two-stop searches. Validate distinct stops and remaining lap.
 let best1=null,best2=null,count=0;
 for(let a=lap;a<lap+h;a++)for(let u of all){
  const r=simulate([{lap:a,c:u}]);count++;if(!best1||r.delta<best1.delta)best1=r;
  for(let b=a+1;b<lap+h;b++)for(let v of all){
   const s=simulate([{lap:a,c:u},{lap:b,c:v}]);count++;if(!best2||s.delta<best2.delta)best2=s
  }
 }
 const no=simulate([],true),r1=simulate(best1.stops,true),r2=best2?simulate(best2.stops,true):null;
 const optimum=[no,r1,r2].filter(Boolean).reduce((a,b)=>b.delta<a.delta?b:a);
 let textStops=xs=>xs.length?xs.map(x=>'L'+x.lap+' '+x.c).join(' → '):'Stay out';
 $('strategyKpis').innerHTML=miniMetric('Stay out',val(no.total,1)+' s')+miniMetric('Selected '+(two?'two':'one')+'-stop',val(selected.total,1)+' s',signed(selected.delta,1)+' s vs stay')+miniMetric('Best one stop',val(r1.total,1)+' s',textStops(r1.stops))+miniMetric('Best two stops',r2?val(r2.total,1)+' s':'—',r2?textStops(r2.stops):'Need at least 2 laps');
 let lines=[{color:'#a7b2c2',values:[[lap,0],[lap+h,0]]},{color:'#64c6fa',values:[[lap,0],...r1.diff]},{color:'#ffbf64',values:r2?[[lap,0],...r2.diff]:[]},{color:'#ff5159',values:[[lap,0],...selected.diff]}];
 drawLine($('strategyChart'),lines,{height:245,xMin:lap,xMax:lap+h,unit:'s',includeZero:true});
 $('strategyRecommendation').innerHTML='<div class="recommendation"><h4>'+esc(textStops(optimum.stops))+'</h4><p>'+ (optimum.stops.length?'Estimated '+val(-optimum.delta,2)+' s faster than staying out under these assumptions.':'None of the tested strategies beats staying out under the selected assumptions.')+'</p></div><div class="mini-stat"><span>Scenarios tested</span><strong>'+formatNumber(count)+'</strong></div><div class="mini-stat"><span>Best 1 stop / 2 stops</span><strong>'+signed(r1.delta,1)+' / '+(r2?signed(r2.delta,1):'—')+' s</strong></div><div class="mini-stat"><span>Stop-loss assumption</span><strong>'+val(loss,1)+' s per stop</strong></div><div class="legend"><span><i style="--c:#ff5159"></i>Selected</span><span><i style="--c:#64c6fa"></i>Best 1</span><span><i style="--c:#ffbf64"></i>Best 2</span></div><div class="insight"><strong>SCENARIO ONLY</strong>Two-stop search uses distinct lap numbers. Dry-tire offsets are assumed; race regulations, traffic, weather, neutralizations and track position are not optimized.</div>';
 let observed=Array.from({length:h},(_,i)=>current(driver,lap+i+1));let complete=observed.every(x=>Number.isFinite(x?.t)),actual=complete?observed.reduce((a,b)=>a+b.t,0):null;
 let observedStops=driver.pits.filter(x=>x.lap>=lap&&x.lap<lap+h).map(x=>'L'+x.lap);
 $('actualStrategy').innerHTML=miniMetric('Actual recorded '+h+' laps',complete?val(actual,1)+' s':'—',complete?'Historical sum including recorded stops':'Not every lap was timed')+miniMetric('Selected scenario',val(selected.total,1)+' s',textStops(selected.stops))+miniMetric('Scenario minus actual',complete?signed(selected.total-actual,1)+' s':'—','Not a causal counterfactual')+miniMetric('Observed stops in horizon',observedStops.length?observedStops.join(' · '):'None recorded','Historical outcome');
}
// Out-of-sample benchmark, calibration and genuine test predictions.
const originalModel=renderModel;
renderModel=function(){
 originalModel();const m=model.metrics,b=m.baseline,change=100*(b.mae-m.model.mae)/b.mae;
 $('modelMetrics').innerHTML=[kpi('Training examples',formatNumber(m.train_rows),m.train_races.length+' training races','#ff3e45'),kpi('Holdout examples',formatNumber(m.test_rows),m.test_races.length+' untouched test races','#728dff'),kpi('Selected model MAE',val(m.model.mae,3)+' s',model.name,'#78e6b4'),kpi('MAE vs. median baseline',signed(change,1)+'%',change>=0?'Relative reduction in error':'Negative = higher MAE',change>=0?'#78e6b4':'#ff9a69')].join('');
 $('winnerChip').textContent=model.name.toUpperCase()+' · VALIDATION WINNER';
 $('modelBenchmark').innerHTML='<table class="table benchmark-table"><thead><tr><th>Model</th><th>Validation MAE</th><th>Test MAE</th><th>Test RMSE</th></tr></thead><tbody>'+model.benchmark.map(x=>'<tr><td><strong>'+esc(x.name)+(x.name===model.name?' · selected':'')+'</strong></td><td>'+val(x.validation.mae,4)+'</td><td>'+val(x.holdout.mae,4)+'</td><td>'+val(x.holdout.rmse,4)+'</td></tr>').join('')+'</tbody></table>';
 $('modelFinding').innerHTML='<strong>HONEST HOLDOUT RESULT</strong> '+esc(model.name)+' won on validation MAE and was selected before the test. '+(change>=0?'Its test MAE is lower than the median baseline.':'Its test MAE is higher than the median baseline; its test RMSE is '+(m.model.rmse<b.rmse?'lower':'higher')+'. A simple baseline remains competitive. Do not select the best test result after seeing the test.');
 $('modelCalibration').innerHTML=miniMetric('Target coverage','90%')+miniMetric('Interval half-width','±'+val(model.interval.half_width,3)+' s')+miniMetric('Observed test coverage',val(model.interval.holdout_coverage*100,1)+'%',model.interval.holdout_coverage<.9?'Below target; track shift matters':'At/above target');
 $('splitSummary').innerHTML=[['Train',m.train_races,m.train_rows],['Validation · model selection',m.validation_races,m.validation_rows],['Calibration · interval',m.calibration_races,m.calibration_rows],['Holdout · untouched',m.test_races,m.test_rows]].map(([label,rs,n])=>'<div class="mini-stat"><span>'+esc(label)+' · '+rs.length+' races</span><strong>'+formatNumber(n)+' examples</strong></div><div class="small-note">'+esc(rs.join(' · '))+'</div>').join('');
 $('limitations').innerHTML='<ul class="limit-list"><li>Training, validation, calibration and final test are disjoint chronological race groups across all 24 2024 races. Showcase race predictions are in-sample.</li><li>Predicts next clean lap on the same stint, using three preceding completed eligible laps and retrospective race length. Weather, traffic, fuel load and race neutralizations are absent.</li><li>Empirical interval learned on two calibration races. Actual holdout coverage '+val(model.interval.holdout_coverage*100,1)+'%; it is not a guaranteed per-lap probability.</li><li>Huber fit describes net within-stint pace trends, not measured tire wear. Stop simulator uses assumptions for fresh-tire offsets and pit loss.</li><li>OpenF1 measured high-frequency archive is subsampled for all-driver replay; telemetry is not a trained-model feature. Career totals are F1DB through 2024. No live API calls or paid inference.</li></ul>';
 if(!$('holdoutRace').options.length)setupSelect($('holdoutRace'),model.holdout_series.map((r,i)=>[i,r.race]),0);
 renderHoldout();
};
function renderHoldout(){
 let r=model.holdout_series[Number($('holdoutRace').value)||0],rows=r.records;
 $('holdoutLegend').innerHTML='<span><i style="--c:#77dcb1"></i>Actual</span><span><i style="--c:#ff595f"></i>Model</span><span><i style="--c:#7d8a9b"></i>Empirical range bounds</span>';
 const q=model.interval.half_width,xMin=Math.min(...rows.map(x=>x[0])),xMax=Math.max(...rows.map(x=>x[0]));
 drawLine($('holdoutChart'),[{color:'#77dcb1',values:rows.map(x=>[x[0],x[1]])},{color:'#ff595f',values:rows.map(x=>[x[0],x[2]])},{color:'#7d8a9b66',values:rows.map(x=>[x[0],x[2]-q])},{color:'#7d8a9b66',values:rows.map(x=>[x[0],x[2]+q])}],{height:290,xMin,xMax,unit:'s'});
 $('holdoutStats').textContent=r.race+' · driver #'+r.driverNumber+' · '+rows.length+' eligible examples · sample MAE '+val(avg(rows.map(x=>Math.abs(x[3]))),3)+' s · actual test points, selected driver with most eligible examples.';
}
// Register enhanced controls, using the existing offline static app start.
async function bootV4(){
 try{careerData=await localJSON('./career.json?v=4')}catch(e){console.warn(e)}
 $('fullReplayPlay').onclick=playFullReplay;
 $('fullReplaySlider').oninput=e=>{stopFullReplay();if(replayData){stopRace();replayTime=Number(e.target.value)*1000;renderSynchronizedReplay(true)}};
 $('fullReplayOrder').onclick=e=>{const b=e.target.closest('[data-replay-driver]');if(b)selectDriver(b.dataset.replayDriver)};
 $('captureLapSelect').onchange=e=>{teleSync=false;manualTeleLap=Number(e.target.value)||lap;teleRenderKey='';teleDisplayed=null;renderTelemetry()};
 $('syncCapture').onclick=()=>{teleSync=true;manualTeleLap=null;teleRenderKey='';teleDisplayed=null;renderTelemetry()};
 ['stopCount','compound2Select','pit2Slider'].forEach(id=>$(id).oninput=renderStrategy);
 $('usePitLoss').onclick=()=>{if(Number.isFinite(pitProxy?.value)){pitLossMode='proxy';renderStrategy()}};
 $('holdoutRace').onchange=renderHoldout;
 await start();
 $('horizonSlider').oninput=()=>{strategyHorizonMode=Number($('horizonSlider').value)>=race.maxlap-lap?'finish':'manual';renderStrategy()};
 $('lossSlider').oninput=()=>{pitLossMode='manual';renderStrategy()};
}

playCar=function(){
 const car=(overviewCapture||driver?.telemetry)?.car;if(!car?.length)return;
 if(carTimer){stopCar();return}if(carIndex>=car.length-1||carIndex===car.reduce((b,s,i)=>s[1]>car[b][1]?i:b,0))carIndex=0;
 const from=car[carIndex][0],started=performance.now();$('carPlay').textContent='Ⅱ Pause';
 carTimer=setInterval(()=>{const t=from+5*(performance.now()-started)/1000;carIndex=car.indexOf(near(car,t));renderCarSample();if(t>=car.at(-1)[0])stopCar()},90)
};
playTele=function(){
 const car=telemetry?.car;if(!car?.length)return;if(teleTimer){stopTele();return}if(teleIndex>=car.length-1)teleIndex=0;
 const from=car[teleIndex][0],started=performance.now();$('telemetryPlay').textContent='Ⅱ Pause';
 teleTimer=setInterval(()=>{const t=from+5*(performance.now()-started)/1000;teleIndex=car.indexOf(near(car,t));renderTeleSample();if(t>=car.at(-1)[0])stopTele()},90)
};

bootV4();
