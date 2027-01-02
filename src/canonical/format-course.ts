import { RouteCode } from "../types";
/** Native clinical course realization. This module reads canonical facts
 * and the existing grammar renderer, never FHIR rows or persistence markers.
 * Display stays separate from executable interpretation: unknown expressions
 * and boundaries remain visible without inventing values or event dates. */
import type { FormatBatchOptions, FormatOptions, FhirCoding, FhirR6PrimitiveElement, MedicationCondition, FhirDayOfWeek, CanonicalSigClause, CanonicalDoseExpr, CanonicalScheduleExpr } from "../types";
import type {
  CanonicalCourse,
  CanonicalBoundary,
  CanonicalRecurrence,
  CanonicalAdministration,
  CanonicalAmount,
  CanonicalMeasure,
  CanonicalRange,
  CanonicalExpression,
  CanonicalDoseLimit,
  CanonicalSafety,
  RegimenPosition,
} from "./course";
import { independentTrackCourses, measureOperator as getQuantityComparator, compareRegimenPositions, standardAmountRoleCode, primaryAdministrationAmount, administrationHasAmountFacts, courseNeedsAuthoredHeader, administrationHasDatedStart, administrationHasDatedSelectedStart, absoluteEventCycleDisplacement, isPreviousPhaseAnchor, stageRepeatsSharedAllowance } from "./course";
import { findAdditionalInstructionDefinitionByCoding } from "../advice";
import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "../snomed";
import { clauseForAdministration, compactDoseRange, doseRangeNeedsEndpointPreview } from "./compile";
import { preferredPreviewTimingCoding as preferredTimingCoding, isPreviewTimingCoding } from "../timing-summary";
import { canonicalClauseHasAdministrationSemantics, shiftCanonicalSigClauses } from "../ir";
import { AdviceForce, EventTiming, type SNOMEDCTRouteCodes } from "../types";
import { cloneStructuredValue, equalStructuredValues } from "../stable-structure";
import { AdviceArgumentRole } from "../types";
import { canonicalWithholdingOccurrence, instructionGraphAdviceAssociation, realizeInstructionAction, realizeInstructionGraph } from "../instruction-graph";
import { resolveMedicationInstructionActionForMethod } from "../instruction-action-terminology";
import { localizedInstructionConceptText } from "../instruction-concept-terminology";
import { ADMINISTRATION_WINDOW_INSTRUCTIONS } from "../hpsg/lexical-classes";
import { WORD_FREQUENCIES, getDoseQuantityUnit, genericTreatmentStartLabel, wordingIncludesLabel, ROUTE_BY_SNOMED, stockRouteLabel } from "../maps";
import { firstTranslationContent, getPrimitiveTranslation } from "../fhir-translations";
import { localizedValue } from "../localization";
import { getMedicationLexerLocalePack } from "../lexer/locale";
import { inferMedicationLocale, shouldJoinAdjacentSourceTokens } from "../locale-detection";
import { getQuantityDurationUnit, isDiscreteUnit, normalizeUnit } from "../unit-lexicon";
import { measureUnitTranslation, doseUnitUsesTargetScope, formatCanonicalClause, formatNativeCanonicalClause, formatSharedAdministration, composeNativePrimaryDirections, appendClinicalCalendarText, timingCodeMatchesRecurrence, timingEventPreviewSchedule, independentTimingText } from "../format";
import { resolveBodySitePhrase } from "../body-site-grammar";
import {
  resolveSigLocalization,
  resolveSigWordingLocale,
  resolveNativeClauseRendering,
  resolveSigDoseFormatter,
  stockTimingLabel,
  hasClauseFormatOverride,
  resolveCourseLanguage,
  appendClinicalConditionText,
  type SigLocalization,
  type SigDoseScope,
  type CourseLanguage,
} from "../i18n";

/** Resolved once per invocation; recursive clinical composition reuses it. */
interface CourseFormatEnvironment {
  localization?: SigLocalization;
  words: CourseLanguage;
  locale?: string;
}
function courseEnvironment(options?: FormatOptions): CourseFormatEnvironment {
  const localization = resolveSigLocalization(options?.locale, options?.i18n);
  return { localization, words: resolveCourseLanguage(options?.locale, options?.i18n, localization),
    locale: resolveSigWordingLocale(options?.locale, options?.i18n) };
}

function usesTargetScope(quantity: CanonicalMeasure | undefined): boolean {
  return doseUnitUsesTargetScope(getDoseQuantityUnit(quantity));
}

export function joinGeneratedClauses(clauses: readonly string[], separator = "; "): string {
  let result = "";
  for (let index = 0; index < clauses.length; index++) {
    if (index) result += separator;
    result += index < clauses.length - 1 ? clauses[index].replace(/\.\s*$/u, "") : clauses[index];
  }
  return result;
}
export function appendMedicationExcludedDatesText(
  text: string,
  dates: readonly string[],
  options?: FormatOptions,
  environment?: CourseFormatEnvironment
): string {
  if (!dates.length) return text;
  const words = (environment ?? courseEnvironment(options)).words;
  return appendClinicalCalendarText(text, dates, undefined, words);
}
/** The locale owns weekday vocabulary; clinical exclusion membership is
 * walked once instead of repeatedly looking through prior array members. */
export function appendMedicationExcludedWeekdaysText(
  text: string,
  days: readonly FhirDayOfWeek[],
  options?: FormatOptions,
  environment?: CourseFormatEnvironment
): string {
  if (!days.length) return text;
  const words = (environment ?? courseEnvironment(options)).words;
  return appendClinicalCalendarText(text, undefined, days, words);
}
export function appendMedicationConditionText(
  text: string,
  condition: MedicationCondition,
  options?: FormatOptions,
  environment?: CourseFormatEnvironment
): string {
  const env = environment ?? courseEnvironment(options);
  return appendClinicalConditionText(text, condition, env.words, env.locale);
}

/** Resolve exact day/week quantities without converting clock-time units to calendar days.
 * @param quantity Typed FHIR duration, including its original unit and comparator.
 * @returns Whole nonnegative calendar days, or undefined when not exact.
 */
function exactCourseDays(quantity: CanonicalMeasure | undefined): number | undefined {
  if (
    !quantity ||
    getQuantityComparator(quantity) ||
    quantity.value === undefined ||
    !Number.isFinite(quantity.value) ||
    quantity.value < 0
  )
    return undefined;
  const unit = getQuantityDurationUnit(quantity);
  const days = unit === "d" ? quantity.value : unit === "wk" ? quantity.value * 7 : undefined;
  return days !== undefined && Number.isInteger(days) ? days : undefined;
}

/** Adapt exact display offsets to the shared conservative phase ordering. */
function treatmentPosition(quantity: CanonicalMeasure): RegimenPosition | undefined {
  const days = exactCourseDays(quantity);
  if (days !== undefined) return { unit: "d", value: days };
  const unit = getQuantityDurationUnit(quantity), value = quantity.value;
  return value !== undefined && Number.isInteger(value) && value >= 0 && (unit === "mo" || unit === "a")
    ? { unit: "mo", value: unit === "a" ? value * 12 : value } : undefined;
}

/** An admission cutoff cannot establish the end of an ongoing dose.
 * Only an absent or explicitly zero duration proves a point administration. */
function mayExtendPastAdmission(member: CanonicalAdministration | undefined): boolean {
  const recurrence = (member?.schedule ?? member?.provisionalSchedule)?.recurrence;
  return !!recurrence && (!!recurrence.occurrenceDurationComparator ||
    recurrence.occurrenceDurationMax !== undefined || !!recurrence.occurrenceDurationRange ||
    (recurrence.occurrenceDuration === undefined
      ? recurrence.occurrenceDurationUnit !== undefined : recurrence.occurrenceDuration !== 0));
}

/** Find gaps in the union of all typed course windows, not between adjacent rows.
 * An open-ended or unresolved parallel stage cannot license a global withholding instruction.
 * @param windows Resolved same-origin windows for every nonempty step.
 * @param repeatCycle Original whole-course period, when the schedule repeats.
 * @returns Half-open day-offset intervals where the entire course has no medication.
 */
function medicationFreeCourseWindows(
  windows: readonly { start: number | undefined; end: number | undefined }[],
  repeatCycle: CanonicalMeasure | undefined
): Array<{ start: number; end: number }> {
  const ordered: Array<{ start: number; end: number }> = [];
  for (const window of windows) {
    if (window.start === undefined || (window.end !== undefined && window.end <= window.start)) return [];
    ordered.push({ start: window.start, end: window.end ?? Infinity });
  }
  if (!ordered.length) return [];
  const cycleDays = exactCourseDays(repeatCycle);
  // A stage extending into another cycle can cover its apparent gap. Show
  // the exact stage and repeat period, but never assert a global pause there.
  if (
    repeatCycle &&
    (cycleDays === undefined || cycleDays <= 0 || ordered.some((window) => window.end > cycleDays))
  )
    return [];
  ordered.sort((left, right) => left.start - right.start);
  const gaps: Array<{ start: number; end: number }> = [];
  let coveredUntil = 0;
  for (const window of ordered) {
    if (window.start > coveredUntil) gaps.push({ start: coveredUntil, end: window.start });
    coveredUntil = Math.max(coveredUntil, window.end);
  }
  if (cycleDays !== undefined && cycleDays > coveredUntil) {
    gaps.push({ start: coveredUntil, end: cycleDays });
  }
  return gaps;
}

/** Show an imported expression without evaluating it or inventing a dose.
 * Referenced/named expressions are usable structured data too. */
export function unevaluatedExpressionText(
  expression: CanonicalExpression,
  kind: "dose" | "rate",
  words?: CourseLanguage,
  locale?: string
): string {
  const formula = expression.expression ?? expression.reference;
  const primitive = (expression as CanonicalExpression & { _description?: FhirR6PrimitiveElement })._description;
  const description = getPrimitiveTranslation(primitive, locale) ?? expression.description ?? firstTranslationContent(primitive);
  const detail = formula && description && formula !== description
    ? formula + " (" + description + ")" : formula ?? description ?? expression.name;
  return (words ?? resolveCourseLanguage()).expression(kind, detail);
}
/** Preserve temporal units exactly. Locale rules own wording; calendar
 * months/years are never approximated as day counts by realization. */
export function courseTimeUnitWording(
  quantity: CanonicalMeasure, stock: string | undefined, locale?: string,
  selected = locale ? measureUnitTranslation(quantity, locale) : undefined
): string | undefined {
  const unit = getQuantityDurationUnit(quantity);
  // A qualified translation may name the same unit (e.g. elapsed hours).
  // An unrelated duration label cannot redefine a known period unit.
  const label = selected && (!stock || selected === stock ||
    selected.split(/\s+/u).some(word => {
      const clean = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      return clean === stock || getQuantityDurationUnit({ unit: clean }) === unit;
    }) ||
    // The unit heads a joined qualification. A unit embedded later may
    // instead name a different quantity (for example, a two-week span).
    selected.startsWith(stock) && shouldJoinAdjacentSourceTokens(stock, selected.slice(stock.length)))
    ? selected : undefined;
  return label;
}

function formatCourseTimeQuantity(
  quantity: CanonicalMeasure, words: CourseLanguage, locale?: string,
  comparator: string | null = getQuantityComparator(quantity) ?? null
): string {
  const unit = getQuantityDurationUnit(quantity);
  const stock = unit ? words.timeUnit(unit, quantity.value) : undefined;
  const label = courseTimeUnitWording(quantity, stock, locale) ?? stock ?? quantity.unit ?? quantity.code ?? "";
  return `${comparator ?? ""}${quantity.value ?? ""} ${label}`.trim();
}
function formatRecurrencePeriod(
  repeat: NonNullable<NonNullable<CanonicalAdministration["schedule"]>["recurrence"]>,
  words: CourseLanguage
): string | undefined {
  const unit = repeat.periodUnit;
  if (!unit) return undefined;
  const quantity = (value: number) => formatCourseTimeQuantity({ value, code: unit, unit }, words);
  return repeat.period !== undefined
    ? repeat.periodMax !== undefined ? repeat.period + "–" + quantity(repeat.periodMax) : quantity(repeat.period)
    : repeat.periodMax !== undefined ? words.upTo(quantity(repeat.periodMax)) : undefined;
}

/** Compare a signed temporal position, not the nonnegative distance before an event. */
function relativeTimeLimit(point: string, comparator: "<" | "<=" | ">" | ">=", words: CourseLanguage): string {
  return words.relativeTimeLimit?.(point, comparator) ?? `${comparator} (${point})`;
}
function qualifiedRelativeTimePoint(quantity: CanonicalMeasure, words: CourseLanguage, event?: string,
  bound?: "<=" | ">=", locale?: string): string {
  const comparator = getQuantityComparator(quantity);
  const before = quantity.value !== undefined && quantity.value < 0;
  const inequality = comparator === "<" || comparator === "<=" || comparator === ">" || comparator === ">=";
  const offset = formatCourseTimeQuantity(before ? { ...quantity, value: -quantity.value! } : quantity,
    words, locale, inequality ? null : comparator ?? null);
  const point = words.relativeEvent(offset, event, before);
  const comparison = inequality ? comparator : bound;
  return comparison ? relativeTimeLimit(point, comparison, words) : point;
}
/** Clinical validity is determined here. The language realizes either a
 * known repetition or an uninterpreted source-qualified interval. */
/** Explicit stage bounds can merely repeat what "for 7 days, then ..." already
 * says: the first stage opens at treatment start, each stated end is the sum
 * of its members' own lengths, and each later stage opens at that end. */
function stageBoundsRestateSequence(course: CanonicalCourse): boolean {
  let elapsed: number | undefined = 0;
  // Opening on day one adds no delay. A later calendar boundary still needs
  // its heading because midnight and elapsed treatment days can differ.
  const origin = "treatment-start";
  const plain = (boundary: CanonicalBoundary): boolean => !boundary.displacementRange &&
    !boundary.description && !boundary.contextCode &&
    !boundary.contextReference && !boundary.contextDefinition && !boundary.contextPath;
  return course.stages.every((stage, index) => {
    if (!stage.administrations.length || stage.count !== undefined || stage.countUnresolved) return false;
    const { start, end } = stage;
    if (start) {
      if (!plain(start)) return false;
      if (start.anchor === "previous-phase-end") {
        if (index === 0 || start.displacement !== undefined) return false;
      } else {
        const firstDay = index === 0 && start.anchor === "treatment-day-start";
        if ((!firstDay && start.anchor !== origin) || elapsed === undefined ||
            exactCourseDays(start.displacement) !== elapsed) return false;
      }
    }
    let length: number | undefined;
    for (const [position, member] of stage.administrations.entries()) {
      if (member.phaseStart || member.phaseEnd || member.phasePredecessors?.length || member.choice ||
          member.phaseOrigin?.value || member.delayMinutes !== undefined) return false;
      const repeat = (member.schedule ?? member.provisionalSchedule)?.recurrence;
      // A dated visit does not open with its stage, so its length cannot restate the stage.
      if (repeat?.calendarWindow || member.schedule?.explicitEvents?.length) return false;
      // A dose count can end before the stage does.
      if (repeat?.count !== undefined || repeat?.countMax !== undefined || repeat?.sharedCount) return false;
      const own = repeat?.courseLengthRange ? undefined : exactCourseDays(repeat?.courseLength);
      if (position === 0) length = own;
      else if (own !== length) return false;
    }
    elapsed = elapsed === undefined || length === undefined ? undefined : elapsed + length;
    if (elapsed === undefined && (end || index + 1 < course.stages.length)) return false;
    return !end || plain(end) && end.anchor === origin && exactCourseDays(end.displacement) === elapsed;
  });
}

function hasMemberPhaseBoundary(
  member: CanonicalAdministration,
  includeOrigin = Boolean(member.phaseOrigin?.value)
): boolean {
  return Boolean(
    member.phaseStart ||
    member.phaseEnd ||
    includeOrigin ||
    member.phasePredecessors?.length
  );
}

function formatCourseRepetition(course: CanonicalCourse, words: CourseLanguage, locale?: string): string {
  const cycle = course.cycleInterval;
  const unresolved = course.cycleCountUnresolved ? words.unresolvedCycleTiming("") + "." : "";
  if (!cycle) return course.cycleCount !== undefined ? words.repeatCount(course.cycleCount) : unresolved;
  const unit = getQuantityDurationUnit(cycle);
  const exact =
    !getQuantityComparator(cycle) &&
    cycle.value !== undefined &&
    Number.isFinite(cycle.value) &&
    cycle.value > 0 &&
    Boolean(unit);
  // A single ordinary active interval followed by the next cycle has a
  // medication-free tail. Keep uncertain/dated/member-relative starts in
  // their existing window renderer instead of inventing a nominal pause.
  const stage = course.stages.length === 1 ? course.stages[0] : undefined;
  const member = stage?.administrations.length === 1 ? stage.administrations[0] : undefined;
  const recurrence = member?.schedule?.recurrence;
  const active = recurrence?.courseLength;
  const cycleDays = exact && !course.cycleCountUnresolved ? exactCourseDays(cycle) : undefined;
  const activeDays = active ? exactCourseDays(active) : undefined;
  // Daily starts use the execution caller's clock, not the cycle origin.
  // An occurrence with elapsed duration cannot prove a medication-free tail
  // from start-count bounds alone.
  const pause = cycleDays !== undefined && activeDays !== undefined &&
    !mayExtendPastAdmission(member) &&
    activeDays > 0 && cycleDays > activeDays &&
    (course.cycleCount === undefined || course.cycleCount > 1) &&
    stage && !stage.start && !stage.end && stage.count === undefined && !stage.countUnresolved &&
    member && !member.choice && !hasMemberPhaseBoundary(member) && !member.delayMinutes &&
    !administrationHasDatedStart(member) && !administrationHasDatedSelectedStart(member) &&
    !recurrence?.calendarWindow && !recurrence?.courseLengthRange &&
    !recurrence?.startOffset && !recurrence?.endOffset
    ? formatCourseTimeQuantity({ value: cycleDays - activeDays, unit: "d" }, words) : undefined;
  const repetition = words.repeatCycle(formatCourseTimeQuantity(cycle, words, locale),
    exact && !course.cycleCountUnresolved, course.cycleCount, pause);
  return unresolved ? repetition + " " + unresolved : repetition;
}

/** Read a typed treatment-start quantity without reinterpreting its calendar unit.
 * @param relative Source R6 boundary and event context.
 * @returns The known nonnegative quantity (including its qualifier), or
 * undefined for another event. exactCourseDays decides whether it licenses
 * exact day numbering or medication-free windows; display keeps the amount.
 */
function treatmentStepOffsetQuantity(
  relative: CanonicalCourse["stages"][number]["start"]
): CanonicalMeasure | undefined {
  if (!relative || (relative.anchor !== "treatment-start" && relative.anchor !== "treatment-day-start") ||
      relative.displacementRange) return undefined;
  const quantity = relative.displacement;
  if (!quantity && relative.anchor === "treatment-day-start") return { value: 0, unit: "d" };
  return quantity && quantity.value !== undefined && Number.isFinite(quantity.value) && quantity.value >= 0
    ? quantity
    : undefined;
}

/** Read exact whole-day offsets without changing the boundary origin.
 * @param relative Source R6 step boundary.
 * @returns Its day offset, leaving month/year boundaries unconverted.
 */
function treatmentStepOffsetDays(relative: CanonicalCourse["stages"][number]["start"]): number | undefined {
  return exactCourseDays(treatmentStepOffsetQuantity(relative));
}

/** Format a calendar-valued step when day ordinals cannot faithfully represent it.
 * @param start Source-backed onset, including an inherited preceding end if known.
 * @param end Source-backed end of the phase.
 * @param thai Whether the requested realization is Thai.
 * @returns Source-qualified relative wording without a guessed treatment start date.
 */
function afterCourseStart(offset: string, words: CourseLanguage, cycleStart?: string): string {
  return cycleStart === undefined ? words.afterTreatmentStart(offset)
    : words.relativeEvent(offset, cycleStart, false);
}
/** Display signed range endpoints relative to the same event without changing them. */
function relativeBoundaryRangeText(
  range: NonNullable<CanonicalBoundary["displacementRange"]>, words: CourseLanguage, event?: string, locale?: string
): string | undefined {
  const { low, high } = range;
  const lowerComparator = getQuantityComparator(low), upperComparator = getQuantityComparator(high);
  if (low?.value !== undefined && high?.value !== undefined &&
      (!lowerComparator || lowerComparator === "~") && (!upperComparator || upperComparator === "~")) {
    if (low.value < 0 && high.value <= 0) {
      const near = formatCourseTimeQuantity({ ...high, value: -high.value }, words, locale);
      const far = formatCourseTimeQuantity({ ...low, value: -low.value }, words, locale);
      return words.relativeEvent(near + " – " + far, event, true);
    }
    if (low.value < 0 && high.value > 0) {
      const before = formatCourseTimeQuantity({ ...low, value: -low.value }, words, locale);
      const after = formatCourseTimeQuantity(high, words, locale);
      return words.relativeEvent(before, event, true) + " – " + words.relativeEvent(after, event, false);
    }
  }
  if (low?.value !== undefined && low.value < 0 || high?.value !== undefined && high.value < 0) {
    const lower = low?.value === undefined ? undefined : qualifiedRelativeTimePoint(low, words, event, ">=", locale);
    const upper = high?.value === undefined ? undefined : qualifiedRelativeTimePoint(high, words, event, "<=", locale);
    return lower && upper ? lower + " – " + upper : lower ?? upper;
  }
  const lower = low?.value === undefined ? undefined : formatCourseTimeQuantity(low, words, locale);
  const upper = high?.value === undefined ? undefined : formatCourseTimeQuantity(high, words, locale);
  const offset = lower && upper ? lower + " – " + upper
    : lower ? (low?.comparator ? "" : ">=") + lower
    : upper ? (high?.comparator ? "" : "<=") + upper : undefined;
  return offset ? words.relativeEvent(offset, event, false) : undefined;
}

