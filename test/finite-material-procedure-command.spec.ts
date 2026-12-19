import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";
import { AdviceArgumentRole } from "../src/types";

it.each([
  ["ทาแล้วล้างออกด้วยน้ำ", "Apply", undefined, undefined, "water"],
  ["1 เม็ด ล้างออกด้วยน้ำ", undefined, 1, undefined, "water"],
  ["ทาวันละ 2 ครั้ง ล้างออกด้วยน้ำสะอาด", "Apply", undefined, 2, "clean water"],
  ["Apply then rinse off with water", "Apply", undefined, undefined, "water"],
  ["Take 1 tablet then rinse with diluent", "Take", 1, undefined, "diluent"],
] as const)("keeps the administration and its own postposed material instruction: %s", (src, method, dose, frequency, material) => {
  const parsed = parseSig(src, { instructionConceptMap: {
    diluent: { role: AdviceArgumentRole.Material, code: "diluent-local", display: "diluent" }
  } });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].method?.text).toBe(method);
    expect(rows[0].amounts?.[0]?.quantity?.value).toBe(dose);
    expect(rows[0].schedule?.recurrence?.frequency).toBe(frequency);
    const actions = rows[0].syntax?.instructionGraph?.actions;
    expect(actions?.map(a => a.predicate.lemma)).toEqual(["rinse"]);
    expect(actions?.[0].args[0].normalized).toBe(material);
    if (material === "diluent") expect(actions?.[0].args[0].conceptId).toBe("diluent-local");
  }
});

it.each([
  ["ล้างออกด้วยน้ำ แล้วซับให้แห้ง", ["rinse", "dry"], ["then"]],
  ["Wait for 30 seconds before rinsing with water then wait for 30 seconds after rinsing with warm water",
    ["wait", "rinse", "wait", "rinse"], ["before", "then", "after"]],
  ["Do not rinse with water", ["rinse"], []],
] as const)("does not promote a subordinate or negated action into a separate dose: %s", (src, lemmas, relations) => {
  const parsed = parseSig(src);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts ?? []).toEqual([]);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(lemmas);
    expect(graph.relations?.map(r => r.kind) ?? []).toEqual(relations);
    if (!relations.length) expect(graph.actions[0].polarity).toBe("negate");
  }
});
