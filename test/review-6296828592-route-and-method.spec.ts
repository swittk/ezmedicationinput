import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, withPrimitiveTranslation,
  type FhirDosage, type FhirR6DosageInstruction, type MultilingualDosageInput
} from "../src";

const SNOMED = "http://snomed.info/sct";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6294756902 selected directions and translation coverage", () => {
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const label = (english: string, thai?: string) => {
    const source = withPrimitiveTranslation(undefined, "en", english);
    return thai ? withPrimitiveTranslation(source, "th", thai) : source;
  };
  function check(wire: FhirDosage | FhirR6DosageInstruction, inspect: (input: MultilingualDosageInput) => void) {
    const saved = structuredClone(wire), native = importCanonicalCourse(wire), prior = structuredClone(native);
    inspect(wire);
    inspect(native);
    expect(wire).toStrictEqual(saved);
    expect(native).toStrictEqual(prior);
  }

  it.each([false, true])("FULL6296828592 I11 B10 retains syringe technique with generic route text %s", generic => {
    const english = "Oral via an oral syringe", thai = "ให้ทางปากโดยใช้กระบอกป้อนยา";
    const stock = { system: SNOMED, code: "26643006", display: "Oral route",
      _display: label("Oral route", "รับประทาน") };
    for (const translated of [false, true]) {
      const specific = { system: "urn:clinic:routes", code: "oral", display: english,
        ...(translated ? { _display: label(english, thai) } : {}) };
      for (const coding of [[stock, specific], [specific, stock]]) {
        const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily },
          route: { ...(generic ? { text: "oral" } : {}), coding } });
        check(wire, input => {
          expect(formatSig(input, "long", en).toLowerCase().split(english.toLowerCase())).toHaveLength(2);
          expect(formatSig(input, "long", th).split(translated ? thai : english)).toHaveLength(2);
          expect(hasUntranslatedText(input, "th")).toBe(!translated);
        });
      }
    }
  });

  it("FULL6296828592 B09 checks the actual short route text without a route code", () => {
    const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily }, route: { text: "oral" } });
    check(wire, input => {
      const compact = formatSig(input, "short", th);
      expect(compact).toMatch(/(?:^|\s)PO(?:\s|[.]|$)/u);
      expect(compact).not.toMatch(/\boral\b/iu);
      expect(formatSig(input, "long", th)).toContain("รับประทาน");
      expect(hasUntranslatedText(input, "th")).toBe(false);
    });
  });

  it("FULL6296828592 B11 audits companion-only wording on the selected method", () => {
    for (const translated of [false, true]) {
      const local = { system: "urn:clinic:methods", code: "swallow",
        _display: label("Swallow without chewing", translated ? "กลืนโดยไม่เคี้ยว" : undefined) };
      const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily }, method: { coding: [local] } });
      check(wire, input => {
        expect(hasUntranslatedText(input, "en")).toBe(false);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      });
    }
  });
});
