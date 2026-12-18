import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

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
    const [item] = parseSig("Shake well and take 1 tablet daily.").items;
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(item.meta.leftoverText).toContain("Shake well");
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
