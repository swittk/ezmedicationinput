import {
  FIXED_TIMING_PERIOD_SECONDS, compactIntervalParts, INTERVAL_UNIT_TOKENS_DATA,
  DOSE_TARGET_DAYPART_CLOCK_RANGES, DOSE_TARGET_EVENT_MEMBERS, clockHourInRange,
  timingCodeForDailyFrequency, mapIntervalUnit, normalizePeriodValue, normalizePeriodRange
} from "./timing-period";
import type { CanonicalRecurrence } from "./canonical/course";
import type { CanonicalClinicalAdjuncts, CanonicalScheduleExpr, FormatOptions } from "./types";
import { EventTiming, FhirDayOfWeek, FhirPeriodUnit, type ParseOptions } from "./types";
import { TIMING_ABBREVIATIONS } from "./maps";
import { FHIR_GTS_TIMING_CODES, FHIR_GTS_TIMING_SYSTEM, SIG_TIMING_SHORTHAND_SYSTEM,
  hasStandardTimingSystem, isStandardTimingCoding, type TimingCodingIdentity } from "./timing-coding";
export { FHIR_GTS_TIMING_CODES, FHIR_GTS_TIMING_SYSTEM, SIG_TIMING_SHORTHAND_SYSTEM,
  hasStandardTimingSystem, isStandardTimingCoding } from "./timing-coding";
import { equalStructuredValues } from "./stable-structure";
import { normalizeClock, parseClockParts } from "./civil-clock";

/** The Event names on a broad daypart are its declared Clock-domain family.
 * An additional Event qualifier or another range is a different target. */
export function singleClockTargetDomain(target: NonNullable<CanonicalClinicalAdjuncts["conditionTarget"]>): boolean {
  if (target.clockRanges?.length !== 1) return false;
  if (!target.when?.length) return true;
  for (const [event, range] of DOSE_TARGET_DAYPART_CLOCK_RANGES) {
    if (!equalStructuredValues(range, target.clockRanges[0])) continue;
    const family = DOSE_TARGET_EVENT_MEMBERS.get(event);
    if (family ? equalStructuredValues(family, target.when)
      : target.when.length === 1 && target.when[0] === event) return true;
  }
  return false;
}

/** A measured weekday prohibition can select one exact clock, without
 * an additional Event, Site, offset or unresolved interval. */
export function measuredWeekdayPoint(target: NonNullable<CanonicalClinicalAdjuncts["conditionTarget"]>): boolean {
  return !!target.excludedWeekdays?.length && measuredClockPoint(target);
}

type ClockTarget = NonNullable<CanonicalClinicalAdjuncts["conditionTarget"]>;

export function measuredClockPoint(target: ClockTarget): boolean {
  return !!target.dose && target.timeOfDay?.length === 1 &&
    !target.clockWindow && !target.clockLimit && !target.incompleteClockWindow &&
    !target.when && !target.clockRanges && !target.quantifier && !target.site &&
    !target.members && !target.hasUnconsumedSource && !target.durationBounded && !target.excludedDates &&
    target.offset === undefined && target.offsetMin === undefined && target.offsetMax === undefined;
}

/** A weekday restriction and an independent condition can each select
 * a clock on the same dose. The weekday can also have its own guard. */
export function separateClockRestrictions(members: readonly ClockTarget[]): boolean {
  if (members.length !== 2 || !members.every(measuredClockPoint)) return false;
  const first = members[0], second = members[1];
  if (!equalStructuredValues(first.dose, second.dose)) return false;
  return !!first.excludedWeekdays?.length && !second.excludedWeekdays && !!second.condition ||
    !!second.excludedWeekdays?.length && !first.excludedWeekdays && !!first.condition;
}

/** The selected nominal can restrict existing clocks without creating a Time. */
export function targetSelectsClock(
  target: NonNullable<CanonicalClinicalAdjuncts["conditionTarget"]>, clock: string
): boolean {
  const hour = Number(clock.slice(0, 2)) + Number(clock.slice(3, 5)) / 60;
  const window = target.clockWindow;
  if (window) {
    const point = normalizeClock(clock), start = normalizeClock(window.start), end = normalizeClock(window.end);
    const after = point >= start, before = point < end || window.endInclusive && point === end;
    if (start === end || !(start < end ? after && before : after || before)) return false;
  }
  return (!target.timeOfDay?.length || target.timeOfDay.indexOf(clock) >= 0) &&
    (!target.clockRanges?.length || target.clockRanges.some(range => clockHourInRange(hour, range)));
}

/** Resolve authored event-relative offsets without changing their stored sign. */
export function signedTimingEventOffset(code: string, offset: number): number {
  return code === EventTiming["Before Meal"] || code === EventTiming["Before Breakfast"] ||
    code === EventTiming["Before Lunch"] || code === EventTiming["Before Dinner"] ||
    code === EventTiming["Before Sleep"] ? -offset : offset;
}

/** Standard event meanings that already supply a before/after relation. */
export function timingEventHasDirectionalRelation(code: string): boolean {
  return signedTimingEventOffset(code, 1) < 0 ||
    code === EventTiming["After Meal"] || code === EventTiming["After Breakfast"] ||
    code === EventTiming["After Lunch"] || code === EventTiming["After Dinner"] ||
    code === EventTiming.Wake || code === EventTiming["After Sleep"];
}

