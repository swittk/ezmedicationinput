import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,nextDueDoses,calculateTotalUnits} from "../../src";
const opt={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2,eventClock:{CM:"08:00",CV:"18:00"}};
function wires(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});expect(p.meta.leftoverText).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
it.each([
 ["Take 1 tablet 30 minutes before breakfast","ACM",30,"07:30"],
 ["รับประทาน 1 เม็ด หลังอาหารเย็น 1 ชั่วโมง","PCV",60,"19:00"],
 ["Take 1 tablet 30 seconds before dinner","ACV",0.5,"17:59:30"],
 ["Take 1 tablet 15 to 30 minutes after dinner","PCV",[15,30],null],
] as const)("the original event owns the elapsed point/range across detached wires and own labels: %s",(s,e,n,due)=>{
 const check=(w:any)=>{const a=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);expect(a.flatMap(x=>x.amounts?.map(j=>j.quantity.value)??[])).toEqual([1]);
  expect(a[0].schedule?.recurrence).toMatchObject(typeof n==="number"?{anchors:[e],offset:n}:{anchors:[e],offsetMin:n[0],offsetMax:n[1]});
  if(due){expect(nextDueDoses(w,opt)[0]).toContain("T"+due);expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(2);}
  else expect(()=>nextDueDoses(w,opt)).toThrow(/exact administration time/);};
 for(const w of wires(s)){const d=JSON.parse(JSON.stringify(w));check(d);for(const l of ["en","th"] as const)for(const c of wires(formatSig(d,"long",{locale:l,realizationMode:"normalized"}),l))check(c);}
});
it.each(["Take 1 tablet 30 minutes with breakfast","Take 1 tablet 2 months before breakfast","Take 1 tablet 30 minutes now"])("does not mint a displaced administration from an incompatible event/measure: %s",s=>{
 const p=parseSig(s);expect(importCanonicalCourse(p.fhirNext).stages.flatMap(x=>x.administrations).flatMap(x=>x.schedule?.recurrence?.offset??[])).toEqual([]);
});