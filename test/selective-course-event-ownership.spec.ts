import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-11-02T00:00:00+07:00";
const query = { orderedAt: start, from: start, timeZone: "Asia/Bangkok", limit: 20,
  eventClock: { [EventTiming.Breakfast]: "08:00", [EventTiming.Dinner]: "18:30" },
  mealOffsets: { [EventTiming["Before Breakfast"]]: -30, [EventTiming["Before Dinner"]]: -30 } };

it.each([
  "รับประทาน 2 เม็ด ก่อนอาหารเช้าและเย็น เป็นเวลา 3 วัน จากนั้นลดเฉพาะมื้อเช้าเหลือ 1 เม็ดต่ออีก 4 วัน",
  "Take 2 tablets before breakfast and dinner for 3 days, then reduce only the breakfast dose to 1 tablet for 4 days"
])("a selective change keeps the other original meal and both finite courses: %s", source => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const original of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const wire = JSON.parse(JSON.stringify(original));
    const due = nextDueDosesDetailed(wire, query);
    expect(due).toHaveLength(14);
    for (let i = 0; i < due.length; i++) {
      expect(due[i].time.slice(8, 16)).toBe(String(2 + Math.floor(i / 2)).padStart(2, "0") + (i % 2 ? "T18:00" : "T07:30"));
      expect(due[i].administration.amounts?.[0].quantity?.value).toBe(i >= 6 && i % 2 === 0 ? 1 : 2);
    }
    expect(calculateTotalUnits({ dosage: wire, ...query, durationValue: 10, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 24, unit: "tab" });
  }
});
