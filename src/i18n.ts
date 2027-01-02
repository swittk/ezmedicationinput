import { lexInput } from "./lexer/lex";
import { sameBodySiteSpatialRelation } from "./body-site-spatial";
import { describeFrequency as describeFrequencyEnglish, formatLong as formatLongEnglish, formatShort as formatShortEnglish, formatDoseEnglish, EN_FREQUENCY_CODE_TEXT, stockClinicFrequencyDisplay, WHEN_TEXT as EN_WHEN_TEXT } from "./locales/clause/en";
import { needsTotalQualifier, bodySiteTextWithInheritedLaterality, siteLabelKeepingSource, bodySitePlacement, bodySiteTargetScope, bodySiteTextConflictsWithCoding, bodySiteWordingIncludesTarget, pairedSiteDoseScope, resolveBodySiteSpatialTargetText, usesExplicitPairedSiteWording } from "./body-site-target";
import { lookupBodySite, getBodySiteText } from "./body-site-lookup";
import { parseSnomedFindingSitePostcoordinationCode } from "./snomed-postcoordination";
import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "./snomed";
import { joinLocalizedList, thaiText } from "./utils/text";
import { signedTimingEventOffset, timingEventHasDirectionalRelation, type DailyPositionConflict } from "./timing-summary";
import { classifyLexKind } from "./lexer/surface";
import type { CourseLanguage } from "./localization";
import { ENGLISH_COURSE, ENGLISH_CLAUSE_TIMING, matchRouteDisplay, type RetainedRouteDisplay } from "./locales/course/en";
import { THAI_COURSE, THAI_CLAUSE_TIMING, THAI_DAY_NAMES } from "./locales/course/th";
export type { CourseLanguage } from "./localization";
import { baseLanguageTag, localizedValue, quantityComparatorText } from "./localization";
import {
  timingCodeMatchesRecurrence, timingPreviewCadenceCode,
  timingEventPreviewSchedule, frequencyBesideTimingLabel, independentTimingText, doseUnitUsesTargetScope,
  formatDurationShort as formatDurationShortThai, alternateDayEvent, standaloneOccurrenceCount,
  describeDuration, describeAdministrationDuration, type DurationWording,
  appendLongAdministrationTiming,
  composeNativePrimaryDirections,
  describeClockWindow,
  dayOfMonthUsesSingleMonth,
  richGraphAdministrationTail,
  instructionGraphActionHasSequenceSuccessor,
  instructionGraphCanStandAlone,
  isEmptyStomachInstruction,
  stripTrailingZero,
  defaultWeeklyDayChoice, sharesWeeklyPositions, alternativeClockTimes, frequencyDisplay, registeredMethodManner, showMethodInDosePreview, methodDisplayWording, methodTextWording, calendarExclusionOwnsWeekdayDisplay
} from "./format";
import { findAdditionalInstructionDefinitionByCoding, isStockAdditionalInstructionWording, parseAdditionalInstructions, realizeAdviceFramesText } from "./advice";
import { siteTranslationWording, argumentsReachSourceEnd, selectThaiApplyLabel, TH_POSITIVE_MODALITY_PREFIX, getInstructionActionLocaleAdapter, selectedInstructionTranslation, retainedInstructionWording, registerInstructionActionLocaleAdapter, stockProhibitionWording, realizeMedicationMeasurement } from "./instruction-action-locale-adapter";
import { resolveBodySitePhrase, realizeBodySiteRestriction, type BodySiteQualifierFeatures } from "./body-site-grammar";
import { getPrimitiveTranslation } from "./fhir-translations";
import { normalizeUnit } from "./unit-lexicon";
import { joinLocalizedTokens } from "./locale-realization";
import {
  getUniqueAdviceRelationByGrammarFeature,
  getBodySiteRelationRealization,
  localizeAdviceRelation,
  relationHasGrammarFeature,
  relationHasSemanticClass,
  resolveActionRelationSurface
} from "./relation-terminology";
import { canonicalClauseHasAdministrationSemantics } from "./ir";
import {
  medicationInstructionActionLocaleRealizerConfig,
  getMedicationInstructionAction,
  resolveMedicationInstructionAction,
  resolveMedicationInstructionActionByMethod
} from "./instruction-action-terminology";
import { getMedicationInstructionConcept, resolveMedicationInstructionConcept, localizedInstructionConceptText } from "./instruction-concept-terminology";
import {
  collectLocalizedWhenPhrases,
  combineLocalizedFrequencyAndEvents,
  appendLocalizedClockAndQualifiers, calendarCycleSummary, administrationAdvice,
  type LocalizedTimingGrammar
} from "./localized-timing";
import {
  DEFAULT_BODY_SITE_SNOMED,
  DEFAULT_BODY_SITE_SNOMED_SOURCE,
  findPrnReasonDefinitionByCoding,
  normalizeBodySiteKey, splitBodySiteLaterality,
  WORD_FREQUENCIES, ROUTE_TEXT, EVENT_TIMING_TOKENS, TIMING_ABBREVIATIONS
} from "./maps";
import { describesPatientState, namesSleepingState, translateFindingPredicate, composedReasonWording, composedStateWording, stateWordingIsRetained, translatedConditionTime } from "./condition-predicate";
import { getPrnReasonTextFallbackI18n, selectedPrnReasonTranslation, getLocalizedCanonicalPrnReasonText, getPreferredCanonicalPrnReasonText, resolveLocatedPrnWording, resolveMedicationConditionFinding, retainedStateQualifier } from "./prn";
import { findSymptomDefinitionByCoding, readDefaultSymptomDefinition, resolveSymptomDefinition } from "./symptom-terminology";
import {
  ACTION_COORDINATION_CONNECTORS,
  ACTION_COORDINATION_CONNECTOR_I18N,
  ADMINISTRATION_WINDOW_INSTRUCTIONS,
  EVERY_INTERVAL_TOKENS_DATA, FREQUENCY_ADVERB_UNITS_DATA, compactIntervalParts, mapIntervalUnit, mapPeriodUnitLabel, resolveEventTimingExpression,
  BODY_SITE_ATTRIBUTIVE_MODIFIERS, BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N, THAI_ORAL_ROUTE_PHRASE,
} from "./hpsg/lexical-classes";
import { realizeCodedCondition,
  instructionGraphPrimaryAdministrationModality,
  instructionGraphRichPrimaryAction,
  realizeRichPrimaryWithCanonicalDose,
  instructionGraphSourceConflictsWithDose,
  opaqueSpansKeepSourceWording,
  translatedProhibitionList,
  instructionGraphPreparationOwnsDose,
  instructionGraphRoundTripPrimaryAction,
  parseInstructionActions,
  realizeInstructionAction,
  realizeClauseInstructions,
  attachInstructionGraphPrimaryConditions,
  unstatedAdministrationGuard, unstatedRouteDisplay, statedRouteText,
  type InstructionGraphPrimaryCondition
} from "./instruction-graph";
import { activityTimingForDisplay, primaryDoseAmountOwner } from "./instruction-graph-ownership";
import {
  AdviceArgumentRole,
  type AdviceFrame,
  type FhirCoding,
  AdviceForce,
  AdvicePolarity,
  AdviceRelation,
  BodySiteSpatialRelation,
  BodySiteDefinition,
  CanonicalDoseExpr,
  CanonicalPrnReasonExpr,
  CanonicalScheduleExpr,
  CanonicalSigClause,
  type MedicationInstructionActionDefinition,
  type MedicationCondition,
  EventTiming,
  FhirPeriodUnit,
  RouteCode
} from "./types";
import {
  FHIR_GTS_TIMING_SYSTEM, TIMING_CODE_DAILY_FREQUENCIES, timingCodeMeaning,
  getMealTimingGroup,
  timingPreviewDescriptor, intervalTimingPreviewDescriptor,
  isCompactIntervalTimingCode,
  inferDailyOccurrenceCount,
  type MealTimingGroup,
  type TimingSummaryOptions
} from "./timing-summary";
import { injectionSiteConveysRoute } from "./instruction-graph-ownership";
import { inferMedicationLocale } from "./locale-detection";
import {
  isMeasurementName, measurementUnitIdentity, medicationConditionAtomLexeme, medicationConditionLexicalFeatures
} from "./medication-condition";

