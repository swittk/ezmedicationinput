import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT_DIR = fileURLToPath(new URL("..", import.meta.url));
const TAB_CONTEXT_LITERAL =
  "{ dosageForm: 'tablet' }";

function runNode(args: string[], code: string): {
  parseSigType: string;
  formatSigType: string;
  parseInstructionActionsType?: string;
  realizeInstructionGraphType?: string;
  listMedicationInstructionActionsType?: string;
  buildMedicationInstructionActionCodeSystemType?: string;
  listMedicationInstructionConceptsType?: string;
  buildMedicationInstructionConceptCodeSystemType?: string;
  listSymptomDefinitionsType?: string;
  resolveSymptomDefinitionType?: string;
  findSymptomDefinitionByCodingType?: string;
  symptomCount?: number;
  distinctSymptomCodeCount?: number;
  woundItchingText?: string;
  listAdviceRelationDefinitionsType?: string;
  localizeAdviceRelationType?: string;
  resolveActionRelationSurfaceType?: string;
  listBodySiteRelationDefinitionsType?: string;
  adviceRelationCount?: number;
  thaiBeforeRelation?: string;
  nearRelationThai?: string;
  timingFrequencyMinExtensionUrl?: string;
  timingActivityWindowExtensionUrl?: string;
  timingOccurrenceCapExtensionUrl?: string;
  prnTriggerPhaseExtensionUrl?: string;
  getTimingOccurrenceCapType?: string;
  occurrenceCapMax?: number;
  roundTripText?: string;
  currentText?: string;
  naturalText?: string;
  naturalRoundTripText?: string;
  originalComponentText?: string;
  roundTripDoseCount?: number;
  roundTripAdministrationCount?: number;
  roundTripSiteCode?: string;
  roundTripFrequency?: number;
  roundTripAnchors?: string[];
  originalInstruction?: string;
  longText: string;
} {
  const output = execFileSync(process.execPath, [...args, "-e", code], {
    cwd: ROOT_DIR,
    encoding: "utf8"
  }).trim();
  return JSON.parse(output);
}

