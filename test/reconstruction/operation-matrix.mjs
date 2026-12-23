// Independent *observed* operation matrix. Unsupported wording is not evidence for a rule.
// node test/reconstruction/operation-matrix.mjs <checkout>; errors in selected proof edges fail.
import { withObservedPublicKernel } from './kernel-observer.mjs';
const controls=[
  ['measured','Take 1 tablet at noon.'],['measured-th','กิน 1 เม็ด ตอนเที่ยง','th'],
  ['conjunction','Take 1 tablet at 08:00 on Monday and Tuesday.'],
  ['alternative','Take 1 tablet at 08:00 on Monday or Tuesday.'],
  ['independent','Take 1 tablet at noon. Take 2 tablets at bedtime.'],
  ['signed','Do not take 3 tablets at 08:00. Take 1 tablet at noon.'],
  ['guard','If irritated, wash face. Take 1 tablet at noon.'],
  ['duration','Take 5 mL every morning. Rinse mouth for 30 minutes.'],
  ['clock-choice','Choose one: take 1 tablet at 08:00 or take 2 tablets at 20:00.'],
  ['quantity-cap','Take 1 tablet every 8 hours, maximum 3 tablets per day.'],
  ['count','Take 1 tablet every 8 hours for 3 doses.'],
  ['temporal-front','At noon, take 1 tablet.'],
  ['phase','Take 1 tablet daily for 2 days; then take 2 tablets daily.'],
  ['dependent','Take 1 tablet now then repeat 2 tablets after 6 hours up to 3 doses.'],
  ['laterality','Apply 1 g to the right arm at 08:00.'],['per-eye','Instill 1 drop in each eye twice daily.'],
  ['site-relative','Apply 1 mL to skin where there is rash.'],['prep','Clean wound and pat dry. Apply 1 g daily.'],
  ['scope','Take 1 tablet at 08:00 and (take 2 tablets at noon or take 3 tablets at 20:00).'],
  ['scope-th','กิน 1 เม็ด เวลา 08:00 และ (กิน 2 เม็ด ตอนเที่ยง หรือ กิน 3 เม็ด เวลา 20:00)']
];
const rows=new Map(),runs=[],violations=[];let active;
function witnessError(root,msg){violations.push([active?.id,root.port?.id,root.start,root.end,msg]);}
function sameCarrier(a,b){if(Object.is(a,b))return true;if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
  const keys=Reflect.ownKeys(a);return keys.length===Reflect.ownKeys(b).length&&keys.every(k=>Object.is(a[k],b[k]));}
function decorate(original,g){
  const ports=new Set(g.lexicalPorts),rules=new Map(g.phraseRules.map(r=>[r.id,r]));
  const counted=g.phraseRules.map(rule=>{
    const row={id:rule.id,kind:rule.kind,inputs:rule.kind==='unary'?[rule.input.id]:rule.kind==='observe'?[rule.input.id,rule.evidence.id]:[rule.left.id,rule.right.id],
      output:rule.out.id,attempted:0,produced:0,selected:0,caseIds:new Set()};
    rows.set(rule.id,row);
    return {...rule,apply(...daughters){row.attempted++;const value=rule.apply(...daughters);if(value!==undefined)row.produced++;return value;}};
  });
  const compiled=original({...g,phraseRules:counted});
  return {...compiled,parse(n,seeds){
    const chart=compiled.parse(n,seeds);active?.parses.push({...chart.metrics});
    const observed=new Set();
    const inspect=root=>{
      if(!root||observed.has(root))return;observed.add(root);
      const p=root.proof;
      if(p.kind==='lexical'){
        if(!ports.has(root.port)||!seeds.some(s=>s.port===root.port&&s.start===root.start&&s.end===root.end&&
            s.source===p.source&&s.producer===p.producer&&sameCarrier(s.value,root.value)))witnessError(root,'unissued lexical source/port/value/extent');
        if(!p.producer)witnessError(root,'actual original producer not stamped');return;
      }
      const r=rules.get(p.rule);
      if(!r||(r.kind==='observe'?'binary':r.kind)!==p.kind||r.out!==root.port){witnessError(root,'not a registered output');return;}
      const row=rows.get(r.id);row.selected++;row.caseIds.add(active.id);
      for(const boundary of r.scopes??[])for(const e of seeds)if(e.port===boundary&&
        ((root.start<e.start&&e.start<root.end&&root.end<e.end)||(e.start<root.start&&root.start<e.end&&e.end<root.end)))
        witnessError(root,'selected rule straddles original source enclosure');
      if(r.kind==='observe'){
        const body=p.left,cert=p.right;
        if(body.port!==r.input||cert.port!==r.evidence||cert.proof.kind!=='lexical'||body.start!==root.start||body.end!==root.end||
          cert.start>root.start||cert.end<root.end||((r.at==='exact'||r.at==='start')&&cert.start!==root.start)||
          ((r.at==='exact'||r.at==='end')&&cert.end!==root.end))witnessError(root,'unlicensed same-width observation or wrong endpoint');
        inspect(body);inspect(cert);
      }else if(p.kind==='unary'){
        if(p.input.port!==r.input||p.input.start!==root.start||p.input.end!==root.end)witnessError(root,'unary input/extent');
        inspect(p.input);
      }else{
        if(p.left.port!==r.left||p.right.port!==r.right||p.left.start!==root.start||p.left.end!==p.right.start||
          p.right.end!==root.end||p.left.start>=p.left.end||p.right.start>=p.right.end)witnessError(root,'binary inputs/adjacency/extent');
        inspect(p.left);inspect(p.right);
      }
    };
    return {...chart,best(port){const value=chart.best(port);if(value){active.completeReads++;inspect(value);}return value;},
      at(port,start,end){const result=chart.at(port,start,end);if(start===0&&end===n){for(const v of result)inspect(v);active.completeReads+=result.length;}return result;}};
  }};
}
await withObservedPublicKernel(process.argv[2]??'.',decorate,api=>{
  for(const [id,text,locale='en'] of controls){
    active={id,parses:[],completeReads:0};runs.push(active);
    try{api.parseSig(text,{locale});}catch(e){active.error=e.message;}
  }
});
console.log(JSON.stringify({declared:rows.size,selected:[...rows.values()].filter(r=>r.selected).length,
  operations:[...rows.values()].map(r=>({...r,caseIds:[...r.caseIds]})),runs,violations},null,2));
if(violations.length||!runs.some(x=>x.completeReads))process.exitCode=1;
