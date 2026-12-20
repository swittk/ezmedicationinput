import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src/index";

describe("uncertified utterance pairs do not abort the parse", () => {
  it.each([
    "Apply daily. Wash hands.",
    "Apply daily and wash hands.",
    "Apply daily, wash hands.",
    "Apply daily then wash hands.",
    "Apply daily and do not rinse.",
    "Wash hands and apply daily.",
    "Shake well and apply daily.",
    "Shake well and take 1 tablet daily."
  ])("returns a reviewable result for %s", sig => {
    const result = parseSig(sig);
    expect(result.items.length).toBeGreaterThan(0);
    // Whatever is not composed stays visible to the reviewer.
    for (const item of result.items) expect(item.fhir.text).toBeTruthy();
  });

  it("keeps the measured administration before a following procedure", () => {
    const [item] = parseSig("Apply 1 g daily and wash hands.").items;
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "g" });
    expect(item.fhir.method?.text).toBe("Apply");
    expect(item.meta.leftoverText).toBeUndefined();
  });

  it("keeps the dose when the preceding procedure stays unparsed", () => {
    const [item] = parseSig("Shake vigorously and take 1 tablet daily.").items;
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(item.meta.leftoverText).toContain("Shake vigorously");
  });

  it("retains the selected manner before the measured daily tablet", () => {
    const parsed = parseSig("Shake well and take 1 tablet daily.");
    expect(parsed.meta.leftoverText).toBeFalsy();
    expect(parsed.items[0].fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const rows = importCanonicalCourse(structuredClone(view)).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: "shake" }, args: [{ role: "manner", normalized: "thoroughly" }]
      }]);
    }
  });
});

describe("an unmeasured administration before an ordered procedure", () => {
  it.each([
    "Apply daily. Wash hands.",
    "Apply daily, wash hands.",
    "Apply daily then wash hands."
  ])("keeps both steps for %s", sig => {
    const { items } = parseSig(sig);
    expect(items).toHaveLength(1);
    const [item] = items;
    expect(item.fhir.method?.text).toBe("Apply");
    expect(item.fhir.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(item.longText).toMatch(/wash hands/i);
    // The hand-washing site never becomes the application site.
    expect(item.fhir.site).toBeUndefined();
    expect(item.fhir.doseAndRate).toBeUndefined();
    expect(item.meta.leftoverText).toBeUndefined();
  });
});
