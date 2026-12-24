import {describe,expect,it} from "vitest";
import {calculateTotalUnits,FhirPeriodUnit,formatSig,importCanonicalCourse,parseSig,toFhirR5Dosages} from "../src";

const query={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:FhirPeriodUnit.Day};
function views(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
describe("a completed calendar complement can refine the original schedule beyond a Site",()=>{
 it.each([
   "Instill 1 drop at 08:00 in the right eye except Monday and Friday.",
   "หยอดตาขวา ครั้งละ 1 หยด เวลา 08:00 ยกเว้นวันจันทร์ และ วันศุกร์.",
   "Instill 1 drop at 08:00 in the right eye except Monday and Friday. Instill 1 drop in the left eye at 20:00."
 ])("keeps the authentic clock, both exclusions and the independent other eye: %s",s=>{
   const separate=s.includes("left eye");
   function check(w:ReturnType<typeof views>[number]){
     const members=importCanonicalCourse(w).stages.reduce((m,s)=>m.concat(s.administrations),[] as ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"]);
     expect(members.length).toBe(separate?2:1);
     expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
     expect(members[0].excludedWeekdays?.slice().sort()).toEqual(["fri","mon"]);
     if(separate){expect(members[1].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);expect(members[1].excludedWeekdays??[]).toEqual([]);}
     expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(separate?12:5);
   }
   const raw=parseSig(s);
   for(const w of views(raw)){check(w);for(const locale of ["en","th"]){
     const text=formatSig(w,"long",{locale,realizationMode:"normalized"}),q=parseSig(text,{locale});
     expect(q.meta.leftoverText,text).toBeFalsy();for(const detached of views(q))check(detached);
   }}
 });
});
