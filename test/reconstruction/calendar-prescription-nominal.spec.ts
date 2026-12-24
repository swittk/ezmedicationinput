import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDosesDetailed,toFhirR5Dosages} from "../../src";
const start={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:3};
function wires(text:string,locale:string){const p=parseSig(text,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
it.each([
 ["Take 1 tablet on Monday and 2 tablets on Tuesday","en"], ["Take 1 tablet on Monday and 2 on Tuesday","en"],
 ["รับประทาน 1 เม็ดวันจันทร์ และ 2 เม็ดวันอังคาร","th"],["รับประทาน 1 เม็ดวันจันทร์ และ 2 วันอังคาร","th"]
])("a genuine affirmative calendar visit belongs to its local measured noun: %s",(s,lang)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
  const ms=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
  expect(ms.map(m=>[m.amounts[0].quantity?.value,m.amounts[0].quantity?.unit,m.schedule?.recurrence?.dayOfWeek])).toEqual([[1,"tab",["mon"]],[2,"tab",["tue"]]]);
  expect(calculateTotalUnits({...start,dosage:w}).totalUnits).toBe(3);
  expect(nextDueDosesDetailed(w,start).slice(0,2).map(v=>[v.time.slice(0,10),v.administration.amounts?.[0]?.quantity?.value])).toEqual([["2027-01-04",1],["2027-01-05",2]]);
 };
 for(const w of wires(s,lang)){check(w);for(const l of ["en","th"])for(const c of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(c);}
});
it.each(["Take 1 tablet at noon and 2 starting April 3","Take 1 tablet at noon and 2 until Friday","Take 1 tablet at noon and 2 except Friday",
 "Take 1 tablet at noon and 2 April at 20:00","Take 1 tablet at noon and 2/3/26 at 20:00","Take 1 tablet at noon; 2 on Friday"])("a restriction, date fragment or unrelated cardinal is not a nominal prescription: %s",s=>{
 for(const w of wires(s,"en"))expect(importCanonicalCourse(w).stages.flatMap(t=>t.administrations).some(m=>m.amounts?.[0]?.quantity?.value===2)).toBe(false);
});

it("the second prescription's explicit date is not either its dosage amount or the first prescription's date",()=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
  const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
  expect(rows.map(m=>[m.amounts[0].quantity?.value,m.schedule?.recurrence?.clocks,m.schedule?.explicitEvents])).toEqual([
    [1,["08:00:00"],undefined],[2,undefined,["2027-01-05"]]]);
  expect(calculateTotalUnits({...start,dosage:w}).totalUnits).toBe(9);
 };
 for(const w of wires("Take 1 tablet at 08:00 and 2 on 5 January 2027","en")){check(w);
  for(const l of ["en","th"])for(const c of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(c);}
});
