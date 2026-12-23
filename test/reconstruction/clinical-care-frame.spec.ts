import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,parseSig,toFhirR5Dosages} from "../../src";
const days={orderedAt:"2027-01-04",from:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
const wires=(text:string,locale?:string)=>{const p=parseSig(text,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>structuredClone(x));};
function views(source:string){const raw=wires(source);const labels=new Map<string,string>();
 for(const w of raw)for(const l of ["en","th"])labels.set(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l);
 return [...raw,...Array.from(labels,([label,l])=>wires(label,l)).flat()];}
it.each(["Rinse the right eye with water at noon; then discard the water.","Rinse the right eye at noon with water; then discard the water."])("keeps the genuine care predicate, Site, material, and clock as independent arguments on raw and normalized carriers: %s",source=>{
 for(const w of views(source)){const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),g=a.flatMap(m=>m.syntax?.instructionGraph?[m.syntax.instructionGraph]:[]).find(x=>x.actions.some(f=>f.predicate.lemma==="rinse"))!;
  const r=g.actions.findIndex(x=>x.predicate.lemma==="rinse"),t=g.actions.findIndex(x=>x.predicate.lemma==="discard");expect(r).toBeGreaterThanOrEqual(0);expect(t).toBeGreaterThanOrEqual(0);
  expect(g.actions[r].args).toEqual(expect.arrayContaining([expect.objectContaining({role:"site",coding:expect.objectContaining({code:"1290032005"})}),expect.objectContaining({role:"substance",conceptId:"water",relation:"with"}),expect.objectContaining({role:"time"})]));
  expect(g.actions[t].args.map(a=>a.role)).toEqual(["substance"]);expect(g.relations?.some(x=>x.kind==="then"&&x.fromActionIndex===r&&x.toActionIndex===t)).toBe(true);
  expect(calculateTotalUnits({...days,dosage:w}).totalUnits).toBe(0);
 }});
it("preserves a real coded material instruction when local Time refines the same original frame",()=>{
 for(const w of views("Take with plenty of water at noon.")){const p=importCanonicalCourse(w),a=p.stages.flatMap(s=>s.administrations);
  expect(a.some(r=>r.additionalInstructions?.some(x=>x.coding?.some(c=>c.code==="419303009")))).toBe(true);
  expect(a.some(r=>r.syntax?.instructionGraph?.actions?.some(f=>f.args.some(x=>x.role==="substance"&&x.conceptId==="plenty-of-water")&&f.args.some(x=>x.role==="time")))).toBe(true);
  expect(calculateTotalUnits({...days,dosage:w}).totalUnits).toBe(0);
 }});
