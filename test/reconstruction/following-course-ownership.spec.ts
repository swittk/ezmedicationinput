import {it,expect} from "vitest";
import {parseSig,formatSig,nextDueDosesDetailed,calculateTotalUnits,toFhirR5Dosages,importCanonicalCourse} from "../../src";
const q={orderedAt:"2027-01-01T00:00:00Z",from:"2027-01-01T00:00:00Z",timeZone:"UTC",limit:40,durationUnit:"d" as const,durationValue:14};
function wires(s:string,locale:"en"|"th"){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
function every(w:any,f:(v:any)=>void){f(w);for(const l of ["en","th"]as const)for(const v of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))f(v);}
it.each(["the next 4 days","next four days","the following 4 days","another 4 days"])("a fronted %s actually starts after its preceding positive course",qualifier=>{
 const s="For 3 days take 1 tablet at 08:00. For "+qualifier+", take 2 tablets at 08:00 and 20:00.";
 for(const w of wires(s,"en"))every(w,v=>{expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(19);
  const visits=nextDueDosesDetailed(v,q);expect(visits.map(x=>[x.time.slice(8,10),x.administration.amounts?.[0]?.quantity?.value])).toEqual([["01",1],["02",1],["03",1],...["04","05","06","07"].flatMap(d=>[[d,2],[d,2]])]);});
});
it.each([["For the next 4 days, take 2 tablets at 08:00 and 20:00.",16],["Take 1 tablet at noon for 3 days. Take 2 tablets at 08:00 for the next 4 days.",11],["Do not take 1 tablet at noon. For the next 4 days take 2 tablets at 20:00.",8],["For 3 days take 1 tablet at 08:00. For 4 days take 2 tablets at 08:00 and 20:00.",19]])("only a fronted prospective bound introduces a successor: %s",(s,total)=>{
 for(const w of wires(s as string,"en"))every(w,v=>{expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(total);
  expect(new Set(nextDueDosesDetailed(v,q).map(x=>x.time.slice(0,10))).size).toBe(4);
  expect(importCanonicalCourse(v).stages.length).toBe(1);});
});
it("a detached change to the first course changes the following start without moving either clinical dose",()=>{
 for(const w of wires("For 3 days take 1 tablet at 08:00. For the following week take 2 tablets at noon.","en").slice(1)){
 const modified=JSON.parse(JSON.stringify(w),(k,v)=>k==="boundsDuration"&&v.value===3?{...v,value:2}:v);
 every(modified,v=>{expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(16);expect(nextDueDosesDetailed(v,q)[2].time.slice(0,16)).toBe("2027-01-03T12:00");});}
});
