import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Shake well. Wash hands.", ["shake", "wash"], 1, "thoroughly"],
  ["ล้างมือ. ถูเบาๆ.", ["wash", "rub"], 0, "gently"]
] as const)("preserves a single administration with a separate manner in %s", (source, order, primary, manner) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].method?.coding?.[0].code).toBe("785900008");
    expect(rows[0].target?.coding?.[0].code).toBe("85562004");
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(order);
    expect(graph.primaryOwnership?.administrationActionIndex).toBe(primary);
    expect(graph.actions[1 - primary].args).toMatchObject([{ role: "manner", conceptId: manner }]);
    expect(graph.relations).toMatchObject([{ fromActionIndex: 0, toActionIndex: 1, kind: "then", implicit: true }]);
  }
});

it.each([2, 4, 8])("retains each separate procedure before the one selected site (%i pairs)", count => {
  const parsed = parseSig("Shake well. Gargle. ".repeat(count) + "Wash hands.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
  expect(graph.actions.map(action => action.predicate.lemma)).toEqual([
    ...Array.from({ length: count }, () => ["shake", "gargle"]).flat(), "wash"
  ]);
  expect(graph.primaryOwnership?.administrationActionIndex).toBe(count * 2);
  expect(graph.relations).toHaveLength(count * 2);
});

it("does not make a preparation manner the owner of a later tablet dose", () => {
  const parsed = parseSig("Shake well. Take 1 tablet twice daily.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const [row] = importCanonicalCourse(parsed.fhirNext).stages[0].administrations;
  expect(row.method?.coding?.[0].code).toBe("738990001");
  expect(row.amounts).toHaveLength(1);
  expect(row.schedule?.recurrence?.frequency).toBe(2);
  expect(row.syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("shake");
});