const OPENING_NEGATION = /^(?:(?:you|(?:the\s+)?patient)\s+)?(?:(?:do|does)(?:\s+not|n['’]t)|(?:have|has)\s+no|(?:are|is)\s+not|no|not|without)\s|^ไม่/iu;

function medicationConditionBody(condition: MedicationCondition, words: CourseLanguage, locale: string,
  original?: { text?: string }): string {
  switch (condition.kind) {
    case "measurement": {
      // Live typed predicate values own the generated instruction. Preserve
      // qualified authored wording (e.g. "standing SBP < 100 mmHg") only when
      // its embedded comparison still matches the live threshold.
      let preserveAuthored = false;
      const authored = condition.text?.trim();
      if (authored) {
        const lexicon = medicationConditionLexicalFeatures(inferMedicationLocale(authored));
        const match = lexicon.measurement.exec(authored);
        if (match && (match.index > 0 || match[0].length < authored.length)) {
          const parsed = medicationConditionAtomLexeme(match[0], lexicon).expression;
          if (parsed?.kind === "predicate" && parsed.value.kind === "measurement") {
            const value = parsed.value;
            preserveAuthored = isMeasurementName(value.name, condition.name) &&
              value.operation === condition.operation && value.value === condition.value &&
              (!value.unit || measurementUnitIdentity(value.unit) === measurementUnitIdentity(condition.unit));
          }
        } else if (!match && !isMeasurementName(authored, condition.name) &&
            authored.toLowerCase().includes(condition.name.toLowerCase())) {
          preserveAuthored = true;
        }
      }
      return realizeMedicationMeasurement(condition, words, preserveAuthored);
    }
    case "state": {
      const finding = condition.finding;
      const wording = condition.wording;
      const retainedFinding = stateWordingIsRetained(wording);
      // A literal finding can supply grammar without inventing a coding.
      // A separate authored qualifier or a custom coding keeps its own wording.
      const literal = !finding && !wording && !namesSleepingState(condition.name) && (!condition.text ||
        condition.text.trim().toLowerCase() === condition.name.trim().toLowerCase())
        ? readDefaultSymptomDefinition(condition.name) : undefined;
      const definition = literal || (!wording || retainedFinding) && finding && words.conditionFindingName &&
        (resolveMedicationConditionFinding(condition.name, finding) ??
          (retainedFinding ? findSymptomDefinitionByCoding(finding.system, finding.code) : undefined));
      const findingName = definition
        ? words.conditionFindingName?.(condition.name, definition.conditionI18n ?? definition.i18n, definition.text)
        : undefined;
      const state = (body: string) => condition.expected ? body :
        words.negateConditionFinding?.(body, words) ?? joinLocalizedTokens(locale, [words.notPrefix.trim(), body]);
      // Authored onset, severity and timing have priority over a bare finding.
      const qualifier = !wording && !literal && definition &&
        retainedStateQualifier(condition.name, condition.text, finding, definition, condition.expected);
      const composed = composedStateWording(condition, locale);
      if (composed && (!findingName || wording || qualifier))
        return state(composed);
      const name = wording ? realizeCodedCondition(wording, locale, words) ?? condition.name : findingName ?? condition.name;
      if (qualifier && qualifier.coversAbsence) return qualifier.text;
      const authored = qualifier ? qualifier.text : retainedFinding ? name : undefined;
      if (authored && findingName) {
        const text = authored.toLowerCase();
        if (text.includes(findingName.toLowerCase()) || definition && definition.text && text.includes(definition.text.toLowerCase()))
          return state(authored);
        // A separate original note is outside the scope of the current negation.
        if (!original) return words.withAuthoredDirections(state(findingName), authored);
        original.text = authored;
        return state(findingName);
      }
      return state(name);
    }
    case "text":
      return translatedConditionTime(condition.text, locale) ?? translateFindingPredicate(condition.text, "en", locale) ?? condition.text;
    case "not": {
      const inner = condition.condition;
      if (inner.kind === "state" && !inner.wording &&
          (inner.finding || readDefaultSymptomDefinition(inner.name) || describesPatientState(inner.name))) {
        if (!inner.expected) return medicationConditionBody({ ...inner, expected: true }, words, locale);
        const positive = medicationConditionBody(inner, words, locale);
        return words.negateConditionFinding?.(positive, words) ?? words.notPrefix + "(" + positive + ")";
      }
      return words.notPrefix + "(" + medicationConditionBody(inner, words, locale) + ")";
    }
    case "all":
    case "any": {
      let result = "";
      const separator = condition.kind === "all" ? words.allSeparator : words.anySeparator;
      // "No pain or fever": the opening negation may govern every finding, so none is reworded as present.
      const [first, ...rest] = condition.conditions;
      const opened = rest.length > 0 && rest.every(value => value.kind === "state" && !value.wording && !value.finding && value.expected);
      const retained = opened && first.kind === "state" && !first.wording && OPENING_NEGATION.test(first.name);
      for (const value of condition.conditions) {
        let body = value.kind !== "state" || !retained ? medicationConditionBody(value, words, locale) : value.text ?? value.name;
        // After a negated finding, "you have pain" keeps its own verb, or the negation would read on.
        if (first.kind === "not" && value.kind === "state" && value.expected && body === value.name && value.text?.endsWith(" " + body))
          body = value.text;
        // Preserve Boolean grouping. Only the outer NOT licenses 'unless'.
        const grouped = (value.kind === "all" || value.kind === "any") && value.kind !== condition.kind;
        if (result) result += separator;
        result += grouped ? "(" + body + ")" : body;
      }
      return result;
    }
  }
}
/** Compose the existing typed guard with its selected administration text. */
export function appendClinicalConditionText(text: string, condition: MedicationCondition, words: CourseLanguage, locale = "en"): string {
  // When every alternative is already negated, express the equivalent
  // positive requirements without changing the predicate or observation keys.
  if (condition.kind === "not") {
    const inner = condition.condition;
    if (inner.kind === "not") condition = inner.condition;
    else if ((inner.kind === "all" || inner.kind === "any") && inner.conditions.length &&
        inner.conditions.every(term => term.kind === "not"))
      condition = { kind: inner.kind === "any" ? "all" : "any",
        conditions: inner.conditions.map(term => term.kind === "not" ? term.condition : term) };
  }
  const negated = condition.kind === "not";
  const guard = condition.kind === "not" ? condition.condition : condition;
  const trimmed = text.trim().replace(/[.!?]+$/u, "");
  const day = guard.kind === "text" ? translatedConditionTime(guard.text, locale) : undefined;
  const dayLead = negated ? words.exceptAtTime : words.onlyAtTime;
  if (day && dayLead) return (trimmed ? trimmed + " " : "") + joinLocalizedTokens(locale, [dayLead, day]) + ".";
  const original: { text?: string } = {};
  const body = medicationConditionBody(guard, words, locale, original);
  const lead = negated ? words.unless : words.onlyIf;
  const clause = words.conditionClause?.(trimmed, lead, body) ?? [trimmed, lead, body].filter(Boolean).join(" ");
  return (original.text ? words.withAuthoredDirections(clause, original.text) : clause) + ".";
}

export interface SigFormatContext {
  readonly style: "short" | "long";
  readonly clause: CanonicalSigClause;
  readonly defaultText: string;
  readonly course?: CourseLanguage;
  readonly groupMealTimingsByRelation: boolean;
  readonly includeTimesPerDaySummary: boolean;
  readonly realizationMode: "normalized" | "roundtrip";
  readonly sitePlacement: "natural" | "trailing";
  readonly pairedSiteWording: NonNullable<TimingSummaryOptions["pairedSiteWording"]>;
  readonly instructionActionMap?: TimingSummaryOptions["instructionActionMap"];
  readonly resolvedMethod?: MedicationInstructionActionDefinition;
  formatDefault(style: "short" | "long"): string;
}

export interface SigShortContext extends SigFormatContext {
  readonly style: "short";
}

export interface SigLongContext extends SigFormatContext {
  readonly style: "long";
}

/** Dose amount scope is independent of whether the compact clause has one
 * scalar dose. Native multi/role-bearing amounts retain this target scope. */
export interface SigDoseScope {
  targetCount: number;
  site?: BodySiteDefinition;
}

export interface SigLocalization {
  readonly locale: string;
  /** Complete unit labels used by this locale's dose wording, keyed by the
   * lower-case unit or registered alias. Lookup does not render a dosage. */
  readonly doseUnitLabels?: Readonly<Record<string, { readonly short: string; readonly long: string }>>;
  /** Optional language-pack facet for whole-course text. Clinical facts stay
   * in canonical code; adding a language never edits the course algorithm. */
  readonly course?: CourseLanguage;
  formatDose?(dose: CanonicalDoseExpr | string, style: "short" | "long", scope?: SigDoseScope): string | undefined;
  formatShort?(context: SigShortContext): string;
  /** Overrides the complete clause; the callback owns its returned wording.
   * Context and default renderings still describe the full clause. */
  formatLong?(context: SigLongContext): string;
}

export interface SigLocalizationConfig
  extends Partial<Omit<SigLocalization, "locale">> {
  locale?: string;
  inherit?: string;
}

const THAI_ADMINISTRATION_WINDOW_TRANSLATIONS = new Map(
  ADMINISTRATION_WINDOW_INSTRUCTIONS
    .filter((entry) => entry.i18n?.th)
    .map((entry) => [entry.text.toLowerCase().trim(), entry.i18n!.th!] as const)
);

interface NativeClauseRendering {
  course: CourseLanguage;
  long: typeof formatLongEnglish;
  short: typeof formatShortEnglish;
  timing: typeof ENGLISH_CLAUSE_TIMING;
  dose: NonNullable<SigLocalization["formatDose"]>;
  doseUnitLabels?: SigLocalization["doseUnitLabels"];
  /** An amount without administration or per-target wording, for scoped limits. */
  quantity: NonNullable<SigLocalization["formatDose"]>;
  hasRouteWording: (route: RouteCode | undefined, display?: string) => boolean;
}
const NATIVE_CLAUSE_RENDERING = Symbol("native-clause-rendering");
type NativeLocalization = SigLocalization & { [NATIVE_CLAUSE_RENDERING]?: NativeClauseRendering };
const ENGLISH_NATIVE_RENDERING: NativeClauseRendering = {
  course: ENGLISH_COURSE,
  long: formatLongEnglish, short: formatShortEnglish, timing: ENGLISH_CLAUSE_TIMING, dose: formatDoseEnglish,
  quantity: formatDoseEnglish,
  hasRouteWording: (route, display) => {
    const selected = route ?? matchRouteDisplay(display, route, true)?.code;
    return Boolean(selected && ROUTE_TEXT[selected]);
  }
};
const REGISTERED_LOCALIZATIONS = new Map<string, {
  localization: SigLocalization;
  native?: NativeClauseRendering;
}>();
// An inherited regional view is valid while BOTH its exact registration and
// base registration still have the same identity. No invalidation walk or
// generation increment is required for an ordinary locale registration.
const RESOLVED_REGIONAL_LOCALIZATIONS = new Map<string, {
  exact: SigLocalization;
  base: SigLocalization;
  localization: SigLocalization;
}>();

export function registerSigLocalization(localization: SigLocalization): void {
  const key = localization.locale.toLowerCase();
  const native = (localization as NativeLocalization)[NATIVE_CLAUSE_RENDERING] ?? REGISTERED_LOCALIZATIONS.get(key)?.native;
  REGISTERED_LOCALIZATIONS.set(key, { localization, native });
}

export function getRegisteredSigLocalizations(): SigLocalization[] {
  return Array.from(REGISTERED_LOCALIZATIONS.values(), entry => entry.localization);
}

/** Each regional facet overrides only its matching base-language facet.
 * Complete registrations keep their allocation-free common path; partial
 * regional compositions are refreshed lazily after explicit registration. */
function registeredLocalization(key: string | undefined): SigLocalization | undefined {
  if (!key) return undefined;
  const exact = REGISTERED_LOCALIZATIONS.get(key)?.localization;
  if (exact?.formatShort && exact.formatLong && exact.course && exact.formatDose && exact.doseUnitLabels) return exact;
  const separator = key.indexOf("-");
  if (separator < 0) return exact;
  const base = REGISTERED_LOCALIZATIONS.get(key.slice(0, separator))?.localization;
  if (!exact || !base) return exact ?? base;
  const cached = RESOLVED_REGIONAL_LOCALIZATIONS.get(key);
  if (cached?.exact === exact && cached.base === base) return cached.localization;
  const resolved: NativeLocalization = {
    locale: exact.locale,
    [NATIVE_CLAUSE_RENDERING]: REGISTERED_LOCALIZATIONS.get(key)?.native ??
      (base as NativeLocalization)[NATIVE_CLAUSE_RENDERING] ?? REGISTERED_LOCALIZATIONS.get(key.slice(0, separator))?.native,
    doseUnitLabels: exact.doseUnitLabels ?? base.doseUnitLabels,
    formatDose: exact.formatDose ?? base.formatDose,
    formatShort: exact.formatShort ?? base.formatShort,
    formatLong: exact.formatLong ?? base.formatLong,
    course: exact.course ?? base.course,
  };
  RESOLVED_REGIONAL_LOCALIZATIONS.set(key, {
    exact,
    base,
    localization: resolved,
  });
  return resolved;
}

/** Coverage follows the registration that supplies a renderer, not a labels-only regional facet. */
export function selectedDoseUnitLabels(locale: string, primaryClause = false): SigLocalization["doseUnitLabels"] {
  const key = locale.toLowerCase(), separator = key.indexOf("-");
  const exact = REGISTERED_LOCALIZATIONS.get(key)?.localization;
  const parent = separator < 0 ? undefined : REGISTERED_LOCALIZATIONS.get(key.slice(0, separator))?.localization;
  if (primaryClause) {
    // An ordinary primary dose is rendered in the short clause itself.
    // The independent formatDose callback only sees separately labelled amounts.
    const short = exact?.formatShort ? exact : parent;
    return hasClauseFormatOverride(short, "short")
      ? short?.doseUnitLabels
      : registeredNativeClauseRendering(exact ?? parent)?.doseUnitLabels;
  }
  const owner = exact?.formatDose ? exact : parent;
  // An independent amount renderer does not inherit another renderer’s vocabulary.
  if (owner?.formatDose) return owner.doseUnitLabels;
  // Clause overrides leave the native amount renderer in charge.
  return registeredNativeClauseRendering(exact ?? parent)?.doseUnitLabels;
}

/** Native defaults belong to the registered language implementation, while
 * public format callbacks remain complete-clause overrides. */
function registeredNativeClauseRendering(localization?: SigLocalization): NativeClauseRendering | undefined {
  const native = (localization as NativeLocalization | undefined)?.[NATIVE_CLAUSE_RENDERING];
  if (native) return native;
  const key = localization?.locale.toLowerCase();
  if (!key) return undefined;
  const exact = REGISTERED_LOCALIZATIONS.get(key)?.native;
  if (exact) return exact;
  const separator = key.indexOf("-");
  return separator < 0 ? undefined : REGISTERED_LOCALIZATIONS.get(key.slice(0, separator))?.native;
}

/** Route coverage comes from the same native data that realizes its wording. */
export function hasNativeRouteWording(locale: string, route: RouteCode | undefined, display?: string): boolean {
  return registeredNativeClauseRendering(resolveSigLocalization(locale))?.hasRouteWording(route, display) ?? false;
}

export function resolveNativeClauseRendering(localization?: SigLocalization): NativeClauseRendering {
  return registeredNativeClauseRendering(localization) ?? ENGLISH_NATIVE_RENDERING;
}

/** Optional rich-amount formatting uses the same provider-owned stock fallback. */
export function resolveSigDoseFormatter(localization?: SigLocalization): NonNullable<SigLocalization["formatDose"]> {
  return localization?.formatDose ?? resolveNativeClauseRendering(localization).dose;
}

export function resolveSigLocalization(
  locale?: string,
  config?: SigLocalizationConfig
): SigLocalization | undefined {
  const normalizedLocale = config?.locale ?? locale ?? "en";
  const targetKey = normalizedLocale.toLowerCase();
  const base = registeredLocalization(targetKey);
  const inherited = config?.inherit
    ? registeredLocalization(config.inherit.toLowerCase())
    : undefined;
  // Registered localizations are immutable-by-contract. Returning the
  // established object needs no repeat allocation on every clause render.
  if (!config) return base;


  const resolvedLocale =
    config?.locale ??
    config?.inherit ??
    base?.locale ??
    inherited?.locale ??
    targetKey ??
    "custom";

  const inheritedCourse = inherited?.course ?? (inherited ? registeredNativeClauseRendering(inherited)?.course : undefined);
  const result: NativeLocalization = {
    locale: resolvedLocale,
    doseUnitLabels: config?.doseUnitLabels ?? inherited?.doseUnitLabels ?? base?.doseUnitLabels,
    [NATIVE_CLAUSE_RENDERING]: (config as NativeLocalization)[NATIVE_CLAUSE_RENDERING] ??
      registeredNativeClauseRendering(inherited) ?? registeredNativeClauseRendering(base) ?? ENGLISH_NATIVE_RENDERING,
    ...(config?.course ?? inheritedCourse ?? base?.course
      ? {course:config?.course ?? inheritedCourse ?? base?.course} : {})
  };

  result.formatDose = config.formatDose ?? inherited?.formatDose ?? base?.formatDose;
  result.formatShort = config.formatShort ?? inherited?.formatShort ?? base?.formatShort;
  result.formatLong = config.formatLong ?? inherited?.formatLong ?? base?.formatLong;

  if (!result.formatDose && !result.formatShort && !result.formatLong && !result.course && !result.doseUnitLabels) {
    return base ?? inherited ?? result;
  }

  return result;
}

/** Primitive wording keeps the exact selected locale tag even when its
 * renderer falls back to a base-language pack. Explicit inheritance owns
 * that choice unless the call supplies a locale override. */
export function resolveSigWordingLocale(locale?: string, config?: SigLocalizationConfig): string {
  return config?.locale ?? config?.inherit ?? locale ?? "en";
}

// Stock language packs delegate the whole clause to the native renderer.
// An actual override must receive complete member defaults independently of
// how earlier callbacks chose to present their shared allowance.
function defaultClauseFormatter({ defaultText }: SigFormatContext): string { return defaultText; }

export function hasClauseFormatOverride(localization: SigLocalization | undefined, style: "short" | "long"): boolean {
  const formatter = style === "short" ? localization?.formatShort : localization?.formatLong;
  return formatter !== undefined && formatter !== defaultClauseFormatter;
}

registerSigLocalization({
  locale: "en",
  course: ENGLISH_COURSE,
  formatDose: formatDoseEnglish,
  formatShort: defaultClauseFormatter,
  formatLong: defaultClauseFormatter
});
REGISTERED_LOCALIZATIONS.get("en")!.native = ENGLISH_NATIVE_RENDERING;
(REGISTERED_LOCALIZATIONS.get("en")!.localization as NativeLocalization)[NATIVE_CLAUSE_RENDERING] = ENGLISH_NATIVE_RENDERING;

/** Diagnostic kinds are shared clinical facts; their wording belongs to the
 * selected language provider, with the ordinary default-provider fallback. */
export function formatDailyPositionConflict(kind: DailyPositionConflict, words = resolveCourseLanguage()): string {
  return (words.dailyPositionConflict ?? ENGLISH_COURSE.dailyPositionConflict!)(kind);
}

/** The typed cycle reason is shared; its wording follows the selected provider. */
export function formatCycleScheduleWarning(reason: string, words = resolveCourseLanguage()): string {
  return (words.cycleScheduleWarning ?? ENGLISH_COURSE.cycleScheduleWarning!)(reason);
}

/** Resolve the course facet once at a public formatting boundary. Reuse the
 * existing registry and inheritance contract; no new pack registry or parser. */
export function resolveCourseLanguage(locale?: string, config?: SigLocalizationConfig,
  resolved?: SigLocalization): CourseLanguage {
  if (resolved?.course) return resolved.course;
  if (config?.course) return config.course;
  // Per-call inheritance overrides a registered base exactly as clause
  // callbacks do. The output locale tag is a label, not an inheritance veto.
  const inherited = config?.inherit ? registeredLocalization(config.inherit.toLowerCase()) : undefined;
  if (inherited?.course) return inherited.course;
  const key = (config?.locale ?? locale ?? "en").toLowerCase();
  const base = registeredLocalization(key);
  const selected = resolved ?? inherited ?? base;
  return selected?.course
    ?? registeredNativeClauseRendering(inherited)?.course
    ?? base?.course
    ?? (registeredNativeClauseRendering(resolved)
      ?? (config as NativeLocalization | undefined)?.[NATIVE_CLAUSE_RENDERING]
      ?? registeredNativeClauseRendering(base)
      ?? ENGLISH_NATIVE_RENDERING).course;
}

export type SigTranslation = SigLocalization;
export type SigTranslationConfig = SigLocalizationConfig;

export const registerSigTranslation = registerSigLocalization;
export const getRegisteredSigTranslations = getRegisteredSigLocalizations;

export function resolveSigTranslation(
  locale?: string,
  config?: SigTranslationConfig
): SigTranslation | undefined {
  return resolveSigLocalization(locale, config);
}

const THAI_DOSE_UNIT_LABELS: NonNullable<SigLocalization["doseUnitLabels"]> = {
  tsp: { short: "ช้อนชา", long: "ช้อนชา" },
  tbsp: { short: "ช้อนโต๊ะ", long: "ช้อนโต๊ะ" },
  tab: { short: "เม็ด", long: "เม็ด" },
  tablet: { short: "เม็ด", long: "เม็ด" },
  cap: { short: "แคปซูล", long: "แคปซูล" },
  capsule: { short: "แคปซูล", long: "แคปซูล" },
  "cm ribbon": { short: "ซม.", long: "ซม." },
  "cm strip": { short: "ซม.", long: "ซม." },
  "cm line": { short: "ซม.", long: "ซม." },
  "inch ribbon": { short: "นิ้ว", long: "นิ้ว" },
  "inch strip": { short: "นิ้ว", long: "นิ้ว" },
  "inch line": { short: "นิ้ว", long: "นิ้ว" },
  ml: { short: "มล.", long: "มิลลิลิตร" },
  milliliter: { short: "มล.", long: "มิลลิลิตร" },
  milliliters: { short: "มล.", long: "มิลลิลิตร" },
  mg: { short: "มก.", long: "มิลลิกรัม" },
  mcg: { short: "ไมโครกรัม", long: "ไมโครกรัม" },
  ug: { short: "ไมโครกรัม", long: "ไมโครกรัม" },
  u: { short: "ยูนิต", long: "ยูนิต" },
  puff: { short: "พัฟ", long: "พัฟ" },
  puffs: { short: "พัฟ", long: "พัฟ" },
  spray: { short: "พ่น", long: "พ่น" },
  sprays: { short: "พ่น", long: "พ่น" },
  drop: { short: "หยด", long: "หยด" },
  drops: { short: "หยด", long: "หยด" },
  pump: { short: "ปั๊ม", long: "ปั๊ม" },
  pumps: { short: "ปั๊ม", long: "ปั๊ม" },
  actuation: { short: "ครั้ง", long: "ครั้ง" },
  ftu: { short: "FTU", long: "FTU" },
  patch: { short: "แผ่น", long: "แผ่นแปะ" },
  patches: { short: "แผ่น", long: "แผ่นแปะ" },
  ring: { short: "วง", long: "วง" },
  implant: { short: "ชิ้น", long: "ชิ้น" },
  dose: { short: "ครั้ง", long: "ครั้ง" },
  applicatorful: { short: "แอปพลิเคเตอร์", long: "แอปพลิเคเตอร์" },
  capful: { short: "ฝา", long: "ฝา" },
  scoop: { short: "ช้อนตวง", long: "ช้อนตวง" },
  "pea-sized amount": { short: "ขนาดเท่าเม็ดถั่ว", long: "ขนาดเท่าเม็ดถั่ว" },
  palm: { short: "ฝ่ามือ", long: "ฝ่ามือ" },
  handprint: { short: "หนึ่งฝ่ามือ", long: "หนึ่งฝ่ามือ" },
  "shot glass": { short: "แก้วช็อต", long: "แก้วช็อต" },
  "finger length": { short: "ความยาวนิ้ว", long: "ความยาวนิ้ว" },
  click: { short: "คลิก", long: "คลิก" },
  vial: { short: "ขวด", long: "ขวด" },
  ampule: { short: "แอมพูล", long: "แอมพูล" },
  packet: { short: "ซอง", long: "ซอง" },
  sachet: { short: "ซอง", long: "ซอง" },
  "stick-pack": { short: "ซองแท่ง", long: "ซองแท่ง" },
  pessary: { short: "เม็ด", long: "เม็ด" },
  suppository: { short: "ยาเหน็บ", long: "ยาเหน็บ" },
  suppositories: { short: "ยาเหน็บ", long: "ยาเหน็บ" }
};

function createThaiLocalization(): SigLocalization {
  return {
    locale: "th",
    doseUnitLabels: THAI_DOSE_UNIT_LABELS,
    course: THAI_COURSE,
    formatDose: (dose, style, scope) => {
      const amount = typeof dose === "string" ? dose : scope ? formatDoseThaiQuantity(dose, true)
        : style === "short" ? formatDoseThaiShort(dose) : formatDoseThaiLong(dose);
      return amount && scope ? (scope.site?.perTargetI18n?.th ?? "แต่ละจุด") + " " + amount : amount;
    },
    formatShort: defaultClauseFormatter,
    formatLong: defaultClauseFormatter
  };
}

registerSigLocalization(createThaiLocalization());
registerInstructionActionLocaleAdapter({
  ...getInstructionActionLocaleAdapter("th"), bodySiteTranslation: translateSiteThai
});
const THAI_NATIVE_RENDERING: NativeClauseRendering = {
  course: THAI_COURSE,
  long: formatLongThai, short: formatShortThai, timing: THAI_CLAUSE_TIMING,
  dose: REGISTERED_LOCALIZATIONS.get("th")!.localization.formatDose!,
  doseUnitLabels: THAI_DOSE_UNIT_LABELS,
  quantity: (dose, style) => typeof dose === "string" ? dose
    : style === "short" ? formatDoseThaiShort(dose) : formatDoseThaiQuantity(dose),
  hasRouteWording: (route, display) => {
    const selected = route ?? matchRouteDisplay(display, route, false)?.code;
    return Boolean(selected && THAI_ROUTE_GRAMMAR[selected]);
  }
};
REGISTERED_LOCALIZATIONS.get("th")!.native = THAI_NATIVE_RENDERING;
(REGISTERED_LOCALIZATIONS.get("th")!.localization as NativeLocalization)[NATIVE_CLAUSE_RENDERING] = THAI_NATIVE_RENDERING;

// Thai formatting helpers
const ROUTE_SHORT: Partial<Record<RouteCode, string>> = {
  [RouteCode["Oral route"]]: "PO",
  [RouteCode["Sublingual route"]]: "SL",
  [RouteCode["Buccal route"]]: "BUC",
  [RouteCode["Respiratory tract route (qualifier value)"]]: "INH",
  [RouteCode["Nasal route"]]: "IN",
  [RouteCode["Topical route"]]: "TOP",
  [RouteCode["Transdermal route"]]: "TD",
  [RouteCode["Subcutaneous route"]]: "SC",
  [RouteCode["Intramuscular route"]]: "IM",
  [RouteCode["Intravenous route"]]: "IV",
  [RouteCode["Per rectum"]]: "PR",
  [RouteCode["Per vagina"]]: "PV",
  [RouteCode["Ophthalmic route"]]: "OPH",
  [RouteCode["Otic route"]]: "OT",
  [RouteCode["Intravitreal route (qualifier value)"]]: "IVT"
};

const WHEN_TEXT_THAI: Partial<Record<EventTiming, string>> = {
  [EventTiming["Before Sleep"]]: "ก่อนนอน",
  [EventTiming["Before Meal"]]: "ก่อนอาหาร",
  [EventTiming["Before Breakfast"]]: "ก่อนอาหารเช้า",
  [EventTiming["Before Lunch"]]: "ก่อนอาหารกลางวัน",
  [EventTiming["Before Dinner"]]: "ก่อนอาหารเย็น",
  [EventTiming["After Meal"]]: "หลังอาหาร",
  [EventTiming["After Breakfast"]]: "หลังอาหารเช้า",
  [EventTiming["After Lunch"]]: "หลังอาหารกลางวัน",
  [EventTiming["After Dinner"]]: "หลังอาหารเย็น",
  [EventTiming.Meal]: "พร้อมอาหาร",
  [EventTiming.Breakfast]: "พร้อมอาหารเช้า",
  [EventTiming.Lunch]: "พร้อมอาหารกลางวัน",
  [EventTiming.Dinner]: "พร้อมอาหารเย็น",
  [EventTiming.Morning]: "ตอนเช้า",
  [EventTiming["Early Morning"]]: "เช้าตรู่",
  [EventTiming["Late Morning"]]: "สาย",
  [EventTiming.Noon]: "ตอนเที่ยง",
  [EventTiming.Afternoon]: "ตอนบ่าย",
  [EventTiming["Early Afternoon"]]: "บ่ายต้น",
  [EventTiming["Late Afternoon"]]: "บ่ายแก่",
  [EventTiming.Evening]: "ตอนเย็น",
  [EventTiming["Early Evening"]]: "หัวค่ำ",
  [EventTiming["Late Evening"]]: "ดึก",
  [EventTiming.Night]: "ตอนกลางคืน",
  [EventTiming.Wake]: "หลังตื่นนอน",
  [EventTiming["After Sleep"]]: "หลังจากนอน",
  [EventTiming.Immediate]: "ทันที"
};

const EVENT_OFFSET_TARGET_TEXT_THAI: Partial<Record<EventTiming, string>> = {
  [EventTiming["Before Sleep"]]: "นอน",
  [EventTiming["Wake"]]: "ตื่นนอน",
  [EventTiming["Meal"]]: "อาหาร",
  [EventTiming["Before Meal"]]: "อาหาร",
  [EventTiming["After Meal"]]: "อาหาร",
  [EventTiming["Breakfast"]]: "อาหารเช้า",
  [EventTiming["Before Breakfast"]]: "อาหารเช้า",
  [EventTiming["After Breakfast"]]: "อาหารเช้า",
  [EventTiming["Lunch"]]: "อาหารกลางวัน",
  [EventTiming["Before Lunch"]]: "อาหารกลางวัน",
  [EventTiming["After Lunch"]]: "อาหารกลางวัน",
  [EventTiming["Dinner"]]: "อาหารเย็น",
  [EventTiming["Before Dinner"]]: "อาหารเย็น",
  [EventTiming["After Dinner"]]: "อาหารเย็น",
  [EventTiming["Morning"]]: "เวลาเช้า",
  [EventTiming["Early Morning"]]: "เวลาเช้าตรู่",
  [EventTiming["Late Morning"]]: "เวลาสาย",
  [EventTiming["Noon"]]: "เที่ยง",
  [EventTiming["Afternoon"]]: "เวลาบ่าย",
  [EventTiming["Early Afternoon"]]: "เวลาบ่ายต้น",
  [EventTiming["Late Afternoon"]]: "เวลาบ่ายแก่",
  [EventTiming["Evening"]]: "เวลาเย็น",
  [EventTiming["Early Evening"]]: "เวลาหัวค่ำ",
  [EventTiming["Late Evening"]]: "เวลาดึก",
  [EventTiming["Night"]]: "เวลากลางคืน",
  [EventTiming["After Sleep"]]: "นอน",
  [EventTiming["Immediate"]]: "เวลาที่ให้ยาทันที",
};

export const DAY_NAMES_THAI: Record<string, string> = THAI_DAY_NAMES;

const TH_TIMES_PER_DAY: Record<number, string> = {
  1: "วันละครั้ง",
  2: "วันละ 2 ครั้ง",
  3: "วันละ 3 ครั้ง",
  4: "วันละ 4 ครั้ง"
};

// Use the actual stock phrase so a coded cadence and an explicit repeat
// share the same spelling check. A different count or a range stays visible.
const TH_WRITTEN_DAILY_COUNT: Readonly<Record<string, string>> = {
  [TH_TIMES_PER_DAY[1]]: "วันละหนึ่งครั้ง",
  [TH_TIMES_PER_DAY[2]]: "วันละสองครั้ง",
  [TH_TIMES_PER_DAY[3]]: "วันละสามครั้ง",
  [TH_TIMES_PER_DAY[4]]: "วันละสี่ครั้ง"
};

function frequencyBesideThaiLabel(
  schedule: CanonicalScheduleExpr, frequency: string | undefined, label: string | undefined
): string | undefined {
  if (frequency && schedule.timingTextIsLiteral && label) {
    const written = TH_WRITTEN_DAILY_COUNT[frequency];
    if (written && label.startsWith(written)) return undefined;
  }
  return frequencyBesideTimingLabel(schedule, frequency, label, true);
}

const SLOWLY_QUALIFIER_CODE = "419443000";

export const THAI_SITE_TRANSLATIONS: Record<string, string> = {
  eye: "ตา",
  eyes: "ตา",
  "right eye": "ตาขวา",
  "left eye": "ตาซ้าย",
  "both eyes": "ตาทั้งสองข้าง",
  "bilateral eyes": "ตาทั้งสองข้าง",
  "right ear": "หูขวา",
  "left ear": "หูซ้าย",
  "both ears": "หูทั้งสองข้าง",
  "bilateral ears": "หูทั้งสองข้าง",
  ear: "หู",
  ears: "หูทั้งสองข้าง",
  "ear canal": "ช่องหู",
  "both ear canals": "ช่องหูทั้งสองข้าง",
  "left ear canal": "ช่องหูซ้าย",
  "right ear canal": "ช่องหูขวา",
  nostril: "รูจมูก",
  nostrils: "รูจมูกทั้งสองข้าง",
  "right nostril": "รูจมูกขวา",
  "left nostril": "รูจมูกซ้าย",
  "both nostrils": "รูจมูกทั้งสองข้าง",
  "left naris": "รูจมูกซ้าย",
  "right naris": "รูจมูกขวา",
  nares: "รูจมูกทั้งสองข้าง",
  "anterior nares": "รูจมูกด้านหน้า",
  nose: "จมูก",
  mouth: "ปาก",
  tongue: "ลิ้น",
  tongues: "ลิ้น",
  "right arm": "แขนขวา",
  "left arm": "แขนซ้าย",
  "both arms": "แขนทั้งสองข้าง",
  arm: "แขน",
  "upper arm": "ต้นแขน",
  "left upper arm": "ต้นแขนซ้าย",
  "right upper arm": "ต้นแขนขวา",
  "bilateral arms": "แขนทั้งสองข้าง",
  shoulder: "ไหล่",
  shoulders: "ไหล่ทั้งสองข้าง",
  "left shoulder": "ไหล่ซ้าย",
  "right shoulder": "ไหล่ขวา",
  elbow: "ข้อศอก",
  "left elbow": "ข้อศอกซ้าย",
  "right elbow": "ข้อศอกขวา",
  "right leg": "ขาขวา",
  "left leg": "ขาซ้าย",
  "both legs": "ขาทั้งสองข้าง",
  leg: "ขา",
  "lower leg": "ขาส่วนล่าง",
  "left lower leg": "ขาส่วนล่างซ้าย",
  "right lower leg": "ขาส่วนล่างขวา",
  "bilateral legs": "ขาทั้งสองข้าง",
  knee: "เข่า",
  "left knee": "เข่าซ้าย",
  "right knee": "เข่าขวา",
  "both knees": "เข่าทั้งสองข้าง",
  "bilateral knees": "เข่าทั้งสองข้าง",
  wrist: "ข้อมือ",
  "left wrist": "ข้อมือซ้าย",
  "right wrist": "ข้อมือขวา",
  ankle: "ข้อเท้า",
  "left ankle": "ข้อเท้าซ้าย",
  "right ankle": "ข้อเท้าขวา",
  "both ankles": "ข้อเท้าทั้งสองข้าง",
  "bilateral ankles": "ข้อเท้าทั้งสองข้าง",
  hip: "สะโพก",
  "left hip": "สะโพกซ้าย",
  "right hip": "สะโพกขวา",
  "right hand": "มือขวา",
  "left hand": "มือซ้าย",
  "both hands": "มือทั้งสองข้าง",
  hand: "มือ",
  hands: "มือทั้งสองข้าง",
  finger: "นิ้วมือ",
  fingers: "นิ้วมือ",
  thumb: "นิ้วโป้ง",
  "left thumb": "นิ้วโป้งซ้าย",
  "right thumb": "นิ้วโป้งขวา",
  "both thumbs": "นิ้วโป้งทั้งสองข้าง",
  "index finger": "นิ้วชี้",
  "left index finger": "นิ้วชี้ซ้าย",
  "right index finger": "นิ้วชี้ขวา",
  "both index fingers": "นิ้วชี้ทั้งสองข้าง",
  "middle finger": "นิ้วกลาง",
  "left middle finger": "นิ้วกลางซ้าย",
  "right middle finger": "นิ้วกลางขวา",
  "both middle fingers": "นิ้วกลางทั้งสองข้าง",
  "ring finger": "นิ้วนาง",
  "left ring finger": "นิ้วนางซ้าย",
  "right ring finger": "นิ้วนางขวา",
  "both ring fingers": "นิ้วนางทั้งสองข้าง",
  "little finger": "นิ้วก้อย",
  "left little finger": "นิ้วก้อยซ้าย",
  "right little finger": "นิ้วก้อยขวา",
  "both little fingers": "นิ้วก้อยทั้งสองข้าง",
  toe: "นิ้วเท้า",
  toes: "นิ้วเท้า",
  "great toe": "นิ้วโป้งเท้า",
  "big toe": "นิ้วโป้งเท้า",
  "left great toe": "นิ้วโป้งเท้าซ้าย",
  "right great toe": "นิ้วโป้งเท้าขวา",
  "both great toes": "นิ้วโป้งเท้าทั้งสองข้าง",
  "second toe": "นิ้วชี้เท้า",
  "left second toe": "นิ้วชี้เท้าซ้าย",
  "right second toe": "นิ้วชี้เท้าขวา",
  "both second toes": "นิ้วชี้เท้าทั้งสองข้าง",
  "third toe": "นิ้วกลางเท้า",
  "left third toe": "นิ้วกลางเท้าซ้าย",
  "right third toe": "นิ้วกลางเท้าขวา",
  "both third toes": "นิ้วกลางเท้าทั้งสองข้าง",
  "fourth toe": "นิ้วนางเท้า",
  "left fourth toe": "นิ้วนางเท้าซ้าย",
  "right fourth toe": "นิ้วนางเท้าขวา",
  "both fourth toes": "นิ้วนางเท้าทั้งสองข้าง",
  "fifth toe": "นิ้วก้อยเท้า",
  "left fifth toe": "นิ้วก้อยเท้าซ้าย",
  "right fifth toe": "นิ้วก้อยเท้าขวา",
  "both fifth toes": "นิ้วก้อยเท้าทั้งสองข้าง",
  "little toe": "นิ้วก้อยเท้า",
  "between fingers": "ระหว่างนิ้วมือ",
  "between toes": "ระหว่างนิ้วเท้า",
  "back of hand": "หลังมือ",
  "both backs of hands": "หลังมือทั้งสองข้าง",
  palm: "ฝ่ามือ",
  "both palms": "ฝ่ามือทั้งสองข้าง",
  "right foot": "เท้าขวา",
  "left foot": "เท้าซ้าย",
  "both feet": "เท้าทั้งสองข้าง",
  foot: "เท้า",
  feet: "เท้า",
  "back of foot": "หลังเท้า",
  "both backs of feet": "หลังเท้าทั้งสองข้าง",
  "sole of foot": "ฝ่าเท้า",
  "both soles": "ฝ่าเท้าทั้งสองข้าง",
  heel: "ส้นเท้า",
  "left heel": "ส้นเท้าซ้าย",
  "right heel": "ส้นเท้าขวา",
  "both heels": "ส้นเท้าทั้งสองข้าง",
  abdomen: "ท้อง",
  abdominal: "ท้อง",
  belly: "ท้อง",
  flank: "สีข้าง",
  "left flank": "สีข้างซ้าย",
  "right flank": "สีข้างขวา",
  "affected area": "บริเวณที่เป็น",
  "affected site": "บริเวณที่เป็น",
  "บริเวณที่เป็น": "บริเวณที่เป็น",
  head: "ศีรษะ",
  "back of head": "ด้านหลังศีรษะ",
  "left head": "ศีรษะซ้าย",
  "left side of head": "ศีรษะซ้าย",
  "right head": "ศีรษะขวา",
  "right side of head": "ศีรษะขวา",
  back: "แผ่นหลัง",
  chest: "ทรวงอก",
  "chest wall": "ผนังทรวงอก",
  breast: "เต้านม",
  "left breast": "เต้านมซ้าย",
  "right breast": "เต้านมขวา",
  "both breasts": "เต้านมทั้งสองข้าง",
  "bilateral breasts": "เต้านมทั้งสองข้าง",
  axilla: "รักแร้",
  axillae: "รักแร้ทั้งสองข้าง",
  armpit: "รักแร้",
  armpits: "รักแร้ทั้งสองข้าง",
  groin: "ขาหนีบ",
  testis: "อัณฑะ",
  testicle: "อัณฑะ",
  testicles: "อัณฑะ",
  "left testis": "อัณฑะซ้าย",
  "left testicle": "อัณฑะซ้าย",
  "right testis": "อัณฑะขวา",
  "right testicle": "อัณฑะขวา",
  scalp: "หนังศีรษะ",
  face: "ใบหน้า",
  cheek: "แก้ม",
  cheeks: "แก้มทั้งสองข้าง",
  forehead: "หน้าผาก",
  temple: "ขมับ",
  "temple region": "ขมับ",
  "temporal region": "ขมับ",
  temples: "ขมับทั้งสองข้าง",
  "left temple": "ขมับซ้าย",
  "left temple region": "ขมับซ้าย",
  "left temporal region": "ขมับซ้าย",
  "right temple": "ขมับขวา",
  "right temple region": "ขมับขวา",
  "right temporal region": "ขมับขวา",
  "both temples": "ขมับทั้งสองข้าง",
  "bilateral temples": "ขมับทั้งสองข้าง",
  chin: "คาง",
  neck: "คอ",
  eyelid: "เปลือกตา",
  eyelids: "เปลือกตา",
  lip: "ริมฝีปาก",
  lips: "ริมฝีปาก",
  forearm: "ปลายแขน",
  "left forearm": "ปลายแขนซ้าย",
  "right forearm": "ปลายแขนขวา",
  thigh: "ต้นขา",
  thighs: "ต้นขาทั้งสองข้าง",
  "left thigh": "ต้นขาซ้าย",
  "right thigh": "ต้นขาขวา",
  gum: "เหงือก",
  gums: "เหงือก",
  tooth: "ฟัน",
  teeth: "ฟัน",
  buttock: "สะโพก",
  buttocks: "สะโพกทั้งสองข้าง",
  gluteal: "สะโพก",
  glute: "สะโพก",
  butt: "สะโพก",
  ass: "สะโพก",
  "left buttock": "สะโพกซ้าย",
  "left gluteal": "สะโพกซ้าย",
  "left butt": "สะโพกซ้าย",
  "left ass": "สะโพกซ้าย",
  "right buttock": "สะโพกขวา",
  "right gluteal": "สะโพกขวา",
  "right butt": "สะโพกขวา",
  "right ass": "สะโพกขวา",
  muscle: "กล้ามเนื้อ",
  muscles: "กล้ามเนื้อทั้งหมด",
  vein: "หลอดเลือดดำ",
  veins: "หลอดเลือดดำทั้งหมด",
  vagina: "ช่องคลอด",
  vaginal: "บริเวณช่องคลอด",
  penis: "อวัยวะเพศชาย",
  penile: "บริเวณอวัยวะเพศชาย",
  rectum: "ไส้ตรง",
  rectal: "บริเวณทวารหนัก",
  anus: "ทวารหนัก",
  perineum: "ฝีเย็บ",
  skin: "ผิวหนัง",
  hair: "เส้นผม"
};

const THAI_SITE_DEFINITION_TRANSLATIONS: Record<string, string> = (() => {
  const translations: Record<string, string> = {};
  for (const { names, definition } of DEFAULT_BODY_SITE_SNOMED_SOURCE) {
    const translated = definition.i18n?.th?.trim();
    if (!translated) continue;
    for (const name of names) {
      const normalized = normalizeBodySiteKey(name);
      if (normalized && !translations[normalized]) translations[normalized] = translated;
    }
    const canonical = normalizeBodySiteKey(definition.text ?? "");
    if (canonical && !translations[canonical]) translations[canonical] = translated;
  }
  return translations;
})();

const THAI_SITE_CODE_TRANSLATIONS: Record<string, string> = (() => {
  const translations: Record<string, string> = {};

  for (const { names, definition } of DEFAULT_BODY_SITE_SNOMED_SOURCE) {
    const code = definition.coding?.code;
    if (!code || translations[code]) {
      continue;
    }

    const definitionTranslation = definition.i18n?.th?.trim();
    if (definitionTranslation) {
      translations[code] = definitionTranslation;
      continue;
    }

    for (const name of names) {
      const translated = THAI_SITE_TRANSLATIONS[normalizeBodySiteKey(name)];
      if (translated) {
        translations[code] = translated;
        break;
      }
    }
  }

  return translations;
})();

interface ThaiRouteGrammar {
  verb: string;
  routePhrase?: string | ((context: { hasSite: boolean; clause: CanonicalSigClause }) => string | undefined);
  sitePreposition?: string;
}

const DEFAULT_THAI_ROUTE_GRAMMAR: ThaiRouteGrammar = { verb: "ใช้" };

const THAI_ROUTE_GRAMMAR: Partial<Record<RouteCode, ThaiRouteGrammar>> = {
  [RouteCode["Oral route"]]: { verb: "รับประทาน", routePhrase: THAI_ORAL_ROUTE_PHRASE },
  [RouteCode["Sublingual route"]]: { verb: "อมใต้ลิ้น", routePhrase: "ใต้ลิ้น" },
  [RouteCode["Buccal route"]]: { verb: "อมกระพุ้งแก้ม", routePhrase: "ที่กระพุ้งแก้ม" },
  [RouteCode["Respiratory tract route (qualifier value)"]]: {
    verb: "สูด",
    routePhrase: ({ clause }) => selectedRouteThai(clause) === RouteCode["Respiratory tract route (qualifier value)"]
      ? "โดยการสูด" : undefined,
    sitePreposition: "ที่"
  },
  [RouteCode["Nasal route"]]: {
    verb: "พ่น",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "ทางจมูก"),
    sitePreposition: "ที่"
  },
  [RouteCode["Topical route"]]: {
    verb: "ทา",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "บริเวณผิวหนัง"),
    sitePreposition: "บริเวณ"
  },
  [RouteCode["Transdermal route"]]: {
    verb: "ติด",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "แบบแผ่นแปะผิวหนัง"),
    sitePreposition: "บริเวณ"
  },
  [RouteCode["Subcutaneous route"]]: {
    verb: "ฉีด",
    routePhrase: "เข้าใต้ผิวหนัง",
    sitePreposition: "ที่"
  },
  [RouteCode["Intramuscular route"]]: {
    verb: "ฉีด",
    routePhrase: ({ hasSite, clause }) => hasSite && injectionSiteConveysRoute(clause, "362876008")
      ? undefined : "เข้ากล้ามเนื้อ",
    sitePreposition: "ที่"
  },
  [RouteCode["Intravenous route"]]: {
    verb: "ฉีด",
    routePhrase: ({ hasSite, clause }) => hasSite && injectionSiteConveysRoute(clause, "181367001")
      ? undefined : "เข้าหลอดเลือดดำ",
    sitePreposition: "ที่"
  },
  [RouteCode["Per rectum"]]: {
    verb: "สอด",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "ทางทวารหนัก"),
    sitePreposition: "ที่"
  },
  [RouteCode["Per vagina"]]: {
    verb: "สอด",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "ทางช่องคลอด"),
    sitePreposition: "ที่"
  },
  [RouteCode["Ophthalmic route"]]: {
    verb: "หยอด",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "ที่ดวงตา"),
    sitePreposition: "ที่"
  },
  [RouteCode["Otic route"]]: {
    verb: "หยอด",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "ที่หู"),
    sitePreposition: "ที่"
  },
  [RouteCode["Intravitreal route (qualifier value)"]]: {
    verb: "ฉีด",
    routePhrase: ({ hasSite }) => (hasSite ? undefined : "เข้าดวงตา"),
    sitePreposition: "ที่"
  }
};

