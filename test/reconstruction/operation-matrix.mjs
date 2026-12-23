// Independent *observed* operation matrix. Unsupported wording is not evidence for a rule.
// node test/reconstruction/operation-matrix.mjs <checkout>; errors in selected proof edges fail.
import {deepStrictEqual} from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import { withObservedPublicKernel } from './kernel-observer.mjs';
const controls=[
  ['paired-time','Take 1 tablet (at 08:00 and at 20:00) on Monday.'],
  ['paired-time-th','กิน 1 เม็ด (เวลา 08:00 และ เวลา 20:00) วันจันทร์','th'],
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
  ['weighted-divisor','Give 10 mg/kg/24h PO divided into 2 doses.'],
  ['compact-total','Take 600 mg/day in 3 divided doses.'],
  ['thai-total','รับประทาน 600 มก. ต่อวัน แบ่งเป็น 3 ครั้ง','th'],
  ['postposed-period','Give 100 mg at noon. Give 600 mg in 3 divided doses daily.'],
  ['bare-total-review','Take 600 mg/day'],['exact-ranged-period-opposite','Take 600 mg q6-8h in 3 divided doses.'],
  ['scope-th','กิน 1 เม็ด เวลา 08:00 และ (กิน 2 เม็ด ตอนเที่ยง หรือ กิน 3 เม็ด เวลา 20:00)']
];
const rows=new Map(),runs=[],violations=[];let active;
function witnessError(root,msg){violations.push([active?.id,root.port?.id,root.start,root.end,msg]);}
function decorate(original,g,{pairedRelations}){
  const ports=new Set(g.lexicalPorts),rules=new Map(g.phraseRules.map(r=>[r.id,r]));
  for(const rule of g.phraseRules){
    // The declaration itself is a key into compiled scope/series metadata.
    // Per-rule attempts are intentionally not estimated. Parse metrics contain actual totals.
    const pair=pairedRelations.get(rule),inputs=pair?[rule.input.id,pair.reverse.id,pair.stem.id,pair.link.id]:
      rule.kind==='unary'?[rule.input.id]:rule.kind==='observe'?[rule.input.id,rule.evidence.id]:[rule.left.id,rule.right.id];
    if(!rows.has(rule.id))rows.set(rule.id,{id:rule.id,kind:pair?'paired-series':rule.kind,inputs,output:rule.out.id,selected:0,caseIds:new Set()});
  }
  const compiled=original(g);
  return {...compiled,parse(n,seeds,...actualArguments){
    const chart=compiled.parse(n,seeds,...actualArguments);active?.parses.push({...chart.metrics});
    const observed=new Set();
    const inspect=root=>{
      if(!root||observed.has(root))return;observed.add(root);
      const p=root.proof;
      if(p.kind==='lexical'){
        if(!ports.has(root.port)||!seeds.some(s=>s.port===root.port&&s.start===root.start&&s.end===root.end&&
            s.source===p.source&&s.producer===p.producer&&s.producer===s.port&&(!p.vocabularyMatch||p.vocabularyMatch===(s.vocabularyMatch??s.source))))witnessError(root,'unissued lexical source/port/extent');
        if(!p.producer)witnessError(root,'actual original producer not stamped');return;
      }
      const r=rules.get(p.rule);
      const pair=r&&pairedRelations.get(r);
      if(!r||(pair?'paired-series':r.kind==='observe'?'binary':r.kind)!==p.kind||r.out!==root.port){witnessError(root,'not a registered output');return;}
      const row=rows.get(r.id);row.selected++;row.caseIds.add(active.id);
      for(const boundary of r.scopes??[])for(const e of seeds)if(e.port===boundary&&
        ((root.start<e.start&&e.start<root.end&&root.end<e.end)||(e.start<root.start&&root.start<e.end&&e.end<root.end)))
        witnessError(root,'selected rule straddles original source enclosure');
      if(pair){
        const open=p.demand,close=p.closing,path=p.selected(),row=open.proof.vocabularyMatch?.row;
        if(open.port!==r.input||close.port!==pair.reverse||open.proof.kind!=='lexical'||close.proof.kind!=='lexical'||
          !row||row!==close.proof.vocabularyMatch?.row||open.start!==root.start||open.end!==root.end||
          close.start!==root.start||close.end!==root.end||!path.length)witnessError(root,'unlicensed paired original enclosure');
        let end=root.start;
        for(const [i,d] of path.entries()){if(d.start!==end||d.port!==(i%2?pair.link:pair.stem))witnessError(root,'invalid paired original path');
          end=d.end;inspect(d);}
        if(end!==root.end)witnessError(root,'uncovered enclosure interior');
        inspect(open);inspect(close);
      }else if(r.kind==='observe'){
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
const checkout=resolve(process.argv[2]??'.'),dir=join(checkout,'docs/composition-migration'),claimed=new Map(),retired=new Map();
for(const file of readdirSync(dir))if(file.endsWith('.jsonl'))for(const line of readFileSync(join(dir,file),'utf8').split('\n')){if(!line.trim())continue;
 const e=JSON.parse(line);if(e.inventoryOnly)continue;
 for(const [field,target] of [['installedOps',claimed],['prototypeOps',retired]])for(const id of e[field]??[]){
   const records=target.get(id)??[];records.push({sourceClass:e.id,kind:e.relationKind,status:e.status,pending:e.pending});target.set(id,records);
 }}
const verify=process.argv.includes('--verify-observer');
const detached=p=>JSON.parse(JSON.stringify([p.meta.canonical.course,p.fhir,p.fhirNext]));
await withObservedPublicKernel(checkout,decorate,(api,plain)=>{
  for(const [id,text,locale='en'] of controls){
    active={id,parses:[],completeReads:0};runs.push(active);
    try{
      const observed=api.parseSig(text,{locale});
      if(verify&&['measured','measured-th','paired-time','paired-time-th'].includes(id)){
        const expected=plain.parseSig(text,{locale});
        deepStrictEqual(detached(observed),detached(expected),id+' native canonical/R5/R6');
        deepStrictEqual(api.toFhirR5Dosages(observed.fhir,observed.course),plain.toFhirR5Dosages(expected.fhir,expected.course),id+' strict R5');
        for(const l of ['en','th']){
          const opts={locale:l,realizationMode:'normalized'};
          deepStrictEqual(api.formatSig(observed.fhir,'long',opts),plain.formatSig(expected.fhir,'long',opts),id+' '+l+' label');
        }
        if(id.startsWith('paired-')&&![...rows.values()].some(r=>r.kind==='paired-series'&&r.caseIds.has(id)))
          throw Error('No genuine source-paired rule on '+id);
      }
    }catch(e){throw Error("Matrix probe failed: "+id,{cause:e});}
  }
},verify);
const missing=[...rows.keys()].filter(id=>!claimed.has(id));
const stale=[...claimed.keys()].filter(id=>!rows.has(id));
const inconsistent=[...claimed].filter(([,rr])=>rr.length!==1||rr.some(x=>!['primitive','transport','compound'].includes(x.kind)||x.kind==='compound'&&!x.pending)).map(([id])=>id);
const taxonomy={missing,stale,inconsistent,claimed:claimed.size,prototypeOnly:[...retired.keys()].filter(id=>!rows.has(id))};
console.log(JSON.stringify({taxonomy,declared:rows.size,selected:[...rows.values()].filter(r=>r.selected).length,
  operations:[...rows.values()].map(r=>({...r,classification:claimed.get(r.id)??[],caseIds:[...r.caseIds]})),runs,violations},null,2));
if(missing.length||stale.length||inconsistent.length||violations.length||!runs.some(x=>x.completeReads))process.exitCode=1;
