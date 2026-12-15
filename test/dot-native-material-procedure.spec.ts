import { expect, it } from "vitest";
import { parseSig } from "../src";

it.each(["then", "before"] as const)("retains both authored material events across %s", middle => {
  const source = "Wait for 30 seconds before rinsing with water " + middle +
    " wait for 30 seconds after rinsing with warm water";
  const result = parseSig(source, { locale: "en" });
  expect(result.meta.leftoverText).toBeUndefined();
  const administrations = result.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(administrations).toHaveLength(1);
  const graph = administrations[0].syntax!.instructionGraph!;
  expect(graph.actions.map(action => [action.predicate.lemma, action.args[0].text])).toEqual([
    ["wait", "for 30 seconds"], ["rinse", "water"],
    ["wait", "for 30 seconds"], ["rinse", "warm water"]
  ]);
  expect(graph.relations?.map(rule => [rule.kind, rule.fromActionIndex, rule.toActionIndex])).toEqual([
    ["before", 0, 1], [middle, 1, 2], ["after", 2, 3]
  ]);
});


it("keeps the distinct relative endpoints in an extended linked program", () => {
  const source = Array.from({ length: 4 }, (_, index) =>
    "Wait for 30 seconds " + (index % 2 ? "after rinsing with warm water" : "before rinsing with water")).join(" then ");
  const baseline = parseSig(source, { locale: "en" });
  const extended = parseSig(source, { locale: "en", instructionConceptMap: Object.fromEntries(
    Array.from({ length: 64 }, (_, index) => [
      "unrelated-procedure-material-" + index,
      { role: "material" as const, display: "Unrelated material " + index }
    ])
  ) });
  expect(extended.meta.leftoverText).toBeUndefined();
  expect(extended.fhir).toEqual(baseline.fhir);
  expect(extended.fhirNext).toEqual(baseline.fhirNext);
  const [member] = extended.meta.canonical.course!.stages[0].administrations;
  const graph = member.syntax!.instructionGraph!;
  expect(graph.actions.map(action => action.predicate.lemma)).toEqual([
    "wait", "rinse", "wait", "rinse", "wait", "rinse", "wait", "rinse"
  ]);
  expect(new Set(graph.actions.map(action => action.span.start)).size).toBe(8);
  expect(graph.relations?.map(rule => rule.kind)).toEqual([
    "before", "then", "after", "then", "before", "then", "after"
  ]);
});
