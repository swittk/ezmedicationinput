import {expect,it} from "vitest";
import {calculateTotalUnits,evaluateMedicationCondition,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src/index";
import {FhirPeriodUnit} from "../../src/types";
const query={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:5,durationUnit:FhirPeriodUnit.Day,durationValue:7,
 eventClock:{NOON:"12:00"},frequencyDefaults:{byFrequency:{"freq:2/d":["07:15","19:45"]}}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
function check(source:string,verify:(w:ReturnType<typeof wires>[number])=>void){for(const w of wires(parseSig(source))){verify(w);
 for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const fresh of wires(parseSig(label,{locale})))verify(fresh);}
}}
it.each(["Take 1 tablet twice daily on Tuesdays and Thursdays. Hold the morning dose on Tuesday if dizzy.",
 "รับประทาน 1 เม็ด วันละ 2 ครั้ง วันอังคารและวันพฤหัสบดี งดยามื้อเช้าวันอังคารถ้าเวียนศีรษะ"])("keeps the original qualified dose and tests its finding only at its selected visit: %s",s=>check(s,w=>{
 const [m]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(m.amounts?.[0]?.quantity?.value).toBe(1);expect(m.conditionTarget?.when).toContain("MORN");
 expect(m.conditionTarget?.excludedWeekdays).toEqual(["tue"]);expect(m.schedule?.recurrence?.clocks?.length??0).toBe(0);
 for(const active of [false,true]){const calls=new Set<string>();
 const opts={...query,evaluateCondition:(p:Parameters<typeof evaluateMedicationCondition>[0],at:string)=>{if(at<"2027-01-11")calls.add(at.slice(8,16));expect(p).toMatchObject({kind:"not",condition:{kind:"state",finding:{system:"http://snomed.info/sct",code:"404640003"}}});return evaluateMedicationCondition(p,{dizzy:active,dizziness:active,"เวียนศีรษะ":active});}};
 expect(nextDueDoses(w,opts).filter(at=>at<"2027-01-11").map(at=>at.slice(8,16))).toEqual(active?["05T19:45","07T07:15","07T19:45"]:["05T07:15","05T19:45","07T07:15","07T19:45"]);
 expect(calculateTotalUnits({dosage:w,...opts}).totalUnits).toBe(active?3:4);expect([...calls]).toEqual(["05T07:15"]);}
}));
it("keeps an undated selective hold visible for review without blocking an unrelated noon prescription",()=>check(
 "Take 2 capsules at noon daily. Take 1 tablet twice daily. Hold the evening dose if dizzy.",w=>{
 const [unrelated,affected]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(unrelated.amounts?.[0]?.quantity?.value).toBe(2);expect(unrelated.conditionTarget).toBeUndefined();
 expect(affected.amounts?.[0]?.quantity?.value).toBe(1);expect(affected.conditionTarget?.when).toContain("EVE");
 expect(affected.schedule).toBeUndefined();expect(affected.provisionalSchedule?.recurrence?.frequency).toBe(2);
 expect(nextDueDoses(w,query).map(a=>a.slice(8,16))).toEqual(["04T12:00","05T12:00","06T12:00","07T12:00","08T12:00"]);
}));
it.each(["Hold the morning bottle if dizzy.","Hold the morning dose at bedtime if dizzy."])("does not create a complete selectively authorized dose from %s",tail=>{
 const w=parseSig("Take 1 tablet twice daily. "+tail).meta.canonical.course!;
 expect(w.stages.flatMap(s=>s.administrations).filter(m=>m.conditionTarget?.when?.length)).toHaveLength(0);
});
