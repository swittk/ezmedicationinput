import { describe, expect, it } from "vitest";
import {
  formatSig, getPrimitiveTranslation, hasUntranslatedText, importCanonicalCourse,
  parseSig, parseSigAsync, projectCanonicalCourse, toFhirR5Dosages, withPrimitiveTranslation,
  nextDueDoses, calculateTotalUnits, FhirPeriodUnit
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
    expect(reason.coding![0]).toMatchObject({
      system: SNOMED, code: "22253000:363698007=82169009"
    });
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
      for (const preview of previews(input, "th")) {
        expect(preview).toContain("1 เม็ด");
        expect(preview).not.toContain("Take 1 tablet.");
      }
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("registered imported wording and rendered header audit", () => {
  const daily = () => ({
    doseAndRate: [{ doseQuantity: { value: 500, unit: "mg" } }],
    route: { coding: [{ system: SNOMED, code: "26643006" }] },
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } }
  });
  const query = { from: "2026-12-06T00:00:00Z", orderedAt: "2026-12-06T00:00:00Z", timeZone: "UTC" };
  const due = ["06", "07", "08"].map(day => "2026-12-" + day + "T09:00:00+00:00");

  it("selects the exact requested regional component translation before provider fallback", () => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{ text: "Use the blue container",
      _text: withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en-US", "Use the blue vial"),
        "en-GB", "Use the blue bottle") }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const style of ["short", "long"] as const) {
        expect(formatSig(input, style, { locale: "en-GB", realizationMode: "normalized" })).toBe("Use the blue bottle");
        expect(formatSig(input, style, { locale: "en-US", realizationMode: "normalized" })).toBe("Use the blue vial");
        expect(formatSig(input, style, { locale: "en-US", i18n: { locale: "en-GB" },
          realizationMode: "normalized" })).toBe("Use the blue bottle");
      }
      expect(importCanonicalCourse(input).stages[0].administrations[0].text).toBe("Use the blue container");
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { label: "registered stock display", display: "Itching of skin", translated: true },
    { label: "capitalized complete stock display", display: "Itching of Skin", translated: true },
    { label: "spaced complete stock display", display: "  Itching   of Skin  ", translated: true },
    { label: "code-only stock finding", display: undefined, translated: true },
    { label: "unknown qualified display", display: "Itching of skin around the dressing", translated: false }
  ])("preserves complete PRN wording for $label", ({ display, translated }) => {
    const coding = { system: SNOMED, code: "418363000", ...(display ? { display } : {}) };
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...daily(),
      asNeeded: true, asNeededFor: [{ coding: [coding] }] }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const text of previews(input, "th")) {
        expect(text).toContain(translated ? "คัน" : display!);
        if (translated) {
          expect(text).not.toContain("Itching of skin");
          expect(text).not.toContain("คันแผล");
        }
      }
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      const course = importCanonicalCourse(input), a = course.stages[0].administrations[0];
      expect(a.asNeeded).toBe(true);
      expect(a.amounts?.[0].quantity).toMatchObject({ value: 500, unit: "mg" });
      expect(a.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(projectCanonicalCourse(course).fhirNext.step[0].component[0].asNeededFor?.[0].coding)
        .toEqual([coding]);
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(due);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 1500, unit: "mg", quantityKind: "maximum" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { label: "registered manner", coding: { system: SNOMED, code: "420162004", display: "To be spread thinly" },
      expected: "ทาบาง", untranslated: false },
    { label: "untranslated local method", coding: { system: "urn:clinic:method", code: "local", display: "Use the clinic applicator" },
      expected: "Use the clinic applicator", untranslated: true }
  ])("audits the formatter's selected method wording for $label", ({ coding, expected, untranslated }) => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...daily(),
      route: { coding: [{ system: SNOMED, code: "6064005" }] }, method: { coding: [coding] } }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(expected);
      expect(hasUntranslatedText(input, "th")).toBe(untranslated);
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].method?.coding)
        .toEqual([coding]);
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(due);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 1500, unit: "mg", quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([false, true])("audits the rendered course header beside a structured dose, translated=%s", translated => {
    const source: FhirR6DosageInstruction = { renderedInstruction: "Use the blue bottle",
      ...(translated ? { _renderedInstruction: withPrimitiveTranslation(undefined, "th", "ใช้ขวดสีฟ้า") } : {}),
      step: [{ component: [daily()] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const text of previews(input, "th")) {
        expect(text).toContain(translated ? "ใช้ขวดสีฟ้า" : "Use the blue bottle");
        expect(text).toContain("500");
      }
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      expect(importCanonicalCourse(input).instruction).toBe("Use the blue bottle");
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(due);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 1500, unit: "mg", quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains and audits independently supplied native header directions", () => {
    const course: CanonicalCourse = { kind: "course", instruction: "Use the blue bottle", stages: [{
      administrations: [{ kind: "administration", amounts: [{ quantity: { value: 500, unit: "mg" } }] }]
    }] };
    const before = JSON.stringify(course);
    for (const input of nativeViews(course)) {
      for (const text of previews(input, "th")) {
        expect(text).toContain("Use the blue bottle");
        expect(text).toContain("500");
      }
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
    expect(JSON.stringify(course)).toBe(before);
  });
});

describe("independent supplied wording and primitive annotations", () => {
  it("retains the native approximate annotation on a translated boundary", () => {
    const annotation = { id: "quantity-note", url: "urn:clinic:quantity-annotation",
      valueQuantity: { value: 5, unit: "mg", comparator: "~" as const } };
    const primitive = withPrimitiveTranslation({ id: "anchor-text", extension: [annotation] },
      "th", "การเปลี่ยนแผล");
    const source: FhirR6DosageInstruction = { step: [{
      start: { contextCode: { text: "Dressing change", _text: primitive } }, component: [tablet()]
    }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const projected = projectCanonicalCourse(course).fhirNext.step![0].start!.contextCode!._text!;
      expect(projected.id).toBe("anchor-text");
      expect(getPrimitiveTranslation(projected, "th")).toBe("การเปลี่ยนแผล");
      expect(projected.extension!.find(row => row.url === annotation.url)).toEqual(annotation);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("uses the translated unit of a finite administration maximum", () => {
    const amount = { value: 5, unit: "clinic units", comparator: "<=" as const,
      _unit: withPrimitiveTranslation({ id: "limit-unit" }, "th", "หน่วยของคลินิก") };
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(),
      safety: { doseLimit: [{ scope: "administration", valueQuantity: amount }] }
    }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].limits![0].amount)
        .toMatchObject({ value: 5, unit: "clinic units", comparator: "<=" });
      for (const text of previews(input, "th")) {
        expect(text).toContain("ไม่เกิน 5 หน่วยของคลินิก");
        expect(text).not.toContain("clinic units");
      }
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(projectCanonicalCourse(course).fhirNext.step![0].component[0].safety!.doseLimit![0].valueQuantity)
        .toEqual(amount);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a supplied whole PRN Coding display ahead of stock English", () => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(), asNeeded: true,
      asNeededFor: [{ text: "ปวด", coding: [{ system: SNOMED, code: "22253000", display: "Pain (finding)" }] }]
    }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const text of previews(input, "en")) expect(text.toLowerCase()).toContain("pain (finding)");
      for (const text of previews(input, "th")) expect(text).toContain("ปวด");
      expect(hasUntranslatedText(input, "en")).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([false, true])("keeps supplied whole PRN translations and separate concept wording: %s", separate => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(), asNeeded: true,
      asNeededFor: [{ ...(separate ? { text: "Wound itching" } : {}),
        coding: [{ system: SNOMED, code: "418363000", display: "Itching of skin",
          _display: withPrimitiveTranslation(undefined, "en", "Skin itch") }] }]
    }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const text of previews(input, "en"))
        expect(text.toLowerCase()).toContain(separate ? "wound itching" : "skin itch");
      for (const text of previews(input, "th")) {
        expect(text).toContain(separate ? "คันแผล" : "คัน");
        if (!separate) expect(text).not.toContain("คันแผล");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a supplied concept translation ahead of the PRN Coding display", () => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(), asNeeded: true,
      asNeededFor: [{ text: "ปวด", _text: withPrimitiveTranslation(undefined, "en", "Clinic pain wording"),
        coding: [{ system: SNOMED, code: "22253000", display: "Pain (finding)" }] }]
    }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const text of previews(input, "en")) expect(text).toContain("Clinic pain wording");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("localizes an uncoded complete wound itching reason consistently with its audit", () => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(), asNeeded: true,
      asNeededFor: [{ text: "wound itching" }]
    }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const text of previews(input, "th")) {
        expect(text).toContain("คันแผล");
        expect(text).not.toContain("wound itching");
      }
      for (const text of previews(input, "en")) expect(text).toContain("wound itching");
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL621116 supplied whole PRN translation ownership", () => {
  it.each(["vocabulary", "async vocabulary", "selection", "resolver", "async resolver"] as const)("retains a display-only located definition's complete Coding translation from %s", async provider => {
    const text = "pain at left knee", translation = "ปวดที่เข่าซ้ายตามอาการที่ระบุ";
    const definition = { coding: { system: SNOMED,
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
    expect(reason.coding![0]).toMatchObject({
      system: SNOMED, code: "22253000:363698007=82169009"
    });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      for (const preview of previews(input, "th")) expect(preview).toContain(translation);
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(definition)).toBe(original);
  });

  it.each([
    { label: "same complete display", text: "Itching of skin", expected: "อาการคันตามคำของคลินิก", conceptTranslation: undefined },
    { label: "independent wound wording", text: "Wound itching", expected: "คันแผล", conceptTranslation: undefined },
    { label: "explicit concept translation", text: "Itching of skin", expected: "คำแปลอาการคันที่เลือก", conceptTranslation: "คำแปลอาการคันที่เลือก" }
  ])("retains $label before stock PRN fallback", ({ text, expected, conceptTranslation }) => {
    const reason = { text,
      ...(conceptTranslation ? { _text: withPrimitiveTranslation(undefined, "th", conceptTranslation) } : {}),
      coding: [{ system: SNOMED, code: "418363000", display: "Itching of skin",
        _display: withPrimitiveTranslation({ id: "clinic-display" }, "th", "อาการคันตามคำของคลินิก") }] };
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(), asNeeded: true,
      asNeededFor: [reason] }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      for (const preview of previews(input, "th")) {
        expect(preview).toContain(expected);
        if (text !== "Wound itching") expect(preview).not.toContain("คันแผล");
        if (expected !== "อาการคันตามคำของคลินิก") expect(preview).not.toContain("อาการคันตามคำของคลินิก");
      }
      const projected = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0].asNeededFor![0];
      expect(projected.text).toBe(text);
      expect(projected.coding![0].code).toBe("418363000");
      expect(projected.coding![0]._display!.id).toBe("clinic-display");
      expect(getPrimitiveTranslation(projected.coding![0]._display, "th")).toBe("อาการคันตามคำของคลินิก");
      if (conceptTranslation) expect(getPrimitiveTranslation(projected._text, "th")).toBe(conceptTranslation);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["wound itching", "itching"])("keeps wound translations on the authored reason: %s", surface => {
    const source = "1 tab PO daily prn " + surface, parsed = parseSig(source);
    for (const input of nativeViews(parsed.meta.canonical.course!)) {
      const before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const nativeReason = member.syntax!.prn!.reasons![0];
      const reason = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].asNeededFor![0];
      expect(reason.coding![0]).toMatchObject({ system: SNOMED, code: "418363000", display: "Itching of skin" });
      expect(nativeReason.coding?.i18n?.th ?? "").not.toContain("คันแผล");
      expect(getPrimitiveTranslation(reason.coding![0]._display, "th") ?? "").not.toContain("คันแผล");
      if (surface === "wound itching") {
        expect(nativeReason.i18n?.th).toContain("คันแผล");
        for (const text of previews(input, "th")) expect(text).toContain("คันแผล");
      } else {
        expect(nativeReason.i18n?.th).toContain("คัน");
        for (const text of previews(input, "th")) {
          expect(text).toContain("คัน");
          expect(text).not.toContain("คันแผล");
        }
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL621209 root advice-only clinical wording", () => {
  it.each([
    { id: "stock only", text: undefined, dose: false },
    { id: "complete authored wording", text: "Spread thinly over the marked patch", dose: false },
    { id: "dose control", text: undefined, dose: true }
  ])("retains the complete thin-layer direction: $id", ({ text, dose }) => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      ...(dose ? { doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }] } : {}),
      additionalInstruction: [{ ...(text ? { text } : {}),
        coding: [{ system: SNOMED, code: "420162004", display: "To be spread thinly" }] }]
    }] }] };
    for (const input of wireViews(source)) {
      const before = JSON.stringify(input);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/spread thinly/iu);
      if (text) expect(en).toContain(text);
      if (dose) expect(en).toContain("1 g");
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL621511 translated quantity identity and resolved locale", () => {
  const unit = withPrimitiveTranslation(withPrimitiveTranslation(
    withPrimitiveTranslation({ id: "clinic-unit" }, "en", "clinic patch"), "th", "แผ่น"), "fr", "timbre");
  const patch = (): FhirR6DosageInstruction => ({ step: [{ component: [{
    method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "patch", _unit: fresh(unit) } }]
  }] }] });
  it("keeps the selected patch method when a translated dose has no Site", () => {
    for (const input of wireViews(patch())) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "patch", _unit: unit });
      expect(member.target).toBeUndefined(); expect(member.siteReference).toBeUndefined();
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/^แปะ/);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("1 แผ่น");
      expect.soft(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/(?<![\d.])1\s+แผ่น/u);
      expect(projectCanonicalCourse(course).fhirNext.step![0].component[0].doseAndRate![0].doseQuantity)
        .toMatchObject({ value: 1, unit: "patch", _unit: unit });
      expect(input).toStrictEqual(before);
    }
  });
  it.each([
    ["inherited", { locale: "en", i18n: { inherit: "th" } }, "แผ่น"],
    ["explicit", { locale: "en", i18n: { inherit: "th", locale: "en" } }, "clinic patch"],
    ["regional", { locale: "th-TH" }, "แผ่น"],
    ["unregistered", { locale: "fr" }, "timbre"]
  ] as const)("selects the dose unit translation with the resolved renderer locale: %s", (_id, options, expected) => {
    const savedOptions = structuredClone(options);
    for (const input of wireViews(patch())) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { ...options, realizationMode: "normalized" })).toContain(expected);
      for (const style of ["short", "long"] as const)
        expect.soft(formatSig(input, style, { ...options, realizationMode: "normalized" }))
          .toMatch(new RegExp("(?<![\\d.])1\\s+" + expected, "u"));
      expect(course.stages[0].administrations[0].amounts![0].quantity)
        .toMatchObject({ value: 1, unit: "patch", _unit: unit });
      expect(input).toStrictEqual(before);
    }
    expect(options).toStrictEqual(savedOptions);
  });
  it.each([
    ["inherited", { locale: "en", i18n: { inherit: "th" } }, "ปวด"],
    ["explicit", { locale: "th", i18n: { inherit: "th", locale: "en" } }, "Pain"],
    ["regional", { locale: "th-TH" }, "ปวด"]
  ] as const)("selects the long PRN condition with the actual inherited locale: %s", (_id, options, expected) => {
    const reason = { text: "Pain",
      _text: withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", "Pain"), "th", "ปวด"),
      coding: [{ system: SNOMED, code: "22253000", display: "Pain" }] };
    const row: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true, asNeededFor: [reason]
    }] }] };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).toBe(true); expect(member.schedule).toBeUndefined();
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(formatSig(input, "long", { ...options, realizationMode: "normalized" })).toContain(expected);
      expect(input).toStrictEqual(before);
    }
  });
});
describe("FULL621511 retained measurement symbol and wording audit", () => {
  it.each([
    ["µg", "ug", false], ["μg", "ug", false], ["ug", "ug", false], ["mcg", "ug", false],
    ["milliliters", "mL", true]
  ] as const)("audits the actual retained rate unit without rewriting %s", (unit, code, untranslated) => {
    const quantity = { value: 5, unit, system: "http://unitsofmeasure.org", code,
      extension: [{ url: "urn:clinic:unit-note", valueString: "authored rate" }] };
    const row: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ rateRatio: { numerator: quantity,
        denominator: { value: 1, unit: "min", system: "http://unitsofmeasure.org", code: "min" } } }]
    }] }] };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(hasUntranslatedText(input, "th")).toBe(untranslated);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(unit);
      expect(course.stages[0].administrations[0].amounts![0].rateRatio!.numerator).toMatchObject(quantity);
      expect(projectCanonicalCourse(course).fhirNext.step![0].component[0].doseAndRate![0].rateRatio!.numerator)
        .toMatchObject(quantity);
      expect(input).toStrictEqual(before);
    }
  });
});

