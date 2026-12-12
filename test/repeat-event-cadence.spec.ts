import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true };
const provider = { instructionActionMap: { retake: { ...retake, definesDose: false } } };
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(initial);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

const immediate = "2027-01-01T00:00:00+00:00";

it.each([
  ["every 6 hours at bedtime", "every 6 hours", "bedtime", "every 6 hours at bedtime"],
  ["at bedtime every 6 hours", "every 6 hours", "bedtime", "every 6 hours at bedtime"],
  ["twice daily before meals", "twice daily", "meals", "twice daily before food"],
  ["before meals twice daily", "twice daily", "meals", "twice daily before food"],
  ["daily at 08:00", "daily", "08:00", "once daily at 08:00"],
  ["at 08:00 daily", "daily", "08:00", "once daily at 08:00"],
  ["in the morning once daily", "once daily", "the morning", "once daily in the morning"],
  ["every 6 hours at bedtime if needed", "every 6 hours", "bedtime", "every 6 hours at bedtime if needed"]
])("keeps both time arguments on the selected Repeat in %s", (tail, cadence, point, label) => {
  for (const dosage of views("Take 1 tablet now, repeat 2 blood tests " + tail)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: "2 blood tests" },
      { role: "time", text: cadence }, { role: "time", text: point }
    ]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("repeat 2 blood tests " + label);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it.each([
  ["ทุก 6 ชั่วโมง ก่อนนอน", "ทุก 6 ชั่วโมงก่อนนอน"],
  ["ก่อนนอน ทุก 6 ชั่วโมง", "ทุก 6 ชั่วโมงก่อนนอน"],
  ["วันละครั้ง ตอนเช้า", "วันละครั้งตอนเช้า"],
  ["วันละครั้ง เวลา 08:00", "วันละครั้ง เวลา 08:00"]
])("keeps the procedure's own event in %s", (tail, label) => {
  for (const dosage of views("กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ " + tail)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args.map(a => a.role)).toEqual(["object", "time", "time"]);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain(label);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it.each([
  "retake 2 tablets at bedtime every 6 hours",
  "retake 2 tablets daily at 08:00",
  "repeat 2 tablets of Koryl at bedtime every 6 hours",
  "repeat 2 tablets of Koryl before meals twice daily"
])("preserves the open quantity obligation for %s", tail => {
  for (const dosage of views("Take 1 tablet now, " + tail, provider)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args).toHaveLength(3);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps the disjunction before the whole timed procedure", () => {
  for (const dosage of views("Take 1 tablet now or retake 2 tablets every 6 hours at bedtime", provider)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows[1].syntax?.instructionGraph?.actions[0].args.map(a => a.role)).toEqual(["amount", "time", "time"]);
    const choice = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(choice);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(choice);
  }
});

it("leaves a provider's independently authorized bedtime administration intact", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views("Take 1 tablet now, retake 2 tablets daily at bedtime", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["IMD"], ["HS"]]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
  }
});
