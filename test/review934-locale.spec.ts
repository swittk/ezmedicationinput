import { describe, expect, it } from "vitest";
import { parseSig, parseInstructionActions, formatSig, toDosageDetails, suggestSig,
  getSuggestLocaleAdapter, registerSuggestLocaleAdapter, registerSigLocalization,
  RouteCode, AdviceArgumentRole, AdviceRelation, importCanonicalCourse, projectCanonicalCourse,
  calculateTotalUnits, nextDueDoses, type FhirDosage } from "../src/index";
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
  it.each([
    {
      source: "Take 1 tablet if pain and no more than 3 doses per day and wash the bottle",
      reason: "pain", code: "22253000", max: 3, period: 1, periodUnit: "d",
      action: "wash the bottle", doseUnit: "tab", locale: "en"
    },
    {
      source: "Take 1 tablet if the patient has pain and no more than 3 doses per day and wash the bottle",
      reason: "the patient has pain", code: "22253000", max: 3, period: 1, periodUnit: "d",
      action: "wash the bottle", doseUnit: "tab", locale: "en"
    },
    {
      source: "Take 1 capsule if the patient has nausea and no more than 2 doses in 24 hours and wash the cup",
      reason: "the patient has nausea", code: "422587007", max: 2, period: 24, periodUnit: "h",
      action: "wash the cup", doseUnit: "cap", locale: "en"
    },
    {
      source: "กิน 1 เม็ด ถ้าปวด ไม่เกิน 2 ครั้งต่อวัน; ล้างแก้ว",
      reason: "ปวด", code: "22253000", max: 2, period: 1, periodUnit: "d",
      action: "ล้างแก้ว", doseUnit: "tab", locale: "th"
    },
    {
      source: "กิน 1 เม็ด ถ้าปวด ไม่เกิน 2 ครั้งต่อวัน แล้วล้างแก้ว",
      reason: "ปวด", code: "22253000", max: 2, period: 1, periodUnit: "d",
      action: "ล้างแก้ว", doseUnit: "tab", locale: "th"
    }
  ])("keeps PRN, cap and independent wash ownership in $source", row => {
    const parsed = parseSig(row.source, { locale: row.locale });
    expect(parsed.fhirNext.renderedInstruction).toBe(row.source);
    for (const token of lexInput(row.source)) {
      expect(token.sourceText).toBe(row.source.slice(token.sourceStart, token.sourceEnd));
    }
    const query = { from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC" };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: row.doseUnit });
      expect(member.asNeeded).toBe(true);
      expect(member.syntax?.prn?.reason).toMatchObject({ text: row.reason, coding: { code: row.code } });
      expect(member.schedule?.recurrence?.occurrenceCap).toEqual({
        max: row.max, period: row.period, periodUnit: row.periodUnit
      });
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "wash" }, sourceText: row.action }
      ]);
      expect(member.syntax?.instructionGraph?.relations).not.toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "if" })
      ]));
      expect(member.predicate).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: row.max, unit: row.doseUnit, quantityKind: "maximum" });
      expect(formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" })).toContain(row.action);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("keeps a numerical trigger beside its cap without creating PRN ownership", () => {
    const source = "Take 1 capsule if temperature is over 38 C and no more than 2 doses per day";
    const parsed = parseSig(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "cap" });
      expect(member.predicate).toMatchObject({ name: "temperature", operation: "gt", value: 38, unit: "C" });
      expect(member.asNeeded).toBeFalsy();
      expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 2, period: 1, periodUnit: "d" });
      expect(JSON.stringify(input)).toBe(before);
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
  it.each([
    {
      source: "Wait between 10 and 15 minutes before use.",
      durationText: "between 10 and 15 minutes",
      quantity: { range: { low: 10, high: 15 }, unit: "min" },
      preview: "Wait for 10-15 minutes before use."
    },
    {
      source: "Wait between 30 seconds and 1 minute before use.",
      durationText: "between 30 seconds and 1 minute",
      quantity: undefined,
      preview: "Wait for between 30 seconds and 1 minute before use."
    },
    {
      source: "Wait for 10 minutes before use.",
      durationText: "for 10 minutes",
      quantity: { value: 10, unit: "min" },
      preview: "Wait 10 minutes before use."
    },
    {
      source: "Wait for about 10 minutes before use.",
      durationText: "for about 10 minutes",
      quantity: { value: 10, unit: "min", comparator: "~" },
      preview: "Wait approximately 10 minutes before use."
    }
  ])("keeps the complete duration separate from Before Use in $source", row => {
    const parsed = parseSig(row.source);
    expect(parsed.fhirNext.renderedInstruction).toBe(row.source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const actions = importCanonicalCourse(input).stages.flatMap(stage =>
        stage.administrations.flatMap(member => member.syntax?.instructionGraph?.actions ?? []));
      const waits = actions.filter(action => action.predicate.lemma === "wait");
      expect(waits).toHaveLength(1);
      const durations = waits[0].args.filter(arg => arg.role === AdviceArgumentRole.Duration);
      const activities = waits[0].args.filter(arg => arg.role === AdviceArgumentRole.Activity);
      expect(durations).toHaveLength(1);
      expect(activities).toHaveLength(1);
      expect(waits[0].args).toHaveLength(2);
      expect(durations[0].text).toBe(row.durationText);
      expect(durations[0].quantity).toEqual(row.quantity);
      expect(durations[0].span).toEqual({
        start: row.source.indexOf(row.durationText),
        end: row.source.indexOf(row.durationText) + row.durationText.length
      });
      expect(activities[0]).toMatchObject({
        role: AdviceArgumentRole.Activity, relation: AdviceRelation.Before, conceptId: "use", text: "use",
        coding: { system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept", code: "use" }
      });
      expect(activities[0].span).toEqual({
        start: row.source.lastIndexOf("use"), end: row.source.lastIndexOf("use") + 3
      });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(row.preview);
      expect(JSON.stringify(input)).toBe(before);
    }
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
    const graph = buildInstructionGraph(source, clause, undefined, undefined, { frames: [frame] }, { primaryAdministrationSpan: { start: 0, end: 6 } })!;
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
      expect(formatSig(form, "long", { locale: "en-GB", realizationMode: "normalized" })).toContain("British heel wording");
      expect(formatSig(form, "long", { locale: "en-GB", i18n: { locale: "en-GB", inherit: "en" },
        realizationMode: "normalized" })).toContain("British heel wording");
      expect(formatSig(form, "long", { locale: "th", realizationMode: "normalized" })).toContain("ส้นเท้าซ้าย");
    }
    expect(projected.fhir[0].site).toEqual(input.site);
    expect(JSON.stringify(input)).toBe(before);
  });
});
