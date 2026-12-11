import { describe, expect, it } from "vitest";
import { FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, withPrimitiveTranslation } from "../src";
import type { FhirDosage, FhirR6DosageInstruction, MultilingualDosageInput } from "../src";

const SNOMED = "http://snomed.info/sct";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6294756902 selected directions and translation coverage", () => {
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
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

  it("I02 keeps waking hours beside a regional stock BID translation", () => {
    for (const display of ["Twice daily during waking hours", "Twice daily", undefined]) {
      const coding = { system: gts, code: "BID", display,
        _display: withPrimitiveTranslation(undefined, "en-GB", "Twice daily") };
      const repeat = { ...daily, frequency: 2 };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{ ...dose, timing: {
        code: { coding: [coding] }, repeat
      } }] }] });
      check(wire, input => {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity?.value).toBe(1);
        expect(member.schedule?.recurrence).toMatchObject(repeat);
        const text = formatSig(input, "long", { ...en, locale: "en-GB" }).toLowerCase();
        expect(text.match(/twice daily/gu)).toHaveLength(1);
        expect(text.split("during waking hours")).toHaveLength(display?.includes("waking") ? 2 : 1);
      });
    }
  });

  it("I15 keeps the dialysis-day companion behind a spelled-out stock QD concept", () => {
    const restriction = "once daily on dialysis days", thai = "วันละครั้งเฉพาะวันที่ฟอกไต";
    for (const translated of [false, true]) {
      const coding = { system: gts, code: "QD", display: "Once daily",
        _display: label(restriction, translated ? thai : undefined) };
      const timing = { repeat: daily, code: { text: "Once daily", coding: [coding] } };
      const wire: FhirDosage = fresh({ ...dose, timing });
      check(wire, input => {
        expect(formatSig(input, "long", en).toLowerCase().split(restriction)).toHaveLength(2);
        expect(formatSig(input, "long", th).split(translated ? thai : restriction)).toHaveLength(2);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      });
      const text = "After returning home from dialysis";
      const authored: FhirDosage = fresh({ ...dose, timing: { repeat: daily, code: { text, coding: [coding] } } });
      expect(formatSig(authored, "long", en).toLowerCase()).toContain(text.toLowerCase());
      expect(formatSig(authored, "long", en).toLowerCase()).not.toContain(restriction);
    }
  });

  it("I16 audits the sole companion on a dressing target independently of the topical site", () => {
    const english = "the skin around the dressing", thai = "ผิวหนังรอบวัสดุปิดแผล";
    for (const translated of [false, true]) {
      const target = { _text: label(english, translated ? thai : undefined) };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [{
        timing: { repeat: daily }, route: { coding: [{ system: SNOMED, code: "6064005" }] },
        method: { coding: [{ system: SNOMED, code: "738991002" }] },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
        site: { extension: [{ url: "urn:ezmedicationinput:body-site-spatial-relation", extension: [
          { url: "relationText", valueString: "around" }, { url: "target", valueCodeableConcept: target }
        ] }] }
      }] }] });
      check(wire, input => {
        expect(importCanonicalCourse(input).stages[0].administrations[0].siteSpatialRelation?.targetConcept).toEqual(target);
        expect(hasUntranslatedText(input, "en")).toBe(false);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
        expect(formatSig(input, "long", en)).toContain(english);
        if (translated) expect(formatSig(input, "long", th)).toContain(thai);
      });
    }
  });

  it("I17 distinguishes two identical dialysis restrictions from two stock labels", () => {
    for (const [text, missing] of [["Once daily on dialysis days", true], ["Once daily", false]] as const) {
      const wire: FhirDosage = fresh({ ...dose, timing: { repeat: daily,
        code: { text, coding: [{ system: gts, code: "QD", display: text }] } } });
      check(wire, input => {
        const rendered = formatSig(input, "long", en).toLowerCase();
        expect(rendered).toContain(text.toLowerCase());
        expect(rendered.match(/once daily/gu)).toHaveLength(1);
        expect(hasUntranslatedText(input, "th")).toBe(missing);
      });
    }
  });
});
