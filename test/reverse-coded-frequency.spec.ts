import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, withPrimitiveTranslation, type FhirDosage
} from "../src";

const en = { locale: "en", realizationMode: "normalized" } as const;
const th = { locale: "th", realizationMode: "normalized" } as const;
const query = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3,
  durationUnit: FhirPeriodUnit.Day, durationValue: 7, eventClock: { HS: "22:00" }
};

function views(parsed: ReturnType<typeof parseSig>) {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [
    fresh(parsed.meta.canonical.course), fresh(parsed.fhir), fresh(parsed.fhirNext),
    fresh(toFhirR5Dosages(parsed.fhir, parsed.course))
  ];
}

function checkConflict(source: string, restriction: object, english: string, thai: string) {
  const parsed = parseSig(source, { locale: "en" });
  const before = JSON.stringify(parsed);
  expect(parsed.warnings).toContainEqual(expect.stringContaining("Unresolved schedule"));
  for (const input of views(parsed)) {
    const dose = importCanonicalCourse(input).stages[0].administrations[0];
    expect(dose.target).toBeUndefined();
    expect(dose.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(dose.schedule?.code).toMatchObject({ text: "BID OD", coding: [
      { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }
    ] });
    expect(dose.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", ...restriction });
    const label = formatSig(input, "long", en);
    const translation = formatSig(input, "long", th);
    expect(label).toMatch(/Timing requires review.*QD.*2 administrations.*BID OD/);
    expect(translation).toMatch(/ต้องตรวจสอบช่วงเวลา.*QD.*2 ครั้ง.*BID OD/);
    expect(label).toContain(english);
    expect(translation).toContain(thai);
    expect(label).not.toMatch(/right eye|instill|twice daily/i);
    expect(translation).not.toMatch(/ตาขวา|หยอด|วันละ 2 ครั้ง/);
    const conflict = expect.objectContaining({ code: "timing-code-repeat-conflict" });
    expect(() => nextDueDoses(input, query)).toThrowError(conflict);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(conflict);
  }
  expect(JSON.stringify(parsed)).toBe(before);
}

it("retains the independently authored daily abbreviation following a tablet recurrence", () => {
  checkConflict("1 tab BID OD", {}, "1 tablet", "1 เม็ด");
});

it("retains the weekday while blocking the independent tablet cadence conflict", () => {
  checkConflict("1 tablet BID OD every Monday", { dayOfWeek: ["mon"] }, "Monday", "วันจันทร์");
});

it("retains bedtime while blocking the independent tablet cadence conflict", () => {
  checkConflict("1 tab BID OD at bedtime", { anchors: ["HS"] }, "bedtime", "ก่อนนอน");
});

it("retains the clock while blocking the independent tablet cadence conflict", () => {
  checkConflict("1 tablet BID OD at 08:00", { clocks: ["08:00:00"] }, "8:00 am", "08:00");
});

it("keeps the right eye as the target of a drop following a stated daily frequency", () => {
  for (const input of views(parseSig("1 drop BID OD"))) {
    const dose = importCanonicalCourse(input).stages[0].administrations[0];
    expect(dose.target?.text).toBe("right eye");
    expect(formatSig(input, "long", en)).toMatch(/1 drop twice daily.*right eye/);
    expect(formatSig(input, "long", th)).toMatch(/ตาขวา.*1 หยด.*วันละ 2 ครั้ง/);
    expect(nextDueDoses(input, query)).toHaveLength(3);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 14, unit: "drop" });
  }
});

it("keeps a qualified clinic clock key subordinate to the exact numeric recurrence", () => {
  const local = "urn:ezmedicationinput:CodeSystem:timing-shorthand";
  const english = "Clinic supervision only", thai = "เฉพาะเมื่อมีผู้ดูแล";
  const dosage: FhirDosage = {
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: {
      code: { coding: [{ system: local, code: "QD", display: english,
        _display: withPrimitiveTranslation(undefined, "th", thai) }] },
      repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day }
    }
  };
  const before = JSON.stringify(dosage);
  const live = { ...query, frequencyDefaults: { byCode: { QD: ["07:00"] },
    byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  const course = importCanonicalCourse(dosage);
  expect(course.stages[0].administrations[0].schedule?.code?.coding?.[0]).toMatchObject({
    system: local, code: "QD", display: english
  });
  for (const input of [dosage, course]) {
    for (const style of ["long", "short"] as const) {
      const label = formatSig(input, style, en), translation = formatSig(input, style, th);
      expect(label).toContain(style === "long" ? "twice daily" : "2x/d");
      expect(label).toContain(english);
      expect(translation).toContain("วันละ 2 ครั้ง");
      expect(translation).toContain(thai);
      expect(label).not.toMatch(/QD|requires review|once daily/);
      expect(translation).not.toMatch(/QD|ต้องตรวจสอบ|วันละครั้ง/);
    }
    expect(nextDueDoses(input, live).slice(0, 2)).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...live, dosage: input })).toMatchObject({ totalUnits: 14, unit: "tab" });
  }
  expect(JSON.stringify(dosage)).toBe(before);
});
