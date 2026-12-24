import {anatomicalLengths,anatomicalSource,intervalLengths,intervalSource,partitiveLengths,partitiveSource} from "../reconstruction/geometry-cohort-sources";
import {checkLexicalWork as checkAnatomicalSourceWork} from "../../src/composition/lexical-equations";
import {hardBoundaryPort} from "../../src/composition/grammar/program/terminal";
import {unary} from "../../src/composition/kernel";
import {cycleSource} from "../reconstruction/stock-authoring-cases";
import {calendarExceptionLengths,calendarExceptionCase,requiredRelativeLengths,requiredRelativeChain,unmeasuredTreatmentCases} from "../reconstruction/stock-authoring-cases";
import {expect,it} from "vitest";
import {boundedPort,checkBoundedGrammar} from "../../src/composition/bounded";
import {families,install,inspectConfigured} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {TimeSlot} from "../../src/composition/grammar/temporal/values";
import {standingTime} from "../../src/composition/grammar/temporal/intersection";
import {ParserState} from "../../src/parser-state";import {tokenize} from "../../src/parser";
import {medicationGrammarFamilies} from "../../src/composition/language-families";
import {resolvedMedicationSourceLocale} from "../../src/locale-detection";
import type {CompositionSourceContext} from "../../src/composition/source-context";
import {recipientSourceEnvelope} from "../reconstruction/recipient-source-envelope";
import {fringeLengths,fringe,measuredExclusion,unrelatedExclusion,unmeasuredExclusion,exclusionLengths,exclusions,mixedCare,careLengths,careSeries} from "../reconstruction/stock-authoring-cases";

// Stock authoring runs once per actual configuration, isolated from custom and
// deliberately invalid registries. Every test still materializes its own original
// tape; support reports from other inputs are never replayed as evidence.
const prepare=inspectConfigured(families),withExtensions=inspectConfigured(families,medicationGrammarFamilies);
// The original pivot and disjoint fixtures explicitly install stock only. The
// other source fixtures inspect the public registry. Share implementation only
// while there really are no extra declared productions for this source locale.
const publicSource=(ctx:CompositionSourceContext)=>medicationGrammarFamilies(resolvedMedicationSourceLocale(ctx.state.input,ctx.options)).length
 ?withExtensions(ctx):prepare(ctx);
const baseGrammar={lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)};
let base:ReturnType<typeof checkBoundedGrammar>|undefined;
const defaultCertificate=()=>base??=checkBoundedGrammar(baseGrammar);
function source(text:string){const tokens=tokenize(text,{});return {tokens,ctx:{state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]}};}
it("bounds every real fixed-split standing-time row on the same complete installed tape as its cold parse, with six different original geometries",()=>{
 const cases=[
  "Take 2 tablets.",
  "Take 1 tablet at 08:00 once daily on Monday for 5 days.",
  "Take 1 tablet at 08:00 or at 20:00.",
  "Do not take 3 tablets at 08:00. Take 1 tablet at noon.",
  "Take 2 tablets daily, maximum 3 tablets per day.",
  "Take 2 tablets daily, maximum 3 "+"of ".repeat(51)+"tablets per day.",
  "กิน 1 เม็ด ตอนเที่ยง."
 ];for(const text of cases){const {tokens,ctx}=source(text), original=prepare(ctx),cert=original.certificate(),measured=original.chart(),reference=prepare(ctx).chart(),n=tokens.length;
  expect(cert.supported,text).toBe(true);
  const row=cert.rows.find(r=>r.id==="time.independent-slot-union")!;
  const starts=Array(n+1).fill(0) as number[],ends=starts.slice();
  for(let i=0;i<n;i++)for(let j=i+1;j<=n;j++){
   const found=measured.at(standingTime,i,j).length;starts[i]+=found;ends[j]+=found;
   expect(reference.at(standingTime,i,j).length).toBe(found);
  }
  expect(Math.max(...starts),text).toBeLessThanOrEqual(Number(row.rightBucket));
  expect(Math.max(...ends),text).toBeLessThanOrEqual(Number(row.leftBucket));
  expect(measured.best(completedUtterance),text).toBeDefined();
  expect(measured.best(completedUtterance)?.score).toBe(reference.best(completedUtterance)?.score);
 }
});