const THAI_METHOD_TEXT_VERBS: Record<string, string> = {
  Apply: "ทา",
  "Apply sunscreen": "ทากันแดด",
  Dab: "แต้ม",
  Drink: "รับประทาน",
  Insert: "สอด",
  Instill: "หยอด",
  Massage: "นวด",
  Reapply: "ทาซ้ำ",
  "Reapply sunscreen": "ทากันแดดซ้ำ",
  Rub: "ถู",
  Spray: "พ่น",
  Shampoo: "สระผม",
  Take: "รับประทาน",
  "Use shampoo": "สระผม",
  Wash: "ล้าง"
};

const THAI_IMPLIED_OBJECT_VERBS = new Set([
  "ทา",
  "ทาซ้ำ",
  "แต้ม",
  "ถู",
  "นวด",
  "พ่น",
  "หยอด",
  "สอด",
  "ล้าง",
  "สระ",
  "สระผม"
]);

const THAI_SUPPRESSIBLE_ROUTE_VERBS = new Set([
  "ทา",
  "ทากันแดด",
  "ทาซ้ำ",
  "ทากันแดดซ้ำ",
  "แต้ม",
  "ถู",
  "นวด",
  "ล้าง",
  "สระ",
  "สระผม"
]);

const THAI_SITE_FIRST_VERBS = new Set([
  "ทา",
  "ทากันแดด",
  "ทาซ้ำ",
  "ทากันแดดซ้ำ",
  "แต้ม",
  "ถู",
  "นวด",
  "ล้าง",
  "สระ",
  "สระผม",
  "พ่น"
]);

const THAI_EARLY_SITE_ROUTES = new Set<RouteCode>([
  RouteCode["Ophthalmic route"],
  RouteCode["Otic route"],
  RouteCode["Intravitreal route (qualifier value)"]
]);

function resolveThaiMethodVerb(
  clause: CanonicalSigClause,
  grammar: ThaiRouteGrammar,
  resolvedMethod: MedicationInstructionActionDefinition | undefined,
  locale: string
): string {
  // An explicitly configured method may override wording. Resolving a
  // built-in through an empty map does not erase an authored translation.
  if (resolvedMethod && resolvedMethod !== getMedicationInstructionAction(resolvedMethod.code))
    return localizedValue(resolvedMethod.i18n, locale) ?? resolvedMethod.display;
  const translatedText = methodTextWording(clause.method, locale)?.text;
  const unit = clause.dose?.unitIdentity ?? clause.dose?.unit;
  // Stock Apply inflects by dosage form only when compatible with the route.
  if (isOralRouteThai(clause) && (resolvedMethod ?? resolveMedicationInstructionAction(clause.method?.text ?? ""))?.code === "apply" &&
      (!translatedText || translatedText === getMedicationInstructionAction("apply")?.i18n?.th)) return grammar.verb;
  if (translatedText) {
    // The stock "ทา" follows the dose form: drops are หยอด and a patch is แปะ.
    const named = clause.method?.text && resolveMedicationInstructionAction(clause.method.text.trim());
    return selectThaiApplyLabel((named || resolvedMethod)?.code, translatedText, unit) ?? translatedText;
  }

  const display = methodDisplayWording(clause.method?.coding, locale);
  const translatedDisplay = display?.retained ? undefined : display?.text;
  const manner = registeredMethodManner(clause.method, resolvedMethod);
  const localizedManner = manner && localizedValue(manner.i18n, locale);
  const normalizedDisplay = display?.retained ? display.text.trim().toLowerCase() : undefined;
  const retainedQualifiedDisplay = normalizedDisplay && manner &&
    normalizedDisplay !== manner.text?.trim().toLowerCase() &&
    normalizedDisplay !== manner.coding?.display?.trim().toLowerCase() &&
    !resolveMedicationInstructionAction(display!.text)
    ? display!.text : undefined;
  if (localizedManner) return translatedDisplay ?? retainedQualifiedDisplay ?? localizedManner;

  const methodText = clause.method?.text?.trim();
  const textAction = methodText ? resolveMedicationInstructionAction(methodText) : undefined;
  const codedAction = textAction && resolveMedicationInstructionActionByMethod(clause.method?.coding);
  // A current text selecting a different registered action (for example
  // Reapply over an Apply coding) owns the verb. A derived/same-action text
  // must not erase an explicitly translated coding display.
  if (textAction && (!codedAction || textAction.code !== codedAction.code)) {
    const label = THAI_METHOD_TEXT_VERBS[methodText!] ?? textAction.i18n?.th?.trim();
    if (label) return selectThaiApplyLabel(textAction.code, label, unit) ?? label;
  }
  // A generic action translation cannot express a distinct authored method
  // phrase. The same/derived coding label keeps its supplied display translation.
  if (methodText && !textAction &&
      (!translatedDisplay || methodText !== clause.method?.coding?.display?.trim()))
    return THAI_METHOD_TEXT_VERBS[methodText] ?? methodText;
  if (translatedDisplay) return translatedDisplay;
  if (resolvedMethod) {
    const label = localizedValue(resolvedMethod.i18n, locale) ?? resolvedMethod.display;
    return selectThaiApplyLabel(resolvedMethod.code, label, unit) ?? label;
  }
  if (methodText) {
    const label = THAI_METHOD_TEXT_VERBS[methodText] ?? textAction?.i18n?.th?.trim();
    return label ? selectThaiApplyLabel(textAction?.code, label, unit) ?? label : methodText;
  }

  return display?.text ?? grammar.verb;
}

function joinThaiVerbAndBody(
  verb: string,
  body: string,
  separatePhrase = false
): string {
  const trimmedBody = body.trim();
  if (!trimmedBody) return verb;
  // Thai normally joins a verbal head to a Thai complement, but an Arabic/Latin
  // token needs a visible boundary. A declared verbal qualifier (e.g. บางๆ)
  // also closes its phrase before the following site/dose phrase.
  const separator = separatePhrase || /[0-9A-Za-z]$/u.test(verb) || /^[0-9A-Za-z]/u.test(trimmedBody) ? " " : "";
  return `${verb}${separator}${trimmedBody}`;
}


function shouldUseGenericMedicationObjectThai(
  clause: CanonicalSigClause,
  verb: string,
  explicitDosePart: string | undefined
): boolean {
  if (explicitDosePart) {
    return false;
  }
  if (THAI_IMPLIED_OBJECT_VERBS.has(verb)) {
    return false;
  }
  if (medicationInstructionActionLocaleRealizerConfig(
    resolveMedicationInstructionAction(verb)?.realizerConfig,
    "th"
  )?.implicitMedicationObject) {
    return false;
  }
  const primaryStart = clause.instructionGraph?.primaryAdministrationSpan?.start;
  if (primaryStart !== undefined && clause.instructionGraph?.actions.some((action) =>
    action.span.end <= primaryStart && action.args.some((arg) =>
      arg.role === AdviceArgumentRole.Theme && arg.conceptId === "product"
    )
  )) {
    return false;
  }
  switch (clause.route?.code) {
    case RouteCode["Topical route"]:
    case RouteCode["Transdermal route"]:
    case RouteCode["Nasal route"]:
    case RouteCode["Ophthalmic route"]:
    case RouteCode["Otic route"]:
    case RouteCode["Per rectum"]:
    case RouteCode["Per vagina"]:
      return false;
    default:
      return true;
  }
}

