import { DeclaredWordSuffix } from "../declared-surface-postings";
import { normalizeUnit } from "../unit-lexicon";
import { SHORT_DECIMAL } from "../unicode-patterns";
import { LexKind, type LexToken } from "../lexer/token-types";
import { JoinedVector, type PhaseList } from "./source-history";
import type { Token } from "../parser-state";
import type { QuantityLexicalContext } from "./quantity-lexicon";
import { EVENT_TIMING_TOKENS } from "../maps";
import { AdviceForce, AdviceModality, AdvicePolarity, AdviceRelation, EventTiming, FhirDayOfWeek, FhirPeriodUnit, RouteCode, type FhirPrimitiveElement, type CanonicalScheduleExpr } from "../types";
import { baseLanguageTag } from "../localization";
import { buildTranslationPrimitiveElement } from "../fhir-translations";
import { joinLocalizedTokens, localizedTimeArgument } from "../locale-realization";
import { registeredInstructionActionLocaleAdapters } from "../instruction-action-locale-adapter";
import {
  ACTION_SEQUENCE_MARKERS,
  ACTION_SEQUENCE_RELATION_SURFACES,
  BODY_SITE_EXTERNAL_LOCATIVE_PREFIXES,
  BODY_SITE_LOCATIVE_LEAD_TOKENS,
  listBodySiteRelationDefinitions,
  localizeAdviceRelation,
  resolveEventOffsetRelationSurface, resolveActionRelationSurface, relationHasSemanticClass,
  getAdviceRelationCanonicalSetByGrammarFeature
} from "../relation-terminology";
export { ACTION_SEQUENCE_MARKERS } from "../relation-terminology";
import source, {
  doseTotalNominalPrefixes as fixedLexicalDoseTotalNominalPrefixes,
  durationMeasurePrefixes as fixedLexicalDurationMeasurePrefixes,
  durationCompletionLeads as fixedLexicalDurationCompletionLeads,
  dosePerTargetNominalPrefixes as fixedLexicalDosePerTargetNominalPrefixes,
  maximumPeriodPrepositions as fixedLexicalMaximumPeriodPrepositions,
  doseTargetQuantifiers as fixedLexicalDoseTargetQuantifiers,
  doseTargetDaypartClockRanges as fixedLexicalDoseTargetDaypartClockRanges,
  doseTargetMeridiemClockRanges as fixedLexicalDoseTargetMeridiemClockRanges,
  doseTargetEventMembers as fixedLexicalDoseTargetEventMembers,
  actionCoordinationConnectorAliases as fixedLexicalActionCoordinationConnectorAliases
} from "./lexical-classes.json";
import { objectEntries } from "../utils/object";
import meaningVocabulary from "../lexer/meaning-terminology.json";

type MaximumPeriodPreposition = { unitDenominator?: boolean; rolling?: boolean };
type MealRelation = "before" | "after" | "with";
type MealTimingByRelation = Map<MealRelation, Map<EventTiming, EventTiming>>;
type BodySiteFeatureKind = "nominal" | "partitive" | "locative";
type ContextualPrnReasonLead = {
  parts: string[];
  canonical: string;
  requiresKnownReason?: boolean;
};
export type SiteRelativeMarkerLexeme = {
  surface: string;
  relation: "where";
};
export type SiteRestrictionPredicateIntroducer = {
  parts: string[];
  form: "existential";
};
export type SiteRestrictionPredicateLexeme = {
  lemma: string;
  form: "state";
  i18n?: Record<string, string>;
};
type CompoundDoseUnit = {
  head: string;
  tails: string[];
  tailSequences?: string[][];
  numberedForm?: { surface: string; methods: readonly string[] };
  requiresSiteContext?: boolean;
  requiresProductContext?: boolean;
  unit: string;
};

function setOf(values: readonly string[]): Set<string> {
  return new Set(values);
}

function routeCodeSet(labels: readonly string[]): Set<RouteCode> {
  return new Set(
    labels
      .map((label) => RouteCode[label as keyof typeof RouteCode])
      .filter((code): code is RouteCode => Boolean(code))
  );
}

declare const process: { env?: { NODE_ENV?: string } } | undefined;

function eventTimingMap(record: Record<string, string>): Map<string, EventTiming> {
  const map = new Map<string, EventTiming>();
  const nodeEnv = typeof process === "undefined" ? undefined : process.env?.NODE_ENV;
  const shouldWarn = nodeEnv !== "production";
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      const rawValue = record[key];
      const value = EventTiming[rawValue as keyof typeof EventTiming];
      if (value) {
        map.set(key, value);
      } else if (shouldWarn) {
        console.warn(
          `eventTimingMap skipped invalid EventTiming entry: key="${key}" value="${rawValue}"`
        );
      }
    }
  }
  return map;
}

function mealTimingByRelation(
  record: Record<string, Record<string, string>>
): MealTimingByRelation {
  const outer = new Map<MealRelation, Map<EventTiming, EventTiming>>();
  for (const relation in record) {
    if (!Object.prototype.hasOwnProperty.call(record, relation)) {
      continue;
    }
    const inner = new Map<EventTiming, EventTiming>();
    const relationEntries = record[relation];
    for (const sourceTiming in relationEntries) {
      if (!Object.prototype.hasOwnProperty.call(relationEntries, sourceTiming)) {
        continue;
      }
      const sourceValue = EventTiming[sourceTiming as keyof typeof EventTiming];
      const targetValue = EventTiming[relationEntries[sourceTiming] as keyof typeof EventTiming];
      if (sourceValue && targetValue) {
        inner.set(sourceValue, targetValue);
      }
    }
    outer.set(relation as MealRelation, inner);
  }
  return outer;
}

function stringEntries(record: Record<string, string>): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      entries.push([key, record[key]]);
    }
  }
  return entries;
}

function numberRecord(record: Record<string, number>): Record<string, number> {
  return { ...record };
}

export type InstructionQuantityUnitLabel = {
  locales: Record<string, { one: string; other: string }>;
};

function instructionQuantityUnitLabelMap(
  record: Record<string, InstructionQuantityUnitLabel>
): Map<string, InstructionQuantityUnitLabel> {
  const result = new Map<string, InstructionQuantityUnitLabel>();
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      const locales: Record<string, { one: string; other: string }> = {};
      for (const locale of Object.keys(record[key].locales ?? {})) {
        const value = record[key].locales[locale];
        if (value) locales[locale] = { ...value };
      }
      result.set(key, { locales });
    }
  }
  return result;
}

function stringSetMap(record: Record<string, string[]>): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      result.set(key, setOf(record[key]));
    }
  }
  return result;
}

function numberEntries(record: Record<string, number>): Array<[string, number]> {
  const entries: Array<[string, number]> = [];
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      entries.push([key, record[key]]);
    }
  }
  return entries;
}

function periodUnitRecord(record: Record<string, string>) {
  const result = new Map<string, string>();
  for (const [token, label] of stringEntries(record)) {
    result.set(token, label);
  }
  return result;
}

function bodySiteFeatureScoreBonus(
  record: Record<string, number>
): Map<BodySiteFeatureKind, number> {
  const map = new Map<BodySiteFeatureKind, number>();
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      map.set(key as BodySiteFeatureKind, record[key]);
    }
  }
  return map;
}

function siteRestrictionPredicateMap(
  record: Record<string, SiteRestrictionPredicateLexeme>
): Map<string, SiteRestrictionPredicateLexeme> {
  const result = new Map<string, SiteRestrictionPredicateLexeme>();
  for (const surface in record) {
    if (Object.prototype.hasOwnProperty.call(record, surface)) {
      result.set(surface, { ...record[surface] });
    }
  }
  return result;
}

export const SITE_ANCHORS = new Set([
  ...source.siteAnchors,
  ...BODY_SITE_LOCATIVE_LEAD_TOKENS,
  ...BODY_SITE_EXTERNAL_LOCATIVE_PREFIXES
]);
/** Clause markers and standalone qualifiers share the relation registry. */
export const SITE_RELATIVE_MARKERS = (() => {
  const markers = new Map<string, SiteRelativeMarkerLexeme>();
  for (const relation of listBodySiteRelationDefinitions()) {
    if (relation.grammar.qualifierTarget !== "symptom" || relation.canonical !== "where") continue;
    for (const surface of [
      relation.canonical,
      ...relation.aliases,
      ...objectEntries(relation.realization).map(([, value]) => value?.surface)
    ]) {
      if (!surface) continue;
      markers.set(surface.toLowerCase(), { surface, relation: relation.canonical });
    }
  }
  return markers;
})();
export const SITE_RESTRICTION_PREDICATE_INTRODUCERS: SiteRestrictionPredicateIntroducer[] =
  (source.siteRestrictionPredicateIntroducers as SiteRestrictionPredicateIntroducer[])
    .map((entry) => ({ ...entry, parts: [...entry.parts] }))
    .sort((left, right) => right.parts.length - left.parts.length);
export const SITE_RESTRICTION_PREDICATES = siteRestrictionPredicateMap(
  source.siteRestrictionPredicates as Record<string, SiteRestrictionPredicateLexeme>
);
export const SITE_RESTRICTION_PREDICATES_BY_LEMMA = (() => {
  const result = new Map<string, SiteRestrictionPredicateLexeme>();
  SITE_RESTRICTION_PREDICATES.forEach((entry) => {
    result.set(entry.lemma, entry);
  });
  return result;
})();
export const SITE_SELF_DISPLAY_ANCHORS = new Set([
  ...BODY_SITE_LOCATIVE_LEAD_TOKENS,
  ...BODY_SITE_EXTERNAL_LOCATIVE_PREFIXES
]);
export const SITE_FILLERS = setOf(source.siteFillers);
export const BODY_SITE_PARTITIVE_HEADS = setOf(source.bodySitePartitiveHeads);
export const BODY_SITE_PARTITIVE_MODIFIERS = setOf(source.bodySitePartitiveModifiers);
export const BODY_SITE_PARTITIVE_CONNECTORS = setOf(source.bodySitePartitiveConnectors);
export const BODY_SITE_BARE_NOMINAL_PREFIXES = setOf(source.bodySiteBareNominalPrefixes);
export const BODY_SITE_BARE_NOMINAL_PREFIX_I18N = source.bodySiteBareNominalPrefixI18n as
  Record<string, Record<string, string>>;
export const BODY_SITE_ATTRIBUTIVE_MODIFIERS = setOf(source.bodySiteAttributiveModifiers);
export const BODY_SITE_POSTPOSITIVE_MODIFIERS = setOf(source.bodySitePostpositiveModifiers);
/** Selected Result states have their own wording, independent of any
 * homographic imperative. They do not add aliases to the action inventory. */
export const RESULT_STATE_I18N = new Map<string, Record<string, string>>(objectEntries(source.resultStateI18n));
const resultStateSuffix = new DeclaredWordSuffix();
for (const state of RESULT_STATE_I18N.keys()) resultStateSuffix.add(state);

export function longestResultStateSuffix(start: number, end: number,
  keyAt: (index: number) => string): number | undefined {
  return resultStateSuffix.longest(start, end, keyAt);
}
export const REPEATED_TASK_NOUN_I18N = new Map<string, Record<string, string>>(objectEntries(source.repeatedTaskNounI18n));
export const DESTINATION_NOUN_I18N = new Map<string, Record<string, string>>(objectEntries(source.destinationNounI18n));
export const BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N = source.bodySiteAttributiveModifierI18n as
  Record<string, Record<string, string>>;
export const OTIC_SITE_WORDS = setOf(source.oticSiteWords);
export const OPHTHALMIC_SITE_WORDS = setOf(source.ophthalmicSiteWords);
export const NASAL_SITE_WORDS = setOf(source.nasalSiteWords);
export const BODY_SITE_ADJECTIVE_SUFFIXES = source.bodySiteAdjectiveSuffixes as readonly string[];
export const BODY_SITE_DISPLAY_PENALTY_WORDS = setOf(source.bodySiteDisplayPenaltyWords);
export const BODY_SITE_FEATURE_SCORE_BONUS = bodySiteFeatureScoreBonus(source.bodySiteFeatureScoreBonus);
export const CONNECTORS = setOf(source.connectors);
const METHOD_AUXILIARY_VERBS_SOURCE = source.methodAuxiliaryVerbsByLocale as Record<string, string[]>;
const METHOD_AUXILIARY_VERBS_BY_LOCALE = Object.keys(METHOD_AUXILIARY_VERBS_SOURCE ?? {})
  .reduce<Record<string, Set<string>>>((result, locale) => {
    result[locale] = setOf(METHOD_AUXILIARY_VERBS_SOURCE[locale] ?? []);
    return result;
  }, {});
