import { ellipticalSideAt } from "./hpsg/rules/site-rules";
import { formatCycleScheduleWarning } from "./i18n";
import { deserializeCanonicalContext, PROVISIONAL_TIMING_EXTENSION_URL } from "./fhir";
import { nativeTargetVocabulary } from "./body-site-target";
import { normalizedPrnReasonText } from "./prn";
import { siteReferenceWording, firstTranslationContent, getPrimitiveTranslation } from "./fhir-translations";
import type { FhirR6PrimitiveElement } from "./types";
import { MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL } from "./instruction-graph-fhir";
import { courseFromR5, hasUneditedSingleMemberHeader } from "./adapters/r5-course";
import { normalizeEmittedSemanticMarkers, projectNativeR5Course, projectNativeR5Administration } from "./adapters/r5-course";
import { formatCanonicalCourse as formatNativeCourse, formatCanonicalAdministration as formatNativeAdministration, memberDelayOptions, canReplaySource, prefersSourceInstruction,
  joinGeneratedClauses, appendMedicationConditionText, appendMedicationExcludedDatesText,
  appendMedicationExcludedWeekdaysText, unevaluatedExpressionText,
  suppliedAmountRoleWording, defaultAmountRoleWording, rateRangePreview, formatDoseLimits, independentTimingDisplay, hasTimingDisplayEvidence, bareBedtimeTiming } from "./canonical/format-course";
import { administrationFromClause, courseFromAdministrations, courseFromParallel, courseFromPartialParallel, clauseForAdministration, doseRangeNeedsEndpointPreview } from "./canonical/compile";
import { courseFromR6, courseToR6, projectFreshlyCompiledCourseToR6, administrationToR5, rangeFromFhir, unchangedR6SourceDisplay, isR6DosageInstruction } from "./adapters/canonical-course";
import type { CanonicalCourse, CanonicalAdministration, CanonicalDoseLimit } from "./canonical/course";
import { administrationHasAmountFacts, hasAmountRole } from "./canonical/course";
import { cloneStructuredValue } from "./stable-structure";
import { getDoseQuantityUnit } from "./maps";
/** Replacement wording replays alone only while its clinical projection agrees.
 * Structured edits own current directions; explicitly replaced prose can be
 * shown separately in roundtrip mode without certifying its clinical meaning. */
function sourceDisplayEdit(dosage: FhirDosage, originalText?: string): boolean | string | { authored: string } {
  // Parser rows are immutable by caller contract. Fresh external submissions
  // have no identity marker and verify their supplied fields below.
  if (getFreshDoseSource(dosage)) return false;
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
  const primitive = course.provenance?.data._renderedInstruction as FhirR6PrimitiveElement | undefined;
  const translated = primitive ? selectedCourseHeaderTranslation(primitive, options) : undefined;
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
  dosageNarrativeEvidence,
  getDosageSourceOwnership,
  dosageTextFingerprint,
  DOSAGE_DETAILS_R5_URL, DOSAGE_CONDITION_R5_URL, PARALLEL_COMPONENT_PHASE_ORIGIN_URL, R5_EXPRESSION_SLOT_SOURCE_URL,
  DOSAGE_EXCLUDED_DATES_R5_URL, DOSAGE_EXCLUDED_WEEKDAYS_R5_URL,
  getDosageAlternativeChoice,
  getDosageCondition, getDosageExcludedDates, getDosageExcludedWeekdays
} from "./dosage-course";
import {
  buildCanonicalParallelRegimen
} from "./regimen/parallel-course";
import {
  applyCoordinatedCadenceScopes, composeCoordinatedTimingAnchors,
  materializeTypedContinueCourseDuration, eventAlternativeScheduleProjections,
  scopeTrailingSharedDuration,
  scopeTrailingSharedNegativeInstructions, scopeMedicationConditionTargets
} from "./regimen/coordination-scope";
import { getQuantityComparator, quantityFromR5 } from "./fhir-quantity-operator";
import type { BoundaryPlan } from "./hpsg/signature";
import { createBoundaryPlan, takeBoundaryParsedState } from "./regimen/planner";
import {
  buildRegimenGraph, regimenMemberSequences,
  scopeDelayedTargetAdministrations, scopeSequentialPhaseSemantics, expandRegimenAdjustmentPhases, type RegimenGraph, type PendingPhaseReferences
} from "./regimen/regimen";
import {
  administrationTargetProjections, selectedAdministrationTargetIndex,
  cloneSiteRestrictions,
  projectAdministrationTargetClauses
} from "./hpsg/projection";
import { formatCanonicalClause, formatNativeCanonicalClause, independentTimingText } from "./format";
import { preferredTimingCoding } from "./timing-summary";
import { dailyPositionConflict } from "./execution/engine";
import { canonicalFromFhir, canonicalToFhir, CYCLE_DAY_ELIGIBILITY_EXTENSION_URL, createEmptyCanonicalClause, getAdministrationOffsetMinutes, getTimingSharedCount, INFUSION_CARRIER_VOLUME_EXTENSION_URL } from "./fhir";
import { shiftCanonicalSigClauses } from "./ir";
import { OPENING_NEGATION, resolveSigLocalization, resolveSigWordingLocale, hasClauseFormatOverride, resolveCourseLanguage, formatDailyPositionConflict, type CourseLanguage } from "./i18n";
import { ParserState } from "./parser-state";
import {
  applyPrnReasonCoding,
  applyPrnReasonCodingAsync,
  applySiteCoding,
  applySiteCodingAsync,
  findUnparsedTokenGroups,
  parseClauseState,
  tokenize
} from "./parser";
import type { HpsgSigSegment } from "./hpsg/segmenter";
import { cloneBodySiteSpatialRelation } from "./body-site-spatial";
import { cloneExtensions, cloneI18nRecord } from "./fhir-translations";
import { getDoseUnitSemantics, getQuantityDurationUnit } from "./unit-lexicon";
import {
  applyInstructionSemanticResolvers,
  applyInstructionSemanticResolversAsync
} from "./instruction-semantic-resolver";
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
export {
  parseInstructionActions,
  realizeInstructionGraph
} from "./instruction-graph";
export {
  getInstructionActionLocaleAdapter,
  registerInstructionActionLocaleAdapter
} from "./instruction-action-locale-adapter";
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
import { medicationSourceLocale } from "./locale-detection";
import { baseLanguageTag } from "./localization";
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

interface SegmentCarry {
  routeCode?: ParserState["routeCode"];
  routeText?: ParserState["routeText"];
  unit?: string;
  dose?: number;
  doseRange?: ParserState["doseRange"];
  comparator?: NonNullable<CanonicalSigClause["dose"]>["comparator"];
  siteText?: ParserState["siteText"];
  siteI18n?: ParserState["siteI18n"];
  siteSource?: ParserState["siteSource"];
  siteCoding?: ParserState["siteCoding"];
  siteSpatialRelation?: ParserState["siteSpatialRelation"];
  administrationTargetGroup?: ParserState["administrationTargetGroup"];
}

type MealDashRelation = "meal" | "ac" | "pc";