/** Existing compact interval vocabulary applies to text and systemless codes. */
export function isCompactIntervalTimingCode(code: string): boolean {
  const interval = compactIntervalParts(code);
  return Boolean(interval && INTERVAL_UNIT_TOKENS_DATA.has(interval.unitSurface));
}

/** Existing clinical preview abbreviations include shorthand such as QHS
 * that is not emitted as a standard FHIR code. Foreign systems stay opaque. */
export function isPreviewTimingCoding(coding: TimingCodingIdentity | undefined): boolean {
  return Boolean(coding?.code && (hasStandardTimingSystem(coding) ||
      coding.system === SIG_TIMING_SHORTHAND_SYSTEM) &&
    (FHIR_GTS_TIMING_CODES.has(coding.code.toUpperCase()) || TIMING_ABBREVIATIONS[coding.code.toLowerCase()] ||
      isCompactIntervalTimingCode(coding.code)));
}

/** Prefer an understood cadence over a local translation without changing
 * either coding or its authored order. Local-only concepts keep their first code. */
export function preferredTimingCoding<T extends { system?: string; code?: string }>(
  timing: { code?: { coding?: readonly T[] } },
  includePreview = false
): T | undefined {
  let fallback: T | undefined;
  let preview: T | undefined;
  let systemless: T | undefined;
  for (const coding of timing.code?.coding ?? []) {
    if (!coding.code) continue;
    if (isStandardTimingCoding(coding)) {
      if (coding.system === FHIR_GTS_TIMING_SYSTEM) return coding;
      if (systemless === undefined) systemless = coding;
    }
    if (includePreview && preview === undefined && isPreviewTimingCoding(coding)) preview = coding;
    if (fallback === undefined) fallback = coding;
  }
  return systemless ?? preview ?? fallback;
}

/** Display-only coding is authored text, never an executable cadence. */
export function codeLessTimingDisplay(timing: { code?: { coding?: readonly { code?: string; display?: string }[] } } | undefined): string | undefined {
  for (const coding of timing?.code?.coding ?? []) {
    if (!coding.code && coding.display !== undefined) return coding.display;
  }
  return undefined;
}

/** Preview shorthand does not change execution's standard-code preference. */
export function preferredPreviewTimingCoding<T extends { system?: string; code?: string }>(
  timing: { code?: { coding?: readonly T[] } }
): T | undefined {
  return preferredTimingCoding(timing, true);
}

/** Recognized daily cadence, independent of configured clock realization. */
export const TIMING_CODE_DAILY_FREQUENCIES: Readonly<Record<string, number>> = {
  QD: 1, QOD: 0.5, AM: 1, PM: 1, BID: 2, TID: 3, QID: 4
};

type DailyClockCadence = Pick<CanonicalRecurrence, "frequency" | "frequencyMax" | "period" | "periodMax" |
  "periodUnit" | "weekdayOrdinal" | "activityTiming" | "clockWindow" | "eventWindow" |
  "offset" | "offsetMin" | "offsetMax" | "clockQualifier">;

// Use the clock reader's civil millisecond precision for position counts.
// Keep the original fractional strings in the supplied schedule.
export function dailyClockPositions(clocks: readonly string[]): Set<number> | undefined {
  const positions = new Set<number>();
  for (const clock of clocks) {
    try {
      const { hour, minute, second, milliseconds } = parseClockParts(normalizeClock(clock));
      positions.add(((hour * 60 + minute) * 60 + second) * 1000 + milliseconds);
    } catch {
      return undefined; // Leave invalid-clock diagnostics to execution.
    }
  }
  return positions;
}

/** Numeric comparison only. A daily default can also apply to every clock,
 * so the positions by themselves do not prove a conflict. A weekday
 * filter selects eligible days without dividing the count among them. */
function excessDailyClockPositions(
  repeat: DailyClockCadence, clocks: readonly string[] | undefined,
  events: readonly EventTiming[] | undefined, monthDays: readonly number[] | undefined
): boolean {
  const count = repeat.frequency;
  if (!clocks || count === undefined || clocks.length <= count ||
      repeat.period !== 1 || repeat.periodUnit !== FhirPeriodUnit.Day ||
      repeat.frequencyMax !== undefined || repeat.periodMax !== undefined ||
      events?.length || monthDays?.length || repeat.weekdayOrdinal !== undefined ||
      repeat.activityTiming?.length || repeat.clockWindow || repeat.eventWindow ||
      repeat.offset !== undefined || repeat.offsetMin !== undefined || repeat.offsetMax !== undefined) return false;
  return (dailyClockPositions(clocks)?.size ?? 0) > count;
}

/** Only a separately stated exact cadence can conflict with its required
 * clock positions. Opaque codes and configured defaults cannot certify it. */
export function dailyClockCountConflict(
  repeat: DailyClockCadence, code: string | undefined, clocks: readonly string[] | undefined,
  events: readonly EventTiming[] | undefined, monthDays: readonly number[] | undefined
): boolean {
  return !!code && repeat.frequency !== undefined && timingCodeForDailyFrequency(repeat.frequency) === code.toUpperCase() &&
    excessDailyClockPositions(repeat, clocks, events, monthDays);
}

