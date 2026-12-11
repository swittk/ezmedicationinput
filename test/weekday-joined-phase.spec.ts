import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  eventClock: { MORN: "08:00", HS: "22:00" }, limit: 2 };
const weekdays = " in the morning on Monday and at bedtime on Wednesday.";

function views(source: string, locale?: "en" | "th") {
  const p = locale ? parseSig(source, { locale }) : parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course)))];
}

function checkPair(source: string, locale?: "en" | "th", prepared = false) {
  for (const input of views(source, locale)) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(3);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].schedule?.recurrence?.dayOfWeek).toBeUndefined();
    expect(rows.slice(1).map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["wed"]]);
    expect(rows.slice(1).map(m => m.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    for (const row of rows.slice(1)) {
      expect(row.amounts?.[0].quantity).toMatchObject({ value: prepared ? 1 : 2, unit: "tab" });
      if (prepared) expect(row.syntax?.instructionGraph?.actions.slice(0, 2).map(a => a.predicate.lemma))
        .toEqual(["dissolve", "drink"]);
    }
    expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-06T22:00:00+00:00"]);
  }
}

it("keeps both weekday positions on the measured instruction following hand washing", () => {
  checkPair("Wash your hands. Take 2 tablets" + weekdays);
});

it("keeps both Thai weekday positions on the measured instruction following hand washing", () => {
  checkPair("ล้างมือ. รับประทาน 2 เม็ดตอนเช้าวันจันทร์ และก่อนนอนวันพุธ", "th");
});

it("retains the preparation on each weekday position after an independent procedure", () => {
  checkPair("Wash your hands. Dissolve 1 tablet in water and drink" + weekdays, "en", true);
  checkPair("ล้างมือ. ละลาย 1 เม็ดในน้ำ แล้วดื่มตอนเช้าวันจันทร์ และก่อนนอนวันพุธ", "th", true);
});

it("keeps the paired weekday amounts local after two preceding phases", () => {
  for (const input of views("Wash your hands. Take 1 tablet on Sunday, then take 2 tablets" + weekdays)) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([undefined, 1, 2, 2]);
    expect(rows.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([undefined, ["sun"], ["mon"], ["wed"]]);
  }
});

it("does not schedule a prohibited administration across the weekday pair", () => {
  for (const input of views("Wash your hands. Do not take 2 tablets" + weekdays)) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows.every(m => !m.amounts?.length)).toBe(true);
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "take" }, polarity: "negate" }]);
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});