it("proves input bounds through one authentic installed source tape without parsing to estimate them",()=>{
 function inspect(raw:string){const tokens=tokenize(raw,{}),ctx={state:new ParserState(raw,tokens),tokens,limit:tokens.length,dateSpans:[]};
  const original=prepare(ctx),cert=original.certificate(),run=original.chart([completedUtterance]);
  expect(cert.supported).toBe(true);expect(run.best(completedUtterance)).toBeDefined();
  const row=cert.rows.find(r=>r.id==="time.independent-slot-union")!;
  const masks=new Set<number>();
  for(let i=0;i<tokens.length;i++)for(let j=i+1;j<=tokens.length;j++)
   for(const fact of run.at(standingTime,i,j))masks.add(fact.value.slots);
  return {masks,factor:Number(row.pairFactor),work:row.disjointWork,e:cert.disjointExtentEvidence.find(x=>x.port==="time.standing-valences"&&x.direction==="start")!};}
 expect(inspect("Take 2 tablets.").factor).toBe(0);
 const multi=inspect("Take 1 tablet at 08:00 once daily on Monday for 5 days.");
 const roles=[TimeSlot.Clock,TimeSlot.Cadence,TimeSlot.Calendar,TimeSlot.Course],occupied=roles.reduce((m,k)=>m|k,0);
 for(const role of roles)expect(multi.masks.has(role)).toBe(true);
 for(const mask of multi.masks)expect(mask & ~occupied).toBe(0);
 // The original source vocabulary also offers the governor "on", a number
 // and a civil unit. A pre-chart proof can charge the Start/End slots of a
 // governed indexed day; the actual grammar must still require adjacency.
 const possibleRoles=[...roles,TimeSlot.Start,TimeSlot.End];
 expect(multi.e.nonemptyConfigurations).toBeGreaterThanOrEqual(multi.masks.size);
 expect(multi.e.nonemptyConfigurations).toBeLessThanOrEqual(2**possibleRoles.length-1);
 const indexed=inspect("Take 1 tablet on day 5.");
 expect(indexed.masks.has(TimeSlot.Start|TimeSlot.End)).toBe(true);
 const original=inspect("Take 2 tablets daily, maximum 3 tablets per day.");
 const long=inspect("Take 2 tablets daily, maximum 3 "+"of ".repeat(120)+"tablets per day.");
 expect(original.e.variableAtoms).toHaveLength(1);expect(long.factor).toBe(original.factor);
 // The repeated partitive cannot introduce another timing role. The
 // original cadence is the only fixed-side posting compatible with the
 // variable maximum; a side-independent aggregate factor need not be 16.
 expect(original.work).toMatchObject({sourceSafeRows:1,charge:"leftRows+rightRows"});
 expect(long.work).toEqual(original.work);
});

it("packs the product recipient on its true original owner, not every unrelated Action facet",()=>{
 const g=baseGrammar,c=defaultCertificate(),r=c.rows.find(r=>r.id==="product.fill-open-recipient")!;
 expect(Number(r.pairFactor)).toBeLessThanOrEqual(recipientSourceEnvelope(g,c).upper);
 expect(r.rightBucket).toBe(r.pairFactor);
});

it("certifies the exact full installed source tapes used by the temporal-fringe, locative-exclusion and care-sequence fixtures",()=>{
 for(const text of [...fringeLengths.map(n=>fringe(n).text),...measuredExclusion,...unrelatedExclusion,...unmeasuredExclusion,
  ...exclusionLengths.map(exclusions),...mixedCare.map(c=>c[0])]){
  expect(publicSource(source(text).ctx).certificate().supported,text).toBe(true);
 }
});
it("admits the two roles only from their registered opposing source buckets",()=>{
 const proof=defaultCertificate();expect(proof.supported).toBe(true);
 for(const n of careLengths){const text=careSeries(n),c=publicSource(source(text).ctx).certificate();
  const rows=c.rows.filter(r=>r.id==="procedure.explicit-mixed-link"||r.id==="procedure.mixed-events");
  expect(rows).toHaveLength(2);for(const r of rows)expect(Number(r.pairFactor)).toBeLessThanOrEqual(Number(proof.rows.find(a=>a.id===r.id)!.pairFactor));
 }
});
it("certifies the full original negative-list registry and reports its posting factors",()=>{
 const g=defaultCertificate();expect(g.supported).toBe(true);
 console.log("negative-list posting factors",g.rows.filter(r=>r.id.startsWith("directive-scope.negative-list")&&r.pairFactor).map(r=>[r.id,r.pairFactor]));
});

