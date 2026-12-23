import {expect,it} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,toFhirR5Dosages} from "../../src";
it("a positive care instruction retains its own elapsed quantity and timing even without any medication or choice",()=>{
 const p=parseSig("Rinse mouth for 10 minutes at noon.");const check=(x:typeof p)=>{
  const m=x.meta.canonical.course!.stages[0].administrations[0],action=m.syntax?.instructionGraph?.actions[0];
  expect(action?.args?.find(x=>x.role==="duration")?.quantity).toEqual({value:10,unit:"min"});
  expect(action?.args?.some(x=>x.role==="time")).toBe(true);
  for(const dosage of [x.meta.canonical.course!,x.fhir,x.fhirNext,toFhirR5Dosages(x.fhirNext)]){
   expect(calculateTotalUnits({dosage,from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d"}).totalUnits).toBe(0);}
 };check(p);for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])for(const locale of ["en","th"] as const){
   const label=formatSig(w,"long",{locale,realizationMode:"normalized"});check(parseSig(label,{locale}));
 }
});