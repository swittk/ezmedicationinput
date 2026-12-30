import { getQuantityDurationUnit } from "./unit-lexicon";
import type { CanonicalAdministration } from "./canonical/course";
import { normalizeClock, parseClockParts } from "./execution/calendar";
import type { CanonicalScheduleExpr, CanonicalSourceSpan, FhirR6Quantity, FormatOptions } from "./types";
import { EventTiming, FhirDayOfWeek, FhirPeriodUnit, type ParseOptions } from "./types";
import { EVENT_TIMING_TOKENS, TIMING_ABBREVIATIONS } from "./maps";
import { selectAdditionalInstructionCoding } from "./advice";
import { getMedicationInstructionConcept } from "./instruction-concept-terminology";
import { FIXED_TIMING_PERIOD_SECONDS, compactIntervalParts, INTERVAL_UNIT_TOKENS_DATA, positionQualifiesClock } from "./hpsg/lexical-classes";
import { mapIntervalUnit, normalizePeriodValue, normalizePeriodRange } from "./hpsg/timing-lexicon";

/** An exact dose with a position selector can be checked at each visit.
 * A partial target or a shared amount still needs an allocation decision. */
export function measuredPositionDose(target: CanonicalAdministration["conditionTarget"]) {
  const dose = target?.dose;
  if (!target || !(dose?.unit || dose?.unitIdentity) || dose.value === undefined || dose.range || dose.defaulted ||
      dose.allocation || dose.comparator || target.site || target.members || target.quantifier ||
      target.durationBounded || target.hasUnconsumedSource || target.incompleteClockWindow ||
      target.clockRanges || target.offsetUnresolved || target.offsetMinExclusive || target.offsetMaxExclusive ||
      !(target.clockLimit || target.timeOfDay?.length || target.when?.length)) return;
  return dose;
}

/** A daypart names its single scheduled slot. It cannot break a tie between
 * distinct clocks on the same morning or evening, which returns null. */
export function singleDaypartClock(anchor: EventTiming, clocks: readonly string[]): string | null | undefined {
  let first: string | undefined;
  for (const clock of clocks) {
    if (!positionQualifiesClock(anchor, clock)) continue;
    const normalized = normalizeClock(clock);
    if (first && normalized !== first) return null;
    first = normalized;
  }
  return first;
}

type DailyEventClock = (anchor: EventTiming) => string | undefined;

function civilClockPosition(time: string): number {
  const clock = parseClockParts(normalizeClock(time));
  return ((clock.hour * 60 + clock.minute) * 60 + clock.second) * 1000 + clock.milliseconds;
}

export type DailyPositionConflict = "clocks" | "events" | "mixed";

/** A clock may qualify an event or resolve to the same civil position.
 * A PRN ceiling or event list need not use every opportunity. */
export function dailyClockConflict(
  member: CanonicalAdministration | undefined, resolveEvent?: DailyEventClock
): DailyPositionConflict | undefined {
  return !member || member.asNeeded ? undefined : excessDailyPositions(member, resolveEvent);
}

