import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, parseSig,  toFhirR5Dosages } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const from = "2027-01-01T00:00:00Z";
const q = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: "d" } as const;

describe("numeric fraction following a dose article", () => {
  it.each([
    ["Take a 1/2-1 tablet daily", "tab"],
    ["Take a 1/2 tablet to 1 tablet daily", "tab"],
    ["Take a 0.5 mg to 1 mg daily", "mg"]
  ])("preserves both endpoints rather than executing the lower end alone: %s", (source, unit) => {
    const parsed = parseSig(source);
    const r6 = fresh(parsed.fhirNext);
    for (const view of [parsed.meta.canonical.course!, fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
      const amount = importCanonicalCourse(view).stages[0].administrations[0].amounts?.[0];
      expect(amount?.range).toMatchObject({ low: { value: 0.5, unit }, high: { value: 1, unit } });
      expect(amount?.quantity).toBeUndefined();
      expect(() => calculateTotalUnits({ ...q, dosage: view })).toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });
});
