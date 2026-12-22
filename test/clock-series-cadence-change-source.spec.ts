import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const th = "รับประทาน 2 แคปซูลเวลา 06:10 13:20 22:30 เป็นเวลา 3 วัน";
const next = " แล้วลดเหลือวันละสองครั้งอีก 4 วัน";
const en = "Take 2 capsules at 06:10, 13:20 and 22:30 for 3 days";
const clocks = ["06:10:00", "13:20:00", "22:30:00"];
const from = "2026-11-02T00:00:00+07:00";
const query = { orderedAt: from, from, timeZone: "Asia/Bangkok", durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 80 };
function fresh(source: string, locale: "th" | "en") {
  const p = parseSig(source, { locale });
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(wire => JSON.parse(JSON.stringify(wire)));
}
it.each([[th, "th"], [en, "en"]] as const)("the written clock series retains its own measured capsules: %s", (source, locale) => {
  for (const dosage of fresh(source, locale)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amounts: [{ quantity: { value: 2, unit: "cap" } }], schedule: { recurrence: { clocks, courseLength: { value: 3 } } } });
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(18);
  }
});
it.each([[th + next, "th"], [en + ", then reduce to twice daily for 4 days", "en"]] as const)(
  "changes only the frequency on the second measured course: %s", (source, locale) => {
    for (const dosage of fresh(source, locale)) {
      const rows = importCanonicalCourse(dosage).stages.map(s => s.administrations[0]);
      expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, r.amounts?.[0]?.quantity?.unit, r.schedule?.recurrence?.clocks, r.schedule?.recurrence?.frequency,
        r.schedule?.recurrence?.courseLength?.value])).toEqual([[2, "cap", clocks, undefined, 3],
        [2, "cap", undefined, 2, 4]]);
      expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(8, 10)))
        .toEqual(["02","02","02","03","03","03","04","04","04","05","05","06","06","07","07","08","08"]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(34);
    }
  });
it("does not lend a different drug form across its own expressly measured second phase", () => {
  for (const dosage of fresh(th + " แล้วรับประทาน 1 เม็ดวันละสองครั้งอีก 4 วัน", "th")) {
    expect(importCanonicalCourse(dosage).stages.map(s => s.administrations[0].amounts?.[0]?.quantity?.unit)).toEqual(["cap","tab"]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "incompatible-dose-units" }));
  }
});
it.each([next.trim(), "ห้าม" + th + next, th.replace("2 แคปซูล", "") + next])(
  "never invents the affirmative dose needed by the later frequency change: %s", source => {
    for (const dosage of fresh(source, "th"))
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
  });
