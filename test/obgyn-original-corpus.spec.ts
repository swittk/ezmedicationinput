import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
import { corpus } from "./obgyn-original-corpus.fixture";

describe("complete original clinical instruction corpus", () => {
  it.each(corpus)("retains the complete original %s across native and fresh wire views", (_name, source) => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const inputs = [
      parsed.meta.canonical.course!,
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)
    ];
    const expected = {
      en: formatSig(inputs[0], "long", { locale: "en", realizationMode: "normalized" }),
      th: formatSig(inputs[0], "long", { locale: "th", realizationMode: "normalized" })
    };
    expect(expected.en.length).toBeGreaterThan(0);
    expect(expected.th).toMatch(/[ก-๙]/u);
    if (_name === "vaginal candidiasis" || _name === "GSM English") {
      expect(expected.en).toContain("Do not take by mouth");
      expect(expected.en).not.toMatch(/Do not take[.;]/u);
    }
    for (const input of inputs) {
      const before = JSON.stringify(input);
      expect(importCanonicalCourse(input).instruction).toBe(source);
      for (const locale of ["en", "th"] as const)
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(expected[locale]);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

// Independently expected patient wording for the already supported registered
// condition and medication-activity vocabulary, across fresh public views.
describe("known registered clinical condition wording", () => {
  it.each([true, false])("keeps a complete configured procedural condition ahead of onset morphology (coded=%s)", coded => {
    const source = "1 tab po daily, stop if rash develops";
    const parsed = parseSig(source, { symptomMap: {
      "rash develops": {
        text: "Configured eruption",
        ...(coded ? { coding: { system: "urn:example:conditions", code: "configured-onset" } } : {}),
        i18n: { th: "ผื่นตามนิยามเฉพาะ" }
      }
    } });
    for (const view of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)]) {
      const course = importCanonicalCourse(view);
      const condition = course.stages.flatMap(stage => stage.administrations)
        .flatMap(row => row.syntax?.instructionGraph?.relations ?? []).find(row => row.kind === "if")?.condition;
      if (coded) expect(condition).toMatchObject({
        coding: { system: "urn:example:conditions", code: "configured-onset" }, normalized: "Configured eruption"
      });
      else expect(condition).toBeUndefined();
      expect(course.instruction).toBe(source);
    }
  });

  it.each([
    {
      source: "If you are pregnant or suspect pregnancy, consult your doctor before taking the medication",
      en: "If you are pregnant or suspect pregnancy, consult your doctor before taking medication.",
      th: "ถ้าตั้งครรภ์ หรือ สงสัยว่าตั้งครรภ์ให้ปรึกษาแพทย์ของคุณก่อนการรับประทานยา."
    },
    {
      source: "1 tab po daily, stop if rash develops",
      en: "Take 1 tablet orally once daily; then stop if rash develops.",
      th: "รับประทานครั้งละ 1 เม็ด วันละครั้ง จากนั้นหยุดใช้ถ้ามีผื่น."
    }
  ])("realizes the known condition without a mixed-language fragment: $source", ({ source, en, th }) => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const view of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(view), course = importCanonicalCourse(view);
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
      expect(course.instruction).toBe(source);
      expect(course.stages.flatMap(stage => stage.administrations).every(row => row.predicate === undefined)).toBe(true);
      expect(JSON.stringify(view)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