function shouldSuppressRoutePhraseThai(
  clause: CanonicalSigClause,
  verb: string,
  hasSite: boolean,
  explicitDosePart: string | undefined,
  retained: RetainedRouteDisplay | undefined
): boolean {
  if (
    (clause.route?.code === RouteCode["Sublingual route"] && verb === "อมใต้ลิ้น") ||
    (clause.route?.code === RouteCode["Buccal route"] && verb === "อมกระพุ้งแก้ม") ||
    (selectedRouteThai(clause) === RouteCode["Respiratory tract route (qualifier value)"] &&
      verb === THAI_ROUTE_GRAMMAR[RouteCode["Respiratory tract route (qualifier value)"]]!.verb)
  ) {
    return !retained;
  }
  if (hasSite || explicitDosePart) {
    return false;
  }
  if (!THAI_SUPPRESSIBLE_ROUTE_VERBS.has(verb)) {
    return false;
  }
  switch (clause.route?.code) {
    case RouteCode["Topical route"]:
    case RouteCode["Transdermal route"]:
      return !retained;
    default:
      return false;
  }
}

/** A supplied text-only route names the same route as its coding would. */
function selectedRouteThai(clause: CanonicalSigClause): RouteCode | undefined {
  return clause.route?.code ??
    matchRouteDisplay(clause.route?.text, undefined, false, clause.route?.codingDisplay)?.code;
}

function scheduleOf(clause: CanonicalSigClause): CanonicalScheduleExpr {
  return clause.schedule ?? clause.provisionalSchedule ?? {};
}

function resolveRouteGrammarThai(clause: CanonicalSigClause, textRoute?: RouteCode): ThaiRouteGrammar {
  const routeCode = clause.route?.code;
  if (routeCode && THAI_ROUTE_GRAMMAR[routeCode]) {
    return THAI_ROUTE_GRAMMAR[routeCode] ?? DEFAULT_THAI_ROUTE_GRAMMAR;
  }
  const grammar = textRoute ? THAI_ROUTE_GRAMMAR[textRoute] : undefined;
  if (grammar) {
    return grammar;
  }
  if (clause.dose?.unit?.trim().toLowerCase() === "puff") {
    return (
      THAI_ROUTE_GRAMMAR[RouteCode["Respiratory tract route (qualifier value)"]] ??
      DEFAULT_THAI_ROUTE_GRAMMAR
    );
  }
  return DEFAULT_THAI_ROUTE_GRAMMAR;
}

function formatDoseThaiShort(dose: CanonicalDoseExpr | undefined): string | undefined {
  if (!dose) {
    return undefined;
  }
  if (dose.range) {
    if (dose.range.low !== undefined && dose.range.high !== undefined) {
      const base = `${stripTrailingZero(dose.range.low)}-${stripTrailingZero(dose.range.high)}`;
      if (dose.unit) {
        return `${base} ${formatUnitThai(dose.unit, dose.range.high, "short")}`;
      }
      return base;
    }
    if (dose.range.low !== undefined) {
      const base = `>=${stripTrailingZero(dose.range.low)}`;
      if (dose.unit) {
        return `${base} ${formatUnitThai(dose.unit, dose.range.low, "short")}`;
      }
      return base;
    }
    if (dose.range.high !== undefined) {
      const base = `<=${stripTrailingZero(dose.range.high)}`;
      if (dose.unit) {
        return `${base} ${formatUnitThai(dose.unit, dose.range.high, "short")}`;
      }
      return base;
    }
  }
  if (dose.value !== undefined) {
    const quantity = quantityComparatorText(dose.comparator, "th") + stripTrailingZero(dose.value);
    if (dose.unit) {
      return `${quantity} ${formatUnitThai(dose.unit, dose.value, "short")}`;
    }
    return quantity;
  }
  return undefined;
}

function formatDoseThaiLong(dose: CanonicalDoseExpr | undefined): string | undefined {
  if (!dose) {
    return undefined;
  }
  if (dose.range) {
    if (dose.range.low !== undefined && dose.range.high !== undefined) {
      if (dose.unit) {
        return `ครั้งละ ${stripTrailingZero(dose.range.low)} ถึง ${stripTrailingZero(dose.range.high)} ${formatUnitThai(
          dose.unit,
          dose.range.high,
          "long"
        )}`;
      }
      return `ครั้งละ ${stripTrailingZero(dose.range.low)} ถึง ${stripTrailingZero(dose.range.high)}`;
    }
    if (dose.range.low !== undefined) {
      if (dose.unit) {
        return `ครั้งละ อย่างน้อย ${stripTrailingZero(dose.range.low)} ${formatUnitThai(
          dose.unit,
          dose.range.low,
          "long"
        )}`;
      }
      return `ครั้งละ อย่างน้อย ${stripTrailingZero(dose.range.low)}`;
    }
    if (dose.range.high !== undefined) {
      if (dose.unit) {
        return `ครั้งละ ไม่เกิน ${stripTrailingZero(dose.range.high)} ${formatUnitThai(
          dose.unit,
          dose.range.high,
          "long"
        )}`;
      }
      return `ครั้งละ ไม่เกิน ${stripTrailingZero(dose.range.high)}`;
    }
  }
  if (dose.value !== undefined) {
    const quantity = quantityComparatorText(dose.comparator, "th") + stripTrailingZero(dose.value);
    if (dose.unit) {
      return `ครั้งละ ${quantity} ${formatUnitThai(dose.unit, dose.value, "long")}`;
    }
    return `ครั้งละ ${quantity}`;
  }
  return undefined;
}

function formatDoseThaiQuantity(dose: CanonicalDoseExpr | undefined, perTarget = false): string | undefined {
  if (!dose) return undefined;
  if (dose.range) {
    if (dose.range.low !== undefined && dose.range.high !== undefined) {
      const amount = `${stripTrailingZero(dose.range.low)} ถึง ${stripTrailingZero(dose.range.high)}`;
      return dose.unit ? `${amount} ${formatUnitThai(dose.unit, dose.range.high, "long")}` : amount;
    }
    if (dose.range.low !== undefined) {
      const amount = `อย่างน้อย ${stripTrailingZero(dose.range.low)}`;
      return dose.unit ? `${amount} ${formatUnitThai(dose.unit, dose.range.low, "long")}` : amount;
    }
    if (dose.range.high !== undefined) {
      const amount = `ไม่เกิน ${stripTrailingZero(dose.range.high)}`;
      return dose.unit ? `${amount} ${formatUnitThai(dose.unit, dose.range.high, "long")}` : amount;
    }
  }
  if (dose.value !== undefined) {
    const quantity = quantityComparatorText(dose.comparator, "th") + stripTrailingZero(dose.value);
    return dose.unit
      ? `${quantity} ${perTarget && dose.unit.toLowerCase() === "spray" ? "ครั้ง" : formatUnitThai(dose.unit, dose.value, "long")}`
      : quantity;
  }
  return undefined;
}

const THAI_SITE_FOCUS = "เฉพาะ";
const THAI_PER_SIDE = "ข้างละ";

function perTargetSiteThai(clause: CanonicalSigClause): string | undefined {
  if (!doseUnitUsesTargetScope(clause.dose?.unitIdentity ?? clause.dose?.unit, clause.dose?.allocation)) return undefined;
  const text = clause.site?.text?.trim() || clause.site?.coding?.display?.trim();
  if (!text) return undefined;
  const resolved = resolveBodySitePhrase(text);
  const perTarget = resolved?.definition?.perTargetI18n?.th;
  return perTarget && resolved?.nominalModifiers?.some(modifier => modifier === "only") ? THAI_SITE_FOCUS + perTarget : perTarget;
}

function formatUnitThai(unit: string, _value: number, style: "short" | "long"): string {
  const lower = unit.toLowerCase();

  const entry = THAI_DOSE_UNIT_LABELS[lower] ??
    THAI_DOSE_UNIT_LABELS[normalizeUnit(unit)?.toLowerCase() ?? lower];
  return entry ? entry[style] : unit;
}

function describeAlternateEventCadenceThai(schedule: CanonicalScheduleExpr | undefined): string | undefined {
  const event = alternateDayEvent(schedule);
  if (event === EventTiming.Night) return "วันเว้นคืน";
  if (event === EventTiming.Morning) return "เช้าเว้นเช้า";
  return undefined;
}

const TH_FREQUENCY_CODE_TEXT: Readonly<Record<string, string>> = {
  BID: "วันละ 2 ครั้ง", TID: "วันละ 3 ครั้ง", QID: "วันละ 4 ครั้ง", QD: "วันละครั้ง",
  QOD: "วันเว้นวัน", WK: "สัปดาห์ละครั้ง", MO: "เดือนละครั้ง"
};

/** A selected daily frequency is not a point in time or a relative event. */
export function selectedProhibitionCadence(frame: AdviceFrame): string | undefined {
  if (frame.polarity !== AdvicePolarity.Negate || frame.polaritySource || frame.relation ||
      frame.modality || !frame.args.length || frame.args.length > 2) return undefined;
  const time = frame.args[0], duration = frame.args[1], coding = time.coding;
  if (time.role !== AdviceArgumentRole.Time || time.relation || time.quantity || time.normalized ||
      time.conceptId || !coding?.code || coding.system !== FHIR_GTS_TIMING_SYSTEM ||
      timingCodeMeaning(coding) !== coding.code ||
      !Number.isInteger(TIMING_CODE_DAILY_FREQUENCIES[coding.code])) return undefined;
  if (duration && (duration.role !== AdviceArgumentRole.Duration || duration.relation !== AdviceRelation.For ||
      !duration.quantity?.value || duration.quantity.value <= 0 || !Number.isFinite(duration.quantity.value) ||
      !duration.quantity.unit ||
      duration.quantity.range || duration.quantity.comparator)) return undefined;
  return coding.code;
}

/** Only complete lexical matches establish stock coverage. A registered
 * clause callback or a translated Coding is not an alias declaration. */
export function stockFrequencyLabel(code: string, text: string): boolean | undefined {
  const english = EN_FREQUENCY_CODE_TEXT[code], thai = TH_FREQUENCY_CODE_TEXT[code];
  if (!english && !thai) return undefined;
  const label = text.trim();
  return label.toUpperCase() === code || label.toLowerCase() === english || label === thai;
}

/** The label may add an independent restriction to a complete cadence. */
export function includesStockCadence(code: string, label: string): boolean {
  const text = label.toLowerCase();
  const english = EN_FREQUENCY_CODE_TEXT[code], thai = TH_FREQUENCY_CODE_TEXT[code];
  if (thai && (text.includes(thai) || TH_WRITTEN_DAILY_COUNT[thai] && text.includes(TH_WRITTEN_DAILY_COUNT[thai]))) return true;
  const words = " " + text.replace(/[.,;()]/gu, " ") + " ";
  return words.includes(" " + code.toLowerCase() + " ") || !!english &&
    (words.includes(" " + english + " ") || words.includes(" " + english.replace(/ daily$/u, " a day") + " "));
}

/** Only a complete stock label belongs to the cadence. A scalar display
 * can qualify the interval even without a separate concept text. */
export function stockTimingLabel(
  coding: { system?: string; code?: string }, text: string, alternate?: { system?: string; code?: string }
): boolean | undefined {
  const code = coding.code?.toUpperCase();
  if (!code) return undefined;
  const frequency = stockFrequencyLabel(code, text);
  if (frequency !== undefined) {
    // Only a distinct local Coding can supply a vocabulary name alongside
    // the authoritative cadence. Never discard a primary or uncoded label.
    return frequency || !!(alternate?.code && alternate.system && alternate.system !== coding.system &&
      stockClinicFrequencyDisplay(code, text));
  }
  if (text.trim().toUpperCase() === code) return true;
  if (isCompactIntervalTimingCode(code)) {
    const interval = intervalTimingPreviewDescriptor(code);
    if (interval) {
      // Render the interval alone, without a repeat count or provider overrides.
      const { period, periodMax, periodUnit } = interval;
      const schedule = { period, periodMax, periodUnit };
      return text.trim().toLowerCase() === describeFrequencyEnglish(schedule, ENGLISH_COURSE) ||
        text.trim() === describeFrequencyThai(schedule, THAI_COURSE);
    }
  }
  const descriptor = timingPreviewDescriptor(timingCodeMeaning(coding) ?? code);
  if (descriptor?.when?.length !== 1) return undefined;
  const event = descriptor.when[0], label = text.trim().toLowerCase();
  return label === code.toLowerCase() || EVENT_TIMING_TOKENS[label] === event ||
    label === EN_WHEN_TEXT[event] || label === WHEN_TEXT_THAI[event];
}

/** Native providers share the stock aliases. An external adapter can supply
 * its own recognition and wording without extending this vocabulary. */
function nativeCadenceAdjunct(daily: string, labels: Readonly<Record<string, string>>) {
  return (text: string): string | undefined => {
    const label = text.trim().toLowerCase();
    if (label === "daily" || label === "every day" || label === "ทุกวัน") return daily;
    for (const code of Object.keys(TIMING_CODE_DAILY_FREQUENCIES)) {
      if (stockFrequencyLabel(code, label)) return labels[code];
    }
    return undefined;
  };
}

const englishDailyCadence = nativeCadenceAdjunct("daily", EN_FREQUENCY_CODE_TEXT);
const thaiDailyCadence = nativeCadenceAdjunct("ทุกวัน", TH_FREQUENCY_CODE_TEXT);

/** "Every 3 months", "ทุก 3 เดือน", "every week" or "weekly" as one complete interval. */
function completeInterval(text: string): CanonicalScheduleExpr | undefined {
  const parts = lexInput(text).map(token => token.canonical ?? token.lower);
  const adverb = parts.length === 1 ? FREQUENCY_ADVERB_UNITS_DATA.get(parts[0]) : undefined;
  if (adverb) return { period: 1, periodUnit: mapPeriodUnitLabel(adverb) };
  const compact = parts.length === 1 ? compactIntervalParts(parts[0]) : undefined;
  if (!compact && (!EVERY_INTERVAL_TOKENS_DATA.has(parts[0]) || parts.length !== 3 && parts.length !== 2)) return undefined;
  const unit = mapIntervalUnit(compact?.unitSurface ?? parts[parts.length - 1]);
  const period = compact ? compact.period : parts.length === 2 ? 1 : classifyLexKind(parts[1]).value;
  if (!unit || !period || period <= 0 || !Number.isFinite(period) ||
      compact?.periodMax !== undefined && (!Number.isFinite(compact.periodMax) || compact.periodMax < period)) return undefined;
  return { period, periodMax: compact?.periodMax, periodUnit: unit };
}

/** English wording is kept as written; a Thai interval is translated. */
function englishCadence(text: string): string | undefined {
  const interval = /[\u0E00-\u0E7F]/u.test(text) ? completeInterval(text) : undefined;
  return englishDailyCadence(text) ?? (interval && describeFrequencyEnglish(interval, ENGLISH_COURSE));
}

/** A site warning has a selected Time but no executable schedule. Translate
 * only a complete registered event or interval, never a qualified prefix. */
function thaiCadence(text: string): string | undefined {
  const daily = thaiDailyCadence(text);
  if (daily) return daily;
  const parts = text.trim().toLowerCase().split(/\s+/u);
  if (EVERY_INTERVAL_TOKENS_DATA.has(parts[0])) {
    const event = resolveEventTimingExpression(parts, 1);
    if (event && event.length + 1 === parts.length && WHEN_TEXT_THAI[event.timing] &&
        inferDailyOccurrenceCount({ when: [event.timing] }, { includeTimesPerDaySummary: true }) === 1)
      return "ทุกวัน " + WHEN_TEXT_THAI[event.timing];
  }
  const interval = completeInterval(text);
  return interval && describeFrequencyThai(interval, THAI_COURSE);
}
registerInstructionActionLocaleAdapter({ ...getInstructionActionLocaleAdapter("en"), cadenceAdjunct: englishCadence });
registerInstructionActionLocaleAdapter({ ...getInstructionActionLocaleAdapter("th"), cadenceAdjunct: thaiCadence });

/** A follow-up cadence is independent of a clock's own preposition. */
export function communicationCadence(arg: AdviceFrame["args"][number], locale: string): string | undefined {
  if (arg.role !== AdviceArgumentRole.Time || arg.relation || arg.quantity || arg.clockAlternatives?.length ||
      arg.normalized || arg.coding || arg.conceptId || arg.i18n || !arg.text) return undefined;
  const cadence = getInstructionActionLocaleAdapter(locale).cadenceAdjunct;
  if ((cadence === englishCadence || cadence === thaiCadence) && !stockProhibitionWording(locale)) return undefined;
  return cadence?.(arg.text, locale);
}

export function stockCadenceAdjunct(text: string, locale: string): string | undefined {
  const adapter = getInstructionActionLocaleAdapter(locale);
  const stock = adapter.cadenceAdjunct === englishCadence || adapter.cadenceAdjunct === thaiCadence;
  // Preserve an existing direct-Time replacement that inherited the stock
  // callback. A provider's own decline keeps the original independent label.
  if (stock && !stockProhibitionWording(locale)) return undefined;
  return adapter.cadenceAdjunct?.(text, locale) ?? (stock || !adapter.cadenceAdjunct ? undefined : text);
}

/** A selected daily count owns the Time slot, including a qualified literal. */
export function stockActionFrequencyText(code: string, locale: string, source?: string): string | undefined {
  if (source?.trim() && !stockFrequencyLabel(code, source)) return undefined;
  const language = getInstructionActionLocaleAdapter(locale).locale;
  return language === "th" ? TH_FREQUENCY_CODE_TEXT[code]
    : language === "en" ? EN_FREQUENCY_CODE_TEXT[code] : undefined;
}

function describeFrequencyThai(schedule: CanonicalScheduleExpr | undefined, words: CourseLanguage): string | undefined {
  const display = frequencyDisplay(schedule);
  if (!display) return undefined;
  const { frequency, frequencyMax, period, periodMax, periodUnit, rangeEnd } = display;
  const countPrefix = display.countPrefix === "range"
    ? `${stripTrailingZero(frequency!)} ถึง ${stripTrailingZero(frequencyMax!)} ครั้ง `
    : display.countPrefix === "count" ? `${stripTrailingZero(frequency!)} ครั้ง `
      : display.countPrefix === "maximum" ? `ไม่เกิน ${stripTrailingZero(frequencyMax!)} ครั้ง ` : "";
  switch (display.mode) {
    case "calendar-daily": return TH_TIMES_PER_DAY[1] + (display.timingCode ? " (" + display.timingCode + ")" : "");
    case "daily": return "ทุกวัน";
    case "daily-count": return TH_TIMES_PER_DAY[frequency!] ?? `วันละ ${stripTrailingZero(frequency!)} ครั้ง`;
    case "daily-range": return `วันละ ${stripTrailingZero(frequency!)} ถึง ${stripTrailingZero(frequencyMax!)} ครั้ง`;
    case "daily-maximum": return `วันละไม่เกิน ${stripTrailingZero(frequencyMax!)} ครั้ง`;
    case "period-maximum":
      return `${countPrefix}ทุกไม่เกิน ${stripTrailingZero(periodMax!)} ${words.timeUnit(periodUnit!, periodMax) ?? periodUnit}`;
    case "treatment-day-count": return `วันละ ${stripTrailingZero(frequency!)} ครั้งในวันที่ใช้ยา ทุก ${stripTrailingZero(period!)} ${words.timeUnit(periodUnit!, period) ?? periodUnit}`;
    case "alternate-days": return "วันเว้นวัน";
    case "period": {
      const interval = rangeEnd !== undefined
        ? `${stripTrailingZero(period!)} ถึง ${stripTrailingZero(rangeEnd)}` : stripTrailingZero(period!);
      const unitValue = rangeEnd === undefined ? period : undefined;
      const unit = words.timeUnit(periodUnit!, unitValue) ??
        THAI_COURSE.timeUnit(periodUnit!, unitValue) ?? periodUnit;
      if (sharesWeeklyPositions(schedule)) return `รวม ${countPrefix}ทุก ${interval} ${unit}`;
      return `${countPrefix}ทุก ${interval} ${unit}`;
    }
    case "calendar-count":
    case "calendar-range":
    case "calendar-maximum": {
      const unit = words.timeUnit(periodUnit!, 1) ?? THAI_COURSE.timeUnit(periodUnit!, 1) ?? periodUnit;
      if (display.mode === "calendar-maximum") return `${unit}ละไม่เกิน ${stripTrailingZero(frequencyMax!)} ครั้ง`;
      if (display.mode === "calendar-range") return `${unit}ละ ${stripTrailingZero(frequency!)} ถึง ${stripTrailingZero(frequencyMax!)} ครั้ง`;
      if (sharesWeeklyPositions(schedule)) return `รวม ${stripTrailingZero(frequency!)} ครั้งต่อ${unit}`;
      // Authored weekday positions use the established explicit numeral form.
      if (periodUnit === FhirPeriodUnit.Week && schedule?.dayOfWeek?.length && frequency !== undefined)
        return `${unit}ละ ${stripTrailingZero(frequency)} ครั้ง`;
      return frequency !== undefined && frequency !== 1 ? `${unit}ละ ${stripTrailingZero(frequency)} ครั้ง` : `${unit}ละครั้ง`;
    }
    case "code": return TH_FREQUENCY_CODE_TEXT[display.timingCode!.toUpperCase()];
    case "code-period": {
      const interval = display.codePeriod!;
      return `${countPrefix}ทุก ${stripTrailingZero(interval.period)} ${words.timeUnit(interval.periodUnit, interval.period) ?? interval.periodUnit}`;
    }
    case "count-bounds": return countPrefix.trim();
    case "count": {
      if (frequency !== 1) return `${stripTrailingZero(frequency!)} ครั้ง`;
      const label = schedule?.timingText ?? schedule?.timingCode;
      const recurringLabel = label && (isCompactIntervalTimingCode(label) ||
        timingPreviewDescriptor(label)?.periodUnit || WORD_FREQUENCIES[label.toLowerCase()]);
      return recurringLabel ? "1 ครั้ง" : "ครั้งเดียว";
    }
  }
}

