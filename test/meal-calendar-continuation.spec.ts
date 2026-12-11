import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const start = "2026-12-05T00:00:00+07:00";
const query = { orderedAt: start, from: start, timeZone: "Asia/Bangkok", limit: 3,
  config: { eventClock: { CM: "08:00", CV: "18:30" } } };

function checkMeals(source: string, expected: {
  total: number; secondAmount?: number; dinner?: string; offset?: number; sunday?: boolean; thai?: boolean;
}) {
  const result = expected.thai ? parseSig(source, { locale: "th" }) : parseSig(source);
  const original = JSON.stringify(result);
  const dinner = expected.dinner ?? "18:30";
  const sunday = expected.sunday;
  const times = ["05T" + dinner, sunday ? "06T07:30" : "06T08:00", sunday ? "07T07:30" : "06T" + dinner];
  for (const view of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const saved = JSON.stringify(view);
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, expected.secondAmount ?? 1]);
    expect(members[0].excludedWeekdays).toEqual(["sat"]);
    expect(members[1].excludedWeekdays ?? []).toEqual(sunday ? ["sun"] : []);
    expect(members[1].schedule?.recurrence?.offset).toBe(expected.offset);
    expect(nextDueDoses(view, query)).toEqual(times.map(time => "2026-12-" + time + ":00+07:00"));
    expect(calculateTotalUnits({ dosage: view, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: expected.total, unit: "tab", quantityKind: "scheduled" });
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/except Saturday/g)).toHaveLength(1);
    expect(th.match(/ยกเว้นวันเสาร์/g)).toHaveLength(1);
    if (sunday) {
      expect(en.match(/except Sunday/g)).toHaveLength(1);
      expect(th.match(/ยกเว้นวันอาทิตย์/g)).toHaveLength(1);
      expect(en).not.toContain("Current:");
      expect(th).not.toContain("ปัจจุบัน:");
    }
    expect(JSON.stringify(view)).toBe(saved);
  }
  expect(JSON.stringify(result)).toBe(original);
}

it("imports the full calendar group once when both unbounded meals carry exceptions", () => {
  checkMeals("Take 1 tablet 30 minutes before breakfast except Saturday and with dinner except Sunday",
    { total: 6, sunday: true });
});

it("keeps dinner daily after an exception on breakfast alone", () => {
  checkMeals("Take 1 tablet before breakfast except Saturday and with dinner", { total: 7 });
});

it("keeps the local exception inside a shared two day course", () => {
  checkMeals("Take 1 tablet before breakfast except Saturday and with dinner for 2 days", { total: 3 });
});

it("uses the second dose at dinner after a breakfast exception", () => {
  checkMeals("Take 1 tablet before breakfast except Saturday and 2 tablets with dinner for 2 days",
    { total: 5, secondAmount: 2 });
});

it("retains the independent measured Thai dinner dose", () => {
  checkMeals("กินยา 1 เม็ด ก่อนอาหารเช้า ยกเว้นวันเสาร์ และ 2 เม็ดพร้อมอาหารเย็น",
    { total: 11, secondAmount: 2, thai: true });
});

it("keeps a quantified after dinner event beyond the breakfast exception", () => {
  checkMeals("Take 1 tablet before breakfast except Saturday and 2 hours after dinner for 2 days",
    { total: 3, dinner: "20:30", offset: 120 });
});

it("keeps a trailing Thai offset attached to the dinner event", () => {
  checkMeals("กินยา 1 เม็ด ก่อนอาหารเช้า ยกเว้นวันเสาร์ และก่อนอาหารเย็น 30 นาที",
    { total: 7, dinner: "18:00", offset: 30, thai: true });
});
