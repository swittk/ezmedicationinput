import {expect,it} from "vitest";
import {parseSig,formatSig,nextDueDosesDetailed,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages,type CanonicalAdministration} from "../../src";
import {courseToR6} from "../../src/adapters/canonical-course";
import type {CanonicalCourse} from "../../src/canonical/course";
import {FhirPeriodUnit as Unit} from "../../src/types";
const from="2026-09-27T00:00:00Z",query={from,orderedAt:from,timeZone:"UTC",durationUnit:"d" as const,durationValue:7,limit:7};
function clock(at:string,q=1):CanonicalAdministration{return {kind:"administration",amounts:[{quantity:{value:q,unit:"tab"}}],schedule:{recurrence:{clocks:[at],frequency:1,period:1,periodUnit:Unit.Day}}};}
function wires(c:CanonicalCourse){
 const r6=courseToR6(c),r5=toFhirR5Dosages(r6);
 return [c,r6,r5,importCanonicalCourse(structuredClone(r5))] as const;
}
function verify(c:CanonicalCourse,check:(v:(ReturnType<typeof wires>)[number])=>void){
 for(const v of wires(c)){
  check(v);
  for(const locale of ["en","th"] as const){
   const label=formatSig(v,"long",{locale,realizationMode:"normalized"}),p=parseSig(label,{locale});
   expect(p.meta.leftoverText,label).toBeFalsy();
   for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])check(w);
  }
 }
}
it("shares a renewable per-day ceiling without turning it into a finite course count",()=>{
 const administrations=["08:00:00","20:00:00"].map(t=>{
  const m=clock(t);m.schedule!.recurrence!.sharedCount={groupId:"budget"};
  m.limits=[{scope:"period",amount:{value:1,unit:"tab"},period:{value:1,unit:"d",code:"d",system:"http://unitsofmeasure.org"}}];return m;
 });
 verify({kind:"course",stages:[{administrations}]},w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),budgets=rows.map(m=>m.schedule?.recurrence?.sharedCount);
  expect(rows.map(m=>m.schedule?.recurrence?.clocks)).toEqual([["08:00:00"],["20:00:00"]]);
  expect(budgets[0]?.groupId).toBeTruthy();expect(budgets[1]?.groupId).toBe(budgets[0]?.groupId);
  for(const [i,m] of rows.entries()){
   expect(budgets[i]?.count).toBeUndefined();expect(budgets[i]?.countMax).toBeUndefined();
   expect(m.limits?.[0]).toMatchObject({scope:"period",amount:{value:1,unit:"tab"},period:{value:1,unit:"d"}});
  }
  expect(nextDueDosesDetailed(w,query).map(d=>d.time.slice(11,16))).toEqual(Array(7).fill("08:00"));
  expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(7);
 });
});
