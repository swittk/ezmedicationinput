import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const monday = "2027-01-04T08:00:00+00:00";
const wednesday = "2027-01-06T22:00:00+00:00";
const positions = " in the morning on Monday and at bedtime on Wednesday";
const prepared = "Dissolve 1 tablet in water and drink";
const thai = "ละลาย 1 เม็ดในน้ำ แล้วดื่มตอนเช้าวันจันทร์ และก่อนนอนวันพุธ";

function views(source: string, locale: "en" | "th") {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

it.each([
  { source: "Take 1 tablet" + positions, locale: "en" as const, prepares: false },
  { source: "รับประทาน 1 เม็ดตอนเช้าวันจันทร์ และก่อนนอนวันพุธ", locale: "th" as const, prepares: false },
  { source: prepared + positions, locale: "en" as const, prepares: true },
  { source: thai, locale: "th" as const, prepares: true }
])("evaluates a selective hold only at the second weekday position in $source", ({ source, locale, prepares }) => {
  const guard = locale === "th" ? " งดยามื้อก่อนนอนถ้าชีพจร < 60" : ". Hold the bedtime dose if pulse < 60.";
  for (const input of views(source + guard, locale)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["wed"]]);
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    for (const m of members) {
      expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      if (prepares) expect(m.syntax?.instructionGraph?.actions.slice(0, 2).map(a => a.predicate.lemma))
        .toEqual(["dissolve", "drink"]);
    }
    for (const language of ["en", "th"]) {
      const label = formatSig(input, "long", { locale: language, realizationMode: "normalized" }).toLowerCase();
      for (const day of language === "en" ? ["monday", "wednesday"] : ["วันจันทร์", "วันพุธ"])
        expect(label.split(day)).toHaveLength(2);
    }
    for (const pulse of [50, 60]) {
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { ชีพจร: pulse, pulse });
      const due = pulse < 60 ? [monday, "2027-01-11T08:00:00+00:00"] : [monday, wednesday];
      expect(nextDueDoses(input, { ...query, evaluateCondition, limit: 2 })).toEqual(due);
      expect(calculateTotalUnits({ ...query, dosage: input, evaluateCondition }))
        .toMatchObject({ totalUnits: pulse < 60 ? 1 : 2, unit: "tab" });
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  { text: " at 08:00 on Monday and at 20:00 on Wednesday", due: [monday, "2027-01-06T20:00:00+00:00"] },
  { text: positions + ". Hold the bedtime dose on Wednesday.", due: [monday] },
  { text: positions + ". Hold the morning dose on Monday.", due: [wednesday] },
  { text: " in the morning on Monday and Wednesday and at bedtime on Friday",
    due: [monday, "2027-01-06T08:00:00+00:00", "2027-01-08T22:00:00+00:00"] },
  { text: " in the morning and at bedtime on Monday and Wednesday",
    due: [monday, "2027-01-04T22:00:00+00:00", "2027-01-06T08:00:00+00:00", wednesday] }
])("preserves the authored weekday sets in $text", ({ text, due }) => {
  for (const input of views("Take 1 tablet" + text, "en")) {
    expect(nextDueDoses(input, { ...query, limit: due.length })).toEqual(due);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: due.length, unit: "tab" });
  }
});

it("closes the trailing indication over the whole coordinated administration", () => {
  const text = "Take 1 tablet" + positions + " and in the evening on Friday if pain persists.";
  for (const input of views(text, "en")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["wed"], ["fri"]]);
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
    expect(label.split("if pain persists")).toHaveLength(4);
    expect(calculateTotalUnits({ ...query, eventClock: { ...query.eventClock, EVE: "17:00" }, dosage: input }))
      .toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});

it("keeps the entire final weekday list on the Thai bedtime position", () => {
  for (const input of views(thai + "และวันศุกร์", "th")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["wed", "fri"]]);
    expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([monday, wednesday, "2027-01-08T22:00:00+00:00"]);
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).not.toMatch(/[ก-๙]/u);
  }
});
