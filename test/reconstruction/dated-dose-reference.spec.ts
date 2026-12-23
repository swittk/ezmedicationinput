import {it,expect} from "vitest";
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