function treatmentBoundaryRangeText(
  boundary: CanonicalCourse["stages"][number]["start"], words: CourseLanguage, cycleStart?: string, locale?: string
): string | undefined {
  if (!boundary || (boundary.anchor !== "treatment-start" && boundary.anchor !== "treatment-day-start") ||
      !boundary.displacementRange) return undefined;
  const { low, high } = boundary.displacementRange;
  if (low?.value !== undefined && low.value < 0 || high?.value !== undefined && high.value < 0)
    return relativeBoundaryRangeText(boundary.displacementRange, words,
      boundary.anchor === "treatment-day-start" ? words.treatmentDayStart : cycleStart ?? words.treatmentStart, locale);
  const lower = low?.value === undefined ? undefined : formatCourseTimeQuantity(low, words, locale);
  const upper = high?.value === undefined ? undefined : formatCourseTimeQuantity(high, words, locale);
  if (!lower && !upper) return undefined;
  const range = lower && upper ? lower + " – " + upper
    : lower ? (low?.comparator ? "" : ">=") + lower
    : high?.comparator ? upper! : words.upTo(upper!);
  return boundary.anchor === "treatment-day-start"
    ? words.relativeEvent(range, words.treatmentDayStart, false) : afterCourseStart(range, words, cycleStart);
}

/** Select the actual display label before falling back to a code identifier. */
export function boundaryContextCoding(boundary: CanonicalBoundary | undefined, locale?: string): FhirCoding | undefined {
  let displayed: FhirCoding | undefined;
  let fallback: FhirCoding | undefined;
  let anchorOnly: FhirCoding | undefined;
  const codings: readonly FhirCoding[] = boundary?.contextCode?.coding ?? [];
  for (const coding of codings) {
    const translated = getPrimitiveTranslation(coding._display, locale) || localizedValue(coding.i18n, locale);
    const label = translated || coding.display?.trim();
    if (label && (boundary?.anchor === "treatment-start" && namesOnlyTreatmentStart(label, locale) ||
        boundary?.anchor === "treatment-day-start" && namesOnlyTreatmentDayStart(label, locale))) {
      // A stock anchor wording yields to any label naming a particular start.
      if (!anchorOnly || translated) anchorOnly = coding;
    } else if (translated) return coding;
    else if (label && !displayed) displayed = coding;
    if (!fallback && coding.code?.trim()) fallback = coding;
  }
  return displayed ?? anchorOnly ?? fallback;
}

function namesOnlyTreatmentStart(label: string, locale?: string): boolean {
  return genericTreatmentStartLabel(label, resolveCourseLanguage(locale ?? inferMedicationLocale(label)).treatmentStart);
}

function namesOnlyTreatmentDayStart(label: string, locale?: string): boolean {
  const key = label.trim().toLowerCase();
  const stock = resolveCourseLanguage(locale ?? inferMedicationLocale(label)).treatmentDayStart?.toLowerCase();
  return key === "start of treatment day" || key === stock;
}

/** Select whole-boundary wording independently of its executable position. */
function boundaryDescriptionText(boundary: CanonicalBoundary | undefined, locale?: string): string | undefined {
  return getPrimitiveTranslation(boundary?.provenance?._text as FhirR6PrimitiveElement | undefined, locale) ??
    boundary?.description ?? firstTranslationContent(boundary?.provenance?._text as FhirR6PrimitiveElement | undefined);
}

/** Keep independent wording after the complete calendar window. External
 * events already combine their label and displacement in boundaryEventText. */
function calendarBoundaryNote(
  boundary: CanonicalBoundary | undefined, point: string | undefined, timing: string, locale?: string
): string | undefined {
  if (!boundary || boundary.anchor !== "treatment-start" && boundary.anchor !== "treatment-day-start" &&
      !isPreviousPhaseAnchor(boundary.anchor)) return undefined;
  const coding = boundaryContextCoding(boundary, locale);
  let context = (localizedValue(boundary.contextCode?.i18n, locale) ?? getPrimitiveTranslation(coding?._display, locale) ??
    localizedValue(coding?.i18n, locale) ?? (boundary.contextCode?.text?.trim() || coding?.display))?.trim();
  // Stock concept wording does not stand for a Coding naming a particular start.
  const named = (getPrimitiveTranslation(coding?._display, locale) ?? localizedValue(coding?.i18n, locale) ??
    coding?.display)?.trim();
  const display = coding?.display?.trim();
  const isStockAnchor = boundary.anchor === "treatment-start" ? namesOnlyTreatmentStart
    : boundary.anchor === "treatment-day-start" ? namesOnlyTreatmentDayStart : undefined;
  if (isStockAnchor && context && isStockAnchor(context, locale)) {
    if (named && !isStockAnchor(named, locale)) context = named;
    else if (display && !isStockAnchor(display, locale)) context = display;
  }
  const event = context && !timing.toLowerCase().includes(context.toLowerCase()) ? context : undefined;
  const note = point && boundaryDescriptionText(boundary, locale)?.trim().replace(/[.。]$/u, "");
  if (!note || note === context) return event;
  const label = note.toLowerCase(), position = point!.toLowerCase();
  // The window supplies its own prepositions. Only a complete point with
  // that exact surrounding wording can account for the boundary label.
  if (label === position || label.endsWith(position) && timing.toLowerCase().includes(label)) return event;
  return event ? event + " (" + note + ")" : note;
}

/** A translated whole boundary has its own wording. A scalar can instead
 * restate the selected event or an earlier value of its typed offset. */
export function codedEventDescription(
  boundary: CanonicalBoundary, coding: FhirCoding | undefined, locale: string
): { qualifier?: string; occurrence?: string } | undefined {
  const translated = getPrimitiveTranslation(boundary.provenance?._text as FhirR6PrimitiveElement | undefined, locale);
  if (translated) return { qualifier: translated };
  const description = boundaryDescriptionText(boundary, locale)?.trim();
  if (!description) return undefined;
  const event = boundary.contextCode?.text?.trim() || coding?.display?.trim();
  if (!event) return { qualifier: description };
  if (description.toLowerCase() === event.toLowerCase()) return undefined;
  // A selected provider may register no detector. Undetected wording is
  // offered to it first and then to the default reading.
  const read = (language: string) => getMedicationLexerLocalePack(language)?.relativeEventDescription?.(
    description, event, boundary.displacement?.value !== undefined || !!boundary.displacementRange);
  const match = read(inferMedicationLocale(description, locale)) ?? read(inferMedicationLocale(description));
  if (!match) return { qualifier: description };
  return match.qualifier || match.occurrence ? match : undefined;
}

/** A whole-boundary translation suppresses a bare code fallback, so a
 * reference can still supply the visible name in a displacement. */
export function boundaryEventWording(boundary: CanonicalBoundary, selectedCoding: FhirCoding | undefined, locale: string) {
  let context = localizedInstructionConceptText({
    text: boundary.contextCode?.text || selectedCoding?.display, coding: selectedCoding, i18n: boundary.contextCode?.i18n
  }, locale)?.trim();
  if (!context) for (const coding of boundary.contextCode?.coding ?? []) {
    const display = coding.display?.trim();
    if (display) { context = display; break; }
  }
  // The whole label can identify a specific occurrence. Keep any typed
  // displacement relative to the event itself, independently of that label.
  const external = boundary.anchor === "resource-reference" || boundary.anchor === "definition" || boundary.anchor === "path";
  const named = boundary.anchor === "coded-event" ? codedEventDescription(boundary, selectedCoding, locale) : undefined;
  if (named?.occurrence) {
    const event = boundary.contextCode?.text?.trim() || selectedCoding?.display?.trim();
    // Do not displace an independent translation of the selected event.
    if (!context || context.toLowerCase() === event?.toLowerCase()) context = named.occurrence;
    else return { context, whole: named.occurrence };
  }
  const whole = boundary.anchor === "coded-event"
    ? named?.qualifier
    : external || boundary.anchor === "unresolved" &&
        (boundary.displacement?.value !== undefined || boundary.displacementRange)
      ? boundaryDescriptionText(boundary, locale)
      : undefined;
  if (!context && !whole) for (const coding of boundary.contextCode?.coding ?? []) {
    const source = firstTranslationContent((coding as FhirCoding)._display);
    if (source) { context = source; break; }
  }
  if (!context && !whole) for (const coding of boundary.contextCode?.coding ?? []) {
    const code = coding.code?.trim();
    if (code) { context = code; break; }
  }
  // A note can independently qualify the appointment. A whole occurrence
  // already naming it (or translating that wording) needs no second label.
  const reference = !context ? boundary.contextReference : undefined;
  const primitive = (reference as { _display?: FhirR6PrimitiveElement } | undefined)?._display;
  const display = reference?.display?.trim();
  // Any supplied wording identifies the event better than a resource id.
  const referenceLabel = getPrimitiveTranslation(primitive, locale) ?? (display ? undefined : firstTranslationContent(primitive));
  const label = referenceLabel ?? display;
  // Source wording accounts for the source display, not for an independently
  // selected translation of the reference.
  const separateReference = whole && label && !wordingIncludesLabel(whole, label) &&
    !(!referenceLabel && display && boundary.description &&
      wordingIncludesLabel(boundary.description, display)) ? label : undefined;
  return { context, whole, referenceLabel, separateReference };
}

/** Show a known external event and displacement without inventing its date. */
function boundaryEventText(
  boundary: CanonicalCourse["stages"][number]["start"], words: CourseLanguage, cycleStart?: string, locale = "en"
): string | undefined {
  // A bare origin can clarify a review note. An authored displacement must
  // still resolve through the position owner; a unit alone is not a point.
  if (!boundary || boundary.anchor === "treatment-start" &&
      (boundary.displacement || boundary.displacementRange) &&
      !(boundary.displacement?.value !== undefined && boundary.displacement.value < 0)) return undefined;
  const selectedCoding = boundaryContextCoding(boundary, locale);
  const { context, whole, referenceLabel, separateReference } = boundaryEventWording(boundary, selectedCoding, locale);
  const event = boundary.anchor === "treatment-start" ? cycleStart ?? words.treatmentStart
    : boundary.anchor === "treatment-day-start" ? words.treatmentDayStart
    : boundary.anchor === "previous-phase-next-day" ? words.nextDayAfterPreviousPhase
    : boundary.anchor === "previous-phase-end" ? words.previousPhaseEnd ?? words.afterPreviousPhase
    : context ?? referenceLabel ??
    boundary.contextReference?.display ?? boundary.contextReference?.reference ??
    boundary.contextReference?.identifier?.value ?? boundary.contextDefinition ?? boundary.contextPath;
  const quantity = boundary.displacement;
  let position: string | undefined;
  if (quantity) {
    // A unit alone is not a displacement point; retain the authored boundary.
    if (quantity.value === undefined) return boundaryDescriptionText(boundary, locale) ?? event;
    if (quantity.value < 0) position = qualifiedRelativeTimePoint(quantity, words, event, undefined, locale);
    else {
      const offset = formatCourseTimeQuantity(quantity, words, locale);
      if (offset) position = words.relativeEvent(offset, event, false);
    }
  }
  if (position === undefined && boundary.displacementRange)
    position = relativeBoundaryRangeText(boundary.displacementRange, words, event, locale);
  if (whole) {
    if (position) return whole + " (" + position + ")";
    if (separateReference) return separateReference + " (" + whole + ")";
    const selected = localizedValue(boundary.contextCode?.i18n, locale) ??
      getPrimitiveTranslation(selectedCoding?._display, locale) ?? localizedValue(selectedCoding?.i18n, locale);
    return selected && context && !wordingIncludesLabel(whole, context) ? context + " (" + whole + ")" : whole;
  }
  return position ?? event;
}

/** Realize an offset against its typed origin; shared by scalar and range windows. */
function courseBoundaryPoint(
  quantity: CanonicalMeasure | undefined,
  anchor: CanonicalBoundary["anchor"] | undefined,
  words: CourseLanguage,
  cycleStart?: string, locale?: string
): string | undefined {
  if (!quantity) return undefined;
  const origin = anchor === "treatment-day-start" ? words.treatmentDayStart : cycleStart ?? words.treatmentStart;
  if (quantity.value === 0 && !getQuantityComparator(quantity)) return origin;
  const offset = formatCourseTimeQuantity(quantity, words, locale);
  return anchor === "treatment-day-start"
    ? words.relativeEvent(offset, origin, false) : afterCourseStart(offset, words, cycleStart);
}
function formatCalendarStepWindow(
  start: CanonicalMeasure | undefined,
  end: CanonicalMeasure | undefined,
  words: CourseLanguage,
  startAnchor: CanonicalBoundary["anchor"] = "treatment-start",
  endAnchor: CanonicalBoundary["anchor"] = "treatment-start",
  cycleStart?: string, locale?: string
): string {
  return words.calendarWindow(
    courseBoundaryPoint(start, startAnchor, words, cycleStart, locale),
    courseBoundaryPoint(end, endAnchor, words, cycleStart, locale)
  );
}

/** A discrete dosage form can have its own native endpoint wording.
 * Use only the exact registered unit, never a normalized physical alias.
 * Independent dose callbacks keep their original complete argument. */
export function nativeDoseEndpointLabel(
  measure: CanonicalMeasure | undefined, localization: SigLocalization | undefined
) {
  const unit = measure?.unit?.trim();
  // An explicit comparison keeps its authored bound and unit together.
  // A supplied translation still takes precedence in the range preview.
  if (!unit || getQuantityComparator(measure)) return undefined;
  const native = resolveNativeClauseRendering(localization);
  const label = native.doseUnitLabels?.[unit.toLowerCase()];
  return label?.short.trim() && label.long.trim() && isDiscreteUnit(unit) &&
    resolveSigDoseFormatter(localization) === native.dose ? label : undefined;
}

/** Source-less native dose/rate ranges retain both independently authored
 * endpoints and their unit/operators, never a guessed shared unit or value. */
export function rateRangePreview(
  range: CanonicalRange, locale?: string, doseStyle?: "short" | "long", localization?: SigLocalization
): string | undefined {
  const low = range.low,
    high = range.high;
  const unit = (q: CanonicalMeasure | undefined) => {
    if (!doseStyle) return rateUnit(q, locale, getDoseQuantityUnit(q));
    const translated = measureUnitTranslation(q, locale);
    if (translated) return translated;
    const native = nativeDoseEndpointLabel(q, localization)?.[doseStyle];
    if (native) {
      const companion = (q as (CanonicalMeasure & { _unit?: FhirR6PrimitiveElement }) | undefined)?._unit;
      const fallback = companion?.extension?.length ? firstTranslationContent(companion)?.trim() : undefined;
      return fallback && !getQuantityDurationUnit({ unit: fallback }) && !normalizeUnit(fallback)
        ? `${native} (${fallback})` : native;
    }
    return q?.unit ?? (getDoseQuantityUnit(q) || undefined) ?? rateUnit(q, locale);
  };
  const lowComparator = getQuantityComparator(low);
  const highComparator = getQuantityComparator(high);
  const lower = low?.value === undefined ? undefined : (lowComparator ?? "") + low.value;
  const upper = high?.value === undefined ? undefined : (highComparator ?? "") + high.value;
  if (lower === undefined && upper === undefined) return undefined;
  if (lower !== undefined && upper !== undefined) {
    const loUnit = unit(low),
      hiUnit = unit(high);
    return loUnit === hiUnit
      ? lower + "–" + upper + (loUnit ? " " + loUnit : "")
      : lower + (loUnit ? " " + loUnit : "") + " – " + upper + (hiUnit ? " " + hiUnit : "");
  }
  return lower !== undefined
    ? (lowComparator && lowComparator !== "~" ? "" : ">=") + lower + (unit(low) ? " " + unit(low) : "")
    : (highComparator && highComparator !== "~" ? "" : "<=") + upper + (unit(high) ? " " + unit(high) : "");
}

/** A saved string has no guarantee of being in the requested language.
 * Roundtrip with a target still uses the language-aware clause renderer. */
export function canReplaySource(options?: FormatOptions): boolean {
  return options?.realizationMode === "roundtrip" && !options.locale && !options.i18n;
}

export function prefersSourceInstruction(course: CanonicalCourse): boolean {
  return Boolean(
    course.cycleInterval || course.cycleCount !== undefined ||
      course.safety ||
      course.stages.some(
        (step) =>
          step.start ||
          step.end ||
          step.count !== undefined || step.countUnresolved ||
          step.safety ||
          step.administrations.some(
            (component) =>
              component.predicate ||
              component.safety ||
              component.siteReference ||
              component.amounts?.some((rate) => rate.expression || rate.rateExpression)
          )
      )
  );
}

/** Unconditional membership owns a shared allowance across every selectable path. */
export function formatCourseChoices<T>(
  members: readonly T[],
  render: (member: T, sharedCountAlreadyDisplayed?: boolean) => string,
  choiceOf: ((member: T) => CanonicalAdministration["choice"]) | undefined,
  words: CourseLanguage,
  separator = "; ",
  courseLabels?: ReadonlyMap<string, ReadonlyMap<string, string>>,
  sharedCountOf?: (member: T) => CanonicalScheduleExpr["sharedCount"],
  memberFormatOverride = false,
  localization?: SigLocalization
): string {
  // The existing course scan already knows whether membership can affect
  // grouping. Do not build choice or allowance slots for independent rows.
  if (members.length === 1 && !choiceOf?.(members[0])) {
    const text = render(members[0]);
    return memberFormatOverride ? text : text.trim();
  }
  if (!choiceOf && !sharedCountOf) {
    const texts: string[] = [];
    for (let i = 0; i < members.length; i++) {
      const value = render(members[i], false);
      const text = memberFormatOverride ? value : value.trim();
      if (text) texts.push(text);
    }
    return memberFormatOverride ? texts.join(separator) : joinGeneratedClauses(texts, separator);
  }
  return formatGroupedMembers(members, render, choiceOf ?? (() => undefined), words,
    separator, courseLabels, sharedCountOf, memberFormatOverride, localization);
}

// A successor can retain a policy while starting a new allowance or
// continuing without a finite count. Labels belong to the allowance.
function previewAllowanceKey(shared: NonNullable<CanonicalScheduleExpr["sharedCount"]>): string {
  return `${shared.count ?? ""}:${shared.countMax ?? shared.count ?? ""}:${shared.groupId}`;
}