/** A registered exact count can constrain the combined positions.
 * A daily period by itself can apply once at every position. */
export function dailyEventCountLimit(
  repeat: DailyClockCadence, code: string | undefined, events: readonly EventTiming[],
  clocks?: readonly string[]
): number | undefined {
  const count = repeat.frequency;
  if (!events.length || !count || events.length + (clocks?.length ?? 0) <= count || !code ||
      repeat.period !== 1 || repeat.periodUnit !== FhirPeriodUnit.Day ||
      repeat.frequencyMax !== undefined || repeat.periodMax !== undefined ||
      repeat.clockWindow || repeat.eventWindow || repeat.activityTiming?.length ||
      timingCodeForDailyFrequency(count) !== code.toUpperCase()) return;
  return count;
}

/** A daily period can apply independently at each named event. Only a
 * separately stated count can disagree with those positions. Count the
 * actual selected daily anchors, never expand a generic meal. */
export function dailyEventCountConflict(
  repeat: DailyClockCadence, code: string | undefined, events: readonly EventTiming[] | undefined,
  clocks?: readonly string[], resolve?: (event: EventTiming) => string | undefined
): boolean {
  const count = events && dailyEventCountLimit(repeat, code, events, clocks);
  if (!events || !count) return false;
  const positions = new Set<EventTiming>();
  for (const event of events) {
    if (!INFERABLE_DAILY_EVENT_TIMINGS.has(event)) continue;
    positions.add(event);
  }
  // Execution can establish that a daypart and its corresponding meal
  // describe one instant. Before/after and unrelated events stay distinct.
  const unshifted = !repeat.clockQualifier && repeat.offset === undefined &&
    repeat.offsetMin === undefined && repeat.offsetMax === undefined && repeat.weekdayOrdinal === undefined;
  let shared = false;
  if (resolve && unshifted && positions.size > 1) {
    for (const meal of positions) {
      if (!isSpecificMealTimingEvent(meal)) continue;
      const range = dailyEventClockRange(meal);
      if (!range) continue;
      for (const part of positions) {
        // Two different meal relations are independent, even if a
        // clinic assigns the same clock to both. A corresponding daypart
        // (including noon for lunch) can instead name that very position.
        if (isSpecificMealTimingEvent(part)) continue;
        const family = DOSE_TARGET_EVENT_MEMBERS.get(part);
        if (!(family && family.indexOf(meal) >= 0) &&
            !(MEAL_TIMING_DETAILS[meal]?.relation === "with" && DOSE_TARGET_DAYPART_CLOCK_RANGES.get(part) === range)) continue;
        const clock = resolve(meal), other = resolve(part);
        if (clock && other && dailyClockPositions([clock, other])?.size === 1 &&
            clockHourInRange(Number(clock.split(":")[0]), range)) {
          positions.delete(part);
          shared = true;
        }
      }
    }
  }
  if (positions.size > count) return true;
  // A clock can specify a named event. Only the events outside all
  // selected clocks' dayparts prove additional positions. A measured
  // displacement or an explicit qualifier precludes that inference.
  if (!clocks?.length || !unshifted || !positions.size) return false;
  const times = dailyClockPositions(clocks);
  if (!times) return false;
  let required = times.size;
  for (const event of positions) {
    const range = dailyEventClockRange(event);
    if (!range) continue;
    // A single qualifying clock can specify a meal. Alongside a list
    // of independent clocks, compare its actual configured or fallback time.
    if (resolve && isSpecificMealTimingEvent(event) && (shared || times.size > 1)) {
      const at = resolve(event);
      const point = at && dailyClockPositions([at]);
      if (point) {
        for (const time of point) if (!times.has(time) ||
            !clockHourInRange(Math.floor(time / 3600000), range)) required++;
        continue;
      }
    }
    let overlaps = false;
    for (const time of times) {
      if (clockHourInRange(Math.floor(time / 3600000), range)) { overlaps = true; break; }
    }
    if (!overlaps) required++;
  }
  return required > count;
}

/** A text-only abbreviation or a local default-clock key cannot assert
 * a second frequency. Preserve the explicit repeat and independent wording
 * on this display clause, leaving the supplied Timing intact. */
export function preserveClockLabel(
  schedule: CanonicalScheduleExpr | undefined, coding: TimingCodingIdentity | undefined,
  text: string | undefined
): void {
  if (coding && coding.system !== SIG_TIMING_SHORTHAND_SYSTEM) {
    // Retain the code identity before its display form loses the system.
    // For example, standard AM contributes a cadence as well as an anchor.
    if (schedule && coding.code && isStandardTimingCoding(coding) &&
        conflictingDailyCadence(coding.code, schedule, true))
      schedule.independentCadenceConflict = coding.code;
    return;
  }
  const label = coding ? coding.code : text;
  if (label === undefined || !schedule) return;
  if (!coding && schedule.frequency === 1 && !schedule.calendarEvents?.length &&
      excessDailyClockPositions(schedule, schedule.timeOfDay, schedule.when, schedule.dayOfMonth)) {
    schedule.timingCode = undefined;
    schedule.timingText = label;
    schedule.timingTextIsLiteral = true;
  } else if (schedule.timingCode === label && conflictingDailyCadence(label, schedule) &&
      !timingPreviewDescriptor(label)?.when?.length) {
    schedule.timingCode = undefined;
    if (schedule.timingText === label) schedule.timingText = undefined;
  }
}

