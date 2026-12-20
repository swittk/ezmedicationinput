import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("a coordinated consumption predicate without its own Amount", () => {
  it.each([
    "Dissolve 1 sachet in water and drink twice daily",
    "Dissolve 1 sachet in water, then drink twice daily",
    "Dissolve 1 sachet in water and drink BID"
  ])("keeps one prepared dose and its cadence: %s", source => {
    const result = parseSig(source);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1 });
    expect(result.items[0].fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(result.meta.leftoverText ?? "").toBe("");
  });

  it("does not turn a coordinated prohibition into consumption", () => {
    const result = parseSig("Dissolve 1 sachet in water and do not drink twice daily");
    expect(result.items[0].fhir.timing?.repeat?.frequency).toBeUndefined();
    expect(result.meta.leftoverText).toBeUndefined();
    for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course)]) {
      const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "sachet" } }]);
      expect(rows[0].schedule?.recurrence).toBeUndefined();
      expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "dissolve" } },
        { predicate: { lemma: "drink" }, polarity: "negate",
          args: [{ role: "time", text: "twice daily", coding: { code: "BID" } }] }
      ]);
    }
  });
});