it("certifies finding and polarity joins from immutable original vocabulary rather than an asserted maximum",()=>{
  const receipt=defaultCertificate();expect(receipt.supported).toBe(true);
  for(const id of ["directive-scope.condition","directive-scope.explicit-negative-head"]){
    const r=receipt.rows.find(x=>x.id===id)!;expect(r.issues).toEqual([]);
    const density=id.endsWith("condition")?r.rightBucket:r.leftBucket;
    expect(Number(density)).toBeGreaterThan(0);expect(Number.isFinite(Number(density))).toBe(true);
  }
});
it("certifies the original monthly calendar and maximum on the whole configured grammar",()=>{
 const opts={locale:"en",datePolicy:{referenceDate:"2027-01-01"}};
 const input="Take 1 tablet on days 1 to 5 of every month twice daily, maximum 3 tablets per day.";
 const tokens=tokenize(input,opts),ctx={state:new ParserState(input,tokens),options:opts,tokens,limit:tokens.length,dateSpans:[]};
 expect(prepare(ctx).certificate().supported).toBe(true);
});

it("certifies each complete closed calendar-exception tape with the original ceiling",()=>{
 for(const n of calendarExceptionLengths){
  const {source:text,options}=calendarExceptionCase(n),tokens=tokenize(text,options);
  const cert=publicSource({state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[],options}).certificate();
  expect(cert.supported,text).toBe(true);const row=cert.rows.find(r=>r.id==="calendar.time-with-closed-exception");expect(row).toBeTruthy();expect(Number(row?.pairFactor)).toBe(1);
 }
});
it("certifies each complete tape of independent required relative prescriptions",()=>{
 for(const n of requiredRelativeLengths)expect(publicSource(source(requiredRelativeChain(n)).ctx).certificate().supported).toBe(true);
});
it("certifies each actual unmeasured treatment tape without supplying an amount",()=>{
 for(const [text] of unmeasuredTreatmentCases)expect(publicSource(source(text).ctx).certificate().supported,text).toBe(true);
});
it("certifies the finite original selected-dose reference and adjacent antecedent",()=>{
 const g=defaultCertificate();
 expect(g.supported).toBe(true);
 for(const id of ["directive-reference.original-dose-object","directive-reference.adjacent-antecedent","directive-reference.bind-selected-dose"]){const row=g.rows.find(r=>r.id===id)!;expect(row.issues).toEqual([]);expect(Number.isFinite(Number(row.pairFactor))).toBe(true);}
});
it("prospective source incidence is bounded by actual eligible footprints, not opposing arbitrary lengths",()=>{
 let reference:number[]|undefined;
 for(const n of [1,32,128]){const source="From 5 Jan 2027 take 1 tablet daily until 9 Jan 2027 maximum 3 "+"of ".repeat(n)+"tablets per day.",options={locale:"en"};
 const tokens=tokenize(source,options),ctx={tokens,state:new ParserState(source,tokens),limit:tokens.length,dateSpans:[],options},prepared=publicSource(ctx),o={sourceCertificate:prepared.certificate(),chart:prepared.chart([completedUtterance])};
 const rows=o.sourceCertificate!.rows.filter(r=>r.id==="time.action-selects-left-roles"||r.id==="time.action-complementary-right-roles");const factors=rows.map(r=>Number(r.pairFactor));expect(factors).toHaveLength(2);for(const [index,factor] of factors.entries()){expect(factor).toBeGreaterThan(0);expect(factor).toBeLessThanOrEqual([3,1160][index]);} if(reference)expect(factors).toEqual(reference);else reference=factors;
 expect(o.sourceCertificate!.supported).toBe(true);expect(o.chart.best(completedUtterance)?.value.members.some(a=>a.administration)).toBe(true);}
});


it("derives its seam width, original demand and per-start posting bounds from each actual installed input",()=>{
  const report=defaultCertificate(),ss=report.rows.filter(x=>x.id.startsWith("time.paired-series/"));expect(report.supported).toBe(true);expect(ss).toHaveLength(4);
  for(const r of ss){expect(r.series?.demandsPerStart).toBe(1);expect(r.series?.demandsPerEnd).toBe(1);expect(Number(r.series?.stemWidth)).toBeGreaterThan(0);expect(Number(r.series?.stemPerStart)).toBeGreaterThan(0);expect(Number(r.series?.linkPerStart)).toBeGreaterThan(0);}
 });