/** Exact standard elapsed intervals, separate from daily clock codes and
 * language-specific SIG abbreviation recognition. */
export const TIMING_CODE_HOURLY_PERIODS: Readonly<Record<string, number>> = {
  Q1H: 1, Q2H: 2, Q3H: 3, Q4H: 4, Q6H: 6, Q8H: 8
};


/** Exact grouping on treatment days within a whole civil-day interval.
 * Preview and execution retain their own behavior outside this shared scope. */
export function isExactTreatmentDayCadence(
  repeat: { frequency?: number; frequencyMax?: number; period?: number; periodMax?: number; periodUnit?: string }
): boolean {
  const { frequency, frequencyMax, period, periodMax, periodUnit } = repeat;
  return periodUnit === FhirPeriodUnit.Day &&
    frequency !== undefined && Number.isInteger(frequency) && frequency > 0 &&
    period !== undefined && Number.isInteger(period) && period > 1 &&
    (frequencyMax === undefined || frequencyMax === frequency) &&
    (periodMax === undefined || periodMax === period);
}

/** One exact cadence comparison for execution and clinical preview. */
export function matchesDailyCodeCadence(
  daily: number, repeat: { frequency?: number; period?: number; periodUnit?: string }
): boolean {
  const seconds = repeat.periodUnit ? FIXED_TIMING_PERIOD_SECONDS[repeat.periodUnit] : undefined;
  return !!seconds && daily * repeat.period! * seconds === repeat.frequency! * 86400;
}

// Exact hourly intervals contribute a rate for consistency checks only.
// They cannot select a clock map on behalf of a daily abbreviation.
export function timingCodeFrequency(value: string, includeIntervals: boolean): number | undefined {
  const code = value.toUpperCase();
  const daily = TIMING_CODE_DAILY_FREQUENCIES[code];
  if (daily !== undefined || !includeIntervals) return daily;
  const hours = TIMING_CODE_HOURLY_PERIODS[code];
  return hours === undefined ? undefined : 24 / hours;
}

/** A compact two-code display is safe only when its registered spellings
 * still express the current independent structured code AND repeat. A stale
 * or edited text cannot replace either structured operand. */
export function agreedCadencePairText(s:CanonicalScheduleExpr):string|undefined{
  if(!s.timingText || !s.independentCadenceConflict || s.period!==1 || s.periodUnit!=="d" ||
      s.frequency===undefined || s.frequencyMax!==undefined || s.periodMax!==undefined)return;
  const pair=s.timingText.trim().split(/\s+/u),right=timingCodeForDailyFrequency(s.frequency);
  if(pair.length!==2||!right||right===s.independentCadenceConflict)return;
  const first=timingPreviewDescriptor(pair[0])?.code,second=timingPreviewDescriptor(pair[1])?.code;
  if(!first||!second||first===second||!TIMING_CODE_DAILY_FREQUENCIES[first]||!TIMING_CODE_DAILY_FREQUENCIES[second])return;
  // CodeableConcept.text can still display the old pair following a
  // structured edit. Retain only spellings that still match each operand.
  return (first===s.independentCadenceConflict?pair[0]:s.independentCadenceConflict)+" "+(second===right?pair[1]:right);
}

/** Two independently specified exact cadences can be proven disjoint
 * without resolving clinical clocks, calendar months or variable bounds. */
export function conflictingDailyCadence(
  code: string | undefined,
  repeat: Pick<CanonicalRecurrence, "frequency" | "period" | "periodUnit" | "frequencyMax" | "periodMax">,
  includeIntervals = false
): boolean {
  const daily = code && timingCodeFrequency(code, includeIntervals);
  return Boolean(daily && repeat.frequency && repeat.frequency > 0 && Number.isFinite(repeat.frequency) &&
    repeat.period && repeat.period > 0 && Number.isFinite(repeat.period) && repeat.periodUnit &&
    FIXED_TIMING_PERIOD_SECONDS[repeat.periodUnit] && repeat.frequencyMax === undefined &&
    repeat.periodMax === undefined && !matchesDailyCodeCadence(daily, repeat));
}

/** Whether a known daily cadence fits an authored frequency/period range.
 * Execution retains validation and clock selection; preview uses this same
 * intersection without resolving or replacing either authored endpoint. */
export function dailyCodeFitsRecurrenceRange(
  daily: number,
  repeat: { frequency?: number; frequencyMax?: number; period?: number; periodMax?: number; periodUnit?: string }
): boolean {
  if (repeat.frequencyMax === undefined && repeat.periodMax === undefined) return false;
  const seconds = repeat.periodUnit ? FIXED_TIMING_PERIOD_SECONDS[repeat.periodUnit] : undefined;
  if (!seconds || repeat.period === undefined) return false;
  const minimum = Math.max(repeat.frequency ?? 1, Math.ceil(daily * repeat.period * seconds / 86400));
  const maximum = Math.min(repeat.frequencyMax ?? repeat.frequency ?? 1,
    Math.floor(daily * (repeat.periodMax ?? repeat.period) * seconds / 86400));
  return minimum <= maximum;
}

