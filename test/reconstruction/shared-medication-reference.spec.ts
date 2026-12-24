import {expect,it} from "vitest";
import {calculateTotalUnits,evaluateMedicationCondition,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
import type {MedicationConditionEvaluator} from "../../src/types";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",durationValue:7,durationUnit:"d" as const,timeZone:"UTC",limit:2,
 frequencyDefaults:{byFrequency:{"freq:2/d":["07:15","19:45"]},byCode:{BID:["09:30","16:30"]}}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
function reopen(source:string,verify:(w:ReturnType<typeof wires>[number])=>void){for(const w of wires(parseSig(source))){verify(w);
 for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const cold of wires(parseSig(label,{locale})))verify(cold);}
}}
it.each([
 ["Take 1 tablet twice daily on Thursdays or Tuesdays. Hold the morning dose on Tuesday if dizzy.",1,false],
 ["Take 2 capsules twice daily on Tuesdays or Thursdays, hold both doses on Tuesday if dizzy.",2,true],
 ["รับประทาน 2 แคปซูล วันละ 2 ครั้ง วันอังคารหรือวันพฤหัสบดี งดยามื้อเช้าวันอังคารถ้าเวียนศีรษะ",2,false]
] as const)("only the named day of the one measured source is qualified: %s",(source,amount,both)=>reopen(source,w=>{
 const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m).toHaveLength(2);
 expect(()=>nextDueDoses(w,q)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
 expect(new Set(m.map(x=>x.choice?.groupId)).size).toBe(1);expect(new Set(m.map(x=>x.choice?.branchId)).size).toBe(2);
 for(const member of m){
  const day=member.schedule?.recurrence?.dayOfWeek;expect(day).toHaveLength(1);const onTue=day![0]==="tue";
  expect(day).toEqual(onTue?["tue"]:["thu"]);expect(member.amounts?.[0].quantity?.value).toBe(amount);
  expect(member.conditionTarget?.excludedWeekdays).toEqual(onTue?["tue"]:undefined);
  if(onTue&&!both)expect(member.conditionTarget?.when).toContain("MORN");
  for(const active of [true,false]){const calls=new Set<string>(),evaluateCondition:MedicationConditionEvaluator=(c,at)=>{
   if(at<"2027-01-11")calls.add(at.slice(8,16));return evaluateMedicationCondition(c,{dizzy:active,dizziness:active,"เวียนศีรษะ":active});
  };const opt={...q,evaluateCondition,alternativeChoices:{[member.choice!.groupId]:member.choice!.branchId}};
  const due=nextDueDoses(w,opt).filter(t=>t<"2027-01-11").map(t=>t.slice(8,16));
  expect(due).toEqual(onTue?active?both?[]:["05T19:45"]:["05T07:15","05T19:45"]:["07T07:15","07T19:45"]);
  expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(due.length*amount);
  expect([...calls]).toEqual(onTue?both?["05T07:15","05T19:45"]:["05T07:15"]:[]);
  }
 }
}));
it("retains the authored negative instruction without inventing a Tuesday on either disjoint schedule",()=>reopen(
 "Take 1 tablet twice daily on Mondays or Thursdays. Hold the morning dose on Tuesday if dizzy.",w=>{
 const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.map(x=>x.schedule?.recurrence?.dayOfWeek?.[0])).toEqual(["mon","thu"]);
 for(const a of m){expect(a.conditionTarget).toBeUndefined();expect(a.syntax?.instructionGraph?.actions?.some(v=>v.predicate.semanticClass==="withhold-administration"&&v.predicate.semanticComponents?.some(c=>c.coding.system==="http://snomed.info/sct"&&c.coding.code==="421139008"))).toBe(true);
 const opt={...q,alternativeChoices:{[a.choice!.groupId]:a.choice!.branchId},evaluateCondition:()=>{throw Error("disjoint weekday was consulted");}};
 expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(2);}
}));
it("two full prescriptions cannot manufacture one shared original medication for an elided target",()=>{
 const m=importCanonicalCourse(parseSig("Take 1 tablet twice daily on Tuesdays or take 2 capsules twice daily on Tuesdays. Hold the morning dose on Tuesday if dizzy.").fhirNext).stages.flatMap(s=>s.administrations);
 expect(m.some(a=>a.conditionTarget!==undefined)).toBe(false);
 expect(m.some(a=>a.schedule&&!a.provisionalSchedule)).toBe(false);
});