function describeFrequencyCountThai(count: number | undefined): string | undefined {
  if (!count || count <= 0) {
    return undefined;
  }
  return TH_TIMES_PER_DAY[count] ?? `วันละ ${stripTrailingZero(count)} ครั้ง`;
}

function describeStandaloneOccurrenceCountThai(schedule: CanonicalScheduleExpr | undefined): string | undefined {
  const count = standaloneOccurrenceCount(schedule);
  return count === undefined ? undefined : `จำนวน ${stripTrailingZero(count)} ครั้ง`;
}

function joinMealNamesThai(parts: string[]): string {
  if (!parts.length) {
    return "";
  }
  if (parts.length === 1) {
    return parts[0];
  }
  if (parts.length === 2) {
    return `${parts[0]} และ${parts[1]}`;
  }
  let text = parts[0];
  for (let i = 1; i < parts.length - 1; i += 1) {
    text += ` ${parts[i]}`;
  }
  return `${text} และ${parts[parts.length - 1]}`;
}

function summarizeMealTimingGroupThai(group: MealTimingGroup): string {
  const relationText = {
    before: "ก่อนอาหาร",
    after: "หลังอาหาร",
    with: "พร้อมอาหาร"
  } as const;
  const mealText = {
    breakfast: "เช้า",
    lunch: "กลางวัน",
    dinner: "เย็น"
  } as const;
  const meals: string[] = [];
  for (const meal of group.meals) {
    meals.push(mealText[meal]);
  }
  return `${relationText[group.relation]}${joinMealNamesThai(meals)}`;
}

function describeEventWindowThai(schedule: CanonicalScheduleExpr | undefined, words: CourseLanguage): string | undefined {
  const window = schedule?.eventWindow;
  return window ? words.eventWindow(WHEN_TEXT_THAI[window.start] ?? window.start, WHEN_TEXT_THAI[window.end] ?? window.end) : undefined;
}

function formatEventOffsetQuantityThai(minutes: number, maximum?: number): string {
  const seconds = Number((minutes * 60).toFixed(9));
  if (maximum !== undefined && maximum !== minutes) {
    const maximumSeconds = Number((maximum * 60).toFixed(9));
    return minutes < 1 && maximum < 1 && Number.isInteger(seconds) && Number.isInteger(maximumSeconds)
      ? `${stripTrailingZero(seconds)}–${stripTrailingZero(maximumSeconds)} วินาที`
      : `${stripTrailingZero(minutes)}–${stripTrailingZero(maximum)} นาที`;
  }
  if (minutes < 1 && Number.isInteger(seconds)) {
    return `${stripTrailingZero(seconds)} วินาที`;
  }
  if (minutes >= 24 * 60 && minutes % (24 * 60) === 0) {
    return `${stripTrailingZero(minutes / (24 * 60))} วัน`;
  }
  if (minutes >= 60 && minutes % 60 === 0) {
    return `${stripTrailingZero(minutes / 60)} ชั่วโมง`;
  }
  return `${stripTrailingZero(minutes)} นาที`;
}

function formatActivityTimingThai(activities: NonNullable<CanonicalScheduleExpr["activityTiming"]>, wordingLocale: string): string[] {
  const result: string[] = [];
  for (const timing of activities) {
    const activity = localizedInstructionConceptText(timing.activity, wordingLocale);
    const relation = timing.relation === "before" ? "ก่อน" : "หลัง";
    if (timing.offsetMin !== undefined && timing.offsetMax !== undefined) {
      result.push(thaiText`${relation}${activity} ${formatEventOffsetQuantityThai(timing.offsetMin, timing.offsetMax)}`);
      continue;
    }
    const value = timing.offsetMin ?? timing.offsetMax ?? timing.offset;
    if (value === undefined) {
      result.push(thaiText`${relation}${activity}`);
      continue;
    }
    if (value === 0 && timing.offset !== undefined) {
      result.push(thaiText`${relation}${activity}ทันที`);
      continue;
    }
    const quantity = formatEventOffsetQuantityThai(value);
    const bound = timing.offsetMin !== undefined ? "อย่างน้อย "
      : timing.offsetMax !== undefined ? "ไม่เกิน " : "";
    result.push(thaiText`${relation}${activity}${bound ? `${bound}${quantity}` : ` ${quantity}`}`);
  }
  return result;
}

function formatEventOffsetThai(
  eventText: string,
  schedule: CanonicalScheduleExpr,
  event?: EventTiming,
  mealGroup?: MealTimingGroup
): string {
  // Neutral zero stays at the event; directional zero retains authored immediacy.
  if (schedule.offset === 0 && schedule.offsetMin === undefined && schedule.offsetMax === undefined &&
      !timingEventHasDirectionalRelation(event ?? "")) return eventText;
  let value = schedule.offsetMin ?? schedule.offsetMax ?? schedule.offset;
  const anchor = event ? EVENT_OFFSET_TARGET_TEXT_THAI[event] : undefined;
  if (event && anchor) {
    const exact = schedule.offsetMin === undefined && schedule.offsetMax === undefined && schedule.offset !== undefined;
    const signed = signedTimingEventOffset(event, exact ? schedule.offset! : 1);
    const before = signed < 0 || signed === 0 && signedTimingEventOffset(event, 1) < 0;
    if (mealGroup) {
      const relation = before ? "before" : "after";
      if (relation !== mealGroup.relation)
        eventText = summarizeMealTimingGroupThai({ ...mealGroup, relation });
    } else eventText = `${before ? "ก่อน" : "หลัง"}${anchor}`;
    if (exact) value = Math.abs(schedule.offset!);
  }
  if (schedule.offsetMin !== undefined && schedule.offsetMax !== undefined)
    return `${eventText} ${formatEventOffsetQuantityThai(schedule.offsetMin, schedule.offsetMax)}`;
  if (value === undefined) return eventText;
  if (value === 0 && schedule.offset !== undefined) return `${eventText}ทันที`;
  const quantity = formatEventOffsetQuantityThai(value);
  if (schedule.offsetMin !== undefined) return `${eventText}อย่างน้อย ${quantity}`;
  if (schedule.offsetMax !== undefined) return `${eventText}ไม่เกิน ${quantity}`;
  return `${eventText} ${quantity}`;
}

const TH_TIMING_GRAMMAR: LocalizedTimingGrammar = {
  whenText: WHEN_TEXT_THAI,
  joinList: joinWithAndThai,
  summarizeMealTimingGroup: summarizeMealTimingGroupThai,
  formatEventOffset: formatEventOffsetThai,
  bedtimeJoinStyle: (dailyCount) => {
    if (dailyCount === 1) {
      return "adjacent";
    }
    if (dailyCount === 2 || dailyCount === 3 || dailyCount === 4) {
      return "conjunction";
    }
    return "separate";
  }
};

function collectWhenPhrasesThai(
  schedule: CanonicalScheduleExpr | undefined,
  options?: TimingSummaryOptions
): string[] {
  return collectLocalizedWhenPhrases(timingEventPreviewSchedule(schedule), TH_TIMING_GRAMMAR, options);
}

export function joinWithAndThai(parts: string[]): string {
  return joinLocalizedList(parts, "และ");
}

function combineFrequencyAndEventsThai(
  schedule: CanonicalScheduleExpr | undefined,
  frequency: string | undefined,
  events: string[],
  options?: TimingSummaryOptions
): { frequency?: string; event?: string } {
  return combineLocalizedFrequencyAndEvents(
    schedule,
    frequency,
    events,
    TH_TIMING_GRAMMAR,
    options
  );
}

function isOralRouteThai(clause: CanonicalSigClause): boolean {
  if (clause.route?.code === RouteCode["Oral route"]) {
    return true;
  }
  const text = clause.route?.text?.trim().toLowerCase();
  if (!text) {
    return false;
  }
  return text === "po" || text === "oral" || text.includes("mouth") || text.includes("per os");
}

const ROUTE_NEUTRAL_THAI_VERBS = new Set(["ให้", "ใช้"]);

function buildRoutePhraseThai(
  clause: CanonicalSigClause,
  grammar: ThaiRouteGrammar,
  hasSite: boolean,
  retained: RetainedRouteDisplay | undefined,
  configuredRoutePhrase?: string
): string | undefined {
  if (retained?.kind === "authored" || retained?.kind === "technique" && configuredRoutePhrase === undefined) {
    return retained.text;
  }
  let phrase = configuredRoutePhrase;
  if (phrase === undefined) {
    if (grammar.verb === "รับประทาน" && isOralRouteThai(clause)) {
      phrase = undefined;
    } else if (typeof grammar.routePhrase === "function") {
      phrase = grammar.routePhrase({ hasSite, clause });
    } else if (typeof grammar.routePhrase === "string") {
      phrase = grammar.routePhrase;
    } else {
      const text = statedRouteText(clause)?.trim() || (clause.route?.code && ROUTE_TEXT[clause.route.code]);
      const normalized = text?.toLowerCase();
      if (normalized?.startsWith("by ") || normalized?.startsWith("per ") || normalized?.startsWith("via ")) {
        return retained?.text ?? text;
      } else if (normalized === "oral") {
        phrase = THAI_ORAL_ROUTE_PHRASE;
      } else if (normalized === "intravenous") {
        phrase = "เข้าหลอดเลือดดำ";
      } else if (normalized === "intramuscular") {
        phrase = "เข้ากล้ามเนื้อ";
      } else if (normalized === "subcutaneous") {
        phrase = "เข้าใต้ผิวหนัง";
      } else if (normalized === "topical") {
        phrase = "บริเวณผิวหนัง";
      } else if (normalized === "transdermal") {
        phrase = "แบบแผ่นแปะผิวหนัง";
      } else if (normalized === "intranasal" || normalized === "nasal") {
        phrase = "ทางจมูก";
      } else if (!normalized?.includes("inhal")) {
        // The fallback already renders the authored label in full.
        return retained?.text ?? text;
      }
    }
  }
  return retained?.kind === "qualified"
    ? phrase ? `${phrase} (${retained.text})` : retained.text
    : phrase;
}

function appendSiteRestrictionsThai(
  clause: CanonicalSigClause,
  sitePhrase: string
): string {
  const restrictions = clause.site?.restrictions;
  if (!restrictions?.length) return sitePhrase;
  let result = sitePhrase;
  for (const restriction of restrictions) {
    const local = realizeBodySiteRestriction(restriction, "th");
    const current = restriction.predicate.text.trim();
    // Retain the complete authored relative clause when no Thai realization
    // is available; the selected predicate may describe only part of it.
    const retained = local ? undefined : restriction.sourceText.trim() || (current
      ? realizeBodySiteRestriction({ ...restriction, sourceText: "" }, "en") : undefined);
    const phrase = local ?? (retained ? ` (${retained})` : undefined);
    if (phrase && !result.includes(phrase)) result += phrase;
  }
  return result;
}

type ThaiRenderedSiteMeaning = {
  coding?: FhirCoding;
  spatialRelation?: BodySiteSpatialRelation;
  pairedDoseScope?: string;
};

function applyRegisteredBodySiteNominalModifiersThai(
  head: string, modifiers: readonly string[] | undefined, sourceText: string
): string {
  if (!modifiers?.length) return head;
  // A missing or empty modifier fragment keeps the complete authored nominal.
  return getInstructionActionLocaleAdapter("th").bodySiteNominalModifiers?.(head, modifiers) || sourceText;
}

function formatSiteThai(
  clause: CanonicalSigClause, grammar: ThaiRouteGrammar, words: CourseLanguage,
  perTarget: string | undefined, wordingLocale: string, wording?: ThaiRenderedSiteMeaning, explicitPair = false
): string | undefined {
  const text = clause.site?.text?.trim() || clause.site?.coding?.display?.trim();
  const lower = text?.toLowerCase();
  const codingCode = clause.site?.coding?.code;
  const routeText = clause.route?.text?.trim().toLowerCase();
  const isRectalRoute =
    clause.route?.code === RouteCode["Per rectum"] ||
    routeText === "rectum" ||
    routeText === "rectal";
  const isVaginalRoute =
    clause.route?.code === RouteCode["Per vagina"] ||
    routeText === "vagina" ||
    routeText === "vaginal";
  const isRectumSite =
    codingCode === "34402009" || lower === "rectum" || lower === "rectal";
  const isVaginaSite =
    codingCode === "76784001" || lower === "vagina" || lower === "vaginal";
  if (
    isRectalRoute &&
    isRectumSite
  ) {
    return undefined;
  }
  if (
    isVaginalRoute &&
    isVaginaSite
  ) {
    return undefined;
  }
  const resolvedSite = text ? resolveBodySitePhrase(text, undefined, {
    allowTerminalModifierInheritance: true
  }) : undefined;
  const count = clause.site?.administrationTargetCount;
  // The spatial renderer already proves when the complete visible site is
  // the spatial relation itself, rather than an independent primary nominal.
  const renderedMeaning: ThaiRenderedSiteMeaning | undefined = wording ??
    (count !== undefined && count > 1 && clause.site?.spatialRelation ? {} : undefined);
  const suppliedSite = localizedValue(clause.site?.i18n, wordingLocale);
  const siteWords = suppliedSite && siteTranslationWording(getInstructionActionLocaleAdapter(wordingLocale));
  const wholeSite = siteWords && resolvedSite
    ? bodySiteTextWithInheritedLaterality(suppliedSite, clause.site?.coding, resolvedSite.canonical, siteWords)
    : suppliedSite;
  const codingLabel = wholeSite === undefined && localizedValue(clause.site?.coding?.i18n, wordingLocale);
  // A Coding translation owns just its nominal. A separate landmark,
  // qualifier or focus restriction must still pass through whole-site rendering.
  const chosenTranslation = wholeSite ?? (codingLabel && (!text || text === clause.site?.coding?.display ||
    resolvedSite?.coding?.code && resolvedSite.coding.code === codingCode &&
    !resolvedSite.features.qualifier && !resolvedSite.spatialRelation && !resolvedSite.nominalModifiers?.length)
    ? codingLabel : undefined);
  const selectedLaterality = text ? splitBodySiteLaterality(resolvedSite?.canonical ?? normalizeBodySiteKey(text)) : undefined;
  const baseTranslation = selectedLaterality
    ? THAI_SITE_DEFINITION_TRANSLATIONS[selectedLaterality.baseText] ?? THAI_SITE_TRANSLATIONS[selectedLaterality.baseText]
    : undefined;
  // A stock translation of the unqualified anatomy leaves typed nominal
  // modifiers to this owner. Complete or opaque authored wording retains priority.
  const selectedSuffix = selectedLaterality?.localeSuffixes.th?.[0] ?? "";
  const unqualifiedBaseTranslation = selectedSuffix && baseTranslation?.endsWith(selectedSuffix)
    ? baseTranslation.slice(0, -selectedSuffix.length) : baseTranslation;
  // The stock unqualified anatomy has its own side composition below.
  const authoredTranslation = chosenTranslation && text && chosenTranslation !== unqualifiedBaseTranslation
    ? siteLabelKeepingSource(text, chosenTranslation, wordingLocale,
      siteTranslationWording(getInstructionActionLocaleAdapter(wordingLocale))) : chosenTranslation;
  const nominalBaseTranslation = resolvedSite?.nominalModifiers?.length
    ? THAI_SITE_DEFINITION_TRANSLATIONS[resolvedSite.resolutionCanonical] ??
      THAI_SITE_TRANSLATIONS[resolvedSite.resolutionCanonical] : undefined;
  const codingBaseTranslation = authoredTranslation && codingCode &&
      codingSystemWithSnomedDefault(clause.site?.coding) === SNOMED_SYSTEM
    ? THAI_SITE_CODE_TRANSLATIONS[codingCode] : undefined;
  const placement = wholeSite && (text !== clause.site?.coding?.display || wholeSite === codingBaseTranslation)
    ? bodySitePlacement(clause.site?.coding) : undefined;
  const selectedTranslation = codingLabel && authoredTranslation && clause.site?.spatialRelation
    ? translateSiteThai(text ?? codingLabel, codingCode, clause.site.spatialRelation, renderedMeaning, wordingLocale, codingLabel)
    : !placement && authoredTranslation && text && authoredTranslation === codingBaseTranslation &&
      clause.site?.coding && bodySiteWordingIncludesTarget(text, clause.site.coding, resolvedSite?.coding)
    ? translateSiteThai(text, codingCode, clause.site?.spatialRelation, renderedMeaning, wordingLocale)
    : authoredTranslation && nominalBaseTranslation === authoredTranslation
    ? applyRegisteredBodySiteNominalModifiersThai(authoredTranslation, resolvedSite?.nominalModifiers, text!)
    : authoredTranslation && unqualifiedBaseTranslation === authoredTranslation && selectedLaterality &&
      !authoredTranslation.endsWith(selectedSuffix) ? authoredTranslation + selectedSuffix : authoredTranslation;
  // A supplied complete translation owns this concept's visible wording.
  // Derive structure only when no selected wording was supplied, so an unused
  // derivation cannot claim that opaque authored words express its location.
  const structuralTranslation = selectedTranslation === undefined && (
    clause.site?.spatialRelation ||
    resolvedSite?.features.qualifier ||
    resolvedSite?.nominalModifiers?.some(word => BODY_SITE_ATTRIBUTIVE_MODIFIERS.has(word)))
      ? (text
        ? translateSiteThai(text, codingCode, clause.site?.spatialRelation, renderedMeaning, wordingLocale)
        : translateSpatialSiteThai(undefined, wordingLocale, clause.site?.spatialRelation))
      : undefined;
  // A complete registered instruction Site may be composite, without one
  // anatomy code. Explicit wording and typed anatomy keep their precedence.
  const registeredSite = text && !clause.site?.coding && !clause.site?.spatialRelation
    ? resolveMedicationInstructionConcept(text) : undefined;
  const registeredSiteTranslation = registeredSite?.role === AdviceArgumentRole.Site
    ? localizedValue(registeredSite.i18n, "th") : undefined;
  const pairedScope = explicitPair && perTarget ? pairedSiteDoseScope(count, resolvedSite, "th") : undefined;
  let translated = (pairedScope ? undefined : perTarget) ?? selectedTranslation ?? structuralTranslation ??
    resolvedSite?.siteI18n?.th ?? registeredSiteTranslation ?? (text
      ? translateSiteThai(text, codingCode, clause.site?.spatialRelation, renderedMeaning, wordingLocale)
      : translateSpatialSiteThai(undefined, wordingLocale, clause.site?.spatialRelation)) ?? codingCode;
  if (!translated && clause.site?.spatialRelation) {
    const relation = clause.site.spatialRelation;
    const target = translateSpatialTargetThai(relation, wordingLocale);
    translated = relation.sourceText ?? (relation.relationText && target ? `${relation.relationText} ${target}` : undefined);
  }
  if (!translated) {
    return undefined;
  }
  // ข้างละ distributes the pair written directly before it, so the focus
  // leads the pair here exactly as it does in the per-side wording.
  const focus = BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N.only.th;
  if (pairedScope && focus && resolvedSite?.nominalModifiers?.some(modifier => modifier === "only") &&
      translated.endsWith(focus)) translated = THAI_SITE_FOCUS + translated.slice(0, -focus.length).trim();
  if (placement && !perTarget) {
    const codingTranslation = localizedValue(clause.site?.coding?.i18n, wordingLocale);
    const bareAnatomy = Boolean(codingTranslation && codingBaseTranslation &&
      codingTranslation.trim() === codingBaseTranslation.trim());
    const label = !bareAnatomy && codingTranslation ? codingTranslation : placement;
    if (!translated.includes(label)) translated = label.includes(translated) ? label : translated + " (" + label + ")";
  }
  if (wording) wording.pairedDoseScope = pairedScope;
  // A following site can share anatomy only when its actual localized words
  // express that identity. Selected coding cannot prove opaque provider text.
  if (wording && clause.prn?.enabled) {
    if (perTarget) wording.spatialRelation = undefined;
    else if (!text && structuralTranslation && clause.site?.spatialRelation)
      wording.spatialRelation = clause.site.spatialRelation;
    const registeredTranslation = resolvedSite?.coding?.code
      ? THAI_SITE_CODE_TRANSLATIONS[resolvedSite.coding.code] : undefined;
    const resolvedWording = translated === text || translated === registeredTranslation
      ? resolvedSite : resolveBodySitePhrase(translated);
    wording.coding = resolvedWording?.features.kind === "locative" ? undefined : resolvedWording?.coding;
  }
  // An omitted primary site or one realized wholly as the spatial relation
  // uses the target's multiplicity. Independent primary wording keeps its scope.
  const spatialTarget = count !== undefined && count > 1 && clause.site?.spatialRelation &&
      (!text || !perTarget && renderedMeaning?.spatialRelation)
    ? resolveBodySiteSpatialTargetText(clause.site.spatialRelation) : undefined;
  const countedSite = spatialTarget ? resolveBodySitePhrase(spatialTarget) : resolvedSite;
  const scope = bodySiteTargetScope(count, countedSite,
    clause.dose?.unitIdentity ?? clause.dose?.unit, Boolean(perTarget), clause.dose?.allocation);
  const scoped = scope?.count !== undefined
    ? translated + " (" + (scope.perTarget ? "แต่ละจุด; " : "") + words.applicationSites(scope.count) + ")"
    : scope?.perTarget ? translated + " (แต่ละจุด)" : translated;
  const translatedSite = appendSiteRestrictionsThai(clause, scoped);
  if (clause.route?.code === RouteCode["Nasal route"]) {
    return `เข้า${translatedSite}`;
  }
  const spatialRelation = clause.site?.spatialRelation;
  const spatialRealization = spatialRelation?.relationText
    ? getBodySiteRelationRealization(spatialRelation.relationText, "th")
    : undefined;
  const spatialTargetThai = spatialRelation
    ? translateSpatialTargetThai(spatialRelation, wordingLocale)
    : undefined;
  if (
    spatialRealization &&
    (spatialRealization.omitOuterSitePreposition || spatialTargetThai?.startsWith("บริเวณ"))
  ) {
    return translatedSite;
  }
  const preposition = grammar.sitePreposition ?? "ที่";
  if (translatedSite.startsWith(preposition)) {
    return translatedSite;
  }
  // "เฉพาะบริเวณเข่า", not "บริเวณเฉพาะเข่า".
  if (preposition !== "ที่" && translatedSite.startsWith(THAI_SITE_FOCUS))
    return THAI_SITE_FOCUS + preposition + translatedSite.slice(THAI_SITE_FOCUS.length);
  const separator = /^[\u0E00-\u0E7F]/.test(translatedSite) ? "" : " ";
  return `${preposition}${separator}${translatedSite}`.trim();
}

