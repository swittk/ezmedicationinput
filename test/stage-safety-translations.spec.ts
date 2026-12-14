import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, fromFhir, fromFhirDosage, hasUntranslatedText, importCanonicalCourse,
  toFhirR5Dosages, withPrimitiveTranslation, type FhirR6DosageInstruction
} from "../src";

describe("safety responses in individual dose previews", () => {
  const response = "ติดต่อคลินิก";
  const translated = withPrimitiveTranslation(undefined, "th", response);
  const limit = { scope: "administration" as const, valueQuantity: { value: 2, unit: "tab" } };
  const tablet = (value: number) => ({
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value, unit: "tab" } }]
  });
  const options = { locale: "th", realizationMode: "normalized" as const };

  it("keeps the maintenance response in both Thai previews without applying it to the loading dose", () => {
    const wire: FhirR6DosageInstruction = { step: [
      { component: [tablet(3)] },
      { component: [tablet(1)], safety: { doseLimit: [limit], ifExceeded: "Contact the clinic", _ifExceeded: translated } }
    ] };
    const batch = fromFhir(wire, options);
    const rows = structuredClone(toFhirR5Dosages(wire));
    for (const result of [batch, batch.items[1], fromFhirDosage(rows[1], options)]) {
      for (const text of [result.shortText, result.longText]) {
        expect(text.split(response)).toHaveLength(2);
        expect(text).toContain("2 เม็ด");
        expect(text).not.toContain("Contact the clinic");
      }
    }
    for (const result of [batch.items[0], fromFhirDosage(rows[0], options)]) {
      expect(result.shortText).not.toContain(response);
      expect(result.longText).not.toContain(response);
    }
    expect(fromFhirDosage(rows[1], { locale: "en" }).longText).toContain("Contact the clinic");
  });

  it("retains the sole response on the maintenance stage with or without its own numeric limit", () => {
    for (const bounded of [false, true]) {
      const wire: FhirR6DosageInstruction = { step: [
        { component: [tablet(3)] },
        { component: [tablet(1)], safety: { ...(bounded ? { doseLimit: [limit] } : {}), _ifExceeded: translated } }
      ] };
      const batch = fromFhir(wire, { ...options, locale: "en" });
      const rows = structuredClone(toFhirR5Dosages(wire));
      const second = fromFhirDosage(rows[1], { ...options, locale: "en" });
      for (const result of [batch, batch.items[1], second]) {
        for (const text of [result.longText, result.shortText]) {
          expect(text.split(response)).toHaveLength(2);
          expect(/\b2 tab(?:let)?s?\b/i.test(text), text).toBe(bounded);
        }
      }
      for (const first of [batch.items[0], fromFhirDosage(rows[0], { ...options, locale: "en" })]) {
        expect(first.shortText).not.toContain(response);
        expect(first.longText).not.toContain(response);
      }
      for (const input of [wire, importCanonicalCourse(wire), rows]) {
        const course = importCanonicalCourse(input);
        expect(course.safety).toBeUndefined();
        expect(course.stages[0].safety).toBeUndefined();
        const limits = course.stages[1].safety?.limits;
        expect(limits?.length ?? 0).toBe(bounded ? 1 : 0);
        if (bounded) expect(limits![0]).toMatchObject({ scope: "administration", amount: limit.valueQuantity });
        expect(hasUntranslatedText(input, "en")).toBe(true);
        expect(hasUntranslatedText(input, "th")).toBe(false);
      }
    }
  });

  it("retains a matching response on a component even without an independently supplied limit", () => {
    const wire: FhirR6DosageInstruction = { step: [
      { component: [{ ...tablet(1), safety: { _ifExceeded: translated } }] }
    ] };
    const rows = structuredClone(toFhirR5Dosages(wire));
    for (const input of [wire, importCanonicalCourse(wire), rows]) {
      const course = importCanonicalCourse(input);
      const stage = course.stages[0];
      expect(course.safety).toBeUndefined();
      expect(stage.safety).toBeUndefined();
      expect(stage.administrations[0].safety?.limits?.length ?? 0).toBe(0);
      for (const locale of ["en", "th"]) {
        for (const style of ["short", "long"] as const)
          expect(formatSig(input, style, { ...options, locale }).split(response)).toHaveLength(2);
        expect(hasUntranslatedText(input, locale)).toBe(locale !== "th");
      }
    }
    for (const result of [fromFhir(wire, options).items[0], fromFhirDosage(rows[0], options)]) {
      expect(result.shortText).toContain(response);
      expect(result.longText).toContain(response);
    }
  });
});