function formatGroupedMembers<T>(
  members: readonly T[],
  render: (member: T, sharedCountAlreadyDisplayed?: boolean) => string,
  choiceOf: (member: T) => CanonicalAdministration["choice"],
  words: CourseLanguage,
  separator = "; ",
  courseLabels?: ReadonlyMap<string, ReadonlyMap<string, string>>,
  sharedCountOf?: (member: T) => CanonicalScheduleExpr["sharedCount"],
  memberFormatOverride = false,
  localization?: SigLocalization
): string {
  // Whole-clause overrides own punctuation; only generated members are normalized.
  const memberText = (text: string): string => memberFormatOverride ? text : text.trim();
  const joinMembers = (texts: readonly string[]): string => memberFormatOverride
    ? texts.join(separator) : joinGeneratedClauses(texts, separator);
  type RenderedMember = { text: string; sharedGroup?: string; choice?: CanonicalAdministration["choice"] };
  let sharedCounts: Map<string, NonNullable<CanonicalScheduleExpr["sharedCount"]>> | undefined;
  const groupMembers = (items: readonly RenderedMember[], suppressedGroups?: ReadonlySet<string>): string[] => {
    const slots: Array<RenderedMember | { group: string }> = [];
    const groups = new Map<string, string[]>();
    for (const item of items) {
      if (item.sharedGroup === undefined) {
        slots.push(item);
        continue;
      }
      let group = groups.get(item.sharedGroup);
      if (!group) {
        groups.set(item.sharedGroup, group = []);
        slots.push({ group: item.sharedGroup });
      }
      group.push(item.text);
    }
    const output: string[] = [];
    for (const slot of slots) {
      if ("text" in slot) output.push(slot.text);
      else {
        const group = groups.get(slot.group)!;
        const body = joinMembers(group);
        const shared = !memberFormatOverride && !suppressedGroups?.has(slot.group) ? sharedCounts?.get(slot.group) : undefined;
        const labelled = shared ? formatSharedAdministration(body, shared, localization) : body;
        output.push(group.length > 1 ? "(" + labelled + ")" : labelled);
      }
    }
    return output;
  };
  const slots: Array<RenderedMember | { group: string }> = [];
  const groups = new Map<string, Map<string, RenderedMember[]>>();
  let unconditionalSharedGroups: Set<string> | undefined;
  if (sharedCountOf) for (const member of members) {
    const shared = sharedCountOf(member);
    if (!shared) continue;
    const key = previewAllowanceKey(shared);
    (sharedCounts ??= new Map()).set(key, shared);
    if (!choiceOf(member)) (unconditionalSharedGroups ??= new Set()).add(key);
  }
  let displayedSharedGroups: Set<string> | undefined;
  let hasSharedGroups = false;
  for (const member of members) {
    const shared = sharedCountOf?.(member), choice = choiceOf(member);
    const sharedGroup = shared && previewAllowanceKey(shared);
    if (sharedGroup !== undefined) hasSharedGroups = true;
    let branch: RenderedMember[] | undefined;
    if (choice) {
      let branches = groups.get(choice.groupId);
      if (!branches) {
        groups.set(choice.groupId, (branches = new Map()));
        slots.push({ group: choice.groupId });
      }
      branch = branches.get(choice.branchId);
      if (!branch) branches.set(choice.branchId, (branch = []));
    }
    const sharedCountAlreadyDisplayed = sharedGroup !== undefined && (!memberFormatOverride || (branch
      ? unconditionalSharedGroups?.has(sharedGroup) === true || branch.some(item => item.sharedGroup === sharedGroup)
      : displayedSharedGroups?.has(sharedGroup) === true));
    const text = memberText(render(member, sharedCountAlreadyDisplayed));
    if (branch) {
      if (text) branch.push({ text: memberFormatOverride ? text : text.replace(/[.!?]+$/u, ""),
        sharedGroup, choice: choice?.nested });
    } else if (text) {
      slots.push({ text, sharedGroup });
      if (sharedGroup !== undefined) (displayedSharedGroups ??= new Set()).add(sharedGroup);
    }
  }
  const output: RenderedMember[] = [];
  for (const slot of slots) {
    if ("text" in slot) {
      output.push(slot);
      continue;
    }
    let body = "";
    const labels = courseLabels?.get(slot.group);
    const branches = groups.get(slot.group)!;
    // A choice whose every arm shares an unconditional member's allowance
    // belongs inside that same group label, irrespective of source order.
    let outerGroup: string | undefined;
    if (!memberFormatOverride && unconditionalSharedGroups) {
      let common = true;
      for (const branch of branches.values()) for (const item of branch) {
        if (item.sharedGroup === undefined || !unconditionalSharedGroups.has(item.sharedGroup) ||
            outerGroup !== undefined && outerGroup !== item.sharedGroup) common = false;
        else outerGroup = item.sharedGroup;
      }
      if (!common) outerGroup = undefined;
    }
    for (const [branchId, branch] of branches) {
      // Reuse the same grouping owner on already rendered members. Whole-clause
      // callbacks still run once, while the event choice stays inside its parent.
      const text = branch.some(item => item.choice)
        ? formatCourseChoices(branch, item => item.text, item => item.choice, words, separator,
            courseLabels, item => item.sharedGroup !== undefined &&
              !unconditionalSharedGroups?.has(item.sharedGroup) ? sharedCounts?.get(item.sharedGroup) : undefined,
            memberFormatOverride, localization)
        : (hasSharedGroups ? groupMembers(branch, outerGroup === undefined ? undefined : unconditionalSharedGroups)
            : branch.map(item => item.text)).join(separator);
      if (!text) continue;
      if (body) body += labels ? separator : words.anySeparator;
      const grouped = branch.length > 1 ? "(" + text + ")" : text;
      body += labels ? "(" + labels.get(branchId) + ") " + grouped : grouped;
    }
    if (body) output.push({ text: (labels ? "" : words.choicePrefix) + body + (memberFormatOverride ? "" : "."),
      sharedGroup: outerGroup });
  }
  return joinMembers(hasSharedGroups ? groupMembers(output) : output.map(item => item.text));
}
type PreviewChoiceDomain = {
  branches: Set<string>;
  nested?: Map<string, Map<string, PreviewChoiceDomain>>;
};
type PreviewChoiceGroups = Map<string, PreviewChoiceDomain & {
  stages: Set<number>; sharedGroup?: string; mixedSharedGroups?: boolean;
  parent?: string; otherParents?: Set<string>;
}>;
/** Branch labels are stable across stage headings. The choice is made once
 * for the course, while each stage retains its own timing and dose wording. */
type PreviewSharedGroup = {
  shared: Pick<NonNullable<CanonicalScheduleExpr["sharedCount"]>, "count" | "countMax">;
  firstStage: number;
  acrossStages: boolean;
  members?: number;
  choiceGroups?: Map<string, number>;
  choices?: NonNullable<CanonicalAdministration["choice"]>[];
  sourceOrigin?: CanonicalMeasure;
};
// Numeric source-member identities stay separate from authored string group IDs.
// These descriptors exist only for labels in this one preview.
type PreviewSharedGroups = Map<string | number, PreviewSharedGroup>;
function previewSourceAllowanceMatches(group: PreviewSharedGroup, member: CanonicalAdministration): boolean {
  const repeat = member.schedule?.recurrence;
  return group.sourceOrigin !== undefined && equalStructuredValues(group.sourceOrigin, member.phaseOrigin) &&
    group.shared.count === repeat?.count && group.shared.countMax === repeat?.countMax;
}
function previewChoiceGroups(
  course: CanonicalCourse, courseShared?: PreviewSharedGroups, repeatedShared?: Map<number, PreviewSharedGroups>
): PreviewChoiceGroups {
  const groups: PreviewChoiceGroups = new Map();
  for (let index = 0; index < course.stages.length; index++) {
    const stage = course.stages[index];
    let sharedGroups = courseShared;
    if (repeatedShared && stageRepeatsSharedAllowance(stage)) {
      sharedGroups = new Map();
      repeatedShared.set(index, sharedGroups);
    }
    for (const member of stage.administrations) {
      const repeat = (member.schedule ?? member.provisionalSchedule)?.recurrence, shared = repeat?.sharedCount, choice = member.choice;
      const sharedGroup = shared && previewAllowanceKey(shared);
      if (sharedGroups) {
        const count = repeat?.countMax ?? repeat?.count;
        const sourceId = !shared && member.phaseOrigin && count !== undefined && Number.isFinite(count) && count > 0
          ? member.sourceMember : undefined;
        const groupId = sharedGroup ?? sourceId;
        if (groupId !== undefined) {
          let group = sharedGroups.get(groupId);
          if (group) {
            if (shared || previewSourceAllowanceMatches(group, member)) group.acrossStages ||= group.firstStage !== index;
          } else sharedGroups.set(groupId, group = {
            shared: shared ?? { count: repeat?.count, countMax: repeat?.countMax },
            sourceOrigin: shared ? undefined : member.phaseOrigin,
            firstStage: index, acrossStages: false
          });
          if (shared) {
            group.members = (group.members ?? 0) + 1;
            if (choice) (group.choices ??= []).push(choice);
            for (let selected = choice; selected; selected = selected.nested) {
              const membership = group.choiceGroups ??= new Map();
              membership.set(selected.groupId, (membership.get(selected.groupId) ?? 0) + 1);
            }
          }
        }
      }
      let parent: string | undefined, siblings: Map<string, PreviewChoiceDomain> | undefined;
      for (let selected = choice; selected; selected = selected.nested) {
        let group = groups.get(selected.groupId);
        if (!group) groups.set(selected.groupId, group = {
          branches: new Set(), stages: new Set(), sharedGroup, parent
        });
        else {
          if (group.sharedGroup !== sharedGroup) group.mixedSharedGroups = true;
          if (group.parent !== parent) {
            const others = group.otherParents ??= new Set<string>();
            if (parent !== undefined) others.add(parent);
          }
        }
        group.branches.add(selected.branchId);
        group.stages.add(index);
        // Keep global labels, but index eligible descendants by the actual
        // parent path. Only nested choices need additional branch sets.
        let domain: PreviewChoiceDomain = group;
        if (siblings) {
          domain = siblings.get(selected.groupId) ?? { branches: new Set<string>() };
          siblings.set(selected.groupId, domain);
          domain.branches.add(selected.branchId);
        }
        if (selected.nested) {
          const nested: NonNullable<PreviewChoiceDomain["nested"]> = domain.nested ??= new Map();
          siblings = nested.get(selected.branchId);
          if (!siblings) nested.set(selected.branchId, siblings = new Map());
          parent = selected.groupId;
        }
      }
    }
  }
  return groups;
}
function previewStageCanDisappear(
  members: readonly CanonicalAdministration[],
  groups: PreviewChoiceGroups,
  selectedGroup?: string
): boolean {
  if (!members.length || members.some(member => !member.choice)) return false;
  type Choice = CanonicalAdministration["choice"];
  // A branch covers a stage only if its nested choices also cover it.
  // Visit the authored choice tree; do not enumerate selection combinations.
  const covers = (choices: readonly Choice[], eligible?: Map<string, PreviewChoiceDomain>): boolean => {
    const present = new Map<string, Map<string, Choice[]>>();
    for (const choice of choices) {
      if (!choice) return true;
      let branches = present.get(choice.groupId);
      if (!branches) present.set(choice.groupId, branches = new Map());
      let nested = branches.get(choice.branchId);
      if (!nested) branches.set(choice.branchId, nested = []);
      nested.push(choice.nested);
    }
    for (const [group, branches] of present) {
      const all = groups.get(group)!;
      // A group reachable under independent parents may gain branches
      // outside this path. Fall back to its global union in that case.
      const domain = all.otherParents ? undefined : eligible ? eligible.get(group)
        : all.parent === undefined ? all : undefined;
      const required = group === selectedGroup ? 1 : (domain ?? all).branches.size;
      if (branches.size !== required) continue;
      let complete = true;
      for (const [branch, nested] of branches) {
        if (!covers(nested, domain?.nested?.get(branch))) { complete = false; break; }
      }
      if (complete) return true;
    }
    return false;
  };
  return !covers(members.map(member => member.choice));
}
/** Unknown branch-dependent starts cannot license a global no-dose window.
 * Selecting one branch uses the same member/stage filtering as execution;
 * other independent choices stay conservative, without enumerating combinations. */
function previewCourseWindows(
  course: CanonicalCourse,
  groups: PreviewChoiceGroups,
  selected?: { groupId: string; branchId: string }
) {
  let priorEndDays: number | undefined, priorEndAnchor: CanonicalBoundary["anchor"] | undefined;
  let priorOptional = false, priorActive = false, included = 0, hasTimedStages = false;
  let gapAnchor: CanonicalBoundary["anchor"] | undefined, mixedGapOrigins = false;
  const windows: Array<{
    start: number | undefined; end: number | undefined;
    startAnchor: CanonicalBoundary["anchor"] | undefined;
    endAnchor: CanonicalBoundary["anchor"] | undefined;
    choiceDependentStart: boolean;
    datedStart: boolean;
    datedEnd: boolean;
  }> = [];
  const activeWindows: Array<{ start: number | undefined; end: number | undefined }> = [];
  for (const step of course.stages) {
    const members = selected ? step.administrations.filter(member => {
      for (let choice = member.choice; choice; choice = choice.nested)
        if (choice.groupId === selected.groupId && choice.branchId !== selected.branchId) return false;
      return true;
    }) : step.administrations;
    // A choice can remove its own stage, but never an authored empty pause.
    if (selected && !members.length && step.administrations.length > 0) continue;
    if (step.start || step.end) hasTimedStages = true;
    // A selectable member has the same opening after its choice is resolved.
    // An initial dated opening also leaves its span relative to treatment start
    // unresolved here. Neither can license a nominal course-wide no-dose window.
    const datedStart = !step.start && members.some(member => {
      const selected = member.choice ? { ...member, choice: undefined } : member;
      // A calendar condition defers admission, not the authored opening.
      const structural = selected.calendarPredicate
        ? { ...selected, predicate: undefined, calendarPredicate: undefined } : selected;
      return administrationHasDatedStart(structural) || administrationHasDatedSelectedStart(structural);
    });
    if (datedStart && included > 0) {
      // A calendar replacement can precede the nominal relative end. Without
      // an order date, preview cannot state that nominal end as the actual cut.
      const previous = windows[windows.length - 1];
      previous.end = undefined;
      previous.endAnchor = undefined;
      previous.datedEnd = true;
      if (priorActive) activeWindows[activeWindows.length - 1].end = undefined;
    }
    // The authored calendar date can open a successor before its predecessor's
    // nominal end; it cannot be described by an inherited treatment-day offset.
    const start = step.start ? treatmentStepOffsetDays(step.start)
      : datedStart ? undefined : included === 0 ? 0 : priorEndDays;
    const startAnchor = step.start?.anchor ?? (included === 0 ? "treatment-start" : priorEndAnchor);
    const endAnchor = step.end?.anchor, end = treatmentStepOffsetDays(step.end);
    const choiceDependentStart = !step.start && priorOptional;
    windows.push({ start, end, startAnchor, endAnchor, choiceDependentStart, datedStart, datedEnd: false });
    let activeEnd = end, repetitionResolved = !step.countUnresolved;
    if (step.countUnresolved) activeEnd = undefined;
    if (step.count !== undefined && step.count !== 1) {
      // A later implicit start repeats its resolved elapsed span in execution.
      // Across DST that span is not the difference of nominal civil offsets,
      // so it cannot license a global medication-free day window here.
      if (Number.isInteger(step.count) && step.count > 0 &&
          (step.start || step === course.stages[0]) &&
          start !== undefined && end !== undefined && end > start && startAnchor === endAnchor) {
        activeEnd = start + (end - start) * step.count;
      } else {
        repetitionResolved = false;
        activeEnd = undefined;
      }
    }
    priorOptional = groups.size > 0 && previewStageCanDisappear(members, groups, selected?.groupId);
    priorEndDays = priorOptional ? undefined : activeEnd;
    priorEndAnchor = priorOptional ? undefined : endAnchor;
    included++;
    priorActive = members.length > 0;
    if (priorActive) {
      if (gapAnchor === undefined) gapAnchor = startAnchor;
      if (startAnchor !== gapAnchor || (endAnchor !== undefined && endAnchor !== gapAnchor))
        mixedGapOrigins = true;
      // Nominal cycle gaps cannot promise no medication when an absolute
      // event can move into the preceding cycle's tail.
      const absoluteLead = course.cycleInterval &&
        members.some(member => (absoluteEventCycleDisplacement(member) ?? 0) < 0);
      activeWindows.push({ start: repetitionResolved && !absoluteLead ? start : undefined,
        end: members.some(mayExtendPastAdmission) ? undefined : activeEnd });
    }
  }
  return { windows, activeWindows, hasTimedStages, gapAnchor, mixedGapOrigins };
}

/** Render the value and scope of each authored limit without evaluating it.
 * Member, stage and course owners share this value rendering; their enclosing
 * wording remains separate so a shared allowance is never repeated per dose.
 * Partial quantities and expressions remain visible rather than disappearing
 * merely because numeric execution cannot use them. */
export function formatDoseLimits(
  limits: readonly CanonicalDoseLimit[], style: "short" | "long", environment: CourseFormatEnvironment
): string {
  const { words, localization } = environment;
  const native = resolveNativeClauseRendering(localization);
  const formatDose = resolveSigDoseFormatter(localization);
  // A limit is an amount within its authored scope, never a per-dose direction.
  // Keep provider callbacks, but use the stock unscoped quantity wording.
  const formatAmount = formatDose === native.dose ? native.quantity : formatDose;
  let rendered = "";
  const readable = (quantity: CanonicalMeasure): string => {
    const unit = measureUnitTranslation(quantity, environment.locale) ??
      quantity.unit ?? rateUnit(quantity, environment.locale) ?? (getDoseQuantityUnit(quantity) || undefined);
    const value = quantity.value !== undefined && Number.isFinite(quantity.value)
      ? String(quantity.value) : words.unspecified;
    return (getQuantityComparator(quantity) ?? "") + value + (unit ? " " + unit : "");
  };
  const amountText = (quantity: CanonicalMeasure): string => {
    const fallback = readable(quantity);
    if (quantity.value === undefined || !Number.isFinite(quantity.value)) return fallback;
    const unit = measureUnitTranslation(quantity, environment.locale) ??
      quantity.unit ?? (getDoseQuantityUnit(quantity, false) || undefined) ?? (quantity.code ? undefined : rateUnit(quantity, environment.locale));
    // An unrecognized code is visible source data, not a licensed unit label.
    if (!unit && quantity.code) return fallback;
    const dose = { value: quantity.value, unit, comparator: getQuantityComparator(quantity) };
    return formatAmount.call(localization, dose, style) ?? native.quantity(dose, style) ?? fallback;
  };
  for (const limit of limits) {
    const element = (limit.provenance as { _text?: FhirR6PrimitiveElement } | undefined)?._text;
    const note = getPrimitiveTranslation(element, environment.locale)?.trim() ||
      limit.text?.trim() || firstTranslationContent(element)?.trim();
    const value = limit.amount
      ? amountText(limit.amount)
      : limit.count !== undefined
      ? words.administrations(String(limit.count))
      : limit.expression
      ? unevaluatedExpressionText(limit.expression, "dose", words, environment.locale)
      : note || words.unspecified;
    const label = limit.scope === "period" ? words.maxPeriodLabel
      : limit.scope === "administration" ? words.maxAdministrationLabel
      : limit.scope === "lifetime" ? words.maxLifetimeLabel
      : limit.scope === "dosage" ? words.maxDosageLabel : undefined;
    const labelled = label === undefined ? words.upTo(value) : label + value;
    if (rendered) rendered += "; ";
    if (limit.period) {
      const period = measureUnitTranslation(limit.period, environment.locale) === undefined &&
        limit.period.value !== undefined && Number.isFinite(limit.period.value) &&
        (!limit.period.unit || getQuantityDurationUnit({ unit: limit.period.unit })) &&
        getQuantityDurationUnit(limit.period) ? formatCourseTimeQuantity(limit.period, words, environment.locale) : readable(limit.period);
      rendered += words.limitPeriod ? words.limitPeriod(labelled, period, style) : labelled + " / " + period;
    } else {
      rendered += labelled;
      if (limit.scope === "period") rendered += " (" + words.dosingPeriod(words.unspecified) + ")";
    }
    if (note && (limit.amount || limit.count !== undefined || limit.expression))
      rendered += " (" + note + ")";
  }
  return rendered;
}
/** Explicit primitive wording belongs to the retained safety action. */
function safetyActionText(
  safety: CanonicalSafety | undefined, raw: unknown, locale?: string
): string | undefined {
  const source = raw as { _ifExceeded?: FhirR6PrimitiveElement } | undefined;
  const selected = getPrimitiveTranslation(source?._ifExceeded, locale);
  if (selected) return selected;
  if (safety?.ifExceeded?.trim()) return safety.ifExceeded;
  // An authored response can refer to a limit defined outside the order.
  return firstTranslationContent(source?._ifExceeded);
}

function appendDoseLimits(
  text: string,
  limits: readonly CanonicalDoseLimit[] | undefined,
  style: "short" | "long",
  environment: CourseFormatEnvironment,
  owner?: "course" | "stage",
  ifExceeded?: string,
  preserveText = false
): string {
  const action = ifExceeded?.trim();
  if (!limits?.length && !action) return text;
  const words = environment.words;
  const label = owner === "course" ? words.courseLimitsLabel
    : owner === "stage" ? words.stageLimitsLabel : "";
  const values = limits?.length ? formatDoseLimits(limits, style, environment) : "";
  const response = action ? words.ifLimitExceeded(action) : "";
  const rendered = label + (response && values ? joinGeneratedClauses([values, response]) : values || response);
  return text ? preserveText ? text + "; " + rendered : joinGeneratedClauses([text, rendered]) : rendered;
}

function safetyHasClinicalFacts(safety: CanonicalSafety | undefined): boolean {
  return Boolean(safety?.limits?.length || safety?.ifExceeded?.trim());
}

function administrationHasClinicalFacts(a: CanonicalAdministration, includeScope = true): boolean {
  return Boolean(a.syntax?.instructionGraph?.actions.length || administrationHasAmountFacts(a)) ||
    administrationHasOtherFacts(a, includeScope);
}

function administrationHasOtherFacts(a: CanonicalAdministration, includeScope: boolean): boolean {
  if (a.asNeeded === true || a.target || a.targetCount !== undefined || a.siteReference || a.siteSpatialRelation ||
      a.route || a.method || a.predicate || a.calendarPredicate ||
      (includeScope && (a.patientInstruction || a.additionalInstructions?.length)) ||
      a.excludedDates?.length || a.excludedWeekdays?.length ||
      (includeScope && (a.limits?.length || safetyHasClinicalFacts(a.safety))) || a.phaseOrigin ||
      (includeScope && (a.phaseStart || a.phaseEnd)) || a.anchoredLength ||
      a.onsetDays !== undefined || a.delayMinutes !== undefined || a.cycleDays) return true;
  const timing = a.schedule ?? a.provisionalSchedule;
  if (timing?.explicitEvents?.length || timing?.code) return true;
  const r = timing?.recurrence;
  return !!r && (r.count !== undefined || r.countMax !== undefined || r.countUnresolved || !!r.sharedCount ||
    r.frequency !== undefined || r.frequencyUnresolved ||
    r.frequencyMax !== undefined || r.period !== undefined || r.periodMax !== undefined || !!r.periodUnit ||
    r.occurrenceDuration !== undefined || r.occurrenceDurationMax !== undefined || !!r.occurrenceDurationUnit || !!r.occurrenceDurationRange ||
    !!r.courseLength || !!r.courseLengthRange || !!r.calendarWindow || !!r.dayOfWeek?.length ||
    !!r.clocks?.length || !!r.anchors?.length || r.offset !== undefined || r.offsetMin !== undefined ||
    r.offsetMax !== undefined || !!r.monthDays?.length || r.weekdayOrdinal !== undefined ||
    !!r.activityTiming?.length || !!r.occurrenceCap || !!r.clockWindow || !!r.eventWindow ||
    !!r.startOffset || !!r.endOffset);
}
/** Retained directions are displayed as source only when structured facts do not replace them. */
export function sourceOnlyAdministrationText(a: CanonicalAdministration, text = a.text): string | undefined {
  return text?.trim() && !administrationHasClinicalFacts(a, false) ? text : undefined;
}

/** A single coded instruction can be the entire member wording, with the
 * presentation period added by the formatter. Never infer coverage from
 * a substring, from a code alone, or from an independently translated member. */
