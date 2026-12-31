import { normalizeClock } from "../execution/calendar";
import { suppliedClockWindows } from "../instruction-action-parser";
import { lexInput } from "../lexer/lex";
import { parseClockAt } from "../hpsg/lexical-classes";
import {
  DOSAGE_CONDITION_R6_LOGIC_URL, isModeledR6ConditionLogic, conditionLogicCoversWording,
  COURSE_CYCLE_COUNT_EXTENSION_URL, COURSE_TRACK_CYCLE_EXTENSION_URL, DOSAGE_ALTERNATIVE_CHOICE_URL,
  DOSAGE_CONDITION_R5_URL, DOSAGE_DETAILS_R5_URL, DOSAGE_EXCLUDED_DATES_R5_URL,
  PARALLEL_COMPONENT_PHASE_ORIGIN_URL, getDosageCondition, DOSAGE_EXCLUDED_WEEKDAYS_R5_URL,
  DOSAGE_RENDERED_INSTRUCTION_R5_URL, DOSAGE_RETAINED_R5_SEQUENCE_URL, DOSAGE_RECONCILIATION_SOURCE_URL
} from "../dosage-course";
import {
  ADMINISTRATION_OFFSET_EXTENSION_URL, ANCHORED_COURSE_DURATION_EXTENSION_URL, CYCLE_DAY_ELIGIBILITY_EXTENSION_URL, PROVISIONAL_TIMING_EXTENSION_URL,
  DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, CONDITION_ALLOCATION_UNRESOLVED_EXTENSION_URL,
  INFUSION_CARRIER_MATERIAL_EXTENSION_URL, INFUSION_CARRIER_VOLUME_EXTENSION_URL,
  TIMING_FREQUENCY_MIN_EXTENSION_URL, TIMING_FREQUENCY_WITHIN_DAY_EXTENSION_URL,
  TIMING_ADMINISTRATION_DURATION_EXTENSION_URL, TIMING_OFFSET_MIN_EXTENSION_URL, TIMING_OFFSET_MAX_EXTENSION_URL,
  TIMING_OFFSET_EXACT_EXTENSION_URL, TIMING_ACTIVITY_WINDOW_EXTENSION_URL, TIMING_EVENT_WINDOW_EXTENSION_URL,
  TIMING_ADDITIONAL_CLOCK_EXTENSION_URL, TIMING_CLOCK_WINDOW_EXTENSION_URL, TIMING_DAY_OF_MONTH_EXTENSION_URL,
  TIMING_WEEKDAY_ORDINAL_EXTENSION_URL, TIMING_OCCURRENCE_CAP_EXTENSION_URL, TIMING_SHARED_COUNT_EXTENSION_URL,
  TIMING_EVENT_CALENDAR_SOURCE_EXTENSION_URL, PRN_TRIGGER_PHASE_EXTENSION_URL, BODY_SITE_RESTRICTION_EXTENSION_URL
} from "../fhir";
import {
  importCanonicalCourse, R6_SCOPED_SAFETY_MODIFIER_URL, R5_SOURCE_ONLY_MAXIMUM_URL,
  R6_DRAFT_STEPS_SOURCE_URL, R6_SINGLE_STEP_SAFETY_SOURCE_URL
} from "../adapters/canonical-course";
import { administrationHasAmountFacts, completeClockWindow } from "./course";
import { argumentEventTiming, instructionSourceRange, missingClockOptions } from "../instruction-graph-ownership";
import type { FhirDosage, FhirR6Dosage, FhirR6DosageInstructionInput, FhirR6Extension, ParseBatchResult, ParseResult } from "../types";
import {
  adviceTemplateRepresentedActions, buildAdditionalInstructionFramesFromCoding, composedCodedAdviceActions,
  correspondingAdviceArguments, findAdditionalInstructionDefinitionByCoding, isStockAdditionalInstructionWording,
  preservesAdviceCoding
} from "../advice";
import { FHIR_LANGUAGE_EXTENSION_URL, FHIR_TRANSLATION_EXTENSION_URL, firstTranslationContent, getPrimitiveTranslation, getPrimitiveTranslations, primitiveWordingFor, visitIncomingTranslations } from "../fhir-translations";
import type { PrimitiveWording } from "../fhir-translations";
import { MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, measurementTextTranslation } from "../instruction-graph-fhir";
import { getBodySiteText } from "../body-site-lookup";
import type { BodySiteQualifierFeatures } from "../body-site-grammar";
import { BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL, bodySiteTextConflictsWithCoding } from "../body-site-target";
import { resolveMedicationInstructionActionForMethod } from "../instruction-action-terminology";
import { measurementComparisonSuffix, realizeMedicationMeasurement, retainedMedicationMeasurementWording } from "../instruction-action-locale-adapter";
import { resolveCourseLanguage } from "../i18n";
import { DEFAULT_BODY_SITE_SNOMED, normalizeBodySiteKey, TREATMENT_START_SYSTEM, genericTreatmentStartLabel, getStandardDoseUnitCoding, routeCodeFromCodings } from "../maps";
import { codingSystemWithSnomedDefault } from "../snomed";
import { equalStructuredValues } from "../stable-structure";
import { localizedValue, normalizeLocaleTag } from "../localization";
import { resolveCompletePrnWording, resolveLocatedPrnWording, resolveWholePrnSymptom } from "../prn";
import { defaultSymptomDefinitionByCoding, matchesDefaultSymptomText } from "../symptom-terminology";
import {
  FIXED_TIMING_PERIOD_SECONDS, matchesDailyCodeCadence, TIMING_CODE_DAILY_FREQUENCIES, TIMING_CODE_HOURLY_PERIODS
} from "../timing-summary";
import { AdviceArgumentRole, AdvicePolarity, FhirPeriodUnit, RouteCode } from "../types";
import { inferMedicationLocale } from "../locale-detection";
import { compoundWordingTranslation, isActivityOffset, measurementConditionWordingCovered, opaqueSourceLocale, opaqueWording, retainedCompoundWording } from "../instruction-graph";
import type {
  AdviceArgument, AdviceFrame, BodySiteSpatialRelation, CanonicalAdditionalInstructionExpr, CanonicalInstructionCondition, CanonicalInstructionGraph, FhirCodeableConcept, FhirCoding, MedicationCondition
} from "../types";
import { getQuantityDurationUnit } from "../unit-lexicon";
import { convertQuantityValue, getQuantityComparisonUnit, sameConvertedQuantityValue } from "../utils/units";
import type {
  CanonicalAdministration, CanonicalAmount, CanonicalBoundary, CanonicalConcept, CanonicalCourse,
  CanonicalDoseLimit, CanonicalMeasure, CanonicalRange, CanonicalRecurrence, CanonicalSafety,
  CanonicalStage, CanonicalTiming
} from "./course";

export interface DosageDifference {
  path: string;
  primary: unknown;
  other: unknown;
  reason: "different-meaning" | "unpaired-text" | "ambiguous-alignment" | "uncompared-modifier" |
    "unknown-unit" | "missing-unit" | "unknown-value" | "unknown-content" | "unresolved-context" | "different-translation" | "input";
}

/** Clinical compares dosage meaning; structural compares the supplied data shape. */
export type DosageComparisonMode = "clinical" | "structural" | "permissive" | "custom";
export type DosageComparisonInput = CanonicalCourse | CanonicalAdministration | readonly CanonicalAdministration[] |
  FhirDosage | readonly FhirDosage[] | FhirR6DosageInstructionInput | ParseResult | ParseBatchResult;

export interface DosageComparisonPolicy {
  /** Registered compatible dimensions only; never infer strength or substitute a product. */
  units: "registered" | "exact";
  missingUnits: "indeterminate" | "exact";
  unknownUnits: "indeterminate" | "exact";
  /** Retained unmodeled content; "exact" explicitly selects saved-data equality. */
  unknownContent: "indeterminate" | "exact" | "ignore";
  /** Clinical order treats event sets and independently identified parallel members as unordered. Phases remain ordered. */
  ordering: "clinical" | "preserve" | "multiset";
  narrative: "clinical" | "preserve" | "ignore";
  generatedIds: "ignore" | "preserve";
  /** Structural modes only; clinical import already normalizes absent optional collections. */
  emptyValues: "absent" | "preserve";
}

export interface DosageComparisonOptions {
  mode?: DosageComparisonMode;
  /** Custom starts with Clinical defaults. Explicit overrides also apply to a named mode. */
  policy?: Partial<DosageComparisonPolicy>;
  primaryLocale?: string;
  otherLocale?: string;
  /** Clinician-established associations, using the same canonical paths as multilingual composition. */
  pairedText?: readonly string[];
  /** A pure caller-context resolver. Equal keys must identify the same anchor, before its retained displacement. */
  resolveAnchor?: (boundary: CanonicalBoundary, side: "primary" | "other") => string | undefined;
}

export interface DosageComparisonResult {
  status: "equivalent" | "different" | "indeterminate";
  differences: DosageDifference[];
}

interface ComparisonState {
  policy: DosageComparisonPolicy;
  options: DosageComparisonOptions;
  diagnostics?: DosageDifference[];
  uncertainty: boolean;
  usesPaths: boolean;
}

const CLINICAL_POLICY: Readonly<DosageComparisonPolicy> = Object.freeze({
  units: "registered", missingUnits: "indeterminate", unknownUnits: "indeterminate",
  unknownContent: "indeterminate", ordering: "clinical", narrative: "clinical",
  generatedIds: "ignore", emptyValues: "absent"
});
const STRUCTURAL_POLICY: Readonly<DosageComparisonPolicy> = Object.freeze({
  units: "exact", missingUnits: "exact", unknownUnits: "exact", unknownContent: "exact",
  ordering: "preserve", narrative: "preserve", generatedIds: "preserve", emptyValues: "preserve"
});

const PERMISSIVE_POLICY: Readonly<DosageComparisonPolicy> = Object.freeze({
  ...STRUCTURAL_POLICY, generatedIds: "ignore", emptyValues: "absent", ordering: "multiset"
});
const DEFAULT_COMPARISON_OPTIONS: Readonly<DosageComparisonOptions> = Object.freeze({});
const NO_PAIRED_TEXT: ReadonlySet<string> = new Set<string>();
const DIFFERENT_STATUS: DosageDifference = { path: "", primary: undefined, other: undefined, reason: "different-meaning" };
const INDETERMINATE_STATUS: DosageDifference = { path: "", primary: undefined, other: undefined, reason: "ambiguous-alignment" };

/** Boolean comparison carries only status; paths are built for diagnostics or an explicit wording association. */
function comparisonPath(state: ComparisonState | undefined, parent: string, field?: string, index?: number): string {
  if (state && !state.usesPaths) return "";
  const path = field === undefined ? parent : parent ? parent + "." + field : field;
  return index === undefined ? path : path + "[" + index + "]";
}

function differenceAt(state: ComparisonState | undefined, path: string, primary: unknown, other: unknown,
  reason: DosageDifference["reason"] = "different-meaning"): DosageDifference {
  if (state && !state.diagnostics) return reason === "different-meaning" ? DIFFERENT_STATUS : INDETERMINATE_STATUS;
  return { path, primary, other, reason };
}

function uncertain(state: ComparisonState | undefined, path: string, primary: unknown, other: unknown,
  reason: DosageDifference["reason"]): boolean {
  if (state) {
    state.uncertainty = true;
    state.diagnostics?.push({ path, primary, other, reason });
  }
  return true;
}

type Comparison<T> = (left: T | undefined, right: T | undefined) => boolean;
type FieldRules<T> = { [K in keyof T]?: false | ((a: T[K], b: T[K]) => boolean) };

const empty = <T>(items: readonly T[] | undefined): readonly T[] => items ?? [];
const equivalent = <T>(left: T | undefined, right: T | undefined, equal: (a: T, b: T) => boolean): boolean =>
  left === undefined || right === undefined ? left === right : equal(left, right);

function ordered<T>(compare: Comparison<T>): Comparison<readonly T[]> {
  return (left, right) => {
    const before = empty(left), after = empty(right);
    return before.length === after.length && before.every((item, index) => compare(item, after[index]));
  };
}

function sameSet<T>(left: readonly T[] | undefined, right: readonly T[] | undefined): boolean {
  const before = new Set(left), after = new Set(right);
  return before.size === after.size && [...before].every(item => after.has(item));
}

function sameMultiset<T>(left: readonly T[] | undefined, right: readonly T[] | undefined): boolean {
  const a = empty(left), b = empty(right);
  if (a.length !== b.length) return false;
  let sameOrder = true;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) { sameOrder = false; break; }
  if (sameOrder) return true;
  const counts = new Map<T, number>();
  for (const value of a) counts.set(value, (counts.get(value) ?? 0) + 1);
  for (const value of b) {
    const count = counts.get(value);
    if (!count) return false;
    if (count === 1) counts.delete(value); else counts.set(value, count - 1);
  }
  return true;
}

function sameOrderedPolicy<T>(left: readonly T[] | undefined, right: readonly T[] | undefined, state?: ComparisonState): boolean {
  return state?.policy.ordering === "preserve" ? ordered<T>((a, b) => a === b)(left, right) :
    state?.policy.ordering === "multiset" ? sameMultiset(left, right) : sameSet(left, right);
}

function firstDifference<T extends object>(
  left: T, right: T, path: string, rules: FieldRules<T> = {}, state?: ComparisonState
): DosageDifference | undefined {
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)] as (keyof T)[])) {
    const compare = rules[key];
    if (compare === false || (typeof compare === "function" ? compare(left[key], right[key]) :
      equalStructuredValues(left[key], right[key]))) continue;
    return differenceAt(state, comparisonPath(state, path, key as string), left[key], right[key]);
  }
  return undefined;
}

function codedIdentity(code: NonNullable<CanonicalConcept["coding"]>[number]): string {
  return `${codingSystemWithSnomedDefault(code) ?? ""}|${code.code ?? ""}|${code.version ?? ""}`;
}

function identities(concept: CanonicalConcept | undefined): string[] {
  return (concept?.coding ?? []).filter(entry => entry.code).map(codedIdentity);
}

function sameConcept(left: CanonicalConcept | undefined, right: CanonicalConcept | undefined): boolean {
  if (left === right) return true;
  const before = identities(left), after = identities(right);
  if (before.length || after.length) return sameSet(before, after);
  return (left?.text ?? left?.coding?.[0]?.display) === (right?.text ?? right?.coding?.[0]?.display);
}

function establishedSiteText(site: CanonicalConcept | undefined): string | undefined {
  if (!site?.text) return undefined;
  const text = site.text.trim();
  for (const coding of site.coding ?? []) {
    if (coding.code && !bodySiteTextConflictsWithCoding(text, coding) &&
        [coding.display, getBodySiteText({ ...coding, code: coding.code })].indexOf(text) >= 0)
      return undefined;
  }
  return text;
}

function sameSite(left: CanonicalConcept | undefined, right: CanonicalConcept | undefined): boolean {
  return sameConcept(left, right) && establishedSiteText(left) === establishedSiteText(right);
}

function sameSpatial(left: BodySiteSpatialRelation | undefined, right: BodySiteSpatialRelation | undefined): boolean {
  return equivalent(left, right, (a, b) =>
    sameConcept({ text: a.relationText, coding: a.relationCoding && [a.relationCoding] },
      { text: b.relationText, coding: b.relationCoding && [b.relationCoding] }) &&
    sameSite(a.targetConcept ?? { text: a.targetText, coding: a.targetCoding && [a.targetCoding] },
      b.targetConcept ?? { text: b.targetText, coding: b.targetCoding && [b.targetCoding] }));
}

