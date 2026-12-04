import { describe, expect, it } from "vitest";
import { parseSig, parseInstructionActions, formatSig, toDosageDetails, suggestSig,
  getSuggestLocaleAdapter, registerSuggestLocaleAdapter, registerSigLocalization,
  RouteCode, AdviceArgumentRole, AdviceRelation, importCanonicalCourse, projectCanonicalCourse, type FhirDosage } from "../src/index";
import { primaryActionCoveredByCanonicalClause } from "../src/instruction-graph-ownership";
import { buildInstructionGraph, realizeInstructionGraph, realizeInstructionAction } from "../src/instruction-graph";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { lexInput } from "../src/lexer/lex";
import { ENGLISH_COURSE } from "../src/locales/course/en";
import { buildBodySiteSpatialRelationExtension } from "../src/body-site-spatial";
import { buildTranslationPrimitiveElement } from "../src/fhir-translations";

describe("review934 locale and procedural meaning", () => {
  it("keeps a compact following dose separate from a clock and preserves ordinary fractions", () => {
    const source = "Take 1 tab at 8.00/2tabs at 20.00";
    const parsed = parseSig(source);
    expect(parsed.fhir.map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 2]);
    expect(parsed.fhir.map(row => row.timing?.repeat?.timeOfDay)).toEqual([["08:00:00"], ["20:00:00"]]);
    for (const token of lexInput(source)) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    expect(parseSig("Take 1/2tab daily").fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(0.5);
    expect(parseSig("Take 1 tab at 8.00/20.00").fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:00:00", "20:00:00"]);
  });
  it.each(["hr", "hrs", "hour"])("keeps a Thai fraction with its following duration unit %s", unit => {
    const parsed = parseSig(`กิน 1 เม็ด ครึ่ง ${unit} ก่อนอาหาร`);
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
    expect(parsed.meta.canonical.clauses[0].schedule?.offset).toBe(30);
    expect(parseSig("กิน 1 เม็ดครึ่ง ก่อนอาหาร").fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1.5);
  });
  it("closes a state-led PRN indication before an independent cap and action", () => {
    for (const reason of ["pain", "the patient has pain"]) {
      const parsed = parseSig(`Take 1 tablet if ${reason} and no more than 3 doses per day and wash the bottle`);
      const clause = parsed.meta.canonical.clauses[0];
      expect(clause.prn?.enabled).toBe(true);
      expect(clause.schedule?.occurrenceCap).toMatchObject({ max: 3, period: 1, periodUnit: "d" });
      expect(clause.instructionGraph?.actions.some(frame => frame.predicate.lemma === "wash")).toBe(true);
      expect(formatSig(parsed.fhirNext, "long", { locale: "en" })).not.toContain("If the patient has pain and no more");
    }
  });
  it("preserves approximate procedural duration and leaves exact duration exact", () => {
    for (const lead of ["about", "approximately", "around"]) {
      const frame = parseInstructionActions(`Wait for ${lead} 10 minutes`)[0];
      expect(frame.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
        .toEqual({ value: 10, unit: "min", comparator: "~" });
    }
    expect(parseInstructionActions("Wait for 10 minutes")[0].args[0].quantity).toEqual({ value: 10, unit: "min" });
  });
  it("retains repeated duration endpoints without rewriting independently authored units", () => {
    expect(parseInstructionActions("Wait 30 seconds to 60 seconds")[0].args[0].quantity)
      .toEqual({ range: { low: 30, high: 60 }, unit: "s" });
    const mixed = parseInstructionActions("Wait 30 seconds to 1 minute")[0];
    expect(mixed.args).toHaveLength(1);
    expect(mixed.args[0]).toMatchObject({ role: AdviceArgumentRole.Duration, text: "30 seconds to 1 minute" });
    expect(mixed.args[0].quantity).toBeUndefined();
    expect(realizeInstructionAction(mixed, "en")).toContain("30 seconds to 1 minute");
    expect(parseInstructionActions("Wait 30 seconds")[0].args[0].quantity).toEqual({ value: 30, unit: "s" });
  });
  it("uses the Thai provider fallback only after a declining legacy completion", () => {
    const stock = getSuggestLocaleAdapter("th");
    try {
      for (const result of [undefined, []]) {
        let calls = 0;
        const hook = () => { calls++; return result; };
        registerSuggestLocaleAdapter({ ...stock, directPrnCompletion: hook });
        expect(getSuggestLocaleAdapter("th").directPrnCompletion).toBe(hook);
        expect(suggestSig("รับประทาน 1 เม็ด prn hea", { prnReasons: ["headache"] }))
          .toContain("รับประทาน 1 เม็ด prn headache");
        expect(calls).toBe(1);
      }
      registerSuggestLocaleAdapter({ ...stock, directPrnCompletion: () => ["custom PRN"] });
      expect(suggestSig("รับประทาน 1 เม็ด prn hea", { prnReasons: ["headache"] })).toEqual(["custom PRN"]);
    } finally { registerSuggestLocaleAdapter(stock); }
  });
  it("uses registered weekday wording while preserving a directional relation", () => {
    registerSigLocalization({ locale: "weekday-review934", course: { ...ENGLISH_COURSE, weekdayName: day => "DAY-" + day } });
    const template = parseInstructionActions("Take 1 tablet before breakfast")[0];
    const frame = { ...template, args: [{ role: AdviceArgumentRole.Time, text: "Monday", normalized: "monday", relation: AdviceRelation.Before }] };
    expect(realizeInstructionAction(frame, "weekday-review934")).toContain("before DAY-mon");
    expect(realizeInstructionAction(frame, "en")).toContain("before Monday");
    expect(realizeInstructionAction(frame, "th")).toContain("จันทร์");
    const translated = { ...frame, args: [{ ...frame.args[0], i18n: { "weekday-review934": "AUTHORED-DAY" } }] };
    expect(realizeInstructionAction(translated, "weekday-review934")).toContain("AUTHORED-DAY");
  });
  it.each([
    [RouteCode["Intravenous route"], "เข้าหลอดเลือดดำ"],
    [RouteCode["Intramuscular route"], "เข้ากล้ามเนื้อ"],
    [RouteCode["Subcutaneous route"], "เข้าใต้ผิวหนัง"]
  ])("retains injection route %s beside an anatomical region", (route, phrase) => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 2, unit: "mL" } }],
      route: { coding: [{ system: "http://snomed.info/sct", code: route }] }, site: { text: "left forearm" } };
    for (const value of [row, toDosageDetails([row])]) {
      const before = structuredClone(value);
      const preview = formatSig(value, "long", { locale: "th" });
      expect(preview).toContain(phrase);
      expect(preview).toContain("ปลายแขนซ้าย");
      expect(value).toEqual(before);
    }
  });
  it("does not use an unrelated spacer instruction to cover the primary accompaniment", () => {
    const source = "Inhale 2 puffs with spacer";
    const frame = parseInstructionActions(source)[0];
    const base = parseSig("Inhale 2 puffs").meta.canonical.clauses[0];
    const clause = { ...base, additionalInstructions: [{ text: "Wash the spacer weekly" }] };
    expect(primaryActionCoveredByCanonicalClause(frame, [frame], clause)).toBe(false);
    const graph = buildInstructionGraph(source, clause)!;
    expect(realizeInstructionGraph(graph, "en")).toContain("spacer");
    const row: FhirDosage = { method: { text: "Inhale" }, doseAndRate: [{ doseQuantity: { value: 2, unit: "puff" } }],
      additionalInstruction: [{ text: "Wash the spacer weekly" }], extension: [buildInstructionGraphExtension(graph)] };
    const before = structuredClone(row);
    const preview = formatSig(toDosageDetails([row]), "long", { locale: "en", realizationMode: "normalized" });
    expect(preview.toLowerCase()).toContain("with spacer");
    expect(preview.toLowerCase()).toContain("wash the spacer weekly");
    expect(row).toEqual(before);
  });
});

