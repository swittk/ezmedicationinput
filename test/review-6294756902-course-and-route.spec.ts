import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, parseSig,
  toFhirR5Dosages, withPrimitiveLanguage, withPrimitiveTranslation,
  type FhirDosage, type FhirR6DosageInstruction, type MultilingualDosageInput
} from "../src";

describe("FULL6294756902 procedure and course ownership", () => {
  function views(source: string) {
    const result = parseSig(source, { locale: "en" });
    const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    return [result.meta.canonical.course!, json(toFhirR5Dosages(result.fhir, result.course)), json(result.fhirNext!)];
  }

  it("B03 keeps a seven-day course independent of a water or milk choice", () => {
    for (const lead of ["", "for "]) {
      for (const input of views("Take 1 tablet daily " + lead + "7 days with water or with milk")) {
        const before = structuredClone(input);
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members).toHaveLength(1);
        expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const schedule = members[0].schedule?.recurrence;
        expect(schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", courseLength: { value: 7 } });
        expect(schedule?.courseLength?.code ?? schedule?.courseLength?.unit).toBe("d");
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toMatch(/\b1 tablet\b.*\bonce daily for 7 days\b.*\bwith water or (?:with )?milk\b/iu);
        expect(input).toStrictEqual(before);
      }
    }
    for (const input of views("Take 1 tablet daily 15 minutes before breakfast or before dinner")) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members[0].schedule?.recurrence).toMatchObject({ anchors: ["ACM"], offset: 15 });
      for (const member of members) expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
    }
  });
});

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

  it("B13 preserves the alternate scalar oral syringe technique behind a stock oral route", () => {
    const english = "Oral via an oral syringe", thai = "ให้ทางปากโดยใช้กระบอกป้อนยา";
    const stock = { system: SNOMED, code: "26643006", display: "Oral route" };
    const tagged = { ...stock, display: english, _display: withPrimitiveLanguage(undefined, "en") };
    for (const coding of [[tagged], [stock, { ...tagged, system: "urn:clinic:routes", code: "oral" }]]) {
      const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily }, route: { coding } });
      check(wire, input => {
        expect(formatSig(input, "long", { ...en, locale: "en-GB" }).toLowerCase().split(english.toLowerCase()))
          .toHaveLength(2);
        expect(hasUntranslatedText(input, "en-GB")).toBe(false);
        expect(hasUntranslatedText(input, "th")).toBe(true);
      });
    }
    for (const translated of [false, true]) {
      const alternate = { system: "urn:clinic:routes", code: "oral", display: english,
        ...(translated ? { _display: label(english, thai) } : {}) };
      const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily }, route: { coding: [stock, alternate] } });
      check(wire, input => {
        expect(formatSig(input, "long", en).toLowerCase().split(english.toLowerCase())).toHaveLength(2);
        expect(formatSig(input, "long", th)).toContain(translated ? thai : english);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      });
    }
    expect(hasUntranslatedText({ ...dose, timing: { repeat: daily }, route: { coding: [stock] } }, "th")).toBe(false);
  });
});
