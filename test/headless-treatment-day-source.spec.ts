import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const q = { from: "2026-11-21T12:00:00Z", orderedAt: "2026-11-21T12:00:00Z", timeZone: "UTC",
  durationValue: 8, durationUnit: FhirPeriodUnit.Day, limit: 9 };
function forms(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhirNext))];
}

it.each(["On day 5, 1 tablet at 06:00 once", "Day 5, 1 tablet at 06:00 once"])(
  "never administers the numbered day as a second unmeasured dose: %s", source => {
    for (const f of forms(source)) {
      const stages = importCanonicalCourse(f).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 4, unit: "d" } });
      expect(stages[0].administrations.map(a => a.amounts?.[0].quantity?.value)).toEqual([1]);
      expect(nextDueDoses(f, q)).toEqual(["2026-11-25T06:00:00+00:00"]);
      expect(calculateTotalUnits({ ...q, dosage: f }).totalUnits).toBe(1);
    }
  });

it("keeps a numbered start open rather than bounding a daily regimen to one day", () => {
  for (const f of forms("Starting on day 5, 1 tablet daily for 2 days.")) {
    const stage = importCanonicalCourse(f).stages[0];
    expect(stage.start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 4, unit: "d" } });
    expect(stage.administrations[0].schedule?.recurrence?.courseLength?.value).toBe(2);
    expect(calculateTotalUnits({ ...q, dosage: f }).totalUnits).toBe(2);
    expect(nextDueDoses(f, q).map(x => x.slice(0, 10))).toEqual(["2026-11-25", "2026-11-26"]);
  }
});

it("keeps two numbered instructions attached to the two actual amounts", () => {
  for (const f of forms("On day 5, 1 tablet at 06:00 once, then on day 7, 2 tablets at 08:00 once.")) {
    const stages = importCanonicalCourse(f).stages;
    expect(stages.map(s => s.start?.displacement?.value)).toEqual([4, 6]);
    expect(stages.flatMap(s => s.administrations.map(a => a.amounts?.[0].quantity?.value))).toEqual([1, 2]);
    expect(nextDueDoses(f, q)).toEqual(["2026-11-25T06:00:00+00:00", "2026-11-27T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...q, dosage: f }).totalUnits).toBe(3);
  }
});

it.each(["Hold on day 5, 2 tablets daily", "Avoid 1 tablet on day 5, 2 tablets daily"])(
  "does not reuse a warning's selected day as a positive administration: %s", source => {
    for (const f of forms(source)) {
      expect(importCanonicalCourse(f).stages.flatMap(s => s.administrations.flatMap(a => a.amounts ?? []))).toEqual([]);
      expect(nextDueDoses(f, q)).toEqual([]);
    }
  });