export function soleAdviceWording(a: CanonicalAdministration, localization?: SigLocalization): string | undefined {
  if (a.additionalInstructions?.length !== 1 || a.patientInstruction || a.provenance?.data._text ||
      a.limits?.length || a.safety || a.choice) return undefined;
  const row = a.additionalInstructions[0];
  const translations = a.syntax?.additionalInstructions?.[0]?.i18n;
  if (row.text && translations && a.text && !hasClauseFormatOverride(localization, "short") &&
      !hasClauseFormatOverride(localization, "long") && Object.keys(translations).some(locale =>
        translations[locale] === a.text || translations[locale] + "." === a.text)) return a.text;
  if (!row.text || row.coding?.length !== 1 || (a.text !== row.text && a.text !== row.text + ".")) return undefined;
  if (hasClauseFormatOverride(localization, "short") || hasClauseFormatOverride(localization, "long")) return undefined;
  const coding = row.coding[0], system = codingSystemWithSnomedDefault(coding);
  const stock = coding.code && system && findAdditionalInstructionDefinitionByCoding(system, coding.code);
  return stock && row.text === stock.text && (!coding.display || coding.display === stock.coding?.display)
    ? row.text : undefined;
}

function memberDirectionTranslation(member: CanonicalAdministration, locale?: string): string | undefined {
  const source = member.provenance?.data._text as FhirR6PrimitiveElement | undefined;
  return source && getPrimitiveTranslation(source, locale);
}

function graphSaysExactly(graph: CanonicalSigClause["instructionGraph"], text: string): boolean {
  const bare = (value: string) => value.trim().replace(/[.!?。]+$/u, "");
  return !!graph?.actions.length && bare(realizeInstructionGraph(graph, "en") ?? "") === bare(text);
}

/** Unverified narrative remains visible unless it already belongs to the
 * complete selected graph or an agreed source projection. */
function retainsUnverifiedMemberText(
  source: CanonicalAdministration, graph: CanonicalSigClause["instructionGraph"], text: string | undefined
): boolean {
  return source.provenance?.sourceTextVerified === false && source.provenance.sourceTextAgreed !== true &&
    !(graph?.coverage?.complete && graph.sourceText === text) && !textRestatesRate(source, text);
}

/** The audit uses the same source-agreement evidence as the preview. */
export function hasSeparateMemberDirections(a: CanonicalAdministration, graph: CanonicalSigClause["instructionGraph"]): boolean {
  return !!a.text?.trim() && (retainsUnverifiedMemberText(a, graph, a.text) ||
    !administrationOwnsSourceDirections(a, graph, a.text));
}

/** Additional preview coverage is deliberately independent of source
 * agreement used when exporting a course. */
export function previewNeedsAuthoredHeader(
  course: CanonicalCourse, selected: string, localization?: SigLocalization, translated?: string,
  wordingLocale = localization?.locale
): boolean {
  // Compare the wording the member actually selects. Even a plain header
  // can own a direction that disappears in a translated component.
  if (!courseNeedsAuthoredHeader(course, selected, wordingLocale !== undefined
    ? member => (memberDirectionTranslation(member, wordingLocale) ?? member.text) === selected
    : undefined)) return false;
  // Supplied header translations are independent even if they retain source wording.
  if (translated !== undefined) return true;
  if (course.stages.length !== 1 || course.stages[0].administrations.length !== 1) return true;
  const member = course.stages[0].administrations[0];
  return !sourceOnlyAdministrationText(member) || soleAdviceWording(member, localization) !== selected;
}
/** A selected primary and separate, fully retained opaque advice can own
 * default wording without interpreting the unknown advice as a clinical fact. */
function administrationRetainsOpaqueAdvice(
  administration: CanonicalAdministration,
  graph: CanonicalSigClause["instructionGraph"]
): boolean {
  const primaryIndex = graph?.primaryOwnership?.administrationActionIndex;
  const primary = primaryIndex === undefined ? undefined : graph?.actions[primaryIndex];
  const primaryEnd = primary?.span?.end;
  if (primaryEnd === undefined || !graph?.opaqueSpans?.length) return false;
  return graph.opaqueSpans.every(span => span.start >= primaryEnd &&
    administration.additionalInstructions?.some(instruction => instruction.text === span.text));
}
/** A bare "5 mg/kg/week IV" says only what its typed rate and route already say.
 * This reads the current facts, so an edited rate still keeps its original words.
 * A leading method is covered only when it agrees with the selected administration. */
function textRestatesRate(administration: CanonicalAdministration, text: string | undefined): boolean {
  const amount = administration.amounts?.length === 1 ? administration.amounts[0] : undefined, rate = amount?.rate;
  if (!text || !rate?.unit || rate.value === undefined || getQuantityComparator(rate) || amount!.quantity || amount!.range ||
      amount!.expression) return false;
  const method = administration.method?.text?.trim();
  const body = method && text.slice(0, method.length).toLowerCase() === method.toLowerCase() &&
    /^\s/u.test(text.slice(method.length)) ? text.slice(method.length).trim() : text.trim();
  const stated = /^(\d+(?:\.\d+)?)\s*([^\s\d/]+(?:\s*(?:\/|\bper\b)\s*[a-z]+)+)(?:\s+(\S.*?))?\.?$/iu.exec(body);
  if (!stated || Number(stated[1]) !== rate.value) return false;
  const unit = (value: string) => value.toLowerCase().replace(/[\u00b5\u03bc]/gu, "u").split(/\s*(?:\/|\bper\b)\s*/u)
    .map(term => getQuantityDurationUnit({ unit: term }) ?? (normalizeUnit(term) ?? term).toLowerCase())
    .map(term => term === "ug" ? "mcg" : /^(?:\[iu\]|iu|u|units?)$/u.test(term) ? "unit" : term).join("/");
  if (unit(stated[2]) !== unit(rate.unit)) return false;
  return !stated[3] || Boolean(administration.route?.coding?.some(coding => {
    const route = coding.code && codingSystemWithSnomedDefault(coding) === SNOMED_SYSTEM
      ? ROUTE_BY_SNOMED[coding.code as SNOMEDCTRouteCodes] : undefined;
    return route !== undefined && stockRouteLabel(route, stated[3]);
  }));
}
/** Current amount owners and a graph with retained source content can own their
 * wording; a head or ancillary advice cannot supply a missing dose. */
export function administrationOwnsSourceDirections(
  administration: CanonicalAdministration,
  graph: CanonicalSigClause["instructionGraph"],
  sourceText: string | undefined
): boolean {
  if (graph?.actions.length && (graph.primaryOwnership?.dose !== undefined ||
      sourceText !== undefined && graph.coverage?.complete === true &&
        (graph.sourceText === sourceText ||
          sourceText === administration.text && administration.provenance?.sourceTextAgreed === true))) return true;
  const recurrence = administration.schedule?.recurrence;
  // A rate without an occurrence duration cannot replace authored infusion
  // directions. Preserve that text as source without inferring a duration.
  const rateHasDuration = recurrence?.occurrenceDuration !== undefined ||
    recurrence?.occurrenceDurationMax !== undefined ||
    recurrence?.occurrenceDurationRange?.low?.value !== undefined ||
    recurrence?.occurrenceDurationRange?.high?.value !== undefined;
  if (administrationHasAmountFacts(administration, rateHasDuration)) return true;
  if (textRestatesRate(administration, sourceText)) return true;
  // A just-compiled doseless member can own its source without a graph.
  // A rate with additional qualifiers still requires its authored directions.
  if (sourceText !== undefined && sourceText === administration.text &&
      administration.provenance?.sourceTextAgreed === true &&
      (!graph || graph.coverage?.complete === true || administrationRetainsOpaqueAdvice(administration, graph)) &&
      !administrationHasAmountFacts(administration)) return true;
  return false;
}
function courseHasClinicalFacts(course: CanonicalCourse): boolean {
  if (course.cycleInterval || course.cycleCount !== undefined || course.cycleCountUnresolved || safetyHasClinicalFacts(course.safety)) return true;
  for (const stage of course.stages) {
    if (stage.start || stage.end || stage.count !== undefined || stage.countUnresolved || safetyHasClinicalFacts(stage.safety)) return true;
    for (const a of stage.administrations) if (a.choice || administrationHasClinicalFacts(a)) return true;
  }
  return false;
}

export function amountRoleCodingApplies(roleText: string | undefined, coding: FhirCoding): boolean {
  return !roleText || roleText === coding.display?.trim() || roleText.toLowerCase() === standardAmountRoleCode(coding);
}

/** A supplied role translation covers the whole role or its selected Coding
 * display, never an independently qualified role text. Both rendering and
 * audit consume this same selection without copying the role or its Coding. */
export function suppliedAmountRoleWording(role: CanonicalAmount["role"], locale?: string,
  words?: CourseLanguage): string | undefined {
  if (!role) return undefined;
  const authored = role as typeof role & { _text?: FhirR6PrimitiveElement; i18n?: Record<string, string> };
  const whole = localizedValue(authored.i18n, locale) ?? getPrimitiveTranslation(authored._text, locale);
  const standard = role.coding?.find(standardAmountRoleCode);
  if (whole !== undefined && (!standard ||
      independentAmountRoleText(role, standard, whole, words ?? resolveCourseLanguage(locale)))) return whole;
  const text = role.text?.trim();
  let stock = whole;
  for (const item of role.coding ?? []) {
    const coding = item as FhirCoding;
    if (!amountRoleCodingApplies(text, coding) && (!standard || !amountRoleCodingApplies(text, standard))) continue;
    const selected = localizedValue(coding.i18n, locale) ?? getPrimitiveTranslation(coding._display, locale);
    if (selected === undefined) continue;
    // Equivalent Codings may be ordered either way. A translated stock
    // label cannot hide an independent qualification on a later Coding.
    if (!standard || independentAmountRoleText(role, standard, selected, words ?? resolveCourseLanguage(locale))) return selected;
    stock ??= selected;
  }
  return stock;
}

/** Independent role wording qualifies the selected coded amount itself. */
export function independentAmountRoleText(role: CanonicalAmount["role"], coding: FhirCoding, selected?: string,
  words?: CourseLanguage): string | undefined {
  const roleCode = standardAmountRoleCode(coding);
  const stockName = roleCode ? words?.amountRoleNames?.[roleCode]?.toLowerCase() : undefined;
  const isStock = (value: string) => {
    const lower = value.toLowerCase();
    return lower === coding.code || (stockName !== undefined && lower === stockName);
  };
  const roleText = role?.text?.trim();
  if (selected !== undefined) {
    const text = selected.trim();
    return text && !isStock(text) ? text : undefined;
  }
  if (roleText && !isStock(roleText)) return roleText;
  const codingDisplay = coding.display?.trim();
  if (codingDisplay && !isStock(codingDisplay)) return codingDisplay;
  if (role?.coding) {
    for (const item of role.coding) {
      const display = item.display?.trim();
      if (!display || standardAmountRoleCode(item) || isStock(display)) continue;
      if (!roleText || isStock(roleText) || amountRoleCodingApplies(roleText, item) || amountRoleCodingApplies(roleText, coding)) {
        return display;
      }
    }
  }
  return undefined;
}

/** A translated stock noun covers the role, but a loading restriction
 * still belongs with the dose. Keep the scalar or supplied fallback wording. */
function renderedAmountRoleQualifier(role: NonNullable<CanonicalAmount["role"]>, coding: FhirCoding,
  selected: string | undefined, words: CourseLanguage): string | undefined {
  const label = selected && independentAmountRoleText(undefined, coding, selected, words);
  if (label) return label;
  const scalar = independentAmountRoleText(role, coding, undefined, words);
  if (scalar) return scalar;
  const fallback = suppliedAmountRoleWording(role, resolveSigWordingLocale());
  const defaultQualifier = fallback && independentAmountRoleText(undefined, coding, fallback, resolveCourseLanguage());
  if (defaultQualifier) return defaultQualifier;
  // A role can be supplied only in another language. Its stock noun is
  // localizable, but an independent restriction must remain with its amount.
  const authored = role as typeof role & { _text?: FhirR6PrimitiveElement; i18n?: Record<string, string> };
  const qualifier = (text: string, language: string) =>
    Boolean(independentAmountRoleText(undefined, coding, text, resolveCourseLanguage(language)));
  for (const language in authored.i18n)
    if (qualifier(authored.i18n[language], language)) return authored.i18n[language];
  const whole = firstTranslationContent(authored._text, qualifier);
  if (whole) return whole;
  for (const item of role.coding ?? []) {
    const candidate = item as FhirCoding;
    if (!amountRoleCodingApplies(role.text?.trim(), candidate) && !amountRoleCodingApplies(role.text?.trim(), coding)) continue;
    for (const language in candidate.i18n)
      if (qualifier(candidate.i18n[language], language)) return candidate.i18n[language];
    const display = firstTranslationContent(candidate._display, qualifier);
    if (display) return display;
  }
  return undefined;
}

/** Amount roles qualify their own dose/rate; neither array position nor a
 * preferred role selects a prescription from multiple authored amounts. */
function amountLabel(amount: CanonicalAmount, kind: "dose" | "rate" | "rateRange", words: CourseLanguage,
  locale?: string, roleAlreadyCovered = false, expression = false): string {
  const ordinary = expression ? "" : kind === "dose" ? words.doseLabel : kind === "rate" ? words.rateLabel : words.rateRangeLabel;
  const role = amount.role;
  if (!role) return ordinary;
  let source = role.text?.trim() || undefined;
  const translated = suppliedAmountRoleWording(role, locale, words);
  let companion: string | undefined, localCode: string | undefined;
  for (const coding of role.coding ?? []) {
    const standardRole = standardAmountRoleCode(coding);
    if (standardRole) {
      const qualifier = roleAlreadyCovered ? undefined : renderedAmountRoleQualifier(role, coding, translated, words);
      return words.amountRoleLabel(kind, qualifier ? undefined : standardRole,
        qualifier ?? translated ?? source ?? coding.display ?? standardRole);
    }
    source ??= coding.display?.trim() || undefined;
    companion ??= firstTranslationContent((coding as FhirCoding)._display);
    localCode ??= coding.code;
  }
  // A shared primary role qualifies the entire dose/rate pair.
  if (roleAlreadyCovered && (amount.quantity || amount.range) && kind !== "dose") return ordinary;
  // A companion-only role remains attached to this amount even when the
  // requested language has no translation. Do not drop loading/maintenance
  // wording or use one amount's role to label another expression.
  const text = translated ?? source ??
    firstTranslationContent((role as typeof role & { _text?: FhirR6PrimitiveElement })._text) ?? companion ?? localCode;
  return text ? words.amountRoleLabel(kind, undefined, text) : ordinary;
}

/** A carrier can contain a trailing warning that belongs to an earlier
 * dose. Share its display only when the one action is completely accounted
 * for. Keep standalone rows, independent advice and edited qualifiers intact. */
function warningAlreadyShown(clause: CanonicalSigClause, members: readonly CanonicalAdministration[],
  carrier: CanonicalAdministration, source: string): boolean {
  const graph = clause.instructionGraph;
  if (graph?.actions.length !== 1 || !graph.coverage?.complete || graph.opaqueSpans?.length ||
      graph.primaryOwnership?.administrationActionIndex !== undefined || graph.primaryOwnership?.dose) return false;
  const action = graph.actions[0];
  if (graph.relations?.some(edge => edge.targetBindingComplete)) {
    if (clause.additionalInstructions?.length || clause.patientInstructionI18n ||
        clause.patientInstruction && !graph.sourceText?.includes(clause.patientInstruction)) return false;
    return members.some(member => member !== carrier && member.predicate &&
      canonicalWithholdingOccurrence(graph, 0, { ...clause, clinicalAdjuncts: { condition: member.predicate } }));
  }
  if (graph.relations?.length || action.force !== AdviceForce.Warning || !action.sourceText || clause.patientInstruction ||
      clause.additionalInstructions?.some(row => row.text !== action.sourceText || row.i18n || row.coding)) return false;
  const start = source.indexOf(action.sourceText);
  if (start < 0 || source.lastIndexOf(action.sourceText) !== start || !graph.sourceText ||
      !source.endsWith(graph.sourceText) || start !== source.length - graph.sourceText.length + action.span.start) return false;
  for (const previous of members) {
    if (previous === carrier) break;
    const prior = previous.syntax?.instructionGraph;
    if (prior?.sourceText !== source || prior.relations?.length) continue;
    if (prior.actions.some(frame => frame.span.start === start && equalStructuredValues(frame,
        { ...action, span: frame.span, sequenceIndex: frame.sequenceIndex }))) return true;
  }
  return false;
}

/** Compare a selected warning occurrence in the full course's source coordinates.
 * The detached view uses the same span rebasing as inherited regimen instructions.
 * Only exact typed/wording equality can share display; clinical ownership stays intact. */
function sharedInstructionDisplayView(clause: CanonicalSigClause, source: string) {
  const graph = clause.instructionGraph;
  if (!graph?.actions.length || !graph.coverage?.complete || graph.opaqueSpans?.length ||
      !graph.primaryOwnership ||
      graph.primaryOwnership.administrationActionIndex !== undefined || graph.primaryOwnership.dose ||
      clause.patientInstruction || !graph.sourceText ||
      graph.actions.some(action => action.force !== AdviceForce.Warning)) return undefined;
  const origin = source.indexOf(graph.sourceText);
  if (origin < 0 || source.lastIndexOf(graph.sourceText) !== origin) return undefined;
  for (const row of clause.additionalInstructions ?? []) {
    if (!row.frames?.length) return undefined;
    const selected = instructionGraphAdviceAssociation(graph, row, true);
    if (selected.representedActionIndices.length !== row.frames.length) return undefined;
  }
  const instructions = clause.additionalInstructions?.map(({ evidence: _evidence, ...row }) => row);
  // This complete warning view has no patient text or primary graph action.
  // Only their source reconstruction needs the external spans and replay proof.
  const {
    sourceProjectionVerified: _sourceProof,
    primaryAdministrationSpan: _primarySpan,
    connectorSpans: _connectors,
    ...displayGraph
  } = graph;
  // Regimen binding proves the target for one member, not another authored
  // warning occurrence. Omit only that proof from this detached display view.
  if (graph.relations) {
    let relations = graph.relations;
    for (let index = 0; index < relations.length; index++) {
      const relation = relations[index];
      if (!("targetBindingComplete" in relation)) continue;
      if (relations === graph.relations) relations = relations.slice();
      const { targetBindingComplete: _targetProof, ...selectedRelation } = relation;
      relations[index] = selectedRelation;
    }
    displayGraph.relations = relations;
  }
  displayGraph.sourceText = source;
  if (origin === 0) return { graph: displayGraph, instructions };
  const selected: CanonicalSigClause = cloneStructuredValue({
    kind: "administration", rawText: graph.sourceText,
    raw: { start: 0, end: graph.sourceText.length, text: graph.sourceText },
    instructionGraph: displayGraph,
    additionalInstructions: instructions,
    evidence: [], leftovers: [], confidence: 1
  });
  shiftCanonicalSigClauses([selected], origin);
  return { graph: selected.instructionGraph, instructions: selected.additionalInstructions };
}

/** Transient renderer result for callers retaining independently authored text. */
interface AuthoredDirectionsState {
  text: string;
  rendered: boolean;
  headerRendered?: boolean;
  /** Locale-selected authored wording, supplied by the public interchange boundary. */
  displayText?: string;
}

/** A bare event shorthand can qualify a bedtime clock in a preview.
 * Preserve all authored labels, annotations and namespaces as independent. */
export function bareBedtimeTiming(code: { coding?: readonly { code?: string }[] } | undefined): boolean {
  return code?.coding?.length === 1 && code.coding[0].code === EventTiming["Before Sleep"] &&
    Object.keys(code).length === 1 && Object.keys(code.coding[0]).length === 1;
}

/** An identical pair of labels is not by itself a stock cadence. */
export function stockTimingConcept(coding: FhirCoding, text?: string): boolean {
  const code = coding.code?.toUpperCase();
  const label = text?.trim();
  return !label || Boolean(code && (label.toUpperCase() === code || stockTimingLabel(coding, label) === true));
}

/** A single code without any supplied display or translations has no
 * additional wording to select. Its scalar label stays with the recurrence. */
export function hasTimingDisplayEvidence(
  concept: { _text?: unknown; coding?: readonly FhirCoding[] }
): boolean {
  if (concept._text) return true;
  const entries = concept.coding;
  if (!entries?.length) return false;
  const only = entries[0];
  return entries.length > 1 || Boolean(only.display || only._display || only.i18n);
}

/** Wording beside a timing code is independent of the executable cadence.
 * Retain an otherwise untranslated qualification even on a stock scalar. */
function retainedTimingDisplay(text: string, locale: string, repeat?: CanonicalRecurrence) {
  // The repeat already supplies cadence. Translate only a complete known
  // frequency + waking window, keeping any other qualification verbatim.
  if (/^th(?:-|$)/iu.test(locale)) for (const window of ADMINISTRATION_WINDOW_INSTRUCTIONS) {
    if (!window.eventWindow || !window.i18n?.th || !text.toLowerCase().endsWith(" " + window.text)) continue;
    const cadence = WORD_FREQUENCIES[text.slice(0, -window.text.length - 1).toLowerCase()];
    if (cadence && repeat?.frequency === cadence.frequency && repeat.period === 1 &&
        repeat.periodUnit === cadence.periodUnit) return { text: window.i18n.th };
  }
  return { text, retained: true };
}