/** Standard coding has its own clinical meaning; free SIG shorthand stays lexical. */
export function timingCodeMeaning(coding: { system?: string; code?: string } | undefined): string | undefined {
  if (coding?.system === FHIR_GTS_TIMING_SYSTEM) {
    if (coding.code === "AM") return EventTiming.Morning;
    if (coding.code === "PM") return EventTiming.Afternoon;
  }
  return coding?.code;
}

export interface DerivedTimingCode {
  derivedTimingCode: string;
  derivedTimingRepeat: string;
}
type NumericCadence = Pick<CanonicalRecurrence, "frequency" | "frequencyMax" | "period" | "periodMax"> & { periodUnit?: string };
type CadenceConcept = NonNullable<import("./canonical/course").CanonicalTiming["code"]>;

/** The exact code Element has a separate baseline from the five numeric
 * cadence fields. Dose, safety and unrelated timing edits cannot own it. */
export function timingCodeFingerprint(code: CadenceConcept | undefined): string | undefined {
  if (!code || code.coding?.length !== 1 ||
      Object.keys(code).some(key => key !== "coding" && key !== "text")) return undefined;
  const coding = code.coding[0];
  if (Object.keys(coding).some(key => key !== "code" && key !== "system")) return undefined;
  const daily = coding.code === undefined ? undefined : TIMING_CODE_DAILY_FREQUENCIES[coding.code];
  const selected = daily === undefined ? undefined : timingCodeForDailyFrequency(daily);
  if (!selected || coding.code !== selected || coding.system !== FHIR_GTS_TIMING_SYSTEM ||
      code.text !== undefined && code.text !== selected) return undefined;
  // The accepted proof has eight identities: four stock codes, with or
  // without the same text. Keep their existing primitive baseline bytes.
  const text = code.text === undefined ? "null" : '"' + selected + '"';
  return 'cadence-code-v1:[' + text + ',"' + FHIR_GTS_TIMING_SYSTEM + '","' + selected + '"]';
}
export function numericCadenceFingerprint(repeat: NumericCadence | undefined): string | undefined {
  // Only these four exact daily recurrences can be selected derivations.
  // Any other current recurrence is a nonmatch for the retained baseline.
  if (!repeat || repeat.period !== 1 || repeat.periodUnit !== "d" ||
      repeat.frequencyMax !== undefined || repeat.periodMax !== undefined ||
      repeat.frequency === undefined || !timingCodeForDailyFrequency(repeat.frequency)) return undefined;
  return 'cadence-repeat-v1:["number:' + repeat.frequency +
    '","undefined","number:1","undefined","string:d"]';
}

/** Read only the exact primitive proof forms that the selected producer
 * can emit. An unsupported or incoherent baseline cannot license deletion. */
export function validDerivedTimingCode(proof: Partial<DerivedTimingCode> | undefined): proof is DerivedTimingCode {
  if (!proof?.derivedTimingCode || !proof.derivedTimingRepeat) return false;
  for (const code of Object.keys(TIMING_CODE_DAILY_FREQUENCIES)) {
    const frequency = TIMING_CODE_DAILY_FREQUENCIES[code];
    if (timingCodeForDailyFrequency(frequency) !== code ||
        numericCadenceFingerprint({ frequency, period: 1, periodUnit: "d" }) !== proof.derivedTimingRepeat) continue;
    const concept = { coding: [{ system: FHIR_GTS_TIMING_SYSTEM, code }] };
    return timingCodeFingerprint(concept) === proof.derivedTimingCode ||
      timingCodeFingerprint({ ...concept, text: code }) === proof.derivedTimingCode;
  }
  return false;
}

/** Only the selected producer may certify this derivation. Standard or
 * semantically equal independently supplied code and repeat have no proof. */
export function derivedTimingCode(
  selected: boolean | undefined, code: CadenceConcept | undefined, repeat: NumericCadence | undefined
): DerivedTimingCode | undefined {
  if (!selected || !repeat || repeat.period !== 1 || repeat.periodUnit !== "d" ||
      repeat.frequency === undefined || repeat.frequencyMax !== undefined || repeat.periodMax !== undefined ||
      !code || code.coding?.length !== 1) return undefined;
  const coding = code.coding[0], expected = timingCodeForDailyFrequency(repeat.frequency);
  if (!expected || coding.code !== expected || coding.system !== FHIR_GTS_TIMING_SYSTEM ||
      code.text !== undefined && code.text !== expected ||
      Object.keys(code).some(key => key !== "coding" && key !== "text") ||
      Object.keys(coding).some(key => key !== "code" && key !== "system")) return undefined;
  const identity = timingCodeFingerprint(code), numeric = numericCadenceFingerprint(repeat);
  return identity === undefined || numeric === undefined ? undefined
    : { derivedTimingCode: identity, derivedTimingRepeat: numeric };
}

