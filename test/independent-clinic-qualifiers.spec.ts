import { describe, expect, it } from "vitest";
import { formatSig, fromFhirDosage, hasUntranslatedText, withPrimitiveTranslation } from "../src";

describe("Independent clinic labels in imported dosage instructions", () => {
  const system = "http://snomed.info/sct";
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const tr = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);

  it("keeps a translated route technique when only the clinic display identifies the route", () => {
    const coding = [{ system: "urn:clinic", code: "local-1", display: "oral" }];
    const technique = "Oral via an oral syringe";
    const liquid = { doseAndRate: [{ doseQuantity: { value: 5, unit: "mL" } }] };
    for (const translated of [true, false]) {
      const th = "ให้ทางปากโดยใช้กระบอกป้อนยา", en = tr("en", technique);
      const route = { text: "oral", coding, _text: translated ? withPrimitiveTranslation(en, "th", th) : en };
      const component = { ...liquid, route };
      for (const input of [component, { step: [{ component: [component] }] }]) {
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview).toContain(translated ? th : technique);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      }
    }
  });

  it("retains a qualification before the stock symptom in normalized PRN metadata", () => {
    for (const name of ["Severe nausea", "Nausea after meals", "Nausea"]) {
      const coding = [{ system, code: "422587007", display: "Nausea" }];
      const symptom = { text: "Nausea", _text: tr("en", name), coding };
      const input = { ...tablet, asNeeded: true, asNeededFor: [symptom] };
      const { meta, fhir } = fromFhirDosage(input);
      expect(meta.normalized.prnReason?.text).toBe(name);
      expect(meta.normalized.prnReasons?.map(reason => reason.text)).toEqual([name]);
      expect(fhir.asNeededFor?.[0].coding).toEqual(coding);
      expect(fhir.asNeededFor?.[0].text).toBe("Nausea");
    }
  });
});
