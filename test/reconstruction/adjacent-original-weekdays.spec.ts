import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,nextDueDosesDetailed,calculateTotalUnits,toFhirR5Dosages} from "../../src";
const opts={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:6};
function wires(raw:string,locale:string){const p=parseSig(raw,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
it.each([
 ["Take 1 tablet at 08:00 on Monday Wednesday Friday.","en"],
 ["On Monday Wednesday Friday take 1 tablet at 08:00.","en"],
 ["รับประทาน 1 เม็ด เวลา 08:00 วันจันทร์ พุธ ศุกร์","th"],
 ["Take 1 tablet at 08:00 on Mondays Wednesdays and Fridays.","en"],
 ["On Monday Wednesday and Friday take 1 tablet at 08:00.","en"],
 ["รับประทาน 1 เม็ด เวลา 08:00 วันจันทร์ พุธ และศุกร์","th"]
])("a registered scalar weekday series can share one original local locative: %s",(raw,locale)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{const members=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(members.map(m=>m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon","wed","fri"]]);
 expect(nextDueDosesDetailed(w,{...opts,limit:3}).map(d=>[d.time.slice(8,16),d.administration.amounts?.[0].quantity.value])).toEqual([["04T08:00",1],["06T08:00",1],["08T08:00",1]]);
 expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(3);};
 for(const w of wires(raw,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});
it.each([
 ["Take 1 tablet at 08:00 and 20:00 on Monday Tuesday.",[["mon","tue"]],[1],4],
 ["Take 1 tablet on Mondays Wednesdays and Fridays, and 2 tablets on Saturdays.",[["mon","wed","fri"],["sat"]],[1,2],5],
 ["Take 1 tablet Monday Wednesday Friday and 2 tablets Tuesday Thursday.",[["mon","wed","fri"],["tue","thu"]],[1,2],7]
] as const)("distinct clock and dose constituents are not flattened into the weekday list: %s",(raw,calendars,amounts,total)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(a.map(m=>m.schedule?.recurrence?.dayOfWeek)).toEqual(calendars);expect(a.map(m=>m.amounts?.[0].quantity.value)).toEqual(amounts);expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(total);};
 for(const w of wires(raw,"en")){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});
it("an overt disjunction is never converted into mandatory adjacent weekdays",()=>{
 for(const w of wires("Take 1 tablet Monday or Wednesday and Friday.","en")){
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(a.map(m=>m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"],["wed","fri"]]);expect(new Set(a.map(m=>m.choice?.branchId)).size).toBe(2);
  expect(()=>calculateTotalUnits({...opts,dosage:w})).toThrow();
 }
});
it.each([["Take 1 tablet on Monday Wednesday or Friday and Sunday.","en"],["Monday Wednesday or Friday and Sunday take 1 tablet.","en"]])("an original unmarked seam can share OR without swallowing the explicit AND: %s",(raw,locale)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{const members=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(members.map(m=>m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"],["wed"],["fri","sun"]]);
  expect(new Set(members.map(m=>m.choice?.groupId)).size).toBe(1);expect(new Set(members.map(m=>m.choice?.branchId)).size).toBe(3);
  for(const [i,m] of members.entries()){const c=m.choice!;expect(calculateTotalUnits({...opts,dosage:w,alternativeChoices:{[c.groupId]:c.branchId}}).totalUnits).toBe(i===2?2:1);}
 };
 for(const w of wires(raw,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});
