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

it("an open measured owner conserves its IF across prospective time, excluding a spot reading from a patient observation window",()=>{
 for(const input of inputs("Give 5 mL every 6 hours if temperature is over 38 C for the next 2 days.")){
  const [member]=importCanonicalCourse(input).stages.flatMap(s=>s.administrations);
  expect(member.amounts[0].quantity).toMatchObject({value:5,unit:"mL"});expect(member.predicate).toMatchObject({kind:"measurement",name:"temperature",operation:"gt",value:38,unit:"C"});
  expect(member.schedule?.recurrence).toMatchObject({period:6,periodUnit:"h",courseLength:{value:2}});
  for(const [temperature,units] of [[38,0],[39,40]])expect(calculateTotalUnits({...base,durationValue:4,dosage:input,evaluateCondition:p=>evaluateMedicationCondition(p,{temperature})}).totalUnits).toBe(units);
 }
 for(const input of inputs("Take 1 tablet q6h if systolic BP is above 100 and below 150 for the next 2 to 3 days.")){
  const [a]=importCanonicalCourse(input).stages.flatMap(s=>s.administrations);
  expect(a.predicate).toMatchObject({kind:"all",conditions:[{kind:"measurement",name:"sbp",operation:"gt",value:100},{kind:"measurement",name:"sbp",operation:"lt",value:150}]});
  expect(a.schedule?.recurrence?.courseLengthRange).toMatchObject({low:{value:2},high:{value:3}});
 }
});
it("a clinical guard and Need are two independently selected qualifications of the same medication",()=>{
 for(const s of ["Take 1 tablet q6h if dizzy as needed for pain.","Take 1 tablet q6h as needed for pain if dizzy."]){
  for(const input of inputs(s)){
   const a=importCanonicalCourse(input).stages[0].administrations[0];expect(a.amounts[0].quantity.value).toBe(1);expect(a.asNeeded).toBe(true);
   expect(a.predicate).toMatchObject({kind:"state",finding:{code:"404640003"}});
   expect(a.schedule?.recurrence).toMatchObject({period:6,periodUnit:"h"});
   expect(calculateTotalUnits({...base,dosage:input,evaluateCondition:()=>false}).totalUnits).toBe(0);
  }
 }
});

it("a registered prospective course governor spans the current treatment only; an actual subsequent phase receives its own duration",()=>{
 for(const [s,conditional] of [
  ["รับประทาน 5 มล. ทุก 6 ชั่วโมง ต่ออีก 2 วัน",false],
  ["รับประทาน 5 มล. ทุก 6 ชั่วโมง ถ้าไข้สูงกว่า 38 องศา ต่ออีก 2 วัน",true],
 ] as const)for(const input of inputs(s,"th")){
   const [m]=importCanonicalCourse(input).stages.flatMap(x=>x.administrations);expect(m.amounts[0].quantity).toMatchObject({value:5,unit:"mL"});
   expect(m.schedule?.recurrence).toMatchObject({period:6,periodUnit:"h",courseLength:{value:2}});
   if(conditional)expect(m.predicate).toMatchObject({kind:"measurement",name:"ไข้",operation:"gt",value:38});else expect(m.predicate).toBeUndefined();
   for(const [temperature,units] of [[38,conditional?0:40],[39,40]])expect(calculateTotalUnits({...base,durationValue:5,dosage:input,evaluateCondition:p=>evaluateMedicationCondition(p,{"ไข้":temperature})}).totalUnits).toBe(units);
 }
 for(const input of inputs("Take 1 tablet at noon for 2 days then take 2 tablets at noon for another 3 days.")){
   const c=importCanonicalCourse(input),measured=c.stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
   expect(measured.map(a=>[a.amounts[0].quantity.value,a.schedule?.recurrence?.courseLength?.value])).toEqual([[1,2],[2,3]]);
   expect(calculateTotalUnits({...base,durationValue:6,dosage:input}).totalUnits).toBe(8);
 }
});
it("a clinical condition never offers an unconditional dose to a subsequent implicit Repeat",()=>{
 for(const input of inputs("Take 1 tablet q6h only if dizzy. Repeat every 6 hours twice.")){
  const meds=importCanonicalCourse(input).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(meds).toHaveLength(1);expect(meds[0].predicate).toMatchObject({kind:"state",finding:{code:"404640003"}});
  expect(calculateTotalUnits({...base,dosage:input,evaluateCondition:()=>false}).totalUnits).toBe(0);
 }
});

it("a declared overt consequent, with an optional addressee and modality, never leaks into the next prescription",()=>{
 for(const [text,modal] of [["then take",undefined],["then you take",undefined],["then you should take","should"],["then you may take","may"]] as const){
  for(const input of inputs("If SBP > 160 and heart rate >60 "+text+" 1 tablet at noon. Take 2 tablets at 08:00.")){
   const rows=importCanonicalCourse(input).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
   expect(rows.map(m=>m.amounts[0].quantity.value)).toEqual([1,2]);expect(rows[1].predicate).toBeUndefined();
   expect(rows[0].predicate).toMatchObject({kind:"all",conditions:[{kind:"measurement",operation:"gt",value:160},{kind:"measurement",operation:"gt",value:60}]});
   if(modal)expect(rows[0].syntax?.instructionGraph?.actions?.some(f=>f.modality===modal)).toBe(true);
   for(const [sbp,hr,expected] of [[160,70,4],[170,60,4],[170,70,6]]){
    expect(calculateTotalUnits({...base,dosage:input,evaluateCondition:p=>evaluateMedicationCondition(p,{sbp,"heart rate":hr,hr})}).totalUnits).toBe(expected);
   }
  }
 }
 for(const input of inputs("If SBP >160 then after breakfast."))expect(importCanonicalCourse(input).stages.flatMap(s=>s.administrations).flatMap(a=>a.amounts??[])).toHaveLength(0);
 for(const input of inputs("If dizzy do not drive. Then you take 1 tablet at noon.")){
  const a=importCanonicalCourse(input).stages.flatMap(s=>s.administrations);
  expect(a.filter(m=>m.amounts?.length).map(m=>[m.amounts[0].quantity.value,m.predicate])).toEqual([[1,undefined]]);
  expect(a.flatMap(m=>m.syntax?.instructionGraph?.actions??[]).some(f=>f.predicate.lemma==="drive"&&f.polarity==="negate")).toBe(true);
 }
});
