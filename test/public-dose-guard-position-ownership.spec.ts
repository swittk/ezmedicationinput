import {expect,it} from "vitest";
import {parseSig,importCanonicalCourse,nextDueDoses,calculateTotalUnits,evaluateMedicationCondition,toDosageDetails,toFhirR5Dosages,FhirPeriodUnit,AdviceArgumentRole,EventTiming,type ParseOptions} from "../src";

const clone=<T>(v:T):T=>structuredClone(v);
function wires(s:string,options?:ParseOptions){const p=parseSig(s,options),converted=toFhirR5Dosages(clone(p.fhirNext));
 return [clone(p.meta.canonical.course!),clone(p.fhir),clone(p.fhirNext),clone(converted),toFhirR5Dosages(toDosageDetails(clone(converted)))];}
const rows=(w:ReturnType<typeof wires>[number])=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
const due={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:2};

it.each(["at 08:00","once daily"])("retains an actual bound tablet with %s, including two-day supply",suffix=>{
 for(const w of wires("Take 1 tablet "+suffix)){const meds=rows(w).filter(a=>a.amounts?.length);
  expect(meds.flatMap(m=>m.amounts??[]).map(a=>a.quantity)).toMatchObject([{value:1,unit:"tab"}]);
  if(suffix==="at 08:00")expect(nextDueDoses(w,due)).toEqual(["2027-01-04T08:00:00+00:00","2027-01-05T08:00:00+00:00"]);
  else expect(meds[0].schedule?.recurrence).toMatchObject({frequency:1,period:1,periodUnit:"d"});
  expect(calculateTotalUnits({...due,dosage:w,durationValue:2,durationUnit:FhirPeriodUnit.Day})).toMatchObject({totalUnits:2,unit:"tab"});
 }
});
it.each([",",";","."])("keeps the glucose guard only on the second authored dose after %s",punctuation=>{
 for(const w of wires(`Take 1 tablet now${punctuation} and only if glucose > 180 take 2 tablets`)){
  const m=rows(w).filter(a=>a.amounts?.length);expect(m.map(a=>a.amounts![0].quantity.value)).toEqual([1,2]);
  expect(m[0].predicate).toBeUndefined();expect(m[1].predicate).toBeDefined();
  expect(evaluateMedicationCondition(m[1].predicate!,{glucose:180})).toBe(false);
  expect(evaluateMedicationCondition(m[1].predicate!,{glucose:181})).toBe(true);
 }
});
it.each([" then take"," then you take"," then you should take",", then take"])("keeps the SBP threshold attached to its stated consequent: %s",v=>{
 for(const w of wires("If SBP > 160"+v+" 1 tablet")){
  const meds=rows(w).filter(a=>a.amounts?.length);expect(meds.flatMap(a=>a.amounts??[]).map(x=>x.quantity)).toMatchObject([{value:1,unit:"tab"}]);
  expect(meds[0].predicate).toBeDefined();expect(evaluateMedicationCondition(meds[0].predicate!,{sbp:160})).toBe(false);
  expect(evaluateMedicationCondition(meds[0].predicate!,{sbp:161})).toBe(true);
 }
});
it.each([
 ["Take 1 tablet twice daily only if systolic BP > 160 AND heart rate at least 60; otherwise hold and contact clinic.",true,"systolic bp","heart rate"],
 ["Take 1 tablet twice daily only if systolic BP > 160 OR heart rate at least 60; otherwise hold and contact clinic.",false,"systolic bp","heart rate"],
 ["รับประทาน 1 เม็ด วันละ 2 ครั้ง เฉพาะเมื่อความดันมากกว่า 160 และชีพจรอย่างน้อย 60 มิฉะนั้นงดยาและติดต่อคลินิก",true,"ความดัน","ชีพจร"],
 ["รับประทาน 1 เม็ด วันละ 2 ครั้ง เฉพาะเมื่อความดันมากกว่า 160 หรือชีพจรอย่างน้อย 60 ไม่เช่นนั้นหยุดยาแล้วติดต่อคลินิก",false,"ความดัน","ชีพจร"],
] as const)("keeps the actual two-observation qualification through independent FHIR transfers: %s",(s,and,pressure,pulse)=>{
 for(const w of wires(s)){const meds=rows(w).filter(a=>a.amounts?.length);
  expect(meds.flatMap(a=>a.amounts??[]).map(x=>x.quantity)).toMatchObject([{value:1,unit:"tab"}]);
  expect(meds[0].schedule?.recurrence?.frequency).toBe(2);expect(meds[0].asNeeded).not.toBe(true);
  const guard=meds[0].predicate;expect(guard).toBeDefined();
  for(const bp of [150,170])for(const hr of [55,65])expect(evaluateMedicationCondition(guard!,{[pressure]:bp,[pulse]:hr})).toBe(and?bp>160&&hr>=60:bp>160||hr>=60);
 }
});
const offsets=[15,20,10,45,30,60,15,90],phrases=["15 minutes after breakfast","20 minutes before dinner","10 minutes after lunch",
 "45 minutes before bedtime","30 minutes before breakfast","1 hour after dinner","15 minutes before lunch","90 minutes after breakfast"];
const extra:ParseOptions={instructionActionMap:Object.fromEntries(Array.from({length:128},(_,i)=>["unrelated-rx-"+i,
 {code:"unrelated-rx-"+i,display:"Unused",semanticClass:"prepare",procedural:true}]))};
it.each([2,4,8])("retains each of %i original alternatives with its own selected offset and five-day course",n=>{
 const s="Take 1 tablet daily. Continue for 5 days "+phrases.slice(0,n).join(" or ")+".";
 for(const opts of [undefined,extra])for(const w of wires(s,opts)){const meds=rows(w).filter(a=>a.amounts?.length);
  expect(meds.map(a=>a.amounts![0].quantity.value)).toEqual(Array(n).fill(1));
  expect(meds.map(a=>a.schedule?.recurrence?.offset)).toEqual(offsets.slice(0,n));
  expect(meds.map(a=>a.schedule?.recurrence?.courseLength?.value)).toEqual(Array(n).fill(5));
  expect(meds.every(a=>a.choice?.branchId!==undefined)).toBe(true);expect(new Set(meds.map(a=>a.choice?.branchId)).size).toBe(n);
 }
});
const bells=["yardbell","shiftbell","wardbell","restbell","postbell","campbell","thirdbell","fourthbell"];
const concepts:ParseOptions["instructionConceptMap"]=Object.fromEntries(bells.map((b,i)=>[b,{code:"local-"+i,role:AdviceArgumentRole.Time,display:"Chosen "+i,eventTiming:i%2?EventTiming["Before Sleep"]:EventTiming.Noon}]));
it.each([2,4,8])("keeps %i authored Time arguments on the actual nondosing Wash under unrelated vocabulary growth",n=>{
 const s="Wash the face "+bells.slice(0,n).map(k=>"at "+k).join(" and ");
 for(const options of [{instructionConceptMap:concepts},{...extra,instructionConceptMap:{...concepts,...Object.fromEntries(Array.from({length:128},(_,i)=>["inert-"+i,{code:"inert-"+i,display:"Unused",role:AdviceArgumentRole.Substance}]))}}]){
  for(const w of wires(s,options)){const ms=rows(w);expect(ms.flatMap(a=>a.amounts??[])).toHaveLength(0);
   const args=ms.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).filter(a=>a.predicate.lemma==="wash").flatMap(a=>a.args).filter(a=>a.role===AdviceArgumentRole.Time);
   expect(args.map(a=>a.conceptId)).toEqual(bells.slice(0,n).map((_,i)=>"local-"+i));
  }
 }
});
