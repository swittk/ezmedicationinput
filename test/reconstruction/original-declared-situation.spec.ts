import {expect,it} from "vitest";
import {AdviceArgumentRole as R,parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits, type ParseOptions} from "../../src";
const q={from:"2027-01-04",orderedAt:"2027-01-04",timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
const condition={role:R.Condition,code:"judgement-x",display:"medication",i18n:{th:"ภาวะเฉพาะ"},localeAliases:{th:["ภาวะเฉพาะ"]}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
function inspect(t:string,o:ParseOptions,fn:(w:ReturnType<typeof wires>[number])=>void){
 const p=parseSig(t,o),seen=new Set<string>();for(const w of wires(p)){fn(w);for(const locale of ["en","th"]){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(seen.has(locale+label))continue;seen.add(locale+label);for(const rw of wires(parseSig(label,{...o,locale})))fn(rw);}}
}
it("keeps a recognized caller Condition out of the unknown medication Theme slot",()=>{
 for(const s of ["Instill the medication in the left eye.","Instill the clinic finding in the left eye."]){
  const opts={instructionConceptMap:{medication:condition,"clinic finding":condition}};
  const w=wires(parseSig(s,opts));for(const x of w){const rows=importCanonicalCourse(x).stages.flatMap(s=>s.administrations);
   expect(rows.flatMap(a=>a.amounts??[])).toEqual([]);
   expect(rows.flatMap(a=>a.syntax?.instructionGraph?.actions?.flatMap(f=>f.args.filter(a=>a.role===R.Theme))??[])).toEqual([]);
  }
 }
 const r=importCanonicalCourse(parseSig("Instill the zorbix in the left eye.",{instructionConceptMap:{medication:condition}}).fhir);
 expect(r.stages.flatMap(s=>s.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions?.flatMap(f=>f.args)??[])).toContainEqual(expect.objectContaining({role:R.Theme,text:"zorbix"}));
});
it("preserves an unevaluable registered situation inside the selected advice; it is neither PRN nor a drug",()=>{
 inspect("Take 1 tablet at noon. Do not drive if medication.",{instructionConceptMap:{medication:condition}},w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),graphs=rows.map(r=>r.syntax?.instructionGraph);
  expect(graphs.some(g=>g?.actions?.some(a=>a.predicate.lemma==="drive"&&a.polarity==="negate")&&g.relations?.some(x=>x.kind==="if"&&x.condition&&"coding" in x.condition&&x.condition.coding?.code==="judgement-x"))).toBe(true);
  expect(rows.flatMap(r=>r.amounts?.map(a=>a.quantity.value)??[])).toEqual([1]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(2);
 });
 for(const s of ["Take 1 tablet daily if medication.","If medication, take 1 tablet at noon."]){
  const p=parseSig(s,{instructionConceptMap:{medication:condition}});expect(p.meta.leftoverText).toBeTruthy();
  for(const w of wires(p))expect(()=>calculateTotalUnits({...q,dosage:w})).toThrow();
 }
});
