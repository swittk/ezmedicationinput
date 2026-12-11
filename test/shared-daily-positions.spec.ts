import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const start = "2026-12-05T00:00:00+07:00";
const query = { from: start, orderedAt: start, timeZone: "Asia/Bangkok", limit: 8,
  config: { eventClock: { CM: "08:00", CV: "18:30" } } };

function forms(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

function positions(source: string, breakfast: string, sunday = true) {
  const due = ["2026-12-05T18:30:00+07:00", "2026-12-06T" + breakfast + ":00+07:00"];
  if (!sunday) due.push("2026-12-06T18:30:00+07:00");
  for (const dosage of forms(source)) {
    const saved = JSON.stringify(dosage);
    const course = importCanonicalCourse(dosage);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 1]);
    expect(members.map(m => m.schedule?.recurrence?.frequency)).toEqual([1, 1]);
    expect(members.map(m => m.excludedWeekdays ?? [])).toEqual([["sat"], sunday ? ["sun"] : []]);
    expect(nextDueDoses(dosage, query)).toEqual(due);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: due.length, unit: "tab", quantityKind: "scheduled" });
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/except Saturday/g)).toHaveLength(1);
    expect(th.match(/ยกเว้นวันเสาร์/g)).toHaveLength(1);
    expect(en.includes("except Sunday")).toBe(sunday);
    expect(th.includes("ยกเว้นวันอาทิตย์")).toBe(sunday);
    expect(JSON.stringify(dosage)).toBe(saved);
  }
}

it("counts two distinct clock positions under one BID with separate exceptions", () => {
  positions("Take 1 tablet BID at 08:00 except Saturday and at 18:30 except Sunday for 2 days", "08:00");
});

it("keeps the second clock unrestricted after an excluded morning", () => {
  positions("Take 1 tablet twice daily at 08:00 except Saturday and at 18:30 for 2 days", "08:00", false);
});

it("combines a selected clock and a distinct meal under one daily count", () => {
  positions("Take 1 tablet BID at 08:00 except Saturday and with dinner except Sunday for 2 days", "08:00");
});

it("preserves the breakfast offset without copying its exception to dinner", () => {
  positions("Take 1 tablet BID 30 minutes before breakfast except Saturday and with dinner for 2 days", "07:30", false);
});

it("keeps the two Thai meal calendars under the single authored daily count", () => {
  positions("รับประทาน 1 เม็ด วันละ 2 ครั้ง ก่อนอาหารเช้า ยกเว้นวันเสาร์ และพร้อมอาหารเย็น ยกเว้นวันอาทิตย์ เป็นเวลา 2 วัน", "08:00");
});

it("does not turn a repeated clock or incomplete daily list into a complete supply", () => {
  for (const source of [
    "Take 1 tablet BID at 08:00 except Saturday and at 08:00 except Sunday for 2 days",
    "Take 1 tablet three times daily at 08:00 except Saturday and at 18:30 except Sunday for 2 days"
  ]) {
    for (const dosage of forms(source)) {
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it("allocates morning and bedtime once each under one daily count in either language", () => {
  for (const source of [
    "Take 1 tablet BID in the morning except Saturday and at bedtime except Sunday for 2 days",
    "รับประทาน 1 เม็ด วันละ 2 ครั้ง ตอนเช้า ยกเว้นวันเสาร์ และก่อนนอน ยกเว้นวันอาทิตย์ เป็นเวลา 2 วัน"
  ]) {
    for (const dosage of forms(source)) {
      const saved = JSON.stringify(dosage);
      const members = importCanonicalCourse(dosage).stages[0].administrations;
      expect(members.map(m => m.schedule?.recurrence?.frequency)).toEqual([1, 1]);
      expect(members.map(m => m.excludedWeekdays)).toEqual([["sat"], ["sun"]]);
      expect(nextDueDoses(dosage, query)).toEqual([
        "2026-12-05T22:00:00+07:00", "2026-12-06T08:00:00+07:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/in the morning.*except Saturday.*at bedtime.*except Sunday/);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/เช้า.*ยกเว้นวันเสาร์.*ก่อนนอน.*ยกเว้นวันอาทิตย์/);
      expect(JSON.stringify(dosage)).toBe(saved);
    }
  }
});

it("uses the selected Thai morning beside a clock with its own calendar", () => {
  positions("รับประทาน 1 เม็ด วันละ 2 ครั้ง ตอนเช้า ยกเว้นวันเสาร์ และเวลา 18:30 น. ยกเว้นวันอาทิตย์ เป็นเวลา 2 วัน", "08:00");
});

it("keeps repeated or incomplete named positions insufficient for scheduled supply", () => {
  for (const source of [
    "Take 1 tablet BID in the morning except Saturday and in the morning except Sunday for 2 days",
    "Take 1 tablet three times daily in the morning except Saturday and at bedtime except Sunday for 2 days",
    "รับประทาน 1 เม็ด วันละ 3 ครั้ง ตอนเช้า ยกเว้นวันเสาร์ และก่อนนอน ยกเว้นวันอาทิตย์ เป็นเวลา 2 วัน",
    "รับประทาน 1 เม็ด วันละ 2 ครั้ง ตอนเช้า ยกเว้นวันเสาร์ และตอนเช้า ยกเว้นวันอาทิตย์ เป็นเวลา 2 วัน"
  ]) {
    for (const dosage of forms(source)) {
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});
