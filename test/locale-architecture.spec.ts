import { realizeInstructionAction } from "../src/instruction-graph";
import { getPrimitiveTranslation } from "../src/fhir-translations";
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
import { AdviceArgumentRole, AdviceRelation, RouteCode, type FhirDosage } from "../src/types";
import { suggestSig } from "../src/suggest";
import { localizeAdviceRelation } from "../src/relation-terminology";
import { shouldJoinAdjacentSourceTokens } from "../src/locale-detection";
import {
  getAdviceLocaleAdapter,
  importCanonicalCourse,
  parseSig,
  projectCanonicalCourse,
  registerSigLocalization,
  getInstructionActionLocaleAdapter,
  getMedicationInstructionAction,
  parseInstructionActions,
  formatSig,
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
        expect(getPrimitiveTranslation(rows?.[0]._text, "qv")).toBe("Might cAUSE dizziness");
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

  it("keeps authored spatial wording and coded finding-site wording through the existing English provider", () => {
    const authored: FhirDosage = { asNeeded: true, asNeededFor: [{
      text: "pain at the patient's chosen ear site", coding: [{ system, code: "22253000", display: "Pain" }],
      extension: [extension]
    }] };
    const coded: FhirDosage = { asNeeded: true, asNeededFor: [{ coding: [{
      system, code: buildSnomedFindingSitePostcoordinationCode("22253000", "117590005")
    }] }] };
    for (const input of [[authored], JSON.parse(JSON.stringify(toDosageDetails([authored])))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Use the medication as needed for pain at the patient's chosen ear site.");
      expect(toFhirR5Dosages(input)[0].asNeededFor?.[0].text).toBe(authored.asNeededFor?.[0].text);
    }
    expect(formatSig([coded], "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Use the medication as needed for pain at ear.");
  });
});
