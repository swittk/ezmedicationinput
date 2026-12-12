import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";
import type { MedicationCondition } from "../src";

const from = "2027-01-04T00:00:00Z";
const options = (sbp: number) => ({
  orderedAt: from, from, timeZone: "UTC", limit: 4, eventClock: { MORN: "08:00", EVE: "18:00" },
  durationValue: 1, durationUnit: FhirPeriodUnit.Day,
  evaluateCondition: (condition: MedicationCondition) => evaluateMedicationCondition(condition, { sbp })
});
const doses = "Take 1 tablet every morning and 2 tablets every evening";
const thai = "กิน 1 เม็ดทุกเช้า และ 2 เม็ดทุกเย็น";
function views(text: string, locale: string) {
  const parsed = parseSig(text, { locale });
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["en", "If SBP < 90, hold the morning dose for 2 days", doses],
  ["en", "If SBP < 90, hold the 1 tablet dose for 2 days", doses],
  ["th", "ถ้าความดันตัวบนต่ำกว่า 90 งดยามื้อเช้า 2 วัน", thai]
])("keeps both conjoined %s doses when the first is the target of %s", (locale, hold, text) => {
  for (const dosage of views(hold + "; " + text, locale)) {
    const before = JSON.stringify(dosage);
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0]).toMatchObject({
      amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { recurrence: { anchors: ["MORN"] } },
      conditionTarget: { durationBounded: true, condition: { kind: "not", condition: { value: 90 } } }
    });
    expect(members[1]).toMatchObject({
      amounts: [{ quantity: { value: 2, unit: "tab" } }], schedule: { recurrence: { anchors: ["EVE"] } }
    });
    expect(members[1].conditionTarget).toBeUndefined();
    expect(members[1].predicate).toBeUndefined();
    expect(() => nextDueDoses(dosage, options(89))).toThrow(/hold interval/);
    expect(() => calculateTotalUnits({ ...options(89), dosage })).toThrow(/hold interval/);
    expect(calculateTotalUnits({ ...options(90), dosage }).totalUnits).toBe(3);
    expect(nextDueDoses(dosage, options(90))).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00",
      "2027-01-05T08:00:00+00:00", "2027-01-05T18:00:00+00:00"
    ]);
    expect(JSON.stringify(dosage)).toBe(before);
  }
});

it("applies a fronted morning prohibition without suppressing its evening sibling", () => {
  for (const dosage of views("If SBP < 90, hold the morning dose; " + doses, "en")) {
    const [first, second] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(first.predicate).toMatchObject({ kind: "not", condition: { name: "sbp", value: 90 } });
    expect(second.predicate).toBeUndefined();
    expect(calculateTotalUnits({ ...options(89), dosage }).totalUnits).toBe(2);
    expect(calculateTotalUnits({ ...options(90), dosage }).totalUnits).toBe(3);
    expect(nextDueDoses(dosage, options(89))[0]).toBe("2027-01-04T18:00:00+00:00");
  }
});
