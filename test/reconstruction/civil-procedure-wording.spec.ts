import {it,expect} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages} from "../../src";
const q={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",durationValue:3,durationUnit:"d" as const,timeZone:"UTC"};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
it.each([["After 6 Jan 2027 rinse mouth.","after"],["Rinse mouth before 6 Jan 2027.","before"],["Rinse mouth on 6 Jan 2027.","on"],["Rinse mouth until 6 Jan 2027.","until"]] as const)(
 "one civil governor stays with the original procedure in both orders and languages: %s",(sentence,relation)=>{
 for(const source of [sentence+" Take 2 tablets at noon.","Take 2 tablets at noon. "+sentence]){
 const check=(w:any)=>{
 const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),args=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).filter(f=>f.predicate.semanticClass==="cleanse").flatMap(f=>f.args);
 expect(args.some(a=>a.role==="time"&&a.relation===relation&&a.normalized==="2027-01-06")).toBe(true);
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(6);};
 for(const w of wires(parseSig(source))){check(w);for(const locale of ["en","th"]){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});expect(label).not.toMatch(/at (?:after|until|before|on) /i);
 for(const d of wires(parseSig(label,{locale})))check(d);}}
 }});