describe("FULL621621 supplied clinic PRN wording under resolved locale", () => {
  it.each([
    ["inherited", { locale: "en", i18n: { inherit: "th" } }, "ปวดตามบริเวณที่คลินิกระบุ"],
    ["explicit", { locale: "th", i18n: { inherit: "th", locale: "en" } }, "pain at the site identified by the clinic"],
    ["regional", { locale: "th-TH" }, "ปวดตามบริเวณที่คลินิกระบุ"]
  ] as const)("retains distinct supplied PRN wording with %s locale", (_id, options, expected) => {
    const reason = { text: "Pain",
      _text: withPrimitiveTranslation(withPrimitiveTranslation({ id: "clinic-prn-label" },
        "en", "pain at the site identified by the clinic"), "th", "ปวดตามบริเวณที่คลินิกระบุ"),
      coding: [{ system: SNOMED, code: "22253000", display: "Pain" }] };
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true, asNeededFor: [reason]
    }] }] };
    const savedSource = structuredClone(source), savedOptions = structuredClone(options);
    for (const input of wireViews(source)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).toBe(true); expect(member.schedule).toBeUndefined();
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect.soft(formatSig(input, "long", { ...options, realizationMode: "normalized" })).toContain(expected);
      expect(input).toStrictEqual(before);
    }
    expect(source).toStrictEqual(savedSource); expect(options).toStrictEqual(savedOptions);
  });
});