function sameMeasure(left: CanonicalMeasure | undefined, right: CanonicalMeasure | undefined,
  state?: ComparisonState, path = "quantity"): boolean {
  return equivalent(left, right, (a, b) => {
    if (a.comparator !== b.comparator || state?.policy.generatedIds === "preserve" && a.id !== b.id) return false;
    const exact = a.value === b.value && a.unit === b.unit && a.code === b.code && a.system === b.system;
    if (state) {
      if (a.value === undefined || b.value === undefined)
        return uncertain(state, path, a, b, "unknown-value");
      const aPresent = Boolean(a.unit || a.code), bPresent = Boolean(b.unit || b.code);
      if ((!aPresent || !bPresent) && state.policy.missingUnits === "indeterminate")
        return uncertain(state, path, a, b, "missing-unit");
      const aUnit = getQuantityComparisonUnit(a), bUnit = getQuantityComparisonUnit(b);
      const registered = (quantity: CanonicalMeasure, unit: string) => {
        const identity = quantity.code ? getQuantityComparisonUnit({ system: quantity.system, code: quantity.code }) : unit;
        return Boolean(identity && (getStandardDoseUnitCoding(identity) || getQuantityDurationUnit({ unit: identity })));
      };
      const knownA = registered(a, aUnit), knownB = registered(b, bUnit);
      if (aPresent && bPresent && (!knownA || !knownB) && state.policy.unknownUnits === "indeterminate")
        return uncertain(state, path, a, b, "unknown-unit");
      if (state.policy.units === "exact") return exact;
    }
    if (exact) return true;
    // Distinct explicit codes need registered dimensions or count identities.
    // A coincidentally identical display label cannot reconcile opaque codes.
    const distinctCoding = Boolean(a.code && b.code && (a.code !== b.code || a.system !== b.system));
    const from = distinctCoding ? { code: a.code, system: a.system } : a;
    const to = distinctCoding ? { code: b.code, system: b.system } : b;
    if (distinctCoding && (!getQuantityComparisonUnit(from) || !getQuantityComparisonUnit(to))) return false;
    const result = convertQuantityValue(a.value ?? 1, from, to);
    return (a.value === undefined) === (b.value === undefined) &&
      sameConvertedQuantityValue(result, b.value ?? 1, from, to);
  });
}

function sameDuration(left: CanonicalMeasure | undefined, right: CanonicalMeasure | undefined,
  state?: ComparisonState, path = "duration"): boolean {
  const unit = getQuantityDurationUnit(left);
  return sameMeasure(left, right, state, path) || state?.policy.units !== "exact" && Boolean(left && right && unit &&
    unit === getQuantityDurationUnit(right) && left.value === right.value && left.comparator === right.comparator);
}

function sameRange(left: CanonicalRange | undefined, right: CanonicalRange | undefined,
  state?: ComparisonState, path = "range", duration = false): boolean {
  const compare = duration ? sameDuration : sameMeasure;
  return equivalent(left, right, (a, b) =>
    compare(a.low, b.low, state, comparisonPath(state, path, "low")) && compare(a.high, b.high, state, comparisonPath(state, path, "high")));
}

function sameDurationRange(left: CanonicalRange | undefined, right: CanonicalRange | undefined,
  state?: ComparisonState, path = "range"): boolean {
  return sameRange(left, right, state, path, true);
}

function sameAmount(left: CanonicalAmount | undefined, right: CanonicalAmount | undefined,
  state?: ComparisonState, path = "amount"): boolean {
  return equivalent(left, right, (a, b) => !firstDifference(a, b, path, {
    provenance: false, quantity: (x, y) => sameMeasure(x, y, state, comparisonPath(state, path, "quantity")),
    range: (x, y) => sameRange(x, y, state, comparisonPath(state, path, "range")),
    rate: (x, y) => sameMeasure(x, y, state, comparisonPath(state, path, "rate")),
    rateRange: (x, y) => sameRange(x, y, state, comparisonPath(state, path, "rateRange")),
    role: sameConcept, rateRatio: (before, after) => equivalent(before, after,
      (x, y) => sameMeasure(x.numerator, y.numerator, state, comparisonPath(state, path, "rateRatio.numerator")) &&
        sameMeasure(x.denominator, y.denominator, state, comparisonPath(state, path, "rateRatio.denominator")))
  }, state));
}

function sameLimit(left: CanonicalDoseLimit | undefined, right: CanonicalDoseLimit | undefined,
  state?: ComparisonState, path = "limit"): boolean {
  return equivalent(left, right, (a, b) => !firstDifference(a, b, path, {
    provenance: false, amount: (x, y) => sameMeasure(x, y, state, comparisonPath(state, path, "amount")),
    period: (x, y) => sameDuration(x, y, state, comparisonPath(state, path, "period")),
    text: (before, after) => before === after || (before === undefined || after === undefined) &&
      (a.amount?.value !== undefined && b.amount?.value !== undefined)
  }, state));
}

function sameSafety(left: CanonicalSafety | undefined, right: CanonicalSafety | undefined,
  state?: ComparisonState, path = "safety"): boolean {
  return !firstDifference(left ?? {}, right ?? {}, path, {
    maximaDeclared: (a, b) => Boolean(a) === Boolean(b),
    requiresReview: (a, b) => Boolean(a) === Boolean(b),
    limits: ordered((a, b) => sameLimit(a, b, state, comparisonPath(state, path, "limits")))
  }, state);
}

type BoundaryLabelSet = { readonly kind: "boundary-labels"; readonly primary: Set<string>; readonly all: Set<string> };

function isBoundaryLabelSet(value: unknown): value is BoundaryLabelSet {
  return Boolean(value && typeof value === "object" && (value as BoundaryLabelSet).kind === "boundary-labels");
}

function boundaryMeaning(boundary: CanonicalBoundary, exact = false) {
  const concept = boundary.contextCode;
  const phase = (concept?.coding?.find(item =>
    item.system === "urn:ezmedicationinput:CodeSystem:course-phase-event" &&
    item.code === boundary.anchor) ?? concept?.coding?.[0]) as FhirCoding | undefined;
  const isPhaseAnchor = boundary.anchor === "previous-phase-end" ||
    boundary.anchor === "previous-phase-next-day" ||
    boundary.anchor === "treatment-day-start";
  if (concept && isPhaseAnchor && (!concept.coding?.length ||
      phase?.system === "urn:ezmedicationinput:CodeSystem:course-phase-event" &&
      phase.code === boundary.anchor)) {
    const primary = new Set<string>();
    const all = new Set<string>();
    const add = (slot: string, text: string | undefined, isPrimary: boolean, locale?: string) => {
      const label = text?.trim();
      if (!label) return;
      const words = resolveCourseLanguage(locale ?? inferMedicationLocale(label));
      const stock = boundary.anchor === "previous-phase-end" ? words.previousPhaseEnd ?? words.afterPreviousPhase
        : boundary.anchor === "previous-phase-next-day" ? words.nextDayAfterPreviousPhase
        : boundary.anchor === "treatment-day-start" ? words.treatmentDayStart : undefined;
      if (label.toLowerCase() !== stock?.toLowerCase()) {
        const entry = exact ? slot + "\0" + label : label;
        all.add(entry);
        if (isPrimary) primary.add(entry);
      }
    };
    add("text", concept.text, true);
    add("display", phase?.display, true);
    for (const locale in concept.i18n) add("text:" + locale, concept.i18n[locale], false, locale);
    const displayI18n = phase ? getPrimitiveTranslations(phase._display, phase.i18n) : undefined;
    for (const locale in displayI18n) add("display:" + locale, displayI18n[locale], false, locale);
    return all.size ? { kind: "boundary-labels" as const, primary, all } : undefined;
  }
  if (boundary.anchor === "treatment-start" && concept) {
    const coding: FhirCoding | undefined = concept.coding?.length
      ? concept.coding.find(item => item.system === TREATMENT_START_SYSTEM && item.code === "treatment-start")
      : { system: TREATMENT_START_SYSTEM, code: "treatment-start" };
    if (!coding) return concept;
    // A generic event code does not identify which treatment was named.
    const qualifier = (text?: string, locale?: string) => {
      const label = text?.trim();
      if (!label || genericTreatmentStartLabel(label,
          resolveCourseLanguage(locale ?? inferMedicationLocale(label)).treatmentStart))
        return undefined;
      return label;
    };
    const translated = getPrimitiveTranslations(coding._display, coding.i18n);
    // Shared concept text does not cover a different Coding label.
    const primary = new Set<string>();
    const all = new Set<string>();
    for (const [slot, source] of [["text", concept.text], ["display", coding.display]] as const) {
      const label = qualifier(source);
      if (label) {
        const entry = exact ? slot + "\0" + label : label;
        primary.add(entry);
        all.add(entry);
      }
    }
    for (const locale of new Set([...Object.keys(concept.i18n ?? {}), ...Object.keys(translated ?? {})])) {
      // A generic concept label cannot hide the Coding's named treatment.
      for (const [slot, source] of [["text:" + locale, localizedValue(concept.i18n, locale)], ["display:" + locale, translated?.[locale]]] as const) {
        const text = qualifier(source, locale);
        if (text) all.add(exact ? slot + "\0" + text : text);
      }
    }
    return all.size ? { kind: "boundary-labels" as const, primary, all } : undefined;
  }
  return concept;
}

function sameBoundary(left: CanonicalBoundary | undefined, right: CanonicalBoundary | undefined,
  state?: ComparisonState, path = "boundary"): boolean {
  return equivalent(left, right, (a, b) => {
    const resolve = state?.options.resolveAnchor;
    const before = resolve?.(a, "primary"), after = resolve?.(b, "other");
    const resolved = before !== undefined && after !== undefined;
    if (resolved && before !== after) return false;
    if (!resolved && (a.anchor === "unresolved" || b.anchor === "unresolved") &&
        state?.policy.unknownContent === "indeterminate")
      return uncertain(state, path, a, b, "unresolved-context");
    return !firstDifference(a, b, path, {
      provenance: false, displacement: (x, y) => sameDuration(x, y, state, comparisonPath(state, path, "displacement")),
      displacementRange: (x, y) => sameDurationRange(x, y, state, comparisonPath(state, path, "displacementRange")),
      anchor: resolved ? false : undefined, contextCode: resolved ? false : () => {
        // Extra site-specific codings do not make the phase name redundant.
        const namedPhase = a.anchor === "treatment-start" || a.anchor === "previous-phase-end" ||
          a.anchor === "previous-phase-next-day" || a.anchor === "treatment-day-start";
        if (namedPhase && ((a.contextCode?.coding?.length ?? 0) > 1 ||
            (b.contextCode?.coding?.length ?? 0) > 1) && !sameConcept(a.contextCode, b.contextCode)) return false;
        const exact = state?.policy.unknownContent === "exact";
        const first = boundaryMeaning(a, exact), second = boundaryMeaning(b, exact);
        if (isBoundaryLabelSet(first) || isBoundaryLabelSet(second)) {
          if (isBoundaryLabelSet(first) && isBoundaryLabelSet(second)) {
            if (exact) return first.all.size === second.all.size && [...first.all].every(label => second.all.has(label));
            // A copy carrying fewer translations (or a monolingual translated copy
            // matching a translation of a single primary label) still agrees outside
            // exact mode, while an extra primary qualifier cannot be silently dropped.
            const covers = (sup: BoundaryLabelSet, sub: BoundaryLabelSet) =>
              [...sub.all].every(label => sup.all.has(label)) &&
              ([...sup.primary].every(label => sub.all.has(label)) ||
                (sup.primary.size === 1 && [...sub.all].some(label => !sup.primary.has(label))));
            if (covers(first, second) || covers(second, first)) return true;
          }
          return state?.policy.unknownContent === "indeterminate" && uncertain(state, path, a, b, "unresolved-context");
        }
        return sameConcept(first, second);
      },
      contextReference: resolved ? false : undefined, contextDefinition: resolved ? false : undefined,
      contextPath: resolved ? false : undefined,
      description: (x, y) => x === y || resolved || (a.anchor !== "unresolved" && a.anchor !== "coded-event")
    }, state);
  });
}

/** A broader finding cannot erase the selected relation or its known target. */
function differentSiteQualifiers(left?: BodySiteQualifierFeatures, right?: BodySiteQualifierFeatures): boolean {
  return left?.kind === "site" && right?.kind === "site" &&
    (left.relation !== right.relation || Boolean(left.targetCoding?.code && right.targetCoding?.code &&
      codedIdentity(left.targetCoding) !== codedIdentity(right.targetCoding)));
}

/** An observation key need not include the whole selected qualifier. A
 * separate wording needs its own translation or complete meaning proof. */
function sameSelectedStateWording(
  a: Extract<MedicationCondition, { kind: "state" }>, b: typeof a,
  state: ComparisonState | undefined, path: string
): boolean {
  // A modeled condition may store the same finding separately or in the
  // selected wording. Compare that wording itself, not duplicate storage.
  if (state?.policy.unknownContent === "exact")
    return a.name === b.name && a.text === b.text && equalStructuredValues(a.wording, b.wording);
  // Joining has no indeterminate result. An independent wording must be
  // identical, explicitly translated, or a proved whole registered label.
  if (state?.policy.unknownContent === "ignore") return true;
  // A broad observation code may carry its only qualifier in a display,
  // including a repeated argumentCoding. Pair the displays by code, not
  // by array index. Repeated representations of one label add no meaning.
  const codes = (value: typeof a) => [value.finding, value.wording?.coding, ...(value.wording?.codings ?? [])]
    .filter((entry): entry is FhirCoding => !!entry?.code);
  const firstCodes = codes(a), secondCodes = codes(b);
  if (firstCodes.length && secondCodes.length) {
    const matches = (x: FhirCoding, y: FhirCoding) => {
      if (codedIdentity(x) !== codedIdentity(y)) return false;
      const xl = getPrimitiveTranslations(x._display, x.i18n), yl = getPrimitiveTranslations(y._display, y.i18n);
      if (xl || yl) for (const locale of new Set([...Object.keys(xl ?? {}), ...Object.keys(yl ?? {})])) {
        const first = localizedValue(xl, locale) ?? x.display ?? a.name;
        const second = localizedValue(yl, locale) ?? y.display ?? b.name;
        if (first === second) continue;
        const known = resolveWholePrnSymptom(first);
        if (!known?.text || known.text !== resolveWholePrnSymptom(second)?.text) return false;
      }
      const left = x.display?.trim(), right = y.display?.trim();
      if (left === right || (!left || left === a.name) && (!right || right === b.name)) return true;
      const known = resolveWholePrnSymptom(left || a.name);
      return !!known?.text && known.text === resolveWholePrnSymptom(right || b.name)?.text;
    };
    if (!firstCodes.every(x => secondCodes.some(y => matches(x, y))) ||
        !secondCodes.every(y => firstCodes.some(x => matches(x, y))))
      return !!state && uncertain(state, path, a, b, "uncompared-modifier");
  }
  // A generic display need not repeat a qualifier from the observation.
  // Require agreement on that independent text as well as the selected label.
  if (a.text !== b.text && (a.wording && a.text && a.text !== a.name && a.text !== a.wording.text ||
      b.wording && b.text && b.text !== b.name && b.text !== b.wording.text)) {
    const names = (x: typeof a, value: string | undefined) => {
      if (!value || value === x.name || value === x.wording?.text) return true;
      const labels = x.wording?.i18n;
      return labels && Object.keys(labels).some(key => labels[key] === value);
    };
    if (!names(a, b.text) || !names(b, a.text)) return !!state && uncertain(state, path, a, b, "uncompared-modifier");
  }
  const left = a.wording?.text ?? a.text ?? a.name;
  const right = b.wording?.text ?? b.text ?? b.name;
  const firstLabels = a.wording?.i18n, secondLabels = b.wording?.i18n;
  // Compare each selected translation against the peer's matching label
  // or its whole source. A shared finding alone cannot prove a qualifier.
  const hasLabel = (labels: Record<string, string> | undefined, value: string): boolean => {
    if (!labels) return false;
    for (const key of Object.keys(labels)) if (labels[key] === value) return true;
    return false;
  };
  if (firstLabels || secondLabels) {
    for (const locale of new Set([...Object.keys(firstLabels ?? {}), ...Object.keys(secondLabels ?? {})])) {
      const label = localizedValue(firstLabels, locale) ?? left;
      const translated = localizedValue(secondLabels, locale) ?? right;
      if (translated === label || hasLabel(firstLabels, translated) || hasLabel(secondLabels, label)) continue;
      const known = resolveWholePrnSymptom(label);
      if (!known?.text || known.text !== resolveWholePrnSymptom(translated)?.text)
        return !!state && uncertain(state, path, a, b, "uncompared-modifier");
    }
  }
  if (left === right || left === a.name && right === b.name) return true;
  if (firstLabels) for (const locale of Object.keys(firstLabels)) if (firstLabels[locale] === right) return true;
  if (secondLabels) for (const locale of Object.keys(secondLabels)) if (secondLabels[locale] === left) return true;
  const first = resolveWholePrnSymptom(left);
  // A shared closing aspect changes the observation key while retaining
  // each authored nominal. Require the other surface to be that whole key
  // and prove the bare head against both selected labels and Codings.
  const shared = a.name === b.name && a.wording?.aspect && a.wording.aspect === b.wording?.aspect &&
    left === a.text && right === b.text && (left === a.name || right === b.name);
  const second = first || shared ? resolveWholePrnSymptom(right) : undefined;
  if (first && first.text === second?.text) return true;
  if (shared && a.wording?.coding?.code && b.wording?.coding?.code) {
    const bare = left === a.name ? second : first;
    if (bare?.text && bare.text === a.wording.normalized && bare.text === b.wording.normalized &&
        bare.coding?.code && codedIdentity(bare.coding) === codedIdentity(a.wording.coding) &&
        codedIdentity(a.wording.coding) === codedIdentity(b.wording.coding)) return true;
  }
  return !!state && uncertain(state, path, a, b, "uncompared-modifier");
}