function excessDailyPositions(member: CanonicalAdministration, resolveEvent?: DailyEventClock): DailyPositionConflict | undefined {
  const timing = member.schedule, repeat = timing?.recurrence;
  if (!repeat?.frequency || (repeat.clocks?.length ?? 0) + (repeat.anchors?.length ?? 0) <= repeat.frequency ||
      (repeat.period ?? 1) !== 1 || repeat.periodUnit !== "d" ||
      repeat.periodMax !== undefined && repeat.periodMax !== repeat.period ||
      repeat.frequencyMax !== undefined && repeat.frequencyMax !== repeat.frequency ||
      timing?.explicitEvents?.length) return undefined;
  const clocks = repeat.clocks, anchors = repeat.anchors;
  if (clocks?.length === 1 && anchors?.length === 1 && isUnshiftedSingleDailyPosition(repeat) &&
      hasDailyClockQualifier(member, anchors[0], clocks[0])) return undefined;
  let times: Set<number> | undefined;
  if (clocks?.length) {
    times = new Set<number>();
    for (const time of clocks) {
      // Use the same civil clock precision as the occurrence constructor.
      times.add(civilClockPosition(time));
      if (times.size > repeat.frequency) return "clocks";
    }
  }
  if (anchors?.length) {
    // A generic meal is not a fixed list of three independent events.
    const events = new Set<EventTiming>();
    for (const anchor of anchors) {
      if (INFERABLE_DAILY_EVENT_TIMINGS.has(anchor)) events.add(anchor);
      if (!resolveEvent && events.size > repeat.frequency) return "events";
    }
    if ((times?.size ?? 0) + events.size > repeat.frequency) {
      times ??= new Set<number>();
      // An unresolved event range is not a second exact daily position.
      // Keep independent clocks queryable until the range is resolved.
      if (repeat.offsetMin !== repeat.offsetMax) return undefined;
      // A coded qualifier was handled above. For a bare daypart,
      // a resolved clinic clock is an independent position unless it
      // coincides. An unresolved range has no second concrete clock.
      let unplaced = 0;
      for (const event of events) {
        const effectiveOffset = repeat.offset ?? (repeat.offsetMin === repeat.offsetMax ? repeat.offsetMin : undefined);
        const time = resolveEvent ? resolveEvent(event) :
          event === EventTiming.Noon && !effectiveOffset ? "12:00:00" : undefined;
        if (time !== undefined) times.add(civilClockPosition(time));
        else if (!(times.size === 1 && events.size === 1 && clocks &&
            isUnshiftedSingleDailyPosition(repeat) && positionQualifiesClock(event, clocks[0]))) unplaced++;
      }
      if (times.size + unplaced > repeat.frequency) return clocks?.length ? "mixed" : "events";
    }
  }
  return undefined;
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

/** Exact standard timing identities shared by native compilation and wire
 * projection. Local codes remain text unless this vocabulary recognizes them. */
/** Lexical shorthand selects clinic clock defaults; the typed repeat owns its cadence. */
export const SIG_TIMING_SHORTHAND_SYSTEM = "urn:ezmedicationinput:CodeSystem:timing-shorthand";
export const FHIR_GTS_TIMING_SYSTEM = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
export const FHIR_GTS_TIMING_CODES = new Set([
  "BID", "TID", "QID", "AM", "PM", "QD", "QOD",
  "Q1H", "Q2H", "Q3H", "Q4H", "Q6H", "Q8H",
  "BED", "WK", "MO"
]);

type TimingCodingIdentity = { system?: string; _system?: unknown; code?: string };
/** An absent namespace allows shorthand; an explicitly unknown namespace does not. */
export function hasStandardTimingSystem(coding: TimingCodingIdentity | undefined): boolean {
  return Boolean(coding && (coding.system === FHIR_GTS_TIMING_SYSTEM ||
    coding.system === undefined && coding._system === undefined));
}
/** Supported standard identity for coding selection and wire projection. */
export function isStandardTimingCoding(coding: TimingCodingIdentity | undefined): boolean {
  return Boolean(coding?.code && hasStandardTimingSystem(coding) &&
    FHIR_GTS_TIMING_CODES.has(coding.code.toUpperCase()));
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

/** Exact standard elapsed intervals, separate from daily clock codes and
 * language-specific SIG abbreviation recognition. */
export const TIMING_CODE_HOURLY_PERIODS: Readonly<Record<string, number>> = {
  Q1H: 1, Q2H: 2, Q3H: 3, Q4H: 4, Q6H: 6, Q8H: 8
};

export { FIXED_TIMING_PERIOD_SECONDS } from "./hpsg/lexical-classes";

/** Signed seconds from a clock to the position a measured limit selects.
 * Parsing and execution order windows by the same position. A range is one
 * position only at its near edge; NaN means the measure selects none. */
export function measuredClockShiftSeconds(
  quantity: FhirR6Quantity & { comparator?: string; range?: { low?: number } } | undefined,
  before: boolean, nearEdge = false
): number {
  if (!quantity) return 0;
  const unit = getQuantityDurationUnit(quantity);
  const seconds = unit && FIXED_TIMING_PERIOD_SECONDS[unit];
  const value = !quantity.range ? quantity.value : nearEdge ? quantity.range.low : undefined;
  if (!seconds || quantity.comparator || value === undefined || !Number.isFinite(value) || value < 0) return NaN;
  return (before ? -1 : 1) * value * seconds;
}

/** Exact grouping on treatment days within a whole civil-day interval.
 * Preview and execution retain their own behavior outside this shared scope. */
/** Positions one choice contributes to an administration day. Its options
 * are mutually exclusive, so one complete option is counted, never their sum.
 * Returns 0 without a choice and undefined when the options disagree. */
export function choiceAnchorCount(
  alternatives: readonly { when?: readonly EventTiming[] }[] | undefined
): number | undefined {
  let count: number | undefined;
  for (const option of alternatives ?? []) {
    const own = option.when?.filter(event => event !== EventTiming.Immediate).length ?? 0;
    if (count !== undefined && own !== count) return undefined;
    count = own;
  }
  return count ?? 0;
}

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
  /** Collects the unparsed source text a label prints without a translation. */
  sourceOpaque?: CanonicalSourceSpan[];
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

/** Equal authored endpoints describe one fixed cadence. Neither a true
 * range nor a measured event displacement proves a single clock position. */
export function isUnshiftedSingleDailyPosition(
  timing: { frequency?: number; frequencyMax?: number; period?: number; periodMax?: number;
    periodUnit?: string; offset?: number; offsetMin?: number; offsetMax?: number }
): boolean {
  return timing.frequency === 1 && (timing.frequencyMax === undefined || timing.frequencyMax === timing.frequency) &&
    timing.periodUnit === FhirPeriodUnit.Day && (timing.period ?? 1) === 1 &&
    (timing.periodMax === undefined || timing.periodMax === timing.period) &&
    (timing.offset === undefined || timing.offset === 0) &&
    (timing.offsetMin === undefined && timing.offsetMax === undefined ||
      timing.offsetMin === 0 && timing.offsetMax === 0);
}

/** The explicit time of a single daily meal dose takes precedence over
 * the institution's meal hours. Bedtime retains its daypart requirement. */
export function isSingleDailyClockAnchor(anchor: EventTiming, clock: string): boolean {
  if (anchor === EventTiming["Before Sleep"]) return positionQualifiesClock(EventTiming.Night, clock);
  return isSpecificMealTimingEvent(anchor);
}

/** Lint and execution share the same interpretation of the single event
 * attached to an explicit daily clock, including registered qualifiers. */
export function hasDailyClockQualifier(dosage: CanonicalAdministration, anchor: EventTiming, clock: string): boolean {
  if (!isSingleDailyClockAnchor(anchor, clock)) {
    const instructions = dosage.additionalInstructions;
    if (!instructions?.length) return false;
    let qualified = false;
    for (const instruction of instructions) {
      const coding = selectAdditionalInstructionCoding(instruction.coding);
      if (!coding?.code || !coding.system) continue;
      const concept = getMedicationInstructionConcept(coding.code, coding.system);
      if (concept?.role !== "time") continue;
      const position = EVENT_TIMING_TOKENS[concept.code];
      if (!position) continue;
      if (position !== anchor || !positionQualifiesClock(position, clock, anchor)) return false;
      qualified = true;
    }
    if (!qualified) return false;
  }
  return true;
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

  const uniqueWhen = uniqueValues(input.when ?? []);
  for (let i = 0; i < uniqueWhen.length; i += 1) {
    if (!INFERABLE_DAILY_EVENT_TIMINGS.has(uniqueWhen[i])) {
      return undefined;
    }
  }

  const uniqueTimes = uniqueValues(input.timeOfDay ?? []);
  const occurrences = uniqueWhen.length + uniqueTimes.length;
  if (occurrences === 0) {
    return undefined;
  }
  return occurrences;
}

/** Whole civil weeks in one period. A day-counted period qualifies only when
 * authored weekdays select the dates inside it. */
export function wholeWeekPeriod(
  period: number | undefined, periodUnit: string | undefined, dayFiltered: boolean
): number | undefined {
  const weeks = period === undefined ? undefined : periodUnit === "wk" ? period
    : periodUnit === "d" && dayFiltered ? period / 7 : undefined;
  return weeks !== undefined && weeks > 0 && Number.isInteger(weeks) ? weeks : undefined;
}
