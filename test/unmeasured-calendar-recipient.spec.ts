import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC",
  eventClock: { MORN: "08:00", HS: "22:00", EVE: "18:00" }, limit: 3,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function check(source: string, error: string) {
  const parsed = parseSig(source, { locale: "en" });
  for (const original of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(original));
    const rows = importCanonicalCourse(input).stages[0].administrations.slice(-2);
    expect(rows.map(m => m.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    expect(rows.map(m => m.excludedWeekdays)).toEqual([["tue"], undefined]);
    expect(rows.some(m => m.amounts?.length)).toBe(false);
    expect(nextDueDoses(input, query)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: error }));
  }
}

it("excludes the Tuesday morning application after an independently measured pour and wash", () => {
  check("Pour 2 mL into the palm; wash your hands; clean the wound; apply in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.", "timing-required");
});

it("keeps the Tuesday bedtime application after a separate pour and rinse", () => {
  check("Pour 1 mL into the palm; rub hands together; rinse the wound; then apply in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.", "timing-required");
});

it("selects the held morning of an administration without an amount", () => {
  check("Apply in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.", "missing-dose");
});
