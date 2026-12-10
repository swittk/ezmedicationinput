import { describe, expect, it } from "vitest";

import { FhirPeriodUnit, formatSig, importCanonicalCourse, withPrimitiveTranslation } from "../src";

import type { FhirDosage } from "../src";

const SNOMED = "http://snomed.info/sct";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6288888445 supplied clinical language", () => {
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const daily = () => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
  });
  const companion = (english: string, thai?: string) => {
    const first = withPrimitiveTranslation(undefined, "en", english);
    return thai ? withPrimitiveTranslation(first, "th", thai) : first;
  };
  it("B03 prefers supplied whole reason then compatible Coding over stock itching", () => {
    for (const [language, whole, expected] of [
      ["en-US", undefined, "itchy skin"], ["en-US", "itching after washing", "itching after washing"],
      ["fr", undefined, "itching"]
    ] as const) {
      const reason = { text: "Itching of skin", coding: [{ system: SNOMED, code: "418363000", display: "Itching of skin",
        _display: withPrimitiveTranslation(undefined, language, language === "fr" ? "démangeaisons" : "itchy skin") }],
        ...(whole ? { _text: companion(whole) } : {}) };
      const wire: FhirDosage = fresh({ ...daily(), asNeeded: true, asNeededFor: [reason] });
      for (const input of [wire, importCanonicalCourse([wire])]) {
        const before = structuredClone(input);
        expect(formatSig(input, "short", en)).toContain("PRN " + expected);
        expect(formatSig(input, "long", en)).toContain(expected);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.syntax?.prn?.reason?.coding).toMatchObject(reason.coding[0]);
        expect(input).toStrictEqual(before);
      }
    }
  });
});
