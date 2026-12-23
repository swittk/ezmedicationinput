// Disposable out-of-process comparison. Neither build is an oracle; never import this in production.
// node test/reconstruction/clinical-evidence.mjs <candidate cjs|esm> [reference cjs|esm]
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const day = (at) => [4, 5].map(d => Date.UTC(2027, 0, d, ...at.split(':').map(Number)));
const controls = [
  { id:'amount-clock', text:'Take 1 tablet at noon.', supply:[2,'tab'], due:day('12:00') },
  { id:'amount-clock-th', locale:'th', text:'กิน 1 เม็ด ตอนเที่ยง', supply:[2,'tab'], due:day('12:00') },
  { id:'signed-distinct-amount', text:'Do not take 3 tablets at 08:00. Take 1 tablet at noon.',
    supply:[2,'tab'], due:day('12:00'), frame:['take','negate','amount',3,'tab'] },
  { id:'guard-owner', text:'If irritated, wash face. Take 1 tablet at noon.',
    supply:[2,'tab'], due:day('12:00'), guard:['wash','257553007'], frame:['wash',null,'site','face'] },
  { id:'local-offset', text:'Rinse mouth after 30 minutes. Take 5 mL every morning.',
    supply:[10,'mL'], due:day('08:00'), frame:['rinse_mouth',null,'duration',30,'min','after'] },
  { id:'local-duration', text:'Take 5 mL every morning. Rinse mouth for 30 minutes.',
    supply:[10,'mL'], due:day('08:00'), frame:['rinse_mouth',null,'duration',30,'min','for'] },
  { id:'exclusive-alternatives', text:'Choose one: take 1 tablet at 08:00 or take 2 tablets at 20:00.',
    alternatives:[{amount:1, unit:'tab', supply:[2,'tab'],due:day('08:00')},
      {amount:2, unit:'tab',supply:[4,'tab'],due:day('20:00')}] }
];
const request={from:'2027-01-04T00:00:00Z',orderedAt:'2027-01-04T00:00:00Z',durationValue:2,
  durationUnit:'d',timeZone:'UTC',limit:2,eventClock:{NOON:'12:00',HS:'22:00'},
  frequencyDefaults:{byFrequency:{'freq:1/d':['08:00']}}};
const carriers=['canonical','r5','r6','r6-as-r5'];
function emit(api,p){return [p.meta.canonical.course,p.fhir,p.fhirNext,api.toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
function read(f){try{return f()}catch(e){return {error:e.code||e.message}}}
function measure(api,w,q){return {supply:read(()=>{const t=api.calculateTotalUnits({...request,...q,dosage:w});return [t.totalUnits,t.unit]}),
  due:read(()=>api.nextDueDoses(w,{...request,...q}).map(Date.parse))};}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function inspect(api,c,w){
  const rows=api.importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const graphs=rows.flatMap(a=>a.syntax?.instructionGraph?[a.syntax.instructionGraph]:[]);
  const findings=[], observed=measure(api,w);
  for(const k of ['supply','due'])if(c[k]&&!same(c[k],observed[k]))findings.push([k,observed[k]]);
  if(c.frame){
    const [lemma,polarity,role,value,unit,relation]=c.frame;
    const holds=graphs.some(g=>g.actions?.some(a=>a.predicate.lemma===lemma && (a.polarity??null)===polarity &&
      a.args.some(x=>x.role===role && (typeof value==='number'?x.quantity?.value===value && x.quantity?.unit===unit:x.conceptId===value) &&
        (!relation||x.relation===relation))));
    if(!holds)findings.push(['missing-owned-argument',c.frame]);
  }
  if(c.guard){
    const [lemma,code]=c.guard;
    if(!graphs.some(g=>g.relations?.some(r=>r.kind==='if' && r.condition?.coding?.code===code &&
      g.actions?.[r.toActionIndex]?.predicate.lemma===lemma)))findings.push(['missing-owned-guard',c.guard]);
  }
  if(c.alternatives){
    if(observed.supply.error!=='alternative-choice-required'||observed.due.error!=='alternative-choice-required')
      findings.push(['unselected-choice',observed]);
    const branches=[];
    for(const witness of c.alternatives){
      const choices=[];
      for(const a of rows)if(a.choice && a.amounts?.some(x=>x.quantity?.value===witness.amount && x.quantity?.unit===witness.unit))
        choices.push(a.choice);
      if(!choices.length){findings.push(['missing-alternative',witness.amount]);continue}
      for(const {groupId,branchId} of choices){branches.push([groupId,branchId]);
        const got=measure(api,w,{alternativeChoices:{[groupId]:branchId}});
        if(!same(got.supply,witness.supply)||!same(got.due,witness.due))findings.push(['wrong-branch',witness.amount,got]);
      }
    }
    if(new Set(branches.map(x=>x[0])).size!==1||new Set(branches.map(x=>x[1])).size!==c.alternatives.length)
      findings.push(['not-mutually-exclusive']);
  }
  return findings;
}
async function run(bundle) {
  const mod=await import(pathToFileURL(resolve(bundle)).href), api=mod.parseSig?mod:mod.default;
  const rows={};const add=(id,fn)=>{const result=read(fn); rows[id]=Array.isArray(result)?result:[['exception',result.error]];};
  for(const c of controls){
    const locale=c.locale??'en'; const parsed=read(()=>api.parseSig(c.text,{locale}));
    if(parsed.error){rows[c.id+'/source']=[['parse',parsed.error]];continue;}
    const raw=read(()=>emit(api,parsed));if(raw.error){rows[c.id+'/source']=[['emit',raw.error]];continue;}
    for(let from=0;from<raw.length;from++){
      add(c.id+'/source/'+carriers[from],()=>inspect(api,c,raw[from]));
      for(const lang of ['en','th']){
        const id=c.id+'/'+carriers[from]+'-own-'+lang;
        const cold=read(()=>emit(api,api.parseSig(api.formatSig(raw[from],'long',{locale:lang,realizationMode:'normalized'}),{locale:lang})));
        if(cold.error){rows[id]=[['cold',cold.error]];continue;}
        for(let to=0;to<cold.length;to++)add(id+'/'+carriers[to],()=>inspect(api,c,cold[to]));
      }
    }
  }
  return rows;
}
if(process.argv[2]==='--one'){process.stdout.write(JSON.stringify(await run(process.argv[3])));}
else{
  const [candidate,reference]=process.argv.slice(2);
  if(!candidate)throw Error('Pass a compiled public entry, optionally followed by the disposable reference.');
  function isolate(path){const r=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--one',path],{encoding:'utf8',maxBuffer:32*1024*1024});
    if(r.status!==0)throw Error(r.stderr||r.error?.message||'isolated comparison failed');return JSON.parse(r.stdout);}
  const now=isolate(candidate), before=reference&&isolate(reference);
  const failures=Object.fromEntries(Object.entries(now).filter(([,issues])=>issues.length));
  const result={mode:'evidence-only',observations:Object.keys(now).length,failedObservations:Object.keys(failures).length,failures};
  if(before){const ids=new Set([...Object.keys(now),...Object.keys(before)]);
    result.changed=Object.fromEntries([...ids].filter(k=>!same(now[k],before[k])).map(k=>[k,{reference:before[k],candidate:now[k]}]));}
  console.log(JSON.stringify(result,null,2));
}