export function independentTimingDisplay(
  coding: FhirCoding | undefined, locale: string,
  concept: { text?: string; _text?: FhirR6PrimitiveElement; coding?: readonly FhirCoding[] },
  repeat?: CanonicalRecurrence
): { text: string; retained?: boolean; scalarDisplay?: FhirCoding; scalarText?: boolean } | undefined {
  // Whole-concept translations do not require a Coding. A repeat still
  // supplies cadence, the literal wording can restrict it independently.
  if (concept._text?.extension?.length && (!coding?.code || !isPreviewTimingCoding(coding))) {
    const shorthand = concept.text?.trim() ? { code: concept.text.trim() } : undefined;
    if (shorthand && isPreviewTimingCoding(shorthand)) coding = shorthand;
    else {
      const selected = getPrimitiveTranslation(concept._text, locale);
      if (selected) return { text: selected };
      if (coding?.display?.trim() || concept.coding?.some(item => item.display?.trim())) return undefined;
      const retained = !shorthand && firstTranslationContent(concept._text);
      return retained ? retainedTimingDisplay(retained, locale, repeat) : undefined;
    }
  }
  if (!coding?.code || !(coding.display || coding._display || coding.i18n || concept._text || (concept.coding?.length ?? 0) > 1))
    return undefined;
  if (!isPreviewTimingCoding(coding)) {
    const localSelected = getPrimitiveTranslation(coding._display, locale) ?? localizedValue(coding.i18n, locale);
    return localSelected ? { text: localSelected } : undefined;
  }
  // A spelled-out stock cadence, like an abbreviation, cannot cover
  // an independent restriction. An authored concept still takes priority.
  const independent = (label: string) => !stockTimingConcept(coding, label);
  let source: string | undefined;
  if (concept._text?.extension?.length) {
    const translated = getPrimitiveTranslation(concept._text, locale, independent);
    if (translated) return { text: translated };
    if (concept.text && independent(concept.text))
      return getPrimitiveTranslation(concept._text, locale) ? { text: concept.text, scalarText: true } : undefined;
    source = firstTranslationContent(concept._text, independent);
  } else if (!stockTimingConcept(coding, concept.text)) return undefined;
  const selected = getPrimitiveTranslation(coding._display, locale, independent) ?? localizedValue(coding.i18n, locale);
  if (selected && independent(selected)) return { text: selected };
  const label = coding.display?.trim();
  // A scalar may spell out the same compact interval as the code.
  // Its expansion belongs to the cadence renderer unless known to differ.
  let scalar = !source && label && stockTimingLabel(coding, label) === false ? coding : undefined;
  // Other Codings of this concept can supply wording without choosing a
  // different executable cadence. Compare all labels with that same cadence.
  source ??= firstTranslationContent(coding._display, independent);
  if (concept.coding && concept.coding.length > 1) for (const other of concept.coding) {
    if (other === coding || isPreviewTimingCoding(other) && other.code?.toUpperCase() !== coding.code.toUpperCase()) continue;
    const wording = getPrimitiveTranslation(other._display, locale, independent) ?? localizedValue(other.i18n, locale);
    if (wording && independent(wording)) return { text: wording };
    // The cadence comes from the preferred code. A second equivalent
    // Coding can own the only qualification and its language annotation.
    if (!scalar && !source && other.display?.trim() && stockTimingLabel(coding, other.display, other) === false)
      scalar = other;
    source ??= firstTranslationContent(other._display, independent);
  }
  if (scalar?.display) return { text: scalar.display.trim(), scalarDisplay: scalar };
  // Independent Coding displays can be clinic-specific, even next to a
  // stock code. Only the whole-concept wording can qualify this repeat.
  return source ? concept._text && firstTranslationContent(concept._text, independent) === source
    ? retainedTimingDisplay(source, locale, repeat) : { text: source, retained: true } : undefined;
}

interface DelayedMember { delayMinutes?: number; choice?: CanonicalAdministration["choice"]; predicate?: unknown; asNeeded?: unknown; calendarPredicate?: unknown;
  excludedWeekdays?: unknown; excludedDates?: unknown; phaseOrigin?: unknown; phaseStart?: unknown; phaseEnd?: unknown; phasePredecessors?: unknown; asNeededFor?: unknown; cycleDays?: unknown; syntax?: { prn?: unknown }; provenance?: { data: Record<string, unknown> }; schedule?: { recurrence?: unknown; code?: unknown; explicitEvents?: unknown } }

const SKIPPED_BY = ["predicate", "asNeeded", "cycleDays", "calendarPredicate", "excludedWeekdays", "excludedDates"] as const;

/** Why an as-needed member is given, wherever its source keeps the reason. */
const neededFor = (member: DelayedMember) => member.asNeededFor ?? member.syntax?.prn ?? member.provenance?.data.asNeededFor;

/** Whether every selection that gives this member also gives the other one. */
function givenTogether(other: CanonicalAdministration["choice"], member: CanonicalAdministration["choice"]): boolean {
  for (; other; other = other.nested, member = member.nested)
    if (!member || other.groupId !== member.groupId || other.branchId !== member.branchId) return false;
  return true;
}

/** "Right eye at 08:00, wait 5 minutes, then left eye" gives both members one
 * standing time. The wait separates them; it does not move the clock each day. */
export function memberDelayOptions<T extends FormatOptions | undefined>(
  members: readonly DelayedMember[], member: DelayedMember, options: T
): T {
  const delay = member.delayMinutes, recurrence = member.schedule?.recurrence;
  if (!delay || delay < 0 || !recurrence) return options;
  let previous: number | undefined;
  for (const other of members) {
    if (other === member) break;
    const elapsed = other.delayMinutes ?? 0;
    // A dose that can be skipped on its own is not the one this dose follows.
    if (!givenTogether(other.choice, member.choice) || SKIPPED_BY.some(fact => other[fact] && !equalStructuredValues(other[fact], member[fact])) ||
        other.asNeeded && !equalStructuredValues(neededFor(other), neededFor(member))) continue;
    // A coded "QD" and a plain daily row can use different clinic times.
    if (elapsed >= 0 && elapsed < delay && equalStructuredValues(other.schedule?.recurrence, recurrence) &&
        equalStructuredValues(other.schedule?.code, member.schedule?.code) &&
        equalStructuredValues(other.schedule?.explicitEvents, member.schedule?.explicitEvents) &&
        equalStructuredValues(other.phaseOrigin, member.phaseOrigin) && equalStructuredValues(other.phaseStart, member.phaseStart) &&
        equalStructuredValues(other.phaseEnd, member.phaseEnd) && equalStructuredValues(other.phasePredecessors, member.phasePredecessors))
      previous = Math.max(previous ?? 0, elapsed);
  }
  return previous === undefined ? options : { ...options, delayAfterDose: delay - previous } as T;
}

/** Common clause preview; whole-course composition adds rich rates/expressions
 * without routing them through a more restrictive interchange version. */
function formatCanonicalBase(
  a: CanonicalAdministration,
  style: "short" | "long",
  options?: FormatOptions,
  compiled?: CanonicalSigClause,
  environment?: CourseFormatEnvironment,
  source: CanonicalAdministration = a,
  authored?: AuthoredDirectionsState,
  deferredDirections?: { text?: string; current?: string }
): string {
  const env = environment ?? courseEnvironment(options);
  if (!hasClauseFormatOverride(env.localization, style))
    return formatCanonicalBaseNative(a, style, options, compiled, env, source, authored, deferredDirections);
  const clause = infusionClause(a, patientClause(a, compiled ?? clauseForAdministration(a, options), env.locale));
  return formatCanonicalClause(clause, style, env.localization, options, target =>
    formatCanonicalBaseNative(a, target, options, clause, env, source, authored, deferredDirections));
}

/** The main clause already owns an ordinary scalar dose. Only separate
 * labels and distinct range endpoints need a second dose presentation. */
function appendSeparateAmounts(
  ranges: string[], a: CanonicalAdministration, clause: CanonicalSigClause,
  displayClause: CanonicalSigClause, primaryAmount: CanonicalAmount | undefined,
  style: "short" | "long", env: CourseFormatEnvironment,
  formatDose: ReturnType<typeof resolveSigDoseFormatter>, pairedLabel: boolean
): void {
  const words = env.words;
  const labelled = !primaryAmount;
  // Target count is independent of quantity scope. Labelled discrete amounts
  // can be per-target; metric/biologic totals do not become per-target doses.
  const targetScope: SigDoseScope | undefined = a.doseAllocation !== "total" &&
    a.targetCount !== undefined && a.targetCount > 1 &&
    a.amounts?.length && (labelled || !displayClause.dose) ? {
      targetCount: a.targetCount,
      site: resolveBodySitePhrase(clause.site?.text ?? clause.site?.coding?.display ?? "")?.definition
    } : undefined;
  for (let index = 0; index < (a.amounts?.length ?? 0); index++) {
    const amount = a.amounts![index];
    const scope = targetScope && (amount.quantity ? usesTargetScope(amount.quantity) :
      amount.range && (amount.range.low?.value === undefined || usesTargetScope(amount.range.low)) &&
        (amount.range.high?.value === undefined || usesTargetScope(amount.range.high))) ? targetScope : undefined;
    // One untyped or ordered dose appears in the primary clause. Multiple
    // entries and other roles remain complete, labelled native amounts.
    if (labelled && amount.quantity) {
      const unit = measureUnitTranslation(amount.quantity, env.locale) ??
        amount.quantity.unit ?? (getDoseQuantityUnit(amount.quantity) || undefined) ?? rateUnit(amount.quantity, env.locale);
      const fallback = (amount.quantity.value === undefined ? words.unspecified
        : (getQuantityComparator(amount.quantity) ?? "") + amount.quantity.value) + (unit ? " " + unit : "");
      const dose = amount.quantity.value !== undefined
        ? { value: amount.quantity.value, unit, comparator: getQuantityComparator(amount.quantity) } : fallback;
      ranges.push((pairedLabel ? words.doseLabel : amountLabel(amount, "dose", words, env.locale, amount === primaryAmount)) +
        (formatDose.call(env.localization, dose, style, scope) ??
          resolveNativeClauseRendering(env.localization).dose(dose, style, scope) ?? fallback));
    }
    if (amount.range && (labelled || doseRangeNeedsEndpointPreview(amount.range, env.locale))) {
      const text = rateRangePreview(amount.range, env.locale, style, env.localization);
      if (text) {
        const native = resolveNativeClauseRendering(env.localization);
        const separate = doseRangeNeedsEndpointPreview(amount.range, env.locale);
        let dose: CanonicalDoseExpr | string = text;
        if (separate && compactDoseRange(amount.range)) {
          // Numeric endpoints still have one clinical unit. An override can
          // own that range, while native fallback retains both selected labels.
          const { low, high } = amount.range;
          dose = { range: { low: low?.value, high: high?.value },
            unit: getDoseQuantityUnit(low) || getDoseQuantityUnit(high) || undefined };
        } else if (!separate) {
          const low = amount.range.low?.value !== undefined ? amount.range.low : undefined;
          const high = amount.range.high?.value !== undefined ? amount.range.high : undefined;
          const unit = measureUnitTranslation(low, env.locale) || low?.unit || getDoseQuantityUnit(low) ||
            measureUnitTranslation(high, env.locale) || high?.unit || getDoseQuantityUnit(high) ||
            rateUnit(low, env.locale) || rateUnit(high, env.locale);
          dose = { range: { low: amount.range.low?.value, high: amount.range.high?.value }, unit };
        }
        const custom = formatDose !== native.dose ? formatDose.call(env.localization, dose, style, scope) : undefined;
        ranges.push((pairedLabel ? words.doseLabel : amountLabel(amount, "dose", words, env.locale, amount === primaryAmount)) +
          (custom ?? native.dose(separate ? text : dose, style, scope) ?? text));
      }
    }
  }
}

export function defaultAmountRoleWording(role: NonNullable<CanonicalAmount["role"]>): string | undefined {
  const element = (role as { _text?: FhirR6PrimitiveElement })._text;
  return role.text ? undefined :
    getPrimitiveTranslation(element, resolveSigWordingLocale()) ?? firstTranslationContent(element) ??
    (role.coding?.some(item => item.display?.trim()) ? undefined :
      role.coding?.map(item => firstTranslationContent((item as FhirCoding)._display)).find(Boolean));
}

function selectedPatientInstruction(a: CanonicalAdministration, locale?: string): string | undefined {
  const patientElement = a.provenance?.data._patientInstruction as FhirR6PrimitiveElement | undefined;
  const patient = patientElement
    ? getPrimitiveTranslation(patientElement, locale) ?? (a.patientInstruction?.trim()
      ? a.patientInstruction : firstTranslationContent(patientElement))
    : a.patientInstruction;
  return patient;
}

/** External formatters and their native default receive the same localized
 * patient instruction. Keep the compiled source view immutable. */
function patientClause(a: CanonicalAdministration, clause: CanonicalSigClause, locale?: string,
  selected?: string) {
  if (!a.provenance?.data._patientInstruction) return clause;
  const patient = selected ?? selectedPatientInstruction(a, locale);
  return patient && patient !== clause.patientInstruction
    ? Object.assign({}, clause, { patientInstruction: patient }) : clause;
}

