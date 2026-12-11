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
