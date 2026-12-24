import {describe,expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
const from="2026-09-26T12:00:00Z",options={locale:"en-GB",datePolicy:{referenceDate:"2026-09-27"}};
const directions="Take 2 tablets at 08:00 on 28/9 and at 20:00 on 1/10";
function views(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(s=>structuredClone(s));}
describe("a shared finite set of visits with real civil dates",()=>{
 it.each([["",undefined,undefined,2],[" for 1 dose",1,undefined,1],[" up to 1 dose",undefined,1,1]] as const)(
  "uses the original local dates and distinct clocks and keeps the actual allowance %s",(ending,count,countMax,n)=>{
   const p=parseSig(directions+ending,options);
   function truth(w:ReturnType<typeof views>[number]){
    const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),shared=a.map(x=>x.schedule?.recurrence?.sharedCount);
    expect(a.map(x=>x.amounts?.[0]?.quantity?.value)).toEqual([2,2]);
    expect(shared.map(x=>[x?.count,x?.countMax,x?.sameAdministration])).toEqual([[count,countMax,true],[count,countMax,true]]);
    expect(shared[0]?.groupId).toBe(shared[1]?.groupId);
    for(const [timeZone,z]of [["UTC","+00:00"],["Asia/Bangkok","+07:00"]]){
     const q={orderedAt:from,from,timeZone,durationValue:8,durationUnit:"d" as const,limit:8};
     expect(nextDueDosesDetailed(w,q).map(d=>d.time)).toEqual(["2026-09-28T08:00:00"+z,"2026-10-01T20:00:00"+z].slice(0,n));
     expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(n*2);
    }
   }
   for(const w of views(p)){truth(w);for(const locale of ["en","th"] as const){
    const t=formatSig(w,"long",{locale,realizationMode:"normalized"}),cold=parseSig(t,{...options,locale});
    expect(cold.meta.leftoverText,t).toBeFalsy();for(const v of views(cold))truth(v);
   }}
 });
 it("keeps independently ordered medications independent even at the same civil appointment",()=>{
   const p=parseSig("Take 1 tablet at 08:00 on 28/9; Take 2 tablets at 08:00 on 28/9",options);
   for(const w of views(p)){
    const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(a.map(x=>x.schedule?.recurrence?.sharedCount)).toEqual([undefined,undefined]);
    expect(nextDueDosesDetailed(w,{from,orderedAt:from,timeZone:"UTC",limit:4}).map(d=>[d.time,d.administration.amounts?.[0].quantity.value])).toEqual([["2026-09-28T08:00:00+00:00",1],["2026-09-28T08:00:00+00:00",2]]);
   }
 });
});