function formatCanonicalBaseNative(
  a: CanonicalAdministration,
  style: "short" | "long",
  options?: FormatOptions,
  compiled?: CanonicalSigClause,
  environment?: CourseFormatEnvironment,
  source: CanonicalAdministration = a,
  authored?: AuthoredDirectionsState,
  deferredDirections?: { text?: string; current?: string; authoredPrimary?: boolean },
  sharedCountAlreadyDisplayed = false,
  sharedInstructions?: { alreadyRendered: boolean; rendered: boolean },
  primaryRateLabelled = false,
  independentAdvice?: { patient?: string; additional?: string; safety?: string }
): string {
  // Member bounds and safety limits qualify the directions; they cannot
  // replace the only authored dose, manner and cadence.
  const env = environment ?? courseEnvironment(options),
    words = env.words;
  // Patient advice is independent of the dose directions. A translation
  // can be the only wording on either primitive.
  const patient = selectedPatientInstruction(a, env.locale);
  const memberElement = a.provenance?.data._text as FhirR6PrimitiveElement | undefined;
  const memberTranslation = memberElement && getPrimitiveTranslation(memberElement, env.locale);
  const selectedText = memberTranslation ?? (a.text?.trim() ? a.text :
    memberElement && firstTranslationContent(memberElement));
  // A translated header covers a repeated base only when the member
  // has no selected translation of its own.
  const headerOwnsDirections = authored?.headerRendered && (
    (authored.displayText ?? authored.text) === selectedText ||
    memberTranslation === undefined && authored.text === a.text);
  const authoredDirectionsOnly = !headerOwnsDirections && sourceOnlyAdministrationText(source, selectedText);
  if (authoredDirectionsOnly && authored && authored.text === a.text) authored.rendered = true;
  const authoredText = authoredDirectionsOnly ? selectedText : undefined;
  const sourceSafety = a.provenance?.data.safety ?? a.provenance?.retained?.safety;
  const ifExceeded = a.safety || sourceSafety ? safetyActionText(a.safety, sourceSafety, env.locale) : undefined;
  // A component limit qualifies every amount in this administration.
  // A label on one ordered pair cannot narrow that independent safety scope.
  if (independentAdvice && (a.limits?.length || ifExceeded))
    independentAdvice.safety = appendDoseLimits("", a.limits, style, env, undefined, ifExceeded);
  const limits = independentAdvice ? undefined : a.limits;
  const response = independentAdvice ? undefined : ifExceeded;
  if (authoredDirectionsOnly && !a.limits?.length && !ifExceeded &&
      !a.additionalInstructions?.length && !patient) {
    if (deferredDirections) deferredDirections.authoredPrimary = true;
    return authoredText!;
  }
  // This one compiled view carries native and imported source-agreement proof.
  const base = compiled ?? clauseForAdministration(a, options);
  const clause = infusionClause(a, patientClause(a, base, env.locale, patient));
  if (authoredDirectionsOnly) {
    // When advice is the only content, keep it visible even in the compact
    // preview. Independent directions and custom clause providers stay intact.
    const covered = soleAdviceWording(source, env.localization);
    const advice = a.additionalInstructions?.length || patient
      ? formatNativeCanonicalClause(clause, covered ? "long" : style, env.localization, options) : "";
    if (covered && advice.trim())
      return appendDoseLimits(advice, limits, style, env, undefined, response);
    // Saved unparsed wording can return as its own advice; show it once.
    const wording = (text: string) => text.trim().replace(/[.!?;]+$/u, "").toLowerCase();
    const graph = clause.instructionGraph;
    // Advice built only from that same wording is its translation.
    const sole = !graph?.actions.length && graph?.opaqueSpans?.length === 1 &&
      (clause.additionalInstructions?.length ?? 0) <= 1 ? graph.opaqueSpans[0].text : undefined;
    if (advice.trim() && sole !== undefined && wording(sole) === wording(authoredText!))
      return appendDoseLimits(advice, limits, style, env, undefined, response);
    return appendDoseLimits(wording(advice) === wording(authoredText!) ? authoredText!
      : joinGeneratedClauses([authoredText!, advice].filter(Boolean)), limits, style, env, undefined, response);
  }
  if (source.provenance?.format !== "r6" && clause.sourceProjectionVerified !== false &&
      canReplaySource(options) && !a.predicate && !ifExceeded && a.text?.trim()) {
    const primary = a.amounts?.[0];
    const rich =
      primary?.rate ||
      primary?.rateRatio ||
      primary?.rateRange ||
      primary?.expression ||
      primary?.rateExpression ||
      primary?.quantity?.unit?.includes("/kg") ||
      a.safety ||
      a.siteReference ||
      a.excludedDates?.length ||
      a.excludedWeekdays?.length;
    if (a.limits?.length || rich) {
      if (authored && authored.text === a.text) authored.rendered = true;
      if (deferredDirections) deferredDirections.authoredPrimary = true;
      return a.text;
    }
  }
  // With no structured administration, the live guard qualifies the supplied
  // directions. Independent advice (for example, "Otherwise hold") is not
  // the administration and must not acquire that guard. Do not parse the text.
  const hasPrimaryQualifiers = a.predicate || a.excludedDates?.length || a.excludedWeekdays?.length;
  const authoredQualifiers = !headerOwnsDirections && !deferredDirections?.current &&
    hasPrimaryQualifiers && selectedText?.trim() && !administrationHasAmountFacts(a) &&
    !canonicalClauseHasAdministrationSemantics(clause) && !clause.instructionGraph?.actions.length;
  const sourceOwnsPrimary = !headerOwnsDirections && !authoredQualifiers && selectedText?.trim() &&
    !administrationOwnsSourceDirections(source, clause.instructionGraph, a.text) &&
    // Saved wording that is just the graph said aloud is printed by the graph.
    !graphSaysExactly(clause.instructionGraph, selectedText);
  const partialAuthoredDirections = !headerOwnsDirections && !authoredQualifiers && selectedText?.trim() &&
    (sourceOwnsPrimary || retainsUnverifiedMemberText(source, clause.instructionGraph, a.text));
  if ((authoredQualifiers || partialAuthoredDirections) && authored && authored.text === a.text) authored.rendered = true;
  let displayClause = authoredQualifiers
    ? Object.assign({}, clause, { clinicalAdjuncts: Object.assign({}, clause.clinicalAdjuncts, {
      condition: undefined, excludedDates: undefined, excludedWeekdays: undefined
    }) })
    : clause;
  // An offset display copy omits the Coding to suppress its unrestricted
  // cadence. Only the original component can supply its independent wording.
  const sourceTiming = source.schedule ?? source.provisionalSchedule;
  const displayTimingKey = displayClause.schedule ? "schedule" : "provisionalSchedule";
  const displayTiming = displayClause[displayTimingKey];
  if (displayTiming && sourceTiming?.code &&
      (sourceTiming.code.coding?.length || "_text" in sourceTiming.code)) {
    const supplied = hasTimingDisplayEvidence(sourceTiming.code);
    const coding = supplied || displayTiming.timingTextIsLiteral
      ? preferredTimingCoding(sourceTiming) as FhirCoding | undefined : undefined;
    const label = supplied
      ? independentTimingDisplay(coding, env.locale ?? env.localization?.locale ?? "en", sourceTiming.code, sourceTiming.recurrence) : undefined;
    if (label)
      displayClause = { ...displayClause, [displayTimingKey]: { ...displayTiming, timingText: label.text, timingTextIsLiteral: true } };
    else if (style === "long" && coding?.code === EventTiming["Before Sleep"] &&
        displayTiming.timingTextIsLiteral && displayTiming.timingText === coding.code &&
        displayTiming.timeOfDay?.length === 1 && bareBedtimeTiming(sourceTiming.code)) {
      // Keep the literal until a matching bedtime qualifier proves the join.
      // A foreign namespace, annotation or supplied label remains independent.
      displayClause = { ...displayClause, [displayTimingKey]: { ...displayTiming, timingCode: coding.code } };
    }
  }
  // A qualified unit belongs to its own endpoint. Only the display copy
  // uses the authored label in place of the ordinary time-unit inflection.
  const durationTiming = displayClause[displayTimingKey];
  if (durationTiming && (durationTiming.duration !== undefined || durationTiming.durationMax !== undefined)) {
    const bounds = sourceTiming?.recurrence;
    const length = bounds?.courseLength ?? a.anchoredLength?.quantity;
    const range = bounds?.courseLengthRange ?? a.anchoredLength?.range;
    const lower = measureUnitTranslation(length ?? range?.low, env.locale);
    const upper = measureUnitTranslation(range?.high, env.locale);
    if (lower || upper) displayClause = { ...displayClause, [displayTimingKey]: {
      ...durationTiming,
      ...(lower ? { durationUnit: undefined, durationUnitLabel: lower } : {}),
      ...(upper && durationTiming.duration === undefined ? { durationUnit: undefined } : {}),
      ...(upper ? { durationMaxUnit: undefined, durationMaxUnitLabel: upper } : {})
    } };
  }
  if (sharedInstructions?.alreadyRendered)
    displayClause = { ...displayClause, instructionGraph: undefined, additionalInstructions: undefined, patientInstruction: undefined };
  const authoredPrimary = partialAuthoredDirections && sourceOwnsPrimary && (!deferredDirections || hasPrimaryQualifiers)
    ? selectedText : undefined;
  let ranges: string[] | undefined;
  const primaryAmount = primaryAdministrationAmount(a);
  // The callback owns the shared numeric range. Only its native display
  // delegates distinct labels to the endpoint renderer below.
  if (displayClause.dose?.range && primaryAmount?.range && doseRangeNeedsEndpointPreview(primaryAmount.range, env.locale))
    displayClause = { ...displayClause, dose: undefined };
  const labelled = Boolean(a.amounts?.length && !primaryAmount);
  // The ordered Coding selects the primary quantity; independently authored
  // role wording still qualifies that same administration.
  const primaryRole = primaryAmount?.role;
  if (primaryRole) {
    const orderedRole = primaryRole.coding?.find(coding => standardAmountRoleCode(coding) === "ordered");
    // A rendered rate or expression already carries its companion-only label.
    // Ordered Codings still need the independent wording in primary directions.
    const roleOnPair = primaryRateLabelled && (primaryAmount?.quantity || primaryAmount?.range);
    const selectedRoleText = primaryRateLabelled && !orderedRole
      ? undefined : suppliedAmountRoleWording(primaryRole, env.locale, words);
    // A companion-only role still belongs to this amount when the selected
    // language is absent. Use the same supplied fallback as labelled amounts.
    const roleWording = selectedRoleText ?? (!primaryRateLabelled ? defaultAmountRoleWording(primaryRole) : undefined);
    const primaryRoleText = roleOnPair ? undefined : orderedRole
      ? renderedAmountRoleQualifier(primaryRole, orderedRole, roleWording, words) : roleWording;
    if (primaryRoleText) ranges = [primaryRoleText];
  }
  if (labelled || primaryAmount?.range)
    appendSeparateAmounts(ranges ??= [], a, clause, displayClause, primaryAmount, style, env,
      resolveSigDoseFormatter(env.localization), !!independentAdvice);
  let primaryDirections: { text?: string; current?: string; advice?: { additional?: string } } | undefined =
    deferredDirections?.current ? deferredDirections
    : authoredPrimary && hasPrimaryQualifiers ? deferredDirections ?? {} : undefined;
  if (ranges?.length) primaryDirections = {
    ...primaryDirections,
    current: joinGeneratedClauses(primaryDirections?.current ? [primaryDirections.current, ...ranges] : ranges)
  };
  const authoredDelay = authoredQualifiers ? displayClause[displayTimingKey]?.administrationOffsetMinutes : undefined;
  if (authoredDelay !== undefined) displayClause = { ...displayClause,
    [displayTimingKey]: { ...displayClause[displayTimingKey], administrationOffsetMinutes: undefined } };
  const repeat = sourceTiming?.recurrence;
  let administrationTimingNote: string | undefined;
  if (repeat?.frequencyUnresolved) {
    // The native unknown fact qualifies the known period; it cannot license
    // the omitted-frequency default. Independent clocks/events/codes retain
    // their wording, and the authored period remains visible in the note.
    administrationTimingNote = words.reviewTiming(
      words.administrations(words.unspecified, formatRecurrencePeriod(repeat, words)));
    if (displayClause[displayTimingKey]) displayClause = { ...displayClause, [displayTimingKey]: {
      ...displayClause[displayTimingKey], frequency: undefined, frequencyMax: undefined,
      period: undefined, periodMax: undefined, periodUnit: undefined
    } };
  }
  if (repeat?.countUnresolved) {
    const countNote = words.reviewTiming(words.administrations(words.unspecified));
    administrationTimingNote = administrationTimingNote
      ? joinGeneratedClauses([administrationTimingNote, countNote]) : countNote;
  }
  // Keep independent patient wording outside the paired amount's scope.
  // Graph-bound instructions retain their own positional realization.
  if (independentAdvice && !displayClause.instructionGraph && displayClause.patientInstruction) {
    independentAdvice.patient = localizedValue(displayClause.patientInstructionI18n, env.locale) ??
      displayClause.patientInstruction;
    displayClause = { ...displayClause, patientInstruction: undefined, patientInstructionI18n: undefined };
  }
  // Locale realization separates full instructions from integrated dose
  // modifiers. Carry only the former past the paired dose and rate label.
  if (style === "long" && independentAdvice && !displayClause.instructionGraph && displayClause.additionalInstructions?.length)
    primaryDirections = { ...primaryDirections, advice: independentAdvice };
  let rendered = formatNativeCanonicalClause(displayClause, style, env.localization, options,
    style === "long" ? authoredPrimary : undefined, primaryDirections, sharedCountAlreadyDisplayed,
    administrationTimingNote);
  // Earlier source-only returns do not claim that the selected graph was shown.
  if (sharedInstructions && !sharedInstructions.alreadyRendered)
    sharedInstructions.rendered = true;
  if (authoredQualifiers) {
    let directions = composeNativePrimaryDirections("", selectedText!, a.predicate, words, undefined, clause, env.locale);
    // The elapsed delay qualifies this administration, before independent
    // advice is joined. Its wording remains owned by the native locale.
    if (authoredDelay !== undefined && Number.isFinite(authoredDelay))
      directions = directions.replace(/[.。]$/u, "") + " (" +
        resolveNativeClauseRendering(env.localization).timing.offset(authoredDelay) + ").";
    rendered = a.additionalInstructions?.length || patient
      ? directions + " " + rendered
      : administrationTimingNote ? joinGeneratedClauses([directions, administrationTimingNote]) : directions;
  }
  if (style !== "long" && !authoredQualifiers)
    rendered = composeNativePrimaryDirections(rendered, authoredPrimary, a.predicate, words, primaryDirections, clause, env.locale);
  // A compact course must not close up an authored, timed stop between its parts.
  const graph = style === "short" ? displayClause.instructionGraph : undefined;
  if (graph && !graph.relations?.length) {
    const stops = graph.actions.filter(action => action.predicate.semanticClass === "stop" &&
      action.args.some(argument => argument.role === AdviceArgumentRole.Duration));
    if (stops.length) rendered = [rendered,
      ...stops.map(action => realizeInstructionAction(action, env.locale, graph)
        .replace(/^[A-Z](?=[a-z])/u, initial => initial.toLowerCase()))].join("; ");
  }
  // The clause's calendar view needs a complete civil date. Partial FHIR
  // dateTimes (for example YYYY-MM) remain useful authored information; show
  // their original values instead of inventing a missing month/day or hiding
  // them when the native-to-clause projection cannot represent them.
  const events = (a.schedule ?? a.provisionalSchedule)?.explicitEvents;
  const calendarEvents = (clause.schedule ?? clause.provisionalSchedule)?.calendarEvents;
  if (events?.length && events.length > (calendarEvents?.length ?? 0)) {
    const represented = new Set<string | undefined>();
    for (const event of calendarEvents ?? []) represented.add(event.fhirDateTime ?? event.isoDate);
    const remaining: string[] = [];
    for (const event of events) if (!represented.has(event)) remaining.push(event);
    if (remaining.length) rendered = joinGeneratedClauses([rendered, words.calendarEvents(remaining)]);
  }
  if (limits?.length || response)
    rendered = appendDoseLimits(rendered, limits, style, env, undefined, response);
  // Partial method, route, timing or guard facts cannot replace source-only
  // dose directions. A typed amount or graph retains its established owner;
  // do not infer missing semantics by comparing localized renderings.
  const directions = primaryDirections?.text ?? (partialAuthoredDirections && !authoredPrimary ? selectedText : undefined);
  if (directions && rendered.trim().replace(/[.!?]+$/u, "") !== directions.trim().replace(/[.!?]+$/u, "")) {
    if (deferredDirections) deferredDirections.text = directions;
    else rendered = words.withAuthoredDirections(rendered.replace(/\.\s*$/u, ""), directions);
  }
  return rendered;
}
export function formatCanonicalAdministration(
  a: CanonicalAdministration,
  style: "short" | "long" = "long",
  options?: FormatOptions,
  compiled?: ReadonlyMap<CanonicalAdministration, CanonicalSigClause>,
  authored?: AuthoredDirectionsState,
  stageSafety?: CanonicalSafety,
  stageProvenance?: Record<string, unknown>
): string {
  // A component's authored source is distinct from a course-wide instruction.
  if (
    a.provenance?.format !== "r6" && a.provenance?.sourceTextVerified !== false &&
    canReplaySource(options) && !a.predicate && !stageSafety &&
    !safetyActionText(a.safety, a.provenance?.data.safety ?? a.provenance?.retained?.safety,
      resolveSigWordingLocale(options?.locale, options?.i18n)) && a.text?.trim() &&
    (a.schedule?.recurrence?.startOffset ||
      a.schedule?.recurrence?.endOffset ||
      a.amounts?.some(
        (v) =>
          v.quantity?.comparator || v.rate || v.rateRatio || v.rateRange || v.expression || v.rateExpression
      ))
  ) {
    if (authored && authored.text === a.text) authored.rendered = true;
    return a.text;
  }
  return formatCanonicalCourse(
    { kind: "course", stages: [{ administrations: [a], safety: stageSafety, provenance: stageProvenance }] },
    style,
    options,
    compiled,
    authored
  );
}

/** Keep a stage's policy and heading together, including member-derived windows. */
function formatStageScope(
  rendered: string, oneOrCourse: CanonicalCourse, index: number,
  window: ReturnType<typeof previewCourseWindows>["windows"][number],
  style: "short" | "long", environment: CourseFormatEnvironment,
  cycleStart: string | undefined, customFormatter: boolean, contextualSequence = false
): string {
  const words = environment.words;
  const boundaryLocale = environment.locale ?? environment.localization?.locale;
  const step = oneOrCourse.stages[index];
  const { start: startDays, end: endDays, startAnchor, endAnchor, choiceDependentStart, datedStart, datedEnd } = window;
  const displayEnd = datedEnd ? undefined : step.end;
  if (step.safety)
    rendered = appendDoseLimits(rendered, step.safety.limits, style, environment, "stage", safetyActionText(step.safety, step.provenance?.safety, environment.locale), customFormatter);
  if (!rendered.trim() && !step.start && !step.end && step.count === undefined && !step.countUnresolved) return "";
  let timing = "";
  let timingRequiresReview = false;
  let openingPoint: string | undefined, closingPoint: string | undefined;
  const previous = !step.start && !choiceDependentStart && !datedStart && index > 0
    ? oneOrCourse.stages[index - 1] : undefined;
  const inheritedStart = previous && !previous.countUnresolved && (previous.count === undefined || previous.count === 1)
    ? treatmentStepOffsetQuantity(previous.end) : undefined;
  if (!contextualSequence && (step.start || displayEnd || index > 0)) {
    const reversedWindow = startAnchor === endAnchor &&
      startDays !== undefined && endDays !== undefined && endDays <= startDays;
    if (
      (step.start && startDays === undefined) ||
      (inheritedStart && startDays === undefined) ||
      (displayEnd && endDays === undefined) ||
      reversedWindow
    ) {
      // Unsupported event anchors must stay visible instead of becoming
      // an unconditional dose when the original source text is absent.
      const startQuantity = step.start
        ? treatmentStepOffsetQuantity(step.start)
        : index === 0 && !datedStart
        ? { value: 0, unit: "d" }
        : startDays !== undefined
        ? { value: startDays, unit: "d" }
        : inheritedStart;
      const endQuantity = treatmentStepOffsetQuantity(displayEnd);
      if (
        (!step.start || startQuantity) &&
        (!displayEnd || endQuantity) &&
        !reversedWindow
      ) {
        openingPoint = courseBoundaryPoint(startQuantity, startAnchor, words, cycleStart, boundaryLocale);
        closingPoint = courseBoundaryPoint(endQuantity, endAnchor, words, cycleStart, boundaryLocale);
        timing = words.calendarWindow(openingPoint, closingPoint);
        if (index > 0 && !step.start && !startQuantity)
          timing = words.afterPreviousPhase + "; " + timing;
      } else {
        const startRange = treatmentBoundaryRangeText(step.start, words, cycleStart, boundaryLocale);
        const endRange = treatmentBoundaryRangeText(displayEnd, words, cycleStart, boundaryLocale);
        if ((startRange || !step.start || startQuantity) &&
            (endRange || !displayEnd || endQuantity) && (startRange || endRange)) {
          openingPoint = startRange ?? courseBoundaryPoint(startQuantity, startAnchor, words, cycleStart, boundaryLocale);
          closingPoint = endRange ?? courseBoundaryPoint(endQuantity, endAnchor, words, cycleStart, boundaryLocale);
          timing = words.calendarWindow(openingPoint, closingPoint);
          if (index > 0 && !step.start && !startQuantity)
            timing = words.afterPreviousPhase + "; " + timing;
        } else {
          // Current structured bounds own the window. Descriptive source is
          // a fallback, and each side is a point rather than an open window.
          openingPoint = startRange ?? boundaryEventText(step.start, words, cycleStart, environment.locale ?? environment.localization?.locale) ??
            courseBoundaryPoint(startQuantity, startAnchor, words, cycleStart, boundaryLocale);
          closingPoint = endRange ?? boundaryEventText(displayEnd, words, cycleStart, environment.locale ?? environment.localization?.locale) ??
            courseBoundaryPoint(endQuantity, endAnchor, words, cycleStart, boundaryLocale);
          const start = openingPoint ?? boundaryDescriptionText(step.start, environment.locale ?? environment.localization?.locale);
          const end = closingPoint ?? boundaryDescriptionText(displayEnd, environment.locale ?? environment.localization?.locale);
          const contextualStart = index > 0 && isPreviousPhaseAnchor(step.start?.anchor);
          const contextualEnd = index > 0 && isPreviousPhaseAnchor(displayEnd?.anchor);
          const unresolvedEnd = Boolean(displayEnd && !end);
          const window = unresolvedEnd ? [start, words.reviewTiming(undefined, "end")].filter(Boolean).join("; ")
            : words.calendarWindow(start, end);
          timingRequiresReview = !unresolvedEnd && !((contextualStart || contextualEnd) &&
            (!step.start || startQuantity || startRange || contextualStart) &&
            (!displayEnd || endQuantity || endRange || contextualEnd));
          timing = timingRequiresReview ? words.reviewTiming(window || undefined) : window;
          if (index > 0 && !step.start && !startQuantity)
            timing = words.afterPreviousPhase + "; " + timing;
        }
      }
    } else if (startAnchor === "treatment-day-start" &&
        (endAnchor === undefined || endAnchor === "treatment-day-start")) {
      let finiteEnd = endDays;
      let nextDayWindow = false;
      // Equal finite member lengths share this civil-day opening. An
      // authored stage end remains authoritative; only an inferred first
      // one-day window retains the ordinary relative NEXT wording.
      const memberDays = exactCourseDays(step.administrations[0]?.schedule?.recurrence?.courseLength);
      if (finiteEnd === undefined && startDays !== undefined && memberDays !== undefined && memberDays > 0 &&
          !step.countUnresolved && (step.count === undefined || step.count === 1) &&
          step.administrations.every(member => {
            const repeat = member.schedule?.recurrence;
            const fitsWindow = !mayExtendPastAdmission(member) && !hasMemberPhaseBoundary(member, Boolean(member.phaseOrigin)) && member.delayMinutes === undefined &&
              (member.onsetDays === undefined ? member.onsetReference === undefined
                : member.onsetDays === startDays && member.onsetReference === startAnchor) &&
              !repeat?.calendarWindow && !repeat?.courseLengthRange &&
              exactCourseDays(repeat?.courseLength) === memberDays;
            return fitsWindow;
          })) {
        finiteEnd = startDays + memberDays;
        nextDayWindow = index === 0 && !displayEnd && startDays === 1 && memberDays === 1;
      }
      timing = finiteEnd !== undefined && startDays !== undefined
        ? nextDayWindow ? words.dayRange(startDays + 1, finiteEnd, "next-day") : words.dayRange(startDays + 1, finiteEnd)
        : startDays !== undefined ? words.fromDay(startDays + 1)
        : finiteEnd !== undefined ? words.throughDay(finiteEnd) : "";
      // Ordinals cannot state a qualified unit. Keep its full boundary beside them.
      let qualified: string | undefined;
      for (const boundary of [step.start, displayEnd]) {
        const quantity = boundary?.displacement && treatmentStepOffsetQuantity(boundary);
        if (!quantity) continue;
        if (formatCourseTimeQuantity(quantity, words, boundaryLocale) ===
            formatCourseTimeQuantity({ value: quantity.value, code: "d" }, words, boundaryLocale)) continue;
        const point = courseBoundaryPoint(quantity, boundary.anchor, words, cycleStart, boundaryLocale)!;
        qualified = qualified ? qualified + "; " + point : point;
      }
      if (qualified) timing = timing ? timing + " (" + qualified + ")" : qualified;
      openingPoint = closingPoint = timing;
      if (index > 0 && !step.start && startDays === undefined)
        timing = timing ? words.afterPreviousPhase + "; " + timing : words.afterPreviousPhase;
    } else if (startDays !== undefined || endDays !== undefined) {
      // A derived day count describes the position, but only its own
      // authored boundary can supply a qualified unit for that position.
      const position = (days: number | undefined, boundary: CanonicalBoundary | undefined) => {
        if (days === undefined) return undefined;
        const quantity = treatmentStepOffsetQuantity(boundary);
        return quantity && exactCourseDays(quantity) === days ? quantity : { value: days, code: "d" };
      };
      openingPoint = courseBoundaryPoint(position(startDays, step.start),
        startAnchor, words, cycleStart, boundaryLocale);
      closingPoint = courseBoundaryPoint(position(endDays, displayEnd),
        endAnchor, words, cycleStart, boundaryLocale);
      timing = words.calendarWindow(openingPoint, closingPoint);
      if (index > 0 && !step.start && startDays === undefined)
        timing = words.afterPreviousPhase + "; " + timing;
    } else if (index > 0) {
      // The next phase is ordered even when its predecessor has no exact
      // end; displaying it without this context would make it immediate.
      timing = inheritedStart
        ? formatCalendarStepWindow(inheritedStart, undefined, words, previous?.end?.anchor, undefined, cycleStart, boundaryLocale)
        : words.afterPreviousPhase;
    }
  }
  // A successor can finish this stage before any open-ended continuation.
  // Show the known origin as a point; do not invent an end that could
  // contradict the member's earlier duration/count completion.
  if (!contextualSequence && !displayEnd && index + 1 < oneOrCourse.stages.length &&
      (index > 0 || !isPreviousPhaseAnchor(step.start?.anchor))) {
    const quantity = step.start ? treatmentStepOffsetQuantity(step.start)
      : startDays === undefined ? inheritedStart : { value: startDays, unit: "d" };
    const point = treatmentBoundaryRangeText(step.start, words, cycleStart, boundaryLocale) ??
      courseBoundaryPoint(quantity, startAnchor ?? previous?.end?.anchor, words, cycleStart, boundaryLocale) ??
      boundaryEventText(step.start, words, cycleStart, environment.locale ?? environment.localization?.locale);
    if (point) {
      // The first phase opening at treatment start is no offset: say "From
      // treatment start", or nothing when the next phase states where it begins.
      const atOrigin = index === 0 && point === (cycleStart ?? words.treatmentStart);
      timing = timingRequiresReview ? words.reviewTiming(point)
        : !atOrigin ? point
        : oneOrCourse.stages[index + 1].start ? "" : words.from?.(point) ?? point;
      if (openingPoint) openingPoint = point;
    }
  }
  // A dated replacement leaves the original end as an upper bound. Its
  // independent description still belongs to that same nominal point.
  if (datedEnd && step.end) {
    const locale = environment.locale ?? environment.localization?.locale;
    closingPoint = treatmentBoundaryRangeText(step.end, words, cycleStart, boundaryLocale) ??
      courseBoundaryPoint(treatmentStepOffsetQuantity(step.end), step.end.anchor, words, cycleStart, boundaryLocale) ??
      boundaryEventText(step.end, words, cycleStart, locale);
    const limit = closingPoint ? words.upTo(closingPoint)
      : words.reviewTiming(boundaryDescriptionText(step.end, locale), "end");
    timing = timing ? timing + "; " + limit : limit;
  }
  // A successor may replace a window with its opening point. Attach the
  // separate stage instructions only after choosing that final position.
  if (openingPoint || closingPoint || step.start?.contextCode || step.end?.contextCode) {
    const locale = environment.locale ?? environment.localization?.locale;
    const opening = calendarBoundaryNote(step.start, openingPoint, timing, locale);
    const closing = calendarBoundaryNote(step.end, closingPoint, timing, locale);
    if (opening) timing = timing ? timing + "; " + opening : opening;
    if (closing && closing !== opening) timing = timing ? timing + "; " + closing : closing;
  }
  const stageCount = step.countUnresolved ? words.unresolvedPhaseCount
    : step.count !== undefined ? words.phaseCount(step.count) : "";
  const heading = [timing, stageCount].filter(Boolean).join("; ");
  return rendered.trim() ? heading ? `${heading}: ${rendered}` : rendered : heading;
}

