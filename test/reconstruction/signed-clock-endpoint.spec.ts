import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses,evaluateMedicationCondition} from "../../src";
const epoch="2027-01-04T00:00:00Z",q={from:epoch,orderedAt:epoch,timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
it.each([
 ["Take 1 tablet at 8 AM and 8 PM. If dizzy, do not take the dose until 10 PM.","22:00:00","take"],
 ["Take 1 tablet at 8 AM and 8 PM. Hold the dose until 8 PM if dizzy.","20:00:00","hold"],
 ["Take 1 tablet at 8 AM and 8 PM. If dizzy, hold until 8 PM.","20:00:00","hold"],
 ["รับประทาน 1 เม็ด เวลา 08:00 และ 20:00 น. ถ้าเวียนศีรษะ ห้ามรับประทานยาจนถึงเวลา 20:00 น.","20:00:00","take"]
] as const)("preserves the conditioned local endpoint on its signed Action: %s",(source,end,method)=>{
 function check(w:any,label:string){
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const meds=a.filter(m=>m.amounts?.length);expect(meds,label).toHaveLength(1);
  expect(meds[0].amounts[0].quantity,label).toMatchObject({value:1,unit:"tab"});
  expect(meds[0].schedule?.recurrence?.clocks,label).toEqual(["08:00:00","20:00:00"]);
  expect(meds[0].predicate,label).toBeUndefined();
  expect(meds[0].conditionTarget,label).toMatchObject({allocationUnresolved:true,durationBounded:true,condition:{kind:"not",condition:{finding:{code:"404640003"}}}});
  expect(meds[0].conditionTarget?.timeOfDay,label).toBeUndefined();
  const clockFrame=a.flatMap(m=>m.syntax?.instructionGraph?.actions??[]).find(f=>f.args.some(x=>x.relation==="until"&&x.normalized===end));
  expect(clockFrame,label).toBeDefined();if(method==="take")expect(clockFrame?.polarity,label).toBe("negate");else expect(clockFrame?.predicate.semanticClass,label).toBe("withhold-administration");
  const evalD=(value:boolean)=>(c:Parameters<typeof evaluateMedicationCondition>[0])=>{const p=c.kind==="not"?c.condition:c;return evaluateMedicationCondition(c,p.kind==="state"?{[p.name]:value}:{});};
  expect(calculateTotalUnits({...q,dosage:w,evaluateCondition:evalD(false)}).totalUnits,label).toBe(14);
  expect(nextDueDoses(w,{...q,limit:2,evaluateCondition:evalD(false)}),label).toEqual(["2027-01-04T08:00:00+00:00","2027-01-04T20:00:00+00:00"]);
  for(const evaluateCondition of [evalD(true),undefined])
   expect(()=>calculateTotalUnits({...q,dosage:w,evaluateCondition}),label).toThrowError(expect.objectContaining({code:"condition-allocation-unresolved"}));
 }
 const seen=new Set<string>();for(const w of wires(parseSig(source))){check(w,source);for(const locale of ["en","th"]as const){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(seen.has(label))continue;seen.add(label);
  for(const cold of wires(parseSig(label,{locale})))check(cold,label);
 }}
});