function sameCondition(left: MedicationCondition | undefined, right: MedicationCondition | undefined,
  state?: ComparisonState, path = "condition"): boolean {
  return equivalent(left, right, (a, b) => {
    switch (a.kind) {
      case "measurement": {
        if (b.kind !== a.kind || a.name !== b.name || a.operation !== b.operation) return false;
        // Compare known facts first. Uncertain wording cannot hide a different cutoff.
        if (a.unit === b.unit ? a.value !== b.value :
            !sameMeasure({ value: a.value, unit: a.unit }, { value: b.value, unit: b.unit }, state, path)) return false;
        if (a.text === b.text || state?.policy.unknownContent === "ignore") return true;
        if (state?.policy.unknownContent === "exact") return false;
        // A bare cutoff can legitimately change with the unit. Preserve any
        // independent wording, including the posture of the observation.
        // Alternate complete operator wording states the same typed comparison.
        const qualified = (condition: typeof a) => retainedMedicationMeasurementWording(condition,
          realizeMedicationMeasurement(condition), condition.name + measurementComparisonSuffix(condition)) !== undefined;
        return !qualified(a) && !qualified(b) || !!state && uncertain(state, path, a, b, "uncompared-modifier");
      }
      case "state": {
        if (b.kind !== a.kind || b.expected !== a.expected || a.wording?.aspect !== b.wording?.aspect) return false;
        // A wording code does not replace the observation key of a state predicate.
        // Independently supplied finding identities retain their existing authority.
        if (a.name !== b.name && (!a.finding || !b.finding)) return false;
        // Selected condition wording already carries the underlying typed finding.
        // Keep explicit finding authority without requiring duplicate storage.
        // Explicit clinical findings are authoritative even when each is also
        // repeated in alternate wording. A conflict must stop a bilingual join.
        if (a.finding?.code && b.finding?.code && codedIdentity(a.finding) !== codedIdentity(b.finding)) return false;
        // A definite clinical difference precedes any uncertainty in the wording.
        if (a.wording?.quantity || b.wording?.quantity) {
          if (!a.wording?.quantity || !b.wording?.quantity || a.wording.conceptId !== b.wording.conceptId ||
              !sameArgumentQuantity(a.wording.quantity, b.wording.quantity, state,
                comparisonPath(state, path, "wording.quantity"))) return false;
        }
        // An observation can have an anatomical or other condition on
        // its meaning even when neither wording contains a quantity.
        let qualifierUncertain = false;
        if (a.wording?.components?.length || b.wording?.components?.length) {
          const qualifiers = (wording?: AdviceArgument) => {
            const values: string[] = [];
            for (const part of wording?.components ?? []) if (part.role === "qualifier")
              values.push(part.coding?.code ? codedIdentity(part.coding) : part.text);
            return values;
          };
          if (!sameSet(qualifiers(a.wording), qualifiers(b.wording))) return false;
          if (state?.policy.unknownContent !== "ignore") {
            const labels = (wording?: AdviceArgument) => {
              const values: string[] = [];
              for (const part of wording?.components ?? []) {
                if (part.role !== "qualifier" || !part.coding?.code) continue;
                const text = part.text.trim();
                const site = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(text)];
                const translations = getPrimitiveTranslations(part.coding._display, part.coding.i18n);
                const translated = translations && Object.keys(translations).some(key => translations[key] === text);
                const label = site?.i18n?.en ?? site?.text ?? (translated ? part.coding.display ?? text : text);
                values.push(codedIdentity(part.coding) + "\0" + label);
              }
              return values;
            };
            if (!sameSet(labels(a.wording), labels(b.wording))) {
              if (!state || state.policy.unknownContent === "exact") return false;
              qualifierUncertain = true;
            }
          }
        }
        if ((a.wording?.measurement || b.wording?.measurement) &&
            !sameCondition(a.wording?.measurement, b.wording?.measurement, state,
              comparisonPath(state, path, "wording.measurement"))) return false;
        let first = a.finding ?? (a.wording?.coding?.code ? a.wording.coding : a.wording?.codings?.find(entry => entry.code));
        let second = b.finding ?? (b.wording?.coding?.code ? b.wording.coding : b.wording?.codings?.find(entry => entry.code));
        if (a.wording?.codings?.length || b.wording?.codings?.length ||
            (a.finding || b.finding) && (a.wording?.coding?.code || b.wording?.coding?.code)) {
          const findings = (value: typeof a) => {
            const codes: string[] = [];
            if (value.finding?.code) codes.push(codedIdentity(value.finding));
            if (value.wording?.coding?.code) codes.push(codedIdentity(value.wording.coding));
            for (const entry of value.wording?.codings ?? []) if (entry.code) codes.push(codedIdentity(entry));
            return codes;
          };
          const before = findings(a), after = findings(b);
          // An explicit finding must also be present on the other order.
          // The other order may carry it in any selected wording Coding.
          if (a.finding?.code && after.indexOf(codedIdentity(a.finding)) < 0 ||
              b.finding?.code && before.indexOf(codedIdentity(b.finding)) < 0) return false;
          // Composition has no indeterminate result. Do not discard a different guard.
          // The finding and its measurement have already been checked.
          // Only the additional wording codes can be ignored here.
          const ignoreWordingCodes = state?.policy.unknownContent === "ignore" &&
            !!a.finding?.code && !!b.finding?.code;
          if (!ignoreWordingCodes && !sameSet(before, after)) {
            // A single distinct Coding can use the registered-label proof
            // below, whether carried on coding or repeated argumentCoding.
            if (a.finding || b.finding || before.length && after.length ||
                new Set(before.length ? before : after).size !== 1)
              return !state || state.policy.unknownContent === "exact"
                ? false : uncertain(state, path, a, b, "uncompared-modifier");
          } else if (!a.finding && !b.finding && before.length) {
            if (!qualifierUncertain) return sameSelectedStateWording(a, b, state, path);
          }
          // Within equal sets an explicit representation can correspond to
          // any of the other side's codings, independent of array order.
          if (a.finding?.code && !b.finding && (!second || codedIdentity(second) !== codedIdentity(a.finding))) {
            const id = codedIdentity(a.finding);
            second = b.wording?.codings?.find(entry => entry.code && codedIdentity(entry) === id);
          } else if (b.finding?.code && !a.finding && (!first || codedIdentity(first) !== codedIdentity(b.finding))) {
            const id = codedIdentity(b.finding);
            first = a.wording?.codings?.find(entry => entry.code && codedIdentity(entry) === id);
          }
        }
        if (!a.finding && !b.finding && (!first || !second)) {
          // A one-sided wording code is accounted for only when both
          // complete labels select that same registered symptom.
          const code = first ?? second;
          if (code && state?.policy.unknownContent !== "ignore") {
            if (!state || state.policy.unknownContent === "exact") return false;
            const left = resolveWholePrnSymptom(a.wording?.text ?? a.text ?? a.name);
            const right = left?.coding && resolveWholePrnSymptom(b.wording?.text ?? b.text ?? b.name);
            const codingWithMeta = code as FhirCoding;
            const translatedDisplays = getPrimitiveTranslations(codingWithMeta._display, codingWithMeta.i18n);
            const qualifiedTranslation = Boolean(translatedDisplays && left &&
              Object.keys(translatedDisplays).some(key => resolveWholePrnSymptom(translatedDisplays[key].trim())?.text !== left.text));
            if (!left?.coding || !right?.coding || left.text !== right.text ||
                codedIdentity(code) !== codedIdentity(left.coding) ||
                codedIdentity(code) !== codedIdentity(right.coding) ||
                // A display or display translation may carry a qualifier the peer never states.
                code.display && resolveWholePrnSymptom(code.display.trim())?.text !== left.text ||
                qualifiedTranslation)
              return uncertain(state, path, a, b, "uncompared-modifier");
          }
          if (!qualifierUncertain) return sameSelectedStateWording(a, b, state, path);
        }
        const findingsAgree = first || second
          ? equivalent(first, second, (leftCode, rightCode) => codedIdentity(leftCode) === codedIdentity(rightCode))
          : a.name === b.name;
        if (!findingsAgree) return false;
        if (state?.policy.unknownContent === "exact" && (a.finding || b.finding)) {
          if (a.finding && b.finding) {
            if (!equalStructuredValues(a.finding, b.finding)) return false;
          } else {
            // A redundant finding need only repeat fields from the wording.
            // The wording itself (including any extra translations) is
            // compared in full by sameSelectedStateWording.
            const finding = (a.finding ?? b.finding)!;
            const coding = a.finding ? second : first;
            if (!coding || !Object.keys(finding).every(key => equalStructuredValues(
              finding[key as keyof typeof finding], coding[key as keyof typeof coding]))) return false;
          }
        }
        // The same finding does not prove an unmatched onset or other modifier.
        // Preserve conservative uncertainty after all known clinical differences.
        // Composition omits comparison diagnostics, but a known conflicting
        // anatomical target still prevents a multilingual merge.
        if ((!state || state.policy.unknownContent === "indeterminate") && a.name !== b.name) {
          const firstMeaning = resolveCompletePrnWording({ text: a.name, coding: a.finding });
          const secondMeaning = firstMeaning && resolveCompletePrnWording({ text: b.name, coding: b.finding });
          if (!firstMeaning || !secondMeaning)
            return !!state && uncertain(state, path, a, b, "uncompared-modifier");
          // Registered translations share their complete symptom definition.
          // A broad finding code can also label a distinct qualified symptom.
          if (firstMeaning.symptom.text !== secondMeaning.symptom.text) return false;
          const x = firstMeaning.site, y = secondMeaning.site;
          const before = x?.features.qualifier, after = y?.features.qualifier;
          if (differentSiteQualifiers(before, after)) return false;
          // Unpaired or unresolved modifiers do not prove anatomical agreement.
          if ((before || after) && (before?.kind !== "site" || after?.kind !== "site" ||
              !before.targetCoding?.code || !after.targetCoding?.code) ||
              x?.nominalModifiers?.length || y?.nominalModifiers?.length ||
              x?.restrictions?.length || y?.restrictions?.length)
            return !!state && uncertain(state, path, a, b, "uncompared-modifier");
        }
        if (qualifierUncertain && state)
          return uncertain(state, path, a.wording, b.wording, "uncompared-modifier");
        return sameSelectedStateWording(a, b, state, path);
      }
      case "not": return b.kind === a.kind && sameCondition(a.condition, b.condition, state, comparisonPath(state, path, "not"));
      case "all":
      case "any": return b.kind === a.kind && ordered<MedicationCondition>((x, y) => sameCondition(x, y, state, comparisonPath(state, path, "conditions")))(a.conditions, b.conditions);
      case "text": return b.kind === a.kind && a.text === b.text;
    }
  });
}

function sameCycleDays(left: CanonicalAdministration["cycleDays"], right: CanonicalAdministration["cycleDays"]): boolean {
  return equivalent(left, right, (a, b) => {
    const domain = a.cycleConcept, other = b.cycleConcept;
    if (!domain?.system || !domain.code || !other?.system || !other.code) return equalStructuredValues(a, b);
    const matchingDayOne = equivalent(a.dayOneEvent, b.dayOneEvent, (first, second) =>
      first.system === second.system && first.code === second.code && first.version === second.version &&
      (Boolean(first.system && first.code) || equalStructuredValues(first, second)));
    return domain.system === other.system && domain.code === other.code && domain.version === other.version &&
      sameSet(a.days, b.days) && a.periodDays === b.periodDays && a.cycles === b.cycles && a.anchor === b.anchor &&
      a.startDay === b.startDay && a.maxTreatmentDays === b.maxTreatmentDays && a.reason === b.reason &&
      matchingDayOne && (Boolean(a.dayOneEvent?.system && a.dayOneEvent?.code) || a.dayOneSourceText === b.dayOneSourceText);
  });
}

function methodImpliedByRoute(administration: CanonicalAdministration): boolean {
  const method = administration.method;
  const action = resolveMedicationInstructionActionForMethod({ text: method?.text, coding: method?.coding?.[0] });
  const route = routeCodeFromCodings(administration.route?.coding);
  // These conventional methods already follow from the corresponding route.
  return action?.code === "take" && route === RouteCode["Oral route"] ||
    action?.code === "instill" && (route === RouteCode["Ophthalmic route"] || route === RouteCode["Otic route"]);
}

function sameMethod(left: CanonicalAdministration, right: CanonicalAdministration): boolean {
  const a = left.method, b = right.method;
  if (!a || !b) return !a && !b || (a ? methodImpliedByRoute(left) : methodImpliedByRoute(right));
  if (!sameConcept(a, b)) return false;
  if (!a.text || !b.text || a.text === b.text) return true;
  const method = resolveMedicationInstructionActionForMethod({ text: a.text, coding: a.coding?.[0] });
  return method !== undefined &&
    method.code === resolveMedicationInstructionActionForMethod({ text: b.text, coding: b.coding?.[0] })?.code;
}

function sameTimingCode(left: CanonicalTiming, right: CanonicalTiming): boolean {
  if (sameConcept(left.code, right.code)) return true;
  const code = left.code ?? right.code;
  const repeat = left.recurrence;
  if (left.code && right.code || !repeat || code?.coding?.length !== 1) return false;
  const entry = code.coding[0];
  if (entry.system !== "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation" || !entry.code ||
      (code.text && code.text !== entry.code)) return false;
  const daily = TIMING_CODE_DAILY_FREQUENCIES[entry.code], hours = TIMING_CODE_HOURLY_PERIODS[entry.code];
  return repeat.frequencyMax === undefined && repeat.periodMax === undefined && (
    Boolean(daily && matchesDailyCodeCadence(daily, { ...repeat, frequency: repeat.frequency ?? 1 })) ||
    Boolean(hours && repeat.periodUnit === FhirPeriodUnit.Hour && repeat.period === hours && (repeat.frequency ?? 1) === 1)
  );
}

function recurrenceDifference(left: CanonicalRecurrence, right: CanonicalRecurrence, path: string, state?: ComparisonState): DosageDifference | undefined {
  const unknownCount = Boolean(state && (left.countUnresolved || right.countUnresolved));
  const unknownFrequency = Boolean(state && (left.frequencyUnresolved || right.frequencyUnresolved));
  if (unknownCount) uncertain(state, comparisonPath(state, path, "count"), left.count, right.count, "unknown-value");
  if (unknownFrequency) uncertain(state, comparisonPath(state, path, "frequency"), left.frequency, right.frequency, "unknown-value");
  return firstDifference(left, right, path, {
    provenance: false,
    count: unknownCount ? false : undefined, countMax: unknownCount ? false : undefined,
    countUnresolved: unknownCount ? false : undefined,
    frequencyUnresolved: unknownFrequency ? false : undefined, frequencyMax: unknownFrequency ? false : undefined,
    frequency: unknownFrequency ? false : (a, b) => a === b || (a ?? 1) === (b ?? 1) &&
      left.period !== undefined && right.period !== undefined,
    frequencyWithinDay: (a, b) => Boolean(a) === Boolean(b),
    sharedCount: (a, b) => equivalent(a, b, (x, y) => x.count === y.count && x.countMax === y.countMax &&
      x.sameAdministration === y.sameAdministration),
    courseLength: (a, b) => sameDuration(a, b, state, comparisonPath(state, path, "courseLength")),
    courseLengthRange: (a, b) => sameDurationRange(a, b, state, comparisonPath(state, path, "courseLengthRange")),
    occurrenceDurationRange: (a, b) => sameDurationRange(a, b, state, comparisonPath(state, path, "occurrenceDurationRange")),
    startOffset: (a, b) => sameDuration(a, b, state, comparisonPath(state, path, "startOffset")),
    endOffset: (a, b) => sameDuration(a, b, state, comparisonPath(state, path, "endOffset")),
    clocks: (a, b) => sameOrderedPolicy(a, b, state), anchors: (a, b) => sameOrderedPolicy(a, b, state),
    monthDays: (a, b) => sameOrderedPolicy(a, b, state), dayOfWeek: (a, b) => sameOrderedPolicy(a, b, state),
    activityTiming: ordered((a, b) => equivalent(a, b, (x, y) => x.relation === y.relation &&
      sameConcept({ text: x.activity.text, coding: x.activity.coding && [x.activity.coding] },
        { text: y.activity.text, coding: y.activity.coding && [y.activity.coding] }) &&
      x.offset === y.offset && x.offsetMin === y.offsetMin && x.offsetMax === y.offsetMax))
  }, state);
}

