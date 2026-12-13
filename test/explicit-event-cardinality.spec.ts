import { expect, it } from "vitest";
import {
  calculateTotalUnits, EventTiming, FhirPeriodUnit, formatSig, importCanonicalCourse, lintSig,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type FhirDosage
} from "../src";

const from = "2027-01-02T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const code = "frequency-clock-count-conflict";
const conflict = expect.objectContaining({ code });

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet once daily before breakfast and dinner", 1, ["ACM", "ACV"]],
  ["กิน 1 เม็ด วันละครั้ง ก่อนอาหารเช้าและเย็น", 1, ["ACM", "ACV"]],
  ["Take 1 tablet twice daily before breakfast, lunch and dinner", 2, ["ACM", "ACD", "ACV"]],
  ["Take 1 tablet once daily before breakfast and at bedtime", 1, ["ACM", "HS"]],
  ["กิน 1 เม็ด วันละครั้ง ก่อนอาหารเช้าและก่อนนอน", 1, ["ACM", "HS"]],
  ["Take 1 tablet once daily before and after breakfast", 1, ["ACM", "PCM"]],
  ["Take 1 tablet once daily with breakfast and after breakfast", 1, ["CM", "PCM"]],
  ["Take 1 tablet once daily in the morning and evening", 1, ["MORN", "EVE"]],
  ["กิน 1 เม็ด วันละครั้ง เช้าและเย็น", 1, ["MORN", "EVE"]],
  ["Take 1 tablet once daily 30 minutes before breakfast and dinner", 1, ["ACM", "ACV"]]
] as const)("preserves the stated daily count and all incompatible events in %s", (source, frequency, when) => {
  const p = parseSig(source);
  expect(p.fhir[0].timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d", when });
  expect(p.warnings.filter(w => w.includes(code))).toHaveLength(1);
  expect(lintSig(source).issues.filter(issue => issue.message.includes(code))).toHaveLength(1);
  for (const input of views(p)) {
    const before = JSON.stringify(input);
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.schedule?.recurrence).toMatchObject({ frequency, anchors: when });
    expect(m.schedule?.code?.coding?.[0].code).toBe(frequency === 1 ? "QD" : "BID");
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain(frequency === 1 ? "once daily" : "twice daily");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toMatch(frequency === 1 ? /วันละ(?:\s*1\s*)?ครั้ง/ : /วันละ\s*2\s*ครั้ง/);
    expect(() => nextDueDoses(input, query)).toThrowError(conflict);
    expect(() => nextDueDosesDetailed(input, query)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(conflict);
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("checks the selected standard code independently of text and configured clock collisions", () => {
  const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const when = [EventTiming.Breakfast, EventTiming["After Breakfast"]];
  const row: FhirDosage = { timing: { code: { coding: [{ system, code: "QD" }] },
    repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, when } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const options = { ...query, eventClock: { CM: "08:00", PCM: "08:00" } };
  for (const input of [row, { step: [{ component: [row] }] }, importCanonicalCourse(row)]) {
    const saved = structuredClone(input);
    expect(() => nextDueDoses(input, options)).toThrowError(conflict);
    expect(() => nextDueDosesDetailed(input, options)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...options, dosage: input })).toThrowError(conflict);
    expect(input).toStrictEqual(saved);
  }
});

it("keeps optional positions, qualified events and an uncounted daily period independent", () => {
  for (const tail of ["before breakfast or dinner", "before breakfast or at bedtime", "in the morning or evening"]) {
    const p = parseSig("Take 1 tablet once daily " + tail);
    expect(p.warnings.some(w => w.includes(code))).toBe(false);
    for (const input of views(p))
      expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
  for (const [source, total] of [
    ["Take 1 tablet once daily in the morning before breakfast", 1],
    ["Take 1 tablet daily before breakfast and dinner", 2],
    ["กิน 1 เม็ด ทุกวัน ก่อนอาหารเช้าและเย็น", 2],
    ["Take 1 tablet twice daily before breakfast and dinner", 2],
    ["Take 1 tablet at most once daily before breakfast and dinner as needed for pain", 1]
  ] as const) {
    const p = parseSig(source);
    expect(p.warnings.some(w => w.includes(code))).toBe(false);
    for (const input of views(p)) {
      expect(nextDueDoses(input, query)).toHaveLength(2);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(total);
    }
  }
});

it.each([
  ["once daily", "30 minutes before breakfast and at bedtime", ["ACM", "HS"]],
  ["once daily", "30 minutes before breakfast 15 minutes before dinner", ["ACM", "ACV"]],
  ["twice daily", "immediately before breakfast; at noon; at bedtime", ["ACM", "NOON", "HS"]]
] as const)("keeps one conflicting %s count with both displacements in %s", (frequency, phrase, anchors) => {
  const source = "Take 1 tablet " + phrase + " " + frequency;
  const p = parseSig(source);
  expect(p.warnings.filter(w => w.indexOf(code) !== -1)).toHaveLength(1);
  for (const v of views(p)) {
    const rows = importCanonicalCourse(v).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: anchors.length - 1, anchors });
    expect(rows[0].schedule?.recurrence?.offset).toBeUndefined();
    expect(rows[0].schedule?.code?.text).toBe(phrase);
    expect(() => nextDueDoses(v, query)).toThrowError(conflict);
    expect(() => nextDueDosesDetailed(v, query)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...query, dosage: v })).toThrowError(conflict);
  }
});
