import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type CanonicalAdministration } from "../src";
import { getMedicationInstructionAction } from "../src/instruction-action-terminology";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 100, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const programs = [
  { amount: 1, days: ["mon", "wed"], offsets: ["2027-01-04", "2027-01-06"] },
  { amount: 2, days: ["tue", "thu"], offsets: ["2027-01-05", "2027-01-07"] },
  { amount: 3, days: ["wed", "fri"], offsets: ["2027-01-06", "2027-01-08"] }
];
const en = ["Take 1 tablet morning and bedtime for 7 days, hold on Monday and Wednesday",
  "Take 2 tablets morning and bedtime for 7 days, hold on Tuesday and Thursday",
  "Take 3 tablets morning and bedtime for 7 days, hold on Wednesday and Friday"];
const th = ["รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน งดวันจันทร์และวันพุธ",
  "รับประทาน 2 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน งดวันอังคารและวันพฤหัสบดี",
  "รับประทาน 3 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน งดวันพุธและวันศุกร์"];

it.each([["en", en], ["th", th]] as const)("keeps each multi-position dose with its own postposed complete calendar: %s", (_locale, parts) => {
  const source = parts.join(". ") + ".";
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    toFhirR5Dosages(structuredClone(p.fhirNext))]) {
    const rows: CanonicalAdministration[] = [];
    for (const stage of importCanonicalCourse(input).stages) for (const member of stage.administrations) rows.push(member);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3]);
    const due = nextDueDosesDetailed(input, query).filter(x => x.time < "2027-01-11");
    for (let i = 0; i < programs.length; i++) {
      const { amount, days, offsets } = programs[i];
      expect(rows[i].excludedWeekdays).toEqual(days);
      const actual = due.filter(o => o.administration.amounts?.[0]?.quantity?.value === amount);
      expect(actual).toHaveLength(10);
      expect(actual.every(o => !offsets.some(day => o.time.startsWith(day)))).toBe(true);
    }
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(60);
  }
});

it("does not treat an unselected or nonmedication object as an omitted dose", () => {
  const enCase = "Take 1 tablet morning and bedtime for 7 days, ";
  const definition = { ...getMedicationInstructionAction("avoid")!, argumentParserConfig: {} };
  const control = [parseSig(enCase + "hold on Monday or Wednesday"),
    parseSig(enCase + "hold the medication bottle on Monday and Wednesday"),
    parseSig(th[0], { instructionActionMap: { avoid: definition } })];
  for (const { meta } of control) {
    const input = meta.canonical.course!;
    const rows: CanonicalAdministration[] = [];
    for (const stage of importCanonicalCourse(input).stages) for (const member of stage.administrations) rows.push(member);
    expect(rows[0].excludedWeekdays).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(14);
  }
});
