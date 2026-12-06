import { describe, expect, it } from "vitest";
import {
  formatSig, getPrimitiveTranslation, hasUntranslatedText, importCanonicalCourse,
  parseSig, parseSigAsync, projectCanonicalCourse, toFhirR5Dosages, withPrimitiveTranslation
} from "../src";
import type { CanonicalCourse, FhirDosage, FhirR6DosageInstruction, ParseOptions } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const SNOMED = "http://snomed.info/sct";
const tablet = (): FhirDosage => ({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });
function wireViews(source: FhirR6DosageInstruction) {
  return [importCanonicalCourse(source), fresh(toFhirR5Dosages(source)), fresh(source)];
}
function nativePrn(text: string): CanonicalCourse {
  const course = importCanonicalCourse(tablet());
  const a = course.stages[0].administrations[0];
  a.asNeeded = true;
  delete a.provenance;
  a.syntax = { kind: "administration", rawText: "", raw: { text: "", start: 0, end: 0 },
    evidence: [], leftovers: [], confidence: 1, prn: { enabled: true, reason: { text }, reasons: [{ text }] } };
  return course;
}
function nativeViews(course: CanonicalCourse) {
  const wire = projectCanonicalCourse(course, { locale: "en" });
  return [course, fresh(wire.fhir), fresh(wire.fhirNext)];
}
function previews(input: Parameters<typeof formatSig>[0], locale: string) {
  return (["short", "long"] as const).map(style =>
    formatSig(input, style, { locale, realizationMode: "normalized" }));
}

describe("selected clinical wording and translation obligations", () => {
  it.each(["vocabulary", "async vocabulary", "selection", "resolver", "async resolver"] as const)("retains an exact located definition's complete Coding translation from %s", async provider => {
    const text = "pain at left knee", translation = "ปวดที่เข่าซ้ายตามอาการที่ระบุ";
    const definition = { text, coding: { system: SNOMED,
      code: "22253000:363698007=82169009", display: text }, i18n: { th: translation } };
    const original = JSON.stringify(definition);
    const options: ParseOptions = { locale: "en", ...(provider.includes("vocabulary")
      ? { prnReasonMap: { [text]: definition } }
      : provider === "selection" ? { prnReasonSelections: { text, resolution: definition } }
      : { prnReasonResolvers: provider === "async resolver" ? async () => definition : () => definition }) };
    const parse = provider.startsWith("async") ? parseSigAsync : parseSig;
    const parsed = await parse("1 tab po prn " + text, options);
    const reason = parsed.fhir[0].asNeededFor![0];
    expect(getPrimitiveTranslation(reason._text, "th")).toBe(translation);
    expect(getPrimitiveTranslation(reason.coding![0]._display, "th")).toBe(translation);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      for (const preview of previews(input, "th")) expect(preview).toContain(translation);
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(definition)).toBe(original);
  });

  it("keeps focus-only translations off inferred located Coding displays", () => {
    const parsed = parseSig("1 tab po prn pain at left knee", { locale: "en",
      prnReasonMap: { pain: { text: "pain", coding: { system: SNOMED, code: "22253000", display: "pain" },
        i18n: { th: "ปวด" } } } });
    const reason = parsed.fhir[0].asNeededFor![0];
    expect(reason.coding![0].code).toBe("22253000:363698007=82169009");
    expect(getPrimitiveTranslation(reason.coding![0]._display, "th")).toBeUndefined();
  });

  it("localizes a complete registered text-only native PRN reason", () => {
    const course = nativePrn("คันช่องคลอด");
    for (const input of nativeViews(course)) {
      const before = JSON.stringify(input);
      for (const preview of previews(input, "en")) {
        expect(preview.toLowerCase()).toContain("vaginal itching");
        expect(preview).not.toContain("คันช่องคลอด");
      }
      expect(hasUntranslatedText(input, "en")).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["คันช่องคลอดรุนแรง", "clinic-specific symptom"])(
    "retains and audits a text-only reason without complete registered wording: %s", text => {
      for (const input of nativeViews(nativePrn(text))) {
        const before = JSON.stringify(input);
        for (const preview of previews(input, "en")) expect(preview).toContain(text);
        expect(hasUntranslatedText(input, "en")).toBe(true);
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it.each([false, true])("audits the display-bearing boundary Coding in either order: %s", reverse => {
    const codings = [{ system: "urn:clinic:events", code: "dressing-1" },
      { system: "urn:mapped:events", code: "first-dressing", display: "First dressing change" }];
    const source: FhirR6DosageInstruction = { step: [{ start: {
      contextCode: { coding: reverse ? codings.slice().reverse() : codings }
    }, component: [tablet()] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const preview of previews(input, "th")) expect(preview).toContain("First dressing change");
      expect(hasUntranslatedText(input, "th")).toBe(true);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("uses the selected Coding's supplied display translation", () => {
    const source: FhirR6DosageInstruction = { step: [{ start: { contextCode: { coding: [
      { system: "urn:clinic:events", code: "dressing-1" },
      { system: "urn:mapped:events", code: "first-dressing", display: "First dressing change",
        _display: withPrimitiveTranslation(undefined, "th", "การเปลี่ยนแผลครั้งแรก") }
    ] } }, component: [tablet()] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const preview of previews(input, "th")) {
        expect(preview).toContain("การเปลี่ยนแผลครั้งแรก");
        expect(preview).not.toContain("First dressing change");
      }
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("renders a supplied boundary reference display translation without changing the reference", () => {
    const reference = { reference: "Appointment/first-dressing", display: "First dressing change",
      _display: withPrimitiveTranslation(undefined, "th", "การเปลี่ยนแผลครั้งแรก") };
    const source: FhirR6DosageInstruction = { step: [{ start: { contextReference: reference }, component: [tablet()] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const preview of previews(input, "th")) {
        expect(preview).toContain("การเปลี่ยนแผลครั้งแรก");
        expect(preview).not.toContain("First dressing change");
      }
      for (const preview of previews(input, "en")) expect(preview).toContain("First dressing change");
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(importCanonicalCourse(input).stages[0].start?.contextReference).toEqual(reference);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps boundary identifiers separate from display wording", () => {
    const source: FhirR6DosageInstruction = { step: [{ start: { contextCode: {
      coding: [{ system: "urn:clinic:events", code: "dressing-1" }]
    } }, component: [tablet()] }] };
    for (const input of wireViews(source)) expect(hasUntranslatedText(input, "th")).toBe(false);
  });

  it("audits the retained source-only component direction", () => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{ text: "Use the blue bottle" }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const preview of previews(input, "th")) expect(preview).toContain("Use the blue bottle");
      expect(hasUntranslatedText(input, "th")).toBe(true);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("renders the source-only component's supplied text translation", () => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{ text: "Use the blue bottle",
      _text: withPrimitiveTranslation(undefined, "th", "ใช้ขวดสีฟ้า") }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const preview of previews(input, "th")) {
        expect(preview).toContain("ใช้ขวดสีฟ้า");
        expect(preview).not.toContain("Use the blue bottle");
      }
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("does not create a text obligation for a generated structured narrative", () => {
    const source = fresh(parseSig("Take 1 tablet.").fhirNext);
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const preview of previews(input, "th")) expect(preview).not.toContain("Take 1 tablet.");
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
