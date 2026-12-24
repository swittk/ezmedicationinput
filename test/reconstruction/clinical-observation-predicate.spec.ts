import {expect,it} from "vitest";
import {calculateTotalUnits,evaluateMedicationCondition,formatSig,importCanonicalCourse,nextDueDoses,getAdviceLocaleAdapter,registerAdviceLocaleAdapter,parseSig,toFhirR5Dosages,type MedicationCondition} from "../../src";
const base={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationUnit:"d" as const,durationValue:2};
function inputs(s:string,locale:"en"|"th"="en"){
 const initial=parseSig(s,{locale}),c=initial.meta.canonical.course!;
 const readings=[initial,...(["en","th"] as const).map(l=>parseSig(formatSig(c,"long",{locale:l,realizationMode:"normalized"}),{locale:l}))];
 return readings.flatMap(p=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(x=>structuredClone(x)));
}
it("the exact covered or authored observation, original comparator, scalar and optional unit jointly govern only their selected dose",()=>{
 for(const [s,locale,key,op,threshold,unit,lo,hi] of [
  ["Only if systolic blood pressure is no less than 90 mmHg, take 1 tablet at noon.","en","sbp","ge",90,"mmHg",0,2],
  ["ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ด ตอนเที่ยง.","th","sbp","lt",90,undefined,2,0],
  ["Take 1 tablet at noon only if glucose > 5.5 mmol/L.","en","glucose","gt",5.5,"mmol/L",0,2],
  ["Take 1 tablet at noon unless HR ≥ 55 bpm.","en","hr","ge",55,"bpm",2,0],
  ["Take 1 tablet at noon; Do not take if SBP < 90.","en","sbp","lt",90,undefined,0,2],
 ] as const){
  for(const input of inputs(s,locale)){
   const c=importCanonicalCourse(input),rx=c.stages.flatMap(s=>s.administrations).find(a=>a.amounts?.length)!;
   expect(rx.amounts[0].quantity).toMatchObject({value:1,unit:"tab"});expect(rx.asNeeded).not.toBe(true);
   const pred=rx.predicate?.kind==="not"?rx.predicate.condition:rx.predicate;
   expect(pred).toMatchObject({kind:"measurement",name:key,operation:op,value:threshold});if(unit)expect(pred).toMatchObject({unit});
   for(const [observation,count] of [[0,lo],[1000,hi]] as const){const query={...base,evaluateCondition:(p:MedicationCondition)=>evaluateMedicationCondition(p,{[key]:observation})};
    expect(calculateTotalUnits({...query,dosage:input}).totalUnits).toBe(count);expect(nextDueDoses(input,{...query,limit:2})).toHaveLength(count);
   }
  }
 }
});
it("an unspecified IOP clock stays missing and a conjunctually separate medication never acquires that measurement",()=>{
 for(const input of inputs("Instill 1 drop right eye only if IOP > 25.")){
  const a=importCanonicalCourse(input).stages.flatMap(s=>s.administrations).find(a=>a.amounts?.length)!;
  expect(a.amounts[0].quantity).toMatchObject({value:1});expect(a.predicate).toMatchObject({kind:"measurement",name:"iop",operation:"gt",value:25});
  expect(a.schedule?.recurrence?.clocks?.length??0).toBe(0);
  expect(()=>calculateTotalUnits({...base,dosage:input})).toThrow(/timing|frequency|dosing time/i);
 }
 for(const input of inputs("Only if IOP > 25, take 1 tablet at noon. Take 2 tablets at 08:00.")){
  const rows=importCanonicalCourse(input).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(rows[1].predicate).toBeUndefined();
  for(const [iop,expected] of [[25,4],[26,6]])expect(calculateTotalUnits({...base,dosage:input,evaluateCondition:p=>evaluateMedicationCondition(p,{iop})}).totalUnits).toBe(expected);
 }
});
it("does not invent missing variable, operand, measurement unit or observation as another drug administration",()=>{
 for(const s of ["Only if > 25, take 1 tablet at noon.","Only if IOP >, take 1 tablet at noon.","Only if take 1 tablet > 25, take 2 tablets at noon."]){
   const r=parseSig(s).meta.canonical.course!.stages.flatMap(s=>s.administrations);expect(r.some(a=>a.predicate?.kind==="measurement")).toBe(false);
 }
 for(const x of inputs("Take 1 tablet at noon only if axy > 25.")){
  const a=importCanonicalCourse(x).stages[0].administrations[0];expect(a.predicate).toMatchObject({kind:"measurement",name:"axy",value:25});
  expect(evaluateMedicationCondition(a.predicate!,{sbp:130})).toBeUndefined();
 }
});

it("only a completed original IF antecedent survives punctuation and it binds the next actual recipient once",()=>{
 for(const [source,key,match,other] of [
  ["If dizzy. Take 2 tablets at noon. Take 1 tablet at 08:00.","dizzy",true,false],
  ["If SBP < 90 mmHg. Take 2 tablets at noon. Take 1 tablet at 08:00.","sbp",80,100],
 ] as const){
  for(const dosage of inputs(source)){const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
   expect(rows[0].predicate).toBeDefined();expect(rows[1].predicate).toBeUndefined();
   for(const [v,sum] of [[match,6],[other,2]] as const)expect(calculateTotalUnits({...base,dosage,evaluateCondition:p=>{
    if(p.kind==="state"&&p.finding?.code==="404640003")return v===true;return evaluateMedicationCondition(p,{[key]:v});}}).totalUnits).toBe(sum);
  }
 }
 expect(parseSig("If blorz. Take 2 tablets at noon.").meta.canonical.course!.stages.flatMap(s=>s.administrations).flatMap(a=>a.amounts??[])).toHaveLength(0);
});

it("does not extrapolate a replacement measurement provider from a single lucky threshold",()=>{
 const stock=getAdviceLocaleAdapter("en"),medicationConditions={...stock.medicationConditions!,measurement:/^(x) (>) (1)$/iu};
 try{registerAdviceLocaleAdapter({...stock,medicationConditions});
  const r=parseSig("Only if SBP > 160, take 1 tablet at noon.").meta.canonical.course!.stages.flatMap(s=>s.administrations);
  expect(r.some(m=>m.predicate?.kind==="measurement")).toBe(false);
 }finally{registerAdviceLocaleAdapter(stock);}
});

it("a time series is not a spot measurement, an administration interval or a treatment stop",()=>{
 for(const phrase of ["during 2 days","over the last 2 days"]){
  for(const input of inputs("Give 5 mL every 6 hours if temperature is over 38 C "+phrase+". Take 2 tablets at noon.")){
   const rows=importCanonicalCourse(input).stages.flatMap(x=>x.administrations).filter(m=>m.amounts?.length);
   expect(rows.map(r=>r.amounts[0].quantity.value)).toEqual([5,2]);
   const [observed,other]=rows;expect(observed.predicate).toMatchObject({kind:"text",text:expect.stringContaining(phrase)});
   expect(evaluateMedicationCondition(observed.predicate!,{temperature:39})).toBeUndefined();
   expect(observed.schedule?.recurrence).toMatchObject({period:6,periodUnit:"h"});expect(observed.schedule?.recurrence?.courseLength).toBeUndefined();
   expect(other.predicate).toBeUndefined();expect(nextDueDoses(input,{...base,limit:2,evaluateCondition:()=>false}).map(d=>d.slice(11,16))).toEqual(["12:00","12:00"]);
  }
 }
});
