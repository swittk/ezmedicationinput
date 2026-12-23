import {expect,it} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages,nextDueDoses} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:2,eventClock:{MORN:"08:00",NOON:"12:00"}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
it.each([
 ["Rinse mouth after 30 minutes. Take 5 mL every morning.",30,"min","after",10,"08:00",false],
 ["Take 5 mL every morning. After 30 minutes rinse mouth.",30,"min","after",10,"08:00",false],
 ["Rinse mouth for 30 minutes. Take 5 mL every morning.",30,"min","for",10,"08:00",false],
 ["Do not take 2 tablets after 6 hours. Take 1 tablet at noon.",6,"h","after",2,"12:00",true],
 ["Take 1 tablet at noon. After 6 hours do not take 2 tablets.",6,"h","after",2,"12:00",true]
] as const)("keeps the elapsed or duration operand on its own actual care or signed participant: %s",(text,n,unit,relation,supply,clock,negative)=>{
 const check=(w:any)=>{
  const frames=importCanonicalCourse(w).stages.flatMap(s=>s.administrations.flatMap(a=>a.syntax?.instructionGraph?.actions??[]));
  const f=frames.filter(a=>a.args.some(v=>v.role==="duration"&&v.relation===relation&&v.quantity?.value===n&&v.quantity.unit===unit));
  expect(f).toHaveLength(1);expect(!!f[0].polarity).toBe(negative);expect(f[0].predicate.semanticClass).toBe(negative?"administration":"cleanse");
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(supply);
  expect(nextDueDoses(w,q).map(x=>x.slice(11,16))).toEqual([clock,clock]);
 };
 for(const w of wires(parseSig(text))){check(w);for(const locale of ["en","th"]){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});
   for(const d of wires(parseSig(label,{locale})))check(d);}}
});
it("a meal abbreviation is not a freely governed elapsed duration",()=>{
 for(const text of ["Rinse mouth PC 30 minutes.","Rinse mouth AC 30 minutes.","Rinse mouth with 30 minutes."]){
  const p=parseSig(text);for(const w of wires(p)){
   expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations.flatMap(a=>a.syntax?.instructionGraph?.actions??[]))
    .some(f=>f.args.some(a=>a.role==="duration"&&a.relation==="after"))).toBe(false);
  }
 }
});
it("an unanchored relative instruction, competing interval or unrelated noun cannot mint a definite medication visit",()=>{
 for(const text of ["Take 1 tablet after 2 hours.","Rinse mouth after 15 to 30 minutes.","After 30 tablets rinse mouth.","After 6 Jan 2027 rinse mouth.","Rinse mouth after."]){
  for(const w of wires(parseSig(text))){expect(nextDueDoses(w,q)).toEqual([]);}
 }
});
