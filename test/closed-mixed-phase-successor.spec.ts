import { expect, it } from "vitest";
import {
  calculateTotalUnits, EventTiming, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig
} from "../src/index";

const from = "2026-11-01T00:00:00Z";
const query = {
  orderedAt: from, from, timeZone: "UTC", limit: 8,
  eventClock: { [EventTiming.Noon]: "12:00" }
};
const days = { durationValue: 4, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["ประโยคที่มีเวลาของช่วงถัดไป", "รับประทาน 1 เม็ดเวลา 07:00, เที่ยง และ 19:00 นาน 2 วัน; แล้ว 2 เม็ดเวลา 22:00", "22:00"],
  ["a terminal period and no next Time", "Take 1 tablet at 07:00, noon and 19:00 for 2 days; then 2 tablets.", undefined]
] as const)("preserves a separately measured phase after a bounded mixed schedule: %s", (_description, source, clock) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(2);
    const first = stages[0].administrations[0], next = stages[1].administrations[0];
    expect(first.amounts?.[0]?.quantity.value).toBe(1);
    expect(first.schedule?.recurrence).toMatchObject({
      anchors: ["NOON"], clocks: ["07:00:00", "19:00:00"], courseLength: { value: 2 }
    });
    expect(next.amounts?.[0]?.quantity.value).toBe(2);
    const due = nextDueDoses(dosage, query).map(time => time.slice(8, 16));
    expect(due.slice(0, 6)).toEqual(["01T07:00", "01T12:00", "01T19:00", "02T07:00", "02T12:00", "02T19:00"]);
    if (clock) {
      expect(next.schedule?.recurrence?.clocks).toEqual([clock + ":00"]);
      expect(next.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(due.slice(6)).toEqual(["03T" + clock, "04T" + clock]);
      expect(calculateTotalUnits({ dosage, ...query, ...days })).toMatchObject({ totalUnits: 10, unit: "tab" });
    } else {
      expect(next.schedule).toBeUndefined();
      expect(due).toHaveLength(6);
      expect(() => calculateTotalUnits({ dosage, ...query, ...days })).toThrowError(
        expect.objectContaining({ code: "timing-required" })
      );
    }
  }
});
