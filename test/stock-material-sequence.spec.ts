import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig } from "../src";
it.each([";", ".", ", then"])("retains two ordinary material actions separated by %s", separator => {
  const s = "Rinse with water before use" + separator + " rinse with clean water after use";
  const p = parseSig(s);
  expect(p.meta.leftoverText ?? "").toBe("");
  for (const wire of [p.meta.canonical.course, p.fhir, p.fhirNext]) {
    const c = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const a = c.stages.flatMap(s => s.administrations)
      .flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
    expect(a.map(x => [x.predicate.lemma, x.args.find(t => t.role === AdviceArgumentRole.Substance)?.text,
      x.args.find(t => t.role === AdviceArgumentRole.Activity)?.relation])).toEqual([
      ["rinse","water","before"], ["rinse","clean water","after"]
    ]);
  }
});

it.each([3, 4, 8])("keeps all %i consecutive complete procedural bodies", count => {
 const terms: string[] = [];
 for (let i = 0; i < count; i++)
  terms.push(i % 2 ? "rinse with clean water after use" : "rinse with water before use");
 const p = parseSig(terms.join("; "));
 expect(p.meta.leftoverText ?? "").toBe("");
 for (const wire of [p.meta.canonical.course, p.fhir, p.fhirNext]) {
  const actions = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages
    .flatMap(s=>s.administrations).flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
  expect(actions.map((a)=>a.args.find(x=>x.role===AdviceArgumentRole.Activity)?.relation))
    .toEqual(terms.map((_,i)=>i%2?"after":"before"));
 }
});

it.each([3, 4, 8])("keeps all %i consecutive complete procedural bodies in an authored sequence", count => {
 const terms: string[] = [];
 for (let i = 0; i < count; i++)
  terms.push(i % 2 ? "rinse with clean water after use" : "rinse with water before use");
 const p = parseSig(terms.join(", then "));
 expect(p.meta.leftoverText ?? "").toBe("");
 for (const wire of [p.meta.canonical.course, p.fhir, p.fhirNext]) {
  const actions = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages
    .flatMap(s=>s.administrations).flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
  expect(actions.map((a)=>a.args.find(x=>x.role===AdviceArgumentRole.Activity)?.relation))
    .toEqual(terms.map((_,i)=>i%2?"after":"before"));
 }
});
