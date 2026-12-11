import { parseAdditionalInstructions } from "../src/advice";
import { lexInput } from "../src/lexer/lex";
import { LexKind } from "../src/lexer/token-types";
import { parseClauseSign, parseClauseState } from "../src/parser";
import { resolveCompoundMedicationMethod } from "../src/hpsg/method-lexicon";
import { medicationGuardLeadLexeme } from "../src/medication-condition";
import { containsCalendarExclusionCue, matchCalendarExclusion } from "../src/hpsg/rules/condition-rules";
import { planBoundaries } from "../src/regimen/planner";
import { realizeInstructionAction, realizeInstructionGraph } from "../src/instruction-graph";
import { buildInstructionGraphExtension, parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { getPrimitiveTranslation } from "../src/fhir-translations";
import { DOSAGE_DOSE_ALLOCATION_EXTENSION_URL } from "../src/fhir";
import { describe, expect, it } from "vitest";
import { resolveSigLocalization } from "../src/i18n";
import {
  localizedConfig,
  localizedValue
} from "../src/localization";
import {
  medicationInstructionActionLocaleRealizerConfig,
  resolveMedicationInstructionAction
} from "../src/instruction-action-terminology";
import { resolveMedicationInstructionConcept } from "../src/instruction-concept-terminology";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, RouteCode, type AdviceFrame, type FhirDosage, type FhirR6DosageInstruction, type FormatOptions } from "../src/types";
import { suggestSig } from "../src/suggest";
import { localizeAdviceRelation } from "../src/relation-terminology";
import { shouldJoinAdjacentSourceTokens } from "../src/locale-detection";
import {
  getAdviceLocaleAdapter,
  getDosageAlternativeChoice,
  importCanonicalCourse,
  parseSig,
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
      for (const [source, anchored] of [
        ["Take 1 tablet daily for 2 days", false],
        ["Take 1 tablet daily from 1 January 2027 for 2 days", true]
      ] as const) {
        const parsed = parseSig(source);
        for (const row of [parsed.fhir[0], parsed.fhirNext.step![0].component![0]]) {
          // A derived end and the labeled duration travel together.
          // An unanchored course carries its duration directly in Timing.
          let duration = row.timing?.repeat?.boundsDuration;
          if (anchored) {
            const marker = row.modifierExtension?.find(extension =>
              extension.url === "urn:ezmedicationinput:StructureDefinition:medication-anchored-course-duration"
            );
            expect(row.timing?.repeat?.boundsPeriod).toMatchObject({ start: "2027-01-01", end: "2027-01-02" });
            expect(marker?.extension?.find(child => child.url === "projectedEnd")?.valueDateTime)
              .toBe("2027-01-02");
            duration = marker?.extension?.find(child => child.url === "anchoredLength")?.valueQuantity;
          }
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
      // A complete directive still owns the author's object and frequency.
      // Neither an unrelated noun nor a disabled qualifier licenses a
      // medication route, dose or independently executable daily schedule.
      const expectIndependent = (noun: string) => {
        const parsed = parseSig("Apply " + noun + " daily");
        for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
          const m = importCanonicalCourse(input).stages[0].administrations[0];
          expect(m.route).toBeUndefined();
          expect(m.amounts ?? []).toEqual([]);
          expect(m.schedule?.recurrence).toBeUndefined();
          expect(m.syntax?.instructionGraph?.actions).toHaveLength(1);
          expect(m.syntax?.instructionGraph?.actions[0].args).toMatchObject([
            { role: AdviceArgumentRole.Object, text: noun }, { role: AdviceArgumentRole.Time, text: "daily" }
          ]);
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
            .toBe("Apply " + noun + " once daily.");
        }
      };
      expectIndependent("an unused bowl");
      registerInstructionActionLocaleAdapter({ ...original, hasContrastiveNominal: () => false });
      expectIndependent("a new patch");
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
    // The selected adjunct now owns the source span and the weekday set.
    const selectedExclusions = () => planBoundaries(source).selectedHpsgSign?.synsem.cont
      .clinicalAdjunct?.evidence?.filter(item => item.kind === "calendar-exclusion");
    const expected = selectedExclusions();
    expect(expected).toHaveLength(1);
    expect(expected![0].ranges).toEqual([{ start: source.indexOf("except"), end: source.length }]);
    const cue = new RegExp("\\bexcept\\b", flags);
    try {
      registerAdviceLocaleAdapter({ ...original, medicationConditions: { ...original.medicationConditions!,
        calendar: { ...original.medicationConditions!.calendar, cue } } });
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(selectedExclusions()).toEqual(expected);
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
    const selected = plan.selectedHpsgSign?.synsem.valence.temporal?.clocks;
    expect(selected).toHaveLength(1);
    expect(selected![0].values).toEqual(clocks);
    const times = selected![0].arguments;
    expect(times?.map(time => time.span)).toEqual([{ start: 20, end: 25 }, { start: 26, end: 31 }]);
    expect(source.slice(times![0].span!.start, times![1].span!.end)).toBe("08:00/20:00");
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

// Proposed append only; Root is the sole test-file writer.
import * as release622901 from "../src/index";

describe("FULL622901 complete selected wording and audit obligations", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const fixtures: any[] = [
    {
      "id": "cycle-clinic-translated",
      "finding": "B01",
      "title": "selects the supplied cycle day-one wording: cycle-clinic-translated",
      "newAssertion": true,
      "r5": [
        {
          "id": "clinical-row",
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
                "unit": "mg"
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
                    "system": "urn:clinic:cycle",
                    "code": "first-bleeding",
                    "display": "First day of bleeding",
                    "version": "clinic-2026",
                    "_display": {
                      "id": "clinic-translation",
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
                              "valueString": "วันแรกที่มีเลือดออกตามคลินิก"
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
                  "valueString": "Cycle days 2 to 4"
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
                "id": "clinical-row",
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
                      "unit": "mg"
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
                          "system": "urn:clinic:cycle",
                          "code": "first-bleeding",
                          "display": "First day of bleeding",
                          "version": "clinic-2026",
                          "_display": {
                            "id": "clinic-translation",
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
                                    "valueString": "วันแรกที่มีเลือดออกตามคลินิก"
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
                        "valueString": "Cycle days 2 to 4"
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
        "contains": {
          "th": [
            "วันแรกที่มีเลือดออกตามคลินิก"
          ]
        },
        "audit": {
          "th": false
        },
        "cycleDays": [
          2,
          3,
          4
        ],
        "cycleQualifierByView": [
          "Cycle days 2 to 4",
          "Cycle days 2 to 4",
          "ยังระบุเวลาในรอบไม่ได้ (วันที่ในรอบ 2-4)"
        ]
      }
    },
    {
      "id": "cycle-registered-translated",
      "finding": "B01",
      "title": "selects the supplied cycle day-one wording: cycle-registered-translated",
      "newAssertion": true,
      "r5": [
        {
          "id": "clinical-row",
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
                "unit": "mg"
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
                    "display": "Onset of menstrual cycle (qualifier value)",
                    "version": "clinic-2026",
                    "_display": {
                      "id": "clinic-translation",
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
                              "valueString": "วันแรกที่มีเลือดออกตามคลินิก"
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
                  "valueString": "Cycle days 2 to 4"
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
                "id": "clinical-row",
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
                      "unit": "mg"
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
                          "display": "Onset of menstrual cycle (qualifier value)",
                          "version": "clinic-2026",
                          "_display": {
                            "id": "clinic-translation",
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
                                    "valueString": "วันแรกที่มีเลือดออกตามคลินิก"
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
                        "valueString": "Cycle days 2 to 4"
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
        "contains": {
          "th": [
            "วันแรกที่มีเลือดออกตามคลินิก"
          ]
        },
        "audit": {
          "th": false
        },
        "cycleDays": [
          2,
          3,
          4
        ],
        "cycleQualifierByView": [
          "Cycle days 2 to 4",
          "Cycle days 2 to 4",
          "ยังระบุเวลาในรอบไม่ได้ (วันที่ในรอบ 2-4)"
        ]
      }
    },
    {
      "id": "prn-concept-base",
      "finding": "B07",
      "title": "selects PRN translation sources before regional labels: prn-concept-base",
      "newAssertion": true,
      "formatOptions": {
        "locale": "th-TH"
      },
      "r5": [
        {
          "id": "clinical-row",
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
                "unit": "mg"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "Itching of skin",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "418363000",
                  "display": "Itching of skin",
                  "version": "clinic-2026",
                  "_display": {
                    "id": "clinic-translation",
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th-TH"
                          },
                          {
                            "url": "content",
                            "valueString": "คันจากรหัสเฉพาะภูมิภาค"
                          }
                        ]
                      }
                    ]
                  }
                }
              ],
              "_text": {
                "id": "clinic-translation",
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
                        "valueString": "อาการคันตามข้อความคลินิก"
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
                "id": "clinical-row",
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
                      "unit": "mg"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "Itching of skin",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "418363000",
                        "display": "Itching of skin",
                        "version": "clinic-2026",
                        "_display": {
                          "id": "clinic-translation",
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "th-TH"
                                },
                                {
                                  "url": "content",
                                  "valueString": "คันจากรหัสเฉพาะภูมิภาค"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ],
                    "_text": {
                      "id": "clinic-translation",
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
                              "valueString": "อาการคันตามข้อความคลินิก"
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
      "expected": {
        "optionContains": "อาการคันตามข้อความคลินิก",
        "optionExcluded": "คันจากรหัสเฉพาะภูมิภาค",
        "reasonText": "Itching of skin",
        "reasonCode": "418363000",
        "asNeeded": true
      }
    },
    {
      "id": "prn-coding-fallback",
      "finding": "B07",
      "title": "selects PRN translation sources before regional labels: prn-coding-fallback",
      "newAssertion": true,
      "formatOptions": {
        "locale": "th-TH"
      },
      "r5": [
        {
          "id": "clinical-row",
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
                "unit": "mg"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "Itching of skin",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "418363000",
                  "display": "Itching of skin",
                  "version": "clinic-2026",
                  "_display": {
                    "id": "clinic-translation",
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th-TH"
                          },
                          {
                            "url": "content",
                            "valueString": "คันจากรหัสเฉพาะภูมิภาค"
                          }
                        ]
                      }
                    ]
                  }
                }
              ],
              "_text": {
                "id": "clinic-translation",
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "fr"
                      },
                      {
                        "url": "content",
                        "valueString": "Prurit selon la clinique"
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
                "id": "clinical-row",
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
                      "unit": "mg"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "Itching of skin",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "418363000",
                        "display": "Itching of skin",
                        "version": "clinic-2026",
                        "_display": {
                          "id": "clinic-translation",
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "th-TH"
                                },
                                {
                                  "url": "content",
                                  "valueString": "คันจากรหัสเฉพาะภูมิภาค"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ],
                    "_text": {
                      "id": "clinic-translation",
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "fr"
                            },
                            {
                              "url": "content",
                              "valueString": "Prurit selon la clinique"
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
      "expected": {
        "optionContains": "คันจากรหัสเฉพาะภูมิภาค",
        "optionExcluded": null,
        "reasonText": "Itching of skin",
        "reasonCode": "418363000",
        "asNeeded": true
      }
    },
    {
      "id": "amount-translated",
      "finding": "B08",
      "title": "selects the authored amount-role wording: translated",
      "newAssertion": true,
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "duration": 2,
              "durationUnit": "h"
            }
          },
          "doseAndRate": [
            {
              "type": {
                "text": "Renal-adjusted rate",
                "_text": {
                  "id": "clinic-translation",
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
                          "valueString": "อัตราที่ปรับตามการทำงานของไต"
                        }
                      ]
                    }
                  ]
                }
              },
              "rateQuantity": {
                "value": 10,
                "unit": "mL/h",
                "system": "http://unitsofmeasure.org",
                "code": "mL/h",
                "_unit": {
                  "id": "clinic-translation",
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
                          "valueString": "มล./ชั่วโมง"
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
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "duration": 2,
                    "durationUnit": "h"
                  }
                },
                "doseAndRate": [
                  {
                    "type": {
                      "text": "Renal-adjusted rate",
                      "_text": {
                        "id": "clinic-translation",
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
                                "valueString": "อัตราที่ปรับตามการทำงานของไต"
                              }
                            ]
                          }
                        ]
                      }
                    },
                    "rateQuantity": {
                      "value": 10,
                      "unit": "mL/h",
                      "system": "http://unitsofmeasure.org",
                      "code": "mL/h",
                      "_unit": {
                        "id": "clinic-translation",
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
                                "valueString": "มล./ชั่วโมง"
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
        "contains": {
          "th": [
            "อัตราที่ปรับตามการทำงานของไต"
          ]
        },
        "audit": {
          "th": false
        },
        "rate": {
          "value": 10,
          "unit": "mL/h"
        }
      }
    },
    {
      "id": "amount-raw",
      "finding": "B08",
      "title": "selects the authored amount-role wording: raw",
      "newAssertion": true,
      "r5": [
        {
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "duration": 2,
              "durationUnit": "h"
            }
          },
          "doseAndRate": [
            {
              "type": {
                "text": "Renal-adjusted rate"
              },
              "rateQuantity": {
                "value": 10,
                "unit": "mL/h",
                "system": "http://unitsofmeasure.org",
                "code": "mL/h",
                "_unit": {
                  "id": "clinic-translation",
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
                          "valueString": "มล./ชั่วโมง"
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
        "step": [
          {
            "component": [
              {
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "duration": 2,
                    "durationUnit": "h"
                  }
                },
                "doseAndRate": [
                  {
                    "type": {
                      "text": "Renal-adjusted rate"
                    },
                    "rateQuantity": {
                      "value": 10,
                      "unit": "mL/h",
                      "system": "http://unitsofmeasure.org",
                      "code": "mL/h",
                      "_unit": {
                        "id": "clinic-translation",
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
                                "valueString": "มล./ชั่วโมง"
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
        "contains": {
          "th": [
            "Renal-adjusted rate"
          ]
        },
        "audit": {
          "th": true
        },
        "rate": {
          "value": 10,
          "unit": "mL/h"
        }
      }
    },
    {
      "id": "activity-clinic",
      "finding": "B09",
      "title": "audits the selected activity Coding wording: clinic",
      "newAssertion": true,
      "r5": [
        {
          "id": "clinical-row",
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
                  "extension": [
                    {
                      "url": "relation",
                      "valueCode": "before"
                    },
                    {
                      "url": "activity",
                      "valueCodeableConcept": {
                        "text": "Exercise",
                        "coding": [
                          {
                            "system": "urn:clinic:activity",
                            "code": "exercise-at-clinic",
                            "display": "Exercise"
                          }
                        ]
                      }
                    }
                  ]
                }
              ]
            }
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "mg"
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
                "id": "clinical-row",
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
                        "extension": [
                          {
                            "url": "relation",
                            "valueCode": "before"
                          },
                          {
                            "url": "activity",
                            "valueCodeableConcept": {
                              "text": "Exercise",
                              "coding": [
                                {
                                  "system": "urn:clinic:activity",
                                  "code": "exercise-at-clinic",
                                  "display": "Exercise"
                                }
                              ]
                            }
                          }
                        ]
                      }
                    ]
                  }
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "mg"
                    }
                  }
                ]
              }
            ]
          }
        ]
      },
      "expected": {
        "contains": {
          "th": [
            "Exercise"
          ]
        },
        "audit": {
          "th": true
        },
        "activityText": "Exercise",
        "activityCode": "exercise-at-clinic"
      }
    },
    {
      "id": "activity-translated",
      "finding": "B09",
      "title": "audits the selected activity Coding wording: translated",
      "newAssertion": true,
      "r5": [
        {
          "id": "clinical-row",
          "timing": {
            "repeat": {
              "frequency": 1,
              "period": 1,
              "periodUnit": "d",
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
                  "extension": [
                    {
                      "url": "relation",
                      "valueCode": "before"
                    },
                    {
                      "url": "activity",
                      "valueCodeableConcept": {
                        "text": "Exercise",
                        "coding": [
                          {
                            "system": "urn:clinic:activity",
                            "code": "exercise-at-clinic",
                            "display": "Exercise"
                          }
                        ],
                        "_text": {
                          "id": "clinic-translation",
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
                                  "valueString": "กิจกรรมออกกำลังตามคลินิก"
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
          },
          "doseAndRate": [
            {
              "doseQuantity": {
                "value": 1,
                "unit": "mg"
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
                "id": "clinical-row",
                "timing": {
                  "repeat": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
                        "extension": [
                          {
                            "url": "relation",
                            "valueCode": "before"
                          },
                          {
                            "url": "activity",
                            "valueCodeableConcept": {
                              "text": "Exercise",
                              "coding": [
                                {
                                  "system": "urn:clinic:activity",
                                  "code": "exercise-at-clinic",
                                  "display": "Exercise"
                                }
                              ],
                              "_text": {
                                "id": "clinic-translation",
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
                                        "valueString": "กิจกรรมออกกำลังตามคลินิก"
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
                },
                "doseAndRate": [
                  {
                    "doseQuantity": {
                      "value": 1,
                      "unit": "mg"
                    }
                  }
                ]
              }
            ]
          }
        ]
      },
      "expected": {
        "contains": {
          "th": [
            "กิจกรรมออกกำลังตามคลินิก"
          ]
        },
        "audit": {
          "th": false
        },
        "activityText": "Exercise",
        "activityCode": "exercise-at-clinic"
      }
    },
    {
      "id": "prn-fr-wound",
      "finding": "B10",
      "title": "audits whole wound wording independently from generic Coding translation: wound",
      "newAssertion": true,
      "formatOptions": {
        "locale": "fr"
      },
      "r5": [
        {
          "id": "clinical-row",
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
                "unit": "mg"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "Wound itching",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "418363000",
                  "display": "Itching of skin",
                  "version": "clinic-2026",
                  "_display": {
                    "id": "clinic-translation",
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "fr"
                          },
                          {
                            "url": "content",
                            "valueString": "Démangeaisons cutanées"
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
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "id": "clinical-row",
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
                      "unit": "mg"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "Wound itching",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "418363000",
                        "display": "Itching of skin",
                        "version": "clinic-2026",
                        "_display": {
                          "id": "clinic-translation",
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "fr"
                                },
                                {
                                  "url": "content",
                                  "valueString": "Démangeaisons cutanées"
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
          }
        ]
      },
      "expected": {
        "optionContains": "Wound itching",
        "audit": {
          "fr": true
        },
        "reasonText": "Wound itching",
        "reasonCode": "418363000",
        "asNeeded": true
      },
      "wordingProvider": {
        "locale": "fr",
        "inherit": "en"
      }
    },
    {
      "id": "prn-fr-generic",
      "finding": "B10",
      "title": "audits whole wound wording independently from generic Coding translation: generic",
      "newAssertion": true,
      "formatOptions": {
        "locale": "fr"
      },
      "r5": [
        {
          "id": "clinical-row",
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
                "unit": "mg"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "Itching",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "418363000",
                  "display": "Itching of skin",
                  "version": "clinic-2026",
                  "_display": {
                    "id": "clinic-translation",
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "fr"
                          },
                          {
                            "url": "content",
                            "valueString": "Démangeaisons cutanées"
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
      ],
      "r6": {
        "step": [
          {
            "component": [
              {
                "id": "clinical-row",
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
                      "unit": "mg"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "Itching",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "418363000",
                        "display": "Itching of skin",
                        "version": "clinic-2026",
                        "_display": {
                          "id": "clinic-translation",
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "fr"
                                },
                                {
                                  "url": "content",
                                  "valueString": "Démangeaisons cutanées"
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
          }
        ]
      },
      "expected": {
        "optionContains": "Démangeaisons cutanées",
        "audit": {
          "fr": false
        },
        "reasonText": "Itching",
        "reasonCode": "418363000",
        "asNeeded": true
      },
      "wordingProvider": {
        "locale": "fr",
        "inherit": "en"
      }
    },
    {
      "id": "prn-fr-wound-text",
      "finding": "B10",
      "title": "audits whole wound wording independently from generic Coding translation: wound-text",
      "newAssertion": true,
      "formatOptions": {
        "locale": "fr"
      },
      "r5": [
        {
          "id": "clinical-row",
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
                "unit": "mg"
              }
            }
          ],
          "asNeeded": true,
          "asNeededFor": [
            {
              "text": "Wound itching",
              "coding": [
                {
                  "system": "http://snomed.info/sct",
                  "code": "418363000",
                  "display": "Itching of skin",
                  "version": "clinic-2026",
                  "_display": {
                    "id": "clinic-translation",
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "fr"
                          },
                          {
                            "url": "content",
                            "valueString": "Démangeaisons cutanées"
                          }
                        ]
                      }
                    ]
                  }
                }
              ],
              "_text": {
                "id": "clinic-translation",
                "extension": [
                  {
                    "url": "http://hl7.org/fhir/StructureDefinition/translation",
                    "extension": [
                      {
                        "url": "lang",
                        "valueCode": "fr"
                      },
                      {
                        "url": "content",
                        "valueString": "Prurit de la plaie"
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
                "id": "clinical-row",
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
                      "unit": "mg"
                    }
                  }
                ],
                "asNeeded": true,
                "asNeededFor": [
                  {
                    "text": "Wound itching",
                    "coding": [
                      {
                        "system": "http://snomed.info/sct",
                        "code": "418363000",
                        "display": "Itching of skin",
                        "version": "clinic-2026",
                        "_display": {
                          "id": "clinic-translation",
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "fr"
                                },
                                {
                                  "url": "content",
                                  "valueString": "Démangeaisons cutanées"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ],
                    "_text": {
                      "id": "clinic-translation",
                      "extension": [
                        {
                          "url": "http://hl7.org/fhir/StructureDefinition/translation",
                          "extension": [
                            {
                              "url": "lang",
                              "valueCode": "fr"
                            },
                            {
                              "url": "content",
                              "valueString": "Prurit de la plaie"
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
      "expected": {
        "optionContains": "Prurit de la plaie",
        "audit": {
          "fr": false
        },
        "reasonText": "Wound itching",
        "reasonCode": "418363000",
        "asNeeded": true
      },
      "wordingProvider": {
        "locale": "fr",
        "inherit": "en"
      }
    }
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
          expect(release622901.hasUntranslatedText(input, locale)).toBe(value);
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


describe("explicit locale for anatomical modifiers", () => {
  const sourceR5: FhirDosage[] = [{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"g"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"6064005"}]},"site":{"text":"hand only","coding":[{"system":"http://snomed.info/sct","code":"85562004","display":"Hand structure","version":"clinic-2026"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"hand"}]}]}}}];
  const sourceR6: FhirR6DosageInstruction = {"step":[{"component":[{"id":"clinical-row","timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"g"}}],"route":{"coding":[{"system":"http://snomed.info/sct","code":"6064005"}]},"site":{"concept":{"text":"hand only","coding":[{"system":"http://snomed.info/sct","code":"85562004","display":"Hand structure","version":"clinic-2026"}],"_text":{"id":"clinic-translation","extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"hand"}]}]}}}}]}]};
  for (const locale of ["th", "th-TH"]) {
    for (const available of [true, false]) {
      it(`uses selected ${locale} wording and preserves focus with modifier capability=${available}`, () => {
        const original = getInstructionActionLocaleAdapter("th");
        const calls: Array<{ head: string; modifiers: readonly string[] }> = [];
        registerInstructionActionLocaleAdapter({ ...original,
          bodySiteNominalModifiers: available ? (head, modifiers) => {
            calls.push({ head, modifiers: [...modifiers] });
            return `[${modifiers.join(", ")}] ${head}`;
          } : undefined
        });
        try {
          const views = [importCanonicalCourse(structuredClone(sourceR5)),
            structuredClone(sourceR5), structuredClone(sourceR6)];
          for (const input of views) {
            const before = structuredClone(input), course = importCanonicalCourse(input);
            const member = course.stages[0].administrations[0];
            expect(member.target).toMatchObject({ text: "hand only", coding: [{ code: "85562004" }] });
            expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
            expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
            const options = { locale, i18n: { inherit: "en", locale }, realizationMode: "normalized" as const };
            const savedOptions = structuredClone(options);
            for (const style of ["short", "long"] as const) {
              const rendered = formatSig(input, style, options);
              expect(rendered).toContain(available ? "[only] hand" : "hand only");
              expect(rendered.split("only")).toHaveLength(2);
              expect(formatSig(input, style, { locale: "en", realizationMode: "normalized" })).toContain("the hand only");
            }
            expect(input).toStrictEqual(before);
            expect(options).toStrictEqual(savedOptions);
          }
          if (available) expect(calls.some(call => call.head === "hand" &&
            call.modifiers.length === 1 && call.modifiers[0] === "only")).toBe(true);
        } finally { registerInstructionActionLocaleAdapter(original); }
      });
    }
  }

  it.each(["hand only", "clinic treatment area"])("retains complete selected site wording: %s", translation => {
    const input = structuredClone(sourceR5);
    input[0].site!._text!.extension![0].extension![1].valueString = translation;
    const before = structuredClone(input);
    const options = { locale: "th", i18n: { inherit: "en", locale: "th" }, realizationMode: "normalized" as const };
    for (const style of ["short", "long"] as const) {
      expect(formatSig(input, style, options)).toContain(translation);
    }
    expect(input).toStrictEqual(before);
  });
});


describe("registered alternative cue origin", () => {
  it.each(["iyu", "giyu"])("keeps a later conditional alternative with a selected-origin provider (%s)", flags => {
    const original = getAdviceLocaleAdapter("en"), features = original.medicationConditions!;
    const cue = new RegExp(features.boundaries.alternative.source, flags);
    const source = "Only if SBP > 100, take 2 tablets; otherwise take 1 tablet.";
    const predicate = { kind: "measurement", name: "sbp", operation: "gt", value: 100, text: "SBP > 100" };
    const options = { locale: "en" }, optionsBefore = JSON.stringify(options);
    try {
      registerAdviceLocaleAdapter({ ...original, medicationConditions: { ...features,
        boundaries: { ...features.boundaries, alternative: cue }
      } });
      const parsed = parseSig(source, options), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const before = JSON.stringify(input);
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.map(member => member.amounts?.[0].quantity))
          .toMatchObject([{ value: 2, unit: "tab" }, { value: 1, unit: "tab" }]);
        expect(members.map(member => member.predicate)).toEqual([predicate, { kind: "not", condition: predicate }]);
        expect(members[0].choice?.groupId).toBeDefined();
        expect(members[1].choice?.groupId).toBe(members[0].choice?.groupId);
        expect(members[1].choice?.branchId).not.toBe(members[0].choice?.branchId);
        expect(JSON.stringify(input)).toBe(before);
      }
      for (const dosages of [parsed.fhir, toFhirR5Dosages(parsed.fhirNext)])
        expect(dosages.map(dosage => getDosageAlternativeChoice(dosage)?.selectionBehavior))
          .toEqual(["exactly-one", "exactly-one"]);
      expect(parsed.input).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(saved);
      expect(JSON.stringify(options)).toBe(optionsBefore);
      expect(cue.lastIndex).toBe(0);
    } finally {
      registerAdviceLocaleAdapter(original);
    }
  });
});


describe("registered guard cue origin", () => {
  it.each(["iyu", "giyu"])("keeps a later intrinsic guard with a selected-origin source cue (%s)", flags => {
    const original = getAdviceLocaleAdapter("en"), features = original.medicationConditions!;
    const cue = new RegExp(features.sourceCue.source, flags);
    const source = "Take 1 tablet only if SBP is no greater than 100 mmHg";
    const options = { locale: "en" }, optionsBefore = JSON.stringify(options);
    try {
      registerAdviceLocaleAdapter({ ...original, medicationConditions: { ...features, sourceCue: cue } });
      const parsed = parseSig(source, options), saved = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const before = JSON.stringify(input);
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "le", value: 100 });
        expect(members[0].asNeeded).not.toBe(true);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(parsed.input).toBe(source);
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
      expect(JSON.stringify(parsed)).toBe(saved);
      expect(JSON.stringify(options)).toBe(optionsBefore);
      expect(cue.lastIndex).toBe(0);
    } finally {
      registerAdviceLocaleAdapter(original);
    }
  });
});

// FULL624627: selected wording and complete callback defaults.
import * as release624627 from "../src/index";
import { bodySiteTextWithLaterality as release624627Laterality } from "../src/body-site-lookup";
import { SNOMED_CT_BILATERAL_QUALIFIER_CODE as release624627Both } from "../src/snomed";
describe("FULL624627 complete selected wording and callback defaults", () => {
  const fixtures: any[] = [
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
  }
];
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const guard = "(?:if|when)\\s+(?:your\\s+)?(?:systolic\\s+(?:BP|blood pressure)|SBP)\\s+(?:is\\s+)?(?:over|above|greater\\s+than|>)\\s*(?<![\\d.])100(?!\\d|\\.\\d)";
  const callInGuard = new RegExp("(?:" + guard +
    "\\s*,?\\s*(?:(?![.;]|\\b(?:if|when|otherwise|else)\\b).)*?\\bcall the clinic\\b|" +
    "\\bcall the clinic\\s*,?\\s+" + guard + ")", "iu");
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
    const calls: Array<{ args: any[]; count: number; receiver: boolean }> = [];
    let selected: any;
    if (fixture.provider) {
      release624627.registerInstructionActionLocaleAdapter({ ...stock!, locale: "en",
        bodySiteLaterality: function(text, laterality) {
          calls.push({ args: Array.from(arguments), count: arguments.length, receiver: this === selected });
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
              expect(texts.en[style]).toContain("1 clinic dosing day");
              expect(texts.th[style]).toContain("1 วันให้ยาตามคลินิก");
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
            "If SBP is over 1000, call the clinic."
          ]) expect(affirmativeCall(wrong)).toBe(false);
          for (const right of [
            "If SBP is over 100, hold the before-breakfast dose and call the clinic.",
            "Call the clinic if SBP is over 100."
          ]) expect(affirmativeCall(right)).toBe(true);
          expect(affirmativeCall(texts.en.long)).toBe(true);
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
        expect(calls.every(call => call.count === 2 && call.receiver && call.args[1] === "both")).toBe(true);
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
