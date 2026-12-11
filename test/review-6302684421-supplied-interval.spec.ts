import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, nextDueDoses,
  withPrimitiveTranslation, type FhirDosage, type FhirR6DosageInstruction
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const tablet = (): FhirDosage => ({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });

describe("FULL6302684421 clinical meaning and translation", () => {
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const doseAndRate = [{ doseQuantity: { value: 1, unit: "tab" } }];
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { locale: "th", realizationMode: "normalized" } as const;

  it("I02 retains the scalar waking-hours restriction beside Q6H without changing its interval", () => {
    const repeat = { frequency: 1, period: 6, periodUnit: FhirPeriodUnit.Hour };
    const start = "2027-01-01T07:00:00Z";
    for (const display of ["Every 6 hours while awake", "Every 6 hours", "Q6H"]) {
      const qualified = display === "Every 6 hours while awake";
      const coding = [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "Q6H", display }];
      const row = { doseAndRate, timing: { repeat, code: { coding } } };
      for (const wire of [fresh<FhirDosage>(row), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
        for (const input of [wire, importCanonicalCourse(wire)]) {
          const saved = structuredClone(input);
          for (const style of ["short", "long"] as const) {
            const text = formatSig(input, style, en);
            expect(text.split("while awake")).toHaveLength(qualified ? 2 : 1);
            expect(text).toMatch(/\b(?:q6h|every 6 hours)\b/iu);
            if (!qualified) expect(text.match(/\b(?:q6h|every 6 hours)\b/giu)).toHaveLength(1);
          }
          expect(hasUntranslatedText(input, "th")).toBe(qualified);
          expect(nextDueDoses(input, { orderedAt: start, from: start, timeZone: "UTC", limit: 3 }))
            .toEqual(["07", "13", "19"].map(hour => "2027-01-01T" + hour + ":00:00+00:00"));
          expect(input).toStrictEqual(saved);
        }
      }
    }
  });

  it("B09 recognizes a registered English whole rate without licensing its wording in Thai", () => {
    for (const unit of ["drops/min", "calibrated drops/min"]) {
      const rateQuantity = { value: 30, unit, code: "[drp]/min", system: "http://unitsofmeasure.org" };
      const amount = { doseQuantity: { value: 500, unit: "mL" }, rateQuantity };
      const row = { timing: { repeat: daily }, doseAndRate: [amount] };
      for (const wire of [fresh<FhirDosage>(row), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
        for (const input of [wire, importCanonicalCourse(wire)]) {
          expect(formatSig(input, "long", en)).toContain("30 " + unit);
          expect(hasUntranslatedText(input, "en")).toBe(unit !== "drops/min");
          expect(formatSig(input, "long", th)).toContain(unit);
          expect(hasUntranslatedText(input, "th")).toBe(true);
        }
      }
    }
  });
});

describe("FULL6302684421 selected wording", () => {
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const th = { locale: "th", realizationMode: "normalized" } as const;

  it("B10 audits the visible offset reference even with a translated whole boundary", () => {
    const appointment = "First dressing change", thai = "การเปลี่ยนแผลครั้งแรก";
    const whole = "เริ่มหลังรับการดูแล";
    for (const translated of [false, true]) {
      const contextReference = { reference: "Appointment/first-dressing", display: appointment,
        ...(translated ? { _display: withPrimitiveTranslation(undefined, "th", thai) } : {}) };
      const start = { contextCode: { coding: [{ system: "urn:clinic:events", code: "dressing" }] },
        contextReference, offsetDuration: { value: 1, unit: "d", code: "d" }, text: "Start after care",
        _text: withPrimitiveTranslation(undefined, "th", whole) };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ start, component: [{ ...tablet(), timing: { repeat: daily } }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const preview = formatSig(input, "long", th);
        expect(preview).toContain(whole);
        expect(preview).toContain(translated ? thai : appointment);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      }
    }
  });
});
