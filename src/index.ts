import { selectedUtteranceClauseSigns, selectedUtteranceSourceMembers, memberSigns } from "./hpsg/utterance-model";
import { normalizedPrnReasonText } from "./prn";
import { firstTranslationContent, getPrimitiveTranslation } from "./fhir-translations";
import { bindAuthoredInstructionOccurrences } from "./instruction-occurrence";
import type { FhirR6PrimitiveElement } from "./types";
import { MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL } from "./instruction-graph-fhir";
import { courseFromR5 } from "./adapters/r5-course";
import { normalizeEmittedSemanticMarkers, projectNativeR5Course, projectNativeR5Administration } from "./adapters/r5-course";
import { formatCanonicalCourse as formatNativeCourse, formatCanonicalAdministration as formatNativeAdministration, prefersSourceInstruction,
  joinGeneratedClauses, appendMedicationConditionText, appendMedicationExcludedDatesText,
  appendMedicationExcludedWeekdaysText, unevaluatedExpressionText,
  defaultAmountRoleWording, rateRangePreview, formatDoseLimits, independentTimingDisplay } from "./canonical/format-course";
import { administrationFromClause, courseFromAdministrations, courseFromParallel, courseFromPartialParallel, clauseForAdministration } from "./canonical/compile";
import { courseFromR6, courseToR6, projectFreshlyCompiledCourseToR6, administrationToR5, rangeFromFhir, unchangedR6SourceDisplay, isR6DosageInstruction } from "./adapters/canonical-course";
import type { CanonicalCourse, CanonicalAdministration, CanonicalDoseLimit } from "./canonical/course";
import { administrationHasAmountFacts, hasAmountRole } from "./canonical/course";
import { getDoseQuantityUnit } from "./maps";
/** Replacement wording replays alone only while its clinical projection agrees.
 * Structured edits own current directions; explicitly replaced prose can be
 * shown separately in roundtrip mode without certifying its clinical meaning. */
function sourceDisplayEdit(dosage: FhirDosage): boolean | string | { authored: string } {
  // Parser rows are immutable by caller contract. Fresh external submissions
  // have no identity marker and verify their supplied fields below.
  if (getFreshDoseSource(dosage)) return false;
  const originalText = getDosageSourceTextFingerprint(dosage);
  const textChanged = originalText !== undefined && originalText !== dosageTextFingerprint(dosage);
  const matches = dosageMatchesSavedProjection(dosage);
  if (textChanged) return dosage.text?.trim()
    ? matches === true ? dosage.text : { authored: dosage.text }
    : true;
  // Without a saved agreement, narrative is original wording rather than
  // authority for any live clinical field. Both public preview paths share
  // this decision and the native renderer retains the authored wording.
  if (matches === undefined && dosage.text?.trim()) return { authored: dosage.text };
  return matches === false;
}

/** Source wording is authoritative only when the live dose still matches its
 * original source. Direct parser rows carry ownership flags; serialized
 * R5 rows use their existing persisted edit fingerprint. A failed match must
 * override stale lexical evidence retained in a deserialized grammar graph. */
function markOriginalGraphSource(
  dosage: FhirDosage,
  clause: CanonicalSigClause,
  options: FormatOptions | undefined,
  sourceOwnershipRead = false
): void {
  if (!clause.instructionGraph) return;
  const fresh = getFreshDoseSource(dosage);
  if (fresh) {
    clause.sourceHasStructuredClocks = fresh.clocks;
    clause.sourceHasStructuredEvents = fresh.events;
    clause.sourceHasStructuredSite = fresh.site;
  } else if (!sourceOwnershipRead &&
      (clause.sourceHasStructuredClocks === undefined || clause.sourceHasStructuredEvents === undefined ||
        clause.sourceHasStructuredSite === undefined)) {
    // Native import owns absent evidence too; only the direct R5 path needs
    // this lookup after clause projection.
    const sourceOwnership = getDosageSourceOwnership(dosage);
    if (sourceOwnership?.clocks !== undefined) clause.sourceHasStructuredClocks = sourceOwnership.clocks;
    if (sourceOwnership?.events !== undefined) clause.sourceHasStructuredEvents = sourceOwnership.events;
    if (sourceOwnership?.site !== undefined) clause.sourceHasStructuredSite = sourceOwnership.site;
  }
  if (options?.realizationMode !== "roundtrip" && clause.dose) return;
  const verified = fresh && !fresh.defaulted ? true : dosageMatchesSavedProjection(dosage) === true;
  // A matching dose cannot revive source text that the native import has
  // already rejected, including an explicit text clear.
  clause.sourceProjectionVerified = clause.sourceProjectionVerified !== false && verified;
  if (clause.dose) clause.dose.sourceDoseVerified = verified;
}

/** Internal native import/projection helpers. Existing .fhir / .fhirNext fields retain
 * their established versions; canonical is the internal source of meaning. */
export type { CanonicalCourse, CanonicalStage, CanonicalAdministration,
  CanonicalRecurrence, CanonicalTiming, CanonicalBoundary, CanonicalAmount,
  CanonicalDoseLimit, CanonicalMeasure, CanonicalRange, CanonicalRatio,
  CanonicalScheduleInput, CanonicalSupplyOptions } from "./canonical/course";
export { importCanonicalCourse } from "./adapters/canonical-course";
export { compareDosages, areDosagesEquivalent } from "./canonical/dosage-agreement";
export type { DosageComparisonInput, DosageComparisonMode, DosageComparisonOptions,
  DosageComparisonPolicy, DosageComparisonResult, DosageDifference } from "./canonical/dosage-agreement";
export { combineMultilingualDosages } from "./combine-multilingual-dosages";
export { hasUntranslatedText } from "./untranslated-text";
export type {
  CombineMultilingualDosagesOptions, CombineMultilingualDosagesResult, MultilingualDosageConflict, MultilingualDosageInput
} from "./combine-multilingual-dosages";
export {
  FHIR_LANGUAGE_EXTENSION_URL, FHIR_TRANSLATION_EXTENSION_URL, getPrimitiveLanguage,
  getPrimitiveTranslation, getPrimitiveTranslations, withPrimitiveLanguage, withPrimitiveTranslation
} from "./fhir-translations";
/** Apply the same normalized default as the other public formatting entry points. */
export function formatCanonicalAdministration(
  administration: CanonicalAdministration,
  style: "short" | "long" = "long",
  options?: FormatOptions,
  compiled?: ReadonlyMap<CanonicalAdministration, CanonicalSigClause>,
  authored?: Parameters<typeof formatNativeAdministration>[4],
  stageSafety?: Parameters<typeof formatNativeAdministration>[5]
): string {
  return formatNativeAdministration(administration, style, defaultFormatOptions(options), compiled, authored, stageSafety);
}
/** Select current header wording at the same public boundary for native and raw R6 inputs. */
function selectedCourseHeaderTranslation(primitive: FhirR6PrimitiveElement | undefined, options?: FormatOptions): string | undefined {
  if (!primitive) return undefined;
  for (const locale of [options?.i18n?.locale, options?.i18n?.inherit, options?.locale]) {
    if (!locale) continue;
    const translated = getPrimitiveTranslation(primitive, locale);
    if (translated) return translated;
  }
  return getPrimitiveTranslation(primitive, resolveSigLocalization(options?.locale, options?.i18n)?.locale);
}
/** Decode interchange annotations at the public boundary; native composition
 * receives only the selected authored display text and retains the source. */
export function formatCanonicalCourse(
  course: CanonicalCourse,
  style: "short" | "long" = "long",
  options?: FormatBatchOptions,
  compiled?: ReadonlyMap<CanonicalAdministration, CanonicalSigClause>,
  authored?: Parameters<typeof formatNativeCourse>[4]
): string {
  const translated = selectedCourseHeaderTranslation(
    course.provenance?.data._renderedInstruction as FhirR6PrimitiveElement | undefined, options);
  if (translated) {
    authored ??= { text: course.instruction ?? "", rendered: false };
    authored.displayText = translated;
  }
  return formatNativeCourse(course, style, defaultFormatOptions(options), compiled, authored);
}

export function projectCanonicalCourse(course: CanonicalCourse, options?: ParseOptions): {
  fhir: FhirDosage[]; fhirNext: FhirR6DosageInstruction
} {
  const fhirNext = courseToR6(course, {
    bodySitePostcoordination: options?.bodySitePostcoordination,
    includeTranslationExtensions: Boolean(options?.locale || options?.i18n)
  });
  return { fhir: projectNativeR5Course(course, {
    bodySitePostcoordination: options?.bodySitePostcoordination,
    includeTranslationExtensions: Boolean(options?.locale || options?.i18n)
  }).dosages, fhirNext };
}

import {
  toFhirR5Dosages as toFhirR5DosagesInternal, toEzDosages,
  assertCurrentR6DosageInstruction,
  withDosageEditProvenance,
  dosageMatchesSavedProjection, markFreshDoseSource, getFreshDoseSource,
  getDosageSourceTextAgreement, isRenderedInstructionMarker,
  getDosageSourceOwnership,
  getDosageSourceTextFingerprint, dosageTextFingerprint,
  DOSAGE_DETAILS_R5_URL, DOSAGE_CONDITION_R5_URL, PARALLEL_COMPONENT_PHASE_ORIGIN_URL, R5_EXPRESSION_SLOT_SOURCE_URL,
  DOSAGE_EXCLUDED_DATES_R5_URL, DOSAGE_EXCLUDED_WEEKDAYS_R5_URL,
  getDosageAlternativeChoice,
  getDosageCondition, getDosageExcludedDates, getDosageExcludedWeekdays
} from "./dosage-course";
import {
  buildCanonicalParallelRegimen
} from "./regimen/parallel-course";
import {
  eventAlternativeScheduleProjections
} from "./event-alternatives";
import { getQuantityComparator, retainedTextLimit } from "./fhir-quantity-operator";
import type { BoundaryPlan } from "./hpsg/signature";
import { createBoundaryPlan, takeBoundaryParsedState } from "./regimen/planner";
import {
  buildRegimenGraph, regimenMemberSequences,
  type RegimenGraph
} from "./regimen/regimen";
import {
  administrationTargetProjections, selectedAdministrationTargetIndex,
  cloneSiteRestrictions, projectSequenceEvidence, utteranceProjectionOwners,
  projectAdministrationTargetClauses, projectEventAlternativeClause
} from "./hpsg/projection";
import { formatCanonicalClause, formatNativeCanonicalClause, independentTimingText } from "./format";
import { canonicalWithholdingOccurrence } from "./instruction-graph";
import { derivedTimingCode, preferredPreviewTimingCoding, preferredTimingCoding } from "./timing-summary";
import { canonicalFromFhir, canonicalToFhir, createEmptyCanonicalClause, getTimingSharedCount, INFUSION_CARRIER_VOLUME_EXTENSION_URL,
  conditionAllocationTargetFromExtension } from "./fhir";
