import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const start = "2027-01-01T00:00:00Z";
const q = { from: start, orderedAt: start, timeZone: "UTC", limit: 2, eventClock: { MORN: "08:00", HS: "22:00" } };
const horizon = { ...q, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  "ถ้าเจ็บคอ กิน 1 เม็ด ถ้ามีไข้ กิน 2 เม็ด",
  "ถ้าเจ็บคอ ให้กิน 1 เม็ด ถ้ามีไข้ ให้กิน 2 เม็ด",
  "กิน 1 เม็ด ถ้าเจ็บคอ กิน 2 เม็ด ถ้ามีไข้",
  "If sore throat take 1 tablet if fever take 2 tablets",
  "If sore throat, take 1 tablet if fever, take 2 tablets",
  "Take 1 tablet if sore throat take 2 tablets if fever"
])("keeps each conditional consequent independent in %s", source => {
  for (const input of views(source)) {
    const saved = JSON.stringify(input), course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.asNeeded, m.syntax?.prn?.reason?.coding?.code]))
      .toEqual([[1, true, "267102003"], [2, true, "386661006"]]);
    for (const m of members) expect(m.choice).toBeUndefined();
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(en).toMatch(/^Take 1 tablet orally as needed for sore throat[.;] Take 2 tablets orally as needed for fever\.$/);
    expect(hasUntranslatedText(input, "th")).toBe(false);
    expect(nextDueDoses(input, q)).toEqual([]);
    expect(() => calculateTotalUnits({ ...horizon, dosage: input })).toThrow(/frequency or dosing time/i);
    expect(JSON.stringify(input)).toBe(saved);
  }
});

it("preserves the conjunction before a second timed condition", () => {
  for (const input of views("ถ้าเจ็บคอ กิน 1 เม็ดตอนเช้า และ ถ้ามีไข้ กิน 2 เม็ดก่อนนอน")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => [m.syntax?.prn?.reason?.text, m.schedule?.recurrence?.anchors]))
      .toEqual([["เจ็บคอ", ["MORN"]], ["มีไข้", ["HS"]]]);
    expect(nextDueDoses(input, q)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T22:00:00+00:00"]);
    expect(calculateTotalUnits({ ...horizon, dosage: input })).toMatchObject({ totalUnits: 6, quantityKind: "maximum" });
  }
});

it("keeps a stated disjunction as two alternatives", () => {
  for (const input of views("ถ้าเจ็บคอ กิน 1 เม็ด หรือ ถ้ามีไข้ กิน 2 เม็ด")) {
    expect(() => nextDueDoses(input, q)).toThrow(/alternativeChoices/);
    const [a, b] = importCanonicalCourse(input).stages[0].administrations;
    expect(a.choice?.groupId).toBeTruthy();
    expect(b.choice?.groupId).toBe(a.choice?.groupId);
    expect(b.choice?.branchId).not.toBe(a.choice?.branchId);
  }
});

it("preserves provider-specific indications without borrowing the other dose's timing", () => {
  const options = { prnReasonMap: {
    "local rash": { text: "local rash", coding: { system: "urn:clinic", code: "rash" } },
    "abdominal discomfort": { text: "abdominal discomfort", coding: { system: "urn:clinic", code: "abd" } }
  } };
  for (const input of views("If local rash take 1 tablet if abdominal discomfort take 2 tablets", options)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.syntax?.prn?.reason?.coding?.code)).toEqual(["rash", "abd"]);
    expect(hasUntranslatedText(input, "th")).toBe(true);
    expect(nextDueDoses(input, q)).toEqual([]);
  }
});

it.each([
  "take 1 tablet If sore throat if fever take 2 tablets",
  "If sore throat take 1 tablet take 2 tablets if fever",
  "กิน 1 เม็ด ถ้าเจ็บคอ ถ้ามีไข้ กิน 2 เม็ด",
  "ถ้าเจ็บคอ กิน 1 เม็ด กิน 2 เม็ด ถ้ามีไข้"
])("keeps separate doses when conditions occur on opposite sides of their targets in %s", source => {
  for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.asNeeded, m.syntax?.prn?.reason?.coding?.code]))
      .toEqual([[1, true, "267102003"], [2, true, "386661006"]]);
    for (const member of members) expect(member.choice).toBeUndefined();
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toMatch(/^Take 1 tablet orally as needed for sore throat[.;] Take 2 tablets orally as needed for fever\.$/);
    expect(th).toMatch(/^รับประทานครั้งละ 1 เม็ด ใช้เมื่อเจ็บคอ[.;] รับประทานครั้งละ 2 เม็ด ใช้เมื่อมีไข้\.$/);
    expect(nextDueDoses(input, q)).toEqual([]);
    expect(() => calculateTotalUnits({ ...horizon, dosage: input })).toThrow(/frequency or dosing time/i);
  }
});

