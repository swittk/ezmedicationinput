// Counterfactual reachability, not a baseline pass-count gate. Run against a reconstructed checkout:
// node test/reconstruction/cutover-probe.mjs <checkout>. Builds one disposable public bundle.
// Proves positive program uses a real registered result: delete completed results *after* chart closure;
// if the same measured prescription still materializes, there is another source of authority.
import { withObservedPublicKernel } from './kernel-observer.mjs';
const trace={};
const options={from:'2027-01-04T00:00:00Z',orderedAt:'2027-01-04T00:00:00Z',durationValue:2,
  durationUnit:'d',limit:2,timeZone:'UTC',eventClock:{NOON:'12:00'}};
await withObservedPublicKernel(process.argv[2]??'.',(original,g)=>{
  const compiled=original(g);
  return {...compiled,parse(n,entries){
    trace.calls++;const chart=compiled.parse(n,entries);
    return {...chart,at(port,start,end){const rows=chart.at(port,start,end);
      if(start===0&&end===n&&rows.length){trace.fullReads++;if(trace.drop)return [];}return rows;},
      best(port){const value=chart.best(port);if(value){trace.fullReads++;if(trace.drop)return;}return value;}};
  }};
},api=>{
  function run(text,locale,drop){
    Object.assign(trace,{drop,calls:0,fullReads:0});
    try{
      const p=api.parseSig(text,{locale}),c=p.meta.canonical.course;
      const facts=c.stages.flatMap(s=>s.administrations.flatMap(a=>a.amounts??[]))
        .map(value=>value.quantity).filter(Boolean).map(v=>[v.value,v.unit]);
      let execution;try{execution=api.calculateTotalUnits({...options,dosage:c}).totalUnits;}catch(e){execution=e.code;}
      return {calls:trace.calls,fullReads:trace.fullReads,facts,execution};
    }catch(e){return {calls:trace.calls,fullReads:trace.fullReads,error:e.message};}
  }
  const rows=[];
  for(const [locale,text] of [['en','Take 1 tablet at noon.'],['th','กิน 1 เม็ด ตอนเที่ยง']]){
    const original=run(text,locale,false),removed=run(text,locale,true);
    const marked=x=>x.facts?.some(([n,u])=>n===1&&u==='tab');
    const verdict=!original.calls?'public-bypass':!original.fullReads?'no-complete-result-observed':
      !marked(original)?'behavior-not-yet-demonstrated':removed.error?'removal-threw':
      !removed.fullReads?'removal-not-exercised':marked(removed)?'positive-dose-survives-without-grammar':
      'clinical-dose-depends-on-complete-registered-result';
    rows.push({locale,original,removed,verdict});
  }
  console.log(JSON.stringify(rows,null,2));
  if(rows.some(r=>r.verdict!=='clinical-dose-depends-on-complete-registered-result'))process.exitCode=1;
});
