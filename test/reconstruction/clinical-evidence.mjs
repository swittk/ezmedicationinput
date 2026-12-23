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
    supply:[2,'tab'], due:day('12:00'), guard:['wash','257553007'], frame:['wash',null,'site',{system:'http://snomed.info/sct',code:'89545001'}] },
  { id:'local-offset', text:'Rinse mouth after 30 minutes. Take 5 mL every morning.',
    supply:[10,'mL'], due:day('08:00'), frame:['rinse_mouth',null,'duration',30,'min','after'] },
  { id:'local-duration', text:'Take 5 mL every morning. Rinse mouth for 30 minutes.',
    supply:[10,'mL'], due:day('08:00'), frame:['rinse_mouth',null,'duration',30,'min','for'] },
  { id:'exclusive-alternatives', text:'Choose one: take 1 tablet at 08:00 or take 2 tablets at 20:00.',
    alternatives:[{amount:1, unit:'tab', supply:[2,'tab'],due:day('08:00')},
      {amount:2, unit:'tab',supply:[4,'tab'],due:day('20:00')}] },
  { id:'calendar-alternative',text:'Take 1 tablet at 08:00 on Monday or Tuesday.',q:{durationValue:7},
    alternatives:[
      {amount:1,unit:'tab',day:'mon',supply:[1,'tab'],due:[4,11].map(n=>Date.UTC(2027,0,n,8))},
      {amount:1,unit:'tab',day:'tue',supply:[1,'tab'],due:[5,12].map(n=>Date.UTC(2027,0,n,8))}] },
  { id:'calendar-conjunction',text:'Take 1 tablet at 08:00 on Monday and Tuesday.',q:{durationValue:7},
    supply:[2,'tab'],due:day('08:00') },
  { id:'course-count',text:'Take 1 tablet every 8 hours for 3 doses.',q:{durationValue:7},
    supply:[3,'tab'],due:[0,8].map(h=>Date.UTC(2027,0,4,h)),count:3 },
  { id:'per-period-limit',text:'Take 1 tablet every 8 hours, maximum 3 tablets per day.',q:{durationValue:7},
    supply:[21,'tab'],due:[0,8].map(h=>Date.UTC(2027,0,4,h)),perDay:[3,'tab'] },
  { id:'phase',text:'Take 1 tablet daily for 2 days; then take 2 tablets daily.',q:{durationValue:7},
    supply:[12,'tab'],due:day('08:00') },
  { id:'absolute-start',text:'Take 1 tablet daily starting 2027-01-06.',q:{durationValue:7},
    supply:[5,'tab'],due:[6,7].map(d=>Date.UTC(2027,0,d,8)) },
  { id:'laterality-route',text:'Apply 1 g to the right arm at 08:00.',q:{durationValue:7},
    supply:[7,'g'],due:day('08:00'),site:'53120007:272741003=24028007',route:'6064005' },
  { id:'distributed-amount',text:'Instill 1 drop in each eye twice daily.',q:{durationValue:7,
      frequencyDefaults:{byCode:{BID:['08:00','20:00']}}},supply:[28,'drop'],due:[8,20].map(h=>Date.UTC(2027,0,4,h)),route:'54485002' },
  { id:'dependent-repeat',text:'Take 1 tablet now then repeat 2 tablets after 6 hours up to 3 doses.',
    due:[Date.UTC(2027,0,4)],supply:{error:'timing-required'},frame:['repeat',null,'amount',2,'tab'],
    extraFrame:['repeat',null,'duration',6,'h','after'] },
  { id:'procedure-sequence',text:'Rinse the measuring cup with water, then discard the water.',
    noPositive:true,actionLink:['rinse','discard','then'],substances:['rinse','discard'] }
];
const request={from:'2027-01-04T00:00:00Z',orderedAt:'2027-01-04T00:00:00Z',durationValue:2,
  durationUnit:'d',timeZone:'UTC',limit:2,eventClock:{NOON:'12:00',HS:'22:00'},
  // For unclocked daily directions the diagnostic clinic uses 08:00 for both
  // codes and equivalent frequency. The executor prioritizes a coded QD over
  // byFrequency, so specifying only the latter did not mean 08:00 in both.
  frequencyDefaults:{byCode:{QD:['08:00']},byFrequency:{'freq:1/d':['08:00']}}};
