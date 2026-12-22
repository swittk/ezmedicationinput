import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { from: "2026-11-21T12:00:00Z", orderedAt: "2026-11-21T12:00:00Z",
  timeZone: "UTC", durationValue: 12, durationUnit: FhirPeriodUnit.Day, limit: 8 };
function forms(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText || "").toBe("");
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhirNext))];
}

it.each(["On day 5, take 1 tablet at 06:00 once", "From day 5 take 1 tablet at 06:00 once",
  "ตั้งแต่วันที่ 5 กิน 1 เม็ด เวลา 06:00 น. ครั้งเดียว"])(
  "keeps the day index outside a single measured occurrence: %s", source => {
    for (const form of forms(source)) {
      const stages = importCanonicalCourse(form).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 4, unit: "d" } });
      expect(stages[0].administrations).toHaveLength(1);
      expect(stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(nextDueDoses(form, query)).toEqual(["2026-11-25T06:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: form }).totalUnits).toBe(1);
    }
  });

it("keeps two explicit one-time doses on their own numbered treatment days", () => {
  for (const form of forms("From day 3 take 1 tablet at 06:00 once. From day 5 take 2 tablets at 09:00 once.")) {
    const stages = importCanonicalCourse(form).stages;
    expect(stages.map(s => s.start?.displacement?.value)).toEqual([2, 4]);
    expect(stages.flatMap(s => s.administrations.map(a => a.amounts?.[0].quantity?.value))).toEqual([1, 2]);
    expect(nextDueDoses(form, query)).toEqual(["2026-11-23T06:00:00+00:00", "2026-11-25T09:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: form }).totalUnits).toBe(3);
  }
});

it("retains the measured single occurrences on both sides of the sequence", () => {
  for (const form of forms("Take 1 tablet at 06:00 once, then take 2 tablets at 10:00 once.")) {
    const rows = importCanonicalCourse(form).stages.flatMap(s => s.administrations);
    expect(rows.map(a => a.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(a => a.schedule?.recurrence?.count)).toEqual([1, 1]);
    expect(nextDueDoses(form, query)).toEqual(["2026-11-22T06:00:00+00:00", "2026-11-22T10:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: form }).totalUnits).toBe(3);
  }
});

it("keeps a restrictive condition on the one measured occurrence", () => {
  for (const form of forms("Only if dizzy, take 1 tablet at 06:00 once")) {
    expect(nextDueDoses(form, { ...query, evaluateCondition: () => false })).toEqual([]);
    expect(nextDueDoses(form, { ...query, evaluateCondition: () => true })).toEqual(["2026-11-22T06:00:00+00:00"]);
  }
});
