import {it,expect} from "vitest";
import {instructionConditionRetainsAuthoredQualifier} from "../../src/instruction-graph";
import {AdviceRelation} from "../../src/types";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDoses,toFhirR5Dosages} from "../../src";
const start="2027-01-04T00:00:00Z",week={from:start,orderedAt:start,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,eventClock:{MORN:"08:00",HS:"20:00"}};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(v=>JSON.parse(JSON.stringify(v)));
function* originals(text:string){for(const raw of wires(parseSig(text))){yield raw;for(const locale of ["en","th"] as const){
 const q=parseSig(formatSig(raw,"long",{locale,realizationMode:"normalized"}),{locale});
 expect(q.meta.leftoverText).toBeFalsy();yield* wires(q);
}}}
it("keeps both quantified positions on their actual weekday across detached labels, without suppressing the other weekday",()=>{
 for(const source of ["Take 1 tablet in the morning and at bedtime on Mondays and Thursdays, hold both doses on Monday if dizzy.",
  "Take 1 tablet at 08:00 and 20:00 on Mondays and Thursdays, hold both doses on Monday if dizzy."])
 for(const w of originals(source)){
  const a=importCanonicalCourse(w).stages[0].administrations[0];expect(a.conditionTarget).toMatchObject({quantifier:"both",excludedWeekdays:["mon"]});
  expect(a.amounts![0].quantity.value).toBe(1);expect(a.predicate).toBeUndefined();
  for(const allowed of [false,true]){
   const calls:string[]=[];const o={...week,dosage:w,evaluateCondition:(_:unknown,t:string)=>{calls.push(t);return allowed;}};
   expect(calculateTotalUnits(o).totalUnits).toBe(allowed?4:2);expect(calls).toHaveLength(2);expect(calls.every(t=>t.startsWith("2027-01-04"))).toBe(true);
   expect(nextDueDoses(w,{...o,limit:6}).filter(t=>t<"2027-01-11").map(t=>t.slice(8,16))).toEqual([...(allowed?["04T08:00","04T20:00"]:[]),"07T08:00","07T20:00"]);
  }
 }
});
it("requires the clinician to allocate a larger held amount only on its selected weekday, across detached English/Thai labels",()=>{
 for(const w of originals("รับประทาน 1 เม็ด ก่อนนอน วันจันทร์และวันพฤหัสบดี งดยา 2 เม็ด วันจันทร์ถ้าเวียนศีรษะ")){
  const a=importCanonicalCourse(w).stages[0].administrations[0];expect(a.amounts![0].quantity.value).toBe(1);expect(a.conditionTarget).toMatchObject({dose:{value:2,unit:"tab"},excludedWeekdays:["mon"]});
  expect(()=>calculateTotalUnits({...week,dosage:w,evaluateCondition:()=>false})).toThrowError(expect.objectContaining({code:"condition-allocation-unresolved"}));
  const thu="2027-01-07T00:00:00Z";let calls=0;
  expect(calculateTotalUnits({...week,from:thu,orderedAt:thu,durationValue:1,dosage:w,evaluateCondition:()=>{calls++;return false;}}).totalUnits).toBe(1);expect(calls).toBe(0);
 }
});
it("keeps the authored exception on its chosen arm even when another independently measured alternative follows the enclosure",()=>{
 for(const w of originals("(Take 1 tablet at 08:00 on Monday and Thursday; hold 1 tablet on Monday if dizzy) or take 2 tablets at 20:00.")){
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),a=rows.find(x=>x.amounts?.[0].quantity.value===1)!,b=rows.find(x=>x.amounts?.[0].quantity.value===2)!;
  expect(a.conditionTarget?.excludedWeekdays).toEqual(["mon"]);expect(b.conditionTarget).toBeUndefined();expect(b.predicate).toBeUndefined();
  for(const [m,want] of [[a,1],[b,14]] as const){const c=m.choice!;expect(c).toBeTruthy();const o={...week,dosage:w,alternativeChoices:{[c.groupId]:c.branchId},evaluateCondition:()=>false};expect(calculateTotalUnits(o).totalUnits).toBe(want);}
 }
});
it("translates the original whole registered IF+finding, but not a different imported lead or a partial selected predicate",()=>{
 const src="ห้ามกิน 3 เม็ดเมื่อเวียนศีรษะ. กิน 1 เม็ดตอนเที่ยง";
 const x=parseSig(src),g=x.meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!,r=g.relations![0];
 expect(instructionConditionRetainsAuthoredQualifier(r as Parameters<typeof instructionConditionRetainsAuthoredQualifier>[0],"th","en")).toBe(false);
 const extra={...r,text:r.text+"ต่อเนื่อง",span:{start:r.span!.start,end:r.span!.end+"ต่อเนื่อง".length}};
 const foreign={...r,kind:AdviceRelation.Unless};
 for(const edge of [extra,foreign])expect(instructionConditionRetainsAuthoredQualifier(edge as Parameters<typeof instructionConditionRetainsAuthoredQualifier>[0],"th","en")).toBe(true);
 for(const w of originals(src)){
  const ms=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(ms.flatMap(m=>m.amounts?.map(a=>a.quantity.value)??[])).toEqual([1]);
  expect(ms.flatMap(m=>m.syntax?.instructionGraph?.relations??[]).find(e=>e.kind==="if")?.condition).toMatchObject({coding:{code:"404640003"}});
 }
});

it.each(["Take 1 tablet daily. Hold on Friday if pulse <60.","Take 1 tablet daily. Hold the medication on Friday if pulse <60."])("an original suspension with a complete calendar targets the previous medicine only at that weekday: %s",source=>{
 for(const w of originals(source)){
  const [m]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(m.amounts?.[0].quantity.value).toBe(1);expect(m.conditionTarget?.excludedWeekdays).toEqual(["fri"]);
  expect(m.conditionTarget?.condition).toMatchObject({kind:"not",condition:{kind:"measurement",operation:"lt",value:60}});
  for(const allowed of [true,false]){const at=new Set<string>();
   expect(calculateTotalUnits({...week,dosage:w,evaluateCondition:(_:unknown,t:string)=>{at.add(t.slice(0,10));return allowed;}}).totalUnits).toBe(allowed?7:6);
   expect([...at]).toEqual(["2027-01-08"]);}
 }
});
it.each(["Hold the bottle if dizzy.","Hold the bottle on Friday if dizzy.","Hold your breath for 5 seconds if dizzy.","Hold the inhaler at 20:00 if dizzy."])("a bare physical head, unrelated object or duration cannot inherit an independently prescribed amount: %s",tail=>{
 const m=parseSig("Take 1 tablet daily. "+tail).meta.canonical.course!.stages.flatMap(s=>s.administrations);
 expect(m.some(a=>a.conditionTarget||a.predicate)).toBe(false);
});
