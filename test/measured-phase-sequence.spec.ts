import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const courses = {
  en: [
    "Take 8 tablets every morning for 2 days", "6 tablets by mouth every morning for 3 days",
    "4 tablets before breakfast for 3 days", "2 tablets daily for 5 days",
    "1 tablet daily for 7 days", "half a tablet every morning for 7 days"
  ].join(" then "),
  th: [
    "รับประทานยา 8 เม็ด ทุกเช้า 2 วัน", "6 เม็ด ทุกเช้า 3 วัน", "4 เม็ด ก่อนอาหารเช้า 3 วัน",
    "2 เม็ด วันละครั้ง 5 วัน", "1 เม็ด วันละครั้ง 7 วัน", "ครึ่งเม็ด ทุกเช้า 7 วัน"
  ].join(" จากนั้น ")
};

it.each(["en", "th"] as const)("retains each measured %s phase and its local course bound", locale => {
  const result = parseSig(courses[locale], { locale });
  const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC",
    eventClock: { MORN: "08:00", ACM: "07:30" }, limit: 40 };
  for (const form of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const course = importCanonicalCourse(form);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1, 1, 1, 1, 1, 1]);
    const members = course.stages.map(s => s.administrations[0]);
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([8, 6, 4, 2, 1, 0.5]);
    expect(members.map(m => m.schedule?.recurrence?.courseLength?.value)).toEqual([2, 3, 3, 5, 7, 7]);
    const due = nextDueDoses(form, query);
    expect(due).toHaveLength(27);
    expect([due[0], due[5], due[26]]).toEqual([
      "2026-12-01T08:00:00+00:00", "2026-12-06T07:30:00+00:00", "2026-12-27T08:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: form, durationValue: 35, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 66.5, unit: "tab" });
  }
});

it("leaves the last maintenance dose open after two independently bounded shorthand phases", () => {
  const parsed = parseSig("4 tabs qAM x3d then 2 tabs qHS x2d then 1 tab qAM", { locale: "en" });
  expect(parsed.fhir.map(row => row.timing?.repeat?.boundsDuration?.value)).toEqual([3, 2, undefined]);
  for (const form of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC",
      eventClock: { MORN: "08:00", HS: "21:00" } };
    expect(nextDueDoses(form, { ...query, limit: 6 }).slice(3)).toEqual([
      "2026-12-04T21:00:00+00:00", "2026-12-05T21:00:00+00:00", "2026-12-06T08:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: form, durationValue: 10, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 21, unit: "tab" });
  }
});

it.each([
  {
    source: "Take 2 tablets by mouth on Mondays for 2 weeks then 1 tablet every Tuesday for 3 weeks then half a tablet every Friday for 4 weeks",
    amounts: [2, 1, 0.5], route: "by mouth", count: 9, last: "2027-02-05T00:00:00+00:00", totalUnits: 9, unit: "tab"
  },
  {
    source: "Inject 8 units subcutaneously every morning for 3 days then 6 units every evening for 2 days then 4 units every morning for 5 days",
    amounts: [8, 6, 4], route: "subcutaneous", count: 10, last: "2026-12-16T08:00:00+00:00", totalUnits: 56, unit: "[iU]"
  }
])("preserves the route, cadence and supply across the independently measured phases · $source", c => {
  const parsed = parseSig(c.source, { locale: "en" });
  const query = { orderedAt: "2026-12-07T00:00:00Z", from: "2026-12-07T00:00:00Z", timeZone: "UTC",
    eventClock: { MORN: "08:00", EVE: "18:00" }, limit: 40 };
  for (const form of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const members = importCanonicalCourse(form).stages.map(stage => stage.administrations[0]);
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual(c.amounts);
    expect(members.map(m => m.route?.text)).toEqual([c.route, c.route, c.route]);
    const due = nextDueDoses(form, query);
    expect(due).toHaveLength(c.count);
    expect(due[due.length - 1]).toBe(c.last);
    expect(calculateTotalUnits({ ...query, dosage: form, durationValue: 80, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: c.totalUnits, unit: c.unit });
  }
});

it.each([
  "Take 1 tablet at 08:00 from week 2 take 2 tablets at 20:00",
  "Take 1 tablet at 08:00 in week 2 take 2 tablets at 20:00",
  "กิน 1 เม็ดเวลา 08:00 ในสัปดาห์ที่ 2 กิน 2 เม็ดเวลา 20:00"
])("starts the second measured clock at the unpunctuated treatment index in %s", source => {
  const result = parseSig(source);
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 14 };
  for (const dosage of [result.meta.canonical.course!, structuredClone(result.fhir), structuredClone(result.fhirNext)]) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    expect(stages.map(s => s.administrations[0].amounts?.[0].quantity?.value)).toEqual([1, 2]);
    const due = nextDueDoses(dosage, query);
    expect([due[0], due[6], due[7], due[13]]).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-07T08:00:00+00:00",
      "2027-01-08T20:00:00+00:00", "2027-01-14T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(21);
  }
});

