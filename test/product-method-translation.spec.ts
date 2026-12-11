import { expect, it } from "vitest";
import {
  AdviceArgumentRole, formatSig, hasUntranslatedText, importCanonicalCourse,
  parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";
import { getPrimitiveTranslation } from "../src/fhir-translations";

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["apply sunscreen generously 15 minutes before going outdoors", "ทากันแดดอย่างทั่วถึง ก่อนออกกลางแจ้ง 15 นาที."],
  ["apply sunscreen liberally before going outdoors", "ทากันแดดอย่างทั่วถึง ก่อนออกกลางแจ้ง."],
  ["reapply sunscreen generously after swimming", "ทากันแดดซ้ำอย่างทั่วถึง หลังว่ายน้ำ."],
  ["reapply sunscreen gently daily", "ทากันแดดซ้ำเบาๆ วันละครั้ง."],
  ["apply cream generously 15 minutes before going outdoors", "ทาครีมอย่างทั่วถึง ก่อนออกกลางแจ้ง 15 นาที."]
])("realizes the product and selected manner once in %s", (source, expected) => {
  for (const input of views(source)) {
    const before = JSON.stringify(input);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(expected);
    expect(hasUntranslatedText(input, "th")).toBe(false);
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("keeps the selected method translation on the native administration and both wire imports", () => {
  for (const input of views("Apply sunscreen daily")) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    const wording = m.syntax?.method?._text;
    expect(getPrimitiveTranslation(wording, "th")).toBe("ทากันแดด");
    expect(m.method).toMatchObject({ text: "Apply sunscreen", _text: wording });
    expect(hasUntranslatedText(input, "th")).toBe(false);
  }
});

it.each(["Qalix", "sunscreen lotion"])("retains the complete unregistered product %s", product => {
  for (const input of views("apply " + product + " generously 15 minutes before going outdoors")) {
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(product);
    expect(hasUntranslatedText(input, "th")).toBe(true);
  }
});

it("preserves a caller's own coded product inside the same verb phrase", () => {
  const options = { instructionConceptMap: { sunscreen: {
    code: "brand", role: AdviceArgumentRole.Object, display: "My product", i18n: { th: "ผลิตภัณฑ์พิเศษ" }
  } } };
  for (const input of views("apply sunscreen generously 15 minutes before going outdoors", options)) {
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ทาผลิตภัณฑ์พิเศษอย่างทั่วถึง ก่อนออกกลางแจ้ง 15 นาที.");
    expect(hasUntranslatedText(input, "th")).toBe(false);
  }
});
