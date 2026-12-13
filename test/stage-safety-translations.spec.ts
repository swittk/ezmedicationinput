import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, fromFhir, fromFhirDosage, importCanonicalCourse,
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

  it("retains the only available safety response in a stage item when a live limit needs it", () => {
    for (const bounded of [false, true]) {
      const wire: FhirR6DosageInstruction = { step: [
        { component: [tablet(3)] },
        { component: [tablet(1)], safety: { ...(bounded ? { doseLimit: [limit] } : {}), _ifExceeded: translated } }
      ] };
      const batch = fromFhir(wire, { ...options, locale: "en" });
      const second = fromFhirDosage(structuredClone(toFhirR5Dosages(wire)[1]), { ...options, locale: "en" });
      for (const result of [batch, batch.items[1], second]) {
        expect(result.longText.includes(response)).toBe(bounded);
        expect(result.shortText.includes(response)).toBe(bounded);
      }
    }
  });

  it("retains a matching response on a component even without an independently supplied limit", () => {
    const wire: FhirR6DosageInstruction = { step: [
      { component: [{ ...tablet(1), safety: { _ifExceeded: translated } }] }
    ] };
    const rows = structuredClone(toFhirR5Dosages(wire));
    for (const input of [wire, importCanonicalCourse(wire), rows]) {
      expect(formatSig(input, "long", options)).toContain(response);
      expect(formatSig(input, "long", { ...options, locale: "en" })).not.toContain(response);
    }
    for (const result of [fromFhir(wire, options).items[0], fromFhirDosage(rows[0], options)]) {
      expect(result.shortText).toContain(response);
      expect(result.longText).toContain(response);
    }
  });
});