const carriers=['canonical','r5','r6','r6-as-r5'];
function emit(api,p){return [p.meta.canonical.course,p.fhir,p.fhirNext,api.toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
function read(f){try{return f()}catch(e){return {error:e.code||e.message}}}
function measure(api,w,q){return {supply:read(()=>{const t=api.calculateTotalUnits({...request,...q,dosage:w});return [t.totalUnits,t.unit]}),
  due:read(()=>api.nextDueDoses(w,{...request,...q}).map(Date.parse))};}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function inspect(api,c,w){
  const rows=api.importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const graphs=rows.flatMap(a=>a.syntax?.instructionGraph?[a.syntax.instructionGraph]:[]);
  const findings=[], observed=measure(api,w,c.q);
  if(c.count&&!rows.some(r=>r.schedule?.recurrence?.count===c.count))findings.push(['missing-course-count',c.count]);
  for(const k of ['supply','due'])if(c[k]&&!same(c[k],observed[k]))findings.push([k,observed[k]]);
  for(const [key,code] of [['target',c.site],['route',c.route]])if(code&&!rows.some(a=>a[key]?.coding?.some(x=>x.code===code)))
    findings.push(['missing-'+key,code]);
  if(c.perDay&&!rows.some(a=>a.limits?.some(l=>l.scope==='period'&&l.amount?.value===c.perDay[0]&&
    l.amount?.unit===c.perDay[1]&&l.period?.value===1&&l.period?.unit==='d')))findings.push(['missing-quantity-limit',c.perDay]);
  if(c.noPositive&&(rows.some(r=>r.amounts?.some(a=>a.quantity?.value>0))||observed.due.length||
      !(observed.supply?.[0]===0||['missing-dose','timing-required'].includes(observed.supply?.error))))findings.push(['invented-medication',observed]);
  if(c.actionLink&&!graphs.some(g=>g.relations?.some(e=>g.actions[e.fromActionIndex]?.predicate.lemma===c.actionLink[0]&&
    g.actions[e.toActionIndex]?.predicate.lemma===c.actionLink[1]&&e.kind===c.actionLink[2])))findings.push(['missing-directed-action-edge',c.actionLink]);
  if(c.substances&&!c.substances.every((name,i)=>graphs.some(g=>g.actions?.some(a=>a.predicate.lemma===name&&
    a.args?.some(x=>x.role==='substance'&&(i===0?x.relation==='with':!x.relation))))))findings.push(['lost-material-owner',c.substances]);
  for(const wanted of [c.frame,c.extraFrame])if(wanted){
    const [lemma,polarity,role,value,unit,relation]=wanted;
    // A selected compound Rinse mouth or a selected Rinse action plus its actual coded mouth Site
    // mean the same thing. The similar generic Wash code does not.
    const ownsAction=a=>a.predicate.lemma===lemma || (lemma==='rinse_mouth' &&
      (a.predicate.lemma==='rinse'||a.predicate.codings?.some(c=>c.system==='http://snomed.info/sct'&&c.code==='782155003')) &&
      a.args.some(x=>x.role==='site'&&[x.coding,...x.codings??[]].some(c=>c?.system==='http://snomed.info/sct'&&c.code==='123851003')));
    const holds=graphs.some(g=>g.actions?.some(a=>ownsAction(a) && (a.polarity??null)===polarity &&
      a.args.some(x=>x.role===role && (typeof value==='number'?x.quantity?.value===value && x.quantity?.unit===unit:
        typeof value==='object'?[x.coding,...x.codings??[]].some(c=>c?.system===value.system&&c.code===value.code):x.conceptId===value) &&
        (!relation||x.relation===relation))));
    if(!holds)findings.push(['missing-owned-argument',wanted]);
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
      for(const a of rows)if(a.choice&&(!witness.day||a.schedule?.recurrence?.dayOfWeek?.includes(witness.day)) && a.amounts?.some(x=>x.quantity?.value===witness.amount && x.quantity?.unit===witness.unit))
        choices.push(a.choice);
      if(!choices.length){findings.push(['missing-alternative',witness.amount]);continue}
      for(const {groupId,branchId} of choices){branches.push([groupId,branchId]);
        const got=measure(api,w,{...c.q,alternativeChoices:{[groupId]:branchId}});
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
  result.controls=Object.fromEntries(controls.map(c=>{
    const trace=Object.entries(now).filter(([k])=>k.startsWith(c.id+'/'));
    const valid=trace.filter(([,errors])=>!errors.length);
    return [c.id,{state:valid.length===36?'witnessed':valid.length?'partial':'pending',verified:valid.length,expected:36}];
  }));
  if(before){const ids=new Set([...Object.keys(now),...Object.keys(before)]);
    result.changed=Object.fromEntries([...ids].filter(k=>!same(now[k],before[k])).map(k=>[k,{reference:before[k],candidate:now[k]}]));}
  console.log(JSON.stringify(result,null,2));
}
