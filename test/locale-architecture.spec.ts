import { parseAdditionalInstructions } from "../src/advice";
import { lexInput } from "../src/lexer/lex";
import { LexKind } from "../src/lexer/token-types";
import { parseClauseSign, parseClauseState } from "../src/parser";
import { resolveCompoundMedicationMethod } from "../src/hpsg/method-lexicon";
import { medicationGuardLeadLexeme } from "../src/medication-condition";
import { containsCalendarExclusionCue, matchCalendarExclusion } from "../src/hpsg/rules/condition-rules";
import { planBoundaries } from "../src/regimen/planner";
import { parseClockAt } from "../src/hpsg/lexical-classes";
import { activityEventNominalAt, administrationWindowTemplateAt } from "../src/hpsg/rule-context";
import { realizeInstructionAction, realizeInstructionGraph } from "../src/instruction-graph";
import { buildInstructionGraphExtension, parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { getPrimitiveTranslation, getPrimitiveLanguage, withPrimitiveLanguage } from "../src/fhir-translations";
import { DOSAGE_DOSE_ALLOCATION_EXTENSION_URL } from "../src/fhir";
import { describe, expect, it } from "vitest";
import { resolveSigLocalization } from "../src/i18n";
import {
  localizedConfig,
  localizedValue
} from "../src/localization";
import {
  medicationInstructionActionLocaleRealizerConfig,
  resolveMedicationInstructionAction, resolveMedicationInstructionActionCandidates
} from "../src/instruction-action-terminology";
import { resolveMedicationInstructionConcept } from "../src/instruction-concept-terminology";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, RouteCode, FhirDayOfWeek, FhirPeriodUnit, type ParseOptions, type AdviceFrame, type FhirDosage, type FhirR6DosageInstruction, type FormatOptions } from "../src/types";
import { suggestSig } from "../src/suggest";
import { localizeAdviceRelation } from "../src/relation-terminology";
import { shouldJoinAdjacentSourceTokens } from "../src/locale-detection";
import {
  getAdviceLocaleAdapter,
  hasUntranslatedText,
  importCanonicalCourse,
  parseSig,
  parseSigAsync,
  withPrimitiveTranslation,
  projectCanonicalCourse,
  registerSigLocalization,
  getInstructionActionLocaleAdapter,
  getMedicationInstructionAction,
  getMedicationInstructionConcept,
  parseInstructionActions,
  formatSig,
  formatCanonicalCourse,
  formatCanonicalAdministration,
  formatSigBatch,
  fromFhir,
  calculateTotalUnits,
  buildBodySiteSpatialRelationExtension,
  buildSnomedFindingSitePostcoordinationCode,
  toDosageDetails,
  toFhirR5Dosages,
  getMedicationLexerLocalePack,
  getSuggestLocaleAdapter,
  inferMedicationLocale,
  listMedicationLocaleLexemes,
  listMedicationSurfaceSegmenters,
  registerAdviceLocaleAdapter,
  registerInstructionActionLocaleAdapter,
  registerMedicationLexerLocalePack,
  registerMedicationLocaleDetector,
  registerMedicationSurfaceSegmenter,
  registerSuggestLocaleAdapter
} from "../src/index";

describe("locale-extensible language architecture", () => {

  it("uses date-provider defaults when optional fields are explicitly undefined", () => {
    const original = getMedicationLexerLocalePack("en")!;
    try {
      registerMedicationLexerLocalePack({ ...original, dateLexicon: {
        months: undefined, listSeparator: undefined, eventLead: undefined,
        endInclusiveExtra: undefined, monthBoundary: undefined,
        relations: { startInclusive: undefined, startExclusive: undefined, endInclusive: undefined, endExclusive: undefined }
      } });
      const parsed = parseSig("Take 1 tablet daily from 1 January 2027");
      expect(parsed.fhir[0].timing?.repeat).toMatchObject({
        boundsPeriod: { start: "2027-01-01" }, frequency: 1, period: 1, periodUnit: "d"
      });
      expect(parseSig("Take 1 tablet on 1 January 2027 and 3 January 2027").fhir[0].timing?.event)
        .toEqual(["2027-01-01", "2027-01-03"]);
      registerMedicationLexerLocalePack({ ...original, dateLexicon: {
        months: [{ month: 1, forms: ["janvier"] }],
        listSeparator: undefined, eventLead: undefined,
        relations: { startInclusive: undefined }
      } });
      const custom = parseSig("Take 1 tablet daily from 1 janvier 2027");
      expect(custom.fhir[0].timing?.repeat?.boundsPeriod?.start).toBe("2027-01-01");
      expect(custom.input).toBe("Take 1 tablet daily from 1 janvier 2027");
    } finally { registerMedicationLexerLocalePack(original); }
  });

  it("uses the registered default course provider for generated wire durations while retaining authored labels", () => {
    const original = resolveSigLocalization("en")!;
    const scalar = parseSig("Take 1 tablet daily for 2 days");
    expect(scalar.fhir[0].timing?.repeat?.boundsDuration).toMatchObject({
      value: 2, unit: "days", code: "d", system: "http://unitsofmeasure.org"
    });
    try {
      registerSigLocalization({
        ...original,
        course: {
          ...original.course!,
          timeUnit: (unit, value) => `registered-${unit}-${value}`
        }
      });
      for (const source of [
        "Take 1 tablet daily for 2 days",
        "Take 1 tablet daily from 1 January 2027 for 2 days"
      ]) {
        const parsed = parseSig(source);
        for (const row of [parsed.fhir[0], parsed.fhirNext.step![0].component![0]]) {
          const duration = row.timing?.repeat?.boundsDuration ??
            row.modifierExtension?.find(extension =>
              extension.url === "urn:ezmedicationinput:StructureDefinition:medication-anchored-course-duration"
            )?.valueQuantity;
          expect(duration).toMatchObject({
            value: 2, unit: "registered-d-2", code: "d", system: "http://unitsofmeasure.org"
          });
        }
      }
      const ranged = parseSig("Take 1 tablet daily for 1-2 weeks");
      for (const row of [ranged.fhir[0], ranged.fhirNext.step![0].component![0]]) {
        expect(row.timing?.repeat?.boundsRange).toMatchObject({
          low: { value: 1, unit: "registered-wk-2", code: "wk", system: "http://unitsofmeasure.org" },
          high: { value: 2, unit: "registered-wk-2", code: "wk", system: "http://unitsofmeasure.org" }
        });
      }
      const authored: FhirDosage = {
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: {
          frequency: 1, period: 1, periodUnit: "d",
          boundsRange: {
            low: { value: 1, unit: "authored lower day", code: "d", system: "http://unitsofmeasure.org" },
            high: { value: 2, unit: "authored upper days", code: "d", system: "http://unitsofmeasure.org" }
          }
        } }
      };
      const before = JSON.stringify(authored);
      const projected = projectCanonicalCourse(importCanonicalCourse(authored));
      for (const row of [projected.fhir[0], projected.fhirNext.step![0].component![0]]) {
        const range = row.modifierExtension?.find(extension =>
          extension.url === "urn:ezmedicationinput:StructureDefinition:medication-anchored-course-duration"
        );
        expect(range?.extension?.find(endpoint => endpoint.url === "low")?.valueQuantity)
          .toEqual(authored.timing!.repeat!.boundsRange!.low);
        expect(range?.extension?.find(endpoint => endpoint.url === "high")?.valueQuantity)
          .toEqual(authored.timing!.repeat!.boundsRange!.high);
      }
      for (const wire of [projected.fhir, projected.fhirNext]) {
        const fresh = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
        expect(fresh.stages[0].administrations[0].schedule?.recurrence?.courseLengthRange)
          .toEqual(authored.timing!.repeat!.boundsRange);
      }
      expect(JSON.stringify(authored)).toBe(before);
    } finally {
      registerSigLocalization(original);
    }
  });

  it("uses arbitrary BCP-47-ish locale keys with base-language fallback", () => {
    expect(localizedValue({ ja: "日本語", lo: "ລາວ" }, "ja-JP")).toBe("日本語");
    expect(localizedValue({ ja: "日本語", lo: "ລາວ" }, "lo-LA")).toBe("ລາວ");
    expect(localizedConfig({ ja: { directSiteObject: true } }, "ja-JP")).toEqual({
      directSiteObject: true
    });
    expect(localizedValue({ "JA_jP": "case-insensitive" }, "ja-JP")).toBe("case-insensitive");
    expect(localizedValue({ "JA_jP": "", ja: "base-fallback" }, "ja-JP")).toBe("base-fallback");
    expect(localizedConfig({ "LO_la": { directSiteObject: true } }, "lo-LA")).toEqual({
      directSiteObject: true
    });
    expect(localizedValue({ "ja-JP-x": "compatible" }, "ja-JP")).toBe("compatible");
  });

  it("keeps display translation separate from parser lexical licensing", () => {
    const options = {
      instructionConceptMap: {
        material: {
          code: "material",
          role: AdviceArgumentRole.Material,
          display: "material",
          i18n: { ja: "表示だけ" },
          localeAliases: { ja: ["解析語"] }
        }
      }
    };
    expect(resolveMedicationInstructionConcept("解析語", options)?.code).toBe("material");
    expect(resolveMedicationInstructionConcept("表示だけ", options)).toBeUndefined();
  });

  it("resolves action parser aliases and realizer behavior without language-specific fields", () => {
    const options = {
      instructionActionMap: {
        apply: {
          code: "custom-apply",
          semanticClass: "administration",
          display: "Apply",
          i18n: { ja: "塗る" },
          localeAliases: { ja: ["塗布"] },
          realizerConfig: {
            locales: {
              ja: { directSiteObject: true },
              lo: { implicitMedicationObject: true }
            }
          }
        }
      }
    };
    const action = resolveMedicationInstructionAction("塗布", options);
    expect(action?.code).toBe("custom-apply");
    expect(medicationInstructionActionLocaleRealizerConfig(action?.realizerConfig, "ja-JP"))
      .toEqual({ directSiteObject: true });
    expect(medicationInstructionActionLocaleRealizerConfig(action?.realizerConfig, "lo-LA"))
      .toEqual({ implicitMedicationObject: true });
  });

  it("accepts arbitrary formatter locales while relation realization safely falls back", () => {
    const localization = resolveSigLocalization("ja-JP", {
      locale: "ja-JP",
      formatLong: () => "custom-ja"
    });
    expect(localization?.locale).toBe("ja-JP");
    expect(localizeAdviceRelation(AdviceRelation.After, "ja-JP")).toBe("after");
  });
  it("offers locale-specific action aliases through the generic suggester path", () => {
    const suggestions = suggestSig("塗", {
      locale: "ja-JP",
      instructionActionMap: {
        apply: {
          code: "custom-apply",
          semanticClass: "administration",
          display: "Apply",
          localeAliases: { ja: ["塗布"] }
        }
      },
      limit: 5
    });
    expect(suggestions).toContain("塗布");
  });

  it("exposes locale detection and realization adapters as public extension seams", () => {
    registerMedicationLocaleDetector({
      locale: "zz",
      priority: 1000,
      test: (text) => text.includes("¤zz¤")
    });
    expect(inferMedicationLocale("dose ¤zz¤ text")).toBe("zz");

    const englishAction = getInstructionActionLocaleAdapter("en");
    registerInstructionActionLocaleAdapter({
      ...englishAction,
      locale: "zz",
      render(realizer, input) {
        if (realizer === "default") return `ZZ:${input.label}`;
        return englishAction.render(realizer, input);
      }
    });
    expect(getInstructionActionLocaleAdapter("zz-ZZ").render("default", {
      frame: {
        force: "instruction" as any,
        predicate: { lemma: "apply" },
        args: [],
        span: { start: 0, end: 5 },
        sourceText: "apply",
        sequenceIndex: 0
      },
      locale: "zz-ZZ",
      label: "Apply",
      translateArgumentConcept: (arg) => arg.text,
      translateQuantity: () => ""
    })).toBe("ZZ:Apply");

    const englishAdvice = getAdviceLocaleAdapter("en");
    registerAdviceLocaleAdapter({
      ...englishAdvice,
      locale: "zx",
      finalize: (text) => `ZX:${text}`
    });
    expect(getAdviceLocaleAdapter("zx-ZX").finalize("warning")).toBe("ZX:warning");
  });

  it("exposes lexer, surface segmentation, and suggester locale packs", () => {
    registerMedicationLexerLocalePack({
      locale: "xy",
      apply: (tokens) => tokens.map((token, index) => ({ ...token, index })),
      listLexemes: () => [{ surface: "xy-dose", canonical: "dose" }]
    });
    expect(getMedicationLexerLocalePack("xy-XY")?.locale).toBe("xy");
    expect(listMedicationLocaleLexemes("xy-XY")).toContainEqual({
      surface: "xy-dose",
      canonical: "dose"
    });

    registerMedicationSurfaceSegmenter({
      locale: "xy",
      script: /\u2603/u,
      segment: (input) => [{ segment: input, index: 0 }]
    });
    expect(listMedicationSurfaceSegmenters().some((segmenter) => segmenter.locale === "xy")).toBe(true);

    const fallbackSuggest = getSuggestLocaleAdapter("unknown-locale");
    registerSuggestLocaleAdapter({ ...fallbackSuggest, locale: "xy" });
    expect(getSuggestLocaleAdapter("xy-XY").locale).toBe("xy");
  });

  it("uses a registered pack to license adjacent support and medication method tokens", () => {
    const locale = "qj";
    const english = getMedicationLexerLocalePack("en")!;
    const original = getMedicationLexerLocalePack(locale);
    const source = "useapply";
    const provider: typeof english = {
      locale,
      joinedMethodAuxiliaries: ["use"],
      apply(tokens, input) {
        const token = tokens[0];
        if (!token || input !== source) return english.apply(tokens, input);
        return [
          { ...token, original: "use", lower: "use", sourceText: "use", sourceEnd: 3, index: 0 },
          { ...token, original: "apply", lower: "apply", sourceText: "apply", sourceStart: 3, index: 1 }
        ];
      }
    };
    const options = { locale: "qj-Clinic" };
    try {
      registerMedicationLexerLocalePack(provider);
      const [lead, following] = lexInput(source, options);
      expect([lead.index, following.index]).toEqual([0, 1]);
      expect(resolveCompoundMedicationMethod(lead, following, options)?.code).toBe("apply");
      expect(parseClauseSign(source, options)?.evidence).toContainEqual(expect.objectContaining({
        rule: "hpsg.lex.method", tokenIndices: [0, 1]
      }));
      expect(parseInstructionActions(source, 0, options)[0]).toMatchObject({
        predicate: { lemma: "apply" }, sourceText: source, span: { start: 0, end: source.length }
      });
      expect(resolveCompoundMedicationMethod(lead, following, { locale: "en" })).toBeUndefined();

      const [spacedLead, spacedMethod] = lexInput("use apply", options);
      expect(resolveCompoundMedicationMethod(spacedLead, spacedMethod, options)).toBeUndefined();

      registerMedicationLexerLocalePack({ ...provider, joinedMethodAuxiliaries: [] });
      expect(resolveCompoundMedicationMethod(lead, following, options)).toBeUndefined();
    } finally {
      registerMedicationLexerLocalePack(original ?? {
        locale, apply: english.apply, joinedMethodAuxiliaries: []
      });
    }
  });

  it("joins adjacent source tokens only inside the same no-space locale script", () => {
    expect(shouldJoinAdjacentSourceTokens("ผิว", "หนัง")).toBe(true);
    expect(shouldJoinAdjacentSourceTokens("ผิว", "dry")).toBe(false);
    expect(shouldJoinAdjacentSourceTokens("1", "เม็ด")).toBe(false);
  });

  it("invalidates suggestion lexeme caches when locale packs are replaced", () => {
    expect(suggestSig("qx-fr", { locale: "qx", limit: 5 })).not.toContain("qx-fresh");
    registerMedicationLexerLocalePack({
      locale: "qx",
      apply: (tokens) => tokens.map((token, index) => ({ ...token, index })),
      listLexemes: () => [{ surface: "qx-fresh", canonical: "fresh" }]
    });
    expect(suggestSig("qx-fr", { locale: "qx", limit: 5 })).toContain("qx-fresh");
  });

  it("uses the active locale when building affected-area suggestion trajectories", () => {
    const englishSuggest = getSuggestLocaleAdapter("en");
    registerSuggestLocaleAdapter({ ...englishSuggest, locale: "qv" });
    const suggestions = suggestSig("paint", {
      locale: "qv",
      limit: 10,
      instructionActionMap: {
        paint: {
          code: "paint",
          semanticClass: "administration",
          display: "Paint",
          aliases: ["paint"],
          procedural: false,
          argumentParser: "site-relation",
          realizer: "site-relation",
          administrationMethod: {
            system: "http://snomed.info/sct",
            code: "738991002",
            display: "Apply"
          },
          verbRouteHint: RouteCode["Topical route"],
          applicationVerb: true,
          realizerConfig: {
            locales: {
              en: { directSiteObject: false },
              qv: { directSiteObject: true }
            }
          }
        }
      }
    });
    expect(suggestions).toContain("paint affected area");
    expect(suggestions).not.toContain("paint to affected area");
  });

});


describe("review89 typed language realization ownership", () => {
  it.each([
    ["Rinse with the bottle.", "Rinse with bottle", "ล้างด้วยขวด"],
    ["Rinse the bottle with water.", "Rinse bottle with water", "ล้างขวดด้วยน้ำ"],
    ["Rinse with water.", "Rinse with water", "ล้างด้วยน้ำ"],
    ["Rinse without the bottle.", "Rinse without bottle", "ล้างโดยไม่ใช้ขวด"],
    ["Do not rinse with the bottle.", "Do not rinse with bottle", "ห้ามล้างด้วยขวด"],
    ["Rinse the bottle without water.", "Rinse bottle without water", "ล้างขวดโดยไม่ใช้น้ำ"]
  ])("keeps the rinse object and instrument in their selected slots: %s", (source, english, thai) => {
    const frame = parseInstructionActions(source)[0];
    if (source === "Rinse with the bottle.") expect(frame.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Container, relation: AdviceRelation.With, normalized: "bottle"
    }));
    for (const [locale, expected] of [["en", english], ["th", thai]]) {
      expect(realizeInstructionAction(frame, locale)).toBe(expected);
      const parsed = parseSig(source);
      for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        if (source === "Do not rinse with the bottle." && locale === "en")
          expect(preview).toMatch(/^Do not rinse with (?:the )?bottle\.$/u);
        else expect(preview).toBe(`${expected}.`);
      }
    }
  });

  it("exports a registered locale on a generated shared warning without blocking authored modal labels", () => {
    const english = getInstructionActionLocaleAdapter("en"), previous = getInstructionActionLocaleAdapter("qv");
    const cover = getMedicationInstructionAction("cover")!, cause = getMedicationInstructionAction("cause")!;
    registerInstructionActionLocaleAdapter({ ...english, locale: "qv",
      renderNegated: input => `QV prohibit ${input.label} ${input.theme ?? input.site ?? ""}`.trim() });
    try {
      const options = { locale: "en", instructionActionMap: {
        cover: { ...cover, i18n: { ...cover.i18n, qv: "COVER" } },
        cause: { ...cause, i18n: { ...cause.i18n, qv: "CAUSE" } }
      } };
      const parsed = parseSig("Take 1 tablet daily. Do not apply or cover the patch.", options);
      const instructions = parsed.meta.canonical.clauses[0].additionalInstructions!;
      const warning = instructions.find(row => row.frames?.[0].predicate.lemma === "cover")!;
      expect(warning.frames?.[0]).toMatchObject({ polarity: "negate", polaritySource: "shared" });
      expect(warning.i18n?.qv).toBe("QV prohibit COVER patch");
      for (const rows of [parsed.fhir[0].additionalInstruction, parsed.fhirNext.step![0].component[0].additionalInstruction,
        toFhirR5Dosages(JSON.parse(JSON.stringify(parsed.fhirNext)))[0].additionalInstruction]) {
        expect(getPrimitiveTranslation(rows?.find(row => row.text === "Do not cover patch")?._text, "qv"))
          .toBe("QV prohibit COVER patch");
      }
      const authored = parseSig("Take 1 tablet daily. Might cause dizziness.", options);
      for (const rows of [authored.fhir[0].additionalInstruction, authored.fhirNext.step![0].component[0].additionalInstruction]) {
        expect(getPrimitiveTranslation(rows?.[0]._text, "qv")).toBe("Might CAUSE dizziness");
      }
    } finally { registerInstructionActionLocaleAdapter({ ...previous, locale: "qv" }); }
  });

  it("uses registered replacement-nominal recognition while retaining product-form admission", () => {
    const original = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...original,
        hasContrastiveNominal: text => /\bunused\b/i.test(text) || Boolean(original.hasContrastiveNominal?.(text)) });
      for (const source of ["Apply an unused patch daily", "Apply a new patch daily"]) {
        const parsed = parseSig(source);
        const action = parsed.meta.canonical.clauses[0].instructionGraph?.actions[0];
        expect(action).toBeDefined();
        expect(action!.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Object,
          text: source.includes("unused") ? "an unused patch" : "a new patch" }));
        for (const input of [parsed.meta.canonical.course, JSON.parse(JSON.stringify(parsed.fhir)),
          JSON.parse(JSON.stringify(parsed.fhirNext))]) {
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
            .toContain(source.includes("unused") ? "unused patch" : "new patch");
        }
      }
      expect(parseSig("Apply an unused bowl daily").meta.canonical.clauses[0].instructionGraph?.actions).toEqual([]);
      registerInstructionActionLocaleAdapter({ ...original, hasContrastiveNominal: () => false });
      expect(parseSig("Apply a new patch daily").meta.canonical.clauses[0].instructionGraph?.actions ?? []).toEqual([]);
    } finally { registerInstructionActionLocaleAdapter(original); }
  });
});


describe("review89 generated spatial PRN locale ownership", () => {
  const system = "http://snomed.info/sct";
  const relation = { relationText: "behind", targetCoding: { system, code: "117590005" } };
  const extension = buildBodySiteSpatialRelationExtension(relation)!;

  it.each([undefined, "Pain"])("passes a text-absent coded spatial reason to locale realization (display=%s)", display => {
    const row: FhirDosage = { asNeeded: true, asNeededFor: [{
      coding: [{ system, code: "22253000", ...(display ? { display } : {}) }], extension: [extension]
    }] };
    const before = JSON.stringify(row);
    const r6 = toDosageDetails([row]);
    const original = resolveSigLocalization("en")!;
    let calls = 0;
    try {
      registerSigLocalization({ ...original, formatLong: context => {
        calls++;
        const reason = context.clause.prn?.reasons?.[0] ?? context.clause.prn?.reason;
        expect(reason?.text).toBeUndefined();
        expect(reason?.coding).toMatchObject({ system, code: "22253000" });
        expect(reason?.spatialRelation).toMatchObject(relation);
        return context.defaultText;
      } });
      for (const input of [[row], JSON.parse(JSON.stringify(r6))]) {
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Use the medication as needed for pain behind the ear.");
        expect(formatSig(input, "short", { locale: "en" })).toBe("PRN pain behind the ear");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe("ใช้ยาเมื่อปวดด้านหลังหู.");
      }
    } finally { registerSigLocalization(original); }
    expect(calls).toBe(2);
    expect(JSON.stringify(row)).toBe(before);
  });

  it("preserves authored and generated reasons together, including authored display and opaque fields", () => {
    const authored = { text: "authored headache wording", coding: [{ system: "urn:clinic", code: "headache",
      display: "Clinic headache", extension: [{ url: "urn:clinic:note", valueString: "keep" }] }] };
    const generated = { coding: [{ system, code: "22253000", display: "Clinic pain" }], extension: [extension] };
    const row: FhirDosage = { asNeeded: true, asNeededFor: [generated, authored] };
    const before = JSON.stringify(row);
    for (const input of [[row], JSON.parse(JSON.stringify(toDosageDetails([row])))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Use the medication as needed for clinic pain behind the ear or authored headache wording.");
      expect(formatSig(input, "short", { locale: "en" }))
        .toBe("PRN clinic pain behind the ear or authored headache wording");
      const roundtrip = toFhirR5Dosages(input)[0].asNeededFor!;
      expect(roundtrip[0].text).toBeUndefined();
      expect(roundtrip[0].coding).toEqual(generated.coding);
      expect(roundtrip[1]).toMatchObject(authored);
    }
    expect(JSON.stringify(row)).toBe(before);
  });

  it.each(["pain", "pain around the incision"])("retains a separate location beside the authored reason %s", text => {
    const spatial = buildBodySiteSpatialRelationExtension({ relationText: "around", targetText: "incision" })!;
    const row: FhirDosage = { asNeeded: true, asNeededFor: [{
      text, coding: [{ system, code: "22253000", display: "Pain" }], extension: [spatial]
    }] };
    const course = importCanonicalCourse(row);
    for (const input of [course, structuredClone(row), structuredClone(projectCanonicalCourse(course).fhirNext)]) {
      const before = structuredClone(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Use the medication as needed for pain around the incision.");
      expect(formatSig(input, "short", { locale: "en" })).toBe("PRN pain around the incision");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor?.[0])
        .toEqual(row.asNeededFor![0]);
      expect(input).toStrictEqual(before);
    }
  });

  it("keeps authored spatial wording and coded finding-site wording through the existing English provider", () => {
    for (const text of ["pain at the patient's chosen ear site", "pain at the patient's chosen ear site behind the ear"]) {
      const authored: FhirDosage = { asNeeded: true, asNeededFor: [{
        text, coding: [{ system, code: "22253000", display: "Pain" }], extension: [extension]
      }] };
      for (const input of [[authored], JSON.parse(JSON.stringify(toDosageDetails([authored])))]) {
        const before = JSON.stringify(input);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Use the medication as needed for pain at the patient's chosen ear site behind the ear.");
        expect(formatSig(input, "short", { locale: "en" }))
          .toBe("PRN pain at the patient's chosen ear site behind the ear");
        expect(toFhirR5Dosages(input)[0].asNeededFor?.[0]).toEqual(authored.asNeededFor?.[0]);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
    const coded: FhirDosage = { asNeeded: true, asNeededFor: [{ coding: [{
      system, code: buildSnomedFindingSitePostcoordinationCode("22253000", "117590005")
    }] }] };
    expect(formatSig([coded], "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Use the medication as needed for pain at ear.");
  });
});


describe("registered default language dispatch", () => {
  function fixture(roles: boolean) {
    const row: FhirDosage = {
      doseAndRate: roles ? [
        { type: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "calculated" }] },
          doseQuantity: { value: 1, unit: "tab" } },
        { type: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" }] },
          doseQuantity: { value: 2, unit: "tab" } }
      ] : [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: "d" } }
    };
    const course = importCanonicalCourse(row);
    return { row, course, wire: projectCanonicalCourse(course) };
  }

  function withRegisteredDefault(run: (calls: string[]) => void) {
    const original = resolveSigLocalization("en")!;
    const calls: string[] = [];
    try {
      registerSigLocalization({
        ...original,
        course: { ...original.course!, amountRoleLabel: (kind, role) => `CLINIC-${role}-${kind}: ` },
        formatDose: (dose, style, scope) => {
          calls.push(`dose-${style}`);
          return `CLINIC-DOSE[${original.formatDose!(dose, style, scope)}]`;
        },
        formatShort: context => { calls.push("short"); return `CLINIC-SHORT[${context.defaultText}]`; },
        formatLong: context => { calls.push("long"); return `CLINIC-LONG[${context.defaultText}]`; }
      });
      run(calls);
    } finally { registerSigLocalization(original); }
  }

  const options: Array<FormatOptions | undefined> = [
    undefined, { locale: "en" }, { locale: "en-GB" }, { i18n: { inherit: "en" } }
  ];
  for (const roles of [false, true]) {
    for (const form of ["R5", "R6", "native"] as const) {
      for (const style of ["short", "long"] as const) {
        it(`uses registered default callbacks for ${roles ? "role amounts" : "a scalar dose"} in ${form} ${style}`, () => {
          const { course, wire } = fixture(roles);
          const input = form === "R5" ? wire.fhir : form === "R6" ? wire.fhirNext : course;
          const before = JSON.stringify(input);
          withRegisteredDefault(calls => {
            const results = options.map(option => {
              calls.length = 0;
              return { text: formatSig(input, style, option), calls: [...calls] };
            });
            expect(results[1].text).toContain(`CLINIC-${style.toUpperCase()}[`);
            expect(results[1].text).toMatch(/\b1 tab(?:let)?\b/);
            if (roles) {
              expect(results[1].text).toContain("CLINIC-DOSE[1 tab");
              expect(results[1].text).toContain("CLINIC-calculated-dose: ");
              expect(results[1].text).toContain("CLINIC-ordered-dose: ");
              expect(results[1].text).toContain("CLINIC-DOSE[2 tab");
            }
            for (const result of results) {
              expect(result).toEqual(results[1]);
              expect(result.calls.filter(call => call === style)).toHaveLength(1);
            }
            expect(JSON.stringify(input)).toBe(before);
          });
          expect(wire.fhir[0].doseAndRate?.map(rate => rate.doseQuantity?.value))
            .toEqual(roles ? [1, 2] : [1]);
          expect(wire.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        });
      }
    }
  }

  for (const operation of ["course", "administration", "batch", "import"] as const) {
    it(`uses the same registered default through the ${operation} formatter`, () => {
      const { course, wire } = fixture(true);
      const before = JSON.stringify({ course, wire });
      const invoke = (option?: FormatOptions) => {
        switch (operation) {
          case "course": return formatCanonicalCourse(course, "long", option);
          case "administration": return formatCanonicalAdministration(course.stages[0].administrations[0], "long", option);
          case "batch": return formatSigBatch(wire.fhir, "long", option);
          case "import": {
            const result = fromFhir(wire.fhirNext, option);
            return { shortText: result.shortText, longText: result.longText };
          }
        }
      };
      withRegisteredDefault(calls => {
        const results = options.map(option => {
          calls.length = 0;
          return { output: invoke(option), calls: [...calls] };
        });
        const text = JSON.stringify(results[1].output);
        expect(text).toContain("CLINIC-LONG[");
        expect(text).toContain("CLINIC-calculated-dose: CLINIC-DOSE[1 tab");
        expect(text).toContain("CLINIC-ordered-dose: CLINIC-DOSE[2 tab");
        for (const result of results) expect(result).toEqual(results[1]);
        expect(JSON.stringify({ course, wire })).toBe(before);
      });
    });
  }

  it("inherits omitted facets from the registered default for a partial per-call override", () => {
    const { wire } = fixture(true);
    withRegisteredDefault(calls => {
      let overrideCalls = 0;
      const option: FormatOptions = { i18n: { formatLong: context => {
        overrideCalls++;
        expect(context.formatDefault("long")).toBe(context.defaultText);
        expect(context.defaultText).toContain("CLINIC-calculated-dose: CLINIC-DOSE[1 tab");
        expect(context.defaultText).toContain("CLINIC-ordered-dose: CLINIC-DOSE[2 tab");
        return `PER-CALL[${context.defaultText}]`;
      } } };
      const text = formatSig(wire.fhirNext, "long", option);
      expect(text).toContain("PER-CALL[");
      expect(overrideCalls).toBe(1);
      expect(calls.filter(call => call === "long")).toHaveLength(0);
    });
  });

  it("keeps explicit per-call inheritance ahead of the registered default", () => {
    const { wire } = fixture(true);
    const thai = formatSig(wire.fhirNext, "long", { locale: "th" });
    withRegisteredDefault(calls => {
      const text = formatSig(wire.fhirNext, "long", { i18n: { locale: "clinic-label", inherit: "th" } });
      expect(text).toBe(thai);
      expect(calls).toEqual([]);
    });
  });

  it("allows a partial registered default without requiring extra provider hooks", () => {
    const { wire } = fixture(false);
    const original = resolveSigLocalization("en")!;
    const stockShort = formatSig(wire.fhir, "short");
    let calls = 0;
    try {
      registerSigLocalization({ locale: "en", formatLong: context => {
        calls++;
        expect(context.defaultText).toContain("1 tablet");
        return `PARTIAL[${context.defaultText}]`;
      } });
      expect(formatSig(wire.fhir, "long")).toContain("PARTIAL[");
      expect(calls).toBe(1);
      expect(formatSig(wire.fhir, "short")).toBe(stockShort);
    } finally { registerSigLocalization(original); }
  });
  it("uses the registered default for ordinary parse result previews", () => {
    withRegisteredDefault(calls => {
      const results = options.map(option => {
        calls.length = 0;
        const parsed = parseSig("Take 1 tablet daily", option);
        return { shortText: parsed.shortText, longText: parsed.longText,
          dose: parsed.fhir[0].doseAndRate, timing: parsed.fhir[0].timing, calls: [...calls] };
      });
      expect(results[1].shortText).toContain("CLINIC-SHORT[");
      expect(results[1].longText).toContain("CLINIC-LONG[");
      for (const result of results) expect(result).toEqual(results[1]);
    });
  });

  it("selects the registered default locale for retained authored header translations", () => {
    const input: FhirR6DosageInstruction = {
      renderedInstruction: "Clinician-authored base wording.",
      _renderedInstruction: { id: "clinic-header", extension: [{
        url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
          { url: "lang", valueCode: "en" },
          { url: "content", valueString: "English clinician-authored wording." }
        ]
      }] }, step: []
    };
    const before = JSON.stringify(input), course = importCanonicalCourse(input);
    for (const option of [undefined, { locale: "en" }, { i18n: { inherit: "en" } }]) {
      expect(formatCanonicalCourse(course, "long", option)).toContain("English clinician-authored wording.");
      expect(fromFhir(input, option).longText).toContain("English clinician-authored wording.");
    }
    expect(projectCanonicalCourse(course).fhirNext._renderedInstruction).toEqual(input._renderedInstruction);
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each(["short", "long"] as const)("keeps rich %s defaults usable when the registered dose hook is absent", style => {
    const { course, wire } = fixture(true);
    const inputs = [wire.fhir, wire.fhirNext, course];
    const original = resolveSigLocalization("en")!;
    const expected = inputs.map(input => formatSig(input, style, { locale: "en" }));
    let calls = 0;
    try {
      registerSigLocalization({ locale: "en", formatLong: context => {
        calls++;
        return `PARTIAL[${context.defaultText}]`;
      } });
      for (let index = 0; index < inputs.length; index++) {
        for (const option of options) {
          expect(formatSig(inputs[index], style, option))
            .toBe(style === "long" ? `PARTIAL[${expected[index]}]` : expected[index]);
        }
      }
      expect(calls).toBe(style === "long" ? inputs.length * options.length : 0);
    } finally { registerSigLocalization(original); }
  });

});


describe("replacement lexer segmentation capability", () => {
  it("retains the selected pack's segmentation when a legacy replacement omits the flag", () => {
    const original = getMedicationLexerLocalePack("th")!;
    const replacement = { locale: "th", apply: original.apply };
    const source = "ห้ามเคี้ยวแคปซูล";
    try {
      registerMedicationLexerLocalePack(replacement);
      expect(getMedicationLexerLocalePack("th")?.requiresWordSegmentation).toBe(true);
      expect(getMedicationLexerLocalePack("th")?.defaultCalendars).toEqual(["buddhist", "gregory"]);
      const actions = parseInstructionActions(source);
      expect(actions).toHaveLength(1);
      expect(actions[0]).toMatchObject({ polarity: "negate", predicate: { lemma: "chew" },
        sourceText: source, span: { start: 0, end: source.length } });
      expect(replacement).toEqual({ locale: "th", apply: original.apply });
    } finally { registerMedicationLexerLocalePack(original); }
  });

  it.each([false, true])("honors an explicit segmentation capability of %s", requiresWordSegmentation => {
    const original = getMedicationLexerLocalePack("th")!;
    try {
      registerMedicationLexerLocalePack({ locale: "th", apply: original.apply, requiresWordSegmentation });
      expect(getMedicationLexerLocalePack("th")?.requiresWordSegmentation).toBe(requiresWordSegmentation);
    } finally { registerMedicationLexerLocalePack(original); }
  });
});


describe("registered Thai patch identity without a dose unit", () => {
  const frame = (conceptId: string | undefined, role: AdviceArgumentRole, label?: string): AdviceFrame => {
    const action = getMedicationInstructionAction("apply")!, concept = conceptId ? getMedicationInstructionConcept(conceptId)! : undefined;
    const text = concept?.display ?? "cream", sourceText = "Apply " + text;
    return { force: AdviceForce.Instruction,
      predicate: { lemma: action.code, display: action.display, semanticClass: action.semanticClass,
        i18n: label ? { th: label } : action.i18n },
      args: [{ role, text, normalized: text, ...(concept ? { conceptId: concept.code, coding: concept.coding } : {}),
        i18n: concept?.i18n ?? { th: "ครีม" } }], sourceText, span: { start: 0, end: sourceText.length }, sequenceIndex: 0 };
  };
  const cases = [
    { name: "transdermal Object", concept: "transdermal-patch", role: AdviceArgumentRole.Object, label: undefined, verb: "แปะ", object: "แผ่นแปะยาผ่านผิวหนัง" },
    { name: "transdermal Theme", concept: "transdermal-patch", role: AdviceArgumentRole.Theme, label: undefined, verb: "แปะ", object: "แผ่นแปะยาผ่านผิวหนัง" },
    { name: "generic patch", concept: "patch", role: AdviceArgumentRole.Object, label: undefined, verb: "แปะ", object: "แผ่นแปะ" },
    { name: "explicit caller label", concept: "transdermal-patch", role: AdviceArgumentRole.Object, label: "ติด", verb: "ติด", object: "แผ่นแปะยาผ่านผิวหนัง" },
    { name: "nonpatch object", concept: undefined, role: AdviceArgumentRole.Object, label: undefined, verb: "ทา", object: "ครีม" }
  ];
  it.each(cases)("keeps $name with its typed identity and selected label", fixture => {
    const action = frame(fixture.concept, fixture.role, fixture.label);
    const graph = { sourceText: action.sourceText, sourceLocale: "en", actions: [action] }, before = JSON.stringify(graph);
    expect(action.args.some(arg => arg.role === AdviceArgumentRole.Amount || arg.quantity)).toBe(false);
    expect(realizeInstructionAction(action, "th")).toBe(fixture.verb + fixture.object);
    expect(realizeInstructionGraph(graph, "th", { preferSourceText: false })).toBe(fixture.verb + fixture.object);
    const marker = buildInstructionGraphExtension(graph)!;
    const reopened = parseInstructionGraphExtension([JSON.parse(JSON.stringify(marker))])!;
    expect(reopened.actions[0].args[0]).toMatchObject({ role: fixture.role, ...(fixture.concept ? { conceptId: fixture.concept } : {}) });
    expect(reopened.actions[0].args[0].coding).toEqual(action.args[0].coding);
    expect(realizeInstructionGraph(reopened, "th", { preferSourceText: false })).toBe(fixture.verb + fixture.object);
    expect(JSON.stringify(graph)).toBe(before);
  });
});


describe("conventional ophthalmic route label vocabulary", () => {
  const cases = [
    { name: "conventional label", text: "for ophthalmic use", code: undefined, expected: "หยอดครั้งละ 1 หยด ที่ดวงตา." },
    { name: "existing exact label", text: "ophthalmic", code: undefined, expected: "หยอดครั้งละ 1 หยด ที่ดวงตา." },
    { name: "unknown qualifier", text: "for ophthalmic use only after clinic review", code: undefined, expected: undefined },
    { name: "unregistered containing phrase", text: "clinic ophthalmic preparation", code: undefined, expected: "ใช้ครั้งละ 1 หยด clinic ophthalmic preparation." },
    { name: "explicit different code", text: "for ophthalmic use", code: RouteCode["Otic route"], expected: undefined }
  ];
  it.each(cases)("retains $name through native and fresh wire previews", fixture => {
    const route = { text: fixture.text, _text: { id: "authored-route-label" },
      ...(fixture.code ? { coding: [{ system: "http://snomed.info/sct", code: fixture.code }] } : {}) };
    const source: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }], route };
    const before = JSON.stringify(source), native = importCanonicalCourse(source), projected = projectCanonicalCourse(native);
    const forms = [source, native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))];
    for (const input of forms) {
      const saved = JSON.stringify(input), preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (fixture.expected) expect(preview).toBe(fixture.expected);
      else {
        expect(preview).toMatch(/^หยอดครั้งละ 1 หยด/u);
        if (fixture.code) expect(preview).not.toContain("ที่ดวงตา");
        else expect(preview).toContain(fixture.text);
      }
      expect(importCanonicalCourse(input).stages[0].administrations[0].route).toEqual(route);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(projected.fhir[0].route).toEqual(route);
    expect(projected.fhirNext.step[0].component[0].route).toEqual(route);
    expect(JSON.stringify(source)).toBe(before);
  });
});


describe("complete registered locale defaults and authored route scope", () => {
  const timing = { repeat: { frequency: 1, period: 1, periodUnit: "d" as const } };
  it.each(["", "Reviewed."])("keeps a source-less roundtrip callback result unchanged: %j", output => {
    const row: FhirDosage = { timing, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      maxDosePerAdministration: { value: 2, unit: "tab" } };
    const before = JSON.stringify(row);
    const plain = formatSig(row, "long", { realizationMode: "roundtrip" });
    expect(plain).toContain("1 tablet");
    expect(plain).toContain("once daily");
    expect(plain).toContain("maximum per administration: 2 tab");
    let calls = 0;
    const options: FormatOptions = { realizationMode: "roundtrip", i18n: { formatLong: context => {
      calls++;
      expect(context.defaultText).toBe(plain);
      expect(context.formatDefault("long")).toBe(plain);
      expect(context.clause.dose?.value).toBe(1);
      return output;
    } } };
    expect(formatSig(row, "long", options)).toBe(output);
    expect(calls).toBe(1);
    expect(formatSigBatch([row], "long", options)).toBe(output);
    expect(calls).toBe(2);
    expect(JSON.stringify(row)).toBe(before);
  });

  it("keeps native Thai course qualifiers with a formatLong-only registration", () => {
    const original = resolveSigLocalization("th")!;
    const source: FhirR6DosageInstruction = { step: [{ component: [{ timing,
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      condition: [{ code: { coding: [{ system: "http://loinc.org", code: "8480-6" }], text: "sbp" },
        operation: "gt", valueQuantity: { value: 160 }, text: "SBP > 160" }] }] }] };
    const inputs = [source, toFhirR5Dosages(source)];
    const defaults = inputs.map(input => formatSig(input, "long", { locale: "th" }));
    expect(defaults[0]).toContain("เฉพาะเมื่อ SBP > 160");
    let calls = 0;
    try {
      registerSigLocalization({ locale: "th", formatLong: context => {
        calls++;
        expect(context.defaultText).toBe(defaults[0]);
        expect(context.formatDefault("long")).toBe(context.defaultText);
        return "[" + context.defaultText + "]";
      } });
      for (const input of inputs) {
        expect(formatSig(input, "long", { locale: "th" })).toBe("[" + defaults[0] + "]");
        expect(formatSig(input, "long", { locale: "en", i18n: { inherit: "th" } })).toBe("[" + defaults[0] + "]");
      }
      expect(calls).toBe(4);
    } finally { registerSigLocalization(original); }
  });

  it.each([
    { code: RouteCode["Topical route"], text: "topical", restriction: " to intact skin only", method: { text: "Apply" } },
    { code: RouteCode["Sublingual route"], text: "sublingual", restriction: " while seated", method: undefined },
    { code: RouteCode["Buccal route"], text: "buccal", restriction: " against the left cheek only", method: undefined },
  ])("retains authored $text detail when its stock route is already expressed by the Thai verb", fixture => {
    for (const restricted of [false, true]) {
      const text = fixture.text + (restricted ? fixture.restriction : "");
      const source: FhirR6DosageInstruction = { step: [{ component: [{ method: fixture.method,
        route: { text, coding: [{ system: "http://snomed.info/sct", code: fixture.code }] } }] }] };
      const before = JSON.stringify(source);
      for (const input of [source, toFhirR5Dosages(source)]) {
        const actual = formatSig(input, "long", { locale: "th" });
        if (restricted) expect(actual).toContain(text);
        else expect(actual).not.toContain(text);
      }
      expect(JSON.stringify(source)).toBe(before);
    }
  });

  it.each([
    { unit: "pump", count: 2, total: 4, perTarget: true, allocation: "per-target" },
    { unit: "g", count: 2, total: 2, perTarget: false },
    { unit: "pump", count: 1, total: 2, perTarget: false },
  ])("distinguishes $unit dose scope across $count generic targets", fixture => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{ timing,
      doseAndRate: [{ doseQuantity: { value: 1, unit: fixture.unit } }],
      ...(fixture.allocation ? { modifierExtension: [{
        url: DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, valueCode: fixture.allocation
      }] } : {}),
      site: { concept: { text: "affected area", extension: [{
        url: "urn:ezmedicationinput:body-site-administration-target-count", valueInteger: fixture.count
      }] } } }] }] };
    for (const input of [source, toFhirR5Dosages(source)]) {
      const en = formatSig(input, "long", { locale: "en" });
      const th = formatSig(input, "long", { locale: "th" });
      expect(en.includes("per administration target")).toBe(fixture.perTarget);
      expect(th.includes("แต่ละจุด")).toBe(fixture.perTarget);
      if (fixture.perTarget) {
        expect(en).toContain("1 pump once daily to the affected area (per administration target; across 2 sites)");
        expect(th).toContain("ครั้งละ 1 ปั๊ม วันละครั้ง ที่บริเวณที่มีอาการ (แต่ละจุด; รวม 2 จุด)");
      }
      expect(calculateTotalUnits({ dosage: input, durationValue: 2, durationUnit: "d",
        from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC" }).totalUnits).toBe(fixture.total);
    }
  });
});


describe("coded route fallback without Thai specialization", () => {
  it.each([
    { code: "418114005", long: "intravenous central", short: "intravenous central" },
    { code: "47625008", long: "เข้าหลอดเลือดดำ", short: "IV" }
  ])("retains the exact route $code in both Thai styles", fixture => {
    const route = { coding: [{ system: "http://snomed.info/sct", code: fixture.code }] };
    const source: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }], route };
    const native = importCanonicalCourse(source), projected = projectCanonicalCourse(native);
    for (const input of [source, native, JSON.parse(JSON.stringify(projected.fhir)),
      JSON.parse(JSON.stringify(projected.fhirNext))]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(fixture.long);
      expect(formatSig(input, "short", { locale: "th" })).toContain(fixture.short);
      expect(importCanonicalCourse(input).stages[0].administrations[0].route).toEqual(route);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(projected.fhir[0].route).toEqual(route);
    expect(projected.fhirNext.step[0].component[0].route).toEqual(route);
  });
});


describe("typed spatial administration and coded reasons", () => {
  it.each([undefined, "Pain", "Pain at ear"])("retains the coded finding site alongside Coding.display %s", display => {
    const reason = { coding: [{ system: "http://snomed.info/sct",
      code: buildSnomedFindingSitePostcoordinationCode("22253000", "117590005"), ...(display ? { display } : {}) }] };
    const row: FhirDosage = { asNeeded: true, asNeededFor: [reason] };
    for (const input of [row, JSON.parse(JSON.stringify(toDosageDetails([row])))]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Use the medication as needed for pain at ear.");
      expect(formatSig(input, "short", { locale: "en" })).toBe("PRN pain at ear");
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor).toEqual([reason]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("includes a spatial-only R6 site alongside authored administration directions", () => {
    const relation = buildBodySiteSpatialRelationExtension({ relationText: "behind", targetText: "left ear",
      targetCoding: { system: "http://snomed.info/sct", code: "89644007" } })!;
    const site = { extension: [relation, { url: "urn:clinic:site-note", valueString: "retain wrapper annotation" }] };
    const input: FhirR6DosageInstruction = { step: [{ component: [{ text: "Apply a thin layer", site }] }] };
    const before = JSON.stringify(input);
    const native = importCanonicalCourse(input), output = projectCanonicalCourse(native);
    for (const source of [input, native, JSON.parse(JSON.stringify(output.fhirNext))]) {
      expect(formatSig(source, "long", { locale: "en", realizationMode: "normalized" })).toContain("behind the left ear");
      expect(formatSig(source, "long", { locale: "en", realizationMode: "normalized" })).toContain("Apply a thin layer");
      expect(formatSig(source, "long", { locale: "th", realizationMode: "normalized" })).toContain("ด้านหลังหูซ้าย");
      expect(projectCanonicalCourse(importCanonicalCourse(source)).fhirNext.step![0].component[0].site).toEqual(site);
    }
    expect(formatSig({ step: [{ component: [{ text: "Apply a thin layer" }] }] }, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Apply a thin layer");
    expect(JSON.stringify(input)).toBe(before);
  });
});


describe("registered calendar cue semantics", () => {

  it.each(["iyu", "giyu"])("keeps owned sticky cue anchoring independent of prior probes (%s)", flags => {
    const original = getAdviceLocaleAdapter("en");
    const source = "except Mondays and Fridays", prefix = "Take 1 tablet daily ";
    const cue = new RegExp("\\bexcept\\b", flags);
    try {
      registerAdviceLocaleAdapter({ ...original, medicationConditions: { ...original.medicationConditions!,
        calendar: { ...original.medicationConditions!.calendar, cue } } });
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(containsCalendarExclusionCue(source, "en")).toBe(true);
        expect(matchCalendarExclusion(source, { locale: "en" })).toMatchObject({
          start: 0, end: source.length, excluded: ["mon", "fri"]
        });
        expect(containsCalendarExclusionCue(prefix + source, "en")).toBe(false);
        expect(matchCalendarExclusion(prefix + source, { locale: "en" })).toBeUndefined();
        expect(matchCalendarExclusion(prefix + source, { locale: "en" }, undefined, undefined, prefix.length))
          .toMatchObject({ start: prefix.length, end: prefix.length + source.length, excluded: ["mon", "fri"] });
      }
      expect(cue.lastIndex).toBe(0);
    } finally { registerAdviceLocaleAdapter(original); }
  });

  it.each(["iu", "giu", "iyu", "giyu"])("keeps a single-search calendar claim with cue flags %s", flags => {
    const original = getAdviceLocaleAdapter("en");
    const source = "Take 1 tablet daily except Mondays and Fridays";
    const expected = planBoundaries(source).claims.filter(claim => claim.kind === "calendar-exclusion");
    expect(expected).toHaveLength(1);
    const cue = new RegExp("\\bexcept\\b", flags);
    try {
      registerAdviceLocaleAdapter({ ...original, medicationConditions: { ...original.medicationConditions!,
        calendar: { ...original.medicationConditions!.calendar, cue } } });
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(planBoundaries(source).claims.filter(claim => claim.kind === "calendar-exclusion")).toEqual(expected);
        const parsed = parseSig(source);
        expect(parsed.fhir).toHaveLength(1);
        expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.excludedWeekdays).toEqual(["mon", "fri"]);
      }
      expect(cue.lastIndex).toBe(0);
    } finally { registerAdviceLocaleAdapter(original); }
  });
});

describe("registered guard matcher ownership", () => {

  it("retains registered conditions across wording-only replacement", () => {
    const original = getAdviceLocaleAdapter("en");
    const { medicationConditions, ...wordingOnly } = original;
    try {
      registerAdviceLocaleAdapter(wordingOnly);
      expect(getAdviceLocaleAdapter("en").medicationConditions).toBe(medicationConditions);
      const parsed = parseSig("Take 1 tablet only if SBP is no greater than 100 mmHg");
      expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.condition)
        .toMatchObject({ kind: "measurement", name: "sbp", operation: "le", value: 100 });
    } finally { registerAdviceLocaleAdapter(original); }
  });

  it.each(["imyu", "gimyu"])("keeps multiline provider anchors at the selected origin (%s)", flags => {
    const original = getAdviceLocaleAdapter("en");
    const guardLead = new RegExp("unless$", flags);
    const cue = new RegExp("except$", flags);
    try {
      registerAdviceLocaleAdapter({ ...original, medicationConditions: {
        ...original.medicationConditions!, guardLead,
        calendar: { ...original.medicationConditions!.calendar, cue }
      } });
      const features = getAdviceLocaleAdapter("en").medicationConditions!;
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(features.guardLead.test("unless\ndizzy")).toBe(true);
        expect(features.guardLead.test("later\nunless")).toBe(false);
        expect(features.calendar.startCue?.exec("except\nMondays")?.index).toBe(0);
        expect(features.calendar.startCue?.exec("later\nexcept")?.index).not.toBe(0);
      }
      expect(guardLead.lastIndex).toBe(0);
      expect(cue.lastIndex).toBe(0);
    } finally { registerAdviceLocaleAdapter(original); }
  });
  it.each(["giu", "giyu"])("keeps single guard lead matching stateless with %s", flags => {
    const original = getAdviceLocaleAdapter("en");
    const guardLead = new RegExp("\\bunless\\b", flags);
    try {
      registerAdviceLocaleAdapter({ ...original, medicationConditions: {
        ...original.medicationConditions!, guardLead
      } });
      const features = getAdviceLocaleAdapter("en").medicationConditions!;
      for (let attempt = 0; attempt < 3; attempt++) {
        expect(medicationGuardLeadLexeme("Unless dizzy", false, features))
          .toEqual({ start: 0, end: 6, marker: "unless" });
        if (flags.includes("y")) {
          expect(medicationGuardLeadLexeme("later Unless dizzy", false, features)).toBeUndefined();
        }
      }
      expect(guardLead.lastIndex).toBe(0);
    } finally { registerAdviceLocaleAdapter(original); }
  });

  it("keeps global source admission repeatable through public parsing and interchange", () => {
    const original = getAdviceLocaleAdapter("en");
    const source = "Take 1 tablet if glucose > 180";
    const expected = parseSig(source);
    const sourceCue = /\bif\b/giu;
    try {
      registerAdviceLocaleAdapter({ ...original, medicationConditions: {
        ...original.medicationConditions!, sourceCue
      } });
      for (let attempt = 0; attempt < 3; attempt++) {
        const parsed = parseSig(source);
        expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.condition)
          .toMatchObject({ kind: "measurement", name: "glucose", operation: "gt", value: 180 });
        expect(parsed.fhirNext).toEqual(expected.fhirNext);
        expect(toFhirR5Dosages(parsed.fhirNext))
          .toEqual(toFhirR5Dosages(expected.fhirNext));
      }
      expect(sourceCue.lastIndex).toBe(0);
      expect(parseSig("Take 1 tablet daily").meta.canonical.clauses[0].clinicalAdjuncts).toBeUndefined();
    } finally { registerAdviceLocaleAdapter(original); }
  });
});

describe("registered cycle readers own no shared cursor", () => {
  it.each(["giu", "giyu"])("retains the finite calendar with %s readers", flags => {
    const stock = getAdviceLocaleAdapter("en"), features = stock.medicationConditions!;
    const cycle = features.calendar.cycle!;
    const cue = new RegExp(cycle.cue.source, flags);
    const startLead = new RegExp(cycle.startLead.source, flags);
    const repeatCount = new RegExp(cycle.repeatCount.source, flags);
    const expected = [
      "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20",
      "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25",
      "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18",
      "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23",
      "2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15",
      "2027-01-16", "2027-01-17", "2027-01-18", "2027-01-19", "2027-01-20"
    ];
    try {
      registerAdviceLocaleAdapter({ ...stock, medicationConditions: { ...features,
        calendar: { ...features.calendar, cycle: { ...cycle, cue, startLead, repeatCount } }
      } });
      for (let attempt = 0; attempt < 3; attempt++) {
        const parsed = parseSig("1 cap PV HS on days 16-25 of every 28-day cycle starting 2026-11-01 for 3 cycles",
          { locale: "en" });
        for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext])
          expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].timing?.event).toEqual(expected);
      }
      expect([cue.lastIndex, startLead.lastIndex, repeatCount.lastIndex]).toEqual([0, 0, 0]);
    } finally { registerAdviceLocaleAdapter(stock); }
  });
});

describe("reviewb03 registered action wording", () => {
  it("preserves selected labels while stock labels keep their language-owned modal casing", () => {
    const english = getInstructionActionLocaleAdapter("en"), previous = getInstructionActionLocaleAdapter("qv");
    const cause = getMedicationInstructionAction("cause")!, cover = getMedicationInstructionAction("cover")!;
    registerInstructionActionLocaleAdapter({ ...english, locale: "qv" });
    try {
      const options = { instructionActionMap: {
        cause: { ...cause, i18n: { ...cause.i18n, en: "CAUSE", qv: "CAUSE" } },
        cover: { ...cover, i18n: { ...cover.i18n, en: "COVER", qv: "COVER" } }
      } };
      for (const modal of ["Should", "Must", "May", "Might", "Can", "Could"]) {
        const source = modal + " cause dizziness.";
        const stock = parseInstructionActions(source)[0];
        const selected = parseInstructionActions(source, 0, options)[0];
        expect(realizeInstructionAction(stock, "en")).toBe(modal + " cause dizziness");
        for (const locale of ["en", "qv"])
          expect(realizeInstructionAction(selected, locale)).toBe(modal + " CAUSE dizziness");
      }
      const source = "Do not cover the patch.";
      const selected = parseInstructionActions(source, 0, options)[0];
      expect(realizeInstructionAction(parseInstructionActions(source)[0], "en")).toBe("Do not cover patch");
      for (const locale of ["en", "qv"])
        expect(realizeInstructionAction(selected, locale)).toBe("Do not COVER patch");
      expect(realizeInstructionAction(parseInstructionActions("Cause dizziness.")[0], "en")).toBe("Causes dizziness");
    } finally { registerInstructionActionLocaleAdapter({ ...previous, locale: "qv" }); }
  });

  it("retains complete modality wording supplied by the registered provider", () => {
    const english = getInstructionActionLocaleAdapter("en"), previous = getInstructionActionLocaleAdapter("qv");
    const cause = getMedicationInstructionAction("cause")!;
    const calls: string[] = [];
    registerInstructionActionLocaleAdapter({ ...english, locale: "qv",
      applyPositiveModality(text, frame) {
        if (!frame.modality) return text;
        calls.push(text);
        return "PROVIDER " + text;
      }
    });
    try {
      const parsed = parseSig("Take 1 tablet daily. Might cause dizziness.", {
        locale: "en", instructionActionMap: { cause: { ...cause, i18n: { ...cause.i18n, qv: "CAUSE" } } }
      });
      expect(calls).toContain("CAUSE dizziness");
      for (const rows of [parsed.fhir[0].additionalInstruction, parsed.fhirNext.step![0].component[0].additionalInstruction,
        toFhirR5Dosages(JSON.parse(JSON.stringify(parsed.fhirNext)))[0].additionalInstruction]) {
        expect(getPrimitiveTranslation(rows?.[0]._text, "qv")).toBe("PROVIDER CAUSE dizziness");
      }
    } finally { registerInstructionActionLocaleAdapter({ ...previous, locale: "qv" }); }
  });
});


describe("selected lexer provider fallback", () => {
  const source = "Take 1 tablet horlo 08:00/20:00";
  const locale = "qf-Clinic";
  const clocks = ["08:00:00", "20:00:00"];
  const registerClockProvider = () => {
    const english = getMedicationLexerLocalePack("en")!;
    registerMedicationLexerLocalePack({ ...english, locale: "qf",
      apply: (tokens, input) => english.apply(tokens.map(token =>
        token.lower === "horlo" ? { ...token, canonical: "at" } : token), input)
    });
  };

  it("uses an explicitly selected provider before compact clock folding without a detector", () => {
    registerClockProvider();
    expect(inferMedicationLocale(source)).toBe("en");
    const tokens = lexInput(source, { locale });
    expect(tokens.filter(token => token.kind === LexKind.TimeLike).map(token => token.original))
      .toEqual(["08:00", "20:00"]);
    expect(tokens.find(token => token.original === "horlo")?.canonical).toBe("at");
    for (const token of tokens) expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
  });

  it("keeps the selected clock list under one planner owner and lexical pass", () => {
    registerClockProvider();
    const plan = planBoundaries(source, { locale });
    expect(plan.metrics.lexicalPasses).toBe(1);
    expect(plan.segments).toHaveLength(1);
    expect(plan.claims.filter(claim => claim.kind === "clock-list").map(claim => source.slice(claim.start, claim.end)))
      .toEqual(["08:00/20:00"]);
  });

  it("threads selected recognition into raw HPSG and projected clause entry points", () => {
    registerClockProvider();
    expect(parseClauseSign(source, { locale })?.synsem.head.schedule?.timeOfDay).toEqual(clocks);
    const clause = parseClauseState(source, { locale }).primaryClause;
    expect(clause.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(clause.schedule?.timeOfDay).toEqual(clocks);
  });

  it("retains both administrations in the public parse and sibling wire projections", () => {
    registerClockProvider();
    const parsed = parseSig(source, { locale });
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toEqual(clocks);
    expect(parsed.fhirNext.step[0].component[0].timing?.repeat?.timeOfDay).toEqual(clocks);
    expect(parsed.meta.canonical.course!.stages[0].administrations[0].schedule?.recurrence?.clocks).toEqual(clocks);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it.each(["en", locale])("preserves detected Thai recognition with explicit rendering locale %s", selected => {
    registerClockProvider();
    const thai = "รับประทาน 1 เม็ด เวลา 08.00/20.00";
    expect(inferMedicationLocale(thai, selected)).toBe("th");
    const parsed = parseSig(thai, { locale: selected });
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toEqual(clocks);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("keeps default English recognition and a selected-provider medication fraction", () => {
    registerClockProvider();
    expect(parseSig("Take 1 tablet at 08:00/20:00").fhir[0].timing?.repeat?.timeOfDay).toEqual(clocks);
    const parsed = parseSig("Take 1/2 tablet daily", { locale });
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 0.5, unit: "tab" });
    expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toBeUndefined();
    expect(parsed.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  });
});


describe("selected provider action entry", () => {
  const locale = "qg-Clinic";
  const registerActionProvider = () => {
    const english = getMedicationLexerLocalePack("en")!;
    registerMedicationLexerLocalePack({ ...english, locale: "qg",
      apply: (tokens, input) => english.apply(tokens.map(token =>
        token.lower === "qshake" ? { ...token, canonical: "shake" } : token), input)
    });
  };

  it("retains selected action meaning, its container and original source offsets", () => {
    registerActionProvider();
    const source = "qshake bottle", baseOffset = 17;
    expect(inferMedicationLocale(source)).toBe("en");
    const frames = parseInstructionActions(source, baseOffset, { locale });
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ predicate: { lemma: "shake" }, force: AdviceForce.Sequence,
      sourceText: source, span: { start: baseOffset, end: baseOffset + source.length } });
    expect(frames[0].polarity).toBeUndefined();
    expect(frames[0].args[0]).toMatchObject({ role: AdviceArgumentRole.Container, text: "bottle",
      coding: { system: "http://snomed.info/sct", code: "68276009" } });
  });

  it("keeps provider selection local while retaining ordinary negation and detected Thai", () => {
    registerActionProvider();
    expect(parseInstructionActions("qshake bottle", 0, { locale: "en" })).toEqual([]);
    expect(parseInstructionActions("Do not shake bottle", 0, { locale }))
      .toMatchObject([{ predicate: { lemma: "shake" }, polarity: "negate" }]);
    const thai = "ห้ามเคี้ยวแคปซูล";
    expect(parseInstructionActions(thai, 0, { locale }))
      .toMatchObject([{ predicate: { lemma: "chew" }, polarity: "negate", sourceText: thai }]);
  });
});

describe("inherited header and registered advice prefixes", () => {
  it.each([false, true])("retains inherited header translations with exact label precedence=%s", exact => {
    const translation = (lang: string, text: string) => ({
      url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [
        { url: "lang", valueCode: lang }, { url: "content", valueString: text }
      ]
    });
    const input: FhirR6DosageInstruction = { renderedInstruction: "Base clinician instructions.",
      _renderedInstruction: { extension: [
        translation("th", "คำแนะนำของแพทย์"),
        ...(exact ? [translation("clinic-label", "Selected clinic instructions.")] : [])
      ] }, step: [] };
    const before = JSON.stringify(input), options = { i18n: { locale: "clinic-label", inherit: "th" } };
    const expected = exact ? "Selected clinic instructions." : "คำแนะนำของแพทย์";
    expect(fromFhir(input, options).longText).toContain(expected);
    expect(formatCanonicalCourse(importCanonicalCourse(input), "long", options)).toContain(expected);
    expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext._renderedInstruction).toEqual(input._renderedInstruction);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("uses provider canonical prefix facts while retaining actual action spans", () => {
    const original = getMedicationLexerLocalePack("en")!;
    const input = "kindlyx do not crush or chew", offset = 11;
    try {
      registerMedicationLexerLocalePack({ ...original, apply(tokens, source) {
        return original.apply(tokens, source).map(token => token.lower === "kindlyx"
          ? { ...token, canonical: "please" } : token);
      } });
      const rows = parseAdditionalInstructions(input, { start: offset, end: offset + input.length });
      expect(rows.flatMap(row => row.frames).map(frame => frame.predicate.lemma)).toEqual(["crush", "chew"]);
      for (const frame of rows.flatMap(row => row.frames)) {
        expect(frame.polarity).toBe("negate");
        expect(input.slice(frame.span.start - offset, frame.span.end - offset)).toBe(frame.sourceText);
      }
      expect(rows[0].frames[0].span.start).toBe(offset + "kindlyx ".length);
      for (const source of ["please do not crush or chew", "do not crush or chew"])
        expect(parseAdditionalInstructions(source, { start: 0, end: source.length })
          .flatMap(row => row.frames).map(frame => frame.predicate.lemma)).toEqual(["crush", "chew"]);
    } finally { registerMedicationLexerLocalePack(original); }
  });
});

describe("registered modal advice wording authority", () => {
  it.each([
    { prefix: "Cannot", modality: "can" }, { prefix: "Couldn't", modality: "could" }
  ])("keeps the provider complete advice realization beside $prefix", ({ prefix, modality }) => {
    const parsed = parseSig("Take 1 tablet daily. " + prefix + " crush the tablet.");
    const input = JSON.parse(JSON.stringify(parsed.fhirNext));
    const before = JSON.stringify(input), original = getAdviceLocaleAdapter("th");
    let calls = 0;
    try {
      registerAdviceLocaleAdapter({ ...original, realize(context) {
        if (context.frame.modality === modality) {
          calls++;
          return "คำแนะนำตามคลินิก";
        }
        return original.realize(context);
      } });
      const display = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(display).toContain("คำแนะนำตามคลินิก");
      expect(display.split("คำแนะนำตามคลินิก")).toHaveLength(2);
      expect(display).not.toContain("ไม่สามารถบด");
      expect(calls).toBeGreaterThan(0);
      expect(JSON.stringify(input)).toBe(before);
    } finally { registerAdviceLocaleAdapter(original); }
  });
});


describe("FULL621621 retained locale and anatomical scope", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (source: FhirR6DosageInstruction) => [
    importCanonicalCourse(source), fresh(toFhirR5Dosages(source)), fresh(source)
  ];
  const parsedViews = (parsed: ReturnType<typeof parseSig>) => [
    parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
  ];
  const wording = (input: Parameters<typeof formatSig>[0], options: FormatOptions) =>
    (["short", "long"] as const).map(style => formatSig(input, style, { ...options, realizationMode: "normalized" }));
  const unitWire = (): FhirR6DosageInstruction => ({ step: [{ component: [{
    method: { text: "Apply" },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "patch",
      _unit: withPrimitiveTranslation(withPrimitiveTranslation(withPrimitiveTranslation(
        { id: "selected-unit" }, "en-US", "US clinic patch"), "en-GB", "British clinic patch"), "th", "แผ่น") } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
  }] }] });
  const routeWire = (): FhirR6DosageInstruction => ({ step: [{ component: [{
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    route: { text: "ทางปากด้วยกระบอกที่ให้มา",
      _text: withPrimitiveTranslation(withPrimitiveTranslation(withPrimitiveTranslation(
        { id: "selected-route" }, "en-US", "Oral route using the supplied US syringe"),
        "en-GB", "Oral route using the supplied British syringe"), "th", "ทางปากด้วยกระบอกที่ให้มา"),
      coding: [{ system: "http://snomed.info/sct", code: "26643006", display: "Oral route" }] },
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
  }] }] });
  it.each([
    ["requested regional", { locale: "en-GB" }, "British clinic patch"],
    ["inherited", { locale: "en", i18n: { inherit: "th" } }, "แผ่น"],
    ["explicit regional override", { locale: "en", i18n: { inherit: "th", locale: "en-GB" } }, "British clinic patch"]
  ] as const)("retains the complete selected dose-unit locale: %s", (_name, options, expected) => {
    const source = unitWire(), sourceBefore = structuredClone(source), optionsBefore = structuredClone(options);
    for (const input of views(source)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      for (const text of wording(input, options)) expect(text).toContain(expected);
      expect(course.stages[0].administrations[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "patch" });
      expect(course.stages[0].administrations[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(input).toStrictEqual(before);
    }
    expect(source).toStrictEqual(sourceBefore); expect(options).toStrictEqual(optionsBefore);
  });
  it.each([
    ["inherited", { locale: "en", i18n: { inherit: "th" } }, "ทางปากด้วยกระบอกที่ให้มา"],
    ["explicit regional override", { locale: "en", i18n: { inherit: "th", locale: "en-GB" } }, "Oral route using the supplied British syringe"],
    ["explicit Thai", { locale: "th" }, "ทางปากด้วยกระบอกที่ให้มา"]
  ] as const)("retains the complete selected route locale: %s", (_name, options, expected) => {
    const source = routeWire(), sourceBefore = structuredClone(source), optionsBefore = structuredClone(options);
    for (const input of views(source)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      for (const text of wording(input, options)) expect(text).toContain(expected);
      expect(course.stages[0].administrations[0].route?.coding?.[0].code).toBe("26643006");
      expect(course.stages[0].administrations[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(input).toStrictEqual(before);
    }
    expect(source).toStrictEqual(sourceBefore); expect(options).toStrictEqual(optionsBefore);
  });
  it.each([
    ["inherited left", "Instill 1 drop into the left eye daily", "left eye", "eye", "left eye"],
    ["already complete label", "Instill 1 drop into the left eye daily", "left eye", "left eye", "left eye"],
    ["unqualified selection", "Instill 1 drop into the eye daily", "eye", "eye", "eye"]
  ] as const)("retains source laterality with whole provider wording: %s", (_name, source, canonical, label, expected) => {
    const resolution = { text: "eye", coding: { system: "http://snomed.info/sct", code: "81745001" }, i18n: { en: label } };
    const options: ParseOptions = { siteCodeSelections: { canonical, resolution } }, before = structuredClone(options);
    const parsed = parseSig(source, options);
    for (const input of parsedViews(parsed)) {
      const saved = structuredClone(input);
      for (const text of wording(input, { locale: "en" })) {
        expect(text).toContain(expected);
        expect(text).not.toContain("left left");
        if (canonical === "eye") expect(text).not.toMatch(/\bleft\b|\bright\b/iu);
      }
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts![0].quantity)
        .toMatchObject({ value: 1 });
      expect(input).toStrictEqual(saved);
    }
    expect(options).toStrictEqual(before);
  });
  it("retains inherited laterality from an asynchronous Site resolver", async () => {
    const resolution = { text: "eye", coding: { system: "http://snomed.info/sct", code: "81745001" }, i18n: { en: "eye" } };
    const saved = structuredClone(resolution), calls: unknown[] = [];
    const parsed = await parseSigAsync("Instill 1 drop into the left eye daily", {
      siteCodeResolvers: [async request => { calls.push(structuredClone(request)); return resolution; }]
    });
    expect(calls.length).toBeGreaterThan(0);
    for (const input of parsedViews(parsed))
      for (const text of wording(input, { locale: "en" })) expect(text).toContain("left eye");
    for (const input of parsedViews(parsed))
      expect(importCanonicalCourse(input).stages[0].administrations[0].target?.coding)
        .toContainEqual(expect.objectContaining({ system: "http://snomed.info/sct", code: "81745001" }));
    expect(resolution).toStrictEqual(saved);
  });
  it.each([
    ["only", "Apply to left knee only", true],
    ["bare", "Apply to left knee", false]
  ] as const)("retains the selected anatomical nominal qualifier: %s", (_name, source, qualified) => {
    const parsed = parseSig(source);
    for (const input of parsedViews(parsed)) {
      const before = structuredClone(input);
      for (const text of wording(input, { locale: "en" })) {
        expect(text).toContain("left knee");
        if (qualified) expect(text).toMatch(/\b(?:left knee only|only (?:the )?left knee)\b/iu);
        else expect(text).not.toMatch(/\bonly\b/iu);
      }
      expect(input).toStrictEqual(before);
    }
  });
  it("retains a provider's complete qualified Site wording exactly once", () => {
    const parsed = parseSig("Apply to left knee only", { siteCodeSelections: { canonical: "left knee",
      resolution: { text: "left knee", coding: { system: "http://snomed.info/sct", code: "82169009" },
        i18n: { en: "left knee only" } } } });
    for (const input of parsedViews(parsed))
      for (const text of wording(input, { locale: "en" })) {
        expect(text).toContain("left knee only");
        expect(text.match(/\bonly\b/giu)).toHaveLength(1);
      }
  });
  it("retains only beside an unqualified selected provider translation", () => {
    const parsed = parseSig("Apply to left knee only", { siteCodeSelections: { canonical: "left knee",
      resolution: { text: "left knee", coding: { system: "http://snomed.info/sct", code: "82169009" },
        i18n: { en: "left knee", th: "เข่าซ้าย" } } } });
    for (const input of parsedViews(parsed)) {
      const saved = structuredClone(input);
      for (const text of wording(input, { locale: "en" }))
        expect(text).toMatch(/\b(?:left knee only|only (?:the )?left knee)\b/iu);
      expect(input).toStrictEqual(saved);
    }
  });
});


describe("FULL621755 complete Site locale and fresh boundary ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (parsed: ReturnType<typeof parseSig>) => [
    parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
  ];
  it.each([
    ["broader", "eye", "left eye"],
    ["complete", "left eye", "left eye"],
    ["qualified", "left eye only", "left eye only"],
    ["opaque", "the supplied ocular target", "the supplied ocular target"]
  ] as const)("keeps selected regional Site wording and inherited side: %s", (_name, label, expected) => {
    const options: ParseOptions = { siteCodeSelections: { canonical: "left eye", resolution: {
      text: "left eye", coding: { system: "http://snomed.info/sct", code: "81745001" },
      i18n: { "en-GB": label }
    } } };
    const savedOptions = structuredClone(options);
    const parsed = parseSig("Instill 1 drop into the left eye daily", options);
    for (const input of views(parsed)) {
      const before = structuredClone(input);
      const text = formatSig(input, "long", { locale: "en-GB", realizationMode: "normalized" });
      expect(text).toContain(expected);
      expect(text).not.toContain("left left");
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity.value).toBe(1);
      expect(input).toStrictEqual(before);
    }
    expect(options).toStrictEqual(savedOptions);
  });

  it.each([false, true])("preserves a whole-event code=%s boundary through fresh wire import", coded => {
    const options: ParseOptions = { instructionConceptMap: { "postoperative physiotherapy": {
      code: "postoperative-physiotherapy", role: AdviceArgumentRole.Activity, display: "postoperative physiotherapy",
      i18n: { en: "postoperative physiotherapy", th: "กายภาพบำบัดหลังผ่าตัด" },
      ...(coded ? { coding: { system: "urn:clinic:activity", code: "postoperative-physiotherapy" } } : {
        components: [
          { role: "head", text: "physiotherapy", coding: { system: "urn:clinic:activity", code: "physiotherapy" } },
          { role: "qualifier", text: "postoperative" }
        ]
      })
    } } };
    const savedOptions = structuredClone(options);
    const parsed = parseSig("Take 1 tablet every 6 hours until postoperative physiotherapy", options);
    for (const input of views(parsed)) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      const end = course.stages[0].administrations[0].phaseEnd;
      expect(end).toMatchObject({ anchor: "coded-event",
        description: "until postoperative physiotherapy" });
      expect(end?.contextCode?.text).toBe("postoperative physiotherapy");
      expect(end?.contextCode?.coding?.some(value => value.code)).toBe(coded || undefined);
      if (coded) expect(end?.contextCode?.coding).toContainEqual(expect.objectContaining({
        system: "urn:clinic:activity", code: "postoperative-physiotherapy"
      }));
      else expect(end?.contextCode?.coding).toBeUndefined();
      expect(course.stages[0].administrations[0].amounts?.[0].quantity.value).toBe(1);
      expect(input).toStrictEqual(saved);
    }
    expect(options).toStrictEqual(savedOptions);
  });

  it("retains an explicit per-call dose label for a labels-only locale", () => {
    const locale = "x-621755-labels";
    const labels = { tab: { short: "registered-tab", long: "registered tablet" } };
    registerSigLocalization({ locale, doseUnitLabels: labels });
    const override = { tab: { short: "selected-tab", long: "selected tablet" } };
    const config = { doseUnitLabels: override }, before = structuredClone(config);
    expect(resolveSigLocalization(locale, config)?.doseUnitLabels).toBe(override);
    expect(resolveSigLocalization(locale, config)?.doseUnitLabels?.tab)
      .toEqual({ short: "selected-tab", long: "selected tablet" });
    expect(config).toStrictEqual(before);
    expect(resolveSigLocalization(locale)?.doseUnitLabels).toBe(labels);
  });
});


describe("FULL621954 complete locale wording and audit", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const wireViews = (row: FhirDosage) => [
    importCanonicalCourse(fresh([row])), fresh([row]), fresh(toDosageDetails([fresh(row)]))
  ];
  const base = (): FhirDosage => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
  });
  const weekdayRow = (): FhirDosage => ({
    ...base(), maxDosePerAdministration: { value: 2, unit: "tab" },
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"],
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday, FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday] } },
    extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
      extension: [{ url: "day", valueCode: "sat" }, { url: "day", valueCode: "sun" }] }],
    modifierExtension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-conditional-dose",
      extension: [{ url: "predicate", extension: [
        { url: "kind", valueCode: "measurement" }, { url: "name", valueString: "sbp" },
        { url: "operation", valueCode: "gt" }, { url: "value", valueDecimal: 100 },
        { url: "text", valueString: "SBP > 100" }
      ] }] }]
  });

  // Compact defaults state the dose without a verb. Long defaults must direct its use.
  function expectAffirmativeDose(text: string, locale: "en" | "th", style: "short" | "long") {
    if (locale === "en") {
      expect(text).toMatch(style === "long" ? /^(?:use|take)\s+1\s+tablet\b/iu : /^1\s+tab\b/iu);
      expect(text).not.toMatch(/\b(?:no|not|hold|omit|skip|avoid|unless|never|withhold)\b|n['’]t\b/iu);
    } else {
      expect(text).toMatch(style === "long" ? /^(?:ใช้|รับประทาน)(?:ครั้งละ)?\s*1\s*เม็ด/u : /^1\s*เม็ด/u);
      expect(text).not.toMatch(/ไม่|งด|ห้าม|เว้นแต่|อย่า/u);
    }
  }

  it.each(["en", "th"] as const)("provides complete weekday and cap defaults inside a long callback in %s", locale => {
    for (const input of wireViews(weekdayRow())) {
      const before = structuredClone(input);
      const plainShort = formatSig(input, "short", { locale, realizationMode: "roundtrip" });
      const plainLong = formatSig(input, "long", { locale, realizationMode: "roundtrip" });
      expectAffirmativeDose(plainShort, locale, "short");
      expectAffirmativeDose(plainLong, locale, "long");
      let calls = 0, selected: Parameters<NonNullable<NonNullable<FormatOptions["i18n"]>["formatLong"]>>[0] | undefined;
      const actual = formatSig(input, "long", { locale, realizationMode: "roundtrip",
        i18n: { formatLong(context) {
          calls++; selected = context;
          expect(context.defaultText).toBe(plainLong);
          expect(context.formatDefault("long")).toBe(plainLong);
          const short = context.formatDefault("short");
          expect(context.formatDefault("short")).toBe(short);
          expect(short).toContain(locale === "th" ? "ยกเว้น" : "except");
          expect(short).toContain(locale === "th" ? "เสาร์" : "Saturday");
          expect(short).toContain(locale === "th" ? "อาทิตย์" : "Sunday");
          expect(short).toContain("100"); expect(short).toContain("2");
          expect(short).toMatch(locale === "th"
            ? /สูงสุดต่อครั้ง:\s*2\s*เม็ด(?:\s|[.;]|$)/u
            : /maximum per administration:\s*2\s+(?:tab|tablets?)(?:\s|[.;]|$)/iu);
          expect(short).toBe(plainShort);
          return short;
        } } });
      expect(calls).toBe(1);
      expect(actual).toBe(selected!.formatDefault("short"));
      expect(selected!.clause.dose?.value).toBe(1);
      expect(selected!.clause.clinicalAdjuncts?.excludedWeekdays).toEqual(["sat", "sun"]);
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.frequency).toBe(1);
      expect(input).toStrictEqual(before);
    }
  });


  it.each(["en", "th"] as const)("FULL622901 keeps the exact affirmative SBP guard in every callback default in %s", locale => {
    const guard = locale === "en"
      ? /\b(?:if|when)\s+(?:systolic\s+(?:BP|blood pressure)|SBP)\s*(?:is\s+)?(?:>|over|above|greater\s+than)\s*100(?=\s*(?:except Saturday and Sunday\s*)?(?:[;.]|$)(?!\d))/iu
      : /(?:เมื่อ|ถ้า)\s*(?:SBP|ความดัน(?:โลหิต)?(?:ตัวบน|ซิสโตลิก))\s*(?:>|มากกว่า)\s*100(?=\s*(?:ยกเว้นวันเสาร์\s*และ\s*วันอาทิตย์\s*)?(?:[;.]|$)(?!\d))/u;
    const positive = locale === "en" ? "if SBP > 100" : "เมื่อ SBP > 100";
    expect(positive).toMatch(guard);
    expect(positive.replace("100", "1000")).not.toMatch(guard);
    expect(positive + (locale === "en" ? " and below 150" : " และต่ำกว่า 150")).not.toMatch(guard);
    expect(locale === "en" ? "if SBP is not over 100" : "เมื่อ SBP ไม่มากกว่า 100").not.toMatch(guard);
    for (const input of wireViews(weekdayRow())) {
      const before = structuredClone(input); let calls = 0;
      const result = formatSig(input, "long", { locale, realizationMode: "roundtrip",
        i18n: { formatLong(context) {
          calls++;
          const defaults = [context.defaultText, context.formatDefault("long"), context.formatDefault("short")];
          for (const [index, text] of defaults.entries()) {
            expectAffirmativeDose(text, locale, index === 2 ? "short" : "long");
            expect(text).toMatch(guard);
            expect(text).toMatch(locale === "en"
              ? /maximum per administration:\s*2\s+(?:tab|tablets?)(?:\s|[.;]|$)/iu
              : /สูงสุดต่อครั้ง:\s*2\s*เม็ด(?:\s|[.;]|$)/u);
          }
          return context.formatDefault("short");
        } } });
      expect(calls).toBe(1); expect(result).toMatch(guard);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["", "Clinic-selected complete instruction."])("leaves the weekday callback's complete return unchanged: %j", output => {
    for (const input of wireViews(weekdayRow())) {
      const before = structuredClone(input);
      for (const style of ["short", "long"] as const) {
        let calls = 0;
        const callback = (context: Parameters<NonNullable<NonNullable<FormatOptions["i18n"]>["formatLong"]>>[0] |
          Parameters<NonNullable<NonNullable<FormatOptions["i18n"]>["formatShort"]>>[0]) => {
          calls++;
          expect(context.formatDefault("short")).toContain("except Saturday and Sunday");
          expect(context.formatDefault("long")).toContain("except Saturday and Sunday");
          return output;
        };
        const options: FormatOptions = { locale: "en", realizationMode: "roundtrip",
          i18n: style === "short" ? { formatShort: callback } : { formatLong: callback } };
        expect(formatSig(input, style, options)).toBe(output); expect(calls).toBe(1);
      }
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["label-only", "translated-label", "whole-text", "stock-alias"] as const)(
    "keeps route Coding wording separate from the complete concept: %s", mode => {
      const route = { ...(mode === "whole-text" ? { text: "Clinic-selected oral instruction" } : {}),
        coding: [{ system: "http://snomed.info/sct", code: "26643006",
          display: mode === "stock-alias" ? "oral" : "Voie orale",
          ...(mode === "translated-label" ? { _display: withPrimitiveTranslation({ id: "route-label" }, "en", "Oral route using the supplied syringe") } : {}),
          extension: [{ url: "urn:clinic:route-proof", valueString: "retain route metadata" }] }] };
      for (const input of wireViews({ ...base(), route })) {
        const before = structuredClone(input);
        const short = formatSig(input, "short", { locale: "en" });
        const long = formatSig(input, "long", { locale: "en" });
        if (mode === "whole-text") {
          expect(short).toContain(route.text); expect(long).toContain(route.text);
        } else {
          expect(short).toContain("PO"); expect(long).toContain("orally");
          if (mode === "label-only") { expect(short).toContain("Voie orale"); expect(long).toContain("Voie orale"); }
          if (mode === "translated-label") {
            expect(short).toContain("Oral route using the supplied syringe");
            expect(long).toContain("Oral route using the supplied syringe");
          }
        }
        expect(importCanonicalCourse(input).stages[0].administrations[0].route).toEqual(route);
        expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0].route).toEqual(route);
        expect(input).toStrictEqual(before);
      }
    });

  it.each([
    ["lozenges", false], ["pessaries", false], ["lozenge", false], ["tablets", false],
    ["เม็ด", true], ["clinic-unit", true]
  ] as const)("audits the retained English dose-unit inflection %s", (unit, expected) => {
    for (const input of wireViews({ ...base(), doseAndRate: [{ doseQuantity: { value: 2, unit } }] })) {
      const before = structuredClone(input);
      expect(hasUntranslatedText(input, "en")).toBe(expected);
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts![0].quantity)
        .toMatchObject({ value: 2, unit });
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["vocabulary", "selection", "resolver", "async resolver"] as const)(
    "keeps complete wound itching ahead of a generic Coding translation from %s", async provider => {
      const resolution = { text: "Wound itching",
        coding: { system: "http://snomed.info/sct", code: "418363000", display: "Itching of skin",
          i18n: { en: "itching", th: "อาการคันตามคำของคลินิก" } } };
      const saved = structuredClone(resolution), calls: unknown[] = [];
      const resolver = (request: unknown) => { calls.push(request); return resolution; };
      const options: ParseOptions = { ...(provider === "vocabulary" ? { prnReasonMap: { "wound itching": resolution } }
        : provider === "selection" ? { prnReasonSelections: { text: "wound itching", resolution } }
        : { prnReasonResolvers: provider === "async resolver" ? async request => resolver(request) : resolver }) };
      const parsed = provider === "async resolver"
        ? await parseSigAsync("1 tab PO daily prn wound itching", options)
        : parseSig("1 tab PO daily prn wound itching", options);
      if (provider.includes("resolver")) expect(calls.length).toBeGreaterThan(0);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const before = structuredClone(input);
        for (const style of ["short", "long"] as const) {
          expect(formatSig(input, style, { locale: "th" })).toContain("คันแผล");
          expect(formatSig(input, style, { locale: "th" })).not.toContain("อาการคันตามคำของคลินิก");
        }
        const reason = importCanonicalCourse(input).stages[0].administrations[0].syntax!.prn!.reasons![0];
        expect(reason.coding).toMatchObject({ system: "http://snomed.info/sct", code: "418363000" });
        expect(input).toStrictEqual(before);
      }
      expect(resolution).toStrictEqual(saved);
    });

  it.each([
    ["minutes", true, false], ["min", false, false], ["นาที", false, true]
  ] as const)("audits the retained occurrence-duration endpoint label %s", (unit, thaiAudit, englishAudit) => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 5, unit: "mg" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
        extension: [{ url: "urn:ezmedicationinput:StructureDefinition:timing-administration-duration",
          valueRange: { low: { value: 30, unit, code: "min", system: "http://unitsofmeasure.org", id: "duration-low" },
            high: { value: 60, unit, code: "min", system: "http://unitsofmeasure.org", id: "duration-high" } } }] } }
    }] }] };
    for (const input of [importCanonicalCourse(fresh(source)), fresh(toFhirR5Dosages(source)), fresh(source)]) {
      const before = structuredClone(input);
      expect(formatSig(input, "short", { locale: "th" })).toContain("30" + unit + "-60" + unit);
      expect(hasUntranslatedText(input, "th")).toBe(thaiAudit);
      expect(hasUntranslatedText(input, "en")).toBe(englishAudit);
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.occurrenceDurationRange)
        .toMatchObject({ low: { value: 30, unit, code: "min", id: "duration-low" },
          high: { value: 60, unit, code: "min", id: "duration-high" } });
      expect(input).toStrictEqual(before);
    }
  });
});


describe("FULL621954 retained duration primitive metadata", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    ["minutes", "en", "th", "นาที"],
    ["นาที", "th", "en", "minutes"],
    ["clinic minutes", "en", "th", "นาทีคลินิก"],
    ["นาทีคลินิก", "th", "en", "clinic minutes"]
  ] as const)("audits the displayed duration label %s without borrowing its unused translation",
    (unit, sourceLocale, targetLocale, translation) => {
      const primitive = withPrimitiveLanguage(withPrimitiveTranslation({
        id: "duration-unit", extension: [{ url: "urn:clinic:unit-note", valueString: "retained" }]
      }, targetLocale, translation), sourceLocale);
      const source: FhirR6DosageInstruction = { step: [{ component: [{
        doseAndRate: [{ doseQuantity: { value: 5, unit: "mg" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
          extension: [{ url: "urn:ezmedicationinput:StructureDefinition:timing-administration-duration",
            valueRange: { id: "duration-range", low: {
              value: 30, unit, code: "min", system: "http://unitsofmeasure.org", id: "duration-low", _unit: primitive
            }, high: {
              value: 60, unit, code: "min", system: "http://unitsofmeasure.org", id: "duration-high", _unit: primitive
            } } }] } }
      }] }] };
      const savedSource = structuredClone(source);
      for (const input of [importCanonicalCourse(fresh(source)), fresh(toFhirR5Dosages(source)), fresh(source)]) {
        const before = structuredClone(input);
        // Check the label actually selected for each reader. The source
        // language uses the original units, the target uses the whole translation.
        expect(formatSig(input, "short", { locale: sourceLocale })).toContain("30" + unit + "-60" + unit);
        expect(formatSig(input, "short", { locale: targetLocale })).toContain("30" + translation + "-60" + translation);
        expect(hasUntranslatedText(input, targetLocale)).toBe(false);
        expect(hasUntranslatedText(input, sourceLocale)).toBe(false);
        const course = importCanonicalCourse(input);
        const range = course.stages[0].administrations[0].schedule!.recurrence!.occurrenceDurationRange!;
        expect(range).toMatchObject({ id: "duration-range",
          low: { value: 30, unit, code: "min", id: "duration-low", _unit: primitive },
          high: { value: 60, unit, code: "min", id: "duration-high", _unit: primitive } });
        const low = range.low as typeof range.low & { _unit: typeof primitive };
        expect(getPrimitiveLanguage(low._unit)).toBe(sourceLocale);
        expect(getPrimitiveTranslation(low._unit, targetLocale)).toBe(translation);
        expect(importCanonicalCourse(projectCanonicalCourse(course).fhirNext)
          .stages[0].administrations[0].schedule!.recurrence!.occurrenceDurationRange).toEqual(range);
        expect(input).toStrictEqual(before);
      }
      expect(source).toStrictEqual(savedSource);
    });
});


describe("FULL622223 inherited primitive wording", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const fixtures: Array<{ name: string; options: FormatOptions; key: string }> = [
  {
    "name": "inherited Thai",
    "options": {
      "locale": "en",
      "i18n": {
        "inherit": "th"
      }
    },
    "key": "th"
  },
  {
    "name": "requested English region",
    "options": {
      "locale": "en-GB"
    },
    "key": "en-GB"
  },
  {
    "name": "explicit English region before inherited Thai",
    "options": {
      "locale": "en",
      "i18n": {
        "inherit": "th",
        "locale": "en-GB"
      }
    },
    "key": "en-GB"
  },
  {
    "name": "inherited Thai before requested region",
    "options": {
      "locale": "en-GB",
      "i18n": {
        "inherit": "th"
      }
    },
    "key": "th"
  }
];
  const unitLabels: Record<string, string> = {"en": "clinic tablets", "en-GB": "clinic tablets UK", "th": "เม็ดเฉพาะคลินิก"};
  const siteLabels: Record<string, string> = {"en": "Left forearm", "en-GB": "Left forearm beside the blue mark", "th": "ท่อนแขนซ้ายตรงจุดสีฟ้า"};
  const translated = (labels: Record<string, string>) => ({
    id: "clinic-primitive", extension: Object.entries(labels).map(([lang, content]) => ({
      url: "http://hl7.org/fhir/StructureDefinition/translation",
      extension: [{ url: "lang", valueCode: lang }, { url: "content", valueString: content }]
    }))
  });
  const base = () => ({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } });
  it.each(fixtures)("uses selected limit-unit wording for $name", fixture => {
    const amount = { value: 2, unit: "tablet", system: "http://standardterms.edqm.eu", code: "15054000",
      _unit: translated(unitLabels) };
    const row: FhirDosage = { ...base(), maxDosePerAdministration: amount };
    const original = structuredClone(row), savedOptions = structuredClone(fixture.options);
    for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh(toDosageDetails([fresh(row)]))]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].limits).toContainEqual(expect.objectContaining({
        scope: "administration", amount: expect.objectContaining(amount)
      }));
      for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { ...fixture.options, realizationMode: "normalized" });
        expect(text).toContain("2 " + unitLabels[fixture.key]);
        expect(completeDoseCap625273(text, unitLabels[fixture.key])).toBe(true);
        for (const [locale, label] of Object.entries(unitLabels))
          if (locale !== fixture.key && !unitLabels[fixture.key].includes(label)) expect(text).not.toContain(label);
      }
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(original);
    expect(fixture.options).toStrictEqual(savedOptions);
  });
  it.each(fixtures)("uses selected site-reference wording for $name", fixture => {
    const reference = { reference: "BodyStructure/forearm", display: "Left forearm at the blue mark",
      _display: translated(siteLabels) };
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...base(), site: { reference } }] }] };
    const original = structuredClone(source), savedOptions = structuredClone(fixture.options);
    for (const input of [importCanonicalCourse(fresh(source)), fresh(toFhirR5Dosages(fresh(source))), fresh(source)]) {
      const before = structuredClone(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].siteReference).toStrictEqual(reference);
      for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { ...fixture.options, realizationMode: "normalized" });
        expect(text).toContain(siteLabels[fixture.key]);
        expect(text).not.toContain(reference.display);
        for (const [locale, label] of Object.entries(siteLabels))
          if (locale !== fixture.key && !siteLabels[fixture.key].includes(label)) expect(text).not.toContain(label);
      }
      expect(input).toStrictEqual(before);
    }
    expect(source).toStrictEqual(original);
    expect(fixture.options).toStrictEqual(savedOptions);
  });
});

// FULL622901 additions: independently authored wire inputs; every prior test remains byte-for-byte above.
import * as release622901 from "../src/index";

describe("FULL622901 complete selected wording and audit obligations", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const fixtures: any[] = [
    {"id":"usual-governed","finding":"I02","title":"retains the whole usual-time Coding display with a governed head translation","newAssertion":true,"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tablet"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"26643006"}]},"additionalInstruction":[{"id":"supplied-time","coding":[{"system":"urn:ezmedicationinput:CodeSystem:medication-instruction-concept","code":"usual-regimen-time","display":"If you miss a dose, resume at the usual time the next day.","version":"clinic-2026","extension":[{"url":"urn:clinic:temporal-proof","valueString":"retain"}]}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"at the usual time"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"เวลาปกติ"}]}]}}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tablet"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"26643006"}]},"additionalInstruction":[{"id":"supplied-time","coding":[{"system":"urn:ezmedicationinput:CodeSystem:medication-instruction-concept","code":"usual-regimen-time","display":"If you miss a dose, resume at the usual time the next day.","version":"clinic-2026","extension":[{"url":"urn:clinic:temporal-proof","valueString":"retain"}]}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"at the usual time"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"เวลาปกติ"}]}]}}]}]}]},"expected":{"contains":{"en":["If you miss a dose, resume at the usual time the next day."],"th":["If you miss a dose, resume at the usual time the next day."]},"unique":"If you miss a dose, resume at the usual time the next day.","dose":1,"unit":"tablet","frequency":1}},
    {"id":"usual-bare","finding":"I02","title":"retains the whole usual-time Coding display with a bare head translation","newAssertion":true,"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tablet"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"26643006"}]},"additionalInstruction":[{"id":"supplied-time","coding":[{"system":"urn:ezmedicationinput:CodeSystem:medication-instruction-concept","code":"usual-regimen-time","display":"If you miss a dose, resume at the usual time the next day.","version":"clinic-2026","extension":[{"url":"urn:clinic:temporal-proof","valueString":"retain"}]}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"the usual time"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"เวลาปกติ"}]}]}}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tablet"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"26643006"}]},"additionalInstruction":[{"id":"supplied-time","coding":[{"system":"urn:ezmedicationinput:CodeSystem:medication-instruction-concept","code":"usual-regimen-time","display":"If you miss a dose, resume at the usual time the next day.","version":"clinic-2026","extension":[{"url":"urn:clinic:temporal-proof","valueString":"retain"}]}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"the usual time"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"เวลาปกติ"}]}]}}]}]}]},"expected":{"contains":{"en":["If you miss a dose, resume at the usual time the next day."],"th":["If you miss a dose, resume at the usual time the next day."]},"unique":"If you miss a dose, resume at the usual time the next day.","dose":1,"unit":"tablet","frequency":1}},
    {"id":"usual-plain","finding":"I02","title":"keeps a plain translated usual-time head inline","newAssertion":true,"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tablet"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"26643006"}]},"additionalInstruction":[{"coding":[{"system":"urn:ezmedicationinput:CodeSystem:medication-instruction-concept","code":"usual-regimen-time","display":"the usual time"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"at the usual time"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"เวลาปกติ"}]}]}}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tablet"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"26643006"}]},"additionalInstruction":[{"coding":[{"system":"urn:ezmedicationinput:CodeSystem:medication-instruction-concept","code":"usual-regimen-time","display":"the usual time"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"at the usual time"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"เวลาปกติ"}]}]}}]}]}]},"expected":{"exact":{"en":"Take 1 tablet orally once daily at the usual time."},"contains":{"th":["เวลาปกติ"]},"dose":1,"unit":"tablet","frequency":1}},
    {"id":"before-head","finding":"I03","title":"preserves the complete selected measured clock: before-head","newAssertion":true,"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"ก่อน08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"ก่อน08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}]}]}]},"expected":{"exact":{"en":"Call the clinic 15 minutes before 08:00.","th":"โทรติดต่อคลินิก15 นาทีก่อน08:00."},"time":{"relation":"before","normalized":"08:00","quantity":{"value":15,"unit":"min"}},"noDoseOrCadence":true,"due":[],"detailed":[],"supplyRefuses":true}},
    {"id":"after-head","finding":"I03","title":"preserves the complete selected measured clock: after-head","newAssertion":true,"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"after 08:00"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"หลัง08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"after 08:00"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"หลัง08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}]}]}]},"expected":{"exact":{"en":"Call the clinic 15 minutes after 08:00.","th":"โทรติดต่อคลินิก15 นาทีหลัง08:00."},"time":{"relation":"after","normalized":"08:00","quantity":{"value":15,"unit":"min"}},"noDoseOrCadence":true,"due":[],"detailed":[],"supplyRefuses":true}},
    {"id":"complete-clock-offset","finding":"I03","title":"preserves the complete selected measured clock: complete-clock-offset","newAssertion":true,"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"15 minutes before 08:00"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"15 นาทีก่อน08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"15 minutes before 08:00"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"15 นาทีก่อน08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}]}]}]},"expected":{"exact":{"en":"Call the clinic 15 minutes before 08:00.","th":"โทรติดต่อคลินิก15 นาทีก่อน08:00."},"time":{"relation":"before","normalized":"08:00","quantity":{"value":15,"unit":"min"}},"noDoseOrCadence":true,"due":[],"detailed":[],"supplyRefuses":true}},
    {"id":"governed-clock-seconds","finding":"I03","title":"preserves the complete selected measured clock: governed-clock-seconds","newAssertion":true,"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00:30"},{"url":"normalized","valueString":"08:00:30"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"ก่อน08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00:30"},{"url":"normalized","valueString":"08:00:30"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"ก่อน08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}]}]}]},"expected":{"exact":{"en":"Call the clinic 15 minutes before 08:00:30.","th":"โทรติดต่อคลินิก15 นาทีก่อน08:00:30."},"time":{"relation":"before","normalized":"08:00:30","quantity":{"value":15,"unit":"min"}},"noDoseOrCadence":true,"due":[],"detailed":[],"supplyRefuses":true}},
    {"id":"cycle-clinic-translated","finding":"B01","title":"selects the supplied cycle day-one wording: cycle-clinic-translated","newAssertion":true,"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"urn:clinic:cycle","code":"first-bleeding","display":"First day of bleeding","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"วันแรกที่มีเลือดออกตามคลินิก"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"urn:clinic:cycle","code":"first-bleeding","display":"First day of bleeding","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"วันแรกที่มีเลือดออกตามคลินิก"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}]}]},"expected":{"contains":{"th":["วันแรกที่มีเลือดออกตามคลินิก"]},"audit":{"th":[true,true,false]},"cycleDays":[2,3,4],"cycleQualifierByView":["Cycle days 2 to 4","Cycle days 2 to 4","ยังระบุเวลาในรอบไม่ได้ (วันที่ในรอบ 2-4)"]}},
    {"id":"cycle-registered-translated","finding":"B01","title":"selects the supplied cycle day-one wording: cycle-registered-translated","newAssertion":true,"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"วันแรกที่มีเลือดออกตามคลินิก"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"วันแรกที่มีเลือดออกตามคลินิก"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}]}]},"expected":{"contains":{"th":["วันแรกที่มีเลือดออกตามคลินิก"]},"audit":{"th":[true,true,false]},"cycleDays":[2,3,4],"cycleQualifierByView":["Cycle days 2 to 4","Cycle days 2 to 4","ยังระบุเวลาในรอบไม่ได้ (วันที่ในรอบ 2-4)"]}},
    {"id":"site-provider-selected","finding":"B05","title":"uses the explicit site-modifier provider: selected","newAssertion":true,"formatOptions":{"locale":"th","i18n":{"inherit":"en","locale":"th"}},"provider":{"locale":"th","modifierMode":"prefix"},"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"g"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"6064005"}]},"site":{"text":"hand only","coding":[{"system":"http://snomed.info/sct","code":"85562004","display":"Hand structure","version":"clinic-2026"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"hand"}]}]}}}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"g"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"6064005"}]},"site":{"concept":{"text":"hand only","coding":[{"system":"http://snomed.info/sct","code":"85562004","display":"Hand structure","version":"clinic-2026"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"hand"}]}]}}}}]}]},"expected":{"optionContains":"[only] hand","siteText":"hand only","siteCode":"85562004"}},
    {"id":"site-provider-decline","finding":"B05","title":"uses the explicit site-modifier provider: decline","newAssertion":true,"formatOptions":{"locale":"th","i18n":{"inherit":"en","locale":"th"}},"provider":{"locale":"th","modifierMode":"decline"},"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"g"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"6064005"}]},"site":{"text":"hand only","coding":[{"system":"http://snomed.info/sct","code":"85562004","display":"Hand structure","version":"clinic-2026"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"hand"}]}]}}}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"g"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"6064005"}]},"site":{"concept":{"text":"hand only","coding":[{"system":"http://snomed.info/sct","code":"85562004","display":"Hand structure","version":"clinic-2026"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"hand"}]}]}}}}]}]},"expected":{"optionContains":"hand only","siteText":"hand only","siteCode":"85562004"}},
    {"id":"prn-concept-base","finding":"B07","title":"selects PRN translation sources before regional labels: prn-concept-base","newAssertion":true,"formatOptions":{"locale":"th-TH"},"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"asNeeded":true,"asNeededFor":[{"text":"Itching of skin","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"คันจากรหัสเฉพาะภูมิภาค"}]}]}}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"อาการคันตามข้อความคลินิก"}]}]}}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"asNeeded":true,"asNeededFor":[{"text":"Itching of skin","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"คันจากรหัสเฉพาะภูมิภาค"}]}]}}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"อาการคันตามข้อความคลินิก"}]}]}}]}]}]},"expected":{"optionContains":"อาการคันตามข้อความคลินิก","optionExcluded":"คันจากรหัสเฉพาะภูมิภาค","reasonText":"Itching of skin","reasonCode":"418363000","asNeeded":true}},
    {"id":"prn-coding-fallback","finding":"B07","title":"selects PRN translation sources before regional labels: prn-coding-fallback","newAssertion":true,"formatOptions":{"locale":"th-TH"},"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"asNeeded":true,"asNeededFor":[{"text":"Itching of skin","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"คันจากรหัสเฉพาะภูมิภาค"}]}]}}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"Prurit selon la clinique"}]}]}}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"asNeeded":true,"asNeededFor":[{"text":"Itching of skin","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"คันจากรหัสเฉพาะภูมิภาค"}]}]}}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"Prurit selon la clinique"}]}]}}]}]}]},"expected":{"optionContains":"คันจากรหัสเฉพาะภูมิภาค","optionExcluded":null,"reasonText":"Itching of skin","reasonCode":"418363000","asNeeded":true}},
    {"id":"amount-translated","finding":"B08","title":"selects the authored amount-role wording: translated","newAssertion":true,"r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","duration":2,"durationUnit":"h"}},"doseAndRate":[{"type":{"text":"Renal-adjusted rate","_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"อัตราที่ปรับตามการทำงานของไต"}]}]}},"rateQuantity":{"value":10,"unit":"mL/h","system":"http://unitsofmeasure.org","code":"mL/h","_unit":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มล./ชั่วโมง"}]}]}}}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","duration":2,"durationUnit":"h"}},"doseAndRate":[{"type":{"text":"Renal-adjusted rate","_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"อัตราที่ปรับตามการทำงานของไต"}]}]}},"rateQuantity":{"value":10,"unit":"mL/h","system":"http://unitsofmeasure.org","code":"mL/h","_unit":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มล./ชั่วโมง"}]}]}}}]}]}]},"expected":{"contains":{"th":["อัตราที่ปรับตามการทำงานของไต"]},"audit":{"th":false},"rate":{"value":10,"unit":"mL/h"}}},
    {"id":"amount-raw","finding":"B08","title":"selects the authored amount-role wording: raw","newAssertion":true,"r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","duration":2,"durationUnit":"h"}},"doseAndRate":[{"type":{"text":"Renal-adjusted rate"},"rateQuantity":{"value":10,"unit":"mL/h","system":"http://unitsofmeasure.org","code":"mL/h","_unit":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มล./ชั่วโมง"}]}]}}}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","duration":2,"durationUnit":"h"}},"doseAndRate":[{"type":{"text":"Renal-adjusted rate"},"rateQuantity":{"value":10,"unit":"mL/h","system":"http://unitsofmeasure.org","code":"mL/h","_unit":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มล./ชั่วโมง"}]}]}}}]}]}]},"expected":{"contains":{"th":["Renal-adjusted rate"]},"audit":{"th":true},"rate":{"value":10,"unit":"mL/h"}}},
    {"id":"activity-clinic","finding":"B09","title":"audits the selected activity Coding wording: clinic","newAssertion":true,"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window","extension":[{"url":"relation","valueCode":"before"},{"url":"activity","valueCodeableConcept":{"text":"Exercise","coding":[{"system":"urn:clinic:activity","code":"exercise-at-clinic","display":"Exercise"}]}}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window","extension":[{"url":"relation","valueCode":"before"},{"url":"activity","valueCodeableConcept":{"text":"Exercise","coding":[{"system":"urn:clinic:activity","code":"exercise-at-clinic","display":"Exercise"}]}}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}]}]}]},"expected":{"contains":{"th":["Exercise"]},"audit":{"th":true},"activityText":"Exercise","activityCode":"exercise-at-clinic"}},
    {"id":"activity-translated","finding":"B09","title":"audits the selected activity Coding wording: translated","newAssertion":true,"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window","extension":[{"url":"relation","valueCode":"before"},{"url":"activity","valueCodeableConcept":{"text":"Exercise","coding":[{"system":"urn:clinic:activity","code":"exercise-at-clinic","display":"Exercise"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"กิจกรรมออกกำลังตามคลินิก"}]}]}}}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window","extension":[{"url":"relation","valueCode":"before"},{"url":"activity","valueCodeableConcept":{"text":"Exercise","coding":[{"system":"urn:clinic:activity","code":"exercise-at-clinic","display":"Exercise"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"กิจกรรมออกกำลังตามคลินิก"}]}]}}}]}]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}]}]}]},"expected":{"contains":{"th":["กิจกรรมออกกำลังตามคลินิก"]},"audit":{"th":false},"activityText":"Exercise","activityCode":"exercise-at-clinic"}},
    {"id":"prn-fr-wound","finding":"B10","title":"audits whole wound wording independently from generic Coding translation: wound","newAssertion":true,"formatOptions":{"locale":"fr"},"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"asNeeded":true,"asNeededFor":[{"text":"Wound itching","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"Démangeaisons cutanées"}]}]}}]}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"asNeeded":true,"asNeededFor":[{"text":"Wound itching","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"Démangeaisons cutanées"}]}]}}]}]}]}]},"expected":{"optionContains":"Wound itching","audit":{"fr":true},"reasonText":"Wound itching","reasonCode":"418363000","asNeeded":true},"wordingProvider":{"locale":"fr","inherit":"en"}},
    {"id":"prn-fr-generic","finding":"B10","title":"audits whole wound wording independently from generic Coding translation: generic","newAssertion":true,"formatOptions":{"locale":"fr"},"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"asNeeded":true,"asNeededFor":[{"text":"Itching","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"Démangeaisons cutanées"}]}]}}]}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"asNeeded":true,"asNeededFor":[{"text":"Itching","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"Démangeaisons cutanées"}]}]}}]}]}]}]},"expected":{"optionContains":"Démangeaisons cutanées","audit":{"fr":false},"reasonText":"Itching","reasonCode":"418363000","asNeeded":true},"wordingProvider":{"locale":"fr","inherit":"en"}},
    {"id":"prn-fr-wound-text","finding":"B10","title":"audits whole wound wording independently from generic Coding translation: wound-text","newAssertion":true,"formatOptions":{"locale":"fr"},"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"asNeeded":true,"asNeededFor":[{"text":"Wound itching","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"Démangeaisons cutanées"}]}]}}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"Prurit de la plaie"}]}]}}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"asNeeded":true,"asNeededFor":[{"text":"Wound itching","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"Démangeaisons cutanées"}]}]}}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"Prurit de la plaie"}]}]}}]}]}]},"expected":{"optionContains":"Prurit de la plaie","audit":{"fr":false},"reasonText":"Wound itching","reasonCode":"418363000","asNeeded":true},"wordingProvider":{"locale":"fr","inherit":"en"}},
    {"id":"outer-after","finding":"B19","title":"keeps the complete outer timing instruction in the preview: after","newAssertion":true,"source":"Reinsert the ring after breakfast with juice minus 15 minutes","parseOptions":{"locale":"en"},"expected":{"contains":{"en":["after breakfast with juice minus 15 minutes"]},"noFlattenedBefore":true}},
    {"id":"outer-until","finding":"B19","title":"keeps the complete outer timing instruction in the preview: until","newAssertion":true,"source":"Reinsert the ring until breakfast with juice minus 15 minutes","parseOptions":{"locale":"en"},"expected":{"contains":{"en":["until breakfast with juice minus 15 minutes"]},"noFlattenedBefore":true}},
    {"id":"maximum-four","finding":"B22","title":"ties the four-administration maximum to its complete note in both previews","newAssertion":true,"origin":"original-independent-R6","r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}],"safety":{"doseLimit":[{"scope":"dosage","valueInteger":4,"text":"Count the extra blue tablets too","_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"นับเม็ดสีฟ้าเพิ่มเติมด้วย"}]}]}}]}},"expected":{"contains":{"en":["maximum per dosage: 4 administrations (Count the extra blue tablets too)"],"th":["สูงสุดตลอดคำสั่งการใช้ยานี้: ให้ยา 4 ครั้ง (นับเม็ดสีฟ้าเพิ่มเติมด้วย)"]},"limit":{"scope":"dosage","count":4,"text":"Count the extra blue tablets too"}}},
  ];
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
    timeZone: "UTC", limit: 7 };
  for (const fixture of fixtures) it(fixture.title, () => {
    const frozen = structuredClone(fixture);
    if (fixture.wordingProvider) {
      // Explicit fixture-local selection; registration lasts for this test process.
      const wording = fixture.wordingProvider;
      release622901.registerInstructionActionLocaleAdapter({
        ...release622901.getInstructionActionLocaleAdapter(wording.inherit), locale: wording.locale
      });
      release622901.registerSigLocalization({ locale: wording.locale });
      expect(release622901.getInstructionActionLocaleAdapter(wording.locale).locale).toBe(wording.locale);
      expect(release622901.resolveSigLocalization(wording.locale)?.locale).toBe(wording.locale);
    }
    const stock = fixture.provider
      ? release622901.getInstructionActionLocaleAdapter(fixture.provider.locale) : undefined;
    const providerCalls: Array<{ head: string; modifiers: readonly string[] }> = [];
    if (stock) release622901.registerInstructionActionLocaleAdapter({ ...stock,
      bodySiteNominalModifiers: (head, modifiers) => {
        providerCalls.push({ head, modifiers: [...modifiers] });
        return fixture.provider.modifierMode === "prefix"
          ? "[" + modifiers.join(", ") + "] " + head : undefined;
      }
    });
    try {
      let parsed: ReturnType<typeof release622901.parseSig> | undefined;
      let parsedBefore: typeof parsed = undefined;
      let views: any[];
      if (fixture.source !== undefined) {
        parsed = release622901.parseSig(fixture.source, fixture.parseOptions);
        parsedBefore = structuredClone(parsed);
        expect(parsed.input).toBe(fixture.source);
        views = [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)];
      } else if (fixture.r5) {
        // The R6 literal is authored independently; no product projection constructs this fixture.
        views = [release622901.importCanonicalCourse(fresh(fixture.r5)), fresh(fixture.r5), fresh(fixture.r6)];
      } else {
        views = [release622901.importCanonicalCourse(fresh(fixture.r6)),
          fresh(release622901.toFhirR5Dosages(fresh(fixture.r6))), fresh(fixture.r6)];
      }
      for (const [viewIndex, input] of views.entries()) {
        const inputBefore = structuredClone(input);
        const course = release622901.importCanonicalCourse(input), courseBefore = structuredClone(course);
        const member = course.stages[0].administrations[0], expected = fixture.expected;
        const projection = release622901.projectCanonicalCourse(course);
        const row = projection.fhir[0];
        for (const locale of ["en", "th"] as const) {
          const styles = fixture.finding === "B22" || fixture.finding === "B08"
            ? ["short", "long"] as const : ["long"] as const;
          for (const style of styles) {
            const options = { locale, realizationMode: "normalized" as const }, optionsBefore = structuredClone(options);
            const text = release622901.formatSig(input, style, options);
            if (expected.exact?.[locale] !== undefined) expect(text).toBe(expected.exact[locale]);
            for (const fragment of expected.contains?.[locale] ?? []) expect(text).toContain(fragment);
            if (locale === "th" && expected.cycleQualifierByView)
              expect(text).toContain(expected.cycleQualifierByView[viewIndex]);
            for (const fragment of expected.excluded ?? []) expect(text).not.toContain(fragment);
            if (expected.unique) expect(text.split(expected.unique)).toHaveLength(2);
            expect(options).toStrictEqual(optionsBefore);
            if (fixture.finding === "B08" || fixture.finding === "B22") {
              let calls = 0, callbackDefault = "";
              const callback = (context: Parameters<NonNullable<
                release622901.SigLocalization["formatShort"] | release622901.SigLocalization["formatLong"]
              >>[0]) => {
                calls++;
                callbackDefault = context.defaultText;
                const clause = context.clause, savedClause = structuredClone(clause);
                expect(context.clause).toBe(clause);
                expect(context.style).toBe(style);
                expect(context.defaultText).toBe(context.formatDefault(style));
                context.formatDefault(style === "long" ? "short" : "long");
                expect(clause).toStrictEqual(savedClause);
                return context.defaultText;
              };
              const custom = release622901.formatSig(input, style, { ...options,
                i18n: style === "short" ? { formatShort: callback } : { formatLong: callback }
              });
              expect(calls).toBe(1);
              if (fixture.finding === "B22") {
                const courseLabel = locale === "en" ? "Across this course: " : "ตลอดแผนการใช้ยานี้: ";
                expect(custom).toBe(callbackDefault + "; " + courseLabel + expected.contains[locale][0]);
              } else expect(custom).toBe(text);
            }
          }
        }
        if (fixture.formatOptions) {
          for (const style of ["short", "long"] as const) {
            const options = { ...structuredClone(fixture.formatOptions), realizationMode: "normalized" as const };
            const savedOptions = structuredClone(options);
            const text = release622901.formatSig(input, style, options);
            if (expected.optionContains) expect(text).toContain(expected.optionContains);
            if (expected.optionExcluded) expect(text).not.toContain(expected.optionExcluded);
            expect(options).toStrictEqual(savedOptions);
          }
        }
        for (const [locale, value] of Object.entries(expected.audit ?? {}))
          expect(release622901.hasUntranslatedText(input, locale)).toBe(Array.isArray(value) ? value[viewIndex] : value);
        if (expected.dose !== undefined) {
          expect(course.stages).toHaveLength(1);
          expect(course.stages[0].administrations).toHaveLength(1);
          expect(member.amounts?.[0].quantity).toMatchObject({ value: expected.dose,
            ...(expected.unit === undefined ? {} : { unit: expected.unit }) });
          expect(member.schedule?.recurrence).toMatchObject({ frequency: expected.frequency, period: 1, periodUnit: "d" });
          expect(member.asNeeded).not.toBe(true);
          expect(row.additionalInstruction?.[0]).toMatchObject(fixture.r5[0].additionalInstruction[0]);
        }
        if (expected.time) {
          expect(member.amounts).toBeUndefined();
          expect(member.schedule).toBeUndefined();
          expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject({
            role: release622901.AdviceArgumentRole.Time, ...expected.time });
          expect(release622901.nextDueDoses(input, query)).toEqual(expected.due);
          expect(release622901.nextDueDosesDetailed(input, query)).toEqual(expected.detailed);
          expect(() => release622901.calculateTotalUnits({ dosage: input, ...query,
            durationValue: 7, durationUnit: release622901.FhirPeriodUnit.Day })).toThrow();
        }
        if (expected.cycleDays) {
          expect(member.cycleDays?.days).toEqual(expected.cycleDays);
          const sourceEvent = fixture.r5[0].modifierExtension[0].extension
            .find((part: any) => part.url === "dayOneEvent").valueCoding;
          expect(member.cycleDays?.dayOneEvent).toMatchObject(sourceEvent);
        }
        if (expected.siteText) {
          expect(member.target).toMatchObject({ text: expected.siteText, coding: [{ code: expected.siteCode }] });
        }
        if (expected.reasonText) {
          expect(member.asNeeded).toBe(true);
          expect(row.asNeededFor?.[0]).toMatchObject({ text: expected.reasonText,
            coding: [{ code: expected.reasonCode }] });
        }
        if (expected.rate) expect(member.amounts?.[0].rate).toMatchObject(expected.rate);
        if (expected.activityText) expect(member.schedule?.recurrence?.activityTiming?.[0]).toMatchObject({
          relation: "before", activity: { text: expected.activityText, coding: { code: expected.activityCode } } });
        if (expected.noFlattenedBefore) {
          const actions = course.stages.flatMap(stage => stage.administrations.flatMap(value =>
            value.syntax?.instructionGraph?.actions ?? []));
          expect(actions.flatMap(frame => frame.args).some(arg =>
            arg.role === release622901.AdviceArgumentRole.Time && arg.normalized === "CM" &&
            arg.relation === release622901.AdviceRelation.Before && arg.quantity?.value === 15)).toBe(false);
        }
        if (expected.limit) expect(course.safety?.limits?.[0]).toMatchObject(expected.limit);
        expect(input).toStrictEqual(inputBefore);
        expect(course).toStrictEqual(courseBefore);
      }
      if (parsed) expect(parsed).toStrictEqual(parsedBefore);
      if (stock) {
        expect(providerCalls.length).toBeGreaterThan(0);
        expect(providerCalls.some(call => call.head === "hand" && call.modifiers.join(",") === "only")).toBe(true);
      }
      expect(fixture).toStrictEqual(frozen);
    } finally {
      if (stock) {
        release622901.registerInstructionActionLocaleAdapter(stock);
        expect(release622901.getInstructionActionLocaleAdapter(fixture.provider.locale)).toStrictEqual(stock);
      }
    }
  });
});


import * as release623425 from "../src";

describe("FULL623425 complete locale and preview owners", () => {
  const fixtures: any[] = [
    {"id":"limit-inherited-th","finding":"B01","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"maxDosePerAdministration":{"value":2,"unit":"capsule","_unit":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic capsules"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"แคปซูลตามคลินิก"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"แคปซูลเฉพาะภูมิภาค"}]}]}}}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"safety":{"doseLimit":[{"scope":"administration","valueQuantity":{"value":2,"unit":"capsule","_unit":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic capsules"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"แคปซูลตามคลินิก"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"แคปซูลเฉพาะภูมิภาค"}]}]}}}]}}]}]},"formatOptions":{"locale":"en","i18n":{"inherit":"th"},"realizationMode":"roundtrip"},"importPreview":true},
    {"id":"limit-explicit-en","finding":"B01","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"maxDosePerAdministration":{"value":2,"unit":"capsule","_unit":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic capsules"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"แคปซูลตามคลินิก"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"แคปซูลเฉพาะภูมิภาค"}]}]}}}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"safety":{"doseLimit":[{"scope":"administration","valueQuantity":{"value":2,"unit":"capsule","_unit":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic capsules"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"แคปซูลตามคลินิก"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"แคปซูลเฉพาะภูมิภาค"}]}]}}}]}}]}]},"formatOptions":{"locale":"th","i18n":{"inherit":"th","locale":"en"},"realizationMode":"roundtrip"},"importPreview":true},
    {"id":"limit-regional-th","finding":"B01","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"maxDosePerAdministration":{"value":2,"unit":"capsule","_unit":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic capsules"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"แคปซูลตามคลินิก"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"แคปซูลเฉพาะภูมิภาค"}]}]}}}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"safety":{"doseLimit":[{"scope":"administration","valueQuantity":{"value":2,"unit":"capsule","_unit":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic capsules"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"แคปซูลตามคลินิก"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"แคปซูลเฉพาะภูมิภาค"}]}]}}}]}}]}]},"formatOptions":{"locale":"en","i18n":{"inherit":"th","locale":"th-TH"},"realizationMode":"roundtrip"},"importPreview":true},
    {"id":"hour-ratio","finding":"B07","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateRatio":{"numerator":{"value":100,"unit":"mL"},"denominator":{"value":1,"unit":"hour","system":"http://unitsofmeasure.org","code":"h"}}}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateRatio":{"numerator":{"value":100,"unit":"mL"},"denominator":{"value":1,"unit":"hour","system":"http://unitsofmeasure.org","code":"h"}}}]}]}]}},
    {"id":"hours-ratio","finding":"B07","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateRatio":{"numerator":{"value":100,"unit":"mL"},"denominator":{"value":2,"unit":"hours","system":"http://unitsofmeasure.org","code":"h"}}}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateRatio":{"numerator":{"value":100,"unit":"mL"},"denominator":{"value":2,"unit":"hours","system":"http://unitsofmeasure.org","code":"h"}}}]}]}]}},
    {"id":"hr-compound","finding":"B07","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateQuantity":{"value":100,"unit":"mL/hr","system":"http://unitsofmeasure.org","code":"mL/h"}}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateQuantity":{"value":100,"unit":"mL/hr","system":"http://unitsofmeasure.org","code":"mL/h"}}]}]}]}},
    {"id":"foreign-hour","finding":"B07","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateRatio":{"numerator":{"value":100,"unit":"mL"},"denominator":{"value":1,"unit":"heure","system":"http://unitsofmeasure.org","code":"h"}}}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateRatio":{"numerator":{"value":100,"unit":"mL"},"denominator":{"value":1,"unit":"heure","system":"http://unitsofmeasure.org","code":"h"}}}]}]}]}},
    {"id":"symbol-hour","finding":"B07","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateRatio":{"numerator":{"value":100,"unit":"mL"},"denominator":{"value":1,"unit":"h","system":"http://unitsofmeasure.org","code":"h"}}}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateRatio":{"numerator":{"value":100,"unit":"mL"},"denominator":{"value":1,"unit":"h","system":"http://unitsofmeasure.org","code":"h"}}}]}]}]}},
    {"id":"loading-coding-translation","finding":"B08","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"type":{"coding":[{"system":"urn:clinic:amount-role","code":"loading","display":"Loading dose","_display":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ขนาดยาเริ่มต้นตามคลินิก"}]}]}}]},"doseQuantity":{"value":2,"unit":"mg"}}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"type":{"coding":[{"system":"urn:clinic:amount-role","code":"loading","display":"Loading dose","_display":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ขนาดยาเริ่มต้นตามคลินิก"}]}]}}]},"doseQuantity":{"value":2,"unit":"mg"}}]}]}]}},
    {"id":"loading-qualified-text","finding":"B08","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"type":{"text":"Loading dose for renal protocol","coding":[{"system":"urn:clinic:amount-role","code":"loading","display":"Loading dose","_display":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ขนาดยาเริ่มต้นตามคลินิก"}]}]}}]},"doseQuantity":{"value":2,"unit":"mg"}}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"type":{"text":"Loading dose for renal protocol","coding":[{"system":"urn:clinic:amount-role","code":"loading","display":"Loading dose","_display":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ขนาดยาเริ่มต้นตามคลินิก"}]}]}}]},"doseQuantity":{"value":2,"unit":"mg"}}]}]}]}},
    {"id":"loading-whole-translation","finding":"B08","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"type":{"text":"Loading dose for renal protocol","_text":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ขนาดยาเริ่มต้นตามแนวทางไต"}]}]},"coding":[{"system":"urn:clinic:amount-role","code":"loading","display":"Loading dose","_display":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ขนาดยาเริ่มต้นตามคลินิก"}]}]}}]},"doseQuantity":{"value":2,"unit":"mg"}}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"type":{"text":"Loading dose for renal protocol","_text":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ขนาดยาเริ่มต้นตามแนวทางไต"}]}]},"coding":[{"system":"urn:clinic:amount-role","code":"loading","display":"Loading dose","_display":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ขนาดยาเริ่มต้นตามคลินิก"}]}]}}]},"doseQuantity":{"value":2,"unit":"mg"}}]}]}]}},
    {"id":"ordered-qualified-translation","finding":"B08","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"type":{"text":"Ordered dose with renal qualifier","_text":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ขนาดยาที่สั่งพร้อมข้อกำหนดไต"}]}]},"coding":[{"system":"http://terminology.hl7.org/CodeSystem/dose-rate-type","code":"ordered","display":"Ordered dose"}]},"doseQuantity":{"value":2,"unit":"mg"}}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"type":{"text":"Ordered dose with renal qualifier","_text":{"id":"supplied-unit-wording","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ขนาดยาที่สั่งพร้อมข้อกำหนดไต"}]}]},"coding":[{"system":"http://terminology.hl7.org/CodeSystem/dose-rate-type","code":"ordered","display":"Ordered dose"}]},"doseQuantity":{"value":2,"unit":"mg"}}]}]}]}},
    {"id":"cycle-clinic-translated","finding":"B12","title":"selects the supplied cycle day-one wording: cycle-clinic-translated","newAssertion":true,"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"urn:clinic:cycle","code":"first-bleeding","display":"First day of bleeding","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"วันแรกที่มีเลือดออกตามคลินิก"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"urn:clinic:cycle","code":"first-bleeding","display":"First day of bleeding","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"วันแรกที่มีเลือดออกตามคลินิก"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}]}]},"expected":{"contains":{"th":["วันแรกที่มีเลือดออกตามคลินิก"]},"audit":{"th":false},"cycleDays":[2,3,4],"cycleQualifierByView":["Cycle days 2 to 4","Cycle days 2 to 4","ยังระบุเวลาในรอบไม่ได้ (วันที่ในรอบ 2-4)"]}},
    {"id":"cycle-registered-translated","finding":"B12","title":"selects the supplied cycle day-one wording: cycle-registered-translated","newAssertion":true,"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"วันแรกที่มีเลือดออกตามคลินิก"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)","version":"clinic-2026","_display":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"วันแรกที่มีเลือดออกตามคลินิก"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}]}]},"expected":{"contains":{"th":["วันแรกที่มีเลือดออกตามคลินิก"]},"audit":{"th":false},"cycleDays":[2,3,4],"cycleQualifierByView":["Cycle days 2 to 4","Cycle days 2 to 4","ยังระบุเวลาในรอบไม่ได้ (วันที่ในรอบ 2-4)"]}},
    {"id":"swish-or","finding":"B09","source":"Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am or 8 pm, then spit out"},
    {"id":"swish-and","finding":"B09","source":"Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am and 8 pm, then spit out"},
    {"id":"scalar-rate-mL","finding":"B11","r5":[{"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateQuantity":{"value":100,"unit":"mL"}}]}],"r6":{"step":[{"component":[{"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateQuantity":{"value":100,"unit":"mL"}}]}]}]}},
    {"id":"scalar-rate-milliliters","finding":"B11","r5":[{"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateQuantity":{"value":100,"unit":"milliliters"}}]}],"r6":{"step":[{"component":[{"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mg"},"rateQuantity":{"value":100,"unit":"milliliters"}}]}]}]}},
    {"id":"negative-swallow","finding":"B14","source":"Rinse 10 mL twice daily for 30 seconds when pain starts, then do not swallow the rinse."},
    {"id":"both-meal-offset","finding":"B15","source":"Take 1 tablet with or 30 minutes before breakfast and dinner"},
    {"id":"guarded-call","finding":"B16","source":"Take 1 tablet 30 minutes before or 1 hour after breakfast. If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.","memberPreviews":true},
    {"id":"right-eye-only","finding":"B17","source":"Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast; if eye pain, omit the right eye."},
  ];
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const threshold = /(?:if|when)\s+(?:your\s+)?(?:systolic\s+(?:BP|blood pressure)|SBP)\s*(?:is\s+)?(?:over|above|greater\s+than|>)\s*100(?!\d|\.\d)/.source;
  const hold = /(?:hold\s+the\s+before-breakfast\s+dose\s+and\s+)?/.source;
  const call = /call\s+the\s+clinic/.source;
  const completeCallGuard = new RegExp(
    "(?:^|[.;])\\s*(?:" + threshold + ",?\\s+" + hold + call + "|" + call + ",?\\s+" + threshold + ")(?=\\s*(?:[.;]|$))", "iu"
  );
  const completeBothMeals = {
    en: /(?<![\d.])30\s+minutes\s+before\s+(?:breakfast\s+and\s+(?:(?<![\d.])30\s+minutes\s+before\s+)?dinner|dinner\s+and\s+(?:(?<![\d.])30\s+minutes\s+before\s+)?breakfast)\b/iu,
    th: /(?:ก่อนอาหารเช้า\s*(?<![\d.])30\s*นาที\s*และ\s*ก่อนอาหารเย็น\s*(?<![\d.])30\s*นาที|ก่อนอาหารเย็น\s*(?<![\d.])30\s*นาที\s*และ\s*ก่อนอาหารเช้า\s*(?<![\d.])30\s*นาที|ก่อนอาหาร(?:เช้า\s*และ\s*อาหารเย็น|เย็น\s*และ\s*อาหารเช้า)\s*(?<![\d.])30\s*นาที)/u
  };
  for (const fixture of fixtures) it(fixture.finding + " " + fixture.id, () => {
    const fixtureBefore = structuredClone(fixture);
    const parsed = fixture.source === undefined ? undefined : release623425.parseSig(fixture.source);
    const parsedBefore = parsed && structuredClone(parsed);
    const inputs: any[] = parsed
      ? [parsed.meta.canonical.course, fresh(parsed.fhir), fresh(parsed.fhirNext)]
      : [release623425.importCanonicalCourse(fresh(fixture.r5)), fresh(fixture.r5), fresh(fixture.r6)];
    for (let viewIndex = 0; viewIndex < inputs.length; viewIndex++) {
      const input = inputs[viewIndex], before = structuredClone(input);
      const course = release623425.importCanonicalCourse(input), courseBefore = structuredClone(course);
      const member = course.stages[0].administrations[0];
      const texts = Object.fromEntries((["en", "th"] as const).map(locale => [locale,
        release623425.formatSig(input, "long", { locale, realizationMode: "normalized" })])) as Record<"en" | "th", string>;
      if (fixture.finding === "B01") {
        const expected = fixture.id === "limit-inherited-th" ? "แคปซูลตามคลินิก"
          : fixture.id === "limit-regional-th" ? "แคปซูลเฉพาะภูมิภาค" : "clinic capsules";
        for (const style of ["short", "long"] as const) {
          const options = structuredClone(fixture.formatOptions), savedOptions = structuredClone(options);
          const selectedCapText = release623425.formatSig(input, style, options);
          expect(selectedCapText).toContain("2 " + expected);
          expect(completeDoseCap625273(selectedCapText, expected)).toBe(true);
          expect(options).toStrictEqual(savedOptions);
        }
        if (viewIndex === 1) {
          const imported = release623425.fromFhirDosage(input[0], fixture.formatOptions);
          expect(imported.shortText).toContain("2 " + expected);
          expect(completeDoseCap625273(imported.shortText, expected)).toBe(true);
          expect(imported.longText).toContain("2 " + expected);
          expect(completeDoseCap625273(imported.longText, expected)).toBe(true);
        }
        expect(member.limits?.[0]?.amount).toMatchObject({ value: 2, unit: "capsule" });
      } else if (fixture.finding === "B07") {
        expect(release623425.hasUntranslatedText(input, "en")).toBe(fixture.id === "foreign-hour");
        expect(release623425.hasUntranslatedText(input, "th")).toBe(fixture.id !== "symbol-hour");
        const rate = member.amounts?.[0];
        if (fixture.id === "hr-compound") {
          expect(rate?.rate).toMatchObject({ value: 100, unit: "mL/hr", code: "mL/h" });
          for (const text of Object.values(texts)) expect(text).toMatch(/:\s*100 mL\/hr\b/u);
        } else {
          const source = fixture.r5[0].doseAndRate[0].rateRatio;
          expect(rate?.rateRatio).toMatchObject(source);
          for (const text of Object.values(texts))
            expect(text).toContain(": 100 mL / " + source.denominator.value + " " + source.denominator.unit);
        }
      } else if (fixture.finding === "B08") {
        expect(member.amounts?.[0]?.role).toMatchObject(fixture.r5[0].doseAndRate[0].type);
        if (fixture.id === "loading-coding-translation") {
          expect(texts.th).toContain("ขนาดยาเริ่มต้นตามคลินิก");
          expect(texts.th).not.toContain("Loading dose");
        } else if (fixture.id === "loading-qualified-text") {
          expect(texts.th).toContain("Loading dose for renal protocol");
          expect(texts.th).not.toContain("ขนาดยาเริ่มต้นตามคลินิก");
        } else if (fixture.id === "loading-whole-translation") {
          expect(texts.th).toContain("ขนาดยาเริ่มต้นตามแนวทางไต");
          expect(texts.th).not.toContain("ขนาดยาเริ่มต้นตามคลินิก");
        } else {
          // The standard ordered role retains primary-dose ownership and
          // its complete independently qualified wording in both styles.
          expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mg" });
          expect(texts.en).toMatch(/(?<![\d.])2\s+mg\b/u);
          expect(texts.th).toMatch(/(?<![\d.])2\s*มิลลิกรัม/u);
          for (const style of ["short", "long"] as const) {
            expect(release623425.formatSig(input, style, { locale: "en", realizationMode: "normalized" }))
              .toContain("Ordered dose with renal qualifier");
            expect(release623425.formatSig(input, style, { locale: "th", realizationMode: "normalized" }))
              .toContain("ขนาดยาที่สั่งพร้อมข้อกำหนดไต");
          }
        }
        expect(release623425.hasUntranslatedText(input, "th")).toBe(fixture.id === "loading-qualified-text");
      } else if (fixture.finding === "B12") {
        expect(member.cycleDays?.days).toEqual([2, 3, 4]);
        expect(texts.th).toContain("วันแรกที่มีเลือดออกตามคลินิก");
        expect(texts.th).toContain(fixture.expected.cycleQualifierByView[viewIndex]);
        expect(release623425.hasUntranslatedText(input, "th")).toBe(viewIndex !== 2);
      } else if (fixture.finding === "B09") {
        expect(texts.en).toMatch(/\bswish\s+(?<![\d.])5\s*mL\b(?:(?![.;]|\btak(?:e|ing)\b|\bspit\b).)*?\bfor\s+(?<![\d.])30\s+seconds\b/iu);
        expect(texts.th).toMatch(/กลั้วปาก\s*(?:ครั้งละ\s*)?(?<![\d.])5\s*มิลลิลิตร(?:(?![.;]|รับประทาน|บ้วนทิ้ง).)*?นาน\s*(?<![\d.])30\s*วินาที/u);
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 5, unit: "mL" });
      } else if (fixture.finding === "B11") {
        const unit = fixture.r5[0].doseAndRate[0].rateQuantity.unit;
        expect(member.amounts?.[0]?.rate).toMatchObject({ value: 100, unit });
        expect(texts.en).toMatch(new RegExp("\\bRate:\\s*100\\s+" + unit + "(?=\\s*(?:[.;]|$))", "u"));
        expect(texts.th).toMatch(new RegExp("อัตราการให้ยา:\\s*100\\s+" + unit + "(?=\\s*(?:[.;]|$))", "u"));
      } else if (fixture.finding === "B14") {
        expect(member.syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
          predicate: expect.objectContaining({ lemma: "swallow" }), polarity: release623425.AdvicePolarity.Negate
        }));
        expect(texts.en).toMatch(/\b(?:do not|don't|must not|never)\s+swallow\b/iu);
        expect(texts.th).toMatch(/(?:ห้าม|อย่า)\s*กลืน/u);
        expect(texts.en).toContain("at onset of pain");
        expect(texts.th).toMatch(/เมื่อเริ่ม(?:มี)?(?:อาการ)?ปวด/u);
      } else if (fixture.finding === "B15") {
        expect("30 minutes before breakfast and at dinner").not.toMatch(completeBothMeals.en);
        expect("ก่อนอาหารเช้า 30 นาที และที่อาหารเย็น").not.toMatch(completeBothMeals.th);
        for (const locale of ["en", "th"] as const) {
          const options = texts[locale].replace(locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ", "")
            .split(locale === "en" ? " or " : " หรือ ");
          expect(options).toHaveLength(2);
          expect(options[1]).toMatch(completeBothMeals[locale]);
        }
        expect(course.stages[0].administrations.map(m => m.schedule?.recurrence?.anchors)).toEqual([["CM", "CV"], ["ACM", "ACV"]]);
      } else if (fixture.finding === "B16") {
        expect("If SBP is over 100 and below 150, call the clinic.").not.toMatch(completeCallGuard);
        expect("If SBP is over 100, do not call the clinic.").not.toMatch(completeCallGuard);
        expect("Do not call the clinic if SBP is over 100.").not.toMatch(completeCallGuard);
        expect("If SBP is over 100, hold the before-breakfast dose and call the clinic unless you feel dizzy.").not.toMatch(completeCallGuard);
        expect("Call the clinic if SBP is over 100 unless you feel dizzy.").not.toMatch(completeCallGuard);
        expect("Call the clinic now, and if SBP is over 100, hold the before-breakfast dose.").not.toMatch(completeCallGuard);
        expect("If SBP is over 100, hold the before-breakfast dose. Call the clinic.").not.toMatch(completeCallGuard);
        expect("If SBP is over 100, hold the before-breakfast dose and call the clinic.").toMatch(completeCallGuard);
        expect("Call the clinic if SBP is over 100.").toMatch(completeCallGuard);
        expect("If SBP is not over 100, call the clinic.").not.toMatch(completeCallGuard);
        expect("If SBP is over 1000, call the clinic.").not.toMatch(completeCallGuard);
        for (const m of course.stages[0].administrations) {
          const graph = m.syntax!.instructionGraph!, call = graph.actions.findIndex(a => a.predicate.lemma === "call");
          expect(call).toBeGreaterThanOrEqual(0);
          expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: call }));
          const single = { kind: "course" as const, stages: [{ administrations: [m] }] };
          const callText = release623425.formatSig(single, "long", { locale: "en", realizationMode: "normalized" });
          expect(callText.match(/\bcall\b/giu)).toHaveLength(1);
          expect(callText).toMatch(completeCallGuard);
        }
      } else if (fixture.finding === "B17") {
        expect(course.stages[0].administrations.map(m => Boolean(m.predicate))).toEqual([false, false, true, true]);
        for (const locale of ["en", "th"] as const) {
          const alternatives = Array.from(texts[locale].matchAll(/\(([^()]*)\)/gu), match => match[1]);
          expect(alternatives).toHaveLength(2);
          for (const option of alternatives) {
            // R5 joins the same administrations with a comma; select the
            // actual administration heads so an independent right-eye follow-up
            // cannot be mistaken for the left administration's exception.
            const clauses = Array.from(option.matchAll(locale === "en"
              ? /\bInstill\b[^.;]*?(?=[.;]|,\s*Instill\b|$)/giu
              : /หยอดตา(?:ซ้าย|ขวา)[^.;]*?(?=[.;]|,\s*หยอดตา|$)/gu), match => match[0]);
            expect(clauses).toHaveLength(2);
            const [left, right] = clauses;
            expect(left).toContain(locale === "en" ? "left eye" : "ตาซ้าย");
            expect(left).not.toMatch(locale === "en" ? /\b(?:unless|if)\b/iu : /เว้นแต่|ถ้า/u);
            expect(right).toContain(locale === "en" ? "right eye" : "ตาขวา");
            expect(right).toMatch(locale === "en" ? /\bunless\s+(?:eye pain|pain in (?:the )?eye)\b/iu : /เว้นแต่\s*ปวดตา/u);
          }
        }
      }
      expect(course).toStrictEqual(courseBefore);
      expect(input).toStrictEqual(before);
    }
    if (parsed) expect(parsed).toStrictEqual(parsedBefore);
    expect(fixture).toStrictEqual(fixtureBefore);
  });
});

// FULL623589: independent fresh inputs and precise neighboring wording controls.
describe("FULL623589 complete locale and wording owners", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const fixtures: any[] = [
    {"id":"prn-absent-text-french-map","finding":"B01","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"démangeaisons"}]}]}}]}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"démangeaisons"}]}]}}]}]}]}},
    {"id":"prn-explicit-base-precedence","finding":"B01","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Itching of skin","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"คันจากรหัส"}]}]}}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"คันตามผู้สั่ง"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"démangeaisons"}]}]}}]}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Itching of skin","coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"Itching of skin","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"คันจากรหัส"}]}]}}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"คันตามผู้สั่ง"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"démangeaisons"}]}]}}]}]}]},"formatOptions":{"locale":"th-TH"}},
    {"id":"absolute-day-two-only","finding":"B06_B07","r6":{"step":[{"start":{"contextCode":{"coding":[{"system":"urn:ezmedicationinput:CodeSystem:course-phase-event","code":"treatment-day-start"}]},"offsetDuration":{"value":1,"unit":"d","system":"http://unitsofmeasure.org","code":"d"}},"end":{"contextCode":{"coding":[{"system":"urn:ezmedicationinput:CodeSystem:course-phase-event","code":"treatment-day-start"}]},"offsetDuration":{"value":2,"unit":"d","system":"http://unitsofmeasure.org","code":"d"}},"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"previous-phase-next-day","finding":"B06_B07","r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]},{"start":{"contextCode":{"coding":[{"system":"urn:ezmedicationinput:CodeSystem:course-phase-event","code":"previous-phase-next-day"}]},"offsetDuration":{"value":0,"unit":"d","system":"http://unitsofmeasure.org","code":"d"}},"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]}},
    {"id":"left-eye-article","finding":"B08","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"drop"}}],"site":{"text":"left eye","coding":[{"system":"http://snomed.info/sct","code":"8966001","display":"Left eye structure"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"the eye"}]}]}}}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"drop"}}],"site":{"concept":{"text":"left eye","coding":[{"system":"http://snomed.info/sct","code":"8966001","display":"Left eye structure"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"the eye"}]}]}}}}]}]},"formatOptions":{"locale":"en-GB"}},
    {"id":"left-eye-bare","finding":"B08","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"drop"}}],"site":{"text":"left eye","coding":[{"system":"http://snomed.info/sct","code":"8966001","display":"Left eye structure"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"eye"}]}]}}}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"drop"}}],"site":{"concept":{"text":"left eye","coding":[{"system":"http://snomed.info/sct","code":"8966001","display":"Left eye structure"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"eye"}]}]}}}}]}]},"formatOptions":{"locale":"en-GB"}},
    {"id":"left-eye-complete","finding":"B08","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"drop"}}],"site":{"text":"left eye","coding":[{"system":"http://snomed.info/sct","code":"8966001","display":"Left eye structure"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"left eye"}]}]}}}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"drop"}}],"site":{"concept":{"text":"left eye","coding":[{"system":"http://snomed.info/sct","code":"8966001","display":"Left eye structure"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"left eye"}]}]}}}}]}]},"formatOptions":{"locale":"en-GB"}},
    {"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"after 15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"หลัง 15 นาที"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"after 15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"หลัง 15 นาที"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"id":"negated-time-complete-translated","finding":"B09"},
    {"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"15 นาที"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"15 นาที"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"id":"negated-time-duration-translated","finding":"B09"},
    {"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"after 15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"warning"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"255234002","display":"After"}},{"url":"text","valueString":"after 15 minutes"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"},{"url":"polarity","valueCode":"negate"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"id":"negated-time-complete-source","finding":"B09"},
    {"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before breakfast, at home"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before breakfast, at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before breakfast, at home"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before breakfast, at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"id":"offset-comma-locative","finding":"B10","expectedQualifier":"at home"},
    {"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before breakfast at home"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before breakfast at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before breakfast at home"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before breakfast at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"id":"offset-locative","finding":"B10","expectedQualifier":"at home"},
    {"r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before breakfast, with water"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before breakfast, with water"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before breakfast, with water"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before breakfast, with water"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"id":"offset-comma-accompaniment","finding":"B10","expectedQualifier":"with water"},
    {"id":"additional-governed-first","finding":"B11","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"additionalInstruction":[{"text":"after the first administration","coding":[{"system":"urn:ezmedicationinput:CodeSystem:medication-instruction-concept","code":"after-first-administration","display":"after the first administration"}]}]}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"additionalInstruction":[{"text":"after the first administration","coding":[{"system":"urn:ezmedicationinput:CodeSystem:medication-instruction-concept","code":"after-first-administration","display":"after the first administration"}]}]}]}]}},
    {"id":"additional-bare-morning","finding":"B11","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"additionalInstruction":[{"text":"morning","coding":[{"system":"urn:ezmedicationinput:CodeSystem:medication-instruction-concept","code":"morning","display":"morning"}]}]}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"additionalInstruction":[{"text":"morning","coding":[{"system":"urn:ezmedicationinput:CodeSystem:medication-instruction-concept","code":"morning","display":"morning"}]}]}]}]}},
    {"id":"thai-prn-explicit-regional","finding":"B12","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"ปวดศีรษะ","coding":[{"system":"http://snomed.info/sct","code":"25064002","display":"Headache"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"มีอาการปวดหัว"}]}]}}]}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"ปวดศีรษะ","coding":[{"system":"http://snomed.info/sct","code":"25064002","display":"Headache"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"มีอาการปวดหัว"}]}]}}]}]}]},"formatOptions":{"locale":"th-TH"}},
    {"id":"thai-prn-source-only","finding":"B12","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"ปวดศีรษะ","coding":[{"system":"http://snomed.info/sct","code":"25064002","display":"Headache"}]}]}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"ปวดศีรษะ","coding":[{"system":"http://snomed.info/sct","code":"25064002","display":"Headache"}]}]}]}]},"formatOptions":{"locale":"th-TH"}},
    {"id":"thai-prn-coding-fallback","finding":"B12","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"ปวดศีรษะ","coding":[{"system":"http://snomed.info/sct","code":"25064002","display":"Headache","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"ปวดหัวจากรหัส"}]}]}}]}]}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"ปวดศีรษะ","coding":[{"system":"http://snomed.info/sct","code":"25064002","display":"Headache","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"ปวดหัวจากรหัส"}]}]}}]}]}]}]},"formatOptions":{"locale":"th-TH"}},
    {"id":"english-before-breakfast","finding":"B13","source":"Take 1 tablet before-breakfast","expectedEvent":"ACM"},
    {"id":"english-after-breakfast","finding":"B13","source":"Take 1 tablet after-breakfast","expectedEvent":"PCM"},
    {"id":"english-before-lunch","finding":"B13","source":"Take 1 tablet before-lunch","expectedEvent":"ACD"},
    {"id":"english-after-lunch","finding":"B13","source":"Take 1 tablet after-lunch","expectedEvent":"PCD"},
    {"id":"english-before-dinner","finding":"B13","source":"Take 1 tablet before-dinner","expectedEvent":"ACV"},
    {"id":"english-after-dinner","finding":"B13","source":"Take 1 tablet after-dinner","expectedEvent":"PCV"},
    {"id":"range-shared","finding":"B14","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"หน่วยปลายนิ้ว","_unit":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"fingertip units"}]}]}},"high":{"value":2,"unit":"หน่วยปลายนิ้ว","_unit":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"fingertip units"}]}]}}}}]}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"หน่วยปลายนิ้ว","_unit":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"fingertip units"}]}]}},"high":{"value":2,"unit":"หน่วยปลายนิ้ว","_unit":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"fingertip units"}]}]}}}}]}]}]},"expectedUnits":["fingertip units","fingertip units"]},
    {"id":"range-different","finding":"B14","r5":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"หน่วยปลายนิ้ว","_unit":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"small fingertip units"}]}]}},"high":{"value":2,"unit":"หน่วยปลายนิ้ว","_unit":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"large fingertip units"}]}]}}}}]}],"r6":{"step":[{"component":[{"id":"clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"หน่วยปลายนิ้ว","_unit":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"small fingertip units"}]}]}},"high":{"value":2,"unit":"หน่วยปลายนิ้ว","_unit":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"large fingertip units"}]}]}}}}]}]}]},"expectedUnits":["small fingertip units","large fingertip units"]},
    {"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"urn:clinic:cycle","code":"first-bleeding","display":"First day of bleeding","version":"clinic-2026","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-US"},{"url":"content","valueString":"US clinic day"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"UK clinic day"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"urn:clinic:cycle","code":"first-bleeding","display":"First day of bleeding","version":"clinic-2026","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-US"},{"url":"content","valueString":"US clinic day"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"UK clinic day"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}]}]},"id":"cycle-regional","finding":"B15","formatOptions":{"locale":"en-GB"},"expectedDayOne":"UK clinic day"},
    {"r5":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"urn:clinic:cycle","code":"first-bleeding","display":"First day of bleeding","version":"clinic-2026","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"base clinic day"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}],"r6":{"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"mg"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"urn:clinic:cycle","code":"first-bleeding","display":"First day of bleeding","version":"clinic-2026","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"base clinic day"}]}]}}},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"Cycle days 2 to 4"}]}]}]}]},"id":"cycle-base","finding":"B15","formatOptions":{"locale":"en-GB"},"expectedDayOne":"base clinic day"},
    {"id":"affirmative-guarded-call","finding":"B17","source":"Take 1 tablet 30 minutes before or 1 hour after breakfast. If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.","memberPreviews":true},
  ];
  const guard = "(?:if|when)\\s+(?:your\\s+)?(?:systolic\\s+(?:BP|blood pressure)|SBP)\\s+(?:is\\s+)?(?:over|above|greater\\s+than|>)\\s*(?<![\\d.])100(?!\\d|\\.\\d)";
  const guardedCall = new RegExp("(?:" + guard + "\\s*,?\\s*(?:(?![.;]|\\b(?:if|when)\\b).)*?\\bcall the clinic\\b(?=\\s*(?:[.;]|$))|\\bcall the clinic\\s*,?\\s+" + guard + "(?=\\s*(?:[.;]|$)))", "iu");
  const negatedCall = /\b(?:do\s+not|don't|never|must\s+not|should\s+not|cannot|can't)\s+call\s+the\s+clinic\b/iu;
  const affirmativeCall = (text: string) => guardedCall.test(text) && !negatedCall.test(text);
  for (const fixture of fixtures) it(fixture.finding + " " + fixture.id, () => {
    const original = structuredClone(fixture);
    const parsed = fixture.source === undefined ? undefined : release623425.parseSig(fixture.source);
    const parsedBefore = parsed && structuredClone(parsed);
    const inputs: any[] = parsed
      ? [parsed.meta.canonical.course, fresh(parsed.fhir), fresh(parsed.fhirNext)]
      : fixture.r5
        ? [release623425.importCanonicalCourse(fresh(fixture.r5)), fresh(fixture.r5), fresh(fixture.r6)]
        : [release623425.importCanonicalCourse(fresh(fixture.r6)), fresh(release623425.toFhirR5Dosages(fresh(fixture.r6))), fresh(fixture.r6)];
    for (const input of inputs) {
      const before = structuredClone(input);
      const course = release623425.importCanonicalCourse(input), courseBefore = structuredClone(course);
      const member = course.stages[0].administrations[0];
      const long = Object.fromEntries((["en", "th"] as const).map(locale => [locale,
        release623425.formatSig(input, "long", { locale, realizationMode: "normalized" })])) as Record<"en" | "th", string>;
      const selected = (style: "short" | "long") => release623425.formatSig(input, style,
        { realizationMode: "normalized", ...structuredClone(fixture.formatOptions ?? {}) });
      if (fixture.finding === "B01") {
        expect(member.asNeeded).toBe(true);
        expect(member.syntax?.prn?.reason?.coding?.code).toBe("418363000");
        if (fixture.id === "prn-absent-text-french-map") {
          expect(long.th).toContain("คัน");
          expect(long.th).not.toContain("Itching of skin");
          expect(member.syntax?.prn?.reason?.i18n?.fr).toBe("démangeaisons");
        } else for (const style of ["short", "long"] as const) {
          expect(selected(style)).toContain("คันตามผู้สั่ง");
          expect(selected(style)).not.toContain("คันจากรหัส");
        }
      } else if (fixture.finding === "B06_B07") {
        if (fixture.id === "absolute-day-two-only") {
          expect(course.stages).toHaveLength(1);
          expect(course.stages[0].start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 1, code: "d" } });
          expect(course.stages[0].end).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 2, code: "d" } });
          expect(long.en).toContain("On day 2 only:");
          expect(long.en).not.toContain("next day");
          expect(long.th).toContain("เฉพาะวันที่ 2:");
          expect(long.th).not.toContain("วันถัดไป");
        } else {
          expect(course.stages).toHaveLength(2);
          expect(course.stages[1].start?.anchor).toBe("previous-phase-next-day");
          expect(long.en).toContain("day after the previous phase");
          expect(long.th).toContain("วันถัดจากวันสุดท้ายของขั้นตอนก่อนหน้า");
        }
      } else if (fixture.finding === "B08") {
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "drop" });
        for (const style of ["short", "long"] as const) {
          expect(selected(style)).toContain("the left eye");
          expect(selected(style)).not.toContain("left the eye");
        }
      } else if (fixture.finding === "B09" || fixture.finding === "B10") {
        const graph = member.syntax!.instructionGraph!;
        const call = graph.actions.find(action => action.predicate.lemma === "call")!;
        const time = call.args.find(argument => argument.role === "time")!;
        expect(time.quantity).toMatchObject({ value: 15, unit: "min" });
        expect(time.relation).toBe(fixture.finding === "B09" ? "after" : "before");
        if (fixture.finding === "B09") {
          expect(call.polarity).toBe("negate");
          expect(long.en).toMatch(/\bDo not call the clinic after\s+15\s+minutes\b/u);
          if (fixture.id === "negated-time-complete-source")
            expect(long.th).toContain("after 15 minutes");
          else {
            expect(long.th).toMatch(/ห้ามโทรติดต่อคลินิกหลัง\s*15\s*นาที/u);
            expect(long.th).not.toContain("after 15 minutes");
          }
        } else {
          expect(time.normalized).toBe("CM");
          expect(long.en).toMatch(/\b15\s+minutes\s+before\s+breakfast\b/iu);
          expect(long.en).toContain(fixture.expectedQualifier);
        }
      } else if (fixture.finding === "B11") {
        if (fixture.id === "additional-governed-first") {
          expect(long.en).toContain("after the first administration");
          expect(long.en).not.toMatch(/\bat\s+after\b/iu);
        } else expect(long.en).toContain("in the morning");
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      } else if (fixture.finding === "B12") {
        expect(member.syntax?.prn?.reason?.coding?.code).toBe("25064002");
        for (const style of ["short", "long"] as const) {
          expect(selected(style)).toContain(fixture.id === "thai-prn-explicit-regional" ? "มีอาการปวดหัว" : "ปวดศีรษะ");
          expect(selected(style)).not.toContain("ปวดหัวจากรหัส");
        }
      } else if (fixture.finding === "B13") {
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1 });
        expect(member.schedule?.recurrence?.anchors).toEqual([fixture.expectedEvent]);
        expect(long.en).toContain(fixture.id.replace("english-", "").replace("-", " "));
      } else if (fixture.finding === "B14") {
        const range = member.amounts?.[0]?.range!;
        expect(range.low).toMatchObject({ value: 1, unit: "หน่วยปลายนิ้ว" });
        expect(range.high).toMatchObject({ value: 2, unit: "หน่วยปลายนิ้ว" });
        expect(release623425.hasUntranslatedText(input, "en")).toBe(false);
        expect(long.en).not.toContain("หน่วยปลายนิ้ว");
        if (fixture.id === "range-shared")
          expect(long.en).toMatch(/(?<![\d.])1\s*(?:to|[–-])\s*2\s+fingertip units\b/u);
        else {
          expect(long.en).toContain("1 small fingertip units");
          expect(long.en).toContain("2 large fingertip units");
        }
      } else if (fixture.finding === "B15") {
        for (const style of ["short", "long"] as const) {
          expect(selected(style)).toContain(fixture.expectedDayOne);
          expect(selected(style)).not.toContain("US clinic day");
        }
      } else if (fixture.finding === "B17") {
        for (const text of [
          "If SBP is over 100, do not call the clinic.",
          "Do not call the clinic if SBP is over 100.",
          "If SBP is over 100, never call the clinic.",
          "Call the clinic now, and if SBP is over 100, hold the dose.",
          "If SBP is over 100, hold the before-breakfast dose and call the clinic unless you feel dizzy.",
          "Call the clinic if SBP is over 100 unless you feel dizzy."
        ]) expect(affirmativeCall(text)).toBe(false);
        for (const text of [
          "If SBP is over 100, call the clinic.",
          "Call the clinic if SBP is over 100.",
          "If SBP is over 100, hold the before-breakfast dose and call the clinic.",
          "If SBP is over 100, do not take the dose and call the clinic."
        ]) expect(affirmativeCall(text)).toBe(true);
        for (const m of course.stages[0].administrations) {
          const graph = m.syntax!.instructionGraph!;
          const index = graph.actions.findIndex(action => action.predicate.lemma === "call");
          expect(index).toBeGreaterThanOrEqual(0);
          expect(graph.actions[index].polarity ?? "affirm").toBe("affirm");
          expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: index }));
          const single = { kind: "course" as const, stages: [{ administrations: [m] }] };
          expect(affirmativeCall(release623425.formatSig(single, "long", { locale: "en", realizationMode: "normalized" }))).toBe(true);
        }
      }
      expect(course).toStrictEqual(courseBefore);
      expect(input).toStrictEqual(before);
    }
    if (parsed) expect(parsed).toStrictEqual(parsedBefore);
    expect(fixture).toStrictEqual(original);
  });
});


describe("FULL623589 admitted PRN fallback ownership", () => {
  it("preserves an independent whole map when an unadmitted Coding map has the same label", () => {
    const fixture: any = {"id":"thai-prn-whole-equals-unadmitted-coding","finding":"B12","r5":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"ปวดศีรษะตามบันทึกคลินิก","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"มีอาการปวดหัวตามบันทึกคลินิก"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"25064002","display":"Headache","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"มีอาการปวดหัวตามบันทึกคลินิก"}]}]}}]}]}],"r6":{"step":[{"component":[{"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"ปวดศีรษะตามบันทึกคลินิก","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"มีอาการปวดหัวตามบันทึกคลินิก"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"25064002","display":"Headache","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"มีอาการปวดหัวตามบันทึกคลินิก"}]}]}}]}]}]}]},"formatOptions":{"locale":"th-TH"},"expectedSource":"ปวดศีรษะตามบันทึกคลินิก","expectedTranslation":"มีอาการปวดหัวตามบันทึกคลินิก"};
    const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
    const inputs = [release623425.importCanonicalCourse(fresh(fixture.r5)), fresh(fixture.r5), fresh(fixture.r6)];
    for (const input of inputs) {
      const before = structuredClone(input);
      const course = release623425.importCanonicalCourse(input), courseBefore = structuredClone(course);
      const reason = course.stages[0].administrations[0].syntax!.prn!.reason!;
      expect(reason.text).toBe(fixture.expectedSource);
      expect(reason.i18n?.["th-th"]).toBe(fixture.expectedTranslation);
      expect(reason.coding?.i18n?.["th-th"]).toBe(fixture.expectedTranslation);
      expect(reason.coding?.code).toBe("25064002");
      for (const style of ["short", "long"] as const) {
        const text = release623425.formatSig(input, style, { locale: "th-TH", realizationMode: "normalized" });
        expect(text).toContain(fixture.expectedTranslation);
        expect(text).not.toContain(fixture.expectedSource);
      }
      expect(course).toStrictEqual(courseBefore);
      expect(input).toStrictEqual(before);
    }
  });
});

// FULL623865: independently supplied wire wording, typed identity, and exact neighboring controls.
import * as release623865 from "../src/index";

type Release623865Expected =
  | { kind: "range-eye"; allocation: "total" | "per-target"; display: string | null }
  | { kind: "range-mg"; normalized: { unit: string; unitKind: string; unitSemantics: { unit: string; kind: string } } }
  | { kind: "time"; normalized: string; label: string; locale: "en" | "th"; fragment: string; quantity: { value: number; unit: string } }
  | { kind: "cycle"; qualifier: string; days: number[] }
  | { kind: "prn-regional"; label: string }
  | { kind: "method-audit"; thaiAudit: boolean }
  | { kind: "all-volumes"; values: number[] }
  | { kind: "patch"; thaiLabel: string }
  | { kind: "prn-projection"; text: string; thaiLabel: string; coding: { system: string; code: string; display: string } };
interface Release623865Fixture {
  id: string;
  finding: string;
  source?: string;
  r5?: FhirDosage[];
  r6?: FhirR6DosageInstruction;
  expected: Release623865Expected;
  formatOptions?: FormatOptions;
  provider?: { kind: string; locale: string };
}

describe("FULL623865 complete Release wording and identity", () => {
  const fixtures = [
    {"id":"range-eye-per-target","finding":"I01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}},"high":{"value":2,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"per-target"}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"concept":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]}},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}},"high":{"value":2,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"per-target"}]}]}]},"expected":{"kind":"range-eye","allocation":"per-target","display":"ophthalmic drops"}},
    {"id":"range-eye-total","finding":"I01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}},"high":{"value":2,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"total"}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"concept":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]}},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}},"high":{"value":2,"unit":"drop","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"ophthalmic drops"}]}]}}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"total"}]}]}]},"expected":{"kind":"range-eye","allocation":"total","display":"ophthalmic drops"}},
    {"id":"range-eye-stock","finding":"I01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop"},"high":{"value":2,"unit":"drop"}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"per-target"}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Instill"},"site":{"concept":{"text":"both eyes","coding":[{"system":"http://snomed.info/sct","code":"40638003","display":"Both eyes"}]}},"doseAndRate":[{"doseRange":{"low":{"value":1,"unit":"drop"},"high":{"value":2,"unit":"drop"}}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-dose-allocation","valueCode":"per-target"}]}]}]},"expected":{"kind":"range-eye","allocation":"per-target","display":null}},
    {"id":"range-mg-thai","finding":"B01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":250,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มก."}]}]}},"high":{"value":500,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มก."}]}]}}}}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":250,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มก."}]}]}},"high":{"value":500,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มก."}]}]}}}}]}]}]},"expected":{"kind":"range-mg","normalized":{"unit":"mg","unitKind":"metric","unitSemantics":{"unit":"mg","kind":"metric"}}},"formatOptions":{"locale":"th"},"importPreview":true},
    {"id":"range-mg-stock","finding":"B01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":250,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg"},"high":{"value":500,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg"}}}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseRange":{"low":{"value":250,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg"},"high":{"value":500,"unit":"mg","system":"http://unitsofmeasure.org","code":"mg"}}}]}]}]},"expected":{"kind":"range-mg","normalized":{"unit":"mg","unitKind":"metric","unitSemantics":{"unit":"mg","kind":"metric"}}},"formatOptions":{"locale":"th"},"importPreview":true},
    {"id":"event-qualified-complete","finding":"I09","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"breakfast at home minus 15 minutes on dialysis days"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"breakfast at home minus 15 minutes on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"breakfast at home minus 15 minutes on dialysis days"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"breakfast at home minus 15 minutes on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"CM","label":"breakfast at home minus 15 minutes on dialysis days","locale":"en","fragment":"breakfast at home minus 15 minutes on dialysis days","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"event-locative-anchor","finding":"I09","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"breakfast at home"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"breakfast at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"breakfast at home"},{"url":"normalized","valueString":"CM"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"breakfast at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"CM","label":"breakfast at home","locale":"en","fragment":"15 minutes before breakfast at home","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-qualified-anchor","finding":"I10","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before 08:00 on dialysis days"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00 on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before 08:00 on dialysis days"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00 on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"before 08:00 on dialysis days","locale":"en","fragment":"15 minutes before 08:00 on dialysis days","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-bare-anchor","finding":"I10","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before 08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"before 08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"before 08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"before 08:00","locale":"en","fragment":"15 minutes before 08:00","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-complete-measured","finding":"I10","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"15 minutes before 08:00 on dialysis days"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"15 minutes before 08:00 on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"15 minutes before 08:00 on dialysis days"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"15 minutes before 08:00 on dialysis days"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"15 minutes before 08:00 on dialysis days","locale":"en","fragment":"15 minutes before 08:00 on dialysis days","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-complete-later-offset","finding":"I10","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00 on dialysis days minus 15 minutes"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"08:00 on dialysis days minus 15 minutes"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00 on dialysis days minus 15 minutes"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"08:00 on dialysis days minus 15 minutes"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"08:00 on dialysis days minus 15 minutes","locale":"en","fragment":"08:00 on dialysis days minus 15 minutes","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-qualified-selected-seconds","finding":"I10","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00 at home"},{"url":"normalized","valueString":"08:00:30"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"08:00 at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"08:00 at home"},{"url":"normalized","valueString":"08:00:30"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"08:00 at home"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00:30","label":"08:00 at home","locale":"en","fragment":"15 minutes before 08:00:30 at home","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-stock-selected-anchor","finding":"B04","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"8 a.m."},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"8 a.m."}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"8 a.m."},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"8 a.m."}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"8 a.m.","locale":"en","fragment":"15 minutes before 8 a.m.","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"}},
    {"id":"clock-custom-direct-time-contract","finding":"B04","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"8 a.m."},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"8 a.m."}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"8 a.m."},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"8 a.m."}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"8 a.m.","locale":"en","fragment":"15 minutes before 8 a.m.","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"en"},"provider":{"locale":"en","kind":"direct-time"}},
    {"id":"clock-thai-selected-anchor","finding":"B04","r5":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"ก่อน08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"ก่อน08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}],"r6":{"step":[{"component":[{"id":"clock-row","extension":[{"id":"clinic-instructions","url":"urn:ezmedicationinput:StructureDefinition:medication-instruction-graph","extension":[{"url":"sourceLocale","valueCode":"en"},{"url":"action","id":"call-action","extension":[{"url":"sourceText","_valueString":{"id":"clinic-source-metadata"}},{"url":"force","valueCode":"sequence"},{"url":"predicateLemma","valueString":"call"},{"url":"predicateDisplay","valueString":"Call"},{"url":"semanticClass","valueString":"counsel"},{"url":"spanStart","valueInteger":0},{"url":"spanEnd","valueInteger":0},{"url":"argument","extension":[{"url":"role","valueCode":"object"},{"url":"text","valueString":"the clinic"},{"url":"normalized","valueString":"the clinic"},{"url":"translation","extension":[{"url":"locale","valueCode":"en"},{"url":"text","valueString":"the clinic"}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"คลินิก"}]}]},{"id":"selected-clock","url":"argument","extension":[{"url":"role","valueCode":"time"},{"url":"relationCoding","valueCoding":{"system":"http://snomed.info/sct","code":"421718005","display":"Before - dosing instruction fragment"}},{"url":"text","valueString":"ก่อน08:00"},{"url":"normalized","valueString":"08:00"},{"url":"quantity","extension":[{"url":"value","valueDecimal":15},{"url":"unit","valueString":"min","_valueString":{"id":"duration-unit"}}]},{"url":"translation","extension":[{"url":"locale","valueCode":"th"},{"url":"text","valueString":"ก่อน08:00"}]}]},{"url":"urn:clinic:action-proof","valueString":"retain"}]}]}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}]}]}]},"expected":{"kind":"time","normalized":"08:00","label":"ก่อน08:00","locale":"th","fragment":"15 นาทีก่อน08:00","quantity":{"value":15,"unit":"min"}},"formatOptions":{"locale":"th"}},
    {"id":"cycle-duplicate-day-one","finding":"O01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)"}},{"url":"dayOneSource","valueString":"the first day of full menstrual flow, not spotting"},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"the first day of full menstrual flow, not spotting"}]}],"additionalInstruction":[{"text":"the first day of full menstrual flow, not spotting"}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)"}},{"url":"dayOneSource","valueString":"the first day of full menstrual flow, not spotting"},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"the first day of full menstrual flow, not spotting"}]}],"additionalInstruction":[{"text":"the first day of full menstrual flow, not spotting"}]}]}]},"expected":{"kind":"cycle","qualifier":"the first day of full menstrual flow, not spotting","days":[2,3,4]}},
    {"id":"cycle-independent-day-one","finding":"O01","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)"}},{"url":"dayOneSource","valueString":"the first day of full menstrual flow, not spotting"},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"the first day of full menstrual flow, not spotting"}]}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"modifierExtension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility","extension":[{"url":"day","valueInteger":2},{"url":"day","valueInteger":3},{"url":"day","valueInteger":4},{"url":"dayOneEvent","valueCoding":{"system":"http://snomed.info/sct","code":"769564007","display":"Onset of menstrual cycle (qualifier value)"}},{"url":"dayOneSource","valueString":"the first day of full menstrual flow, not spotting"},{"url":"reason","valueCode":"cycle-day eligibility"},{"url":"source","valueString":"the first day of full menstrual flow, not spotting"}]}]}]}]},"expected":{"kind":"cycle","qualifier":"the first day of full menstrual flow, not spotting","days":[2,3,4]}},
    {"id":"prn-regional-request","finding":"B06","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Pain","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic pain"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"clinic aching"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"22253000","display":"Pain"}]}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Pain","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic pain"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"clinic aching"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"22253000","display":"Pain"}]}]}]}]},"expected":{"kind":"prn-regional","label":"clinic aching"},"formatOptions":{"locale":"en-GB"}},
    {"id":"prn-base-request","finding":"B06","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Pain","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic pain"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"clinic aching"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"22253000","display":"Pain"}]}]}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Pain","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic pain"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en-GB"},{"url":"content","valueString":"clinic aching"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"22253000","display":"Pain"}]}]}]}]},"expected":{"kind":"prn-regional","label":"clinic pain"},"formatOptions":{"locale":"en"}},
    {"id":"method-qualified-untranslated","finding":"B07","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Apply thinly with the supplied applicator","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}]}}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Apply thinly with the supplied applicator","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}]}}]}]},"expected":{"kind":"method-audit","thaiAudit":true}},
    {"id":"method-stock-covered","finding":"B07","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"To be spread thinly","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}]}}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"To be spread thinly","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}]}}]}]},"expected":{"kind":"method-audit","thaiAudit":false}},
    {"id":"method-qualified-translated","finding":"B07","r5":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Apply thinly with the supplied applicator","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ทาบางๆ ด้วยอุปกรณ์ที่ให้มา"}]}]}}}],"r6":{"step":[{"component":[{"id":"release-clinic-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"method":{"text":"Apply thinly with the supplied applicator","coding":[{"system":"http://snomed.info/sct","code":"420162004","display":"To be spread thinly"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"ทาบางๆ ด้วยอุปกรณ์ที่ให้มา"}]}]}}}]}]},"expected":{"kind":"method-audit","thaiAudit":false}},
    {"id":"rinse-five-saline","finding":"B09","source":"Rinse 5 mL saline","expected":{"kind":"all-volumes","values":[5]}},
    {"id":"rinse-five","finding":"B09","source":"Rinse 5 mL","expected":{"kind":"all-volumes","values":[5]}},
    {"id":"rinse-ten-with","finding":"B09","source":"Rinse with 10 mL of saline twice daily","expected":{"kind":"all-volumes","values":[10]}},
    {"id":"rinse-ten-direct","finding":"B09","source":"Rinse 10 mL of saline twice daily","expected":{"kind":"all-volumes","values":[10]}},
    {"id":"patch-distinct-thai-quantity","finding":"B14","r5":[{"method":{"text":"Apply"},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"patch","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic patch"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"แผ่นยาคลินิก"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"timbre"}]}]}}}]}],"r6":{"step":[{"component":[{"method":{"text":"Apply"},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"patch","_unit":{"id":"selected-clinic-unit","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"en"},{"url":"content","valueString":"clinic patch"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"แผ่นยาคลินิก"}]},{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"fr"},{"url":"content","valueString":"timbre"}]}]}}}]}]}]},"expected":{"kind":"patch","thaiLabel":"แผ่นยาคลินิก"}},
    {"id":"prn-explicit-projection-translation","finding":"B20","r5":[{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Wound itching","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"คันแผลตามที่คลินิกระบุ"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"อาการคันตามที่ระบุ"}]}]}],"r6":{"step":[{"component":[{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"Wound itching","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"คันแผลตามที่คลินิกระบุ"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"418363000","display":"อาการคันตามที่ระบุ"}]}]}]}]},"expected":{"kind":"prn-projection","text":"Wound itching","thaiLabel":"คันแผลตามที่คลินิกระบุ","coding":{"system":"http://snomed.info/sct","code":"418363000","display":"อาการคันตามที่ระบุ"}}},
  ] as unknown as Release623865Fixture[];
  const clone = <T,>(value: T): T => structuredClone(value);
  const literalCount = (text: string, fragment: string) =>
    text.toLocaleLowerCase("en").split(fragment.toLocaleLowerCase("en")).length - 1;
  const allVolumes = (text: string) => Array.from(
    text.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:mL\b|มิลลิลิตร|มล\.)/giu),
    match => Number(match[1]));

  for (const fixture of fixtures) it(fixture.finding + " " + fixture.id, () => {
    const fixtureBefore = clone(fixture);
    const parsed = fixture.source === undefined ? undefined : release623865.parseSig(fixture.source);
    const parsedBefore = parsed && clone(parsed);
    const inputs: Array<Parameters<typeof release623865.importCanonicalCourse>[0]> = parsed
      ? [parsed.meta.canonical.course, clone(parsed.fhir), clone(parsed.fhirNext)]
      : [release623865.importCanonicalCourse(clone(fixture.r5!)),
        clone(fixture.r5!), clone(fixture.r6!)];
    const exercise = () => {
      for (const input of inputs) {
        const inputBefore = clone(input);
        const course = release623865.importCanonicalCourse(input), courseBefore = clone(course);
        const member = course.stages[0].administrations[0];
        const texts = Object.fromEntries((["en", "th"] as const).map(locale => [locale,
          Object.fromEntries((["short", "long"] as const).map(style => [style,
            release623865.formatSig(input, style, { locale, realizationMode: "normalized" })]))
        ])) as Record<"en" | "th", Record<"short" | "long", string>>;
        const expected = fixture.expected;
        if (expected.kind === "range-eye") {
          expect(member.amounts?.[0]?.range?.low).toMatchObject({ value: 1, unit: "drop" });
          expect(member.amounts?.[0]?.range?.high).toMatchObject({ value: 2, unit: "drop" });
          expect(member.doseAllocation).toBe(expected.allocation);
          expect(member.target?.coding).toEqual(fixture.r5![0].site!.coding);
          for (const style of ["short", "long"] as const) {
            expect(texts.en[style]).toMatch(/(?<![\d.])1\s*(?:to|[–-])\s*2(?![\d.])/u);
            if (typeof expected.display === "string") expect(texts.en[style]).toContain(expected.display);
          }
          if (expected.allocation === "per-target") {
            expect(texts.en.long).toContain("each eye");
            expect(texts.en.long).not.toContain("across 2 sites");
            expect(texts.th.long).toContain("ตาข้างละ");
          } else {
            expect(texts.en.long).not.toContain("each eye");
            expect(texts.th.long).not.toContain("ตาข้างละ");
          }
        } else if (expected.kind === "range-mg") {
          expect(member.amounts?.[0]?.range?.low).toMatchObject({ value: 250, unit: "mg" });
          expect(member.amounts?.[0]?.range?.high).toMatchObject({ value: 500, unit: "mg" });
          const projected = release623865.projectCanonicalCourse(course).fhir[0];
          expect(projected.doseAndRate?.[0]?.doseRange).toStrictEqual(fixture.r5![0].doseAndRate![0].doseRange);
          for (const locale of ["en", "th"] as const) {
            const imported = release623865.fromFhirDosage(clone(projected), { locale, realizationMode: "normalized" });
            expect(imported.meta.normalized).toMatchObject(expected.normalized);
            expect(imported.fhir).toStrictEqual(projected);
          }
        } else if (expected.kind === "time") {
          const action = member.syntax?.instructionGraph?.actions.find(item => item.predicate.lemma === "call");
          expect(action).toBeDefined();
          const time = action!.args.find(argument => argument.role === "time")!;
          expect(time.text).toBe(expected.label);
          expect(time.normalized).toBe(expected.normalized);
          expect(time.quantity).toMatchObject(expected.quantity);
          expect(time.sourceRelationCoding).toStrictEqual({
            system: "http://snomed.info/sct", code: "421718005", display: "Before - dosing instruction fragment"
          });
          expect(time.i18n?.[expected.locale]).toBe(expected.label);
          expect(time.sourceId).toBe("selected-clock");
          expect(time.quantity?.fieldMetadata?.unit).toStrictEqual({ _valueString: { id: "duration-unit" } });
          const selected = texts[expected.locale].long;
          expect(selected).toContain(expected.fragment);
          expect(literalCount(selected, expected.fragment)).toBe(1);
          expect(Array.from(selected.matchAll(/(?<![\d.])15(?![\d.])/gu))).toHaveLength(1);
          // Existing short formatting owns the primary dose; separate graph Call instructions are long wording.
          expect(texts.en.short).toBe("1 tab 1x/d 08:00");
          expect(texts.th.short).toBe("1 เม็ด วันละครั้ง 08:00");
        } else if (expected.kind === "cycle") {
          expect(member.cycleDays?.days).toStrictEqual(expected.days);
          expect(member.cycleDays?.dayOneSourceText).toBe(expected.qualifier);
          expect(member.cycleDays?.dayOneEvent?.code).toBe("769564007");
          for (const locale of ["en", "th"] as const) for (const style of ["short", "long"] as const) {
            expect(texts[locale][style].toLocaleLowerCase("en")).toContain(expected.qualifier.toLocaleLowerCase("en"));
            expect(literalCount(texts[locale][style], expected.qualifier)).toBe(1);
          }
        } else if (expected.kind === "prn-regional") {
          expect(member.asNeeded).toBe(true);
          expect(member.syntax?.prn?.reason).toMatchObject({
            text: "Pain", i18n: { en: "clinic pain", "en-gb": "clinic aching" },
            coding: { system: "http://snomed.info/sct", code: "22253000", display: "Pain" }
          });
          const optionsBefore = clone(fixture.formatOptions);
          for (const style of ["short", "long"] as const) {
            const value = release623865.formatSig(input, style,
              { realizationMode: "normalized", ...clone(fixture.formatOptions!) });
            expect(value).toContain(expected.label);
            expect(literalCount(value, expected.label)).toBe(1);
          }
          expect(fixture.formatOptions).toStrictEqual(optionsBefore);
        } else if (expected.kind === "method-audit") {
          expect(member.method?.text).toBe(fixture.r5![0].method!.text);
          expect(member.method?.coding).toStrictEqual(fixture.r5![0].method!.coding);
          expect(member.method?._text).toStrictEqual(fixture.r5![0].method!._text);
          expect(release623865.hasUntranslatedText(input, "th")).toBe(expected.thaiAudit);
        } else if (expected.kind === "all-volumes") {
          expect(member.amounts?.[0]?.quantity).toMatchObject({ value: expected.values[0], unit: "mL" });
          for (const locale of ["en", "th"] as const) for (const style of ["short", "long"] as const)
            expect(allVolumes(texts[locale][style])).toStrictEqual(expected.values);
        } else if (expected.kind === "patch") {
          expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "patch" });
          for (const style of ["short", "long"] as const) {
            expect(texts.th[style]).toContain(expected.thaiLabel);
            const escaped = expected.thaiLabel.replace(/[.*+?^{}$()|[\]\\]/gu, "\\$&");
            const quantities = Array.from(texts.th[style].matchAll(
              new RegExp("(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s+" + escaped, "gu")), match => Number(match[1]));
            expect(quantities).toStrictEqual([1]);
          }
        } else if (expected.kind === "prn-projection") {
          expect(member.asNeeded).toBe(true);
          expect(member.syntax?.prn?.reason).toMatchObject({
            text: expected.text, coding: expected.coding, i18n: { th: expected.thaiLabel }
          });
          const projected = release623865.projectCanonicalCourse(course).fhirNext;
          const concepts = projected.step![0].component[0].asNeededFor;
          expect(concepts).toStrictEqual(fixture.r6!.step![0].component[0].asNeededFor);
          const freshWire = JSON.parse(JSON.stringify(projected)) as FhirR6DosageInstruction;
          const reimported = release623865.importCanonicalCourse(freshWire);
          expect(reimported.stages[0].administrations[0].syntax?.prn?.reason).toStrictEqual(member.syntax?.prn?.reason);
          for (const style of ["short", "long"] as const) {
            expect(texts.th[style]).toContain(expected.thaiLabel);
            expect(release623865.formatSig(freshWire, style, { locale: "th", realizationMode: "normalized" }))
              .toContain(expected.thaiLabel);
          }
        }
        expect(input).toStrictEqual(inputBefore);
        expect(course).toStrictEqual(courseBefore);
      }
    };
    if (fixture.provider?.kind === "direct-time") {
      const stock = release623865.getInstructionActionLocaleAdapter(fixture.provider.locale);
      let selectedAdapter = stock;
      const calls: Array<{ count: number; before: unknown[]; after: unknown[] }> = [];
      release623865.registerInstructionActionLocaleAdapter({
        ...stock,
        directTime: function(time, selected, relation, locale) {
          const before = clone(Array.from(arguments));
          const result = stock.directTime?.call(this, time, selected, relation, locale);
          calls.push({ count: arguments.length,
            before, after: clone(Array.from(arguments)) });
          return result;
        }
      });
      selectedAdapter = release623865.getInstructionActionLocaleAdapter(fixture.provider.locale);
      try {
        exercise();
        expect(calls.length).toBeGreaterThan(0);
        for (const call of calls) {
          expect(call.count).toBe(4);
          expect(call.after).toStrictEqual(call.before);
        }
      } finally {
        release623865.registerInstructionActionLocaleAdapter(stock);
        expect(release623865.getInstructionActionLocaleAdapter(fixture.provider.locale)).toStrictEqual(stock);
      }
    } else exercise();
    expect(parsed).toStrictEqual(parsedBefore);
    expect(fixture).toStrictEqual(fixtureBefore);
  });
});

// FULL624627: selected wording and complete callback defaults.
import * as release624627 from "../src/index";
import { bodySiteTextWithLaterality as release624627Laterality } from "../src/body-site-lookup";
import { SNOMED_CT_BILATERAL_QUALIFIER_CODE as release624627Both } from "../src/snomed";
describe("FULL624627 complete selected wording and callback defaults", () => {
  const fixtures: any[] = [
  {
    "id": "ordered-rate-qualified-display",
    "finding": "I10",
    "r5": [
      {
        "id": "ordered-rate-qualified-display",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve ordered-rate-qualified-display"
          }
        ],
        "doseAndRate": [
          {
            "type": {
              "coding": [
                {
                  "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                  "code": "ordered",
                  "display": "Ordered for the loading dose only",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "อัตราที่สั่งสำหรับขนาดยาเริ่มต้นเท่านั้น"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            },
            "rateQuantity": {
              "value": 2,
              "unit": "mg/h",
              "system": "http://unitsofmeasure.org",
              "code": "mg/h"
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "ordered-rate-qualified-display-course",
      "step": [
        {
          "component": [
            {
              "id": "ordered-rate-qualified-display",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve ordered-rate-qualified-display"
                }
              ],
              "doseAndRate": [
                {
                  "type": {
                    "coding": [
                      {
                        "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                        "code": "ordered",
                        "display": "Ordered for the loading dose only",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "th"
                                },
                                {
                                  "url": "content",
                                  "valueString": "อัตราที่สั่งสำหรับขนาดยาเริ่มต้นเท่านั้น"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ]
                  },
                  "rateQuantity": {
                    "value": 2,
                    "unit": "mg/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "role",
      "code": "ordered",
      "amountKind": "rate",
      "display": "Ordered for the loading dose only",
      "thai": "อัตราที่สั่งสำหรับขนาดยาเริ่มต้นเท่านั้น",
      "qualified": true
    }
  },
  {
    "id": "ordered-dose-qualified-display",
    "finding": "I10",
    "r5": [
      {
        "id": "ordered-dose-qualified-display",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve ordered-dose-qualified-display"
          }
        ],
        "doseAndRate": [
          {
            "type": {
              "coding": [
                {
                  "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                  "code": "ordered",
                  "display": "Ordered with renal qualifier",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "ขนาดยาที่สั่งพร้อมข้อกำหนดไต"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            },
            "doseQuantity": {
              "value": 2,
              "unit": "mg",
              "system": "http://unitsofmeasure.org",
              "code": "mg"
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "ordered-dose-qualified-display-course",
      "step": [
        {
          "component": [
            {
              "id": "ordered-dose-qualified-display",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve ordered-dose-qualified-display"
                }
              ],
              "doseAndRate": [
                {
                  "type": {
                    "coding": [
                      {
                        "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                        "code": "ordered",
                        "display": "Ordered with renal qualifier",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "th"
                                },
                                {
                                  "url": "content",
                                  "valueString": "ขนาดยาที่สั่งพร้อมข้อกำหนดไต"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ]
                  },
                  "doseQuantity": {
                    "value": 2,
                    "unit": "mg",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "role",
      "code": "ordered",
      "amountKind": "dose",
      "display": "Ordered with renal qualifier",
      "thai": "ขนาดยาที่สั่งพร้อมข้อกำหนดไต",
      "qualified": true
    }
  },
  {
    "id": "calculated-rate-qualified-display",
    "finding": "I10",
    "r5": [
      {
        "id": "calculated-rate-qualified-display",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve calculated-rate-qualified-display"
          }
        ],
        "doseAndRate": [
          {
            "type": {
              "coding": [
                {
                  "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                  "code": "calculated",
                  "display": "Calculated for the loading dose only",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "อัตราที่คำนวณสำหรับขนาดยาเริ่มต้นเท่านั้น"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            },
            "rateQuantity": {
              "value": 2,
              "unit": "mg/h",
              "system": "http://unitsofmeasure.org",
              "code": "mg/h"
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "calculated-rate-qualified-display-course",
      "step": [
        {
          "component": [
            {
              "id": "calculated-rate-qualified-display",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve calculated-rate-qualified-display"
                }
              ],
              "doseAndRate": [
                {
                  "type": {
                    "coding": [
                      {
                        "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                        "code": "calculated",
                        "display": "Calculated for the loading dose only",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "th"
                                },
                                {
                                  "url": "content",
                                  "valueString": "อัตราที่คำนวณสำหรับขนาดยาเริ่มต้นเท่านั้น"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ]
                  },
                  "rateQuantity": {
                    "value": 2,
                    "unit": "mg/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "role",
      "code": "calculated",
      "amountKind": "rate",
      "display": "Calculated for the loading dose only",
      "thai": "อัตราที่คำนวณสำหรับขนาดยาเริ่มต้นเท่านั้น",
      "qualified": true
    }
  },
  {
    "id": "ordered-rate-stock-display",
    "finding": "I10",
    "r5": [
      {
        "id": "ordered-rate-stock-display",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve ordered-rate-stock-display"
          }
        ],
        "doseAndRate": [
          {
            "type": {
              "coding": [
                {
                  "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                  "code": "ordered",
                  "display": "Ordered"
                }
              ]
            },
            "rateQuantity": {
              "value": 2,
              "unit": "mg/h",
              "system": "http://unitsofmeasure.org",
              "code": "mg/h"
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "ordered-rate-stock-display-course",
      "step": [
        {
          "component": [
            {
              "id": "ordered-rate-stock-display",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve ordered-rate-stock-display"
                }
              ],
              "doseAndRate": [
                {
                  "type": {
                    "coding": [
                      {
                        "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                        "code": "ordered",
                        "display": "Ordered"
                      }
                    ]
                  },
                  "rateQuantity": {
                    "value": 2,
                    "unit": "mg/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "role",
      "code": "ordered",
      "amountKind": "rate",
      "display": "Ordered",
      "thai": null,
      "qualified": false
    }
  },
  {
    "id": "bilateral-plural-stock",
    "finding": "B03",
    "r5": [
      {
        "id": "bilateral-plural-stock",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve bilateral-plural-stock"
          }
        ],
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "drop"
            }
          }
        ],
        "site": {
          "text": "both eyes",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "en"
                  },
                  {
                    "url": "content",
                    "valueString": "eyes"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "id": "bilateral-plural-stock-course",
      "step": [
        {
          "component": [
            {
              "id": "bilateral-plural-stock",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve bilateral-plural-stock"
                }
              ],
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "drop"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "both eyes",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en"
                          },
                          {
                            "url": "content",
                            "valueString": "eyes"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en",
      "pairedSiteWording": "both"
    },
    "expected": {
      "kind": "bilateral",
      "label": "eyes",
      "wording": "both eyes"
    }
  },
  {
    "id": "bilateral-singular-stock",
    "finding": "B03",
    "r5": [
      {
        "id": "bilateral-singular-stock",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve bilateral-singular-stock"
          }
        ],
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "drop"
            }
          }
        ],
        "site": {
          "text": "both eyes",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "en"
                  },
                  {
                    "url": "content",
                    "valueString": "eye"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "id": "bilateral-singular-stock-course",
      "step": [
        {
          "component": [
            {
              "id": "bilateral-singular-stock",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve bilateral-singular-stock"
                }
              ],
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "drop"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "both eyes",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en"
                          },
                          {
                            "url": "content",
                            "valueString": "eye"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en",
      "pairedSiteWording": "both"
    },
    "expected": {
      "kind": "bilateral",
      "label": "eye",
      "wording": "both eyes"
    }
  },
  {
    "id": "bilateral-custom-provider",
    "finding": "B03",
    "r5": [
      {
        "id": "bilateral-custom-provider",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve bilateral-custom-provider"
          }
        ],
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "drop"
            }
          }
        ],
        "site": {
          "text": "both eyes",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "en"
                  },
                  {
                    "url": "content",
                    "valueString": "eyes"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "id": "bilateral-custom-provider-course",
      "step": [
        {
          "component": [
            {
              "id": "bilateral-custom-provider",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve bilateral-custom-provider"
                }
              ],
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "drop"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "both eyes",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en"
                          },
                          {
                            "url": "content",
                            "valueString": "eyes"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en",
      "pairedSiteWording": "both"
    },
    "expected": {
      "kind": "bilateral",
      "label": "eyes",
      "wording": "clinic pair of eyes"
    },
    "provider": {
      "kind": "body-site-laterality",
      "locale": "en",
      "result": "clinic pair of eyes"
    }
  },
  {
    "id": "period-selected-translation",
    "finding": "B04",
    "r5": [
      {
        "id": "period-selected-translation",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve period-selected-translation"
          }
        ],
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "maxDosePerPeriod": [
          {
            "numerator": {
              "value": 4,
              "unit": "tablet"
            },
            "denominator": {
              "value": 1,
              "unit": "day",
              "system": "http://unitsofmeasure.org",
              "code": "d",
              "_unit": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "en"
                      },
                      {
                        "url": "content",
                        "valueString": "clinic dosing day"
                      }
                    ]
                  },
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "th"
                      },
                      {
                        "url": "content",
                        "valueString": "วันให้ยาตามคลินิก"
                      }
                    ]
                  }
                ]
              }
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "period-selected-translation-course",
      "step": [
        {
          "component": [
            {
              "id": "period-selected-translation",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve period-selected-translation"
                }
              ],
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "safety": {
                "doseLimit": [
                  {
                    "scope": "period",
                    "valueQuantity": {
                      "value": 4,
                      "unit": "tablet"
                    },
                    "period": {
                      "value": 1,
                      "unit": "day",
                      "system": "http://unitsofmeasure.org",
                      "code": "d",
                      "_unit": {
                        "extension": [
                          {
                            "url": "http://hl7.org/fhir/StructureDefinition/translation",
                            "extension": [
                              {
                                "url": "lang",
                                "valueCode": "en"
                              },
                              {
                                "url": "content",
                                "valueString": "clinic dosing day"
                              }
                            ]
                          },
                          {
                            "url": "http://hl7.org/fhir/StructureDefinition/translation",
                            "extension": [
                              {
                                "url": "lang",
                                "valueCode": "th"
                              },
                              {
                                "url": "content",
                                "valueString": "วันให้ยาตามคลินิก"
                              }
                            ]
                          }
                        ]
                      }
                    }
                  }
                ]
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "period",
      "translated": true
    }
  },
  {
    "id": "period-stock-control",
    "finding": "B04",
    "r5": [
      {
        "id": "period-stock-control",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve period-stock-control"
          }
        ],
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "maxDosePerPeriod": [
          {
            "numerator": {
              "value": 4,
              "unit": "tablet"
            },
            "denominator": {
              "value": 1,
              "unit": "day",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "period-stock-control-course",
      "step": [
        {
          "component": [
            {
              "id": "period-stock-control",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve period-stock-control"
                }
              ],
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "safety": {
                "doseLimit": [
                  {
                    "scope": "period",
                    "valueQuantity": {
                      "value": 4,
                      "unit": "tablet"
                    },
                    "period": {
                      "value": 1,
                      "unit": "day",
                      "system": "http://unitsofmeasure.org",
                      "code": "d"
                    }
                  }
                ]
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "period",
      "translated": false
    }
  },
  {
    "id": "guarded-call-same-branch",
    "finding": "B06",
    "source": "Take 1 tablet 30 minutes before or 1 hour after breakfast. If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.",
    "memberPreviews": true,
    "expected": {
      "kind": "guarded-call"
    }
  },
  {
    "id": "distinct-range-exact-numbers",
    "finding": "B07",
    "r5": [
      {
        "id": "distinct-range-exact-numbers",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve distinct-range-exact-numbers"
          }
        ],
        "doseAndRate": [
          {
            "doseRange": {
              "low": {
                "value": 1,
                "unit": "หน่วยปลายนิ้ว",
                "_unit": {
                  "extension": [
                    {
                      "url": "http://hl7.org/fhir/StructureDefinition/translation",
                      "extension": [
                        {
                          "url": "lang",
                          "valueCode": "en"
                        },
                        {
                          "url": "content",
                          "valueString": "small fingertip units"
                        }
                      ]
                    }
                  ]
                }
              },
              "high": {
                "value": 2,
                "unit": "หน่วยปลายนิ้ว",
                "_unit": {
                  "extension": [
                    {
                      "url": "http://hl7.org/fhir/StructureDefinition/translation",
                      "extension": [
                        {
                          "url": "lang",
                          "valueCode": "en"
                        },
                        {
                          "url": "content",
                          "valueString": "large fingertip units"
                        }
                      ]
                    }
                  ]
                }
              }
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "distinct-range-exact-numbers-course",
      "step": [
        {
          "component": [
            {
              "id": "distinct-range-exact-numbers",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve distinct-range-exact-numbers"
                }
              ],
              "doseAndRate": [
                {
                  "doseRange": {
                    "low": {
                      "value": 1,
                      "unit": "หน่วยปลายนิ้ว",
                      "_unit": {
                        "extension": [
                          {
                            "url": "http://hl7.org/fhir/StructureDefinition/translation",
                            "extension": [
                              {
                                "url": "lang",
                                "valueCode": "en"
                              },
                              {
                                "url": "content",
                                "valueString": "small fingertip units"
                              }
                            ]
                          }
                        ]
                      }
                    },
                    "high": {
                      "value": 2,
                      "unit": "หน่วยปลายนิ้ว",
                      "_unit": {
                        "extension": [
                          {
                            "url": "http://hl7.org/fhir/StructureDefinition/translation",
                            "extension": [
                              {
                                "url": "lang",
                                "valueCode": "en"
                              },
                              {
                                "url": "content",
                                "valueString": "large fingertip units"
                              }
                            ]
                          }
                        ]
                      }
                    }
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "range"
    }
  },
  {
    "id": "configured-rinse-exact-five",
    "finding": "B09",
    "source": "Rinse 5 mL saline",
    "configureRinse": {
      "en": "Clinic rinse solution",
      "th": "น้ำยาล้างของคลินิก"
    },
    "expected": {
      "kind": "rinse"
    }
  },
  {
    "id": "compact-weekday-callback",
    "finding": "O01",
    "r5": [
      {
        "id": "compact-weekday-callback",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "dayOfWeek": [
              "mon",
              "tue",
              "wed",
              "thu",
              "fri"
            ],
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve compact-weekday-callback"
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "sat"
              },
              {
                "url": "day",
                "valueCode": "sun"
              }
            ]
          }
        ],
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "compact-weekday-callback-course",
      "step": [
        {
          "component": [
            {
              "id": "compact-weekday-callback",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "dayOfWeek": [
                    "mon",
                    "tue",
                    "wed",
                    "thu",
                    "fri"
                  ],
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve compact-weekday-callback"
                },
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
                  "extension": [
                    {
                      "url": "day",
                      "valueCode": "sat"
                    },
                    {
                      "url": "day",
                      "valueCode": "sun"
                    }
                  ]
                }
              ],
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "realizationMode": "roundtrip"
    },
    "callbackDefaults": true,
    "callbackOptions": {
      "realizationMode": "roundtrip"
    },
    "expected": {
      "kind": "callback"
    }
  },
  {
    "id": "partitioned-eye-pain-item-short",
    "finding": "O02",
    "source": "Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast; if eye pain, omit the right eye.",
    "memberPreviews": true,
    "expected": {
      "kind": "eye-guard"
    }
  },
  {
    "id": "unconditional-eye-item-control",
    "finding": "O02",
    "source": "Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast.",
    "memberPreviews": true,
    "expected": {
      "kind": "eye-stock"
    }
  }
];
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const guard = "(?:if|when)\\s+(?:your\\s+)?(?:systolic\\s+(?:BP|blood pressure)|SBP)\\s+(?:is\\s+)?(?:over|above|greater\\s+than|>)\\s*(?<![\\d.])100(?!\\d|\\.\\d)";
  const callInGuard = new RegExp("(?:" + guard +
    "\\s*,?\\s*(?:(?![.;]|\\b(?:if|when|otherwise|else)\\b).)*?\\bcall the clinic\\b(?=\\s*(?:[.;]|$))|" +
    "\\bcall the clinic\\s*,?\\s+" + guard + "(?=\\s*(?:[.;]|$)))", "iu");
  const negativeCall = /\b(?:do\s+not|don't|never|must\s+not|should\s+not|cannot|can't)\s+call\s+the\s+clinic\b/iu;
  const affirmativeCall = (text: string) => callInGuard.test(text) && !negativeCall.test(text);
  for (const fixture of fixtures) it(fixture.finding + " " + fixture.id, () => {
    const savedFixture = structuredClone(fixture);
    const parsed = fixture.source === undefined ? undefined : release624627.parseSig(fixture.source);
    const savedParsed = parsed && structuredClone(parsed);
    let inputs: any[];
    if (fixture.configureRinse) {
      const native = structuredClone(release624627.importCanonicalCourse(parsed!));
      const object = native.stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args
        .find(argument => argument.role === "object")!;
      object.i18n = structuredClone(fixture.configureRinse);
      const projection = release624627.projectCanonicalCourse(native);
      inputs = [native, fresh(projection.fhir), fresh(projection.fhirNext)];
    } else inputs = parsed ? [parsed.meta.canonical.course, fresh(parsed.fhir), fresh(parsed.fhirNext)]
      : [release624627.importCanonicalCourse(fresh(fixture.r5)), fresh(fixture.r5), fresh(fixture.r6)];
    const stock = fixture.provider ? release624627.getInstructionActionLocaleAdapter("en") : undefined;
    const calls: Array<{ args: any[]; count: number }> = [];
    let selected: any;
    if (fixture.provider) {
      release624627.registerInstructionActionLocaleAdapter({ ...stock!, locale: "en",
        bodySiteLaterality: function(text, laterality) {
          calls.push({ args: Array.from(arguments), count: arguments.length });
          return fixture.provider.result;
        }
      });
      selected = release624627.getInstructionActionLocaleAdapter("en");
    }
    try {
      if (fixture.expected.kind === "bilateral") {
        const adapter = release624627.getInstructionActionLocaleAdapter("en");
        expect(release624627Laterality(fixture.expected.label, release624627Both, undefined, adapter))
          .toBe(fixture.expected.wording);
      }
      for (const input of inputs) {
        const before = structuredClone(input);
        const course = release624627.importCanonicalCourse(input), courseBefore = structuredClone(course);
        const member = course.stages[0].administrations[0];
        const texts = Object.fromEntries((["en", "th"] as const).map(locale => [locale,
          Object.fromEntries((["short", "long"] as const).map(style => [style,
            release624627.formatSig(input, style, { locale, realizationMode: "normalized" })
          ]))
        ])) as Record<"en" | "th", Record<"short" | "long", string>>;
        const expected = fixture.expected;
        if (expected.kind === "role") {
          const amount = member.amounts![0];
          expect(amount.role).toMatchObject(fixture.r5[0].doseAndRate[0].type);
          expect(expected.amountKind === "dose" ? amount.quantity : amount.rate)
            .toMatchObject({ value: 2, unit: expected.amountKind === "dose" ? "mg" : "mg/h" });
          for (const style of ["short", "long"] as const) {
            if (expected.qualified) {
              expect(texts.en[style]).toContain(expected.display);
              expect(texts.th[style]).toContain(expected.thai);
              expect(texts.th[style]).not.toContain(expected.display);
            } else {
              expect(texts.en[style]).toContain("Ordered rate:");
              expect(texts.en[style]).not.toContain("Rate (Ordered)");
            }
          }
        } else if (expected.kind === "bilateral") {
          expect(member.target?.text).toBe("both eyes");
          for (const style of ["short", "long"] as const) {
            const text = release624627.formatSig(input, style,
              { locale: "en", realizationMode: "normalized", pairedSiteWording: "both" });
            expect(text).toContain(expected.wording);
            expect(text).not.toContain("eyeses");
          }
        } else if (expected.kind === "period") {
          const limit = member.limits![0];
          expect(limit.amount).toMatchObject({ value: 4, unit: "tablet" });
          expect(limit.period).toMatchObject({ value: 1, unit: "day", system: "http://unitsofmeasure.org", code: "d" });
          if (expected.translated) {
            expect(limit.period).toMatchObject(fixture.r5[0].maxDosePerPeriod[0].denominator);
            for (const style of ["short", "long"] as const) {
              expect(texts.en[style]).toMatch(/\bmaximum:\s*4\s+(?:tablets?|tabs?)\s+(?:per|\/)\s+1 clinic dosing day\b/iu);
              expect(texts.th[style]).toMatch(/สูงสุด\s*4\s*เม็ด\s*(?:ต่อ|\/)\s*1 วันให้ยาตามคลินิก/u);
            }
          } else {
            expect(texts.en.long).not.toContain("clinic");
            expect(texts.th.long).not.toContain("คลินิก");
          }
        } else if (expected.kind === "guarded-call") {
          for (const wrong of [
            "If SBP is over 100, hold the before-breakfast dose, otherwise call the clinic.",
            "If SBP is over 100, hold the dose; else call the clinic.",
            "If SBP is over 100, do not call the clinic.",
            "Call the clinic now, and if SBP is over 100, hold the dose.",
            "If SBP is over 1000, call the clinic.",
            "If SBP is over 100, hold the before-breakfast dose and call the clinic unless you feel dizzy.",
            "Call the clinic if SBP is over 100 unless you feel dizzy."
          ]) expect(affirmativeCall(wrong)).toBe(false);
          for (const right of [
            "If SBP is over 100, hold the before-breakfast dose and call the clinic.",
            "Call the clinic if SBP is over 100."
          ]) expect(affirmativeCall(right)).toBe(true);
          const preBreakfastHold = /^(?:Choose one:\s*)?Take 1 tablet(?: orally)? 30 minutes before breakfast unless SBP\s*>\s*100(?=[.;](?!\d)|$)/iu;
          expect("Take 1 tablet 30 minutes before breakfast unless SBP > 100.").toMatch(preBreakfastHold);
          expect("Do not take 1 tablet 30 minutes before breakfast unless SBP > 100.").not.toMatch(preBreakfastHold);
          expect("If SBP is over 100, call the clinic.").not.toMatch(preBreakfastHold);
          expect("Take 1 tablet 30 minutes before breakfast unless SBP > 1000.").not.toMatch(preBreakfastHold);
          const branches = texts.en.long.split(/\s+or\s+/iu);
          expect(branches).toHaveLength(2);
          expect(branches[0]).toMatch(preBreakfastHold);
          const afterBreakfast = /^Take 1 tablet(?: orally)? 1 hour after breakfast(?=[.;]|$)/iu;
          expect("Do not take 1 tablet orally 1 hour after breakfast.").not.toMatch(afterBreakfast);
          expect("Take 2 tablets orally 1 hour after breakfast.").not.toMatch(afterBreakfast);
          expect(branches[1]).toMatch(afterBreakfast);
          expect(branches[1]).not.toMatch(/\b(?:hold|withhold|omit|skip|unless|do not|don't|must not|never)\b/iu);
          for (const branch of branches) {
            expect(affirmativeCall(branch)).toBe(true);
            expect(branch.match(/\bcall\b/giu)).toHaveLength(1);
          }
          const graphs = course.stages.flatMap(stage => stage.administrations)
            .map(administration => administration.syntax?.instructionGraph).filter(Boolean);
          expect(graphs.some(graph => graph!.actions.some(action => action.predicate.lemma === "call"))).toBe(true);
        } else if (expected.kind === "range") {
          const range = member.amounts![0].range!;
          expect(range.low).toMatchObject(fixture.r5[0].doseAndRate[0].doseRange.low);
          expect(range.high).toMatchObject(fixture.r5[0].doseAndRate[0].doseRange.high);
          const low = /(?<![\d.])1(?![\d.])\s+small fingertip units\b/u;
          const high = /(?<![\d.])2(?![\d.])\s+large fingertip units\b/u;
          expect(texts.en.long).toMatch(low);
          expect(texts.en.long).toMatch(high);
          expect(low.test("11 small fingertip units")).toBe(false);
          expect(high.test("12 large fingertip units")).toBe(false);
          expect(release624627.hasUntranslatedText(input, "en")).toBe(false);
        } else if (expected.kind === "rinse") {
          expect(member.amounts![0].quantity).toMatchObject({ value: 5, unit: "mL" });
          for (const locale of ["en", "th"] as const) {
            const exact = locale === "en" ? /(?<![\d.])5(?![\d.])\s+mL\s+Clinic rinse solution\b/u
              : /(?<![\d.])5(?![\d.])\s*มิลลิลิตร\s*น้ำยาล้างของคลินิก/u;
            expect(texts[locale].long).toContain(fixture.configureRinse[locale]);
            expect(texts[locale].long).toMatch(exact);
            expect(exact.test(locale === "en" ? "15 mL Clinic rinse solution"
              : "15 มิลลิลิตรน้ำยาล้างของคลินิก")).toBe(false);
          }
        } else if (expected.kind === "callback") {
          for (const locale of ["en", "th"] as const) {
            const plain = Object.fromEntries((["short", "long"] as const).map(style =>
              [style, release624627.formatSig(input, style, { locale, realizationMode: "roundtrip" })]));
            for (const style of ["short", "long"] as const) for (const mode of ["short", "empty", "sentinel"] as const) {
              let count = 0;
              const callback = (context: any) => {
                count++;
                const clause = context.clause, savedClause = structuredClone(clause);
                const short = context.formatDefault("short"), long = context.formatDefault("long");
                expect(short).toBe(plain.short);
                expect(long).toBe(plain.long);
                expect(context.defaultText).toBe(plain[style]);
                expect(context.formatDefault("short")).toBe(short);
                expect(context.clause).toBe(clause);
                expect(clause).toStrictEqual(savedClause);
                return mode === "short" ? short : mode === "empty" ? "" : "Clinic-selected complete instruction.";
              };
              const options: any = { locale, realizationMode: "roundtrip",
                i18n: style === "short" ? { formatShort: callback } : { formatLong: callback } };
              const savedOptions = { ...options, i18n: { ...options.i18n } };
              const value = release624627.formatSig(input, style, options);
              expect(count).toBe(1);
              expect(value).toBe(mode === "short" ? plain.short : mode === "empty" ? "" : "Clinic-selected complete instruction.");
              expect(options).toStrictEqual(savedOptions);
            }
          }
          expect(member.excludedWeekdays).toStrictEqual(["sat", "sun"]);
        } else if (expected.kind === "eye-guard") {
          const members = course.stages.flatMap(stage => stage.administrations);
          expect(members).toHaveLength(4);
          expect(members.map(administration => Boolean(administration.predicate))).toStrictEqual([false, false, true, true]);
          expect(texts.en.long).toMatch(/\bunless\s+(?:eye pain|pain in (?:the )?eye)\b/iu);
        } else if (expected.kind === "eye-stock") {
          expect(course.stages.flatMap(stage => stage.administrations).every(administration => !administration.predicate)).toBe(true);
          expect(texts.en.long).not.toMatch(/\b(?:unless|eye pain)\b/iu);
        }
        expect(input).toStrictEqual(before);
        expect(course).toStrictEqual(courseBefore);
      }
      if (fixture.expected.kind === "eye-guard") {
        const guarded = parsed!.items.filter(item => item.meta.canonical.clauses.some(clause => clause.clinicalAdjuncts?.condition));
        expect(guarded).toHaveLength(2);
        for (const item of guarded) {
          expect(item.meta.canonical.clauses[0].clinicalAdjuncts!.localRanges!.length).toBeGreaterThan(0);
          expect(item.meta.canonical.clauses[0].sourceProjectionVerified).toBe(false);
          expect(item.shortText).toMatch(/\bunless\s+(?:eye pain|pain in (?:the )?eye)\b/iu);
        }
      }
      if (fixture.provider) {
        expect(calls.length).toBeGreaterThan(0);
        expect(calls.every(call => call.count === 2 && call.args[1] === "both")).toBe(true);
      }
    } finally {
      if (stock) {
        release624627.registerInstructionActionLocaleAdapter(stock);
        expect(release624627.getInstructionActionLocaleAdapter("en")).toStrictEqual(stock);
      }
    }
    if (parsed) expect(parsed).toStrictEqual(savedParsed);
    expect(fixture).toStrictEqual(savedFixture);
  });
});

// FULL625031: complete selected wording and independently scoped assertions.
import * as release625031 from "../src/index";
describe("FULL625031 selected wording and complete owner coverage", () => {
  const fixtures: any[] = [
  {
    "id": "compact-import-daily",
    "finding": "I06",
    "expected": {
      "kind": "compact",
      "cadence": "daily"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "dayOfWeek": [
              "mon",
              "tue",
              "wed",
              "thu",
              "fri"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "sat"
              },
              {
                "url": "day",
                "valueCode": "sun"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "dayOfWeek": [
                    "mon",
                    "tue",
                    "wed",
                    "thu",
                    "fri"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
                  "extension": [
                    {
                      "url": "day",
                      "valueCode": "sat"
                    },
                    {
                      "url": "day",
                      "valueCode": "sun"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "realizationMode": "roundtrip"
    },
    "callbackDefaults": true,
    "importCallbacks": true,
    "importPreview": true,
    "callbackOptions": {
      "realizationMode": "roundtrip"
    }
  },
  {
    "id": "compact-import-weekly",
    "finding": "I06",
    "expected": {
      "kind": "compact",
      "cadence": "weekly"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 3,
            "period": 1,
            "periodUnit": "wk",
            "timeOfDay": [
              "08:00:00"
            ],
            "dayOfWeek": [
              "mon",
              "wed",
              "fri"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "sat"
              },
              {
                "url": "day",
                "valueCode": "sun"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 3,
                  "period": 1,
                  "periodUnit": "wk",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "dayOfWeek": [
                    "mon",
                    "wed",
                    "fri"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
                  "extension": [
                    {
                      "url": "day",
                      "valueCode": "sat"
                    },
                    {
                      "url": "day",
                      "valueCode": "sun"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "realizationMode": "roundtrip"
    },
    "callbackDefaults": true,
    "importCallbacks": true,
    "importPreview": true,
    "callbackOptions": {
      "realizationMode": "roundtrip"
    }
  },
  {
    "id": "day-one-display-qualified",
    "finding": "I07",
    "expected": {
      "kind": "day-one",
      "mode": "qualified",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "first day of full menstrual flow (not spotting)"
      }
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
            "extension": [
              {
                "url": "day",
                "valueInteger": 2
              },
              {
                "url": "day",
                "valueInteger": 3
              },
              {
                "url": "day",
                "valueInteger": 4
              },
              {
                "url": "dayOneEvent",
                "valueCoding": {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "first day of full menstrual flow (not spotting)"
                }
              },
              {
                "url": "reason",
                "valueCode": "cycle-day eligibility"
              },
              {
                "url": "source",
                "valueString": ""
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "system": "http://snomed.info/sct",
                        "code": "769564007",
                        "display": "first day of full menstrual flow (not spotting)"
                      }
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    },
                    {
                      "url": "source",
                      "valueString": ""
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "day-one-display-translated",
    "finding": "I07",
    "expected": {
      "kind": "day-one",
      "mode": "translated",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "first day of full menstrual flow (not spotting)",
        "_display": {
          "extension": [
            {
              "url": "http://hl7.org/fhir/StructureDefinition/translation",
              "extension": [
                {
                  "url": "lang",
                  "valueCode": "th"
                },
                {
                  "url": "content",
                  "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                }
              ]
            }
          ]
        }
      }
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
            "extension": [
              {
                "url": "day",
                "valueInteger": 2
              },
              {
                "url": "day",
                "valueInteger": 3
              },
              {
                "url": "day",
                "valueInteger": 4
              },
              {
                "url": "dayOneEvent",
                "valueCoding": {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "first day of full menstrual flow (not spotting)",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                          }
                        ]
                      }
                    ]
                  }
                }
              },
              {
                "url": "reason",
                "valueCode": "cycle-day eligibility"
              },
              {
                "url": "source",
                "valueString": ""
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "system": "http://snomed.info/sct",
                        "code": "769564007",
                        "display": "first day of full menstrual flow (not spotting)",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "th"
                                },
                                {
                                  "url": "content",
                                  "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    },
                    {
                      "url": "source",
                      "valueString": ""
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "day-one-display-stock",
    "finding": "I07",
    "expected": {
      "kind": "day-one",
      "mode": "stock",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "Onset of menstrual cycle (qualifier value)"
      }
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
            "extension": [
              {
                "url": "day",
                "valueInteger": 2
              },
              {
                "url": "day",
                "valueInteger": 3
              },
              {
                "url": "day",
                "valueInteger": 4
              },
              {
                "url": "dayOneEvent",
                "valueCoding": {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "Onset of menstrual cycle (qualifier value)"
                }
              },
              {
                "url": "reason",
                "valueCode": "cycle-day eligibility"
              },
              {
                "url": "source",
                "valueString": ""
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "system": "http://snomed.info/sct",
                        "code": "769564007",
                        "display": "Onset of menstrual cycle (qualifier value)"
                      }
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    },
                    {
                      "url": "source",
                      "valueString": ""
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "translated-route-stock",
    "finding": "B01",
    "expected": {
      "kind": "route",
      "mode": "stock",
      "label": "IV"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "route": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "47625008",
              "display": "Intravenous route",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "en"
                      },
                      {
                        "url": "content",
                        "valueString": "IV"
                      }
                    ]
                  }
                ]
              }
            }
          ]
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "route": {
                "coding": [
                  {
                    "system": "http://snomed.info/sct",
                    "code": "47625008",
                    "display": "Intravenous route",
                    "_display": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "en"
                            },
                            {
                              "url": "content",
                              "valueString": "IV"
                            }
                          ]
                        }
                      ]
                    }
                  }
                ]
              }
            }
          ]
        }
      ]
    }
  },
  {
    "id": "translated-route-qualified",
    "finding": "B01",
    "expected": {
      "kind": "route",
      "mode": "qualified",
      "label": "through the existing central line"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "route": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "47625008",
              "display": "Intravenous route",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "en"
                      },
                      {
                        "url": "content",
                        "valueString": "through the existing central line"
                      }
                    ]
                  }
                ]
              }
            }
          ]
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "route": {
                "coding": [
                  {
                    "system": "http://snomed.info/sct",
                    "code": "47625008",
                    "display": "Intravenous route",
                    "_display": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "en"
                            },
                            {
                              "url": "content",
                              "valueString": "through the existing central line"
                            }
                          ]
                        }
                      ]
                    }
                  }
                ]
              }
            }
          ]
        }
      ]
    }
  },
  {
    "id": "configured-rinse-current-volume",
    "finding": "B06",
    "source": "Rinse 5 mL saline",
    "configureRinse": {
      "en": "Clinic rinse solution",
      "th": "น้ำยาล้างของคลินิก"
    },
    "expected": {
      "kind": "rinse-volume"
    }
  },
  {
    "id": "all-eye-items-exception-scope",
    "finding": "B07",
    "source": "Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast; if eye pain, omit the right eye.",
    "memberPreviews": true,
    "expected": {
      "kind": "eye-items"
    }
  },
  {
    "id": "prn-located-paired",
    "finding": "B12",
    "expected": {
      "kind": "prn-pair",
      "mode": "paired",
      "status": "equivalent"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "asNeeded": true,
        "asNeededFor": [
          {
            "text": "itching at left knee",
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "418363000:363698007=82169009"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "asNeeded": true,
              "asNeededFor": [
                {
                  "text": "itching at left knee",
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "418363000:363698007=82169009"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tablet"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "pruritus at left knee",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "418363000:363698007=82169009"
                }
              ]
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tablet"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "pruritus at left knee",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "418363000:363698007=82169009"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "primaryLocale": "en",
        "otherLocale": "en-GB",
        "pairedText": [
          "stages[0].administrations[0].asNeededFor[0]"
        ]
      }
    }
  },
  {
    "id": "prn-located-translated",
    "finding": "B12",
    "expected": {
      "kind": "prn-pair",
      "mode": "translated",
      "status": "equivalent"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "asNeeded": true,
        "asNeededFor": [
          {
            "text": "itching at left knee",
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "418363000:363698007=82169009"
              }
            ],
            "_text": {
              "extension": [
                {
                  "url": "http://hl7.org/fhir/StructureDefinition/translation",
                  "extension": [
                    {
                      "url": "lang",
                      "valueCode": "en-GB"
                    },
                    {
                      "url": "content",
                      "valueString": "pruritus at left knee"
                    }
                  ]
                }
              ]
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "asNeeded": true,
              "asNeededFor": [
                {
                  "text": "itching at left knee",
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "418363000:363698007=82169009"
                    }
                  ],
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en-GB"
                          },
                          {
                            "url": "content",
                            "valueString": "pruritus at left knee"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tablet"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "pruritus at left knee",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "418363000:363698007=82169009"
                }
              ]
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tablet"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "pruritus at left knee",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "418363000:363698007=82169009"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "primaryLocale": "en",
        "otherLocale": "en-GB"
      }
    }
  },
  {
    "id": "prn-located-unpaired",
    "finding": "B12",
    "expected": {
      "kind": "prn-pair",
      "mode": "unpaired",
      "status": "different"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "asNeeded": true,
        "asNeededFor": [
          {
            "text": "itching at left knee",
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "418363000:363698007=82169009"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "asNeeded": true,
              "asNeededFor": [
                {
                  "text": "itching at left knee",
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "418363000:363698007=82169009"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tablet"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "pruritus at left knee",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "418363000:363698007=82169009"
                }
              ]
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tablet"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "pruritus at left knee",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "418363000:363698007=82169009"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "primaryLocale": "en",
        "otherLocale": "en-GB"
      }
    }
  },
  {
    "id": "stage-boundary-display-qualified",
    "finding": "B13",
    "expected": {
      "kind": "boundary",
      "mode": "qualified",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "first day of full menstrual flow (not spotting)"
      },
      "boundary": {
        "contextCode": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "769564007",
              "display": "first day of full menstrual flow (not spotting)"
            }
          ]
        },
        "offsetDuration": {
          "value": 2,
          "unit": "d",
          "system": "http://unitsofmeasure.org",
          "code": "d"
        }
      }
    },
    "r6": {
      "step": [
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "first day of full menstrual flow (not spotting)"
                }
              ]
            },
            "offsetDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "stage-boundary-display-translated",
    "finding": "B13",
    "expected": {
      "kind": "boundary",
      "mode": "translated",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "first day of full menstrual flow (not spotting)",
        "_display": {
          "extension": [
            {
              "url": "http://hl7.org/fhir/StructureDefinition/translation",
              "extension": [
                {
                  "url": "lang",
                  "valueCode": "th"
                },
                {
                  "url": "content",
                  "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                }
              ]
            }
          ]
        }
      },
      "boundary": {
        "contextCode": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "769564007",
              "display": "first day of full menstrual flow (not spotting)",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "th"
                      },
                      {
                        "url": "content",
                        "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                      }
                    ]
                  }
                ]
              }
            }
          ]
        },
        "offsetDuration": {
          "value": 2,
          "unit": "d",
          "system": "http://unitsofmeasure.org",
          "code": "d"
        }
      }
    },
    "r6": {
      "step": [
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "first day of full menstrual flow (not spotting)",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            },
            "offsetDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "stage-boundary-display-stock",
    "finding": "B13",
    "expected": {
      "kind": "boundary",
      "mode": "stock",
      "qualified": "first day of full menstrual flow (not spotting)",
      "thai": "วันแรกที่มีประจำเดือนเต็มที่ (ไม่ใช่เลือดกะปริดกะปรอย)",
      "event": {
        "system": "http://snomed.info/sct",
        "code": "769564007",
        "display": "Onset of menstrual cycle (qualifier value)"
      },
      "boundary": {
        "contextCode": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "769564007",
              "display": "Onset of menstrual cycle (qualifier value)"
            }
          ]
        },
        "offsetDuration": {
          "value": 2,
          "unit": "d",
          "system": "http://unitsofmeasure.org",
          "code": "d"
        }
      }
    },
    "r6": {
      "step": [
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "769564007",
                  "display": "Onset of menstrual cycle (qualifier value)"
                }
              ]
            },
            "offsetDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ]
            }
          ]
        }
      ]
    }
  },
  {
    "id": "prn-located-qualified-head-paired",
    "finding": "B12",
    "expected": {
      "kind": "prn-pair",
      "mode": "paired",
      "status": "different"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "asNeeded": true,
        "asNeededFor": [
          {
            "text": "Pain at left knee",
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "22253000:363698007=82169009"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "asNeeded": true,
              "asNeededFor": [
                {
                  "text": "Pain at left knee",
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "22253000:363698007=82169009"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tablet"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "Pain while resting at left knee",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "22253000:363698007=82169009"
                }
              ]
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tablet"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "Pain while resting at left knee",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "22253000:363698007=82169009"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "primaryLocale": "en",
        "otherLocale": "en-GB",
        "pairedText": [
          "stages[0].administrations[0].asNeededFor[0]"
        ]
      }
    }
  },
  {
    "id": "prn-located-qualified-head-translated",
    "finding": "B12",
    "expected": {
      "kind": "prn-pair",
      "mode": "translated",
      "status": "different"
    },
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tablet"
            }
          }
        ],
        "asNeeded": true,
        "asNeededFor": [
          {
            "text": "Pain at left knee",
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "22253000:363698007=82169009"
              }
            ],
            "_text": {
              "extension": [
                {
                  "url": "http://hl7.org/fhir/StructureDefinition/translation",
                  "extension": [
                    {
                      "url": "lang",
                      "valueCode": "en-GB"
                    },
                    {
                      "url": "content",
                      "valueString": "Pain while resting at left knee"
                    }
                  ]
                }
              ]
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tablet"
                  }
                }
              ],
              "asNeeded": true,
              "asNeededFor": [
                {
                  "text": "Pain at left knee",
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "22253000:363698007=82169009"
                    }
                  ],
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en-GB"
                          },
                          {
                            "url": "content",
                            "valueString": "Pain while resting at left knee"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tablet"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "Pain while resting at left knee",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "22253000:363698007=82169009"
                }
              ]
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tablet"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "Pain while resting at left knee",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "22253000:363698007=82169009"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "primaryLocale": "en",
        "otherLocale": "en-GB"
      }
    }
  }
];
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const currentDirection = (text: string, locale: string): string => {
    const prefix = locale === "en" ? "Current: " : "ปัจจุบัน: ";
    const label = locale === "en" ? "; original directions: " : "; ข้อความเดิม: ";
    if (!text.startsWith(prefix)) return text;
    const end = text.indexOf(label);
    expect(end).toBeGreaterThan(prefix.length);
    expect(text.slice(end + label.length)).toBe("Rinse 5 mL saline.");
    return text.slice(prefix.length, end);
  };
  for (const fixture of fixtures) it(fixture.finding + " " + fixture.id, () => {
    const savedFixture = structuredClone(fixture);
    const parsed = fixture.source === undefined ? undefined : release625031.parseSig(fixture.source);
    const parsedBefore = parsed && structuredClone(parsed);
    let inputs: Array<[string, any]>;
    if (parsed && fixture.configureRinse) {
      const native = structuredClone(release625031.importCanonicalCourse(parsed));
      native.stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args
        .find(arg => arg.role === "object")!.i18n = structuredClone(fixture.configureRinse);
      const projection = release625031.projectCanonicalCourse(native);
      inputs = [["native", native], ["R5", fresh(projection.fhir)], ["R6", fresh(projection.fhirNext)]];
    } else if (parsed) {
      inputs = [["native", release625031.importCanonicalCourse(parsed)], ["R5", fresh(parsed.fhir)], ["R6", fresh(parsed.fhirNext)]];
    } else if (fixture.r5) {
      inputs = [["native", release625031.importCanonicalCourse(fresh(fixture.r5))], ["R5", fresh(fixture.r5)], ["R6", fresh(fixture.r6)]];
    } else {
      inputs = [["native", release625031.importCanonicalCourse(fresh(fixture.r6))],
        ["R5", fresh(release625031.toFhirR5Dosages(fresh(fixture.r6)))], ["R6", fresh(fixture.r6)]];
    }
    for (const [kind, input] of inputs) {
      const before = structuredClone(input), course = release625031.importCanonicalCourse(input);
      const courseBefore = structuredClone(course), member = course.stages[0].administrations[0];
      const texts: Record<string, Record<string, string>> = {};
      for (const locale of ["en", "th"]) {
        texts[locale] = {};
        for (const style of ["short", "long"] as const)
          texts[locale][style] = release625031.formatSig(input, style, { locale, realizationMode: "normalized" });
      }
      const expected = fixture.expected;
      if (expected.kind === "compact") {
        expect(member.excludedWeekdays).toStrictEqual(["sat", "sun"]);
        expect(member.schedule!.recurrence!.dayOfWeek).toStrictEqual(
          expected.cadence === "daily" ? ["mon", "tue", "wed", "thu", "fri"] : ["mon", "wed", "fri"]);
        for (const locale of ["en", "th"] as const) {
          const baseOptions = { locale, realizationMode: "roundtrip" as const };
          const plain = { short: release625031.formatSig(input, "short", baseOptions),
            long: release625031.formatSig(input, "long", baseOptions) };
          if (expected.cadence === "weekly") {
            expect(plain.short).toMatch(locale === "en" ? /Mon.*Wed.*Fri/iu : /จันทร์.*พุธ.*ศุกร์/u);
          }
          for (const style of ["short", "long"] as const) for (const mode of ["short", "empty", "sentinel"] as const) {
            let calls = 0;
            const callback = (context: any) => {
              calls++;
              const savedClause = structuredClone(context.clause);
              expect(context.defaultText).toBe(plain[style]);
              expect(context.formatDefault("short")).toBe(plain.short);
              expect(context.formatDefault("long")).toBe(plain.long);
              expect(context.formatDefault("short")).toContain(locale === "en" ? "except Saturday and Sunday" : "ยกเว้น");
              expect(context.clause).toStrictEqual(savedClause);
              return mode === "short" ? context.formatDefault("short") : mode === "empty" ? "" : "Clinic-selected complete instruction.";
            };
            const options: any = { ...baseOptions, i18n: style === "short" ? { formatShort: callback } : { formatLong: callback } };
            const expectedReturn = mode === "short" ? plain.short : mode === "empty" ? "" : "Clinic-selected complete instruction.";
            const savedOptions = { ...options, i18n: { ...options.i18n } };
            expect(release625031.formatSig(input, style, options)).toBe(expectedReturn);
            expect(calls).toBe(1); expect(options).toStrictEqual(savedOptions);
            if (kind === "R5") {
              calls = 0;
              const imported = release625031.fromFhirDosage(input[0], options);
              expect(imported[style === "short" ? "shortText" : "longText"]).toBe(expectedReturn);
              expect(calls).toBe(1); expect(options).toStrictEqual(savedOptions);
            }
          }
        }
      } else if (expected.kind === "day-one" || expected.kind === "boundary") {
        if (expected.kind === "day-one") {
          expect(member.cycleDays?.days).toStrictEqual([2, 3, 4]);
          expect(member.cycleDays?.dayOneEvent).toMatchObject(expected.event);
          expect(member.cycleDays?.dayOneSourceText).toBeUndefined();
        } else {
          expect(course.stages[0].start?.contextCode?.coding?.[0]).toMatchObject(expected.event);
          expect(course.stages[0].start?.displacement).toMatchObject({ value: 2, unit: "d", system: "http://unitsofmeasure.org", code: "d" });
          expect(release625031.projectCanonicalCourse(course).fhirNext.step![0].start?.contextCode).toEqual(expected.boundary.contextCode);
        }
        for (const style of ["short", "long"] as const) {
          expect(texts.en[style]).toContain(expected.mode === "stock" ? "the first day of menstruation" : expected.qualified);
          expect(texts.th[style]).toContain(expected.mode === "stock" ? "วันแรกที่ประจำเดือนมา"
            : expected.mode === "translated" ? expected.thai : expected.qualified);
          if (expected.mode !== "stock") expect(texts.en[style].split(expected.qualified)).toHaveLength(2);
          if (expected.kind === "boundary") {
            expect(texts.en[style]).toMatch(/2 days after/iu);
            const event = expected.mode === "stock" ? "วันแรกที่ประจำเดือนมา"
              : expected.mode === "translated" ? expected.thai : expected.qualified;
            expect(texts.th[style].replace(/\s+/gu, "")).toContain("2วันหลัง" + event.replace(/\s+/gu, ""));
          }
        }
        expect(release625031.hasUntranslatedText(input, "th")).toBe(expected.mode === "qualified");
      } else if (expected.kind === "route") {
        expect(member.route).toEqual(fixture.r5[0].route);
        expect(texts.en.short.match(/\bIV\b/gu)).toHaveLength(1);
        if (expected.mode === "qualified") for (const style of ["short", "long"] as const)
          expect(texts.en[style]).toContain(expected.label);
        else {
          expect(texts.en.short).not.toContain("IV IV");
          expect(texts.en.long).not.toContain("IV IV");
        }
      } else if (expected.kind === "rinse-volume") {
        expect(member.amounts![0].quantity).toMatchObject({ value: 5, unit: "mL" });
        for (const locale of ["en", "th"]) {
          const current = currentDirection(texts[locale].long, locale);
          expect(current).toContain(fixture.configureRinse[locale]);
          const volumes = Array.from(current.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:mL|มิลลิลิตร|มล\.)/gu), match => Number(match[1]));
          expect(volumes).toStrictEqual([5]);
        }
      } else if (expected.kind === "eye-items") {
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(4);
        const sides = ["left", "left", "right", "right"];
        for (let i = 0; i < 4; i++) {
          const single = { kind: "course" as const, stages: [{ administrations: [members[i]] }] };
          expect(members[i].target?.text).toBe(sides[i] + " eye");
          for (const locale of ["en", "th"]) {
            const text = release625031.formatSig(single, "short", { locale, realizationMode: "normalized" });
            const exception = locale === "en" ? /\bunless\s+(?:eye pain|pain in (?:the )?eye)\b/iu : /เว้นแต่\s*ปวดตา/u;
            if (sides[i] === "right") expect(text).toMatch(exception);
            else expect(text).not.toMatch(exception);
          }
        }
      } else if (expected.kind === "prn-pair") {
        const other = kind === "native" ? release625031.importCanonicalCourse(fresh(fixture.prnPair.r5))
          : fresh(kind === "R5" ? fixture.prnPair.r5 : fixture.prnPair.r6);
        const otherBefore = structuredClone(other), options = structuredClone(fixture.prnPair.options), optionsBefore = structuredClone(options);
        const compared = release625031.compareDosages(input, other, options);
        expect(compared.status).toBe(expected.status);
        expect(release625031.areDosagesEquivalent(input, other, options)).toBe(expected.status === "equivalent");
        expect(other).toStrictEqual(otherBefore); expect(options).toStrictEqual(optionsBefore);
      }
      expect(input).toStrictEqual(before); expect(course).toStrictEqual(courseBefore);
    }
    if (fixture.expected.kind === "eye-items") {
      expect(parsed!.items).toHaveLength(4);
      const sides = ["left", "left", "right", "right"];
      for (let i = 0; i < 4; i++) {
        expect(parsed!.items[i].shortText).toContain(sides[i] + " eye");
        const exception = /\bunless\s+(?:eye pain|pain in (?:the )?eye)\b/iu;
        if (sides[i] === "right") expect(parsed!.items[i].shortText).toMatch(exception);
        else expect(parsed!.items[i].shortText).not.toMatch(exception);
      }
    }
    if (parsed) expect(parsed).toStrictEqual(parsedBefore);
    expect(fixture).toStrictEqual(savedFixture);
  });
});

// FULL625273: independent selected wording and source annotation witnesses.
import * as release625273 from "../src/index";
function completeDoseCap625273(text: string, label: string): boolean {
  const literal = label.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
  return new RegExp("(?:maximum per administration|สูงสุดต่อครั้ง):\\s*(?<![\\d.])2(?![\\d.])\\s+" + literal + "(?=$|\\s|[.,;:])", "iu").test(text);
}
describe("FULL625273 selected wording and residual annotations", () => {
  const fixtures: any[] = [
  {
    "id": "ordered-rate-coding-translation-only",
    "finding": "I01",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "type": {
              "coding": [
                {
                  "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                  "code": "ordered",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en-GB"
                          },
                          {
                            "url": "content",
                            "valueString": "Ordered for the loading dose only"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            },
            "rateQuantity": {
              "value": 2,
              "unit": "mg/h",
              "system": "http://unitsofmeasure.org",
              "code": "mg/h"
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "type": {
                    "coding": [
                      {
                        "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                        "code": "ordered",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "en-GB"
                                },
                                {
                                  "url": "content",
                                  "valueString": "Ordered for the loading dose only"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ]
                  },
                  "rateQuantity": {
                    "value": 2,
                    "unit": "mg/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en-GB",
      "realizationMode": "normalized"
    },
    "importPreview": true,
    "expected": {
      "kind": "role",
      "code": "ordered",
      "wording": "Ordered for the loading dose only",
      "qualified": true
    }
  },
  {
    "id": "calculated-rate-coding-translation-only",
    "finding": "I01",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "type": {
              "coding": [
                {
                  "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                  "code": "calculated",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en-GB"
                          },
                          {
                            "url": "content",
                            "valueString": "Calculated for the loading dose only"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            },
            "rateQuantity": {
              "value": 2,
              "unit": "mg/h",
              "system": "http://unitsofmeasure.org",
              "code": "mg/h"
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "type": {
                    "coding": [
                      {
                        "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                        "code": "calculated",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "en-GB"
                                },
                                {
                                  "url": "content",
                                  "valueString": "Calculated for the loading dose only"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ]
                  },
                  "rateQuantity": {
                    "value": 2,
                    "unit": "mg/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en-GB",
      "realizationMode": "normalized"
    },
    "importPreview": true,
    "expected": {
      "kind": "role",
      "code": "calculated",
      "wording": "Calculated for the loading dose only",
      "qualified": true
    }
  },
  {
    "id": "ordered-rate-stock-translation-control",
    "finding": "I01",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "type": {
              "coding": [
                {
                  "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                  "code": "ordered",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en-GB"
                          },
                          {
                            "url": "content",
                            "valueString": "Ordered"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            },
            "rateQuantity": {
              "value": 2,
              "unit": "mg/h",
              "system": "http://unitsofmeasure.org",
              "code": "mg/h"
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "type": {
                    "coding": [
                      {
                        "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                        "code": "ordered",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "en-GB"
                                },
                                {
                                  "url": "content",
                                  "valueString": "Ordered"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ]
                  },
                  "rateQuantity": {
                    "value": 2,
                    "unit": "mg/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en-GB",
      "realizationMode": "normalized"
    },
    "importPreview": true,
    "expected": {
      "kind": "role",
      "code": "ordered",
      "wording": "Ordered",
      "qualified": false
    }
  },
  {
    "id": "source-day-notes-exact",
    "finding": "B01",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "boundsDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day",
                "_valueCode": {
                  "id": "clinic-source-day-annotation",
                  "extension": [
                    {
                      "url": "urn:clinic:source-day-note",
                      "valueString": "count clinic treatment days"
                    }
                  ]
                }
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab",
              "system": "http://standardterms.edqm.eu",
              "code": "15054000"
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "boundsDuration": {
                    "value": 2,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day",
                      "_valueCode": {
                        "id": "clinic-source-day-annotation",
                        "extension": [
                          {
                            "url": "urn:clinic:source-day-note",
                            "valueString": "count clinic treatment days"
                          }
                        ]
                      }
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab",
                    "system": "http://standardterms.edqm.eu",
                    "code": "15054000"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ],
              "boundsDuration": {
                "value": 2,
                "unit": "d",
                "system": "http://unitsofmeasure.org",
                "code": "d"
              },
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                  "valueCode": "event-source-day",
                  "_valueCode": {
                    "id": "clinic-source-day-annotation",
                    "extension": [
                      {
                        "url": "urn:clinic:source-day-note",
                        "valueString": "count calendar treatment days"
                      }
                    ]
                  }
                }
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tab",
                "system": "http://standardterms.edqm.eu",
                "code": "15054000"
              }
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ],
                    "boundsDuration": {
                      "value": 2,
                      "unit": "d",
                      "system": "http://unitsofmeasure.org",
                      "code": "d"
                    },
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                        "valueCode": "event-source-day",
                        "_valueCode": {
                          "id": "clinic-source-day-annotation",
                          "extension": [
                            {
                              "url": "urn:clinic:source-day-note",
                              "valueString": "count calendar treatment days"
                            }
                          ]
                        }
                      }
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tab",
                      "system": "http://standardterms.edqm.eu",
                      "code": "15054000"
                    }
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "mode": "custom",
        "policy": {
          "unknownContent": "exact"
        }
      }
    },
    "expected": {
      "kind": "source-day",
      "status": "different",
      "marker": {
        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        "valueCode": "event-source-day",
        "_valueCode": {
          "id": "clinic-source-day-annotation",
          "extension": [
            {
              "url": "urn:clinic:source-day-note",
              "valueString": "count clinic treatment days"
            }
          ]
        }
      },
      "otherMarker": {
        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        "valueCode": "event-source-day",
        "_valueCode": {
          "id": "clinic-source-day-annotation",
          "extension": [
            {
              "url": "urn:clinic:source-day-note",
              "valueString": "count calendar treatment days"
            }
          ]
        }
      }
    }
  },
  {
    "id": "source-day-same-note-exact",
    "finding": "B01",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "boundsDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day",
                "_valueCode": {
                  "id": "clinic-source-day-annotation",
                  "extension": [
                    {
                      "url": "urn:clinic:source-day-note",
                      "valueString": "count clinic treatment days"
                    }
                  ]
                }
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab",
              "system": "http://standardterms.edqm.eu",
              "code": "15054000"
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "boundsDuration": {
                    "value": 2,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day",
                      "_valueCode": {
                        "id": "clinic-source-day-annotation",
                        "extension": [
                          {
                            "url": "urn:clinic:source-day-note",
                            "valueString": "count clinic treatment days"
                          }
                        ]
                      }
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab",
                    "system": "http://standardterms.edqm.eu",
                    "code": "15054000"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ],
              "boundsDuration": {
                "value": 2,
                "unit": "d",
                "system": "http://unitsofmeasure.org",
                "code": "d"
              },
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                  "valueCode": "event-source-day",
                  "_valueCode": {
                    "id": "clinic-source-day-annotation",
                    "extension": [
                      {
                        "url": "urn:clinic:source-day-note",
                        "valueString": "count clinic treatment days"
                      }
                    ]
                  }
                }
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tab",
                "system": "http://standardterms.edqm.eu",
                "code": "15054000"
              }
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ],
                    "boundsDuration": {
                      "value": 2,
                      "unit": "d",
                      "system": "http://unitsofmeasure.org",
                      "code": "d"
                    },
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                        "valueCode": "event-source-day",
                        "_valueCode": {
                          "id": "clinic-source-day-annotation",
                          "extension": [
                            {
                              "url": "urn:clinic:source-day-note",
                              "valueString": "count clinic treatment days"
                            }
                          ]
                        }
                      }
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tab",
                      "system": "http://standardterms.edqm.eu",
                      "code": "15054000"
                    }
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "mode": "custom",
        "policy": {
          "unknownContent": "exact"
        }
      }
    },
    "expected": {
      "kind": "source-day",
      "status": "equivalent",
      "marker": {
        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        "valueCode": "event-source-day",
        "_valueCode": {
          "id": "clinic-source-day-annotation",
          "extension": [
            {
              "url": "urn:clinic:source-day-note",
              "valueString": "count clinic treatment days"
            }
          ]
        }
      },
      "otherMarker": {
        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        "valueCode": "event-source-day",
        "_valueCode": {
          "id": "clinic-source-day-annotation",
          "extension": [
            {
              "url": "urn:clinic:source-day-note",
              "valueString": "count clinic treatment days"
            }
          ]
        }
      }
    }
  },
  {
    "id": "source-day-notes-indeterminate",
    "finding": "B01",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "boundsDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day",
                "_valueCode": {
                  "id": "clinic-source-day-annotation",
                  "extension": [
                    {
                      "url": "urn:clinic:source-day-note",
                      "valueString": "count clinic treatment days"
                    }
                  ]
                }
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab",
              "system": "http://standardterms.edqm.eu",
              "code": "15054000"
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "boundsDuration": {
                    "value": 2,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day",
                      "_valueCode": {
                        "id": "clinic-source-day-annotation",
                        "extension": [
                          {
                            "url": "urn:clinic:source-day-note",
                            "valueString": "count clinic treatment days"
                          }
                        ]
                      }
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab",
                    "system": "http://standardterms.edqm.eu",
                    "code": "15054000"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ],
              "boundsDuration": {
                "value": 2,
                "unit": "d",
                "system": "http://unitsofmeasure.org",
                "code": "d"
              },
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                  "valueCode": "event-source-day",
                  "_valueCode": {
                    "id": "clinic-source-day-annotation",
                    "extension": [
                      {
                        "url": "urn:clinic:source-day-note",
                        "valueString": "count calendar treatment days"
                      }
                    ]
                  }
                }
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tab",
                "system": "http://standardterms.edqm.eu",
                "code": "15054000"
              }
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ],
                    "boundsDuration": {
                      "value": 2,
                      "unit": "d",
                      "system": "http://unitsofmeasure.org",
                      "code": "d"
                    },
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                        "valueCode": "event-source-day",
                        "_valueCode": {
                          "id": "clinic-source-day-annotation",
                          "extension": [
                            {
                              "url": "urn:clinic:source-day-note",
                              "valueString": "count calendar treatment days"
                            }
                          ]
                        }
                      }
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tab",
                      "system": "http://standardterms.edqm.eu",
                      "code": "15054000"
                    }
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "mode": "custom",
        "policy": {
          "unknownContent": "indeterminate"
        }
      }
    },
    "expected": {
      "kind": "source-day",
      "status": "indeterminate",
      "marker": {
        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        "valueCode": "event-source-day",
        "_valueCode": {
          "id": "clinic-source-day-annotation",
          "extension": [
            {
              "url": "urn:clinic:source-day-note",
              "valueString": "count clinic treatment days"
            }
          ]
        }
      },
      "otherMarker": {
        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        "valueCode": "event-source-day",
        "_valueCode": {
          "id": "clinic-source-day-annotation",
          "extension": [
            {
              "url": "urn:clinic:source-day-note",
              "valueString": "count calendar treatment days"
            }
          ]
        }
      }
    }
  },
  {
    "id": "source-day-notes-ignored",
    "finding": "B01",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "boundsDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day",
                "_valueCode": {
                  "id": "clinic-source-day-annotation",
                  "extension": [
                    {
                      "url": "urn:clinic:source-day-note",
                      "valueString": "count clinic treatment days"
                    }
                  ]
                }
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab",
              "system": "http://standardterms.edqm.eu",
              "code": "15054000"
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "boundsDuration": {
                    "value": 2,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day",
                      "_valueCode": {
                        "id": "clinic-source-day-annotation",
                        "extension": [
                          {
                            "url": "urn:clinic:source-day-note",
                            "valueString": "count clinic treatment days"
                          }
                        ]
                      }
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab",
                    "system": "http://standardterms.edqm.eu",
                    "code": "15054000"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ],
              "boundsDuration": {
                "value": 2,
                "unit": "d",
                "system": "http://unitsofmeasure.org",
                "code": "d"
              },
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                  "valueCode": "event-source-day",
                  "_valueCode": {
                    "id": "clinic-source-day-annotation",
                    "extension": [
                      {
                        "url": "urn:clinic:source-day-note",
                        "valueString": "count calendar treatment days"
                      }
                    ]
                  }
                }
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tab",
                "system": "http://standardterms.edqm.eu",
                "code": "15054000"
              }
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ],
                    "boundsDuration": {
                      "value": 2,
                      "unit": "d",
                      "system": "http://unitsofmeasure.org",
                      "code": "d"
                    },
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                        "valueCode": "event-source-day",
                        "_valueCode": {
                          "id": "clinic-source-day-annotation",
                          "extension": [
                            {
                              "url": "urn:clinic:source-day-note",
                              "valueString": "count calendar treatment days"
                            }
                          ]
                        }
                      }
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tab",
                      "system": "http://standardterms.edqm.eu",
                      "code": "15054000"
                    }
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "mode": "custom",
        "policy": {
          "unknownContent": "ignore"
        }
      }
    },
    "expected": {
      "kind": "source-day",
      "status": "equivalent",
      "marker": {
        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        "valueCode": "event-source-day",
        "_valueCode": {
          "id": "clinic-source-day-annotation",
          "extension": [
            {
              "url": "urn:clinic:source-day-note",
              "valueString": "count clinic treatment days"
            }
          ]
        }
      },
      "otherMarker": {
        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        "valueCode": "event-source-day",
        "_valueCode": {
          "id": "clinic-source-day-annotation",
          "extension": [
            {
              "url": "urn:clinic:source-day-note",
              "valueString": "count calendar treatment days"
            }
          ]
        }
      }
    }
  },
  {
    "id": "source-day-plain-marker-control",
    "finding": "B01",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "boundsDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab",
              "system": "http://standardterms.edqm.eu",
              "code": "15054000"
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "boundsDuration": {
                    "value": 2,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab",
                    "system": "http://standardterms.edqm.eu",
                    "code": "15054000"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "prnPair": {
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "timeOfDay": [
                "08:00:00"
              ],
              "boundsDuration": {
                "value": 2,
                "unit": "d",
                "system": "http://unitsofmeasure.org",
                "code": "d"
              },
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                  "valueCode": "event-source-day"
                }
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "tab",
                "system": "http://standardterms.edqm.eu",
                "code": "15054000"
              }
            }
          ]
        }
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "timeOfDay": [
                      "08:00:00"
                    ],
                    "boundsDuration": {
                      "value": 2,
                      "unit": "d",
                      "system": "http://unitsofmeasure.org",
                      "code": "d"
                    },
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                        "valueCode": "event-source-day"
                      }
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "tab",
                      "system": "http://standardterms.edqm.eu",
                      "code": "15054000"
                    }
                  }
                ]
              }
            ]
          }
        ]
      },
      "options": {
        "mode": "custom",
        "policy": {
          "unknownContent": "exact"
        }
      }
    },
    "expected": {
      "kind": "source-day",
      "status": "equivalent",
      "marker": {
        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        "valueCode": "event-source-day"
      },
      "otherMarker": {
        "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        "valueCode": "event-source-day"
      }
    }
  },
  {
    "id": "until-hives-resolve",
    "finding": "B04",
    "source": "Take 1 tablet until hives resolve",
    "provider": {
      "kind": "condition-resolution",
      "locale": "en",
      "mode": "stock"
    },
    "expected": {
      "kind": "until",
      "wording": "hives resolve",
      "head": "Hives",
      "code": "126485001",
      "thai": "อาการลมพิษจะหาย",
      "argumentCount": 2,
      "selectedWording": "hives resolve"
    }
  },
  {
    "id": "until-hives-subside",
    "finding": "B04",
    "source": "Take 1 tablet until hives subside",
    "provider": {
      "kind": "condition-resolution",
      "locale": "en",
      "mode": "stock"
    },
    "expected": {
      "kind": "until",
      "wording": "hives subside",
      "head": "Hives",
      "code": "126485001",
      "thai": "อาการลมพิษจะหาย",
      "argumentCount": 2,
      "selectedWording": "hives subside"
    }
  },
  {
    "id": "until-the-rash-resolves-control",
    "finding": "B04",
    "source": "Take one tablet until the rash resolves",
    "provider": {
      "kind": "condition-resolution",
      "locale": "en",
      "mode": "stock"
    },
    "expected": {
      "kind": "until",
      "wording": "rash resolves",
      "head": "Rash",
      "code": "271807003",
      "thai": "อาการผื่นจะหาย",
      "argumentCount": 1,
      "selectedWording": null
    }
  },
  {
    "id": "until-hives-custom-whole-return",
    "finding": "B04",
    "source": "Take 1 tablet until hives resolve",
    "provider": {
      "kind": "condition-resolution",
      "locale": "en",
      "mode": "sentinel",
      "result": "clinic-selected complete outcome"
    },
    "expected": {
      "kind": "until",
      "wording": "clinic-selected complete outcome",
      "head": "Hives",
      "code": "126485001",
      "thai": "อาการลมพิษจะหาย",
      "argumentCount": 2,
      "selectedWording": "hives resolve"
    }
  },
  {
    "id": "until-rash-custom-one-argument-control",
    "finding": "B04",
    "source": "Take one tablet until the rash resolves",
    "provider": {
      "kind": "condition-resolution",
      "locale": "en",
      "mode": "sentinel",
      "result": "clinic-selected complete outcome"
    },
    "expected": {
      "kind": "until",
      "wording": "clinic-selected complete outcome",
      "head": "Rash",
      "code": "271807003",
      "thai": "อาการผื่นจะหาย",
      "argumentCount": 1,
      "selectedWording": null
    }
  },
  {
    "id": "registered-thai-long-dose-label",
    "finding": "B19",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 500,
              "unit": "มิลลิกรัม",
              "system": "http://unitsofmeasure.org",
              "code": "mg"
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 500,
                    "unit": "มิลลิกรัม",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "dose-label",
      "quantity": {
        "value": 500,
        "unit": "มิลลิกรัม",
        "system": "http://unitsofmeasure.org",
        "code": "mg"
      },
      "untranslated": false
    }
  },
  {
    "id": "registered-thai-short-dose-label",
    "finding": "B19",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 500,
              "unit": "มก.",
              "system": "http://unitsofmeasure.org",
              "code": "mg"
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 500,
                    "unit": "มก.",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "dose-label",
      "quantity": {
        "value": 500,
        "unit": "มก.",
        "system": "http://unitsofmeasure.org",
        "code": "mg"
      },
      "untranslated": false
    }
  },
  {
    "id": "unregistered-qualified-dose-label-control",
    "finding": "B19",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 500,
              "unit": "clinic-adjusted milligrams",
              "system": "http://unitsofmeasure.org",
              "code": "mg"
            }
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 500,
                    "unit": "clinic-adjusted milligrams",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "dose-label",
      "quantity": {
        "value": 500,
        "unit": "clinic-adjusted milligrams",
        "system": "http://unitsofmeasure.org",
        "code": "mg"
      },
      "untranslated": true
    }
  }
];

  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  for (const fixture of fixtures) it(fixture.finding + " " + fixture.id, () => {
    const fixtureBefore = structuredClone(fixture);
    const stock = fixture.provider ? release625273.getInstructionActionLocaleAdapter("en") : undefined;
    const calls: Array<{ args: unknown[]; argumentCount: number; result: string }> = [];
    let selected: ReturnType<typeof release625273.getInstructionActionLocaleAdapter> | undefined;
    if (stock) {
      release625273.registerInstructionActionLocaleAdapter({ ...stock,
        renderConditionResolution: function(body: string, selectedWording?: string) {
          const args = Array.from(arguments);
          const result = fixture.provider.mode === "sentinel" ? fixture.provider.result
            : stock.renderConditionResolution!.apply(this, args as [string, string?]);
          calls.push({ args: structuredClone(args), argumentCount: arguments.length, result });
          return result;
        }
      });
      selected = release625273.getInstructionActionLocaleAdapter("en");
    }
    try {
      const parsed = fixture.source === undefined ? undefined : release625273.parseSig(fixture.source);
      const savedParsed = parsed && structuredClone(parsed);
      const inputs: any[] = parsed
        ? [parsed.meta.canonical.course, fresh(parsed.fhir), fresh(parsed.fhirNext)]
        : [release625273.importCanonicalCourse(fresh(fixture.r5)), fresh(fixture.r5), fresh(fixture.r6)];
      if (fixture.expected.kind === "until") {
        const results = parsed!.meta.canonical.clauses.flatMap(clause =>
          clause.instructionGraph?.actions.flatMap(action => action.args) ?? [])
          .filter(argument => argument.role === "result");
        expect(results.some(argument => argument.components?.some(part =>
          part.role === "head" && part.coding?.code === fixture.expected.code))).toBe(true);
        for (const result of results.filter(argument => argument.components?.some(part =>
          part.role === "head" && part.coding?.code === fixture.expected.code))) {
          expect(result.components).toContainEqual({ role: "qualifier", text: "resolved" });
          expect(result.i18n?.en).toBe(fixture.expected.wording);
          expect(result.i18n?.th).toBe(fixture.expected.thai);
        }
        expect(calls).toHaveLength(2);
        for (const call of calls) {
          expect(call.argumentCount).toBe(fixture.expected.argumentCount);
          expect(call.args).toStrictEqual(fixture.expected.argumentCount === 1
            ? [fixture.expected.head] : [fixture.expected.head, fixture.expected.selectedWording]);
          expect(call.result).toBe(fixture.expected.wording);
        }
      }
      for (let viewIndex = 0; viewIndex < inputs.length; viewIndex++) {
        const input = inputs[viewIndex], before = structuredClone(input);
        const course = release625273.importCanonicalCourse(input), courseBefore = structuredClone(course);
        const member = course.stages[0].administrations[0], expected = fixture.expected;
        if (expected.kind === "role") {
          expect(member.amounts![0].role).toMatchObject(fixture.r5[0].doseAndRate[0].type);
          expect(member.amounts![0].rate).toMatchObject({ value: 2, unit: "mg/h", system: "http://unitsofmeasure.org", code: "mg/h" });
          for (const style of ["short", "long"] as const) {
            const options = structuredClone(fixture.formatOptions), savedOptions = structuredClone(options);
            const text = release625273.formatSig(input, style, options);
            if (expected.qualified) {
              expect(text).toContain(expected.wording);
              expect(text.split(expected.wording)).toHaveLength(2);
            } else {
              expect(text).toContain("Ordered rate:");
              expect(text).not.toContain("Rate (Ordered)");
            }
            expect(text).toMatch(/(?<![\d.])2(?![\d.])\s*mg\/h/u);
            expect(options).toStrictEqual(savedOptions);
          }
          expect(release625273.hasUntranslatedText(input, "en-GB")).toBe(false);
        } else if (expected.kind === "source-day") {
          const other = viewIndex === 0 ? release625273.importCanonicalCourse(fresh(fixture.prnPair.r5))
            : fresh(viewIndex === 1 ? fixture.prnPair.r5 : fixture.prnPair.r6);
          const otherBefore = structuredClone(other), options = structuredClone(fixture.prnPair.options),
            optionsBefore = structuredClone(options);

          const comparison = release625273.compareDosages(input, other, options);
          expect(comparison.status).toBe(expected.status);
          expect(release625273.areDosagesEquivalent(input, other, options)).toBe(expected.status === "equivalent");
          const projection = release625273.projectCanonicalCourse(course);
          const marker = projection.fhirNext.step![0].component![0].timing!.repeat!.extension!
            .find(extension => extension.url === expected.marker.url);
          expect(marker).toStrictEqual(expected.marker);
          const r5Marker = projection.fhir[0].timing!.repeat!.extension!
            .find(extension => extension.url === expected.marker.url);
          expect(r5Marker).toStrictEqual(expected.marker);
          expect(other).toStrictEqual(otherBefore);
          expect(options).toStrictEqual(optionsBefore);
        } else if (expected.kind === "until") {
          const short = release625273.formatSig(input, "short", { locale: "en", realizationMode: "normalized" });
          expect(short).toBe("1 tab PO");
          const long = release625273.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          expect(long.toLowerCase()).toContain("until " + expected.wording);
          expect(long).not.toMatch(/\bhives resolves\b/iu);
          // One source-owned stop condition keeps the complete selected wording.
          // The two original parse callbacks and their arity remain asserted above.
          expect(long).toBe("Take 1 tablet until " + expected.wording + " orally.");
          expect(long.match(/\buntil\b/giu)).toHaveLength(1);
          expect(release625273.formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
            .toBe("รับประทาน 1 เม็ดจนกว่า" + expected.thai + ".");
          expect(calls).toHaveLength(2);
          expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(member.schedule).toBeUndefined();
        } else if (expected.kind === "dose-label") {
          expect(member.amounts![0].quantity).toMatchObject(expected.quantity);
          for (const style of ["short", "long"] as const) {
            const text = release625273.formatSig(input, style, { locale: "th", realizationMode: "normalized" });
            expect(text).toMatch(/(?<![\d.])500(?![\d.])/u);
            if (expected.untranslated) expect(text).toContain(expected.quantity.unit);
            else expect(text).toMatch(/(?<![\d.])500(?![\d.])\s*(?:มก\.|มิลลิกรัม)/u);
          }
          expect(release625273.hasUntranslatedText(input, "th")).toBe(expected.untranslated);
          expect(release625273.projectCanonicalCourse(course).fhir[0].doseAndRate![0].doseQuantity)
            .toEqual(expected.quantity);
        }
        expect(input).toStrictEqual(before);
        expect(course).toStrictEqual(courseBefore);
      }
      if (parsed) expect(parsed).toStrictEqual(savedParsed);
    } finally {
      if (stock) {
        release625273.registerInstructionActionLocaleAdapter(stock);
        expect(release625273.getInstructionActionLocaleAdapter("en")).toStrictEqual(stock);
      }
    }
    expect(fixture).toStrictEqual(fixtureBefore);
  });
  it("B10 complete selected dose-cap number oracle", () => {
    for (const label of ["clinic capsules", "clinic tablets UK", "แคปซูลตามคลินิก", "แคปซูลเฉพาะภูมิภาค"]) {
      expect(completeDoseCap625273("Maximum per administration: 2 " + label + ".", label)).toBe(true);
      expect(completeDoseCap625273("Maximum per administration: 12 " + label + ".", label)).toBe(false);
      expect(completeDoseCap625273("Maximum per administration: 2.5 " + label + ".", label)).toBe(false);
      expect(completeDoseCap625273("สูงสุดต่อครั้ง: 2 " + label + ".", label)).toBe(true);
      expect(completeDoseCap625273("maximum per dosage: 2 " + label + ".", label)).toBe(false);
      expect(completeDoseCap625273("Take 2 " + label + ".", label)).toBe(false);
      expect(completeDoseCap625273("สูงสุดตลอดคำสั่งการใช้ยานี้: 2 " + label + ".", label)).toBe(false);
    }
  });
});


// FULL6254296665: supported source windows, selected wording and typed state meaning.
import * as release625429 from "../src/index";
describe("FULL6254296665 Release selected wording and typed-state contracts", () => {
  const fixtures: any[] = [
  {
    "id": "ordinary-civil-day-window-control",
    "finding": "I01",
    "r6": {
      "step": [
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "treatment-day-start"
                }
              ]
            },
            "offsetDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  }
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "queryOptions": {
      "eventClock": {
        "CM": "08:00",
        "CV": "23:30",
        "HS": "22:00"
      }
    },
    "expected": {
      "kind": "stage-window",
      "sourceDay": false,
      "explicitActualEnd": false,
      "inferredAdministrationDayOnlyAllowed": true,
      "sourceEventOverhang": null,
      "ordinaryHeading": "On day 2 only:"
    }
  },
  {
    "id": "rate-translation-only",
    "finding": "B01",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "type": {
                    "_text": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "en-GB"
                            },
                            {
                              "url": "content",
                              "valueString": "For the loading dose only"
                            }
                          ]
                        }
                      ]
                    }
                  },
                  "rateQuantity": {
                    "value": 25,
                    "unit": "mL/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mL/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en-GB"
    },
    "expected": {
      "kind": "rate-role",
      "selected": "For the loading dose only",
      "value": 25,
      "unit": "mL/h"
    }
  },
  {
    "id": "rate-no-role-wording-control",
    "finding": "B01",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "type": {},
                  "rateQuantity": {
                    "value": 25,
                    "unit": "mL/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mL/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en-GB"
    },
    "expected": {
      "kind": "rate-role",
      "selected": null,
      "value": 25,
      "unit": "mL/h"
    }
  },
  {
    "id": "rate-source-and-selected-translation-control",
    "finding": "B01",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "type": {
                    "text": "Clinic loading infusion",
                    "_text": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "en-GB"
                            },
                            {
                              "url": "content",
                              "valueString": "For the loading dose only"
                            }
                          ]
                        }
                      ]
                    }
                  },
                  "rateQuantity": {
                    "value": 25,
                    "unit": "mL/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mL/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "en-GB"
    },
    "expected": {
      "kind": "rate-role",
      "selected": "For the loading dose only",
      "value": 25,
      "unit": "mL/h"
    }
  },
  {
    "id": "cycle-identical-qualified-display",
    "finding": "B06",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "display": "first day of full menstrual flow (not spotting)",
                        "system": "http://snomed.info/sct",
                        "code": "769564007"
                      }
                    },
                    {
                      "url": "dayOneSource",
                      "valueString": "first day of full menstrual flow (not spotting)"
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "cycle",
      "qualifiedDisplay": "first day of full menstrual flow (not spotting)",
      "sourceText": "first day of full menstrual flow (not spotting)",
      "sameWholeWording": true,
      "translation": null
    }
  },
  {
    "id": "cycle-independent-qualified-source-control",
    "finding": "B06",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "display": "Onset of menstrual cycle (qualifier value)",
                        "system": "http://snomed.info/sct",
                        "code": "769564007"
                      }
                    },
                    {
                      "url": "dayOneSource",
                      "valueString": "first day of full menstrual flow (not spotting)"
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "cycle",
      "qualifiedDisplay": "Onset of menstrual cycle (qualifier value)",
      "sourceText": "first day of full menstrual flow (not spotting)",
      "sameWholeWording": false,
      "translation": null
    }
  },
  {
    "id": "cycle-qualified-display-selected-translation-control",
    "finding": "B06",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "display": "first day of full menstrual flow (not spotting)",
                        "system": "http://snomed.info/sct",
                        "code": "769564007",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "en"
                                },
                                {
                                  "url": "content",
                                  "valueString": "clinic-selected complete onset definition"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    },
                    {
                      "url": "dayOneSource",
                      "valueString": "first day of full menstrual flow (not spotting)"
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "cycle",
      "qualifiedDisplay": "first day of full menstrual flow (not spotting)",
      "sourceText": "first day of full menstrual flow (not spotting)",
      "sameWholeWording": true,
      "translation": "clinic-selected complete onset definition"
    }
  },
  {
    "id": "cycle-display-only-stock-alias-control",
    "finding": "B06",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-cycle-day-eligibility",
                  "extension": [
                    {
                      "url": "day",
                      "valueInteger": 2
                    },
                    {
                      "url": "day",
                      "valueInteger": 3
                    },
                    {
                      "url": "day",
                      "valueInteger": 4
                    },
                    {
                      "url": "dayOneEvent",
                      "valueCoding": {
                        "display": "Onset of menstrual cycle (qualifier value)"
                      }
                    },
                    {
                      "url": "dayOneSource",
                      "valueString": "Onset of menstrual cycle (qualifier value)"
                    },
                    {
                      "url": "reason",
                      "valueCode": "cycle-day eligibility"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "cycle",
      "qualifiedDisplay": "Onset of menstrual cycle (qualifier value)",
      "sourceText": "Onset of menstrual cycle (qualifier value)",
      "sameWholeWording": true,
      "translation": null
    }
  },
  {
    "id": "labels-only-fallback-audit",
    "finding": "B07",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "labelRegistration": {
      "locale": "x-625429-labels",
      "doseUnitLabels": {
        "tab": {
          "short": "registered-tab",
          "long": "registered tablet"
        }
      }
    },
    "formatOptions": {
      "locale": "x-625429-labels"
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "x-625429-labels"
    ],
    "expected": {
      "kind": "active-unit-audit",
      "locale": "x-625429-labels",
      "untranslated": true,
      "reason": "Labels-only registration does not provide the quantity renderer; active native fallback is English.",
      "callbackWholeReturnsPreserved": true
    }
  },
  {
    "id": "stock-thai-unit-owner-control",
    "finding": "B07",
    "r6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "formatOptions": {
      "locale": "th"
    },
    "callbackDefaults": true,
    "expected": {
      "kind": "active-unit-audit",
      "locale": "th",
      "untranslated": false,
      "callbackWholeReturnsPreserved": true
    }
  },
  {
    "id": "state-one-sided-stock-wording",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "equivalent",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      }
    }
  },
  {
    "id": "state-no-wording-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "equivalent",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      }
    }
  },
  {
    "id": "state-different-name-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "rash",
        "text": "rash",
        "expected": true
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "different",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "rash",
        "text": "rash",
        "expected": true
      }
    }
  },
  {
    "id": "state-different-expected-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": false
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "different",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": false
      }
    }
  },
  {
    "id": "state-different-aspect-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          },
          "aspect": "persists"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          },
          "aspect": "worsens"
        }
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "different",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          },
          "aspect": "persists"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          },
          "aspect": "worsens"
        }
      }
    }
  },
  {
    "id": "state-conflicting-coded-wording-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "271807003",
            "display": "Rash"
          }
        }
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "different",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "22253000",
            "display": "Pain"
          }
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "wording": {
          "role": "condition",
          "text": "Pain",
          "normalized": "Pain",
          "coding": {
            "system": "http://snomed.info/sct",
            "code": "271807003",
            "display": "Rash"
          }
        }
      }
    }
  },
  {
    "id": "state-explicit-finding-one-side-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "different",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true
      }
    }
  },
  {
    "id": "state-same-explicit-finding-control",
    "finding": "B17",
    "r5": [
      {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ]
      }
    ],
    "conditionPair": {
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      },
      "options": {}
    },
    "expected": {
      "kind": "state-comparison",
      "status": "equivalent",
      "left": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      },
      "right": {
        "kind": "state",
        "name": "pain",
        "text": "pain",
        "expected": true,
        "finding": {
          "system": "http://snomed.info/sct",
          "code": "22253000",
          "display": "Pain"
        }
      }
    }
  }
];
  const query = {"orderedAt": "2027-01-01T00:00:00Z", "from": "2027-01-01T00:00:00Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CM": "08:00", "CV": "18:00", "HS": "22:00"}, "frequencyDefaults": {"byFrequency": {"freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"]}}};
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const count = (text: string, phrase: string) => text.split(phrase).length - 1;
  for (const fixture of fixtures) it(fixture.finding + " " + fixture.id, () => {
    const fixtureBefore = structuredClone(fixture);
    if (fixture.labelRegistration) {
      const registration = structuredClone(fixture.labelRegistration), saved = structuredClone(registration);
      release625429.registerSigLocalization(registration);
      expect(registration).toStrictEqual(saved);
    }
    let inputs: Array<["native" | "R5" | "R6", any]>, paired: any;
    if (fixture.conditionPair) {
      const left = fresh(fixture.r5), right = fresh(fixture.r5);
      const leftCondition = structuredClone(fixture.conditionPair.left);
      const rightCondition = structuredClone(fixture.conditionPair.right);
      release625429.setDosageCondition(left[0], leftCondition);
      release625429.setDosageCondition(right[0], rightCondition);
      expect(leftCondition).toStrictEqual(fixture.conditionPair.left);
      expect(rightCondition).toStrictEqual(fixture.conditionPair.right);
      const native = release625429.importCanonicalCourse(left), other = release625429.importCanonicalCourse(right);
      inputs = [["native", native], ["R5", fresh(left)], ["R6", fresh(release625429.projectCanonicalCourse(native).fhirNext)]];
      paired = { native: other, R5: fresh(right), R6: fresh(release625429.projectCanonicalCourse(other).fhirNext) };
    } else {
      inputs = [["native", release625429.importCanonicalCourse(fresh(fixture.r6))],
        ["R5", fresh(release625429.toFhirR5Dosages(fresh(fixture.r6)))], ["R6", fresh(fixture.r6)]];
    }
    for (const [kind, input] of inputs) {
      const inputBefore = structuredClone(input);
      const course = release625429.importCanonicalCourse(input), courseBefore = structuredClone(course);
      const member = course.stages[0].administrations[0], stage = course.stages[0];
      const texts: Record<string, { short: string; long: string }> = {};
      for (const locale of ["en", "th"]) {
        const options = { locale, realizationMode: "normalized" as const }, optionsBefore = structuredClone(options);
        texts[locale] = {
          short: release625429.formatSig(input, "short", options),
          long: release625429.formatSig(input, "long", options)
        };
        expect(options).toStrictEqual(optionsBefore);
      }
      if (fixture.finding === "I01") {
        expect(stage.start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 1, code: "d" } });
        expect(member.schedule?.recurrence?.courseLength).toMatchObject({ value: 1, code: "d" });
        expect(stage.end).toBeUndefined();
        for (const style of ["short", "long"] as const) {
          expect(texts.en[style]).toContain("On the next day (day 2 only):");
          expect(texts.th[style]).toContain("ในวันถัดไป (เฉพาะวันที่ 2):");
        }
        const options = { ...structuredClone(query), ...structuredClone(fixture.queryOptions ?? {}) };
        const optionsBefore = structuredClone(options);
        const expected = ["2027-01-02T23:30:00+00:00"];
        expect(release625429.nextDueDoses(input, options)).toStrictEqual(expected);
        expect(release625429.nextDueDosesDetailed(input, options).map(value => value.time)).toStrictEqual(expected);
        expect(options).toStrictEqual(optionsBefore);
      } else if (fixture.finding === "B01") {
        expect(member.amounts?.[0].rate).toMatchObject({ value: 25, unit: "mL/h", system: "http://unitsofmeasure.org", code: "mL/h" });
        for (const style of ["short", "long"] as const) {
          const options = { locale: "en-GB", realizationMode: "normalized" as const }, saved = structuredClone(options);
          const text = release625429.formatSig(input, style, options);
          if (fixture.expected.selected) {
            expect(text).toContain("Rate (For the loading dose only): 25 mL/h");
            expect(count(text, "For the loading dose only")).toBe(1);
          } else {
            expect(text).toContain("Rate: 25 mL/h");
            expect(text).not.toContain("loading dose");
          }
          expect(options).toStrictEqual(saved);
        }
        expect(release625429.hasUntranslatedText(input, "en-GB")).toBe(false);
      } else if (fixture.finding === "B06") {
        expect(member.cycleDays?.days).toStrictEqual([2, 3, 4]);
        expect(member.cycleDays?.dayOneSourceText).toBe(fixture.expected.sourceText);
        expect(member.cycleDays?.dayOneEvent?.display).toBe(fixture.expected.qualifiedDisplay);
        for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
          const text = texts[locale][style];
          if (fixture.expected.translation && locale === "en") {
            expect(text).toContain("Count " + fixture.expected.translation + " as day 1");
            expect(count(text, fixture.expected.translation)).toBe(1);
            expect(text).not.toContain(fixture.expected.sourceText);
          } else expect(count(text, fixture.expected.sourceText)).toBe(1);
        }
        if (fixture.id === "cycle-independent-qualified-source-control") {
          expect(texts.en.long).toContain("Count the first day of menstruation as day 1; " + fixture.expected.sourceText);
          expect(texts.th.long).toContain("นับวันแรกที่ประจำเดือนมาเป็นวันที่ 1; " + fixture.expected.sourceText);
        }
      } else if (fixture.finding === "B07") {
        const locale = fixture.expected.locale, options = { locale, realizationMode: "normalized" as const };
        expect(release625429.hasUntranslatedText(input, locale)).toBe(fixture.expected.untranslated);
        if (fixture.labelRegistration) {
          expect(release625429.resolveSigLocalization(locale)?.doseUnitLabels).toStrictEqual(fixture.labelRegistration.doseUnitLabels);
          expect(release625429.formatSig(input, "short", options)).toBe("1 tab 1x/d 08:00");
          expect(release625429.formatSig(input, "long", options)).toBe("Use 1 tablet once daily at 8:00 am.");
        } else {
          expect(release625429.formatSig(input, "short", options)).toBe("1 เม็ด วันละครั้ง 08:00");
          expect(release625429.formatSig(input, "long", options)).toBe("ใช้ครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00.");
        }
      } else if (fixture.finding === "B17") {
        expect(member.predicate).toMatchObject(fixture.conditionPair.left);
        const other = paired[kind], otherBefore = structuredClone(other);
        const options = structuredClone(fixture.conditionPair.options), optionsBefore = structuredClone(options);
        const result = release625429.compareDosages(input, other, options);
        expect(result.status, JSON.stringify(result.differences)).toBe(fixture.expected.status);
        expect(release625429.areDosagesEquivalent(input, other, options)).toBe(fixture.expected.status === "equivalent");
        expect(other).toStrictEqual(otherBefore);
        expect(options).toStrictEqual(optionsBefore);
      }
      if (fixture.callbackDefaults)
        for (const locale of fixture.callbackLocales ?? ["en", "th"]) for (const style of ["short", "long"] as const)
          for (const mode of ["short", "empty", "sentinel"]) {
            let calls = 0, returned: string | undefined;
            const callback = (context: any) => {
              calls++;
              const clause = context.clause, saved = structuredClone(clause);
              const short = context.formatDefault("short"), long = context.formatDefault("long");
              const again = context.formatDefault(style);
              expect(context.defaultText).toBe(again);
              expect(context.style).toBe(style);
              expect(context.clause).toBe(clause);
              expect(clause).toStrictEqual(saved);
              expect(short).toBe((texts[locale] ?? texts.en).short);
              expect(long).toBe((texts[locale] ?? texts.en).long);
              returned = mode === "short" ? short : mode === "empty" ? "" : "Clinic-selected complete instruction.";
              return returned;
            };
            const options = { locale, realizationMode: "normalized" as const,
              i18n: style === "short" ? { formatShort: callback } : { formatLong: callback } };
            const optionsBefore = { ...options, i18n: { ...options.i18n } };
            expect(release625429.formatSig(input, style, options)).toBe(returned);
            expect(calls).toBe(1);
            expect(options).toStrictEqual(optionsBefore);
          }
      expect(input).toStrictEqual(inputBefore);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(fixture).toStrictEqual(fixtureBefore);
  });
});

describe("FULL625815 provider-owned clock and workflow facts", () => {
  it("B02 retains selected Thai suffix extents and an external canonical clock", () => {
    for (const [source, expected] of [["8 น.", "08:00:00"], ["20 นาฬิกา", "20:00:00"], ["08:00 นาฬิกา", "08:00:00"]] as const) {
      const tokens = lexInput(source, { locale: "th" });
      const before = structuredClone(tokens);
      const suffix = tokens.findIndex(token => token.clockSuffixLength !== undefined);
      expect(suffix).toBe(1);
      expect(tokens[suffix].clockSuffixLength).toBe(tokens.length - suffix);
      const clock = parseClockAt(tokens, 0);
      expect(clock?.value).toBe(expected);
      expect(clock?.tokens).toStrictEqual(tokens);
      expect(source.slice(clock!.tokens[0].sourceStart, clock!.tokens[clock!.tokens.length - 1].sourceEnd)).toBe(source);
      expect(tokens).toStrictEqual(before);
    }
    const slashSource = "รับประทาน 1 เม็ด เวลา 08:00 นาฬิกา/20 นาฬิกา";
    const slashParsed = parseSig(slashSource, { locale: "th" });
    for (const input of [slashParsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(slashParsed.fhir, slashParsed.course))),
      JSON.parse(JSON.stringify(slashParsed.fhirNext))]) {
      const snapshot = structuredClone(input);
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toStrictEqual(["08:00:00", "20:00:00"]);
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", timeZone: "UTC", durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(input).toStrictEqual(snapshot);
    }
    const original = getMedicationLexerLocalePack("en")!;
    try {
      registerMedicationLexerLocalePack({ ...original, apply(tokens, source) {
        return original.apply(tokens, source).map(token => token.lower === "octoclock"
          ? { ...token, canonical: "08:00:00" } : token);
      } });
      const source = "Take 1 tablet at octoclock";
      const tokens = lexInput(source, { locale: "en" });
      const selected = tokens.findIndex(token => token.original === "octoclock");
      const before = structuredClone(tokens);
      const clock = parseClockAt(tokens, selected);
      expect(clock?.value).toBe("08:00:00");
      expect(clock?.tokens).toStrictEqual([tokens[selected]]);
      expect(source.slice(tokens[selected].sourceStart, tokens[selected].sourceEnd)).toBe("octoclock");
      const parsed = parseSig(source, { locale: "en" });
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const snapshot = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.clocks).toStrictEqual(["08:00:00"]);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(input).toStrictEqual(snapshot);
      }
      expect(tokens).toStrictEqual(before);
    } finally { registerMedicationLexerLocalePack(original); }
  });

  it("B14 uses selected canonical phases while preserving complete Activity precedence", () => {
    const source = "end of dressing change";
    const tokens = lexInput(source, { locale: "en" });
    const before = structuredClone(tokens);
    expect(tokens[0]).toMatchObject({ original: "end", canonical: "end", sourceStart: 0, sourceEnd: 3 });
    expect(tokens[1]).toMatchObject({ original: "of", canonical: "of", sourceStart: 4, sourceEnd: 6 });
    expect(activityEventNominalAt({ tokens }, 0)).toMatchObject({
      start: 0, end: tokens.length, hasEventPhase: true
    });
    expect(tokens).toStrictEqual(before);
    const activitySource = "end of physiotherapy";
    const options: ParseOptions = { locale: "en", instructionConceptMap: {
      "end of physiotherapy": {
        role: AdviceArgumentRole.Activity, display: "end of physiotherapy",
        coding: { system: "https://example.test/procedures", code: "physiotherapy-completion" },
        i18n: { en: "end of physiotherapy", th: "สิ้นสุดกายภาพบำบัด" }
      }
    } };
    const activityTokens = lexInput(activitySource, options);
    expect(activityEventNominalAt({ tokens: activityTokens, options }, 0)).toMatchObject({
      start: 0, end: activityTokens.length, hasEventPhase: false,
      activity: { display: "end of physiotherapy",
        coding: { system: "https://example.test/procedures", code: "physiotherapy-completion" } }
    });
    const original = getMedicationLexerLocalePack("en")!;
    try {
      registerMedicationLexerLocalePack({ ...original, apply(input, text) {
        return original.apply(input, text).map(token => token.lower === "finishphase"
          ? { ...token, canonical: "end" } : token.lower === "linkphase"
            ? { ...token, canonical: "of" } : token);
      } });
      const externalSource = "finishphase linkphase dressing change";
      const external = lexInput(externalSource, { locale: "en" });
      const snapshot = structuredClone(external);
      expect(activityEventNominalAt({ tokens: external }, 0)).toMatchObject({
        start: 0, end: external.length, hasEventPhase: true
      });
      expect(external[0]).toMatchObject({ original: "finishphase", canonical: "end", sourceStart: 0, sourceEnd: 11 });
      expect(external[1]).toMatchObject({ original: "linkphase", canonical: "of", sourceStart: 12, sourceEnd: 21 });
      expect(external).toStrictEqual(snapshot);
    } finally { registerMedicationLexerLocalePack(original); }
  });
});


import { evaluateMedicationCondition as q626Evaluate, nextDueDoses as q626Due,
  nextDueDosesDetailed as q626Detailed } from "../src/index";

describe("FULL626347 selected provider and sequence ownership", () => {
  it("B02 requires provider canonical window facts and preserves the ordinary EN TH and explicit canonical contracts", () => {
    const source = "while awake";
    const raw = [
      { original: "while", lower: "while", index: 0, kind: LexKind.Word, sourceStart: 0, sourceEnd: 5, surfaceIndices: [0] },
      { original: "awake", lower: "awake", index: 1, kind: LexKind.Word, sourceStart: 6, sourceEnd: 11, surfaceIndices: [1] }
    ];
    const rawBefore = structuredClone(raw);
    expect(administrationWindowTemplateAt({ tokens: raw }, 0, "instruction")).toBeUndefined();
    expect(administrationWindowTemplateAt({ tokens: [{ ...raw[0], canonical: "while" }, raw[1]] }, 0, "instruction"))
      .toBeUndefined();
    const selected = getMedicationLexerLocalePack("en")!.apply(raw, source), selectedBefore = structuredClone(selected);
    expect(selected.map(token => token.canonical)).toStrictEqual(["while", "awake"]);
    expect(selected.map(token => ({ original: token.original, start: token.sourceStart, end: token.sourceEnd })))
      .toStrictEqual([{ original: "while", start: 0, end: 5 }, { original: "awake", start: 6, end: 11 }]);
    expect(administrationWindowTemplateAt({ tokens: selected }, 0, "instruction"))
      .toMatchObject({ parts: ["while", "awake"], eventWindow: { start: "WAKE", end: "HS" } });
    const external = [
      { ...raw[0], original: "wakewindow", lower: "wakewindow", canonical: "while", sourceEnd: 10 },
      { ...raw[1], canonical: "awake", sourceStart: 11, sourceEnd: 16 }
    ];
    expect(administrationWindowTemplateAt({ tokens: external }, 0, "instruction"))
      .toMatchObject({ parts: ["while", "awake"], eventWindow: { start: "WAKE", end: "HS" } });
    expect(raw).toStrictEqual(rawBefore);
    expect(selected).toStrictEqual(selectedBefore);
    const rows: Array<{ source: string; options: ParseOptions; lexerProvider?: { locale: string; canonical: Record<string, string> } }> = [
      { source: "Take 1 tablet every 4 hours while awake", options: { locale: "en" } },
      { source: "รับประทาน 1 เม็ด ทุก 4 ชั่วโมง ขณะตื่น", options: { locale: "th" } },
      { source: "Take 1 tablet every 4 hours wakewindow awake", options: { locale: "en" },
        lexerProvider: { locale: "en", canonical: { wakewindow: "while" } } }
    ];
    for (const row of rows) {
      const provider = row.lexerProvider;
      const previous = provider ? getMedicationLexerLocalePack(provider.locale) : undefined;
      try {
        if (provider) {
          expect(previous).toBeDefined();
          registerMedicationLexerLocalePack({ ...previous!, apply(tokens, source) {
            const savedTokens = structuredClone(tokens), base = previous!.apply(tokens, source);
            const output = base.map(token => {
              const canonical = provider.canonical[token.lower];
              return canonical === undefined ? token : { ...token, canonical };
            });
            expect(tokens).toStrictEqual(savedTokens);
            return output;
          } });
        }
        const optionsBefore = structuredClone(row.options), parsed = parseSig(row.source, row.options);
        expect(parsed.warnings).toStrictEqual([]);
        const saved = structuredClone(parsed);
        for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
          const before = structuredClone(input), course = importCanonicalCourse(input);
          expect(course.stages).toHaveLength(1);
          expect(course.stages[0].administrations).toHaveLength(1);
          const member = course.stages[0].administrations[0];
          expect(member.schedule?.recurrence).toMatchObject({ period: 4, periodUnit: "h", eventWindow: { start: "WAKE", end: "HS" } });
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
            .toBe("Take 1 tablet orally every 4 hours between after waking and bedtime. While awake.");
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
            .toBe("รับประทานครั้งละ 1 เม็ด ทุก 4 ชั่วโมง ระหว่างหลังตื่นนอนถึงก่อนนอน. ขณะตื่น.");
          const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
            timeZone: "UTC", limit: 4, eventClock: { WAKE: "07:00", HS: "22:00" } };
          const expected = ["07", "11", "15", "19"].map(hour => "2027-01-01T" + hour + ":00:00+00:00");
          expect(q626Due(input, query)).toStrictEqual(expected);
          expect(q626Detailed(input, query).map(dose => dose.time)).toStrictEqual(expected);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
            .toStrictEqual({ totalUnits: 8, unit: "tab", quantityKind: "scheduled" });
          expect(input).toStrictEqual(before);
        }
        expect(parsed).toStrictEqual(saved);
        expect(row.options).toStrictEqual(optionsBefore);
      } finally {
        if (previous) registerMedicationLexerLocalePack(previous);
      }
    }
  });

  it("B04 scopes a dotted colon-clock hold warning only to its selected morning administration", () => {
    for (const source of [
      "รับประทาน 1 เม็ด เวลา 8 น. และ 20 น. ถ้าเวียนหัว ให้งดยาเวลา 08:00 น.",
      "รับประทาน 1 เม็ด เวลา 8 น. และ 20 น. ถ้าเวียนหัว ให้งดยาเวลา 08:00 นาฬิกา"
    ]) {
      const parsed = parseSig(source, { locale: "th" }), original = structuredClone(parsed);
      expect(parsed.warnings).toStrictEqual([]);
      for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(2);
        const members = course.stages[0].administrations;
        const morning = members.find(member => member.schedule?.recurrence?.clocks?.includes("08:00:00"))!;
        const evening = members.find(member => member.schedule?.recurrence?.clocks?.includes("20:00:00"))!;
        expect(morning.schedule?.recurrence?.clocks).toStrictEqual(["08:00:00"]);
        expect(evening.schedule?.recurrence?.clocks).toStrictEqual(["20:00:00"]);
        expect(morning.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "เวียนหัว", expected: true } });
        expect(evening.predicate).toBeUndefined();
        expect(evening.syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "withhold-administration") ?? [])
          .toStrictEqual([]);
        const graph = morning.syntax?.instructionGraph;
        expect(graph?.actions).toHaveLength(1);
        expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.If, targetBindingComplete: true }));
        const time = graph?.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Time);
        expect(time).toMatchObject({ normalized: "08:00:00", relation: AdviceRelation.On });
        for (const dizzy of [false, true]) {
          const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
            evaluateCondition: (condition: Parameters<typeof q626Evaluate>[0]) => q626Evaluate(condition, { "เวียนหัว": dizzy }) };
          const expected = dizzy
            ? ["01", "02", "03", "04"].map(day => "2027-01-" + day + "T20:00:00+00:00")
            : ["01", "02"].flatMap(day => ["08", "20"].map(hour => "2027-01-" + day + "T" + hour + ":00:00+00:00"));
          expect(q626Due(input, query)).toStrictEqual(expected);
          const detailed = q626Detailed(input, query);
          expect(detailed.map(dose => dose.time)).toStrictEqual(expected);
          for (const dose of detailed) expect(dose.administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
            .toStrictEqual({ totalUnits: dizzy ? 2 : 4, unit: "tab", quantityKind: "scheduled" });
        }
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(th.startsWith("รับประทานครั้งละ 1 เม็ด เวลา 20:00")).toBe(true);
        expect(th).toContain("เวลา 08:00 เว้นแต่ เวียนศีรษะ");
        expect(th).toContain("ถ้าเวียนหัว");
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    }
  });

  it("B05 ranks configured sequence aliases by canonical candidate before map order", () => {
    const authored: NonNullable<ParseOptions["instructionActionMap"]>[string] = {
      code: "authored-selection", display: "authored selection", procedural: true, acceptsAmount: true,
      argumentParser: "amount-duration", sequenceAliases: ["กิน"],
      coding: { system: "https://example.test/sequence-actions", code: "authored-selection" }
    };
    const canonical: NonNullable<ParseOptions["instructionActionMap"]>[string] = {
      code: "canonical-selection", display: "canonical selection", procedural: true, acceptsAmount: true,
      argumentParser: "amount-duration", sequenceAliases: ["take"],
      coding: { system: "https://example.test/sequence-actions", code: "canonical-selection" }
    };
    const candidates = ["take", "กิน"];
    for (const map of [{ authored, canonical }, { canonical, authored }]) {
      const before = structuredClone(map), candidateBefore = structuredClone(candidates);
      const selected = resolveMedicationInstructionActionCandidates(candidates, map, true)!;
      expect(selected.surface).toBe("take");
      expect(selected.definition.code).toBe("canonical-selection");
      expect(selected.definition.argumentParser).toBe("amount-duration");
      expect(selected.definition.coding).toStrictEqual({ system: "https://example.test/sequence-actions", code: "canonical-selection" });
      expect(map).toStrictEqual(before);
      expect(candidates).toStrictEqual(candidateBefore);
    }
    const fallback = resolveMedicationInstructionActionCandidates(candidates, { authored }, true)!;
    expect(fallback.surface).toBe("กิน");
    expect(fallback.definition.code).toBe("authored-selection");
    const later = { ...canonical, code: "later-canonical" };
    expect(resolveMedicationInstructionActionCandidates(candidates, { canonical, later }, true)?.definition.code)
      .toBe("canonical-selection");
  });
});


import * as release626347 from "../src/index";

describe("FULL6263473258 Release selected labels and effective timing", () => {
  const release626347Fixtures: any[] = [
  {
    "id": "O01-thai-site-stock",
    "finding": "O01",
    "r5": [
      {
        "method": {
          "text": "Apply"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "g"
            }
          }
        ],
        "site": {
          "text": "hand only",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "th"
                  },
                  {
                    "url": "content",
                    "valueString": "มือ"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Apply"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "g"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "hand only",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "มือ"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "site-modifier",
      "authoredSite": "hand only",
      "nominalHead": "มือ",
      "modifiers": [
        "only"
      ],
      "mode": "stock",
      "dose": {
        "value": 1,
        "unit": "g"
      }
    },
    "provider": {
      "kind": "body-site-nominal-modifiers",
      "locale": "th",
      "mode": "stock",
      "result": "ตำแหน่งมือเฉพาะที่คลินิกเลือก"
    }
  },
  {
    "id": "O01-thai-site-sentinel",
    "finding": "O01",
    "r5": [
      {
        "method": {
          "text": "Apply"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "g"
            }
          }
        ],
        "site": {
          "text": "hand only",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "th"
                  },
                  {
                    "url": "content",
                    "valueString": "มือ"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Apply"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "g"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "hand only",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "มือ"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "site-modifier",
      "authoredSite": "hand only",
      "nominalHead": "มือ",
      "modifiers": [
        "only"
      ],
      "mode": "sentinel",
      "dose": {
        "value": 1,
        "unit": "g"
      }
    },
    "provider": {
      "kind": "body-site-nominal-modifiers",
      "locale": "th",
      "mode": "sentinel",
      "result": "ตำแหน่งมือเฉพาะที่คลินิกเลือก"
    }
  },
  {
    "id": "O01-thai-site-missing",
    "finding": "O01",
    "r5": [
      {
        "method": {
          "text": "Apply"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "g"
            }
          }
        ],
        "site": {
          "text": "hand only",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "th"
                  },
                  {
                    "url": "content",
                    "valueString": "มือ"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Apply"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "g"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "hand only",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "มือ"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "site-modifier",
      "authoredSite": "hand only",
      "nominalHead": "มือ",
      "modifiers": [
        "only"
      ],
      "mode": "missing",
      "dose": {
        "value": 1,
        "unit": "g"
      }
    },
    "provider": {
      "kind": "body-site-nominal-modifiers",
      "locale": "th",
      "mode": "missing",
      "result": "ตำแหน่งมือเฉพาะที่คลินิกเลือก"
    }
  },
  {
    "id": "O01-thai-site-empty",
    "finding": "O01",
    "r5": [
      {
        "method": {
          "text": "Apply"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "g"
            }
          }
        ],
        "site": {
          "text": "hand only",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "th"
                  },
                  {
                    "url": "content",
                    "valueString": "มือ"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Apply"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "g"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "hand only",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "มือ"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "site-modifier",
      "authoredSite": "hand only",
      "nominalHead": "มือ",
      "modifiers": [
        "only"
      ],
      "mode": "empty",
      "dose": {
        "value": 1,
        "unit": "g"
      }
    },
    "provider": {
      "kind": "body-site-nominal-modifiers",
      "locale": "th",
      "mode": "empty",
      "result": "ตำแหน่งมือเฉพาะที่คลินิกเลือก"
    }
  },
  {
    "id": "O02-bedtime",
    "finding": "O02",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "HS"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "additionalInstruction": [
          {
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "21029003",
                "display": "At bedtime"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "HS"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "additionalInstruction": [
                {
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "21029003",
                      "display": "At bedtime"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "single-position",
      "position": "HS",
      "instructionCode": "21029003",
      "singleClinicalPosition": true,
      "clock": null,
      "timingCode": null,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en",
      "th"
    ]
  },
  {
    "id": "O02-bedtime-clock",
    "finding": "O02",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "HS"
            ],
            "timeOfDay": [
              "22:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "additionalInstruction": [
          {
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "21029003",
                "display": "At bedtime"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "HS"
                  ],
                  "timeOfDay": [
                    "22:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "additionalInstruction": [
                {
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "21029003",
                      "display": "At bedtime"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "single-position",
      "position": "HS",
      "instructionCode": "21029003",
      "singleClinicalPosition": true,
      "clock": "22:00:00",
      "timingCode": null,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en",
      "th"
    ]
  },
  {
    "id": "B16-morning",
    "finding": "B16",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "MORN"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "additionalInstruction": [
          {
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "73775008",
                "display": "Morning"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "MORN"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "additionalInstruction": [
                {
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "73775008",
                      "display": "Morning"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "single-position",
      "position": "MORN",
      "instructionCode": "73775008",
      "singleClinicalPosition": true,
      "clock": null,
      "timingCode": null,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en",
      "th"
    ]
  },
  {
    "id": "B18-morning-AM",
    "finding": "B18",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "MORN"
            ]
          },
          "code": {
            "coding": [
              {
                "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
                "code": "AM"
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "additionalInstruction": [
          {
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "73775008",
                "display": "Morning"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "MORN"
                  ]
                },
                "code": {
                  "coding": [
                    {
                      "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
                      "code": "AM"
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "additionalInstruction": [
                {
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "73775008",
                      "display": "Morning"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "single-position",
      "position": "MORN",
      "instructionCode": "73775008",
      "singleClinicalPosition": true,
      "clock": null,
      "timingCode": "AM",
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en",
      "th"
    ]
  },
  {
    "id": "B18-code-only-AM",
    "finding": "B18",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          },
          "code": {
            "coding": [
              {
                "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
                "code": "AM"
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "additionalInstruction": [
          {
            "coding": [
              {
                "system": "http://snomed.info/sct",
                "code": "73775008",
                "display": "Morning"
              }
            ]
          }
        ]
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                },
                "code": {
                  "coding": [
                    {
                      "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
                      "code": "AM"
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "additionalInstruction": [
                {
                  "coding": [
                    {
                      "system": "http://snomed.info/sct",
                      "code": "73775008",
                      "display": "Morning"
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "single-position",
      "position": "MORN",
      "instructionCode": "73775008",
      "singleClinicalPosition": true,
      "clock": null,
      "timingCode": "AM",
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en",
      "th"
    ]
  },
  {
    "id": "B08-label-without-text",
    "finding": "B08",
    "source": "Instill 1 drop into the left eye daily",
    "parseOptions": {
      "siteCodeSelections": {
        "canonical": "left eye",
        "resolution": {
          "coding": {
            "code": "81745001"
          },
          "i18n": {
            "en": "eye"
          }
        }
      }
    },
    "expected": {
      "kind": "selected-site",
      "i18n": {
        "en": "left eye"
      },
      "laterality": "left",
      "dose": {
        "value": 1,
        "unit": "drop"
      }
    }
  },
  {
    "id": "B08-label-with-text-control",
    "finding": "B08",
    "source": "Instill 1 drop into the left eye daily",
    "parseOptions": {
      "siteCodeSelections": {
        "canonical": "left eye",
        "resolution": {
          "coding": {
            "code": "81745001"
          },
          "i18n": {
            "en": "eye"
          },
          "text": "eye"
        }
      }
    },
    "expected": {
      "kind": "selected-site",
      "i18n": {
        "en": "left eye"
      },
      "laterality": "left",
      "dose": {
        "value": 1,
        "unit": "drop"
      }
    }
  },
  {
    "id": "B08-complete-label-control",
    "finding": "B08",
    "source": "Instill 1 drop into the left eye daily",
    "parseOptions": {
      "siteCodeSelections": {
        "canonical": "left eye",
        "resolution": {
          "coding": {
            "code": "81745001"
          },
          "i18n": {
            "en": "left eye"
          }
        }
      }
    },
    "expected": {
      "kind": "selected-site",
      "i18n": {
        "en": "left eye"
      },
      "laterality": "left",
      "dose": {
        "value": 1,
        "unit": "drop"
      }
    }
  },
  {
    "id": "B17-regional-long-site",
    "finding": "B17",
    "r5": [
      {
        "method": {
          "text": "Apply"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "g"
            }
          }
        ],
        "site": {
          "text": "left forearm",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "en"
                  },
                  {
                    "url": "content",
                    "valueString": "left forearm"
                  }
                ]
              },
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "en-GB"
                  },
                  {
                    "url": "content",
                    "valueString": "left forearm beside the blue mark"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Apply"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "g"
                  }
                }
              ],
              "site": {
                "concept": {
                  "text": "left forearm",
                  "_text": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en"
                          },
                          {
                            "url": "content",
                            "valueString": "left forearm"
                          }
                        ]
                      },
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "en-GB"
                          },
                          {
                            "url": "content",
                            "valueString": "left forearm beside the blue mark"
                          }
                        ]
                      }
                    ]
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "regional-site",
      "locale": "en-GB",
      "wording": "left forearm beside the blue mark",
      "dose": {
        "value": 1,
        "unit": "g"
      }
    },
    "formatOptions": {
      "locale": "en-GB"
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "en-GB"
    ]
  },
  {
    "id": "B19-translation-only",
    "finding": "B19",
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "doseAndRate": [
                {
                  "doseExpression": {
                    "language": "text/fhirpath",
                    "name": "renal-dose-protocol",
                    "_description": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ดูแนวทางขนาดยาตามการทำงานของไต"
                            }
                          ]
                        }
                      ]
                    }
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "expression",
      "detail": "ดูแนวทางขนาดยาตามการทำงานของไต",
      "unevaluated": true,
      "noFabricatedDose": true
    }
  },
  {
    "id": "B19-scalar-control",
    "finding": "B19",
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "doseAndRate": [
                {
                  "doseExpression": {
                    "language": "text/fhirpath",
                    "name": "renal-dose-protocol",
                    "_description": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ดูแนวทางขนาดยาตามการทำงานของไต"
                            }
                          ]
                        }
                      ]
                    },
                    "description": "See renal dosing protocol"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "expression",
      "detail": "ดูแนวทางขนาดยาตามการทำงานของไต",
      "unevaluated": true,
      "noFabricatedDose": true
    }
  },
  {
    "id": "B19-expression-precedence-control",
    "finding": "B19",
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "doseAndRate": [
                {
                  "doseExpression": {
                    "language": "text/fhirpath",
                    "name": "renal-dose-protocol",
                    "_description": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ดูแนวทางขนาดยาตามการทำงานของไต"
                            }
                          ]
                        }
                      ]
                    },
                    "expression": "Protocol.Dose"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "expression",
      "detail": "Protocol.Dose",
      "unevaluated": true,
      "noFabricatedDose": true
    }
  },
  {
    "id": "B21-translated-first",
    "finding": "B21",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "route": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "26643006",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "th"
                      },
                      {
                        "url": "content",
                        "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                      }
                    ]
                  }
                ]
              }
            },
            {
              "system": "urn:clinic:route",
              "code": "oral",
              "display": "oral"
            }
          ]
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "route": {
                "coding": [
                  {
                    "system": "http://snomed.info/sct",
                    "code": "26643006",
                    "_display": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                            }
                          ]
                        }
                      ]
                    }
                  },
                  {
                    "system": "urn:clinic:route",
                    "code": "oral",
                    "display": "oral"
                  }
                ]
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "selected-route",
      "routeCode": "PO",
      "thai": "ทางปากด้วยกระบอกที่ให้มา",
      "wholeConcept": false,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "th"
    ]
  },
  {
    "id": "B21-translated-second",
    "finding": "B21",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "route": {
          "coding": [
            {
              "system": "urn:clinic:route",
              "code": "oral",
              "display": "oral"
            },
            {
              "system": "http://snomed.info/sct",
              "code": "26643006",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "th"
                      },
                      {
                        "url": "content",
                        "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                      }
                    ]
                  }
                ]
              }
            }
          ]
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "route": {
                "coding": [
                  {
                    "system": "urn:clinic:route",
                    "code": "oral",
                    "display": "oral"
                  },
                  {
                    "system": "http://snomed.info/sct",
                    "code": "26643006",
                    "_display": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                            }
                          ]
                        }
                      ]
                    }
                  }
                ]
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "selected-route",
      "routeCode": "PO",
      "thai": "ทางปากด้วยกระบอกที่ให้มา",
      "wholeConcept": false,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "th"
    ]
  },
  {
    "id": "B21-whole-concept-control",
    "finding": "B21",
    "r5": [
      {
        "method": {
          "text": "Take"
        },
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "route": {
          "coding": [
            {
              "system": "urn:clinic:route",
              "code": "oral",
              "display": "oral"
            },
            {
              "system": "http://snomed.info/sct",
              "code": "26643006",
              "_display": {
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "th"
                      },
                      {
                        "url": "content",
                        "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                      }
                    ]
                  }
                ]
              }
            }
          ],
          "text": "Clinic-selected oral instruction",
          "_text": {
            "extension": [
              {
                "url": "http://hl7.org/fhir/StructureDefinition/translation",
                "extension": [
                  {
                    "url": "lang",
                    "valueCode": "th"
                  },
                  {
                    "url": "content",
                    "valueString": "คำแนะนำการให้ยาทางปากของคลินิก"
                  }
                ]
              }
            ]
          }
        }
      }
    ],
    "r6": {
      "step": [
        {
          "component": [
            {
              "method": {
                "text": "Take"
              },
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "route": {
                "coding": [
                  {
                    "system": "urn:clinic:route",
                    "code": "oral",
                    "display": "oral"
                  },
                  {
                    "system": "http://snomed.info/sct",
                    "code": "26643006",
                    "_display": {
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "th"
                            },
                            {
                              "url": "content",
                              "valueString": "ทางปากด้วยกระบอกที่ให้มา"
                            }
                          ]
                        }
                      ]
                    }
                  }
                ],
                "text": "Clinic-selected oral instruction",
                "_text": {
                  "extension": [
                    {
                      "url": "http://hl7.org/fhir/StructureDefinition/translation",
                      "extension": [
                        {
                          "url": "lang",
                          "valueCode": "th"
                        },
                        {
                          "url": "content",
                          "valueString": "คำแนะนำการให้ยาทางปากของคลินิก"
                        }
                      ]
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "selected-route",
      "routeCode": "PO",
      "thai": "คำแนะนำการให้ยาทางปากของคลินิก",
      "wholeConcept": true,
      "dose": {
        "value": 1,
        "unit": "tab"
      }
    },
    "callbackDefaults": true,
    "callbackLocales": [
      "th"
    ]
  }
];

  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = {"orderedAt": "2027-01-01T00:00:00Z", "from": "2027-01-01T00:00:00Z", "timeZone": "UTC", "limit": 6, "eventClock": {"CM": "08:00", "CV": "18:00", "HS": "22:00", "MORN": "08:00"}, "frequencyDefaults": {"byFrequency": {"freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"]}}};
  for (const fixture of release626347Fixtures) it(fixture.id, () => {
    const fixtureBefore = structuredClone(fixture);
    const stock = fixture.provider ? release626347.getInstructionActionLocaleAdapter("th") : undefined;
    let selected: ReturnType<typeof release626347.getInstructionActionLocaleAdapter> | undefined;
    const modifierCalls: Array<{ args: unknown[]; after: unknown[]; arity: number; result: string }> = [];
    if (stock) {
      release626347.registerInstructionActionLocaleAdapter({ ...stock,
        bodySiteNominalModifiers: fixture.provider.mode === "missing" ? undefined : function(head: string, modifiers: readonly string[]) {
          const args = structuredClone(Array.from(arguments));
          const result = fixture.provider.mode === "sentinel" ? fixture.provider.result
            : fixture.provider.mode === "empty" ? ""
            : stock.bodySiteNominalModifiers!.call(this, head, modifiers);
          modifierCalls.push({ args, after: structuredClone(Array.from(arguments)),
            arity: arguments.length, result });
          return result;
        }
      });
      selected = release626347.getInstructionActionLocaleAdapter("th");
    }
    try {
      const parseOptions = structuredClone(fixture.parseOptions ?? {}), parseOptionsBefore = structuredClone(parseOptions);
      const parsed = fixture.source === undefined ? undefined : release626347.parseSig(fixture.source, parseOptions);
      const parsedBefore = parsed && structuredClone(parsed);
      const inputs: any[] = parsed
        ? [parsed.meta.canonical.course, fresh(release626347.toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]
        : fixture.r5
          ? [release626347.importCanonicalCourse(fresh(fixture.r5)), fresh(fixture.r5), fresh(fixture.r6)]
          : [release626347.importCanonicalCourse(fresh(fixture.r6)), fresh(release626347.toFhirR5Dosages(fresh(fixture.r6))), fresh(fixture.r6)];
      for (const input of inputs) {
        const before = structuredClone(input), course = release626347.importCanonicalCourse(input), courseBefore = structuredClone(course);
        const member = course.stages[0].administrations[0], expected = fixture.expected;
        const text = (locale: string, style: "short" | "long") =>
          release626347.formatSig(input, style, { locale, realizationMode: "normalized" });
        if (expected.dose) expect(member.amounts?.[0].quantity).toMatchObject(expected.dose);
        if (expected.kind === "site-modifier") {
          for (const style of ["short", "long"] as const) {
            expect(text("en", style)).toContain("hand only");
            const th = text("th", style);
            expect(th).toMatch(/(?<![\d.])1\s*g/u);
            if (expected.mode === "missing") {
              // No optional method: the complete authored nominal remains.
              expect(th).toContain("hand only");
              expect(th).not.toContain("มือเท่านั้น");
            } else if (expected.mode === "empty") {
              // A missing modifier fragment cannot veto the complete authored site.
              expect(th).toContain("hand only");
              expect(th).not.toContain("มือเท่านั้น");
            } else {
              const wording = expected.mode === "sentinel" ? fixture.provider.result : "มือเท่านั้น";
              expect(th.split(wording)).toHaveLength(2);
              if (expected.mode === "sentinel") expect(th).not.toContain("มือเท่านั้น");
            }
          }
        } else if (expected.kind === "single-position") {
          const projection = release626347.projectCanonicalCourse(course);
          for (const timing of [projection.fhir[0].timing, projection.fhirNext.step![0].component[0].timing]) {
            if (expected.timingCode) {
              expect(timing?.code?.coding).toContainEqual(expect.objectContaining({
                system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: expected.timingCode
              }));
            }
            if (fixture.r5?.[0].timing?.repeat?.when?.length)
              expect(timing?.repeat?.when).toStrictEqual(fixture.r5[0].timing.repeat.when);
            if (expected.clock) {
              if (fixture.r5?.[0].timing?.repeat?.when?.length) {
                expect(timing?.repeat?.timeOfDay).toBeUndefined();
                expect(timing?.repeat?.extension?.filter(item =>
                  item.url === "urn:ezmedicationinput:StructureDefinition:medication-timing-additional-clock"
                ).map(item => item.valueTime)).toStrictEqual([expected.clock]);
              } else expect(timing?.repeat?.timeOfDay).toStrictEqual([expected.clock]);
            }
          }
          const en = text("en", "long"), th = text("th", "long");
          expect(en.match(expected.position === "HS" ? /at bedtime/g : /in the morning/g)).toHaveLength(1);
          expect(th.match(expected.position === "HS" ? /ก่อนนอน/g : /ตอนเช้า/g)).toHaveLength(1);
          expect(en).toContain("1 tablet");
          expect(th).toContain("1 เม็ด");
          expect(en).toContain("once daily");
          expect(th).toContain("วันละครั้ง");
          if (expected.clock) {
            expect(en.match(/10:00 pm/g)).toHaveLength(1);
            expect(th.match(/22:00/g)).toHaveLength(1);
          }
          expect(text("en", "short")).toContain(expected.position);
          expect(text("th", "short")).toContain(expected.position === "HS" ? "ก่อนนอน" : "ตอนเช้า");
        } else if (expected.kind === "selected-site") {
          expect(member.syntax?.site?.i18n).toMatchObject(expected.i18n);
          expect(member.syntax?.site?.text).toBe("left eye");
          expect(member.syntax?.site?.coding?.code).toBe("81745001");
          for (const style of ["short", "long"] as const) {
            expect(text("en", style)).toContain("left eye");
            expect(text("en", style)).not.toContain("left left");
            expect(text("th", style)).toContain("ตาซ้าย");
          }
        } else if (expected.kind === "regional-site") {
          for (const style of ["short", "long"] as const) {
            const options = { realizationMode: "normalized" as const, ...structuredClone(fixture.formatOptions) };
            const optionsBefore = structuredClone(options);
            expect(release626347.formatSig(input, style, options).split(expected.wording)).toHaveLength(2);
            expect(options).toStrictEqual(optionsBefore);
          }
          let calls = 0;
          const returned = release626347.formatSig(input, "long", {
            locale: expected.locale, realizationMode: "normalized", i18n: {
              formatLong: context => {
                calls++;
                const clauseBefore = structuredClone(context.clause);
                expect(context.defaultText).toContain(expected.wording);
                expect(context.formatDefault("long")).toBe(context.defaultText);
                expect(context.clause).toStrictEqual(clauseBefore);
                return "Clinic-selected complete regional instruction.";
              }
            }
          });
          expect(calls).toBe(1);
          expect(returned).toBe("Clinic-selected complete regional instruction.");
        } else if (expected.kind === "expression") {
          for (const style of ["short", "long"] as const) {
            const th = text("th", style);
            expect(th).toContain("unevaluated dose expression: " + expected.detail);
          }
          expect(member.amounts?.[0].quantity).toBeUndefined();
          expect(member.amounts?.[0].expression).toStrictEqual(fixture.r6.step[0].component[0].doseAndRate[0].doseExpression);
          expect(release626347.nextDueDoses(input, structuredClone(query))).toStrictEqual([]);
          let error: any;
          try {
            release626347.calculateTotalUnits({ ...structuredClone(query), dosage: input, durationValue: 4, durationUnit: "d" });
          } catch (caught) { error = caught; }
          expect(error).toMatchObject({ code: "dose-expression-needs-evaluation",
            message: "The prescription contains a calculated dose/rate expression. Provide the evaluated patient-specific dose before calculating medication supply." });
        } else if (expected.kind === "selected-route") {
          expect(member.route).toMatchObject(fixture.r5[0].route);
          for (const style of ["short", "long"] as const) {
            const th = text("th", style);
            expect(th.split(expected.thai)).toHaveLength(2);
            expect(th).toContain("1 เม็ด");
            if (expected.wholeConcept) expect(th).not.toContain("ทางปากด้วยกระบอกที่ให้มา");
          }
          expect(release626347.hasUntranslatedText(input, "th")).toBe(false);
          // The chosen whole route also owns every default exposed to a custom formatter.
          for (const style of ["short", "long"] as const) {
            let calls = 0;
            const callback = (context: any) => {
              calls++;
              const clause = context.clause, clauseBefore = structuredClone(clause);
              const defaultText = context.defaultText, formatDefault = context.formatDefault;
              for (const value of [defaultText, context.formatDefault("short"), context.formatDefault("long")]) {
                expect(value.split(expected.thai)).toHaveLength(2);
                expect(value).toContain("1 เม็ด");
                if (expected.wholeConcept) expect(value).not.toContain("ทางปากด้วยกระบอกที่ให้มา");
              }
              expect(context.formatDefault(style)).toBe(defaultText);
              expect(context.clause).toBe(clause);
              expect(context.clause).toStrictEqual(clauseBefore);
              expect(context.defaultText).toBe(defaultText);
              expect(context.formatDefault).toBe(formatDefault);
              return "Clinic-selected complete route instruction.";
            };
            const options = { locale: "th", realizationMode: "normalized" as const,
              i18n: style === "short" ? { formatShort: callback } : { formatLong: callback } };
            const optionsBefore = { ...options, i18n: { ...options.i18n } };
            expect(release626347.formatSig(input, style, options)).toBe("Clinic-selected complete route instruction.");
            expect(calls).toBe(1);
            expect(options).toStrictEqual(optionsBefore);
          }
        }
        if (expected.kind !== "expression") {
          const amOnly = fixture.id === "B18-code-only-AM";
          const execution = structuredClone(query);
          if (amOnly) {
            execution.eventClock.MORN = "07:00";
            execution.frequencyDefaults.byFrequency["freq:1/d"] = ["09:00"];
          }
          const time = expected.position === "HS" ? "22:00:00" : amOnly ? "07:00:00" : "08:00:00";
          const due = ["01", "02", "03", "04", "05", "06"].map(day => "2027-01-" + day + "T" + time + "+00:00");
          expect(release626347.nextDueDoses(input, structuredClone(execution))).toStrictEqual(due);
          if (expected.position === "HS") {
            const earlier = { ...structuredClone(query), eventClock: { ...query.eventClock, HS: "21:00" } };
            const explicit = fixture.id === "O02-bedtime-clock";
            const expectedTimes = explicit ? due : due.map(value => value.replace("T22:", "T21:"));
            expect(release626347.nextDueDoses(input, earlier)).toStrictEqual(expectedTimes);
            expect(release626347.calculateTotalUnits({ ...earlier, dosage: input, durationValue: 4, durationUnit: "d" }))
              .toMatchObject({ totalUnits: 4, unit: expected.dose.unit, quantityKind: "scheduled" });
            const detailed = release626347.nextDueDosesDetailed(input, structuredClone(query));
            expect(detailed.map(dose => dose.time)).toStrictEqual(due);
            const origins = fixture.id === "O02-bedtime-clock"
              ? [{ kind: "anchor", code: "HS" }, { kind: "clock", clock: "22:00:00" }]
              : [{ kind: "anchor", code: "HS" }];
            for (const dose of detailed) {
              expect(dose.origins).toHaveLength(origins.length);
              expect(dose.origins).toEqual(expect.arrayContaining(origins));
            }
          }
          expect(release626347.calculateTotalUnits({ ...execution, dosage: input, durationValue: 4, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 4, unit: expected.dose.unit, quantityKind: "scheduled" });
        }
        expect(input).toStrictEqual(before);
        expect(course).toStrictEqual(courseBefore);
      }
      if (stock) {
        if (fixture.provider.mode === "missing") expect(modifierCalls).toHaveLength(0);
        else {
          expect(modifierCalls.some(call => JSON.stringify(call.args) === JSON.stringify(["มือ", ["only"]]))).toBe(true);
          for (const call of modifierCalls) {
            expect(call.arity).toBe(2);
            expect(call.after).toStrictEqual(call.args);
            expect(typeof call.result).toBe("string");
          }
        }
      }
      if (parsed) expect(parsed).toStrictEqual(parsedBefore);
      expect(parseOptions).toStrictEqual(parseOptionsBefore);
    } finally {
      if (stock) {
        release626347.registerInstructionActionLocaleAdapter(stock);
        expect(release626347.getInstructionActionLocaleAdapter("th")).toStrictEqual(stock);
      }
    }
    expect(fixture).toStrictEqual(fixtureBefore);
  });

});


describe("FULL626717 whole selected site wording", () => {
  const fixtures: any[] = [
    {"id":"B03-punctuated-selected-site","finding":"B03","kind":"inline-condition","expectedClinical":"Instill one drop into the left eye daily. Preserve exact selected punctuation/case; add the proven left side once only when absent.","source":"Instill 1 drop into the left eye daily","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left eye","resolution":{"coding":{"system":"http://snomed.info/sct","code":"81745001"},"i18n":{"en":"Eye (ocular site)"}}}},"expected":{"siteCoding":"81745001","amount":{"value":1,"unit":"drop"},"englishWholeSite":"left Eye (ocular site)","selectedLabel":"Eye (ocular site)"}},
    {"id":"B03-complete-lateral-label-control","finding":"B03","kind":"inline-condition","expectedClinical":"Instill one drop into the left eye daily. Preserve exact selected punctuation/case; add the proven left side once only when absent.","source":"Instill 1 drop into the left eye daily","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left eye","resolution":{"coding":{"system":"http://snomed.info/sct","code":"81745001"},"i18n":{"en":"left Eye (ocular site)"}}}},"expected":{"siteCoding":"81745001","amount":{"value":1,"unit":"drop"},"englishWholeSite":"left Eye (ocular site)","selectedLabel":"left Eye (ocular site)"}},
    {"id":"B06-selected-partial-site-translation","finding":"B06","kind":"inline-condition","expectedClinical":"Apply to the left knee only. Whole-site FHIR text translations retain Only, Coding identity/display remains distinct, and complete supplied site wording stays whole.","source":"Apply to left knee only","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left knee","resolution":{"text":"left knee","coding":{"system":"http://snomed.info/sct","code":"82169009"},"i18n":{"en":"left knee","th":"เข่าซ้าย"}}}},"expected":{"siteCoding":"82169009","englishWholeSite":"left knee only","thaiWholeSite":"เข่าซ้ายเท่านั้น","selectedI18n":{"en":"left knee","th":"เข่าซ้าย"},"restriction":"only"}},
    {"id":"B06-complete-site-translation-control","finding":"B06","kind":"inline-condition","expectedClinical":"Apply to the left knee only. Whole-site FHIR text translations retain Only, Coding identity/display remains distinct, and complete supplied site wording stays whole.","source":"Apply to left knee only","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left knee","resolution":{"text":"left knee","coding":{"system":"http://snomed.info/sct","code":"82169009"},"i18n":{"en":"left knee only","th":"เข่าซ้ายเท่านั้น"}}}},"expected":{"siteCoding":"82169009","englishWholeSite":"left knee only","thaiWholeSite":"เข่าซ้ายเท่านั้น","selectedI18n":{"en":"left knee only","th":"เข่าซ้ายเท่านั้น"},"restriction":"only"}}
  ];

  it.each(fixtures)("$id", fixture => {
    const original = structuredClone(fixture), options = structuredClone(fixture.options);
    const optionsBefore = structuredClone(options), parsed = parseSig(fixture.source, options);
    const parsedBefore = structuredClone(parsed);
    const forms = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))];
    for (const input of forms) {
      const before = structuredClone(input), course = importCanonicalCourse(input), courseBefore = structuredClone(course);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], site = member.syntax!.site!;
      expect(site.coding?.code).toBe(fixture.expected.siteCoding);
      expect(site.i18n?.en).toBe(fixture.expected.englishWholeSite);
      if (fixture.finding === "B03") expect(member.amounts?.[0].quantity).toMatchObject(fixture.expected.amount);
      else expect(site.i18n?.th).toBe(fixture.expected.thaiWholeSite);
      const projected = projectCanonicalCourse(course);
      const r5Site = projected.fhir[0].site!;
      const r6Site = projected.fhirNext.step[0].component[0].site!.concept!;
      for (const projectedSite of [r5Site, r6Site]) {
        expect(projectedSite.coding).toContainEqual(expect.objectContaining({
          system: "http://snomed.info/sct", code: fixture.expected.siteCoding
        }));
      }
      for (const primitive of [r5Site._text, r6Site._text]) {
        expect(getPrimitiveTranslation(primitive, "en")).toBe(fixture.expected.englishWholeSite);
        if (fixture.finding === "B06") expect(getPrimitiveTranslation(primitive, "th")).toBe(fixture.expected.thaiWholeSite);
      }
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        expect(en.split(fixture.expected.englishWholeSite)).toHaveLength(2);
        if (fixture.finding === "B03") {
          expect(en).toMatch(/(?<![\d.,/])\b1\s+drop\b/iu);
          expect(en).not.toContain("left left");
        } else {
          const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
          expect(th.split(fixture.expected.thaiWholeSite)).toHaveLength(2);
        }
      }
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(parsed).toStrictEqual(parsedBefore);
    expect(options).toStrictEqual(optionsBefore);
    expect(fixture).toStrictEqual(original);
  });
});

describe("FULL6290763737 independent actions and condition fields", () => {
  type Field = release626347.FhirExtension;
  const fresh = <T>(input: unknown): T => JSON.parse(JSON.stringify(input));
  const str = (url: string, valueString: string): Field => ({ url, valueString });
  const code = (url: string, valueCode: string): Field => ({ url, valueCode });
  const group = (url: string, ...extension: Field[]): Field => ({ url, extension });
  const translation = (label: string) => group("translation", code("locale", "en"), str("text", label));
  const call = (...args: Field[]) => group("action", code("force", "instruction"),
    str("predicateLemma", "call"), str("predicateDisplay", "Call"), str("semanticClass", "communication"),
    { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
    str("sourceText", "Call the clinic"),
    group("argument", code("role", "object"), str("text", "the clinic")), ...args);
  const guard = (...fields: Field[]) => group("graphRelation", code("kind", "if"),
    { url: "toActionIndex", valueInteger: 0 }, ...fields);
  const clock = (label: string, normalized: string, text = label) => [
    code("role", "time"), code("relation", "before"), str("text", text), str("normalized", normalized),
    group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")), translation(label)
  ];
  const dose = () => ({ timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });
  function graphViews(fields: Field[], check: (preview: string, graph: release626347.CanonicalInstructionGraph) => void,
      sublingual = false) {
    const extension = [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), ...fields)];
    const row = { ...dose(), extension, ...(sublingual ? { route: { coding: [{
      system: "http://snomed.info/sct", code: "37839007", display: "Sublingual route"
    }] } } : {}) };
    for (const input of [fresh<FhirDosage[]>([row]),
      fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      check(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }), graph);
      expect(input).toStrictEqual(before);
    }
  }

  it("FULL6302684421 I08 keeps a measured reference when its label changes the determiner", () => {
    const source = "15 minutes after the first dose";
    for (const label of ["after your first dose", "15 minutes after your first dose"]) {
      const time = group("argument", code("role", "time"), code("relation", "after"), str("text", source),
        group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")), translation(label));
      graphViews([call(time)], preview => {
        expect(preview).toContain("Call the clinic " + (label.startsWith("15") ? label : source));
        expect(preview.match(/15 minutes/gu)).toHaveLength(1);
      });
    }
  });

  it("FULL6302684421 I09 retains the dialysis restriction beyond a qualified Monday clock", () => {
    const source = "15 minutes before 08:00 on Mondays when you have dialysis";
    for (const label of ["08:00 on Mondays", source]) {
      graphViews([call(group("argument", ...clock(label, "08:00", source)))], preview => {
        expect(preview).toContain("Call the clinic " + source);
        expect(preview.match(/15 minutes/gu)).toHaveLength(1);
        expect(preview.match(/08:00/gu)).toHaveLength(1);
      });
    }
  });

  it("FULL6293349824 I09 keeps dialysis days beside the duration-only translation", () => {
    const source = "15 minutes before 08:00 on dialysis days";
    for (const label of ["15 minutes", "08:00", source]) {
      graphViews([call(group("argument", ...clock(label, "08:00", source)))], preview => {
        expect(preview).toContain("Call the clinic " + source);
        expect(preview.match(/15 minutes/gu)).toHaveLength(1);
        expect(preview.match(/08:00/gu)).toHaveLength(1);
      });
    }
  });

  it("I07 retains a measured lead on a complete frequency adverb", () => {
    for (const [normalized, anchor] of [["08:00", "08:00 daily"], ["CM", "breakfast daily"]]) {
      const complete = "15 minutes before " + anchor;
      for (const label of [anchor, complete]) graphViews([call(group("argument", ...clock(label, normalized)))],
        (preview, graph) => {
          expect(graph.actions[0].args[1]).toMatchObject({ normalized, relation: AdviceRelation.Before,
            quantity: { value: 15, unit: "min" }, i18n: { en: label } });
          expect(preview).toContain("Call the clinic " + complete);
          expect(preview.match(/15 minutes before/gu)).toHaveLength(1);
        });
    }
  });

  it("I08 keeps dialysis days when a translated anchor is only the clock", () => {
    const phrase = "15 minutes before 08:00", full = phrase + " on dialysis days";
    for (const [label, source, expected] of [[phrase, full, full], [full, full, full], [phrase, phrase, phrase]]) {
      graphViews([call(), guard(group("condition", code("role", "condition"), str("text", "dizziness"),
        translation("dizziness " + label)), group("conditionTiming", ...clock("08:00", "08:00", source)))],
      (preview, graph) => {
        expect(graph.relations![0].conditionTiming).toMatchObject({ text: source, i18n: { en: "08:00" } });
        expect(preview).toContain("Call the clinic if dizziness " + expected + ".");
        expect(preview.match(/15 minutes before 08:00/gu)).toHaveLength(1);
        expect(preview.split("on dialysis days")).toHaveLength(source === full ? 2 : 1);
      });
    }
  });

  it("I09 distinguishes a neutral prohibition beside a sublingual dose from an explicit oral warning", () => {
    for (const text of ["", "Do not take", "Do not take by mouth"]) {
      const explicit = text === "Do not take by mouth";
      const frame = group("action", code("force", "warning"), code("polarity", "negate"),
        str("predicateLemma", "take"), str("predicateDisplay", "Take"), str("semanticClass", "administration"),
        { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: text.length },
        str("sourceText", text), ...(explicit ? [group("argument", code("role", "object"), str("text", "by mouth"))] : []));
      graphViews([frame], (preview, graph) => {
        expect(graph.actions[0]).toMatchObject({ sourceText: text, polarity: "negate", predicate: { lemma: "take" } });
        expect(preview).toMatch(/sublingual|under (?:the )?tongue/iu);
        expect(preview).toMatch(/do not take/iu);
        expect(/do not take by mouth/iu.test(preview)).toBe(explicit);
      }, true);
    }
  });

  it("I10 renders the common annotated finding without discarding any Coding", () => {
    const coding = (id: string, codeValue = "404640003", display = "Dizziness"): Field => ({
      id, url: "argumentCoding", valueCoding: { system: "http://snomed.info/sct", code: codeValue, display }
    });
    for (const [entries, agreed] of [
      [[coding("first"), coding("second")], true], [[coding("first")], true],
      [[coding("first"), coding("other", "422587007", "Nausea")], false],
      [[coding("first"), coding("other", "404640003", "Dizziness on standing")], false]
    ] as const) {
      graphViews([call(), guard(group("condition", code("role", "condition"), ...entries))], (preview, graph) => {
        const leaf = graph.relations![0].condition!;
        if ("operator" in leaf) throw new Error("Expected a single finding");
        expect(leaf.codings).toMatchObject(entries.map(entry => entry.valueCoding!));
        expect(leaf.sourceExtensions?.filter(field => field.url === "argumentCoding").map(field => field.id))
          .toEqual(entries.map(entry => entry.id));
        expect(preview).toMatch(/call the clinic/iu);
        expect(preview.match(/\bdizziness\b/giu) ?? []).toHaveLength(agreed ? 1 : 0);
        if (agreed) expect(preview).toMatch(/\bif\b[^.]*dizziness/iu);
      });
    }
  });

  const thaiLabel = (label: string) => group("translation", code("locale", "th"), str("text", label));
  function thaiCallViews(time?: Field, condition?: Field, relation?: Field) {
    const action = group("action", code("force", "instruction"), str("predicateLemma", "call"),
      str("predicateDisplay", "Call"), str("semanticClass", "communication"),
      { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
      str("sourceText", "Call the clinic"),
      group("argument", code("role", "object"), str("text", "the clinic"), thaiLabel("คลินิก")),
      ...(relation ? [relation] : []), ...(time ? [time] : []));
    const row = { ...dose(), extension: [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), action, ...(condition ? [guard(condition)] : []))] };
    return [fresh<FhirDosage[]>([row]), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })];
  }

  it("retains the complete point or event when a supplied time covers only part of the direction", () => {
    for (const [relation, source, complete, short] of [
      ["after", "15 minutes after checking blood pressure", "15 นาทีหลังตรวจความดันโลหิต", "15 นาที"],
      ["before", "15 minutes before 08:00 on dialysis days", "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต", "ก่อน 08:00"]
    ]) for (const label of [short, complete]) {
      const time = group("argument", code("role", "time"), code("relation", relation), str("text", source),
        ...(relation === "before" ? [str("normalized", "08:00")] : []),
        group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")), thaiLabel(label));
      for (const input of thaiCallViews(time)) {
        const before = structuredClone(input);
        const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(text.split(label === complete ? complete : source)).toHaveLength(2);
        expect(text.match(/15/g)).toHaveLength(1);
        expect(hasUntranslatedText(input, "th")).toBe(label === short);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("renders a qualified systolic comparison once before punctuation", () => {
    const text = "SBP < 90 mmHg, measured while standing";
    graphViews([call(), guard(str("text", "If " + text), group("condition", code("role", "condition"), str("text", text),
      group("measurement", str("name", "sbp"), code("operation", "lt"), { url: "value", valueDecimal: 90 },
        str("unit", "mmHg"), str("text", "SBP < 90 mmHg"))))], (preview, graph) => {
      expect(graph.relations?.[0].condition).toMatchObject({ measurement: { operation: "lt", value: 90, unit: "mmHg" } });
      expect(preview).toMatch(/(?:^|[.;]\s*)Call the clinic if SBP\s*<\s*90\s*mmHg,\s*measured while standing\b/iu);
      expect(preview).toContain("measured while standing");
      expect(preview.match(/90\s*mmHg/g)).toHaveLength(1);
    });
  });

  it("translates a stock condition display without erasing a more specific name", () => {
    for (const name of ["Itching of skin", "Itching of skin around the dressing"]) {
      const order = importCanonicalCourse(fresh<FhirDosage[]>([dose()]));
      order.stages[0].administrations[0].predicate = { kind: "state", name, expected: true,
        finding: { system: "http://snomed.info/sct", code: "418363000", display: "Itching of skin" } };
      const before = structuredClone(order);
      const text = formatSig(order, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain(name === "Itching of skin" ? "คัน" : name);
      expect(order).toStrictEqual(before);
    }
  });

  for (const [id, normalized, anchor, supplied] of [
    ["I11", "08:00", "08:00", thaiLabel("08:00")],
    ["I12", "CM", "breakfast", translation("breakfast")]
  ] as const) {
    it("FULL6294756902 " + id + " retains the dialysis restriction on a measured call before " + anchor, () => {
      const source = "15 minutes before " + anchor + " on dialysis days";
      const before = code("relation", "before");
      for (const inherited of [true, false]) {
        const time = group("argument", code("role", "time"), ...(inherited ? [] : [before]),
          str("text", source), str("normalized", normalized), group("quantity",
            { url: "value", valueDecimal: 15 }, str("unit", "min")), supplied);
        for (const input of thaiCallViews(time, undefined, inherited ? before : undefined)) {
          const original = structuredClone(input);
          const action = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
          expect(action.predicate.lemma).toBe("call");
          const arg = action.args[1];
          expect(arg).toMatchObject({ role: "time", text: source, normalized, quantity: { value: 15, unit: "min" } });
          expect(arg.relation ?? action.relation).toBe(AdviceRelation.Before);
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(th.split(source)).toHaveLength(2);
          expect(th.match(/15/gu)).toHaveLength(1);
          expect(hasUntranslatedText(input, "th")).toBe(true);
          expect(input).toStrictEqual(original);
        }
      }
    });
  }

  it("INC6291747763 I02 audits the dialysis-day restriction retained beside a bare Thai clock", () => {
    const source = "15 minutes before 08:00 on dialysis days";
    const complete = "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต";
    for (const label of [complete, "08:00"]) {
      const time = group("argument", code("role", "time"), code("relation", "before"), str("text", source),
        str("normalized", "08:00"), group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")),
        thaiLabel(label));
      for (const input of thaiCallViews(time)) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject({
          role: "time", relation: AdviceRelation.Before, normalized: "08:00", text: source,
          quantity: { value: 15, unit: "min" }, i18n: { th: label }
        });
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview.split(label === complete ? complete : source)).toHaveLength(2);
        expect(preview.split("08:00")).toHaveLength(2);
        if (label === complete) expect(preview).not.toContain("on dialysis days");
        expect(hasUntranslatedText(input, "th")).toBe(label !== complete);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("INC6291747763 I03 audits the shared standing qualifier and keeps both annotated Codings", () => {
    const display = "Dizziness on standing", translated = "เวียนศีรษะเมื่อยืนขึ้น";
    const entries: Field[] = ["first", "second"].map(id => ({ id, url: "argumentCoding",
      valueCoding: { system: "http://snomed.info/sct", code: "404640003", display } }));
    for (const supplied of [true, false]) {
      const condition = group("condition", code("role", "condition"), ...entries,
        ...(supplied ? [thaiLabel(translated)] : []));
      for (const input of thaiCallViews(undefined, condition)) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const leaf = member.syntax!.instructionGraph!.relations![0].condition!;
        if ("operator" in leaf) throw new Error("Expected a single finding");
        expect(leaf.codings).toMatchObject(entries.map(field => field.valueCoding!));
        expect(leaf.sourceExtensions?.filter(field => field.url === "argumentCoding").map(field => field.id))
          .toEqual(["first", "second"]);
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview.split(supplied ? translated : display)).toHaveLength(2);
        if (supplied) expect(preview).not.toContain(display);
        expect(hasUntranslatedText(input, "th")).toBe(!supplied);
        expect(input).toStrictEqual(before);
      }
    }
  });

  function procedure(source: string, check: (action: AdviceFrame) => void) {
    const parsed = parseSig(source);
    const inputs = [parsed.meta.canonical.course!, fresh<FhirDosage[]>(release626347.toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh<FhirR6DosageInstruction>(parsed.fhirNext)];
    for (const input of inputs) {
      const saved = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const action = member.syntax!.instructionGraph!.actions.find(frame => frame.predicate.lemma === "reinsert")!;
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
      expect(member.schedule?.recurrence?.clocks ?? []).toHaveLength(0);
      check(action);
      expect(input).toStrictEqual(saved);
    }
  }

  it("B03 keeps both governed clocks with the procedure and the original connector", () => {
    for (const label of ["08:00 and 20:00", "08:00 or 20:00", "20:00"]) {
      const source = "Reinsert the ring at " + label;
      procedure(source, action => {
        const times = action.args.filter(arg => arg.role === AdviceArgumentRole.Time);
        expect(times).toHaveLength(1);
        expect(times[0]).toMatchObject({ text: label, relation: AdviceRelation.On });
        if (label === "20:00") expect(times[0].normalized).toBe("20:00:00");
        else {
          expect(source.slice(times[0].span!.start, times[0].span!.end)).toBe(label);
          expect(times[0].normalized ?? "").not.toMatch(/^(?:08|20):00(?::00)?$/u);
        }
      });
    }
  });

  it("B04 retains a terminal For duration separately from the ring and a measured time as one unit", () => {
    const source = "Reinsert the ring for 3 weeks";
    procedure(source, action => {
      const duration = action.args.filter(arg => arg.role === AdviceArgumentRole.Duration);
      expect(duration).toHaveLength(1);
      expect(duration[0]).toMatchObject({ relation: AdviceRelation.For, quantity: { value: 3, unit: "wk" } });
      expect(source.slice(duration[0].span!.start, duration[0].span!.end)).toBe("for 3 weeks");
      expect(action.args.some(arg => arg.role === AdviceArgumentRole.Time)).toBe(false);
    });
    procedure("Reinsert the ring 15 minutes before bedtime", action => {
      expect(action.args.some(arg => arg.role === AdviceArgumentRole.Duration)).toBe(false);
      expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject([
        { relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" } }
      ]);
    });
  });

  const independent = (fields: Field[]): FhirR6DosageInstruction => fresh({ step: [{ component: [{
    ...dose(), condition: [{ text: "Monitoring", extension: [
      group("urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic", group("predicate", ...fields))
    ] }]
  }] }] });
  function compare(left: FhirR6DosageInstruction, right: FhirR6DosageInstruction,
    expected: "equivalent" | "different" | "indeterminate") {
    const before = structuredClone([left, right]);
    for (const input of [left, right])
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeDefined();
    for (const [a, b] of [[left, right], [right, left]]) {
      const comparison = release626347.compareDosages(a, b);
      expect(comparison.differences.some(difference => difference.reason === "input")).toBe(false);
      expect(comparison.status).toBe(expected);
      expect(release626347.areDosagesEquivalent(a, b)).toBe(expected === "equivalent");
    }
    expect([left, right]).toStrictEqual(before);
  }

  it("compares the sided finding even when the condition uses repeated Coding fields", () => {
    const eye = (id: string, url = "argumentCoding", second?: string) => {
      const finding = (value: string): Field => ({ url, valueCoding: { system: "urn:clinic:eye-pain", code: value } });
      return independent([code("kind", "state"), str("name", "eye pain"), str("text", "eye pain"),
        { url: "expected", valueBoolean: true }, group("wording", code("role", "condition"), str("text", "eye pain"),
          finding(id), ...(second ? [finding(second)] : []))]);
    };
    const left = eye("left"), right = eye("right"), saved = structuredClone([left, right]);
    for (const [a, b, side] of [[left, right, "left"], [right, left, "right"]] as const) {
      const member = importCanonicalCourse(a).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({
        kind: "state", name: "eye pain", expected: true,
        wording: { codings: [{ system: "urn:clinic:eye-pain", code: side }] }
      });
      // These are wording Codings without an independently asserted finding.
      const clinical = release626347.compareDosages(a, b);
      expect(clinical.differences.some(difference => difference.reason === "input")).toBe(false);
      expect(clinical.status).toBe("indeterminate");
      expect(release626347.combineMultilingualDosages({ en: a, th: b }).ok).toBe(false);
      expect(release626347.areDosagesEquivalent(a, b)).toBe(false);
      expect(release626347.compareDosages(a, b, { policy: { unknownContent: "exact" } }).status)
        .toBe("different");
    }
    expect([left, right]).toStrictEqual(saved);
    for (const [a, b, equal] of [
      [eye("left"), eye("left", "coding"), true],
      [eye("left"), eye("left", "argumentCoding", "right"), false]
    ] as const) {
      const before = structuredClone([a, b]);
      expect(release626347.combineMultilingualDosages({ en: a, th: b }).ok).toBe(equal);
      expect(release626347.combineMultilingualDosages({ en: b, th: a }).ok).toBe(equal);
      expect(release626347.areDosagesEquivalent(a, b)).toBe(equal);
      expect(release626347.areDosagesEquivalent(b, a)).toBe(equal);
      expect([a, b]).toStrictEqual(before);
    }
  });

  function guardWithCodes(name: string, entries: release626347.FhirCoding[], finding?: release626347.FhirCoding) {
    return independent([code("kind", "state"), str("name", name), str("text", name),
      { url: "expected", valueBoolean: true }, ...(finding ? [{ url: "finding", valueCoding: finding }] : []),
      group("wording", code("role", "condition"), str("text", name),
        ...entries.map(valueCoding => ({ url: "argumentCoding", valueCoding })))]);
  }

  it("FULL6296828592 I01 rejects incompatible sided findings across selection and wording", () => {
    const left = { system: "urn:clinic:eye-pain", code: "left" };
    const explicit = guardWithCodes("eye pain", [], left);
    const matching = guardWithCodes("eye pain", [left]);
    const opposite = guardWithCodes("eye pain", [{ ...left, code: "right" }]);
    expect(importCanonicalCourse(explicit).stages[0].administrations[0].predicate).toMatchObject({ finding: left });
    expect(importCanonicalCourse(opposite).stages[0].administrations[0].predicate).toMatchObject({
      wording: { codings: [{ ...left, code: "right" }] }
    });
    for (const other of [matching, opposite]) {
      for (const [en, th] of [[explicit, other], [other, explicit]]) {
        const before = structuredClone({ en, th });
        expect(release626347.combineMultilingualDosages({ en, th }).ok).toBe(other === matching);
        expect({ en, th }).toStrictEqual(before);
      }
    }
    compare(explicit, opposite, "different");
    compare(explicit, matching, "equivalent");
  });

  it("FULL6296828592 B04 distinguishes a changed cutoff before uncertain terminology", () => {
    function guard(threshold: number, extra: boolean) {
      const label = "low systolic pressure";
      const finding = { system: "urn:clinic:observation", code: "sbp" };
      const qualifier: Field = { url: "argumentCoding", valueCoding: { system: "urn:clinic:local", code: "bp" } };
      return independent([code("kind", "state"), str("name", label), str("text", label),
        { url: "expected", valueBoolean: true }, { url: "finding", valueCoding: finding },
        group("wording", code("role", "condition"), str("text", label), ...(extra ? [qualifier] : []),
          group("measurement", str("name", "sbp"), code("operation", "lt"),
            { url: "value", valueDecimal: threshold }, str("text", label), str("unit", "mmHg")))]);
    }
    const lower = guard(90, false), higher = guard(95, true);
    compare(lower, higher, "different");
    compare(lower, guard(90, true), "indeterminate");
    for (const [en, th] of [[lower, higher], [higher, lower]]) {
      expect(release626347.combineMultilingualDosages({ en, th }).ok).toBe(false);
    }
  });

  it("FULL6294756902 I01 rejects opposite explicit findings even when each is repeated in its own wording", () => {
    const eye = (side: string) => {
      const finding = { system: "urn:clinic:eye-pain", code: side };
      const input = guardWithCodes("eye pain", [finding], finding);
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate).toMatchObject({
        name: "eye pain", finding, wording: { codings: [finding] }
      });
      return input;
    };
    const left = eye("left"), right = eye("right");
    compare(left, right, "different");
    compare(left, eye("left"), "equivalent");
    for (const [en, th] of [[left, right], [right, left], [left, eye("left")]]) {
      const before = structuredClone({ en, th });
      expect(release626347.combineMultilingualDosages({ en, th }).ok).toBe(th !== right && en !== right);
      expect({ en, th }).toStrictEqual(before);
    }
  });

  it("FULL6294756902 B07 matches a redundant explicit dizziness finding anywhere in its repeated codings", () => {
    const clinic = { system: "urn:clinic:observations", code: "dizziness" };
    const snomed = { system: "http://snomed.info/sct", code: "404640003" };
    for (const representations of [[clinic, snomed], [snomed, clinic]]) {
      const a = guardWithCodes("dizziness", representations, snomed);
      const b = guardWithCodes("dizziness", representations);
      expect(importCanonicalCourse(a).stages[0].administrations[0].predicate).toMatchObject({
        finding: snomed, wording: { codings: representations }
      });
      compare(a, b, "equivalent");
    }
  });

  it("FULL6294756902 B05 separates the procedure's bedtime anchor and three-week duration", () => {
    const source = "Reinsert the ring before bedtime for 3 weeks";
    procedure(source, action => {
      const times = action.args.filter(arg => arg.role === AdviceArgumentRole.Time);
      const durations = action.args.filter(arg => arg.role === AdviceArgumentRole.Duration);
      expect(times).toMatchObject([{ relation: AdviceRelation.Before, text: "bedtime" }]);
      expect(durations).toMatchObject([{ relation: AdviceRelation.For, quantity: { value: 3, unit: "wk" } }]);
      expect(source.slice(durations[0].span!.start, durations[0].span!.end)).toBe("for 3 weeks");
      expect(times[0].quantity).toBeUndefined();
    });
  });

  it("FULL6294756902 B08 suggests nominal reasons after for and keeps a separate conditional clause", () => {
    const options = { locale: "en", limit: 15 };
    const candidates = suggestSig("Use as needed for y", options);
    expect(candidates.some(text => /for you have\b/iu.test(text))).toBe(false);
    expect(suggestSig("Use as needed for vag", options)).toContain("Use as needed for vaginal discharge");
    const prn = parseSig("Use 1 tablet if you have vaginal discharge");
    for (const view of [prn.meta.canonical.course!, fresh<FhirDosage[]>(release626347.toFhirR5Dosages(prn.fhir, prn.course)),
      fresh<FhirR6DosageInstruction>(prn.fhirNext)]) {
      const before = structuredClone(view);
      const member = importCanonicalCourse(view).stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/\b1 tablet\b.*\bas needed for vaginal discharge\b/iu);
      expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("ตกขาว");
      expect(view).toStrictEqual(before);
    }
    const parsed = parseSig("Use 1 tablet only if you have vaginal discharge");
    expect(parsed.meta.canonical.course!.stages[0].administrations[0].predicate)
      .toMatchObject({ kind: "state", expected: true, text: "you have vaginal discharge" });
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/\bif you have vaginal discharge\b/iu);
  });

  it("B05 compares singleton measurement fields by name without certifying a changed cutoff or annotation", () => {
    function measured(reordered: boolean, threshold = 90, annotated = false) {
      const value: Field = { url: "value", valueDecimal: threshold, ...(annotated ? { id: "clinic-reading" } : {}) };
      const unit = str("unit", "mmHg"), label = "low systolic pressure";
      return independent([code("kind", "state"), str("name", label), str("text", label),
        { url: "expected", valueBoolean: true }, group("wording", code("role", "condition"), str("text", label),
          group("measurement", str("name", "sbp"), code("operation", "lt"),
            reordered ? unit : value, str("text", label), reordered ? value : unit))]);
    }
    compare(measured(false), measured(false, 95), "different");
    compare(measured(false), measured(true, 90, true), "indeterminate");
    compare(measured(false), measured(true), "equivalent");
  });

  it("B06 matches a singleton operator independently of the ordered compound operands", async () => {
    const operand = (name: string) => group("conditions", code("kind", "state"), str("name", name),
      str("text", name), { url: "expected", valueBoolean: true });
    const a = operand("dizziness"), b = operand("nausea");
    compare(independent([code("kind", "all"), a, b]), independent([a, b, code("kind", "all")]), "equivalent");
    compare(independent([code("kind", "all"), a, b]), independent([a, b, code("kind", "any")]), "different");
    const { isModeledConditionExtension, parseConditionExtension } = await import("../src/instruction-graph-fhir");
    const leaf = (name: string) => group("condition", code("role", "condition"), str("text", name));
    const all = code("operator", "all"), left = leaf("dizziness"), right = leaf("nausea");
    const reordered = group("condition", left, right, all);
    const original = structuredClone(reordered);
    expect(isModeledConditionExtension(group("condition", all, left, right))).toBe(true);
    expect(isModeledConditionExtension(reordered)).toBe(true);
    expect(parseConditionExtension(reordered)).toMatchObject({ operator: "all",
      operands: [{ text: "dizziness" }, { text: "nausea" }] });
    expect(isModeledConditionExtension(group("condition", left, right, all, all))).toBe(false);
    expect(isModeledConditionExtension(group("condition", left, right, { ...all, id: "annotated" }))).toBe(false);
    expect(reordered).toStrictEqual(original);
  });
});

describe("FULL6294756902 procedure and course ownership", () => {
  function views(source: string) {
    const result = parseSig(source, { locale: "en" });
    const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    return [result.meta.canonical.course!, json(release626347.toFhirR5Dosages(result.fhir, result.course)), json(result.fhirNext!)];
  }

  it("B02 scopes a fronted trigger across each licensed alternative and stops at a sentence", () => {
    const previous = release626347.getMedicationLexerLocalePack("en")!;
    release626347.registerMedicationLexerLocalePack({
      ...previous, apply(tokens, input) {
        return previous.apply(tokens, input).map(token =>
          token.lower === "alternatively" ? { ...token, canonical: "or" } : token);
      }
    });
    try {
      for (const tail of [" or contact the clinic", " alternatively contact the clinic", ". Contact the clinic"]) {
        for (const input of views("If bleeding continues, call your doctor" + tail)) {
          const before = structuredClone(input);
          const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
          expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["call", "contact"]);
          const guards = graph.relations!.filter(edge => edge.kind === AdviceRelation.If);
          expect(guards.map(edge => edge.toActionIndex)).toEqual(tail.startsWith(".") ? [0] : [0, 1]);
          for (const edge of guards) expect(edge.condition).toMatchObject({ text: "bleeding continues" });
          expect(input).toStrictEqual(before);
        }
      }
    } finally { release626347.registerMedicationLexerLocalePack(previous); }
  });

  it("B03 keeps a seven-day course independent of a water or milk choice", () => {
    for (const lead of ["", "for "]) {
      for (const input of views("Take 1 tablet daily " + lead + "7 days with water or with milk")) {
        const before = structuredClone(input);
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members).toHaveLength(1);
        expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const schedule = members[0].schedule?.recurrence;
        expect(schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", courseLength: { value: 7 } });
        expect(schedule?.courseLength?.code ?? schedule?.courseLength?.unit).toBe("d");
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toMatch(/\b1 tablet\b.*\bonce daily for 7 days\b.*\bwith water or (?:with )?milk\b/iu);
        expect(input).toStrictEqual(before);
      }
    }
    for (const input of views("Take 1 tablet daily 15 minutes before breakfast or before dinner")) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members[0].schedule?.recurrence).toMatchObject({ anchors: ["ACM"], offset: 15 });
      expect(members[1].schedule?.recurrence).toMatchObject({ anchors: ["ACV"] });
      expect(members[1].schedule?.recurrence?.offset).toBeUndefined();
      const [breakfast, dinner] = members.map(member => member.choice);
      expect(breakfast?.groupId).toBeTruthy();
      expect(dinner?.groupId).toEqual(breakfast?.groupId);
      expect(breakfast?.branchId).toBeTruthy();
      expect(dinner?.branchId).toBeTruthy();
      expect(dinner?.branchId).not.toEqual(breakfast?.branchId);
      for (const member of members) expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
    }
  });

  it("FULL6300431421 I16 covers a matching cycle count and retains independent qualifications", () => {
    const source = "Take 1 tablet on days 1-5 of the menstrual cycle for 3 cycles";
    for (const input of views(source)) {
      const before = structuredClone(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].cycleDays)
        .toMatchObject({ days: [1, 2, 3, 4, 5], cycles: 3, reason: "missing-cycle-length" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en).toBe("Take 1 tablet orally; On days 1-5 of the menstrual cycle; Unresolved cycle timing (3 cycles).");
      expect.soft(th).toBe("รับประทานครั้งละ 1 เม็ด; ใช้ในวันที่ 1-5 ของรอบเดือน; ยังระบุเวลาในรอบไม่ได้ (3 รอบ).");
      expect.soft(hasUntranslatedText(input, "th")).toBe(false);
      expect(input).toStrictEqual(before);
    }
    for (const suffix of [" for 4 cycles", " for 3 cycles after confirmation"]) {
      const course = parseSig(source).meta.canonical.course!;
      const retained = "on days 1-5 of the menstrual cycle" + suffix;
      course.stages[0].administrations[0].cycleDays!.sourceText = retained;
      expect(formatSig(course, "long", { locale: "th", realizationMode: "normalized" })).toContain(retained);
      expect(hasUntranslatedText(course, "th")).toBe(true);
    }
  });

  it("FULL6300431421 B11 leaves an explicit singular eye singular", () => {
    for (const input of views("You should close the eye for 1 minute"))
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Should close the eye for 1 minute.");
  });

  it("B04 renders the manner of closing the eyes once alongside the duration", () => {
    for (const gentle of [true, false]) {
      for (const input of views("You should " + (gentle ? "gently " : "") + "close eyes for 1 minute")) {
        const before = structuredClone(input);
        const action = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
        expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Manner).map(arg => arg.text))
          .toEqual(gentle ? ["gently"] : []);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe(gentle ? "Should close the eyes gently for 1 minute." : "Should close the eyes for 1 minute.");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe(gentle ? "ควรหลับตาเบาๆ 1 นาที." : "ควรหลับตา 1 นาที.");
        expect(input).toStrictEqual(before);
      }
    }
  });
});

import { localizedTemporalInstruction as selectedTemporal631 } from "../src/instruction-action-locale-adapter";
import * as clinical631 from "../src";

describe("Selected conditional and temporal provider capabilities", () => {
  const api = clinical631;
  const A = api.AdviceArgumentRole, R = api.AdviceRelation;
  it("realizes a typed OR even when the provider omits the optional join", () => {
    const locale = "qz", stock = api.getInstructionActionLocaleAdapter("en");
    const graph: clinical631.CanonicalInstructionGraph = {
      sourceText: "Contact the clinic", sourceLocale: locale,
      actions: [{ force: api.AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        args: [{ role: A.Object, text: "the clinic" }], span: { start: 0, end: 18 }, sourceText: "Contact the clinic" }],
      relations: [{ kind: R.If, toActionIndex: 0, condition: { operator: "any",
        operands: [["404640003", "Dizziness"], ["422587007", "Nausea"]].map(([code, display]) =>
          ({ role: A.Condition, text: "", coding: { system: "http://snomed.info/sct", code, display } })) } }]
    };
    const previous = api.getInstructionActionLocaleAdapter(locale);
    try {
      api.registerInstructionActionLocaleAdapter({ ...stock, locale, joinConditionOperands: undefined });
      expect(api.realizeInstructionGraph(graph, locale)).toBe("Call the clinic if dizziness or nausea");
      api.registerInstructionActionLocaleAdapter({ ...stock, locale, joinConditionOperands: (_, parts) => parts.join(" OR ") });
      expect(api.realizeInstructionGraph(graph, locale)).toBe("Call the clinic if dizziness OR nausea");
    } finally { api.registerInstructionActionLocaleAdapter({ ...previous, locale }); }
  });
  it("delegates a joined governed time label and leaves extra context independent", () => {
    const locale = "qz", previous = api.getInstructionActionLocaleAdapter(locale);
    const coding = { system: "http://snomed.info/sct", code: "21029003", display: "Bedtime" };
    const label = "AtLightsOut";
    try {
      api.registerInstructionActionLocaleAdapter({ ...previous, locale,
        governedTimeLabel: (text, concept) => concept.code === "bedtime" && text === label });
      for (const text of ["Bedtime", "Bedtime after removing contact lenses"]) {
        const result = selectedTemporal631({ coding, text, i18n: { [locale]: label } }, locale);
        expect(result).toEqual(text === "Bedtime" ? { text: label, placement: "inline" } : { text, placement: "independent" });
      }
    } finally { api.registerInstructionActionLocaleAdapter({ ...previous, locale, governedTimeLabel: previous.governedTimeLabel }); }
  });
  it("keeps bilingual R5 advice and the complete custom callback live after a normalized preview", () => {
    const wire = JSON.parse(JSON.stringify(api.parseSig("May cause drowsiness").fhir));
    const before = structuredClone(wire);
    expect(api.formatSig(wire, "long", { locale: "en" })).toBe("May cause drowsiness.");
    expect(api.formatSig(wire, "long", { locale: "th" })).toContain("อาจทำให้ง่วงซึม");
    let calls = 0;
    const custom = api.formatSig(wire, "long", { locale: "en", i18n: { formatLong(context) {
      calls++;
      expect(context.clause.instructionGraph?.actions[0].predicate.lemma).toBe("cause");
      expect(context.defaultText).toBe("May cause drowsiness.");
      expect(context.formatDefault("long")).toBe(context.defaultText);
      return "This medicine may make you sleepy.";
    } } });
    expect(calls).toBe(1);
    expect(custom).toBe("This medicine may make you sleepy.");
    expect(api.formatSig(wire, "long", { locale: "en" })).toBe("May cause drowsiness.");
    expect(wire).toStrictEqual(before);
  });

  it("keeps site recognition live after previewing an immutable R6 course", () => {
    const wire = JSON.parse(JSON.stringify(api.parseSig("Instill 1 drop into both eyes twice daily").fhirNext));
    const before = structuredClone(wire);
    const stock = api.getInstructionActionLocaleAdapter("en");
    const options = { locale: "en", realizationMode: "normalized" } as const;
    const expected = api.formatSig(wire, "long", options);
    expect(expected).toContain("Instill 1 drop twice daily in each eye");
    const calls: string[] = [];
    try {
      api.registerInstructionActionLocaleAdapter({ ...stock, bodySiteObject(...args) {
        calls.push(JSON.stringify(args));
        return stock.bodySiteObject!(...args);
      } });
      expect(api.formatSig(wire, "long", options)).toBe(expected);
      const first = calls.splice(0);
      expect(first.length).toBeGreaterThan(0);
      expect(api.formatSig(wire, "long", options)).toBe(expected);
      expect(calls).toEqual(first);
      const refusal = new Error("site callback");
      api.registerInstructionActionLocaleAdapter({ ...stock, bodySiteObject() { throw refusal; } });
      expect(() => api.formatSig(wire, "long", options)).toThrow(refusal);
      expect(wire).toStrictEqual(before);
    } finally { api.registerInstructionActionLocaleAdapter(stock); }
  });

  it("separates the elapsed Thai ring duration from a numeric clock lead", () => {
    const graph: clinical631.CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "Reinsert the ring",
      actions: [{ force: api.AdviceForce.Sequence, sourceText: "Reinsert the ring", span: { start: 0, end: 17 },
        predicate: { lemma: "reinsert", display: "Reinsert", semanticClass: "manipulate", i18n: { th: "ใส่กลับ" }, realizer: "object-time" },
        args: [{ role: A.Object, text: "the ring", i18n: { th: "วงแหวน" } },
          { role: A.Duration, text: "for 3 weeks", relation: R.For, quantity: { value: 3, unit: "wk" } },
          { role: A.Time, text: "15 minutes before 08:00", normalized: "08:00:00", relation: R.Before,
            quantity: { value: 15, unit: "min" } }] }] };
    expect(api.realizeInstructionGraph(graph, "th")).toContain("วงแหวน 3 สัปดาห์ 15 นาทีก่อน08:00");
  });
});

describe("repeated grouped R5 previews", () => {
  it("retains separate eye schedules and live callback order through interruption and re-entry", () => {
    const source = "1 drop OD q2h x7d then qid; 1 drop OS qid x1mo then bid";
    const wire = JSON.parse(JSON.stringify(clinical631.parseSig(source, { locale: "en" }).fhir));
    const before = structuredClone(wire);
    const en = clinical631.formatSig(wire, "long", { locale: "en" });
    expect(en).toContain("1 drop every 2 hours in the right eye");
    expect(en).toContain("1 drop four times daily for 1 month in the left eye");
    expect(en).toContain("1 drop twice daily in the left eye");
    const sites: string[] = [];
    const stop = new Error("stop on second member");
    let interrupt = true;
    const preview = () => clinical631.formatSig(wire, "long", { locale: "en", i18n: { formatLong(context) {
      const { clause, defaultText } = context;
      expect(clause.dose?.value).toBe(1);
      expect(context.formatDefault("long")).toBe(defaultText);
      sites.push(clause.site!.coding!.code!);
      if (sites.length === 1) {
        const th = clinical631.formatSig(wire, "long", { locale: "th" });
        expect(th).toContain("หยอดตาขวา ครั้งละ 1 หยด ทุก 2 ชั่วโมง");
        expect(th).toContain("หยอดตาซ้าย ครั้งละ 1 หยด วันละ 2 ครั้ง");
      }
      if (interrupt && sites.length === 2) throw stop;
      return "Review " + defaultText;
    } } });
    const right = "1290032005", left = "1290031003";
    expect(preview).toThrow(stop);
    expect(sites.splice(0)).toEqual([right, left]);
    interrupt = false;
    expect(preview().match(/Review Instill/g)).toHaveLength(6);
    expect(sites).toEqual([right, left, right, left, right, left]);
    expect(clinical631.formatSig(wire, "long", { locale: "en" })).toBe(en);
    expect(wire).toStrictEqual(before);
  });
});
