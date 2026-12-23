import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse} from "../../src";
import actions from "../../src/instruction-action-terminology.json";
it("every stock Action with declared verbal Activity forms retains its reference under both registered languages",()=>{
 function identity(p:ReturnType<typeof parseSig>){
  const rows=importCanonicalCourse(p.fhirNext).stages.flatMap(s=>s.administrations);
  expect(rows.flatMap(r=>r.amounts??[])).toEqual([]);
  const a=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate.lemma==="wash")?.args.find(n=>n.role==="activity");
  expect(a?.relation).toBe("after");return a?.conceptId??a?.normalized;
 }
 for(const d of actions.actions)if(d.activityAliases?.length){
  const original=parseSig("After "+d.activityAliases[0]+", wash hands.",{locale:"en"});
  const th=parseSig(formatSig(original.fhir,"long",{locale:"th",realizationMode:"normalized"}),{locale:"th"});
  const en=parseSig(formatSig(th.fhirNext,"long",{locale:"en",realizationMode:"normalized"}),{locale:"en"});
  const expected=identity(original);expect(expected).toBeTruthy();
  expect([identity(th),identity(en)],d.code).toEqual([expected,expected]);
 }
});
