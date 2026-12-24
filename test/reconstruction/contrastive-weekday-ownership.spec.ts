import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDosesDetailed,toFhirR5Dosages} from "../../src";
const opts={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:7};
function wires(s:string,locale:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
it.each([
 ["Take 1 tablet on Monday and 2 tablets on the other days","en",[1,2,2,2,2,2,2]],
 ["กิน 1 เม็ดวันจันทร์ และ 2 เม็ดวันอื่น","th",[1,2,2,2,2,2,2]],
 ["Take 1 capsule on weekends and 2 capsules on the remaining days","en",[2,2,2,2,2,1,1]],
 ["Take 1 tablet Monday through Wednesday and 2 tablets at 20:00 on other days","en",[1,1,1,2,2,2,2]],
 ["Take 1 tablet Monday through Sunday and 2 tablets at 20:00 on other days","en",[1,1,1,1,1,1,1]],
 ["Take 1 tablet Monday and Tuesday and 2 tablets on other days","en",[1,1,2,2,2,2,2]],
 ["Take 1 tablet on every weekday and 2 tablets on other days","en",[1,1,1,1,1,2,2]]
] as const)("takes the complement of its own measured weekday operand only: %s",(s,locale,weekly)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
  const ms=importCanonicalCourse(w).stages.flatMap(p=>p.administrations);
  expect(ms.map(m=>m.amounts?.[0]?.quantity?.value)).toEqual([1,2]);
  const due=nextDueDosesDetailed(w,opts);
  expect(due.map(d=>d.time.slice(0,10))).toEqual(weekly.map((_,i)=>"2027-01-"+String(i+4).padStart(2,"0")));
  expect(due.map(d=>d.administration.amounts?.[0]?.quantity?.value)).toEqual(weekly);
  expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(weekly.reduce((n,x)=>n+x,0));
 };
 for(const w of wires(s,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});
it.each(["Take 1 tablet at noon and 2 tablets on the other days","Take 1 tablet on 5 January 2027 and 2 tablets on the other days","Take 1 tablet on Monday or 2 tablets on the other days","Take 1 tablet on Monday. Then 2 tablets on the other days"])("does not infer a weekday partition over an unrelated domain: %s",s=>{
 for(const w of wires(s,"en"))expect(importCanonicalCourse(w).stages.flatMap(x=>x.administrations)
   .some(m=>m.amounts?.[0]?.quantity?.value===2&&!!m.schedule?.recurrence?.dayOfWeek)).toBe(false);
});
it("every other day retains its authored two-day interval rather than taking the complement",()=>{
 for(const w of wires("Take 1 tablet Monday and 2 tablets every other day","en")){
  const r=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
  expect(r[1].schedule?.recurrence).toMatchObject({period:2,periodUnit:"d"});expect(r[1].schedule?.recurrence?.dayOfWeek).toBeUndefined();
 }
});

it.each([
 ["Take 1 tablet on Monday and 2 on the other days at 20:00","en"],
 ["Take 1 tablet on Monday and 2 at 20:00 on the other days","en"],
 ["Take 1 tablet on Monday and 2 tablets on other days at 20:00","en"],
 ["กิน 1 เม็ดวันจันทร์ และ 2 เวลา 20:00 วันอื่น","th"]
])("the locally prescribed clock belongs to the second amount even when its original form is elided: %s",(s,locale)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
  const due=nextDueDosesDetailed(w,opts);
  expect(due.map(d=>[d.administration.amounts?.[0]?.quantity?.value,d.administration.amounts?.[0]?.quantity?.unit,d.time.slice(11,16)])).toEqual([[1,"tab","00:00"],...Array.from({length:6},()=>[2,"tab","20:00"])]);
 };
 for(const w of wires(s,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});
it.each(["2 tablets on the other days at 20:00","Take 1 tablet on Monday. Then 2 on other days at 20:00","Take 1 tablet on Monday or 2 on the other days at 20:00"])("does not publish an independently executable unresolved other-days nominal: %s",s=>{
 for(const w of wires(s,"en"))expect(nextDueDosesDetailed(w,opts).some(d=>d.administration.amounts?.[0]?.quantity?.value===2)).toBe(false);
});
