import { describe, expect, it } from "vitest";

import { FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, withPrimitiveTranslation } from "../src";

import type { FhirR6DosageInstruction } from "../src";

const SNOMED = "http://snomed.info/sct";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

import { cycleDayConstraintExtension as q628888Cycle } from "../src/fhir";

describe("FULL6288888445 supplied clinical language", () => {
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const daily = () => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
  });
  const companion = (english: string, thai?: string) => {
    const first = withPrimitiveTranslation(undefined, "en", english);
    return thai ? withPrimitiveTranslation(first, "th", thai) : first;
  };
  function audit(wire: FhirR6DosageInstruction, translated: boolean) {
    const before = structuredClone(wire), native = importCanonicalCourse(wire);
    const saved = structuredClone(native);
    for (const input of [wire, native]) {
      expect(hasUntranslatedText(input, "en")).toBe(false);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
    }
    expect(wire).toStrictEqual(before);
    expect(native).toStrictEqual(saved);
    return native;
  }

  it("B04 states the menstrual day-one definition once without hiding an independent restriction", () => {
    const definition = "Count the first day of menstruation as day 1";
    for (const suffix of ["", ".", ". Only while bleeding."]) {
      const sourceText = definition + suffix;
      const modifier = q628888Cycle({ days: [2, 3, 4],
        cycleConcept: { system: "https://www.nlm.nih.gov/mesh", code: "D008597" },
        dayOneEvent: { system: SNOMED, code: "769564007", display: "Onset of menstrual cycle (qualifier value)" },
        dayOneSourceText: definition + ".", sourceText, reason: "missing-or-unresolved-cycle-anchor" });
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{ ...daily(), modifierExtension: [modifier] }] }] });
      const native = importCanonicalCourse(wire);
      expect(native.stages[0].administrations[0].cycleDays).toMatchObject({
        days: [2, 3, 4], dayOneSourceText: definition + ".", sourceText });
      for (const input of [wire, native]) {
        const before = structuredClone(input);
        const text = formatSig(input, "long", en);
        expect(text).toContain("On days 2-4 of the menstrual cycle");
        if (!suffix.includes("bleeding")) expect(text.split(definition)).toHaveLength(2);
        expect(text.split("Only while bleeding")).toHaveLength(suffix.includes("bleeding") ? 2 : 1);
        expect(input).toStrictEqual(before);
      }
    }
  });
});