export function methodAuxiliaryVerbsForLocale(locale: string): ReadonlySet<string> {
  return METHOD_AUXILIARY_VERBS_BY_LOCALE[baseLanguageTag(locale) ?? locale.toLowerCase()] ?? new Set<string>();
}
export const COORDINATED_NOUN_METHOD_VERBS = setOf(source.coordinatedNounMethodVerbs);
export const METHOD_NOUN_LEFT_CONTEXT = stringSetMap(source.methodNounLeftContext);
export const TIMED_COUNSEL_OBJECTS = stringSetMap(source.timedCounselObjects);
export const PRODUCT_PURPOSE_MODIFIERS = stringSetMap(source.productPurposeModifiers);
export const PRODUCT_EXTERNAL_MODIFIERS = setOf(source.productExternalModifiers);
export const ROUTE_GOVERNORS = setOf(source.routeGovernors);
export const ROUTE_SITE_PREPOSITIONS = setOf(source.routeSitePrepositions);
export const SITE_DISPLAY_FILLERS = SITE_FILLERS;
export const SITE_MULTIPLICITY_WORDS = setOf(["both", "each", "bilateral"]);
export const NON_SITE_ANCHORED_PHRASES = setOf(source.nonSiteAnchoredPhrases);
export const EXTERNAL_SITE_LOCATIVE_PREFIXES = BODY_SITE_EXTERNAL_LOCATIVE_PREFIXES;
export const ROUTE_BLOCKED_BY_FOLLOWING_PARTITIVE_HEADS = setOf(
  source.routeBlockedByFollowingPartitiveHeads
);

export const PRN_LEADS = setOf(source.prnLeads);
export const SYMPTOM_ONSET_PREFIX_PATTERNS = (source.symptomOnsetPrefixPatterns ?? [])
  .map((parts) => [...parts])
  .sort((left, right) => right.length - left.length);
export const SYMPTOM_ONSET_SUFFIX_PATTERNS = (source.symptomOnsetSuffixPatterns ?? [])
  .map((entry) => ({ lead: [...entry.lead], suffix: [...entry.suffix] }))
  .sort((left, right) => (right.lead.length + right.suffix.length) - (left.lead.length + left.suffix.length));
export const PRN_REASON_LEAD_INS = setOf(source.prnReasonLeadIns);
export const PRN_STANDALONE_REASON_LEADS = setOf(source.prnStandaloneReasonLeads);
export const PRN_CONTEXTUAL_REASON_LEADS: ContextualPrnReasonLead[] =
  (source.prnContextualReasonLeads ?? []).map((lead) => ({
    parts: [...lead.parts],
    canonical: lead.canonical,
    requiresKnownReason: lead.requiresKnownReason
  }));
export const PRN_REASON_MULTIWORD_LEAD_INS = setOf(source.prnReasonMultiwordLeadIns);
export const PRN_REASON_SITE_CONNECTORS = setOf(source.prnReasonSiteConnectors);
export const PRN_REASON_COORDINATORS = setOf(source.prnReasonCoordinators);
export const PRN_CONDITIONAL_SITE_BOUNDARY_ANCHORS = setOf(source.prnConditionalSiteBoundaryAnchors);
export const PRN_PREDICATE_REASON_NORMALIZATIONS = new Map<string, string>(
  stringEntries(source.prnPredicateReasonNormalizations)
);
export const PRN_GENERIC_LOCATED_HEADS = new Map<string, string>(
  stringEntries(source.prnGenericLocatedHeads)
);
export const PRN_DEFAULT_SITE_CONNECTOR = source.prnDefaultSiteConnector;
export const PRN_COMPACT_REASON_SEPARATORS = setOf(source.prnCompactReasonSeparators);

export const SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR = routeCodeSet(source.siteRouteHintsAllowedInGrammar);
export const PRODUCT_METHOD_REALIZATIONS = source.productMethodRealizations as
  Record<string, Partial<Record<string, Record<string, string>>>>;
export function productMethodRealization(
  verb: string, product: string
): { text: string; textElement?: FhirPrimitiveElement } | undefined {
  const values = PRODUCT_METHOD_REALIZATIONS[verb]?.[product];
  const text = values?.en;
  if (!text) return undefined;
  const translations: Record<string, string> = {};
  for (const locale of Object.keys(values)) {
    const value = values[locale];
    if (locale !== "en" && value) translations[locale] = value;
  }
  return {
    text,
    textElement: Object.keys(translations).length
      ? buildTranslationPrimitiveElement(translations) : undefined
  };
}
export const PRODUCT_FORM_MODIFIERS = setOf(source.productFormModifiers);
export const PRODUCT_SOURCE_PREPOSITIONS = setOf(source.productSourcePrepositions);
export const COMPOUND_DOSE_UNITS = source.compoundDoseUnits as CompoundDoseUnit[];
export const QUALITATIVE_DOSE_MODIFIERS = setOf(source.qualitativeDoseModifiers);
export const QUALITATIVE_DOSE_UNITS = setOf(source.qualitativeDoseUnits);
export const IMPLICIT_SINGLE_DOSE_UNITS = setOf(source.implicitSingleDoseUnits);
export const PERCENT_BODY_AREA_UNITS = new Map<string, string>(
  stringEntries(source.percentBodyAreaUnits)
);
export const DOSE_FRACTION_WORDS = new Map<string, number>(
  numberEntries(source.doseFractionWords as Record<string, number>)
);
export const DOSE_FRACTION_DENOMINATOR_WORDS = new Map<string, number>(
  numberEntries(source.doseFractionDenominatorWords as Record<string, number>)
);
export const DOSE_DIVISION_HEADS = setOf(source.doseDivisionHeads);
export const DOSE_DIVISION_CONNECTORS = setOf(source.doseDivisionConnectors);
export const DOSE_DIVISION_MODIFIERS = setOf(source.doseDivisionModifiers);
export const DOSE_DIVISION_PARTICIPLES = setOf(source.doseDivisionParticiples);
export const DOSE_DIVISION_NOUNS = setOf(source.doseDivisionNouns);
export const DOSE_ADDITIVE_QUANTITY_CONNECTORS = setOf(source.doseAdditiveQuantityConnectors);
/** Ordered alternatives for a lexical lead. The consuming rule retains
 * the full declaration and decides its grammar and boundary licenses. */
function byFirstToken<T>(values: readonly T[], first: (value: T) => string): ReadonlyMap<string, readonly T[]> {
  const result = new Map<string, T[]>();
  for (const value of values) {
    const token = first(value);
    const group = result.get(token);
    if (group) group.push(value);
    else result.set(token, [value]);
  }
  return result;
}

export const DURATION_BOUND_PREFIXES = source.durationBoundPrefixes as
  ReadonlyArray<{ comparator: "<=" | ">="; words: readonly string[] }>;
export const DURATION_MEASURE_PREFIXES: readonly (readonly string[])[] = fixedLexicalDurationMeasurePrefixes;
export const DURATION_COMPLETION_LEADS: readonly (readonly string[])[] = fixedLexicalDurationCompletionLeads;
export const DOSE_TOTAL_NOMINAL_PREFIXES = byFirstToken(fixedLexicalDoseTotalNominalPrefixes, parts => parts[0]);
export const PAIRED_DOSE_SCOPE_MARKERS = source.pairedDoseScopeMarkers;

/** The registered source ending may be fused into the Site token. */
export function pairedDoseSiteMarker(token: LexToken, count: number): boolean {
  for (const marker of PAIRED_DOSE_SCOPE_MARKERS)
    if (marker.targetCount === count && token.lower.endsWith(marker.siteSuffix)) return true;
  return false;
}

/** Keep the homographic head separate. A lexical quantifier in its
 * complement can realize several adjacent parts in one source token.
 * Accept whole parts and whole tokens only, without changing the lexer. */
export function lexicalPartsSpan(tokens: readonly LexToken[], start: number, parts: readonly string[]): number {
  if (tokens[start]?.lower !== parts[0]) return 0;
  let next = start + 1;
  for (let part = 1; part < parts.length;) {
    const token = tokens[next++]?.lower;
    if (!token) return 0;
    let offset = 0;
    while (offset < token.length) {
      const value = parts[part++];
      if (!value || !token.startsWith(value, offset)) return 0;
      offset += value.length;
    }
  }
  return next - start;
}

export const DOSE_PER_TARGET_NOMINAL_PREFIXES = byFirstToken(fixedLexicalDosePerTargetNominalPrefixes, parts => parts[0]);
export const DOSE_FRACTION_ARTICLES = setOf(source.doseFractionArticles);
export const DOSE_NUMBER_WORDS = new Map<string, number>(
  numberEntries(source.doseNumberWords as Record<string, number>)
);
export const DOSE_PARTITIVE_CONNECTORS = setOf(source.dosePartitiveConnectors);
export const DOSE_UNIT_CONNECTORS = setOf(source.doseUnitConnectors);

/** Canonical introducer of the actual Amount, never a medication Object. */
export function isPerDoseMarker(lower: string): boolean {
  return lower === "per-dose";
}

/** The quantity nominal construction and selected argument discharge use the
 * same declared connector class; neither admits arbitrary intervening words. */
export function isInstructionQuantityNominalConnector(lower: string): boolean {
  return DOSE_UNIT_CONNECTORS.has(lower) && CONNECTORS.has(lower);
}
/** Calendar dayparts are not elapsed periods for rolling medication limits. */
export const DAYPART_INTERVAL_TOKENS = new Map<string, EventTiming>(
  stringEntries(source.daypartIntervalTokens).map(([token, event]) => [token, EventTiming[event as keyof typeof EventTiming]])
);
/** Elapsed runtime introducers for the existing infusion construction. */
export const INFUSION_DURATION_LEADS = new Map<string, { unheaded?: boolean }>(objectEntries(source.infusionDurationLeads));
export const MILLION_DOSE_MULTIPLIER_TOKENS = setOf(source.millionDoseMultiplierTokens);
export const SCHEDULE_UNIT_SEPARATOR_TOKENS = setOf(source.scheduleUnitSeparatorTokens);
export const COMPACT_LIST_SEPARATORS = setOf(source.compactListSeparators);
/** Shared marker of an alternating interval or weekday recurrence. */
export const ALTERNATE_INTERVAL_QUANTITIES = setOf(source.alternateIntervalQuantities);
export const EVERY_INTERVAL_TOKENS_DATA = setOf(source.everyIntervalTokens);
export const COUNT_MARKER_TOKENS_DATA = setOf(source.countMarkerTokens);
export const COUNT_CONNECTOR_WORDS_DATA = setOf(source.countConnectorWords);
/** Restrictive supplemental-quantity modifiers shared by dose and action NPs. */
export const SUPPLEMENTAL_DOSE_MODIFIERS = new Set(
  ["additional", "extra"].filter(word => COUNT_CONNECTOR_WORDS_DATA.has(word))
);
/** Postnumeral modifiers require a following dose unit. Keeping
 * this slot separate preserves a leading comparative or count. */
export const POSTNUMERAL_DOSE_MODIFIERS = new Set([
  ...SUPPLEMENTAL_DOSE_MODIFIERS,
  ...["more", "further"].filter(word => source.occurrenceCountModifiers.indexOf(word) >= 0)
]);
export const MAXIMUM_COUNT_LEAD_TOKENS = setOf(source.maximumCountLeadTokens ?? []);
export const MAXIMUM_COUNT_LEAD_SEQUENCES = (source.maximumCountLeadSequences ?? [])
  .map((parts) => [...parts])
  .sort((left, right) => right.length - left.length);
export const MAXIMUM_COUNT_LEAD_FIRST_TOKENS = new Set(
  MAXIMUM_COUNT_LEAD_SEQUENCES.map((parts) => parts[0]).filter(Boolean)
);
export const OBSERVATION_PERIOD_LEAD = new RegExp("^(?:" + source.medicationConditionLexicon.observationLead + ")$", "iu");
export const OBSERVATION_PERIOD_MODIFIERS = source.observationPeriodModifiers;
export const OBSERVATION_EPISODE_WORDS = setOf(source.observationEpisodeWords);
export const OCCURRENCE_COUNT_WORDS = setOf(source.occurrenceCountWords ?? []);
export const OCCURRENCE_COUNT_MODIFIERS = setOf(source.occurrenceCountModifiers);
export const MAXIMUM_PERIOD_PREPOSITIONS = new Map<string, MaximumPeriodPreposition>(
  Object.keys(source.maximumPeriodPrepositions).map(key => [key,
    (fixedLexicalMaximumPeriodPrepositions as Record<string, MaximumPeriodPreposition>)[key]])
);
export const MAXIMUM_PERIOD_MODIFIERS = setOf(source.maximumPeriodModifiers);
export const OCCURRENCE_CAP_PERIOD_PHRASES = (source.occurrenceCapPeriodPhrases ?? [])
  .map((entry) => ({ parts: [...entry.parts], period: entry.period, periodUnit: entry.periodUnit,
    unitDenominator: entry.unitDenominator }))
  .sort((left, right) => right.parts.length - left.parts.length);