/** Lossless wire names for the finite selected-derivation proof domain.
 * The canonical proof still contains the exact concept and five primitive
 * baselines. No unsupported or independently supplied cadence gains authority. */
export function encodeDerivedTimingProof(proof: Partial<DerivedTimingCode> | undefined): string | undefined {
  if (!proof?.derivedTimingCode || !proof.derivedTimingRepeat) return undefined;
  for (const code of Object.keys(TIMING_CODE_DAILY_FREQUENCIES)) {
    const frequency = TIMING_CODE_DAILY_FREQUENCIES[code];
    if (timingCodeForDailyFrequency(frequency) !== code ||
        numericCadenceFingerprint({ frequency, period: 1, periodUnit: "d" }) !== proof.derivedTimingRepeat) continue;
    const concept = { coding: [{ system: FHIR_GTS_TIMING_SYSTEM, code }] };
    if (timingCodeFingerprint(concept) === proof.derivedTimingCode) return "v1:" + code;
    if (timingCodeFingerprint({ ...concept, text: code }) === proof.derivedTimingCode) return "v1:" + code + ":text";
  }
  return undefined;
}
export function decodeDerivedTimingProof(value: string | undefined): DerivedTimingCode | undefined {
  if (typeof value !== "string") return undefined;
  const parts = value.split(":");
  if (parts[0] !== "v1" || parts.length !== 2 && parts.length !== 3 ||
      parts.length === 3 && parts[2] !== "text") return undefined;
  const code = parts[1], frequency = TIMING_CODE_DAILY_FREQUENCIES[code];
  if (typeof frequency !== "number" || timingCodeForDailyFrequency(frequency) !== code) return undefined;
  return derivedTimingCode(true, {
    coding: [{ system: FHIR_GTS_TIMING_SYSTEM, code }],
    ...(parts.length === 3 ? { text: code } : {})
  }, { frequency, period: 1, periodUnit: "d" });
}

/** Emit a standard identity only when its complete meaning matches the parsed
 * shorthand. Restricted recurrence retains the established local-code map key. */
export function timingCodingFromSig(
  code: string | undefined, schedule?: CanonicalScheduleExpr
): { system: string; code: string } | undefined {
  const normalized = code?.toUpperCase();
  if (!normalized || !FHIR_GTS_TIMING_CODES.has(normalized)) return undefined;
  const coding = { system: FHIR_GTS_TIMING_SYSTEM, code: normalized };
  const meaning = timingCodeMeaning(coding);
  // Free SIG event shorthand must first have the standard code's meaning.
  // A restriction cannot grant an identity that the shorthand never had.
  if (meaning !== normalized) {
    const events = TIMING_ABBREVIATIONS[normalized.toLowerCase()]?.when;
    if (events?.length !== 1 || events[0] !== meaning) return undefined;
  }
  // A separately asserted code must survive on its own when the selected
  // Time proves a conflict. Restrictions belong to the competing repeat.
  // A local clock lookup key alone cannot carry that independent assertion.
  if (schedule?.independentCadenceConflict) return coding;
  // Counts, explicit dates and daily windows restrict the recurrence itself.
  // Ordinary course bounds alone do not change its standard cadence identity.
  if (schedule?.count !== undefined || schedule?.countMax !== undefined || schedule?.occurrenceCap !== undefined ||
      schedule?.sharedCount?.count !== undefined || schedule?.sharedCount?.countMax !== undefined ||
      schedule?.calendarEvents?.length || schedule?.clockWindow || schedule?.eventWindow)
    return { system: SIG_TIMING_SHORTHAND_SYSTEM, code: normalized };
  // Authored clocks or a calendar subset retain the same local-code map key.
  if ((schedule?.dayOfWeek?.length || schedule?.dayOfMonth?.length || schedule?.timeOfDay?.length) &&
      (TIMING_CODE_DAILY_FREQUENCIES[normalized] || TIMING_CODE_HOURLY_PERIODS[normalized] ||
        normalized === "WK" || normalized === "MO"))
    return { system: SIG_TIMING_SHORTHAND_SYSTEM, code: normalized };
  const standardEvents = timingPreviewDescriptor(meaning ?? normalized)?.when;
  if (schedule?.when?.some(event => !standardEvents || standardEvents.indexOf(event) < 0))
    return { system: SIG_TIMING_SHORTHAND_SYSTEM, code: normalized };
  return coding;
}

const MORNING_TIMING_PREVIEW: typeof TIMING_ABBREVIATIONS[string] = {
  code: TIMING_ABBREVIATIONS.qd.code, when: [EventTiming.Morning]
};

const AFTERNOON_TIMING_PREVIEW: typeof TIMING_ABBREVIATIONS[string] = {
  // Standard PM combines the existing daily cadence with its afternoon anchor.
  code: TIMING_ABBREVIATIONS.qd.code, when: [EventTiming.Afternoon]
};

const BEDTIME_TIMING_PREVIEW: typeof TIMING_ABBREVIATIONS[string] = {
  code: "BED", when: [EventTiming["Before Sleep"]]
};

