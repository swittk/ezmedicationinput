import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig } from "../src";
it.each([";", "."])("retains two ordinary material actions separated by %s", separator => {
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