export function formatCanonicalCourse(
  oneOrCourse: CanonicalCourse,
  style: "short" | "long" = "long",
  options?: FormatBatchOptions,
  compiled?: ReadonlyMap<CanonicalAdministration, CanonicalSigClause>,
  authored?: AuthoredDirectionsState
): string {
  const headerInstruction = authored?.displayText ?? oneOrCourse.instruction;
  const sourceSafety = oneOrCourse.provenance?.data.safety;
  const courseAction = oneOrCourse.safety || sourceSafety
    ? safetyActionText(oneOrCourse.safety, sourceSafety,
        resolveSigWordingLocale(options?.locale, options?.i18n))
    : undefined;
  // R6 imports preserve original text for interchange. Without an agreement
  // proof it cannot override independently editable structured dose/timing.
  // Parser-owned native courses and reconciled R5 imports retain source mode.
  const sourceReplayAllowed = oneOrCourse.provenance?.format !== "r6" &&
    oneOrCourse.provenance?.sourceTextVerified !== false;
  if (!sourceReplayAllowed && oneOrCourse.instruction && oneOrCourse.stages.length === 0 &&
      !courseHasClinicalFacts(oneOrCourse) && !courseAction) {
    if (authored && authored.text === oneOrCourse.instruction) authored.rendered = true;
    return headerInstruction!;
  }
  if (
    sourceReplayAllowed && oneOrCourse.instruction &&
    // An R5 carrier can retain a header and a separate course safety action.
    (!courseAction || headerInstruction?.includes(courseAction)) &&
    !(oneOrCourse.stages.length === 0 && oneOrCourse.safety?.limits?.length) &&
    (canReplaySource(options) ||
      (oneOrCourse.stages.length === 0 && !courseHasClinicalFacts(oneOrCourse) && !courseAction))
  ) {
    if (authored && authored.text === oneOrCourse.instruction) authored.rendered = true;
    return headerInstruction!;
  }
  if (oneOrCourse.stages.length === 0 && !oneOrCourse.safety?.limits?.length &&
      !courseAction && !oneOrCourse.cycleInterval &&
      oneOrCourse.cycleCount === undefined && !oneOrCourse.cycleCountUnresolved) return headerInstruction ?? "";
  const environment = courseEnvironment(options);
  const customFormatter = hasClauseFormatOverride(environment.localization, style);
  // Treatment-start offsets restart with the repeating course. Use that
  // same origin for active windows and their medication-free intervals.
  const words = environment.words;
  const tracks = oneOrCourse.trackCycles?.length ? independentTrackCourses(oneOrCourse) : undefined;
  if (tracks) return formatIndependentTracks(tracks);

  function formatIndependentTracks(tracks: CanonicalCourse[]): string {
    const policies: string[] = [];
    if (oneOrCourse.stages.some(stage => stage.safety)) {
      // The original stage owns one policy across its independent tracks.
      // Its administrations still supply inferred phase boundaries here.
      const { windows } = previewCourseWindows(oneOrCourse, previewChoiceGroups(oneOrCourse));
      for (let index = 0; index < oneOrCourse.stages.length; index++)
        if (oneOrCourse.stages[index].safety) policies.push(formatStageScope("", oneOrCourse, index,
          windows[index], style, environment, oneOrCourse.cycleInterval ? words.cycleStart : undefined, customFormatter));
      // These stage objects are already-owned display views, not source stages.
      for (const track of tracks) for (const stage of track.stages) delete stage.safety;
    }
    const trackText = tracks.map(track => formatCanonicalCourse(track, style, options, compiled)).join(options?.separator ?? words.allSeparator);
    const repetition = formatCourseRepetition(oneOrCourse, words, environment.locale);
    const rendered = [trackText, ...policies, repetition].filter(Boolean).join(" ");
    const current = appendDoseLimits(rendered, oneOrCourse.safety?.limits, style, environment, "course", courseAction, customFormatter);
    const headerDirections = headerInstruction && previewNeedsAuthoredHeader(oneOrCourse, headerInstruction, environment.localization, authored?.displayText, environment.locale)
      ? headerInstruction : undefined;
    if (headerDirections && authored && authored.text === (oneOrCourse.instruction ?? "")) authored.rendered = true;
    return headerDirections ? words.withAuthoredDirections(current, headerDirections) : current;
  }
  const cycleStart = oneOrCourse.cycleInterval ? words.cycleStart : undefined;
  if (oneOrCourse.stages.length === 0) {
    const repetition = formatCourseRepetition(oneOrCourse, words, environment.locale);
    // With no administrations, source may be the only dose/manner directions,
    // but can also contain an older cap. Label it beside current structured
    // facts using the same source/current distinction as timing-only members.
    const rendered = appendDoseLimits(repetition, oneOrCourse.safety?.limits, style, environment, "course", courseAction);
    if (oneOrCourse.instruction && authored && authored.text === oneOrCourse.instruction) authored.rendered = true;
    return headerInstruction ? words.withAuthoredDirections(rendered, headerInstruction) : rendered;
  }
  // A timing-only component cannot replace dose/manner directions owned only
  // by the header. Matching member text already carries those directions.
  const headerDirections = headerInstruction && previewNeedsAuthoredHeader(oneOrCourse, headerInstruction, environment.localization, authored?.displayText, environment.locale)
    ? headerInstruction : undefined;
  if (headerDirections) {
    // A direct preview also needs the displayed header to deduplicate a
    // member translation that repeats an untranslated course instruction.
    authored ??= { text: headerDirections, rendered: false };
    if (authored.text === (oneOrCourse.instruction ?? "")) authored.headerRendered = true;
  }
  const only = oneOrCourse.stages.length === 1 ? oneOrCourse.stages[0] : undefined;
  const administration = only?.administrations.length === 1 ? only.administrations[0] : undefined;
  if (
    only &&
    administration &&
    !only.start &&
    !only.end &&
    only.count === undefined && !only.countUnresolved &&
    !oneOrCourse.cycleInterval &&
    oneOrCourse.cycleCount === undefined &&
    !oneOrCourse.cycleCountUnresolved &&
    !hasMemberPhaseBoundary(administration) &&
    !administration.choice
  ) {
    const recurrence = (administration.schedule ?? administration.provisionalSchedule)?.recurrence;
    const amount = administration.amounts?.[0];
    if (
      (administration.amounts?.length ?? 0) <= 1 &&
      !administration.carrierVolume &&
      !recurrence?.startOffset &&
      !recurrence?.endOffset &&
      !amount?.quantity?.comparator &&
      !amount?.rate &&
      !amount?.rateRatio &&
      !amount?.rateRange &&
      !amount?.expression &&
      !amount?.rateExpression
    ) {
      let rendered = formatCanonicalBase(
        administration, style, options, compiled?.get(administration), environment, administration, authored
      );
      if (only.safety)
        rendered = appendDoseLimits(rendered, only.safety.limits, style, environment, "stage", safetyActionText(only.safety, only.provenance?.safety, environment.locale), customFormatter);
      if (oneOrCourse.safety)
        rendered = appendDoseLimits(rendered, oneOrCourse.safety.limits, style, environment, "course", courseAction, customFormatter);
      if (headerDirections && authored && authored.text === (oneOrCourse.instruction ?? "")) authored.rendered = true;
      // A header that the member already says word for word is not repeated.
      return headerDirections && headerDirections !== rendered
        ? words.withAuthoredDirections(rendered, headerDirections) : rendered;
    }
  }
  return formatCourseStages(oneOrCourse, style, options, compiled, authored, courseAction,
    environment, customFormatter, words, cycleStart, headerDirections);
}

/** Only cross-stage or multiply nested alternatives need numbered
 * prompts. The same counter then numbers any shared allowances. */
function courseChoiceLabels(
  oneOrCourse: CanonicalCourse, groups: PreviewChoiceGroups,
  words: CourseLanguage, stages: string[]
) {
  const labels = new Map<string, Map<string, string>>();
  let labelIndex = 1;
  // A course-wide choice needs visible labels for every enclosing branch,
  // including parents confined to one stage. Follow the indexed parent links
  // once per group, without expanding combinations or rendering members again.
  const labelGroup = (groupId: string): void => {
    if (labels.has(groupId)) return;
    const group = groups.get(groupId)!;
    const branches = new Map<string, string>();
    for (const branchId of group.branches) branches.set(branchId, String(labelIndex++));
    labels.set(groupId, branches);
    if (group.parent !== undefined) labelGroup(group.parent);
    if (group.otherParents) for (const parent of group.otherParents) labelGroup(parent);
  };
  // A parent change creates otherParents even when the new scope is the
  // root, which has no group ID to insert into the set.
  for (const [groupId, group] of groups)
    if (group.branches.size >= 2 && (group.stages.size >= 2 || group.otherParents)) labelGroup(groupId);
  if (labels.size) {
    // The same authored membership path that places a component in a branch
    // also qualifies any nested course-wide prompt. Index only displayed labels;
    // do not enumerate combinations or turn an inner choice into a new plan.
    const parentPaths = new Map<string, Map<string, Set<string>>>();
    for (const stage of oneOrCourse.stages) for (const member of stage.administrations) {
      let parents: string[] | undefined;
      for (let selected = member.choice; selected; selected = selected.nested) {
        const label = labels.get(selected.groupId)?.get(selected.branchId);
        if (label === undefined) continue;
        let paths = parentPaths.get(selected.groupId);
        if (!paths) parentPaths.set(selected.groupId, paths = new Map());
        const path = parents?.join(words.allSeparator) ?? "";
        let available = paths.get(path);
        if (!available) paths.set(path, available = new Set());
        const entry = "(" + label + ")";
        available.add(entry);
        (parents ??= []).push(entry);
      }
    }
    for (const [id, paths] of parentPaths) {
      // Distinct parents can both be active, but their shared child still
      // has a single selection. Sibling branches of one parent are exclusive.
      const direct = paths.get("");
      if (direct && paths.size > 1 && words.sharedSelectionFor) {
        const shared: string[] = [];
        for (const [path, available] of paths) {
          if (!path) continue;
          // A subset would hide which root selections omit this plan.
          if (available.size !== direct.size || ![...available].every(option => direct.has(option))) break;
          shared.push(path);
        }
        if (shared.length === paths.size - 1) {
          stages.push(words.choicePrefix + [...direct].join(words.anySeparator) +
            " (" + words.sharedSelectionFor + " " + shared.join(words.anySeparator) + ").");
          continue;
        }
      }
      const joint = groups.get(id)?.otherParents ? [] as string[] : undefined;
      for (const [path, available] of paths) {
        const choices = [...available].join(words.anySeparator);
        const option = choices + (path ? " " + words.onlyIf + " " + path : "");
        if (joint) joint.push(option);
        else stages.push(words.choicePrefix + option + ".");
      }
      if (joint) stages.push(words.choicePrefix + joint.join(words.anySeparator) + ".");
    }
  }
  return { labels, labelIndex };
}

function rateUnit(measure: (CanonicalMeasure & { _unit?: FhirR6PrimitiveElement }) | undefined,
    locale?: string, fallback = measure?.code): string | undefined {
  const unit = measureUnitTranslation(measure, locale) ?? measure?.unit ?? firstTranslationContent(measure?._unit) ?? fallback;
  // Compound UCUM codes are not reading text: "ug" is easily misread as "mg".
  // A lone unit symbol is kept as the clinician wrote it.
  return unit && unit === measure?.code && unit.indexOf("/") >= 0
    ? unit.replace(/(^|\/)ug(?=\/|$)/u, "$1mcg").replace("[iU]", "units").replace(/\/d$/u, "/day").replace(/\/wk$/u, "/week") : unit;
}

/** A running rate into a vein is an infusion, not an injection. */
function infusionClause(a: CanonicalAdministration, clause: CanonicalSigClause): CanonicalSigClause {
  if (clause.method || clause.route?.code !== RouteCode["Intravenous route"] ||
      !a.amounts?.some(amount => amount.rate || amount.rateRange || amount.rateRatio)) return clause;
  return { ...clause, method: { text: "Infuse" } };
}

/** Add only the separate terms that this amount supplies. The primary
 * dose and its live wording are already owned by the clause. */
function appendRateAndExpressions(
  expressions: string[], amount: CanonicalAmount, amountIndex: number,
  component: CanonicalAdministration, environment: CourseFormatEnvironment
): boolean {
  const words = environment.words;
  const beforeRate = expressions.length;
  // A selected ordered amount's independent wording belongs in primary directions.
  const roleAlreadyCovered = amountIndex === 0 && (primaryAdministrationAmount(component) === amount ||
    component.amounts?.length === 1 && !amount.role?.coding?.length && !!amount.role?.text?.trim() &&
    !!(amount.quantity || amount.range));
  // Native R6 Quantity comparators are absent from R5 SimpleQuantity.
  // Keep their actual amount visible in source-less R6 suggestions,
  // without introducing invalid R5 dose/rate choices.
  if (amount.rate) {
    const rate = amount.rate;
    const unit = rateUnit(rate, environment.locale);
    if (rate.value !== undefined || rate.unit || rate.code || unit) expressions.push(
      amountLabel(amount, "rate", words, environment.locale, roleAlreadyCovered) +
        (rate.value === undefined
          ? words.unspecified
          : (getQuantityComparator(rate) ?? "") + rate.value) +
        (unit ? " " + unit : "")
    );
  }
  const numerator = amount.rateRatio?.numerator;
  const denominator = amount.rateRatio?.denominator;
  const numeratorUnit = rateUnit(numerator, environment.locale);
  const denominatorUnit = rateUnit(denominator, environment.locale);
  // The existing carrier quantity belongs to the first dose/rate entry.
  const carrierMaterial = amountIndex === 0
    ? component.syntax?.clinicalQuantity?.carrierMaterial?.text : undefined;
  const hasNumerator = numerator?.value !== undefined || Boolean(numeratorUnit);
  const hasDenominator = denominator?.value !== undefined || Boolean(denominatorUnit);
  if (hasNumerator || hasDenominator) {
    const unspecified = words.unspecified;
    const numeratorValue =
      numerator?.value === undefined
        ? unspecified
        : (getQuantityComparator(numerator) ?? "") + numerator.value;
    const denominatorValue =
      denominator?.value === undefined
        ? unspecified
        : (getQuantityComparator(denominator) ?? "") + denominator.value;
    expressions.push(
      amountLabel(amount, "rate", words, environment.locale, roleAlreadyCovered) +
        numeratorValue +
        (numeratorUnit ? " " + numeratorUnit : "") +
        (carrierMaterial ? " " + carrierMaterial : "") +
        (hasDenominator
          ? " / " + denominatorValue + (denominatorUnit ? " " + denominatorUnit : "")
          : "")
    );
  }
  const rateRange = amount.rateRange && rateRangePreview(amount.rateRange, environment.locale);
  if (rateRange) expressions.push(amountLabel(amount, "rateRange", words, environment.locale, roleAlreadyCovered) + rateRange);
  if (amount.expression)
    expressions.push(amountLabel(amount, "dose", words, environment.locale, roleAlreadyCovered, true) +
      unevaluatedExpressionText(amount.expression, "dose", words, environment.locale));
  if (amount.rateExpression)
    expressions.push(amountLabel(amount, "rate", words, environment.locale, roleAlreadyCovered, true) +
      unevaluatedExpressionText(amount.rateExpression, "rate", words, environment.locale));
  return roleAlreadyCovered && expressions.length > beforeRate;
}

/** An independently bounded member may cover only part of its stage. */
function memberBoundaryWording(
  component: CanonicalAdministration, oneOrCourse: CanonicalCourse,
  index: number, environment: CourseFormatEnvironment, cycleStart: string | undefined
): string | undefined {
  const origin = component.phaseOrigin, words = environment.words;
  const step = oneOrCourse.stages[index];
  let memberTiming = component.phasePredecessors?.length && !component.phaseStart && !origin
    ? words.afterPreviousPhase : undefined;
  let memberStartPoint: string | undefined, memberEndPoint: string | undefined;
  const boundaryLocale = environment.locale ?? environment.localization?.locale;
  if (component.phaseStart) {
    const boundary = component.phaseStart;
    const quantity = treatmentStepOffsetQuantity(boundary);
    let days = boundary.anchor === "treatment-day-start" ? exactCourseDays(quantity) : undefined;
    // A compact day heading cannot restate a unit with its own wording.
    if (days !== undefined && quantity && formatCourseTimeQuantity(quantity, words, boundaryLocale) !==
        formatCourseTimeQuantity({ value: quantity.value, unit: getQuantityDurationUnit(quantity) }, words, boundaryLocale))
      days = undefined;
    const point = treatmentBoundaryRangeText(boundary, words, cycleStart, boundaryLocale) ??
      courseBoundaryPoint(quantity, boundary.anchor, words, cycleStart, boundaryLocale) ?? boundaryEventText(boundary, words, cycleStart, environment.locale ?? environment.localization?.locale);
    const knownOrigin = boundary.anchor === "treatment-start" || boundary.anchor === "treatment-day-start" ||
      (isPreviousPhaseAnchor(boundary.anchor) && (index > 0 || Boolean(component.phasePredecessors?.length)));
    const originText = boundary.anchor === "treatment-start" ? cycleStart ?? words.treatmentStart
      : boundary.anchor === "previous-phase-next-day" ? words.nextDayAfterPreviousPhase
      : boundary.anchor === "previous-phase-end" ? words.previousPhaseEnd ?? words.afterPreviousPhase : words.treatmentDayStart;
    if (knownOrigin) memberStartPoint = point ??
      (!boundary.displacement && !boundary.displacementRange ? originText : undefined);
    memberTiming = knownOrigin && memberStartPoint
      ? component.phaseEnd || step.end || index + 1 < oneOrCourse.stages.length ? memberStartPoint
        : days !== undefined ? words.fromDay(days + 1)
        : words.calendarWindow(memberStartPoint)
      : words.reviewTiming(point ?? boundaryDescriptionText(boundary, environment.locale ?? environment.localization?.locale) ?? (knownOrigin ? originText : undefined));
  }
  if ((component.phaseStart?.anchor === "coded-event" || component.phaseStart?.anchor === "unresolved") &&
      (component.onsetReference || component.onsetDays !== undefined)) {
    const anchor = component.onsetReference ?? "treatment-start";
    if (step.start?.anchor !== anchor || exactCourseDays(step.start.displacement) !== component.onsetDays) {
      const displacement = component.onsetDays === undefined ? undefined : { value: component.onsetDays, unit: "d" };
      const onset = boundaryEventText({ anchor, displacement }, words, cycleStart, boundaryLocale) ??
        courseBoundaryPoint(displacement, anchor, words, cycleStart, boundaryLocale);
      if (onset) memberTiming = onset + "; " + memberTiming;
    }
  }
  if (!memberTiming && origin && origin.value !== undefined && origin.value !== 0) {
    const stageOrigin = treatmentStepOffsetQuantity(step.start);
    let stageCoversOrigin = false;
    if (step.start?.anchor === "treatment-start" && stageOrigin &&
        !getQuantityComparator(stageOrigin) && !getQuantityComparator(origin)) {
      const memberPosition = treatmentPosition(origin), stagePosition = treatmentPosition(stageOrigin);
      const order = memberPosition && stagePosition ? compareRegimenPositions(stagePosition, memberPosition) : undefined;
      const stageUnit = getQuantityDurationUnit(stageOrigin);
      stageCoversOrigin = order === 0 || order === 1 ||
        stageUnit !== undefined && stageUnit === getQuantityDurationUnit(origin) &&
        stageOrigin.value !== undefined && stageOrigin.value >= origin.value;
    }
    if (!stageCoversOrigin) {
      memberStartPoint = afterCourseStart(formatCourseTimeQuantity(origin, words, boundaryLocale), words, cycleStart);
      memberTiming = component.phaseEnd || step.end || index + 1 < oneOrCourse.stages.length
        ? memberStartPoint : words.calendarWindow(memberStartPoint);
    }
  }
  if (component.phaseEnd) {
    const boundary = component.phaseEnd;
    const point = treatmentBoundaryRangeText(boundary, words, cycleStart, boundaryLocale) ??
      courseBoundaryPoint(treatmentStepOffsetQuantity(boundary), boundary.anchor, words, cycleStart, boundaryLocale) ??
      boundaryEventText(boundary, words, cycleStart, boundaryLocale);
    memberEndPoint = point;
    const endTiming = point ? words.calendarWindow(undefined, point) : words.reviewTiming(boundaryDescriptionText(boundary, environment.locale ?? environment.localization?.locale), "end");
    memberTiming = memberStartPoint && point ? words.calendarWindow(memberStartPoint, point)
      : memberTiming ? memberTiming + "; " + endTiming : endTiming;
  }
  if (memberTiming) {
    const opening = calendarBoundaryNote(component.phaseStart, memberStartPoint, memberTiming, boundaryLocale);
    const closing = calendarBoundaryNote(component.phaseEnd, memberEndPoint, memberTiming, boundaryLocale);
    if (opening) memberTiming += " (" + opening + ")";
    if (closing && closing !== opening) memberTiming += " (" + closing + ")";
  }
  return memberTiming;
}

/** Describe the relative window within a period using the original
 * cadence, after the ordinary dose wording has relinquished that cadence. */
function appendOffsetWindow(
  expressions: string[], repeat: CanonicalRecurrence,
  environment: CourseFormatEnvironment
): void {
  const words = environment.words;
  const period = formatRecurrencePeriod(repeat, words);
  const frequency =
    repeat.frequency !== undefined
      ? repeat.frequencyMax !== undefined
        ? `${repeat.frequency}–${repeat.frequencyMax}`
        : String(repeat.frequency)
      : repeat.frequencyMax !== undefined
      ? words.upTo(String(repeat.frequencyMax))
      : undefined;
  if (frequency) expressions.push(words.administrations(frequency, period));
  else if (period && repeat.periodMax !== undefined) expressions.push(words.dosingPeriod(period));
  const periodContext = period ? words.periodContext(period) : "";
  if (repeat.startOffset) {
    const offset = formatCourseTimeQuantity(repeat.startOffset, words, environment.locale);
    expressions.push(words.startsWithinPeriod(offset, periodContext));
  }
  if (repeat.endOffset) {
    const offset = formatCourseTimeQuantity(repeat.endOffset, words, environment.locale);
    expressions.push(words.endsWithinPeriod(offset, periodContext));
  }
}

