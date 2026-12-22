import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src/index";
const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  durationValue: 9, durationUnit: "d" as const, limit: 11 };
function views(text: string, assumeSingleDiscreteDose: boolean) {
  const p = parseSig(text, { assumeSingleDiscreteDose, context: { dosageForm: "tablet" } });
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(value => JSON.parse(JSON.stringify(value)) as typeof value);
}
describe("scheduled Manner and its authored successor", () => {
  const measured = [
    "Swallow whole daily for 7 days then take 2 tablets twice daily.",
    "กลืนทั้งเม็ดวันละครั้งเป็นเวลา 7 วัน แล้วกิน 2 เม็ดวันละ 2 ครั้ง"
  ];
  it.each(measured)("starts the true two-tablet phase only after seven days: %s", text => {
    for (const w of views(text, true)) {
      const visits = nextDueDosesDetailed(w, query);
      expect(visits.slice(0,7).map(v => [v.time.slice(8,10), v.administration.amounts?.[0]?.quantity?.value]))
        .toEqual(["04","05","06","07","08","09","10"].map(day => [day, 1]));
      expect(visits.slice(7).map(v => [v.time.slice(8,10), v.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["11",2],["11",2],["12",2],["12",2]]);
      expect(calculateTotalUnits({ ...query, dosage: w }).totalUnits).toBe(15);
    }
  });
  it.each(measured)("does not invent an unstated first amount when the assumption is off: %s", text => {
    for (const w of views(text, false)) {
      const [earlier, later] = importCanonicalCourse(w).stages;
      expect(earlier.administrations[0].amounts?.[0]?.quantity).toBeUndefined();
      expect(later.administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(() => calculateTotalUnits({ ...query, dosage: w })).toThrow(expect.objectContaining({ code: "missing-dose" }));
    }
  });
  it("keeps the daily schedule on Swallow and does not schedule negative Chew", () => {
    for (const w of views("Swallow whole daily, do not chew", true)) {
      const rows = importCanonicalCourse(w).stages.flatMap(s => s.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(formatSig(w, "long", {locale:"en", realizationMode:"normalized"})).toContain("Do not chew");
      expect(calculateTotalUnits({ ...query, dosage: w }).totalUnits).toBe(9);
    }
  });
});
