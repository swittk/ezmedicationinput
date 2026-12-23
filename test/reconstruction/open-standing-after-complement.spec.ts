import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,parseSig,toFhirR5Dosages} from "../../src";
function wires(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(v=>structuredClone(v));}
const start="2027-01-04T00:00:00Z";
const sources=[
 ["Take 1 tablet every 6 hours as needed for pain max 3 tablets per day","limit",6],
 ["Instill 1 drop every 6 hours into left eye for 2 days","course",8],
 ["Take 1 tablet every 6 hours before surgery for 2 days","course",8],
] as const;
it("refines the same selected administration across another genuine complement, without erasing its selected Time or making a new dose",()=>{
 for(const [s,type,total] of sources){for(const raw of wires(s)){
  const all=[raw,...(["en","th"] as const).flatMap(locale=>wires(formatSig(raw,"long",{locale,realizationMode:"normalized"}),locale))];
  for(const w of all){const m=importCanonicalCourse(w).stages.flatMap(x=>x.administrations).filter(x=>x.amounts?.length);expect(m).toHaveLength(1);
   expect(m[0].schedule?.recurrence).toMatchObject({period:6,periodUnit:"h"});expect(m[0].amounts?.[0].quantity.value).toBe(1);
   if(type==="limit"){expect(m[0].asNeeded).toBe(true);expect(m[0].limits).toEqual(expect.arrayContaining([expect.objectContaining({scope:"period",amount:expect.objectContaining({value:3,unit:"tab"}),period:expect.objectContaining({value:1,unit:"d"})})]));}
   else {const c=m[0].schedule?.recurrence?.courseLength;expect(c?.value).toBe(2);expect(c?.code??c?.unit).toBe("d");}
   expect(calculateTotalUnits({dosage:w,from:start,orderedAt:start,timeZone:"UTC",durationValue:2,durationUnit:"d"}).totalUnits).toBe(total);
  }
 }}
});
it("will not replace the first source time with an incompatible second one",()=>{
 for(const raw of wires("Take 1 tablet every 6 hours as needed for pain every 12 hours"))
 expect(importCanonicalCourse(raw).stages.flatMap(x=>x.administrations).some(x=>x.amounts?.length)).toBe(false);
});
it("preserves an actual closed conjunction or a selected clock alternative with its following independent ceiling",()=>{
 for(const op of ["and","or"]){
  const s="Take 1 tablet at 08:00 "+op+" at 20:00; max 2 tablets per day";
  for(const raw of wires(s))for(const w of [raw,...(["en","th"] as const).flatMap(locale=>wires(formatSig(raw,"long",{locale,realizationMode:"normalized"}),locale))]){
   const c=importCanonicalCourse(w);const m=c.stages.flatMap(x=>x.administrations).filter(x=>x.amounts?.length);
   expect(m).toHaveLength(op==="or"?2:1);
   for(const a of m){expect(a.amounts?.[0].quantity.value).toBe(1);expect(a.limits?.[0].amount?.value).toBe(2);}
  }
 }
});
