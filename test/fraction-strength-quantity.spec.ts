import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit,
  formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
];
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" },
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

describe("Strength-qualified fractional presentations", () => {
  it.each([
    ["half a 5 mg tablet", 0.5, "5 mg"],
    ["half an 8 mg tablet", 0.5, "8 mg"],
    ["half of a 5 mg tablet", 0.5, "5 mg"],
    ["half 5 mg tablet", 0.5, "5 mg"],
    ["a quarter of a 10 mg tablet", 0.25, "10 mg"],
    ["one half of a 5 mg tablet", 0.5, "5 mg"],
    ["0.5 5 mg tablet", 0.5, "5 mg"],
    ["a 5 mg tablet", 1, "5 mg"],
    ["one and a half 5 mg tablets", 1.5, "5 mg"],
    ["three quarters of a 20 mg tablet", 0.75, "20 mg"],
    ["one and three quarters 4 mg tablets", 1.75, "4 mg"],
    ["half a tablet", 0.5, ""]
  ] as const)("keeps %s as one counted dose", (amount, value, strength) => {
    for (const dosage of views(parseSig("Take " + amount + " daily"))) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(1);
      const orders = stages[0].administrations;
      expect(orders).toHaveLength(1);
      expect(orders[0].amounts).toMatchObject([{ quantity: { value, unit: "tab" } }]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: value * 4, unit: "tab" });
      const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(label.match(/(?<![\d.])\d+(?:\.\d+)?\s*mg\b/giu) ?? []).toEqual(strength ? [strength] : []);
    }
  });

  it("keeps a measured mass without a counted presentation", () => {
    for (const dosage of views(parseSig("Take half a milligram daily"))) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toMatchObject([{ amounts: [{ quantity: { value: 0.5, unit: "mg" } }] }]);
    }
  });
});