it("keeps the earlier clock active when an overt conjunction adds a later one", () => {
  const result = parseSig("Take 1 tablet at 08:00 and from week 2 take 2 tablets at 20:00");
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 9 };
  for (const dosage of [result.meta.canonical.course!, structuredClone(result.fhir), structuredClone(result.fhirNext)]) {
    expect(importCanonicalCourse(dosage).stages.map(s => s.administrations.length)).toEqual([2]);
    expect(nextDueDoses(dosage, query).slice(7)).toEqual(["2027-01-08T08:00:00+00:00", "2027-01-08T20:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(28);
  }
});

function freshPhasedCourse(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), fresh(parsed.fhirNext)];
}

it("keeps the weekday course and each later measured amount under the omitted Method", () => {
  const source = "Take 1 tablet on Monday and Thursday for 2 weeks; then 2 tablets at 22:00 for 3 days; then half a tablet at 09:00 for 2 days.";
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 20 };
  for (const form of freshPhasedCourse(source)) {
    const course = importCanonicalCourse(form);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1, 1, 1]);
    const members = course.stages.map(s => s.administrations[0]);
    expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 0.5]);
    expect(members.map(m => m.schedule?.recurrence?.courseLength?.value)).toEqual([2, 3, 2]);
    expect(members.map(m => m.route?.text)).toEqual(["by mouth", "by mouth", "by mouth"]);
    expect(nextDueDoses(form, query).map(t => t.slice(0, 10))).toEqual([
      "2027-01-04", "2027-01-07", "2027-01-11", "2027-01-14",
      "2027-01-18", "2027-01-19", "2027-01-20", "2027-01-21", "2027-01-22"
    ]);
  }
});

it("does not duplicate a later bounded phase for the preceding phase's real choice", () => {
  const source = "Take 1 tablet by mouth at 07:00 or noon for 2 days; then 2 tablets at 22:00 for 3 days.";
  for (const form of freshPhasedCourse(source)) {
    const course = importCanonicalCourse(form);
    expect(course.stages.map(s => s.administrations.length)).toEqual([2, 1]);
    const [a, b] = course.stages[0].administrations;
    const [next] = course.stages[1].administrations;
    expect(a.choice?.groupId).toBeTruthy();
    expect(a.choice?.groupId).toBe(b.choice?.groupId);
    expect(a.choice?.branchId).not.toBe(b.choice?.branchId);
    expect(next.choice).toBeUndefined();
    expect(next.amounts?.[0]?.quantity?.value).toBe(2);
    expect(next.schedule?.recurrence?.courseLength?.value).toBe(3);
    expect(next.schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
    expect(next.route?.text).toBe("by mouth");
  }
});

it("retains Thai measured phases with independently written times and one Method", () => {
  for (const form of freshPhasedCourse("กิน 1 เม็ดเวลา 08:00 2 วัน จากนั้น 2 เม็ดเวลา 20:00 3 วัน")) {
    const members = importCanonicalCourse(form).stages.map(s => s.administrations[0]);
    expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(members.map(m => m.schedule?.recurrence?.courseLength?.value)).toEqual([2, 3]);
    expect(members.map(m => m.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
  }
});
