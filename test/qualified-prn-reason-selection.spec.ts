import { describe, expect, it } from "vitest";
import {
  formatSig, hasUntranslatedText, importCanonicalCourse, projectCanonicalCourse, suggestSig, toFhirR5Dosages
} from "../src";
import { withPrimitiveTranslation } from "../src/fhir-translations";

describe("Complete PRN wording and configured Thai suggestion order", () => {
  const snomed = "http://snomed.info/sct";
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const th = { locale: "th", realizationMode: "normalized" as const };
  const fresh = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
  const wording = (input: Parameters<typeof formatSig>[0], locale = "en") =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });

  it("retains the severity of a supplied regional PRN reason where Thai has only the stock noun", () => {
    const text = "Severe pain";
    const reason = { text: "Pain", _text: withPrimitiveTranslation(undefined, "en-GB", text) };
    const symptom = [{ system: "http://snomed.info/sct", code: "22253000", display: "Pain" }];
    for (const coding of [undefined, symptom]) {
      const row = { ...tablet, asNeeded: true, asNeededFor: [{ ...reason, coding }] };
      for (const input of [row, importCanonicalCourse(row), fresh(toFhirR5Dosages([row]))]) {
        const preview = formatSig(input, "long", th);
        expect(preview).toContain("1 เม็ด");
        expect(preview.split(text)).toHaveLength(2);
      }
      const full = { ...reason, coding, _text: withPrimitiveTranslation(reason._text, "th", "ปวดรุนแรง") };
      const preview = formatSig({ ...row, asNeededFor: [full] }, "long", th);
      expect(preview).toContain("ปวดรุนแรง");
      expect(preview).not.toContain(text);
    }
  });

  it("flags a retained PRN severity until the complete Thai reason is available", () => {
    const supplied = withPrimitiveTranslation(undefined, "en-GB", "Severe pain");
    const coding = [{ system: snomed, code: "22253000", display: "Pain" }];
    for (const thai of [undefined, "ปวด", "ปวดรุนแรง"]) {
      const reason = { text: "Pain", coding, _text: thai ? withPrimitiveTranslation(supplied, "th", thai) : supplied };
      const wire = { ...tablet, asNeeded: true, asNeededFor: [reason] };
      const course = importCanonicalCourse(wire);
      for (const input of [wire, course, fresh(projectCanonicalCourse(course).fhirNext)]) {
        const missing = thai !== "ปวดรุนแรง";
        expect(wording(input, "th")).toContain(missing ? "Severe pain" : "ปวดรุนแรง");
        expect(hasUntranslatedText(input, "th")).toBe(missing);
        expect(hasUntranslatedText(input, "en-GB")).toBe(false);
      }
    }
  });

  it("offers the preferred Thai clinical reason first and excludes incompatible predicates", () => {
    const options = { locale: "th", limit: 1, symptomMap: {
      "incision pain": { conditionI18n: { th: "มีอาการปวดแผล" } },
      fever: { conditionI18n: { th: "มีไข้" } }
    } };
    expect(suggestSig("เมื่อมีอาการป", options)).toEqual(["เมื่อมีอาการปวดแผล"]);
    expect(suggestSig("เมื่อมีอาการม", { ...options, limit: 12 })).not.toContain("เมื่อมีอาการมีไข้");
    expect(suggestSig("เมื่อมีไ", options)).toEqual(["เมื่อมีไข้"]);
  });

  it("retains an earlier supplied noun ahead of a matching predicate and then stock", () => {
    const options = { locale: "th", limit: 2, prnReasons: ["ปวดเข่าซ้าย"],
      symptomMap: { incision: { conditionI18n: { th: "มีอาการปวดแผล" } } } };
    expect(suggestSig("เมื่อมีอาการป", options)).toEqual(["เมื่อมีอาการปวดเข่าซ้าย", "เมื่อมีอาการปวดแผล"]);
  });
});
