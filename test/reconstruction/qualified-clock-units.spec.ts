import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,nextDueDoses,calculateTotalUnits} from "../../src";
const opt={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
function wire(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});expect(p.meta.leftoverText,s).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
it.each([
 ["รับประทาน 1 เม็ด เวลา ๒๐นาฬิกา","20:00:00"],
 ["กิน 1 เม็ด 23 นาฬิกา","23:00:00"],
 ["กิน 1 เม็ด 08:30 น.","08:30:00"],
 ["กิน 1 เม็ด 2 ทุ่ม","20:00:00"],
 ["กิน 1 เม็ด สองทุ่ม","20:00:00"],
 ["กิน 1 เม็ด ๒ทุ่มครึ่ง","20:30:00"],
 ["กิน 1 เม็ด ห้าทุ่ม","23:00:00"],
] as const)("only the complete lexical clock qualifies the original medication: %s",(s,time)=>{
 const check=(w:any)=>{const a=importCanonicalCourse(w).stages.flatMap(p=>p.administrations);
  expect(a.flatMap(r=>r.schedule?.recurrence?.clocks??[])).toEqual([time]);expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(2);
  expect(nextDueDoses(w,opt).map(t=>t.slice(11,19))).toEqual([time,time]);};
 for(const w of wire(s)){const d=JSON.parse(JSON.stringify(w));check(d);for(const l of ["en","th"] as const)for(const c of wire(formatSig(d,"long",{locale:l,realizationMode:"normalized"}),l))check(c);}
});
it.each(["กิน 1 เม็ด 25 นาฬิกา","กิน 1 เม็ด 8 ทุ่ม","กิน 1 เม็ด เวลา 7","กิน 1 เม็ด 2.5 นาฬิกา"])("invalid or unqualified numerals are not selected as civil clock: %s",s=>expect(nextDueDoses(parseSig(s).fhirNext,opt)).toEqual([]));