import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-12-05T00:00:00Z";
const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 5,
  eventClock: { MORN: "08:00", HS: "22:00" }, durationValue: 2, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["รับประทาน 1 เม็ด วันละ 2 ครั้ง เวลา 08:00 น. ยกเว้นวันเสาร์ และเวลา 18:30 น. ยกเว้นวันอาทิตย์", "18:30"],
  ["ละลาย 1 เม็ดในน้ำแล้วดื่มเวลา 8 น. ยกเว้นวันเสาร์ และเวลา 18 น. ยกเว้นวันอาทิตย์", "18:00"],
  ["ละลาย 1 เม็ดในน้ำแล้วดื่มเวลา 08:00 ยกเว้นวันเสาร์ และเวลา 18:30 ยกเว้นวันอาทิตย์", "18:30"],
  ["ละลาย 1 เม็ดในน้ำแล้วดื่มตอนเช้า ยกเว้นวันเสาร์ และก่อนนอน ยกเว้นวันอาทิตย์", "22:00"]
] as const)("retains Saturday evening and Sunday morning in %s", (source, evening) => {
  const p = parseSig(source + " เป็นเวลา 2 วัน", { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = structuredClone(view);
    expect(nextDueDoses(input, options)).toEqual([
      "2026-12-05T" + evening + ":00+00:00", "2026-12-06T08:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...options, dosage: input }).totalUnits).toBe(2);
  }
});

it("keeps each named time in a two-day BID direction with different weekend exceptions", () => {
  const p = parseSig("Take 1 tablet BID in the morning except Saturday and at bedtime except Sunday for 2 days",
    { locale: "en" });
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    expect(nextDueDoses(structuredClone(view), options)).toEqual([
      "2026-12-05T22:00:00+00:00", "2026-12-06T08:00:00+00:00"
    ]);
  }
});

it.each(["", "."])("keeps the second time every day with terminal punctuation %s", end => {
  const p = parseSig("Take 1 tablet in the morning except Monday and at bedtime" + end, { locale: "en" });
  const monday = "2027-01-04T00:00:00Z";
  const week = { ...options, orderedAt: monday, from: monday, durationValue: 7 };
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = structuredClone(view);
    expect(nextDueDoses(input, week)[0]).toBe("2027-01-04T22:00:00+00:00");
    expect(calculateTotalUnits({ ...week, dosage: input }).totalUnits).toBe(13);
  }
});