/** A structured offset defines the active part of the period. */
function offsetAdministrationView(
  display: CanonicalAdministration, clause: CanonicalSigClause
): CanonicalAdministration {
  const timingKey = display.schedule ? "schedule" : "provisionalSchedule";
  const timing = display[timingKey];
  if (!timing?.recurrence) return display;
  const {
    frequency: _frequency,
    frequencyMax: _frequencyMax,
    period: _period,
    periodMax: _periodMax,
    periodUnit: _periodUnit,
    ...rest
  } = timing.recurrence;
  // A structured count owns cadence. Its stale code must not restore
  // the full-period frequency that this offset-only preview omits.
  const structuredCount = _frequency !== undefined || _frequencyMax !== undefined;
  const { code: timingCode, ...withoutCode } = timing;
  const coding = preferredTimingCoding(timing);
  const literalCode = coding !== undefined && !isPreviewTimingCoding(coding);
  const codeAgrees = !(_period === undefined && _periodMax !== undefined) &&
    timingCodeMatchesRecurrence(timing.recurrence,
      coding?.code ?? timingCode?.text);
  const clauseTiming = clause.schedule ?? clause.provisionalSchedule;
  const independentText = clauseTiming?.timingTextIsLiteral ? clauseTiming.timingText
    : independentTimingText(timingCode?.text, timing.recurrence);
  // Select a compatible event from the complete timing before the
  // display view removes cadence. Explicit events/clocks still own it.
  const eventSchedule = timingEventPreviewSchedule(clauseTiming);
  if (eventSchedule !== clauseTiming && eventSchedule?.when)
    rest.anchors = eventSchedule.when;
  return { ...display, [timingKey]: {
    ...(!literalCode && (structuredCount || !codeAgrees)
      ? { ...withoutCode, ...(independentText ? { code: { text: independentText } } : {}) }
      : timing), recurrence: rest
  } };
}

// Only courses that reach stage composition need the group, window and pause
// rendering body. Keep every resolved value and the original ownership state.
function formatCourseStages(
  oneOrCourse: CanonicalCourse,
  style: "short" | "long",
  options: FormatBatchOptions | undefined,
  compiled: ReadonlyMap<CanonicalAdministration, CanonicalSigClause> | undefined,
  authored: AuthoredDirectionsState | undefined,
  courseAction: string | undefined,
  environment: CourseFormatEnvironment,
  customFormatter: boolean,
  words: CourseLanguage,
  cycleStart: string | undefined,
  headerDirections: string | undefined
): string {
  // Rendering needs each component's projection, not a persisted copy of
  // the whole course plus edit markers on every component.
  const sharedGroups: PreviewSharedGroups | undefined = !customFormatter ? new Map() : undefined;
  const repeatedShared = sharedGroups && oneOrCourse.stages.some(stageRepeatsSharedAllowance)
    ? new Map<number, PreviewSharedGroups>() : undefined;
  const groups = previewChoiceGroups(oneOrCourse, sharedGroups, repeatedShared);
  const stages: string[] = [];
  const choices = groups.size ? courseChoiceLabels(oneOrCourse, groups, words, stages) : undefined;
  const choiceCount = stages.length;
  const labels = choices?.labels;
  let labelIndex = choices?.labelIndex ?? 1;
  const allowanceLabels = (allowanceGroups: PreviewSharedGroups | undefined) => {
    let sharedLabels: Map<string | number, string> | undefined;
    const sharedPreambles: string[] = [];
    for (const [groupId, group] of allowanceGroups ?? []) {
      // A mixed choice cannot enclose members outside its own choice scope.
      // This also applies inside an outer branch: a nested arm and its sibling
      // administration may share one allowance without sharing every choice.
      let needsLabel = group.acrossStages;
      if (!needsLabel) for (const [choice, members] of group.choiceGroups ?? []) {
        if (members < group.members! && groups.get(choice)?.mixedSharedGroups) {
          needsLabel = true;
          break;
        }
      }
      if (!needsLabel && (group.choiceGroups?.size ?? 0) > 1) {
        // Two independent choices can spend the same allowance in one branch.
        // Mutually exclusive branches and ancestor-only memberships stay local.
        const paths = group.choices!;
        for (let leftIndex = 0; leftIndex < paths.length && !needsLabel; leftIndex++) {
          const left = paths[leftIndex];
          for (let rightIndex = leftIndex + 1; rightIndex < paths.length && !needsLabel; rightIndex++) {
            const right = paths[rightIndex];
            let compatible = true, leftIndependent = false, rightIndependent = false;
            for (let selected: CanonicalAdministration["choice"] = left; selected; selected = selected.nested) {
              let matched = false;
              for (let other: CanonicalAdministration["choice"] = right; other; other = other.nested) if (other.groupId === selected.groupId) {
                matched = true;
                if (other.branchId !== selected.branchId) compatible = false;
              }
              if (!matched) leftIndependent = true;
            }
            for (let selected: CanonicalAdministration["choice"] = right; selected; selected = selected.nested) {
              let matched = false;
              for (let other: CanonicalAdministration["choice"] = left; other; other = other.nested)
                if (other.groupId === selected.groupId) matched = true;
              if (!matched) rightIndependent = true;
            }
            needsLabel = compatible && leftIndependent && rightIndependent;
          }
        }
      }
      if (!needsLabel) continue;
      const label = String(labelIndex++);
      (sharedLabels ??= new Map()).set(groupId, label);
      sharedPreambles.push(formatSharedAdministration("(" + label + ")", group.shared, environment.localization) + ".");
    }
    // Each standalone/default callback view stays complete. The ordinary course
    // display shares only the same selected warning occurrence across its members.
    return { sharedLabels, sharedPreambles };
  };
  const allowance = sharedGroups?.size ? allowanceLabels(sharedGroups) : undefined;

  const sharedInstructions = style === "long" && !customFormatter && oneOrCourse.instruction &&
    (oneOrCourse.stages.length > 1 || oneOrCourse.stages.some(stage => stage.administrations.length > 1)) &&
    !groups.size
    ? [] as Array<NonNullable<ReturnType<typeof sharedInstructionDisplayView>>> : undefined;
  const previewed = previewCourseWindows(oneOrCourse, groups);
  const { windows, activeWindows, gapAnchor, mixedGapOrigins } = previewed;
  const hasTimedStages = previewed.hasTimedStages &&
    (customFormatter || options?.separator !== undefined || !stageBoundsRestateSequence(oneOrCourse));
  // Keep a finite appointment sequence in one sentence. An open "from ...
  // onward" heading loses both the preceding count and the day boundary
  // when a generated label is read as a new instruction.
  const nextDaySequence = hasTimedStages && options?.realizationMode === "normalized" &&
    style === "long" && words.nextDaySequence && oneOrCourse.stages.every((stage, index) =>
      !stage.end && !stage.count && !stage.countUnresolved && stage.administrations.length > 0 &&
      (index === 0 ? !stage.start : stage.start?.anchor === "previous-phase-next-day" &&
        !stage.start.displacement && !stage.start.displacementRange && !stage.start.description && !stage.start.contextCode &&
        stage.administrations.every(member => {
          const repeat = member.schedule?.recurrence;
          return !hasMemberPhaseBoundary(member) && !member.delayMinutes &&
            repeat?.clocks?.length && repeat.count === repeat.clocks.length &&
            !repeat.courseLengthRange && exactCourseDays(repeat.courseLength) === 1;
        }))) ? words.nextDaySequence : undefined;
  // In an ordinary sequence the transition already states phase order.
  // Standalone policies and explicit windows retain their complete headings.
  const contextualSequence = Boolean(words.sequentialPhase && !customFormatter &&
    options?.separator === undefined && oneOrCourse.stages.length > 1 &&
    (!hasTimedStages || nextDaySequence) && !groups.size && !oneOrCourse.cycleInterval &&
    oneOrCourse.cycleCount === undefined && !oneOrCourse.cycleCountUnresolved);
  for (let index = 0; index < oneOrCourse.stages.length; index++) {
    const step = oneOrCourse.stages[index];
    let generatedPrimary = step.administrations.length === 1 && step.count === undefined && !step.countUnresolved;
    const localGroups = repeatedShared?.get(index);
    const localAllowance = localGroups?.size ? allowanceLabels(localGroups) : undefined;
    const stageSharedLabels = localGroups ? localAllowance?.sharedLabels : allowance?.sharedLabels;
    const { start: startDays, end: endDays, startAnchor, endAnchor, choiceDependentStart, datedStart, datedEnd } = windows[index];
    const displayEnd = datedEnd ? undefined : step.end;
    let rendered = formatCourseChoices(
      step.administrations,
      (component, sharedCountAlreadyDisplayed) => {
        const shared = (component.schedule ?? component.provisionalSchedule)?.recurrence?.sharedCount;
        const groupId = shared ? previewAllowanceKey(shared) : component.sourceMember;
        const sharedGroup = groupId === undefined ? undefined : (localGroups ?? sharedGroups)?.get(groupId);
        const sourceAllowance = typeof groupId === "number" && sharedGroup !== undefined &&
          previewSourceAllowanceMatches(sharedGroup, component);
        const sharedLabel = groupId === undefined || typeof groupId === "number" && !sourceAllowance
          ? undefined : stageSharedLabels?.get(groupId);
        const baseClause = compiled?.get(component) ?? clauseForAdministration(component, options);
        const clause = customFormatter ? patientClause(component, baseClause, environment.locale) : baseClause;
        if (contextualSequence && generatedPrimary)
          generatedPrimary = Boolean(clause.dose && !clause.instructionGraph && !clause.patientInstruction &&
            (!clause.method || resolveMedicationInstructionActionForMethod(clause.method, options)));
        const nativeDefault = (style: "short" | "long"): string => {
          const timingKey = component.schedule ? "schedule" : "provisionalSchedule";
          const repeat = component[timingKey]?.recurrence;
          const hasOffsets = repeat?.startOffset !== undefined || repeat?.endOffset !== undefined;
          let display = component;
          const origin = component.phaseOrigin, length = repeat?.courseLength;
          if (!contextualSequence && origin && length && !component.phaseStart && !component.delayMinutes &&
              !repeat?.calendarWindow && !repeat?.courseLengthRange &&
              displayEnd?.anchor === "treatment-start" &&
              (!step.start || step.start.anchor === "treatment-start") &&
              !getQuantityComparator(origin) && !getQuantityComparator(length)) {
            const end = treatmentStepOffsetQuantity(displayEnd);
            const from = treatmentPosition(origin), duration = treatmentPosition(length);
            const until = end && !getQuantityComparator(end) ? treatmentPosition(end) : undefined;
            // Reuse the same conservative position arithmetic as parallel stages.
            // Month additions remain unresolved because their clamping depends on the date.
            const ownEnd = from?.value === 0 ? duration :
              from?.unit === "d" && duration?.unit === "d"
                ? { unit: "d" as const, value: from.value + duration.value } : undefined;
            const order = until && ownEnd ? compareRegimenPositions(until, ownEnd) : undefined;
            const start = step.start && treatmentStepOffsetQuantity(step.start);
            const stageOrigin = start && !getQuantityComparator(start) ? treatmentPosition(start) : undefined;
            const startsHere = from && (stageOrigin ? compareRegimenPositions(from, stageOrigin) === 0 :
              !step.start && from.value === 0);
            // A first-stage authored week must not disappear behind a derived day heading.
            const distinctAuthoredUnit = startsHere && order === 0 &&
              (length.code ?? length.unit) !== (end?.code ?? end?.unit);
            if ((order === 0 || order === -1 && !startsHere) && !distinctAuthoredUnit) {
              // The matching end, or a later copied phase, is bounded by its heading.
              // A length beginning here remains visible across an earlier global cut.
              const { courseLength: _length, ...cadence } = repeat!;
              display = { ...display, [timingKey]: { ...display[timingKey], recurrence: cadence } };
            }
          }
          // Once R6 offsets restrict the active window, a plain R5 formatter
          // cannot safely describe the entire period as the dose cadence.
          // The read-only display copy drops that misleading interpretation.
          if (hasOffsets) display = offsetAdministrationView(display, clause);
          // The clause owns one untyped dose, including its qualifier and target.
          // Multiple or role-bearing amounts and rate qualifiers remain labelled
          // native entries rather than an unqualified positional dose.
          if (
            display.amounts &&
            component.amounts?.some(
              (amount, index) =>
                amount.rate?.comparator ||
                amount.rateRatio?.numerator?.comparator === "~"
            )
          ) {
            display = {
              ...display,
              amounts: display.amounts.map((amount, i) => {
                const source = component.amounts?.[i];
                const clean = { ...amount };
                if (source?.rate?.comparator) delete clean.rate;
                if (source?.rateRatio?.numerator?.comparator === "~") delete clean.rateRatio;
                return clean;
              }),
            };
          }
          // Rich rates and expressions belong to the current member. Append
          // its separate original directions after those current facts.
          let deferredDirections: { text?: string; current?: string; authoredPrimary?: boolean } | undefined = component.text ? {} : undefined;
          const expressions: string[] = [];
          if (hasOffsets && repeat) appendOffsetWindow(expressions, repeat, environment);
          let primaryRateLabelled = false;
          let sharedAmountLabel: string | undefined;
          for (let amountIndex = 0; amountIndex < (component.amounts?.length ?? 0); amountIndex++) {
            const amount = component.amounts![amountIndex];
            if (!amount.rate && !amount.rateRatio && !amount.rateRange && !amount.expression && !amount.rateExpression)
              continue;
            if (appendRateAndExpressions(expressions, amount, amountIndex, component, environment)) {
              primaryRateLabelled = true;
              if (amount.role && (amount.quantity || amount.range)) {
                const selected = suppliedAmountRoleWording(amount.role, environment.locale, words) ??
                  defaultAmountRoleWording(amount.role) ?? amount.role.text?.trim();
                const ordered = amount.role.coding?.find(coding => standardAmountRoleCode(coding) === "ordered");
                sharedAmountLabel = ordered ? renderedAmountRoleQualifier(amount.role, ordered, selected, words) : selected;
              }
            }
          }
          if (component.carrierVolume) {
            const carrier = component.carrierVolume, unit = rateUnit(carrier, environment.locale);
            expressions.push(words.carrierVolumeLabel +
              (carrier.value === undefined ? words.unspecified : (getQuantityComparator(carrier) ?? "") + carrier.value) +
              (unit ? " " + unit : "") + (component.carrierMaterial ? " " + component.carrierMaterial : ""));
          }
          if (component.predicate && expressions.length && administrationHasAmountFacts(component)) {
            (deferredDirections ??= {}).current = joinGeneratedClauses(expressions);
            expressions.length = 0;
          }
          const instructionView = sharedInstructions && administrationHasAmountFacts(component)
            ? sharedInstructionDisplayView(clause, oneOrCourse.instruction!) : undefined;
          const covered = style === "long" && !customFormatter && !groups.size && step.administrations.length > 1 &&
            options?.realizationMode !== "roundtrip" && warningAlreadyShown(clause, step.administrations, component,
              oneOrCourse.instruction ?? step.administrations[0].syntax?.instructionGraph?.sourceText ?? "");
          const instructionDisplay = instructionView || covered ? {
            alreadyRendered: !!covered || sharedInstructions!.some(previous => equalStructuredValues(previous, instructionView)),
            rendered: false
          } : undefined;
          if (sourceAllowance && sharedLabel !== undefined && !customFormatter && display.schedule?.recurrence) {
            // The label states this original finite allowance once across cuts.
            // Keep every phase component and all original callback/source facts.
            const { count: _count, countMax: _countMax, ...recurrence } = display.schedule.recurrence;
            display = { ...display, schedule: { ...display.schedule, recurrence } };
          }
          const independentAdvice: { patient?: string; additional?: string; safety?: string } | undefined = sharedAmountLabel ? {} : undefined;
          const recognized = formatCanonicalBaseNative(
            display,
            style,
            memberDelayOptions(step.administrations, component,
              hasOffsets ? { ...options, includeTimesPerDaySummary: false } : options),
            display === component ? clause : undefined,
            environment,
            component,
            authored,
            deferredDirections,
            (sharedLabel !== undefined || sharedCountAlreadyDisplayed) && !customFormatter,
            instructionDisplay,
            primaryRateLabelled,
            independentAdvice
          );
          if (deferredDirections?.authoredPrimary) generatedPrimary = false;
          if (instructionView && instructionDisplay?.rendered) sharedInstructions!.push(instructionView);
          let body = joinGeneratedClauses([recognized, ...expressions].filter(Boolean));
          if (sharedAmountLabel) {
            generatedPrimary = false;
            body = sharedAmountLabel + " (" + body + ")";
          }
          if (deferredDirections?.text)
            body = words.withAuthoredDirections(body.replace(/\.\s*$/u, ""), deferredDirections.text);
          if (independentAdvice?.safety) body = joinGeneratedClauses([body, independentAdvice.safety]);
          if (independentAdvice?.additional) body = joinGeneratedClauses([body, independentAdvice.additional]);
          if (independentAdvice?.patient) body = joinGeneratedClauses([body, independentAdvice.patient]);
          const memberTiming = hasMemberPhaseBoundary(component, Boolean(origin))
            ? memberBoundaryWording(component, oneOrCourse, index, environment, cycleStart) : undefined;
          return memberTiming ? memberTiming + ": " + body : body;
        };
        const rendered = formatCanonicalClause(clause, style, environment.localization, options, nativeDefault);
        return sharedLabel === undefined ? rendered : "(" + sharedLabel + ") " + rendered;
      },
      groups.size ? member => member.choice : undefined,
      words,
      contextualSequence && nextDaySequence ? nextDaySequence.memberSeparator ?? words.allSeparator : options?.separator,
      labels,
      sharedGroups && !(localGroups ?? sharedGroups).size ? undefined : member => {
        const shared = (member.schedule ?? member.provisionalSchedule)?.recurrence?.sharedCount;
        return shared && stageSharedLabels?.has(previewAllowanceKey(shared)) ? undefined : shared;
      },
      customFormatter,
      environment.localization
    );
    if (localAllowance?.sharedPreambles.length)
      rendered = localAllowance.sharedPreambles.join(" ") + " " + rendered;
    const scoped = formatStageScope(rendered, oneOrCourse, index, windows[index], style, environment,
      cycleStart, customFormatter, contextualSequence);
    if (scoped) stages.push(contextualSequence && !nextDaySequence && stages.length
      ? words.sequentialPhase!(scoped, style, generatedPrimary) : scoped);
  }
  const pauseText = (pause: { start: number; end: number }, anchor: CanonicalBoundary["anchor"] | undefined): string =>
    anchor === "treatment-day-start"
      ? words.noDoseDays(pause.start + 1, pause.end)
      : words.noDoseWindow(
          pause.start === 0 ? cycleStart ?? words.treatmentStart
            : afterCourseStart(formatCourseTimeQuantity({ value: pause.start, code: "d" }, words), words, cycleStart),
          afterCourseStart(formatCourseTimeQuantity({ value: pause.end, code: "d" }, words), words, cycleStart));
  const pauses = hasTimedStages && !mixedGapOrigins
    ? medicationFreeCourseWindows(activeWindows, oneOrCourse.cycleInterval) : [];
  for (const pause of pauses) stages.push(pauseText(pause, gapAnchor));
  if (labels) for (const [groupId, branches] of labels) {
    // Local ancestor labels qualify prompts only. They have no separate
    // course-wide medication-free window.
    if (groups.get(groupId)!.stages.size < 2 || branches.size < 2) continue;
    for (const [branchId, label] of branches) {
      const selected = previewCourseWindows(oneOrCourse, groups, { groupId, branchId });
      if (!selected.hasTimedStages || selected.mixedGapOrigins) continue;
      for (const pause of medicationFreeCourseWindows(selected.activeWindows, oneOrCourse.cycleInterval)) {
        if (selected.gapAnchor === gapAnchor && pauses.some(global => global.start === pause.start && global.end === pause.end)) continue;
        stages.push("(" + label + "): " + pauseText(pause, selected.gapAnchor));
      }
    }
  }
  const repetition = formatCourseRepetition(oneOrCourse, words, environment.locale);
  if (repetition) stages.push(repetition);
  const heading = choiceCount && options?.separator === undefined
    ? stages.splice(0, choiceCount).join(" ") : "";
  const directions = contextualSequence && nextDaySequence ? joinGeneratedClauses(stages, nextDaySequence.transition)
    : stages.join(contextualSequence ? "" : options?.separator ??
    (hasTimedStages || oneOrCourse.cycleInterval || oneOrCourse.cycleCount !== undefined || oneOrCourse.cycleCountUnresolved
      ? " " : words.stageSeparator));
  const body = heading ? heading + (directions ? " " + directions : "") : directions;
  const rendered = allowance?.sharedPreambles.length
    ? allowance.sharedPreambles.join(" ") + " " + body : body;
  const current = oneOrCourse.safety
    ? appendDoseLimits(rendered, oneOrCourse.safety.limits, style, environment, "course", courseAction, customFormatter)
    : rendered;
  if (headerDirections && authored && authored.text === (oneOrCourse.instruction ?? "")) authored.rendered = true;
  return headerDirections ? words.withAuthoredDirections(current, headerDirections) : current;
}