describe("published package entrypoints", () => {
  it("supports CommonJS require through the package exports map", () => {
    const result = runNode(
      [],
      `
        const mod = require("ezmedicationinput");
        const parsed = mod.parseSig("1 tab po daily", { context: ${TAB_CONTEXT_LITERAL} });
        process.stdout.write(JSON.stringify({
          parseSigType: typeof mod.parseSig,
          formatSigType: typeof mod.formatSig,
          longText: parsed.longText
        }));
      `
    );

    expect(result).toEqual({
      parseSigType: "function",
      formatSigType: "function",
      longText: "Take 1 tablet orally once daily."
    });
  });

  it("supports ESM import through the package exports map", () => {
    const result = runNode(
      ["--input-type=module"],
      `
        const mod = await import("ezmedicationinput");
        const parsed = mod.parseSig("1 tab po daily", { context: ${TAB_CONTEXT_LITERAL} });
        process.stdout.write(JSON.stringify({
          parseSigType: typeof mod.parseSig,
          formatSigType: typeof mod.formatSig,
          longText: parsed.longText
        }));
      `
    );

    expect(result).toEqual({
      parseSigType: "function",
      formatSigType: "function",
      longText: "Take 1 tablet orally once daily."
    });
  });

  it("publishes procedural graph parsing, realization, and terminology APIs", () => {
    const result = runNode(
      ["--input-type=module"],
      `
        const mod = await import("ezmedicationinput");
        const actions = mod.parseInstructionActions("shake bottle then rinse");
        const symptoms = mod.listSymptomDefinitions();
        process.stdout.write(JSON.stringify({
          parseSigType: typeof mod.parseSig,
          formatSigType: typeof mod.formatSig,
          parseInstructionActionsType: typeof mod.parseInstructionActions,
          realizeInstructionGraphType: typeof mod.realizeInstructionGraph,
          listMedicationInstructionActionsType: typeof mod.listMedicationInstructionActions,
          buildMedicationInstructionActionCodeSystemType: typeof mod.buildMedicationInstructionActionCodeSystem,
          listMedicationInstructionConceptsType: typeof mod.listMedicationInstructionConcepts,
          buildMedicationInstructionConceptCodeSystemType: typeof mod.buildMedicationInstructionConceptCodeSystem,
          listSymptomDefinitionsType: typeof mod.listSymptomDefinitions,
          resolveSymptomDefinitionType: typeof mod.resolveSymptomDefinition,
          findSymptomDefinitionByCodingType: typeof mod.findSymptomDefinitionByCoding,
          symptomCount: symptoms.length,
          distinctSymptomCodeCount: new Set(symptoms.map(definition => definition.coding?.code).filter(Boolean)).size,
          woundItchingText: symptoms.find(definition => definition.i18n?.en === "wound itching")?.i18n?.th,
          listAdviceRelationDefinitionsType: typeof mod.listAdviceRelationDefinitions,
          localizeAdviceRelationType: typeof mod.localizeAdviceRelation,
          resolveActionRelationSurfaceType: typeof mod.resolveActionRelationSurface,
          listBodySiteRelationDefinitionsType: typeof mod.listBodySiteRelationDefinitions,
          adviceRelationCount: mod.listAdviceRelationDefinitions().length,
          thaiBeforeRelation: mod.localizeAdviceRelation("before", "th"),
          nearRelationThai: mod.getBodySiteRelationRealization("near", "th")?.surface,
          timingFrequencyMinExtensionUrl: mod.TIMING_FREQUENCY_MIN_EXTENSION_URL,
          timingActivityWindowExtensionUrl: mod.TIMING_ACTIVITY_WINDOW_EXTENSION_URL,
          timingOccurrenceCapExtensionUrl: mod.TIMING_OCCURRENCE_CAP_EXTENSION_URL,
          prnTriggerPhaseExtensionUrl: mod.PRN_TRIGGER_PHASE_EXTENSION_URL,
          getTimingOccurrenceCapType: typeof mod.getTimingOccurrenceCap,
          occurrenceCapMax: mod.getTimingOccurrenceCap(
            mod.parseSig("1 tab po q4h prn pain max 3 doses daily").fhirNext.step[0]?.component[0]?.timing?.repeat
          )?.max,
          longText: actions.map((action) => action.predicate.lemma).join(",")
        }));
      `
    );

    expect(result).toEqual({
      parseSigType: "function",
      formatSigType: "function",
      parseInstructionActionsType: "function",
      realizeInstructionGraphType: "function",
      listMedicationInstructionActionsType: "function",
      buildMedicationInstructionActionCodeSystemType: "function",
      listMedicationInstructionConceptsType: "function",
      buildMedicationInstructionConceptCodeSystemType: "function",
      listSymptomDefinitionsType: "function",
      resolveSymptomDefinitionType: "function",
      findSymptomDefinitionByCodingType: "function",
      symptomCount: 104,
      distinctSymptomCodeCount: 103,
      woundItchingText: "คันแผล",
      listAdviceRelationDefinitionsType: "function",
      localizeAdviceRelationType: "function",
      resolveActionRelationSurfaceType: "function",
      listBodySiteRelationDefinitionsType: "function",
      adviceRelationCount: 19,
      thaiBeforeRelation: "ก่อน",
      nearRelationThai: "ใกล้",
      timingFrequencyMinExtensionUrl: "urn:ezmedicationinput:StructureDefinition:medication-timing-frequency-min",
      timingActivityWindowExtensionUrl: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
      timingOccurrenceCapExtensionUrl: "urn:ezmedicationinput:StructureDefinition:medication-timing-occurrence-cap",
      prnTriggerPhaseExtensionUrl: "urn:ezmedicationinput:StructureDefinition:medication-prn-trigger-phase",
      getTimingOccurrenceCapType: "function",
      occurrenceCapMax: 3,
      longText: "shake,rinse"
    });
  });

  it("publishes current TH/EN previews and retains source wording through the built entrypoint", () => {
    const result = runNode(
      ["--input-type=module"],
      `
        const mod = await import("ezmedicationinput");
        const source = "หยอดตาขวาวันละ 4 ครั้ง เช้า กลางวัน เย็น ก่อนนอน";
        const parsed = mod.parseSig(source, { locale: "th" });
        const roundTripText = mod.formatSig(parsed.fhirNext, "long", {
          locale: "th",
          realizationMode: "roundtrip"
        });
        // Reparse the independently rendered clinical facts while the original
        // authored fields remain available on the parser output above.
        const naturalRoundTripText = mod.formatSig(parsed.fhirNext, "long", {
          locale: "th", realizationMode: "roundtrip", sitePlacement: "natural"
        });
        const current = JSON.parse(JSON.stringify(parsed.fhirNext));
        delete current.renderedInstruction;
        for (const step of current.step ?? [])
          for (const component of step.component ?? []) delete component.text;
        const currentText = mod.formatSig(current, "long", {
          locale: "th",
          realizationMode: "roundtrip"
        });
        const naturalText = mod.formatSig(current, "long", {
          locale: "th", realizationMode: "roundtrip", sitePlacement: "natural"
        });
        const reparsed = mod.parseSig(currentText, { locale: "th" });
        process.stdout.write(JSON.stringify({
          parseSigType: typeof mod.parseSig,
          formatSigType: typeof mod.formatSig,
          roundTripText,
          currentText,
          naturalText,
          naturalRoundTripText,
          originalInstruction: parsed.fhirNext.renderedInstruction,
          originalComponentText: parsed.fhirNext.step[0]?.component[0]?.text,
          roundTripAdministrationCount: reparsed.fhirNext.step.reduce((count, step) => count + (step.component?.length ?? 0), 0),
          roundTripDoseCount: reparsed.fhirNext.step[0]?.component[0]?.doseAndRate?.length ?? 0,
          roundTripSiteCode: reparsed.fhirNext.step[0]?.component[0]?.site?.concept?.coding?.[0]?.code,
          roundTripFrequency: reparsed.fhirNext.step[0]?.component[0]?.timing?.repeat?.frequency,
          roundTripPeriod: reparsed.fhirNext.step[0]?.component[0]?.timing?.repeat?.period,
          roundTripPeriodUnit: reparsed.fhirNext.step[0]?.component[0]?.timing?.repeat?.periodUnit,
          roundTripAnchors: reparsed.fhirNext.step[0]?.component[0]?.timing?.repeat?.when,
          longText: reparsed.longText
        }));
      `
    );
    expect(result.currentText).toBe("หยอดวันละ 4 ครั้ง เช้า, เที่ยง, เย็น และ ก่อนนอน ที่ตาขวา.");
    expect(result.naturalText).toBe("หยอดตาขวา วันละ 4 ครั้ง เช้า, เที่ยง, เย็น และ ก่อนนอน.");
    // Agreed parser-owned R6 retains its source fields without a mismatch banner.
    expect(result.roundTripText).toBe(result.currentText);
    expect(result.naturalRoundTripText).toBe(result.naturalText);
    expect(result.originalInstruction).toBe("หยอดตาขวาวันละ 4 ครั้ง เช้า กลางวัน เย็น ก่อนนอน");
    expect(result.originalComponentText).toBe("หยอดตาขวา วันละ 4 ครั้ง ตอนเช้า, ตอนเที่ยง, ตอนเย็น และ ก่อนนอน.");
    expect(result.roundTripAdministrationCount).toBe(1);
    expect(result.roundTripDoseCount).toBe(0);
    expect(result.roundTripSiteCode).toBe("1290032005");
    expect(result).toMatchObject({ roundTripFrequency: 4, roundTripPeriod: 1, roundTripPeriodUnit: "d" });
    expect(result.roundTripAnchors).toEqual(["MORN", "NOON", "EVE", "HS"]);
    expect(result.longText).toBe("หยอดตาขวา วันละ 4 ครั้ง ตอนเช้า, ตอนเที่ยง, ตอนเย็น และ ก่อนนอน.");
  });

});