export const FREQUENCY_SIMPLE_WORDS_DATA = numberRecord(source.frequencySimpleWords);
export const FREQUENCY_NUMBER_WORDS_DATA = numberRecord(source.frequencyNumberWords);
/** Coded course-end events remain advisory until an actual bound is known. */
export const OPEN_ENDED_COURSE_END_CONDITIONS = source.openEndedCourseEndConditions;
export const OPEN_ENDED_COURSE_END_LEADS = setOf(source.openEndedCourseEndLeads);
/** Nominal quantifiers and event membership for typed medication-dose references. */
export const DOSE_TARGET_NOMINAL_MODIFIERS = setOf(source.doseTargetNominalModifiers);
export const RELATIONAL_MEAL_HEADS = setOf(source.relationalMealHeads);
export const DOSE_TARGET_SLOT_HEADS = setOf(source.doseTargetSlotHeads);
export const DOSE_TARGET_QUANTIFIERS = new Map<string, "all" | "both">(
  Object.keys(source.doseTargetQuantifiers).map(key => [key,
    (fixedLexicalDoseTargetQuantifiers as Record<string, "all" | "both">)[key]])
);
/** Broad named dayparts can select a unique already stated clock, never invent one. */
export const DOSE_TARGET_DAYPART_CLOCK_RANGES = new Map<EventTiming, { startHour: number; endHour: number }>(
  Object.keys(source.doseTargetDaypartClockRanges).map(key => [key as EventTiming,
    (fixedLexicalDoseTargetDaypartClockRanges as Record<string, { startHour: number; endHour: number }>)[key]])
);
/** Select an existing clock within a named daypart, including one crossing midnight. */
export function clockHourInRange(hour: number, range: { startHour: number; endHour: number }): boolean {
  return range.startHour <= range.endHour
    ? hour >= range.startHour && hour < range.endHour
    : hour >= range.startHour || hour < range.endHour;
}
/** Meridiem nominals select existing clock slots without asserting a meal time. */
export const DOSE_TARGET_MERIDIEM_CLOCK_RANGES = new Map<string, { startHour: number; endHour: number }>(
  Object.keys(source.doseTargetMeridiemClockRanges).map(key => [key,
    (fixedLexicalDoseTargetMeridiemClockRanges as Record<string, { startHour: number; endHour: number }>)[key]])
);
export const DOSE_TARGET_EVENT_MEMBERS = new Map<EventTiming, readonly EventTiming[]>(
  Object.keys(source.doseTargetEventMembers).map(key => [key as EventTiming,
    (fixedLexicalDoseTargetEventMembers as Record<string, EventTiming[]>)[key]])
);
export const CALENDAR_EXCLUSION_TOKENS = setOf(source.calendarExclusionTokens);
export const CALENDAR_EXCLUSION_DAY_HEADS = setOf(source.calendarExclusionDayHeads);
export const CALENDAR_UNIVERSAL_DAY_QUANTIFIERS = setOf(source.calendarUniversalDayQuantifiers);
export const CALENDAR_COMPLEMENT_DAY_MODIFIERS = setOf(source.calendarComplementDayModifiers);
export const CALENDAR_COMPLEMENT_DETERMINERS = setOf(source.calendarComplementDeterminers);
export const FREQUENCY_TIMES_WORDS_DATA = setOf(source.frequencyTimesWords);
export const FREQUENCY_CONNECTOR_WORDS_DATA = setOf(source.frequencyConnectorWords);
export const FREQUENCY_ALTERNATIVE_CONNECTORS = setOf(source.frequencyAlternativeConnectors ?? []);
export const SINGLE_OCCURRENCE_PHRASES = (source.singleOccurrencePhrases ?? [])
  .map((parts) => [...parts])
  .sort((left, right) => right.length - left.length);
export const FREQUENCY_ADVERB_UNITS_DATA = periodUnitRecord(source.frequencyAdverbUnits);
export const INTERVAL_UNIT_TOKENS_DATA = periodUnitRecord(source.intervalUnitTokens);

export function mapPeriodUnitLabel(label: string): FhirPeriodUnit | undefined {
  return FhirPeriodUnit[label as keyof typeof FhirPeriodUnit];
}

const INTERVAL_UNITS = new Map<string, FhirPeriodUnit>(
  Array.from(INTERVAL_UNIT_TOKENS_DATA.entries())
    .map(([token, label]) => [token, mapPeriodUnitLabel(label)] as const)
    .filter((entry): entry is readonly [string, FhirPeriodUnit] => Boolean(entry[1]))
);

export function mapIntervalUnit(token: string):
  | FhirPeriodUnit.Minute
  | FhirPeriodUnit.Hour
  | FhirPeriodUnit.Day
  | FhirPeriodUnit.Week
  | FhirPeriodUnit.Month
  | FhirPeriodUnit.Year
  | undefined {
  const unit = INTERVAL_UNITS.get(token);
  return unit === FhirPeriodUnit.Minute ||
    unit === FhirPeriodUnit.Hour ||
    unit === FhirPeriodUnit.Day ||
    unit === FhirPeriodUnit.Week ||
    unit === FhirPeriodUnit.Month ||
    unit === FhirPeriodUnit.Year
    ? unit
    : undefined;
}

/** Exact elapsed scales used to compare a numeric cadence, without assigning
 * calendar-month lengths or choosing clinic clocks. */
export const FIXED_TIMING_PERIOD_SECONDS: Readonly<Record<string, number>> = {
  s: 1, min: 60, h: 3600, d: 86400, wk: 604800,
};

export const WORKFLOW_START_WORDS = new Set([
  ...source.workflowStartWords,
  ...getAdviceRelationCanonicalSetByGrammarFeature("workflowStart")
]);
export const WORKFLOW_NOUNS = setOf(source.workflowNouns);
/** Finite event-phase verbs that complete a workflow temporal noun phrase. */
export const WORKFLOW_EVENT_PHASE_VERBS = setOf(source.workflowEventPhaseVerbs);
/** Partitive relation licensed by a prefixed event-phase nominal. */
export const WORKFLOW_EVENT_PHASE_CONNECTORS = setOf(source.workflowEventPhaseConnectors);
export const ANTE_MERIDIEM_TOKENS = setOf(source.anteMeridiemTokens);
export const POST_MERIDIEM_TOKENS = setOf(source.postMeridiemTokens);
export const MERIDIEM_TOKENS = setOf(source.meridiemTokens);
export const LIST_SEPARATORS = setOf(source.listSeparators);
/** Full clock lists share the existing spaced and compact list separators. */
export function isClockListSeparator(value: string): boolean {
  return LIST_SEPARATORS.has(value) || COMPACT_LIST_SEPARATORS.has(value);
}

export const COMPACT_DAYPART_LIST_SEPARATORS = setOf(source.compactDaypartListSeparators);
/** Both typed event daughters must carry their provider's punctuation license. */
export function isCompactDaypartListSeparator(
  separator: LexToken | undefined, left: LexToken | undefined, right: LexToken | undefined
): boolean {
  return Boolean(separator && left && right &&
    COMPACT_DAYPART_LIST_SEPARATORS.has(separator.canonical ?? separator.lower) &&
    left.compactEventCoordination && right.compactEventCoordination);
}
/** Existing rate-head surfaces retain their registered action valence. */
export const CLINICAL_RATE_ADMINISTRATION_HEADS = new Map(
  stringEntries(source.clinicalRateAdministrationHeads)
);
export const MEDICATION_OBJECT_FILLERS = setOf(source.medicationObjectFillers);
export const MEDICATION_OBJECT_MODIFIERS = setOf(source.medicationObjectModifiers);
export const COURSE_INITIAL_MODIFIERS = setOf(source.courseInitialModifiers);
export const COURSE_CONTINUATION_MODIFIERS = setOf(source.courseContinuationModifiers);
/** Typed resultative adjustment leads; the following cadence owns the new phase. */
export const PHASE_ADJUSTMENT_LEAD_SEQUENCES =
  source.phaseAdjustmentLeadSequences.map(parts => [...parts]);
export const PHASE_ADDITION_LEAD_SEQUENCES = source.phaseAdditionLeadSequences;
/** Same-phase regimen coordinators select an independent measured Amount. */
export const ADDITIONAL_DOSE_COORDINATION_SEQUENCES = source.additionalDoseCoordinationSequences;

/** Lexically marked reference to clock/event anchors of a preceding phase. */
export const TIMING_ANAPHORA_PHRASES =
  source.timingAnaphoraPhrases.map(parts => [...parts])
    .sort((left, right) => right.length - left.length);

export const CLOCK_LEAD_TOKENS = setOf(source.clockLeadTokens);
export const EVENT_OFFSET_UNRESOLVED_CONNECTORS = setOf(source.eventOffsetUnresolvedConnectors);
export const ACTIVITY_NOMINAL_RESTRICTORS = setOf(source.activityNominalRestrictors);
export const RECURRING_EVENT_RESTRICTORS = setOf(source.recurringEventRestrictors);
export const CALENDAR_EVENT_DETERMINERS = setOf(source.calendarEventDeterminers);
export const EVENT_PREPOSITIONS = setOf([...source.eventPrepositions, ...CALENDAR_EVENT_DETERMINERS]);
export const EVENT_ARTICLE_TOKENS = setOf(source.eventArticleTokens);
export const INSTRUCTION_NOMINAL_ARTICLES = setOf(source.instructionNominalArticles);
export const DOSE_INTERVAL_DETERMINERS = setOf(source.instructionNominalArticles.concat(source.doseTargetDeterminers));
export const FIXED_EVENT_PHRASES = eventTimingMap(source.fixedEventPhrases);
export const MEAL_RELATION_BY_TOKEN = new Map<string, MealRelation>(
  stringEntries(source.mealRelationTokens).map(([token, relation]) => [token, relation as MealRelation])
);
export const MEAL_TIMING_BY_RELATION = mealTimingByRelation(source.mealTimingByRelation);

export interface EventTimingExpression {
  timing: EventTiming;
  length: number;
  /** Registered shared nominal heads license only these selected tail ellipses. */
  nominalEllipsis?: Readonly<Partial<Record<EventTiming, EventTiming>>>;
}

/** The fixed-event registry explicitly licenses a shared head followed by
 * alternative tails (meal morning / meal evening). Compile that license once;
 * a generic meal or an atomic breakfast entry does not invent a daypart meal. */
const FIXED_EVENT_NOMINAL_ELLIPSIS = (() => {
  const groups = new Map<string, Partial<Record<EventTiming, EventTiming>>>();
  const phrases = new Map<string, string>();
  const meals = MEAL_TIMING_BY_RELATION.get("with");
  for (const [phrase, nominalEvent] of FIXED_EVENT_PHRASES) {
    const parts = phrase.split(/\s+/u), tail = EVENT_TIMING_TOKENS[parts[parts.length - 1]];
    if (parts.length < 2 || !tail || !meals?.has(nominalEvent)) continue;
    const head = parts.slice(0, -1).join(" ");
    const mapping = groups.get(head) ?? {};
    mapping[tail] = nominalEvent;
    groups.set(head, mapping); phrases.set(phrase, head);
  }
  const result = new Map<string, Readonly<Partial<Record<EventTiming, EventTiming>>>>();
  for (const [phrase, head] of phrases) {
    const mapping = groups.get(head)!;
    if (Object.keys(mapping).length > 1) result.set(phrase, mapping);
  }
  return result;
})();

// A surface token can itself contain spaces. Index every possible
// word boundary so aliases can still match the longest registered phrase.
const fixedEventPrefixes = new Set<string>();
export const MAX_EVENT_TIMING_EXPRESSION_PARTS = (() => {
  let longest = 1;
  for (const phrase of FIXED_EVENT_PHRASES.keys()) {
    longest = Math.max(longest, phrase.split(/\s+/u).length);
    for (let i = phrase.indexOf(" "); i >= 0; i = phrase.indexOf(" ", i + 1))
      fixedEventPrefixes.add(phrase.slice(0, i));
  }
  return 1 + longest;
})();

function eventWord(part: string | LexToken | undefined, consumed?: ReadonlySet<number>): string | undefined {
  if (typeof part === "string") return part;
  if (part && !consumed?.has(part.index)) return normalizeTokenLower(part);
}

/** The same longest licensed nominal serves lexical tokens and already
 * normalized, possibly elliptical argument parts. Never cross a consumed
 * daughter or a caller's limit to complete a longer expression. */
export function resolveEventTimingExpression(
  parts: readonly string[] | readonly LexToken[],
  start = 0,
  endExclusive = parts.length,
  consumed?: ReadonlySet<number>
): EventTimingExpression | undefined {
  if (start >= endExclusive) return undefined;
  const lead = eventWord(parts[start], consumed);
  if (lead === undefined) return undefined;
  const nominal = INSTRUCTION_NOMINAL_ARTICLES.has(lead) ? start + 1 : start;
  if (nominal >= endExclusive) return undefined;
  const head = nominal === start ? lead : eventWord(parts[nominal], consumed);
  if (head === undefined) return undefined;
  let phrase = head;
  let best: EventTimingExpression | undefined;
  const limit = Math.min(endExclusive, nominal + MAX_EVENT_TIMING_EXPRESSION_PARTS - 1);
  for (let i = nominal + 1; i < limit && fixedEventPrefixes.has(phrase); i++) {
    const next = eventWord(parts[i], consumed);
    if (next === undefined) break;
    phrase += " " + next;
    const timing = FIXED_EVENT_PHRASES.get(phrase);
    if (timing) {
      best = { timing, length: i + 1 - start };
      const ellipsis = FIXED_EVENT_NOMINAL_ELLIPSIS.get(phrase);
      if (ellipsis) best.nominalEllipsis = ellipsis;
    }
  }
  if (best) return best;
  const direct = EVENT_TIMING_TOKENS[head];
  return direct ? { timing: direct, length: nominal + 1 - start } : undefined;
}

