import {graphSource} from "../graph-source";
/** Native clinical course realization. This module reads canonical facts
 * and the existing grammar renderer, never FHIR rows or persistence markers.
 * Display stays separate from executable interpretation: unknown expressions
 * and boundaries remain visible without inventing values or event dates. */
import { AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit } from "../types";
import type { FormatBatchOptions, FormatOptions, FhirCoding, FhirR6PrimitiveElement, MedicationCondition, FhirDayOfWeek, CanonicalSigClause, CanonicalDoseExpr, CanonicalScheduleExpr } from "../types";
import type {
  CanonicalCourse,
  CanonicalBoundary,
  CanonicalAdministration,
  CanonicalAmount,
  CanonicalMeasure,
  CanonicalRange,
  CanonicalExpression,
  CanonicalDoseLimit,
  CanonicalSafety,
  RegimenPosition,
} from "./course";
import { independentTrackCourses, measureOperator as getQuantityComparator, compareRegimenPositions, standardAmountRoleCode, primaryAdministrationAmount, administrationHasAmountFacts, courseNeedsAuthoredHeader, administrationHasDatedStart, administrationHasDatedSelectedStart, absoluteEventCycleDisplacement, acceptsIndependentOnset, isPreviousPhaseAnchor, stageRepeatsSharedAllowance } from "./course";
export { courseNeedsAuthoredHeader } from "./course";
import { clauseForAdministration, doseRangeNeedsEndpointPreview, calendarEventsForAdministration } from "./compile";
import { preferredPreviewTimingCoding as preferredTimingCoding, isPreviewTimingCoding, timingPreviewDescriptor, TIMING_CODE_HOURLY_PERIODS } from "../timing-summary";
import { matchesCadenceArgument } from "../locale-realization";
import { canonicalClauseHasAdministrationSemantics } from "../ir";
import { positionedAdministrationDisplay } from "../instruction-graph-ownership";
import { equalStructuredValues } from "../stable-structure";
import { authoredWarningOccurrence } from "../instruction-occurrence";
import { canonicalWithholdingOccurrence, canRoundtripAuthoredActionSequence } from "../instruction-graph";
import { resolveMedicationInstructionActionForMethod } from "../instruction-action-terminology";
import { instructionConceptDefinitionForWording, localizedInstructionConceptText, isMeasuredFollowUpAdministration } from "../instruction-concept-terminology";
import { getDoseQuantityUnit, wordingIncludesLabel } from "../maps";
import { firstTranslationContent, getPrimitiveTranslation } from "../fhir-translations";
import { baseLanguageTag, localizedValue } from "../localization";
import { temporalRelationWidth } from "../relation-terminology";
import { eventPrepositions, eventCourseStartLeads, openEndedCourseEndLeads, temporalRelationLeadWords } from "../hpsg/lexical-classes.json";
import { getQuantityDurationUnit } from "../unit-lexicon";
import { type NativePrimaryDirections, measureUnitTranslation, doseUnitUsesTargetScope, formatCanonicalClause, formatNativeCanonicalClause, formatSharedAdministration, composeNativePrimaryDirections, appendClinicalCalendarText, timingCodeMatchesRecurrence, timingEventPreviewSchedule, independentTimingText } from "../format";
import { resolveBodySitePhrase } from "../body-site-grammar";
import {
  resolveSigLocalization,
  resolveNativeClauseRendering,
  resolveSigDoseFormatter,
  stockTimingLabel,
  conflictsWithDurationUnit,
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
    locale: options?.i18n?.locale ?? options?.locale ?? localization?.locale ?? "en" };
}

function usesTargetScope(quantity: CanonicalMeasure | undefined, allocation: CanonicalAdministration["doseAllocation"]): boolean {
  return doseUnitUsesTargetScope(getDoseQuantityUnit(quantity), allocation);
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
  const detail = expression.expression ?? expression.reference ??
    (expression.description !== undefined
      ? getPrimitiveTranslation((expression as CanonicalExpression & { _description?: FhirR6PrimitiveElement })._description, locale) ??
        expression.description
      : expression.name);
  return (words ?? resolveCourseLanguage()).expression(kind, detail);
}
/** Select only the actual Quantity's unit translation, retaining its coded unit identity. */
function selectedCourseTimeUnit(quantity: CanonicalMeasure | undefined, locale?: string): string | undefined {
  if (!quantity || !locale) return undefined;
  const unit = getQuantityDurationUnit(quantity);
  const selected = measureUnitTranslation(quantity, locale);
  return selected && (!unit || !conflictsWithDurationUnit(selected, unit)) ? selected : undefined;
}
/** Preserve temporal units exactly. Locale rules own wording; calendar
 * months/years are never approximated as day counts by realization. */
