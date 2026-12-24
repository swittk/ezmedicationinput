import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src";
const wires=(s:string,locale:string)=>{const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);};
it("covers the authored consequent linker without treating it as either the clinical finding or another command",()=>{
 for(const w of wires("ถ้าเวียนศีรษะให้ล้างมือ.","th")){
  const english=formatSig(w,"long",{locale:"en",realizationMode:"normalized"}),thai=formatSig(w,"long",{locale:"th",realizationMode:"normalized"});
  expect(english).not.toMatch(/[ก-๙]/u);expect(english.toLowerCase()).toContain("wash");expect(thai.match(/ให้/gu)).toHaveLength(1);
  for(const x of [w,...wires(english,"en"),...wires(thai,"th")]){
   const m=importCanonicalCourse(x).stages.flatMap(s=>s.administrations);expect(m.flatMap(a=>a.amounts??[])).toEqual([]);
   const g=m.flatMap(a=>a.syntax?.instructionGraph?[a.syntax.instructionGraph]:[]).find(g=>g.actions.some(a=>a.predicate.lemma==="wash"))!;
   const n=g.actions.findIndex(a=>a.predicate.lemma==="wash");expect(g.actions).toHaveLength(1);
   expect(g.relations).toContainEqual(expect.objectContaining({kind:"if",toActionIndex:n,condition:expect.objectContaining({coding:expect.objectContaining({system:"http://snomed.info/sct",code:"404640003"})})}));
  }
 }
});