export function eventTimingExpressionAt(
  tokens: readonly LexToken[], start: number, consumed?: ReadonlySet<number>, limit = tokens.length
): EventTimingExpression | undefined {
  return resolveEventTimingExpression(tokens, start, limit, consumed);
}

/** Realize the existing meal lexicon's instruction wording and translations.
 * Typed qualification and offset scope remain with the HPSG construction. */
export function mealInstructionWording(
  events: readonly EventTiming[], sourceText: string
): { text: string; i18n?: Record<string, string> } {
  const i18n: Record<string, string> = {};
  for (const provider of registeredInstructionActionLocaleAdapters()) {
    const locale = provider.locale;
    const descriptions: string[] = [];
    for (const event of events) {
      for (const [relation, values] of MEAL_TIMING_BY_RELATION) {
        for (const [anchor, value] of values) {
          if (value !== event) continue;
          const kind = relation === "before" ? AdviceRelation.Before :
            relation === "after" ? AdviceRelation.After : AdviceRelation.With;
          descriptions.push(joinLocalizedTokens(locale, [
            localizeAdviceRelation(kind, locale), localizedTimeArgument(anchor, locale)
          ]));
        }
      }
    }
    if (descriptions.length) {
      const defaultText = descriptions.join(", ");
      i18n[locale] = provider.mealInstruction?.(events, defaultText) ?? defaultText;
    }
  }
  return { text: i18n.en ?? sourceText, ...(Object.keys(i18n).length ? { i18n } : {}) };
}

export const SLEEP_EVENT_ALIASES = setOf(source.sleepEventAliases);
export const WAKE_EVENT_ALIASES = setOf(source.wakeEventAliases);
export const FOOD_EVENT_ALIASES = setOf(source.foodEventAliases);
export const DAY_RANGE_CONNECTORS = setOf(source.dayRangeConnectors);
/** Typed calendar-month day nouns; prefix + numeric range + monthly daughter. */
export const CALENDAR_MONTH_DAY_FRAMES = source.calendarMonthDayFrames;

export const RANGE_CONNECTORS = setOf(source.rangeConnectors);
export const RANGE_HEAD_CONNECTORS = new Map<string, string>(objectEntries(source.rangeHeadConnectors));
export const DURATION_LEAD_TOKENS = getAdviceRelationCanonicalSetByGrammarFeature("durationLead");
/** Temporal quantity governors bound their own nominal, independently of course admission. */
export const DURATION_ARGUMENT_LEAD_TOKENS = getAdviceRelationCanonicalSetByGrammarFeature("includeDuration");

// Pre-compiled regex patterns to avoid allocation on each call
const COMPACT_FREQUENCY_RE = /^([0-9]+(?:\.[0-9]+)?)(?:[-–—]([0-9]+(?:\.[0-9]+)?))?x\/([^\s/]+)$/iu;
const COMPACT_INTERVAL_RE = /^q([0-9]+(?:\.[0-9]+)?)(?:[-–—]([0-9]+(?:\.[0-9]+)?))?([a-z]+)$/iu;
const COMPACT_DURATION_RE = /^([a-z]+)([0-9]+(?:\.[0-9]+)?)([a-z]+)$/u;

/** Compact count-per-period notation, distinct from a compound dose unit.
 * Canonical lexer aliases and the schedule rule use this same lexical fact. */
export function compactFrequencyParts(surface: string): {
  frequency: number; frequencyMax?: number; unitSurface: string;
} | undefined {
  const match = COMPACT_FREQUENCY_RE.exec(surface);
  const unitSurface = match?.[3].toLowerCase();
  return match && unitSurface && INTERVAL_UNIT_TOKENS_DATA.has(unitSurface) ? {
    frequency: Number(match[1]),
    ...(match[2] === undefined ? {} : { frequencyMax: Number(match[2]) }), unitSurface
  } : undefined;
}

/** Complete compact interval token shared by grammar and timing preview.
 * Consumers retain the existing unit admission and cadence normalization. */
export function compactIntervalParts(surface: string): {
  period: number;
  periodMax?: number;
  unitSurface: string;
} | undefined {
  const match = COMPACT_INTERVAL_RE.exec(surface);
  return match ? {
    period: Number(match[1]),
    ...(match[2] === undefined ? {} : { periodMax: Number(match[2]) }),
    unitSurface: match[3].toLowerCase()
  } : undefined;
}

/** Shared source-lexical reading of an unspaced headed duration NP.
 * HPSG schedule and procedural action grammar consume the same daughter.
 * No semantic meaning is assigned until each consumer licenses the unit. */
export function compactDurationParts(surface: string): {
  value: number;
  unitSurface: string;
} | undefined {
  const match = surface.toLowerCase().match(COMPACT_DURATION_RE);
  if (!match || !DURATION_LEAD_TOKENS.has(match[1])) return undefined;
  const value = Number(match[2]);
  return Number.isFinite(value) && value > 0
    ? { value, unitSurface: match[3] }
    : undefined;
}
export const EVENT_OFFSET_MINIMUM_LEAD_SEQUENCES =
  (source.eventOffsetMinimumLeadSequences ?? []).map((parts) => [...parts]);
export const EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES =
  (source.eventOffsetMaximumLeadSequences ?? []).map((parts) => [...parts]);
export const EVENT_OFFSET_FRACTIONS = new Map<string, number>(
  numberEntries(source.eventOffsetFractions ?? {})
);
export const RELATIVE_INTERVAL_TRAILING_RELATIONS = new Map<string, AdviceRelation>(
  stringEntries(source.relativeIntervalTrailingRelations as Record<string, string>)
    .map(([surface, relation]) => [surface, relation as AdviceRelation])
);
export const EVENT_OFFSET_ARTICLES = setOf(source.eventOffsetArticles ?? []);

export const INSTRUCTION_LEADING_SEPARATORS = setOf(source.instructionLeadingSeparators);
export const INSTRUCTION_START_WORDS = new Set([
  ...source.instructionStartWords,
  ...getAdviceRelationCanonicalSetByGrammarFeature("instructionStart")
]);
export const POSITIVE_DIRECTIVE_MARKERS = setOf(source.positiveDirectiveMarkers);
export const ACTION_DIRECTIVE_SUBJECTS = setOf(source.actionDirectiveSubjects);
const actionDirectivePrefixes = source.actionDirectivePrefixes.map((prefix) => ({
  parts: prefix.parts as readonly string[],
  polarity: prefix.polarity as AdvicePolarity | undefined,
  modality: prefix.modality as AdviceModality | undefined,
  force: prefix.force as AdviceForce | undefined,
  requiresDirectiveBoundary: prefix.requiresDirectiveBoundary === true,
  requiresCoordination: prefix.requiresCoordination === true,
  complement: prefix.complement as "activity" | "contact-clause" | undefined
}));
export const DIRECTIVES_BY_FIRST = byFirstToken(actionDirectivePrefixes, prefix => prefix.parts[0]);
export const ACTION_DIRECTIVE_PREFIXES = actionDirectivePrefixes.filter(prefix => !prefix.requiresCoordination);
type DirectiveSuffix = {
  next?: Map<string, DirectiveSuffix>;
  ordinal?: number;
};
let directiveSuffix: DirectiveSuffix | undefined;

function directiveSuffixIndex(): DirectiveSuffix {
  if (directiveSuffix) return directiveSuffix;
  const root: DirectiveSuffix = {};
  for (let ordinal = 0; ordinal < ACTION_DIRECTIVE_PREFIXES.length; ordinal++) {
    const { parts } = ACTION_DIRECTIVE_PREFIXES[ordinal];
    let node = root;
    for (let i = parts.length - 1; i >= 0; i--) {
      const children = node.next ??= new Map();
      let next = children.get(parts[i]);
      if (!next) children.set(parts[i], next = {});
      node = next;
    }
    node.ordinal ??= ordinal;
  }
  return directiveSuffix = root;
}

/** Read only the registered suffixes ending at the actual directive head.
 * A nearer or longer match must not outrank an earlier declared prefix. */
export function guardConsequentPrefixAt(tokens: PhaseList<LexToken>, head: number, minimumSource: number,
    trailing?: PhaseList<LexToken>) {
  const tokenAt = (index: number): LexToken | undefined => {
    let source = index < tokens.length ? tokens : trailing;
    if (index >= tokens.length) index -= tokens.length;
    if (!source || index < 0 || index >= source.length) return;
    while (source instanceof JoinedVector) {
      if (index < source.left.length) source = source.left;
      else { index -= source.left.length; source = source.right; }
    }
    return source[index];
  };
  let start = head, best = Infinity;
  let node: DirectiveSuffix | undefined = head > 0 ? directiveSuffixIndex() : undefined;
  for (let i = head - 1; node?.next && i >= 0; i--) {
    const token = tokenAt(i);
    if (!token) break;
    node = node.next.get(normalizeTokenLower(token));
    if (node?.ordinal !== undefined && node.ordinal < best && token.sourceStart >= minimumSource) {
      best = node.ordinal; start = i;
    }
  }
  let previous = start > 0 ? tokenAt(start - 1) : undefined;
  if (previous && previous.sourceStart >= minimumSource &&
      ACTION_DIRECTIVE_SUBJECTS.has(normalizeTokenLower(previous))) {
    start--;
    previous = start > 0 ? tokenAt(start - 1) : undefined;
  }
  if (previous && previous.sourceStart >= minimumSource &&
      ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(previous))) start--;
  const prefix = ACTION_DIRECTIVE_PREFIXES[best];
  return { start, prefix, explicitConsequent: Boolean(prefix && !prefix.polarity && !prefix.modality && !prefix.force) };
}

/** Additional negative prefixes are licensed only after an existing coordination connector. */
export const ACTION_COORDINATED_DIRECTIVE_PREFIXES = actionDirectivePrefixes;
export const NEGATIVE_ACTION_DIRECTIVE_LEADS = new Set(ACTION_DIRECTIVE_PREFIXES
  .filter(prefix => prefix.polarity === AdvicePolarity.Negate && prefix.complement !== "activity")
  .map(prefix => prefix.parts[0]));
export const ACTION_COORDINATION_CONNECTORS = setOf([
  ...source.actionCoordinationConnectors, ...Object.keys(source.actionCoordinationConnectorAliases)
]);
/** Negative list linkers cannot open a choice of independent administrations. */
export const NEGATIVE_COORDINATION_MARKERS = setOf(source.negativeCoordinationMarkers);
/** Closed-class contrast that connects two instructions, not a new action. */
export const ACTION_DISCOURSE_CONNECTORS = setOf(source.actionDiscourseConnectors);
/** Compositional phrasal sequencers; single-token THEN remains the relation lexicon's authority. */
export const TRAILING_PHASE_RELATION_ADVERBS = setOf(source.trailingPhaseRelationAdverbs);
export const REGIMEN_SEQUENCE_CONNECTOR_PHRASES: readonly (readonly string[])[] =
  source.regimenSequenceConnectorPhrases
    .map(parts => [...parts])
    .sort((left, right) => right.length - left.length);
const PHRASE_SEQUENCERS_BY_FIRST = new Map<string, Array<readonly string[]>>();
for (const parts of REGIMEN_SEQUENCE_CONNECTOR_PHRASES) {
  const bucket = PHRASE_SEQUENCERS_BY_FIRST.get(parts[0]) ?? [];
  bucket.push(parts);
  PHRASE_SEQUENCERS_BY_FIRST.set(parts[0], bucket);
}

/** Source-backed sequence marker shared by clause and course constructions.
 * @param tokens Existing normalized lexical stream.
 * @param start Candidate marker head; no search beyond its licensed phrase.
 */
function sequenceLexeme(token: LexToken | undefined): string {
  if (!token) return "";
  const text = token.canonical ?? token.lower;
  return text && (".,;:".indexOf(text[0]) >= 0 || ".,;:".indexOf(text[text.length - 1]) >= 0)
    ? text.replace(/^[.,;:]+|[.,;:]+$/g, "") : text;
}