describe("review934 spatial target rendering", () => {
  it("uses the selected primitive translation in public native, R5 and R6 previews", () => {
    const targetConcept = { text: "talon gauche", _text: buildTranslationPrimitiveElement({
      en: "left heel", "en-GB": "British heel wording", th: "ส้นเท้าซ้าย"
    }) };
    const input = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      site: { extension: [buildBodySiteSpatialRelationExtension({
        relationText: "above", targetText: targetConcept.text, targetConcept
      })!] }
    };
    const before = JSON.stringify(input), course = importCanonicalCourse(input);
    const projected = projectCanonicalCourse(course);
    for (const form of [input, course, JSON.parse(JSON.stringify(projected.fhir)),
      JSON.parse(JSON.stringify(projected.fhirNext))]) {
      expect(formatSig(form, "long", { locale: "en", realizationMode: "normalized" })).toContain("left heel");
      expect(formatSig(form, "long", { locale: "en-GB", realizationMode: "normalized" })).toContain("left heel");
      expect(formatSig(form, "long", { locale: "en-GB", i18n: { locale: "en-GB", inherit: "en" },
        realizationMode: "normalized" })).toContain("British heel wording");
      expect(formatSig(form, "long", { locale: "th", realizationMode: "normalized" })).toContain("ส้นเท้าซ้าย");
    }
    expect(projected.fhir[0].site).toEqual(input.site);
    expect(JSON.stringify(input)).toBe(before);
  });
});