const THAI_SPATIAL_TARGET_TRANSLATION_OVERRIDES: Record<string, string> = {
  abdomen: "ท้อง",
  abdominal: "ท้อง",
  belly: "ท้อง"
};

function translateSpatialTargetThai(
  relation: BodySiteSpatialRelation, locale: string
): string | undefined {
  // A translation-only target can still identify the site when Thai wording
  // is missing. Keep the fallback local to display so the audit stays explicit.
  const targetText = resolveBodySiteSpatialTargetText(relation, locale) ??
    resolveBodySiteSpatialTargetText(relation, "en");
  const normalizedTarget = normalizeBodySiteKey(targetText ?? "");
  const override = THAI_SPATIAL_TARGET_TRANSLATION_OVERRIDES[normalizedTarget];
  // "Between the cheek and gum" names two registered parts.
  const pair = !override && !relation.targetCoding?.code && relation.relationText.toLowerCase() === "between"
    ? normalizedTarget.split(" and ") : [];
  if (pair.length === 2 && pair.every(part => lookupBodySite(part))) {
    const [left, right] = pair.map(part => translateSiteThai(part, undefined));
    if (left && right) return `${left}กับ${right}`;
  }
  return override ?? translateSiteThai(
    targetText,
    relation.targetCoding?.code
  );
}

function translateSpatialSiteThai(
  site: string | undefined,
  locale: string,
  relation?: BodySiteSpatialRelation,
  targetLabel?: string
): string | undefined {
  const siteSpatialRelation = site ? resolveBodySitePhrase(site)?.spatialRelation : undefined;
  const spatialRelation = relation ?? siteSpatialRelation;
  if (!spatialRelation?.relationText) {
    return undefined;
  }
  if (site && (!relation?.relationText || siteSpatialRelation?.relationText)) {
    const curated = THAI_SITE_TRANSLATIONS[normalizeBodySiteKey(site)];
    if (curated) {
      return curated;
    }
  }
  const realization = getBodySiteRelationRealization(spatialRelation.relationText, "th");
  if (!realization) {
    return undefined;
  }
  const target = targetLabel ?? translateSpatialTargetThai(spatialRelation, locale);
  if (!target) {
    return undefined;
  }
  return realization.strategy === "suffix"
    ? joinLocalizedTokens(locale, [target, realization.surface])
    : joinLocalizedTokens(locale, [realization.surface, target]);
}

function appendBodySiteQualifierThai(
  base: string,
  qualifier: BodySiteQualifierFeatures | undefined
): string {
  if (!qualifier) return base;
  const realization = getBodySiteRelationRealization(qualifier.relation, "th");
  if (!realization) return base;
  const relation = realization.surface;
  if (qualifier.kind === "symptom") {
    return `${base}${relation}${qualifier.i18n?.th ?? qualifier.text}`;
  }
  const target = translateSiteThai(qualifier.targetText, qualifier.targetCoding?.code) ?? qualifier.targetText;
  return `${base}${relation}${target}`;
}

function translateSiteThai(
  site: string | undefined,
  code?: string,
  spatialRelation?: BodySiteSpatialRelation,
  wording?: ThaiRenderedSiteMeaning,
  locale = "th",
  nominalLabel?: string
): string | undefined {
  if (!site) {
    if (code) {
      return THAI_SITE_CODE_TRANSLATIONS[code];
    }
    return undefined;
  }
  const normalized = normalizeBodySiteKey(site);
  if (!normalized) {
    return site;
  }
  const resolvedPhrase = resolveBodySitePhrase(site, undefined, {
    allowTerminalModifierInheritance: true
  });
  const qualifier = resolvedPhrase?.features.qualifier;
  const qualified = (value: string): string => appendBodySiteQualifierThai(value, qualifier);
  const targetText = spatialRelation && resolveBodySiteSpatialTargetText(spatialRelation);
  const visibleSite = normalizeBodySiteKey(resolvedPhrase?.englishObjectText ?? resolvedPhrase?.displayText ?? site);
  const resolvedTarget = targetText ? resolveBodySitePhrase(targetText) : undefined;
  const sameTarget = targetText && visibleSite === normalizeBodySiteKey(
    resolvedTarget?.englishObjectText ?? resolvedTarget?.displayText ?? targetText);
  // A separate relation can locate this very nominal. Keep its selected
  // placement qualification inside the phrase, once, in the target slot.
  const spatial = translateSpatialSiteThai(site, locale, spatialRelation, sameTarget ? nominalLabel : undefined);
  const sourceSpatial = resolvedPhrase?.spatialRelation &&
    translateSpatialSiteThai(site, locale, resolvedPhrase.spatialRelation);
  if (spatial && (!spatialRelation || sourceSpatial === spatial || sameTarget ||
      normalized === normalizeBodySiteKey(spatial))) {
    if (wording) wording.spatialRelation = spatialRelation ?? resolvedPhrase?.spatialRelation;
    return qualified(spatial);
  }
  const composed = (value: string): string => qualified(
    spatial && !value.includes(spatial) ? joinLocalizedTokens(locale, [value, spatial]) : value);
  if (nominalLabel) return composed(nominalLabel);
  const nominal = resolvedPhrase?.nominalModifiers?.length ? resolvedPhrase.resolutionCanonical : normalized;
  const exactTranslation = THAI_SITE_DEFINITION_TRANSLATIONS[nominal] ?? THAI_SITE_TRANSLATIONS[nominal];
  const lateralized = exactTranslation ? undefined : splitBodySiteLaterality(nominal);
  const baseTranslation = lateralized
    ? THAI_SITE_DEFINITION_TRANSLATIONS[lateralized.baseText] ?? THAI_SITE_TRANSLATIONS[lateralized.baseText] : undefined;
  const lateralSuffix = lateralized?.localeSuffixes.th?.[0] ?? "";
  const definitionTranslation = exactTranslation ?? (baseTranslation
    ? baseTranslation + (baseTranslation.endsWith(lateralSuffix) ? "" : lateralSuffix) : undefined);
  if (definitionTranslation && (!code || !bodySiteTextConflictsWithCoding(nominal, { code }))) {
    return composed(applyRegisteredBodySiteNominalModifiersThai(
      definitionTranslation, resolvedPhrase?.nominalModifiers, site
    ));
  }
  if (code) {
    const translatedByCode = THAI_SITE_CODE_TRANSLATIONS[code];
    if (translatedByCode) {
      // A complete registered object form also covers its authored article.
      // Independently supplied coding cannot replace an opaque longer label.
      const codedText = resolvedPhrase?.coding?.code ? undefined : getBodySiteText({ code });
      const codedObject = codedText ? resolveBodySitePhrase(codedText)?.englishObjectText : undefined;
      if (resolvedPhrase?.coding?.code || codedObject &&
          resolvedPhrase?.englishObjectText.toLowerCase() === codedObject.toLowerCase()) {
        return composed(applyRegisteredBodySiteNominalModifiersThai(
          translatedByCode, resolvedPhrase?.nominalModifiers, site
        ));
      }
    }
  }
  // "Affected areas of the face" names a registered place on another one.
  const placeOnSite = /^(affected (?:areas?|sites?)) (?:of|on) (?:the )?(.+)$/u.exec(normalized);
  if (placeOnSite && !code) {
    const place = DEFAULT_BODY_SITE_SNOMED[placeOnSite[1]]?.i18n?.th, whole = DEFAULT_BODY_SITE_SNOMED[placeOnSite[2]] &&
      translateSiteThai(placeOnSite[2], undefined, undefined, undefined, locale);
    if (place && whole && whole !== placeOnSite[2]) return composed(`${place}บน${whole}`);
  }
  const resolvedDefinitionTranslation = resolvedPhrase?.siteI18n?.th ?? resolvedPhrase?.definition?.i18n?.th;
  if (resolvedDefinitionTranslation) {
    return composed(applyRegisteredBodySiteNominalModifiersThai(
      resolvedDefinitionTranslation, resolvedPhrase?.nominalModifiers, site
    ));
  }
  if (definitionTranslation) {
    return composed(applyRegisteredBodySiteNominalModifiersThai(
      definitionTranslation, resolvedPhrase?.nominalModifiers, site
    ));
  }
  return composed(site);
}

function formatIsoCalendarDateThai(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(.+))?$/u);
  if (!match) return value;
  const buddhistYear = Number(match[1]) + 543;
  const date = `${Number(match[3])}/${Number(match[2])}/${buddhistYear}`;
  return match[4] ? `${date} เวลา ${match[4]}` : date;
}

function describeCalendarBoundsThai(
  boundsStart: string | undefined, boundsEnd: string | undefined
): string | undefined {
  const start = formatIsoCalendarDateThai(boundsStart);
  const end = formatIsoCalendarDateThai(boundsEnd);
  if (start && end) return `ตั้งแต่วันที่ ${start} ถึงวันที่ ${end}`;
  if (start) return `ตั้งแต่วันที่ ${start}`;
  if (end) return `ถึงวันที่ ${end}`;
  return undefined;
}

function describeCalendarEventsThai(
  events: NonNullable<CanonicalScheduleExpr["calendarEvents"]>
): string | undefined {
  const cycle = calendarCycleSummary(events);
  if (cycle) return "วันที่ " + cycle.range + " ของแต่ละรอบ รอบละ " + cycle.period + " วัน เริ่ม " +
    cycle.anchor + " รวม " + cycle.count + " รอบ";
  const parts: string[] = [];
  for (const event of events) {
    const date = formatIsoCalendarDateThai(event.isoDate);
    const formatted = event.fhirDateTime
      ? `${date} เวลา ${event.fhirDateTime.slice(11)}` : date;
    if (formatted) parts.push(formatted);
  }
  if (!parts.length) return undefined;
  if (parts.length === 1) return `วันที่ ${parts[0]}`;
  if (parts.length === 2) return `วันที่ ${parts[0]} และ ${parts[1]}`;
  return `วันที่ ${parts.slice(0, -1).join(", ")} และ ${parts[parts.length - 1]}`;
}

/** Describe typed calendar month days in Thai.
 * @param schedule Calendar-day membership from grammar or a structured import.
 * @param days Selected month days from the same schedule.
 * @returns A Thai monthly day phrase when a selection is present.
 */
function describeDayOfMonthThai(
  schedule: CanonicalScheduleExpr, days: NonNullable<CanonicalScheduleExpr["dayOfMonth"]>
): string {
  const sorted = [...days].sort((a, b) => a - b);
  const contiguous = sorted.every((day, index) => !index || day === sorted[index - 1] + 1);
  const period = dayOfMonthUsesSingleMonth(schedule) ? " ของทุกเดือน" : "";
  return contiguous && sorted.length > 1
    ? `วันที่ ${sorted[0]}–${sorted[sorted.length - 1]}${period}`
    : `วันที่ ${sorted.join(" และ ")}${period}`;
}

function describeDayOfWeekThai(
  schedule: CanonicalScheduleExpr, dayOfWeek: NonNullable<CanonicalScheduleExpr["dayOfWeek"]>
): string | undefined {
  const days: string[] = [];
  for (const day of dayOfWeek) {
    const text = DAY_NAMES_THAI[day];
    if (text) {
      days.push(text);
    }
  }
  if (days.length && schedule.weekdayOrdinal !== undefined) {
    const monthly = dayOfMonthUsesSingleMonth(schedule);
    return schedule.weekdayOrdinal === -1 ? `ใน${joinWithAndThai(days)}สุดท้าย${monthly ? "ของทุกเดือน" : ""}` :
      `ใน${joinWithAndThai(days)}ครั้งที่ ${schedule.weekdayOrdinal}${monthly ? " ของแต่ละเดือน" : ""}`;
  }
  if (days.length && sharesWeeklyPositions(schedule)) return "ในวันที่ให้ยาได้ (" + joinWithAndThai(days) + ")";
  if (days.length && defaultWeeklyDayChoice(schedule)) return "ใน" + joinLocalizedList(days, "หรือ");
  return days.length ? `ใน${joinWithAndThai(days)}` : undefined;
}

function describeOccurrenceCapThai(schedule: CanonicalScheduleExpr | undefined): string | undefined {
  const cap = schedule?.occurrenceCap;
  if (!cap) return undefined;
  const unit = cap.periodUnit === FhirPeriodUnit.Day ? "วัน"
    : cap.periodUnit === FhirPeriodUnit.Week ? "สัปดาห์"
      : cap.periodUnit === FhirPeriodUnit.Hour ? "ชั่วโมง"
        : cap.periodUnit === FhirPeriodUnit.Month ? "เดือน"
          : cap.periodUnit === FhirPeriodUnit.Year ? "ปี"
            : cap.periodUnit === FhirPeriodUnit.Minute ? "นาที" : cap.periodUnit;
  const period = cap.period === 1 ? unit : `${stripTrailingZero(cap.period)} ${unit}`;
  return `ไม่เกิน ${stripTrailingZero(cap.max)} ครั้งต่อ${period}`;
}

function describeDurationThai(schedule: CanonicalScheduleExpr | undefined, words: CourseLanguage): string | undefined {
  return describeDuration(schedule, words, THAI_DURATION_WORDING);
}

const THAI_DURATION_WORDING: DurationWording = {
  locale: "th", coursePrefix: "เป็นเวลา", administrationPrefix: "โดยให้ยานาน",
  administrationShortPrefix: "นาน ", range: " ถึง ", upper: "ไม่เกิน ", lower: "อย่างน้อย ",
  administrationUnit: (unit, value, maximum, short, words) => short
    ? " " + (unit === FhirPeriodUnit.Minute ? "นาที" : unit === FhirPeriodUnit.Hour ? "ชั่วโมง"
      : unit === FhirPeriodUnit.Second ? "วินาที" : unit === FhirPeriodUnit.Day ? "วัน" : unit)
    : words.timeUnit(unit, value ?? maximum) ?? unit
};

function describeAdministrationDurationThai(
  schedule: CanonicalScheduleExpr | undefined,
  prefix = "โดยให้ยานาน",
  short = false,
  words: CourseLanguage = THAI_COURSE,
  locale = "th"
): string | undefined {
  return describeAdministrationDuration(schedule, short, words, THAI_DURATION_WORDING, prefix, locale);
}

function findPrnReasonDefinitionByPossiblyPostcoordinatedCoding(
  system: string,
  code: string
) {
  const direct = findPrnReasonDefinitionByCoding(system, code);
  if (direct) {
    return direct;
  }
  const normalizedSystem = system.trim().toLowerCase();
  if (!normalizedSystem.includes("snomed.info/sct")) {
    return undefined;
  }
  return findPrnReasonDefinitionByCoding(system, code.split(":")[0] ?? code);
}

function translatePrnReasonThai(reason: CanonicalPrnReasonExpr, locale: string, sharedSite?: ThaiRenderedSiteMeaning): string | undefined {
  // A Thai source reason is already a surface proposition (e.g. "มีไข้",
  // "ปวด", "มีอาการปวด"). Preserve it instead of replacing it with a
  // nominal terminology label such as "ไข้". Coded terminology is used when
  // we actually need to translate a non-Thai/no-source reason into Thai.
  const sourceText = reason.text?.trim() ?? reason.coding?.display?.trim();
  const sourceIsThai = Boolean(sourceText && /[\u0E00-\u0E7F]/u.test(sourceText));
  const reasonTranslation = selectedPrnReasonTranslation(reason, locale);
  const fallbackTranslation = sourceIsThai || !reasonTranslation
    ? localizedValue(getPrnReasonTextFallbackI18n(reason, locale), locale) : undefined;
  const translated = reasonTranslation ?? fallbackTranslation;
  const coding = reason.coding;
  const system = codingSystemWithSnomedDefault(coding);
  // Imported stock labels can share reason.i18n with authored whole wording.
  // Retain source-language propositions unless the selected whole label is
  // independent of both that stock wording and the Coding fallback tier.
  const selectedDefinition = sourceIsThai && reasonTranslation &&
    coding?.code && system !== undefined
    ? findPrnReasonDefinitionByPossiblyPostcoordinatedCoding(system, coding.code) : undefined;
  const independentTranslation = sourceIsThai && reasonTranslation &&
    reasonTranslation !== selectedDefinition?.i18n?.th?.trim() &&
    reasonTranslation !== selectedDefinition?.conditionI18n?.th?.trim()
    ? reasonTranslation : undefined;
  const findingSite = system === SNOMED_SYSTEM
    ? parseSnomedFindingSitePostcoordinationCode(coding?.code) : undefined;
  const predicate = !sourceIsThai && !translated ? composedReasonWording(reason, locale) : undefined;
  let text = predicate ?? (sourceIsThai ? independentTranslation ?? sourceText : translated ?? sourceText);
  // A composed predicate is complete wording, but a separate location still follows it.
  const wording = predicate ? undefined : resolveLocatedPrnWording(reason, text);
  let composedWording = false;
  if (wording?.symptom && !sourceIsThai && !translated) {
    const head = wording.symptom.conditionI18n?.th ?? wording.symptom.i18n?.th;
    const site = wording.spatialRelation
      ? translateSpatialSiteThai(undefined, locale, wording.spatialRelation)
      : translateSiteThai(wording.site.displayText, wording.site.coding?.code);
    if (head && site) {
      text = head + (wording.spatialRelation ? "" : "ที่") + site;
      composedWording = true;
    }
  }
  if (wording?.coversSpatialRelation) return text;
  const authoredQualifier = sourceText && !resolveSymptomDefinition(sourceText) &&
    !wording?.symptom;
  if (coding?.code && system !== undefined && !composedWording && !predicate) {
    const definition = selectedDefinition ?? findPrnReasonDefinitionByPossiblyPostcoordinatedCoding(system, coding.code);
    if (sourceIsThai) {
      const normalizeSurface = (value: string | undefined) =>
        value?.trim().toLowerCase().replace(/\s+/g, " ");
      const normalizedSource = normalizeSurface(sourceText);
      const terminologySurfaces = [
        definition?.i18n?.th,
        definition?.conditionI18n?.th,
        ...(definition?.aliases ?? [])
      ].map(normalizeSurface).filter((value): value is string => Boolean(value));
      const sourceIsRegisteredSurface = Boolean(
        normalizedSource && terminologySurfaces.indexOf(normalizedSource) !== -1
      );
      if (sourceIsRegisteredSurface && !independentTranslation) {
        text = definition?.conditionI18n?.th ?? text;
      }
    } else if (!(authoredQualifier && !translated) && (!translated ||
        translated === definition?.i18n?.th?.trim() ||
        translated === definition?.conditionI18n?.th?.trim())) {
      // Parser-produced translations may live on the reason or its coding.
      // Only a registered noun/condition label takes the condition form
      // ("ไข้" -> "มีไข้", "ไมเกรน" -> "มีอาการไมเกรน"); different authored
      // wording remains intact in ordinary, coordinated and onset contexts.
      text = definition?.conditionI18n?.th ?? definition?.i18n?.th ?? text;
    } else if (translated && definition?.coding && sourceText) {
      const oldLabel = resolveSymptomDefinition(translated);
      // An exact registered label can survive a wire edit of the indication.
      // Retire it in the preview only when the current source and code agree;
      // unknown or more specific authored wording remains intact.
      if (oldLabel?.coding && oldLabel.coding.code !== definition.coding.code) {
        const currentSource = resolveSymptomDefinition(sourceText);
        if (currentSource?.coding?.code === definition.coding.code &&
            currentSource?.coding?.system === definition.coding.system)
          text = definition.conditionI18n?.th ?? definition.i18n?.th ?? text;
      }
    }
  }
  if (!text) return text;
  if (reason.spatialRelation && sharedSite?.spatialRelation &&
      sameBodySiteSpatialRelation(reason.spatialRelation, sharedSite.spatialRelation, resolveBodySiteSpatialTargetText)) return text;
  const spatial = translateSpatialSiteThai(undefined, locale, reason.spatialRelation);
  if (spatial) {
    if (text.includes(spatial)) return text;
    const base = spatial.replace(/(?:ซ้าย|ขวา)$/u, "");
    if (base !== spatial && text.endsWith(base)) return text.slice(0, -base.length) + spatial;
    return joinLocalizedTokens(locale, [text, spatial]);
  }
  if (findingSite) {
    const siteCoding = { system: SNOMED_SYSTEM, code: findingSite.siteCode };
    const siteText = getBodySiteText(siteCoding);
    const target = translateSiteThai(siteText, findingSite.siteCode);
    // Exact localized wording is coverage, not identity inferred from a payload.
    const includesTarget = (value: string): boolean => bodySiteWordingIncludesTarget(value, siteCoding) ||
      Boolean(target && value.includes(target));
    const continuedAtFindingSite = sharedSite?.coding?.code === findingSite.siteCode &&
      (sharedSite.coding.system ?? SNOMED_SYSTEM) === SNOMED_SYSTEM;
    if (target && !includesTarget(text) && !continuedAtFindingSite)
      return joinLocalizedTokens(locale, [text, text.endsWith("ที่") ? "บริเวณ" : "ที่", target]);
  }
  return text;
}