function timingDifference(left: CanonicalTiming, right: CanonicalTiming, path: string, state?: ComparisonState): DosageDifference | undefined {
  return recurrenceDifference(left.recurrence ?? {}, right.recurrence ?? {}, comparisonPath(state, path, "recurrence"), state) ??
    firstDifference(left, right, path, {
      provenance: false, recurrence: false, explicitEvents: (a, b) => sameOrderedPolicy(a, b, state), code: () => sameTimingCode(left, right)
    }, state);
}

export interface WordingAgreement {
  primaryLocale: string;
  otherLocale: string;
  pairedText: ReadonlySet<string>;
  comparison?: ComparisonState;
}

function wordingAgrees(
  left: string | undefined, right: string | undefined, path: string, wording: WordingAgreement,
  leftElement?: FhirCodeableConcept["_text"], rightElement?: FhirCodeableConcept["_text"]
): boolean {
  return wording.comparison?.policy.narrative === "ignore" || left === right || Boolean(left && right && (wording.pairedText.has(path) ||
    getPrimitiveTranslation(leftElement, wording.otherLocale) === right ||
    getPrimitiveTranslation(rightElement, wording.primaryLocale) === left));
}

/** Report different translations supplied for one locale even when another language agrees.
 * Composition reports these itself while merging the same primitives. */
function translationDifference(
  left: string | undefined, right: string | undefined, path: string, wording: WordingAgreement,
  leftElement?: FhirCodeableConcept["_text"], rightElement?: FhirCodeableConcept["_text"]
): DosageDifference | undefined {
  const state = wording.comparison;
  if (!state || state.policy.narrative === "ignore" || !leftElement && !rightElement) return undefined;
  let difference: DosageDifference | undefined;
  visitIncomingTranslations({ value: left, element: leftElement, locale: normalizeLocaleTag(wording.primaryLocale) },
    { value: right, element: rightElement, locale: normalizeLocaleTag(wording.otherLocale) }, "check",
    (tag, value, previous, conflict) => {
      if (conflict) difference ??= differenceAt(state, `${path}[${tag}]`, previous, value, "different-translation");
    });
  return difference;
}

function sameArgumentQuantity(left: AdviceArgument["quantity"], right: AdviceArgument["quantity"],
  state?: ComparisonState, path = "quantity"): boolean {
  return equivalent(left, right, (a, b) => {
    if (!a.range && !b.range) return sameMeasure(a, b, state, path);
    if (!a.range || !b.range || a.value !== b.value) return false;
    const endpoint = (value: number | undefined, unit: string | undefined): CanonicalMeasure | undefined =>
      value === undefined ? undefined : { value, unit };
    return sameMeasure(endpoint(a.range.low, a.unit), endpoint(b.range.low, b.unit), state, comparisonPath(state, path, "range.low")) &&
      sameMeasure(endpoint(a.range.high, a.unit), endpoint(b.range.high, b.unit), state, comparisonPath(state, path, "range.high"));
  });
}

// The primary round can carry a separate civil bound alongside a
// choice. Match both kinds of clock using execution's precision. Keep
// malformed values literal, never promote them to executable limits.
function comparisonClock(clock: string | undefined) {
  if (clock && /^\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/u.test(clock)) {
    try { return normalizeClock(clock); } catch { return clock; }
  }
}

function sameClockAlternatives(
  left: AdviceArgument["clockAlternatives"], right: AdviceArgument["clockAlternatives"], state?: ComparisonState
): boolean {
  // Equal known bounds do not supply an absent endpoint. Only report
  // uncertainty after the other bounds and window memberships agree.
  const matched = (agree: boolean) => agree && (state?.policy.unknownContent !== "indeterminate" ||
    !left?.some(option => !completeClockWindow(option)) ||
    uncertain(state, "clockAlternatives", left, right, "unknown-value"));
  if (left === right) return matched(true);
  type Window = NonNullable<typeof left>[number];
  const sameMetadata = (a: Window, b: Window) =>
    (state?.policy.generatedIds !== "preserve" || a.windowId === b.windowId) &&
    (state?.policy.unknownContent !== "exact" || equalStructuredValues(a.windowExtensions, b.windowExtensions));
  const sameLead = (a: Window["quantity"], b: Window["quantity"], comparison?: ComparisonState) => {
    if (sameArgumentQuantity(a, b, comparison)) return true;
    if (a?.value === undefined || b?.value === undefined || a.range || b.range ||
        comparison?.policy.units === "exact" || comparison?.policy.generatedIds === "preserve" && a.id !== b.id) return false;
    // Compare elapsed leads in the same fixed units used for clock execution.
    const from = getQuantityDurationUnit(a), to = getQuantityDurationUnit(b);
    const x = from && FIXED_TIMING_PERIOD_SECONDS[from], y = to && FIXED_TIMING_PERIOD_SECONDS[to];
    return !!x && !!y && a.value * x === b.value * y;
  };
  const sameBound = (a: Window, b: Window, comparison?: ComparisonState) =>
    a.relation === b.relation && a.quantity?.comparator === b.quantity?.comparator &&
    (comparisonClock(a.time) ?? a.time) === (comparisonClock(b.time) ?? b.time) &&
    (state?.policy.unknownContent !== "exact" || a.time === b.time && equalStructuredValues(a.source, b.source) &&
      equalStructuredValues(a.quantity, b.quantity)) &&
    sameLead(a.quantity, b.quantity, comparison);
  const sameWindow = (a: Window, b: Window) =>
    completeClockWindow(a) === completeClockWindow(b) && sameMetadata(a, b) &&
    (a.and?.length ?? 0) === (b.and?.length ?? 0);
  if (state?.policy.ordering === "preserve") {
    const paired: Comparison<Window> = (a, b) => equivalent(a, b, (x, y) => sameBound(x, y, state));
    return matched(ordered<Window>((a, b) => equivalent(a, b, (x, y) =>
      sameWindow(x, y) && paired(x, y) && ordered<Window>(paired)(x.and, y.and)))(left, right));
  }
  // An unresolved lead can be compatible with several measurements. It
  // cannot establish a reusable identity for any of them. Match complete
  // windows, keeping each conjunct and each multiset occurrence distinct.
  const matchAll = (a: Window[], b: Window[], matches: (x: Window, y: Window) => boolean) => {
    if (a.length !== b.length) return false;
    const owner: number[] = [], partner: number[] = [];
    for (let i = 0; i < a.length; i++) {
      // A previous uncertain pair can move to make room for a known one.
      const queue = [i], via: number[] = [];
      let free = -1;
      for (let k = 0; k < queue.length && free < 0; k++) {
        const x = queue[k];
        for (let y = 0; y < b.length; y++) {
          if (via[y] !== undefined || !matches(a[x], b[y])) continue;
          via[y] = x;
          if (owner[y] === undefined) { free = y; break; }
          queue.push(owner[y]);
        }
      }
      if (free < 0) return false;
      while (free >= 0) {
        const x = via[free], previous = partner[x];
        partner[x] = free;
        owner[free] = x;
        free = previous ?? -1;
      }
    }
    return true;
  };
  const trial: ComparisonState | undefined = state && { ...state, diagnostics: state.diagnostics && [], uncertainty: false };
  const compatible = (a: Window, b: Window) => sameBound(a, b, trial);
  let unresolved: DosageDifference | undefined;
  const matches = (a: Window, b: Window) => {
    if (!sameWindow(a, b)) return false;
    if (trial) trial.uncertainty = false;
    if (trial?.diagnostics) trial.diagnostics.length = 0;
    const match = a.and?.length ? matchAll([a, ...a.and], [b, ...b.and!], compatible) : compatible(a, b);
    if (match && trial?.uncertainty) unresolved ??= trial.diagnostics?.[0] ?? INDETERMINATE_STATUS;
    return match;
  };
  const a = left ?? [], b = right ?? [];
  const agree = state?.policy.ordering === "multiset" ? matchAll(a, b, matches)
    : a.every(x => b.some(y => matches(x, y))) && b.every(y => a.some(x => matches(x, y)));
  if (agree && state && unresolved) {
    state.uncertainty = true;
    state.diagnostics?.push(unresolved);
  }
  return matched(agree);
}

/** Absent clock alternatives remain unknown alongside the complete windows. */
function sameMissingClockOptions(left: AdviceArgument, right: AdviceArgument, state?: ComparisonState, path = "argument"): boolean {
  const a = missingClockOptions(left), b = missingClockOptions(right);
  if (!a && !b || state?.policy.unknownContent === "ignore") return true;
  if (state?.policy.unknownContent === "exact") return equalStructuredValues(a, b);
  return !!state && uncertain(state, comparisonPath(state, path, "clockAlternatives"), a, b, "unknown-value");
}

function sameMeasuredAnchor(left: AdviceArgument, right: AdviceArgument, state?: ComparisonState, path = "argument") {
  const anchor = (arg: AdviceArgument) => {
    const typed = comparisonClock(arg.normalized) ?? argumentEventTiming(arg);
    if (typed || arg.normalized || !arg.text || arg.clockAlternatives?.length) return typed;
    const clock = comparisonClock(arg.text.trim());
    if (clock) return clock;
    const windows = suppliedClockWindows(arg.text);
    if (windows?.length === 1 && !windows[0].and?.length && windows[0].relation === arg.relation)
      return comparisonClock(windows[0].time);
  };
  const a = anchor(left), b = anchor(right);
  if (a !== undefined && b !== undefined) {
    if (a !== b) return false;
    if (left.text && right.text && left.text !== right.text && state?.policy.unknownContent !== "ignore") {
      const normalizeLabel = (text: string) => text.trim().replace(/\s+/gu, " ").toLowerCase();
      const bareClock = (text: string) => {
        const trimmed = text.trim();
        if (comparisonClock(trimmed) === a) return true;
        const tokens = lexInput(trimmed);
        const parsed = tokens.length ? parseClockAt(tokens, 0) : undefined;
        return Boolean(parsed && parsed.tokens.length === tokens.length && comparisonClock(parsed.value) === a);
      };
      const translatedMatch = (from: AdviceArgument, to: AdviceArgument) => {
        if (!from.i18n || !to.text) return false;
        const target = normalizeLabel(to.text);
        return Object.keys(from.i18n).some(key => normalizeLabel(from.i18n![key]) === target);
      };
      const restatedLead = (text: string) => {
        if (bareClock(text)) return true;
        if (!left.relation || left.relation !== right.relation || !left.quantity || !right.quantity) return false;
        const windows = suppliedClockWindows(text);
        if (!windows || windows.length !== 1 || windows[0].and?.length) return false;
        return windows[0].relation === left.relation && comparisonClock(windows[0].time) === a;
      };
      if (normalizeLabel(left.text) !== normalizeLabel(right.text) &&
          !translatedMatch(left, right) && !translatedMatch(right, left) &&
          (!restatedLead(left.text) || !restatedLead(right.text))) {
        return !!state && uncertain(state, path, left.text, right.text, "uncompared-modifier");
      }
    }
    return true;
  }
  if (a !== undefined || b !== undefined) {
    // A text-only event anchor names the same event as its normalized form.
    const other = a === undefined ? left : right;
    if (!other.normalized && other.text &&
        argumentEventTiming({ ...other, normalized: other.text }) === (a ?? b)) return true;
    const clock = comparisonClock(a ?? b);
    if (!clock || !left.text || left.text !== right.text) return false;
    // Matching complete wording can corroborate one supplied clock.
    // A label with several clocks cannot identify which one was selected.
    if ((suppliedClockWindows(left.text)?.length ?? 1) > 1) return false;
    const tokens = lexInput(left.text);
    const clocks: string[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const found = parseClockAt(tokens, i);
      if (!found) continue;
      clocks.push(found.value);
      i += found.tokens.length - 1;
    }
    return clocks.length === 1 && comparisonClock(clocks[0]) === clock;
  }
  if (left.normalized || right.normalized || left.conceptId || left.clockAlternatives?.length ||
      left.text === right.text || state?.policy.unknownContent === "ignore") return true;
  return !!state && uncertain(state, path, left.text, right.text, "uncompared-modifier");
}

function sameArgumentMeaning(left: AdviceArgument, right: AdviceArgument, state?: ComparisonState, path = "argument"): boolean {
  return left.relation === right.relation && left.administrationTargetCount === right.administrationTargetCount &&
    left.conceptId === right.conceptId &&
    preservesAdviceCoding(left.coding, right.coding) && preservesAdviceCoding(right.coding, left.coding) &&
    equalStructuredValues(left.components, right.components) &&
    sameClockAlternatives(left.clockAlternatives, right.clockAlternatives, state) &&
    sameMissingClockOptions(left, right, state, path) &&
    (left.role !== AdviceArgumentRole.Time || !left.clockAlternatives?.length && !left.quantity ||
      (state?.policy.unknownContent === "exact" ? left.normalized === right.normalized && left.text === right.text :
        sameMeasuredAnchor(left, right, state, path))) &&
    (!left.clockAlternatives?.length || left.text === right.text ||
      ((!left.text || sameClockAlternatives(left.clockAlternatives, suppliedClockWindows(left.text))) &&
       (!right.text || sameClockAlternatives(right.clockAlternatives, suppliedClockWindows(right.text))))) &&
    sameArgumentQuantity(left.quantity, right.quantity, state, comparisonPath(state, path, "quantity")) &&
    // "30 minutes before dialysis" is not "before dialysis for 30 minutes".
    isActivityOffset(left) === isActivityOffset(right) &&
    (left.conceptId || left.coding?.code || left.quantity || left.clockAlternatives?.length ? true : (left.normalized ?? left.text) === (right.normalized ?? right.text));
}

function sameFrame(left: AdviceFrame | undefined, right: AdviceFrame | undefined, state?: ComparisonState, path = "action"): boolean {
  return equivalent(left, right, (a, b) => a.predicate.lemma === b.predicate.lemma &&
    a.predicate.semanticClass === b.predicate.semanticClass && a.force === b.force &&
    (a.polarity ?? AdvicePolarity.Affirm) === (b.polarity ?? AdvicePolarity.Affirm) && a.modality === b.modality && a.relation === b.relation &&
    a.polaritySource === b.polaritySource &&
    preservesAdviceCoding(a.coding, b.coding) && preservesAdviceCoding(b.coding, a.coding) &&
    ordered<FhirCoding>((x, y) => preservesAdviceCoding(x, y) && preservesAdviceCoding(y, x))(a.predicate.codings, b.predicate.codings) &&
    equalStructuredValues(a.predicate.semanticComponents, b.predicate.semanticComponents) &&
    correspondingAdviceArguments(a.args, b.args, (x, y) => sameArgumentMeaning(x, y, state, comparisonPath(state, path, "args"))));
}

/** An exact stock warning may be expressed by more than one registered action form. */
function actionsCoveredByAdvice(actions: readonly AdviceFrame[], coding: FhirCoding | undefined): AdviceFrame[] {
  const system = codingSystemWithSnomedDefault(coding);
  if (!coding?.code || system === undefined) return [];
  const selected = composedCodedAdviceActions(actions, coding);
  if (!selected.length) return selected;
  const exact = adviceTemplateRepresentedActions(selected, coding);
  if (exact.length === selected.length) return exact;
  if (selected.length !== 1) return [];
  const template = buildAdditionalInstructionFramesFromCoding(
    system, coding.code, "", { start: 0, end: 0 });
  const [frame] = selected;
  if (template?.length !== 1 || frame.modality !== template[0].modality ||
      frame.relation !== template[0].relation || frame.predicate.semanticComponents?.length ||
      !correspondingAdviceArguments(template[0].args, frame.args, (a, b) =>
        Boolean(a.conceptId && a.conceptId === b.conceptId && !b.quantity && !b.relation &&
          !b.components?.length && !b.administrationTargetCount))) return [];
  return selected;
}

/** A stock coded warning may also appear as an action and as authored patient wording. */
function adviceEvidence(a: CanonicalAdministration) {
  const graph = a.syntax?.instructionGraph;
  const actions = graph?.actions ?? [];
  const represented = new Set<AdviceFrame>();
  if (!graph?.relations?.length) for (const instruction of a.additionalInstructions ?? []) {
    const coding = instruction.coding?.[0];
    for (const frame of actionsCoveredByAdvice(actions, coding)) represented.add(frame);
  }
  const extraRows = new Set<number>();
  for (let i = 0; i < (a.syntax?.additionalInstructions?.length ?? 0); i++) {
    const item = a.syntax!.additionalInstructions![i];
    if (!item.coding?.code && item.frames?.length && item.frames.every(frame =>
      [...represented].some(candidate => sameFrame(frame, candidate)))) extraRows.add(i);
  }
  const patient = [...represented].some(action => action.sourceText === a.patientInstruction)
    ? undefined : a.patientInstruction;
  return { actions: actions.filter(action => !represented.has(action)), extraRows, patient };
}

