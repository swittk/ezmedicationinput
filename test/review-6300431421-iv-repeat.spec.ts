import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, withPrimitiveTranslation,
  type FhirDosage, type FhirR6DosageInstruction
} from "../src";

describe("FULL6300431421 selected IV wording", () => {
  it("B05 keeps the existing IV line beside a repeated stock name", () => {
    const source = "through the existing IV line", th = "ผ่านสายให้น้ำเกลือเดิม";
    const iv = { system: "http://snomed.info/sct", code: "47625008", display: "Intravenous route" };
    for (const translated of [false, true]) {
      const first = withPrimitiveTranslation(undefined, "en-GB", source);
      const coding = { ...iv, _display: translated ? withPrimitiveTranslation(first, "th", th) : first };
      for (const own of [false, true]) {
        const detail = "through the central venous catheter";
        const route = { coding: [coding], text: own ? detail : iv.display };
        const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" } }], route,
          timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
        const r6: FhirR6DosageInstruction = JSON.parse(JSON.stringify({ step: [{ component: [row] }] }));
        for (const input of [row, r6, importCanonicalCourse(row), importCanonicalCourse(r6)]) {
          const before = structuredClone(input);
          const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(text.split(own ? detail : translated ? th : source)).toHaveLength(2);
          expect(text).toContain("500");
          expect(hasUntranslatedText(input, "th")).toBe(own || !translated);
          expect(importCanonicalCourse(input).stages[0].administrations[0].route).toMatchObject(route);
          expect(input).toStrictEqual(before);
        }
      }
    }
  });
});