function formatCourseTimeQuantity(
  quantity: CanonicalMeasure, words: CourseLanguage, locale?: string,
  comparator: string | null = getQuantityComparator(quantity) ?? null
): string {
  const unit = getQuantityDurationUnit(quantity);
  const selected = selectedCourseTimeUnit(quantity, locale);
  const stock = unit ? words.timeUnit(unit, quantity.value) : undefined;
  const label = selected ?? stock ?? quantity.unit ?? quantity.code ?? "";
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
function cyclePauseDays(course: CanonicalCourse): number | undefined {
  if (!course.cycleInterval || course.cycleCountUnresolved) return undefined;
  // A single ordinary active interval followed by the next cycle has a
  // medication-free tail. Keep uncertain/dated/member-relative starts in
  // their existing window renderer instead of inventing a nominal pause.
  const stage = course.stages.length === 1 ? course.stages[0] : undefined;
  const member = stage?.administrations.length === 1 ? stage.administrations[0] : undefined;
  const recurrence = member?.schedule?.recurrence;
  const active = recurrence?.courseLength;
  const cycleDays = exactCourseDays(course.cycleInterval);
  const activeDays = active ? exactCourseDays(active) : undefined;
  const occurrenceUnit = recurrence?.occurrenceDurationUnit;
  const occurrenceScale = occurrenceUnit === "s" ? 1 / 86400 : occurrenceUnit === "min" ? 1 / 1440 :
    occurrenceUnit === "h" ? 1 / 24 : occurrenceUnit === "d" ? 1 : occurrenceUnit === "wk" ? 7 : undefined;
  const occurrenceDays = recurrence?.occurrenceDuration === undefined ? occurrenceUnit ? undefined : 0 :
    occurrenceScale === undefined ? undefined : recurrence.occurrenceDuration * occurrenceScale;
  // Daily starts use the execution caller's clock, not the cycle origin.
  // An occurrence with elapsed duration cannot prove a medication-free tail
  // from start-count bounds alone.
  return cycleDays !== undefined && activeDays !== undefined &&
    occurrenceDays === 0 &&
    !recurrence?.occurrenceDurationComparator &&
    recurrence?.occurrenceDurationMax === undefined && !recurrence?.occurrenceDurationRange &&
    activeDays > 0 && cycleDays > activeDays &&
    (course.cycleCount === undefined || course.cycleCount > 1) &&
    stage && !stage.start && !stage.end && stage.count === undefined && !stage.countUnresolved &&
    member && !member.choice && !member.phaseStart && !member.phaseEnd &&
    !member.phaseOrigin?.value && !member.phasePredecessors?.length && !member.delayMinutes &&
    !administrationHasDatedStart(member) && !administrationHasDatedSelectedStart(member) &&
    !recurrence?.calendarWindow && !recurrence?.courseLengthRange &&
    !recurrence?.startOffset && !recurrence?.endOffset
    ? cycleDays - activeDays : undefined;
}

/** Clinical validity is determined here. The language realizes either a
 * known repetition or an uninterpreted source-qualified interval. */
function formatCourseRepetition(course: CanonicalCourse, words: CourseLanguage, pauseDays: number | undefined, locale?: string): string {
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
  const pause = pauseDays === undefined ? undefined : formatCourseTimeQuantity({ value: pauseDays, unit: "d" }, words);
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
export function boundaryContextCoding(boundary: CanonicalBoundary | undefined): FhirCoding | undefined {
  let fallback: FhirCoding | undefined;
  for (const coding of boundary?.contextCode?.coding ?? []) {
    if (coding.display?.trim()) return coding;
    if (!fallback && coding.code?.trim()) fallback = coding;
  }
  return fallback;
}

/** Select whole-boundary wording independently of its executable position. */
function boundaryDescriptionText(boundary: CanonicalBoundary | undefined, locale?: string): string | undefined {
  return getPrimitiveTranslation(boundary?.provenance?._text as FhirR6PrimitiveElement | undefined, locale) ??
    boundary?.description;
}

/** Keep independent wording after the complete calendar window. External
 * events already combine their label and displacement in boundaryEventText. */
function calendarBoundaryNote(
  boundary: CanonicalBoundary | undefined, point: string | undefined, timing: string, locale?: string
): string | undefined {
  if (!boundary || boundary.anchor !== "treatment-start" && boundary.anchor !== "treatment-day-start" &&
      !isPreviousPhaseAnchor(boundary.anchor)) return undefined;
  // With only a translation companion, keep the supplied qualification
  // visible even when the requested language has no corresponding text.
  const supplied = boundaryDescriptionText(boundary, locale) ??
    firstTranslationContent(boundary.provenance?._text as FhirR6PrimitiveElement | undefined);
  const note = supplied?.trim().replace(/[.。]$/u, "");
  const context = (localizedValue(boundary.contextCode?.i18n, locale) ?? boundary.contextCode?.text)?.trim();
  const event = context && !timing.toLowerCase().includes(context.toLowerCase()) ? context : undefined;
  if (!point || !note || note === context) return event;
  const label = note.toLowerCase(), position = point.toLowerCase();
  // The window supplies its own prepositions. Only a complete point with
  // that exact surrounding wording can account for the boundary label.
  if (label === position || label.endsWith(position) && timing.toLowerCase().includes(label)) return event;
  return event ? event + " (" + note + ")" : note;
}

/** A translated whole boundary has its own wording. A scalar can instead
 * restate the selected event or an earlier value of its typed offset. */
function codedEventDescription(
  boundary: CanonicalBoundary, coding: FhirCoding | undefined, locale: string
): { qualifier?: string; occurrence?: string } | undefined {
  const translated = getPrimitiveTranslation(boundary.provenance?._text as FhirR6PrimitiveElement | undefined, locale);
  if (translated) return { qualifier: translated };
  const description = boundary.description?.trim();
  if (!description) return undefined;
  const text = description.toLowerCase();
  // A label generated in either locale is still the very same coded event.
  // Only its complete registered surface with the original boundary lead
  // restates that event; an independently qualified occurrence stays visible.
  const labels = boundary.contextCode?.i18n;
  for (const locale in labels) {
    const local = labels[locale].trim().toLowerCase();
    if (!local || !text.endsWith(local) || !instructionConceptDefinitionForWording(labels[locale], coding)) continue;
    const lead = text.slice(0, -local.length).trim();
    if (!lead || eventCourseStartLeads.indexOf(lead) >= 0) return undefined;
  }
  const event = (boundary.contextCode?.text?.trim() || coding?.display?.trim())?.toLowerCase();
  if (!event || !text.endsWith(event)) return { qualifier: description };
  const lead = text.slice(0, -event.length).trim();
  if (!lead) return undefined;
  const parts = lead.split(/\s+/u);
  if (eventCourseStartLeads.indexOf(parts[0]) >= 0 &&
      (parts.length === 1 || parts.length === 2 && eventPrepositions.indexOf(parts[1]) >= 0)) return undefined;
  if (boundary.displacement?.value !== undefined || boundary.displacementRange) {
    // The source text survives projection. Render a measured position from
    // current fields even when the incoming scalar still has the old value.
    if (parts.length >= 3 && Number.isFinite(Number(parts[0])) && getQuantityDurationUnit({ unit: parts[1] }) &&
        temporalRelationLeadWords.indexOf(parts[2]) >= 0) {
      const start = 2 + temporalRelationWidth(parts, 2);
      return parts.length === start ? undefined : { occurrence: description.split(/\s+/u).slice(start).join(" ") };
    }
  }
  return { qualifier: description };
}

/** Select the event label once under the same precedence for preview and translation coverage. */
export function boundaryEventWording(
  boundary: CanonicalBoundary, selectedCoding: FhirCoding | undefined, locale: string
) {
  let context = localizedInstructionConceptText({
    text: boundary.contextCode?.text, coding: selectedCoding, i18n: boundary.contextCode?.i18n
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
    // Preserve an independent translation of the selected event.
    if (!context || context.toLowerCase() === event?.toLowerCase()) context = named.occurrence;
    else return { context, whole: named.occurrence };
  }
  const whole = boundary.anchor === "coded-event"
    ? named?.qualifier
    : external ? boundaryDescriptionText(boundary, locale) : undefined;
  if (!context && !whole) for (const coding of boundary.contextCode?.coding ?? []) {
    const code = coding.code?.trim();
    if (code) { context = code; break; }
  }
  // A note can independently qualify the appointment. A whole occurrence
  // already naming it (or translating that wording) needs no second label.
  const reference = !context ? boundary.contextReference : undefined;
  const referenceLabel = getPrimitiveTranslation((reference as { _display?: FhirR6PrimitiveElement } | undefined)?._display, locale);
  const display = reference?.display?.trim();
  const label = referenceLabel ?? display;
  const separateReference = whole && label && !wordingIncludesLabel(whole, label) &&
    !(display && boundary.description && (!referenceLabel || whole !== boundary.description) &&
      wordingIncludesLabel(boundary.description, display)) ? label : undefined;
  return { context, whole, referenceLabel, separateReference };
}

/** A qualified occurrence or a text-only end is not just a concept label.
 * Reuse only the exact span the original deduction selected for this primary.
 * Missing evidence, old wire inputs and independently edited text stay review. */
function ownsTextualEvent(a: CanonicalAdministration, boundary: CanonicalBoundary, start: boolean, source: string | undefined): boolean {
  const span = boundary.selectedEventSpan, member = a.text;
  if (!source || !member || !span || !boundary.description || source.slice(span.start, span.end) !== boundary.description)
    return false;
  const concept = boundaryContextCoding(boundary);
  if (span.coding?.code !== concept?.code || span.coding?.system !== concept?.system) return false;
  if (a.provenance?.format === "r5" || a.provenance?.format === "r6") {
    if (a.provenance.sourceTextAgreed !== true) return false;
  } else {
    const adjunct = a.syntax?.clinicalAdjuncts;
    const selected = start ? adjunct?.courseStart : adjunct?.courseEnd;
    if (!selected || selected.description !== boundary.description ||
        selected.selectedEventSpan?.start !== span.start || selected.selectedEventSpan.end !== span.end) return false;
  }
  const at = source.indexOf(member);
  return at >= 0 && source.indexOf(member, at + 1) < 0 && at <= span.start && span.end <= at + member.length;
}

/** Write a simple named onset or a complete authored Until next to its own
 * medication in parser-oriented text. Never recast an offset, qualified
 * edited description, reference or source-only policy as a known event. */
function localEventCourseWording(boundary: CanonicalBoundary | undefined, start: boolean, words: CourseLanguage, locale: string,
  member: CanonicalAdministration, source: string | undefined) {
  if (!boundary || boundary.displacement || boundary.displacementRange ||
      boundary.contextReference || boundary.contextDefinition || boundary.contextPath) return;
  const coding = boundaryContextCoding(boundary);
  if (boundary.anchor === "coded-event" && coding?.code) {
    const event = boundaryEventWording(boundary, coding, locale);
    // An edited external display or translation may itself sound like a
    // literal date. Only a registered label for this exact coding, or the
    // actual chosen occurrence in its unchanged primary, can name the event.
    if (!event.context || !instructionConceptDefinitionForWording(event.context, coding) &&
        !(event.context === boundary.contextCode?.text && boundary.description?.endsWith(event.context) &&
          ownsTextualEvent(member, boundary, start, source))) return;
    if (!event.whole && start) return words.eventCourseBoundary?.(event.context, true);
    if (!start && !getPrimitiveTranslation(boundary.provenance?._text as FhirR6PrimitiveElement | undefined, locale)) {
      const complete = boundary.description?.trim().toLowerCase();
      // Restate an end only when the original whole label exactly names the
      // same selected event. A different occurrence/clock stays independent.
      const restatesEnd = (label: string | undefined) => {
        const name = label?.trim().toLowerCase();
        if (!name || !complete?.endsWith(name)) return false;
        return openEndedCourseEndLeads.indexOf(complete.slice(0, -name.length).trim()) >= 0;
      };
      if (restatesEnd(boundary.contextCode?.text)) return words.eventCourseBoundary?.(event.context, false);
      const labels = boundary.contextCode?.i18n;
      for (const key in labels) if (restatesEnd(labels[key]) && instructionConceptDefinitionForWording(labels[key], coding))
        return words.eventCourseBoundary?.(event.context, false);
    }
    // A specifically selected occurrence can carry an article or other
    // qualification not equivalent to its concept alone. Never replace it
    // with a bare label or preserve it after the source/coding was edited.
    if (ownsTextualEvent(member,boundary,start,source)) return boundary.description;
  }
  if (boundary.anchor === "unresolved" && !boundary.contextCode) {
    // A translation of free text is not a new temporal operand.
    if (boundaryDescriptionText(boundary, locale) === boundary.description &&
        ownsTextualEvent(member, boundary, start, source)) return boundary.description;
  }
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
  const selectedCoding = boundaryContextCoding(boundary);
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
    return selected && context && context !== whole ? context + " (" + whole + ")" : whole;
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

/** Source-less native dose/rate ranges retain both independently authored
 * endpoints and their unit/operators, never a guessed shared unit or value. */
export function rateRangePreview(range: CanonicalRange, locale?: string): string | undefined {
  const low = range.low,
    high = range.high;
  const unit = (q: CanonicalMeasure | undefined) => rateUnitText(q, locale, getDoseQuantityUnit(q));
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

/** Rejoin split Event offsets only under the original shared administration
 * identity. A pooled allowance, edited dose/target, per-arm adjunct or other
 * structured timing keeps its explicit scope instead of being flattened. */
function sharedPositionWording(members:readonly CanonicalAdministration[],options:FormatOptions|undefined,env:CourseFormatEnvironment){
  const first=members[0],budget=first.schedule?.recurrence?.sharedCount;
  const amount=first.amounts?.[0];
  // The native single-clause renderer represents one ordinary dose. Richer
  // quantities/rates still use the complete per-administration renderer.
  if(!budget?.sameAdministration||first.amounts?.length!==1||!amount?.quantity||
     Object.keys(amount).some(k=>k!=="quantity"&&k!=="provenance"&&amount[k as keyof CanonicalAmount]!=null))return;
  const position=resolveNativeClauseRendering(env.localization).position;
  if(!position)return;
  const positions:CanonicalScheduleExpr[]=[],wording=new Set<string>(),anchors:NonNullable<CanonicalScheduleExpr["when"]>=[],clocks:string[]=[];
  let base:CanonicalSigClause|undefined;
  for(const m of members){
    if(m.kind!=="administration"||m.asNeeded!==first.asNeeded||!equalStructuredValues(m.amounts,first.amounts)||
       !equalStructuredValues(m.route,first.route)||!equalStructuredValues(m.target,first.target)||!equalStructuredValues(m.method,first.method))return;
    for(const k of Object.keys(m)){
      const v=m[k as keyof CanonicalAdministration];
      if(v!=null&&v!==false&&["kind","amounts","method","route","target","schedule","syntax","provenance","text","stageOrdinal","sourceMember","choice","asNeeded"].indexOf(k)<0)return;
    }
    const c=clauseForAdministration(m,options);let time=c.schedule;
    // A single inclusive civil day plus its selected visit is the same
    // appointment in display. Never collapse a reduced date, a timestamp,
    // a real date range, or an independently supplied list of events.
    if(time?.boundsStart && time.boundsStart===time.boundsEnd && !time.calendarEvents?.length &&
       /^\d{4}-\d{2}-\d{2}$/u.test(time.boundsStart)){
      const {boundsStart,boundsEnd,...rest}=time;
      time={...rest,calendarEvents:calendarEventsForAdministration({explicitEvents:[boundsStart]})};
    }
    // Eligibility is common only if each selected member has the same
    // current Need and all its reasons, not merely the same daily total.
    if(base&&(c.prn?.enabled!==base.prn?.enabled||!equalStructuredValues(c.prn?.reason,base.prn?.reason)||!equalStructuredValues(c.prn?.reasons,base.prn?.reasons)))return;
    if(!time||(time.when?.length??0)+(time.timeOfDay?.length??0)!==1||c.instructionGraph||c.leftovers.length||c.patientInstruction||c.additionalInstructions?.length||
       !equalStructuredValues(time.sharedCount,budget)||c.clinicalAdjuncts&&Object.keys(c.clinicalAdjuncts).some(k=>c.clinicalAdjuncts![k as keyof NonNullable<CanonicalSigClause["clinicalAdjuncts"]>]!=null))return;
    for(const k of Object.keys(time))if(time[k as keyof CanonicalScheduleExpr]!=null&&["when","eventNouns","timeOfDay","dayOfWeek","calendarEvents","offset","offsetMin","offsetMax","sharedCount"].indexOf(k)<0)return;
    const {sharedCount:_shared,...individual}=time,term=position(individual,options);
    // Duplicate projected slots (even different concepts that a custom
    // provider phrases identically) cannot safely be re-expanded from text.
    if(!term||wording.has(term))return;wording.add(term);
    positions.push(individual);
    if(time.when)anchors.push(...time.when);
    if(time.timeOfDay)clocks.push(...time.timeOfDay);
    base??=c;
  }
  if(!base)return;
  const clause=positionedAdministrationDisplay({...base,schedule:{when:anchors.length?anchors:undefined,timeOfDay:clocks.length?clocks:undefined,count:budget.count,countMax:budget.countMax}},positions);
  return formatNativeCanonicalClause(clause,"long",env.localization,options);
}

/** An uncounted administration identity has no patient-facing budget. Retain
 * its exact positions in one natural rendering when possible, otherwise keep
 * the existing ordinary member wording rather than inventing a limit. */
type PresentedAllowance=NonNullable<CanonicalScheduleExpr["sharedCount"]>&{readonly naturalOnly?:true};
/** Unconditional membership owns a shared allowance across every selectable path. */
export function formatCourseChoices<T>(
  members: readonly T[],
  render: (member: T, sharedCountAlreadyDisplayed?: boolean) => string,
  choiceOf: (member: T) => CanonicalAdministration["choice"],
  words: CourseLanguage,
  separator = "; ",
  courseLabels?: ReadonlyMap<string, ReadonlyMap<string, string>>,
  sharedCountOf?: (member: T) => PresentedAllowance|undefined,
  memberFormatOverride = false,
  localization?: SigLocalization,
  preserveMemberPunctuation?: (member: T, text: string) => boolean,
  compoundMember?: (member: T) => boolean,
  singleAdministration?: (group: readonly T[]) => string|undefined
): string {
  return renderCourseChoices(members, render, choiceOf, words, separator, courseLabels, sharedCountOf,
    memberFormatOverride, localization, preserveMemberPunctuation, compoundMember,false,singleAdministration).text;
}

type RenderedCourseText = { text: string; preservePunctuation?: boolean };
function renderCourseChoices<T>(
  members: readonly T[],
  render: (member: T, sharedCountAlreadyDisplayed?: boolean) => string,
  choiceOf: (member: T) => CanonicalAdministration["choice"],
  words: CourseLanguage,
  separator = "; ",
  courseLabels?: ReadonlyMap<string, ReadonlyMap<string, string>>,
  sharedCountOf?: (member: T) => PresentedAllowance|undefined,
  memberFormatOverride = false,
  localization?: SigLocalization,
  preserveMemberPunctuation?: (member: T, text: string) => boolean,
  compoundMember?: (member: T) => boolean,
  embedded = false,
  singleAdministration?: (group: readonly T[]) => string|undefined
): RenderedCourseText {
  // Whole-clause overrides and an actually supplied terminal sentence own
  // their punctuation. Other generated members retain the normal join.
  type RenderedText = RenderedCourseText;
  const memberText = (text: string): string => memberFormatOverride ? text : text.trim();
  const joinMembers = (items: readonly RenderedText[]): RenderedText => {
    let result = "";
    for (let index = 0; index < items.length; index++) {
      if (index) result += !memberFormatOverride && separator === "; " && items[index - 1].preservePunctuation
        ? " " : separator;
      const item = items[index];
      result += memberFormatOverride || item.preservePunctuation || index === items.length - 1
        ? item.text : item.text.replace(/\.\s*$/u, "");
    }
    return { text: result, preservePunctuation: items[items.length - 1]?.preservePunctuation };
  };
  if (members.length === 1 && !choiceOf(members[0])) {
    const text = memberText(render(members[0]));
    return { text, preservePunctuation: preserveMemberPunctuation?.(members[0], text) };
  }
  type RenderedMember = RenderedText & { source?: T; sharedGroup?: string; choice?: CanonicalAdministration["choice"]; compound?: boolean; nestedChoice?:true };
  let sharedCounts: Map<string, PresentedAllowance> | undefined;
  const groupMembers = (items: readonly RenderedMember[], suppressedGroups?: ReadonlySet<string>, embeddedBranch=false): RenderedText[] => {
    const slots: Array<RenderedMember | { group: string }> = [];
    const groups = new Map<string, RenderedMember[]>();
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
      group.push(item);
    }
    const output: RenderedText[] = [];
    for (const slot of slots) {
      if ("text" in slot) output.push(slot);
      else {
        const group = groups.get(slot.group)!;
        const shared = !memberFormatOverride && !suppressedGroups?.has(slot.group) ? sharedCounts?.get(slot.group) : undefined;
        if(shared?.sameAdministration&&group.length>1&&singleAdministration&&group.every(m=>m.source!==undefined&&!m.preservePunctuation)){
          const factored=singleAdministration(group.map(m=>m.source!));
          if(factored){output.push({text:embeddedBranch?factored.replace(/[.!?]+$/u,""):factored});continue;}
        }
        // A choice under an unconditional appointment shares its identity
        // with the actual siblings, not just with the chosen arm. Keep the
        // choice's own delimiters inside the physical scope of its governor.
        const nested=!!shared && group.length>1 && group.some(m=>m.nestedChoice);
        if(shared?.naturalOnly&&!nested){output.push(...group);continue;}
        const body=joinMembers(nested?group.map(m=>m.nestedChoice?{text:"("+m.text.replace(/[.!?]+$/u,"")+")"}:m):group);
        const inner=shared&&!memberFormatOverride&&!body.preservePunctuation?body.text.replace(/\.\s*$/u,""):body.text;
        const labelled = shared ? formatSharedAdministration(inner, shared, localization,group.length>1,nested&&!!shared.naturalOnly) : body.text;
        output.push({ text: group.length > 1 ? "(" + labelled + ")" : labelled,
          preservePunctuation: group.length === 1 && labelled === body.text && body.preservePunctuation });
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
    (sharedCounts ??= new Map()).set(shared.groupId, shared);
    if (!choiceOf(member)) (unconditionalSharedGroups ??= new Set()).add(shared.groupId);
  }
  let displayedSharedGroups: Set<string> | undefined;
  let hasSharedGroups = false;
  for (const member of members) {
    const sharedGroup = sharedCountOf?.(member)?.groupId, choice = choiceOf(member);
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
    const preservePunctuation = preserveMemberPunctuation?.(member, text);
    if (branch) {
      if (text) branch.push({ source:member,text: memberFormatOverride || preservePunctuation ? text : text.replace(/[.!?]+$/u, ""),
        preservePunctuation, sharedGroup, choice: choice?.nested, compound: compoundMember?.(member) });
    } else if (text) {
      slots.push({ source:member,text, preservePunctuation, sharedGroup });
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
    let preservePunctuation: boolean | undefined;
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
      const rendered = branch.some(item => item.choice)
        ? renderCourseChoices(branch, item => item.text, item => item.choice, words, separator,
            courseLabels, item => item.sharedGroup !== undefined &&
              !unconditionalSharedGroups?.has(item.sharedGroup) ? sharedCounts?.get(item.sharedGroup) : undefined,
            memberFormatOverride, localization, item => Boolean(item.preservePunctuation), item => item.compound === true, true)
        : joinMembers(hasSharedGroups ? groupMembers(branch, outerGroup === undefined ? undefined : unconditionalSharedGroups,true)
            : branch);
      const text = rendered.text;
      if (!text) continue;
      if (body) body += labels ? separator : words.anySeparator;
      // A primary and a separate warning can share one component. Keep
      // the choice separator outside that arm, as for distinct components.
      const grouped = branch.length > 1 || !branch[0]?.choice && branch[0]?.compound ? "(" + text + ")" : text;
      body += labels ? "(" + labels.get(branchId) + ") " + grouped : grouped;
      preservePunctuation = branch.length === 1 && rendered.preservePunctuation;
    }
    if (body) output.push({ text: (labels ? "" : words.choicePrefix) + body +
        (embedded || memberFormatOverride || preservePunctuation ? "" : "."),
      preservePunctuation, sharedGroup: outerGroup,nestedChoice:true });
  }
  return joinMembers(hasSharedGroups ? groupMembers(output) : output);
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
      const repeat = member.schedule?.recurrence, shared = repeat?.sharedCount, choice = member.choice;
      if (sharedGroups) {
        const count = repeat?.countMax ?? repeat?.count;
        const sourceId = !shared && member.phaseOrigin && count !== undefined && Number.isFinite(count) && count > 0
          ? member.sourceMember : undefined;
        const groupId = shared?.groupId ?? sourceId;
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
          branches: new Set(), stages: new Set(), sharedGroup: shared?.groupId, parent
        });
        else {
          if (group.sharedGroup !== shared?.groupId) group.mixedSharedGroups = true;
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
      activeWindows.push({ start: repetitionResolved && !absoluteLead ? start : undefined, end: activeEnd });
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
      quantity.unit ?? getDoseQuantityUnit(quantity) ?? quantity.code;
    const value = quantity.value !== undefined && Number.isFinite(quantity.value)
      ? String(quantity.value) : words.unspecified;
    return (getQuantityComparator(quantity) ?? "") + value + (unit ? " " + unit : "");
  };
  const amountText = (quantity: CanonicalMeasure): string => {
    const fallback = readable(quantity);
    if (quantity.value === undefined || !Number.isFinite(quantity.value)) return fallback;
    const unit = measureUnitTranslation(quantity, environment.locale) ??
      quantity.unit ?? getDoseQuantityUnit(quantity, false);
    // An unrecognized code is visible source data, not a licensed unit label.
    if (!unit && quantity.code) return fallback;
    const dose = { value: quantity.value, unit, comparator: getQuantityComparator(quantity) };
    return formatAmount.call(localization, dose, style) ?? native.quantity(dose, style) ?? fallback;
  };
  for (const limit of limits) {
    const note = (getPrimitiveTranslation(
      (limit.provenance as { _text?: FhirR6PrimitiveElement } | undefined)?._text, environment.locale) ?? limit.text)?.trim();
    const selected=limit.authoredCountWording;
    if (note && !limit.amount && !limit.expression && !limit.period &&
        (limit.valueAsText && limit.count===undefined ||
          selected && selected.count===limit.count && selected.scope===limit.scope && selected.text===note)) {
      if (rendered) rendered += "; ";
      rendered += note;
      continue;
    }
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
  // The only supplied response can refer to a limit defined outside the order.
  return firstTranslationContent(source?._ifExceeded);
}

function appendDoseLimits(
  text: string,
  limits: readonly CanonicalDoseLimit[] | undefined,
  style: "short" | "long",
  environment: CourseFormatEnvironment,
  owner?: "course" | "stage" | "choice-member",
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
  // A limit on one selected arm is a modifier inside that arm, not a
  // semicolon introducing another course member before the next OR.
  const separator=owner==="choice-member"?", ":"; ";
  return text ? preserveText ? text + separator + rendered : joinGeneratedClauses([text, rendered],separator) : rendered;
}

function safetyHasClinicalFacts(safety: CanonicalSafety | undefined): boolean {
  return Boolean(safety?.limits?.length || safety?.ifExceeded?.trim());
}

function administrationHasClinicalFacts(a: CanonicalAdministration, includeMemberBounds = true, includeSafety = true, includeAdvice = true): boolean {
  if (administrationHasAmountFacts(a)) return true;
  if (a.asNeeded === true || a.target || a.targetCount !== undefined || a.siteReference || a.siteSpatialRelation ||
      a.route || a.method || a.predicate || a.calendarPredicate || a.syntax?.instructionGraph?.actions.length ||
      (includeAdvice && (a.patientInstruction || a.additionalInstructions?.length)) ||
      a.excludedDates?.length || a.excludedWeekdays?.length ||
      (includeSafety && (a.limits?.length || safetyHasClinicalFacts(a.safety))) || a.phaseOrigin ||
      (includeMemberBounds && (a.phaseStart || a.phaseEnd)) || a.anchoredLength ||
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
export function sourceOnlyAdministrationText(a: CanonicalAdministration): string | undefined {
  return a.text?.trim() && !administrationHasClinicalFacts(a, false, false, false) ? a.text : undefined;
}

/** The preview retains unverified member directions unless an agreed
 * projection or the complete selected graph covers that same text. */
export function retainsUnverifiedMemberText(
  source: CanonicalAdministration,
  graph: CanonicalSigClause["instructionGraph"],
  text: string | undefined
): boolean {
  return source.provenance?.sourceTextVerified === false && source.provenance.sourceTextAgreed !== true &&
    !(graph?.coverage?.complete && graph.sourceText === text);
}

/** Current amount owners and a graph with retained source content can own their
 * wording; a head or ancillary advice cannot supply a missing dose. */
export function administrationOwnsSourceDirections(
  administration: CanonicalAdministration,
  graph: CanonicalSigClause["instructionGraph"],
  sourceText: string | undefined
): boolean {
  const recurrence = administration.schedule?.recurrence;
  // A rate without an occurrence duration cannot replace authored infusion
  // directions. Preserve that text as source without inferring a duration.
  const rateHasDuration = recurrence?.occurrenceDuration !== undefined ||
    recurrence?.occurrenceDurationMax !== undefined ||
    recurrence?.occurrenceDurationRange?.low?.value !== undefined ||
    recurrence?.occurrenceDurationRange?.high?.value !== undefined;
  if (administrationHasAmountFacts(administration, rateHasDuration)) return true;
  // An undurationed physical rate is still a fully stated rate. Recognize
  // only the exact, independently covered member wording from its producer.
  // This suppresses that old preview; it does NOT replay the old quantity
  // after a clinical edit, authorize a duration, or suppress an unverified
  // external/opaque patient instruction.
  const flow=administration.amounts?.length===1?administration.amounts[0]:undefined;
  if (sourceText!==undefined && sourceText===administration.text &&
      administration.provenance?.sourceTextAgreed===true && administration.method &&
      (flow?.rate?.value!==undefined || (flow?.rateRatio?.numerator?.value!==undefined && flow.rateRatio.denominator?.value!==undefined) || (flow?.rateRange?.low?.value!==undefined && flow.rateRange.high?.value!==undefined)) && !flow.quantity && !flow.range &&
      !administration.patientInstruction && !administration.additionalInstructions?.length &&
      !administration.syntax?.leftovers?.length && !graph?.opaqueSpans?.length) return true;

  // The producer owns its default doseless wording, including retained opaque
  // spans. Semantic completeness does not establish an independent text owner.
  // An undurationed rate still requires its authored infusion directions.
  if (sourceText !== undefined && sourceText === administration.text &&
      administration.provenance?.sourceTextAgreed === true &&
      !administrationHasAmountFacts(administration)) return true;
  if (!graph?.actions.length) return false;
  if (graph.primaryOwnership?.dose !== undefined) return true;
  return sourceText !== undefined && graph.coverage?.complete === true &&
    (graph.sourceText === sourceText || sourceText === administration.text && administration.provenance?.sourceTextAgreed === true);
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
  return !roleText || roleText === coding.display?.trim();
}

/** A supplied role translation covers the whole role or its selected Coding
 * display, never an independently qualified role text. Both rendering and
 * audit consume this same selection without copying the role or its Coding. */
export function suppliedAmountRoleWording(role: CanonicalAmount["role"], locale?: string,
  words?: CourseLanguage): string | undefined {
  if (!role) return undefined;
  const authored = role as typeof role & { _text?: FhirR6PrimitiveElement; i18n?: Record<string, string> };
  const whole = localizedValue(authored.i18n, locale) ?? getPrimitiveTranslation(authored._text, locale);
  if (whole !== undefined) return whole;
  const text = role.text?.trim();
  const standard = role.coding?.find(standardAmountRoleCode);
  let stock: string | undefined;
  for (const item of role.coding ?? []) {
    const coding = item as FhirCoding;
    if (!amountRoleCodingApplies(text, coding)) continue;
    const selected = localizedValue(coding.i18n, locale) ?? getPrimitiveTranslation(coding._display, locale);
    if (selected === undefined) continue;
    // Equivalent Codings may be ordered either way. A translated stock
    // label cannot hide an independent qualification on a later Coding.
    if (!standard || independentAmountRoleText(role, standard, selected, words ?? resolveCourseLanguage(locale))) return selected;
    stock ??= selected;
  }
  // A generic translation on the standard code cannot cover a separate
  // authored technique. Let both preview and audit see that fallback.
  if (stock && standard && independentAmountRoleText(role, standard, undefined,
      words ?? resolveCourseLanguage(locale))) return undefined;
  return stock;
}

/** A companion-only role retains the default locale, then its actual supplied wording. */
export function defaultAmountRoleWording(role: NonNullable<CanonicalAmount["role"]>): string | undefined {
  const element = (role as { _text?: FhirR6PrimitiveElement })._text;
  return role.text ? undefined :
    getPrimitiveTranslation(element, resolveSigLocalization()?.locale) ?? firstTranslationContent(element);
}

/** Independent role wording qualifies the selected coded amount itself. */
export function independentAmountRoleText(role: CanonicalAmount["role"], coding: FhirCoding, selected?: string,
  words?: CourseLanguage): string | undefined {
  const text = selected === undefined ? role?.text?.trim() || coding.display?.trim() : selected.trim();
  if (text && text.toLowerCase() !== coding.code) {
    const roleCode = standardAmountRoleCode(coding);
    if (!roleCode || text.toLowerCase() !== words?.amountRoleNames?.[roleCode]?.toLowerCase()) return text;
  }
  if (selected === undefined && !role?.text?.trim() && role?.coding) {
    for (const item of role.coding) {
      const display = item.display?.trim();
      if (display && !standardAmountRoleCode(item) && display.toLowerCase() !== coding.code) return display;
    }
  }
  return undefined;
}

/** Amount roles qualify their own dose/rate; neither array position nor a
 * preferred role selects a prescription from multiple authored amounts. */
function rateUnitText(measure: (CanonicalMeasure & { _unit?: FhirR6PrimitiveElement }) | undefined,
    locale?: string, fallback = measure?.code) {
  return measureUnitTranslation(measure, locale) ?? measure?.unit ?? firstTranslationContent(measure?._unit) ?? fallback;
}

function amountLabel(amount: CanonicalAmount, kind: "dose" | "rate" | "rateRange", words: CourseLanguage,
  locale?: string, roleAlreadyCovered = false, expression = false): string {
  const ordinary = expression ? "" : kind === "dose" ? words.doseLabel : kind === "rate" ? words.rateLabel : words.rateRangeLabel;
  const role = amount.role;
  if (!role) return ordinary;
  let source = role.text?.trim() || undefined;
  const translated = suppliedAmountRoleWording(role, locale, words) ?? defaultAmountRoleWording(role);
  for (const coding of role.coding ?? []) {
    const standardRole = standardAmountRoleCode(coding);
    if (standardRole) {
      const qualifier = roleAlreadyCovered ? undefined : independentAmountRoleText(role, coding, translated, words);
      return words.amountRoleLabel(kind, qualifier ? undefined : standardRole,
        qualifier ?? translated ?? source ?? coding.display ?? standardRole);
    }
    source ??= coding.display?.trim() || coding.code;
  }
  const text = translated ?? source;
  return text ? words.amountRoleLabel(kind, undefined, text) : ordinary;
}

/** Transient renderer result for callers retaining independently authored text. */
interface AuthoredDirectionsState {
  text: string;
  rendered: boolean;
  headerRendered?: boolean;
  /** Locale-selected authored wording, supplied by the public interchange boundary. */
  displayText?: string;
}

/** Classify only the complete label of a recognized preview Coding. */
export function stockTimingConcept(coding: FhirCoding, text?: string): boolean {
  const label = text?.trim();
  if (!label) return true;
  const code = coding.code?.toUpperCase();
  return !!code && (label.toUpperCase() === code || stockTimingLabel(code, label) === true ||
    matchesCadenceArgument(code, label.toLowerCase()));
}

/** Wording beside a timing code is independent of the executable cadence.
 * Retain an otherwise untranslated qualification even on a stock scalar. */
export function independentTimingDisplay(
  coding: FhirCoding | undefined, locale: string, concept: { text?: string; _text?: FhirR6PrimitiveElement }
): { text: string; retained?: boolean; scalarDisplay?: boolean; scalarConcept?: boolean; note?: string } | undefined {
  if (!coding?.code) {
    const selected = getPrimitiveTranslation(concept._text, locale);
    if (selected !== undefined) return { text: selected };
    const text = concept.text?.trim() || firstTranslationContent(concept._text);
    return text ? { text, scalarConcept: Boolean(concept.text?.trim()), retained: !concept.text?.trim() } : undefined;
  }
  if (!(coding.display || coding._display || coding.i18n || concept._text)) return undefined;
  if (!isPreviewTimingCoding(coding)) {
    // A local identifier is opaque even when it spells a standard cadence.
    // Its complete display translation belongs to this Coding alone.
    const whole = getPrimitiveTranslation(concept._text, locale);
    const selected = getPrimitiveTranslation(coding._display, locale) ?? localizedValue(coding.i18n, locale);
    const display = selected ?? firstTranslationContent(coding._display);
    const wording = whole ?? firstTranslationContent(concept._text);
    if (!display && !wording) return undefined;
    const literal = concept.text?.trim();
    if (display && literal && literal !== coding.display?.trim() && literal !== coding.code) {
      const text = wording ?? literal;
      const note = display === text ? undefined : display;
      return { text, note, scalarConcept: !wording,
        retained: Boolean(wording && !whole || note && !selected) };
    }
    if (whole || selected) return { text: whole || selected! };
    // A foreign concept translation alone cannot replace an available
    // display on the selected local Coding.
    if (!display && !literal && coding.display?.trim())
      return { text: coding.display, scalarDisplay: true };
    return { text: wording || display!, retained: true };
  }
  const code = coding.code.toUpperCase();
  // Distinct authored wording has priority. Identical concept and display
  // wording share one label, including any qualification on that label.
  if (!stockTimingConcept(coding, concept.text) && concept.text?.trim() !== coding.display?.trim()) return undefined;
  const independent = (label: string) => !stockTimingConcept(coding, label);
  if (concept._text?.extension?.length) {
    const translated = getPrimitiveTranslation(concept._text, locale);
    if (translated) {
      if (independent(translated)) return { text: translated };
    } else {
      const source = firstTranslationContent(concept._text, independent);
      if (source) return { text: source, retained: true };
    }
  }
  const selected = getPrimitiveTranslation(coding._display, locale) ?? localizedValue(coding.i18n, locale);
  if (selected && independent(selected)) return { text: selected };
  const label = coding.display?.trim();
  // Hourly codes have their complete labels in the cadence vocabulary.
  // Only that complete match can suppress an independently qualified display.
  if (label && (TIMING_CODE_HOURLY_PERIODS[code]
    ? independent(label)
    : stockTimingLabel(code, label) === false)) return { text: label, scalarDisplay: true };
  const source = firstTranslationContent(coding._display, independent);
  return source ? { text: source, retained: true } : undefined;
}

/** Common clause preview; whole-course composition adds rich rates/expressions
 * without routing them through a more restrictive interchange version. */
function selectedPatientInstruction(a: CanonicalAdministration, locale?: string): string | undefined {
  const element = a.provenance?.data._patientInstruction as FhirR6PrimitiveElement | undefined;
  return element ? getPrimitiveTranslation(element, locale) ??
    (a.patientInstruction?.trim() ? a.patientInstruction : firstTranslationContent(element)) : a.patientInstruction;
}

/** A custom formatter and its default receive the same selected patient wording. */
function patientClause(a: CanonicalAdministration, clause: CanonicalSigClause, locale?: string,
  patient = selectedPatientInstruction(a, locale)): CanonicalSigClause {
  return a.provenance?.data._patientInstruction && patient && patient !== clause.patientInstruction
    ? { ...clause, patientInstruction: patient } : clause;
}

function formatCanonicalBase(
  a: CanonicalAdministration,
  style: "short" | "long",
  options?: FormatOptions,
  compiled?: CanonicalSigClause,
  environment?: CourseFormatEnvironment,
  source: CanonicalAdministration = a,
  authored?: AuthoredDirectionsState,
  deferredDirections?: NativePrimaryDirections
): string {
  const env = environment ?? courseEnvironment(options);
  const base = compiled ?? clauseForAdministration(a, options);
  const clause = hasClauseFormatOverride(env.localization, style) ? patientClause(a, base, env.locale) : base;
  return formatCanonicalClause(clause, style, env.localization, options, target =>
    formatCanonicalBaseNative(a, target, options, clause, env, source, authored, deferredDirections));
}

export function componentTranslation(member: CanonicalAdministration, locale: string | undefined): string | undefined {
  return getPrimitiveTranslation(member.provenance?.data._text as FhirR6PrimitiveElement | undefined, locale);
}

/** The member end note already renders this exact Until complement,
 * including the disjunction. Only the normalized display copy can omit
 * that occurrence. Leave independent, edited and unresolved owners intact. */
function withEndResultCovered(clause: CanonicalSigClause, boundary: CanonicalBoundary): CanonicalSigClause {
  const graph = clause.instructionGraph, owner = graph?.primaryOwnership, dose = owner?.dose;
  if (boundary.anchor !== "unresolved" || !boundary.description || !clause.schedule?.duration ||
      !graph || graph.actions.length !== 1 || graph.relations?.length || owner?.administrationActionIndex !== 0 ||
      dose?.actionIndex !== 0 || dose.preparation || owner.unresolvedFollowUpDose) return clause;
  const action = graph.actions[0];
  if (action.polarity || action.modality || action.args[dose.argumentIndex]?.role !== AdviceArgumentRole.Amount)
    return clause;
  const index = action.args.findIndex(arg => arg.role === AdviceArgumentRole.Result &&
    arg.relation === AdviceRelation.Until && arg.span?.end === action.span.end);
  if (index < 0) return clause;
  const result = action.args[index], end = action.span.end, start = end - boundary.description.length;
  if (!result.span || graphSource(graph).slice(start, end) !== boundary.description ||
      graphSource(graph).slice(result.span.start, end) !== result.text ||
      !graph.connectorSpans?.some(link => link.coordination === "disjunction" &&
        link.start === start && link.end <= result.span!.start)) return clause;
  const args = action.args.slice();
  args.splice(index, 1);
  const relation = action.relation === AdviceRelation.Until ? undefined : action.relation;
  const argumentIndex = dose.argumentIndex > index ? dose.argumentIndex - 1 : dose.argumentIndex;
  return { ...clause, instructionGraph: { ...graph, actions: [{ ...action, relation, args }],
    primaryOwnership: { ...owner, dose: { ...dose, argumentIndex } } } };
}

function formatCanonicalBaseNative(
  a: CanonicalAdministration,
  style: "short" | "long",
  options?: FormatOptions,
  compiled?: CanonicalSigClause,
  environment?: CourseFormatEnvironment,
  source: CanonicalAdministration = a,
  authored?: AuthoredDirectionsState,
  deferredDirections?: NativePrimaryDirections,
  sharedCountAlreadyDisplayed = false,
  displayedWarnings?: Set<string>,
  primaryRateLabelled = false,
  pairedRate?: { label: string; text: string }
): string {
  // Member bounds and safety limits qualify the directions; they cannot
  // replace the only authored dose, manner and cadence.
  const env = environment ?? courseEnvironment(options),
    words = env.words;
  const component = componentTranslation(a, env.locale);
  const selectedText = component ?? (a.text?.trim() ? a.text :
    firstTranslationContent(a.provenance?.data._text as FhirR6PrimitiveElement | undefined));
  // Directions and independent patient advice each have a primitive.
  // Preserve the authored fallback when no local translation exists.
  const patient = selectedPatientInstruction(a, env.locale);
  // A translated header covers its own base when no separate component label
  // was supplied. Independent labels must agree in the requested locale.
  const independentLabel = !a.text?.trim() && !!selectedText?.trim();
  const headerOwnsDirections = authored?.headerRendered && (independentLabel
    ? (authored.displayText ?? authored.text) === selectedText : component === undefined
    ? authored.text === a.text : (authored.displayText ?? authored.text) === component);
  const authoredDirectionsOnly = !headerOwnsDirections && selectedText?.trim() &&
    (independentLabel ? !administrationHasClinicalFacts(source, false, false, false) : sourceOnlyAdministrationText(source)) &&
    !administrationOwnsSourceDirections(source, source.syntax?.instructionGraph, a.text);
  if (authoredDirectionsOnly && authored && authored.text === a.text) authored.rendered = true;
  const authoredText = authoredDirectionsOnly ? selectedText : undefined;
  // A matching translation can be the only supplied action on this member.
  const sourceSafety = a.provenance?.data.safety ?? a.provenance?.retained?.safety;
  const ifExceeded = a.safety || sourceSafety ? safetyActionText(a.safety, sourceSafety, env.locale) : undefined;
  if (authoredDirectionsOnly && !a.limits?.length && !ifExceeded &&
      !a.additionalInstructions?.length && !patient) return authoredText!;
  // This one compiled view carries native and imported source-agreement proof.
  const base = compiled ?? clauseForAdministration(a, options);
  const clause = patientClause(a, base, env.locale, patient);
  if (authoredDirectionsOnly) {
    const advice = a.additionalInstructions?.length || patient
      ? formatNativeCanonicalClause(clause, style, env.localization, options) : "";
    return appendDoseLimits(joinGeneratedClauses([authoredText!, advice].filter(Boolean)), a.limits, style, env, a.choice?"choice-member":undefined, ifExceeded);
  }
  const primary = a.amounts?.[0];
  const maxima = Boolean(a.limits?.length);
  const rich =
    primary?.rate ||
    primary?.rateRatio ||
    primary?.rateRange ||
    primary?.expression ||
    primary?.rateExpression ||
    primary?.quantity?.unit?.includes("/kg") ||
    a.predicate ||
    a.safety ||
    a.siteReference ||
    a.excludedDates?.length ||
    a.excludedWeekdays?.length;
  // Complete current syntax that owns the primary directions also owns the
  // shared warning display. Its renderer records the actual occurrence before
  // later members; incomplete or opaque primary text keeps the source fallback.
  if (source.provenance?.format !== "r6" && clause.sourceProjectionVerified !== false &&
      options?.realizationMode !== "normalized" && !a.predicate && !ifExceeded &&
      a.text?.trim() && (maxima || rich) &&
      !(displayedWarnings && source.syntax?.instructionGraph === clause.instructionGraph &&
        clause.instructionGraph?.coverage?.complete && !clause.leftovers.length &&
        administrationOwnsSourceDirections(source, clause.instructionGraph, a.text) &&
        clause.instructionGraph.actions.some(action => authoredWarningOccurrence(action) !== undefined))) {
    if (authored && authored.text === a.text) authored.rendered = true;
    return a.text;
  }
  // With no structured administration, the live guard qualifies the supplied
  // directions. Independent advice (for example, "Otherwise hold") is not
  // the administration and must not acquire that guard. Do not parse the text.
  const hasPrimaryQualifiers = a.predicate || a.excludedDates?.length || a.excludedWeekdays?.length;
  const authoredQualifiers = !headerOwnsDirections && !deferredDirections?.courseEvent && !deferredDirections?.current &&
    hasPrimaryQualifiers && selectedText?.trim() && !administrationHasAmountFacts(a) &&
    !canonicalClauseHasAdministrationSemantics(clause) && !clause.instructionGraph?.actions.length;
  const sourceOwnsPrimary = !administrationOwnsSourceDirections(source, clause.instructionGraph, a.text);
  const partialAuthoredDirections = !headerOwnsDirections && !authoredQualifiers && selectedText?.trim() &&
    (independentLabel || sourceOwnsPrimary || retainsUnverifiedMemberText(source, clause.instructionGraph, a.text));
  if ((authoredQualifiers || partialAuthoredDirections) && authored && authored.text === a.text) authored.rendered = true;
  let displayClause = authoredQualifiers
    ? Object.assign({}, clause, { clinicalAdjuncts: Object.assign({}, clause.clinicalAdjuncts, {
      condition: undefined, excludedDates: undefined, excludedWeekdays: undefined
    }) })
    : clause;
  let eventQualification: string | undefined;
  // An offset display copy omits the Coding to suppress its unrestricted
  // cadence. Only the original component can supply its independent wording.
  const sourceTiming = source.schedule ?? source.provisionalSchedule;
  const displayTimingKey = displayClause.schedule ? "schedule" : "provisionalSchedule";
  const displayTiming = displayClause[displayTimingKey];
  if (displayTiming && sourceTiming?.code &&
      (sourceTiming.code.coding?.length || "_text" in sourceTiming.code)) {
    const coding = preferredTimingCoding(sourceTiming) as FhirCoding | undefined;
    const label = independentTimingDisplay(coding, env.locale ?? env.localization?.locale ?? "en", sourceTiming.code);
    // The event label qualifies this administration. It must not add an
    // occasion alongside an explicit clock, shifted event or recurrence.
    if (label && coding?.code && isPreviewTimingCoding(coding) && timingPreviewDescriptor(coding.code)?.when?.length)
      eventQualification = label.text;
    else if (label) {
      eventQualification = label.note;
      displayClause = { ...displayClause, [displayTimingKey]: { ...displayTiming, timingText: label.text, timingTextIsLiteral: true } };
    }
  }
  // The native Quantity owns any supplied unit qualification. Its compact
  // display clause has existing label slots; change only this display copy,
  // leaving the actual coded duration and provisional eligibility untouched.
  if (displayTiming && (displayTiming.duration !== undefined || displayTiming.durationMax !== undefined)) {
    const repeat = sourceTiming?.recurrence;
    const range = repeat?.courseLengthRange ?? a.anchoredLength?.range;
    const lower = repeat?.courseLength ?? a.anchoredLength?.quantity ?? range?.low;
    const qualifiedUnit = (quantity: CanonicalMeasure | undefined) => {
      const selected = selectedCourseTimeUnit(quantity, env.locale);
      return selected && getQuantityDurationUnit({ unit: selected }) !== getQuantityDurationUnit(quantity)
        ? selected : undefined;
    };
    const lowUnit = qualifiedUnit(lower ?? range?.high), highUnit = qualifiedUnit(range?.high);
    if (lowUnit || highUnit) displayClause = { ...displayClause, [displayTimingKey]: {
      ...displayClause[displayTimingKey],
      ...(lowUnit ? { durationUnit: undefined, durationUnitLabel: lowUnit } : {}),
      ...(highUnit ? { durationMaxUnit: undefined, durationMaxUnitLabel: highUnit } : {})
    } };
  }
  const authoredPrimary = partialAuthoredDirections && sourceOwnsPrimary && (!deferredDirections || hasPrimaryQualifiers)
    ? selectedText : undefined;
  const ranges: string[] = [];
  const primaryAmount = primaryAdministrationAmount(a);
  // Render a paired dose through the same locale-specific amount owner as
  // any other labelled measure, before independent instructions are joined.
  if (pairedRate || displayClause.dose?.range && primaryAmount?.range && doseRangeNeedsEndpointPreview(primaryAmount.range, env.locale))
    displayClause = Object.assign({}, displayClause, { dose: undefined });
  // The structured rate is rendered by the course, not by the dose slot.
  // Suppress only that original graph operand in the presentation view:
  // a medicine name, admixture substance, other dose or independent note survives.
  const owner=displayClause.instructionGraph?.primaryOwnership?.dose;
  if (owner && a.amounts?.length===1 && !primary?.quantity && !primary?.range &&
      (primary?.rate?.value!==undefined || primary?.rateRange || primary?.rateRatio?.numerator?.value!==undefined) && options?.realizationMode==="normalized") {
    const argument=displayClause.instructionGraph!.actions[owner.actionIndex]?.args[owner.argumentIndex];
    if(argument?.role==="amount")displayClause={...displayClause,renderedRateArgument:argument};
  }
  const labelled = Boolean(a.amounts?.length && (!primaryAmount || pairedRate));
  // The ordered Coding selects the primary quantity; independently authored
  // role wording still qualifies that same administration.
  const primaryRole = primaryAmount?.role;
  const orderedRole = primaryRole?.coding?.find(coding => standardAmountRoleCode(coding) === "ordered");
  const primaryRoleText = orderedRole && independentAmountRoleText(primaryRole, orderedRole,
    suppliedAmountRoleWording(primaryRole, env.locale, words) ?? defaultAmountRoleWording(primaryRole!), words);
  if (primaryRoleText && !pairedRate) ranges.push(primaryRoleText);
  // A single labelled amount can have explicit allocation. In a mixed
  // vector the discrete and metric entries retain their own unit defaults.
  const allocation = a.amounts?.length === 1 ? a.doseAllocation : undefined;
  const targetScope: SigDoseScope | undefined = a.doseAllocation !== "total" &&
    a.targetCount !== undefined && a.targetCount > 1 &&
    a.amounts?.length && (labelled || !clause.dose) ? {
      targetCount: a.targetCount,
      site: resolveBodySitePhrase(clause.site?.text ?? clause.site?.coding?.display ?? "")?.definition
    } : undefined;
  const formatDose = resolveSigDoseFormatter(env.localization);
  for (let index = 0; index < (a.amounts?.length ?? 0); index++) {
    const amount = a.amounts![index];
    const scope = targetScope && (amount.quantity ? usesTargetScope(amount.quantity, allocation) :
      amount.range && (amount.range.low?.value === undefined || usesTargetScope(amount.range.low, allocation)) &&
        (amount.range.high?.value === undefined || usesTargetScope(amount.range.high, allocation))) ? targetScope : undefined;
    // One untyped or ordered dose appears in the primary clause. Multiple
    // entries and other roles remain complete, labelled native amounts.
    if (labelled && amount.quantity) {
      const unit = (amount.quantity.value === undefined ? measureUnitTranslation(amount.quantity, env.locale) : undefined)
        ?? amount.quantity.unit ?? getDoseQuantityUnit(amount.quantity);
      const fallback = (amount.quantity.value === undefined ? words.unspecified
        : (getQuantityComparator(amount.quantity) ?? "") + amount.quantity.value) + (unit ? " " + unit : "");
      const dose = amount.quantity.value !== undefined
        ? { value: amount.quantity.value, unit, comparator: getQuantityComparator(amount.quantity) } : fallback;
      ranges.push((pairedRate ? words.doseLabel : amountLabel(amount, "dose", words, env.locale, amount === primaryAmount)) +
        (formatDose.call(env.localization, dose, style, scope) ??
          resolveNativeClauseRendering(env.localization).dose(dose, style, scope) ?? fallback));
    }
    if (amount.range && (labelled || doseRangeNeedsEndpointPreview(amount.range, env.locale))) {
      const text = rateRangePreview(amount.range, env.locale);
      if (text) {
        let dose: CanonicalDoseExpr | string = text;
        if (!doseRangeNeedsEndpointPreview(amount.range, env.locale)) {
          const low = amount.range.low?.value !== undefined ? amount.range.low : undefined;
          const high = amount.range.high?.value !== undefined ? amount.range.high : undefined;
          const unit = measureUnitTranslation(low, env.locale) || low?.unit || getDoseQuantityUnit(low) ||
            measureUnitTranslation(high, env.locale) || high?.unit || getDoseQuantityUnit(high) || undefined;
          dose = { range: { low: amount.range.low?.value, high: amount.range.high?.value }, unit };
        }
        ranges.push((pairedRate ? words.doseLabel : amountLabel(amount, "dose", words, env.locale, amount === primaryAmount)) + (formatDose.call(env.localization, dose, style, scope) ??
          resolveNativeClauseRendering(env.localization).dose(dose, style, scope) ?? text));
      }
    }
  }
  if (pairedRate) {
    const measures = joinGeneratedClauses([...ranges, pairedRate.text]);
    ranges.length = 0;
    ranges.push(pairedRate.label + " (" + measures + ")");
  }
  // A primary dose can carry its only role wording on a primitive.
  // A rate, expression or rich endpoint label already includes that wording.
  if (primaryRole && !orderedRole && !primaryRateLabelled && !ranges.length) {
    const wording = suppliedAmountRoleWording(primaryRole, env.locale, words) ?? defaultAmountRoleWording(primaryRole);
    if (wording) ranges.push(wording);
  }
  let primaryDirections = deferredDirections?.courseEvent || deferredDirections?.current || deferredDirections?.postInstructions ? deferredDirections
    : authoredPrimary && hasPrimaryQualifiers ? deferredDirections ?? {} : undefined;
  if (ranges.length) primaryDirections = {
    ...primaryDirections,
    current: joinGeneratedClauses(primaryDirections?.current ? [primaryDirections.current, ...ranges] : ranges)
  };
  const authoredDelay = authoredQualifiers ? displayClause.schedule?.administrationOffsetMinutes : undefined;
  if (authoredDelay !== undefined) displayClause = { ...displayClause,
    schedule: { ...displayClause.schedule, administrationOffsetMinutes: undefined } };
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
  if (eventQualification) administrationTimingNote = administrationTimingNote
    ? joinGeneratedClauses([administrationTimingNote, eventQualification]) : eventQualification;
  const attached = displayClause.instructionGraph?.opaqueSpans?.filter(x=>x.administrationModifier);
  if (attached?.length) {
    const graph=displayClause.instructionGraph!;
    displayClause={...displayClause,
      leftovers:displayClause.leftovers.filter(x=>!attached.some(y=>x.start===y.start&&x.end===y.end)),
      instructionGraph:{...graph,opaqueSpans:graph.opaqueSpans!.filter(x=>!x.administrationModifier)}};
  }
  let rendered = formatNativeCanonicalClause(displayClause, style, env.localization, options,
    style === "long" ? authoredPrimary : undefined, primaryDirections, sharedCountAlreadyDisplayed,
    administrationTimingNote, displayedWarnings);
  if (authoredQualifiers) {
    let directions = composeNativePrimaryDirections("", selectedText!, a.predicate, words, undefined, clause, env.locale);
    // The elapsed delay qualifies this administration, before independent
    // advice is joined. Its wording remains owned by the native locale.
    if (authoredDelay !== undefined && Number.isFinite(authoredDelay))
      directions = directions.replace(/[.。]$/u, "") + " (" +
        resolveNativeClauseRendering(env.localization).timing.offset(authoredDelay) + ").";
    rendered = a.additionalInstructions?.length || patient
      ? directions + " " + rendered : directions;
  }
  if (style !== "long" && !authoredQualifiers)
    rendered = composeNativePrimaryDirections(rendered, authoredPrimary, a.predicate, words, primaryDirections, clause, env.locale);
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
  if (a.limits?.length || ifExceeded)
    rendered = appendDoseLimits(rendered, a.limits, style, env, a.choice?"choice-member":undefined, ifExceeded);
  // Partial method, route, timing or guard facts cannot replace source-only
  // dose directions. A typed amount or graph retains its established owner;
  // do not infer missing semantics by comparing localized renderings.
  const directions = primaryDirections?.text ?? (partialAuthoredDirections && !authoredPrimary ? selectedText : undefined);
  if (directions && rendered.trim().replace(/[.!?]+$/u, "") !== directions.trim().replace(/[.!?]+$/u, "")) {
    if (deferredDirections) deferredDirections.text = directions;
    else rendered = words.withAuthoredDirections(rendered.replace(/\.\s*$/u, ""), directions);
  }
  if(attached?.length) rendered = rendered.replace(/[.。]\s*$/u,"")+ attached.map(x=>(x.administrationModifier==="comma"?", ":" ")+x.text).join("");
  return rendered;
}
export function formatCanonicalAdministration(
  a: CanonicalAdministration,
  style: "short" | "long" = "long",
  options?: FormatOptions,
  compiled?: ReadonlyMap<CanonicalAdministration, CanonicalSigClause>,
  authored?: AuthoredDirectionsState,
  stageSafety?: CanonicalSafety,
  stageProvenance?: CanonicalCourse["stages"][number]["provenance"]
): string {
  // A component's authored source is distinct from a course-wide instruction.
  const sourceSafety = a.provenance?.data.safety ?? a.provenance?.retained?.safety;
  if (
    a.provenance?.format !== "r6" && a.provenance?.sourceTextVerified !== false &&
    options?.realizationMode !== "normalized" && !a.predicate && !stageSafety &&
    a.text?.trim() &&
    (a.schedule?.recurrence?.startOffset ||
      a.schedule?.recurrence?.endOffset ||
      a.amounts?.some(
        (v) =>
          v.quantity?.comparator || v.rate || v.rateRatio || v.rateRange || v.expression || v.rateExpression
      )) &&
    !((a.safety || sourceSafety) && safetyActionText(a.safety, sourceSafety, courseEnvironment(options).locale))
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

/** A known common course length also closes a treatment-day
 * position. Independent component phases cannot supply this bound. */
function commonCourseDays(step: CanonicalCourse["stages"][number]): number | undefined {
  let days: number | undefined;
  for (const component of step.administrations) {
    const repeat = component.schedule?.recurrence;
    if (component.phaseStart || component.phaseEnd || component.phaseOrigin || repeat?.calendarWindow ||
        repeat?.courseLengthRange) return;
    const duration = exactCourseDays(repeat?.courseLength);
    if (!duration || days !== undefined && duration !== days) return;
    days = duration;
  }
  return days;
}

/** Keep a stage's policy and heading together, including member-derived windows. */
function formatStageScope(
  rendered: string, oneOrCourse: CanonicalCourse, index: number,
  window: ReturnType<typeof previewCourseWindows>["windows"][number],
  style: "short" | "long", environment: CourseFormatEnvironment,
  cycleStart: string | undefined, customFormatter: boolean, contextualSequence = false, carriedStageStart = false, openingLabel?: { day?: number }
): string {
  const words = environment.words;
  const boundaryLocale = environment.locale ?? environment.localization?.locale;
  const step = oneOrCourse.stages[index];
  const { start: startDays, end: endDays, startAnchor, endAnchor, choiceDependentStart, datedStart, datedEnd } = window;
  const displayEnd = datedEnd ? undefined : step.end;
  if (step.safety)
    rendered = appendDoseLimits(rendered, step.safety.limits, style, environment, "stage", safetyActionText(step.safety, step.provenance?.safety, environment.locale), customFormatter);
  // Its only timing fact was already stated on the sole medication. A stage
  // limit remains a stage limit and must still be rendered above.
  if (carriedStageStart) return rendered;
  if (!rendered.trim() && !step.start && !step.end && step.count === undefined && !step.countUnresolved) return "";
  let timing = "";
  let timingRequiresReview = false;
  let openingPoint: string | undefined, closingPoint: string | undefined;
  const previous = !step.start && !choiceDependentStart && !datedStart && index > 0
    ? oneOrCourse.stages[index - 1] : undefined;
  const inheritedStart = previous && !previous.countUnresolved && (previous.count === undefined || previous.count === 1)
    ? treatmentStepOffsetQuantity(previous.end) : undefined;
  if (step.start || displayEnd || index > 0 && !contextualSequence) {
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
      const length = startDays !== undefined && endDays === undefined && !step.end && step.count === undefined &&
        !step.countUnresolved ? commonCourseDays(step) : undefined;
      timing = startDays !== undefined && length !== undefined ? words.dayRange(startDays + 1, startDays + length)
        : endDays !== undefined && startDays !== undefined ? words.dayRange(startDays + 1, endDays)
        : startDays !== undefined ? words.fromDay(startDays + 1)
        : endDays !== undefined ? words.throughDay(endDays) : "";
      // An explicit positive numbered-day heading already states its exact
      // opening. For a sole uncomplicated course its inferred leading gap
      // adds no independently authored withholding instruction.
      if (openingLabel && startDays !== undefined) openingLabel.day = startDays + 1;
      openingPoint = closingPoint = timing;
      if (index > 0 && !step.start && startDays === undefined)
        timing = timing ? words.afterPreviousPhase + "; " + timing : words.afterPreviousPhase;
    } else if (startDays !== undefined || endDays !== undefined) {
      openingPoint = courseBoundaryPoint(startDays === undefined ? undefined : { value: startDays, code: "d" },
        startAnchor, words, cycleStart, boundaryLocale);
      closingPoint = courseBoundaryPoint(endDays === undefined ? undefined : { value: endDays, code: "d" },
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
      timing = timingRequiresReview ? words.reviewTiming(point) : point;
      if (openingPoint) openingPoint = point;
    }
  }
  // A successor can replace an open window with its start point. Keep
  // independent instructions beside the final position of each boundary.
  if (openingPoint || closingPoint || step.start?.contextCode || displayEnd?.contextCode) {
    const locale = environment.locale ?? environment.localization?.locale;
    const opening = calendarBoundaryNote(step.start, openingPoint, timing, locale);
    const closing = calendarBoundaryNote(displayEnd, closingPoint, timing, locale);
    if (opening) timing = timing ? timing + "; " + opening : opening;
    if (closing) timing = timing ? timing + "; " + closing : closing;
  }
  if (datedEnd && step.end) {
    const point = treatmentBoundaryRangeText(step.end, words, cycleStart, boundaryLocale) ??
      courseBoundaryPoint(treatmentStepOffsetQuantity(step.end), step.end.anchor, words, cycleStart, boundaryLocale) ??
      boundaryEventText(step.end, words, cycleStart, environment.locale ?? environment.localization?.locale);
    const locale = environment.locale ?? environment.localization?.locale;
    // A one-sided upper range already carries its own upper limit.
    const range = step.end.displacementRange;
    const upperOnly = range && range.low?.value === undefined && range.high?.value !== undefined &&
      range.high.value >= 0 && !range.high.comparator &&
      (step.end.anchor === "treatment-start" || step.end.anchor === "treatment-day-start");
    const limit = point ? upperOnly ? point : words.upTo(point)
      : words.reviewTiming(boundaryDescriptionText(step.end, locale), "end");
    timing = timing ? timing + "; " + limit : limit;
    const qualification = calendarBoundaryNote(step.end, point, limit, locale);
    if (qualification) timing += "; " + qualification;
  }
  const stageCount = step.countUnresolved ? words.unresolvedPhaseCount
    : step.count !== undefined ? words.phaseCount(step.count) : "";
  const heading = [timing, stageCount].filter(Boolean).join("; ");
  return rendered.trim() ? heading ? `${heading}: ${rendered}` : rendered : heading;
}

function hasForeignLinkedDirections(course: CanonicalCourse, options: FormatOptions): boolean {
  const requested = baseLanguageTag(options.i18n?.locale ?? options.locale);
  if (!requested) return false;
  for (const stage of course.stages) for (const administration of stage.administrations) {
    const graph = administration.syntax?.instructionGraph;
    const authored = baseLanguageTag(graph?.sourceLocale);
    // Do not let unchanged source replay hide the selected Action sequence
    // when the caller explicitly asks for parse-safe output in another locale.
    if (authored && authored !== requested && graph?.coverage?.complete &&
        graph.sourceText === course.instruction && canRoundtripAuthoredActionSequence(graph, requested, options)) return true;
  }
  return false;
}

export function formatCanonicalCourse(
  oneOrCourse: CanonicalCourse,
  style: "short" | "long" = "long",
  options?: FormatBatchOptions,
  compiled?: ReadonlyMap<CanonicalAdministration, CanonicalSigClause>,
  authored?: AuthoredDirectionsState
): string {
  const headerInstruction = authored?.displayText ?? oneOrCourse.instruction;
  // With no members, the translated course header and a matching safety
  // action may be the only authored directions. Resolve both before replay.
  const headerEnvironment = oneOrCourse.stages.length === 0 && oneOrCourse.safety
    ? courseEnvironment(options) : undefined;
  // The header and its independent safety response both survive replay.
  const courseAction = (locale?: string) => safetyActionText(oneOrCourse.safety,
    oneOrCourse.provenance?.data.safety, locale);
  const headerAction = headerEnvironment && courseAction(headerEnvironment.locale);
  // R6 imports preserve original text for interchange. Without an agreement
  // proof it cannot override independently editable structured dose/timing.
  // Parser-owned native courses and reconciled R5 imports retain source mode.
  const sourceReplayAllowed = oneOrCourse.provenance?.format !== "r6" &&
    oneOrCourse.provenance?.sourceTextVerified !== false;
  if (!sourceReplayAllowed && oneOrCourse.instruction && oneOrCourse.stages.length === 0 &&
      !courseHasClinicalFacts(oneOrCourse) && !headerAction) {
    if (authored && authored.text === oneOrCourse.instruction) authored.rendered = true;
    return headerInstruction!;
  }
  if (
    sourceReplayAllowed && oneOrCourse.instruction && !headerAction &&
    (options === undefined ||
      options.realizationMode === "roundtrip" && !hasForeignLinkedDirections(oneOrCourse, options) ||
      (oneOrCourse.stages.length === 0 && !courseHasClinicalFacts(oneOrCourse)) ||
      (options.realizationMode !== "normalized" && prefersSourceInstruction(oneOrCourse)))
  ) {
    if (authored && authored.text === oneOrCourse.instruction) authored.rendered = true;
    return headerInstruction!;
  }
  if (oneOrCourse.stages.length === 0 && !oneOrCourse.safety?.limits?.length &&
      !headerAction && !oneOrCourse.cycleInterval &&
      oneOrCourse.cycleCount === undefined && !oneOrCourse.cycleCountUnresolved) return headerInstruction ?? "";
  const environment = headerEnvironment ?? courseEnvironment(options);
  const customFormatter = hasClauseFormatOverride(environment.localization, style);
  // Treatment-start offsets restart with the repeating course. Use that
  // same origin for active windows and their medication-free intervals.
  const words = environment.words;
  const memberTranslation = (member: CanonicalAdministration) =>
    componentTranslation(member, environment.locale);
  const pauseDays = cyclePauseDays(oneOrCourse);
  const tracks = independentTrackCourses(oneOrCourse);
  if (tracks) {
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
    const repetition = formatCourseRepetition(oneOrCourse, words, pauseDays, environment.locale);
    const rendered = [trackText, ...policies, repetition].filter(Boolean).join(" ");
    const current = appendDoseLimits(rendered, oneOrCourse.safety?.limits, style, environment, "course", courseAction(environment.locale), customFormatter);
    const headerDirections = headerInstruction && courseNeedsAuthoredHeader(oneOrCourse, headerInstruction, memberTranslation) ? headerInstruction : undefined;
    if (headerDirections && authored && authored.text === (oneOrCourse.instruction ?? "")) authored.rendered = true;
    return headerDirections ? words.withAuthoredDirections(current, headerDirections) : current;
  }
  const cycleStart = oneOrCourse.cycleInterval ? words.cycleStart : undefined;
  if (oneOrCourse.stages.length === 0) {
    const repetition = formatCourseRepetition(oneOrCourse, words, pauseDays, environment.locale);
    // With no administrations, source may be the only dose/manner directions,
    // but can also contain an older cap. Label it beside current structured
    // facts using the same source/current distinction as timing-only members.
    const rendered = appendDoseLimits(repetition, oneOrCourse.safety?.limits, style, environment, "course", headerAction);
    if (oneOrCourse.instruction && authored && authored.text === oneOrCourse.instruction) authored.rendered = true;
    return headerInstruction ? words.withAuthoredDirections(rendered, headerInstruction) : rendered;
  }
  // A timing-only component cannot replace dose/manner directions owned only
  // by the header. Matching member text already carries those directions.
  const headerDirections = headerInstruction && courseNeedsAuthoredHeader(oneOrCourse, headerInstruction, memberTranslation)
    ? headerInstruction : undefined;
  if (headerDirections) {
    // Direct previews have no import state. Share the displayed header
    // with each member so a matching translation is displayed only once.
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
    !administration.phaseStart && !administration.phaseEnd && !administration.phaseOrigin?.value &&
    !administration.phasePredecessors?.length &&
    !administration.choice
  ) {
    const recurrence = administration.schedule?.recurrence;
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
        rendered = appendDoseLimits(rendered, oneOrCourse.safety.limits, style, environment, "course", courseAction(environment.locale), customFormatter);
      if (headerDirections && authored && authored.text === (oneOrCourse.instruction ?? "")) authored.rendered = true;
      return headerDirections ? words.withAuthoredDirections(rendered, headerDirections) : rendered;
    }
  }
  // Rendering needs each component's projection, not a persisted copy of
  // the whole course plus edit markers on every component.
  const sharedGroups: PreviewSharedGroups | undefined = !customFormatter ? new Map() : undefined;
  const repeatedShared = sharedGroups && oneOrCourse.stages.some(stageRepeatsSharedAllowance)
    ? new Map<number, PreviewSharedGroups>() : undefined;
  const groups = previewChoiceGroups(oneOrCourse, sharedGroups, repeatedShared);
  const labels = new Map<string, Map<string, string>>();
  const stages: string[] = [];
  const simpleOpening: { day?: number } | undefined = oneOrCourse.stages.length === 1 && groups.size === 0 &&
    !oneOrCourse.cycleInterval && oneOrCourse.cycleCount === undefined && !oneOrCourse.cycleCountUnresolved ? {} : undefined;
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
  // A shared choice can also join independent parents in one stage.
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
  const choiceCount = stages.length;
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
      if (!needsLabel) continue;
      const label = String(labelIndex++);
      (sharedLabels ??= new Map()).set(groupId, label);
      sharedPreambles.push(formatSharedAdministration("(" + label + ")", group.shared, environment.localization) + ".");
    }
    return { sharedLabels, sharedPreambles };
  };
  const { sharedLabels, sharedPreambles } = allowanceLabels(sharedGroups);
  // Each standalone/default callback view stays complete. The ordinary course
  // display shares only the same selected warning occurrence across its members.
  // A parser display view can omit its source header for normalized wording;
  // its syntax provenance still scopes the selected occurrence identities.
  const displayedWarnings = style === "long" && !customFormatter &&
    (oneOrCourse.instruction || oneOrCourse.provenance?.format === "syntax") &&
    (oneOrCourse.stages.length > 1 || oneOrCourse.stages.some(stage => stage.administrations.length > 1)) &&
    oneOrCourse.stages.some(stage => stage.administrations.some(member => !member.choice))
    ? Object.assign(new Set<string>(), {
      // Opaque offsets are comparable only in this original document.
      // A parser preview can omit its header but retains the source graph.
      authoredSource: oneOrCourse.provenance?.sourceTextAgreed !== true ? undefined
        : oneOrCourse.instruction ?? (oneOrCourse.provenance.format === "syntax"
        ? oneOrCourse.stages[0]?.administrations[0]?.syntax?.instructionGraph?.sourceText : undefined)
    }) : undefined;
  const { windows, activeWindows, hasTimedStages, gapAnchor, mixedGapOrigins } = previewCourseWindows(oneOrCourse, groups);
  // In an ordinary sequence the transition already states phase order.
  // Standalone policies and explicit windows retain their complete headings.
  const contextualSequence = Boolean(words.sequentialPhase && !customFormatter &&
    options?.separator === undefined && oneOrCourse.stages.length > 1 &&
    !hasTimedStages && !groups.size && !oneOrCourse.cycleInterval &&
    oneOrCourse.cycleCount === undefined && !oneOrCourse.cycleCountUnresolved);
  // A separate instruction following the administration follows its complete
  // active/rest cycle. The native renderer keeps attached directions and
  // explicit sequences local. Do not merge a graph argument with the pause.
  const deferAdvice = style === "long" && !customFormatter && options?.separator === undefined;
  // An authored warning or its original selected course sequel can stay
  // local only while its complete program belongs to one verified member.
  // Shared occurrences still render once and deferring one member must
  // never move its Stop or its resumption after a separate prescription.
  const localOccurrences = new Map<string, CanonicalAdministration | null>();
  const authoredSource = oneOrCourse.provenance?.sourceTextAgreed === true ? oneOrCourse.instruction : undefined;
  if (deferAdvice && authoredSource) for (const stage of oneOrCourse.stages) for (const member of stage.administrations) {
    const graph = member.syntax?.instructionGraph;
    if (!graph || graph.sourceText !== authoredSource && !graph.sourceParts?.length) continue;
    const selected = graph.sourceText !== authoredSource ? graphSource(graph) : undefined;
    for (const action of graph.actions) {
      if (selected && (!action.span || !action.sourceText || selected.slice(action.span.start, action.span.end) !== action.sourceText ||
          authoredSource.slice(action.span.start, action.span.end) !== action.sourceText)) continue;
      const id = action.authoredOccurrenceId;
      if (id === undefined) continue;
      const prior = localOccurrences.get(id);
      if (prior !== member)
        localOccurrences.set(id, prior === undefined && member.provenance?.sourceTextAgreed !== false ? member : null);
    }
  }
  const retainsLocalDirectionOrder = (member: CanonicalAdministration) => {
    const graph = member.syntax?.instructionGraph, primary = graph?.primaryAdministrationSpan;
    const head = graph?.primaryOwnership?.administrationActionIndex;
    if (!primary || !graph?.actions.length || graph.opaqueSpans?.length) return false;
    let previous: number | undefined;
    // A fully connected procedure has the same authored member owner as
    // its primary. Moving the graph after a sibling changes that owner.
    const localProgram = graph.actions[0].force === AdviceForce.Sequence && graph.relations?.find(link => link.kind === AdviceRelation.Then &&
      link.administrationSource && !link.administrationTarget && link.fromActionIndex === undefined &&
      link.toActionIndex === 0);
    let firstProcedure = true;
    const linked = new Map<number, number | null>();
    for (const edge of graph.relations ?? []) {
      if (edge.kind !== AdviceRelation.Then || edge.administrationSource || edge.administrationTarget ||
          edge.fromActionIndex === undefined || edge.fromActionIndex >= edge.toActionIndex) continue;
      linked.set(edge.toActionIndex, linked.has(edge.toActionIndex) ? null : edge.fromActionIndex);
    }
    for (let i = 0; i < graph.actions.length; i++) {
      if (i === head) continue;
      const action = graph.actions[i], id = action.authoredOccurrenceId;
      if (id === undefined || localOccurrences.get(id) !== member || !action.span ||
          action.span.start < primary.end || action.sourceText !== authoredSource?.slice(action.span.start, action.span.end)) return false;
      if (authoredWarningOccurrence(action) === undefined) {
        if (action.force !== AdviceForce.Sequence || action.polarity || action.modality ||
            action.args.some(arg => arg.role === AdviceArgumentRole.Amount && !!arg.quantity)) return false;
        if (action.predicate.semanticClass === "course") {
          if (previous === undefined || linked.get(i) !== previous ||
              action.args.some(arg => arg.role === AdviceArgumentRole.Amount)) return false;
        } else {
          if (!localProgram || (firstProcedure ? i !== 0 : previous === undefined || linked.get(i) !== previous))
            return false;
          firstProcedure = false;
        }
      }
      previous = i;
    }
    return previous !== undefined;
  };
  const graph = pauseDays !== undefined && deferAdvice ? administration?.syntax?.instructionGraph : undefined;
  const cycleInstructions = graph?.relations?.some(link => link.administrationSource && link.implicit &&
    link.kind === AdviceRelation.Then && graph.actions[link.toActionIndex]) ? [] as string[] : undefined;
  for (let index = 0; index < oneOrCourse.stages.length; index++) {
    const step = oneOrCourse.stages[index];
    // Ordinary concurrent primaries precede their independent post-advice.
    // Choices and custom whole-clause renderers retain complete member views.
    const postInstructions = deferAdvice && step.administrations.length > 1 &&
      !step.administrations.some(member => member.choice) ? [] as string[] : cycleInstructions;
    let generatedPrimary = step.administrations.length === 1 && step.count === undefined && !step.countUnresolved;
    const localGroups = repeatedShared?.get(index);
    const localAllowance = localGroups && allowanceLabels(localGroups);
    const stageSharedLabels = localAllowance ? localAllowance.sharedLabels : sharedLabels;
    const { start: startDays, end: endDays, startAnchor, endAnchor, choiceDependentStart, datedStart, datedEnd } = windows[index];
    const displayEnd = datedEnd ? undefined : step.end;
    let beforeAuthoredSentence: Set<CanonicalAdministration> | undefined;
    const source = oneOrCourse.instruction;
    // A wholly unparsed original sentence has no semantic relation to invent.
    // Keep its authored exterior sentence stops instead of rewriting either
    // one as a semicolon that could make the opaque wording a modifier.
    let opaqueSentenceEnds:Map<CanonicalAdministration,string>|undefined;
    if(style==="long"&&!customFormatter&&options?.separator===undefined){
      for(let i=0;i<step.administrations.length;i++){
        const m=step.administrations[i],g=m.syntax?.instructionGraph,r=g?.opaqueSpans;
        // A still-unresolved local qualification is not allowed to absorb
        // the next independently authored administration in the rendered SIG.
        const following=step.administrations[i+1];
        // A local From/Until heading may govern semicolon-separated members.
        // Close it before a different or unbounded independent appointment.
        if(following&&!m.choice&&!following.choice&&(m.phaseStart||m.phaseEnd)&&
          (!equalStructuredValues(m.phaseStart,following.phaseStart)||!equalStructuredValues(m.phaseEnd,following.phaseEnd)))
          (opaqueSentenceEnds??=new Map()).set(m,".");
        if(r?.length&&(m.provisionalSchedule||r[r.length-1].administrationModifier)&&!m.choice&&following&&!following.choice){
          const part=r[r.length-1];let end=part.end;
          // Editing a detached R5 field can invalidate the old full-course
          // text without changing the two separate clinical components.
          if(!source)(opaqueSentenceEnds??=new Map()).set(m,".");
          else if(source.slice(part.start,end)===part.text){
            while(end<source.length&&/\s/u.test(source[end]))end++;
            if(end<source.length&&/[.!?]/u.test(source[end]))(opaqueSentenceEnds??=new Map()).set(m,source[end]);
          }
        }
        if(!source||m.choice||!g||g.actions.length||r?.length!==1)continue;
        // Selected members carry local text at original offsets. Discontinuous
        // excerpts do not prove a sentence stop between two independent rows.
        if(g.sourceText!==source&&(g.sourceParts?.length||g.sourceOffset===undefined||
          g.sourceOffset!==r[0].start||g.sourceText!==r[0].text))continue;
        const part=r[0];if(part.text!==m.text||source.slice(part.start,part.end)!==part.text)continue;
        let a=part.start-1,b=part.end;
        while(a>=0&&/\s/u.test(source[a]))a--;while(b<source.length&&/\s/u.test(source[b]))b++;
        const previous=step.administrations[i-1],next=step.administrations[i+1];
        if(previous&&!previous.choice&&a>=0&&/[.!?]/u.test(source[a]))(opaqueSentenceEnds??=new Map()).set(previous,source[a]);
        if(next&&!next.choice&&b<source.length&&/[.!?]/u.test(source[b]))(opaqueSentenceEnds??=new Map()).set(m,source[b]);
      }
    }
    if (style === "long" && options?.separator === undefined && source &&
        oneOrCourse.provenance?.sourceTextAgreed === true) {
      for (let i = 1; i < step.administrations.length; i++) {
        const previous = step.administrations[i - 1];
        const next = step.administrations[i];
        if (previous.choice || next.choice || next.schedule || next.amounts?.length ||
            !next.patientInstruction || previous.provenance?.sourceTextAgreed !== true ||
            next.provenance?.sourceTextAgreed !== true) continue;
        const nextGraph = next.syntax?.instructionGraph;
        if (nextGraph?.sourceText !== source || nextGraph.actions.length !== 1) continue;
        const start = nextGraph.actions[0].span?.start;
        if (start === undefined || start < 1 || !source.startsWith(next.patientInstruction, start)) continue;
        let boundary = start - 1;
        while (boundary > 0 && /\s/u.test(source[boundary])) boundary--;
        if (source[boundary] !== "." && source[boundary] !== "!" && source[boundary] !== "?") continue;
        (beforeAuthoredSentence ??= new Set()).add(previous);
      }
    }
    let carriedStageStart = false;
    const sameWindow = !customFormatter && style === "long" && options?.realizationMode === "normalized" &&
      !cycleStart && !oneOrCourse.cycleInterval && oneOrCourse.cycleCount === undefined && !oneOrCourse.cycleCountUnresolved &&
      !oneOrCourse.trackCycles?.length && oneOrCourse.stages.length === 1 && !step.start && !datedStart && !datedEnd &&
      step.end?.anchor === "treatment-start" && step.count === undefined && !step.countUnresolved &&
      endDays !== undefined && endDays > 0 && step.administrations.length > 1 && commonCourseDays(step) === endDays;
    // A local civil start and end are one indexed treatment window even when
    // another drug in the stage has a different end (or no such window).
    // Distribute an already shared scalar opening in the *display* only when
    // a member needs its own closing. An unrelated member's end stays local.
    const numberedDisplay = style === "long" && !customFormatter && options?.realizationMode === "normalized" &&
      !cycleStart && step.count === undefined && !step.countUnresolved;
    const sharedNumberedStart = numberedDisplay && !step.end && step.start?.anchor === "treatment-day-start" &&
      step.administrations.some(a => a.phaseEnd?.anchor === "treatment-day-start") ? startDays : undefined;
    let renderedNumberedStarts = 0;
    let renderedWindowMembers = 0;
    let rendered = formatCourseChoices(
      step.administrations,
      (component, sharedCountAlreadyDisplayed) => {
        const groupId = component.schedule?.recurrence?.sharedCount?.groupId ?? component.sourceMember;
        const sharedGroup = groupId === undefined ? undefined : (localGroups ?? sharedGroups)?.get(groupId);
        const sourceAllowance = typeof groupId === "number" && sharedGroup !== undefined &&
          previewSourceAllowanceMatches(sharedGroup, component);
        const sharedLabel = groupId === undefined || typeof groupId === "number" && !sourceAllowance
          ? undefined : stageSharedLabels?.get(groupId);
        const baseClause = compiled?.get(component) ?? clauseForAdministration(component, options);
        let clause = customFormatter ? patientClause(component, baseClause, environment.locale) : baseClause;
        // An explicitly measured Repeat denotes another occurrence of the
        // immediately preceding regimen. Do not relabel that relational
        // predicate as its antecedent's method. An edited/different method,
        // route or target remains visible; other arms never supply a donor.
        const graph = clause.instructionGraph, primary = graph?.primaryOwnership?.administrationActionIndex;
        const previous = index > 0 && oneOrCourse.stages[index - 1].administrations;
        const donor = previous && previous.length === 1 && !previous[0].choice && previous[0];
        if (!customFormatter && donor && step.administrations.length === 1 && !component.choice && component.delayMinutes !== undefined &&
            primary !== undefined && graph!.primaryOwnership?.dose?.actionIndex === primary &&
            graph!.actions[primary].predicate.semanticClass === "repeat" && isMeasuredFollowUpAdministration(graph!.actions[primary])) {
          clause = { ...clause, method: equalStructuredValues(donor.method, component.method) ? undefined : clause.method,
            route: equalStructuredValues(donor.route, component.route) ? undefined : clause.route,
            site: equalStructuredValues(donor.target, component.target) ? undefined : clause.site };
        }
        if (contextualSequence && generatedPrimary)
          generatedPrimary = Boolean(clause.dose && !clause.instructionGraph && !clause.patientInstruction &&
            (!clause.method || resolveMedicationInstructionActionForMethod(clause.method, options)));
        const nativeDefault = (style: "short" | "long"): string => {
          const repeat = component.schedule?.recurrence;
          const hasOffsets = repeat?.startOffset !== undefined || repeat?.endOffset !== undefined;
          let display = component;
          const origin = component.phaseOrigin, length = repeat?.courseLength;
          if (origin && length && !component.phaseStart && !component.delayMinutes &&
              !repeat?.calendarWindow && !repeat?.courseLengthRange &&
              step.end?.anchor === "treatment-start" &&
              (!step.start || step.start.anchor === "treatment-start") &&
              !getQuantityComparator(origin) && !getQuantityComparator(length)) {
            const end = treatmentStepOffsetQuantity(step.end);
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
              display = { ...display, schedule: { ...display.schedule, recurrence: cadence } };
            }
          }
          // Once R6 offsets restrict the active window, a plain R5 formatter
          // cannot safely describe the entire period as the dose cadence.
          // The read-only display copy drops that misleading interpretation.
          if (hasOffsets && display.schedule?.recurrence) {
            const {
              frequency: _frequency,
              frequencyMax: _frequencyMax,
              period: _period,
              periodMax: _periodMax,
              periodUnit: _periodUnit,
              ...rest
            } = display.schedule.recurrence;
            // A structured count owns cadence. Its stale code must not restore
            // the full-period frequency that this offset-only preview omits.
            const structuredCount = _frequency !== undefined || _frequencyMax !== undefined;
            const { code: timingCode, ...withoutCode } = display.schedule;
            const coding = preferredTimingCoding(display.schedule);
            const literalCode = coding !== undefined && !isPreviewTimingCoding(coding);
            const codeAgrees = !(_period === undefined && _periodMax !== undefined) &&
              timingCodeMatchesRecurrence(display.schedule.recurrence,
                coding?.code ?? timingCode?.text);
            const independentText = clause.schedule?.timingTextIsLiteral ? clause.schedule.timingText
              : independentTimingText(timingCode?.text, display.schedule.recurrence);
            // Select a compatible event from the complete timing before the
            // display view removes cadence. Explicit events/clocks still own it.
            const eventSchedule = timingEventPreviewSchedule(clause.schedule);
            if (eventSchedule !== clause.schedule && eventSchedule?.when)
              rest.anchors = eventSchedule.when;
            display = { ...display, schedule: {
              ...(!literalCode && (structuredCount || !codeAgrees)
                ? { ...withoutCode, ...(independentText ? { code: { text: independentText } } : {}) }
                : display.schedule), recurrence: rest
            } };
          }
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
          // A following action linked to this primary must stay with it,
          // even when another administration shares the same stage.
          const sequence = clause.instructionGraph;
          const primary = sequence?.primaryOwnership?.administrationActionIndex;
          const linked = postInstructions && (component.unresolvedFollowUpDose || primary !== undefined && sequence?.relations?.some(link =>
            link.fromActionIndex === primary && link.kind === AdviceRelation.Then &&
            sequence.actions[link.toActionIndex]?.force === AdviceForce.Sequence));
          // Opaque wording attached to this component has no independent
          // Action that could license moving it past a second administration.
          const localWording = postInstructions && sequence?.primaryAdministrationSpan &&
            !sequence.actions.length && sequence.opaqueSpans?.length;
          const localWarning = postInstructions && !cycleInstructions && retainsLocalDirectionOrder(component);
          let deferredDirections: NativePrimaryDirections | undefined =
            postInstructions && !linked && !localWording && !localWarning ? { postInstructions } : component.text ? {} : undefined;
          // The complete medication receives the event before local Then
          // advice or the next independent dose. Never bind a shared stage
          // boundary to just one of several alternative/concurrent members.
          const useLocal = style === "long" && !customFormatter &&
            !!component.amounts?.length && !component.phasePredecessors?.length && !origin &&
            component.onsetDays === undefined && !component.onsetReference && !component.delayMinutes;
          const stageStart = !component.phaseStart && step.administrations.length === 1 && !step.end &&
            step.count === undefined && !step.countUnresolved ? step.start : undefined;
          const boundaryLocale = environment.locale ?? environment.localization?.locale ?? "en";
          // A native course has no FHIR header agreement marker. Its
          // selected per-member syntax already proves this specific span.
          const eventSource=authoredSource??(component.syntax?.clinicalAdjuncts&&component.provenance?.sourceTextAgreed===true?oneOrCourse.instruction:undefined);
          const localStart = useLocal
            ? localEventCourseWording(component.phaseStart ?? stageStart, true, words, boundaryLocale, component, eventSource) : undefined;
          const localEnd = useLocal
            ? localEventCourseWording(component.phaseEnd, false, words, boundaryLocale, component, eventSource) : undefined;
          // A civil window on the medication must not be printed before a
          // separate earlier instruction in its graph. Realize it directly on
          // the one positively addressed prescription, before advice is joined.
          const hasLeadingAction = sequence?.primaryAdministrationSpan && sequence.actions.some((a, i) =>
            i !== primary && !a.modality && a.span && a.span.end <= sequence.primaryAdministrationSpan!.start);
          if (numberedDisplay && style === "long" && !localStart && !localEnd && hasLeadingAction &&
              component.amounts?.length && !origin && !component.delayMinutes && !component.phasePredecessors?.length &&
              (component.onsetDays === undefined || component.onsetDays === startDays) &&
              (!component.onsetReference || component.onsetReference === "treatment-day-start") &&
              !component.phaseStart && !component.phaseEnd && step.administrations.length === 1 &&
              step.start?.anchor === "treatment-day-start" && (!step.end || step.end.anchor === "treatment-day-start") &&
              startDays !== undefined && (endDays === undefined && !step.end || endDays !== undefined && endDays > startDays) && words.onTreatmentDays) {
            (deferredDirections ??= {}).courseEvent = endDays === undefined ? words.fromDay(startDays + 1) : words.onTreatmentDays(startDays + 1, endDays);
            carriedStageStart = true;
            if (simpleOpening) simpleOpening.day = startDays + 1;
          }
          if (localStart || localEnd) {
            (deferredDirections ??= {}).courseEvent = [localStart,localEnd].filter(Boolean).join(" ");
            if (stageStart && localStart) carriedStageStart = true;
          }
          const expressions: string[] = [];
          if (hasOffsets && repeat) {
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
          let primaryRateLabelled = false;
          let pairedRate: { label: string; text: string } | undefined;
          for (let amountIndex = 0; amountIndex < (component.amounts?.length ?? 0); amountIndex++) {
            const amount = component.amounts![amountIndex];
            const beforeRate = expressions.length;
            // A selected primary amount's role is already in its primary directions.
            const roleAlreadyCovered = amountIndex === 0 && primaryAdministrationAmount(component) === amount;
            // Only a single supplied dose and its own rate share the role.
            // A method, another amount, a carrier or a warning is independent.
            const role = amount.role;
            let label: string | undefined;
            if (role && component.amounts?.length === 1 && (amount.quantity || amount.range) &&
                (amount.rate || amount.rateRatio || amount.rateRange) && !clause.instructionGraph?.primaryAdministrationSpan &&
                (roleAlreadyCovered || !role.coding?.length)) {
              const selected = suppliedAmountRoleWording(role, environment.locale, words) ??
                (role.text?.trim() || defaultAmountRoleWording(role));
              const ordered = role.coding?.find(c => standardAmountRoleCode(c) === "ordered");
              label = ordered ? independentAmountRoleText(role, ordered, selected, words) : selected;
            }
            const rateLabel = (kind: "rate" | "rateRange") => label
              ? kind === "rate" ? words.rateLabel : words.rateRangeLabel
              : amountLabel(amount, kind, words, environment.locale, roleAlreadyCovered);
            // Native R6 Quantity comparators are absent from R5 SimpleQuantity.
            // Keep their actual amount visible in source-less R6 suggestions,
            // without introducing invalid R5 dose/rate choices.
            const unit = rateUnitText(amount.rate, environment.locale);
            if (amount.rate && (amount.rate.value !== undefined || unit)) {
              const rate = amount.rate;
              expressions.push(
                rateLabel("rate") +
                  (rate.value === undefined
                    ? words.unspecified
                    : (getQuantityComparator(rate) ?? "") + rate.value) +
                  (unit ? " " + unit : "")
              );
            }
            const numerator = amount.rateRatio?.numerator;
            const denominator = amount.rateRatio?.denominator;
            const numeratorUnit = rateUnitText(numerator, environment.locale);
            const denominatorUnit = rateUnitText(denominator, environment.locale);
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
                rateLabel("rate") +
                  numeratorValue +
                  (numeratorUnit ? " " + numeratorUnit : "") +
                  (carrierMaterial ? " " + carrierMaterial : "") +
                  (hasDenominator
                    ? " / " + denominatorValue + (denominatorUnit ? " " + denominatorUnit : "")
                    : "")
              );
            }
            const rateRange = amount.rateRange && rateRangePreview(amount.rateRange, environment.locale);
            if (rateRange) expressions.push(rateLabel("rateRange") + rateRange);
            if (label && expressions.length > beforeRate) {
              pairedRate = { label, text: joinGeneratedClauses(expressions.splice(beforeRate)) };
              primaryRateLabelled = true;
            }
            if (amount.expression)
              expressions.push(amountLabel(amount, "dose", words, environment.locale, roleAlreadyCovered, true) +
                unevaluatedExpressionText(amount.expression, "dose", words, environment.locale));
            if (amount.rateExpression)
              expressions.push(amountLabel(amount, "rate", words, environment.locale, roleAlreadyCovered, true) +
                unevaluatedExpressionText(amount.rateExpression, "rate", words, environment.locale));
            if (roleAlreadyCovered && expressions.length > beforeRate) primaryRateLabelled = true;
          }
          if (component.carrierVolume) {
            const carrier = component.carrierVolume, unit = measureUnitTranslation(carrier, environment.locale) ?? carrier.unit ?? carrier.code;
            expressions.push(words.carrierVolumeLabel +
              (carrier.value === undefined ? words.unspecified : (getQuantityComparator(carrier) ?? "") + carrier.value) +
              (unit ? " " + unit : "") + (component.carrierMaterial ? " " + component.carrierMaterial : ""));
          }
          if (component.predicate && expressions.length && administrationHasAmountFacts(component)) {
            (deferredDirections ??= {}).current = joinGeneratedClauses(expressions);
            expressions.length = 0;
          }

          if (sourceAllowance && sharedLabel !== undefined && !customFormatter && display.schedule?.recurrence) {
            // The label states this original finite allowance once across cuts.
            // Keep every phase component and all original callback/source facts.
            const { count: _count, countMax: _countMax, ...recurrence } = display.schedule.recurrence;
            display = { ...display, schedule: { ...display.schedule, recurrence } };
          }
          let displayClause = display === component ? clause : undefined;
          if (displayClause && component.phaseEnd && style === "long" && !customFormatter &&
              options?.realizationMode !== "roundtrip" && !options?.i18n)
            displayClause = withEndResultCovered(displayClause, component.phaseEnd);
          // A warning already displayed on an unconditional member is
          // visible on every path. An alternative may read that history
          // but its own warnings cannot suppress a sibling or later dose.
          let warnings: Set<string> | undefined = displayedWarnings;
          if (component.choice && warnings) {
            const shared = warnings;
            warnings = undefined;
            if (shared.size) for (const action of clause.instructionGraph?.actions ?? []) {
              const id = authoredWarningOccurrence(action);
              if (id !== undefined && shared.has(id)) (warnings ??= new Set<string>()).add(id);
            }
          }
          const recognized = formatCanonicalBaseNative(
            display,
            style,
            hasOffsets ? { ...options, includeTimesPerDaySummary: false } : options,
            displayClause,
            environment,
            component,
            authored,
            deferredDirections,
            (sharedLabel !== undefined || sharedCountAlreadyDisplayed) && !customFormatter,
            warnings,
            primaryRateLabelled,
            pairedRate
          );
          let body = joinGeneratedClauses([recognized, ...expressions].filter(Boolean));
          if (deferredDirections?.text)
            body = words.withAuthoredDirections(body.replace(/\.\s*$/u, ""), deferredDirections.text);
          if (numberedDisplay && !origin && !localStart && !localEnd && !component.delayMinutes &&
              !component.qualifiedDelay && !component.phasePredecessors?.length && !component.cycleDays &&
              (!component.phaseStart || component.phaseStart.anchor === "treatment-day-start") &&
              (!component.phaseEnd || component.phaseEnd.anchor === "treatment-day-start")) {
            const opening = component.phaseStart ? treatmentStepOffsetDays(component.phaseStart) : sharedNumberedStart;
            const closing = treatmentStepOffsetDays(component.phaseEnd);
            if (opening === undefined && !step.start && !step.end && !component.phaseStart && closing !== undefined && closing > 0)
              return body.replace(/([.。]?)$/u, (_ending, punctuation: string) => " " + words.throughDay(closing, true) + punctuation);
            if (opening !== undefined && (closing !== undefined && closing > opening || !component.phaseEnd && sharedNumberedStart !== undefined)) {
              if (sharedNumberedStart !== undefined && opening === sharedNumberedStart) renderedNumberedStarts++;
              return (closing === undefined ? words.fromDay(opening + 1) : words.dayRange(opening + 1, closing)) + ": " + body;
            }
          }
          let memberTiming = component.phasePredecessors?.length && !component.phaseStart && !origin
            ? words.afterPreviousPhase : undefined;
          let memberStartPoint: string | undefined, memberEndPoint: string | undefined;
          if (component.phaseStart && !localStart) {
            const boundary = component.phaseStart;
            const quantity = treatmentStepOffsetQuantity(boundary);
            const days = boundary.anchor === "treatment-day-start" ? exactCourseDays(quantity) : undefined;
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
          if (acceptsIndependentOnset(component.phaseStart) &&
              (component.onsetReference || component.onsetDays !== undefined)) {
            const anchor = component.onsetReference ?? "treatment-start";
            const shared = step.start?.anchor === anchor &&
              (component.onsetDays === undefined ? !step.start.displacement && !step.start.displacementRange
                : exactCourseDays(step.start.displacement) === component.onsetDays);
            if (!shared) {
              const displacement = component.onsetDays === undefined ? undefined : { value: component.onsetDays, unit: "d" };
              const onset = boundaryEventText({ anchor, displacement }, words, cycleStart, boundaryLocale) ??
                courseBoundaryPoint(displacement, anchor, words, cycleStart, boundaryLocale);
              if (onset) memberTiming = memberTiming ? onset + "; " + memberTiming : onset;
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
          if (component.phaseEnd && !localEnd) {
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
          // Only the actual long-form renderer can establish that a single
          // stage's finite window was already stated on each concurrent dose.
          if (sameWindow && style === "long" && body && !memberTiming && !component.choice && !component.delayMinutes &&
              !component.qualifiedDelay && !component.anchoredLength && !component.phasePredecessors?.length &&
              !component.onsetReference && component.onsetDays === undefined && !component.cycleDays &&
              !hasOffsets && !component.schedule?.explicitEvents?.length && display.schedule?.recurrence?.courseLength === length)
            renderedWindowMembers++;
          return memberTiming ? memberTiming + ": " + body : body;
        };
        const rendered = formatCanonicalClause(clause, style, environment.localization, options, nativeDefault);
        // A complete procedure can have no abbreviated dose or schedule.
        // Keep its selected instruction in the choice. A supplied clause
        // formatter controls its own output, including an empty string.
        const text = style === "short" && !customFormatter && component.choice &&
          !rendered.trim() && clause.instructionGraph?.actions.length
          ? nativeDefault("long") : rendered;
        const stop=opaqueSentenceEnds?.get(component);
        const joined=stop&&!/[.!?]$/u.test(text)?text+stop:text;
        return sharedLabel === undefined ? joined : "(" + sharedLabel + ") " + joined;
      },
      (member) => member.choice,
      words,
      // A following phase owns all its affirmative administrations. A plain
      // sentence separator would present its second member as an independent
      // regimen, potentially starting it on the order day instead.
      options?.separator ?? ((!!step.start||contextualSequence && index>0) && options?.realizationMode==="normalized" &&
        step.administrations.length>1 && step.administrations.every(a=>a.amounts?.length&&!a.choice&&!a.predicate)
        ? words.allSeparator : undefined),
      labels,
      (member) => {
        const recurrence = member.schedule?.recurrence, shared = recurrence?.sharedCount;
        // The selected daily PRN frequency is itself a shared allowance.
        // Its clock and choice daughters need one outer limits caption even
        // without a finite course count. Other identity-only groups stay plain.
        const frequency = recurrence?.frequencyMax ?? recurrence?.frequency;
        const sharedDailyPrn = member.asNeeded && frequency !== undefined && frequency > 0 &&
          recurrence?.period === 1 && recurrence.periodUnit === FhirPeriodUnit.Day;
        if (shared?.sameAdministration && shared.count === undefined && shared.countMax === undefined &&
            !recurrence?.occurrenceCap && !member.limits?.length &&
            (customFormatter || !sharedDailyPrn)) return !customFormatter&&style==="long"&&options?.realizationMode==="normalized" ? {...shared,naturalOnly:true as const}:undefined;
        return shared && stageSharedLabels?.has(shared.groupId) ? undefined : shared;
      },
      customFormatter,
      environment.localization,
      style === "long" ? (member, text) => {
        // Preserve the literal sentence already emitted from this supplied
        // patient field; this comparison changes punctuation only.
        const patient = getPrimitiveTranslation(member.provenance?.data._patientInstruction as FhirR6PrimitiveElement | undefined,
          environment.locale) ?? member.patientInstruction;
        return Boolean(opaqueSentenceEnds?.has(member) || patient?.trim() && text.endsWith(patient.trim()) ||
          (beforeAuthoredSentence?.has(member) || postInstructions && !cycleInstructions && retainsLocalDirectionOrder(member)) &&
            /[.!?]$/u.test(text));
      } : undefined,
      deferAdvice ? member => {
        // A conjunction inside one selectable clause belongs to that arm.
        // Enclose it at the choice level, just as for several jointly
        // authored components or a warning. No parsing of rendered words.
        const r=member.schedule?.recurrence;
        if ((r?.clocks?.length??0)>1 || (r?.anchors?.length??0)>1 ||
            (r?.dayOfWeek?.length??0)>1) return true;
        const graph = member.syntax?.instructionGraph;
        if (!graph?.primaryAdministrationSpan) return false;
        let clause: CanonicalSigClause | undefined;
        return graph.actions.some((action, i) => i !== graph.primaryOwnership?.administrationActionIndex &&
          authoredWarningOccurrence(action) !== undefined &&
          !(action.args[0]?.quantity && canonicalWithholdingOccurrence(graph, i,
            clause ??= compiled?.get(member) ?? clauseForAdministration(member, options))));

      } : undefined,
      !customFormatter&&style==="long"&&options?.realizationMode==="normalized" ? group=>sharedPositionWording(group,options,environment) : undefined
    );
    if (!cycleInstructions && postInstructions?.length) rendered = [rendered, ...postInstructions].filter(Boolean).join(" ");
    if (localAllowance?.sharedPreambles.length)
      rendered = localAllowance.sharedPreambles.join(" ") + " " + rendered;
    const membersStateOpening = renderedNumberedStarts > 0 && renderedNumberedStarts === step.administrations.length;
    if (membersStateOpening && simpleOpening && sharedNumberedStart !== undefined) simpleOpening.day = sharedNumberedStart + 1;
    const scoped = formatStageScope(rendered, oneOrCourse, index, windows[index], style, environment,
      cycleStart, customFormatter, contextualSequence, carriedStageStart || membersStateOpening ||
        renderedWindowMembers === step.administrations.length && renderedWindowMembers > 0, simpleOpening);
    if (scoped) stages.push(contextualSequence && stages.length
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
  for (const pause of pauses) {
    if (pause.start === 0 && gapAnchor === "treatment-day-start" && simpleOpening?.day === pause.end + 1) continue;
    stages.push(pauseText(pause, gapAnchor));
  }
  for (const [groupId, branches] of labels) {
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
  const repetition = formatCourseRepetition(oneOrCourse, words, pauseDays, environment.locale);
  if (repetition) stages.push(repetition);
  if (cycleInstructions?.length) stages.push(...cycleInstructions);
  // A selection prompt identifies the following directions. Phase order
  // begins with the first actual stage unless a custom separator is supplied.
  if (choiceCount && options?.separator === undefined)
    sharedPreambles.push(stages.splice(0, choiceCount).join(" "));
  const rendered = [...sharedPreambles, stages.join(contextualSequence ? "" : options?.separator ??
    (hasTimedStages || oneOrCourse.cycleInterval || oneOrCourse.cycleCount !== undefined || oneOrCourse.cycleCountUnresolved
      ? " " : words.stageSeparator))].join(" ");
  const current = oneOrCourse.safety
    ? appendDoseLimits(rendered, oneOrCourse.safety.limits, style, environment, "course", courseAction(environment.locale), customFormatter)
    : rendered;
  if (headerDirections && authored && authored.text === (oneOrCourse.instruction ?? "")) authored.rendered = true;
  return headerDirections ? words.withAuthoredDirections(current, headerDirections) : current;
}
