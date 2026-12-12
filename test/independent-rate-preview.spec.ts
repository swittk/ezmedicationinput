import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  toFhirR5Dosages, type FhirDosage } from "../src";
import { SIG_TIMING_SHORTHAND_SYSTEM } from "../src/timing-summary";

const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
const start = "2027-01-04T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 2 };
const conflict = expect.objectContaining({ code: "timing-code-repeat-conflict" });
function forms(row: FhirDosage) {
  const r6 = { step: [{ component: [row] }] };
  return [row, r6, importCanonicalCourse(row), toFhirR5Dosages(r6)];
}

it("retains conflicting AM PM and Q6H cadences alongside an independent clock", () => {
  for (const code of ["AM", "PM", "Q6H"]) {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ system: gts, code }] },
        repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } };
    for (const dosage of forms(row)) {
      const before = structuredClone(dosage);
      expect(formatSig(dosage, "short")).toBe("1 tab 08:00 (Timing requires review: " +
        code + ", 2 administrations per 1 day).");
      expect(formatSig(dosage, "long", { locale: "th" })).toBe(
        "ใช้ครั้งละ 1 เม็ด เวลา 08:00 (ต้องตรวจสอบช่วงเวลา: " + code + ", ให้ยา 2 ครั้งต่อช่วง 1 วัน).");
      expect(() => nextDueDoses(dosage, query)).toThrow(conflict);
      expect(() => calculateTotalUnits({ ...query, dosage, durationValue: 7,
        durationUnit: FhirPeriodUnit.Day })).toThrow(conflict);
      expect(dosage).toEqual(before);
    }
  }
});

it("preserves the stated interval and original label alongside incompatible coded hours", () => {
  for (const dosage of forms({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { code: { coding: [{ system: gts, code: "Q6H" }], text: "Every six hours while awake" },
      repeat: { frequency: 1, period: 8, periodUnit: FhirPeriodUnit.Hour } } })) {
    const before = structuredClone(dosage);
    expect(formatSig(dosage, "short", { realizationMode: "normalized" })).toContain("Q6H, 1x/8h, Every six hours while awake");
    expect(formatSig(dosage, "long", { realizationMode: "normalized" })).toContain("Q6H, every 8 hours, Every six hours while awake");
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain(
      "Q6H, ทุก 8 ชั่วโมง, Every six hours while awake");
    expect(() => nextDueDoses(dosage, query)).toThrow(conflict);
    expect(() => calculateTotalUnits({ ...query, dosage, durationValue: 7,
      durationUnit: FhirPeriodUnit.Day })).toThrow(conflict);
    expect(dosage).toEqual(before);
  }
});

it("keeps a local clock key and a plain label distinct from a standard rate", () => {
  for (const system of [SIG_TIMING_SHORTHAND_SYSTEM, "urn:clinic:timing", undefined]) {
    const code = system ? { coding: [{ system, code: "BID" }] } : { text: "BID" };
    for (const dosage of forms({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code, repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } })) {
      const before = structuredClone(dosage);
      expect(formatSig(dosage, "short")).toContain("1x/d");
      expect(formatSig(dosage, "long", { locale: "th" })).not.toContain("ต้องตรวจสอบช่วงเวลา");
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
      expect(dosage).toEqual(before);
    }
  }
});
