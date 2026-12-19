import { ROUTE_TERMS, type RouteWording as ThaiRouteGrammar } from "./locales/route-terms";
import { sameBodySiteSpatialRelation } from "./body-site-spatial";
import { formatLong as formatLongEnglish, formatShort as formatShortEnglish, formatDoseEnglish, EN_FREQUENCY_CODE_TEXT, WHEN_TEXT as EN_WHEN_TEXT } from "./locales/clause/en";
import { bodySiteTargetScope, bodySiteTextConflictsWithCoding, bodySiteWordingIncludesTarget, pairedSiteDoseScope, resolveBodySiteSpatialTargetText, usesExplicitPairedSiteWording } from "./body-site-target";
import { getBodySiteText } from "./body-site-lookup";
import { parseSnomedFindingSitePostcoordinationCode } from "./snomed-postcoordination";
import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "./snomed";
import { joinLocalizedList } from "./utils/text";
import { signedTimingEventOffset, timingEventHasDirectionalRelation } from "./timing-summary";
import type { CourseLanguage } from "./localization";
import { ENGLISH_COURSE, ENGLISH_CLAUSE_TIMING, matchRouteDisplay, type RetainedRouteDisplay } from "./locales/course/en";
import { THAI_COURSE, THAI_CLAUSE_TIMING, THAI_DAY_NAMES, hasConflictingThaiTimeUnit } from "./locales/course/th";
export type { CourseLanguage } from "./localization";
import { localizedValue, quantityComparatorText } from "./localization";
import {
  timingCodeMatchesRecurrence, timingPreviewCadenceCode,
  timingEventPreviewSchedule, displayedTimingQualifier, frequencyBesideTimingLabel, independentTimingText, doseUnitUsesTargetScope,
  formatDurationShort as formatDurationShortThai, alternateDayEvent, standaloneOccurrenceCount,
  describeDuration, describeAdministrationDuration, type DurationWording,
  appendLongAdministrationTiming,
  composeNativePrimaryDirections,
  describeClockWindow,
  dayOfMonthUsesSingleMonth, singleWeeklyAllowance, singleWeeklyDayChoice, sharesWeeklyPositions,
  richGraphAdministrationTail,
  instructionGraphActionHasSequenceSuccessor,
  instructionGraphCanStandAlone,
  isEmptyStomachInstruction,
  stripTrailingZero,
  remainingEventCadence, frequencyDisplay, companionMethodWording, currentMethodTranslation, registeredMethodManner, calendarExclusionOwnsWeekdayDisplay
} from "./format";
import { findAdditionalInstructionDefinitionByCoding, isStockAdditionalInstructionWording, realizeAdviceFramesText } from "./advice";
import { applyBodySiteNominalModifiersThai, selectThaiApplyLabel, TH_POSITIVE_MODALITY_PREFIX, selectedInstructionTranslation, retainedInstructionWording, localizedTemporalInstruction } from "./instruction-action-locale-adapter";
import { realizeMedicationMeasurement } from "./measurement-wording";
import { registerNativeInstructionActionLocaleAdapter, getInstructionActionLocaleAdapter } from "./instruction-locale-providers";
import { resolveBodySitePhrase, realizeBodySiteRestriction, type BodySiteQualifierFeatures } from "./body-site-grammar";
import { getPrimitiveTranslation } from "./fhir-translations";
import { getDoseUnitKind, getQuantityDurationUnit, normalizeUnit } from "./unit-lexicon";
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
  addLocalizedClock, separateClockAdvice, collectLocalizedWhenPhrases,
  combineLocalizedFrequencyAndEvents,
  type LocalizedTimingGrammar
} from "./localized-timing";
import {
  DEFAULT_BODY_SITE_SNOMED_SOURCE,
  findPrnReasonDefinitionByCoding,
  normalizeBodySiteKey, splitBodySiteLaterality,
  WORD_FREQUENCIES, ROUTE_TEXT, EVENT_TIMING_TOKENS
} from "./maps";
import { retainedStateQualifier, prnPredicateWording, getPrnReasonTextFallbackI18n, selectedPrnReasonTranslation, getLocalizedCanonicalPrnReasonText, getPreferredCanonicalPrnReasonText, resolveLocatedPrnWording, resolveConditionFindingWording } from "./prn";
import { resolveSymptomDefinition } from "./symptom-terminology";
import {
  ADMINISTRATION_WINDOW_INSTRUCTIONS,
  BODY_SITE_ATTRIBUTIVE_MODIFIERS,
} from "./hpsg/lexical-classes";
import { realizeCodedCondition,
  instructionGraphPrimaryAdministrationModality,
  instructionGraphRichPrimaryAction,
  realizeRichPrimaryWithCanonicalDose,
  type ActionRealizationCoverage,
  instructionGraphRoundTripSource,
  instructionGraphPreparationOwnsDose,
  instructionGraphRoundTripPrimaryAction,
  applicationAdviceWording,
  realizeSelectedInstructionAction,
  realizeClauseInstructions,
  attachInstructionGraphPrimaryConditions,
  type InstructionGraphPrimaryCondition
} from "./instruction-graph";
import { argumentEventTiming, primaryDoseAmountOwner } from "./instruction-graph-ownership";
import {
  AdviceArgumentRole,
  type AdviceFrame,
  type FhirCoding,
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
  getMealTimingGroup,
  timingPreviewDescriptor,
  isCompactIntervalTimingCode,
  inferDailyOccurrenceCount,
  type MealTimingGroup,
  type TimingSummaryOptions
} from "./timing-summary";
import { injectionSiteConveysRoute } from "./instruction-graph-ownership";

