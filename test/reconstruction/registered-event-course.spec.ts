import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:8,durationValue:2,durationUnit:"d" as const};
function carriers(s:string,locale:"en"|"th"="en"){
 const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
}
const fields=(w:any)=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations.map(a=>({
 qty:a.amounts?.[0]?.quantity?.value,start:(a.phaseStart??s.start)?.contextCode?.coding?.[0]?.code,end:(a.phaseEnd??s.end)?.contextCode?.coding?.[0]?.code,
 clock:a.schedule?.recurrence?.clocks?.[0]})));
it.each([
 ["starting at dialysis","108241001",undefined],["from the dialysis session","108241001",undefined],["until the dialysis session",undefined,"108241001"],
 ["from dialysis until hemodialysis","108241001","302497006"],["until a dialysis session at 09:30",undefined,"108241001"],["from an haemodialysis session at 09:30","302497006",undefined]
])("retains the selected clinical event on its own regimen across detach and fresh labels: %s",(clause,start,end)=>{
 const raw="Take 3 tablets at 07:00. Take 2 tablets daily "+clause+".";
 const check=(w:any)=>{expect(fields(w)).toEqual([{qty:3,clock:"07:00:00",start:undefined,end:undefined},{qty:2,clock:undefined,start,end}]);
  expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(/requires a treatment-start offset/);
  expect(()=>nextDueDoses(w,q)).toThrowError(/requires a treatment-start offset/);};
 for(const wire of carriers(raw)){check(wire);for(const loc of ["en","th"] as const){
  for(const w of carriers(formatSig(wire,"long",{locale:loc,realizationMode:"normalized"}),loc))check(w);
 }}
});
it("does not claim a course edge from an ordinary Activity or an uncoded event",()=>{
 for(const suffix of ["before dialysis","starting at blorz"]){for(const w of carriers("Take 2 tablets daily "+suffix)){
  expect(fields(w).every(r=>r.start===undefined&&r.end===undefined)).toBe(true);
 }}
});