it.each([
  "take 1 tablet If sore throat then if fever take 2 tablets",
  "กิน 1 เม็ด ถ้าเจ็บคอ แล้ว ถ้ามีไข้ กิน 2 เม็ด"
])("keeps the sequence marker between the two guarded doses in %s", source => {
  for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    expect(course.stages.map(stage => stage.administrations.map(m =>
      [m.amounts?.[0]?.quantity?.value, m.asNeeded, m.syntax?.prn?.reason?.coding?.code])))
      .toEqual([[[1, true, "267102003"]], [[2, true, "386661006"]]]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Take 1 tablet orally as needed for sore throat. Then take 2 tablets orally as needed for fever.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("รับประทานครั้งละ 1 เม็ด ใช้เมื่อเจ็บคอ. จากนั้นรับประทานครั้งละ 2 เม็ด ใช้เมื่อมีไข้.");
    expect(nextDueDoses(input, q)).toEqual([]);
    expect(() => calculateTotalUnits({ ...horizon, dosage: input })).toThrow(/frequency or dosing time/i);
  }
});

it("uses the daily cadence only for the fever dose and declines a combined maximum", () => {
  for (const input of views("take 1 tablet If pain if fever take 2 tablets once daily")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.syntax?.prn?.reason?.coding?.code,
      m.schedule?.recurrence?.frequency])).toEqual([[1, "22253000", undefined], [2, "386661006", 1]]);
    expect(nextDueDoses(input, q)).toEqual(["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"]);
    expect(() => calculateTotalUnits({ ...horizon, dosage: input })).toThrow(/frequency or dosing time/i);
  }
});

it("uses the clinic's second indication across a sequence only when it has a command", () => {
  const options = { prnReasonMap: {
    "local rash": { text: "local rash", coding: { system: "urn:clinic", code: "rash" } },
    "abdominal discomfort": { text: "abdominal discomfort", coding: { system: "urn:clinic", code: "abd" } }
  } };
  const prefix = "take 1 tablet If local rash then if abdominal discomfort";
  for (const input of views(prefix + " take 2 tablets", options)) {
    const course = importCanonicalCourse(input);
    expect(course.stages.map(stage => stage.administrations.map(m =>
      [m.amounts?.[0]?.quantity?.value, m.syntax?.prn?.reason?.coding?.code])))
      .toEqual([[[1, "rash"]], [[2, "abd"]]]);
    expect(nextDueDoses(input, q)).toEqual([]);
  }
  for (const input of views(prefix, options)) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
  }
});

it.each(["and", "or"])("keeps the event of an elided dose inside its measured group (%s)", link => {
  const first = "If SBP < 90, take 1 tablet every evening " + link + " 2 tablets every morning";
  const second = "If pulse < 60, take 3 tablets at bedtime";
  for (const input of views(first + " " + second)) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.predicate)).toMatchObject([{ name: "sbp" }, { name: "sbp" }, { name: "pulse" }]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["EVE"], ["MORN"], ["HS"]]);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3]);
    expect(rows.map(row => !!row.choice)).toEqual([link === "or", link === "or", false]);
    const eventClock = { ...q.eventClock, EVE: "18:00" };
    for (const row of rows.slice(0, 2)) {
      const choice = row.choice;
      const alternativeChoices = choice ? { [choice.groupId]: choice.branchId } : undefined;
      const total = calculateTotalUnits({ ...horizon, dosage: input, eventClock,
        evaluateCondition: () => true, alternativeChoices });
      expect(total.totalUnits).toBe(2 * (3 + (choice ? row.amounts![0].quantity!.value! : 3)));
    }
  }
});

it("binds each adjoining clinic indication to its own measured dose", () => {
  const options = { prnReasonMap: {
    "local rash": { text: "local rash", coding: { system: "urn:clinic", code: "rash" } },
    "abdominal discomfort": { text: "abdominal discomfort", coding: { system: "urn:clinic", code: "abd" } }
  } };
  for (const input of views("take 1 tablet If local rash if abdominal discomfort take 2 tablets", options)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.syntax?.prn?.reason?.coding?.code]))
      .toEqual([[1, "rash"], [2, "abd"]]);
    expect(hasUntranslatedText(input, "th")).toBe(true);
    expect(nextDueDoses(input, q)).toEqual([]);
  }
});