it("checks current wire choices and strict version boundaries from the distribution", () => {
  const directory = mkdtempSync(join(ROOT_DIR, ".declaration-consumer-"));
  try {
    const entry = join(directory, "consumer.ts");
    writeFileSync(entry, `
      import { FhirDayOfWeek, FhirPeriodUnit, EventTiming, type FhirDosage, type FhirR6DosageInstruction, type FhirExtension,
        type FhirR6Extension, type FhirTimingRepeat, type FhirR6TimingRepeat, type FhirR6Dosage,
        type FhirElement, type FhirReference, type FhirR6RelativeTime } from "ezmedicationinput";
      const annotation: FhirR6Extension = { url: "urn:clinic:duration", valueDuration: {
        value: 30, comparator: "~", system: "http://unitsofmeasure.org", code: "min"
      } };
      const current: FhirR6DosageInstruction = { step: [{ component: [{
        timing: { repeat: { dayOfWeek: ["mon", "wed", "fri", FhirDayOfWeek.Sunday, null],
          _dayOfWeek: [null, null, null, null, { id: "unspecified-day" }] } },
        doseAndRate: [{ doseQuantity: { value: 1, _value: { extension: [annotation] } } }]
      }] }] };
      const r5: FhirDosage = { timing: { repeat: { dayOfWeek: ["mon", "wed", "fri"] } },
        extension: [{ url: "urn:clinic:duration", valueDuration: { value: 30, comparator: ">", code: "min" } }] };
      const invalidWeekday: FhirTimingRepeat = {
        // @ts-expect-error weekday vocabulary remains bounded
        dayOfWeek: ["holiday"]
      };
      const invalidR5: FhirExtension = { url: "urn:clinic:duration", valueDuration: {
        // @ts-expect-error native approximate comparators are R6 only
        comparator: "~"
      } };
      const r5Date: FhirExtension = { url: "urn:clinic:review-date", valueDate: "2026-12-15",
        _valueDate: { id: "r5-review-date", extension: [{ url: "urn:clinic:note", valueString: "Review in clinic" }] } };
      const r6Date: FhirR6Extension = { url: "urn:clinic:review-date", valueDate: "2026-12-15",
        _valueDate: { id: "r6-review-date", extension: [annotation] } };
      const r5PrimitiveAnnotations: FhirExtension[] = [
        { url: "urn:clinic:Uri", valueUri: "urn:clinic:review", _valueUri: r5Date._valueDate },
        { url: "urn:clinic:Canonical", valueCanonical: "https://clinic.example/PlanDefinition/review", _valueCanonical: r5Date._valueDate },
        { url: "urn:clinic:DateTime", valueDateTime: "2026-12-15T08:00:00Z", _valueDateTime: r5Date._valueDate },
        { url: "urn:clinic:PositiveInt", valuePositiveInt: 2, _valuePositiveInt: r5Date._valueDate },
        { url: "urn:clinic:UnsignedInt", valueUnsignedInt: 0, _valueUnsignedInt: r5Date._valueDate },
      ];
      const r6PrimitiveAnnotations: FhirR6Extension[] = [
        { url: "urn:clinic:Uri", valueUri: "urn:clinic:review", _valueUri: r6Date._valueDate },
        { url: "urn:clinic:Canonical", valueCanonical: "https://clinic.example/PlanDefinition/review", _valueCanonical: r6Date._valueDate },
        { url: "urn:clinic:DateTime", valueDateTime: "2026-12-15T08:00:00Z", _valueDateTime: r6Date._valueDate },
        { url: "urn:clinic:PositiveInt", valuePositiveInt: 2, _valuePositiveInt: r6Date._valueDate },
        { url: "urn:clinic:UnsignedInt", valueUnsignedInt: 0, _valueUnsignedInt: r6Date._valueDate },
      ];
      const contact: FhirR6Extension = { url: "urn:clinic:telephone", valueContactPoint: {
        system: "phone", value: "+1-555-0100", use: "work", _value: { id: "authored-phone" }
      } };
      const literalEvents: FhirR6TimingRepeat = { when: ["ACM", EventTiming.Morning, null],
        _when: [null, null, { id: "unspecified-event" }] };
      const r5Events: FhirTimingRepeat = { when: ["ACM", EventTiming.Morning] };
      const literalUnits: FhirR6TimingRepeat = { period: 1, periodUnit: "d", duration: 1, durationUnit: "h" };
      const enumUnits: FhirR6TimingRepeat = { periodUnit: FhirPeriodUnit.Day, durationUnit: FhirPeriodUnit.Hour };
      // @ts-expect-error period wire codes remain a bounded vocabulary
      const invalidPeriodUnit: FhirR6TimingRepeat = { periodUnit: "invented" };
      // @ts-expect-error duration wire codes remain a bounded vocabulary
      const invalidDurationUnit: FhirR6TimingRepeat = { durationUnit: "invented" };
      // @ts-expect-error event codes remain a bounded vocabulary
      const invalidEvent: FhirR6TimingRepeat = { when: ["invented-event"] };
      // @ts-expect-error R6 offsets do not belong to R5 Timing.repeat
      const invalidOffset: FhirDosage = { timing: { repeat: { startOffset: { value: 1, unit: "h" } } } };
      // @ts-expect-error R5 general Quantity has no approximate comparator
      const invalidQuantity: FhirExtension = { url: "urn:clinic:quantity", valueQuantity: { value: 5, comparator: "~" } };
      // @ts-expect-error R5 Ratio numerator retains the R5 comparator set
      const invalidRatio: FhirExtension = { url: "urn:clinic:ratio", valueRatio: { numerator: { value: 2, comparator: "~" } } };
      // @ts-expect-error R5 extension Timing has no R6 period offsets
      const invalidTiming: FhirExtension = { url: "urn:clinic:timing", valueTiming: { repeat: { startOffset: { value: 2, unit: "h" } } } };
      // @ts-expect-error R5 site annotations retain strict R5 quantities
      const invalidSite: FhirDosage = { site: { extension: [annotation] } };
      // @ts-expect-error R5 Element annotations retain strict R5 quantities
      const invalidElement: FhirElement = { extension: [annotation] };
      // @ts-expect-error R5 Reference annotations retain strict R5 quantities
      const invalidReference: FhirReference = { extension: [annotation] };
      const nativeValues: FhirR6Extension[] = [
        { url: "urn:clinic:technique", valueUrl: "https://clinic.example/inhaler-technique",
          _valueUrl: { id: "authored-technique", extension: [annotation] } },
        { url: "urn:clinic:identifier", valueIdentifier: { system: "urn:clinic:sig", value: "SIG-42",
          _value: { id: "authored-identifier", extension: [annotation] } } },
        { url: "urn:clinic:concept", valueCodeableConcept: { extension: [annotation] } },
        { url: "urn:clinic:coding", valueCoding: { code: "dose", _code: { extension: [annotation] } } },
        { url: "urn:clinic:range", valueRange: { low: { value: 1, extension: [annotation] } } },
        { url: "urn:clinic:expression", valueExpression: { expression: "%weight", extension: [annotation] } },
        { url: "urn:clinic:ratio", valueRatio: { numerator: { value: 2, comparator: "~" } } },
        { url: "urn:clinic:timing", valueTiming: { repeat: {
          frequency: 2, period: 1, periodUnit: "d", startOffset: { value: 2, unit: "h" }
        } } }
      ];
      const nativeSite: FhirR6Dosage = { site: { extension: [annotation],
        reference: { reference: "BodyStructure/left-arm", extension: [annotation] } } };
      const nativeBoundary: FhirR6RelativeTime = { contextReference: { reference: "Observation/anchor", extension: [annotation] } };
      void [current, r5, invalidWeekday, invalidR5, r5Date, r6Date, r5PrimitiveAnnotations, r6PrimitiveAnnotations,
        contact, literalEvents, r5Events, literalUnits, enumUnits, invalidPeriodUnit, invalidDurationUnit,
        invalidEvent, invalidOffset, invalidQuantity, invalidRatio, invalidTiming,
        invalidSite, invalidElement, invalidReference, nativeValues, nativeSite, nativeBoundary];
    `);
    execFileSync(process.execPath, [join(ROOT_DIR, "node_modules/typescript/bin/tsc"), "--noEmit", "--strict",
      "--skipLibCheck", "false", "--target", "ES2022", "--module", "ESNext", "--moduleResolution", "Bundler", entry],
      { cwd: ROOT_DIR, encoding: "utf8" });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 30000);
