import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2026-11-02T00:00:00+07:00";
const options = { orderedAt: from, from, timeZone: "Asia/Bangkok", durationValue: 21, durationUnit: FhirPeriodUnit.Day, limit: 90 };
const first = "Take 2 tablets at 07:00 and 19:00 daily. ";
const changed = "From week 3 add half a tablet at 15:00 daily.";
function views(source: string) {
  const value = parseSig(source);
  return [value.meta.canonical.course!, value.fhir, value.fhirNext, toFhirR5Dosages(value.fhirNext)].map(w => JSON.parse(JSON.stringify(w)));
}

it.each([first + changed, "กิน 2 เม็ด เวลา 07:00 และ 19:00 ทุกวัน. ตั้งแต่สัปดาห์ที่ 3 เพิ่มอีกครึ่งเม็ดเวลา 15:00 ทุกวัน."])(
  "keeps both original amounts and the selected addition's own week three and clock: %s", source => {
    for (const w of views(source)) {
      const stages = importCanonicalCourse(w).stages;
      expect(stages.map(s => s.administrations.map(r => [r.amounts?.[0]?.quantity?.value, r.schedule?.recurrence?.clocks])))
        .toEqual([[[2, ["07:00:00","19:00:00"]]], [[2, ["07:00:00","19:00:00"]],[0.5, ["15:00:00"]]]]);
      const due = nextDueDosesDetailed(w, options).filter(d => d.time.slice(0, 10) < "2026-11-23");
      expect(due).toHaveLength(49);
      expect(due.filter(x => x.time.slice(11,16) === "15:00").map(x => x.time.slice(8,10)))
        .toEqual(["16","17","18","19","20","21","22"]);
      expect(calculateTotalUnits({ dosage:w, ...options }).totalUnits).toBe(87.5);
    }
  });

it("does not borrow the standing tablet unit for the separately measured added capsules", () => {
  for (const w of views(first + changed.replace("tablet", "capsule"))) {
    expect(importCanonicalCourse(w).stages[1].administrations.map(r => r.amounts?.[0]?.quantity?.unit)).toEqual(["tab","cap"]);
    expect(() => calculateTotalUnits({ dosage:w, ...options })).toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
  }
});

it.each([[first + changed.replace("From week 3 ", ""), 94.5],
  [first + changed.replace("add", "take"), 59.5]] as const)(
  "distinguishes an unindexed addition and an actual replacement from a new indexed addition: %s", (source, count) => {
    for (const dosage of views(source)) expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(count);
  });

it("does not treat the positive time on a negated addition as an independently granted half tablet", () => {
  for (const dosage of views(first + changed.replace("add", "do not add")))
    expect(() => calculateTotalUnits({ dosage, ...options })).toThrow();
});
