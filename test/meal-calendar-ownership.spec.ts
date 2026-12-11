import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const start = "2026-12-05T00:00:00+07:00";
const query = { orderedAt: start, from: start, timeZone: "Asia/Bangkok", limit: 12,
  config: { eventClock: { CM: "08:00", CV: "18:30" } } };

function checkCalendar(source: string, reversed: boolean, locale?: "th") {
  const parsed = locale ? parseSig(source, { locale }) : parseSig(source);
  const original = JSON.stringify(parsed);
  const excluded = reversed ? ["sun", "sat"] : ["sat", "sun"];
  const due = reversed ? ["2026-12-05T07:30:00+07:00", "2026-12-06T18:30:00+07:00"]
    : ["2026-12-05T18:30:00+07:00", "2026-12-06T07:30:00+07:00"];
  for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const before = JSON.stringify(view);
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members.map(item => item.excludedWeekdays)).toEqual(excluded.map(day => [day]));
    expect(members.map(item => item.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["CV"]]);
    expect(members[0].schedule?.recurrence?.offset).toBe(30);
    expect(nextDueDoses(view, query)).toEqual(due);
    expect(calculateTotalUnits({ dosage: view, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
    for (const language of ["en", "th"] as const) {
      const label = formatSig(view, "long", { locale: language, realizationMode: "normalized" });
      const days = language === "en" ? ["except Saturday", "except Sunday"] : ["ยกเว้นวันเสาร์", "ยกเว้นวันอาทิตย์"];
      const first = label.indexOf(days[reversed ? 1 : 0]);
      expect(first).toBeGreaterThanOrEqual(0);
      expect(label.indexOf(days[reversed ? 0 : 1])).toBeGreaterThan(first);
    }
    expect(JSON.stringify(view)).toBe(before);
  }
  expect(JSON.stringify(parsed)).toBe(original);
}

it("keeps the Sunday breakfast exclusion separate from the Saturday dinner exclusion", () => {
  checkCalendar("Take 1 tablet 30 minutes before breakfast except Sunday and with dinner except Saturday for 2 days", true);
});

it("keeps the Saturday breakfast exclusion on the first Thai meal only", () => {
  checkCalendar("กินยา 1 เม็ด ก่อนอาหารเช้า 30 นาที ยกเว้นวันเสาร์ และพร้อมอาหารเย็นยกเว้นวันอาทิตย์ เป็นเวลา 2 วัน", false, "th");
});

it("retains the reversed pair of Thai meal exclusions through both wire formats", () => {
  checkCalendar("กินยา 1 เม็ด ก่อนอาหารเช้า 30 นาที ยกเว้นวันอาทิตย์ และพร้อมอาหารเย็นยกเว้นวันเสาร์ เป็นเวลา 2 วัน", true, "th");
});
