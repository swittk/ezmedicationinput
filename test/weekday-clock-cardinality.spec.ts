import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirDayOfWeek, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, type FhirDosage, type FhirR6DosageInstruction
} from "../src";

describe("independent daily count on eligible weekdays", () => {
  const start = "2027-01-04T00:00:00Z";
  const options = { orderedAt: start, from: start, limit: 2, timeZone: "UTC",
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  const conflict = "frequency-clock-count-conflict";

  it("preserves the stated daily count and both Monday positions for review", () => {
    const p = parseSig("Take 1 tablet once daily at 08:00 and 20:00 on Mondays.");
    expect(p.warnings.some(w => w.includes(conflict))).toBe(true);
    for (const dosage of [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)) as FhirDosage[],
      JSON.parse(JSON.stringify(p.fhirNext)) as FhirR6DosageInstruction]) {
      const saved = JSON.stringify(dosage);
      const repeat = importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence;
      expect(repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d",
        dayOfWeek: ["mon"], clocks: ["08:00:00", "20:00:00"] });
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/once daily.*8:00 am.*8:00 pm.*Monday/);
      expect(() => nextDueDoses(dosage, options)).toThrow(expect.objectContaining({ code: conflict }));
      expect(() => calculateTotalUnits({ dosage, ...options })).toThrow(expect.objectContaining({ code: conflict }));
      expect(JSON.stringify(dosage)).toBe(saved);
    }
  });

  it("applies one daily count per eligible weekday without pooling the clock positions", () => {
    for (const [frequency, code] of [[1, "QD"], [2, "BID"]] as const) {
      const row = {
        timing: {
          code: { coding: [{ code, system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation" }] },
          repeat: { frequency, period: 1, periodUnit: FhirPeriodUnit.Day,
            dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], timeOfDay: ["08:00:00", "20:00:00"] }
        },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
      };
      const r5: FhirDosage = structuredClone(row);
      const r6: FhirR6DosageInstruction = { step: [{ component: [row] }] };
      for (const dosage of [r5, r6, importCanonicalCourse(r5), importCanonicalCourse(r6)]) {
        if (frequency === 1) {
          expect(() => nextDueDoses(dosage, options)).toThrow(expect.objectContaining({ code: conflict }));
          expect(() => calculateTotalUnits({ dosage, ...options })).toThrow(expect.objectContaining({ code: conflict }));
        } else {
          expect(nextDueDoses(dosage, options)).toEqual(
            ["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(4);
        }
      }
    }
  });
});
