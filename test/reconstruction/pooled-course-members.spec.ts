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

it("a pooled positive group is one qualified choice operand, not one dose or a budget inherited by every sibling",()=>{
 const am=clock("08:00:00"),pm=clock("20:00:00"),noon=clock("12:00:00",2),rival=clock("18:00:00");
 for(const m of [am,pm])m.schedule!.recurrence!.sharedCount={groupId:"pair",count:4};
 am.excludedWeekdays=["mon"];noon.schedule!.recurrence!.count=2;
 for(const m of [am,noon,pm])m.choice={groupId:"choice",branchId:"a"};rival.choice={groupId:"choice",branchId:"b"};
 verify({kind:"course",stages:[{administrations:[am,noon,pm,rival]}]},w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const scheduled=new Map(rows.map(m=>[m.schedule?.recurrence?.clocks?.[0],m]));
  const a=scheduled.get("08:00:00")!,b=scheduled.get("20:00:00")!,n=scheduled.get("12:00:00")!,r=scheduled.get("18:00:00")!;
  expect(rows).toHaveLength(4); expect(a.excludedWeekdays).toContain("mon");
  expect(a.schedule?.recurrence?.sharedCount?.count).toBe(4);expect(b.schedule?.recurrence?.sharedCount).toEqual(a.schedule?.recurrence?.sharedCount);
  expect(n.schedule?.recurrence?.sharedCount).toBeUndefined();expect(n.schedule?.recurrence?.count).toBe(2);expect(n.amounts?.[0].quantity.value).toBe(2);
  expect(n.choice).toEqual(a.choice); expect(b.choice).toEqual(a.choice);expect(a.choice?.groupId).toBe(r.choice?.groupId);expect(a.choice?.branchId).not.toBe(r.choice?.branchId);
  expect(()=>nextDueDosesDetailed(w,query)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
  for(const [m,total,times] of [[a,8,["08:00","12:00","20:00","12:00","20:00","08:00"]],[r,7,Array(7).fill("18:00")]] as const){
   const q={...query,alternativeChoices:{[m.choice!.groupId]:m.choice!.branchId}};
   expect(nextDueDosesDetailed(w,q).map(d=>d.time.slice(11,16))).toEqual(times);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
  }
 });
});

it("never donates one of multiple members as the antecedent of an implicit Repeat",()=>{
 const p=parseSig("Shared administration allowance: (Take 1 tablet at 8 am; Take 2 tablets at 8 pm) for 3 doses; then repeat every 4 hours");
 for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.filter(m=>m.amounts?.length)).toHaveLength(2);
  expect(nextDueDosesDetailed(w,query).map(d=>d.administration.amounts?.[0].quantity.value)).toEqual([1,2,1]);
 }
});
it.each(["Shared administration allowance: (Shared administration allowance: (Take 1 tablet at 8 am; Take 2 tablets at 8 pm) for 4 doses; Take 3 tablets at noon) for 3 doses",
 "Shared administration allowance: (Take 1 tablet at 8 am; Take 2 tablets at 8 pm) up to 2–4 doses"])("does not erase an unsupported nested or uncertain upper budget: %s",text=>{
 const p=parseSig(text);
 for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
  expect(formatSig(w,"long",{locale:"en",realizationMode:"normalized"})).toContain(text);
  expect(nextDueDosesDetailed(w,query)).toEqual([]);
 }
});