import { formatCycleScheduleWarning, resolveSigLocalization, hasClauseFormatOverride, resolveCourseLanguage, type CourseLanguage } from "./i18n";
import { ParserState } from "./parser-state";
import {
  applyPrnReasonCoding,
  applyPrnReasonCodingAsync,
  applySiteCoding,
  applySiteCodingAsync,
  findUnparsedTokenGroups,
  parseClauseState,
  projectSelectedClauseSign,
  tokenize
} from "./parser";
import type { HpsgSigSegment } from "./hpsg/segmenter";
import { cloneBodySiteSpatialRelation } from "./body-site-spatial";
import { cloneExtensions, cloneI18nRecord } from "./fhir-translations";
import { getDoseUnitSemantics, getQuantityDurationUnit } from "./unit-lexicon";
import {
  BodySiteCode,
  FhirDosage,
  FhirQuantity,
  EzDosage,
  FhirR6DosageInstruction,
  FhirR6DosageInstructionInput,
  FormatBatchOptions,
  FormatOptions,
  LintIssue,
  LintBatchResult,
  LintResult,
  ParseBatchResult,
  ParseBatchSegmentMeta,
  ParseOptions,
  ParseResult,
  CanonicalSigClause,
  TextRange
} from "./types";
export {
  TIMING_FREQUENCY_MIN_EXTENSION_URL,
  TIMING_OFFSET_MIN_EXTENSION_URL,
  TIMING_OFFSET_MAX_EXTENSION_URL,
  TIMING_OFFSET_EXACT_EXTENSION_URL,
  TIMING_ACTIVITY_WINDOW_EXTENSION_URL,
  TIMING_OCCURRENCE_CAP_EXTENSION_URL,
  TIMING_EVENT_CALENDAR_SOURCE_EXTENSION_URL,
  PRN_PREDICATE_EXTENSION_URL,
  PRN_TRIGGER_PHASE_EXTENSION_URL,
  INFUSION_CARRIER_MATERIAL_EXTENSION_URL,
  buildInfusionCarrierMaterialStructureDefinition,
  getTimingOccurrenceCap
} from "./fhir";
export { suggestSig } from "./suggest";
export {
  EMA_QUANTITY_COMPARATOR_EXTENSION_URL,
  EMA_QUANTITY_OPERATOR_SYSTEM,
  FHIR_QUANTITY_COMPARATOR_SYSTEM,
  getEmaQuantityComparator
} from "./fhir-quantity-operator";
export { parseInstructionActions } from "./parser";
export { realizeInstructionGraph } from "./instruction-graph";
export { getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "./instruction-locale-providers";
export type {
  InstructionActionLocaleAdapter,
  InstructionActionRealizationInput
} from "./instruction-action-locale-adapter";
export {
  getAdviceLocaleAdapter,
  registerAdviceLocaleAdapter
} from "./advice-locale-adapter";
export type {
  AdviceLocaleAdapter,
  AdviceLocaleRealizationInput
} from "./advice-locale-adapter";
export {
  inferMedicationLocale,
  registerMedicationLocaleDetector
} from "./locale-detection";
export type { MedicationLocaleDetector } from "./locale-detection";
export {
  getMedicationLexerLocalePack,
  listMedicationLocaleLexemes,
  registerMedicationLexerLocalePack
} from "./lexer/locale";
export type {
  MedicationLexerLocalePack,
  MedicationLocaleLexeme
} from "./lexer/locale";
export {
  listMedicationSurfaceSegmenters,
  registerIntlMedicationSurfaceSegmenter,
  registerMedicationSurfaceSegmenter
} from "./lexer/surface-segmenter";
export type {
  MedicationSurfaceSegment,
  MedicationSurfaceSegmenter
} from "./lexer/surface-segmenter";
export {
  getSuggestLocaleAdapter,
  registerSuggestLocaleAdapter
} from "./suggest-locale-adapter";
export type {
  SuggestLocaleAdapter,
  SuggestLocaleLexemeResolver,
  SuggestLocaleUnitRoutePair
} from "./suggest-locale-adapter";
export {
  MEDICATION_INSTRUCTION_ACTION_SYSTEM,
  buildMedicationInstructionActionCodeSystem,
  getMedicationInstructionAction,
  listMedicationInstructionActions,
  resolveMedicationInstructionActionWithCodeFallback as resolveMedicationInstructionAction,
  resolveMedicationInstructionSequenceAction
} from "./instruction-action-terminology";
export type { MedicationInstructionActionCodeSystem } from "./instruction-action-terminology";
export {
  MEDICATION_INSTRUCTION_CONCEPT_SYSTEM,
  buildMedicationInstructionConceptCodeSystem,
  getMedicationInstructionConcept,
  listMedicationInstructionConcepts,
  resolveMedicationInstructionConcept
} from "./instruction-concept-terminology";
export type { MedicationInstructionConceptCodeSystem } from "./instruction-concept-terminology";
export {
  findSymptomDefinitionByCoding,
  listSymptomDefinitions,
  normalizeSymptomKey,
  resolveSymptomDefinition
} from "./symptom-terminology";
export type { SymptomDictionaryEntry } from "./symptom-terminology";
export {
  getAdviceRelationDefinition,
  getBodySiteRelationDefinition,
  getBodySiteRelationRealization,
  listAdviceRelationDefinitions,
  listBodySiteRelationDefinitions,
  localizeAdviceRelation,
  normalizeBodySiteRelation,
  resolveActionRelationSurface,
  resolveAdviceRelationSurface
} from "./relation-terminology";
export type {
  AdviceRelationDefinition,
  AdviceRelationGrammarFeatures,
  BodySiteLocativeRelation,
  BodySiteRelationDefinition,
  BodySiteRelationGrammarFeatures,
  BodySiteRelationRealization,
  RelationLocaleLexeme
} from "./relation-terminology";
export {
  MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL,
  buildInstructionGraphExtension,
  parseInstructionGraphExtension
} from "./instruction-graph-fhir";
export * from "./types";
export { nextDueDoses, nextDueDosesDetailed, calculateTotalUnits, MedicationQuantityCalculationError } from "./schedule";
export {
  toDosageDetails, toEzDosages, fromDosageDetails, projectEditableR5Course,
  getDosageCondition, setDosageCondition,
  getDosageExcludedDates, setDosageExcludedDates,
  getDosageExcludedWeekdays, setDosageExcludedWeekdays,
  DOSAGE_CONDITION_R5_URL, DOSAGE_EXCLUDED_DATES_R5_URL,
  DOSAGE_EXCLUDED_WEEKDAYS_R5_URL, DOSAGE_DETAILS_R5_URL,
  DOSAGE_ALTERNATIVE_CHOICE_URL, getDosageAlternativeChoice,
  setDosageAlternativeChoice, buildDosageAlternativeChoiceStructureDefinition
} from "./dosage-course";
export type { DosageAlternativeChoice } from "./dosage-course";
export { evaluateMedicationCondition } from "./medication-condition";
export { parseStrength, parseStrengthIntoRatio, parseStrengthComponents } from "./utils/strength";
export {
  getDoseUnitApproximation,
  getDoseUnitKind,
  getDoseUnitSemantics,
  listDoseUnitTerminology
} from "./unit-lexicon";
export {
  buildBodySiteTopographicalModifierCoding,
  getBodySiteCode,
  getBodySiteCodeAsync,
  getBodySiteText,
  getBodySiteTextAsync,
  listSupportedBodySiteGrammar,
  listSupportedBodySiteText,
  lookupBodySite,
  lookupBodySiteAsync,
  suggestBodySiteText,
  suggestBodySites
} from "./body-site-lookup";
export type {
  BodySiteGrammarVocabulary,
  BodySiteLookupOptions,
  BodySiteLookupRequest,
  BodySiteLookupResult,
  BodySiteResolver,
  BodySiteTextLookupRequest,
  BodySiteTextOptions,
  BodySiteTextResolver,
  BodySiteVocabularyOptions
} from "./body-site-lookup";
export {
  BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL,
  buildBodySiteAdministrationTargetCountExtension,
  getBodySiteAdministrationTargetCount,
  parseBodySiteAdministrationTargetCountExtension
} from "./body-site-target";
export {
  BODY_SITE_SPATIAL_RELATION_EXTENSION_URL,
  buildBodySiteSpatialRelationExtension,
  buildBodySiteSpatialRelationExtensions,
  cloneBodySiteSpatialRelation,
  parseBodySiteSpatialRelationExtension
} from "./body-site-spatial";
export {
  SNOMED_CT_FINDING_SITE_ATTRIBUTE_CODE,
  SNOMED_CT_FINDING_SITE_ATTRIBUTE_DISPLAY,
  SNOMED_CT_BILATERAL_QUALIFIER_CODE,
  SNOMED_CT_BILATERAL_QUALIFIER_DISPLAY,
  SNOMED_CT_LATERALITY_ATTRIBUTE_CODE,
  SNOMED_CT_LATERALITY_ATTRIBUTE_DISPLAY,
  SNOMED_CT_LEFT_QUALIFIER_CODE,
  SNOMED_CT_LEFT_QUALIFIER_DISPLAY,
  SNOMED_CT_RIGHT_QUALIFIER_CODE,
  SNOMED_CT_RIGHT_QUALIFIER_DISPLAY,
  SNOMED_CT_TOPOGRAPHICAL_MODIFIER_CODE,
  SNOMED_CT_TOPOGRAPHICAL_MODIFIER_DISPLAY,
  SNOMED_SYSTEM
} from "./snomed";
export {
  buildSnomedBodySiteLateralityPostcoordinationCode,
  buildSnomedBodySiteTopographicalModifierPostcoordinationCode,
  buildSnomedFindingSiteCoding,
  buildSnomedFindingSitePostcoordinationCode,
  hasSnomedBodySiteLateralityPostcoordination,
  hasSnomedFindingSitePostcoordination,
  hasSnomedTopographicalModifierPostcoordination,
  parseSnomedBodySiteLateralityPostcoordinationCode,
  parseSnomedBodySiteTopographicalModifierPostcoordinationCode,
  parseSnomedFindingSitePostcoordinationCode
} from "./snomed-postcoordination";
export {
  getRegisteredSigLocalizations,
  registerSigLocalization,
  resolveSigLocalization,
  resolveSigTranslation
} from "./i18n";
export type {
  CourseLanguage,
  SigLocalization,
  SigLocalizationConfig,
  SigTranslation,
  SigTranslationConfig
} from "./i18n";
export {
  findMedicationDateListSpans,
  listMedicationDateResolvers,
  parseMedicationDateListAt,
  registerMedicationDateResolver
} from "./date-interpretation";
export {
  DEFAULT_BODY_SITE_SNOMED,
  DEFAULT_BODY_SITE_SNOMED_SOURCE,
  DEFAULT_ROUTE_SYNONYMS,
  DEFAULT_UNIT_BY_ROUTE,
  KNOWN_DOSAGE_FORMS_TO_DOSE
} from './maps';

/** Raw segment and link views are projections of the selected whole-input mother. */
function selectedSourceSegments(plan: BoundaryPlan, input: string): HpsgSigSegment[] {
  const utterance = plan.selectedHpsgSign?.synsem.cont.utterance;
  if (!utterance || utterance.pending) return plan.segments;
  plan.segments = utterance.members.map(member => ({ ...member.sourceRange,
    text: input.slice(member.sourceRange.start, member.sourceRange.end) }));
  plan.relations = utterance.links.map(link => ({ from: link.from, to: link.to,
    kind: link.kind,
    connectorKind: link.kind === "alternative" ? "disjunction" : link.kind === "coordination" ? "conjunction" : "unknown",
    rule: "hpsg.phrase.utterance", range: link.sourceRange }));
  return plan.segments;
}

function toSegmentMeta(segments: HpsgSigSegment[]): ParseBatchSegmentMeta[] {
  return segments.map((segment, index) => ({
    index,
    text: segment.text,
    range: { start: segment.start, end: segment.end }
  }));
}

function collectCanonicalClauses(results: ParseResult[]): ParseResult["meta"]["canonical"]["clauses"] {
  const clauses: ParseResult["meta"]["canonical"]["clauses"] = [];
  for (const result of results) {
    clauses.push(...result.meta.canonical.clauses);
  }
  return clauses;
}

/** Prefer exact source wording for rich R6 course fields when it is available. */
/** R5 maximum-dose fields have no lossless canonical text realizer yet. */
function hasMaximumDoseForDisplay(dosage: FhirDosage): boolean {
  return Boolean(
    dosage.maxDosePerPeriod?.length ||
    dosage.maxDosePerAdministration ||
    dosage.maxDosePerLifetime
  );
}

/** The public strict R5 converter must carry the same in-memory FHIR contract
 * as parseSig().fhir; callers need not JSON-serialize before schema validation.
 * @param input Structured R6 course or existing R5/Ez dosage rows.
 * @param course Optional typed course metadata when inputs are flat rows.
 */
export function toFhirR5Dosages(
  input: Parameters<typeof toFhirR5DosagesInternal>[0],
  course?: Parameters<typeof toFhirR5DosagesInternal>[1]
): FhirDosage[] {
  return normalizeEmittedSemanticMarkers(toFhirR5DosagesInternal(input, course));
}

/** One whole-course public result, independent of the number of parsed clauses. */
function buildWholeCourseResult(
  input: string,
  results: ParseResult[],
  primary: ParseResult,
  segments: HpsgSigSegment[],
  regimenGraph: RegimenGraph,
  options?: ParseOptions,
  parallel?: { canonical: CanonicalCourse }
): ParseBatchResult {
  const typedRepeatCycle = regimenGraph.repeatCycle ? { ...regimenGraph.repeatCycle } : undefined;
  // Parallel courses already own complete native administrations. Do not
  // compile a second standalone dosage model for each raw diagnostic item.
  const administrations = parallel ? [] : results.map(item => item.meta.canonical.administration!);
  const canonical = parallel?.canonical ?? courseFromAdministrations(
    administrations, input, typedRepeatCycle, regimenGraph.repeatCount);
  if (parallel) {
    if (typedRepeatCycle) canonical.cycleInterval = typedRepeatCycle;
    if (regimenGraph.repeatCount !== undefined)
      canonical.cycleCount = regimenGraph.repeatCount;
  }
  const warnings = new Set<string>();
  const consumedTokens: string[] = [];
  const leftovers: string[] = [];
  const knownLeftovers=new Set<string>();
  let retainedSource = true;
  for (const item of results) {
    for (const warning of item.warnings) warnings.add(warning);
    consumedTokens.push(...item.meta.consumedTokens);
    if (item.meta.leftoverText) {
      if (!knownLeftovers.has(item.meta.leftoverText)) {
        knownLeftovers.add(item.meta.leftoverText);leftovers.push(item.meta.leftoverText);
      }
      if (!item.meta.canonical.clauses.every(clause => clause.leftovers.every(leftover =>
        clause.instructionGraph?.opaqueSpans?.some(opaque =>
          opaque.start === leftover.start && opaque.end === leftover.end &&
          opaque.text === leftover.text)))) retainedSource = false;
    }
  }
  // The parsed batch owns its selected source and exact retained opaque spans.
  // Local origin does not assert that another representation can regenerate a
  // rich source-authoritative header without its original directions.
  if (consumedTokens.length && retainedSource) {
    canonical.provenance = { format: "syntax", data: {} };
    if (!leftovers.length && !prefersSourceInstruction(canonical))
      canonical.provenance.sourceTextAgreed = true;
  }
  const fhirNext = projectFreshlyCompiledCourseToR6(canonical, {
    bodySitePostcoordination: options?.bodySitePostcoordination,
    includeTranslationExtensions: Boolean(options?.locale || options?.i18n)
  });
  // The established editable R5 persistence contract is an OUTPUT adapter.
  // Neither canonical course construction nor native execution consumes it.
  const nativeR5Metadata = !parallel && canonical.stages.some(stage => stage.start || stage.end || stage.count !== undefined ||
    stage.administrations.some(a => a.phaseStart || a.phaseEnd || a.phaseOrigin || a.anchoredLength ||
      a.syntax?.schedule?.maxDosePerAdministration?.length ||
      a.schedule?.recurrence?.calendarWindow?.end !== a.syntax?.schedule?.boundsEnd));
  const courseProjection = typedRepeatCycle || nativeR5Metadata || parallel
    ? projectNativeR5Course(canonical, {
      bodySitePostcoordination:options?.bodySitePostcoordination,
      includeTranslationExtensions:Boolean(options?.locale||options?.i18n)
    }, true, true, false) : undefined;
  const projectedFhir = courseProjection?.dosages ?? toEzDosages(results.map(item => item.fhir));
  // The same JSON-compatible structural bridge serves both public routes:
  // parser FHIR rows and callers using strict toFhirR5Dosages directly.
  const sourceAgreement = !hasClauseFormatOverride(resolveSigLocalization(options?.locale, options?.i18n), "long");
  // The current source header stays parser-owned when a callback supplies
  // independent member wording, as in the fresh native R6 projection above.
  const fhir = withDosageEditProvenance(normalizeEmittedSemanticMarkers(projectedFhir), input,
    sourceAgreement, undefined, !sourceAgreement);
  // Realize ordinary multi-clause courses afresh. Rich R6 courses prefer the
  // exact source wording when available, while their structured data remains primary.
  // This parser-owned display policy calls the native renderer directly; the
  // public formatter separately defaults independent requests to normalized.
  // The local row carries the duration but the stage owns the
  // treatment day. Keep the latter even with a single administration.
  const localDisplay = results.length === 1 && canonical.stages[0]?.start?.anchor !== "treatment-day-start";
  const displayCourse = results.length > 1 && !prefersSourceInstruction(canonical)
    ? { ...canonical, instruction: undefined } : canonical;
  return {
    input,
    count: results.length,
    items: results,
    fhir,
    fhirNext,
    ...(parallel ? { course: courseProjection!.course } : {}),
    shortText: localDisplay ? primary.shortText : formatNativeCourse(displayCourse, "short", options),
    longText: localDisplay ? primary.longText : formatNativeCourse(displayCourse, "long", options),
    warnings: [...warnings],
    meta: {
      ...primary.meta,
      consumedTokens,
      leftoverText: leftovers.length ? leftovers.join(" ") : undefined,
      canonical: {
        clauses: results.length
          ? collectCanonicalClauses(results)
          : primary.meta.canonical.clauses,
        course: canonical
      },
      segments: toSegmentMeta(segments)
    }
  };
}

/** Project selected clause daughters in their original document coordinates. */
function* iterateCoordinatedSegmentStates(
  input: string, options: ParseOptions | undefined, boundaryPlan: BoundaryPlan,
  segments: HpsgSigSegment[]
): Generator<ParserState> {
  const whole = takeBoundaryParsedState(boundaryPlan, 0, input.length, input);
  if (!whole) return;
  const selected = selectedUtteranceClauseSigns(boundaryPlan.selectedHpsgSign);
  if (!selected) { yield whole; return; }
  const sourceTokens = selected.map(() => [] as ParserState["tokens"]);
  const utterance = boundaryPlan.selectedHpsgSign!.synsem.cont.utterance!;
  const members = utterance.members, sources = utteranceProjectionOwners(utterance);
  // Scope depends on the actual bound frame or Amount, not just the
  // rendered dose. Read shared projection facts once across all siblings.
  type Member = (typeof members)[number];
  const transfers = new Map<object, Member | null>();
  const recipients = new Map<object, Map<string, string | null>>();
  function recipientKey(site: NonNullable<Member["synsem"]["valence"]["site"]>) {
    // Two numeric coordinates precede the unmodified system identifier.
    // The empty system is distinct from an absent one.
    const { start, end } = site.range!;
    const system = site.coding!.system;
    return start + "/" + end + (system == null ? "" : "/" + system);
  }
  for (const member of members) {
    const dose = member.synsem.head.dose, binding = dose?.actionBinding;
    if (!dose || !binding) continue;
    if (whole.locativeDaughters) {
      const prior = transfers.get(binding.frame);
      transfers.set(binding.frame, prior === undefined || prior === member ? member : null);
    }
    const site = member.synsem.valence.site;
    if (!site?.coding?.code || !site.range) continue;
    let row = recipients.get(dose);
    if (!row) recipients.set(dose, row = new Map());
    const key = recipientKey(site), code = row.get(key);
    row.set(key, code === undefined || code === site.coding.code ? site.coding.code : null);
  }
  const authored = members.map((member, index) => member.authored === false ? -1 : index).filter(index => index >= 0);
  // An instruction graph retains the complete utterance for source spans.
  // Distinct selected Amounts belong to separate authored administrations.
  // Fused timing daughters still contribute only one member here.
  const firstMeasured = authored.find(index => members[index].synsem.head.dose);
  const independentAmounts = firstMeasured !== undefined && authored.some(index => {
    const dose = members[index].synsem.head.dose;
    return dose && dose !== members[firstMeasured].synsem.head.dose;
  });
  const consumed = new Set(boundaryPlan.selectedHpsgSign!.consumedTokenIndices);
  let owner = 0, localIndices: Set<number> | undefined;
  for (const token of whole.tokens) {
    // The authored cursor only advances. Index this member's selected
    // support once, retaining the whole stream's original token order.
    while (owner + 1 < authored.length && segments[authored[owner + 1]].start <= token.sourceStart) {
      owner++;
      localIndices = undefined;
    }
    const index = authored[owner];
    // Whole-utterance connectors and other members are already represented by their selected owners.
    // Retain this member's selected tokens, including any unresolved clinical source.
    const local = token.sourceEnd <= segments[index].end &&
      (localIndices ??= new Set(selected[index].consumedTokenIndices)).has(token.index);
    if (local || !consumed.has(token.index)) sourceTokens[index].push(token);
  }
  for (let index = 0; index < selected.length; index++) {
    const segment = segments[index];
    const state = projectSelectedClauseSign(input, whole.tokens, selected[index], options,
      { start: segment.start, end: segment.end }, sourceTokens[index], sources?.repeats?.get(index), sources?.care?.get(index));
    if (sources?.owners) projectSequenceEvidence(selected[index], state.primaryClause, sources.owners);
    const member = members[index];
    const selectedSite = member.synsem.valence.site, selectedDose = member.synsem.head.dose;
    // A shared measured transfer already selected its Destination as
    // an argument. Its projected applications only own their Site lookups.
    if (whole.locativeDaughters && selectedDose?.actionBinding?.preparation &&
        transfers.get(selectedDose.actionBinding.frame) === member)
      state.locativeDaughters = whole.locativeDaughters;
    if (independentAmounts && selectedDose && state.primaryClause.instructionGraph)
      state.primaryClause.instructionGraph.sourceProjectionVerified = false;
    // A shared condition can extend one member's source envelope across
    // a sibling. Its complete text cannot be replayed as the first dose alone.
    const following = members[index + 1];
    if (selectedDose && member.synsem.cont.clinicalAdjunct?.condition &&
        following?.synsem.head.dose && following.synsem.head.dose !== selectedDose &&
        following.authored !== false && segment.start < segments[index + 1].start &&
        segments[index + 1].start < segment.end)
      for (const clause of state.clauses) clause.sourceProjectionVerified = false;
    // Distinct recipients of one actual bound Amount retain the same authored
    // Site range. Its complete source cannot stand for either individual row.
    if (selectedDose?.actionBinding && selectedSite?.coding?.code && selectedSite.range &&
        recipients.get(selectedDose)?.get(recipientKey(selectedSite)) === null)
      for (const clause of state.clauses) clause.sourceProjectionVerified = false;
    if (member.allowance) for (const clause of state.clauses) {
      (clause.schedule ??= {}).sharedCount = member.allowance;
      // One selected view of a shared Clock daughter cannot replay the
      // complete authored clock list as its individual row's source.
      if (member.allowance.sameAdministration && selected[index].synsem.valence.temporal?.clocks?.some(clock =>
        clock.selectedScope === "administration" && clock.values.some(value =>
          selected[index].synsem.head.schedule?.timeOfDay?.indexOf(value) === -1)))
        clause.sourceProjectionVerified = false;
    }
    if (member.authored === false) state.selectedSourceClauses = [];
    else if (member.daughters) {
      state.selectedSourceClauses = [];
      for (const daughter of member.daughters) state.selectedSourceClauses.push(...
        projectSelectedClauseSign(input, whole.tokens, memberSigns.get(daughter)!, options, daughter.sourceRange).clauses);
    }
    yield state;
  }
}


function expandRegimenGraphMembers(
  graph: ReturnType<typeof buildRegimenGraph>,
  projectionCounts: readonly number[]
): ReturnType<typeof buildRegimenGraph> {
  const projectedIndices: number[][] = [];
  let next = 0;
  for (const count of projectionCounts) {
    const indices: number[] = [];
    for (let offset = 0; offset < count; offset += 1) indices.push(next++);
    projectedIndices.push(indices);
  }
  return {
    ...graph,
    phases: graph.phases.map((phase) => {
      const members: number[] = [];
      for (const member of phase.members) members.push(...(projectedIndices[member] ?? []));
      return { ...phase, members };
    }),
    sequences: graph.sequences.map((edge) => ({ ...edge }))
  };
}

interface CanonicalMemberProjection {
  clauses: CanonicalSigClause[];
  choice?: CanonicalAdministration["choice"];
}

/** Expand typed sites and event alternatives once, before either course owner. */
function projectCanonicalMembers(
  state: ParserState,
  choice?: CanonicalAdministration["choice"],
  sourceMember = 0, sourceAdministration = sourceMember
): CanonicalMemberProjection[] {
  const targets = administrationTargetProjections(state.clauses);
  const selected = state.eventAlternativeProjection;
  const schedule = state.primaryClause.schedule;
  const alternatives = !selected && schedule?.eventAlternatives?.length ? eventAlternativeScheduleProjections(schedule,
    `event-count:${sourceAdministration + 1}`, selectedAdministrationTargetIndex(state.primaryClause),
    state.primaryClause.prn?.enabled === true) : undefined;
  const projections: CanonicalMemberProjection[] = [];
  for (let index = 0; index < (alternatives?.length || 1); index++) {
    const alternative = alternatives?.[index];
    const alternativeIndex = selected ? selected.alternativeIndex : alternative?.alternativeIndex;
    // Independent positions remain concurrent within the parent choice; only
    // the selected event daughter acquires its nested event-choice membership.
    const eventChoice = alternativeIndex !== undefined ? {
      groupId: "event-choice-" + (sourceMember + 1),
      branchId: "branch-" + (alternativeIndex + 1)
    } : undefined;
    const membership = choice && eventChoice
      ? { ...choice, nested: eventChoice } : eventChoice ?? choice;
    const clauses = alternative ? state.clauses.map(clause => clause.schedule?.eventAlternatives
      ? { ...projectEventAlternativeClause(state, clause, alternativeIndex),
        schedule: { ...clause.schedule, ...alternative.schedule,
        count: alternative.schedule.count, countMax: alternative.schedule.countMax } }
      : clause) : choice && state.selectedEventConstituents?.length
        ? state.clauses.map(clause => projectEventAlternativeClause(state, clause, undefined, choice)) : state.clauses;
    for (const target of targets) {
      // Apply anatomical identity after timing projection so each independently
      // authored site keeps its own allowance while its timing daughters share it.
      projections.push({ clauses: projectAdministrationTargetClauses(clauses, target), choice: membership });
    }
  }
  return projections;
}

/** A shared coordination copies the alternative array while retaining its
 * immutable selected daughters. Equal independently authored choices keep
 * distinct daughter identities and therefore remain independent. */
function projectCanonicalBatchMembers(
  states: readonly ParserState[],
  choices?: readonly CanonicalAdministration["choice"][]
): CanonicalMemberProjection[][] {
  let sourceChoices: WeakMap<object, number> | undefined;
  return states.map((state, index) => {
    const sourceChoice = state.eventAlternativeProjection?.source ?? state.eventAlternativeSource ??
      state.primaryClause.schedule?.eventAlternatives?.[0];
    let sourceMember = index;
    if (sourceChoice && states.length > 1) {
      sourceChoices ??= new WeakMap();
      const prior = sourceChoices.get(sourceChoice);
      if (prior === undefined) sourceChoices.set(sourceChoice, index);
      else sourceMember = prior;
    }
    return projectCanonicalMembers(state, choices?.[index], sourceMember, index);
  });
}

/**
 * Parallel-course construction consumes the same projected canonical HPSG
 * members as standalone results, with a matching expanded regimen graph.
 */
function prepareCanonicalParallel(
  states: readonly ParserState[],
  segments: HpsgSigSegment[],
  plan: BoundaryPlan,
  graph: ReturnType<typeof buildRegimenGraph>,
  projections: readonly (readonly CanonicalMemberProjection[])[]
) {
  if (graph.phases.length < 2 || !plan.relations.some(edge => edge.kind === 'independent') ||
      !graph.sequences.length && !graph.phases.some(phase => phase.repeatCycle)) {
    return { kind: 'not-parallel' as const };
  }
  const clauses: CanonicalSigClause[] = [];
  const projectedSegments: HpsgSigSegment[] = [];
  const projectedChoices: Array<CanonicalAdministration["choice"]> = [];
  let memberStarts: Array<ParserState["relativePhaseStart"]> | undefined;
  const counts: number[] = [];
  for (let index = 0; index < states.length; index++) {
    const state = states[index];
    const members = projections[index];
    counts.push(members.length);
    for (const member of members) {
      if (state.relativePhaseStart) (memberStarts ??= [])[clauses.length] = state.relativePhaseStart;
      clauses.push(getPrimaryClause(member.clauses, state.input));
      projectedSegments.push(segments[index]);
      projectedChoices.push(member.choice);
    }
  }
  return buildCanonicalParallelRegimen(
    clauses, projectedSegments, plan, expandRegimenGraphMembers(graph, counts),
    projectedChoices.some(choice => choice) ? projectedChoices : undefined, memberStarts
  );
}


/** Compose already interpreted segments once, before any FHIR lowering.
 * Sync, async and lint consumers share exactly the same semantic orchestration.
 * @param input Original instruction for source-span provenance.
 * @param boundaryPlan Typed constituent/boundary ownership.
 * @param segments Segment views selected by the boundary planner.
 * @param states Clause states after the caller's terminology resolvers complete.
 */
function composeParsedStates(
  input: string, boundaryPlan: BoundaryPlan,
  segments: HpsgSigSegment[], states: ParserState[],
  options?: ParseOptions
) {
  for (let index = 0; index < states.length; index++)
    for (const clause of states[index].clauses)
      bindAuthoredInstructionOccurrences(clause, 0);
  const regimenGraph = buildRegimenGraph(boundaryPlan, segments, states);
  return { regimenGraph, outputStates: states, outputSegments: segments,
    outputRegimenGraph: regimenGraph, phaseSequences: regimenMemberSequences(regimenGraph),
    coordinationScopes: undefined };
}

/** Resolve typed alternative edges once, before administration projection.
 * Several targets of the same source branch retain one option. */
function regimenAlternativeMembership(
  plan: BoundaryPlan, _segments: HpsgSigSegment[], _scopes?: undefined
): Array<CanonicalAdministration["choice"]> | undefined {
  const members = plan.selectedHpsgSign?.synsem.cont.utterance?.members;
  return members?.some(member => member.choice) ? members.map(member => member.choice) : undefined;
}

/** Lower the common sync/async result after terminology resolution.
 * @param input Original clinician instruction.
 * @param options Terminology and rendering options.
 * @param boundaryPlan Completed typed boundary plan.
 * @param segments Ordered parsed segments.
 * @param states Resolved clause states; never parsed again here.
 */
function finishParsedBatch(
  input: string, options: ParseOptions | undefined, boundaryPlan: BoundaryPlan,
  segments: HpsgSigSegment[], states: ParserState[]
): ParseBatchResult {
  const { regimenGraph, outputStates, outputSegments, outputRegimenGraph, phaseSequences, coordinationScopes } =
    composeParsedStates(input, boundaryPlan, segments, states, options);
  const alternativeChoices = regimenAlternativeMembership(boundaryPlan, outputSegments, coordinationScopes);
  const memberProjections = projectCanonicalBatchMembers(outputStates, alternativeChoices);
  const canonicalParallel = prepareCanonicalParallel(outputStates, outputSegments, boundaryPlan, outputRegimenGraph, memberProjections);
  const hasParallel = canonicalParallel.kind === "resolved" ||
    canonicalParallel.kind === "unresolved" && Boolean(canonicalParallel.tracks);
  const rawResults: ParseResult[] = [];

  for (let index = 0; index < outputSegments.length; index += 1) {
    const projected = buildParseResults(outputStates[index], options, phaseSequences[index],
      !hasParallel, memberProjections[index]);
    rawResults.push(...projected);
  }

  // Complete native clinical meaning before any course-level projection.
  // The whole-course result builder serializes the selected course.
  const nativeDefaultText = hasParallel &&
    !hasClauseFormatOverride(resolveSigLocalization(options?.locale, options?.i18n), "long");
  const parallel = canonicalParallel.kind === "resolved"
    ? courseFromParallel(canonicalParallel, rawResults.map(result => result.longText), input, nativeDefaultText)
    : canonicalParallel.kind === "unresolved" && canonicalParallel.tracks
      ? courseFromPartialParallel(canonicalParallel, rawResults.map(result => result.longText), input, nativeDefaultText)
      : undefined;
  if (parallel) {
    for (const stage of parallel.stages) for (const administration of stage.administrations) {
      const member = administration.sourceMember;
      if (member === undefined) continue;
      const choice = rawResults[member]?.meta.canonical.administration?.choice;
      if (choice) administration.choice = choice;
    }
  }
  for (const result of rawResults) completeLookupSources(result, input);

  const results = rawResults;
  const primary = resolvePrimaryParseResult(results, input, options);
  const authored = selectedUtteranceSourceMembers(boundaryPlan.selectedHpsgSign);
  const sourceSegments = authored ? authored.map(member => ({ ...member.sourceRange,
    text: input.slice(member.sourceRange.start, member.sourceRange.end) })) : segments;
  return buildWholeCourseResult(input, results, primary, sourceSegments, regimenGraph, options,
    parallel ? { canonical: parallel } : undefined);
}

/** A measured transfer and its application can share a single dosage.
 * The earlier unresolved Destination still selects its lexical lookup.
 * A terminology resolution for that vessel has no patient Site valence. */
function transferLookupState(state: ParserState): ParserState | undefined {
  if (!state.locativeDaughters) return;
  const s = state.selectedHpsgSign?.synsem, site = s?.valence.site, binding = s?.head.dose?.actionBinding;
  if (!site?.treatmentLocus || site.coding || !site.range || !site.actionOwner ||
      !binding?.preparation || binding.administration !== site.actionOwner ||
      binding.frame.predicate.semanticClass !== "transfer" ||
      binding.frame.args.indexOf(binding.argument) < 0) return;
  for (const arg of binding.frame.args) {
    if (arg.role !== "destination" || !arg.relation || arg.coding || arg.codings?.length || arg.conceptId ||
        !arg.span || arg.span.end > site.range.start) continue;
    for (const nominal of state.locativeDaughters) {
      const range = nominal.range, request = nominal.lookupRequest;
      if (nominal.locativeGovernor !== arg.relation || !range || !request ||
          range.start < arg.span.start || range.end !== arg.span.end ||
          request.range?.start !== range.start || request.range.end !== range.end) continue;
      const destination = new ParserState(state.input, state.tokens);
      destination.siteLookupRequest = request;
      return destination;
    }
  }
}

export function parseSig(input: string, options?: ParseOptions): ParseBatchResult {
  const boundaryPlan = createBoundaryPlan(input, options);
  const segments = selectedSourceSegments(boundaryPlan, input);
  const states: ParserState[] = [];
  for (const state of iterateCoordinatedSegmentStates(input, options, boundaryPlan, segments)) {
    const transfer = transferLookupState(state);
    if (transfer) applySiteCoding(transfer, options);
    applyPrnReasonCoding(state, options);
    applySiteCoding(state, options);
    if (transfer?.siteLookups.length) state.siteLookups.unshift(...transfer.siteLookups);
    states.push(state);
  }
  return finishParsedBatch(input, options, boundaryPlan, segments, states);
}

export function lintSig(input: string, options?: ParseOptions): LintBatchResult {
  const boundaryPlan = createBoundaryPlan(input, options);
  const segments = selectedSourceSegments(boundaryPlan, input);
  const states: ParserState[] = [];
  for (const state of iterateCoordinatedSegmentStates(input, options, boundaryPlan, segments)) {
    const transfer = transferLookupState(state);
    if (transfer) applySiteCoding(transfer, options);
    applyPrnReasonCoding(state, options);
    applySiteCoding(state, options);
    if (transfer?.siteLookups.length) state.siteLookups.unshift(...transfer.siteLookups);
    states.push(state);
  }
  const { outputStates, outputSegments, phaseSequences, coordinationScopes } =
    composeParsedStates(input, boundaryPlan, segments, states, options);
  const alternativeChoices = regimenAlternativeMembership(boundaryPlan, outputSegments, coordinationScopes);
  const memberProjections = projectCanonicalBatchMembers(outputStates, alternativeChoices);
  const results: LintResult[] = [];
  const resultSegments: typeof segments = [];

  for (let index = 0; index < outputSegments.length; index += 1) {
    const segment = outputSegments[index];
    const state = outputStates[index];
    const groups = findUnparsedTokenGroups(state, true);
    const recognizedIssues: LintIssue[] = groups.map((group) => {
      const shiftedRange = group.range;
      const text = shiftedRange
        ? input.slice(shiftedRange.start, shiftedRange.end)
        : group.tokens.map((token) => token.original).join(" ");
      return {
        message: "Unrecognized text",
        text: text.trim() || text,
        tokens: group.tokens.map((token) => token.original),
        range: shiftedRange
      };
    });
    const projected = buildParseResults(state, options, phaseSequences[index], true,
      memberProjections[index]);
    for (const result of projected) {
      completeLookupSources(result, input);
      const issues = [...recognizedIssues];
      issues.push(
        ...buildSemanticLintIssues(result, input, {
          start: segment.start,
          end: segment.start + segment.text.length
        }, options)
      );
      results.push({ result, issues });
      resultSegments.push(segment);
    }
  }

  const lintParseResults = results.map((item) => item.result);
  for (let index = 0; index < lintParseResults.length; index++) {
    const segment = resultSegments[index];
    for (const warning of lintParseResults[index].warnings) {
      if (!warning.startsWith("Unresolved schedule")) continue;
      if (results[index].issues.some(issue => issue.message === warning)) continue;
      results[index].issues.push({
        message: warning,
        text: segment.text,
        tokens: [],
        range: { start: segment.start, end: segment.end }
      });
    }
  }
  for (const entry of results) {
    for (const warning of entry.result.warnings) {
      if (!warning.startsWith("Unresolved schedule")) continue;
      if (entry.issues.some(issue => issue.message === warning)) continue;
      entry.issues.push({
        message: warning,
        text: input,
        tokens: [],
        range: { start: 0, end: input.length }
      });
    }
  }
  const primary = resolvePrimaryLintResult(results, input, options);
  const issues: LintIssue[] = [];
  const seenIssues = new Set<string>();
  for (const entry of results) {
    for (const issue of entry.issues) {
      const key = issue.message + ":" + (issue.range?.start ?? -1) +
        ":" + (issue.range?.end ?? -1) + ":" + issue.text;
      if (seenIssues.has(key)) continue;
      seenIssues.add(key);
      issues.push(issue);
    }
  }

  return {
    input,
    count: results.length,
    items: results,
    result: primary.result,
    issues,
    meta: {
      segments: toSegmentMeta(segments)
    }
  };
}

export async function parseSigAsync(
  input: string,
  options?: ParseOptions
): Promise<ParseBatchResult> {
  const boundaryPlan = createBoundaryPlan(input, options);
  const segments = selectedSourceSegments(boundaryPlan, input);
  const states: ParserState[] = [];
  for (const state of iterateCoordinatedSegmentStates(input, options, boundaryPlan, segments)) {
    const transfer = transferLookupState(state);
    if (transfer) await applySiteCodingAsync(transfer, options);
    await applyPrnReasonCodingAsync(state, options);
    await applySiteCodingAsync(state, options);
    if (transfer?.siteLookups.length) state.siteLookups.unshift(...transfer.siteLookups);
    states.push(state);
  }
  return finishParsedBatch(input, options, boundaryPlan, segments, states);
}


/** Append structured rate ranges ONLY to a freshly computed preview.
 * Authored text is selected by the CALLER, not inferred here from the
 * presence of Dosage.text (which may be unused during structured editing).
 * Ordinary one-entry SIGs exit at the single optional-field check. */
function appendSourceLessRateRanges(
  displayed: string, dosage: FhirDosage, words: CourseLanguage, locale?: string
): string {
  const entries = dosage.doseAndRate;
  if (!entries?.length) return displayed;
  if (entries.length === 1 && !entries[0].rateRange) return displayed;
  const expressions: string[] = [];
  for (const entry of entries) {
    const range = entry.rateRange && rateRangePreview(rangeFromFhir(entry.rateRange)!, locale);
    if (range) expressions.push(words.rateRangeLabel + range);
  }
  return expressions.length
    ? joinGeneratedClauses(displayed ? [displayed, ...expressions] : expressions)
    : displayed;
}

/** Compact clauses cannot carry independent phase origins, references or qualified ranges. */
function needsNativeR5Preview(dosage: EzDosage, options?: FormatOptions): boolean {
  // A compact R5 clause cannot carry directions supplied solely in
  // the primitive companion. Keep these with the native administration.
  if (dosage._text && !dosage.text?.trim() && firstTranslationContent(dosage._text)) return true;
  // A translated patient primitive belongs to the administration, even
  // when it is the only wording and the compact clause has no scalar.
  if (dosage._patientInstruction && firstTranslationContent(dosage._patientInstruction)) return true;
  // Primitive companions can declare unknown counts/cadence. The native
  // importer owns that distinction; compact clauses cannot retain it.
  const repeat = dosage.timing?.repeat;
  if (repeat?._frequency || repeat?._frequencyMax || repeat?._count || repeat?._countMax) return true;
  if (dosage.extension?.some(extension => extension.url === INFUSION_CARRIER_VOLUME_EXTENSION_URL)) return true;
  if (dosage.timing?.modifierExtension?.some(extension => extension.url === DOSAGE_DETAILS_R5_URL &&
      extension.extension?.some(child => child.url === "timingOffsets"))) return true;
  // The compact calendar view requires a civil day. Native rendering keeps
  // authored year/month precision visible without assigning a missing date.
  for (const event of dosage.timing?.event ?? [])
    if (event !== null && /^\d{4}(?:-\d{2})?$/u.test(event)) return true;
  // The native schedule owns independent Timing.code text. Keep that label
  // visible without promoting arbitrary prose into the compact lexical code.
  // The compact R5 preview cannot carry an independently qualified
  // frequency label. Share the native display check with R6.
  if (dosage.timing?.code?.coding?.length &&
      independentTimingDisplay(preferredPreviewTimingCoding(dosage.timing),
        options?.i18n?.locale ?? options?.locale ?? resolveSigLocalization(undefined, options?.i18n)?.locale ?? "en",
        dosage.timing.code)) return true;
  const timingLabel = dosage.timing?.code?.text;
  if (timingLabel && independentTimingText(timingLabel, dosage.timing?.repeat) &&
      !preferredTimingCoding(dosage.timing!)?.code) return true;
  // Native quantities retain opaque duration units and independent endpoints.
  const duration = dosage.timing?.repeat?.boundsDuration;
  const durationRange = dosage.timing?.repeat?.boundsRange;
  if (duration?.value !== undefined &&
        (!getQuantityDurationUnit(duration) || firstTranslationContent(duration._unit)) ||
      durationRange?.low?.value !== undefined &&
        (!getQuantityDurationUnit(durationRange.low) || firstTranslationContent(durationRange.low._unit)) ||
      durationRange?.high?.value !== undefined &&
        (!getQuantityDurationUnit(durationRange.high) || firstTranslationContent(durationRange.high._unit))) return true;
  const missingSite = !dosage.site?.text && !dosage.site?.coding?.some(coding => coding.code);
  if (missingSite && dosage.siteReference) {
    const site = dosage.siteReference as typeof dosage.siteReference & { _display?: FhirR6PrimitiveElement };
    if (site.display || site._display && selectedCourseHeaderTranslation(site._display, options)) return true;
  }
  if (dosage.modifierExtension?.some(extension => extension.url === PARALLEL_COMPONENT_PHASE_ORIGIN_URL ||
      extension.url === DOSAGE_DETAILS_R5_URL &&
      extension.extension?.some(child => child.url === "timingOffsets" ||
        // A component can carry its own non-numeric ceiling or an action
        // on the primitive companion that the compact clause cannot show.
        child.url === "component" && child.extension?.some(field => retainedTextLimit(field) ||
          field.url === "safety" && field.extension?.some(part => part.url === "ifExceeded")) ||
        missingSite &&
        // Compact rows expose the retained reference directly. Historical
        // full-course rows use the existing native owner reconciliation.
        (child.url === "dosageDetails" || child.url === "component" &&
          child.extension?.some(field => field.url === "site" &&
            field.valueCodeableReference?.reference?.display)) ||
        (child.url === "step" || child.url === "course") && child.extension?.some(field =>
          field.url === "safety" || child.url === "course" && field.url === "repeatCycle" ||
          child.url === "step" && (field.url === "start" || field.url === "end" || field.url === "count" ||
            field.url === "retainedField" && field.extension?.some(part =>
              part.url === "name" && part.valueString === "_count"))))))
    return true;
  const primary = dosage.doseAndRate?.[0];
  // Native source ownership preserves directions beside independent advice.
  // Unverified roundtrip inputs already take that path in sourceDisplayEdit;
  // verified source mode retains the existing graph-source replay below.
  if (!primary && !dosage.method && dosage.text?.trim() && options?.realizationMode !== "roundtrip") return true;
  if (primary?.extension?.some(extension => extension.url === R5_EXPRESSION_SLOT_SOURCE_URL)) return true;
  if ((dosage.doseAndRate?.length ?? 0) > 1 || hasAmountRole(primary?.type)) return true;
  // The compact clause has no slot for a supplied primary role translation.
  if (primary?.type?._text) {
    const locale = options?.i18n?.locale ?? options?.locale ?? resolveSigLocalization(undefined, options?.i18n)?.locale ?? "en";
    if (getPrimitiveTranslation(primary.type._text, locale) || defaultAmountRoleWording(primary.type)) return true;
  }
  if ((primary?.rateQuantity || primary?.rateRatio || primary?.rateRange || primary?.doseExpression || primary?.rateExpression) &&
      !dosage.text?.trim()) return true;
  // Normalization is the default, including when no mode is supplied.
  // Explicit source replay keeps its separate authored-text behavior.
  if (options?.realizationMode !== "roundtrip" &&
      (primary?.rateQuantity || primary?.rateRatio || primary?.rateRange ||
       primary?.doseExpression || primary?.rateExpression || dosage.maxDosePerPeriod?.length ||
       dosage.maxDosePerAdministration || dosage.maxDosePerLifetime || dosage.safety ||
       dosage.condition?.length || dosage.modifierExtension?.some(extension =>
         extension.url === DOSAGE_CONDITION_R5_URL ||
         conditionAllocationTargetFromExtension(extension)?.incompleteClockWindow))) return true;
  // The calendar belongs to the native course. Its row text can be a
  // generated exception summary, so reconcile saved directions there in
  // source mode too. Keep independent row wording and divided weight doses.
  if (!primary?.doseQuantity?.unit?.includes("/kg") && (dosage.excludedDates?.length ||
      dosage.extension?.some(extension => extension.url === DOSAGE_EXCLUDED_WEEKDAYS_R5_URL) ||
      dosage.modifierExtension?.some(extension => extension.url === DOSAGE_EXCLUDED_DATES_R5_URL)) &&
      (options?.realizationMode !== "roundtrip" || dosage.extension?.some(isRenderedInstructionMarker))) return true;
  const range = primary?.doseRange;
  // A compact R5 range has no slot for supplied endpoint labels.
  if ((range?.low as { _unit?: FhirR6PrimitiveElement } | undefined)?._unit?.extension?.length ||
      (range?.high as { _unit?: FhirR6PrimitiveElement } | undefined)?._unit?.extension?.length) return true;
  return Boolean(range && (getQuantityComparator(range.low) || getQuantityComparator(range.high) ||
    range.low?.value !== undefined && range.high?.value !== undefined &&
    (range.low.unit ?? getDoseQuantityUnit(range.low)) !==
    (range.high.unit ?? getDoseQuantityUnit(range.high))));
}

/** Apply display defaults without changing the supplied plain options. */
function defaultFormatOptions(options?: FormatBatchOptions, separator?: string): FormatBatchOptions {
  if (options?.realizationMode !== undefined && separator === undefined) return options;
  const result = { ...options };
  result.realizationMode = options?.realizationMode ?? "normalized";
  if (separator !== undefined) result.separator = separator;
  return result;
}

export function formatSig(
  input: FhirDosage | FhirR6DosageInstructionInput | readonly EzDosage[] | CanonicalCourse | CanonicalAdministration,
  style: "short" | "long" = "short",
  options?: FormatOptions
): string {
  options = defaultFormatOptions(options);
  if (Array.isArray(input)) {
    return formatSigBatch(input as EzDosage[], style, options);
  }
  if ("kind" in input && input.kind === "course")
    return formatCanonicalCourse(input, style, options);
  if ("kind" in input && input.kind === "administration")
    return formatNativeAdministration(input, style, options);
  const oneOrCourse = input as FhirDosage | FhirR6DosageInstructionInput;
  if (isR6DosageInstruction(oneOrCourse)) {
    const source = unchangedR6SourceDisplay(oneOrCourse, options);
    if (source !== undefined) return selectedCourseHeaderTranslation(oneOrCourse._renderedInstruction, options) ?? source;
    return formatCanonicalCourse(courseFromR6(oneOrCourse, true), style, options);
  }
  const dosage = oneOrCourse as EzDosage;
  const edit = sourceDisplayEdit(dosage);
  if (typeof edit === "string" && options?.realizationMode === "roundtrip") return edit;
  if (getDosageSourceTextAgreement(dosage, false) === false || edit !== false) {
    const course = courseFromR5([dosage], undefined, undefined, undefined, true);
    // Source agreement or the submitted fields rejected retained wording.
    // Carry that result into the generated native view.
    const administration = course.stages.find(stage => stage.administrations.length)?.administrations[0];
    if (administration?.provenance) administration.provenance.sourceTextVerified = false;
    (course.provenance ??= { format: "r5", data: {} }).sourceTextVerified = false;
    const authored = typeof edit === "object" && options?.realizationMode === "roundtrip"
      ? { text: edit.authored, rendered: false } : undefined;
    const rendered = formatCanonicalCourse(course, style, options ?? {}, undefined, authored);
    if (authored && !authored.rendered) {
      const words = resolveCourseLanguage(options?.locale, options?.i18n);
      return words.withAuthoredDirections(rendered.replace(/\.\s*$/u, ""), authored.text);
    }
    return rendered;
  }
  if (needsNativeR5Preview(dosage, options))
    return formatCanonicalCourse(courseFromR5([dosage], undefined, undefined, undefined, true), style, options ?? {});
  const hasModifiers = Boolean(dosage.modifierExtension?.length);
  let displayCondition = dosage.condition?.length
    ? getDosageCondition(dosage)
    : undefined;
  let displayExcludedDates = dosage.excludedDates?.length
    ? [...dosage.excludedDates]
    : [];
  const displayExcludedWeekdays = getDosageExcludedWeekdays(dosage);
  let hasDisplayRelevantModifier = displayExcludedWeekdays.length > 0;
  if (hasModifiers) {
    if (!displayCondition) displayCondition = getDosageCondition(dosage);
    displayExcludedDates = getDosageExcludedDates(dosage);
    hasDisplayRelevantModifier = displayCondition !== undefined ||
      displayExcludedDates.length > 0 || displayExcludedWeekdays.length > 0;
  }
  if (hasMaximumDoseForDisplay(dosage)) {
    if (typeof dosage.text === "string" && dosage.text.trim().length > 0) {
      return dosage.text;
    }
    const clause = canonicalFromFhir(dosage, options);
    const localization = resolveSigLocalization(options?.locale, options?.i18n);
    return provisionalFhirDisplay(dosage, clause, style, localization, options, false);
  }
  const quantity = dosage.doseAndRate?.[0];
  // Retain source wording for weight-based amounts whose projected dose
  // no longer carries an authored period total or division derivation.
  // Other rich facts select native normalization or explicit source replay.
  if (dosage.text && (
    quantity?.rateQuantity || quantity?.rateRatio || quantity?.rateRange ||
    quantity?.doseExpression || quantity?.rateExpression ||
    (quantity?.doseQuantity?.unit !== undefined &&
      quantity.doseQuantity.unit.indexOf("/kg") >= 0) ||
    dosage.condition?.length || dosage.safety || dosage.siteReference ||
    dosage.excludedDates?.length ||
    hasDisplayRelevantModifier
  )) return dosage.text;
  const clause = canonicalFromFhir(dosage, options);
  // Roundtrip can reuse an HPSG-owned source quantity omitted from the
  // auxiliary action graph only when the persisted R5 clinical projection
  // STILL matches. A newly added/edited dose invalidates that source replay.
  // Other format modes need that proof only when the live dose was removed.
  markOriginalGraphSource(dosage,clause,options);
  const localization = resolveSigLocalization(options?.locale, options?.i18n);
  const nativeDefault = clause.clinicalAdjuncts
    ? (target: "short" | "long") => r5ClauseDefault(clause, target, localization, options) : undefined;
  return formatCanonicalClause(clause, style, localization, options, nativeDefault);
}

export function formatSigBatch(
  dosages:FhirDosage[],style:"short"|"long"="short",options?:FormatBatchOptions
):string {
  const separator=options?.separator??", ";
  const sequence=dosages[0]?.sequence??1;
  let hasCourse=false,hasChoice=false;
  let groupedText=false,calendar=false,groupOnlyText=false;
  // One classification walk. Do not format through an R6 intermediary or
  // repeat a whole-array scan for each independent classification flag.
  for(const dosage of dosages){
    if((dosage.sequence??1)!==sequence || getTimingSharedCount(dosage.timing?.repeat))hasCourse=true;
    for(const e of dosage.modifierExtension??[]) {
      if(e.url===DOSAGE_DETAILS_R5_URL||e.url===PARALLEL_COMPONENT_PHASE_ORIGIN_URL)hasCourse=true;
      if(e.url===DOSAGE_EXCLUDED_DATES_R5_URL)calendar=true;
    }
    const member: EzDosage = dosage;
    if(member.excludedDates?.length)calendar=true;
    // A later narrated row may retain its source baseline only on the
    // group header. Render the group through its usual verified importer
    // instead of treating that isolated row as newly edited directions.
    if(!groupOnlyText && dosage!==dosages[0] && dosage.text && options?.realizationMode!=="roundtrip" &&
        style==="long" && getDosageSourceTextFingerprint(dosage)===undefined)groupOnlyText=true;
    // Structured instruction occurrences can be shared even by same-sequence
    // members. The native course owns that display, not independent row joins.
    if(!hasCourse && (options?.realizationMode==="roundtrip" || style==="long" && dosages.length>1))
      for(const e of dosage.extension??[]) {
        // A calendar projection may carry a single proof for several
        // original rows. Keep the group intact for the native importer
        // to check the actual rows, including the later fragments.
        if(e.url===DOSAGE_EXCLUDED_WEEKDAYS_R5_URL)calendar=true;
        const marker=isRenderedInstructionMarker(e);
        if(marker)groupedText=true;
        // Whole-instruction agreement selects the native group. Agreement
        // inside a row alone does not authorize course-wide source replay;
        // the importer still verifies every persisted projection below.
        if(style==="long" && dosages.length>1 && e.url===MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL ||
            options?.realizationMode==="roundtrip" && marker &&
            e.extension?.some(field => field.url==="sourceAgreement" && field.valueBoolean===true)){
          hasCourse=true;break;
        }
      }
    if(!hasChoice&&getDosageAlternativeChoice(dosage))hasChoice=true;
  }
  if(groupedText && (calendar || groupOnlyText) && dosages.length>1 && style==="long" &&
      options?.realizationMode!=="roundtrip")hasCourse=true;
  if(hasCourse||hasChoice) {
    // The complete native group owns choice wording; individual row previews
    // may already need that formatter for their independent clinical facts.
    return formatCanonicalCourse(courseFromR5(dosages,undefined,undefined,undefined,true),style,
      defaultFormatOptions(options, hasCourse ? undefined : separator));
  }
  const text:string[]=[];
  let completeSentences=style==="long"&&options?.separator===undefined;
  for(const dosage of dosages){
    const value=formatSig(dosage,style,options),trimmed=value.trim();
    if(!trimmed)continue;
    text.push(value);
    if(completeSentences&&!/[.!?]$/.test(trimmed))completeSentences=false;
  }
  // Keep each row's wording intact, including custom fragments and punctuation.
  return text.join(completeSentences ? " " : separator);
}

// Retain the native renderer's presentation decision on its immutable result.
const importedBatchesWithHeaderDirections = new WeakSet<ParseBatchResult>();

export function formatParseBatch(batch:ParseBatchResult,style:"short"|"long"="short",separator=", "):string {
  // Keep already-localized whole-course timing and choice wording. Ordinary
  // items are collected once without mapping an unused array of FHIR rows.
  const wireSteps=batch.fhirNext.step;
  if(wireSteps!==undefined&&wireSteps.length>1)return style==="short"?batch.shortText:batch.longText;
  return formatParseBatchContents(batch,style,separator,wireSteps);
}

function formatParseBatchContents(
  batch:ParseBatchResult,style:"short"|"long",separator:string,
  wireSteps:ParseBatchResult["fhirNext"]["step"]
):string {
  const course=batch.meta.canonical.course,steps=course?.stages??wireSteps;
  const whole=style==="short"?batch.shortText:batch.longText;
  // Preserve the imported renderer's selected directions without repeating
  // its clinical-fact classification or replacing independent item joining.
  if(importedBatchesWithHeaderDirections.has(batch)||
      course?.provenance?.format==="r6"&&course.instruction&&whole===course.instruction)return whole;
  if(steps&&steps.length>1)return whole;
  if(batch.fhirNext.repeatCycle||batch.fhirNext.safety||course?.cycleCount!==undefined||course?.cycleCountUnresolved||course?.trackCycles?.length)
    return style==="short"?batch.shortText:batch.longText;
  for(const step of steps??[])if(step.start||step.end||step.count!==undefined||
      "countUnresolved" in step&&step.countUnresolved||step.safety)
    return style==="short"?batch.shortText:batch.longText;
  const text:string[]=[];
  const members=batch.meta.canonical.course?.stages[0]?.administrations;
  let memberIndex=0;
  for(const item of batch.items){
    const member=members?.[memberIndex++];
    if(member?.phaseOrigin||member?.phaseStart||member?.phasePredecessors?.length||
        member?.schedule?.recurrence?.sharedCount||getDosageAlternativeChoice(item.fhir))
      return style==="short"?batch.shortText:batch.longText;
    const value=style==="short"?item.shortText:item.longText;if(value?.trim())text.push(value);
  }
  return text.join(separator);
}

/**
 * Load the current R6 DosageInstruction without reparsing a generated text instruction.
 * Native components are imported into the same clinical course the parser
 * produces. R5 component rows are OUTPUT projections only, never interpreted
 * or formatted back into native semantics.
 */
export function fromFhir(
  wire: FhirR6DosageInstructionInput,
  options?: FormatOptions
): ParseBatchResult {
  const importWarnings = assertCurrentR6DosageInstruction(wire);
  let dosageDetails = wire;
  if (wire.step?.length === 0) {
    const { step: _emptyStep, ...header } = wire;
    dosageDetails = header;
  }
  // R5 is a public output only. Project its strict component view and
  // extended editable view in ONE component traversal; do not separately
  // lower this entire R6 course into R5 twice just to format native items.
  const native = courseFromR6(dosageDetails, true);
  const projection = projectNativeR5Course(native,undefined,true,false,false,true,undefined,true);
  const hasAdministrations = native.stages.some(stage => stage.administrations.length);
  if (!hasAdministrations) projection.dosages = [];
  const course = projection.course;
  const strict = projection.strictDosages ?? projection.dosages;
  const normalizedStrict = strict.length
    ? normalizeEmittedSemanticMarkers(strict, projection.dosages === strict)
    : strict;
  const r5Rows = normalizedStrict.length
    ? hasAdministrations
      ? withDosageEditProvenance(normalizedStrict, dosageDetails.renderedInstruction, false, projection.sourceBaselines,
          native.provenance?.sourceTextAgreed === true)
      : normalizedStrict
    : toFhirR5Dosages(dosageDetails); // zero-component text/safety carrier only
  const dosages = projection.dosages === normalizedStrict
    ? r5Rows
    : withDosageEditProvenance(projection.dosages, dosageDetails.renderedInstruction, false, projection.sourceBaselines,
        native.provenance?.sourceTextAgreed === true);
  const compiled = new Map<CanonicalAdministration, CanonicalSigClause>();
  const items: ParseResult[] = [];
  let row = 0;
  for (const stage of native.stages) for (const administration of stage.administrations) {
    const clause = clauseForAdministration(administration, options);
    compiled.set(administration, clause);
    const projection = r5Rows[row++];
    items.push({
      fhir: projection,
      shortText: formatNativeAdministration(administration, "short", options, compiled, undefined, stage.safety, stage.provenance),
      longText: formatNativeAdministration(administration, "long", options, compiled, undefined, stage.safety, stage.provenance),
      warnings: clause.warnings ?? [],
      meta: { consumedTokens: [],
        normalized: buildNormalizedMetaFromClause(clause, projection, options),
        canonical: { clauses: [clause], administration }
      }
    });
  }
  const authored = native.instruction !== undefined || native.provenance?.data._renderedInstruction
    ? { text: native.instruction ?? "", rendered: false, headerRendered: false } : undefined;
  const shortText = formatCanonicalCourse(native, "short", options, compiled, authored);
  const longText = formatCanonicalCourse(native, "long", options, compiled, authored);
  // A header-only instruction keeps the editable carrier. Its course
  // constraints are visible on that item as well as the batch preview.
  if (!items.length && r5Rows.length) {
    const text = native.instruction ?? "";
    const clause = createEmptyCanonicalClause(text);
    items.push({ fhir: r5Rows[0],
      shortText, longText, warnings: [],
      meta: { consumedTokens: [], normalized: {}, canonical: { clauses: [clause] } } });
  }
  const primary = items[0] ?? fromFhirDosage({
    text: dosageDetails.renderedInstruction ?? ""
  }, options);
  const clauses: CanonicalSigClause[] = [];
  const warnings = new Set<string>(importWarnings);
  for (const item of items) {
    clauses.push(...item.meta.canonical.clauses);
    for (const warning of item.warnings) warnings.add(warning);
  }
  // Importing structured R6 data is best-effort and data-preserving.
  const result: ParseBatchResult = {
    input: dosageDetails.renderedInstruction ?? "",
    count: items.length,
    items,
    // A valid text-only R6 instruction has zero components but still needs
    // an editable R5 text row. Do not return [] and lose that instruction.
    fhir: dosages.length ? dosages : r5Rows,
    fhirNext: dosageDetails,
    course,
    shortText,
    longText,
    warnings: [...warnings],
    meta: {
      ...primary.meta,
      canonical: { clauses, course: native },
      // An imported FHIR object has no original per-clause character positions.
      segments: []
    }
  };
  if (authored?.headerRendered) importedBatchesWithHeaderDirections.add(result);
  return result;
}

/** Short labels qualify the selected administration just as long labels do.
 * Build the requested default before joining limits or invoking the caller. */
function r5ClauseDefault(
  clause: CanonicalSigClause, target: "short" | "long",
  localization: ReturnType<typeof resolveSigLocalization>, options?: FormatOptions
): string {
  let body = formatNativeCanonicalClause(clause, target, localization, options);
  const adjuncts = clause.clinicalAdjuncts;
  if (target === "short" && adjuncts) {
    if (adjuncts.condition) body = appendMedicationConditionText(body, adjuncts.condition, options);
    if (adjuncts.excludedDates?.length)
      body = appendMedicationExcludedDatesText(body, adjuncts.excludedDates, options);
    if (adjuncts.excludedWeekdays?.length)
      body = appendMedicationExcludedWeekdaysText(body, adjuncts.excludedWeekdays, options);
  }
  return body;
}

/**
 * An import can display facts it understands even when no safe *complete*
 * SIG can be generated. The label is deliberately non-prescriptive and is
 * never written into FHIR Dosage.text: unrendered safety still requires review.
 */
function provisionalFhirDisplay(
  dosage: FhirDosage,
  clause: CanonicalSigClause,
  style: "short" | "long",
  localization: ReturnType<typeof resolveSigLocalization>,
  options?: FormatOptions,
  showIncompleteLabel = true
): string {
  const words=resolveCourseLanguage(options?.locale,options?.i18n,localization);
  const locale=options?.i18n?.locale ?? options?.locale ?? localization?.locale ?? "en";
  const prefix=words.incompleteInterpretation;
  const maximums: string[] = [];
  const limits: CanonicalDoseLimit[] = [];
  const hasValue = (quantity: FhirQuantity | undefined): quantity is FhirQuantity =>
    quantity?.value !== undefined && Number.isFinite(quantity.value);
  // Keep the provisional display's existing admission policy. The shared
  // native renderer supplies wording without changing the retained wire.
  if (hasValue(dosage.maxDosePerAdministration))
    limits.push({ scope: "administration", amount: dosage.maxDosePerAdministration });
  if (hasValue(dosage.maxDosePerLifetime))
    limits.push({ scope: "lifetime", amount: dosage.maxDosePerLifetime });
  for (const period of dosage.maxDosePerPeriod ?? []) {
    if (hasValue(period.numerator) && hasValue(period.denominator))
      limits.push({ scope: "period", amount: period.numerator, period: period.denominator });
  }
  for (const amount of (dosage as EzDosage).doseAndRate ?? []) {
    if (amount.doseExpression)
      maximums.push(unevaluatedExpressionText(amount.doseExpression, "dose",words,locale));
    if (amount.rateExpression)
      maximums.push(unevaluatedExpressionText(amount.rateExpression, "rate",words,locale));
  }
  const nativeDefault = (target: "short" | "long") => {
    const recognized = r5ClauseDefault(clause, target, localization, options).trim();
    const limitText = limits.length ? formatDoseLimits(limits, target, { localization, words, locale }) : "";
    const body = joinGeneratedClauses([recognized, limitText, ...maximums].filter(Boolean));
    if (!showIncompleteLabel) return body || words.retainedStructure;
    return body ? `${prefix}: ${body}` : `${prefix}. ${words.retainedStructure}.`;
  };
  return formatCanonicalClause(clause, style, localization, options, nativeDefault);
}

function fromFhirDosageInternal(
  dosage: FhirDosage,
  options: FormatOptions | undefined
): ParseResult {
  options = defaultFormatOptions(options);
  const edit = sourceDisplayEdit(dosage);
  const replacementText = typeof edit === "string" && options?.realizationMode === "roundtrip" ? edit : undefined;
  const unverified = replacementText === undefined &&
    (getDosageSourceTextAgreement(dosage, false) === false || edit !== false);
  const nativeCourse = unverified || needsNativeR5Preview(dosage, options)
    ? courseFromR5([dosage], undefined, undefined, undefined, true)
    : undefined;
  const nativeStage = nativeCourse?.stages.find(stage => stage.administrations.length);
  const native = nativeStage?.administrations[0];
  const nativeDisplayCourse: CanonicalCourse | undefined =
    nativeCourse?.cycleInterval || nativeCourse?.cycleCount !== undefined ? nativeCourse : native &&
    (nativeCourse?.instruction || nativeCourse?.safety || nativeStage?.start || nativeStage?.end ||
      nativeStage?.count !== undefined || nativeStage?.countUnresolved) ?
      nativeCourse?.stages.every(stage => stage === nativeStage
        ? stage.administrations.length === 1 : stage.administrations.length === 0) ? nativeCourse : {
    kind: "course", safety: nativeCourse?.safety,
    stages: [{ administrations: [native], safety: nativeStage?.safety, provenance: nativeStage?.provenance,
      start: nativeStage?.start, end: nativeStage?.end,
      count: nativeStage?.count, countUnresolved: nativeStage?.countUnresolved }],
  } : undefined;
  if (unverified && native?.provenance) native.provenance.sourceTextVerified = false;
  if (unverified && nativeCourse)
    (nativeCourse.provenance ??= { format: "r5", data: {} }).sourceTextVerified = false;
  const hasMaximumDose = hasMaximumDoseForDisplay(dosage);
  const maximumDoseSource = !unverified && hasMaximumDose &&
      typeof dosage.text === "string" && dosage.text.trim().length > 0
    ? dosage.text
    : undefined;
  const suppressMaximumDisplay = hasMaximumDose && maximumDoseSource === undefined;
  const clause = native ? clauseForAdministration(native, options) : canonicalFromFhir(dosage, options);
  const compiled = native ? new Map([[native, clause]]) : undefined;
  // The saved fingerprint proves that a primary source dose still matches
  // its exported R5 clinical fields, even if the auxiliary instruction
  // graph contains no Amount. A removed dose also needs this ownership proof.
  markOriginalGraphSource(dosage,clause,options,native !== undefined);
  const localization = resolveSigLocalization(options?.locale, options?.i18n);
  const guarded = getDosageCondition(dosage) !== undefined ||
    getDosageExcludedDates(dosage).length > 0 ||
    getDosageExcludedWeekdays(dosage).length > 0;
  const exactSource = replacementText ?? maximumDoseSource ?? (!unverified && guarded && dosage.text ? dosage.text : undefined);
  const authored = typeof edit === "object" && options?.realizationMode === "roundtrip" ? edit.authored : undefined;
  const shortAuthored = authored ? { text: authored, rendered: false } : undefined;
  const longAuthored = authored ? { text: authored, rendered: false } : undefined;
  const nativeDefault = !nativeCourse && !exactSource && !suppressMaximumDisplay && clause.clinicalAdjuncts
    ? (target: "short" | "long") => r5ClauseDefault(clause, target, localization, options) : undefined;
  let shortText = replacementText ?? (nativeDisplayCourse
    ? formatCanonicalCourse(nativeDisplayCourse, "short", options, compiled, shortAuthored)
    : native ? formatNativeAdministration(native, "short", options, compiled, shortAuthored, nativeStage?.safety, nativeStage?.provenance)
    : nativeCourse ? formatCanonicalCourse(nativeCourse, "short", options, undefined, shortAuthored) : suppressMaximumDisplay
    ? provisionalFhirDisplay(dosage, clause, "short", localization, options, false)
    : exactSource ?? formatCanonicalClause(clause, "short", localization, options, nativeDefault));
  let computedLong = replacementText ?? (nativeDisplayCourse
    ? formatCanonicalCourse(nativeDisplayCourse, "long", options, compiled, longAuthored)
    : native ? formatNativeAdministration(native, "long", options, compiled, longAuthored, nativeStage?.safety, nativeStage?.provenance)
    : nativeCourse ? formatCanonicalCourse(nativeCourse, "long", options, undefined, longAuthored) : suppressMaximumDisplay
    ? provisionalFhirDisplay(dosage, clause, "long", localization, options, false)
    : exactSource ?? formatCanonicalClause(clause, "long", localization, options, nativeDefault));
  if (!exactSource && !nativeCourse) {
    const words=resolveCourseLanguage(options?.locale,options?.i18n,localization);
    shortText = appendSourceLessRateRanges(shortText, dosage, words, localization?.locale ?? options?.i18n?.locale ?? options?.locale ?? "en");
    computedLong = appendSourceLessRateRanges(computedLong, dosage, words, localization?.locale ?? options?.i18n?.locale ?? options?.locale ?? "en");
  }
  if (typeof edit === "object" && options?.realizationMode === "roundtrip") {
    // The explicit replacement is independently authored prose. Current
    // structured fields remain the directions; do not certify or parse it.
    const words = resolveCourseLanguage(options.locale, options.i18n, localization);
    if (!shortAuthored?.rendered)
      shortText = words.withAuthoredDirections(shortText.replace(/\.\s*$/u, ""), edit.authored);
    if (!longAuthored?.rendered)
      computedLong = words.withAuthoredDirections(computedLong.replace(/\.\s*$/u, ""), edit.authored);
  }
  const longText = hasClauseFormatOverride(localization, "long") ? computedLong : computedLong || dosage.text || "";
  const warnings = [...(clause.warnings ?? [])];
  return {
    fhir: dosage,
    shortText,
    longText,
    warnings,
    meta: {
      consumedTokens: [],
      normalized: buildNormalizedMetaFromClause(clause, dosage, options),
      canonical: {
        clauses: [clause],
        ...(native ? { administration: native } : nativeCourse ? { course: nativeCourse } : {})
      }
    }
  };
}

export function fromFhirDosage(
  dosage: FhirDosage,
  options?: FormatOptions
): ParseResult {
  // Keep source-less structured imports useful without overwriting the fact
  // that no original Dosage.text was supplied.
  return fromFhirDosageInternal(dosage, options);
}

function getPrimaryClause(
  clauses: CanonicalSigClause[],
  rawText: string
): CanonicalSigClause {
  return clauses[0] ?? createEmptyCanonicalClause(rawText);
}

function cloneCoding(
  coding?: {
    code?: string;
    display?: string;
    system?: string;
    version?: string;
    extension?: ReturnType<typeof cloneExtensions>;
  }
): {
  code?: string;
  display?: string;
  system?: string;
  version?: string;
  extension?: ReturnType<typeof cloneExtensions>;
} | undefined {
  if (!coding?.code && !coding?.display && !coding?.system) {
    return undefined;
  }
  return {
    code: coding.code,
    display: coding.display,
    system: coding.system,
    version: coding.version,
    extension: cloneExtensions(coding.extension)
  };
}

function cloneBodySiteCoding(coding?: {
  code?: string;
  display?: string;
  system?: string;
  i18n?: Record<string, string>;
}): BodySiteCode | undefined {
  if (!coding?.code) {
    return undefined;
  }
  return {
    code: coding.code,
    display: coding.display,
    system: coding.system,
    i18n: cloneI18nRecord(coding.i18n)
  };
}

function buildNormalizedMetaFromClause(
  clause: CanonicalSigClause,
  fhir?: FhirDosage,
  options?: ParseOptions | FormatOptions
): ParseResult["meta"]["normalized"] {
  const additionalInstructions = clause.additionalInstructions?.length
    ? clause.additionalInstructions.map((instruction) => ({
      text: instruction.text,
      coding: cloneCoding(instruction.coding)
    }))
    : undefined;
  const siteCoding = cloneBodySiteCoding(clause.site?.coding) ??
    cloneBodySiteCoding(fhir?.site?.coding?.[0]);
  const parseContext = options && "context" in options
    ? (options as ParseOptions).context
    : undefined;
  const unit = clause.dose?.unitIdentity ?? clause.dose?.unit;
  const unitSemantics = getDoseUnitSemantics(unit, parseContext);

  return {
    route: clause.route?.code,
    unit,
    unitKind: unitSemantics?.kind,
    unitSemantics,
    site:
      clause.site?.text ||
      clause.site?.coding?.code ||
      clause.site?.spatialRelation ||
      clause.site?.administrationTargetCount !== undefined
        ? {
          text: clause.site?.text,
          coding: siteCoding,
          spatialRelation: cloneBodySiteSpatialRelation(clause.site?.spatialRelation),
          ...(clause.site?.restrictions?.length ? {
            restrictions: cloneSiteRestrictions(clause.site.restrictions)
          } : {}),
          administrationTargetCount: clause.site?.administrationTargetCount
        }
        : undefined,
    method:
      clause.method?.text || clause.method?.coding?.code
        ? {
          text: clause.method?.text,
          coding: cloneCoding(clause.method?.coding)
        }
        : undefined,
    patientInstruction: clause.patientInstruction,
    instructionGraph: clause.instructionGraph,
    prnReason:
      clause.prn?.reason?.text || clause.prn?.reason?.coding?.code
        ? {
          text: normalizedPrnReasonText(clause.prn?.reason),
          coding: cloneCoding(clause.prn?.reason?.coding),
          spatialRelation: cloneBodySiteSpatialRelation(clause.prn?.reason?.spatialRelation)
        }
        : undefined,
    prnReasons: clause.prn?.reasons?.length
      ? clause.prn.reasons.map((reason) => ({
        text: normalizedPrnReasonText(reason),
        coding: cloneCoding(reason.coding),
        spatialRelation: cloneBodySiteSpatialRelation(reason.spatialRelation)
      }))
      : undefined,
    additionalInstructions
  };
}

function buildParseResult(
  state: ReturnType<typeof parseClauseState>,
  options?: ParseOptions,
  projection?: CanonicalMemberProjection,
  sequence?: number,
  compileStandaloneAdministration = true
): ParseResult {
  const canonicalClauses = projection?.clauses ?? state.clauses.slice();
  const choice = projection?.choice;
  const clause = getPrimaryClause(canonicalClauses, state.input);
  const localization = resolveSigLocalization(options?.locale, options?.i18n);
  const graphUnderstoodSpans: TextRange[] = [];
  for (const candidate of canonicalClauses) {
    for (const instruction of candidate.additionalInstructions ?? []) {
      // Safety owns a textual ceiling, but its numeric value remains
      // unresolved. Keep that span in the public review diagnostics.
      if (instruction.textualMaximum) continue;
      for (const evidence of instruction.evidence ?? []) graphUnderstoodSpans.push(...evidence.spans);
    }
    const graph = candidate.instructionGraph;
    if (!graph) continue;
    for (const action of graph.actions) graphUnderstoodSpans.push(action.span);
    for (const relation of graph.relations ?? []) {
      if (relation.span) graphUnderstoodSpans.push(relation.span);
    }
  }
  const sourceRangeUnderstoodByGraph = (value: { start: number; end: number }): boolean =>
    graphUnderstoodSpans.some((span) =>
      span.start <= value.start && value.end <= span.end
    );
  // The typed instruction graph already owns procedural IF/UNLESS scope.
  // Keep exact author wording when its free-standing modifier remains
  // unrealized, without dispatching on a lexical rule's production name.
  const hasUnrealizedTypedConditionSource = Boolean(
    clause.instructionGraph && !clause.instructionGraph.coverage?.complete &&
    clause.instructionGraph.relations?.some(relation =>
      relation.kind === "if" || relation.kind === "unless"
    ) && clause.leftovers.some(leftover => !sourceRangeUnderstoodByGraph(leftover))
  );
  // Rich typed HPSG meaning keeps the clinician's exact wording as its primary
  // realization. No source text is reparsed to make this choice.
  const hasUnrealizedLexicalTail = Boolean(
    clause.leftovers?.length && !clause.instructionGraph?.actions.length
  );
  // A retained instruction can already realize the complete local guard.
  // Its source evidence licenses normal formatting without losing the guard;
  // other clinical adjuncts still retain their exact original wording.
  const adjunct = clause.clinicalAdjuncts;
  const guardRanges = adjunct?.evidence?.reduce<TextRange[]>((ranges, evidence) => {
    ranges.push(...evidence.spans);
    return ranges;
  }, [...(adjunct.localRanges ?? [])]) ?? adjunct?.localRanges;
  const guardRenderedByInstruction = Boolean(
    adjunct?.condition &&
    !adjunct.excludedDates?.length && !adjunct.excludedWeekdays?.length &&
    guardRanges?.length && guardRanges.every(range =>
      clause.additionalInstructions?.some(instruction => instruction.text &&
        instruction.evidence?.some(evidence => evidence.spans.some(span =>
          span.start <= range.start && range.end <= span.end
        )))
    )
  );
  // The renderer's selected withholding occurrence proves that the current
  // primary guard realizes this shared warning, including its actual condition.
  const guardRealizedByPrimary = !adjunct?.localRanges?.length && Boolean(adjunct?.condition &&
    clause.instructionGraph?.actions.some((_, index) =>
      canonicalWithholdingOccurrence(clause.instructionGraph!, index, clause)?.length));
  // Selected scope and source ownership are independent: a shared condition
  // can still be authored inside this clause's retained source envelope.
  const authoredConditionSource = clause.sourceProjectionVerified !== false &&
    Boolean(adjunct?.condition && guardRanges?.length && guardRanges.every(range =>
      clause.raw.start <= range.start && range.end <= clause.raw.end));
  // A local qualifier does not cover an inherited selected condition whose
  // actual evidence lies outside this clause's authored source envelope.
  const hasUncoveredConditionSource = Boolean(adjunct?.condition && adjunct.localRanges?.length &&
    guardRanges?.some(range => range.start < clause.raw.start || clause.raw.end < range.end));
  const useOriginalText = clause.sourceProjectionVerified !== false && !hasUncoveredConditionSource && Boolean(
    clause.clinicalQuantity || clause.dose?.allocation === "per-target" ||
    ((adjunct?.localRanges?.length || authoredConditionSource) && !guardRenderedByInstruction && !guardRealizedByPrimary) ||
    clause.schedule?.maxDosePerPeriod?.length || clause.schedule?.maxDosePerAdministration?.length ||
    hasUnrealizedTypedConditionSource ||
    hasUnrealizedLexicalTail
  );
  let shortText = useOriginalText
    ? clause.rawText
    : formatNativeCanonicalClause(clause, "short", localization, options);
  let longText = useOriginalText
    ? clause.rawText
    : formatNativeCanonicalClause(clause, "long", localization, options);
  // Realize the complete selected guard when source replay cannot cover it,
  // including a recipient that also owns a separate local qualifier.
  if (clause.clinicalAdjuncts && (!clause.clinicalAdjuncts.localRanges?.length || hasUncoveredConditionSource)) {
    const condition = clause.clinicalAdjuncts.condition;
    if (condition && !guardRenderedByInstruction && (!authoredConditionSource || !useOriginalText && guardRealizedByPrimary)) {
      shortText = appendMedicationConditionText(shortText, condition, options);
      if (useOriginalText)
        longText = appendMedicationConditionText(longText, condition, options);
    }
    const excludedDates = clause.clinicalAdjuncts.excludedDates ?? [];
    if (excludedDates.length) {
      shortText = appendMedicationExcludedDatesText(shortText, excludedDates, options);
      if (useOriginalText) longText = formatNativeCanonicalClause(clause, "long", localization, options);
    }
  }
  // A local source range preserves authorship, but only source replay displays
  // its exclusion. Every regenerated short preview needs the typed qualifier.
  const excludedWeekdays = adjunct?.excludedWeekdays;
  if (excludedWeekdays?.length && (!useOriginalText || !adjunct?.localRanges?.length)) {
    shortText = appendMedicationExcludedWeekdaysText(shortText, excludedWeekdays, options);
    if (useOriginalText && !adjunct?.excludedDates?.length)
      longText = formatNativeCanonicalClause(clause, "long", localization, options);
  }
  // Complete source/default wording before handing the whole clause to an
  // override. A callback owns its exact output, including an empty string.
  const customShort = hasClauseFormatOverride(localization, "short");
  const customLong = hasClauseFormatOverride(localization, "long");
  if (customShort || customLong) {
    const shortDefault = shortText, longDefault = longText;
    const nativeDefault = (style: "short" | "long") => style === "short" ? shortDefault : longDefault;
    if (customShort) shortText = formatCanonicalClause(clause, "short", localization, options, nativeDefault);
    if (customLong) longText = formatCanonicalClause(clause, "long", localization, options, nativeDefault);
  }
  // Branches, scoped maxima and event boundaries use the complete native R5
  // lowering owner, including non-calendar start/end and multiple-limit metadata.
  const nativeProjection = Boolean(choice || clause.schedule?.maxDosePerAdministration?.length || state.relativePhaseStart ||
    clause.clinicalAdjuncts?.courseStart || clause.clinicalAdjuncts?.courseEnd);
  const administration = compileStandaloneAdministration || nativeProjection
    ? administrationFromClause(clause, longText, sequence, state.relativePhaseStart, !customLong) : undefined;
  if (choice) administration!.choice = choice;
  const projectionOptions = {
    sequence,
    bodySitePostcoordination: options?.bodySitePostcoordination,
    includeTranslationExtensions: Boolean(options?.locale || options?.i18n)
  };
  const fhir = nativeProjection
    ? projectNativeR5Administration(administration!, sequence, projectionOptions, clause)
    : canonicalToFhir(clause, longText, projectionOptions);
  // Mark immutable parser-origin source ownership. Defaulted amounts still
  // do not prove graph authorship; fresh submitted copies use persisted proof.
  markFreshDoseSource(fhir, clause.dose?.defaulted === true, administration
    ? administration.provenance?.sourceTextAgreed === true &&
      (administration.safety?.requiresReview === true || !administrationHasAmountFacts(administration))
    : Boolean(clause.instructionGraph?.actions.length) && !fhir.doseAndRate?.length,
    !useOriginalText && !customLong,
    derivedTimingCode(clause.schedule?.cadenceCodeDerived, fhir.timing?.code, fhir.timing?.repeat));
  const tokenUnderstoodByGraph = (value: { sourceStart: number; sourceEnd: number }): boolean =>
    sourceRangeUnderstoodByGraph({ start: value.sourceStart, end: value.sourceEnd });
  const consumedTokens: string[] = [];
  const leftoverParts: string[] = [];
  for (const token of state.tokens) {
    if (state.consumed.has(token.index) || tokenUnderstoodByGraph(token)) {
      consumedTokens.push(token.original);
      // The period which closes the whole input carries no unparsed content.
    } else if (token.original !== "." || token !== state.tokens[state.tokens.length - 1]) {
      leftoverParts.push(token.sourceText || token.original);
    }
  }

  const siteLookups: ParseResult["meta"]["siteLookups"] =
    state.siteLookups.length ? [] : undefined;
  if (siteLookups) {
    for (const entry of state.siteLookups) {
      const suggestions: Array<{ coding: BodySiteCode; text?: string }> = [];
      for (const suggestion of entry.suggestions) {
        suggestions.push({
          coding: {
            code: suggestion.coding.code,
            display: suggestion.coding.display,
            system: suggestion.coding.system
          },
          text: suggestion.text
        });
      }
      siteLookups.push({
        request: entry.request,
        suggestions
      });
    }
  }

  const prnReasonLookups: ParseResult["meta"]["prnReasonLookups"] =
    state.prnReasonLookups.length ? [] : undefined;
  if (prnReasonLookups) {
    for (const entry of state.prnReasonLookups) {
      const suggestions: Array<{ coding?: { code?: string; display?: string; system?: string }; text?: string }> = [];
      for (const suggestion of entry.suggestions) {
        suggestions.push({
          coding: cloneCoding(suggestion.coding),
          text: suggestion.text
        });
      }
      prnReasonLookups.push({
        request: entry.request,
        suggestions
      });
    }
  }

  return {
    fhir,
    shortText,
    longText,
    warnings: state.warnings,
    meta: {
      consumedTokens,
      leftoverText: leftoverParts.length ? leftoverParts.join(" ") : undefined,
      normalized: buildNormalizedMetaFromClause(clause, fhir, options),
      canonical: {
        // The selected mother is the primary clinical clause. Remaining
        // authored daughters retain their local source diagnostics.
        clauses: state.selectedSourceClauses?.length
          ? [...canonicalClauses, ...state.selectedSourceClauses.slice(1)]
          : state.selectedSourceClauses ?? canonicalClauses,
        administration
      },
      siteLookups,
      prnReasonLookups
    }
  };
}

function buildParseResults(
  state: ReturnType<typeof parseClauseState>,
  options?: ParseOptions,
  sequence?: number,
  compileStandaloneAdministration = true,
  projections: readonly CanonicalMemberProjection[] = projectCanonicalMembers(state)
): ParseResult[] {
  return projections.map(projection =>
    buildParseResult(state, options, projection, sequence, compileStandaloneAdministration));
}

/** Native signs and their projected evidence already use document coordinates.
 * A terminology request also exposes the complete document and exact source. */
function completeLookupSources(result: ParseResult, input: string): void {
  const sites = result.meta.siteLookups, reasons = result.meta.prnReasonLookups;
  if (sites) for (const lookup of sites) completeRequestSource(lookup.request, input);
  if (reasons) for (const lookup of reasons) completeRequestSource(lookup.request, input);
}

function completeRequestSource(request: { inputText: string; sourceText?: string; range?: TextRange }, input: string): void {
  request.inputText = input;
  if (request.range) request.sourceText = input.slice(request.range.start, request.range.end);
}

function resolvePrimaryParseResult(
  results: ParseResult[],
  input: string,
  options?: ParseOptions
): ParseResult {
  if (results.length > 0) {
    return results[0];
  }
  const state = parseClauseState(input, options);
  applyPrnReasonCoding(state, options);
  applySiteCoding(state, options);
  return buildParseResult(state, options);
}

function buildSemanticLintIssues(
  result: ParseResult,
  input: string,
  fallbackRange?: TextRange,
  options?: ParseOptions
): LintIssue[] {
  const issues: LintIssue[] = [];
  const clause = result.meta.canonical.clauses[0];
  const range = clause?.span ?? fallbackRange;
  const text = range
    ? input.slice(range.start, range.end)
    : input;
  const trimmedText = text.trim() || text;
  const tokens = trimmedText ? trimmedText.split(/\s+/).filter((part) => part.length > 0) : [];

  const cycleReason = result.meta.canonical.administration?.cycleDays?.reason ??
    clause?.schedule?.cycleDayConstraint?.reason ?? clause?.provisionalSchedule?.cycleDayConstraint?.reason;
  if (cycleReason) issues.push({
    message: formatCycleScheduleWarning(cycleReason, resolveCourseLanguage(options?.locale, options?.i18n,
      resolveSigLocalization(options?.locale, options?.i18n))),
    text: trimmedText, tokens: [], range
  });

  for (const warning of result.warnings) {
    if (!warning.startsWith("Incomplete sig:")) {
      continue;
    }
    issues.push({
      message: warning,
      text: trimmedText,
      tokens,
      range
    });
  }

  return issues;
}

function resolvePrimaryLintResult(
  results: LintResult[],
  input: string,
  options?: ParseOptions
): LintResult {
  if (results.length > 0) {
    return results[0];
  }
  const state = parseClauseState(input, options);
  applyPrnReasonCoding(state, options);
  applySiteCoding(state, options);
  const result = buildParseResult(state, options);
  const groups = findUnparsedTokenGroups(state);
  const issues: LintIssue[] = groups.map((group) => {
    const text = group.range
      ? state.input.slice(group.range.start, group.range.end)
      : group.tokens.map((token) => token.original).join(" ");
    return {
      message: "Unrecognized text",
      text: text.trim() || text,
      tokens: group.tokens.map((token) => token.original),
      range: group.range
    };
  });
  issues.push(...buildSemanticLintIssues(result, input, undefined, options));
  return { result, issues };
}
