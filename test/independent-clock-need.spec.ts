import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const query = {
  orderedAt: start, from: start, timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day
};

function views(source: string, locale: string) {
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir), toFhirR5Dosages(result.fhirNext)].map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["en", "Take 1 tablet at 20:00 instill 2 drops in each eye at 08:00 or 09:00 as needed for pain."],
  ["th", "รับประทาน 1 เม็ด เวลา 20:00 หยอดตาทั้งสองข้าง ข้างละ 2 หยด 08:00 หรือ 09:00 เมื่อมีอาการปวด"]
])("keeps the tablet scheduled under either as-needed eye-drop time in %s", (locale, source) => {
  for (const dosage of views(source, locale)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => [row.amounts?.[0]?.quantity?.unit, !!row.asNeeded, !!row.choice]))
      .toEqual([["tab", false, false], ["drop", true, true], ["drop", true, true]]);
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toMatch(/^Take 1 tablet orally at 8:00 pm[,;] Choose one/);
    expect(en.match(/as needed for pain/g)).toHaveLength(2);
    expect(th).toMatch(/^รับประทานครั้งละ 1 เม็ด เวลา 20:00[,;] เลือก/);
    expect(th.match(/ปวด/g)).toHaveLength(2);
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, time] of ["08:00", "09:00"].entries()) {
      const choice = rows[index + 1].choice!;
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(dosage, options).map(d => [d.time.slice(11, 16), !!d.administration.asNeeded,
        d.administration.amounts?.[0]?.quantity?.value, d.administration.target?.text]))
        .toEqual([[time, true, 2, "both eyes"], ["20:00", false, 1, undefined]]);
      expect(() => calculateTotalUnits({ ...options, dosage }))
        .toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  }
});

it("keeps the earlier eye scheduled when only the other eye has as-needed alternatives", () => {
  for (const dosage of views("Instill 1 drop in the left eye at 20:00 instill 2 drops in the right eye at 08:00 or 09:00 as needed for pain.", "en")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => [row.target?.text, !!row.asNeeded, !!row.choice]))
      .toEqual([["left eye", false, false], ["right eye", true, true], ["right eye", true, true]]);
    for (const row of rows.slice(1)) {
      const choice = row.choice!;
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({ unit: "drop", totalUnits: 21 });
    }
  }
});

it.each([
  ["en", "Take 1 tablet at 20:00 or instill 2 drops in each eye at 08:00 or 09:00 as needed for pain."],
  ["th", "รับประทาน 1 เม็ด เวลา 20:00 หรือหยอดตาขวา 2 หยด เวลา 08:00 หรือ 09:00 เมื่อมีอาการปวด"]
])("preserves a stated alternative between the tablet and the drops in %s", (locale, source) => {
  for (const dosage of views(source, locale)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(new Set(rows.map(row => row.choice!.groupId)).size).toBe(1);
    expect(new Set(rows.map(row => row.choice!.branchId)).size).toBe(3);
    const first = rows[0].choice!;
    const options = { ...query, alternativeChoices: { [first.groupId]: first.branchId } };
    expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({ unit: "tab", totalUnits: 7 });
  }
});

it.each([
  ["หยอดตาขวา 2 หยด เวลา 08:00 หรือ 09:00 น. เมื่อมีอาการปวด", "drop", 14],
  ["หยอดตาทั้งสองข้าง ข้างละ 2 หยด เวลา 08:00 น. หรือ 09:00 น. เมื่อมีอาการปวด", "drop", 28],
  ["รับประทาน 1 เม็ด เวลา 08:00 หรือ 09:00 น. เมื่อมีอาการปวด", "tab", 7]
] as const)("keeps the indication on each clock of %s", (source, unit, totalUnits) => {
  for (const dosage of views(source, "th")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => !!row.asNeeded)).toEqual([true, true]);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).match(/อาการปวด/g)).toHaveLength(2);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).match(/as needed for pain/g)).toHaveLength(2);
    for (const [index, time] of ["08:00", "09:00"].entries()) {
      const choice = rows[index].choice!;
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(dosage, options).map(d => d.time.slice(11, 16))).toEqual([time, time]);
      expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({ unit, totalUnits, quantityKind: "maximum" });
    }
  }
});

it("keeps the adjacent tablet scheduled under both eye-drop choices", () => {
  const source = "รับประทาน 1 เม็ด เวลา 20:00 หยอดตาขวา 2 หยด เวลา 08:00 หรือ 09:00 น. เมื่อมีอาการปวด";
  for (const dosage of views(source, "th")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => [row.amounts?.[0]?.quantity?.unit, !!row.asNeeded, !!row.choice]))
      .toEqual([["tab", false, false], ["drop", true, true], ["drop", true, true]]);
    for (const [index, time] of ["08:00", "09:00"].entries()) {
      const choice = rows[index + 1].choice!;
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(dosage, options).map(d => [d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([[time, 2], ["20:00", 1]]);
      expect(() => calculateTotalUnits({ ...options, dosage }))
        .toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  }
});

it("keeps a following guarded call separate from the clock choice", () => {
  const source = "หยอดตาขวา 2 หยด เวลา 08:00 หรือ 09:00 น. ถ้าปวด โทรหาแพทย์";
  for (const dosage of views(source, "th")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => !!row.asNeeded)).toEqual([false, false]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("If painful, call doctor");
    for (const row of rows) {
      const choice = row.choice!;
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({ unit: "drop", totalUnits: 14, quantityKind: "scheduled" });
    }
  }
});