function medicationConditionBody(condition: MedicationCondition, words: CourseLanguage, locale: string): string {
  switch (condition.kind) {
    case "measurement": {
      // Live typed predicate values own the generated instruction. Its
      // authored text remains source data and may describe an older value.
      return realizeMedicationMeasurement(condition, words);
    }
    case "state": {
      const finding = condition.finding;
      const definition = !condition.wording && finding && words.conditionFindingName &&
        resolveConditionFindingWording(finding.system, finding.code, condition.name, locale);
      const findingName = definition
        ? words.conditionFindingName?.(condition.name, definition.conditionI18n ?? definition.i18n, definition.text)
        : undefined;
      let name = condition.wording
        ? realizeCodedCondition(condition.wording, locale, words) ?? condition.name
        : findingName ?? condition.name;
      const qualifier = !condition.wording && definition &&
        retainedStateQualifier(condition.name, condition.text, finding, definition, condition.expected);
      if (qualifier && qualifier.coversAbsence) return qualifier.text;
      if (qualifier) name = qualifier.text.toLowerCase().includes(name.toLowerCase())
        ? qualifier.text : words.withAuthoredDirections(name, qualifier.text);
      if (condition.expected) return name;
      if (!qualifier && findingName !== undefined) {
        const negative = words.negateConditionFinding?.(findingName, words);
        if (negative !== undefined) return negative;
      }
      return words.notPrefix + name;
    }
    case "text":
      return condition.text;
    case "not":
      return words.notPrefix + "(" + medicationConditionBody(condition.condition, words, locale) + ")";
    case "all":
    case "any": {
      let result = "";
      const separator = condition.kind === "all" ? words.allSeparator : words.anySeparator;
      for (const value of condition.conditions) {
        const body = medicationConditionBody(value, words, locale);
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
  const negated = condition.kind === "not";
  const body = medicationConditionBody(negated ? condition.condition : condition, words, locale);
  const trimmed = text.trim().replace(/[.!?]+$/u, "");
  return (trimmed ? trimmed + " " : "") + (negated ? words.unless : words.onlyIf) + " " + body + ".";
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

/** Only providers that render a dose or a short clause can cover its short unit. */
export function selectedDoseUnitLabels(locale: string, primaryClause = false): SigLocalization["doseUnitLabels"] {
  const key = locale.toLowerCase(), separator = key.indexOf("-");
  const exact = REGISTERED_LOCALIZATIONS.get(key)?.localization;
  const parent = separator < 0 ? undefined : REGISTERED_LOCALIZATIONS.get(key.slice(0, separator))?.localization;
  if (primaryClause) {
    // An ordinary dose is rendered by the short clause itself. The
    // separately labelled amounts use the amount renderer below.
    const short = exact?.formatShort ? exact : parent;
    return hasClauseFormatOverride(short, "short")
      ? short?.doseUnitLabels ?? parent?.doseUnitLabels
      : registeredNativeClauseRendering(exact ?? parent)?.doseUnitLabels;
  }
  const owner = exact?.formatDose || exact?.formatShort ? exact : parent;
  // An independent amount renderer does not inherit another renderer’s vocabulary.
  if (owner?.formatDose) return owner.doseUnitLabels;
  if (owner?.formatShort) return owner.doseUnitLabels ?? parent?.doseUnitLabels;
  // A long-only override leaves the registered native short renderer in charge.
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

  if (!result.formatDose && !result.formatShort && !result.formatLong && !result.course) {
    return base ?? inherited ?? result;
  }

  return result;
}

// Stock language packs delegate the whole clause to the native renderer.
// An actual override must receive complete member defaults independently of
// how earlier callbacks chose to present their shared allowance.
function defaultClauseFormatter({ defaultText }: SigFormatContext): string { return defaultText; }

/** The typed cycle reason is shared; its wording follows the selected provider. */
export function formatCycleScheduleWarning(reason: string, words = resolveCourseLanguage()): string {
  return (words.cycleScheduleWarning ?? ENGLISH_COURSE.cycleScheduleWarning!)(reason);
}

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

/** A localized label need not contain an English alias. Reject an explicit
 * contradictory time or dose unit anywhere in the wording, even if another
 * token agrees. Do not call a registered renderer to infer equivalence. */
export function conflictsWithDurationUnit(label: string, unit: FhirPeriodUnit): boolean {
  if (hasConflictingThaiTimeUnit(label, unit)) return true;
  return label.split(/[\s,.;:()[\]{}|/+&=×·–—-]+/u).some(word => {
    if (!word) return false;
    const clock = getQuantityDurationUnit({ unit: word });
    return clock ? clock !== unit : getDoseUnitKind(word) !== undefined;
  });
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
registerNativeInstructionActionLocaleAdapter({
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

const THAI_ROUTE_GRAMMAR = ROUTE_TERMS.th;
const DEFAULT_THAI_ROUTE_GRAMMAR: ThaiRouteGrammar = { verb: "ใช้" };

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

function administrationTechniqueWordingThai(kind: CanonicalSigClause["administrationTechnique"]) {
  switch (kind) {
    case "swish-spit": return { short: "กลั้วปากแล้วบ้วนทิ้ง", verb: "กลั้วปาก", continuation: "แล้วบ้วนทิ้ง" };
    case "swish-swallow": return { short: "กลั้วปากแล้วกลืน", verb: "กลั้วปาก", continuation: "แล้วกลืน" };
    case "occlusive-dressing": return { short: "ปิดคลุมด้วยแผ่นปิดแบบทึบ", verb: "ทา", continuation: "แล้วปิดคลุมด้วยแผ่นปิดแบบทึบ" };
    default: return undefined;
  }
}

function resolveThaiMethodVerb(
  clause: CanonicalSigClause,
  grammar: ThaiRouteGrammar,
  resolvedMethod?: MedicationInstructionActionDefinition,
  requestedLocale = "th"
): string {
  // An explicitly configured method may override wording. Resolving a
  // built-in through an empty map does not erase an authored translation.
  if (resolvedMethod && resolvedMethod !== getMedicationInstructionAction(resolvedMethod.code))
    return localizedValue(resolvedMethod.i18n, "th") ?? resolvedMethod.display;
  const translatedText = currentMethodTranslation(clause.method, requestedLocale) ??
    currentMethodTranslation(clause.method, "th");
  if (translatedText) {
    return translatedText;
  }

  const translatedDisplay =
    localizedValue(clause.method?.coding?.i18n, requestedLocale) ??
    getPrimitiveTranslation(clause.method?.coding?._display, requestedLocale) ??
    clause.method?.coding?.i18n?.th ??
    getPrimitiveTranslation(clause.method?.coding?._display, "th");
  const manner = registeredMethodManner(clause.method, resolvedMethod);
  const localizedManner = manner && localizedValue(manner.i18n, "th");
  if (localizedManner) return translatedDisplay ?? localizedManner;

  const unit = clause.dose?.unitIdentity ?? clause.dose?.unit;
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
    const label = localizedValue(resolvedMethod.i18n, "th") ?? resolvedMethod.display;
    return selectThaiApplyLabel(resolvedMethod.code, label, unit) ?? label;
  }
  if (methodText) {
    const label = THAI_METHOD_TEXT_VERBS[methodText] ?? textAction?.i18n?.th?.trim();
    return label ? selectThaiApplyLabel(textAction?.code, label, unit) ?? label : methodText;
  }

  return administrationTechniqueWordingThai(clause.administrationTechnique)?.verb ?? grammar.verb;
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
  const graph = clause.instructionGraph;
  const index = graph?.primaryOwnership?.administrationActionIndex;
  if (index !== undefined && clause.schedule?.when?.length &&
      graph?.actions[index]?.predicate.semanticClass === "cleanse") return false;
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
  if (retained?.kind === "qualified" && retained.text === verb) return true;
  if (
    (clause.route?.code === RouteCode["Sublingual route"] && verb === "อมใต้ลิ้น") ||
    (clause.route?.code === RouteCode["Buccal route"] && verb === "อมกระพุ้งแก้ม")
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

function perTargetSiteThai(clause: CanonicalSigClause): string | undefined {
  if (!doseUnitUsesTargetScope(clause.dose?.unitIdentity ?? clause.dose?.unit, clause.dose?.allocation)) return undefined;
  const text = clause.site?.text?.trim() || clause.site?.coding?.display?.trim();
  if (!text) return undefined;
  const resolved = resolveBodySitePhrase(text);
  const perTarget = resolved?.definition?.perTargetI18n?.th;
  return perTarget && resolved?.nominalModifiers?.some(modifier => modifier === "only") ? `เฉพาะ${perTarget}` : perTarget;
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

/** Only complete lexical matches establish stock coverage. A registered
 * clause callback or a translated Coding is not an alias declaration. */
export function stockTimingLabel(code: string, text: string): boolean | undefined {
  const english = EN_FREQUENCY_CODE_TEXT[code], thai = TH_FREQUENCY_CODE_TEXT[code];
  const label = text.trim();
  if (english || thai) return label.toUpperCase() === code || label.toLowerCase() === english || label === thai;
  const descriptor = timingPreviewDescriptor(code);
  if (descriptor?.when?.length !== 1 || descriptor.frequency !== undefined || descriptor.periodUnit !== undefined)
    return undefined;
  const anchor = descriptor.when[0];
  const key = label.toLowerCase();
  return label.toUpperCase() === code || EVENT_TIMING_TOKENS[key] === anchor ||
    key === EN_WHEN_TEXT[anchor] || label === WHEN_TEXT_THAI[anchor];
}

/** Stock wording is used only to distinguish independent display text. */
export function stockActionFrequencyText(code: string, locale: "en" | "th"): string | undefined {
  return locale === "th" ? TH_FREQUENCY_CODE_TEXT[code] : EN_FREQUENCY_CODE_TEXT[code];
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

function formatActivityTimingThai(
  schedule: CanonicalScheduleExpr | undefined, locale: string,
  covered?: NonNullable<CanonicalScheduleExpr["activityTiming"]>
): string[] {
  const result: string[] = [];
  for (const timing of schedule?.activityTiming ?? []) {
    if (covered && covered.indexOf(timing) >= 0) continue;
    const activity = localizedInstructionConceptText(timing.activity, locale);
    const relation = timing.relation === "before" ? "ก่อน" : "หลัง";
    if (timing.offsetMin !== undefined && timing.offsetMax !== undefined) {
      result.push(`${relation}${activity} ${formatEventOffsetQuantityThai(timing.offsetMin, timing.offsetMax)}`);
      continue;
    }
    const value = timing.offsetMin ?? timing.offsetMax ?? timing.offset;
    if (value === undefined) {
      result.push(`${relation}${activity}`);
      continue;
    }
    if (value === 0 && timing.offset !== undefined) {
      result.push(`${relation}${activity}ทันที`);
      continue;
    }
    const quantity = formatEventOffsetQuantityThai(value);
    const bound = timing.offsetMin !== undefined ? "อย่างน้อย "
      : timing.offsetMax !== undefined ? "ไม่เกิน " : "";
    result.push(`${relation}${activity}${bound ? `${bound}${quantity}` : ` ${quantity}`}`);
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
    } else if (grammar.routePhrase !== undefined) {
      const conveyed = hasSite && (grammar.omitPhraseWithSite ||
        grammar.injectionCompartment && injectionSiteConveysRoute(clause, grammar.injectionCompartment));
      phrase = conveyed ? undefined : grammar.routePhrase;
    } else {
      const text = clause.route?.text?.trim() || (clause.route?.code && ROUTE_TEXT[clause.route.code]);
      const normalized = text?.toLowerCase();
      if (normalized?.startsWith("by ") || normalized?.startsWith("per ") || normalized?.startsWith("via ")) {
        return retained?.text ?? text;
      } else if (normalized === "oral") {
        phrase = "ทางปาก";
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
        // A qualification on a Coding does not replace its route.
        if (retained?.kind === "qualified" && clause.route?.codingDisplay && clause.route.code)
          phrase = ROUTE_TEXT[clause.route.code];
        else return retained?.text ?? text;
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
  const ownership = clause.instructionGraph?.primaryOwnership;
  const directPreparation = ownership?.dose?.preparation === "amount" &&
    ownership.administrationActionIndex === undefined;
  const renderedMeaning: ThaiRenderedSiteMeaning | undefined = wording ??
    ((directPreparation || count !== undefined && count > 1) && clause.site?.spatialRelation ? {} : undefined);
  // A regional coding label describes its own anatomy. Only a translation
  // of the whole concept can replace independently qualified site text.
  const wholeSite = localizedValue(clause.site?.i18n, wordingLocale);
  const authoredTranslation = wholeSite ?? (!text || text === clause.site?.coding?.display?.trim() ||
    resolvedSite?.coding?.code && resolvedSite.coding.code === codingCode &&
    codingSystemWithSnomedDefault(resolvedSite.coding) === codingSystemWithSnomedDefault(clause.site?.coding) &&
    !resolvedSite.features.qualifier && !resolvedSite.spatialRelation && !resolvedSite.nominalModifiers?.length
    ? localizedValue(clause.site?.coding?.i18n, wordingLocale) : undefined);
  const selectedLaterality = text ? splitBodySiteLaterality(resolvedSite?.canonical ?? normalizeBodySiteKey(text)) : undefined;
  const baseTranslation = selectedLaterality
    ? THAI_SITE_DEFINITION_TRANSLATIONS[selectedLaterality.baseText] ?? THAI_SITE_TRANSLATIONS[selectedLaterality.baseText]
    : undefined;
  // A stock translation of the unqualified anatomy leaves typed nominal
  // modifiers to this owner. Complete or opaque authored wording retains priority.
  const selectedSuffix = selectedLaterality?.localeSuffixes.th?.[0] ?? "";
  const unqualifiedBaseTranslation = selectedSuffix && baseTranslation?.endsWith(selectedSuffix)
    ? baseTranslation.slice(0, -selectedSuffix.length) : baseTranslation;
  const nominalBaseTranslation = resolvedSite?.nominalModifiers?.length
    ? THAI_SITE_DEFINITION_TRANSLATIONS[resolvedSite.resolutionCanonical] ??
      THAI_SITE_TRANSLATIONS[resolvedSite.resolutionCanonical] : undefined;
  const codingBaseTranslation = authoredTranslation && codingCode &&
      codingSystemWithSnomedDefault(clause.site?.coding) === SNOMED_SYSTEM
    ? THAI_SITE_CODE_TRANSLATIONS[codingCode] : undefined;
  // A translation on a Coding names the anatomical nominal. An independent
  // spatial relation still locates it, even when its target is this same site.
  const selectedTranslation = wholeSite === undefined && authoredTranslation && clause.site?.spatialRelation
    ? translateSiteThai(text ?? authoredTranslation, codingCode, clause.site.spatialRelation, renderedMeaning, authoredTranslation)
    : authoredTranslation && text && authoredTranslation === codingBaseTranslation &&
      clause.site?.coding && bodySiteWordingIncludesTarget(text, clause.site.coding, resolvedSite?.coding)
    ? translateSiteThai(text, codingCode, clause.site?.spatialRelation, renderedMeaning)
    : authoredTranslation && resolvedSite?.nominalModifiers?.length &&
        (nominalBaseTranslation === authoredTranslation ||
          normalizeBodySiteKey(authoredTranslation) === resolvedSite.resolutionCanonical)
    ? getInstructionActionLocaleAdapter("th").bodySiteNominalModifiers?.(
        authoredTranslation, resolvedSite.nominalModifiers) ?? text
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
        ? translateSiteThai(text, codingCode, clause.site?.spatialRelation, renderedMeaning)
        : translateSpatialSiteThai(undefined, clause.site?.spatialRelation))
      : undefined;
  // A complete registered instruction Site may be composite, without one
  // anatomy code. Explicit wording and typed anatomy keep their precedence.
  const registeredSite = text && !clause.site?.coding && !clause.site?.spatialRelation
    ? resolveMedicationInstructionConcept(text) : undefined;
  const registeredSiteTranslation = registeredSite?.role === AdviceArgumentRole.Site
    ? localizedValue(registeredSite.i18n, "th") : undefined;
  let translated = perTarget ?? selectedTranslation ?? structuralTranslation ??
    resolvedSite?.siteI18n?.th ?? registeredSiteTranslation ?? (text
      ? translateSiteThai(text, codingCode, clause.site?.spatialRelation, renderedMeaning)
      : translateSpatialSiteThai(undefined, clause.site?.spatialRelation)) ?? codingCode;
  if (!translated && clause.site?.spatialRelation) {
    const relation = clause.site.spatialRelation;
    const target = translateSpatialTargetThai(relation);
    translated = relation.sourceText ?? (relation.relationText && target ? `${relation.relationText} ${target}` : undefined);
  }
  if (!translated) {
    return undefined;
  }
  if (wording && explicitPair && perTarget) {
    wording.pairedDoseScope = pairedSiteDoseScope(count, resolvedSite, "th");
  }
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
    ? translateSpatialTargetThai(spatialRelation)
    : undefined;
  if (
    spatialRealization &&
    (spatialRealization.omitOuterSitePreposition || spatialTargetThai?.startsWith("บริเวณ") ||
      // A complete prefixed spatial phrase can directly follow a measured
      // preparation. A nominal with a spatial qualifier still needs its link.
      directPreparation && spatialRealization.strategy === "prefix" &&
        renderedMeaning?.spatialRelation === spatialRelation)
  ) {
    return translatedSite;
  }
  const preposition = grammar.sitePreposition ?? "ที่";
  if (translatedSite.startsWith(preposition)) {
    return translatedSite;
  }
  const separator = /^[\u0E00-\u0E7F]/.test(translatedSite) ? "" : " ";
  return `${preposition}${separator}${translatedSite}`.trim();
}

const THAI_SPATIAL_TARGET_TRANSLATION_OVERRIDES: Record<string, string> = {
  abdomen: "ท้อง",
  abdominal: "ท้อง",
  belly: "ท้อง"
};

function translateSpatialTargetThai(
  relation: BodySiteSpatialRelation
): string | undefined {
  const targetText = resolveBodySiteSpatialTargetText(relation, "th");
  const normalizedTarget = normalizeBodySiteKey(targetText ?? "");
  const override = THAI_SPATIAL_TARGET_TRANSLATION_OVERRIDES[normalizedTarget];
  return override ?? translateSiteThai(
    targetText,
    relation.targetCoding?.code
  );
}

function translateSpatialSiteThai(
  site: string | undefined,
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
  const locative = realization ? undefined : resolveActionRelationSurface(spatialRelation.relationText);
  const surface = realization?.surface ?? (relationHasSemanticClass(locative, "locative")
    ? localizeAdviceRelation(locative, "th") : undefined);
  if (!surface) {
    return undefined;
  }
  const target = targetLabel ?? translateSpatialTargetThai(spatialRelation);
  if (!target) {
    return undefined;
  }
  return realization?.strategy === "suffix"
    ? `${target}${surface}`
    : `${surface}${target}`;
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
    allowSiteDeterminer: !!code, allowTerminalModifierInheritance: true
  });
  const qualifier = resolvedPhrase?.features.qualifier;
  const qualified = (value: string): string => appendBodySiteQualifierThai(value, qualifier);
  const targetText = spatialRelation && resolveBodySiteSpatialTargetText(spatialRelation);
  const visibleSite = normalizeBodySiteKey(resolvedPhrase?.englishObjectText ?? resolvedPhrase?.displayText ?? site);
  const resolvedTarget = targetText ? resolveBodySitePhrase(targetText) : undefined;
  const sameTarget = targetText && visibleSite === normalizeBodySiteKey(
    resolvedTarget?.englishObjectText ?? resolvedTarget?.displayText ?? targetText);
  const spatial = translateSpatialSiteThai(site, spatialRelation, sameTarget ? nominalLabel : undefined);
  const sourceSpatial = resolvedPhrase?.spatialRelation &&
    translateSpatialSiteThai(site, resolvedPhrase.spatialRelation);
  if (spatial && (!spatialRelation || sourceSpatial === spatial || sameTarget ||
      normalized === normalizeBodySiteKey(spatial))) {
    if (wording) wording.spatialRelation = spatialRelation ?? resolvedPhrase?.spatialRelation;
    return qualified(spatial);
  }
  const withSpatial = (value: string): string =>
    spatial && !value.includes(spatial) ? value + spatial : value;
  const composed = (value: string): string => qualified(withSpatial(value));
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
    return composed(applyBodySiteNominalModifiersThai(
      definitionTranslation, resolvedPhrase?.nominalModifiers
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
        return composed(applyBodySiteNominalModifiersThai(
          translatedByCode, resolvedPhrase?.nominalModifiers
        ));
      }
    }
  }
  const resolvedDefinitionTranslation = resolvedPhrase?.siteI18n?.th ?? resolvedPhrase?.definition?.i18n?.th;
  if (resolvedDefinitionTranslation) {
    return composed(applyBodySiteNominalModifiersThai(
      resolvedDefinitionTranslation, resolvedPhrase?.nominalModifiers
    ));
  }
  if (definitionTranslation) {
    return composed(applyBodySiteNominalModifiersThai(
      definitionTranslation, resolvedPhrase?.nominalModifiers
    ));
  }
  // The verbatim label already includes its lexical qualifier. Only a
  // translated head needs the qualifier composed back onto it.
  return withSpatial(site);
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
  schedule: CanonicalScheduleExpr | undefined
): string | undefined {
  const start = formatIsoCalendarDateThai(schedule?.boundsStart);
  const end = formatIsoCalendarDateThai(schedule?.boundsEnd);
  if (start && end) return `ตั้งแต่วันที่ ${start} ถึงวันที่ ${end}`;
  if (start) return `ตั้งแต่วันที่ ${start}`;
  if (end) return `ถึงวันที่ ${end}`;
  return undefined;
}

function describeCalendarEventsThai(
  schedule: CanonicalScheduleExpr | undefined
): string | undefined {
  const events = schedule?.calendarEvents;
  if (!events?.length) return undefined;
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
 * @returns A Thai monthly day phrase when a selection is present.
 */
function describeDayOfMonthThai(schedule: CanonicalScheduleExpr | undefined): string | undefined {
  const days = schedule?.dayOfMonth ?? [];
  if (!days.length) return undefined;
  const sorted = [...days].sort((a, b) => a - b);
  const contiguous = sorted.every((day, index) => !index || day === sorted[index - 1] + 1);
  const period = dayOfMonthUsesSingleMonth(schedule) ? " ของทุกเดือน" : "";
  return contiguous && sorted.length > 1
    ? `วันที่ ${sorted[0]}–${sorted[sorted.length - 1]}${period}`
    : `วันที่ ${sorted.join(" และ ")}${period}`;
}

function describeDayOfWeekThai(schedule: CanonicalScheduleExpr | undefined): string | undefined {
  const dayOfWeek = schedule?.dayOfWeek ?? [];
  if (!dayOfWeek.length) {
    return undefined;
  }
  const days: string[] = [];
  for (const day of dayOfWeek) {
    const text = DAY_NAMES_THAI[day];
    if (text) {
      days.push(text);
    }
  }
  if (days.length && schedule?.weekdayOrdinal !== undefined) {
    const monthly = dayOfMonthUsesSingleMonth(schedule);
    return schedule.weekdayOrdinal === -1 ? `ใน${joinWithAndThai(days)}สุดท้าย${monthly ? "ของทุกเดือน" : ""}` :
      `ใน${joinWithAndThai(days)}ครั้งที่ ${schedule.weekdayOrdinal}${monthly ? " ของแต่ละเดือน" : ""}`;
  }
  if (days.length && sharesWeeklyPositions(schedule)) return "ในวันที่ให้ยาได้ (" + joinWithAndThai(days) + ")";
  if (schedule && days.length && singleWeeklyDayChoice(schedule)) return "ใน" + joinLocalizedList(days, "หรือ");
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
  administrationShortPrefix: "นาน", range: " ถึง ", upper: "ไม่เกิน ", lower: "อย่างน้อย ",
  administrationUnit: (unit, value, maximum, short, words) => short
    ? unit === FhirPeriodUnit.Minute ? "นาที" : unit === FhirPeriodUnit.Hour ? "ชั่วโมง"
      : unit === FhirPeriodUnit.Second ? "วินาที" : unit === FhirPeriodUnit.Day ? "วัน" : unit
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
  if (reason.predicate || reason.conjunction) {
    const predicate = prnPredicateWording(reason, locale);
    if (predicate) return predicate;
  }
  // A Thai source reason is already a surface proposition (e.g. "มีไข้",
  // "ปวด", "มีอาการปวด"). Preserve it instead of replacing it with a
  // nominal terminology label such as "ไข้". Coded terminology is used when
  // we actually need to translate a non-Thai/no-source reason into Thai.
  const sourceText = reason.text?.trim() ?? reason.coding?.display?.trim();
  const sourceIsThai = Boolean(sourceText && /[\u0E00-\u0E7F]/u.test(sourceText));
  const reasonTranslation = selectedPrnReasonTranslation(reason, locale);
  const translated = reasonTranslation ?? localizedValue(getPrnReasonTextFallbackI18n(reason, locale), locale);
  let text = sourceIsThai ? sourceText : translated ?? sourceText;
  const coding = reason.coding;
  const system = codingSystemWithSnomedDefault(coding);
  const findingSite = system === SNOMED_SYSTEM
    ? parseSnomedFindingSitePostcoordinationCode(coding?.code) : undefined;
  const wording = resolveLocatedPrnWording(reason, text);
  let composedWording = false;
  if (wording?.symptom && !sourceIsThai && !translated) {
    const head = wording.symptom.conditionI18n?.th ?? wording.symptom.i18n?.th;
    const site = wording.spatialRelation
      ? translateSpatialSiteThai(undefined, wording.spatialRelation)
      : translateSiteThai(wording.site.displayText, wording.site.coding?.code);
    if (head && site) {
      text = head + (wording.spatialRelation ? "" : "ที่") + site;
      composedWording = true;
    }
  }
  if (wording?.coversSpatialRelation) return text;
  const authoredQualifier = sourceText && !resolveSymptomDefinition(sourceText) &&
    !wording?.symptom;
  if (coding?.code && system !== undefined && !composedWording) {
    const definition = findPrnReasonDefinitionByPossiblyPostcoordinatedCoding(system, coding.code);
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
      if (sourceIsRegisteredSurface) {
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
  const spatial = translateSpatialSiteThai(undefined, reason.spatialRelation);
  if (spatial) {
    return text.includes(spatial) ? text : text + spatial;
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
      return text + "ที่" + target;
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
        ? `${reason.triggerPhase === "onset" ? "เมื่อเริ่ม" : ordinaryLead}${text}` : text;
    })
    .filter((reason): reason is string => Boolean(reason));
  return phrases.length ? phrases.join("หรือ") : undefined;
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
  return reason ? `${lead}${reason}` : `${lead}จำเป็น`;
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
  const method = companionMethodWording(clause.method, requestedLocale, resolvedMethod);
  if (method) parts.push(method);
  const dose = formatDoseThaiShort(clause.dose);
  if (dose) {
    parts.push(dose);
  }
  const technique = administrationTechniqueWordingThai(clause.administrationTechnique);
  if (technique) parts.push(technique.short);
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
    // Reuse the same recognized route as the long label, without adding a code.
    const inferred = routeDisplay?.code;
    parts.push(inferred && ROUTE_SHORT[inferred] || clause.route.text);
  }
  const site = clause.site ? formatSiteThai(clause, resolveRouteGrammarThai(clause, routeDisplay?.code), words, perTargetSiteThai(clause), requestedLocale) : undefined;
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
  if (timingText) parts.push(timingText);
  const events = collectWhenPhrasesThai(schedule);
  if (events.length) {
    parts.push(events.join(" "));
  }
  if (schedule.activityTiming?.length) parts.push(...formatActivityTimingThai(schedule, requestedLocale));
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
    parts.push(describeDayOfMonthThai(schedule)!);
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
    parts.push(`ถึง${schedule.boundsEnd}`);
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
  if (!parts.length && clause.method)
    parts.push(resolveThaiMethodVerb(clause, resolveRouteGrammarThai(clause, routeDisplay?.code), resolvedMethod, requestedLocale));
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
  instruction: NonNullable<CanonicalSigClause["additionalInstructions"]>[number], locale: string,
  verb: string
): string | undefined {
  if (instruction.attachment === "independent") return undefined;
  const coding = applicationAdviceWording(instruction, locale);
  if (!coding || "predicate" in coding || !coding.code) return undefined;
  // Only abbreviate an imported application when its actual head is
  // already rendered. Another administration verb cannot carry it.
  if (coding !== instruction.coding && verb !== getMedicationInstructionAction("apply")?.i18n?.th)
    return undefined;
  const system = codingSystemWithSnomedDefault(coding);
  const definition = system !== undefined
    ? findAdditionalInstructionDefinitionByCoding(system, coding.code) : undefined;
  const translation = selectedInstructionTranslation(instruction, locale);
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


function formatLongThai(
  clause: CanonicalSigClause,
  options?: TimingSummaryOptions,
  words: CourseLanguage = THAI_COURSE,
  resolvedMethod?: MedicationInstructionActionDefinition,
  authoredPrimary?: string,
  deferredDirections?: { text?: string; current?: string; postInstructions?: string[] },
  requestedLocale = "th",
  administrationTimingNote?: string,
  displayedWarnings?: Set<string>
): string {
  const adviceLocale = clause.additionalInstructions?.length || clause.patientInstructionI18n
    ? options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? requestedLocale : "th";
  const conditionLocale = options?.i18n?.locale ?? options?.locale ?? requestedLocale;
  const schedule = scheduleOf(clause);
  if (
    !authoredPrimary && !administrationTimingNote && !schedule.clockWindow && options?.realizationMode === "roundtrip" &&
    clause.instructionGraph?.sourceLocale?.toLowerCase().startsWith("th") &&
    (!clause.clinicalAdjuncts?.condition || clause.sourceProjectionVerified !== false)
  ) {
    const source = instructionGraphRoundTripSource(clause, options);
    if (source) return source;
  }
  const hasCanonicalAdministration = Boolean(administrationTimingNote) || canonicalClauseHasAdministrationSemantics(clause);
  const routeDisplay = matchRouteDisplay(clause.route?.text, clause.route?.code, false, clause.route?.codingDisplay);
  const grammar = resolveRouteGrammarThai(clause, routeDisplay?.code);
  const retainedRoute = routeDisplay?.kind ? routeDisplay : undefined;
  const methodDefinition = resolvedMethod ?? resolveMedicationInstructionAction(clause.method?.text ?? "");
  const methodLocaleConfig = medicationInstructionActionLocaleRealizerConfig(
    methodDefinition?.realizerConfig,
    "th"
  );
  const methodLocale = options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? requestedLocale;
  const baseVerb = resolveThaiMethodVerb(clause, grammar, resolvedMethod, methodLocale);
  const integratedQualifiers = new Map<
    NonNullable<CanonicalSigClause["additionalInstructions"]>[number],
    string
  >();
  let instructionEvent: EventTiming | undefined;
  let temporalQualifiers: Map<NonNullable<CanonicalSigClause["additionalInstructions"]>[number], string> | undefined;
  let independentTemporalInstructions: Map<NonNullable<CanonicalSigClause["additionalInstructions"]>[number], string> | undefined;
  if (options?.realizationMode !== "roundtrip") {
    for (const instruction of clause.additionalInstructions ?? []) {
      const temporal = localizedTemporalInstruction(instruction, adviceLocale);
      const event = temporal?.argument && argumentEventTiming(temporal.argument);
      if (temporal && (temporal.placement === "independent" || separateClockAdvice(schedule, event))) {
        (independentTemporalInstructions ??= new Map()).set(instruction, temporal.text);
        continue;
      }
      if (temporal && hasCanonicalAdministration) {
        const qualifier = displayedTimingQualifier(schedule);
        instructionEvent = event;
        const covered = qualifier && instructionEvent === qualifier &&
          temporal.text === TH_TIMING_GRAMMAR.whenText[qualifier];
        (temporalQualifiers ??= new Map()).set(instruction, covered ? "" : temporal.text);
        continue;
      }
      // An instruction-only clause has no administration verb on which to
      // realize the qualifier. Its selected Action owns the full wording.
      if (hasCanonicalAdministration) {
        const qualifier = thaiIntegratedAdministrationQualifier(instruction, adviceLocale, baseVerb);
        if (qualifier) integratedQualifiers.set(instruction, qualifier);
      }
    }
  }
  const modalVerb = applyThaiAdministrationModality(
    companionMethodWording(clause.method, requestedLocale, resolvedMethod, options) ?? baseVerb, clause);
  const qualifierSuffix = Array.from(integratedQualifiers.values()).join("");
  const verb = `${modalVerb}${qualifierSuffix}`;
  const perTargetSite = perTargetSiteThai(clause);
  const distributedPerTarget = options?.realizationMode !== "roundtrip" && Boolean(perTargetSite);
  const preparationSuppliesDose = instructionGraphPreparationOwnsDose(clause, options);
  const explicitDosePart = preparationSuppliesDose ? undefined : distributedPerTarget || methodLocaleConfig?.directDose
    ? formatDoseThaiQuantity(clause.dose, true)
    : formatDoseThaiLong(clause.dose);
  const explicitPair = Boolean(explicitDosePart) && distributedPerTarget && usesExplicitPairedSiteWording(options);
  const siteWording: ThaiRenderedSiteMeaning | undefined =
    explicitPair || clause.prn?.enabled && options?.realizationMode !== "roundtrip" ? {} : undefined;
  const sitePart = formatSiteThai(clause, grammar, words, perTargetSite, conditionLocale, siteWording, explicitPair);
  const usesGenericMedicationObject = (options?.realizationMode === "roundtrip" || !preparationSuppliesDose) && shouldUseGenericMedicationObjectThai(
    clause,
    baseVerb,
    explicitDosePart
  );
  const dosePart = usesGenericMedicationObject ? explicitDosePart ?? "ยา" : explicitDosePart;
  const pairedDoseScope = siteWording?.pairedDoseScope;
  const bothSites = pairedDoseScope ? `ให้ครบ${pairedDoseScope}` : undefined;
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
    : buildRoutePhraseThai(clause, grammar, Boolean(sitePart), retainedRoute, configuredRoutePhrase);
  const hasRichInstructions = Boolean(
    clause.instructionGraph || clause.additionalInstructions?.length ||
    clause.patientInstruction || clause.warnings?.length
  );
  const roundTrip = options?.realizationMode === "roundtrip";
  let richPrimaryGraphAction: AdviceFrame | undefined;
  let richPrimaryCoverage: ActionRealizationCoverage | undefined;
  let amountOwner: ReturnType<typeof primaryDoseAmountOwner> | null | undefined;
  let richPrimaryPreparations: string[] | undefined;
  let richPrimaryStopPhrases: string[] | undefined;
  let richPrimaryGraphText: string | undefined;
  let richPrimaryCoversSingleEvent = false;
  let primaryConditions: InstructionGraphPrimaryCondition[] | undefined;
  let instructionPreview: ReturnType<typeof realizeClauseInstructions> | undefined;
  if (hasRichInstructions) {
    const preview = prepareRichThaiInstructions(
      clause, options, adviceLocale, baseVerb, roundTrip,
      integratedQualifiers, temporalQualifiers, independentTemporalInstructions, displayedWarnings
    );
    richPrimaryGraphAction = preview.richPrimaryGraphAction;
    richPrimaryCoverage = preview.richPrimaryCoverage;
    amountOwner = preview.amountOwner;
    richPrimaryPreparations = preview.richPrimaryPreparations;
    richPrimaryStopPhrases = preview.richPrimaryStopPhrases;
    richPrimaryGraphText = preview.richPrimaryGraphText;
    richPrimaryCoversSingleEvent = preview.richPrimaryCoversSingleEvent;
    primaryConditions = preview.primaryConditions;
    instructionPreview = preview.instructionPreview;
  }
  const remaining = remainingEventCadence(schedule, instructionPreview?.renderedDoseClocks);
  const standaloneOccurrenceCount = describeStandaloneOccurrenceCountThai(schedule);
  const alternateEventCadence = options?.realizationMode !== "roundtrip"
    ? describeAlternateEventCadenceThai(schedule)
    : undefined;
  const cadence =
    alternateEventCadence ??
    describeFrequencyThai(remaining, words) ??
    standaloneOccurrenceCount ??
    describeFrequencyCountThai(inferDailyOccurrenceCount(schedule, options));
  const eventParts = alternateEventCadence ? [] : collectWhenPhrasesThai(schedule, options);
  if (temporalQualifiers) for (const phrase of temporalQualifiers.values()) if (phrase) eventParts.push(phrase);
  const timingText = schedule.timingTextIsLiteral ? schedule.timingText
    : independentTimingText(schedule.timingText ?? schedule.timingCode, schedule);
  const frequencyPart = frequencyBesideThaiLabel(schedule, cadence, timingText);
  if (timingText) eventParts.push(timingText);
  const eventWindowPart = describeEventWindowThai(schedule, words);
  let clockPart: string | undefined;
  if (schedule.timeOfDay?.length) {
    const timeStrings: string[] = [];
    for (const time of schedule.timeOfDay) {
      if ((instructionPreview?.renderedDoseClocks?.indexOf(time) ?? -1) >= 0) continue;
      const clock = formatAdministrationClockThai(time);
      if (clock) timeStrings.push(clock);
    }
    if (timeStrings.length) {
      clockPart = `เวลา ${singleWeeklyAllowance(schedule) ? joinLocalizedList(timeStrings, "หรือ") : timeStrings.join(", ")}`;
      addLocalizedClock(schedule, eventParts, clockPart, TH_TIMING_GRAMMAR,
        temporalQualifiers?.size === 1 ? instructionEvent : undefined);
    }
  }
  const timing = combineFrequencyAndEventsThai(remaining, frequencyPart, eventParts, options);
  const dayPart = calendarExclusionOwnsWeekdayDisplay(clause) ? undefined : describeDayOfWeekThai(schedule);
  const monthDayPart = describeDayOfMonthThai(schedule);
  const calendarEventPart = describeCalendarEventsThai(schedule);
  const calendarBoundsPart = describeCalendarBoundsThai(schedule);
  const countPart = schedule.countMax !== undefined && !standaloneOccurrenceCount
    ? schedule.count === undefined
      ? `ไม่เกิน ${stripTrailingZero(schedule.countMax)} ครั้ง`
      : schedule.count === schedule.countMax
        ? schedule.count === 1 ? "ครั้งเดียว" : `จำนวน ${stripTrailingZero(schedule.count)} ครั้ง`
        : `จำนวน ${stripTrailingZero(schedule.count)}-${stripTrailingZero(schedule.countMax)} ครั้ง`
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
    frequency: timing.frequency, event: timing.event, eventWindow: eventWindowPart,
    clockWindow: describeClockWindow(schedule, THAI_CLAUSE_TIMING),
    activities: formatActivityTimingThai(schedule, conditionLocale,
      richPrimaryGraphText ? richPrimaryCoverage?.activityTimings : undefined), calendarEvents: calendarEventPart,
    dayOfWeek: dayPart, dayOfMonth: monthDayPart, calendarBounds: calendarBoundsPart,
    count: countPart, administrationDuration: administrationDurationPart,
    duration: durationPart, occurrenceCap: occurrenceCapPart,
    administrationNote: administrationTimingNote
  };

  const segments: string[] = [];
  // An instillation may carry a complete per-target dose without a
  // separate route. Keep its distributive phrase adjacent to that dose.
  const earlyInstillation = baseVerb === "หยอด" && distributedPerTarget && explicitDosePart && !routePart;
  const earlySite = Boolean(earlyInstillation ||
    clause.route?.code && THAI_EARLY_SITE_ROUTES.has(clause.route.code) &&
    (
      baseVerb === "หยอด" ||
      clause.route.code === RouteCode["Intravitreal route (qualifier value)"]
    )
  );
  const siteFirst = Boolean(sitePart) && options?.sitePlacement !== "trailing" && (
    earlySite || (
      THAI_SITE_FIRST_VERBS.has(baseVerb) &&
      (explicitDosePart === undefined || distributedPerTarget) &&
      routePart === undefined
    )
  );
  const placedSitePart = siteFirst && earlySite
    ? sitePart?.replace(/^ที่/u, "")
    : sitePart;
  // Keep the registered each-site phrase immediately before its quantity.
  // A count written as ครั้ง is a nasal dose in this construction.
  const pairedSiteAndDose = bothSites && placedSitePart && dosePart
    ? `${placedSitePart} ${dosePart} ${bothSites}` : undefined;
  if (siteFirst && placedSitePart) {
    segments.push(pairedSiteAndDose ?? placedSitePart);
  }
  if (dosePart && !pairedSiteAndDose) {
    segments.push(dosePart);
  }
  if (routePart) {
    segments.push(routePart);
  }
  // A trailing spatial complement would read as the activity's own site.
  const siteWithDose = !siteFirst && options?.sitePlacement !== "trailing" &&
    clause.site?.spatialRelation && timingParts.activities.length > 0;
  if (siteWithDose && sitePart) segments.push(pairedSiteAndDose ?? sitePart);
  appendLongAdministrationTiming(segments, timingParts);
  const technique = administrationTechniqueWordingThai(clause.administrationTechnique);
  if (technique) segments.push(technique.continuation);
  // Round-trip wording keeps the medication target before its PRN condition:
  // a following locative would instead become part of the parsed symptom.
  const siteBeforePrn = siteFirst || siteWithDose || options?.realizationMode === "roundtrip";
  if (!siteFirst && !siteWithDose && siteBeforePrn && sitePart) segments.push(pairedSiteAndDose ?? sitePart);
  const prnCanAttachToVerb = segments.length === 0;
  const prnCanAttachToGenericObject = Boolean(
    usesGenericMedicationObject && !explicitDosePart &&
    segments.length === 1 && segments[0] === dosePart
  );
  // A prior site is not a continuation for a bare coded finding. The same
  // complete typed relation can still scope the Thai conditional on this action.
  if (siteBeforePrn && siteWording) siteWording.coding = undefined;
  const asNeeded = formatAsNeededThai(
    clause,
    conditionLocale,
    prnCanAttachToVerb || prnCanAttachToGenericObject,
    !richPrimaryGraphText ? siteWording : undefined
  );
  if (asNeeded) {
    if (prnCanAttachToGenericObject) segments[0] = `${segments[0]}${asNeeded}`;
    else segments.push(asNeeded);
  }
  if (!siteBeforePrn && sitePart) segments.push(pairedSiteAndDose ?? sitePart);
  const body = segments.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  if (hasCanonicalAdministration && !instructionPreview && !richPrimaryGraphText &&
      !authoredPrimary && !deferredDirections?.current && !deferredDirections?.postInstructions &&
      !clause.clinicalAdjuncts && !roundTrip && !clause.instructionGraph) {
    const plain = joinThaiVerbAndBody(verb, body, Boolean(qualifierSuffix)).replace(/[.!?]+$/u, "");
    return /[.!?]$/u.test(plain) ? plain : `${plain}.`;
  }
  return finalizeLongThaiComplex(
    clause, options, words, grammar, retainedRoute, conditionLocale, verb, body,
    Boolean(qualifierSuffix), hasCanonicalAdministration, routePart, sitePart, bothSites,
    frequencyPart, temporalQualifiers, timingText, clockPart, asNeeded, timingParts,
    administrationTimingNote, authoredPrimary, deferredDirections, roundTrip,
    richPrimaryGraphAction, richPrimaryGraphText, richPrimaryCoversSingleEvent,
    richPrimaryPreparations, richPrimaryStopPhrases, primaryConditions,
    instructionPreview ?? {}
  );
}

function prepareRichThaiInstructions(
  clause: CanonicalSigClause,
  options: TimingSummaryOptions | undefined,
  adviceLocale: string,
  baseVerb: string,
  roundTrip: boolean,
  integratedQualifiers: Map<NonNullable<CanonicalSigClause["additionalInstructions"]>[number], string>,
  temporalQualifiers: Map<NonNullable<CanonicalSigClause["additionalInstructions"]>[number], string> | undefined,
  independentTemporalInstructions: Map<NonNullable<CanonicalSigClause["additionalInstructions"]>[number], string> | undefined,
  displayedWarnings: Set<string> | undefined
) {
  const richPrimaryGraphAction = roundTrip
    ? instructionGraphRoundTripPrimaryAction(clause) ?? instructionGraphRichPrimaryAction(clause, "th")
    : instructionGraphRichPrimaryAction(clause, "th");
  const richPrimaryCoverage: ActionRealizationCoverage | undefined = richPrimaryGraphAction &&
    (clause.schedule?.when?.length === 1 || clause.schedule?.activityTiming?.length)
    ? { singleScheduledEvent: false, trackTime: clause.schedule?.when?.length === 1 } : undefined;
  const amountOwner = richPrimaryGraphAction && clause.instructionGraph
    ? primaryDoseAmountOwner(clause.instructionGraph, clause) ?? null : undefined;
  const richPrimaryPreparations: string[] | undefined = richPrimaryGraphAction && !roundTrip ? [] : undefined;
  const richPrimaryStopPhrases: string[] | undefined = richPrimaryGraphAction && !roundTrip ? [] : undefined;
  const richPrimaryGraphText = richPrimaryGraphAction
    ? realizeRichPrimaryWithCanonicalDose(richPrimaryGraphAction, clause, "th", options, richPrimaryCoverage, amountOwner, richPrimaryPreparations, richPrimaryStopPhrases)
    : undefined;
  const richPrimaryCoversSingleEvent = richPrimaryCoverage?.singleScheduledEvent === true;
  const primaryConditions: InstructionGraphPrimaryCondition[] | undefined =
    clause.instructionGraph?.relations?.length ? [] : undefined;
  const instructionPreview = realizeClauseInstructions(clause, adviceLocale, {
    primaryConditions,
    includeWarnings: true,
    omitCanonicalAdministration: clause,
    amountOwner,
    instructionActionMap: options?.instructionActionMap,
    preferSourceText: roundTrip,
    roundtripSafe: roundTrip,
    omitRenderedAction: richPrimaryGraphAction,
    displayedWarnings
  }, instruction => {
    const suffix = richPrimaryGraphText && integratedQualifiers.get(instruction);
    if (suffix) return formatPatientInstructionSentence(baseVerb + suffix, false);
    const independent = independentTemporalInstructions?.get(instruction);
    return independent === undefined ? formatAdditionalInstructionThai(instruction, baseVerb, adviceLocale)
      : formatPatientInstructionSentence(independent, false);
  },
    // A rich primary supplies its own verb. Only the plain administration
    // verb carries the integrated suffixes. Leave other selected qualifiers
    // to their actual graph or instruction owner.
    [...(richPrimaryGraphText ? [] : integratedQualifiers.keys()), ...(temporalQualifiers?.keys() ?? [])],
    formatPatientInstructionSentence);
  return {
    richPrimaryGraphAction, richPrimaryCoverage, amountOwner, richPrimaryPreparations, richPrimaryStopPhrases,
    richPrimaryGraphText, richPrimaryCoversSingleEvent, primaryConditions, instructionPreview
  };
}

function finalizeLongThaiComplex(
  clause: CanonicalSigClause,
  options: TimingSummaryOptions | undefined,
  words: CourseLanguage,
  grammar: ReturnType<typeof resolveRouteGrammarThai>,
  retainedRoute: Parameters<typeof buildRoutePhraseThai>[3],
  conditionLocale: string,
  verb: string,
  body: string,
  hasQualifierSuffix: boolean,
  hasCanonicalAdministration: boolean,
  routePart: string | undefined,
  sitePart: string | undefined,
  bothSites: string | undefined,
  frequencyPart: string | undefined,
  temporalQualifiers: Map<NonNullable<CanonicalSigClause["additionalInstructions"]>[number], string> | undefined,
  timingText: string | undefined,
  clockPart: string | undefined,
  asNeeded: string | undefined,
  timingParts: Parameters<typeof appendLongAdministrationTiming>[1],
  administrationTimingNote: string | undefined,
  authoredPrimary: string | undefined,
  deferredDirections: { text?: string; current?: string; postInstructions?: string[] } | undefined,
  roundTrip: boolean,
  richPrimaryGraphAction: AdviceFrame | undefined,
  richPrimaryGraphText: string | undefined,
  richPrimaryCoversSingleEvent: boolean,
  richPrimaryPreparations: string[] | undefined,
  richPrimaryStopPhrases: string[] | undefined,
  primaryConditions: InstructionGraphPrimaryCondition[] | undefined,
  instructionPreview: ReturnType<typeof realizeClauseInstructions>
): string {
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
        site: bothSites && sitePart ? `${sitePart} ${bothSites}` : sitePart,
        coversSingleEvent: richPrimaryCoversSingleEvent
      })
    : [];
  const richGraphAdministrationText = richPrimaryGraphText
    ? [richPrimaryGraphText, ...graphRegimenTail, ...(richPrimaryPreparations ?? []), ...(richPrimaryStopPhrases ?? [])].filter(Boolean).join(" ").replace(/\s+/g, " ").trim()
    : undefined;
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
    ? `${sequenceSurface}${rawGraphInstructionText}`
    : rawGraphInstructionText;
  const fallbackPatientInstruction = formatPatientInstructionSentence(instructionPreview.patient);
  const trailingInstructionText = [graphInstructionText, fallbackPatientInstruction]
    .filter(Boolean).join(" ").trim() || undefined;

  if (!hasCanonicalAdministration) {
    const parts = [formatPatientInstructionSentence(preGraphInstruction, false),
      formatPatientInstructionSentence(graphInstruction, false), fallbackPatientInstruction]
      .filter((value): value is string => Boolean(value));
    if (deferredDirections?.current || authoredPrimary || clause.clinicalAdjuncts?.excludedDates?.length ||
        clause.clinicalAdjuncts?.excludedWeekdays?.length || clause.clinicalAdjuncts?.condition &&
        instructionPreview.renderedWithholdingCondition !== clause.clinicalAdjuncts.condition) {
      const primary = composeNativePrimaryDirections(authoredPrimary ? "" : verb, authoredPrimary,
        clause.clinicalAdjuncts?.condition, words, deferredDirections, clause, conditionLocale);
      parts.unshift(parts.length ? formatPatientInstructionSentence(primary)! : primary);
    }
    return parts.join(" ").trim() || `${verb}.`;
  }

  const condition = instructionPreview.renderedWithholdingCondition === clause.clinicalAdjuncts?.condition
    ? undefined : clause.clinicalAdjuncts?.condition;
  const graphCanStandAlone = instructionGraphCanStandAlone(
    clause, timingText ?? administrationTimingNote, richPrimaryGraphAction,
    wholeGraphInstruction, primaryConditions
  );
  if (graphCanStandAlone && !authoredPrimary && !deferredDirections?.current) {
    const text = [graphInstructionText, fallbackPatientInstruction]
      .filter(Boolean).join(" ").trim();
    return condition
      ? appendClinicalConditionText(text, condition, words, conditionLocale) : text;
  }

  let administrationText = richGraphAdministrationText ??
    joinThaiVerbAndBody(verb, body, hasQualifierSuffix);
  administrationText = composeNativePrimaryDirections(administrationText, authoredPrimary,
    condition, words, deferredDirections, clause, conditionLocale);
  // Current amount fragments retain punctuation supplied by their qualifiers.
  if (!deferredDirections?.current) administrationText = administrationText.replace(/[.!?]+$/u, "");
  // Independent graph conditions remain alongside the structured guard.
  if (primaryConditions?.length)
    administrationText = attachInstructionGraphPrimaryConditions(administrationText, primaryConditions, "th", Boolean(condition));
  if (preFlowsIntoAdministration && preGraphInstruction) {
    const separator = instructionPreview.preAdministrationSeparator ?? ` ${sequenceSurface}`;
    administrationText = `${preGraphInstruction}${separator}${administrationText}`;
  }
  if (leadingInstructionText && instructionPreview.preAdministrationSequence)
    administrationText = `${sequenceSurface}${administrationText}`;
  if (postFlowsFromAdministration && postGraphInstruction) {
    const separator = instructionPreview.postAdministrationSeparator ?? ` ${sequenceSurface}`;
    administrationText = `${administrationText.replace(/[.!?]+$/u, "")}${separator}${postGraphInstruction}`;
  }
  const baseSentence = (deferredDirections?.current && !trailingInstructionText &&
    !(postFlowsFromAdministration && postGraphInstruction)) || /[.!?]$/u.test(administrationText)
    ? administrationText
    : `${administrationText}.`;
  const deferredPost = deferredDirections?.postInstructions && trailingInstructionText && postGraphInstruction &&
    !leadingInstructionText && !preFlowsIntoAdministration && !postFlowsFromAdministration &&
    !graphContinuesWithThen && !fallbackPatientInstruction;
  if (deferredPost) deferredDirections!.postInstructions!.push(
    roundTrip ? makeThaiRoundTripSurface(trailingInstructionText) : trailingInstructionText);
  const rendered = [leadingInstructionText, baseSentence, deferredPost ? undefined : trailingInstructionText]
    .filter(Boolean).join(" ").trim();
  return roundTrip ? makeThaiRoundTripSurface(rendered) : rendered;
}

function realizeAdviceFramesThai(frames: AdviceFrame[], attachment?: NonNullable<CanonicalSigClause["additionalInstructions"]>[number]["attachment"]): string | undefined {
  const selected = frames.length === 1 ? frames[0] : undefined;
  if (selected && attachment === "administration")
    return realizeSelectedInstructionAction(selected, "th", undefined, true, "adjunct");
  // A selected object and manner are distinct valence roles even when the
  // action uses the default realizer; the legacy argument list would conjoin them.
  if (selected && (selected.predicate.realizer || selected.predicate.realizerConfig ||
      selected.args.some(arg => arg.role === AdviceArgumentRole.Activity && arg.relation === AdviceRelation.Without) ||
      selected.args.some(arg => arg.role === AdviceArgumentRole.Manner) &&
        selected.args.some(arg => arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) ||
      selected.polarity === AdvicePolarity.Negate && relationHasGrammarFeature(selected.relation, "conditionScope") &&
        selected.args.some(arg => arg.role === AdviceArgumentRole.Free)))
    return realizeSelectedInstructionAction(selected, "th");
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
  const translation = selectedInstructionTranslation(instruction, locale);
  const selectedTranslation = translation && translation !== definition?.i18n?.th;
  if (definition && !authoredWording && !selectedTranslation && instruction.coding?.code === SLOWLY_QUALIFIER_CODE)
    return `${verb ? `${verb}ช้าๆ` : "ช้าๆ"}.`;
  if (!authoredWording && !translation && isEmptyStomachInstruction(instruction)) return "ขณะท้องว่าง.";
  const selected = applicationAdviceWording(instruction, locale);
  const action = selected && "predicate" in selected ? realizeSelectedInstructionAction(selected, locale) : undefined;
  let text = action ?? translation ?? (authoredWording ? instruction.text : undefined) ??
    (instruction.frames?.length ? realizeAdviceFramesThai(instruction.frames, instruction.attachment) : undefined) ??
    (instruction.text ? THAI_ADMINISTRATION_WINDOW_TRANSLATIONS.get(instruction.text.toLowerCase().trim()) : undefined) ??
    instruction.text ?? instruction.coding?.display;
  if (!action && !translation && !authoredWording && instruction.coding?.code) {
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