export function sequenceConnectorEnd(tokens: readonly LexToken[], start: number): number | undefined {
  const initial = sequenceLexeme(tokens[start]);
  // "for [the] next week" is a bounded course, not a new regimen phase.
  // Keep bare "next week" as an explicit subsequent-phase connector.
  if (initial === "next" && sequenceLexeme(tokens[start + 1]) === "week") {
    const before = sequenceLexeme(tokens[start - 1]);
    const durationLead = before === "the" ? start - 2 : start - 1;
    if (DURATION_LEAD_TOKENS.has(sequenceLexeme(tokens[durationLead]))) return undefined;
  }
  if (ACTION_SEQUENCE_MARKERS.has(initial)) return start + 1;
  const canonicalCandidates = PHRASE_SEQUENCERS_BY_FIRST.get(initial);
  const surface = tokens[start]?.lower;
  const surfaceCandidates = surface && surface !== initial
    ? PHRASE_SEQUENCERS_BY_FIRST.get(surface) : undefined;
  if (!canonicalCandidates && !surfaceCandidates) return undefined;
  const matched = (parts: readonly string[]) => parts.every((part, offset) => {
    const token = tokens[start + offset];
    return token && (part === sequenceLexeme(token) || part === token.lower);
  });
  for (const parts of canonicalCandidates ?? []) if (matched(parts)) return start + parts.length;
  for (const parts of surfaceCandidates ?? []) if (matched(parts)) return start + parts.length;
  return undefined;
}

/** Count nouns select whole treatment cycles rather than doses or days. */
export const CYCLE_COUNT_HEADS = setOf(source.cycleCountHeads);

/** Cheap source-lexical gate for typed treatment-relative phase onsets. */
export const TREATMENT_PERIOD_START_LEADS = setOf(source.treatmentPeriodStartLeads);
export const RELATIVE_TIME_END_LEADS = setOf(source.relativeTimeEndLeads);
export const NEXT_DAY_PHRASES = source.nextDayPhrases;
export const NEXT_DAY_MODIFIERS = setOf(source.nextDayModifiers);
export const NEXT_DAY_HEADS = setOf(source.nextDayHeads);
export const NEXT_DAY_PREPOSITIONS = setOf(source.nextDayPrepositions);
export const NEXT_DAY_START_LEADS = setOf(source.nextDayStartLeads);
/** Diagnostic names of the lexical timing productions. */
export const NEXT_DAY_SCHEDULE_RULE = "hpsg.lex.schedule.nextDay";
export const NEXT_DAY_ONSET_RULE = "hpsg.lex.schedule.nextDay.onset";
export const PAIRED_REPEATED_DURATION_RULE = "hpsg.lex.schedule.duration.pairedRepeated";
export const FIXED_CLOCK_DAYPART_QUALIFICATION_RULE = "hpsg.cx.schedule.fixed-clock-daypart-qualification";
export const ACTION_COORDINATION_CONNECTOR_I18N = source.actionCoordinationConnectorI18n as
  Record<string, Record<string, string>>;
/** Disjunction is alternative administration, never conjunctive dose sharing.
 * The lexicon owns the connective meaning; regimen constructions consume the
 * resulting typed distinction without rematching arbitrary instruction text.
 */
function coordinationSurfaceSet(canonical: string, defaults: readonly string[]): Set<string> {
  const result = new Set(defaults);
  const localized = ACTION_COORDINATION_CONNECTOR_I18N[canonical];
  if (localized) {
    for (const locale in localized) {
      if (Object.prototype.hasOwnProperty.call(localized, locale))
        result.add(localized[locale]);
    }
  }
  for (const alias in fixedLexicalActionCoordinationConnectorAliases) {
    if (fixedLexicalActionCoordinationConnectorAliases[alias as keyof typeof fixedLexicalActionCoordinationConnectorAliases] === canonical)
      result.add(alias);
  }
  return result;
}
const CONJUNCTIVE_COORDINATION_SURFACES = coordinationSurfaceSet("and", ["and"]);
const DISJUNCTIVE_COORDINATION_SURFACES = coordinationSurfaceSet("or", ["or", "and/or"]);
export function coordinationConnectorKind(surface: string):
  "conjunction" | "disjunction" | "unknown" {
  const normalized = surface.trim().replace(/^[,;]+|[,;]+$/gu, "").trim().replace(/\s+/gu, " ").toLowerCase();
  if (DISJUNCTIVE_COORDINATION_SURFACES.has(normalized)) return "disjunction";
  if (CONJUNCTIVE_COORDINATION_SURFACES.has(normalized)) return "conjunction";
  return "unknown";
}
export const ACTION_SEQUENCE_RELATION_TOKENS = ACTION_SEQUENCE_RELATION_SURFACES;
export const COURSE_DURATION_UNITS = setOf(source.courseDurationUnits);
export const INSTRUCTION_DURATION_UNITS = new Map<string, string>(
  stringEntries(source.instructionDurationUnits)
);
export const INSTRUCTION_DURATION_APPROXIMATION_LEADS = setOf(
  source.instructionDurationApproximationLeads
);
export const INSTRUCTION_QUANTITY_UNIT_LABELS = instructionQuantityUnitLabelMap(
  source.instructionQuantityUnitLabels as Record<string, InstructionQuantityUnitLabel>
);
export const FREE_TEXT_DIRECTIVE_STARTS = new Set([
  ...source.freeTextDirectiveStarts,
  ...getAdviceRelationCanonicalSetByGrammarFeature("freeTextDirectiveStart")
]);
export const CONDITIONAL_INSTRUCTION_EXCLUSIVE_LEADS =
  getAdviceRelationCanonicalSetByGrammarFeature("conditionalInstructionExclusive");
export const ALTERNATE_EVENT_CADENCES = (source.alternateEventCadences ?? [])
  .map((entry) => ({
    parts: [...entry.parts],
    when: EventTiming[entry.when as keyof typeof EventTiming],
    period: entry.period,
    periodUnit: entry.periodUnit
  }))
  .filter((entry): entry is { parts: string[]; when: EventTiming; period: number; periodUnit: string } =>
    Boolean(entry.when && entry.parts.length && entry.period > 0)
  )
  .sort((left, right) => right.parts.length - left.parts.length);

/** Day-membership adjuncts around registered activity nouns; never calendar inference. */
export const ACTIVITY_DAY_ADJUNCTS = source.activityDayAdjuncts;

export const ADMINISTRATION_WINDOW_INSTRUCTIONS = (source.administrationWindowInstructions ?? [])
  .map((entry) => ({
    parts: [...entry.parts],
    text: entry.text,
    offsetOnly: (entry as { offsetOnly?: boolean }).offsetOnly === true,
    i18n: entry.i18n ? { ...entry.i18n } : undefined,
    relation: entry.relation as "before" | "after" | undefined,
    activity: entry.activity as string | undefined,
    eventWindow: (
      (entry as { when?: keyof typeof EventTiming }).when &&
      (entry as { windowEnd?: keyof typeof EventTiming }).windowEnd
    ) ? {
      start: EventTiming[(entry as { when: keyof typeof EventTiming }).when],
      end: EventTiming[(entry as { windowEnd: keyof typeof EventTiming }).windowEnd]
    } : undefined
  }))
  .sort((left, right) => right.parts.length - left.parts.length);
export const SITE_TRAILING_INSTRUCTION_WORDS = setOf(source.siteTrailingInstructionWords);
export const WORKFLOW_CONTINUATION_LICENSES = setOf(source.workflowContinuationLicenses);
export const WORKFLOW_ACTION_RELATION_LEADS =
  getAdviceRelationCanonicalSetByGrammarFeature("workflowActionLead");
export const AS_NEEDED_LEAD_PHRASES = setOf(source.asNeededLeadPhrases);
export const PRN_BREAKING_COORDINATORS = setOf(source.prnBreakingCoordinators);
export const SYMPTOM_ADJUSTMENT_LEADS = setOf(source.symptomAdjustmentLeads);
export const SYMPTOM_ADJUSTMENT_CONNECTORS = setOf(source.symptomAdjustmentConnectors);
export const SYMPTOM_ADJUSTMENT_PATIENT_INSTRUCTION_LEADS = setOf(
  source.symptomAdjustmentPatientInstructionLeads
);

export const EYE_SITE_ABBREVIATIONS = setOf(source.eyeSiteAbbreviations);
export const NON_OCULAR_DOSE_UNITS = setOf(source.nonOcularDoseUnits);
export const OCULAR_ROUTE_CODES = routeCodeSet(source.ocularRouteCodes);
export const HARD_SEGMENT_BOUNDARY_TOKENS = setOf(source.hardSegmentBoundaryTokens);
export const CLAUSE_LEAD_WORDS = setOf(source.clauseLeadWords);
export const LATERAL_MODIFIER_WORDS = setOf(source.lateralModifierWords);

/** Explicit temporal construction vocabulary; no medication or specialty-specific dispatch. */

/** Declarative surface vocabulary for calendar-date relations for typed calendar constituents. */
export const TEMPORAL_DATE_RELATION_SOURCES = source.temporalDateRelations;

export const TEMPORAL_RELATION_LEAD_WORDS = setOf(source.temporalRelationLeadWords);

export const OPEN_ENDED_MARKERS = source.openEndedMarkers as readonly { parts: readonly string[]; requiresStartRelation?: boolean; excludedPredecessors?: readonly string[] }[];

const COURSE_CONTINUATION_DURATION_HEADS = setOf(source.courseContinuationDurationHeads);

/** Resolve the duration-complement sense of a polysemous continuation head.
 * A physical attachment still requires its object and is not licensed by this
 * time-quantity valence. One source constituent is shared by action sense
 * selection and the HPSG schedule lexicon, avoiding competing ownership.
 * @param tokens Source-preserving normalized lexical tokens.
 * @param start Candidate head; never searches later unrelated text.
 * @param limit Exclusive constituent boundary.
 * @returns Complete duration daughter, or undefined for an object/negated sense.
 */
export function courseContinuationDurationAt(
  tokens: readonly Pick<LexToken, "lower" | "canonical" | "kind" | "value">[],
  start: number,
  limit = tokens.length
): { end: number; value: number; unit: FhirPeriodUnit } | undefined {
  const head = tokens[start];
  if (!head || start >= limit || !COURSE_CONTINUATION_DURATION_HEADS.has(head.lower)) return undefined;
  const normalized = (index: number) => tokens[index]?.canonical ?? tokens[index]?.lower ?? "";
  if (ACTION_DIRECTIVE_PREFIXES.some(prefix => prefix.polarity === AdvicePolarity.Negate &&
      start >= prefix.parts.length && prefix.parts.every((part, index) =>
        normalized(start - prefix.parts.length + index) === part))) return undefined;
  let cursor = start + 1;
  if (cursor < limit && OCCURRENCE_COUNT_MODIFIERS.has(normalized(cursor))) cursor++;
  if (cursor + 1 >= limit) return undefined;
  const cardinal = tokens[cursor];
  const value = cardinal?.kind === LexKind.Number ? cardinal.value :
    FREQUENCY_NUMBER_WORDS_DATA[normalized(cursor)];
  const label = INTERVAL_UNIT_TOKENS_DATA.get(normalized(cursor + 1));
  const unit = label ? FhirPeriodUnit[label as keyof typeof FhirPeriodUnit] : undefined;
  return value !== undefined && Number.isFinite(value) && value > 0 && unit
    ? { end: cursor + 2, value, unit } : undefined;
}