/** Standard BED supplies an event anchor independently of the repeat cadence. */
export function timingPreviewDescriptor(code: string) {
  if (code === EventTiming.Morning) return MORNING_TIMING_PREVIEW;
  if (code === EventTiming.Afternoon) return AFTERNOON_TIMING_PREVIEW;
  const lower = code.toLowerCase();
  return lower === "bed" ? BEDTIME_TIMING_PREVIEW : TIMING_ABBREVIATIONS[lower];
}

/** Human previews also recognize existing SIG shorthand without treating it
 * as a standard FHIR timing identity or changing its structured projection. */
export function intervalTimingPreviewDescriptor(code: string): { period: number; periodMax?: number; periodUnit: FhirPeriodUnit } | undefined {
  const descriptor = timingPreviewDescriptor(code);
  if (descriptor?.period && descriptor.periodUnit && !descriptor.when?.length && (descriptor.frequency ?? 1) === 1)
    return descriptor as typeof descriptor & { period: number; periodUnit: FhirPeriodUnit };
  const interval = compactIntervalParts(code);
  if (!interval) return undefined;
  const unit = mapIntervalUnit(interval.unitSurface);
  if (!unit) return undefined;
  if (interval.periodMax !== undefined) {
    const range = normalizePeriodRange(interval.period, interval.periodMax, unit);
    return { period: range.low, periodMax: range.high, periodUnit: range.unit };
  }
  const normalized = normalizePeriodValue(interval.period, unit);
  return { period: normalized.value, periodUnit: normalized.unit };
}

export interface TimingSummaryOptions extends Pick<ParseOptions, "locale" | "i18n"> {
  /** Scoped vocabulary in the original parse/format request. Do not build
   * any second registry or retain it on the canonical clinical course. */
  instructionActionMap?: ParseOptions["instructionActionMap"];
  realizationMode?: "normalized" | "roundtrip";
  groupMealTimingsByRelation?: boolean;
  includeTimesPerDaySummary?: boolean;
  sitePlacement?: "natural" | "trailing";
  pairedSiteWording?: FormatOptions["pairedSiteWording"];
}

export type MealRelation = "before" | "after" | "with";
export type MealName = "breakfast" | "lunch" | "dinner";

export interface MealTimingGroup {
  relation: MealRelation;
  meals: MealName[];
  codes: EventTiming[];
}

export interface TimingSummaryInput {
  frequency?: number;
  frequencyMax?: number;
  period?: number;
  periodMax?: number;
  periodUnit?: FhirPeriodUnit;
  timingCode?: string;
  dayOfWeek?: FhirDayOfWeek[];
  dayOfMonth?: number[];
  when?: EventTiming[];
  timeOfDay?: string[];
}

const MEAL_TIMING_DETAILS: Partial<Record<EventTiming, { relation: MealRelation; meal: MealName }>> = {
  [EventTiming["Before Breakfast"]]: { relation: "before", meal: "breakfast" },
  [EventTiming["Before Lunch"]]: { relation: "before", meal: "lunch" },
  [EventTiming["Before Dinner"]]: { relation: "before", meal: "dinner" },
  [EventTiming["After Breakfast"]]: { relation: "after", meal: "breakfast" },
  [EventTiming["After Lunch"]]: { relation: "after", meal: "lunch" },
  [EventTiming["After Dinner"]]: { relation: "after", meal: "dinner" },
  [EventTiming.Breakfast]: { relation: "with", meal: "breakfast" },
  [EventTiming.Lunch]: { relation: "with", meal: "lunch" },
  [EventTiming.Dinner]: { relation: "with", meal: "dinner" }
};

/** A named meal is an event anchor, distinct from a coarse morning/evening daypart. */
export function isSpecificMealTimingEvent(code: EventTiming): boolean {
  return MEAL_TIMING_DETAILS[code] !== undefined;
}

const MEAL_ORDER: Record<MealName, number> = {
  breakfast: 0,
  lunch: 1,
  dinner: 2
};

const INFERABLE_DAILY_EVENT_TIMINGS = new Set<EventTiming>([
  EventTiming["Before Sleep"],
  EventTiming["Before Breakfast"],
  EventTiming["Before Lunch"],
  EventTiming["Before Dinner"],
  EventTiming["After Breakfast"],
  EventTiming["After Lunch"],
  EventTiming["After Dinner"],
  EventTiming.Breakfast,
  EventTiming.Lunch,
  EventTiming.Dinner,
  EventTiming.Morning,
  EventTiming["Early Morning"],
  EventTiming["Late Morning"],
  EventTiming.Noon,
  EventTiming.Afternoon,
  EventTiming["Early Afternoon"],
  EventTiming["Late Afternoon"],
  EventTiming.Evening,
  EventTiming["Early Evening"],
  EventTiming["Late Evening"],
  EventTiming.Night,
  EventTiming.Wake,
  EventTiming["After Sleep"]
]);