export function comparableAdviceIndices(a: CanonicalAdministration): number[] {
  const { extraRows } = adviceEvidence(a);
  const indices: number[] = [];
  for (let index = 0; index < (a.additionalInstructions?.length ?? 0); index++)
    if (!extraRows.has(index)) indices.push(index);
  return indices;
}

function prnReasons(a: CanonicalAdministration) {
  const reason = a.syntax?.prn;
  return reason?.reasons ?? (reason?.reason ? [reason.reason] : []);
}

/** Preserve the resolved anatomical qualifier beside its stock symptom meaning. */
function prnWording(
  row: CanonicalConcept, registered: ReturnType<typeof resolveWholePrnSymptom>
): ReturnType<typeof resolveWholePrnSymptom> | ReturnType<typeof resolveCompletePrnWording> | true {
  if (!row.coding?.length) return undefined;
  for (const coding of row.coding) {
    if (!coding.code) continue;
    if (!row.text?.trim()) return true;
    if (registered?.coding?.code === coding.code &&
        codingSystemWithSnomedDefault(registered.coding) === codingSystemWithSnomedDefault(coding)) return registered;
    const complete = resolveCompletePrnWording({ text: row.text, coding });
    if (complete) return complete;
  }
  return undefined;
}

/** A stock focus and anatomical code do not discharge independently resolved qualifiers. */
function stockPrnWording(
  meaning: ReturnType<typeof prnWording>, purpose: "agreement" | "translation" = "agreement"
): boolean {
  if (!meaning || meaning === true) return Boolean(meaning);
  const symptom = "symptom" in meaning ? meaning.symptom : meaning;
  const coding = symptom.coding, system = codingSystemWithSnomedDefault(coding);
  if (!coding?.code || system === undefined) return false;
  // Agreement with a bare code requires its own default meaning. Once both
  // reasons agree, a more specific registered label is also stock wording.
  if (purpose === "translation") {
    if (!matchesDefaultSymptomText(system, coding.code, symptom.text)) return false;
  } else {
    const focus = defaultSymptomDefinitionByCoding(system, coding.code);
    if (!focus || focus.text !== symptom.text) return false;
  }
  return !("symptom" in meaning) || !meaning.site?.nominalModifiers?.length &&
    !meaning.site?.restrictions?.length && !meaning.site?.features.qualifier;
}

export function prnUsesStockWording(row: CanonicalConcept): boolean {
  return stockPrnWording(prnWording(row, resolveWholePrnSymptom(row.text)), "translation");
}

function prnDifference(left: CanonicalAdministration, right: CanonicalAdministration, path: string,
  wording: WordingAgreement): DosageDifference | undefined {
  const state = wording.comparison;
  const primary = prnReasons(left), other = prnReasons(right);
  if (primary.length !== other.length) return differenceAt(state, path, primary, other);
  const leftRows = left.provenance?.data.asNeededFor as FhirCodeableConcept[] | undefined;
  const rightRows = right.provenance?.data.asNeededFor as FhirCodeableConcept[] | undefined;
  for (let index = 0; index < primary.length; index++) {
    const a = primary[index], b = other[index], slot = comparisonPath(state, path, undefined, index);
    if (a.triggerPhase !== b.triggerPhase)
      return differenceAt(state, comparisonPath(state, slot, "triggerPhase"), a.triggerPhase, b.triggerPhase);
    const aRow = leftRows?.[index] ?? { text: a.text, coding: a.coding && [a.coding] };
    const bRow = rightRows?.[index] ?? { text: b.text, coding: b.coding && [b.coding] };
    if (!sameSet(identities(aRow), identities(bRow)) || !sameSpatial(a.spatialRelation, b.spatialRelation))
      return differenceAt(state, path, primary, other);
    if (a.text === b.text) continue;
    const aWhole = resolveWholePrnSymptom(a.text), bWhole = resolveWholePrnSymptom(b.text);
    const aMeaning = prnWording(aRow, aWhole), bMeaning = prnWording(bRow, bWhole);
    const aSymptom = aMeaning && aMeaning !== true ? ("symptom" in aMeaning ? aMeaning.symptom : aMeaning) : undefined;
    const bSymptom = bMeaning && bMeaning !== true ? ("symptom" in bMeaning ? bMeaning.symptom : bMeaning) : undefined;
    // Registered symptoms can share a broad code while preserving different qualifiers.
    if (aSymptom && bSymptom && aSymptom.text !== bSymptom.text)
      return differenceAt(state, slot, a.text, b.text);
    const aQualifier = aMeaning && aMeaning !== true && "symptom" in aMeaning ? aMeaning.site?.features.qualifier : undefined;
    const bQualifier = bMeaning && bMeaning !== true && "symptom" in bMeaning ? bMeaning.site?.features.qualifier : undefined;
    if (differentSiteQualifiers(aQualifier, bQualifier))
      return differenceAt(state, slot, a.text, b.text);
    const aLabel = aWhole?.coding, bLabel = bWhole?.coding;
    const aStock = stockPrnWording(aMeaning), bStock = stockPrnWording(bMeaning);
    if (aLabel?.code && bLabel?.code && codedIdentity(aLabel) !== codedIdentity(bLabel))
      return differenceAt(state, slot, a.text, b.text);
    // Whole registered aliases preserve their shared qualified symptom meaning.
    if (aWhole && bWhole && aMeaning === aWhole && bMeaning === bWhole &&
        aWhole.text === bWhole.text) continue;
    if (aStock && bStock) continue;
    if (!a.text || !b.text)
      return differenceAt(state, slot, a.text, b.text);
    const paired = wordingAgrees(a.text, b.text, slot, wording, aRow._text, bRow._text);
    if (aStock !== bStock) {
      // Pairing may supply an opaque symptom name beside the same complete
      // coded anatomy; it cannot erase a resolved symptom or site qualifier.
      const stockMeaning = aStock ? aMeaning : bMeaning;
      const stockSite = stockMeaning && stockMeaning !== true && "symptom" in stockMeaning ? stockMeaning.site : undefined;
      const stockSymptom = aStock ? aSymptom : bSymptom;
      if (!paired || !stockSite?.coding?.code || !stockSymptom)
        return differenceAt(state, slot, a.text, b.text);
      const supplied = aStock ? b : a;
      const located = resolveLocatedPrnWording(supplied, supplied.text, true);
      if (!located || located.symptom || located.spatialRelation || !located.coversSpatialRelation ||
          !located.site.coding?.code || codedIdentity(stockSite.coding) !== codedIdentity(located.site.coding) ||
          !stockPrnWording({ symptom: stockSymptom, site: located.site }))
        return differenceAt(state, slot, a.text, b.text);
    }
    if (!paired) return differenceAt(state, slot, a.text, b.text, "unpaired-text");
  }
  return undefined;
}

function adviceFrames(item: CanonicalAdditionalInstructionExpr | undefined, row: FhirCodeableConcept) {
  if (row.coding?.some(coding => coding.code)) {
    const supporting = actionsCoveredByAdvice(item?.frames ?? [], row.coding[0]);
    if (supporting.length === item?.frames?.length) return undefined;
  }
  return item?.frames;
}

export function adviceUsesStockWording(row: CanonicalConcept): boolean {
  const coding = row.coding?.[0];
  const system = codingSystemWithSnomedDefault(coding);
  const definition = coding?.code && system !== undefined && findAdditionalInstructionDefinitionByCoding(system, coding.code);
  if (!definition) return false;
  const text = row.text?.trim();
  if (isStockAdditionalInstructionWording(text, definition)) return true;
  const translations = definition.i18n;
  if (!translations) return false;
  for (const locale in translations) {
    if (translations[locale] === text) return true;
  }
  return false;
}

function sameInstructionCondition(left: CanonicalInstructionCondition, right: CanonicalInstructionCondition,
  state: ComparisonState | undefined, path: string, primaryLocale?: string, otherLocale?: string): boolean {
  if ("operator" in left || "operator" in right) {
    if (!("operator" in left) || !("operator" in right) || left.operator !== right.operator ||
        left.operands.length !== right.operands.length) return false;
    const ignoreUnknown = state?.policy.unknownContent === "ignore";
    const compareLabels = (left.sourceExtensions?.length || right.sourceExtensions?.length) &&
      !ignoreUnknown;
    if (!ignoreUnknown && (left.text !== right.text || compareLabels)) {
      const a = retainedCompoundWording(left, primaryLocale);
      const b = retainedCompoundWording(right, otherLocale);
      if (a !== b && (!a || !b || compoundWordingTranslation(left, otherLocale || inferMedicationLocale(b)) !== b &&
          compoundWordingTranslation(right, primaryLocale || inferMedicationLocale(a)) !== a)) return false;
      // The whole phrase can qualify the operands even when the two source
      // labels coincide. Compare only translations of the current wording.
      if (compareLabels) {
        const labels = (node: typeof left) => getPrimitiveTranslations(node.sourceExtensions?.find(field =>
          field.url === "text" && field.valueString === node.text)?._valueString);
        const first = labels(left), second = labels(right);
        for (const locale of new Set([...Object.keys(first ?? {}), ...Object.keys(second ?? {})])) {
          const x = compoundWordingTranslation(left, locale) ?? localizedValue(first, locale) ?? a;
          const y = compoundWordingTranslation(right, locale) ?? localizedValue(second, locale) ?? b;
          if (x !== y) {
            if (!state || state.policy.unknownContent === "exact") return false;
            uncertain(state, path, x, y, "uncompared-modifier");
            break;
          }
        }
      }
    }
    for (let index = 0; index < left.operands.length; index++)
      if (!sameInstructionCondition(left.operands[index], right.operands[index], state,
          comparisonPath(state, path, "operands", index), primaryLocale, otherLocale)) return false;
    return true;
  }
  if (left.aspect !== right.aspect ||
      !sameCondition(left.measurement, right.measurement, state, comparisonPath(state, path, "measurement")) ||
      !sameArgumentMeaning(left, right, state, path)) return false;
  // A retained measurement primitive can independently qualify the
  // observation. Check only the wording the instruction can select,
  // after comparing the definite facts (including the cutoff).
  if (left.measurement && right.measurement && state?.policy.unknownContent !== "ignore") {
    const labels = (node: typeof left) => getPrimitiveTranslations(node.sourceExtensions?.find(field =>
      field.url === "measurement")?.extension?.find(field => field.url === "text")?._valueString);
    const first = labels(left), second = labels(right);
    if (state?.policy.unknownContent === "exact" && !equalStructuredValues(first, second)) return false;
    for (const locale of new Set([...Object.keys(first ?? {}), ...Object.keys(second ?? {}),
      ...Object.keys(left.i18n ?? {}), ...Object.keys(right.i18n ?? {})])) {
      const selected = (node: typeof left) => measurementConditionWordingCovered(node, locale)
        ? localizedValue(node.i18n, locale) : measurementTextTranslation(node, locale) ?? localizedValue(node.i18n, locale);
      const a = selected(left), b = selected(right);
      if (a === b || (a ?? left.measurement.text) === (b ?? right.measurement.text)) continue;
      if (!state || state.policy.unknownContent === "exact") return false;
      return uncertain(state, path, a, b, "uncompared-modifier");
    }
  }
  return true;
}

export function administrationDifference(
  left: CanonicalAdministration, right: CanonicalAdministration, path: string, supplied: WordingAgreement,
  opaque: OpaqueWordingPair[] = []
): DosageDifference | undefined {
  const state = supplied.comparison;
  const leftGraph = left.syntax?.instructionGraph, rightGraph = right.syntax?.instructionGraph;
  // Explicit locales take precedence over the languages retained with the graphs.
  const wording = { ...supplied, primaryLocale: supplied.primaryLocale || leftGraph?.sourceLocale || "",
    otherLocale: supplied.otherLocale || rightGraph?.sourceLocale || "" };
  const difference = firstDifference(left, right, path, {
    kind: false, syntax: false, provenance: false,
    text: state?.policy.narrative === "preserve" ? undefined : false, stageOrdinal: false,
    sourceMember: state?.policy.generatedIds === "preserve" ? undefined : false, phasePredecessors: false,
    choice: state?.policy.generatedIds === "preserve" ? undefined : false,
    schedule: false, provisionalSchedule: false, additionalInstructions: false, patientInstruction: false,
    asNeeded: (a, b) => Boolean(a) === Boolean(b),
    choiceIssue: (a, b) => Boolean(a) === Boolean(b),
    phaseOriginIssue: (a, b) => Boolean(a) === Boolean(b),
    amounts: ordered((a, b) => sameAmount(a, b, state, comparisonPath(state, path, "amounts"))),
    carrierVolume: (a, b) => sameMeasure(a, b, state, comparisonPath(state, path, "carrierVolume")), target: sameSite, route: sameConcept,
    method: () => sameMethod(left, right), siteSpatialRelation: sameSpatial,
    predicate: (a, b) => sameCondition(a, b, state, comparisonPath(state, path, "predicate")),
    calendarPredicate: (a, b) => sameCondition(a, b, state, comparisonPath(state, path, "calendarPredicate")),
    safety: (a, b) => sameSafety(a, b, state, comparisonPath(state, path, "safety")),
    limits: ordered((a, b) => sameLimit(a, b, state, comparisonPath(state, path, "limits"))),
    cycleDays: sameCycleDays,
    excludedDates: (a, b) => sameOrderedPolicy(a, b, state), excludedWeekdays: (a, b) => sameOrderedPolicy(a, b, state),
    phaseStart: (a, b) => sameBoundary(a, b, state, comparisonPath(state, path, "phaseStart")),
    phaseEnd: (a, b) => sameBoundary(a, b, state, comparisonPath(state, path, "phaseEnd")),
    phaseOrigin: (a, b) => sameDuration(a, b, state, comparisonPath(state, path, "phaseOrigin")),
    siteReference: (a, b) => equivalent(a, b, (x, y) => x.reference === y.reference && x.type === y.type &&
      equalStructuredValues(x.identifier, y.identifier) && (x.reference || x.identifier ? true : x.display === y.display)),
    anchoredLength: (a, b) => equivalent(a, b, (x, y) => sameDuration(x.quantity, y.quantity, state, comparisonPath(state, path, "anchoredLength.quantity")) &&
        sameDurationRange(x.range, y.range, state, comparisonPath(state, path, "anchoredLength.range")))
  }, state) ?? timingDifference(left.schedule ?? {}, right.schedule ?? {}, comparisonPath(state, path, "schedule"), state) ??
    (Boolean(left.provisionalSchedule) !== Boolean(right.provisionalSchedule)
      ? differenceAt(state, comparisonPath(state, path, "provisionalSchedule"),
          state && !state.diagnostics ? undefined : left.provisionalSchedule,
          state && !state.diagnostics ? undefined : right.provisionalSchedule)
      : timingDifference(left.provisionalSchedule ?? {}, right.provisionalSchedule ?? {},
          comparisonPath(state, path, "provisionalSchedule"), state));
  if (difference) return difference;
  const restrictions = (a: CanonicalAdministration) => a.syntax?.site?.restrictions?.map(({ relation, predicate }) =>
    ({ relation, form: predicate.form, lemma: predicate.lemma, focus: predicate.focusText ?? predicate.text }));
  if (!equalStructuredValues(restrictions(left), restrictions(right)))
    return differenceAt(state, comparisonPath(state, path, "target.restrictions"),
      state && !state.diagnostics ? undefined : restrictions(left), state && !state.diagnostics ? undefined : restrictions(right));
  const prn = prnDifference(left, right, comparisonPath(state, path, "asNeededFor"), wording);
  if (prn) return prn;

  const before = adviceEvidence(left), after = adviceEvidence(right);
  if (!ordered<AdviceFrame>((a, b) => sameFrame(a, b, state, comparisonPath(state, path, "instructionGraph.actions")))(before.actions, after.actions) ||
      !equivalent(leftGraph?.relations, rightGraph?.relations, (left, right) =>
        left.length === right.length && left.every((relation, index) => {
          const other = right[index];
          return relation.kind === other.kind && relation.fromActionIndex === other.fromActionIndex &&
            relation.toActionIndex === other.toActionIndex &&
            equivalent(relation.condition, other.condition, (a, b) => sameInstructionCondition(a, b, state,
              comparisonPath(state, path, "instructionGraph.condition"), wording.primaryLocale, wording.otherLocale)) &&
            equivalent(relation.conditionTiming, other.conditionTiming, (a, b) => sameArgumentMeaning(a, b, state, comparisonPath(state, path, "instructionGraph.conditionTiming")));
        })))
    return differenceAt(state, comparisonPath(state, path, "instructionGraph"), leftGraph, rightGraph);

  const patientPath = comparisonPath(state, path, "patientInstruction");
  const patientElement = left.provenance?.data._patientInstruction as FhirCodeableConcept["_text"];
  const otherPatientElement = right.provenance?.data._patientInstruction as FhirCodeableConcept["_text"];
  const patientConflict = before.patient && after.patient &&
    translationDifference(before.patient, after.patient, patientPath, wording, patientElement, otherPatientElement);
  if (!patientConflict && !wordingAgrees(before.patient, after.patient, patientPath, wording, patientElement, otherPatientElement))
    return differenceAt(state, patientPath, before.patient, after.patient,
      before.patient && after.patient ? "unpaired-text" : "different-meaning");

  const beforeRows = (left.additionalInstructions ?? []).map((row, index) => ({ row: row as FhirCodeableConcept, index }))
    .filter(item => !before.extraRows.has(item.index));
  const afterRows = (right.additionalInstructions ?? []).map((row, index) => ({ row: row as FhirCodeableConcept, index }))
    .filter(item => !after.extraRows.has(item.index));
  const rowsPath = comparisonPath(state, path, "additionalInstructions");
  if (beforeRows.length !== afterRows.length)
    return differenceAt(state, rowsPath, state && !state.diagnostics ? undefined : beforeRows.map(item => item.row),
      state && !state.diagnostics ? undefined : afterRows.map(item => item.row));
  const agreedRows: AgreedRow[] = [];
  // Conflicting translations leave wording unresolved, so a clinical difference in any row comes first.
  let conflict = patientConflict || undefined;
  for (let i = 0; i < beforeRows.length; i++) {
    const { row: a, index } = beforeRows[i], { row: b, index: otherIndex } = afterRows[i];
    const rowPath = `${rowsPath}[${index}]`;
    if (!sameSet(identities(a), identities(b)) || !ordered<AdviceFrame>((x, y) => sameFrame(x, y, state, rowPath))(
      adviceFrames(left.syntax?.additionalInstructions?.[index], a),
      adviceFrames(right.syntax?.additionalInstructions?.[otherIndex], b)))
      return differenceAt(state, rowPath, a, b);
    agreedRows.push([{ value: a.text, element: a._text, locale: normalizeLocaleTag(wording.primaryLocale) },
      { value: b.text, element: b._text, locale: normalizeLocaleTag(wording.otherLocale) }]);
    // A code settles stock wording in any language; only its supplied translations can conflict.
    const stock = adviceUsesStockWording(a) && adviceUsesStockWording(b);
    const rowConflict = translationDifference(stock ? undefined : a.text, stock ? undefined : b.text, rowPath, wording, a._text, b._text);
    conflict ??= rowConflict;
    if (!stock && !rowConflict && !wordingAgrees(a.text, b.text, rowPath, wording, a._text, b._text))
      return differenceAt(state, rowPath, a.text, b.text, "unpaired-text");
  }
  return conflict ?? opaqueWordingDifference(leftGraph, rightGraph, agreedRows,
    comparisonPath(state, path, "instructionGraph.opaqueSpans"), wording, opaque);
}

