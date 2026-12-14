import { describe, expect, it } from "vitest";
import {
  formatSig, hasUntranslatedText, importCanonicalCourse, projectCanonicalCourse,
  toFhirR5Dosages, withPrimitiveTranslation
} from "../src";

describe("Header companion responses in generated previews", () => {
  const header = "ใช้ขวดสีฟ้า", source = "Use the blue bottle";
  const english = "Call the clinic", thai = "โทรติดต่อคลินิก";

  it.each(["untranslated", "translated", "metadata"])("retains the independent response (%s)", status => {
    const _ifExceeded = status === "metadata" ? { id: "annotation" } :
      status === "translated" ? withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", english), "th", thai)
        : withPrimitiveTranslation(undefined, "en", english);
    const wire = { renderedInstruction: source, _renderedInstruction: withPrimitiveTranslation(undefined, "th", header),
      safety: { _ifExceeded } };
    for (const input of [structuredClone(wire), importCanonicalCourse(wire), structuredClone(toFhirR5Dosages(wire))]) {
      for (const style of ["long", "short"] as const) {
        for (const options of [{ locale: "th" }, { locale: "th", realizationMode: "normalized" as const }]) {
          const text = formatSig(input, style, options);
          expect(text.split(header)).toHaveLength(2);
          expect(text.split(english)).toHaveLength(status === "untranslated" ? 2 : 1);
          expect(text.split(thai)).toHaveLength(status === "translated" ? 2 : 1);
        }
        const replay = formatSig(input, style, { locale: "th", realizationMode: "roundtrip" });
        expect(replay.split(english)).toHaveLength(status === "untranslated" ? 2 : 1);
        expect(replay.split(thai)).toHaveLength(status === "translated" ? 2 : 1);
      }
      expect(hasUntranslatedText(input, "th")).toBe(status === "untranslated");
      const course = importCanonicalCourse(input);
      expect(course.safety?.limits?.length ?? 0).toBe(0);
      expect(projectCanonicalCourse(course).fhirNext.safety?._ifExceeded).toEqual(_ifExceeded);
    }
  });
});

describe("Independent course safety responses in roundtrip", () => {
  const english = "Contact the clinic if the limit is exceeded";
  const japanese = "上限を超えたら連絡";
  const thai = "หากเกินขนาดให้ติดต่อคลินิก";
  const header = "Use the blue bottle", translatedHeader = "ใช้ขวดสีฟ้า";
  const translations = (locale: string, text: string) => withPrimitiveTranslation(undefined, locale, text);

  it.each(["en", "ja", "th", "empty"])("preserves an independent response with and without a header (%s)", language => {
    const response = language === "en" ? english : language === "ja" ? japanese : language === "th" ? thai : "";
    for (const withHeader of [false, true]) {
      const safety = { id: "independent-safety",
        _ifExceeded: language === "empty" ? { id: "response-metadata" } : translations(language, response),
        extension: [{ url: "urn:clinic:external-safety-policy", valueString: "retain independent response" }] };
      const wire = { ...(withHeader ? { renderedInstruction: header,
        _renderedInstruction: withPrimitiveTranslation(translations("en", header), "th", translatedHeader) } : {}), safety };
      const course = importCanonicalCourse(structuredClone(wire));
      const projected = projectCanonicalCourse(course);
      expect(projected.fhirNext.safety).toEqual(safety);
      expect(projected.fhirNext.renderedInstruction).toBe(wire.renderedInstruction);
      expect(projected.fhirNext._renderedInstruction).toEqual(wire._renderedInstruction);
      const inputs = [structuredClone(wire), course,
        structuredClone(toFhirR5Dosages(wire)), structuredClone(projected.fhirNext)];
      for (const input of inputs) {
        const native = importCanonicalCourse(input);
        expect(native.stages.every(stage => stage.administrations.length === 0)).toBe(true);
        expect(native.safety?.limits?.length ?? 0).toBe(0);
        for (const locale of ["en", "th"]) {
          expect(hasUntranslatedText(input, locale)).toBe(Boolean(response) && language !== locale);
          for (const style of ["short", "long"] as const) {
            for (const realizationMode of [undefined, "normalized", "roundtrip"] as const) {
              const text = formatSig(input, style, { locale, ...(realizationMode ? { realizationMode } : {}) });
              if (response) expect(text.split(response), JSON.stringify({ language, withHeader, locale, realizationMode, text })).toHaveLength(2);
              else expect(text).toBe(withHeader ? locale === "th" ? translatedHeader : header : "");
              if (withHeader) {
                expect(text.split(locale === "th" ? translatedHeader : header)).toHaveLength(2);
                expect(text).not.toContain(locale === "th" ? header : translatedHeader);
              }
              expect(text).not.toMatch(/undefined|NaN/u);
            }
            if (response) expect(formatSig(input, style).split(response)).toHaveLength(2);
          }
        }
      }
    }
  });

  it("selects an available response translation in every mode without dropping its source record", () => {
    const _ifExceeded = withPrimitiveTranslation(translations("en", english), "th", thai);
    const wire = { renderedInstruction: header, _renderedInstruction: withPrimitiveTranslation(translations("en", header), "th", translatedHeader),
      safety: { id: "translated-safety", _ifExceeded } };
    const course = importCanonicalCourse(wire), projected = projectCanonicalCourse(course);
    expect(projected.fhirNext.safety).toEqual(wire.safety);
    for (const input of [wire, course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      for (const locale of ["en", "th"]) {
        expect(hasUntranslatedText(input, locale)).toBe(false);
        for (const style of ["short", "long"] as const)
          for (const realizationMode of [undefined, "normalized", "roundtrip"] as const) {
            const text = formatSig(input, style, { locale, ...(realizationMode ? { realizationMode } : {}) });
            expect(text.split(locale === "th" ? thai : english)).toHaveLength(2);
            expect(text).not.toContain(locale === "th" ? english : thai);
          }
      }
    }
  });
});
