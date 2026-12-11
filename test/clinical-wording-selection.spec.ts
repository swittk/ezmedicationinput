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
    const r6Coding = fresh(parsed.fhirNext).step[0].component[0].asNeededFor![0].coding![0];
    expect(r6Coding).toMatchObject({ system: SNOMED, code: "22253000:363698007=82169009" });
    expect(getPrimitiveTranslation(r6Coding._display, "th")).toBe(translation);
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
      for (const text of previews(input, "en")) {
        expect(text).toContain("Clinic pain wording");
        expect(text).not.toContain("Pain (finding)");
      }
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
    const r6Coding = fresh(parsed.fhirNext).step[0].component[0].asNeededFor![0].coding![0];
    expect(r6Coding).toMatchObject({ system: SNOMED, code: "22253000:363698007=82169009" });
    expect(getPrimitiveTranslation(r6Coding._display, "th")).toBe(translation);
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

import * as Release626717 from "../src/index";

type Release626717Input = Parameters<typeof Release626717.formatSig>[0];
type Release626717Fixture = {
  id: string;
  finding: string;
  r5?: Release626717.FhirDosage[];
  r6?: Release626717.FhirR6DosageInstruction;
  source?: string;
  parseOptions?: Parameters<typeof Release626717.parseSig>[1];
  formatOptions?: Release626717.FormatOptions;
  callbackDefaults?: boolean;
  callbackOptions?: Release626717.FormatOptions;
  queryOptions?: Parameters<typeof Release626717.nextDueDoses>[1];
  prnPair?: {
    r5: Release626717.FhirDosage[];
    r6: Release626717.FhirR6DosageInstruction;
    options?: Parameters<typeof Release626717.compareDosages>[2];
  };
  expected: Record<string, unknown>;
};
function release626717Views(fixture: Release626717Fixture): Array<{
  kind: "native" | "R5" | "R6"; input: Release626717Input;
}> {
  if (fixture.r5) return [
    { kind: "native", input: Release626717.importCanonicalCourse(structuredClone(fixture.r5)) },
    { kind: "R5", input: structuredClone(fixture.r5) },
    { kind: "R6", input: structuredClone(fixture.r6!) }
  ];
  return [
    { kind: "native", input: Release626717.importCanonicalCourse(structuredClone(fixture.r6!)) },
    { kind: "R5", input: Release626717.toFhirR5Dosages(structuredClone(fixture.r6!)) },
    { kind: "R6", input: structuredClone(fixture.r6!) }
  ];
}
const release626717Cases: Release626717Fixture[] = JSON.parse("[{\"id\":\"I03-member-cap-translation-only\",\"finding\":\"I03\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"safety\":{\"_ifExceeded\":{\"id\":\"safety-action-primitive\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"โทรหาคลินิกก่อนรับประทานยาครั้งต่อไป\"}]}]},\"doseLimit\":[{\"scope\":\"administration\",\"valueQuantity\":{\"value\":4,\"unit\":\"tab\",\"comparator\":\"<\"}}]}}]}]},\"callbackDefaults\":true,\"callbackLocales\":[\"th\"],\"expected\":{\"kind\":\"safety-action-translation\",\"owner\":\"member\",\"thai\":\"โทรหาคลินิกก่อนรับประทานยาครั้งต่อไป\",\"scalarAbsent\":true,\"dose\":{\"value\":1,\"unit\":\"tab\"},\"maximum\":{\"scope\":\"administration\",\"valueQuantity\":{\"value\":4,\"unit\":\"tab\",\"comparator\":\"<\"}},\"clinicalEffect\":\"Advisory response wording; no extra administration or automatic hold is inferred.\"}},{\"id\":\"I03-member-action-translation-only\",\"finding\":\"I03\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"safety\":{\"_ifExceeded\":{\"id\":\"safety-action-primitive\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"โทรหาคลินิกก่อนรับประทานยาครั้งต่อไป\"}]}]}}}]}]},\"callbackDefaults\":true,\"callbackLocales\":[\"th\"],\"expected\":{\"kind\":\"safety-action-translation\",\"owner\":\"member\",\"thai\":\"โทรหาคลินิกก่อนรับประทานยาครั้งต่อไป\",\"scalarAbsent\":true,\"dose\":{\"value\":1,\"unit\":\"tab\"},\"maximum\":null,\"clinicalEffect\":\"Advisory response wording; no extra administration or automatic hold is inferred.\"}},{\"id\":\"I03-stage-action-translation-only\",\"finding\":\"I03\",\"r6\":{\"step\":[{\"safety\":{\"_ifExceeded\":{\"id\":\"safety-action-primitive\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"โทรหาคลินิกก่อนรับประทานยาครั้งต่อไป\"}]}]}},\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}]}]},\"callbackDefaults\":false,\"callbackLocales\":[\"th\"],\"expected\":{\"kind\":\"safety-action-translation\",\"owner\":\"stage\",\"thai\":\"โทรหาคลินิกก่อนรับประทานยาครั้งต่อไป\",\"scalarAbsent\":true,\"dose\":{\"value\":1,\"unit\":\"tab\"},\"maximum\":null,\"clinicalEffect\":\"Advisory response wording; no extra administration or automatic hold is inferred.\"}},{\"id\":\"I03-course-action-translation-only\",\"finding\":\"I03\",\"r6\":{\"safety\":{\"_ifExceeded\":{\"id\":\"safety-action-primitive\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"โทรหาคลินิกก่อนรับประทานยาครั้งต่อไป\"}]}]}},\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}]}]},\"callbackDefaults\":false,\"callbackLocales\":[\"th\"],\"expected\":{\"kind\":\"safety-action-translation\",\"owner\":\"course\",\"thai\":\"โทรหาคลินิกก่อนรับประทานยาครั้งต่อไป\",\"scalarAbsent\":true,\"dose\":{\"value\":1,\"unit\":\"tab\"},\"maximum\":null,\"clinicalEffect\":\"Advisory response wording; no extra administration or automatic hold is inferred.\"}},{\"id\":\"I03-empty-translation-scalar-fallback-control\",\"finding\":\"I03\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"safety\":{\"ifExceeded\":\"Call the clinic before the next dose\",\"_ifExceeded\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"\"}]}]},\"doseLimit\":[{\"scope\":\"administration\",\"valueQuantity\":{\"value\":4,\"unit\":\"tab\",\"comparator\":\"<\"}}]}}]}]},\"expected\":{\"kind\":\"safety-action-fallback\",\"source\":\"Call the clinic before the next dose\",\"blankTranslationDoesNotReplaceSource\":true,\"maximum\":{\"scope\":\"administration\",\"valueQuantity\":{\"value\":4,\"unit\":\"tab\",\"comparator\":\"<\"}}}},{\"id\":\"I04-translation-only-directions\",\"finding\":\"I04\",\"r6\":{\"step\":[{\"component\":[{\"_text\":{\"id\":\"direction-primitive\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้ขวดสีฟ้า\"}]}]}}]}]},\"callbackDefaults\":true,\"callbackLocales\":[\"th\"],\"expected\":{\"kind\":\"source-only-directions\",\"thai\":\"ใช้ขวดสีฟ้า\",\"textAbsent\":true,\"noInventedDoseOrSchedule\":true}},{\"id\":\"I04-scalar-directions-control\",\"finding\":\"I04\",\"r6\":{\"step\":[{\"component\":[{\"text\":\"Use the blue bottle\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้ขวดสีฟ้า\"}]}]}}]}]},\"callbackDefaults\":true,\"callbackLocales\":[\"th\"],\"expected\":{\"kind\":\"source-only-directions\",\"thai\":\"ใช้ขวดสีฟ้า\",\"english\":\"Use the blue bottle\",\"noInventedDoseOrSchedule\":true}},{\"id\":\"I04-regional-translation-only\",\"finding\":\"I04\",\"r6\":{\"step\":[{\"component\":[{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en-US\"},{\"url\":\"content\",\"valueString\":\"Use the blue vial\"}]},{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en-GB\"},{\"url\":\"content\",\"valueString\":\"Use the blue bottle\"}]}]}}]}]},\"formatOptions\":{\"locale\":\"en-GB\"},\"callbackDefaults\":true,\"callbackLocales\":[\"en-GB\"],\"expected\":{\"kind\":\"source-only-directions\",\"selected\":\"Use the blue bottle\",\"locale\":\"en-GB\",\"textAbsent\":true,\"noInventedDoseOrSchedule\":true}},{\"id\":\"I04-structured-component-control\",\"finding\":\"I04\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้ขวดสีฟ้า\"}]}]}}]}]},\"callbackDefaults\":true,\"callbackLocales\":[\"th\"],\"expected\":{\"kind\":\"structured-directions\",\"dose\":{\"value\":1,\"unit\":\"tab\"},\"daily\":true,\"mustNotReplaceStructuredDoseWithTextOnly\":true}},{\"id\":\"B11-translated-second-boundary\",\"finding\":\"B11\",\"r6\":{\"step\":[{\"start\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"catheter-removal\"},{\"system\":\"urn:clinic:procedure-events\",\"code\":\"catheter-removal\",\"_display\":{\"id\":\"event-display\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวน\"}]}]}}]}},\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}]}]},\"expected\":{\"kind\":\"boundary-selected-label\",\"boundary\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"catheter-removal\"},{\"system\":\"urn:clinic:procedure-events\",\"code\":\"catheter-removal\",\"_display\":{\"id\":\"event-display\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวน\"}]}]}}]}},\"thai\":\"การถอดสายสวน\",\"unresolvedDateUnchanged\":true,\"noInventedEventDate\":true}},{\"id\":\"B11-first-scalar-display-control\",\"finding\":\"B11\",\"r6\":{\"step\":[{\"start\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"catheter-removal\",\"display\":\"Catheter removal\"},{\"system\":\"urn:clinic:procedure-events\",\"code\":\"catheter-removal\",\"_display\":{\"id\":\"event-display\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวน\"}]}]}}]}},\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}]}]},\"expected\":{\"kind\":\"boundary-selected-label\",\"boundary\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"catheter-removal\",\"display\":\"Catheter removal\"},{\"system\":\"urn:clinic:procedure-events\",\"code\":\"catheter-removal\",\"_display\":{\"id\":\"event-display\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวน\"}]}]}}]}},\"thai\":null,\"unresolvedDateUnchanged\":true,\"noInventedEventDate\":true}},{\"id\":\"B11-whole-context-translation-control\",\"finding\":\"B11\",\"r6\":{\"step\":[{\"start\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"catheter-removal\"},{\"system\":\"urn:clinic:procedure-events\",\"code\":\"catheter-removal\",\"_display\":{\"id\":\"event-display\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวน\"}]}]}}],\"text\":\"Remove the urinary catheter\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวนปัสสาวะ\"}]}]}}},\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}]}]},\"expected\":{\"kind\":\"boundary-selected-label\",\"boundary\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"catheter-removal\"},{\"system\":\"urn:clinic:procedure-events\",\"code\":\"catheter-removal\",\"_display\":{\"id\":\"event-display\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวน\"}]}]}}],\"text\":\"Remove the urinary catheter\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวนปัสสาวะ\"}]}]}}},\"thai\":\"การถอดสายสวนปัสสาวะ\",\"unresolvedDateUnchanged\":true,\"noInventedEventDate\":true}}]");
const release626717Query: NonNullable<Parameters<typeof Release626717.nextDueDoses>[1]> = JSON.parse("{\"orderedAt\":\"2027-01-01T00:00:00Z\",\"from\":\"2027-01-01T00:00:00Z\",\"timeZone\":\"UTC\",\"limit\":6,\"eventClock\":{\"CM\":\"08:00\",\"CV\":\"18:00\",\"HS\":\"22:00\",\"MORN\":\"08:00\"},\"frequencyDefaults\":{\"byFrequency\":{\"freq:1/d\":[\"08:00\"],\"freq:2/d\":[\"08:00\",\"20:00\"]}}}");

