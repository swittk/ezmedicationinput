import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";

const q = { from: "2026-09-28T00:00:00Z", orderedAt: "2026-09-28T00:00:00Z", timeZone: "UTC",
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    toFhirR5Dosages(structuredClone(parsed.fhirNext))];
}

describe("measured administrations selecting compound weekday arguments", () => {
  it.each([
    "Take 1 tablet on Mondays Wednesdays and Fridays.",
    "กิน 1 เม็ด วันจันทร์ วันพุธ และวันศุกร์",
    "กิน 1 เม็ด ในวันจันทร์ วันพุธ และวันศุกร์."
  ])("keeps the written amount with all three selected days: %s", source => {
    expect(parseSig(source).meta.leftoverText).toBeUndefined();
    for (const dosage of views(source)) {
      expect(nextDueDoses(dosage, { ...q, limit: 3 })).toEqual(["2026-09-28T00:00:00+00:00",
        "2026-09-30T00:00:00+00:00", "2026-10-02T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...q }).totalUnits).toBe(3);
    }
  });
  it("retains a measured compound locative weekday list through its own bilingual labels", () => {
    const source = "กิน 1 เม็ด ในวันจันทร์ วันพุธ และวันศุกร์.";
    const labels = new Set<string>();
    for (const wire of views(source)) for (const locale of ["en", "th"] as const)
      labels.add(formatSig(wire, "long", { locale, realizationMode: "normalized" }));
    for (const label of labels) for (const wire of views(label)) {
      expect(nextDueDoses(wire, { ...q, limit: 3 })).toEqual(["2026-09-28T00:00:00+00:00",
        "2026-09-30T00:00:00+00:00", "2026-10-02T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: wire, ...q })).toMatchObject({ totalUnits: 3, unit: "tab" });
    }
  });
  it.each([
    "Take 1 tablet on Mondays Wednesdays and Fridays, and 2 tablets on Saturdays.",
    "กิน 1 เม็ด วันจันทร์ วันพุธ และวันศุกร์ และ 2 เม็ด วันเสาร์"
  ])("keeps the separately measured Saturday from changing the weekday amount: %s", source => {
    expect(parseSig(source).meta.leftoverText).toBeUndefined();
    for (const dosage of views(source)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows.map(row => [row.amounts?.[0]?.quantity.value, row.schedule?.recurrence?.dayOfWeek])).toEqual([
        [1, ["mon", "wed", "fri"]], [2, ["sat"]]
      ]);
      expect(nextDueDoses(dosage, { ...q, limit: 4 })).toEqual(["2026-09-28T00:00:00+00:00",
        "2026-09-30T00:00:00+00:00", "2026-10-02T00:00:00+00:00", "2026-10-03T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...q }).totalUnits).toBe(5);
    }
  });
  it.each([
    "Take 1 tablet on Mondays Wednesdays or Fridays, and 2 tablets on Saturdays",
    "Take 1 tablet on Mondays Wednesdays and Fridays, or 2 tablets on Saturdays"
  ])("does not turn a choice into a mandatory weekday list: %s", source => {
    for (const dosage of views(source))
      expect(() => nextDueDoses(dosage, { ...q, limit: 4 })).toThrowError(expect.objectContaining({code: "alternative-choice-required"}));
  });
  it("does not issue a mandatory Saturday dose for an unresolved fronted indication", () => {
    for (const dosage of views("If dizzy, take 1 tablet on Mondays Wednesdays and Fridays, and 2 tablets on Saturdays")) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.some(row => row.amounts?.some(amount => amount.quantity.value === 2) &&
        !row.asNeeded && !row.predicate)).toBe(false);
    }
  });
});