type AgreedRow = readonly [left: PrimitiveWording, right: PrimitiveWording];

interface OpaqueFragment {
  index: number;
  text: string;
  wording: PrimitiveWording;
  /** Wording a label shows in the other side's language. */
  shown?: string;
  /** Agreed advice row holding the fragment, or -1 outside agreed advice. */
  row: number;
  /** Position among fragments of that row with the same text, and with the same shown wording. */
  occurrence: number;
  shownOccurrence: number;
}

function fillsRow(row: PrimitiveWording, text: string): boolean {
  return row.value?.trim() === text.trim();
}

/** Unparsed fragments of one side. Those inside agreed advice are indexed, per row and for all
 * rows, by their text (":") and by the wording shown to the other side ("<"); one that fills
 * its row is indexed by the row itself. */
function opaqueFragments(graph: CanonicalInstructionGraph | undefined, rows: readonly AgreedRow[], side: 0 | 1, locale: string, peer: string | undefined) {
  const spans = empty(graph?.opaqueSpans), advice = new Map<string, OpaqueFragment[]>();
  const ranges = spans.length ? rows.map(row => instructionSourceRange(graph!, row[side].value)) : [];
  const items = spans.map((span, index): OpaqueFragment => {
    const { text } = span, wording = opaqueWording(graph!, span, locale);
    const shown = peer && primitiveWordingFor(wording, peer) || undefined;
    // A fragment's own translation must also occur in the agreed row.
    const row = ranges.findIndex((range, i) => !!range && range.start <= span.start && span.end <= range.end &&
      (shown === undefined || shown === text || !!rows[i][1 - side].value?.includes(shown)));
    const item = { index, text, wording, shown, row, occurrence: row < 0 ? 0 : advice.get(`${row}:${text}`)?.length ?? 0,
      shownOccurrence: row < 0 || shown === undefined ? 0 : advice.get(`${row}<${shown}`)?.length ?? 0 };
    if (row >= 0) {
      const keys = [`${row}:${text}`, `:${text}`];
      if (shown !== undefined) keys.push(`${row}<${shown}`, `<${shown}`);
      if (fillsRow(rows[row][side], text)) keys.push(`${row}`);
      for (const key of keys) {
        const bucket = advice.get(key);
        if (bucket) bucket.push(item);
        else advice.set(key, [item]);
      }
    }
    return item;
  });
  return { items, advice };
}
type OpaqueFragments = ReturnType<typeof opaqueFragments>;

/** The fragment of the other side's agreed advice proven to match by the same text, by a
 * translation a label would show, or by filling the same row. Each kind of evidence counts its own
 * repeats, matches them by occurrence, and is ambiguous when the sides repeat it a different number
 * of times. The evidence shared by the fewest fragments decides. */
function adviceMatch(item: OpaqueFragment, own: OpaqueFragments, other: OpaqueFragments): OpaqueFragment | undefined {
  const row = item.row < 0 ? "" : `${item.row}`, { text, shown, occurrence, shownOccurrence } = item;
  let repeats = Infinity, match: OpaqueFragment | undefined;
  const consider = (ownKey: string, otherKey: string, position: number) => {
    const count = item.row < 0 ? 1 : own.advice.get(ownKey)!.length, matches = other.advice.get(otherKey);
    if (matches?.length === count && count < repeats) { repeats = count; match = matches[position]; }
  };
  consider(`${row}:${text}`, `${row}:${text}`, occurrence);
  if (shown !== undefined) consider(`${row}<${shown}`, `${row}:${shown}`, shownOccurrence);
  consider(`${row}:${text}`, `${row}<${text}`, occurrence);
  if (own.advice.get(row)?.[0] === item) consider(row, row, 0);
  return match;
}

/** Match unparsed fragments once their advice rows agree. A confirmed path pairs the same
 * position on both sides, unless agreed advice places the two differently. Fragments inside
 * agreed advice match in any order and may stay unmatched, since boundaries differ between
 * languages. Fragments outside it must all match, with proof and in authored order. */
function matchOpaqueFragments(left: OpaqueFragments, right: OpaqueFragments, confirmed: (a: OpaqueFragment) => boolean) {
  const pairs: Array<[a: OpaqueFragment, b: OpaqueFragment, confirmed: boolean]> = [], used = new Set<OpaqueFragment>();
  const take = (a: OpaqueFragment | undefined, b: OpaqueFragment | undefined, byPath = false) => {
    if (!a || !b || used.has(a) || used.has(b)) return false;
    used.add(a).add(b);
    pairs.push([a, b, byPath]);
    return true;
  };
  for (const a of left.items) if (confirmed(a) && a.row === right.items[a.index]?.row) take(a, right.items[a.index], true);
  // Both sides must select each other, so the result does not depend on which is first.
  for (const a of left.items) if (a.row >= 0) {
    const b = adviceMatch(a, left, right);
    if (b && adviceMatch(b, right, left) === a) take(a, b);
  }
  const outside = (item: OpaqueFragment) => item.row < 0 && !used.has(item);
  const before = left.items.filter(outside), after = right.items.filter(outside);
  // Offer two texts for confirmation only where confirming that path would pair them.
  const unresolved = (item: OpaqueFragment) => {
    const a: OpaqueFragment | undefined = left.items[item.index], b: OpaqueFragment | undefined = right.items[item.index];
    const offered = before.length === after.length && a && b && outside(a) && outside(b);
    return { pairs, unresolved: offered ? [a, b] : item === a ? [a] : [undefined, b] };
  };
  let i = 0, j = 0;
  while (i < before.length || j < after.length) {
    const a: OpaqueFragment | undefined = before[i], b: OpaqueFragment | undefined = after[j];
    if (a && b && (a.text === b.text || a.shown === b.text || b.shown === a.text) && take(a, b)) { i++; j++; }
    // Only one side's source may locate the advice that holds this wording.
    else if (a && take(a, adviceMatch(a, left, right))) i++;
    else if (b && take(adviceMatch(b, right, left), b)) j++;
    else return unresolved(a ?? b);
  }
  return { pairs, unresolved: undefined };
}

/** Unparsed wording has no typed meaning to compare, so it stays unresolved without a match
 * or when the translations for one locale differ. Matches are kept for composition. */
function opaqueWordingDifference(
  leftGraph: CanonicalInstructionGraph | undefined, rightGraph: CanonicalInstructionGraph | undefined,
  rows: readonly AgreedRow[], path: string, wording: WordingAgreement, agreed: OpaqueWordingPair[]
): DosageDifference | undefined {
  const state = wording.comparison;
  if (!leftGraph?.opaqueSpans?.length && !rightGraph?.opaqueSpans?.length || state?.policy.narrative === "ignore") return undefined;
  const left = opaqueFragments(leftGraph, rows, 0, wording.primaryLocale, opaqueSourceLocale(rightGraph, wording.otherLocale)), before = left.items;
  const right = opaqueFragments(rightGraph, rows, 1, wording.otherLocale, opaqueSourceLocale(leftGraph, wording.primaryLocale)), after = right.items;
  const slot = (item: OpaqueFragment) => comparisonPath(state, path, undefined, item.index);
  let difference: DosageDifference | undefined;
  const reportAt = (item: OpaqueFragment): Parameters<typeof visitIncomingTranslations>[3] => (locale, value, previous, conflict) => {
    if (conflict) difference ??= differenceAt(state, `${slot(item)}[${locale}]`, previous, value, "different-translation");
  };
  // A label shows one wording per language, so each side must agree with itself first.
  for (const item of [...before, ...after]) {
    const { value, element, locale } = item.wording;
    if (element) visitIncomingTranslations({ value, locale }, { element }, "skip", reportAt(item));
    if (difference) return difference;
  }
  const { pairs, unresolved } = matchOpaqueFragments(left, right, item => wording.pairedText.has(slot(item)));
  for (const [a, b, confirmed] of pairs) {
    visitIncomingTranslations(a.wording, b.wording, "check", reportAt(a));
    // A label shows a complete advice row instead of its fragment, so the
    // other side's fragment must agree with that row too.
    if (a.row >= 0 && fillsRow(rows[a.row][0], a.text))
      visitIncomingTranslations(rows[a.row][0], b.wording, "check", reportAt(a));
    if (b.row >= 0 && fillsRow(rows[b.row][1], b.text))
      visitIncomingTranslations(a.wording, rows[b.row][1], "check", reportAt(a));
    if (difference) return difference;
    agreed.push([a.index, b.index, confirmed]);
  }
  if (!unresolved) return undefined;
  const [a, b] = unresolved;
  return a && b || before.length === after.length
    ? differenceAt(state, slot((a ?? b)!), a?.text, b?.text, "unpaired-text")
    : differenceAt(state, path, before.map(item => item.text), after.map(item => item.text), "unpaired-text");
}

export function stageDifference(left: CanonicalStage, right: CanonicalStage, path: string, state?: ComparisonState): DosageDifference | undefined {
  const unknownCount = Boolean(state && (left.countUnresolved || right.countUnresolved));
  if (unknownCount) uncertain(state, comparisonPath(state, path, "count"), left.count, right.count, "unknown-value");
  return firstDifference(left, right, path, {
    administrations: false, provenance: false, countUnresolved: unknownCount ? false : undefined,
    start: (a, b) => sameBoundary(a, b, state, comparisonPath(state, path, "start")),
    end: (a, b) => sameBoundary(a, b, state, comparisonPath(state, path, "end")),
    safety: (a, b) => sameSafety(a, b, state, comparisonPath(state, path, "safety")),
    count: unknownCount ? false : (a, b) => (a ?? 1) === (b ?? 1)
  }, state);
}

export function courseDifference(left: CanonicalCourse, right: CanonicalCourse, state?: ComparisonState): DosageDifference | undefined {
  const unknownCount = Boolean(state && (left.cycleCountUnresolved || right.cycleCountUnresolved));
  if (unknownCount) uncertain(state, "cycleCount", left.cycleCount, right.cycleCount, "unknown-value");
  return firstDifference(left, right, "", {
    cycleCount: unknownCount ? false : undefined, cycleCountUnresolved: unknownCount ? false : undefined,
    instruction: state?.policy.narrative === "preserve" ? undefined : false,
    kind: false, stages: false, provenance: false, trackCycles: false,
    safety: (a, b) => sameSafety(a, b, state, "safety"),
    cycleInterval: (a, b) => sameDuration(a, b, state, "cycleInterval")
  }, state);
}

export function memberSiteIdentity(a: CanonicalAdministration): string | undefined {
  const codes = identities(a.target);
  return codes.length ? codes.sort().join(",") : undefined;
}

/** Independent members can also be fixed to different authored clocks or calendar anchors. */
export function memberTimingIdentity(a: CanonicalAdministration): string | undefined {
  const timing = a.schedule ?? a.provisionalSchedule;
  const repeat = timing?.recurrence;
  const fields = [timing?.explicitEvents, repeat?.clocks, repeat?.anchors, repeat?.dayOfWeek, repeat?.monthDays];
  if (fields.every(field => !field?.length)) return undefined;
  return (a.schedule ? "s:" : "p:") + fields.map(field => field?.slice().sort().join(",") ?? "").join("|");
}

export { sameDuration };

/** Indices of two matching unparsed fragments, and whether a confirmed path paired them. */
export type OpaqueWordingPair = readonly [left: number, right: number, confirmed: boolean];

export interface DosageMemberPair {
  left: CanonicalAdministration;
  right: CanonicalAdministration;
  path: string;
  /** Unparsed fragments whose wording agreed. */
  opaque: readonly OpaqueWordingPair[];
}

const comparedModifiers = new Set([
  COURSE_CYCLE_COUNT_EXTENSION_URL, COURSE_TRACK_CYCLE_EXTENSION_URL, DOSAGE_ALTERNATIVE_CHOICE_URL,
  DOSAGE_CONDITION_R5_URL, DOSAGE_DETAILS_R5_URL, DOSAGE_EXCLUDED_DATES_R5_URL, PARALLEL_COMPONENT_PHASE_ORIGIN_URL,
  ADMINISTRATION_OFFSET_EXTENSION_URL, ANCHORED_COURSE_DURATION_EXTENSION_URL,
  CYCLE_DAY_ELIGIBILITY_EXTENSION_URL, PROVISIONAL_TIMING_EXTENSION_URL, R6_SCOPED_SAFETY_MODIFIER_URL
]);