/** One range daughter shared by ordinary doses and dimensional quantities. */
export function doseRangeNumberAt(
  tokens: readonly LexToken[], start: number, limit: number, allowMillion = true,
  wordValue?: (token: LexToken) => number | undefined
) {
  const token = tokens[start];
  if (!token || start >= limit) return undefined;
  let low: number, high: number, numericIndex: number;
  let lowerHasMultiplier = false;
  if (token.kind === LexKind.NumberRange && token.low !== undefined && token.high !== undefined) {
    low = token.low;
    high = token.high;
    numericIndex = start;
  } else {
    const pairedConnector = token.kind === LexKind.Number
      ? undefined : RANGE_HEAD_CONNECTORS.get(token.canonical ?? token.lower);
    const lowIndex = pairedConnector ? start + 1 : start;
    const lowToken = tokens[lowIndex];
    const lowValue = lowToken?.kind === LexKind.Number ? lowToken.value
      : lowToken && (wordValue ? wordValue(lowToken) : DOSE_NUMBER_WORDS.get(lowToken.canonical ?? lowToken.lower) ??
          DOSE_FRACTION_WORDS.get(lowToken.canonical ?? lowToken.lower));
    if (lowIndex >= limit || lowValue === undefined) return undefined;
    const lowerNumber = additiveDoseNumberAt(tokens, lowIndex, limit, lowValue, allowMillion) ??
      fractionalDoseNumberAt(tokens, lowIndex, limit, lowValue, allowMillion) ??
      (allowMillion ? millionDoseNumberAt(tokens, lowIndex, limit, lowValue) : undefined);
    const connectorIndex = (lowerNumber?.numericIndex ?? lowIndex) + 1;
    const connector = tokens[connectorIndex];
    if (connectorIndex + 1 >= limit || !connector || (pairedConnector
        ? (connector.canonical ?? connector.lower) !== pairedConnector
        : !RANGE_CONNECTORS.has(connector.canonical ?? connector.lower))) return undefined;
    const highToken = tokens[connectorIndex + 1];
    const highValue = highToken?.kind === LexKind.Number ? highToken.value
      : highToken && (wordValue ? wordValue(highToken) : DOSE_NUMBER_WORDS.get(highToken.canonical ?? highToken.lower) ??
          DOSE_FRACTION_WORDS.get(highToken.canonical ?? highToken.lower));
    if (highValue === undefined) return undefined;
    const highIndex = connectorIndex + 1;
    // The same complete fractional daughter owns either endpoint. Leave the
    // final multiplier for the shared-range scope below.
    const upperNumber = additiveDoseNumberAt(tokens, highIndex, limit, highValue, false) ??
      fractionalDoseNumberAt(tokens, highIndex, limit, highValue, false);
    low = lowerNumber?.value ?? lowValue;
    const lowerEnd = lowerNumber && tokens[lowerNumber.numericIndex];
    lowerHasMultiplier = Boolean(allowMillion && lowerEnd &&
      MILLION_DOSE_MULTIPLIER_TOKENS.has(lowerEnd.canonical ?? lowerEnd.lower));
    high = upperNumber?.value ?? highValue;
    numericIndex = upperNumber?.numericIndex ?? highIndex;
  }
  const multiplier = allowMillion ? millionDoseNumberAt(tokens, numericIndex, limit, high) : undefined;
  if (multiplier) {
    // Share the multiplier only while preserving ordered bounds. A larger
    // authored lower endpoint already has its full magnitude.
    if (!lowerHasMultiplier && low <= high) low *= 1_000_000;
    high = multiplier.value;
    numericIndex = multiplier.numericIndex;
  }
  if (high < low) return undefined;
  return { range: { low, high }, numericIndex };
}

/** Authored comparative dose NPs. Only complete number+medication-unit
 * constituents are licensed; "about 3 weeks" stays temporal, and no
 * second text-level dose parser runs after HPSG.
 */
type DoseComparator = "<" | "<=" | ">" | ">=" | "~";
export const DOSE_COMPARATOR_PREFIXES = new Map<string, Array<{
  words: readonly string[];
  comparator: DoseComparator;
}>>();
for (const comparator of Object.keys(source.doseComparatorWordings) as DoseComparator[]) {
  for (const words of source.doseComparatorWordings[comparator]) {
    const candidates = DOSE_COMPARATOR_PREFIXES.get(words[0]) ?? [];
    candidates.push({ words, comparator });
    DOSE_COMPARATOR_PREFIXES.set(words[0], candidates);
  }
}
export const DOSE_COMPARATOR_SYMBOLS =
  source.doseComparatorSymbols as Record<string, DoseComparator>;

/** Shared WHOLE + connector + optional article + fraction head. The
 * caller still owns its medication unit; this cannot swallow two independently
 * unit-bearing coordinated doses. Returns the last number token it owns. */
export function additiveDoseNumberAt(
  tokens: readonly LexToken[], start: number, limit: number, whole: number, allowMillion = true
): { value: number; numericIndex: number } | undefined {
  return additiveDoseContinuationAt(tokens, start + 1, limit, whole, allowMillion);
}

/** The connector and fractional part can also continue a compact range. */
export function additiveDoseContinuationAt(
  tokens: readonly LexToken[], start: number, limit: number, whole: number, allowMillion: boolean
): { value: number; numericIndex: number } | undefined {
  const connector = start < limit ? tokens[start] : undefined;
  if (!Number.isInteger(whole) || whole <= 0 || !connector ||
      !DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(connector.canonical ?? connector.lower)) return undefined;
  let cursor = start + 1;
  const article = cursor < limit ? tokens[cursor] : undefined;
  if (article && DOSE_FRACTION_ARTICLES.has(article.canonical ?? article.lower)) cursor++;
  const token = cursor < limit ? tokens[cursor] : undefined;
  if (!token) return undefined;
  const word = token.canonical ?? token.lower;
  let fraction = DOSE_FRACTION_WORDS.get(word);
  const numeric = token.kind === LexKind.Number ? token.value : DOSE_NUMBER_WORDS.get(word);
  if (fraction === undefined && numeric !== undefined) {
    if (numeric > 0 && numeric < 1) fraction = numeric;
    else {
      const denominator = cursor + 1 < limit ? tokens[cursor + 1] : undefined;
      const factor = denominator && DOSE_FRACTION_DENOMINATOR_WORDS.get(
        denominator.canonical ?? denominator.lower);
      if (factor !== undefined) { fraction = numeric * factor; cursor++; }
    }
  }
  if (fraction === undefined || fraction <= 0 || fraction >= 1) return undefined;
  const amount = whole + fraction;
  // Both plain and comparator-qualified mixed numbers can be scaled:
  // 'two and a half million units' is 2,500,000 units, not 0.5 or 2.5.
  return (allowMillion ? millionDoseNumberAt(tokens, cursor, limit, amount) : undefined) ??
    { value: amount, numericIndex: cursor };
}

/** A million is a numeric multiplier, never a medication unit.
 * Shared by exact/comparative scalar and dimensional quantities. Source
 * position advances past a separately spelled multiplier only when present. */
export function millionDoseNumberAt(
  tokens: readonly LexToken[], start: number, limit: number, value: number
): { value: number; numericIndex: number } | undefined {
  let index = start + 1;
  let next = index < limit ? tokens[index] : undefined;
  // Fractional multipliers share the quantity's optional partitive/article:
  // "half a million" and "three quarters of a million" own the same scale.
  if (value > 0 && value < 1) {
    for (let count = 0; count < 2 && next &&
        DOSE_UNIT_CONNECTORS.has(next.canonical ?? next.lower); count++)
      next = ++index < limit ? tokens[index] : undefined;
  }
  // Most doses have no multiplier. Avoid allocating a placeholder result
  // for every routine '1 tab' token on the phone parsing hot path.
  return next && MILLION_DOSE_MULTIPLIER_TOKENS.has(next.canonical ?? next.lower)
    ? { value: value * 1_000_000, numericIndex: index }
    : undefined;
}

/** Numeric source token with an attached unit, e.g. 0.1mcg/kg.
 * A prefix comparator is optional and remains owned by its outer lexeme.
 * This is a bounded token form, never a second whole-SIG parser. */
export function attachedNumberUnitAt(lower: string):
  { value: number; rawUnit: string } | undefined {
  if (!/^(?:\d|\.)/u.test(lower)) return undefined;
  const matched = lower.match(/^((?:\d+(?:\.\d+)?|\.\d+))([a-zμµ]+(?:\/(?:\d*\.\d+[a-z]*|[a-z0-9]+))*)$/u);
  return matched ? { value: Number(matched[1]), rawUnit: matched[2] } : undefined;
}

/** A compact million suffix shares the attached-numeral decimal shape.
 * The leading decimal point is numeric evidence, never punctuation. */
export function compactMillionDoseNumber(lower: string): number | undefined {
  const match = /^((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))m$/u.exec(lower);
  return match ? Number(match[1]) * 1_000_000 : undefined;
}

/** A denominator word belongs to the numeric head before its unit connector. */
export function fractionalDoseNumberAt(
  tokens: readonly LexToken[], start: number, limit: number, value: number, allowMillion = true
): { value: number; numericIndex: number } | undefined {
  const denominator = start + 1 < limit ? tokens[start + 1] : undefined;
  const fraction = denominator && DOSE_FRACTION_DENOMINATOR_WORDS.get(
    denominator.canonical ?? denominator.lower);
  if (fraction === undefined) return undefined;
  const amount = value * fraction, numericIndex = start + 1;
  return (allowMillion ? millionDoseNumberAt(tokens, numericIndex, limit, amount) : undefined) ??
    { value: amount, numericIndex };
}

/** One bounded quantity-prefix lexeme shared by scalar and dimensional
 * rules. It identifies source tokens; it does not assign a unit or dose.
 * Duration daughters disable medication scaling so m remains their unit. */
/** Select the registered comparison prefix before its complete numeric daughter. */
export function doseComparatorPrefixAt(
  tokens: readonly LexToken[], start: number, limit: number, lower: string
): { comparator: "<" | "<=" | ">" | ">=" | "~"; numericIndex: number } | undefined {
  let comparator = DOSE_COMPARATOR_SYMBOLS[lower];
  let prefixLength = comparator ? 1 : 0;
  if (!comparator) for (const candidate of DOSE_COMPARATOR_PREFIXES.get(lower) ?? []) {
    if (candidate.words.length <= prefixLength || start + candidate.words.length >= limit) continue;
    if (candidate.words.every((part, index) => {
      const token = tokens[start + index];
      return token && (token.canonical ?? token.lower) === part;
    })) {
      comparator = candidate.comparator;
      prefixLength = candidate.words.length;
    }
  }
  if (!comparator) return undefined;
  let numericIndex = start + prefixLength;
  // A dotted approximation is one lexical qualifier (e.g. "approx. 5 mg").
  if (comparator === "~" && tokens[numericIndex]?.kind === LexKind.Separator &&
      tokens[numericIndex].original === ".") numericIndex++;
  return numericIndex < limit ? { comparator, numericIndex } : undefined;
}

export function doseComparatorNumberAt(
  tokens: readonly LexToken[], start: number, limit: number, lower: string, allowMillion = true
): { comparator: "<" | "<=" | ">" | ">=" | "~";
  value: number; numericIndex: number; rawUnit?: string } | undefined {
  if (!DOSE_COMPARATOR_PREFIXES.has(lower) &&
      !DOSE_COMPARATOR_SYMBOLS[lower] && !/^[~≈<>≥≤]/u.test(lower)) return undefined;
  const glued = lower.match(/^(~|≈|>=|≥|<=|≤|>|<)((?:\d+\/\d+|\d+(?:\.\d+)?|\.\d+))([a-zμµ]+(?:\/(?:\d*\.\d+[a-z]*|[a-z0-9]+))*)?$/u);
  if (glued) {
    const slash = glued[2].indexOf("/");
    const value = slash < 0 ? Number(glued[2]) :
      Number(glued[2].slice(0, slash)) / Number(glued[2].slice(slash + 1));
    // Never turn '≤1/0' into an infinite dose or numeric advice.
    if (!Number.isFinite(value)) return undefined;
    const compactMillion = allowMillion && glued[3] === "m";
    const million = compactMillion
      ? { value: value * 1_000_000, numericIndex: start }
      : glued[3] || !allowMillion ? undefined : millionDoseNumberAt(tokens, start, limit, value);
    const mixed = !glued[3] && !million
      ? additiveDoseNumberAt(tokens, start, limit, value, allowMillion) : undefined;
    const fraction = !glued[3] && !million && !mixed
      ? fractionalDoseNumberAt(tokens, start, limit, value, allowMillion) : undefined;
    return { comparator: DOSE_COMPARATOR_SYMBOLS[glued[1]],
      value: million?.value ?? mixed?.value ?? fraction?.value ?? value,
      numericIndex: million?.numericIndex ?? mixed?.numericIndex ?? fraction?.numericIndex ?? start,
      ...(glued[3] && !compactMillion ? { rawUnit: glued[3] } : {}) };
  }
  const prefix = doseComparatorPrefixAt(tokens, start, limit, lower);
  if (!prefix) return undefined;
  const { comparator, numericIndex } = prefix;
  const token = numericIndex < limit ? tokens[numericIndex] : undefined;
  if (!token) return undefined;
  const word = token.canonical ?? token.lower;
  const attached = token.kind !== LexKind.Number ? attachedNumberUnitAt(word) : undefined;
  let value = token.kind === LexKind.Number ? token.value :
    attached?.value ?? DOSE_NUMBER_WORDS.get(word) ?? DOSE_FRACTION_WORDS.get(word);
  const embeddedMillion = allowMillion ? compactMillionDoseNumber(word) : undefined;
  // The million suffix belongs to the numeric head, not the unit slot.
  if (embeddedMillion !== undefined) return { comparator, value: embeddedMillion, numericIndex };
  if (value === undefined) return undefined;
  if (attached) return { comparator, value, numericIndex, rawUnit: attached.rawUnit };
  const million = allowMillion ? millionDoseNumberAt(tokens, numericIndex, limit, value) : undefined;
  if (million) return { comparator, ...million };
  const mixed = additiveDoseNumberAt(tokens, numericIndex, limit, value, allowMillion);
  if (mixed) return { comparator, ...mixed };
  // The existing fraction vocabulary also licenses "a quarter" or
  // "two thirds". Keep those tokens within the qualified quantity head.
  const fraction = fractionalDoseNumberAt(tokens, numericIndex, limit, value, allowMillion);
  return { comparator, ...(fraction ?? { value, numericIndex }) };
}

// Lexical spelling changes create new tokens; consumed instances are immutable.
const normalizedTokenLowerCache = new WeakMap<LexToken, string>();

