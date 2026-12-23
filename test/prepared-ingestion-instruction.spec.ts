import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Measure 3 mL of medication; swallow.", "measure", 3, "mL", "swallow"],
  ["Dissolve 1 tablet in water; drink", "dissolve", 1, "tab", "drink"],
] as const)("keeps one preparation amount and the following instruction in %s",
  (source, first, value, unit, last) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const form of [parsed.meta.canonical.course!, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toMatchObject([{ quantity: { value, unit } }]);
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual([first, last]);
      expect(graph.actions[0].args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value, unit });
      expect(graph.actions[1].args.some(arg => arg.role === "amount")).toBe(false);
      expect(graph.actions[1].polarity).toBeUndefined();
      expect(graph.relations).toMatchObject([{ kind: "then" }]);
    }
  });

it("retains actual negation on the second instruction", () => {
  const parsed = parseSig("Measure 3 tablets of medication; do not swallow");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const rows = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(rows).toHaveLength(1);
  expect(rows[0].amounts).toMatchObject([{ quantity: { value: 3, unit: "tab" } }]);
  expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([
    { predicate: { lemma: "measure" } }, { predicate: { lemma: "swallow" }, polarity: "negate" }
  ]);
});