const clinicalExtensions = new Set([
  ...comparedModifiers, DOSAGE_DOSE_ALLOCATION_EXTENSION_URL, CONDITION_ALLOCATION_UNRESOLVED_EXTENSION_URL,
  DOSAGE_EXCLUDED_WEEKDAYS_R5_URL, MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL,
  DOSAGE_RENDERED_INSTRUCTION_R5_URL, DOSAGE_RETAINED_R5_SEQUENCE_URL, DOSAGE_RECONCILIATION_SOURCE_URL,
  R5_SOURCE_ONLY_MAXIMUM_URL, R6_DRAFT_STEPS_SOURCE_URL, R6_SINGLE_STEP_SAFETY_SOURCE_URL,
  INFUSION_CARRIER_MATERIAL_EXTENSION_URL, INFUSION_CARRIER_VOLUME_EXTENSION_URL,
  TIMING_FREQUENCY_MIN_EXTENSION_URL, TIMING_FREQUENCY_WITHIN_DAY_EXTENSION_URL,
  TIMING_ADMINISTRATION_DURATION_EXTENSION_URL, TIMING_OFFSET_MIN_EXTENSION_URL, TIMING_OFFSET_MAX_EXTENSION_URL,
  TIMING_OFFSET_EXACT_EXTENSION_URL, TIMING_ACTIVITY_WINDOW_EXTENSION_URL, TIMING_EVENT_WINDOW_EXTENSION_URL,
  TIMING_ADDITIONAL_CLOCK_EXTENSION_URL, TIMING_CLOCK_WINDOW_EXTENSION_URL, TIMING_DAY_OF_MONTH_EXTENSION_URL,
  TIMING_WEEKDAY_ORDINAL_EXTENSION_URL, TIMING_OCCURRENCE_CAP_EXTENSION_URL, TIMING_SHARED_COUNT_EXTENSION_URL,
  TIMING_EVENT_CALENDAR_SOURCE_EXTENSION_URL, PRN_TRIGGER_PHASE_EXTENSION_URL, BODY_SITE_RESTRICTION_EXTENSION_URL,
  BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL, FHIR_LANGUAGE_EXTENSION_URL, FHIR_TRANSLATION_EXTENSION_URL
]);

const COURSE_WIRE_FIELDS = new Set(["id", "extension", "modifierExtension", "step", "renderedInstruction", "repeatCycle", "safety"]);
const STAGE_WIRE_FIELDS = new Set(["id", "extension", "modifierExtension", "component", "start", "end", "repeat", "count", "safety"]);
const ADMINISTRATION_WIRE_FIELDS = new Set([
  "id", "extension", "modifierExtension", "sequence", "text", "additionalInstruction", "patientInstruction", "timing",
  "asNeeded", "asNeededBoolean", "asNeededCodeableConcept", "asNeededFor", "condition", "site", "route", "method",
  "doseAndRate", "maxDosePerPeriod", "maxDosePerAdministration", "maxDosePerLifetime", "limit", "safety"
]);

function opaqueDifference(left: unknown, right: unknown, path: string, state: ComparisonState): DosageDifference | undefined {
  if (state.policy.unknownContent === "ignore") return undefined;
  const absent = (value: unknown) => value === undefined || Array.isArray(value) && value.length === 0;
  if (absent(left) && absent(right)) return undefined;
  if (state.policy.unknownContent === "indeterminate") {
    uncertain(state, path, left, right, "unknown-content");
    return undefined;
  }
  return equalStructuredValues(left, right) ? undefined : differenceAt(state, path, left, right);
}

/** Retained clinical extensions stay at their owning field; no wire projection or JSON copy is needed. */
function retainedMetadataDifference(left: unknown, right: unknown, path: string, state: ComparisonState,
  fields?: ReadonlySet<string>, children?: ReadonlySet<string>, conditionSource = false): DosageDifference | undefined {
  if (left === undefined && right === undefined) return undefined;
  if (Array.isArray(left) || Array.isArray(right)) {
    const a = Array.isArray(left) ? left : [], b = Array.isArray(right) ? right : [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const difference = retainedMetadataDifference(a[i], b[i], comparisonPath(state, path, undefined, i), state,
        undefined, undefined, conditionSource);
      if (difference) return difference;
    }
    return undefined;
  }
  const a = left && typeof left === "object" ? left as Record<string, unknown> : {};
  const b = right && typeof right === "object" ? right as Record<string, unknown> : {};
  const compare = (key: string): DosageDifference | undefined => {
    if (children?.has(key) || key === "i18n") return undefined;
    const slot = comparisonPath(state, path, key);
    if (key === "id") return state.policy.generatedIds === "preserve" && a[key] !== b[key]
      ? differenceAt(state, slot, a[key], b[key]) : undefined;
    if (key === "extension" || key === "modifierExtension") {
      const unknown = (value: unknown) => {
        let selectedLogic = false;
        const retained: FhirR6Extension[] = [];
        for (const entry of Array.isArray(value) ? value as FhirR6Extension[] : []) {
          if (conditionSource && key === "extension" && entry.url === DOSAGE_CONDITION_R6_LOGIC_URL) {
            const selected = !selectedLogic; selectedLogic = true;
            if (selected && isModeledR6ConditionLogic(entry)) continue;
          }
          if (!clinicalExtensions.has(entry.url)) retained.push(entry);
        }
        return retained;
      };
      return opaqueDifference(unknown(a[key]), unknown(b[key]), slot, state);
    }
    if (fields && !fields.has(key) && key.charAt(0) !== "_")
      return opaqueDifference(a[key], b[key], slot, state);
    if (a[key] && typeof a[key] === "object" || b[key] && typeof b[key] === "object")
      return retainedMetadataDifference(a[key], b[key], slot, state, undefined, undefined,
        fields === ADMINISTRATION_WIRE_FIELDS && key === "condition");
    return undefined;
  };
  for (const key of Object.keys(a)) { const difference = compare(key); if (difference) return difference; }
  for (const key of Object.keys(b)) if (!Object.prototype.hasOwnProperty.call(a, key)) {
    const difference = compare(key); if (difference) return difference;
  }
  return undefined;
}

const HEADER_CHILDREN = new Set(["step"]);
const STAGE_CHILDREN = new Set(["component"]);

type WireMetadata = Pick<FhirR6Dosage, "extension" | "modifierExtension">;
function opaqueModifiers(owner: WireMetadata | undefined, state?: ComparisonState): FhirR6Extension[] | undefined {
  return owner?.modifierExtension?.filter(entry => !(state ? clinicalExtensions : comparedModifiers).has(entry.url));
}

function compareModifiers(
  left: WireMetadata | undefined, right: WireMetadata | undefined, path: string, state?: ComparisonState
): DosageDifference | undefined {
  const primary = opaqueModifiers(left, state) ?? [], other = opaqueModifiers(right, state) ?? [];
  if (state?.policy.unknownContent === "ignore") return undefined;
  if (state?.policy.unknownContent === "indeterminate" && (primary.length || other.length)) {
    uncertain(state, comparisonPath(state, path, "modifierExtension"), primary, other, "unknown-content");
    return undefined;
  }
  if (!equalStructuredValues(primary, other))
    return differenceAt(state, comparisonPath(state, path, "modifierExtension"), primary, other,
      state ? "different-meaning" : "uncompared-modifier");
  return undefined;
}

/** The native text fallback is a display value, not the identity of an unknown R6 condition choice. */
function conditionSources(a: CanonicalAdministration) {
  return a.provenance?.retained?.condition ?? (a.provenance?.data as FhirR6Dosage | undefined)?.condition;
}

function unmodeledConditions(source: ReturnType<typeof conditionSources>, other: typeof source,
  sourceLocale: string, otherLocale: string, exactMode = false) {
  let qualifiers: string[] | undefined;
  const opaque = (source ?? []).filter((condition, index) => {
    const native = getDosageCondition({ condition: [condition] });
    // The typed predicate owns its generated wording. Independent context
    // on the enclosing R6 condition must agree before merging or comparing.
    const text = condition.text?.trim() || getPrimitiveTranslation(condition._text, sourceLocale) ||
      firstTranslationContent(condition._text);
    const peer = other?.[index];
    const peerText = peer?.text?.trim() || getPrimitiveTranslation(peer?._text, otherLocale) ||
      firstTranslationContent(peer?._text);
    if (native && text && text !== peerText &&
        condition.extension?.some(entry => entry.url === DOSAGE_CONDITION_R6_LOGIC_URL) &&
        !(peerText && (getPrimitiveTranslation(condition._text, otherLocale) === peerText ||
          getPrimitiveTranslation(peer?._text, sourceLocale) === text)) &&
        !conditionLogicCoversWording(native, text)) (qualifiers ??= [])[index] = text;
    // A common display label in one language is not evidence for the
    // other supplied clinical qualifiers. Check all unmatched labels in
    // both directions; generated predicate wording needs no text pairing.
    if (native && condition._text && !qualifiers?.[index] &&
        condition.extension?.some(entry => entry.url === DOSAGE_CONDITION_R6_LOGIC_URL)) {
      const extra = firstTranslationContent(condition._text, label =>
        label !== text && label !== peerText &&
        !firstTranslationContent(peer?._text, otherLabel => otherLabel === label) &&
        !conditionLogicCoversWording(native, label));
      if (extra) (qualifiers ??= [])[index] = extra;
      else if (exactMode) {
        const own = getPrimitiveTranslations(condition._text);
        const otherMap = getPrimitiveTranslations(peer?._text);
        if (own) for (const lang of Object.keys(own)) {
          const val = own[lang]?.trim();
          if (val && val !== otherMap?.[lang]?.trim() && !conditionLogicCoversWording(native, val)) {
            (qualifiers ??= [])[index] = val;
            break;
          }
        }
      }
    }
    const details = condition.details;
    // Observation context can be attached to the concept even when the
    // enclosing condition has no label and the logic owns the predicate.
    if (native && details && !qualifiers?.[index] &&
        condition.extension?.some(entry => entry.url === DOSAGE_CONDITION_R6_LOGIC_URL)) {
      const wording = details.text?.trim();
      const otherDetails = peer?.details;
      const independent = (label: string) => label !== otherDetails?.text?.trim() &&
        !firstTranslationContent(otherDetails?._text, otherLabel => otherLabel === label) &&
        !conditionLogicCoversWording(native, label);
      let extra = wording && independent(wording) ? wording : firstTranslationContent(details._text, independent);
      if (!extra && exactMode && details._text) {
        const own = getPrimitiveTranslations(details._text);
        const otherMap = getPrimitiveTranslations(otherDetails?._text);
        if (own) for (const lang of Object.keys(own)) {
          const val = own[lang]?.trim();
          if (val && val !== otherMap?.[lang]?.trim() && !conditionLogicCoversWording(native, val)) {
            extra = val;
            break;
          }
        }
      }
      if (extra) (qualifiers ??= [])[index] = extra;
    }
    if (native?.kind === "text" || condition.modifierExtension?.length) return true;
    if (!details?.coding?.length) return false;
    return native?.kind !== "state" || details.coding.length !== 1 ||
      !equalStructuredValues(details.coding[0], native.finding) ||
      Object.keys(details).some(key => key !== "text" && key !== "coding");
  });
  return { opaque, qualifiers };
}

/** Keep concurrency order from the primary. Different sites give a stable member identity across independently supplied wire order. */
function alignMembers(left: CanonicalAdministration[], right: CanonicalAdministration[],
  identity: (member: CanonicalAdministration) => string | undefined
): CanonicalAdministration[] | undefined {
  if (left.length !== right.length) return undefined;
  if (left.length <= 1) return right;
  const bySite = new Map<string, CanonicalAdministration>();
  for (const member of right) {
    const key = identity(member);
    if (key === undefined || bySite.has(key)) return undefined;
    bySite.set(key, member);
  }
  const aligned: CanonicalAdministration[] = [];
  for (const member of left) {
    const key = identity(member);
    const corresponding = key === undefined ? undefined : bySite.get(key);
    if (!corresponding) return undefined;
    aligned.push(corresponding);
    bySite.delete(key!);
  }
  return aligned;
}

function bindIdentity<T>(forward: Map<T, T>, reverse: Set<T>, left: T, right: T): boolean {
  if (forward.has(left)) return forward.get(left) === right;
  if (reverse.has(right)) return false;
  forward.set(left, right);
  reverse.add(right);
  return true;
}

function sameBindings(
  pairs: readonly DosageMemberPair[], before: CanonicalCourse, after: CanonicalCourse, state?: ComparisonState
): DosageDifference | undefined {
  const members = new Map<number, number>();
  const reverse = new Set<number>();
  const groups = new Map<string, string>();
  const reverseGroups = new Set<string>();
  const branches = new Map<string, { forward: Map<string, string>; reverse: Set<string> }>();
  const allowances = new Map<string, string>();
  const reverseAllowances = new Set<string>();
  for (const pair of pairs) {
    const a = pair.left.sourceMember, b = pair.right.sourceMember;
    if (a === undefined && b === undefined) continue;
    if (a === undefined || b === undefined || !bindIdentity(members, reverse, a, b))
      return differenceAt(state, comparisonPath(state, pair.path, "sourceMember"), a, b, "ambiguous-alignment");
  }
  for (const pair of pairs) {
    const a = pair.left, b = pair.right;
    const primary = a.phasePredecessors?.map(member => members.get(member));
    // An absent and an empty list both describe a member without predecessors.
    if (!equalStructuredValues(primary ?? [], b.phasePredecessors ?? []))
      return differenceAt(state, comparisonPath(state, pair.path, "phasePredecessors"), a.phasePredecessors, b.phasePredecessors);
    for (const key of ["schedule", "provisionalSchedule"] as const) {
      const allowance = a[key]?.recurrence?.sharedCount, otherAllowance = b[key]?.recurrence?.sharedCount;
      if (allowance && otherAllowance && !bindIdentity(allowances, reverseAllowances, allowance.groupId, otherAllowance.groupId))
        return differenceAt(state, comparisonPath(state, pair.path, key + ".recurrence.sharedCount"), allowance, otherAllowance);
    }
    for (let x = a.choice, y = b.choice; x || y; x = x.nested, y = y.nested) {
      if (!x || !y || !bindIdentity(groups, reverseGroups, x.groupId, y.groupId))
        return differenceAt(state, comparisonPath(state, pair.path, "choice"), x, y);
      let group = branches.get(x.groupId);
      if (!group) branches.set(x.groupId, group = { forward: new Map(), reverse: new Set() });
      if (!bindIdentity(group.forward, group.reverse, x.branchId, y.branchId))
        return differenceAt(state, comparisonPath(state, pair.path, "choice"), x, y);
    }
  }
  const tracks = before.trackCycles ?? [], other = after.trackCycles ?? [];
  const byMember = new Map(other.map(track => [track.members[0], track]));
  if (tracks.length !== other.length || tracks.some(track => {
    const ids = track.members.map(member => members.get(member));
    const target = byMember.get(ids[0]!);
    const unknownCount = Boolean(state && target && (track.countUnresolved || target.countUnresolved));
    if (unknownCount) uncertain(state, "trackCycles.count", track.count, target!.count, "unknown-value");
    return !target || !equalStructuredValues(ids, target.members) || !sameDuration(track.interval, target.interval, state, "trackCycles.interval") ||
      !unknownCount && (track.count !== target.count || track.countUnresolved !== target.countUnresolved);
  })) return differenceAt(state, "trackCycles", tracks, other);
  return undefined;
}

/** Read-only clinical agreement shared by comparison and multilingual composition. */
export function agreeCanonicalCourses(
  left: CanonicalCourse, right: CanonicalCourse, wording: WordingAgreement
): { pairs: DosageMemberPair[]; difference?: DosageDifference } {
  const pairs: DosageMemberPair[] = [];
  const difference = canonicalCourseDifference(left, right, wording, pairs);
  return { pairs, difference };
}