export function normalizeTokenLower(token: LexToken): string {
  const cached = normalizedTokenLowerCache.get(token);
  if (cached !== undefined) return cached;
  const lower = (token.canonical ?? token.lower).replace(/[{};]/g, "");
  let start = 0, end = lower.length;
  while (lower.charCodeAt(start) === 46) start++;
  while (end > start && lower.charCodeAt(end - 1) === 46) end--;
  const normalized = start === 0 && end === lower.length ? lower : lower.slice(start, end);
  normalizedTokenLowerCache.set(token, normalized);
  return normalized;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

interface ClockReading<T extends LexToken> {
  value: string;
  tokens: T[];
  secondsSpecified: boolean;
  explicitMeridiem?: true;
}

export function parseClockToken<T extends LexToken>(
  token: T | undefined,
  meridiemToken?: T | undefined
): ClockReading<T> | undefined {
  if (!token) {
    return undefined;
  }
  let lower = normalizeTokenLower(token);
  if (lower.startsWith("@")) {
    lower = lower.slice(1);
  }
  if (token.derived && token.sourceText?.includes("/") && /^[0-9]+(?:\.[0-9]+)?$/.test(lower)) {
    return undefined;
  }
  const meridiem = meridiemToken ? normalizeTokenLower(meridiemToken) : undefined;
  let hour: number;
  let minute = 0, second = "00";
  // Compact meridiem recognition belongs to the registered lexer provider.
  // This reader converts only the provider's canonical clock representation.
  const compactMeridiem = token.canonical
    ? lower.match(/^([0-9]{1,2})(?:[:.]([0-9]{2})(?::([0-9]{2}(?:\.[0-9]+)?))?)?\s*(am|pm)$/) : undefined;
  if (compactMeridiem) {
    hour = parseInt(compactMeridiem[1], 10);
    minute = compactMeridiem[2] === undefined ? 0 : parseInt(compactMeridiem[2], 10);
    second = compactMeridiem[3] ?? "00";
    if (hour < 1 || hour > 12 || minute > 59 ||
        compactMeridiem[3] !== undefined && Number(second) >= 60) {
      return undefined;
    }
    if (POST_MERIDIEM_TOKENS.has(compactMeridiem[4]) && hour !== 12) {
      hour += 12;
    }
    if (ANTE_MERIDIEM_TOKENS.has(compactMeridiem[4]) && hour === 12) {
      hour = 0;
    }
    return {
      value: `${pad2(hour)}:${pad2(minute)}:${second}`,
      tokens: [token],
      secondsSpecified: compactMeridiem[3] !== undefined, explicitMeridiem: true
    };
  }
  const clock = lower.match(/^([0-9]{1,2})[:.]([0-9]{2})(?::([0-9]{2}(?:\.[0-9]+)?))?$/);
  if (clock) {
    hour = parseInt(clock[1], 10);
    minute = parseInt(clock[2], 10);
    if (clock[3] !== undefined) {
      second = clock[3];
      if (Number(second) >= 60) return undefined;
    }
  } else if (/^[0-9]{1,2}$/.test(lower) && meridiem && MERIDIEM_TOKENS.has(meridiem)) {
    hour = parseInt(lower, 10);
  } else {
    return undefined;
  }
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute < 0 || minute > 59) {
    return undefined;
  }
  if (meridiem && MERIDIEM_TOKENS.has(meridiem)) {
    if (hour < 1 || hour > 12) {
      return undefined;
    }
    if (POST_MERIDIEM_TOKENS.has(meridiem) && hour !== 12) {
      hour += 12;
    }
    if (ANTE_MERIDIEM_TOKENS.has(meridiem) && hour === 12) {
      hour = 0;
    }
    return {
      value: `${pad2(hour)}:${pad2(minute)}:${second}`,
      tokens: [token, meridiemToken as T], explicitMeridiem: true,
      secondsSpecified: clock?.[3] !== undefined
    };
  }
  if (hour < 0 || hour > 23) {
    return undefined;
  }
  return {
    value: `${pad2(hour)}:${pad2(minute)}:${second}`,
    tokens: [token],
    secondsSpecified: clock?.[3] !== undefined
  };
}

/** The existing clock grammar together with its registered unit suffix. */
export function parseClockAt<T extends LexToken>(
  tokens: readonly T[], start: number, limit = tokens.length, consumed?: ReadonlySet<number>
): ClockReading<T> | undefined {
  if (start >= limit) return undefined;
  const token = tokens[start];
  let clock = parseClockToken(token, start + 1 < limit ? tokens[start + 1] : undefined);
  // A number needs a complete registered clock unit before its whole-hour
  // spelling and value matter. Ordinary dose numbers keep the cheap miss.
  if (!clock && token?.kind !== LexKind.Number) return undefined;
  const cursor = start + (clock?.tokens.length ?? 1);
  const suffixLength = tokens[cursor]?.clockSuffixLength;
  if (!suffixLength || !Number.isInteger(suffixLength) || suffixLength < 1 || cursor + suffixLength > limit) return clock;
  for (let index = cursor; index < cursor + suffixLength; index++)
    if (consumed?.has(tokens[index].index)) return clock;
  if (!clock) {
    const wholeHour = token.value;
    if (wholeHour === undefined || !Number.isInteger(wholeHour) || wholeHour < 0 || wholeHour > 23 ||
        !SHORT_DECIMAL.test(normalizeTokenLower(token))) return undefined;
    clock = { value: `${pad2(wholeHour)}:00:00`, tokens: [token], secondsSpecified: false };
  }
  for (let index = cursor; index < cursor + suffixLength; index++) clock.tokens.push(tokens[index]);
  return clock;
}

// The head and optional meridiem can precede any declared clock suffix.
// Bound the lexical search by the actual grammar, then require exact extent.
const maximumClockWidth = 2 + Math.max(0, ...source.clockSuffixSequences.map(parts => parts.length));
export function clockOperandStartBefore(tokens: readonly LexToken[], end: number, consumed: ReadonlySet<number>): number | undefined {
  const first = Math.max(0, end - maximumClockWidth);
  for (let start = end - 1; start >= first; start--) {
    const clock = parseClockAt(tokens, start, end, consumed);
    if (clock && start + clock.tokens.length === end &&
        clock.tokens.every(token => !consumed.has(token.index))) return start;
  }
  return undefined;
}

export function clockOperandEndsAt(tokens: readonly LexToken[], end: number, consumed: ReadonlySet<number>): boolean {
  return clockOperandStartBefore(tokens, end, consumed) !== undefined;
}

/** A final meridiem can license the preceding occurrence of a complete
 * twelve-hour opening. Keep each point's own value for non-range uses. */
export function intervalOpening<T extends LexToken>(left: ClockReading<T>, right: ClockReading<T>): ClockReading<T> {
  if (!right.explicitMeridiem || left.explicitMeridiem || left.tokens.length !== 1 ||
      /^@?0[0-9][:.]/.test(normalizeTokenLower(left.tokens[0]))) return left;
  const hour = Number(left.value.slice(0, 2));
  if (hour < 1 || hour > 12) return left;
  const endHour = Number(right.value.slice(0, 2));
  let opening = hour % 12 + (endHour >= 12 ? 12 : 0);
  // Minutes and seconds are padded. Trailing fractional zeros do not
  // imply a later instant, and the authored precision survives below.
  const tail = (clock: string) => clock.includes(".") ? clock.slice(2).replace(/\.?0+$/, "") : clock.slice(2);
  if (opening > endHour || (opening === endHour && tail(left.value) > tail(right.value)))
    opening = (opening + 12) % 24;
  return opening === hour ? left : { ...left, value: pad2(opening) + left.value.slice(2) };
}

/** The same two complete clock nominals bound a regimen interval or
 * a procedural Time. A slash, AND or OR is not a range connector. */
export function clockRangeAt<T extends LexToken>(
  tokens: readonly T[], start: number, limit = tokens.length, consumed?: ReadonlySet<number>,
  left = parseClockAt(tokens, start, limit, consumed)
) {
  if (!left) return;
  const seam = start + left.tokens.length;
  if (seam >= limit || consumed?.has(tokens[seam].index) ||
      !RANGE_CONNECTORS.has(normalizeTokenLower(tokens[seam]))) return;
  const right = parseClockAt(tokens, seam + 1, limit, consumed);
  if (!right) return;
  return { left: intervalOpening(left, right), right, end: seam + 1 + right.tokens.length };
}

/** A named event with a fixed civil time can bound an interval.
 * Outside that frame its lexical Event identity is preserved. */
function clockBoundaryAt<T extends LexToken>(tokens: readonly T[], at: number, limit: number): ClockReading<T> | undefined {
  if (at >= limit) return;
  if (EVENT_TIMING_TOKENS[normalizeTokenLower(tokens[at])] === EventTiming.Noon)
    return { value: "12:00:00", tokens: [tokens[at]], secondsSpecified: false, explicitMeridiem: true };
  return parseClockAt(tokens, at, limit);
}

/** Noon has its civil reading under a relative governor paired with
 * another governed clock. A single or configured Event stays an Event. */
export function relativeNoonAt<T extends LexToken>(
  tokens: readonly T[], at: number, limit: number, consumed?: ReadonlySet<number>
): (ClockReading<T> & { choiceStart: number; choiceEnd: number }) | undefined {
  if (at < 1 || at >= limit || EVENT_TIMING_TOKENS[normalizeTokenLower(tokens[at])] !== EventTiming.Noon) return;
  const relative = (i: number) => {
    if (i < 0 || i >= limit || consumed?.has(tokens[i].index)) return false;
    const relation = resolveActionRelationSurface(normalizeTokenLower(tokens[i]));
    return relation === AdviceRelation.Before || relation === AdviceRelation.After;
  };
  const choice = (i: number) => i >= 0 && i < limit && !consumed?.has(tokens[i].index) &&
    coordinationConnectorKind(normalizeTokenLower(tokens[i])) === "disjunction";
  if (!relative(at - 1) || consumed?.has(tokens[at].index)) return;
  if (choice(at + 1) && relative(at + 2)) {
    const next = parseClockAt(tokens, at + 3, limit, consumed);
    if (next && next.tokens.every(t => !consumed?.has(t.index)))
      return { ...clockBoundaryAt(tokens, at, limit)!, choiceStart: at - 1, choiceEnd: at + 3 + next.tokens.length };
  }
  if (choice(at - 2)) {
    const point = clockOperandStartBefore(tokens, at - 2, consumed ?? new Set<number>());
    if (point !== undefined && relative(point - 1))
      return { ...clockBoundaryAt(tokens, at, limit)!, choiceStart: point - 1, choiceEnd: at + 1 };
  }
}

/** The registered circumposition and both Clock daughters form one
 * restriction. A bare coordination has no such governor. */
export function framedClockRangeAt<T extends LexToken>(
  tokens: readonly T[], start: number, limit = tokens.length
) {
  if (start >= limit) return;
  const head = normalizeTokenLower(tokens[start]);
  if (!source.clockWindowFrames.some(frame => frame[0] === head)) return;
  const at = start + 1 + (start + 1 < limit && CLOCK_LEAD_TOKENS.has(normalizeTokenLower(tokens[start + 1])) ? 1 : 0);
  const left = clockBoundaryAt(tokens, at, limit);
  if (!left) return;
  const seam = at + left.tokens.length;
  if (seam >= limit || !source.clockWindowFrames.some(frame =>
      frame[0] === head && frame[1] === normalizeTokenLower(tokens[seam]))) return;
  const right = clockBoundaryAt(tokens, seam + 1, limit);
  if (right) return { left: intervalOpening(left, right), right, end: seam + 1 + right.tokens.length };
}

/** Adjacent interval before or after the nominal head. Its lexical identity
 * is checked by the selecting instruction, never inferred from a number. */
export function doseIntervalPositionAt<T extends LexToken>(
  tokens: readonly T[], first: number, limit: number
) {
  if (first + 3 >= limit) return;
  const point = parseClockAt(tokens, first, limit);
  if (point) {
    const interval = clockRangeAt(tokens, first, limit, undefined, point);
    if (interval && interval.end < limit)
      return { interval, at: first, head: interval.end, end: interval.end + 1 };
    return;
  }
  const after = first + 1;
  const at = after + (CLOCK_LEAD_TOKENS.has(normalizeTokenLower(tokens[after])) ? 1 : 0);
  const interval = framedClockRangeAt(tokens, at, limit) ?? clockRangeAt(tokens, at, limit);
  if (interval) return { interval, at, head: first, end: interval.end };
}

export const BODY_SITE_SPATIAL_HEADS = setOf(source.bodySiteSpatialHeads);
export const BODY_SITE_PARTITIVE_HEAD_LEMMAS: Readonly<Record<string, string>> = source.bodySitePartitiveHeadLemmas;
export const BODY_SITE_ATTRIBUTIVE_LATERALITY = new Map<string, string>(objectEntries(source.bodySiteAttributiveLaterality));