function joinPrnReasonsThai(reasons: readonly CanonicalPrnReasonExpr[], locale: string, ordinaryLead?: string, sharedSite?: ThaiRenderedSiteMeaning): string | undefined {
  const phrases = reasons
    .map((reason) => {
      const text = translatePrnReasonThai(reason, locale, sharedSite)?.trim();
      // A code-only onset reason still contributes a PRN alternative.
      // Keep its missing label visible without inventing a symptom.
      if (!text && ordinaryLead !== undefined && reason.triggerPhase === "onset")
        return `${ordinaryLead}จำเป็น (โปรดทบทวนเหตุผลเมื่อเริ่มอาการ)`;
      return text && ordinaryLead !== undefined
        ? thaiText`${reason.triggerPhase === "onset" ? "เมื่อเริ่ม" : ordinaryLead}${text}` : text;
    })
    .filter((reason): reason is string => Boolean(reason));
  return phrases.length ? phrases.reduce((left, right) => joinLocalizedTokens(locale, [left, "หรือ", right])) : undefined;
}

function formatAsNeededThai(
  clause: CanonicalSigClause,
  locale: string,
  embeddedAfterVerb = false,
  sharedSite?: ThaiRenderedSiteMeaning
): string | undefined {
  if (!clause.prn?.enabled) {
    return undefined;
  }
  const lead = embeddedAfterVerb ? "เมื่อ" : "ใช้เมื่อ";
  const hasOnset = clause.prn.reasons?.length
    ? clause.prn.reasons.some(reason => reason.triggerPhase === "onset")
    : clause.prn.reason?.triggerPhase === "onset";
  if (hasOnset) return joinPrnReasonsThai(
    clause.prn.reasons?.length ? clause.prn.reasons : [clause.prn.reason!], locale, lead, sharedSite);
  const joined = clause.prn.reasons?.length
    ? joinPrnReasonsThai(clause.prn.reasons, locale, undefined, sharedSite)
    : undefined;
  const reason = joined ?? translatePrnReasonThai(clause.prn.reason ?? {}, locale, sharedSite);
  // Thai condition morphology has two realization contexts. With preceding
  // administration material, make the PRN clause explicit ("... ใช้เมื่อปวด").
  // If the administration verb itself is immediately followed by the condition,
  // omit the redundant ใช้ ("ทาเมื่อคัน", "ใช้เมื่อปวด").
  return reason ? thaiText`${lead}${reason}` : `${lead}จำเป็น`;
}

/** Whole-minute clocks keep their compact form; supplied nonzero seconds
 * retain their precision in both Thai previews. */
