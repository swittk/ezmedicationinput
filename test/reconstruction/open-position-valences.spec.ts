import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,FhirPeriodUnit,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
const at="2027-01-04T00:00:00Z",q={orderedAt:at,from:at,timeZone:"UTC",durationValue:2,durationUnit:FhirPeriodUnit.Day,limit:2,eventClock:{ACM:"07:17",ACV:"17:43"}};
function cold(text:string,locale:"en"|"th",check:(v:ReturnType<typeof parseSig>["fhir"]|ReturnType<typeof parseSig>["fhirNext"]|NonNullable<ReturnType<typeof parseSig>["meta"]["canonical"]["course"]>)=>void){
 const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];
 const checked=new Set<string>();
 for(const w of wires(parseSig(text,{locale}))){check(w);for(const lang of ["en","th"] as const){
  const label=formatSig(w,"long",{locale:lang,realizationMode:"normalized"});if(checked.has(lang+label))continue;checked.add(lang+label);
  for(const other of wires(parseSig(label,{locale:lang})))check(other);
 }}
}
it("retains the open predicate's symptomatic indication and later daily quantity on each expressly offered meal",()=>{
 cold("ควรกิน ก่อนอาหารเช้าหรือก่อนอาหารเย็น เมื่อมีอาการ วันละ 1 เม็ด","th",w=>{
  const r=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(r.map(a=>a.schedule?.recurrence?.anchors)).toEqual([["ACM"],["ACV"]]);
  expect(r.map(a=>a.schedule?.recurrence?.frequency)).toEqual([1,1]);
  expect(r.map(a=>a.amounts?.[0].quantity)).toMatchObject([{value:1,unit:"tab"},{value:1,unit:"tab"}]);
  for(const a of r){expect(a.asNeeded).toBe(true);expect(a.syntax?.prn?.reasons?.[0]?.predicate?.conceptId).toBe("contextually-affected");expect(a.syntax?.instructionGraph?.actions.find(f=>f.modality==="should")?.predicate.lemma).toBe("take");}
  expect(()=>nextDueDosesDetailed(w,q)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
  for(const [i,hour] of ["07:17","17:43"].entries()){const c=r[i].choice!,picked={...q,alternativeChoices:{[c.groupId]:c.branchId}};
   expect(nextDueDosesDetailed(w,picked).map(d=>[d.time.slice(11,16),d.asNeeded])).toEqual([[hour,true],[hour,true]]);
   expect(calculateTotalUnits({...picked,dosage:w})).toMatchObject({totalUnits:2,quantityKind:"maximum"});}
 });
});
it.each([
 ["Take at 8 AM or 8 PM 1 tablet",false,false],["Take 1 tablet at 8 AM or 8 PM as needed for pain",true,false],
 ["Take 1 tablet at 08:00 or take 2 tablets at 20:00 as needed for pain",false,true]
] as const)("retains exactly the proper recipient of the later dose or indication in %s",(s,shared,independent)=>{
 cold(s,"en",w=>{const r=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(r.map(a=>a.schedule?.recurrence?.clocks)).toEqual([["08:00:00"],["20:00:00"]]);
  expect(r.map(a=>a.amounts?.[0].quantity?.value)).toEqual([1,independent?2:1]);
  expect(r.map(a=>!!a.asNeeded)).toEqual([shared,shared||independent]);
  expect(r[0].choice?.groupId).toBe(r[1].choice!.groupId);expect(r[0].choice?.branchId).not.toBe(r[1].choice!.branchId);
  expect(()=>nextDueDosesDetailed(w,q)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
 });
});