/** The same traversal returns status only for the public boolean path. */
function canonicalCourseDifference(
  left: CanonicalCourse, right: CanonicalCourse, wording: WordingAgreement, pairs: DosageMemberPair[]
): DosageDifference | undefined {
  const state = wording.comparison;
  const headerConflict = courseDifference(left, right, state) ?? (state
    ? retainedMetadataDifference(left.provenance?.data, right.provenance?.data, "", state, COURSE_WIRE_FIELDS, HEADER_CHILDREN)
    : compareModifiers(left.provenance?.data, right.provenance?.data, ""));
  if (headerConflict) return headerConflict;
  if (left.stages.length !== right.stages.length)
    return differenceAt(state, "stages.length", left.stages.length, right.stages.length);

  let hasTypedAdministration = false;
  for (let i = 0; i < left.stages.length; i++) {
    const a = left.stages[i], b = right.stages[i], path = comparisonPath(state, "", "stages", i);
    const difference = stageDifference(a, b, path, state) ?? (state
      ? retainedMetadataDifference(a.provenance, b.provenance, path, state, STAGE_WIRE_FIELDS, STAGE_CHILDREN)
      : compareModifiers(a.provenance, b.provenance, path));
    if (difference) return difference;
    const aligned = state?.policy.ordering === "preserve"
      ? a.administrations.length === b.administrations.length ? b.administrations : undefined
      : alignMembers(a.administrations, b.administrations, memberSiteIdentity) ??
      alignMembers(a.administrations, b.administrations, member => {
        const timing = memberTimingIdentity(member);
        return timing && `${memberSiteIdentity(member) ?? ""}/${timing}`;
      });
    if (!aligned) {
      if (a.administrations.length !== b.administrations.length)
        return differenceAt(state, comparisonPath(state, path, "administrations.length"),
          a.administrations.length, b.administrations.length);
      // Without a unique clinical correspondence, a positional mismatch does
      // not prove a difference between unordered parallel administrations.
      // Composition retains its existing positional conflict diagnostics.
      if (state) return differenceAt(state, comparisonPath(state, path, "administrations"),
        state.diagnostics ? a.administrations.map(memberSiteIdentity) : undefined,
        state.diagnostics ? b.administrations.map(memberSiteIdentity) : undefined, "ambiguous-alignment");
      for (let index = 0; index < a.administrations.length; index++) {
        const mismatch = administrationDifference(a.administrations[index], b.administrations[index],
          comparisonPath(state, path, "administrations", index), wording);
        if (mismatch) return mismatch;
      }
      return differenceAt(state, comparisonPath(state, path, "administrations"),
        a.administrations.map(memberSiteIdentity), b.administrations.map(memberSiteIdentity), "ambiguous-alignment");
    }
    for (let j = 0; j < aligned.length; j++) {
      const first = a.administrations[j], translated = aligned[j];
      const memberPath = comparisonPath(state, path, "administrations", j);
      const opaque: OpaqueWordingPair[] = [];
      const conflict = administrationDifference(first, translated, memberPath, wording, opaque) ?? (state
        ? retainedMetadataDifference(first.provenance?.data, translated.provenance?.data, memberPath, state, ADMINISTRATION_WIRE_FIELDS)
        : compareModifiers(first.provenance?.data, translated.provenance?.data, memberPath) ??
          compareModifiers(first.schedule?.provenance, translated.schedule?.provenance, comparisonPath(state, memberPath, "schedule")) ??
          compareModifiers(first.provisionalSchedule?.provenance, translated.provisionalSchedule?.provenance,
            comparisonPath(state, memberPath, "provisionalSchedule")));
      if (conflict) {
        if (!state || conflict.reason === "different-meaning") return conflict;
        // Unpaired wording leaves this member uncertain, but cannot hide a
        // definite difference in another independently aligned member or stage.
        state.uncertainty = true;
        state.diagnostics?.push(conflict);
      }
      const source = conditionSources(first), other = conditionSources(translated);
      if (source?.length || other?.length) {
        const exactMode = state?.policy.unknownContent === "exact";
        const { opaque: primaryConditions, qualifiers } = unmodeledConditions(source, other,
          wording.primaryLocale, wording.otherLocale, exactMode);
        const { opaque: otherConditions, qualifiers: otherQualifiers } = unmodeledConditions(other, source,
          wording.otherLocale, wording.primaryLocale, exactMode);
        if ((qualifiers || otherQualifiers) && state?.policy.unknownContent !== "ignore") {
          const slot = comparisonPath(state, memberPath, "condition.text");
          if (state?.policy.unknownContent === "indeterminate")
            uncertain(state, slot, qualifiers, otherQualifiers, "uncompared-modifier");
          else return differenceAt(state, slot, qualifiers, otherQualifiers, state ? "different-meaning" : "unpaired-text");
        }
        if (state?.policy.unknownContent === "indeterminate" && (primaryConditions.length || otherConditions.length))
          uncertain(state, comparisonPath(state, memberPath, "condition"), primaryConditions, otherConditions, "unknown-content");
        else if (state?.policy.unknownContent !== "ignore" && !equalStructuredValues(primaryConditions, otherConditions))
          return differenceAt(state, comparisonPath(state, memberPath, "condition"), primaryConditions, otherConditions);
      }
      if (state && (first.contextIssue || translated.contextIssue))
        uncertain(state, memberPath, first, translated, "unknown-value");
      const timing = first.schedule ?? first.provisionalSchedule;
      hasTypedAdministration ||= Boolean(administrationHasAmountFacts(first) || timing?.recurrence?.period !== undefined ||
        timing?.recurrence?.clocks?.length || timing?.recurrence?.anchors?.length || timing?.explicitEvents?.length ||
        first.route?.coding?.length || first.method?.coding?.length || first.target?.coding?.length);
      pairs.push({ left: first, right: translated, path: memberPath, opaque });
    }
  }
  if (!hasTypedAdministration)
    return differenceAt(state, "stages", left.instruction, right.instruction, "ambiguous-alignment");
  return sameBindings(pairs, left, right, state);
}

function suppliedDosageData(input: DosageComparisonInput): unknown {
  if (!Array.isArray(input) && "meta" in input && "fhir" in input)
    return "items" in input ? input.fhirNext : input.fhir;
  return input;
}

function comparisonCourse(input: DosageComparisonInput): CanonicalCourse {
  if (!Array.isArray(input)) {
    if ("kind" in input) {
      if (input.kind === "course") return input;
      if (input.kind === "administration") return { kind: "course", stages: [{ administrations: [input] }] };
    }
    if ("meta" in input && "fhir" in input) {
      const native = input.meta.canonical;
      if (native.course) return native.course;
      if (native.administration) return { kind: "course", stages: [{ administrations: [native.administration] }] };
      return importCanonicalCourse("items" in input ? input : input.fhir);
    }
  } else if (input.length && "kind" in input[0] && input[0].kind === "administration") {
    return { kind: "course", stages: [{ administrations: input as CanonicalAdministration[] }] };
  }
  return importCanonicalCourse(input as Parameters<typeof importCanonicalCourse>[0]);
}

/** Scope comes from the supplied dosage owner, never from a nested metadata suffix. */
enum StructuralScope {
  Other, Row, Rows, Instruction, Steps, Step, Components, DoseEntries, DoseEntry,
  Timing, Repeat, Course, Stages, Stage, Administrations, Administration, Schedule, Recurrence
}

function suppliedStructuralScope(value: unknown): StructuralScope {
  if (Array.isArray(value)) return StructuralScope.Rows;
  if (!value || typeof value !== "object") return StructuralScope.Other;
  if ("kind" in value) return value.kind === "course" ? StructuralScope.Course :
    value.kind === "administration" ? StructuralScope.Administration : StructuralScope.Other;
  return "step" in value || "renderedInstruction" in value ? StructuralScope.Instruction : StructuralScope.Row;
}

function structuralChildScope(scope: StructuralScope, key: string): StructuralScope {
  if (scope === StructuralScope.Row && key === "doseAndRate") return StructuralScope.DoseEntries;
  if (scope === StructuralScope.Row && key === "timing") return StructuralScope.Timing;
  if (scope === StructuralScope.Timing && key === "repeat") return StructuralScope.Repeat;
  if (scope === StructuralScope.Instruction && key === "step") return StructuralScope.Steps;
  if (scope === StructuralScope.Step && key === "component") return StructuralScope.Components;
  if (scope === StructuralScope.Course && key === "stages") return StructuralScope.Stages;
  if (scope === StructuralScope.Stage && key === "administrations") return StructuralScope.Administrations;
  if (scope === StructuralScope.Administration && (key === "schedule" || key === "provisionalSchedule"))
    return StructuralScope.Schedule;
  if (scope === StructuralScope.Schedule && key === "recurrence") return StructuralScope.Recurrence;
  return StructuralScope.Other;
}

function structuralItemScope(scope: StructuralScope, item: unknown): StructuralScope {
  if (scope === StructuralScope.Rows && item && typeof item === "object" &&
      "kind" in item && item.kind === "administration") return StructuralScope.Administration;
  if (scope === StructuralScope.Rows || scope === StructuralScope.Components)
    return item && typeof item === "object" && !("kind" in item) ? StructuralScope.Row : StructuralScope.Other;
  if (scope === StructuralScope.Steps) return StructuralScope.Step;
  if (scope === StructuralScope.DoseEntries) return StructuralScope.DoseEntry;
  if (scope === StructuralScope.Stages) return StructuralScope.Stage;
  if (scope === StructuralScope.Administrations) return StructuralScope.Administration;
  return StructuralScope.Other;
}

/** Only the supplied wire/native schedule owner licenses unordered temporal collections. */
function temporalCollection(scope: StructuralScope, key: string): boolean {
  return scope === StructuralScope.Timing && key === "event" ||
    scope === StructuralScope.Repeat && (key === "dayOfWeek" || key === "when" || key === "timeOfDay") ||
    scope === StructuralScope.Schedule && key === "explicitEvents" ||
    scope === StructuralScope.Recurrence &&
      (key === "clocks" || key === "anchors" || key === "dayOfWeek" || key === "monthDays");
}

function ignoredStructuralKey(key: string, scope: StructuralScope, policy: Readonly<DosageComparisonPolicy>): boolean {
  return policy.generatedIds === "ignore" && key === "id" &&
      (scope === StructuralScope.Row || scope === StructuralScope.DoseEntry) ||
    policy.narrative === "ignore" && (scope === StructuralScope.Instruction && key === "renderedInstruction" ||
      scope === StructuralScope.Row && (key === "text" || key === "patientInstruction"));
}

function absentStructuralValue(value: unknown): boolean {
  return value === undefined || Array.isArray(value) && value.length === 0;
}

function structuralMismatch(diagnostics: DosageDifference[] | undefined, path: string, primary: unknown, other: unknown): false {
  if (diagnostics) diagnostics.push({ path, primary, other, reason: "different-meaning" });
  return false;
}

/** A primitive annotation belongs to its clock value, including omitted null companions. */
function sameAnnotatedClockItems(
  left: Record<string, unknown>, right: Record<string, unknown>, policy: Readonly<DosageComparisonPolicy>
): boolean {
  const a = left.timeOfDay as readonly unknown[] | undefined;
  const b = right.timeOfDay as readonly unknown[] | undefined;
  const annotationsA = left._timeOfDay as readonly unknown[] | undefined;
  const annotationsB = right._timeOfDay as readonly unknown[] | undefined;
  const lengthA = Math.max(a?.length ?? 0, annotationsA?.length ?? 0);
  const lengthB = Math.max(b?.length ?? 0, annotationsB?.length ?? 0);
  const sameItem = (i: number, j: number): boolean =>
    (a?.[i] ?? null) === (b?.[j] ?? null) &&
    sameStructuralData(annotationsA?.[i] ?? null, annotationsB?.[j] ?? null,
      policy, undefined, "", StructuralScope.Other);
  let sameOrder = lengthA === lengthB;
  if (sameOrder) for (let i = 0; i < lengthA; i++) {
    if (!sameItem(i, i)) { sameOrder = false; break; }
  }
  if (sameOrder) return true;
  if (policy.ordering === "multiset" && lengthA !== lengthB) return false;
  // Reuse the selected ordering policy without constructing paired objects.
  // Annotation contents keep ordinary ordered metadata comparison.
  const used = policy.ordering === "multiset" ? new Set<number>() : undefined;
  for (let i = 0; i < lengthA; i++) {
    let match = -1;
    for (let j = 0; j < lengthB; j++) if (!used?.has(j) && sameItem(i, j)) { match = j; break; }
    if (match < 0) return false;
    used?.add(match);
  }
  if (!used) for (let j = 0; j < lengthB; j++) {
    let match = false;
    for (let i = 0; i < lengthA; i++) if (sameItem(i, j)) { match = true; break; }
    if (!match) return false;
  }
  return true;
}

/** One direct saved-data walker: no normalized copy, path construction, or diagnostic allocation for boolean calls. */
function sameStructuralData(left: unknown, right: unknown, policy: Readonly<DosageComparisonPolicy>,
  diagnostics: DosageDifference[] | undefined, path: string, scope: StructuralScope,
  setLike = false): boolean {
  if (left === right) return true;
  const normalizeAbsent = policy.emptyValues === "absent";
  if (normalizeAbsent && absentStructuralValue(left) && absentStructuralValue(right)) return true;
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object")
    return structuralMismatch(diagnostics, path, left, right);
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return structuralMismatch(diagnostics, path, left, right);
    if (policy.ordering !== "preserve" && setLike)
      return (policy.ordering === "multiset" ? sameMultiset(left, right) : sameSet(left, right)) ||
        structuralMismatch(diagnostics, path, left, right);
    if (left.length !== right.length) return structuralMismatch(diagnostics, path, left, right);
    for (let index = 0; index < left.length; index++) {
      if (!sameStructuralData(left[index], right[index], policy, diagnostics,
        diagnostics ? path + "[" + index + "]" : "", structuralItemScope(scope, left[index])))
        return false;
    }
    return true;
  }
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  // Whole-field null stays literal saved data; only companion array slots pad as null.
  const pairedClocks = scope === StructuralScope.Repeat && policy.ordering !== "preserve" &&
    (Array.isArray(a._timeOfDay) || Array.isArray(b._timeOfDay)) &&
    a.timeOfDay !== null && b.timeOfDay !== null && a._timeOfDay !== null && b._timeOfDay !== null;
  if (pairedClocks && !sameAnnotatedClockItems(a, b, policy))
    return structuralMismatch(diagnostics, diagnostics ? path ? path + ".timeOfDay" : "timeOfDay" : "", a, b);
  for (const child in a) {
    if (pairedClocks && (child === "timeOfDay" || child === "_timeOfDay")) continue;
    if (!Object.prototype.hasOwnProperty.call(a, child) || ignoredStructuralKey(child, scope, policy) ||
        normalizeAbsent && absentStructuralValue(a[child]) && absentStructuralValue(b[child])) continue;
    const childPath = diagnostics ? path ? path + "." + child : child : "";
    if (!Object.prototype.hasOwnProperty.call(b, child))
      return structuralMismatch(diagnostics, childPath, a[child], undefined);
    if (!sameStructuralData(a[child], b[child], policy, diagnostics, childPath,
      structuralChildScope(scope, child), temporalCollection(scope, child))) return false;
  }
  for (const child in b) {
    if (pairedClocks && (child === "timeOfDay" || child === "_timeOfDay")) continue;
    if (!Object.prototype.hasOwnProperty.call(b, child) || ignoredStructuralKey(child, scope, policy) ||
        normalizeAbsent && absentStructuralValue(b[child]) || Object.prototype.hasOwnProperty.call(a, child)) continue;
    return structuralMismatch(diagnostics, diagnostics ? path ? path + "." + child : child : "", undefined, b[child]);
  }
  return true;
}

function comparisonStatus(primary: DosageComparisonInput, other: DosageComparisonInput,
  options: DosageComparisonOptions | undefined, diagnostics?: DosageDifference[]): DosageComparisonResult["status"] {
  const config = options ?? DEFAULT_COMPARISON_OPTIONS;
  const mode = config.mode ?? "clinical";
  const structural = mode === "structural" || mode === "permissive";
  if (structural && primary === other) return "equivalent";
  const defaults = mode === "permissive" ? PERMISSIVE_POLICY : structural ? STRUCTURAL_POLICY : CLINICAL_POLICY;
  const policy = config.policy ? { ...defaults, ...config.policy } : defaults;
  if (structural) {
    const left = suppliedDosageData(primary), right = suppliedDosageData(other);
    return sameStructuralData(left, right, policy, diagnostics, "", suppliedStructuralScope(left)) ? "equivalent" : "different";
  }
  const state: ComparisonState = {
    policy, options: config, diagnostics, uncertainty: false,
    usesPaths: Boolean(diagnostics || config.pairedText?.length)
  };
  let left: CanonicalCourse, right: CanonicalCourse;
  try { left = comparisonCourse(primary); right = primary === other ? left : comparisonCourse(other); }
  catch {
    if (diagnostics) diagnostics.push({ path: "", primary, other, reason: "input" });
    return "indeterminate";
  }
  const difference = canonicalCourseDifference(left, right, {
    primaryLocale: config.primaryLocale ?? "", otherLocale: config.otherLocale ?? "",
    pairedText: config.pairedText?.length ? new Set(config.pairedText) : NO_PAIRED_TEXT,
    comparison: state
  }, []);
  if (difference) {
    if (diagnostics) diagnostics.unshift(difference);
    return difference.reason === "different-meaning" ? "different" : "indeterminate";
  }
  return state.uncertainty ? "indeterminate" : "equivalent";
}

/**
 * Compare supported dosage data without parsing prose or requiring executable schedules.
 * Clinical is conservative; indeterminate never becomes true through the boolean helper.
 * Structural and Permissive compare the supplied wire/native representation, retaining row order.
 */
export function compareDosages(
  primary: DosageComparisonInput, other: DosageComparisonInput, options?: DosageComparisonOptions
): DosageComparisonResult {
  const differences: DosageDifference[] = [];
  const status = comparisonStatus(primary, other, options, differences);
  return { status, differences };
}

/** The same status kernel with diagnostics disabled; indeterminate is always false. */
export function areDosagesEquivalent(
  primary: DosageComparisonInput, other: DosageComparisonInput, options?: DosageComparisonOptions
): boolean {
  return comparisonStatus(primary, other, options) === "equivalent";
}