function formatAdministrationClockThai(time: string): string | undefined {
  const parts = time.split(":");
  const hours = Number(parts[0]), minutes = Number(parts[1]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return undefined;
  const clock = `${hours < 10 ? "0" : ""}${hours}:${minutes < 10 ? "0" : ""}${minutes}`;
  const seconds = parts[2];
  return seconds && Number(seconds) !== 0 ? `${clock}:${seconds}` : clock;
}

function formatShortThai(clause: CanonicalSigClause, words: CourseLanguage = THAI_COURSE,
  resolvedMethod?: MedicationInstructionActionDefinition, requestedLocale = "th",
  administrationTimingNote?: string): string {
  const schedule = scheduleOf(clause);
  const parts: string[] = [];
  const dose = formatDoseThaiShort(clause.dose);
  if (dose) {
    parts.push(dose);
  }
  const routeDisplay = matchRouteDisplay(clause.route?.text, clause.route?.code, false, clause.route?.codingDisplay,
    clause.route?.code && ROUTE_SHORT[clause.route.code]);
  if (routeDisplay?.kind) {
    if (routeDisplay.kind === "qualified" && clause.route?.codingDisplay !== undefined && clause.route.code)
      parts.push(ROUTE_SHORT[clause.route.code] ?? ROUTE_TEXT[clause.route.code]);
    parts.push(routeDisplay.text);
  } else if (clause.route?.code) {
    const short = ROUTE_SHORT[clause.route.code];
    if (short) {
      parts.push(short);
    } else {
      const text = clause.route.text || ROUTE_TEXT[clause.route.code];
      if (text) parts.push(text);
    }
  } else if (clause.route?.text) {
    // A recognized text-only route uses the same compact label as a coded route.
    const inferred = routeDisplay?.code;
    parts.push(inferred && ROUTE_SHORT[inferred] || clause.route!.text!);
  }
  const site = clause.site
    ? formatSiteThai(clause, resolveRouteGrammarThai(clause, routeDisplay?.code), words, perTargetSiteThai(clause), requestedLocale)
    : undefined;
  if (site) parts.push(site);
  const timing = describeFrequencyThai(schedule, words);
  const previewCode = schedule.timingCode && timingPreviewCadenceCode(schedule.timingCode, schedule);
  const codeText = independentTimingText(schedule.timingCode, schedule);
  const timingText = schedule.timingTextIsLiteral ? schedule.timingText
    : schedule.timingText === undefined ? codeText : independentTimingText(schedule.timingText, schedule);
  if (timing) {
    if (frequencyBesideThaiLabel(schedule, timing, timingText)) parts.push(timing);
  } else if (previewCode && !codeText && timingCodeMatchesRecurrence(schedule)) {
    parts.push(previewCode);
  } else if (schedule.period && schedule.periodUnit &&
      !(schedule.periodUnit === FhirPeriodUnit.Month && schedule.period === 1 &&
        (schedule.periodMax === undefined || schedule.periodMax === 1) && schedule.frequency === undefined &&
        (schedule.dayOfMonth?.length ?? 0) > 1)) {
    const base = stripTrailingZero(schedule.period);
    const qualifier =
      schedule.periodMax && schedule.periodMax !== schedule.period
        ? `${base}-${stripTrailingZero(schedule.periodMax)}`
        : base;
    parts.push(`Q${qualifier}${schedule.periodUnit.toUpperCase()}`);
  }
  const events = collectWhenPhrasesThai(schedule);
  // "PM" beside its own "ตอนเย็น" says the same thing twice.
  const ownsDayPart = (code: string | undefined) => events.length === 1 && schedule.when?.length === 1 &&
    (TIMING_ABBREVIATIONS[code?.trim().toLowerCase() ?? ""]?.when?.[0] ??
      EVENT_TIMING_TOKENS[code?.trim().toLowerCase() ?? ""]) === schedule.when[0];
  if (!timing && previewCode && ownsDayPart(previewCode) && parts[parts.length - 1] === previewCode) parts.pop();
  if (timingText && !ownsDayPart(timingText)) parts.push(timingText);
  if (events.length) {
    parts.push(events.join(" "));
  }
  if (schedule.activityTiming?.length) parts.push(...formatActivityTimingThai(activityTimingForDisplay(clause, requestedLocale), requestedLocale));
  const eventWindow = describeEventWindowThai(schedule, words);
  if (eventWindow) parts.push(eventWindow);
  if (schedule.timeOfDay?.length) {
    const times: string[] = [];
    for (const time of schedule.timeOfDay) {
      times.push(formatAdministrationClockThai(time) ?? time.slice(0, 5));
    }
    parts.push(times.join(","));
  }
  if (schedule.dayOfMonth?.length) {
    parts.push(describeDayOfMonthThai(schedule, schedule.dayOfMonth));
  }
  if (schedule.dayOfWeek?.length && !calendarExclusionOwnsWeekdayDisplay(clause)) {
    const days: string[] = [];
    for (const day of schedule.dayOfWeek) {
      days.push(DAY_NAMES_THAI[day]?.replace(/^วัน/, "") ?? day);
    }
    const ordinal = schedule.weekdayOrdinal;
    parts.push(days.join(",") + (ordinal === undefined ? "" : ordinal === -1 ? "สุดท้าย" : `ครั้งที่${ordinal}`));
  }
  if (schedule.calendarEvents?.length) {
    parts.push(`@${schedule.calendarEvents.map((event) => event.fhirDateTime ?? event.isoDate).join(",")}`);
  }
  if (schedule.boundsStart) {
    parts.push(`ตั้งแต่${schedule.boundsStart}`);
  }
  if (schedule.boundsEnd) {
    parts.push(joinLocalizedTokens("th", ["ถึง", schedule.boundsEnd]));
  }
  if (schedule.countMax !== undefined) {
    parts.push(schedule.count === undefined ? `x<=${stripTrailingZero(schedule.countMax)}`
      : `x${stripTrailingZero(schedule.count)}-${stripTrailingZero(schedule.countMax)}`);
  } else if (schedule.count !== undefined) {
    parts.push(`x${stripTrailingZero(schedule.count)}`);
  }
  const administrationDuration = describeAdministrationDurationThai(schedule, undefined, true, words, requestedLocale);
  if (administrationDuration) parts.push(administrationDuration);
  const durationShort = formatDurationShortThai(schedule);
  if (durationShort) {
    parts.push(durationShort);
  }
  const occurrenceCap = describeOccurrenceCapThai(schedule);
  if (occurrenceCap) parts.push(occurrenceCap);
  const clockWindow = describeClockWindow(schedule, THAI_CLAUSE_TIMING);
  if (clockWindow) parts.push(clockWindow);
  if (administrationTimingNote) parts.push("(" + administrationTimingNote + ")");
  const asNeeded = formatAsNeededThai(clause, requestedLocale, false);
  if (asNeeded) {
    parts.push(asNeeded);
  }
  if (clause.method && (!parts.length || showMethodInDosePreview(clause.method, requestedLocale)))
    parts.unshift(resolveThaiMethodVerb(clause, resolveRouteGrammarThai(clause, routeDisplay?.code), resolvedMethod, requestedLocale));
  return parts.filter(Boolean).join(" ") + (administrationTimingNote ? "." : "");
}

function makeThaiRoundTripSurface(text: string): string {
  return text
    .replace(/ครั้งละ\s*/gu, " ")
    .replace(/ตอนเช้า/gu, "เช้า")
    .replace(/ตอนเที่ยง/gu, "เที่ยง")
    .replace(/ตอนกลางวัน/gu, "กลางวัน")
    .replace(/ตอนบ่าย/gu, "บ่าย")
    .replace(/ตอนเย็น/gu, "เย็น")
    .replace(/ตอนกลางคืน/gu, "กลางคืน")
    .replace(/([0-9]+(?:\.[0-9]+)?)\s+ถึง\s+([0-9]+(?:\.[0-9]+)?)/gu, "$1-$2")
        .replace(/\s+/gu, " ")
    .trim();
}

function applyThaiAdministrationModality(verb: string, clause: CanonicalSigClause): string {
  const modality = instructionGraphPrimaryAdministrationModality(clause);
  const prefix = modality ? TH_POSITIVE_MODALITY_PREFIX[modality] : undefined;
  return prefix ? `${prefix}${verb}` : verb;
}

function thaiIntegratedAdministrationQualifier(
  instruction: NonNullable<CanonicalSigClause["additionalInstructions"]>[number], locale: string
): string | undefined {
  const coding = instruction.coding;
  if (!coding?.code) return undefined;
  const system = codingSystemWithSnomedDefault(coding);
  const definition = system !== undefined
    ? findAdditionalInstructionDefinitionByCoding(system, coding.code) : undefined;
  const translation = localizedValue(instruction.i18n, locale);
  if (definition && (!isStockAdditionalInstructionWording(instruction.text, definition) ||
      translation && translation !== definition.i18n?.th)) return undefined;
  const declaredSuffix = definition?.verbSuffixI18n?.th?.trim();
  if (declaredSuffix) return declaredSuffix;
  const concept = system !== undefined ? getMedicationInstructionConcept(coding.code, coding.system) : undefined;
  const typedStyle = concept && (
    concept.role === AdviceArgumentRole.Manner || concept.role === AdviceArgumentRole.Amount
  ) && instruction.frames?.some((frame) => frame.predicate.semanticClass === "administration");
  return typedStyle ? concept?.i18n?.th?.trim() || undefined : undefined;
}


function describeLongClocksThai(schedule: CanonicalScheduleExpr, asNeeded?: boolean): string | undefined {
  const times = schedule.timeOfDay;
  if (!times?.length) return undefined;
  const timeStrings: string[] = [];
  for (const time of times) {
    const clock = formatAdministrationClockThai(time);
    if (clock) timeStrings.push(clock);
  }
  if (!timeStrings.length) return undefined;
  return "เวลา " + (timeStrings.length > 1 && alternativeClockTimes(schedule, asNeeded)
    ? joinLocalizedList(timeStrings, "หรือ") : timeStrings.join(", "));
}

function describeBoundedDoseCountThai(count: number | undefined, maximum: number): string {
  return count === undefined
    ? `ไม่เกิน ${stripTrailingZero(maximum)} ครั้ง`
    : count === maximum
      ? count === 1 ? "ครั้งเดียว" : `จำนวน ${stripTrailingZero(count)} ครั้ง`
      : `จำนวน ${stripTrailingZero(count)}-${stripTrailingZero(maximum)} ครั้ง`;
}

function formatLongThai(
  clause: CanonicalSigClause,
  options?: TimingSummaryOptions,
  words: CourseLanguage = THAI_COURSE,
  resolvedMethod?: MedicationInstructionActionDefinition,
  authoredPrimary?: string,
  deferredDirections?: { text?: string; current?: string; advice?: { additional?: string } },
  requestedLocale = "th",
  administrationTimingNote?: string
): string {
  const adviceLocale = clause.additionalInstructions?.length || clause.patientInstructionI18n ||
      clause.instructionGraph?.opaqueSpans?.length
    ? options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? requestedLocale : "th";
  const conditionLocale = options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? requestedLocale;
  const schedule = scheduleOf(clause);
  if (
    !authoredPrimary && !administrationTimingNote && !schedule.clockWindow && options?.realizationMode === "roundtrip" &&
    clause.instructionGraph?.sourceLocale?.toLowerCase().startsWith("th") &&
    clause.instructionGraph.sourceText.trim() && !instructionGraphSourceConflictsWithDose(clause, options) &&
    opaqueSpansKeepSourceWording(clause.instructionGraph, adviceLocale) &&
    (!clause.clinicalAdjuncts?.condition || clause.sourceProjectionVerified !== false)
  ) {
    return clause.instructionGraph.sourceText.trim();
  }
  const guard = unstatedAdministrationGuard(clause);
  const hasCanonicalAdministration = Boolean(administrationTimingNote) || canonicalClauseHasAdministrationSemantics(clause);
  const routeDisplay = matchRouteDisplay(statedRouteText(clause), clause.route?.code, false, unstatedRouteDisplay(clause));
  const grammar = resolveRouteGrammarThai(clause, routeDisplay?.code);
  const retainedRoute = routeDisplay?.kind ? routeDisplay : undefined;
  const methodDefinition = resolvedMethod ?? resolveMedicationInstructionAction(clause.method?.text ?? "");
  const methodLocaleConfig = medicationInstructionActionLocaleRealizerConfig(
    methodDefinition?.realizerConfig,
    "th"
  );
  const baseVerb = resolveThaiMethodVerb(clause, grammar, resolvedMethod, conditionLocale);
  let integratedQualifiers: Map<NonNullable<CanonicalSigClause["additionalInstructions"]>[number], string> | undefined;
  const { inline: temporalQualifiers, independent: independentTemporalInstructions, materials } = options?.realizationMode === "roundtrip"
    ? {} as Partial<ReturnType<typeof administrationAdvice>> : administrationAdvice(clause, hasCanonicalAdministration, adviceLocale);
  if (options?.realizationMode !== "roundtrip") {
    for (const instruction of clause.additionalInstructions ?? []) {
      if (materials?.has(instruction) || temporalQualifiers?.has(instruction) || independentTemporalInstructions?.has(instruction)) continue;
      const qualifier = thaiIntegratedAdministrationQualifier(instruction, adviceLocale);
      if (qualifier) (integratedQualifiers ??= new Map()).set(instruction, qualifier);
    }
  }
  const modalVerb = applyThaiAdministrationModality(baseVerb, clause);
  const qualifierSuffix = integratedQualifiers ? Array.from(integratedQualifiers.values()).join("") : "";
  const verb = `${modalVerb}${qualifierSuffix}`;
  const perTargetSite = perTargetSiteThai(clause);
  const distributedPerTarget = options?.realizationMode !== "roundtrip" && Boolean(perTargetSite);
  const preparationSuppliesDose = instructionGraphPreparationOwnsDose(clause, options);
  const amount = preparationSuppliesDose ? undefined : distributedPerTarget || methodLocaleConfig?.directDose
    ? formatDoseThaiQuantity(clause.dose, true)
    : formatDoseThaiLong(clause.dose);
  const totalDosePart = amount && needsTotalQualifier(clause) ? "รวม" + amount : undefined;
  const explicitDosePart = totalDosePart ?? amount;
  const explicitPair = Boolean(explicitDosePart) && distributedPerTarget && usesExplicitPairedSiteWording(options);
  const siteWording: ThaiRenderedSiteMeaning | undefined =
    explicitPair || clause.prn?.enabled && options?.realizationMode !== "roundtrip" ? {} : undefined;
  const sitePart = formatSiteThai(clause, grammar, words, perTargetSite, conditionLocale, siteWording, explicitPair);
  const usesGenericMedicationObject = shouldUseGenericMedicationObjectThai(
    clause,
    baseVerb,
    explicitDosePart
  );
  const dosePart = usesGenericMedicationObject ? explicitDosePart ?? "ยา" : explicitDosePart;
  const pairedDoseScope = siteWording?.pairedDoseScope;
  const configuredRoutePhrase = clause.route?.code
    ? methodLocaleConfig?.routePhrases?.[clause.route.code]
    : undefined;
  const routePart = shouldSuppressRoutePhraseThai(
    clause,
    baseVerb,
    Boolean(sitePart),
    explicitDosePart,
    retainedRoute
  )
    ? undefined
    : buildRoutePhraseThai(clause, grammar, Boolean(sitePart), retainedRoute, configuredRoutePhrase) ??
      // "ให้" and "ใช้" do not say that the medicine is swallowed.
      (ROUTE_NEUTRAL_THAI_VERBS.has(baseVerb) && isOralRouteThai(clause) ? THAI_ORAL_ROUTE_PHRASE : undefined);
  const standaloneOccurrenceCount = describeStandaloneOccurrenceCountThai(schedule);
  const alternateEventCadence = options?.realizationMode !== "roundtrip"
    ? describeAlternateEventCadenceThai(schedule)
    : undefined;
  const cadence =
    alternateEventCadence ??
    describeFrequencyThai(schedule, words) ??
    standaloneOccurrenceCount ??
    describeFrequencyCountThai(inferDailyOccurrenceCount(schedule, options));
  const eventParts = alternateEventCadence ? [] : collectLocalizedWhenPhrases(
    timingEventPreviewSchedule(schedule), TH_TIMING_GRAMMAR, options, temporalQualifiers);
  const timingText = schedule.timingTextIsLiteral ? schedule.timingText
    : independentTimingText(schedule.timingText ?? schedule.timingCode, schedule);
  const frequencyPart = frequencyBesideThaiLabel(schedule, cadence, timingText);
  const eventWindowPart = describeEventWindowThai(schedule, words);
  const clockPart = describeLongClocksThai(schedule, clause.prn?.enabled);
  appendLocalizedClockAndQualifiers(eventParts, temporalQualifiers, timingText, clockPart, schedule, independentTemporalInstructions);
  const timing = combineFrequencyAndEventsThai(schedule, frequencyPart, eventParts, options);
  const weekdays = calendarExclusionOwnsWeekdayDisplay(clause) ? undefined : schedule.dayOfWeek;
  const dayPart = weekdays?.length ? describeDayOfWeekThai(schedule, weekdays) : undefined;
  const monthDays = schedule.dayOfMonth;
  const monthDayPart = monthDays?.length ? describeDayOfMonthThai(schedule, monthDays) : undefined;
  const calendarEvents = schedule.calendarEvents;
  const calendarEventPart = calendarEvents?.length ? describeCalendarEventsThai(calendarEvents) : undefined;
  const boundsStart = schedule.boundsStart, boundsEnd = schedule.boundsEnd;
  const calendarBoundsPart = boundsStart || boundsEnd ? describeCalendarBoundsThai(boundsStart, boundsEnd) : undefined;
  const countMax = schedule.countMax;
  const countPart = countMax !== undefined && !standaloneOccurrenceCount
    ? describeBoundedDoseCountThai(schedule.count, countMax)
    : schedule.count !== undefined && !standaloneOccurrenceCount
      ? schedule.count === 1
        ? "ครั้งเดียว"
        : `จำนวน ${stripTrailingZero(schedule.count)} ครั้ง`
      : undefined;
  const administrationDurationPart = describeAdministrationDurationThai(
    schedule,
    methodLocaleConfig?.administrationDurationPrefix,
    false,
    words,
    conditionLocale
  );
  const durationPart = describeDurationThai(schedule, words);
  const occurrenceCapPart = describeOccurrenceCapThai(schedule);

  const timingParts = {
    frequency: timing.frequency,
    event: materials && timing.event?.startsWith("พร้อม") && [...materials.values()].every(text => text.startsWith("พร้อม"))
      ? [timing.event, ...Array.from(materials.values(), text => text.slice("พร้อม".length))].join("และ")
      : materials ? [timing.event, ...materials.values()].filter(Boolean).join(" ") : timing.event,
    material: materials && [...materials.values()].join(" "),
    eventWindow: eventWindowPart,
    clockWindow: describeClockWindow(schedule, THAI_CLAUSE_TIMING),
    activities: schedule.activityTiming?.length ? formatActivityTimingThai(activityTimingForDisplay(clause, conditionLocale), conditionLocale) : [],
    calendarEvents: calendarEventPart,
    dayOfWeek: dayPart, dayOfMonth: monthDayPart, calendarBounds: calendarBoundsPart,
    count: countPart, administrationDuration: administrationDurationPart,
    duration: durationPart, occurrenceCap: occurrenceCapPart,
    administrationNote: administrationTimingNote
  };

  const segments: string[] = [];
  const routePrefersEarlySite = Boolean(
    clause.route?.code && THAI_EARLY_SITE_ROUTES.has(clause.route.code) &&
    (
      baseVerb === "หยอด" ||
      clause.route.code === RouteCode["Intravitreal route (qualifier value)"]
    )
  );
  const siteFirst = Boolean(sitePart) && options?.sitePlacement !== "trailing" && (
    // ข้างละ distributes the amount written directly after it.
    routePrefersEarlySite || distributedPerTarget && Boolean(explicitDosePart) || (
      THAI_SITE_FIRST_VERBS.has(baseVerb) &&
      (explicitDosePart === undefined || distributedPerTarget) &&
      routePart === undefined
    )
  );
  const placedSitePart = siteFirst && (routePrefersEarlySite ||
      distributedPerTarget && clause.route?.code && THAI_EARLY_SITE_ROUTES.has(clause.route.code))
    ? sitePart?.replace(/^ที่/u, "")
    : sitePart;
  // Keep the registered each-site phrase immediately before its quantity.
  // A count written as ครั้ง is a nasal dose in this construction.
  const pairedSiteAndDose = placedSitePart && dosePart && (pairedDoseScope ||
      distributedPerTarget && explicitDosePart && placedSitePart.endsWith(THAI_PER_SIDE))
    ? [placedSitePart, pairedDoseScope, dosePart].filter(Boolean).join(" ") : undefined;
  if (siteFirst && placedSitePart) {
    segments.push(pairedSiteAndDose ?? placedSitePart);
  }
  if (dosePart && !pairedSiteAndDose) {
    segments.push(dosePart);
  }
  if (routePart) {
    segments.push(routePart);
  }
  appendLongAdministrationTiming(segments, timingParts);
  const richPrimaryGraphAction = options?.realizationMode === "roundtrip"
    ? instructionGraphRoundTripPrimaryAction(clause) ?? instructionGraphRichPrimaryAction(clause)
    : instructionGraphRichPrimaryAction(clause);
  const richPrimaryCoverage = richPrimaryGraphAction && clause.schedule?.when?.length === 1
    ? { singleScheduledEvent: false } : undefined;
  const amountOwner = richPrimaryGraphAction && clause.instructionGraph
    ? primaryDoseAmountOwner(clause.instructionGraph, clause, options) ?? null : undefined;
  const richPrimaryPreparations: string[] | undefined = richPrimaryGraphAction && options?.realizationMode !== "roundtrip" ? [] : undefined;
  const stopPhrases: string[] | undefined = richPrimaryPreparations ? [] : undefined;
  const richPrimaryGraphText = richPrimaryGraphAction
    ? realizeRichPrimaryWithCanonicalDose(richPrimaryGraphAction, clause, "th", options,
        richPrimaryCoverage, amountOwner, richPrimaryPreparations, stopPhrases,
        totalDosePart ?? (pairedSiteAndDose && ""))
    : undefined;
  const richPrimaryCoversSingleEvent = richPrimaryCoverage?.singleScheduledEvent === true;
  const prnCanAttachToVerb = segments.length === 0;
  const prnCanAttachToGenericObject = Boolean(
    usesGenericMedicationObject && !explicitDosePart &&
    segments.length === 1 && segments[0] === dosePart
  );
  // A prior site is not a continuation for a bare coded finding. The same
  // complete typed relation can still scope the Thai conditional on this action.
  if (siteFirst && siteWording) siteWording.coding = undefined;
  const asNeeded = formatAsNeededThai(
    clause,
    conditionLocale,
    prnCanAttachToVerb || prnCanAttachToGenericObject,
    !richPrimaryGraphText ? siteWording : undefined
  );
  // Only a reason at this same place can run on into the site.
  const siteBeforeReason = Boolean(asNeeded) && !siteFirst && !richPrimaryGraphText && !prnCanAttachToVerb &&
    !prnCanAttachToGenericObject && asNeeded === formatAsNeededThai(clause, conditionLocale, false);
  if (siteBeforeReason && sitePart) segments.push(pairedSiteAndDose ?? sitePart);
  if (asNeeded) {
    if (prnCanAttachToGenericObject) segments[0] = `${segments[0]}${asNeeded}`;
    else segments.push(asNeeded);
  }
  if (!siteFirst && sitePart && !siteBeforeReason) {
    segments.push(pairedSiteAndDose ?? sitePart);
  }
  const body = segments.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  const richPrimaryDefinition = richPrimaryGraphAction
    ? getMedicationInstructionAction(richPrimaryGraphAction.predicate.lemma, options)
    : undefined;
  const richPrimaryEncodesRoute = Boolean(
    clause.route?.code && richPrimaryDefinition && (
      richPrimaryDefinition.verbRouteHint === clause.route.code ||
      richPrimaryDefinition.methodRouteOverride === clause.route.code
    )
  );
  const richRoutePart = routePart ?? (
    richPrimaryGraphText && clause.route?.code && !richPrimaryEncodesRoute
      ? buildRoutePhraseThai(clause, grammar, Boolean(sitePart), retainedRoute)
      : undefined
  );
  const graphRegimenTail = richPrimaryGraphText && richPrimaryGraphAction
    ? richGraphAdministrationTail(clause, richPrimaryGraphAction, timingParts, {
        route: richRoutePart, frequencyWithoutEvent: frequencyPart,
        independentTiming: temporalQualifiers
          ? [...temporalQualifiers.values(), timingText].filter(Boolean).join(" ") : timingText,
        clock: clockPart, asNeeded: asNeeded,
        // The detailed action keeps its own unit word: an unscheduled "1 ครั้ง" reads as "once".
        site: pairedSiteAndDose && !pairedDoseScope
          ? `${placedSitePart} ${formatDoseThaiQuantity(clause.dose)}` : pairedSiteAndDose ?? sitePart,
        coversSingleEvent: richPrimaryCoversSingleEvent
      })
    : [];
  const richGraphAdministrationText = richPrimaryGraphText
    ? [richPrimaryGraphText, ...graphRegimenTail, ...(richPrimaryPreparations ?? []), ...(stopPhrases ?? [])]
        .filter(Boolean).join(" ").replace(/\s+/g, " ").trim()
    : undefined;
  const roundTrip = options?.realizationMode === "roundtrip";
  const primaryConditions: InstructionGraphPrimaryCondition[] | undefined =
    clause.instructionGraph?.relations?.length ? [] : undefined;
  const instructionPreview = realizeClauseInstructions(clause, adviceLocale, {
    primaryConditions,
    includeWarnings: true,
    omitCanonicalAdministration: clause,
    amountOwner,
    instructionActionMap: options?.instructionActionMap,
    sourceOpaque: options?.sourceOpaque,
    preferSourceText: roundTrip,
    roundtripSafe: roundTrip,
    omitRenderedAction: richPrimaryGraphAction
  }, instruction => {
    const independent = independentTemporalInstructions?.get(instruction);
    return independent === undefined ? formatAdditionalInstructionThai(instruction, baseVerb, adviceLocale)
      : formatPatientInstructionSentence(independent, false);
  },
    integratedQualifiers || temporalQualifiers || materials
      ? [...(integratedQualifiers?.keys() ?? []), ...(temporalQualifiers?.keys() ?? []), ...(materials?.keys() ?? [])] : undefined,
    formatPatientInstructionSentence);
  const preGraphInstruction = instructionPreview.pre;
  const postGraphInstruction = instructionPreview.post;
  const wholeGraphInstruction = instructionPreview.whole;
  const { preFlowsIntoAdministration, postFlowsFromAdministration } = instructionPreview;
  const leadingInstructionText = preFlowsIntoAdministration
    ? undefined
    : formatPatientInstructionSentence(preGraphInstruction, false);
  const graphInstruction = postGraphInstruction ?? wholeGraphInstruction;
  const graphContinuesWithThen = instructionGraphActionHasSequenceSuccessor(clause, richPrimaryGraphAction);
  const sequenceRelation = getUniqueAdviceRelationByGrammarFeature("defaultSequenceRelation");
  if (!sequenceRelation) throw new Error("Missing declarative default sequence relation");
  const sequenceSurface = localizeAdviceRelation(sequenceRelation, "th") ?? sequenceRelation;
  const rawGraphInstructionText = postFlowsFromAdministration
    ? undefined
    : formatPatientInstructionSentence(graphInstruction, false);
  const graphInstructionText = rawGraphInstructionText && graphContinuesWithThen
    ? thaiText`${sequenceSurface}${rawGraphInstructionText}`
    : rawGraphInstructionText;
  const fallbackPatientInstruction = formatPatientInstructionSentence(instructionPreview.patient);
  const trailingInstructionText = [graphInstructionText, fallbackPatientInstruction]
    .filter(Boolean).join(" ").trim() || undefined;

  if (!hasCanonicalAdministration) {
    const parts = [formatPatientInstructionSentence(preGraphInstruction, false),
      formatPatientInstructionSentence(graphInstruction, false), fallbackPatientInstruction]
      .filter((value): value is string => Boolean(value));
    if (deferredDirections?.advice && parts.length) {
      const advice = parts.join(" ");
      deferredDirections.advice.additional = roundTrip ? makeThaiRoundTripSurface(advice) : advice;
      parts.length = 0;
    }
    if (deferredDirections?.current || authoredPrimary || guard || clause.clinicalAdjuncts?.excludedDates?.length ||
        clause.clinicalAdjuncts?.excludedWeekdays?.length) {
      const primary = composeNativePrimaryDirections(authoredPrimary ? "" : verb, authoredPrimary,
        guard, words, deferredDirections, clause, conditionLocale);
      parts.unshift(parts.length ? formatPatientInstructionSentence(primary)! : primary);
    }
    return parts.join(" ").trim() || `${verb}.`;
  }

  const graphCanStandAlone = instructionGraphCanStandAlone(
    clause, timingText ?? administrationTimingNote, richPrimaryGraphAction,
    wholeGraphInstruction, primaryConditions
  );
  if (graphCanStandAlone && !authoredPrimary && !deferredDirections?.current) {
    const text = [graphInstructionText, fallbackPatientInstruction]
      .filter(Boolean).join(" ").trim();
    return guard ? appendClinicalConditionText(text, guard, words, conditionLocale) : text;
  }

  let administrationText = richGraphAdministrationText ??
    joinThaiVerbAndBody(verb, body, Boolean(qualifierSuffix));
  administrationText = composeNativePrimaryDirections(administrationText, authoredPrimary,
    guard, words, deferredDirections, clause, conditionLocale);
  // Current amount fragments retain punctuation supplied by their qualifiers.
  if (!deferredDirections?.current) administrationText = administrationText.replace(/[.!?]+$/u, "");
  // Independent graph conditions remain alongside the structured guard.
  if (primaryConditions?.length)
    administrationText = attachInstructionGraphPrimaryConditions(administrationText, primaryConditions, "th", Boolean(guard));
  if (preFlowsIntoAdministration && preGraphInstruction) {
    const separator = instructionPreview.preAdministrationSeparator ?? ` ${sequenceSurface}`;
    administrationText = thaiText`${preGraphInstruction}${separator}${administrationText}`;
  }
  if (postFlowsFromAdministration && postGraphInstruction) {
    const separator = instructionPreview.postAdministrationSeparator ?? ` ${sequenceSurface}`;
    administrationText = thaiText`${administrationText.replace(/[.!?]+$/u, "")}${separator}${postGraphInstruction}`;
  }
  const baseSentence = (deferredDirections?.current && !trailingInstructionText &&
    !(postFlowsFromAdministration && postGraphInstruction)) || /[.!?]$/u.test(administrationText)
    ? administrationText
    : `${administrationText}.`;
  if (deferredDirections?.advice && trailingInstructionText)
    deferredDirections.advice.additional = roundTrip ? makeThaiRoundTripSurface(trailingInstructionText) : trailingInstructionText;
  const rendered = [leadingInstructionText, baseSentence, deferredDirections?.advice ? undefined : trailingInstructionText]
    .filter(Boolean).join(" ").trim();
  return roundTrip ? makeThaiRoundTripSurface(rendered) : rendered;
}

function translateCoordinatedActivityWindowThai(text: string): string | undefined {
  const parts = text.trim().toLowerCase().replace(/[.,;:!?]+$/u, "").split(/\s+/u).filter(Boolean);
  if (parts.length < 4) return undefined;
  const relation = resolveActionRelationSurface(parts[0]);
  if (!relation) return undefined;
  const connectorIndex = parts.findIndex((part, index) => index > 1 && ACTION_COORDINATION_CONNECTORS.has(part));
  if (connectorIndex < 0 || connectorIndex >= parts.length - 1) return undefined;
  const leftSurface = parts.slice(1, connectorIndex).join(" ");
  const rightSurface = parts.slice(connectorIndex + 1).join(" ");
  const left = resolveMedicationInstructionConcept(leftSurface);
  const right = resolveMedicationInstructionConcept(rightSurface);
  if (left?.role !== AdviceArgumentRole.Activity || right?.role !== AdviceArgumentRole.Activity) return undefined;
  const leftTh = left.i18n?.th;
  const rightTh = right.i18n?.th;
  const relationTh = localizeAdviceRelation(relation, "th");
  const connectorTh = ACTION_COORDINATION_CONNECTOR_I18N[parts[connectorIndex]]?.th;
  if (!leftTh || !rightTh || !relationTh || !connectorTh) return undefined;
  return `${relationTh}${leftTh}${connectorTh}${rightTh}`;
}

function realizeAdviceFramesThai(frames: AdviceFrame[]): string | undefined {
  const selected = frames.length === 1 ? frames[0] : undefined;
  // A selected object and manner are distinct valence roles even when the
  // action uses the default realizer; the legacy argument list would conjoin them.
  if (selected && (selected.predicate.realizer || selected.predicate.realizerConfig ||
      selected.args.some(arg => arg.role === AdviceArgumentRole.Manner) &&
        selected.args.some(arg => arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) ||
      selected.polarity === AdvicePolarity.Negate && relationHasGrammarFeature(selected.relation, "conditionScope") &&
        selected.args.some(arg => arg.role === AdviceArgumentRole.Free)))
    return realizeInstructionAction(selected, "th");
  let localizedFrames: AdviceFrame[] | undefined;
  for (let frameIndex = 0; frameIndex < frames.length; frameIndex++) {
    const frame = frames[frameIndex];
    let localizedFrame: AdviceFrame | undefined;
    for (let index = 0; index < frame.args.length; index++) {
      const argument = frame.args[index];
      if (!argument.conceptId || argument.i18n?.th) continue;
      const shared = resolveMedicationInstructionConcept(argument.text);
      // Exact concept identity supplies wording without changing the
      // contextual argument role. A contained noun must not erase an opaque
      // qualification such as "cool water".
      if (shared?.code !== argument.conceptId || !shared.i18n?.th) continue;
      localizedFrames ??= frames.slice();
      localizedFrame ??= { ...frame, args: frame.args.slice() };
      localizedFrame.args[index] = { ...argument, i18n: { ...shared.i18n, ...(argument.i18n ?? {}) } };
      localizedFrames[frameIndex] = localizedFrame;
    }
  }
  return realizeAdviceFramesText(localizedFrames ?? frames, "th");
}

/** Imported advice that names a time ("Do not take at bedtime") reads like the
 * same sentence in an order. The result is used only when it is entirely Thai. */
function timedInstructionThai(text: string): string | undefined {
  const source = text.trim().replace(/[.!]+$/u, "");
  const frames = parseInstructionActions(source);
  const frame = frames[0];
  if (frames.length !== 1 || frame.span.start !== 0 || frame.span.end !== source.length ||
      // A fronted time ("On Mondays, do not ...") keeps the complete supplied warning.
      resolveActionRelationSurface(source.split(/\s/u)[0].toLowerCase()) ||
      // "At bedtime on dialysis days" keeps its days when the frame holds only the bedtime.
      !argumentsReachSourceEnd(frame) ||
      !frame.args.some(arg => arg.role === AdviceArgumentRole.Time)) return undefined;
  // "Less than 2 hours after meals" keeps its interval when the frame holds only the meal.
  let unread = source;
  for (const arg of [...frame.args].sort((a, b) => (b.span?.start ?? 0) - (a.span?.start ?? 0)))
    if (arg.span) unread = unread.slice(0, arg.span.start) + " " + unread.slice(arg.span.end);
  if (unread.split(/\s+/u).some(word => /\d/u.test(word) || word && mapIntervalUnit(word.toLowerCase()))) return undefined;
  const realized = realizeInstructionAction(frame, "th");
  return /[A-Za-z]/u.test(realized) ? undefined : realized;
}

/** The Thai label's own rebuild of advice stored without grammar. */
export function reconstructAdditionalInstructionThai(text: string): string | undefined {
  const parsed = parseAdditionalInstructions(text, { start: 0, end: text.length }, {
    defaultPredicate: "take",
    defaultForce: AdviceForce.Instruction,
    allowFreeTextFallback: false
  });
  for (const instruction of parsed) {
    if (!instruction.frames?.length) continue;
    const realized = realizeAdviceFramesThai(instruction.frames);
    if (realized && /[\u0E00-\u0E7F]/u.test(realized)) return realized;
  }
  return undefined;
}

function formatAdditionalInstructionThai(
  instruction: NonNullable<CanonicalSigClause["additionalInstructions"]>[number], verb: string, locale: string
): string | undefined {
  const system = codingSystemWithSnomedDefault(instruction.coding);
  const definition = instruction.coding?.code && system !== undefined
    ? findAdditionalInstructionDefinitionByCoding(system, instruction.coding.code) : undefined;
  // A stock code label translates its stock wording. Independently authored
  // wording may contain more instructions than that label or its template;
  // retain it whole unless the caller supplied its Thai realization. Comma
  // and semicolon presentation alone do not add meaning to full stock wording.
  const authoredWording = definition && !isStockAdditionalInstructionWording(instruction.text, definition);
  const translation = selectedInstructionTranslation(instruction, locale, definition);
  const selectedTranslation = translation && translation !== definition?.i18n?.th;
  if (definition && !authoredWording && !selectedTranslation && instruction.coding?.code === SLOWLY_QUALIFIER_CODE)
    return `${verb ? `${verb}ช้าๆ` : "ช้าๆ"}.`;
  if (!authoredWording && !translation && isEmptyStomachInstruction(instruction)) return "ขณะท้องว่าง.";
  let text = translation ?? (authoredWording ? instruction.text : undefined) ??
    (instruction.frames?.length ? realizeAdviceFramesThai(instruction.frames) : undefined) ??
    (instruction.text ? THAI_ADMINISTRATION_WINDOW_TRANSLATIONS.get(instruction.text.toLowerCase().trim()) : undefined) ??
    (instruction.text ? translateCoordinatedActivityWindowThai(instruction.text) : undefined) ??
    (instruction.text ? timedInstructionThai(instruction.text) : undefined) ??
    (instruction.text ? reconstructAdditionalInstructionThai(instruction.text) : undefined) ??
    (instruction.text ? translatedProhibitionList(instruction.text, locale) : undefined) ??
    instruction.text ?? instruction.coding?.display;
  if (!translation && !authoredWording && instruction.coding?.code) {
    const concept = system !== undefined
      ? getMedicationInstructionConcept(instruction.coding.code, instruction.coding.system) : undefined;
    text = concept?.i18n?.th ?? definition?.i18n?.th ?? text;
  }
  text ??= retainedInstructionWording(instruction);
  const trimmed = text?.trim();
  return trimmed ? /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.` : undefined;
}

function formatPatientInstructionSentence(text: string | undefined, capitalize = true): string | undefined {
  const trimmed = text?.trim();
  if (!trimmed) {
    return undefined;
  }
  const sentence = /^[.!?]$/.test(trimmed.slice(-1)) ? trimmed : `${trimmed}.`;
  // Mixed shared output already contains locale-presented graph actions and
  // caller/source-owned direct rows; do not recase that complete block.
  return capitalize ? sentence.charAt(0).toUpperCase() + sentence.slice(1) : sentence;
}