describe("FULL626717 selected primitive wording and boundary labels", () => {
  for (const fixture of release626717Cases) it(fixture.id, () => {
    const savedFixture = structuredClone(fixture);
    for (const { input } of release626717Views(fixture)) {
      const before = structuredClone(input);
      const course = Release626717.importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      const locale = fixture.id === "I04-regional-translation-only" ? "en-GB" : "th";
      const options: Release626717.FormatOptions = { locale, realizationMode: "normalized" };
      const actual = {
        short: Release626717.formatSig(input, "short", options),
        long: Release626717.formatSig(input, "long", options)
      };
      if (fixture.finding === "I03") {
        const action = fixture.id === "I03-empty-translation-scalar-fallback-control"
          ? "Call the clinic before the next dose" : "โทรหาคลินิกก่อนรับประทานยาครั้งต่อไป";
        for (const text of [actual.short, actual.long]) {
          expect(text).toContain("หากเกินขีดจำกัด: " + action);
          expect(text.split(action)).toHaveLength(2);
          if (fixture.id === "I03-member-cap-translation-only" ||
              fixture.id === "I03-empty-translation-scalar-fallback-control")
            expect(text).toContain("สูงสุดต่อครั้ง: น้อยกว่า 4 เม็ด");
        }
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({
          frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"]
        });
        expect(Release626717.nextDueDoses(input, { ...release626717Query, limit: 2 })).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(Release626717.calculateTotalUnits({
          dosage: input, ...release626717Query, durationValue: 4, durationUnit: "d"
        }).totalUnits).toBe(4);
        expect(Release626717.hasUntranslatedText(input, "th"))
          .toBe(fixture.id === "I03-empty-translation-scalar-fallback-control");
        const owner = fixture.expected.owner ?? "member";
        const sourceSafety = owner === "course" ? fixture.r6!.safety
          : owner === "stage" ? fixture.r6!.step![0].safety
            : fixture.r6!.step![0].component![0].safety;
        const projected = Release626717.projectCanonicalCourse(course).fhirNext;
        // R6 lifts sole-step safety on the wire; reopening must restore its owner.
        const wireSafety = owner === "member" ? projected.step![0].component![0].safety : projected.safety;
        expect(wireSafety?._ifExceeded).toStrictEqual(sourceSafety?._ifExceeded);
        expect(Object.prototype.hasOwnProperty.call(wireSafety ?? {}, "ifExceeded"))
          .toBe(Object.prototype.hasOwnProperty.call(sourceSafety ?? {}, "ifExceeded"));
        expect(wireSafety?.ifExceeded).toBe(sourceSafety?.ifExceeded);
        const reopened = Release626717.importCanonicalCourse(projected);
        const reopenedStage = reopened.stages[0], reopenedMember = reopenedStage.administrations[0];
        expect(reopened.safety !== undefined).toBe(owner === "course");
        expect(reopenedStage.safety !== undefined).toBe(owner === "stage");
        expect(reopenedMember.safety !== undefined).toBe(owner === "member");
        const reopenedPolicy = owner === "course" ? reopened.safety
          : owner === "stage" ? reopenedStage.safety : reopenedMember.safety;
        expect(reopenedPolicy?.ifExceeded).toBe(sourceSafety?.ifExceeded);
        const retainedPolicy = owner === "course" ? reopened.provenance?.data.safety
          : owner === "stage" ? reopenedStage.provenance?.safety : reopenedMember.provenance?.data.safety;
        expect(retainedPolicy).toMatchObject({ _ifExceeded: sourceSafety!._ifExceeded });
        expect(Object.prototype.hasOwnProperty.call(retainedPolicy ?? {}, "ifExceeded"))
          .toBe(Object.prototype.hasOwnProperty.call(sourceSafety ?? {}, "ifExceeded"));
      } else if (fixture.finding === "I04") {
        if (fixture.id === "I04-structured-component-control") {
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(member.schedule?.recurrence).toMatchObject({
            frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"]
          });
          // The companion direction identifies the bottle independently of
          // the exact dose and clock. Neither authored owner replaces the other.
          expect(actual.short).toMatch(/^(?:ปัจจุบัน:\s*)?1 เม็ด วันละครั้ง 08:00(?=[\s;.]|$)/u);
          expect(actual.long).toContain("รับประทานครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00");
          expect(actual.short).toContain("ใช้ขวดสีฟ้า");
          expect(actual.long).toContain("ใช้ขวดสีฟ้า");
        } else {
          const selected = locale === "en-GB" ? "Use the blue bottle" : "ใช้ขวดสีฟ้า";
          expect(actual).toEqual({ short: selected, long: selected });
          expect(member.amounts ?? []).toEqual([]);
          expect(member.schedule).toBeUndefined();
          expect(Release626717.nextDueDoses(input, release626717Query)).toEqual([]);
          expect(Release626717.nextDueDosesDetailed(input, release626717Query)).toEqual([]);
        }
        const projected = Release626717.projectCanonicalCourse(course).fhirNext;
        const original = fixture.r6!.step![0].component![0];
        expect(projected.step![0].component![0]._text).toStrictEqual(original._text);
        expect(projected.step![0].component![0].text).toBe(original.text);
        expect(Object.prototype.hasOwnProperty.call(projected.step![0].component![0], "text"))
          .toBe(Object.prototype.hasOwnProperty.call(original, "text"));
      } else {
        // A plain display on the first Coding cannot mask the supplied Thai
        // event label. A whole concept translation still takes precedence.
        const expectedLabel = fixture.id === "B11-whole-context-translation-control"
          ? "การถอดสายสวนปัสสาวะ" : "การถอดสายสวน";
        expect(actual.short).toBe("ต้องตรวจสอบช่วงเวลา: ตั้งแต่" + expectedLabel +
          "เป็นต้นไป: 1 เม็ด วันละครั้ง 08:00");
        expect(actual.long).toBe("ต้องตรวจสอบช่วงเวลา: ตั้งแต่" + expectedLabel +
          "เป็นต้นไป: รับประทานครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00.");
        expect(Release626717.hasUntranslatedText(input, "th")).toBe(false);
        expect(Release626717.projectCanonicalCourse(course).fhirNext.step![0].start)
          .toStrictEqual(fixture.r6!.step![0].start);
        expect(() => Release626717.nextDueDoses(input, release626717Query))
          .toThrowError("Unsupported R6 step RelativeTime: requires a treatment-start offset");
        expect(() => Release626717.calculateTotalUnits({
          dosage: input, ...release626717Query, durationValue: 4, durationUnit: "d"
        })).toThrowError("Unsupported R6 step RelativeTime: requires a treatment-start offset");
      }
      if (fixture.callbackDefaults) for (const style of ["short", "long"] as const)
        for (const returned of ["", "Clinic-selected complete instruction."]) {
          let calls = 0;
          const callback: NonNullable<NonNullable<Release626717.FormatOptions["i18n"]>["formatLong"]> = context => {
            calls++;
            const clause = context.clause, savedClause = structuredClone(clause);
            expect(context.style).toBe(style);
            expect(context.defaultText).toBe(actual[style]);
            expect(context.formatDefault("short")).toBe(actual.short);
            expect(context.formatDefault("long")).toBe(actual.long);
            expect(context.formatDefault(style)).toBe(actual[style]);
            expect(context.clause).toBe(clause);
            expect(clause).toStrictEqual(savedClause);
            return returned;
          };
          const custom: Release626717.FormatOptions = {
            ...options, i18n: style === "short" ? { formatShort: callback } : { formatLong: callback }
          };
          const beforeCustom = { ...custom, i18n: { ...custom.i18n } };
          expect(Release626717.formatSig(input, style, custom)).toBe(returned);
          expect(calls).toBe(1);
          expect(custom).toStrictEqual(beforeCustom);
        }
      expect(input).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(savedFixture);
  });
});


// FULL6274849664: independent first operands; all original registrations above remain intact.
import * as Release627484 from "../src";
type Release627484Fixture = {
  id: string; finding: string; kind: string;
  r6?: Release627484.FhirR6DosageInstruction; r5?: Release627484.FhirDosage;
  condition?: Parameters<typeof Release627484.setDosageCondition>[1];
  options: Release627484.FormatOptions; callbackDefaults?: boolean;
  expected: { contains: string[]; absent?: string[]; once?: string[]; quantities?: number[];
    roleWording?: string[]; ordinaryQuery?: boolean; noAmounts?: boolean; audit?: boolean };
};
const release627484Clinical: Release627484Fixture[] = JSON.parse("[{\"id\":\"I02-companion-only-loading-role\",\"finding\":\"I02\",\"kind\":\"role\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":2,\"unit\":\"tab\"},\"type\":{\"id\":\"loading-role\",\"_text\":{\"id\":\"loading-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"}]}]},\"extension\":[{\"url\":\"urn:clinic:role-source\",\"valueString\":\"retain loading qualifier\"}]}}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\",\"2\"],\"absent\":[\"undefined\"],\"quantities\":[2],\"roleWording\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"],\"ordinaryQuery\":true},\"callbackDefaults\":true},{\"id\":\"I02-ordered-role-control\",\"finding\":\"I02\",\"kind\":\"role\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":2,\"unit\":\"tab\"},\"type\":{\"id\":\"loading-role\",\"_text\":{\"id\":\"loading-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"}]}]},\"extension\":[{\"url\":\"urn:clinic:role-source\",\"valueString\":\"retain loading qualifier\"}],\"coding\":[{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"ordered\",\"display\":\"Ordered\"}]}}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\",\"2\"],\"quantities\":[2],\"roleWording\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"],\"ordinaryQuery\":true}},{\"id\":\"I02-calculated-role-control\",\"finding\":\"I02\",\"kind\":\"role\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":2,\"unit\":\"tab\"},\"type\":{\"id\":\"loading-role\",\"_text\":{\"id\":\"loading-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"}]}]},\"extension\":[{\"url\":\"urn:clinic:role-source\",\"valueString\":\"retain loading qualifier\"}],\"coding\":[{\"system\":\"http://terminology.hl7.org/CodeSystem/dose-rate-type\",\"code\":\"calculated\",\"display\":\"Calculated\"}]}}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\",\"2\"],\"quantities\":[2],\"roleWording\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"]}},{\"id\":\"I02-multiple-labelled-amounts-control\",\"finding\":\"I02\",\"kind\":\"role\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"type\":{\"id\":\"loading-role\",\"_text\":{\"id\":\"loading-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\"}]}]},\"extension\":[{\"url\":\"urn:clinic:role-source\",\"valueString\":\"retain loading qualifier\"}]},\"doseQuantity\":{\"value\":2,\"unit\":\"tab\"}},{\"type\":{\"text\":\"Maintenance amount\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ขนาดยาต่อเนื่อง\"}]}]}},\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\",\"ขนาดยาต่อเนื่อง\",\"2\",\"1\"],\"quantities\":[2,1],\"roleWording\":[\"ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\",\"ขนาดยาต่อเนื่อง\"]}},{\"id\":\"I02-no-applicable-role-translation-control\",\"finding\":\"I02\",\"kind\":\"role\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":2,\"unit\":\"tab\"},\"type\":{\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"ja\"},{\"url\":\"content\",\"valueString\":\"初回量のみ\"}]}]}}}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"2\"],\"absent\":[\"初回量のみ\"],\"quantities\":[2],\"ordinaryQuery\":true}},{\"id\":\"O01-header-companion-safety\",\"finding\":\"O01\",\"kind\":\"safety\",\"r6\":{\"renderedInstruction\":\"Use the blue bottle\",\"_renderedInstruction\":{\"id\":\"header-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้ขวดสีฟ้า\"}]}]},\"safety\":{\"id\":\"course-safety\",\"_ifExceeded\":{\"id\":\"safety-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"หากเกินขนาดให้ติดต่อคลินิก\"}]}]},\"extension\":[{\"url\":\"urn:clinic:safety-owner\",\"valueString\":\"keep\"}]}},\"options\":{\"locale\":\"th\",\"realizationMode\":\"roundtrip\"},\"expected\":{\"contains\":[\"ใช้ขวดสีฟ้า\",\"หากเกินขนาดให้ติดต่อคลินิก\"],\"once\":[\"หากเกินขนาดให้ติดต่อคลินิก\"],\"noAmounts\":true}},{\"id\":\"O01-regional-safety-override\",\"finding\":\"O01\",\"kind\":\"safety\",\"r6\":{\"renderedInstruction\":\"Use the blue bottle\",\"_renderedInstruction\":{\"id\":\"header-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้ขวดสีฟ้า\"}]}]},\"safety\":{\"_ifExceeded\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"en-GB\"},{\"url\":\"content\",\"valueString\":\"Contact the clinic if the limit is exceeded.\"}]}]}}},\"options\":{\"locale\":\"en-US\",\"i18n\":{\"locale\":\"en-GB\"},\"realizationMode\":\"roundtrip\"},\"expected\":{\"contains\":[\"Use the blue bottle\",\"Contact the clinic if the limit is exceeded\"],\"once\":[\"Contact the clinic if the limit is exceeded\"],\"noAmounts\":true}},{\"id\":\"O01-unmatched-safety-translation-control\",\"finding\":\"O01\",\"kind\":\"safety\",\"r6\":{\"renderedInstruction\":\"Use the blue bottle\",\"_renderedInstruction\":{\"id\":\"header-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้ขวดสีฟ้า\"}]}]},\"safety\":{\"_ifExceeded\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"ja\"},{\"url\":\"content\",\"valueString\":\"上限を超えたら連絡\"}]}]}}},\"options\":{\"locale\":\"th\",\"realizationMode\":\"roundtrip\"},\"expected\":{\"contains\":[\"ใช้ขวดสีฟ้า\"],\"absent\":[\"上限を超えたら連絡\"],\"noAmounts\":true}},{\"id\":\"O01-empty-safety-companion-control\",\"finding\":\"O01\",\"kind\":\"safety\",\"r6\":{\"renderedInstruction\":\"Use the blue bottle\",\"_renderedInstruction\":{\"id\":\"header-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ใช้ขวดสีฟ้า\"}]}]},\"safety\":{\"_ifExceeded\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"\"}]}]}}},\"options\":{\"locale\":\"th\",\"realizationMode\":\"roundtrip\"},\"expected\":{\"contains\":[\"ใช้ขวดสีฟ้า\"],\"noAmounts\":true}},{\"id\":\"B07-later-translation-source-order\",\"finding\":\"B07\",\"kind\":\"boundary\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"start\":{\"id\":\"event-start\",\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"catheter-removal-a\",\"display\":\"Catheter removal\"},{\"system\":\"urn:mapped:events\",\"code\":\"catheter-removal-b\",\"display\":\"Catheter removal\",\"_display\":{\"id\":\"event-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวน\"}]}]},\"version\":\"clinic-2027\",\"extension\":[{\"url\":\"urn:clinic:event-note\",\"valueString\":\"retain\"}]}]},\"offsetDuration\":{\"value\":2,\"unit\":\"h\",\"system\":\"http://unitsofmeasure.org\",\"code\":\"h\"}}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"การถอดสายสวน\",\"2\"],\"absent\":[\"Catheter removal\"],\"audit\":false}},{\"id\":\"B07-later-translation-reversed\",\"finding\":\"B07\",\"kind\":\"boundary\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"start\":{\"id\":\"event-start\",\"contextCode\":{\"coding\":[{\"system\":\"urn:mapped:events\",\"code\":\"catheter-removal-b\",\"display\":\"Catheter removal\",\"_display\":{\"id\":\"event-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวน\"}]}]},\"version\":\"clinic-2027\",\"extension\":[{\"url\":\"urn:clinic:event-note\",\"valueString\":\"retain\"}]},{\"system\":\"urn:clinic:events\",\"code\":\"catheter-removal-a\",\"display\":\"Catheter removal\"}]},\"offsetDuration\":{\"value\":2,\"unit\":\"h\",\"system\":\"http://unitsofmeasure.org\",\"code\":\"h\"}}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"การถอดสายสวน\",\"2\"],\"absent\":[\"Catheter removal\"],\"audit\":false}},{\"id\":\"B07-whole-context-translation-control\",\"finding\":\"B07\",\"kind\":\"boundary\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"start\":{\"contextCode\":{\"text\":\"Catheter removal after clinic clearance\",\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวนหลังคลินิกอนุญาต\"}]}]},\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"catheter-removal-a\",\"display\":\"Catheter removal\"},{\"system\":\"urn:mapped:events\",\"code\":\"catheter-removal-b\",\"display\":\"Catheter removal\",\"_display\":{\"id\":\"event-translation\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"การถอดสายสวน\"}]}]},\"version\":\"clinic-2027\",\"extension\":[{\"url\":\"urn:clinic:event-note\",\"valueString\":\"retain\"}]}]}}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"การถอดสายสวนหลังคลินิกอนุญาต\"],\"once\":[\"การถอดสายสวน\"],\"absent\":[\"Catheter removal\"],\"audit\":false}},{\"id\":\"B07-no-applicable-translation-control\",\"finding\":\"B07\",\"kind\":\"boundary\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]}],\"start\":{\"contextCode\":{\"coding\":[{\"system\":\"urn:clinic:events\",\"code\":\"first\",\"display\":\"Catheter removal\"},{\"system\":\"urn:mapped:events\",\"code\":\"second\",\"display\":\"Line removal\",\"_display\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"es\"},{\"url\":\"content\",\"valueString\":\"Retirada de la vía\"}]}]}}]}}}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"Catheter removal\"],\"absent\":[\"Retirada de la vía\"],\"audit\":true}},{\"id\":\"B08-terminal-period\",\"finding\":\"B08\",\"kind\":\"temporal-label\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"selected-time\",\"text\":\"If you miss a dose, resume at the usual time the next day.\",\"coding\":[{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"usual-regimen-time\",\"display\":\"If you miss a dose, resume at the usual time the next day\",\"_display\":{\"id\":\"time-display\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป\"}]}]},\"version\":\"clinic-2027\"}],\"extension\":[{\"url\":\"urn:clinic:time-note\",\"valueString\":\"retain complete time label\"}]}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป\"],\"once\":[\"หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป\"],\"absent\":[\"If you miss a dose, resume at the usual time the next day\"],\"ordinaryQuery\":true}},{\"id\":\"B08-different-qualifier\",\"finding\":\"B08\",\"kind\":\"temporal-label\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"selected-time\",\"text\":\"If you miss a dose, resume at the usual time the next day only on non-dialysis days.\",\"coding\":[{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"usual-regimen-time\",\"display\":\"If you miss a dose, resume at the usual time the next day\",\"_display\":{\"id\":\"time-display\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป\"}]}]},\"version\":\"clinic-2027\"}],\"extension\":[{\"url\":\"urn:clinic:time-note\",\"valueString\":\"retain complete time label\"}]}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"If you miss a dose, resume at the usual time the next day only on non-dialysis days\"],\"once\":[\"If you miss a dose, resume at the usual time the next day only on non-dialysis days\"],\"absent\":[\"หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป\"],\"ordinaryQuery\":true}},{\"id\":\"B08-whole-translation\",\"finding\":\"B08\",\"kind\":\"temporal-label\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"selected-time\",\"text\":\"If you miss a dose, resume at the usual time the next day.\",\"coding\":[{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"usual-regimen-time\",\"display\":\"If you miss a dose, resume at the usual time the next day\",\"_display\":{\"id\":\"time-display\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป\"}]}]},\"version\":\"clinic-2027\"}],\"extension\":[{\"url\":\"urn:clinic:time-note\",\"valueString\":\"retain complete time label\"}],\"_text\":{\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"หากลืมยาให้ทำตามเวลาที่คลินิกระบุในวันถัดไป\"}]}]}}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"หากลืมยาให้ทำตามเวลาที่คลินิกระบุในวันถัดไป\"],\"once\":[\"หากลืมยาให้ทำตามเวลาที่คลินิกระบุในวันถัดไป\"],\"absent\":[\"If you miss a dose, resume at the usual time the next day\"],\"ordinaryQuery\":true}},{\"id\":\"B09-no-advice\",\"finding\":\"B09\",\"kind\":\"condition-locale\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"condition\":{\"kind\":\"state\",\"name\":\"dizziness\",\"text\":\"dizziness\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"wording\":{\"role\":\"condition\",\"text\":\"dizziness\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"i18n\":{\"en\":\"dizziness\",\"en-GB\":\"clinic-selected light-headedness\",\"en-US\":\"clinic-selected dizziness\"}}},\"options\":{\"locale\":\"en-GB\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"clinic-selected light-headedness\"],\"absent\":[\"clinic-selected dizziness\"],\"ordinaryQuery\":true},\"callbackDefaults\":true},{\"id\":\"B09-independent-advice\",\"finding\":\"B09\",\"kind\":\"condition-locale\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"text\":\"Use the blue bottle\"}]},\"condition\":{\"kind\":\"state\",\"name\":\"dizziness\",\"text\":\"dizziness\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"wording\":{\"role\":\"condition\",\"text\":\"dizziness\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"i18n\":{\"en\":\"dizziness\",\"en-GB\":\"clinic-selected light-headedness\",\"en-US\":\"clinic-selected dizziness\"}}},\"options\":{\"locale\":\"en-GB\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"clinic-selected light-headedness\"],\"absent\":[\"clinic-selected dizziness\"],\"ordinaryQuery\":true}},{\"id\":\"B09-regional-override\",\"finding\":\"B09\",\"kind\":\"condition-locale\",\"r5\":{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}]},\"condition\":{\"kind\":\"state\",\"name\":\"dizziness\",\"text\":\"dizziness\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"wording\":{\"role\":\"condition\",\"text\":\"dizziness\",\"normalized\":\"Dizziness\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"404640003\"},\"i18n\":{\"en\":\"dizziness\",\"en-GB\":\"clinic-selected light-headedness\",\"en-US\":\"clinic-selected dizziness\"}}},\"options\":{\"locale\":\"en-US\",\"i18n\":{\"locale\":\"en-GB\"},\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"clinic-selected light-headedness\"],\"absent\":[\"clinic-selected dizziness\"],\"ordinaryQuery\":true}},{\"id\":\"B08-decimal-boundary-control\",\"finding\":\"B08\",\"kind\":\"temporal-label\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"clinic-decimal-time\",\"text\":\"Resume in 1.5 hours at the usual time.\",\"coding\":[{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"usual-regimen-time\",\"display\":\"Resume in 15 hours at the usual time\",\"_display\":{\"id\":\"time-display\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ข้อความของรหัสที่ไม่ตรงกับประโยค\"}]}]},\"version\":\"clinic-2027\"}],\"extension\":[{\"url\":\"urn:clinic:time-note\",\"valueString\":\"retain complete time label\"}]}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"Resume in 1.5 hours at the usual time\"],\"once\":[\"Resume in 1.5 hours at the usual time\"],\"absent\":[\"ข้อความของรหัสที่ไม่ตรงกับประโยค\"],\"ordinaryQuery\":true}},{\"id\":\"B08-internal-punctuation-control\",\"finding\":\"B08\",\"kind\":\"temporal-label\",\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"additionalInstruction\":[{\"id\":\"clinic-punctuated-time\",\"text\":\"If dizzy, stop at the usual time.\",\"coding\":[{\"system\":\"urn:ezmedicationinput:CodeSystem:medication-instruction-concept\",\"code\":\"usual-regimen-time\",\"display\":\"If dizzy stop at the usual time\",\"_display\":{\"id\":\"time-display\",\"extension\":[{\"url\":\"http://hl7.org/fhir/StructureDefinition/translation\",\"extension\":[{\"url\":\"lang\",\"valueCode\":\"th\"},{\"url\":\"content\",\"valueString\":\"ข้อความของรหัสที่ไม่ตรงกับประโยค\"}]}]},\"version\":\"clinic-2027\"}],\"extension\":[{\"url\":\"urn:clinic:time-note\",\"valueString\":\"retain complete time label\"}]}]}]}]},\"options\":{\"locale\":\"th\",\"realizationMode\":\"normalized\"},\"expected\":{\"contains\":[\"If dizzy, stop at the usual time\"],\"once\":[\"If dizzy, stop at the usual time\"],\"absent\":[\"ข้อความของรหัสที่ไม่ตรงกับประโยค\"],\"ordinaryQuery\":true}}]");
const release627484Query = {"orderedAt":"2027-01-01T00:00:00Z","from":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":2} as const;
function release627484Views(fixture: Release627484Fixture) {
  if (fixture.r6) {
    const source = structuredClone(fixture.r6);
    const original = structuredClone(source);
    const values = [
      { form: "native", input: Release627484.importCanonicalCourse(source) },
      { form: "R5", input: structuredClone(Release627484.toFhirR5Dosages(source)) },
      { form: "R6", input: structuredClone(source) }
    ];
    expect(source).toStrictEqual(original);
    return values;
  }
  const row = structuredClone(fixture.r5!);
  if (fixture.condition) Release627484.setDosageCondition(row, structuredClone(fixture.condition));
  const original = structuredClone(row);
  const course = Release627484.importCanonicalCourse([row]);
  const projected = Release627484.projectCanonicalCourse(course);
  expect(row).toStrictEqual(original);
  return [
    { form: "native", input: course },
    { form: "R5", input: structuredClone(projected.fhir) },
    { form: "R6", input: structuredClone(projected.fhirNext) }
  ];
}
describe("FULL6274849664 Release selected role safety boundary and locale", () => {
  for (const fixture of release627484Clinical) it(fixture.id, () => {
    const originalFixture = structuredClone(fixture);
    for (const { input } of release627484Views(fixture)) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const course = Release627484.importCanonicalCourse(input);
      const savedCourse = structuredClone(course);
      const texts = {
        short: Release627484.formatSig(input, "short", options),
        long: Release627484.formatSig(input, "long", options)
      };
      // The compact dose/clock preview does not render additional instructions.
      if (fixture.kind === "temporal-label") {
        expect(texts.short).toMatch(/(?:^|\s)1\s*เม็ด(?=\s|$)/u);
        expect(texts.short).toContain("08:00");
      }
      for (const text of fixture.kind === "temporal-label" ? [texts.long] : [texts.short, texts.long]) {
        if (fixture.id === "B08-whole-translation")
          expect(text).not.toContain("หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป");
        for (const part of fixture.expected.contains) expect(text).toContain(part);
        for (const part of fixture.expected.absent ?? []) expect(text).not.toContain(part);
        for (const part of fixture.expected.once ?? []) expect(text.split(part).length - 1).toBe(1);
        if (fixture.id === "B07-later-translation-source-order" || fixture.id === "B07-later-translation-reversed") {
          expect(text).toMatch(/(?:หลังการถอดสายสวน\s*(?<![\d.,−-])2\s*ชั่วโมง|(?<![\d.,−-])2\s*ชั่วโมง\s*หลังการถอดสายสวน)/u);
          expect(text).not.toMatch(/[-−]\s*2\s*ชั่วโมง/u);
          expect(text).toMatch(/(?<![\d.,-])1\s*เม็ด\s+วันละครั้ง\s+(?:เวลา\s+)?08:00(?!\d)/u);
          expect(text.match(/เม็ด/gu)).toHaveLength(1);
          expect(text.match(/\b\d{1,2}:\d{2}\b/gu)).toEqual(["08:00"]);
        }
        if (fixture.kind === "role" && fixture.expected.quantities?.length === 1) {
          // A primary dose owns its adjacent qualifier. A labelled dose carries the role in its label.
          expect(text.match(/เม็ด/gu)).toHaveLength(1);
          if (fixture.id === "I02-no-applicable-role-translation-control") {
            expect(text).toMatch(/^(?:รับประทานครั้งละ\s*)?2\s*เม็ด\s+วันละครั้ง\s+(?:เวลา\s+)?08:00\.?$/u);
          } else expect(text).toMatch(fixture.id === "I02-calculated-role-control"
            ? /(?:^|;\s*)ขนาดยา\s*\(ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\):\s*(?:ครั้งละ\s*)?2\s*เม็ด\.?$/u
            : /^(?:รับประทานครั้งละ\s*)?2\s*เม็ด\s+วันละครั้ง\s+(?:เวลา\s+)?08:00;\s*ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\.?$/u);
        }
        if (fixture.id === "I02-multiple-labelled-amounts-control") {
          const doses = text.split(";").filter(part => part.includes("เม็ด")).map(part => part.trim());
          expect(doses).toHaveLength(2);
          expect(doses).toEqual(expect.arrayContaining([
            expect.stringMatching(/^ขนาดยา\s*\(ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น\):\s*(?:ครั้งละ\s*)?2\s*เม็ด$/u),
            expect.stringMatching(/^ขนาดยา\s*\(ขนาดยาต่อเนื่อง\):\s*(?:ครั้งละ\s*)?1\s*เม็ด$/u)
          ]));
        }
      }
      const projected = Release627484.projectCanonicalCourse(course);
      if (fixture.kind === "role") {
        const amounts = course.stages[0].administrations[0].amounts!;
        expect(amounts.map(amount => amount.quantity?.value)).toStrictEqual(fixture.expected.quantities);
        expect(amounts.map(amount => amount.role)).toStrictEqual(
          fixture.r6!.step![0].component[0].doseAndRate!.map(amount => amount.type));
        expect(projected.fhirNext.step![0].component[0].doseAndRate!.map(amount => amount.type))
          .toStrictEqual(fixture.r6!.step![0].component[0].doseAndRate!.map(amount => amount.type));
      } else if (fixture.kind === "safety") {
        expect(projected.fhirNext.safety).toStrictEqual(fixture.r6!.safety);
        expect(Object.prototype.hasOwnProperty.call(projected.fhirNext.safety!, "ifExceeded"))
          .toBe(Object.prototype.hasOwnProperty.call(fixture.r6!.safety!, "ifExceeded"));
        expect(projected.fhirNext.safety!._ifExceeded).toStrictEqual(fixture.r6!.safety!._ifExceeded);
        for (const stage of course.stages) for (const member of stage.administrations)
          expect(member.amounts?.length ?? 0).toBe(0);
      } else if (fixture.kind === "boundary") {
        expect(projected.fhirNext.step![0].start).toStrictEqual(fixture.r6!.step![0].start);
        expect(() => Release627484.nextDueDoses(input, release627484Query)).toThrow();
      } else if (fixture.kind === "temporal-label") {
        expect(projected.fhirNext.step![0].component[0].additionalInstruction)
          .toStrictEqual(fixture.r6!.step![0].component[0].additionalInstruction);
        if (fixture.id === "B08-different-qualifier")
          expect(Release627484.hasUntranslatedText(input, "th")).toBe(true);
        if (fixture.id === "B08-whole-translation")
          expect(Release627484.hasUntranslatedText(input, "th")).toBe(false);
      } else if (fixture.kind === "condition-locale") {
        if (fixture.id === "B09-independent-advice") {
          expect(texts.long).toContain("clinic-selected light-headedness");
          expect(texts.long).toMatch(/use the blue bottle/iu);
        }
        expect(Release627484.getDosageCondition(projected.fhir[0])).toMatchObject(fixture.condition!);
        expect(Release627484.nextDueDoses(input, {
          ...release627484Query, evaluateCondition: () => false
        })).toStrictEqual([]);
      }
      if (fixture.expected.audit !== undefined)
        expect(Release627484.hasUntranslatedText(input, options.i18n?.locale ?? options.locale ?? "en"))
          .toBe(fixture.expected.audit);
      if (fixture.expected.ordinaryQuery) {
        expect(Release627484.nextDueDoses(input, release627484Query)).toStrictEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(Release627484.nextDueDosesDetailed(input, release627484Query).map(value => value.time))
          .toStrictEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
        const amount = fixture.expected.quantities?.[0] ?? 1;
        expect(Release627484.calculateTotalUnits({
          dosage: input, ...release627484Query, durationValue: 2, durationUnit: "d"
        }).totalUnits).toBe(2 * amount);
      }
      if (fixture.callbackDefaults) for (const style of ["short", "long"] as const)
        for (const returned of ["", "Clinic-selected complete instruction."]) {
          let calls = 0;
          const callback: NonNullable<NonNullable<Release627484.FormatOptions["i18n"]>["formatLong"]> =
            function(this: unknown, context) {
              calls++;
              expect(arguments.length).toBe(1);
              expect(this).toEqual(expect.objectContaining({
                [style === "short" ? "formatShort" : "formatLong"]: callback
              }));
              expect(context.style).toBe(style);
              expect(context.realizationMode).toBe(options.realizationMode);
              expect(context.defaultText).toBe(texts[style]);
              const clause = context.clause, beforeClause = structuredClone(clause);
              for (const target of ["short", "long", "short", "long"] as const)
                expect(context.formatDefault(target)).toBe(texts[target]);
              expect(context.clause).toBe(clause);
              expect(clause).toStrictEqual(beforeClause);
              return returned;
            };
          const custom: Release627484.FormatOptions = {
            ...options, i18n: { ...options.i18n, ...(style === "short" ? { formatShort: callback } : { formatLong: callback }) }
          };
          const savedOptions = { ...custom, i18n: { ...custom.i18n } };
          expect(Release627484.formatSig(input, style, custom)).toBe(returned);
          expect(calls).toBe(1);
          expect(custom).toStrictEqual(savedOptions);
        }
      expect(options).toStrictEqual(fixture.options);
      expect(course).toStrictEqual(savedCourse);
      expect(input).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(originalFixture);
  });
});

describe("standalone coded advice on plain dosage inputs", () => {
  const advice = { text: "May cause drowsiness", coding: [
    { system: SNOMED, code: "418639000", display: "Warning. May cause drowsiness" }
  ] };
  const component = { text: "May cause drowsiness.", additionalInstruction: [advice] };
  const r6 = { renderedInstruction: advice.text, step: [{ component: [component] }] };

  it("renders the single registered instruction once in the requested language", () => {
    for (const wire of [[component], r6]) {
      const before = JSON.stringify(wire);
      for (const value of [wire, importCanonicalCourse(wire)]) {
        for (const realizationMode of ["normalized", "roundtrip"] as const) {
          expect(formatSig(value, "long", { locale: "en", realizationMode })).toBe("May cause drowsiness.");
          expect(formatSig(value, "long", { locale: "th", realizationMode })).toBe("อาจทำให้ง่วงซึม.");
        }
        expect(hasUntranslatedText(value, "th")).toBe(false);
      }
      expect(JSON.stringify(wire)).toBe(before);
    }
  });

  it("keeps an independent member, an unrelated header and both repeated instructions", () => {
    const independent = { ...component, text: "Take one tablet after lunch." };
    expect(formatSig([independent], "long", { locale: "en" })).toBe("Take one tablet after lunch; May cause drowsiness.");
    const header = { ...r6, renderedInstruction: "Only use when instructed." };
    const preview = formatSig(header, "long", { locale: "en" });
    expect(preview).toContain("Only use when instructed.");
    expect(preview.match(/May cause drowsiness/gu)).toHaveLength(1);
    const repeated = [{ additionalInstruction: [advice, { ...advice }] }];
    expect(formatSig(repeated, "long", { locale: "en" }).match(/May cause drowsiness/gu)).toHaveLength(2);
  });

  it("retains the separate source when a provider owns the wording", () => {
    const provider = { formatShort: () => "See label", formatLong: () => "Clinic recommendation." };
    for (const style of ["short", "long"] as const) {
      const text = formatSig(r6, style, { locale: "en", i18n: provider });
      expect(text).toContain(style === "short" ? "See label" : "Clinic recommendation.");
      expect(text).toContain("May cause drowsiness");
    }
  });

  it("keeps a supplied header translation even when it uses the stock source spelling", () => {
    const given = { ...r6, _renderedInstruction: withPrimitiveTranslation(undefined, "th", advice.text) };
    for (const input of [given, importCanonicalCourse(given)]) {
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain(advice.text);
      expect(text).toContain("อาจทำให้ง่วงซึม");
    }
  });
});

describe("FULL6302684421 selected wording", () => {
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const th = { locale: "th", realizationMode: "normalized" } as const;

  it("B07 selects the requested regional Thai method before the base translation", () => {
    const base = "กลืนโดยไม่เคี้ยว", regional = "กลืนทั้งเม็ดโดยไม่เคี้ยว";
    const _display = withPrimitiveTranslation(withPrimitiveTranslation(undefined, "th", base), "th-TH", regional);
    const method = { coding: [{ system: "urn:clinic:methods", code: "swallow", _display }] };
    const component = [{ ...tablet(), timing: { repeat: daily }, method }];
    for (const input of wireViews({ step: [{ component }] })) {
      expect(formatSig(input, "long", { ...th, locale: "th-TH" })).toContain(regional);
      expect(formatSig(input, "long", th)).toContain(base);
    }
  });

  it("B08 retains a Thai-only IV technique beside a stock route and respects the whole concept", () => {
    const technique = "ผ่านสายให้น้ำเกลือเดิม", whole = "ให้ยาทางสายเฉพาะ";
    const text = "Intravenous route";
    const coding = [{ system: SNOMED, code: "47625008", display: text,
      _display: withPrimitiveTranslation(undefined, "th", technique) }];
    for (const [route, selected] of [
      [{ text, coding }, technique],
      [{ text, coding, _text: withPrimitiveTranslation(undefined, "th", whole) }, whole],
      [{ text: "through the central line only", coding }, "through the central line only"]
    ] as const) {
      const component = [{ doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" } }], route, timing: { repeat: daily } }];
      for (const input of wireViews({ step: [{ component }] })) {
        const saved = structuredClone(input);
        const rendered = formatSig(input, "long", th);
        expect(rendered).toContain(selected);
        if (selected !== technique) expect(rendered).not.toContain(technique);
        expect(hasUntranslatedText(input, "th")).toBe(selected === "through the central line only");
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("B10 audits the visible offset reference even with a translated whole boundary", () => {
    const appointment = "First dressing change", thai = "การเปลี่ยนแผลครั้งแรก";
    const whole = "เริ่มหลังรับการดูแล";
    for (const translated of [false, true]) {
      const contextReference = { reference: "Appointment/first-dressing", display: appointment,
        ...(translated ? { _display: withPrimitiveTranslation(undefined, "th", thai) } : {}) };
      const start = { contextCode: { coding: [{ system: "urn:clinic:events", code: "dressing" }] },
        contextReference, offsetDuration: { value: 1, unit: "d", code: "d" }, text: "Start after care",
        _text: withPrimitiveTranslation(undefined, "th", whole) };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ start, component: [{ ...tablet(), timing: { repeat: daily } }] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const preview = formatSig(input, "long", th);
        expect(preview).toContain(whole);
        expect(preview).toContain(translated ? thai : appointment);
        expect(hasUntranslatedText(input, "th")).toBe(!translated);
      }
    }
  });
});
