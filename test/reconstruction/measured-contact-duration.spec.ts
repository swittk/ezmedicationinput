import {expect,it} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages,nextDueDoses} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:4,frequencyDefaults:{byFrequency:{"freq:2/d":["09:00","17:00"]}}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
it.each([
 ["Gargle 10 mL for 30 seconds twice daily then spit.","gargle",30,"s",true],
 ["Swish 10 mL twice daily for 30 seconds then spit.","swish",30,"s",true],
 ["Rinse mouth 10 mL for 2 minutes twice daily.","rinse_mouth",2,"min",false]
] as const)("keeps the original contact duration with the measured oral action, not the course or a flow: %s",(s,head,n,u,spit)=>{
 const check=(w:any)=>{
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const fs=a.flatMap(x=>x.syntax?.instructionGraph?.actions??[]),f=fs.find(f=>f.predicate.lemma===head);
  expect(f?.args.find(x=>x.role==="amount")?.quantity).toMatchObject({value:10,unit:"mL"});
  expect(f?.args.filter(x=>x.role==="duration")).toMatchObject([{relation:"for",quantity:{value:n,unit:u}}]);
  expect(fs.some(x=>x.predicate.semanticClass==="expel")).toBe(spit);
  for(const r of toFhirR5Dosages(w))for(const d of r.doseAndRate??[])expect(d.rateRatio??d.rateQuantity).toBeUndefined();
  expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:40,unit:"mL"});
  expect(nextDueDoses(w,q).map(x=>x.slice(11,16))).toEqual(["09:00","17:00","09:00","17:00"]);
 };
 for(const w of wires(parseSig(s))){check(w);for(const locale of ["en","th"]){const text=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const d of wires(parseSig(text,{locale})))check(d);}}
});
it("a nondosing rinse remains care and a civil course is not contact time",()=>{
 for(const w of wires(parseSig("Swish 1 tablet twice daily.")))expect(toFhirR5Dosages(w).some(x=>x.doseAndRate?.length)).toBe(false);
 for(const w of wires(parseSig("Rinse mouth. Take 1 tablet at noon."))){
  expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:2,unit:"tab"});
 }
 for(const w of wires(parseSig("Gargle 10 mL twice daily for 3 days."))){
  expect(calculateTotalUnits({...q,durationValue:7,dosage:w})).toMatchObject({totalUnits:60,unit:"mL"});
 }
});