/** A declaration licenses its exact authored spelling, including contiguous
 * words. Locale segmentation can ask about the first word as well. */
export function declaredDoseUnitAt(
  context: QuantityLexicalContext, start: number, includeSingle: boolean
): { unit: string; end: number } | undefined {
  const { tokens, options } = context;
  const units = options?.unitMap;
  if (!units || !quantityTokenAvailable(context, start)) return undefined;
  let surface = "";
  let declared: { unit: string; end: number } | undefined;
  for (let end = start; quantityTokenAvailable(context, end); end++) {
    const token = tokens[end];
    if (token.kind !== LexKind.Word || end > start && tokens[end - 1].sourceEnd !== token.sourceStart) break;
    surface += token.sourceText ?? token.original;
    if (end === start && !includeSingle || !Object.prototype.hasOwnProperty.call(units, surface.toLowerCase())) continue;
    const unit = normalizeUnit(surface, options);
    if (unit) declared = { unit, end: end + 1 };
  }
  return declared;
}

export function quantityTokenAvailable(context: QuantityLexicalContext, index: number): boolean {
  const token = context.tokens[index];
  return Boolean(token && index < (context.limit ?? context.tokens.length) &&
    !context.state?.consumed.has(token.index));
}

const FREQUENCY_NUMBER_WORDS = FREQUENCY_NUMBER_WORDS_DATA;

/** Shared numeric-word inventory: clinical quantities and ordinary timing
 * interpret the same lexical number daughters, without string special cases. */
export function clinicalDurationNumber(token: Token | undefined): number | undefined {
  if (!token) return undefined;
  if (token.kind === LexKind.Number) return token.value !== undefined && token.value > 0 ? token.value : undefined;
  const word = normalizeTokenLower(token);
  const value = DOSE_NUMBER_WORDS.get(word) ?? FREQUENCY_NUMBER_WORDS[word] ?? DOSE_FRACTION_WORDS.get(word);
  return value !== undefined && value > 0 ? value : undefined;
}

/** Seconds are an existing action duration, without broadening cadence units. */
function clinicalDurationUnit(surface: string): FhirPeriodUnit | undefined {
  return mapIntervalUnit(surface) ??
    (INSTRUCTION_DURATION_UNITS.get(surface) === FhirPeriodUnit.Second ? FhirPeriodUnit.Second : undefined);
}

export interface ClinicalDurationMatch {
  value: number;
  maximum?: number;
  unit: FhirPeriodUnit;
  unitSurface: string;
  comparator?: CanonicalScheduleExpr["administrationDurationComparator"];
  range?: CanonicalScheduleExpr["administrationDurationRange"];
  end: number;
}

/** One elapsed-duration daughter shared by infusion amounts and dose-limit periods. */
export function clinicalDurationAt(
  context: QuantityLexicalContext, start: number, allowRange = false,
  unitForSurface = clinicalDurationUnit
): ClinicalDurationMatch | undefined {
  let token = context.tokens[start];
  if (!token || !quantityTokenAvailable(context, start)) return undefined;
  const pairedConnector = allowRange ? RANGE_HEAD_CONNECTORS.get(normalizeTokenLower(token)) : undefined;
  // Runtime ranges select the same complete numeric daughter as medication
  // amounts. Denominators and limit periods continue to request a scalar.
  const ranged = allowRange && doseRangeNumberAt(context.tokens, start,
    context.limit ?? context.tokens.length, false, clinicalDurationNumber);
  if (ranged) {
    let unitIndex = ranged.numericIndex + 1;
    // The upper fractional endpoint selects the same unit complement as a scalar.
    if (DOSE_FRACTION_DENOMINATOR_WORDS.has(normalizeTokenLower(context.tokens[ranged.numericIndex]))) {
      while (quantityTokenAvailable(context, unitIndex) &&
          DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(context.tokens[unitIndex]))) unitIndex++;
    }
    for (let index = start + 1; index <= unitIndex; index++) {
      if (!quantityTokenAvailable(context, index)) return undefined;
    }
    const unitSurface = normalizeTokenLower(context.tokens[unitIndex]);
    const unit = unitForSurface(unitSurface);
    if (!unit) return undefined;
    return { value: ranged.range.low, maximum: ranged.range.high, unit, unitSurface,
      range: { low: { value: ranged.range.low, unit }, high: { value: ranged.range.high, unit } },
      end: unitIndex + 1 };
  }
  if (pairedConnector) {
    start++;
    token = context.tokens[start];
    if (!token || !quantityTokenAvailable(context, start)) return undefined;
  }
  const qualified = token.kind === LexKind.Number ? undefined :
    doseComparatorNumberAt(context.tokens, start, context.limit ?? context.tokens.length, normalizeTokenLower(token), false);
  const articleFraction = !qualified && DOSE_FRACTION_ARTICLES.has(normalizeTokenLower(token)) &&
    quantityTokenAvailable(context, start + 1)
    ? DOSE_FRACTION_WORDS.get(normalizeTokenLower(context.tokens[start + 1])) : undefined;
  const attached = !qualified && token.kind !== LexKind.Number
    ? attachedNumberUnitAt((token.canonical ?? token.lower).replace(/[{};]+|\.+$/gu, "")) : undefined;
  const cardinal = articleFraction ?? attached?.value ?? (qualified ? undefined : clinicalDurationNumber(token));
  const denominator = articleFraction === undefined && cardinal !== undefined && quantityTokenAvailable(context, start + 1)
    ? DOSE_FRACTION_DENOMINATOR_WORDS.get(normalizeTokenLower(context.tokens[start + 1])) : undefined;
  const exact = cardinal === undefined ? undefined : denominator === undefined ? cardinal : cardinal * denominator;
  const mixed = exact === undefined || denominator !== undefined ? undefined :
    additiveDoseNumberAt(context.tokens, start, context.limit ?? context.tokens.length, exact, false);
  let unitIndex = (qualified?.numericIndex ?? mixed?.numericIndex ??
    (articleFraction === undefined && denominator === undefined ? start : start + 1)) + 1;
  const value = qualified?.value ?? mixed?.value ?? exact;
  if (value === undefined) return undefined;
  const rawUnit = qualified?.rawUnit ?? attached?.rawUnit;
  // The fraction selects its unit complement, including "of an hour".
  // Whole duration numbers retain their direct unit boundary.
  if (!rawUnit && value > 0 &&
      (value < 1 || mixed !== undefined || denominator !== undefined || qualified &&
        DOSE_FRACTION_DENOMINATOR_WORDS.has(normalizeTokenLower(context.tokens[qualified.numericIndex])))) {
    while (quantityTokenAvailable(context, unitIndex) &&
        DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(context.tokens[unitIndex]))) unitIndex++;
  }
  const unitToken = context.tokens[unitIndex];
  const unitSurface = rawUnit ?? (unitToken && quantityTokenAvailable(context, unitIndex) ? normalizeTokenLower(unitToken) : undefined);
  const unit = unitSurface && unitForSurface(unitSurface);
  if (!unit || !unitSurface) return undefined;
  const end = unitIndex + (rawUnit ? 0 : 1);
  const lower = { value, unit, unitSurface, comparator: qualified?.comparator, end };
  const range = allowRange ? clinicalDurationRangeAfter(context, lower, unitForSurface, pairedConnector) : undefined;
  return range ?? (pairedConnector ? undefined : lower);
}

/** Compare fixed elapsed measures without replacing the authored unit. */
export function elapsedDurationInUnit(value: number, from: FhirPeriodUnit, to: FhirPeriodUnit): number | undefined {
  if (from === to) return value;
  const fromSeconds = FIXED_TIMING_PERIOD_SECONDS[from];
  const toSeconds = FIXED_TIMING_PERIOD_SECONDS[to];
  return fromSeconds && toSeconds ? value * fromSeconds / toSeconds : undefined;
}

/** Read the upper duration only. Compare compatible units and keep both authored endpoints. */
export function clinicalDurationRangeAfter(
  context: QuantityLexicalContext, lower: ClinicalDurationMatch,
  unitForSurface = clinicalDurationUnit, pairedConnector?: string
) {
  const { value, unit, unitSurface, end } = lower;
  if (lower.comparator || lower.range || !quantityTokenAvailable(context, end)) return undefined;
  const connector = normalizeTokenLower(context.tokens[end]);
  if (pairedConnector ? connector !== pairedConnector : !RANGE_CONNECTORS.has(connector)) return undefined;
  const upper = clinicalDurationAt(context, end + 1, false, unitForSurface);
  if (!upper || upper.comparator) return undefined;
  const maximum = elapsedDurationInUnit(upper.value, upper.unit, unit);
  if (maximum === undefined || maximum < value) return undefined;
  return { value, maximum, unit, unitSurface,
    range: { low: { value, unit }, high: { value: upper.value, unit: upper.unit } }, end: upper.end };
}


export interface EventRelativeTimeExpression {
  timing: EventTiming;
  relation: AdviceRelation;
  duration: ClinicalDurationMatch;
  eventEnd: number;
  anchorEnd: number;
  end: number;
}

/** A complete displacement selects the existing event and duration daughters.
 * A locative/accompaniment prefix stays with its event; an event's For-duration
 * or a non-time accompaniment cannot supply a displacement operator. */
export function eventRelativeTimeAt(
  context: QuantityLexicalContext, start: number, allowTrailingQualifier = false
): EventRelativeTimeExpression | undefined {
  const { tokens } = context;
  const limit = context.limit ?? tokens.length;
  if (!quantityTokenAvailable(context, start)) return undefined;
  const event = eventTimingExpressionAt(tokens, start, context.state?.consumed);
  if (!event) return undefined;
  const eventEnd = start + event.length;
  if (eventEnd >= limit) return undefined;
  const qualifier = resolveActionRelationSurface(normalizeTokenLower(tokens[eventEnd]));
  const qualified = relationHasSemanticClass(qualifier, "locative") ||
    relationHasSemanticClass(qualifier, "accompaniment");
  // Without a governing qualifier only the adjacent offset slot can be
  // selected. Do not traverse the enclosing source for every bare Event.
  const offsetEnd = qualified ? limit : eventEnd + 1;
  let selected: EventRelativeTimeExpression | undefined;
  for (let index = eventEnd; index < offsetEnd; index++) {
    if (index === eventEnd + 1) continue;
    const relation = resolveEventOffsetRelationSurface(normalizeTokenLower(tokens[index]));
    if (relation === AdviceRelation.Before || relation === AdviceRelation.After) {
      const duration = clinicalDurationAt(context, index + 1, true);
      if (duration && (duration.end === limit || allowTrailingQualifier)) {
        selected = { timing: event.timing, relation, duration, eventEnd, anchorEnd: index, end: duration.end };
        break;
      }
    }
    const duration = clinicalDurationAt(context, index, true);
    const trailing = duration && (duration.end + 1 === limit || allowTrailingQualifier && duration.end < limit)
      ? RELATIVE_INTERVAL_TRAILING_RELATIONS.get(normalizeTokenLower(tokens[duration.end])) : undefined;
    if (duration && (trailing === AdviceRelation.Before || trailing === AdviceRelation.After)) {
      selected = { timing: event.timing, relation: trailing, duration, eventEnd, anchorEnd: index, end: duration.end + 1 };
      break;
    }
  }
  if (selected) {
    // Keep the exact previous availability requirement, including the
    // remaining context when a caller permits a following qualifier.
    for (let index = start; index < limit; index++)
      if (!quantityTokenAvailable(context, index)) return undefined;
    return selected;
  }
  return undefined;
}

export function mealTimingForRelation(
  relation: "before" | "after" | "with",
  meal: EventTiming
): EventTiming | undefined {
  return MEAL_TIMING_BY_RELATION.get(relation)?.get(meal);
}

/** The same relation-selected event owns bare, immediate, and quantified
 * timing constituents. Sleep and wake keep their established lexical aliases. */
export function relatedEventTimingExpression(parts: readonly string[], relation: "before" | "after" | "with") {
  return eventTimingForRelation(resolveEventTimingExpression(parts), parts[0], relation);
}

export function eventTimingForRelation(
  resolved: EventTimingExpression | undefined,
  lead: string | undefined,
  relation: "before" | "after" | "with"
): EventTimingExpression | undefined {
  const timing = resolved && mealTimingForRelation(relation, resolved.timing);
  if (timing) return { timing, length: resolved!.length };
  if (relation === "before" && SLEEP_EVENT_ALIASES.has(lead ?? ""))
    return { timing: EventTiming["Before Sleep"], length: 1 };
  if (relation === "after" && WAKE_EVENT_ALIASES.has(lead ?? ""))
    return { timing: EventTiming.Wake, length: 1 };
  return undefined;
}

/** Decode the canonical atom already produced by the weekday lexicon. */
export function weeklyWeekdayFromSurface(surface: string): FhirDayOfWeek | undefined {
  return surface.match(/^weekly-(mon|tue|wed|thu|fri|sat|sun)$/u)?.[1] as FhirDayOfWeek | undefined;
}
