import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";
import type { MedicationCondition } from "../src";

const pressure = "ถ้าความดันตัวบนต่ำกว่า 90";
const morning = pressure + " ให้กิน 1 เม็ดทุกเช้า 7 วัน";
const evening = "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน";
const from = "2027-01-04T00:00:00Z";
const query = {
  from, orderedAt: from, timeZone: "UTC", limit: 4, eventClock: { MORN: "08:00", EVE: "18:00" },
  durationValue: 1, durationUnit: FhirPeriodUnit.Day, evaluateCondition: () => true
};

function views(text: string, locale = "th") {
  const result = parseSig(text, { locale });
  const full = toFhirR5Dosages(result.fhir, result.course);
  return [result.meta.canonical.course, result.fhir, result.fhirNext, full].map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["th", morning, "หรือจนกว่าจะดีขึ้น", evening],
  ["en", "If SBP < 90, take 1 tablet every morning for 7 days", "or until symptoms improve",
    "If pulse < 60, take 2 tablets every evening for 3 days"]
])("places an alternative Until criterion on its own measured administration in %s", (locale, first, end, next) => {
  const guarded = first + (locale === "th" ? "" : " ") + end;
  for (const dosage of views(guarded + "; " + next, locale)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      predicate: { kind: "measurement", operation: "lt", value: 90 },
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      phaseEnd: { anchor: "unresolved", description: end }
    });
    expect(rows[1]).toMatchObject({
      predicate: { kind: "measurement", operation: "lt", value: 60 },
      amounts: [{ quantity: { value: 2, unit: "tab" } }]
    });
    expect(rows[1].phaseEnd).toBeUndefined();
    for (const row of rows) expect(row.choice).toBeUndefined();
    expect(() => nextDueDoses(dosage, query)).toThrow(/RelativeTime/);
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow(/RelativeTime/);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/RelativeTime/);
  }
});

it.each(["ทางปาก", "เฉพาะ"])("keeps independent measured schedules through %s", modifier => {
  const text = morning.replace("ทุก", modifier + "ทุก") + "; " + evening;
  for (const dosage of views(text)) {
    for (const [sbp, pulse, expected] of [[89, 59, 3], [90, 59, 2], [89, 60, 1], [90, 60, 0]]) {
      const evaluateCondition = (predicate: MedicationCondition) => predicate.kind === "measurement" &&
        predicate.operation === "lt" && (predicate.name === "sbp" ? sbp : pulse) < predicate.value;
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition }).totalUnits).toBe(expected);
    }
  }
});

it.each([["en", "If SBP < 90"], ["th", pressure], ["th", morning.replace("ทุก", "xxyzทุก")]])(
  "never makes a clinical scalar the dose of an incomplete %s guard", (locale, text) => {
    for (const dosage of views(text, locale)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      for (const row of rows) {
        expect(row.amounts?.length ?? 0).toBe(0);
        expect(row.target).toBeUndefined();
      }
      expect(nextDueDoses(dosage, query)).toEqual([]);
    }
  });

it("does not lend the incomplete first command's morning or duration to its independent successor", () => {
  for (const dosage of views(morning.replace("ทุก", "xxyzทุก") + "; " + evening)) {
    expect(nextDueDoses(dosage, query)).toEqual([
      "2027-01-04T18:00:00+00:00", "2027-01-05T18:00:00+00:00", "2027-01-06T18:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(2);
    expect(nextDueDoses(dosage, { ...query, evaluateCondition: () => false })).toEqual([]);
  }
});

it("keeps a separately authored amount even when equal to a predicate or duration value", () => {
  for (const value of [90, 7]) {
    const parsed = parseSig(morning.replace("1 เม็ด", value + " เม็ด"), { locale: "th" });
    expect(parsed.fhir[0]).toMatchObject({
      condition: [{ valueQuantity: { value: 90 } }],
      doseAndRate: [{ doseQuantity: { value } }],
      timing: { repeat: { boundsDuration: { value: 7 } } }
    });
  }
});
