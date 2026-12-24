import {it,expect} from "vitest";
import {parseSig,formatSig,nextDueDosesDetailed,calculateTotalUnits,toFhirR5Dosages,importCanonicalCourse} from "../../src";
const q={orderedAt:"2027-01-01T00:00:00Z",from:"2027-01-01T00:00:00Z",timeZone:"UTC",limit:16,durationUnit:"d" as const,durationValue:4};
function wires(s:string,locale:"en"|"th"){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
function checkFresh(w:any,f:(v:any)=>void){f(w);for(const l of ["en","th"]as const)for(const v of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))f(v);}
it.each([["Infuse 100 mL every 8 hours for 24 hours",300,24,undefined],
 ["ให้ยาแบบหยด 100 มิลลิลิตร ทุก 8 ชั่วโมง เป็นเวลา 24 ชั่วโมง",300,24,undefined],
 ["Infuse 100 mL every 8 hours over 24 hours",1200,undefined,24],
 ["Infuse 100 mL IV at 08:00 for 30 minutes daily",400,undefined,30]] as const)("applies the original duration to its selected owner: %s",(s,total,course,runtime)=>{
 for(const w of wires(s,/[ก-๙]/u.test(s)?"th":"en"))checkFresh(w,v=>{const m=importCanonicalCourse(v).stages[0].administrations[0];
  expect(m.schedule?.recurrence?.occurrenceDuration).toBe(runtime);
  expect(m.schedule?.recurrence?.courseLength?.value).toBe(course);
  expect(calculateTotalUnits({...q,dosage:v})).toMatchObject({totalUnits:total,unit:"mL"});
 });
});
it.each(["Infuse 100 mL every 8 hours for 24 hours. Take 1 tablet at noon for 4 days.","Take 1 tablet at noon for 4 days. Infuse 100 mL every 8 hours for 24 hours."])("preserves the full second independent course: %s",s=>{
 for(const w of wires(s,"en"))checkFresh(w,v=>{const visits=nextDueDosesDetailed(v,q),clocks=(n:number)=>visits.filter(a=>a.administration.amounts?.[0]?.quantity?.value===n).map(a=>a.time.slice(5,16));
  expect(clocks(100)).toEqual(["01-01T00:00","01-01T08:00","01-01T16:00"]);
  expect(clocks(1)).toEqual(["01-01T12:00","01-02T12:00","01-03T12:00","01-04T12:00"]);
 });
});
it("uses the edited detached course length, not the old runtime wording",()=>{
 for(const w of wires("Infuse 100 mL every 8 hours for 24 hours","en").slice(1)){const repeats=JSON.parse(JSON.stringify(w),(k,v)=>k==="boundsDuration"?{...v,value:16}:v);checkFresh(repeats,v=>expect(calculateTotalUnits({...q,dosage:v})).toMatchObject({totalUnits:200,unit:"mL"}));}
});