function parseMealDashValues(token: string): number[] | undefined {
  if (!/^[0-9]+(?:\.[0-9]+)?(?:-[0-9]+(?:\.[0-9]+)?){2,3}$/.test(token)) {
    return undefined;
  }
  const values = token.split("-").map((part) => Number(part));
  if (values.length !== 3 && values.length !== 4) {
    return undefined;
  }
  if (!values.every((value) => Number.isFinite(value) && value >= 0)) {
    return undefined;
  }
  return values;
}

function mealDashEvents(length: number, relation: MealDashRelation): string[] {
  const base =
    relation === "ac"
      ? ["ACM", "ACD", "ACV"]
      : relation === "pc"
        ? ["PCM", "PCD", "PCV"]
        : ["CM", "CD", "CV"];
  if (length === 4) {
    return [...base, "HS"];
  }
  return base;
}

function formatMealDashAmount(value: number): string {
  if (Number.isInteger(value)) {
    return String(value);
  }
  return String(value).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

function expandMealDashSegment(
  segment: HpsgSigSegment
): HpsgSigSegment[] {
  const tokens = tokenize(segment.text);
  if (tokens.length === 0) {
    return [segment];
  }

  const firstToken = tokens[0];
  const values = parseMealDashValues(firstToken.lower);
  if (!values) {
    return [segment];
  }

  let relation: MealDashRelation = "meal";
  let relationIndex = -1;
  for (let i = 1; i < tokens.length; i += 1) {
    const lower = tokens[i].lower.replace(/[.,;:]/g, "");
    if (lower === "ac") {
      relation = "ac";
      relationIndex = i;
      break;
    }
    if (lower === "pc") {
      relation = "pc";
      relationIndex = i;
      break;
    }
  }

  const suffixTokens = tokens
    .filter((token, index) => index !== 0 && index !== relationIndex)
    .map((token) => token.original);
  const events = mealDashEvents(values.length, relation);

  const expanded = values
    .map((value, index) => ({ value, event: events[index] }))
    .filter(({ value }) => value > 0)
    .map(({ value, event }) => {
      const text = [formatMealDashAmount(value), ...suffixTokens, event]
        .filter((part) => part && part.trim().length > 0)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      return {
        text,
        start: segment.start,
        end: segment.end
      };
    })
    .filter((item) => item.text.length > 0);

  if (expanded.length === 0) {
    return [segment];
  }
  return expanded;
}

function expandMealDashSegments(
  segments: HpsgSigSegment[],
  options?: ParseOptions
): HpsgSigSegment[] {
  if (!options?.enableMealDashSyntax) {
    // Current members can split; source-plan relation indices stay unchanged.
    return [...segments];
  }
  const expanded: HpsgSigSegment[] = [];
  for (const segment of segments) {
    expanded.push(...expandMealDashSegment(segment));
  }
  return expanded;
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

/** Maximum-dose fields require the native course renderer for normalized display. */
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
    stage.administrations.some(a => a.phaseStart || a.phaseEnd || a.phaseOrigin ||
      a.syntax?.schedule?.maxDosePerAdministration?.length ||
      a.schedule?.recurrence?.calendarWindow?.end !== a.syntax?.schedule?.boundsEnd));
  const courseProjection = typedRepeatCycle || nativeR5Metadata || parallel
    ? projectNativeR5Course(canonical, {
      bodySitePostcoordination:options?.bodySitePostcoordination,
      includeTranslationExtensions:Boolean(options?.locale||options?.i18n)
    }, true, true, false) : undefined;
  const projectedFhir = courseProjection?.dosages ?? toEzDosages(results.map(item => item.fhir), input);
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
  const displayCourse = results.length > 1 && !prefersSourceInstruction(canonical)
    ? { ...canonical, instruction: undefined } : canonical;
  return {
    input,
    count: results.length,
    items: results,
    fhir,
    fhirNext,
    ...(parallel ? { course: courseProjection!.course } : {}),
    shortText: results.length === 1 ? primary.shortText : formatNativeCourse(displayCourse, "short", options),
    longText: results.length === 1 ? primary.longText : formatNativeCourse(displayCourse, "long", options),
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

/** Yield a parsed clause before advancing carry, so synchronous or asynchronous
 * semantic resolvers can complete before the next clause inherits route/site.
 * Coordination is applied only after all daughters are resolved, and before
 * any clause is lowered to FHIR.
 */
function* iterateCoordinatedSegmentStates(
  options: ParseOptions | undefined,
  boundaryPlan: BoundaryPlan,
  segments: HpsgSigSegment[]
): Generator<ParserState> {
  const independentStarts = boundaryPlan.relations.length ? new Set<number>() : undefined;
  if (independentStarts) {
    for (const edge of boundaryPlan.relations) {
      if (edge.kind !== "independent") continue;
      const segment = boundaryPlan.segments[edge.to];
      if (segment) independentStarts.add(segment.start);
    }
  }
  let carry: SegmentCarry = {};
  for (const segment of segments) {
    if (independentStarts?.has(segment.start)) carry = {};
    const state = takeBoundaryParsedState(
      boundaryPlan, segment.start, segment.end, segment.text
    ) ?? parseClauseState(segment.text, options);
    applyCarryForward(state, carry, options);
    yield state;
    updateCarryForward(carry, state);
  }
}

function scopeCoordinatedSegmentStates(
  states: ParserState[],
  boundaryPlan: BoundaryPlan,
  segments: HpsgSigSegment[],
  input: string
): ReturnType<typeof applyCoordinatedCadenceScopes> | undefined {
  if (!boundaryPlan.relations.length) {
    for (const state of states) materializeTypedContinueCourseDuration(state.primaryClause);
    return;
  }
  return applyCoordinatedCadenceScopes(
    states.map((state, index) => ({
      state,
      start: segments[index].start,
      end: segments[index].end
    })),
    boundaryPlan,
    input
  );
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

function retainComposedMembers<T>(values: readonly T[], absorbed: ReadonlySet<number>): T[] {
  return values.filter((_value, index) => !absorbed.has(index));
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
  const timingKey = state.primaryClause.schedule ? "schedule" : "provisionalSchedule";
  const schedule = state.primaryClause[timingKey];
  const alternatives = !selected && schedule?.eventAlternatives?.length ? eventAlternativeScheduleProjections(schedule,
    `event-count:${sourceAdministration + 1}`, selectedAdministrationTargetIndex(state.primaryClause),
    undefined, state.primaryClause.prn?.enabled === true) : undefined;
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
    const clauses = alternative ? state.clauses.map(clause => clause[timingKey]?.eventAlternatives
      ? { ...clause, sourceProjectionVerified: false, [timingKey]: { ...clause[timingKey], ...alternative.schedule,
        count: alternative.schedule.count, countMax: alternative.schedule.countMax } }
      : clause) : state.clauses;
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
  const coordinationScopes = scopeCoordinatedSegmentStates(states, boundaryPlan, segments, input);
  // Inherited preparations retain donor-local syntax for the wire views.
  // Only the detached diagnostic copy is rebased to its original segment.
  let graphOrigins: Map<ParserState, number> | undefined;
  if (coordinationScopes) for (const scope of coordinationScopes) {
    if (scope.fields.indexOf("instructionGraph") >= 0)
      (graphOrigins ??= new Map()).set(states[scope.to], graphOrigins?.get(states[scope.from]) ?? segments[scope.from].start);
  }
  scopeTrailingSharedDuration(states, segments);
  scopeTrailingSharedNegativeInstructions(states, boundaryPlan, segments, input, graphOrigins);
  let regimenGraph = buildRegimenGraph(boundaryPlan, segments, states);
  // Delayed targets inherit the complete source donor before its anchors split.
  if (regimenGraph.administrationDependencies)
    scopeDelayedTargetAdministrations(states, segments, regimenGraph);
  const memberCount = states.length;
  scopeMedicationConditionTargets(states, boundaryPlan, segments, options, graphOrigins);
  if (states.length !== memberCount)
    regimenGraph = buildRegimenGraph(boundaryPlan, segments, states);
  const pending: PendingPhaseReferences | undefined = regimenGraph.sequences.length &&
    states.some(state => state.primaryClause.schedule?.timingReference === "previous") ? new Map() : undefined;
  scopeSequentialPhaseSemantics(states, segments, regimenGraph, input, options, pending);
  const timingComposition = states.length > 1
    ? composeCoordinatedTimingAnchors(states, boundaryPlan, segments, input)
    : undefined;
  const hasComposedTiming = Boolean(timingComposition?.absorbed.size);
  const outputStates = hasComposedTiming
    ? retainComposedMembers(states, timingComposition!.absorbed)
    : states;
  const outputSegments = hasComposedTiming
    ? retainComposedMembers(segments, timingComposition!.absorbed)
    : segments;
  const outputRegimenGraph = hasComposedTiming
    ? buildRegimenGraph(boundaryPlan, outputSegments)
    : regimenGraph;
  const expanded = expandRegimenAdjustmentPhases(outputStates, outputSegments, outputRegimenGraph, graphOrigins, pending);
  const phaseSequences = regimenMemberSequences(expanded.graph);
  return { regimenGraph, outputStates: expanded.states, outputSegments: expanded.segments,
    outputRegimenGraph: expanded.graph, phaseSequences, coordinationScopes, graphOrigins };
}

/** Resolve typed alternative edges once, before administration projection.
 * Several targets of the same source branch retain one option. */
function regimenAlternativeMembership(
  plan: BoundaryPlan, segments: HpsgSigSegment[],
  coordinationScopes?: ReturnType<typeof applyCoordinatedCadenceScopes>, states?: ParserState[]
): Array<CanonicalAdministration["choice"]> | undefined {
  const edges = plan.relations.filter(edge => edge.kind === "alternative");
  if (!edges.length) return undefined;
  const choices: Array<CanonicalAdministration["choice"]> = [];
  let frontedOrigins: Map<number, number> | undefined;
  if (coordinationScopes) for (const application of coordinationScopes) {
    const ownership = application.frontedCondition;
    if (ownership) (frontedOrigins ??= new Map()).set(ownership.member, ownership.origin);
  }
  // An OTHERWISE complement establishes its consequent. Its conjunctions and
  // inner choices stay inside that constituent. Ordinary dosage alternatives
  // retain their independently required concurrent administrations.
  const branchOwners = new Map<number, number>();
  for (const relation of plan.relations) {
    if (relation.complementCondition) {
      const origin = frontedOrigins?.get(relation.from);
      if (origin !== undefined && !branchOwners.has(origin)) branchOwners.set(origin, origin);
    }
    if (relation.kind === "alternative" &&
        (relation.complementCondition || relation.to === relation.from + 1 &&
         relation.connectorKind === "disjunction" && branchOwners.has(relation.from))) {
      branchOwners.set(relation.to, relation.to);
    } else if (!relation.complementCondition && relation.to === relation.from + 1 &&
        relation.kind === "coordination" && relation.connectorKind === "conjunction" &&
        branchOwners.has(relation.from)) {
      branchOwners.set(relation.to, branchOwners.get(relation.from)!);
    }
  }
  const branchOwner = (index: number) => {
    const direct = branchOwners.get(index);
    if (direct !== undefined) return direct;
    // Only an actual selected fronted constituent can share the antecedent.
    // Original plan identities survive later member absorption and expansion.
    const origin = frontedOrigins?.get(index);
    return origin === undefined ? index : branchOwners.get(origin) ?? index;
  };
  const parent = new Map<number, number>();
  const root = (index: number): number => {
    let current = index;
    while (parent.has(current) && parent.get(current) !== current) current = parent.get(current)!;
    return current;
  };
  for (const edge of edges) {
    const from = branchOwner(edge.from), to = branchOwner(edge.to);
    if (!parent.has(from)) parent.set(from, from);
    if (!parent.has(to)) parent.set(to, to);
    const left = root(from), right = root(to);
    parent.set(Math.max(left, right), Math.min(left, right));
  }
  const groups = new Map<number, number[]>();
  for (const member of parent.keys()) {
    const group = root(member);
    const members = groups.get(group) ?? [];
    members.push(member); groups.set(group, members);
  }
  const ordered = [...groups.values()].map(members => members.sort((a, b) => a - b))
    .sort((left, right) => left[0] - right[0]);
  const sourceChoices = new Map<number, NonNullable<CanonicalAdministration["choice"]>>();
  for (let group = 0; group < ordered.length; group++) {
    for (const member of ordered[group])
      sourceChoices.set(member, { groupId: "choice-" + (group + 1), branchId: "branch-" + (member + 1) });
  }
  for (let member = 0; member < plan.segments.length; member++) {
    const choice = sourceChoices.get(branchOwner(member));
    if (!choice) continue;
    const source = plan.segments[member];
    for (let index = 0; index < segments.length; index++) {
      const start = states?.[index].regimenChoiceSource ?? segments[index].start;
      if (start >= source.start && start < source.end)
        choices[index] = choice;
    }
  }
  return choices;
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
  const { regimenGraph, outputStates, outputSegments, outputRegimenGraph, phaseSequences, coordinationScopes, graphOrigins } =
    composeParsedStates(input, boundaryPlan, segments, states, options);
  const alternativeChoices = regimenAlternativeMembership(boundaryPlan, outputSegments, coordinationScopes, outputStates);
  const memberProjections = projectCanonicalBatchMembers(outputStates, alternativeChoices);
  const canonicalParallel = prepareCanonicalParallel(outputStates, outputSegments, boundaryPlan, outputRegimenGraph, memberProjections);
  const hasParallel = canonicalParallel.kind === "resolved" ||
    canonicalParallel.kind === "unresolved" && Boolean(canonicalParallel.tracks);
  const rawResults: ParseResult[] = [];
  const projectedBatches: ParseResult[][] = [];

  for (let index = 0; index < outputSegments.length; index += 1) {
    const projected = buildParseResults(outputStates[index], options, phaseSequences[index],
      !hasParallel, memberProjections[index],
      memberProjections.length > 1 || memberProjections[index].length > 1);
    projectedBatches.push(projected);
    rawResults.push(...projected);
  }

  // Complete native clinical meaning before any course-level projection.
  // Diagnostic spans are independently cloned/rebased below. In particular,
  // do not serialize R6/R5 here and then serialize them a second time in the
  // whole-course result builder.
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
  for (let index = 0; index < projectedBatches.length; index += 1) {
    const shiftedSpans = new WeakSet<object>();
    for (const result of projectedBatches[index]) {
      rebaseParseResult(result, input, outputSegments[index].start, shiftedSpans, graphOrigins?.get(outputStates[index]));
    }
  }

  const results = rawResults;
  const primary = resolvePrimaryParseResult(results, input, options);
  return buildWholeCourseResult(input, results, primary, segments, regimenGraph, options,
    parallel ? { canonical: parallel } : undefined);
}

export function parseSig(input: string, options?: ParseOptions): ParseBatchResult {
  const boundaryPlan = createBoundaryPlan(input, options);
  const segments = expandMealDashSegments(boundaryPlan.segments, options);
  const states: ParserState[] = [];
  for (const state of iterateCoordinatedSegmentStates(options, boundaryPlan, segments)) {
    applyPrnReasonCoding(state, options);
    applySiteCoding(state, options);
    applyInstructionSemanticResolvers(state, options);
    states.push(state);
  }
  return finishParsedBatch(input, options, boundaryPlan, segments, states);
}

export function lintSig(input: string, options?: ParseOptions): LintBatchResult {
  const boundaryPlan = createBoundaryPlan(input, options);
  const segments = expandMealDashSegments(boundaryPlan.segments, options);
  const states: ParserState[] = [];
  for (const state of iterateCoordinatedSegmentStates(options, boundaryPlan, segments)) {
    applyPrnReasonCoding(state, options);
    applySiteCoding(state, options);
    states.push(state);
  }
  const { outputStates, outputSegments, phaseSequences, coordinationScopes, graphOrigins } =
    composeParsedStates(input, boundaryPlan, segments, states, options);
  const alternativeChoices = regimenAlternativeMembership(boundaryPlan, outputSegments, coordinationScopes, outputStates);
  const memberProjections = projectCanonicalBatchMembers(outputStates, alternativeChoices);
  const results: LintResult[] = [];

  for (let index = 0; index < outputSegments.length; index += 1) {
    const segment = outputSegments[index];
    const state = outputStates[index];
    const groups = findUnparsedTokenGroups(state, true);
    const recognizedIssues: LintIssue[] = groups.map((group) => {
      const shiftedRange = shiftRange(group.range, segment.start);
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
    const shiftedSpans = new WeakSet<object>();
    for (const result of projected) {
      rebaseParseResult(result, input, segment.start, shiftedSpans, graphOrigins?.get(state));
      const issues = [...recognizedIssues];
      issues.push(
        ...buildSemanticLintIssues(result, input, {
          start: segment.start,
          end: segment.start + segment.text.length
        }, options)
      );
      results.push({ result, issues });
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
  const segments = expandMealDashSegments(boundaryPlan.segments, options);
  const states: ParserState[] = [];
  for (const state of iterateCoordinatedSegmentStates(options, boundaryPlan, segments)) {
    await applyPrnReasonCodingAsync(state, options);
    await applySiteCodingAsync(state, options);
    await applyInstructionSemanticResolversAsync(state, options);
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
  if (dosage.modifierExtension?.some(marker => marker.url === PROVISIONAL_TIMING_EXTENSION_URL && marker.valueTiming)) return true;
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
  const timingLabel = dosage.timing?.code?.text;
  // Retain the code identity until the native qualifier can prove that the
  // bedtime advice and this clock refer to the same daily administration.
  if (repeat?.timeOfDay?.length === 1 && dosage.additionalInstruction?.length &&
      bareBedtimeTiming(dosage.timing?.code)) return true;
  if (dosage.timing?.code && hasTimingDisplayEvidence(dosage.timing.code) &&
      independentTimingDisplay(preferredTimingCoding(dosage.timing, true),
        resolveSigWordingLocale(options?.locale, options?.i18n), dosage.timing.code)) return true;
  if (timingLabel && independentTimingText(timingLabel, dosage.timing?.repeat) &&
      !preferredTimingCoding(dosage.timing!)?.code) return true;
  // Native quantities retain opaque duration units and independent endpoints.
  const duration = dosage.timing?.repeat?.boundsDuration;
  const durationRange = dosage.timing?.repeat?.boundsRange;
  if (duration?._unit || durationRange?.low?._unit || durationRange?.high?._unit) return true;
  if (duration?.value !== undefined && !getQuantityDurationUnit(duration) ||
      durationRange?.low?.value !== undefined && !getQuantityDurationUnit(durationRange.low) ||
      durationRange?.high?.value !== undefined && !getQuantityDurationUnit(durationRange.high)) return true;
  const missingSite = !dosage.site?.text && !dosage.site?.coding?.some(coding => coding.code);
  const siteReference = dosage.siteReference;
  if (siteReference &&
      siteReferenceWording(siteReference, resolveSigWordingLocale(options?.locale, options?.i18n))) return true;
  if (dosage.modifierExtension?.some(extension => extension.url === PARALLEL_COMPONENT_PHASE_ORIGIN_URL ||
      extension.url === DOSAGE_DETAILS_R5_URL &&
      extension.extension?.some(child => child.url === "timingOffsets" || missingSite &&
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
  // A companion-only translation has no scalar source for roundtrip replay.
  // The native owner selects it without inventing administration facts.
  if (!primary && !dosage.method && dosage.text?.trim() &&
      options?.realizationMode !== "roundtrip") return true;
  // Companion directions remain independent beside an authored dose or method.
  // Reuse the native owner that already preserves both supplied facts.
  if (dosage._text && !dosage.text?.trim() && firstTranslationContent(dosage._text)) return true;
  if (primary?.extension?.some(extension => extension.url === R5_EXPRESSION_SLOT_SOURCE_URL)) return true;
  // The compact clause has no amount-role wording slot. A selected primitive
  // companion belongs beside this same quantity in the native renderer.
  if (primary?.type?._text && (getPrimitiveTranslation(primary.type._text,
      resolveSigWordingLocale(options?.locale, options?.i18n)) ||
      defaultAmountRoleWording(primary.type))) return true;
  if (primary?.type?.coding?.some(coding => coding._display) &&
      (suppliedAmountRoleWording(primary.type, resolveSigWordingLocale(options?.locale, options?.i18n)) ||
       defaultAmountRoleWording(primary.type))) return true;
  if ((dosage.doseAndRate?.length ?? 0) > 1 || primary?.type && hasAmountRole(primary.type)) return true;
  if ((primary?.rateQuantity || primary?.rateRatio || primary?.rateRange || primary?.doseExpression || primary?.rateExpression) &&
      !dosage.text?.trim()) return true;
  // Normalization is the default, including when no mode is supplied.
  // Explicit source replay keeps its separate authored-text behavior.
  if (!canReplaySource(options) &&
      (primary?.rateQuantity || primary?.rateRatio || primary?.rateRange ||
       primary?.doseExpression || primary?.rateExpression || dosage.maxDosePerPeriod?.length ||
       dosage.maxDosePerAdministration || dosage.maxDosePerLifetime || dosage.safety ||
       dosage.condition?.length || dosage.modifierExtension?.some(extension =>
         extension.url === DOSAGE_CONDITION_R5_URL) ||
       dosage.siteReference || dosage.excludedDates?.length ||
       dosage.extension?.some(extension => extension.url === DOSAGE_EXCLUDED_WEEKDAYS_R5_URL) ||
       dosage.modifierExtension?.some(extension => extension.url === DOSAGE_EXCLUDED_DATES_R5_URL))) return true;
  const range = primary?.doseRange;
  return Boolean(range && (getQuantityComparator(range.low) || getQuantityComparator(range.high) ||
    range.low?.value !== undefined && range.high?.value !== undefined &&
    (range.low.unit ?? getDoseQuantityUnit(range.low)) !==
    (range.high.unit ?? getDoseQuantityUnit(range.high)) ||
    doseRangeNeedsEndpointPreview(range, resolveSigWordingLocale(options?.locale, options?.i18n))));
}

// Reuse immutable rows only while the ordered row identities match. Options and live formatting remain
// outside the decoded view, including regional and custom wording.
type PreviewInput = FhirR6DosageInstructionInput | FhirDosage[];
let coursePreviews = new WeakMap<PreviewInput, { course: CanonicalCourse; rows?: FhirDosage[] }>();
let coursePreviewCount = 0;
function previewCourse(input: PreviewInput): CanonicalCourse {
  const reusable = nativeTargetVocabulary();
  if (reusable) {
    const known = coursePreviews.get(input);
    if (known && (!Array.isArray(input) || known.rows?.length === input.length &&
        input.every((row, index) => row === known.rows![index]))) return known.course;
  }
  const course = Array.isArray(input)
    ? courseFromR5(input, undefined, undefined, undefined, true)
    : courseFromR6(input, true);
  if (reusable) {
    if (coursePreviewCount === 16) {
      coursePreviews = new WeakMap();
      coursePreviewCount = 0;
    }
    coursePreviews.set(input, { course, rows: Array.isArray(input) ? input.slice() : undefined });
    coursePreviewCount++;
  }
  return course;
}

/** Apply display defaults without changing the supplied plain options. */
function defaultFormatOptions(options?: FormatBatchOptions, separator?: string): FormatBatchOptions {
  if (options?.realizationMode !== undefined && separator === undefined) return options;
  const result: FormatBatchOptions = options ? Object.assign({}, options) : {};
  result.realizationMode = options?.realizationMode ?? "normalized";
  if (separator !== undefined) result.separator = separator;
  return result;
}

// A verified standalone instruction has no method, route, site, dose
// or timing whose decoding depends on the preview locale. Keep the clause
// only. Wording, including registered callbacks, belongs to the current call.
let instructionPreviews = new WeakMap<EzDosage, CanonicalSigClause>();
let instructionPreviewCount = 0;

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
    const source = options?.realizationMode === "normalized" ? undefined : unchangedR6SourceDisplay(oneOrCourse, options);
    if (source !== undefined) return selectedCourseHeaderTranslation(oneOrCourse._renderedInstruction, options) ?? source;
    return formatCanonicalCourse(previewCourse(oneOrCourse), style, options);
  }
  const dosage = oneOrCourse as EzDosage;
  if (options?.realizationMode === "normalized" && nativeTargetVocabulary()) {
    const known = instructionPreviews.get(dosage);
    if (known) {
      const localization = resolveSigLocalization(options.locale, options.i18n);
      if (!hasClauseFormatOverride(localization, style))
        return formatCanonicalClause(known, style, localization, options);
    }
  }
  const { text: originalText, agreement } = dosageNarrativeEvidence(dosage);
  const edit = sourceDisplayEdit(dosage, originalText);
  if (typeof edit === "string" && canReplaySource(options)) return edit;
  if (agreement === false || edit !== false) {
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
  if (needsNativeR5Preview(dosage, options)) {
    // An agreed, fully covered graph is already a canonical clause. Only
    // independent directions and course facts require member reconciliation.
    if (options?.realizationMode === "normalized" && !dosage.doseAndRate?.length && !dosage.method &&
        !dosage._text && !dosage._patientInstruction && !dosage.timing && !dosage.modifierExtension?.length && !dosage.route &&
        !dosage.site && !dosage.siteReference && !dosage.condition?.length && !dosage.excludedDates?.length &&
        !dosage.safety && !hasMaximumDoseForDisplay(dosage) && agreement === true &&
        hasUneditedSingleMemberHeader(dosage)) {
      const localization = resolveSigLocalization(options?.locale, options?.i18n);
      if (!hasClauseFormatOverride(localization, style)) {
        const clause = deserializeCanonicalContext(dosage, options);
        if (clause.instructionGraph?.actions.length && clause.instructionGraph.coverage?.complete) {
          markOriginalGraphSource(dosage, clause, options);
          if (nativeTargetVocabulary()) {
            if (instructionPreviewCount === 16) {
              instructionPreviews = new WeakMap();
              instructionPreviewCount = 0;
            }
            instructionPreviews.set(dosage, clause);
            instructionPreviewCount++;
          }
          return formatCanonicalClause(clause, style, localization, options);
        }
      }
    }
    return formatCanonicalCourse(courseFromR5([dosage], undefined, undefined, undefined, true), style, options);
  }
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
    if (canReplaySource(options) && dosage.text?.trim()) {
      return dosage.text;
    }
    const clause = canonicalFromFhir(dosage, options);
    const localization = resolveSigLocalization(options?.locale, options?.i18n);
    return provisionalFhirDisplay(dosage, clause, style, localization, options, false);
  }
  // Explicit roundtrip can replay a verified derivation (e.g. a daily
  // total divided into doses). Never substitute it for a localized label.
  const primary = dosage.doseAndRate?.[0];
  if (canReplaySource(options) && dosage.text && (
    primary?.rateQuantity || primary?.rateRatio || primary?.rateRange ||
    primary?.doseExpression || primary?.rateExpression || primary?.doseQuantity?.unit?.includes("/kg") ||
    dosage.condition?.length || dosage.safety || dosage.siteReference ||
    dosage.excludedDates?.length || hasDisplayRelevantModifier
  )) return dosage.text;
  const clause = canonicalFromFhir(dosage, options);
  // Roundtrip can reuse an HPSG-owned source quantity omitted from the
  // auxiliary action graph only when the persisted R5 clinical projection
  // STILL matches. A newly added/edited dose invalidates that source replay.
  // Other format modes need that proof only when the live dose was removed.
  markOriginalGraphSource(dosage,clause,options);
  const localization = resolveSigLocalization(options?.locale, options?.i18n);
  const nativeDefault = displayCondition || displayExcludedDates.length || displayExcludedWeekdays.length
    ? (target: "short" | "long") => {
      let body = formatNativeCanonicalClause(clause, target, localization, options);
      if (target === "short") {
        if (displayCondition) body = appendMedicationConditionText(body, displayCondition, options);
        if (displayExcludedDates.length)
          body = appendMedicationExcludedDatesText(body, displayExcludedDates, options);
        if (displayExcludedWeekdays.length)
          body = appendMedicationExcludedWeekdaysText(body, displayExcludedWeekdays, options);
      }
      return body;
    } : undefined;
  return formatCanonicalClause(clause, style, localization, options, nativeDefault);
}

export function formatSigBatch(
  dosages:FhirDosage[],style:"short"|"long"="short",options?:FormatBatchOptions
):string {
  const separator=options?.separator??", ";
  const sequence=dosages[0]?.sequence??1;
  let hasCourse=false,hasChoice=false,hasCondition=false;
  // One classification walk. Do not format through an R6 intermediary or
  // repeat a whole-array scan for each independent classification flag.
  for(const dosage of dosages){
    const repeat = dosage.timing?.repeat;
    if ((dosage.sequence ?? 1) !== sequence || repeat?.extension?.length && getTimingSharedCount(repeat)) hasCourse = true;
    for(const e of dosage.modifierExtension??[]) {
      if(e.url===DOSAGE_DETAILS_R5_URL||e.url===PARALLEL_COMPONENT_PHASE_ORIGIN_URL)hasCourse=true;
      else if(e.url===DOSAGE_CONDITION_R5_URL)hasCondition=true;
    }
    if(!hasChoice&&getDosageAlternativeChoice(dosage))hasChoice=true;
  }
  if(hasCourse||hasChoice) {
    // The complete native group owns choice wording; individual row previews
    // may already need that formatter for their independent clinical facts.
    return formatCanonicalCourse(previewCourse(dosages),style,
      defaultFormatOptions(options, hasCourse ? undefined : separator));
  }
  // A conditional target can split one instruction into several parallel rows.
  // Only the complete course can distinguish the same warning occurrence
  // from independently authored warnings. Standalone defaults remain complete.
  if(hasCondition && style==="long" && dosages.length>1 && options?.realizationMode!=="roundtrip" &&
      dosages.some(row=>row.extension?.some(e=>e.url===MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL)) &&
      !hasClauseFormatOverride(resolveSigLocalization(options?.locale,options?.i18n),style)) {
    const course=previewCourse(dosages);
    if(course.stages[0]?.administrations.some(member=>
        (course.provenance?.sourceTextAgreed || !member.predicate) &&
        member.syntax?.instructionGraph?.relations?.some(relation=>relation.targetBindingComplete)))
      return formatCanonicalCourse(course,style,options);
  }
  // After group classification a single row needs neither a separator nor
  // sentence detection. Preserve custom whitespace except for a blank result.
  if (dosages.length === 1) {
    const value = formatSig(dosages[0], style, options);
    return value.trim() ? value : "";
  }
  const text:string[]=[];
  let completeSentences=style==="long"&&options?.separator===undefined;
  const delayed=dosages.map(dosage=>({delayMinutes:dosage.modifierExtension?.length?getAdministrationOffsetMinutes(dosage):undefined,
    predicate:dosage.modifierExtension?.find(entry=>entry.url===DOSAGE_CONDITION_R5_URL),
    asNeeded:dosage.asNeeded||Boolean(dosage.asNeededFor?.length),asNeededFor:dosage.asNeededFor,
    cycleDays:dosage.modifierExtension?.find(entry=>entry.url===CYCLE_DAY_ELIGIBILITY_EXTENSION_URL),
    excludedWeekdays:dosage.extension?.find(entry=>entry.url===DOSAGE_EXCLUDED_WEEKDAYS_R5_URL),
    excludedDates:dosage.modifierExtension?.find(entry=>entry.url===DOSAGE_EXCLUDED_DATES_R5_URL),
    schedule:{recurrence:dosage.timing?.repeat,code:dosage.timing?.code,explicitEvents:dosage.timing?.event}}));
  for(let index=0;index<dosages.length;index++){
    const value=formatSig(dosages[index],style,memberDelayOptions(delayed,delayed[index],options)),trimmed=value.trim();
    if(!trimmed)continue;
    text.push(value);
    if(completeSentences&&!/[.!?。]$/.test(trimmed))completeSentences=false;
  }
  if (style === "short" && options?.separator === undefined && hasCondition &&
      !hasClauseFormatOverride(resolveSigLocalization(options?.locale, options?.i18n), style))
    for (let i = 0; i + 1 < text.length; i++) text[i] = text[i].replace(/\.$/u, "");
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
    const memberOptions = memberDelayOptions(stage.administrations, administration, options);
    items.push({
      fhir: projection,
      shortText: formatNativeAdministration(administration, "short", memberOptions, compiled, undefined, stage.safety, stage.provenance),
      longText: formatNativeAdministration(administration, "long", memberOptions, compiled, undefined, stage.safety, stage.provenance),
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
  const locale=resolveSigWordingLocale(options?.locale, options?.i18n);
  const prefix=words.incompleteInterpretation;
  const maximums: string[] = [];
  const limits: CanonicalDoseLimit[] = [];
  const hasValue = (quantity: FhirQuantity | undefined): quantity is FhirQuantity =>
    quantity?.value !== undefined && Number.isFinite(quantity.value);
  // Keep the provisional display's existing admission policy. The shared
  // native renderer supplies wording without changing the retained wire.
  if (hasValue(dosage.maxDosePerAdministration))
    limits.push({ scope: "administration", amount: quantityFromR5(dosage.maxDosePerAdministration) });
  if (hasValue(dosage.maxDosePerLifetime))
    limits.push({ scope: "lifetime", amount: quantityFromR5(dosage.maxDosePerLifetime) });
  for (const period of dosage.maxDosePerPeriod ?? []) {
    if (hasValue(period.numerator) && hasValue(period.denominator))
      limits.push({ scope: "period", amount: quantityFromR5(period.numerator), period: quantityFromR5(period.denominator) });
  }
  for (const amount of (dosage as EzDosage).doseAndRate ?? []) {
    if (amount.doseExpression)
      maximums.push(unevaluatedExpressionText(amount.doseExpression, "dose",words,locale));
    if (amount.rateExpression)
      maximums.push(unevaluatedExpressionText(amount.rateExpression, "rate",words,locale));
  }
  const nativeDefault = (target: "short" | "long") => {
    const recognized = formatNativeCanonicalClause(clause, target, localization, options).trim();
    const limitText = limits.length ? formatDoseLimits(limits, target, { localization, words, locale }) : "";
    // The condition qualifies the administration and its amount expressions.
    // Independent maxima follow the qualified primary, in either preview style.
    let body = joinGeneratedClauses([recognized, ...maximums].filter(Boolean));
    if (target === "short") {
      const adjuncts = clause.clinicalAdjuncts;
      if (adjuncts?.condition) body = appendMedicationConditionText(body, adjuncts.condition, options);
      if (adjuncts?.excludedDates?.length)
        body = appendMedicationExcludedDatesText(body, adjuncts.excludedDates, options);
      if (adjuncts?.excludedWeekdays?.length)
        body = appendMedicationExcludedWeekdaysText(body, adjuncts.excludedWeekdays, options);
    }
    body = joinGeneratedClauses([body, limitText].filter(Boolean));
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
  const { text: originalText, agreement } = dosageNarrativeEvidence(dosage);
  const edit = sourceDisplayEdit(dosage, originalText);
  const replacementText = typeof edit === "string" && canReplaySource(options) ? edit : undefined;
  const unverified = replacementText === undefined &&
    (agreement === false || edit !== false);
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
  const maximumDoseSource = canReplaySource(options) && !unverified && hasMaximumDose &&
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
  const exactSource = replacementText ?? maximumDoseSource ?? (canReplaySource(options) && !unverified && guarded ? dosage.text : undefined);
  const authored = typeof edit === "object" && options?.realizationMode === "roundtrip" ? edit.authored : undefined;
  const shortAuthored = authored ? { text: authored, rendered: false } : undefined;
  const longAuthored = authored ? { text: authored, rendered: false } : undefined;
  let nativeDefault: ((target: "short" | "long") => string) | undefined;
  if (!exactSource && !nativeCourse && !suppressMaximumDisplay) {
    const condition = getDosageCondition(dosage);
    const exclusions = getDosageExcludedDates(dosage);
    const excludedWeekdays = getDosageExcludedWeekdays(dosage);
    if (condition || exclusions.length || excludedWeekdays.length) nativeDefault = target => {
      let body = formatNativeCanonicalClause(clause, target, localization, options);
      if (target === "short") {
        if (condition) body = appendMedicationConditionText(body, condition, options);
        if (exclusions.length) body = appendMedicationExcludedDatesText(body, exclusions, options);
        if (excludedWeekdays.length) body = appendMedicationExcludedWeekdaysText(body, excludedWeekdays, options);
      }
      return body;
    };
  }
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
  compileStandaloneAdministration = true,
  severalMembers = false
): ParseResult {
  const canonicalClauses = projection?.clauses ?? state.clauses.slice();
  const choice = projection?.choice;
  const clause = getPrimaryClause(canonicalClauses, state.input);
  const localization = resolveSigLocalization(options?.locale, options?.i18n);
  const graphUnderstoodSpans: TextRange[] = [];
  for (const candidate of canonicalClauses) {
    for (const instruction of candidate.additionalInstructions ?? []) {
      for (const evidence of instruction.evidence ?? []) graphUnderstoodSpans.push(...evidence.spans);
    }
    const graph = candidate.instructionGraph;
    // A copied alternative retains the donor's coordinates for interchange.
    // Its spans cannot account for text in the recipient's local token stream.
    if (!graph || graph.sourceProjectionVerified === false && graph.sourceText !== state.input) continue;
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
  const guardRanges = adjunct?.localRanges?.length ? adjunct.localRanges :
    adjunct?.evidence?.reduce<TextRange[]>((ranges, evidence) => {
      ranges.push(...evidence.spans);
      return ranges;
    }, []);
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
  // A label requested in another language cannot replay the source. The course
  // wording carries the guard and every limit unless source is unrealized.
  // "No fever or rash" stays as written: its negation may govern both findings.
  const guard = adjunct?.condition;
  const openNegation = (guard?.kind === "any" || guard?.kind === "all") && (guard.conditions[0]?.kind === "not" || guard.conditions[0]?.kind === "state" && !guard.conditions[0].finding &&
      OPENING_NEGATION.test(guard.conditions[0].name)) &&
    guard.conditions.slice(1).every(value => value.kind === "state" && value.expected);
  // "Use caution when driving": a reason written straight after another instruction can belong to that instruction.
  const sharedReason = clause.prn?.reason && clause.evidence.some(item => item.lexicalCategory === "prn" && item.spans.some(span =>
    clause.instructionGraph?.actions.some(action => action.span.end <= span.start && !clause.rawText.slice(action.span.end, span.start).trim())));
  const wordsAnotherLanguage = Boolean(options?.locale) && !openNegation && !sharedReason && !hasUnrealizedTypedConditionSource && !hasUnrealizedLexicalTail &&
    baseLanguageTag(options!.locale!) !== medicationSourceLocale(clause.rawText, options!.locale);
  const retainsSourceText = clause.sourceProjectionVerified !== false && Boolean(
    clause.clinicalQuantity ||
    // Preserve the authored anatomy and separate per-target wording on the
    // source label. Normalized previews still render the selected allocation.
    clause.evidence.some(item => item.rule === "hpsg.lex.site.distributive") ||
    (adjunct?.localRanges?.length && !guardRenderedByInstruction) ||
    clause.schedule?.maxDosePerPeriod?.length || clause.schedule?.maxDosePerAdministration?.length ||
    hasUnrealizedTypedConditionSource ||
    hasUnrealizedLexicalTail
  );
  // One member of several dosage rows keeps its authored fragment. Nothing in it
  // is unread, so it must not appear as older directions beside the current dose.
  const coveredFragment = severalMembers && !clause.clinicalQuantity &&
    !hasUnrealizedTypedConditionSource && !hasUnrealizedLexicalTail;
  const useOriginalText = retainsSourceText && !wordsAnotherLanguage;
  const wordedMember = retainsSourceText && !useOriginalText
    ? administrationFromClause(clause, undefined, sequence, state.relativePhaseStart) : undefined;
  // The caller's whole-clause formatter is applied once, to the finished default below.
  const defaultOnly = (style: "short" | "long") => hasClauseFormatOverride(localization, style)
    ? (context: { defaultText: string }) => context.defaultText : undefined;
  const memberOptions = wordedMember && (options?.i18n || defaultOnly("short") || defaultOnly("long"))
    ? { ...options, i18n: { ...options?.i18n, formatShort: defaultOnly("short"), formatLong: defaultOnly("long") } } : options;
  let shortText = useOriginalText
    ? clause.rawText
    : wordedMember
      ? formatNativeAdministration(wordedMember, "short", memberOptions)
      : formatNativeCanonicalClause(clause, "short", localization, options);
  let longText = useOriginalText
    ? clause.rawText
    : wordedMember
      ? formatNativeAdministration(wordedMember, "long", memberOptions)
      : formatNativeCanonicalClause(clause, "long", localization, options);
  // Source replay can already display a local guard. A regenerated short
  // preview must realize the resolved condition even when its source span remains.
  // A member worded from its native facts already states its guard and exclusions.
  const condition = wordedMember ? undefined : adjunct?.condition;
  if (condition && !guardRenderedByInstruction && (!useOriginalText || !adjunct?.localRanges?.length)) {
    shortText = appendMedicationConditionText(shortText, condition, options);
    if (useOriginalText)
      longText = appendMedicationConditionText(longText, condition, options);
  }
  // A local exclusion range owns authorship, but only source replay displays it.
  // Regenerated option previews still need the complete typed date restriction.
  if (!wordedMember && clause.clinicalAdjuncts && (!useOriginalText || !clause.clinicalAdjuncts.localRanges?.length)) {
    const excludedDates = clause.clinicalAdjuncts.excludedDates ?? [];
    if (excludedDates.length) {
      shortText = appendMedicationExcludedDatesText(shortText, excludedDates, options);
      if (useOriginalText) longText = formatNativeCanonicalClause(clause, "long", localization, options);
    }
  }
  // A local source range preserves authorship, but only source replay displays
  // its exclusion. Every regenerated short preview needs the typed qualifier.
  const excludedWeekdays = wordedMember ? undefined : adjunct?.excludedWeekdays;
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
    (!useOriginalText || coveredFragment) && !customLong);
  const tokenUnderstoodByGraph = (value: { sourceStart: number; sourceEnd: number }): boolean =>
    sourceRangeUnderstoodByGraph({ start: value.sourceStart, end: value.sourceEnd });
  const consumedTokens: string[] = [];
  const leftoverParts: string[] = [];
  for (const token of state.tokens) {
    if (state.consumed.has(token.index) || tokenUnderstoodByGraph(token)) {
      consumedTokens.push(token.original);
    } else {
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

  // Parallel members normally skip standalone lowering. Only a possible
  // count conflict needs its native schedule here, using the same rules
  // as lint and execution (including PRN and explicit-event exemptions).
  const timing = clause.schedule;
  const clockConflict = dailyPositionConflict(administration ?? (timing?.frequency &&
    (timing.timeOfDay?.length ?? 0) + (timing.when?.length ?? 0) > timing.frequency
    ? administrationFromClause(clause, longText, sequence, state.relativePhaseStart, !customLong) : undefined));
  return {
    fhir,
    shortText,
    longText,
    warnings: clockConflict ? [...state.warnings, formatDailyPositionConflict(clockConflict,
      resolveCourseLanguage(options?.locale, options?.i18n, localization))] : state.warnings,
    meta: {
      consumedTokens,
      leftoverText: leftoverParts.length ? leftoverParts.join(" ") : undefined,
      normalized: buildNormalizedMetaFromClause(clause, fhir, options),
      canonical: {
        clauses: canonicalClauses,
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
  projections: readonly CanonicalMemberProjection[] = projectCanonicalMembers(state),
  severalMembers = projections.length > 1
): ParseResult[] {
  return projections.map(projection =>
    buildParseResult(state, options, projection, sequence, compileStandaloneAdministration, severalMembers));
}

function applyCarryForward(internal: ParserState, carry: SegmentCarry, options?: ParseOptions): void {
  const routeChanged = internal.routeCode && carry.routeCode
    ? internal.routeCode !== carry.routeCode
    : Boolean(internal.routeText && carry.routeText && internal.routeText !== carry.routeText);
  if (routeChanged) {
    // An explicit new route starts a new site-inheritance scope. Only the
    // donor carry is cleared; a locally authored recipient site stays intact.
    carry.siteText = undefined;
    carry.siteI18n = undefined;
    carry.siteSource = undefined;
    carry.siteCoding = undefined;
    carry.siteSpatialRelation = undefined;
    carry.administrationTargetGroup = undefined;
  }
  if (!internal.routeCode && !internal.routeText) {
    if (carry.routeCode) {
      internal.routeCode = carry.routeCode;
    }
    if (!internal.routeText && carry.routeText) {
      internal.routeText = carry.routeText;
    }
  }

  if (!internal.unit && carry.unit) {
    internal.unit = carry.unit;
  }

  // An unexpanded side word contradicts the donor's anatomy. Keep its wording
  // instead of assigning the previous side to this administration.
  if (!internal.siteText && !internal.siteCoding && (carry.siteText || carry.siteCoding) &&
      !internal.tokens.some((_, index) =>
        ellipticalSideAt({ tokens: internal.tokens, options, dateSpans: [] }, index))) {
    internal.siteText = carry.siteText;
    internal.siteI18n = carry.siteI18n;
    internal.siteSource = carry.siteSource;
    internal.siteCoding = carry.siteCoding;
    internal.siteSpatialRelation = carry.siteSpatialRelation;
    const group = carry.administrationTargetGroup;
    // A site carried from an earlier segment retains its meaning, not the
    // donor's segment-local provenance. Rebase must never shift those spans
    // as if they originated in the recipient.
    internal.administrationTargetGroup = group && {
      ...group,
      range: undefined,
      targets: group.targets.map(target => ({
        ...target,
        range: undefined,
        evidence: undefined,
        restrictions: target.restrictions?.map(restriction => ({
          ...restriction,
          range: undefined,
          markerRange: undefined,
          predicate: { ...restriction.predicate, range: undefined }
        }))
      }))
    };
  }

  if (
    internal.dose === undefined &&
    internal.doseRange === undefined &&
    !internal.primaryClause.clinicalQuantity &&
    (carry.dose !== undefined || carry.doseRange !== undefined) &&
    internal.unit &&
    internal.unit === carry.unit
  ) {
    if (carry.doseRange) internal.doseRange = { ...carry.doseRange };
    else internal.dose = carry.dose;
    if (carry.comparator && internal.primaryClause.dose)
      internal.primaryClause.dose.comparator = carry.comparator;
  }
}

function updateCarryForward(carry: SegmentCarry, internal: ParserState): void {
  if (internal.routeCode) {
    carry.routeCode = internal.routeCode;
  }
  if (internal.routeText) {
    carry.routeText = internal.routeText;
  }
  if (internal.unit) {
    carry.unit = internal.unit;
  }
  if (internal.siteText || internal.siteCoding) {
    carry.siteText = internal.siteText;
    carry.siteI18n = internal.siteI18n;
    carry.siteSource = internal.siteSource;
    carry.siteCoding = internal.siteCoding;
    carry.siteSpatialRelation = internal.siteSpatialRelation;
    carry.administrationTargetGroup = internal.administrationTargetGroup;
  }
  if (internal.dose !== undefined || internal.doseRange !== undefined) {
    carry.dose = internal.dose;
    carry.doseRange = internal.doseRange;
    // A newly authored exact dose explicitly supersedes the previous
    // comparator. Only an actually inherited amount inherits its qualifier.
    carry.comparator = internal.primaryClause.dose?.comparator;
  } else if (internal.primaryClause.clinicalQuantity) {
    // A rate-only phase supersedes the prior scalar amount. Subsequent
    // elliptical phases cannot revive the earlier bolus as their dose.
    carry.dose = undefined;
    carry.doseRange = undefined;
    carry.comparator = undefined;
  }
}

function rebaseParseResult(
  result: ParseResult, fullInput: string, offset: number,
  shiftedSpans: WeakSet<object>, graphOrigin?: number
): void {
  const rebaseRequest = <T extends { inputText: string; sourceText?: string; range?: TextRange }>(
    request: T
  ) => {
    if (shiftedSpans.has(request)) return;
    shiftedSpans.add(request);
    request.inputText = fullInput;
    if (request.range) {
      request.range = shiftRange(request.range, offset);
      if (request.range) {
        request.sourceText = fullInput.slice(request.range.start, request.range.end);
      }
    }
  };

  if (result.meta.siteLookups) {
    for (const lookup of result.meta.siteLookups) {
      rebaseRequest(lookup.request);
    }
  }
  if (result.meta.prnReasonLookups) {
    for (const lookup of result.meta.prnReasonLookups) {
      rebaseRequest(lookup.request);
    }
  }
  if (offset !== 0) {
    // Public diagnostic ranges are document-relative; the canonical source
    // grammar remains segment-local. Clone the diagnostic view, not the
    // semantic course or serialized FHIR, so repeated exports remain stable.
    result.meta.canonical.clauses = cloneStructuredValue(result.meta.canonical.clauses);
    if (result.meta.normalized.instructionGraph)
      result.meta.normalized.instructionGraph = result.meta.canonical.clauses[0]?.instructionGraph;
  }
  shiftCanonicalSigClauses(result.meta.canonical.clauses, offset, shiftedSpans, graphOrigin);
}

function shiftRange(range: TextRange | undefined, offset: number): TextRange | undefined {
  if (!range) {
    return undefined;
  }
  return {
    start: range.start + offset,
    end: range.end + offset
  };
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
  applyInstructionSemanticResolvers(state, options);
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
  const conflict = dailyPositionConflict(result.meta.canonical.administration);
  if (conflict) issues.push({
    message: formatDailyPositionConflict(conflict, resolveCourseLanguage(options?.locale, options?.i18n,
      resolveSigLocalization(options?.locale, options?.i18n))),
    text: trimmedText, tokens: [], range
  });

  const cycleReason = result.meta.canonical.administration?.cycleDays?.reason ?? clause?.schedule?.cycleDayConstraint?.reason;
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
