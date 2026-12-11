import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDosesDetailed, withPrimitiveTranslation, type FhirDosage, type FhirR6DosageInstruction
} from "../src";

describe("independent timing labels and numeric recurrence", () => {
  const start = "2027-01-01T07:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 3 };
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const local = "urn:clinic:timing";
  const standard = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const clinic = "At supervised sessions";
  const thai = "เมื่อมีผู้ดูแล";
  const label = (text: string, translation?: string) => {
    const source = withPrimitiveTranslation(undefined, "en", text);
    return translation ? withPrimitiveTranslation(source, "th", translation) : source;
  };
  function row(system: string, displayText: string, period?: number, translation?: string, text?: string) {
    const coding = { system, code: "Q6H", display: "Q6H", _display: label(displayText, translation) };
    return { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: {
      code: { coding: [coding], ...(text ? { text } : {}) },
      ...(period ? { repeat: { frequency: 1, period, periodUnit: FhirPeriodUnit.Hour } } : {})
    } };
  }

  it("retains a selected clinic label in both styles and schedules only the typed repeat", () => {
    for (const [period, translation, times] of [
      [6, undefined, ["07", "13", "19"]], [8, thai, ["07", "15", "23"]], [undefined, undefined, []]
    ] as const) {
      const component = row(local, clinic, period, translation);
      const r5: FhirDosage = structuredClone(component);
      const r6: FhirR6DosageInstruction = { step: [{ component: [component] }] };
      for (const wire of [r5, r6]) {
        const before = structuredClone(wire);
        const native = importCanonicalCourse(wire);
        expect(native.stages[0].administrations[0].schedule?.code?.coding?.[0]).toMatchObject({
          system: local, code: "Q6H"
        });
        for (const input of [wire, native]) {
          for (const style of ["short", "long"] as const) {
            const english = formatSig(input, style, en);
            expect(english.split(clinic)).toHaveLength(2);
            expect(formatSig(input, style, th).split(translation ?? clinic)).toHaveLength(2);
            expect(english.split("Q6H")).toHaveLength(period === 6 && style === "short" ? 2 : 1);
            if (period === 8) expect(english).toContain(style === "short" ? "Q8H" : "every 8 hours");
          }
          expect(hasUntranslatedText(input, "th")).toBe(!translation);
          expect(nextDueDosesDetailed(input, query).map(d => d.time)).toEqual(
            times.map(h => "2027-01-01T" + h + ":00:00+00:00"));
        }
        expect(wire).toStrictEqual(before);
      }
    }
  });

  it("keeps an independent concept label beside the translated clinic display", () => {
    const component = row(local, clinic, 6, thai, "After dressing change");
    const wire: FhirR6DosageInstruction = { step: [{ component: [component] }] };
    for (const input of [wire, importCanonicalCourse(wire)]) {
      for (const style of ["short", "long"] as const) {
        for (const options of [en, th]) {
          const text = formatSig(input, style, options);
          expect(text.split("After dressing change")).toHaveLength(2);
          expect(text.split(options.locale === "th" ? thai : clinic)).toHaveLength(2);
        }
      }
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });

  it("retains both sides of a conflicting standard code and refuses its schedule", () => {
    const annotation = "Every six hours while awake";
    const wire: FhirDosage = row(standard, annotation, 8);
    for (const input of [wire, importCanonicalCourse(wire)]) {
      const text = formatSig(input, "long", en);
      expect(text).toContain("every 8 hours");
      expect(text.split(annotation)).toHaveLength(2);
      expect(() => nextDueDosesDetailed(input, query))
        .toThrowError(expect.objectContaining({ code: "timing-code-repeat-conflict" }));
    }
  });
});