it("certifies source incidence for the actual course receiver and both original slots in the replay argument",()=>{
 const original=prepare(source(cycleSource).ctx);
 expect(original.certificate().supported).toBe(true);expect(original.chart([completedUtterance]).best(completedUtterance)).toBeDefined();
});
it("certifies the original scalar same-method receiving relation",()=>{
 const cert=defaultCertificate(),binding=cert.rows.find(r=>r.id==="directive-reference.same-licensed-method")!;
 expect(cert.supported).toBe(true);expect(binding.issues).toEqual([]);expect(Number.isFinite(Number(binding.pairFactor))).toBe(true);
});

it("refuses an uncertified extra rule at the same entry used to install the live grammar",()=>{
  const port=hardBoundaryPort,out=boundedPort<{},number>("test.tainted",{});
  expect(()=>install([...families,{lexicalPorts:[],phraseRules:[
    unary({id:"test.undeclared-admission",input:port,out,apply:()=>({}),realize:()=>1})
  ]}])).toThrow(/Uncertified composition registry/);
  expect(defaultCertificate().supported).toBe(true);
});

it("certifies the full registered period and divisor joins on the actually selected amount",()=>{
  const cert=defaultCertificate();
  for(const id of ["quantity.period-before-divisor","quantity.period-after-divisor","quantity.period-divides-amount","quantity.compact-total-divisor"]){
    const row=cert.rows.find(r=>r.id===id)!;
    expect(row.issues).toEqual([]);expect(row.leftBucket==="unbounded"&&row.rightBucket==="unbounded").toBe(false);
  }
});
it("certifies the true classified divisor and the complete code-switched original calendar sources",()=>{
 const proof=defaultCertificate();expect(proof.supported).toBe(true);expect(proof.rows.find(r=>r.id==="division.discharge-classifier")!.issues).toEqual([]);
 for(const [date,dateOrder] of [["Oct 5 2026","MDY"],["06/10/2026","MDY"],["06/10/2026","DMY"]] as const){
  const text="รับประทาน 1 เม็ด on "+date+" เวลา 08:00",options={locale:"en-US",datePolicy:{referenceDate:"2026-09-27",dateOrder}};
  const tokens=tokenize(text,options),ctx={state:new ParserState(text,tokens),tokens,options,limit:tokens.length};
  expect(publicSource(ctx).certificate().supported).toBe(true);
 }
});

it("certifies actual anatomical vocabulary and constant source incidence across remote independent recipients",()=>{
 for(const p of checkAnatomicalSourceWork(baseGrammar).ports.filter(p=>p.id.startsWith("anatomy."))){
  expect(p.issues).toEqual([]);expect(p.activeProjectionSteps).toBeGreaterThan(0);
 }
 let prev:string|undefined;
 for(const n of anatomicalLengths){
  const cert=prepare(source(anatomicalSource(n)).ctx).certificate();expect(cert.supported).toBe(true);
  const factor=cert.rows.find(r=>r.id==="anatomy.locate-known-anatomy")?.pairFactor;expect(Number(factor)).toBeGreaterThan(0);
  if(n>=4)expect(factor).toBe(prev);prev=factor;
 }
});
it("preserves measured-quantity source fanout across contiguous intervals and arbitrarily long authored partitives",()=>{
 function factor(text:string){const cert=prepare(source(text).ctx).certificate();expect(cert.supported).toBe(true);
  const q=cert.rows.find(r=>r.id==="action.discharge-measured-quantity")!,t=cert.rows.find(r=>r.id==="time.independent-slot-union")!;
  expect(q.pairFactor).toBeDefined();expect(t.pairFactor).toBeDefined();return q.pairFactor;}
 let prev:string|undefined;
 for(const n of intervalLengths){const next=factor(intervalSource(n));if(n>=4)expect(next).toBe(prev);prev=next;}
 prev=undefined;
 for(const n of partitiveLengths){const next=factor(partitiveSource(n));if(prev!==undefined)expect(next).toBe(prev);prev=next;}
});