/** Only one unshifted position can be governed by a single daily count. */
function hasSingleDailyClock(repeat: CanonicalRecurrence, clocks = repeat.clocks): boolean {
  return clocks?.length === 1 && repeat.frequency === 1 &&
    repeat.period === 1 && repeat.periodUnit === FhirPeriodUnit.Day &&
    !repeat.frequencyUnresolved &&
    (repeat.frequencyMax === undefined || repeat.frequencyMax === repeat.frequency) &&
    (repeat.periodMax === undefined || repeat.periodMax === repeat.period) &&
    repeat.offset === undefined && repeat.offsetMin === undefined && repeat.offsetMax === undefined &&
    !repeat.eventWindow && !repeat.clockWindow && !repeat.activityTiming?.length;
}

/** The single clock specifies one named meal or bedtime in the
 * corresponding daypart. Measured shifts remain independent. */
export function singleDailyEventClock(
  repeat: CanonicalRecurrence, code: EventTiming, clocks = repeat.clocks
): boolean {
  if (!clocks || !hasSingleDailyClock(repeat, clocks) ||
      code !== EventTiming["Before Sleep"] && !isSpecificMealTimingEvent(code)) return false;
  const range = dailyEventClockRange(code);
  return !!range && clockHourInRange(Number(clocks[0].split(":")[0]), range);
}

/** The same lexical ranges govern qualification and disjointness. */
function dailyEventClockRange(code: EventTiming) {
  let position = code;
  if (code === EventTiming["Before Sleep"]) position = EventTiming.Night;
  else switch (MEAL_TIMING_DETAILS[code]?.meal) {
    case "breakfast": position = EventTiming.Morning; break;
    case "lunch": position = EventTiming.Afternoon; break;
    case "dinner": position = EventTiming.Evening; break;
  }
  return DOSE_TARGET_DAYPART_CLOCK_RANGES.get(position);
}

/** A coarse anchor or the meal itself can name one precise daily clock.
 * The adapter checks ownership separately. Additional clocks stay independent,
 * and directional meal cues still require their own timing proof. */
export function canQualifyDailyClock(repeat: CanonicalRecurrence, code: EventTiming): boolean {
  return hasSingleDailyClock(repeat) &&
    INFERABLE_DAILY_EVENT_TIMINGS.has(code) && code !== EventTiming.Noon &&
    (!isSpecificMealTimingEvent(code) || MEAL_TIMING_DETAILS[code]?.relation === "with");
}

function uniqueValues<T>(values: T[]): T[] {
  const seen = new Set<T>();
  const result: T[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

export function getMealTimingGroup(
  when: EventTiming[],
  options?: TimingSummaryOptions
): MealTimingGroup | undefined {
  if (!options?.groupMealTimingsByRelation) {
    return undefined;
  }

  const uniqueWhen = uniqueValues(when);
  if (uniqueWhen.length < 2) {
    return undefined;
  }

  let relation: MealRelation | undefined;
  const meals: MealName[] = [];
  const groupedCodes: EventTiming[] = [];
  let sawFirstMeal = false;
  for (let i = 0; i < uniqueWhen.length; i += 1) {
    const code = uniqueWhen[i];
    const detail = MEAL_TIMING_DETAILS[code];
    if (!detail) {
      if (sawFirstMeal) {
        break;
      }
      continue;
    }
    if (!sawFirstMeal) {
      sawFirstMeal = true;
    }
    if (!relation) {
      relation = detail.relation;
    } else if (relation !== detail.relation) {
      break;
    }
    meals.push(detail.meal);
    groupedCodes.push(code);
  }

  if (groupedCodes.length < 2) {
    return undefined;
  }

  for (let i = 1; i < meals.length; i += 1) {
    const current = meals[i];
    let j = i - 1;
    while (j >= 0 && MEAL_ORDER[meals[j]] > MEAL_ORDER[current]) {
      meals[j + 1] = meals[j];
      j -= 1;
    }
    meals[j + 1] = current;
  }

  if (!relation) {
    return undefined;
  }

  return {
    relation,
    meals,
    codes: groupedCodes
  };
}

/** Count distinct named positions only. A generic meal has no fixed
 * number of occurrences and cannot supply a daily frequency. */
export function namedDailyEventCount(events: readonly EventTiming[]): number | undefined {
  const unique = new Set<EventTiming>();
  for (const event of events) {
    if (!INFERABLE_DAILY_EVENT_TIMINGS.has(event)) return undefined;
    unique.add(event);
  }
  return unique.size;
}

export function inferDailyOccurrenceCount(
  input: TimingSummaryInput,
  options?: TimingSummaryOptions
): number | undefined {
  if (!options?.includeTimesPerDaySummary) {
    return undefined;
  }

  if (input.frequency !== undefined || input.frequencyMax !== undefined || input.timingCode) {
    return undefined;
  }
  if (input.period !== undefined || input.periodMax !== undefined || input.periodUnit !== undefined) {
    return undefined;
  }
  if ((input.dayOfWeek?.length ?? 0) > 0 || (input.dayOfMonth?.length ?? 0) > 0) {
    return undefined;
  }

  const named = input.when ? namedDailyEventCount(input.when) : 0;
  if (named === undefined) return undefined;
  const uniqueTimes = uniqueValues(input.timeOfDay ?? []);
  const occurrences = named + uniqueTimes.length;
  if (occurrences === 0) {
    return undefined;
  }
  return occurrences;
}
