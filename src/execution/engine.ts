import { equalStructuredValues } from "../stable-structure";
import { formatDailyPositionConflict } from "../i18n";
import { selectMedicationInstructionMethodCoding, resolveMedicationInstructionActionByMethod, resolveMedicationInstructionActionForMethod } from "../instruction-action-terminology";
import type { AdviceClockLimit } from "../types";
/** Version-neutral medication execution kernel. All interchange decoding
 * happens in adapters/canonical-course. Calendar, count, phase and supply
 * calculations operate on native clinical facts, never FHIR storage markers. */
import {
  pad,
  normalizeClock,
  parseClockParts,
  ClockParts,
  getTimeParts,
  getOffset,
  calendarOffsetTransition,
  formatZonedIso,
  makeZonedDate,
  calendarBoundaryDate,
  makeZonedDateFromDay,
  startOfLocalDay,
  addLocalDays,
  addCalendarDaysAtClock,
  calendarDayStepper,
  getLocalWeekday,
  getLocalDayNumber,
  getLocalMonthIndex,
  coerceDate,
  addCalendarMonths,
  toLocalClock,
  TimeParts,
  SECONDS_PER_MINUTE,
  namedEventClock,
} from "./calendar";
import {
  DurationUnit,
  isPreviousPhaseAnchor,
  stageRepeatsSharedAllowance,
  TimingEvent,
  numericAdministrationLimits,
  administrationHasDatedStart,
  administrationHasDatedSelectedStart,
  absoluteEventCycleDisplacement,
  hasPeriodLimits,
  measureOperator as getQuantityComparator,
  administrationCondition as getDosageCondition,
  administrationCalendarCondition as getDosageCalendarDayCondition,
  administrationExcludedDates as getDosageExcludedDates,
  administrationExcludedWeekdays as getDosageExcludedWeekdays,
  administrationChoice as getDosageAlternativeChoice,
  courseContextIssue as getCourseContextIssue,
  independentTrackCourses,
  recurrenceOffset as getExactTimingOffsetMinutes,
  recurrenceActivities as parseActivityTimingExtensions,
  administrationDelay as getAdministrationOffsetMinutes,
  anchoredDuration as getAnchoredCourseDuration,
  recurrenceMonthDays as getTimingMonthDays,
  recurrenceCap as getTimingOccurrenceCap,
  administrationCycleDays as getCycleDayConstraint,
  primaryRoundLimits,
  primaryMeasuresActivity,
  recurrenceClockWindow as getTimingClockWindow,
  recurrenceEventWindow as getTimingEventWindow,
} from "../canonical/course";
import type {
  CanonicalAdministration,
  CanonicalChoice,
  CanonicalAmount,
  CanonicalRange,
  CanonicalMeasure,
  CanonicalTiming,
  CanonicalRecurrence,
  CanonicalCourse,
  CanonicalStage,
  CanonicalBoundary,
  CanonicalScheduleInput,
  CanonicalSupplyOptions,
} from "../canonical/course";
import type {
  DueDose,
  DueDoseOrigin,
  DueDoseSource,
  EventClockMap,
  FrequencyFallbackTimes,
  CanonicalOccurrenceCapExpr,
  EstimatedQuantity,
  MealOffsetMap,
  MedicationContext,
  NextDueDoseConfig,
  NextDueDoseOptions,
  TotalUnitsResult,
} from "../types";
import { arrayIncludes } from "../utils/array";
import { getBodySiteAdministrationTargetCount } from "../body-site-target";
import { convertValue, convertQuantityValue, sameConvertedQuantityValue, getQuantityComparisonUnit, normalizeQuantityCapUnit, getBaseUnitFactor, getUnitCategory } from "../utils/units";
import { parseStrengthIntoRatio } from "../utils/strength";
import { getDoseQuantityUnit } from "../maps";
import { getDoseUnitSemantics, getQuantityDurationUnit } from "../unit-lexicon";
import {
  dailyClockConflict, type DailyPositionConflict, preferredTimingCoding as executionTimingCoding,
  timingCodeMeaning, timingPreviewDescriptor, isStandardTimingCoding as isRegisteredTimingCoding,
  hasStandardTimingSystem, signedTimingEventOffset as signedEventOffset, wholeWeekPeriod,
  DOSE_TARGET_DAYPART_CLOCK_RANGES, clockHourInRange, measuredClockShiftSeconds, measuredPositionDose,
  TIMING_CODE_DAILY_FREQUENCIES,
  TIMING_CODE_HOURLY_PERIODS,
  FIXED_TIMING_PERIOD_SECONDS as INFUSION_TIME_SECONDS,
  matchesDailyCodeCadence,
  dailyCodeFitsRecurrenceRange,
  isExactTreatmentDayCadence,
  isSpecificMealTimingEvent,
  hasDailyClockQualifier,
  isUnshiftedSingleDailyPosition,
  FHIR_GTS_TIMING_SYSTEM as GTS_TIMING_SYSTEM,
  FHIR_GTS_TIMING_CODES as GTS_TIMING_CODES,
  SIG_TIMING_SHORTHAND_SYSTEM,
} from "../timing-summary";

/**
 * A small time-ordered queue for genuinely overlapping treatment cycles.
 *
 * It intentionally owns only timestamp ordering. The clinical recurrence,
 * counting, rolling dose caps and supply decisions stay with execution/engine.
 * A future cycle cannot emit before its own start, so engine.ts drains every
 * event earlier than the next cycle start. This avoids both speculative
 * accepted future doses and repeatedly sorting whole historical arrays.
 */
interface ChronologicalEvent {
  at: number;
  iso: string;
  /** Stable insertion order for simultaneous administrations. */
  serial: number;
}

class ChronologicalQueue<T extends Pick<ChronologicalEvent, "at" | "serial">> {
  private readonly items: T[] = [];

  get length(): number {
    return this.items.length;
  }

  private earlier(a: T, b: T): boolean {
    return a.at < b.at || (a.at === b.at && a.serial < b.serial);
  }

  first(): T | undefined {
    return this.items[0];
  }

  push(item: T): void {
    const heap = this.items;
    let index = heap.length;
    heap.push(item);
    while (index > 0) {
      const parent = (index - 1) >>> 1;
      const previous = heap[parent];
      if (!this.earlier(item, previous)) break;
      heap[index] = previous;
      index = parent;
    }
    heap[index] = item;
  }

  pop(): T | undefined {
    const heap = this.items;
    const top = heap[0];
    if (top === undefined) return undefined;
    const last = heap.pop()!;
    if (heap.length) {
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        if (left >= heap.length) break;
        const right = left + 1;
        const child = right < heap.length && this.earlier(heap[right], heap[left]) ? right : left;
        if (!this.earlier(heap[child], last)) break;
        heap[index] = heap[child];
        index = child;
      }
      heap[index] = last;
    }
    return top;
  }
}

/** A canonical stage array already owns order; only the compatibility array
 * input needs grouping. No retained wire metadata is read by these helpers. */
export function courseFromCanonicalRows(rows: readonly CanonicalAdministration[]): CanonicalCourse {
  const groups = new Map<number, CanonicalAdministration[]>();
  for (const row of rows) {
    const sequence = row.stageOrdinal ?? 1;
    if (!Number.isInteger(sequence)) throw new Error("Invalid FHIR Dosage.sequence");
    let list = groups.get(sequence);
    if (!list) groups.set(sequence, (list = []));
    list.push(row);
  }
  return {
    kind: "course",
    stages: [...groups.keys()].sort((a, b) => a - b).map((key) => ({ administrations: groups.get(key)! })),
  };
}
/**
 * Default institution times used when a dosage only specifies frequency without
 * explicit TimingEvent anchors. Clinics can override these through the
 * configuration bag when desired.
 */
const DEFAULT_FREQUENCY_DEFAULTS: Required<FrequencyFallbackTimes> = {
  byCode: {
    BID: ["08:00", "20:00"],
    TID: ["08:00", "14:00", "20:00"],
    QID: ["08:00", "12:00", "16:00", "20:00"],
    QD: ["09:00"],
    QOD: ["09:00"],
    AM: ["08:00"],
    PM: ["20:00"],
  },
  byFrequency: {
    "freq:1/d": ["09:00"],
    "freq:2/d": ["08:00", "20:00"],
    "freq:3/d": ["08:00", "14:00", "20:00"],
    "freq:4/d": ["08:00", "12:00", "16:00", "20:00"],
  },
};
const MINUTES_PER_DAY = 24 * 60;
const TOTAL_UNITS_PRECISION = 1000000000000;
// Schedule selection carries this value through the same filters and limits.
// The timestamp API keeps its string representation throughout.
interface OccurrenceWithOrigin {
  time: string;
  origins?: DueDoseOrigin[];
  owner?: DueOwner;
}
type Occurrence = string | OccurrenceWithOrigin;

interface DueOwner {
  administration: CanonicalAdministration;
  source?: DueDoseSource;
}

interface DetailedExecution {
  owners: Map<CanonicalAdministration, DueOwner>;
  /** Only visits that actually passed a selective condition during admission. */
  conditionalVisits?: Map<NonNullable<CanonicalAdministration["conditionTarget"]>, Set<string>>;
}

function occurrenceTime(value: Occurrence): string {
  return typeof value === "string" ? value : value.time;
}

function withOccurrenceOrigin(time: string, origins?: DueDoseOrigin[]): Occurrence {
  return origins?.length ? { time, origins } : time;
}

function ownOccurrence(value: Occurrence, owner: DueOwner): OccurrenceWithOrigin {
  if (typeof value === "string") return { time: value, owner };
  value.owner = owner;
  return value;
}

function dueOwner(detail: DetailedExecution, member: CanonicalAdministration): DueOwner {
  return detail.owners.get(member) ?? {
    administration: member,
    source: member.sourceMember === undefined ? undefined : { sourceMember: member.sourceMember },
  };
}

function mergeDueOrigins(target: DueDoseOrigin[], incoming?: readonly DueDoseOrigin[]): void {
  for (const origin of incoming ?? []) {
    const exists = target.some(prior => prior.kind === "anchor" && origin.kind === "anchor"
      ? prior.code === origin.code && prior.event === origin.event
      : prior.kind === "date" && origin.kind === "date" ? prior.value === origin.value
        : "clock" in prior && "clock" in origin && prior.kind === origin.kind && prior.clock === origin.clock);
    if (!exists) target.push(origin);
  }
}

type ClockOrigins = Map<string, DueDoseOrigin[]>;
interface ResolvedClockOrigins { derived?: ClockOrigins }

function clockEntry(clock: string, capture: boolean, derived?: ClockOrigins): ExpandedTime {
  const entry: ExpandedTime = { time: normalizeClock(clock), dayShift: 0 };
  if (capture) entry.origins = derived ? derived.get(entry.time) : [{ kind: "clock", clock }];
  return entry;
}

interface ExpandedTime {
  time: string;
  dayShift: number;
  origins?: DueDoseOrigin[];
  /** Original local event clock, retained for civil source-day ownership. */
  eventTime?: string;
  eventClock?: ClockParts;
  elapsedOffsetMinutes?: number;
  /** Calendar rounds use the actual elapsed span of their source day's window. */
  windowRound?: { index: number; count: number; end: string };
}
function exactEventClock(time: string, minutes: number): ExpandedTime {
  const shifted = applyOffset(time, minutes);
  if (minutes) {
    shifted.eventClock = parseClockParts(time);
    shifted.elapsedOffsetMinutes = minutes;
  }
  return shifted;
}
function calendarWindowEnd(wake: Date, end: string, overnight: boolean, zone: string): Date | null {
  const sleep = makeZonedDateFromDay(overnight ? addLocalDays(wake, 1, zone) : wake, zone, end);
  if (sleep && sleep <= wake) throw new Error("Cannot execute a waking-hours interval unless configured WAKE precedes HS");
  return sleep;
}
/** Source-day ownership stays civil; only an authored event offset is elapsed. */
function resolveExpandedTime(day: Date, entry: ExpandedTime, zone: string): Date | null {
  if (entry.elapsedOffsetMinutes !== undefined) {
    const event = makeZonedDateFromDay(day, zone, entry.eventClock!);
    if (event) event.setTime(event.getTime() + entry.elapsedOffsetMinutes! * 60000);
    return event;
  }
  if (entry.windowRound) {
    const { index, count, end } = entry.windowRound;
    const wake = makeZonedDateFromDay(day, zone, entry.time);
    const sleep = wake && calendarWindowEnd(wake, end, !!entry.dayShift, zone);
    if (!wake || !sleep) return null;
    return index ? new Date(+wake + Math.floor((+sleep - +wake) * index / count)) : wake;
  }
  const targetDay = entry.dayShift ? addLocalDays(day, entry.dayShift, zone) : day;
  return makeZonedDateFromDay(targetDay, zone, entry.time);
}

/** Existing walkers invert this elapsed range to bound their source-day scan. */
function clockOffsetRange(
  entries: readonly (string | ExpandedTime)[]
): { low: number; high: number; differingOffsets: boolean } | undefined {
  let first: number | undefined, low = 0, high = 0, differingOffsets = false;
  for (const entry of entries) {
    const milliseconds = typeof entry === "string" ? 0 : (entry.elapsedOffsetMinutes ?? 0) * 60000;
    if (first === undefined) first = milliseconds;
    else if (milliseconds !== first) differingOffsets = true;
    if (milliseconds < low) low = milliseconds;
    if (milliseconds > high) high = milliseconds;
  }
  return low || high ? { low, high, differingOffsets } : undefined;
}


function doseUnitSupportsPerTargetMultiplication(
  doseUnit: string | undefined,
  context: MedicationContext | undefined
): boolean {
  const semantics = getDoseUnitSemantics(doseUnit, context);
  if (!semantics) {
    return false;
  }
  return semantics.kind !== "metric" && semantics.kind !== "biologic_unit";
}
function getAdministrationTargetMultiplier(
  dosage: CanonicalAdministration,
  context: MedicationContext | undefined
): number {
  if (dosage.doseAllocation === "total") return 1;
  // A native course can state a per-site dose and leave a registered pair's
  // count to its site, as the printed directions already do.
  const targetCount = dosage.targetCount ?? (dosage.doseAllocation === "per-target"
    ? getBodySiteAdministrationTargetCount(dosage.target) : undefined);
  if (targetCount === undefined || targetCount === 1) return 1;
  const amount = dosage.amounts?.[0];
  const high = amount?.range?.high;
  const doseUnit = getDoseQuantityUnit(amount?.quantity ??
    (high?.value !== undefined && Number.isFinite(high.value) && high.value > 0 ? high : amount?.range?.low), false);
  if (dosage.doseAllocation !== "per-target" && !doseUnitSupportsPerTargetMultiplication(doseUnit, context)) {
    return 1;
  }
  return targetCount;
}
function isDateAlignedToPeriodCycle(
  candidateDay: Date,
  anchorDay: Date,
  repeat: CanonicalRecurrence,
  timeZone: string
): boolean {
  const period = repeat.period;
  const periodUnit = repeat.periodUnit;
  if (!period || period <= 0 || !periodUnit) {
    return true;
  }
  if (periodUnit === "d") {
    const deltaDays = getLocalDayNumber(candidateDay, timeZone) - getLocalDayNumber(anchorDay, timeZone);
    return deltaDays >= 0 && deltaDays % period === 0;
  }
  if (periodUnit === "wk") {
    const deltaDays = getLocalDayNumber(candidateDay, timeZone) - getLocalDayNumber(anchorDay, timeZone);
    if (deltaDays < 0) {
      return false;
    }
    if (!Number.isInteger(period)) return deltaDays % (period * 7) === 0;
    const deltaWeeks = Math.floor(deltaDays / 7);
    return deltaWeeks % period === 0;
  }
  if (periodUnit === "mo") {
    const deltaMonths = getLocalMonthIndex(candidateDay, timeZone) - getLocalMonthIndex(anchorDay, timeZone);
    return deltaMonths >= 0 && deltaMonths % period === 0;
  }
  if (periodUnit === "a") {
    const candidateYear = getTimeParts(candidateDay, timeZone).year;
    const anchorYear = getTimeParts(anchorDay, timeZone).year;
    const deltaYears = candidateYear - anchorYear;
    return deltaYears >= 0 && deltaYears % period === 0;
  }
  return true;
}
function roundCalculatedUnits(value: number): number {
  if (!Number.isFinite(value)) {
    return value;
  }
  return Math.round((value + Number.EPSILON) * TOTAL_UNITS_PRECISION) / TOTAL_UNITS_PRECISION;
}
function resolveContextStrengthRatio(
  context?: CanonicalSupplyOptions["context"]
): NonNullable<CanonicalSupplyOptions["context"]>["strengthRatio"] | undefined {
  if (!context) {
    return undefined;
  }
  return (
    context.strengthRatio ??
    (context.strength ? parseStrengthIntoRatio(context.strength, context) ?? undefined : undefined)
  );
}
/** Unit conversion requires an actual concentration with both measured
 * endpoints. FHIR's optional Ratio fields are not a valid strength bridge
 * until those numeric/unit facts exist; no unchecked casts or unit guesses. */
function measuredStrengthRatio(
  context?: CanonicalSupplyOptions["context"]
): {
  numerator: { value: number; unit: string };
  denominator: { value: number; unit: string };
  numeratorDisplayUnit: string;
} | undefined {
  const ratio = resolveContextStrengthRatio(context);
  const numerator = ratio?.numerator, denominator = ratio?.denominator;
  if (numerator?.value === undefined || denominator?.value === undefined ||
      getQuantityComparator(numerator)) return undefined;
  const numeratorUnit = getQuantityComparisonUnit(numerator), denominatorUnit = getQuantityComparisonUnit(denominator);
  return numeratorUnit && denominatorUnit
    ? { numerator: { value: numerator.value, unit: numeratorUnit },
        denominator: { value: denominator.value, unit: denominatorUnit },
        // A coded endpoint owns its dimension; an uncoded label keeps its authored display.
        numeratorDisplayUnit: numerator.code ? numeratorUnit : numerator.unit ?? numeratorUnit }
    : undefined;
}
function estimateIngredientQuantity(
  quantity: EstimatedQuantity,
  context?: CanonicalSupplyOptions["context"]
): EstimatedQuantity | undefined {
  if (quantity.value === undefined || !quantity.unit) {
    return undefined;
  }
  const strength = measuredStrengthRatio(context);
  if (!strength) return undefined;
  const { numerator, denominator, numeratorDisplayUnit: ingredientUnit } = strength;
  const numeratorUnit = numerator.unit, denominatorUnit = denominator.unit;
  const quantityCategory = getUnitCategory(quantity.unit);
  const denominatorCategory = getUnitCategory(denominatorUnit);
  if (quantityCategory !== "other" && quantityCategory === denominatorCategory) {
    const quantityInDenominatorBase = quantity.value * getBaseUnitFactor(quantity.unit);
    const denominatorInBase = denominator.value * getBaseUnitFactor(denominatorUnit);
    const numeratorInBase = numerator.value * getBaseUnitFactor(numeratorUnit);
    if (denominatorInBase !== 0) {
      return {
        value: roundCalculatedUnits(
          (quantityInDenominatorBase * numeratorInBase) /
            denominatorInBase /
            getBaseUnitFactor(numeratorUnit)
        ),
        unit: ingredientUnit,
        confidence: quantity.confidence,
        basis: quantity.basis,
        source: quantity.source,
      };
    }
  }
  const converted = convertValue(quantity.value, quantity.unit, numeratorUnit, strength);
  if (converted === null) {
    return undefined;
  }
  return {
    value: roundCalculatedUnits(converted),
    unit: ingredientUnit,
    confidence: quantity.confidence,
    basis: quantity.basis,
    source: quantity.source,
  };
}
/**
 * Applies a minute offset to a normalized HH:mm:ss clock, tracking any day
 * rollover that might occur.
 */
function applyOffset(clock: string, offsetMinutes: number): ExpandedTime {
  const [hour, minute, second] = clock.split(":");
  const fractionAt = second.indexOf(".");
  const fraction = fractionAt < 0 ? "" : second.slice(fractionAt);
  const wholeSecond = Number(fractionAt < 0 ? second : second.slice(0, fractionAt));
  const secondsPerHour = SECONDS_PER_MINUTE * SECONDS_PER_MINUTE;
  const secondsPerDay = MINUTES_PER_DAY * SECONDS_PER_MINUTE;
  let totalSeconds =
    Number(hour) * secondsPerHour +
    Number(minute) * SECONDS_PER_MINUTE +
    wholeSecond +
    Math.round(offsetMinutes * SECONDS_PER_MINUTE);
  let dayShift = 0;
  while (totalSeconds < 0) {
    totalSeconds += secondsPerDay;
    dayShift -= 1;
  }
  while (totalSeconds >= secondsPerDay) {
    totalSeconds -= secondsPerDay;
    dayShift += 1;
  }
  const adjustedHour = Math.floor(totalSeconds / secondsPerHour);
  const remainder = totalSeconds % secondsPerHour;
  const adjustedMinute = Math.floor(remainder / SECONDS_PER_MINUTE);
  const adjustedSecond = remainder % SECONDS_PER_MINUTE;
  const result: ExpandedTime = {
    time: `${pad(adjustedHour)}:${pad(adjustedMinute)}:${pad(adjustedSecond)}${fraction}`,
    dayShift,
  };
  if (offsetMinutes) result.eventTime = clock;
  return result;
}
function parseBoundsDurationUnit(quantity: CanonicalMeasure | undefined): DurationUnit | undefined {
  return getQuantityDurationUnit(quantity);
}

const CALENDAR_DATE_BOUND = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/u;
export function resolveRepeatBoundsStart(
  repeat: Pick<CanonicalRecurrence, "calendarWindow"> | undefined,
  timeZone: string
): Date | null {
  const value = repeat?.calendarWindow?.start;
  if (!value) return null;
  const dateOnly = value.match(CALENDAR_DATE_BOUND);
  if (dateOnly) {
    return calendarBoundaryDate(timeZone, Number(dateOnly[1]), Number(dateOnly[2] ?? 1), Number(dateOnly[3] ?? 1), 0, 0, 0);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
function resolveRepeatBoundsEndExclusive(
  repeat: Pick<CanonicalRecurrence, "calendarWindow"> | undefined,
  timeZone: string
): Date | null {
  const value = repeat?.calendarWindow?.end;
  if (!value) return null;
  const dateOnly = value.match(CALENDAR_DATE_BOUND);
  if (dateOnly) {
    const endDay = calendarBoundaryDate(
      timeZone,
      Number(dateOnly[1]),
      Number(dateOnly[2] ?? 1),
      Number(dateOnly[3] ?? 1),
      0,
      0,
      0
    );
    if (!endDay) return null;
    // A reduced-precision inclusive end contains every matching civil date.
    if (dateOnly[3]) return addLocalDays(endDay, 1, timeZone);
    // Resolve the next civil midnight independently: the opening midnight
    // may have moved forward across a zone gap, which is not an end clock.
    const nextMonth = dateOnly[2] ? Number(dateOnly[2]) + 1 : 13;
    return calendarBoundaryDate(timeZone, Number(dateOnly[1]) + (nextMonth > 12 ? 1 : 0),
      nextMonth > 12 ? 1 : nextMonth, 1, 0, 0, 0);
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getTime() + 1);
}
/** Resolve civil recurrence bounds before displacing the administration.
 * Cadence keeps its nominal origin; admission and completion use actual bounds. */
function resolveRepeatBoundsPeriod(
  repeat: CanonicalRecurrence | undefined, timeZone: string, displacement = 0
): { nominalStart: Date | null; nominalEnd: Date | null; start: Date | null; end: Date | null } {
  const nominalStart = resolveRepeatBoundsStart(repeat, timeZone);
  const nominalEnd = resolveRepeatBoundsEndExclusive(repeat, timeZone);
  return {
    nominalStart,
    nominalEnd,
    start: nominalStart && displacement ? new Date(nominalStart.getTime() + displacement) : nominalStart,
    end: nominalEnd && displacement ? new Date(nominalEnd.getTime() + displacement) : nominalEnd,
  };
}
function earlierDate(left: Date | null, right: Date | null): Date | null {
  if (!left) return right;
  if (!right) return left;
  return left <= right ? left : right;
}
function resolveRepeatDurationCapEnd(
  dosage: Pick<CanonicalAdministration, "anchoredLength" | "schedule">,
  anchor: Date,
  timeZone: string,
  sourceClock?: TreatmentWallClock,
  displacement = 0
): Date | null {
  const repeat = dosage.schedule?.recurrence;
  const retained = getAnchoredCourseDuration(dosage);
  if (!repeat && !retained) return null;
  const calendarStart = resolveRepeatBoundsStart(repeat, timeZone);
  const durationAnchor = retained ? calendarStart ?? anchor : anchor;
  // A skipped date-only midnight is still an authored midnight duration clock.
  const calendarClock = calendarStart && durationAnchor.getTime() === calendarStart.getTime() &&
    CALENDAR_DATE_BOUND.test(repeat!.calendarWindow!.start!) ? LOCAL_DAY_START_CLOCK : undefined;
  const advance = (quantity: CanonicalMeasure | undefined): Date | null => {
    // A <=7-day course has a usable upper horizon, unlike a <=7-day
    // recurrence with no single interval. Reuse calendar/elapsed stepping
    // while keeping those two semantic owners explicit and the source intact.
    const capClock = calendarClock ?? (retained && calendarStart ? undefined : sourceClock);
    const result = durationStepper(
      quantity,
      timeZone,
      durationAnchor,
      "upper-bound",
      capClock
    )?.(durationAnchor);
    if (!result || result <= durationAnchor) return null;
    return displacement ? new Date(result.getTime() + displacement) : result;
  };
  // A scalar duration or a range's upper endpoint can bound the course.
  // A lower endpoint alone states a minimum, never a treatment stop.
  // The original range remains untouched on the dosage.
  const durationEnd = advance(repeat?.courseLength ?? retained?.quantity);
  if (durationEnd) return durationEnd;
  const range = repeat?.courseLengthRange ?? retained?.range;
  return advance(range?.high);
}
function validateRepeatBoundsPeriod(
  repeat: CanonicalRecurrence | undefined,
  timeZone: string,
  displacement = 0
): {
  nominalStart: Date | null;
  nominalEnd: Date | null;
  start: Date | null;
  end: Date | null;
} {
  const bounds = resolveRepeatBoundsPeriod(repeat, timeZone, displacement);
  const { start, end } = bounds;
  if (repeat?.calendarWindow?.start && !start) throw new Error("Timing.repeat.boundsPeriod.start is invalid");
  if (repeat?.calendarWindow?.end && !end) throw new Error("Timing.repeat.boundsPeriod.end is invalid");
  if (start && end && end <= start) throw new Error("Timing.repeat.boundsPeriod end must be after its start");
  return bounds;
}
function positiveInteger(value: number | undefined): number | undefined {
  return value !== undefined && Number.isInteger(value) && value > 0 ? value : undefined;
}
function positiveNumber(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined;
}
/** A known Timing code completes missing cadence fields when the authored
 * fields agree. Preserve independent constraints, such as count or bounds,
 * on the execution copy; explicit positions and complete cadence still own it. */
function prepareTimingCodeCadence(dosage: CanonicalAdministration): CanonicalAdministration {
  const timing = dosage.schedule;
  const repeat = timing?.recurrence;
  if (!timing?.code || timing.explicitEvents?.length || repeat && (
      repeat.frequencyMax !== undefined ||
      repeat.periodMax !== undefined && (repeat.period !== undefined || repeat.periodUnit === undefined) ||
      repeat.frequency !== undefined && repeat.period !== undefined && repeat.periodUnit !== undefined ||
      repeat.anchors?.length)) return dosage;
  const coding = executionTimingCoding(timing);
  const hours = isStandardTimingCoding(coding) && coding?.code
    ? TIMING_CODE_HOURLY_PERIODS[coding.code.toUpperCase()] : undefined;
  let frequency: number, period: number, periodUnit: DurationUnit;
  if (hours) {
    frequency = 1;
    period = hours;
    periodUnit = DurationUnit.Hour;
  } else {
    const daily = standardTimingCodeFrequency(coding);
    if (daily !== undefined) {
      frequency = daily >= 1 ? daily : 1;
      period = daily >= 1 ? 1 : 1 / daily;
      periodUnit = DurationUnit.Day;
    } else {
      const descriptor = isStandardTimingCoding(coding) && coding?.code
        ? timingPreviewDescriptor(coding.code) : undefined;
      if (!repeat && descriptor?.when?.length && descriptor.frequency === undefined &&
          descriptor.period === undefined) {
        // The existing frequency resolver owns configured clocks and event
        // anchors. Give a code-only event its execution recurrence without
        // turning the preserved source code into authored repeat fields.
        return Object.assign({}, dosage, { schedule: Object.assign({}, timing, { recurrence: {} }) });
      }
      if (!descriptor?.period || (descriptor.periodUnit !== DurationUnit.Week &&
          descriptor.periodUnit !== DurationUnit.Month)) return dosage;
      frequency = descriptor.frequency ?? 1;
      period = descriptor.period;
      periodUnit = descriptor.periodUnit;
    }
  }
  // Authored clocks retain their times. Only a known calendar code supplies
  // the missing grid beside them; other positioned cadences keep their owner.
  if (repeat?.clocks?.length && periodUnit !== DurationUnit.Week && periodUnit !== DurationUnit.Month) return dosage;
  let daily: number | undefined;
  if (repeat && (repeat.frequency !== undefined || repeat.period !== undefined || repeat.periodUnit !== undefined)) {
    if (periodUnit === DurationUnit.Week || periodUnit === DurationUnit.Month) {
      // Calendar shorthand completes its own missing fields. It does not turn
      // a month into elapsed seconds or replace independently authored cadence.
      if (repeat.frequency !== undefined && repeat.frequency !== frequency ||
          repeat.period !== undefined && repeat.period !== period ||
          repeat.periodUnit !== undefined && repeat.periodUnit !== periodUnit) return dosage;
    } else {
      daily = frequency * 86400 / (period * INFUSION_TIME_SECONDS[periodUnit]);
      periodUnit = repeat.periodUnit ?? periodUnit;
      const seconds = INFUSION_TIME_SECONDS[periodUnit];
      if (!seconds) return dosage;
      frequency = repeat.frequency ?? (repeat.period !== undefined
        ? daily * repeat.period * seconds / 86400 : frequency);
      period = repeat.period ?? frequency * 86400 / (daily * seconds);
      if (!positiveInteger(frequency) || !positiveNumber(period)) return dosage;
    }
  }
  const cadence: CanonicalRecurrence = { frequency, period, periodUnit };
  // An upper interval bound does not replace a compatible coded cadence when
  // its numeric minimum is absent. Retain the authored maximum on this copy.
  if (repeat?.periodMax !== undefined && (!positiveNumber(repeat.periodMax) || period > repeat.periodMax))
    return dosage;
  if (daily !== undefined && !matchesDailyCodeCadence(daily, cadence)) return dosage;
  // An authored elapsed interval already means one occurrence per interval.
  // Keep it when the hourly code completes the same cadence; daily clinic
  // clocks and incomplete intervals still need the execution copy below.
  if (hours && repeat && repeat.countMax === undefined && repeat.frequency === undefined && frequency === 1 &&
      repeat.period === period && repeat.periodUnit === periodUnit && usesIntervalCadence(cadence))
    return dosage;
  const recurrence: CanonicalRecurrence = Object.assign({}, repeat, cadence);
  return Object.assign({}, dosage, { schedule: Object.assign({}, timing, { recurrence }) });
}
/**
 * Make an executable copy of imported range timing without changing the
 * preserved FHIR object. Scheduling APIs return timestamps rather than a
 * range, so an unanchored range uses its maximum frequency and shortest valid
 * period. Explicit clocks/event anchors are kept and remain authoritative.
 */
function prepareBestEffortTiming(dosage: CanonicalAdministration): CanonicalAdministration {
  const coded = prepareTimingCodeCadence(dosage);
  if (coded !== dosage) return coded;
  const timing = dosage.schedule;
  const repeat = timing?.recurrence;
  if (!timing || !repeat) return dosage;
  // Keep the ordinary path allocation-free. It is also important not to
  // normalize an explicit zero count into "unlimited": range handling only
  // needs an operational copy when a range is actually present.
  if (repeat.countMax === undefined && repeat.frequencyMax === undefined && repeat.periodMax === undefined)
    return dosage;
  const coding = executionTimingCoding(timing);
  const codedDaily = standardTimingCodeFrequency(coding);
  const codedCadence = codedDaily ?? standardTimingCodeFrequency(coding, true);
  const explicitAnchors = Boolean(
    timing.explicitEvents?.length ||
      repeat.clocks?.length ||
      repeat.anchors?.length ||
      codedDaily !== undefined && codedDaily >= 1
  );
  const licensedCode = licensedDailyRangeRecurrence(timing, repeat, codedCadence);
  const frequency = positiveInteger(repeat.frequency);
  const frequencyMax = positiveInteger(repeat.frequencyMax);
  const period = positiveNumber(repeat.period);
  const periodMax = positiveNumber(repeat.periodMax);
  const executableFrequency = explicitAnchors
    ? repeat.frequency
    : frequencyMax && (!frequency || frequencyMax >= frequency)
    ? frequencyMax
    : repeat.frequency;
  const executablePeriod = period ?? periodMax ?? repeat.period;
  const nextRepeat: CanonicalRecurrence = {
    ...(licensedCode ?? repeat),
    // Count ceilings remain ceilings; repeatOccurrenceCap already owns
    // their executable limit without inventing an exact completion.
    frequency: licensedCode?.frequency ?? executableFrequency,
    frequencyMax: undefined,
    period: licensedCode?.period ?? executablePeriod,
    periodMax: undefined,
  };
  return {
    ...dosage,
    schedule: { ...timing,
      // The original ranged cadence was checked before projection. Its code
      // cannot become an exact claim about a different chosen endpoint.
      code: codedCadence !== undefined && nextRepeat.frequency !== undefined &&
        nextRepeat.period !== undefined && nextRepeat.periodUnit &&
        !matchesDailyCodeCadence(codedCadence, nextRepeat) ? undefined : timing.code,
      recurrence: nextRepeat },
  };
}
/** A once-daily frequency uses the institution/default administration clock;
 * longer or non-daily intervals remain anchored to the treatment start. */
function usesIntervalCadence(repeat: CanonicalRecurrence): boolean {
  if (!repeat.period || !repeat.periodUnit) return false;
  if (repeat.frequency === undefined) return true;
  if (repeat.frequency !== 1) return false;
  return repeat.periodUnit !== DurationUnit.Day || repeat.period !== 1;
}
function calendarScanLimit(
  start: Date, end: Date | null | undefined, resultLimit: number, repeat?: CanonicalRecurrence
): number {
  const cadence = repeat && normalizedCalendarInterval(repeat.period, repeat.periodUnit);
  const cadenceDays = cadence?.days ?? (cadence?.months ? cadence.months * 31 : 0);
  // Include the next recurrence even after today's clock has already passed.
  const minimum = Math.max(366, Math.ceil(resultLimit) * Math.max(366, cadenceDays) + 1);
  if (!end) return minimum;
  const spanDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000));
  return Math.max(minimum, spanDays + 3);
}
/** An authored weekday owns a date inside a whole civil-week period. */
function weekdayWholeWeekPeriod(repeat: CanonicalRecurrence, dayFiltered: boolean): number | undefined {
  return repeat.periodUnit === DurationUnit.Day
    ? wholeWeekPeriod(repeat.period, repeat.periodUnit, dayFiltered) : undefined;
}
function resolveDayFilteredSeriesRepeat(
  repeat: CanonicalRecurrence,
  enforceDayFilter: boolean
): CanonicalRecurrence | undefined {
  if (!enforceDayFilter && !repeat.monthDays?.length) {
    return undefined;
  }
  if ((repeat.anchors?.length ?? 0) > 0 || (repeat.clocks?.length ?? 0) > 0) {
    return undefined;
  }
  switch (repeat.periodUnit) {
    case DurationUnit.Day:
      // A whole-week civil period uses the existing weekday selector even
      // when no clock was supplied. Keep the authored recurrence unchanged.
      return weekdayWholeWeekPeriod(repeat, enforceDayFilter) !== undefined ? repeat : undefined;
    case DurationUnit.Week:
    case DurationUnit.Month:
    case DurationUnit.Year:
      return repeat.period ? repeat : undefined;
    case undefined:
      return repeat.period === undefined
        ? { ...repeat, period: 1, periodUnit: repeat.monthDays?.length ? DurationUnit.Month : DurationUnit.Week }
        : undefined;
    default:
      return undefined;
  }
}
interface CalendarDaySelection {
  ordinal?: number;
  dayOfMonth?: readonly number[];
}
const WEEKDAY_TEXT: Readonly<Record<string, string>> = {
  monday: "mon",
  tuesday: "tue",
  wednesday: "wed",
  thursday: "thu",
  friday: "fri",
  saturday: "sat",
  sunday: "sun",
};
/** Resolve typed calendar-day restrictions from grammar or an imported Timing.
 * @param repeat Cadence with month-day membership and optional weekday ordinal.
 * @param anchor Existing recurrence origin used when no weekday ordinal was supplied.
 * @param timeZone Calendar zone for the recurrence origin.
 * @returns The specified day membership and any monthly weekday occurrence.
 */
function resolveCalendarDaySelection(
  repeat: CanonicalRecurrence,
  anchor: Date,
  timeZone: string
): CalendarDaySelection | undefined {
  const dayOfMonth = getTimingMonthDays(repeat);
  const membership = dayOfMonth?.length ? { dayOfMonth } : undefined;
  if ((repeat.periodUnit !== DurationUnit.Month && repeat.periodUnit !== DurationUnit.Year) ||
      !repeat.dayOfWeek?.length) {
    return membership;
  }
  // Annual cadence already selects its recurring month. Share the origin's
  // weekday position while keeping the authored ordinal extension monthly.
  const value = repeat.periodUnit === DurationUnit.Month ? repeat.weekdayOrdinal : undefined;
  if (value === -1 || (value !== undefined && Number.isInteger(value) && value >= 1 && value <= 5))
    return { ...membership, ordinal: value };
  if (membership) return membership;
  const parts = getTimeParts(anchor, timeZone);
  const nextWeek = addLocalDays(startOfLocalDay(anchor, timeZone), 7, timeZone);
  const isLast = getTimeParts(nextWeek, timeZone).month !== parts.month;
  return { ordinal: isLast ? -1 : Math.ceil(parts.day / 7) };
}
/** Match explicit month days and any resolved weekday ordinal.
 * @param date Candidate administration date.
 * @param selection Typed restrictions, absent for an unrestricted calendar.
 * @param timeZone Calendar zone used to read the local day.
 * @returns Whether the candidate satisfies every supplied restriction.
 */
function matchesCalendarDaySelection(
  date: Date,
  selection: CalendarDaySelection | undefined,
  timeZone: string
): boolean {
  if (!selection) return true;
  const parts = getTimeParts(date, timeZone);
  if (selection.dayOfMonth && !arrayIncludes(selection.dayOfMonth, parts.day)) return false;
  if (selection.ordinal === undefined) return true;
  if (selection.ordinal === -1) {
    return getTimeParts(addLocalDays(date, 7, timeZone), timeZone).month !== parts.month;
  }
  return Math.ceil(parts.day / 7) === selection.ordinal;
}
function matchesCalendarDay(
  date: Date,
  dayFilter: Set<string>,
  enforceDayFilter: boolean,
  calendarDays: CalendarDaySelection | undefined,
  timeZone: string
): boolean {
  return (
    (!enforceDayFilter || dayFilter.has(getLocalWeekday(date, timeZone))) &&
    matchesCalendarDaySelection(date, calendarDays, timeZone)
  );
}
function repeatOccurrenceCap(repeat: CanonicalRecurrence): number | undefined {
  const count = repeat.sharedCount ?? repeat;
  const raw = count.countMax ?? count.count;
  return raw === undefined ? undefined : Math.max(0, Math.floor(raw));
}
/** A declared exact count can end an implicit stage; countMax alone is only
 * a ceiling on possible administrations, not proof that N were completed. */
function hasDefiniteAdministrationCount(
  repeat: CanonicalRecurrence | undefined
): repeat is CanonicalRecurrence & {
  count: number;
} {
  return repeat?.count !== undefined && (repeat.countMax === undefined || repeat.countMax === repeat.count);
}
/** Exact phase completion includes the implicit single immediate dose.
 * Upper count allowances alone never establish this completion point. */
function finiteCompletionCount(repeat: CanonicalRecurrence | undefined): number | undefined {
  const declared = repeat?.sharedCount ?? repeat;
  const count = declared?.count ?? (
    repeat?.anchors?.length === 1 && repeat.anchors[0] === TimingEvent.Immediate &&
    !repeat.clocks?.length && repeat.frequency === undefined && repeat.frequencyMax === undefined &&
    repeat.period === undefined && repeat.periodMax === undefined && repeat.periodUnit === undefined ? 1 : undefined
  );
  return count !== undefined && Number.isInteger(count) && count > 0 &&
    (declared?.countMax === undefined || declared.countMax === count) ? count : undefined;
}
function isUnscheduledAdministrationAllowance(
  repeat: CanonicalRecurrence, explicitEvents: readonly string[] | undefined
): boolean {
  const count = repeatOccurrenceCap(repeat);
  return (
    !explicitEvents?.length &&
    count !== undefined && Number.isFinite(count) && count > 0 &&
    repeat.frequency === undefined &&
    repeat.frequencyMax === undefined &&
    repeat.period === undefined &&
    repeat.periodMax === undefined &&
    repeat.periodUnit === undefined &&
    (repeat.dayOfWeek?.length ?? 0) === 0 &&
    (repeat.monthDays?.length ?? 0) === 0 &&
    (repeat.anchors?.length ?? 0) === 0 &&
    (repeat.clocks?.length ?? 0) === 0
  );
}
function isSingleAdministrationAllowance(
  repeat: CanonicalRecurrence, explicitEvents: readonly string[] | undefined
): boolean {
  return repeatOccurrenceCap(repeat) === 1 && isUnscheduledAdministrationAllowance(repeat, explicitEvents);
}
function isSingleAdministrationRepeat(
  repeat: CanonicalRecurrence, explicitEvents: readonly string[] | undefined
): boolean {
  return finiteCompletionCount(repeat) === 1 && isSingleAdministrationAllowance(repeat, explicitEvents);
}
/** Measured external placement needs an instant unless a separate clock
 * or known time anchor already locates the administration. */
function hasUnlocatedMeasuredActivity(dosage: CanonicalAdministration): boolean {
  const repeat = dosage.schedule?.recurrence;
  return !repeat?.clocks?.length && !repeat?.anchors?.length &&
    (parseActivityTimingExtensions(repeat)?.some(activity =>
      activity.offset !== undefined || activity.offsetMin !== undefined || activity.offsetMax !== undefined) ||
      primaryMeasuresActivity(dosage.syntax?.instructionGraph));
}

/** A clinic clock cannot locate a measured activity. An authored elapsed
 * interval remains independently executable on the existing cadence path. */
function requiresActivityClock(dosage: CanonicalAdministration): boolean {
  const repeat = dosage.schedule?.recurrence;
  const unit = repeat?.periodUnit;
  const elapsed = repeat?.period && (unit === DurationUnit.Hour || unit === DurationUnit.Minute || unit === DurationUnit.Second);
  return !elapsed && hasUnlocatedMeasuredActivity(dosage);
}

/** A finite unused allowance can bound supply without defining a dose instant. */
function isUntimedSupplyAllowance(
  dosage: CanonicalAdministration, repeat = dosage.schedule?.recurrence
): boolean {
  return Boolean(!dosage.schedule?.code && repeat &&
    isUnscheduledAdministrationAllowance(repeat, dosage.schedule?.explicitEvents) &&
    (dosage.asNeeded || finiteCompletionCount(repeat) === undefined || parseActivityTimingExtensions(repeat)?.length));
}
function minDate(left: Date, right: Date | null): Date {
  if (!right) {
    return left;
  }
  return right.getTime() < left.getTime() ? right : left;
}
/** Provides the default meal pairing used for AC/PC expansions. */
function getDefaultMealPairs(config: NextDueDoseConfig): string[] {
  return [TimingEvent.Breakfast, TimingEvent.Lunch, TimingEvent.Dinner];
}
const SPECIFIC_BEFORE_MEALS: Record<string, string> = {
  [TimingEvent["Before Breakfast"]]: TimingEvent.Breakfast,
  [TimingEvent["Before Lunch"]]: TimingEvent.Lunch,
  [TimingEvent["Before Dinner"]]: TimingEvent.Dinner,
};
const SPECIFIC_AFTER_MEALS: Record<string, string> = {
  [TimingEvent["After Breakfast"]]: TimingEvent.Breakfast,
  [TimingEvent["After Lunch"]]: TimingEvent.Lunch,
  [TimingEvent["After Dinner"]]: TimingEvent.Dinner,
};
/** An offset range supplies a point only when its authored endpoints agree.
 * Null retains unresolved event timing; undefined retains clinic defaults. */
function resolvedEventOffsetMinutes(repeat: CanonicalRecurrence): number | null | undefined {
  const exact = getExactTimingOffsetMinutes(repeat);
  if (exact !== undefined) return exact;
  if (repeat.offsetMin === undefined && repeat.offsetMax === undefined) return undefined;
  return repeat.offsetMin !== undefined && repeat.offsetMin === repeat.offsetMax ? repeat.offsetMin : null;
}
function unresolvedEventOffset(): never {
  throw new MedicationQuantityCalculationError("timing-required",
    "The event offset range does not specify an exact administration time.");
}
/**
 * Expands a single TimingEvent code into concrete wall-clock entries.
 */
function expandTiming(
  code: string, config: NextDueDoseConfig, repeat: CanonicalRecurrence, capture = false
): ExpandedTime[] {
  const mealOffsets: MealOffsetMap = config.mealOffsets ?? {};
  const eventClock = config.eventClock ?? {};
  const exactOffset = resolvedEventOffsetMinutes(repeat);
  if (exactOffset === null) return [];
  const normalized: ExpandedTime[] = [];
  const clockValue = namedEventClock(code, eventClock);
  if (clockValue) {
    normalized.push({ time: normalizeClock(clockValue), dayShift: 0 });
  } else if (code === TimingEvent["Before Meal"]) {
    for (const meal of getDefaultMealPairs(config)) {
      const base = eventClock[meal];
      if (!base) {
        continue;
      }
      const entry = applyOffset(normalizeClock(base), exactOffset !== undefined ? 0 : mealOffsets[code] ?? 0);
      if (capture) entry.origins = [{ kind: "anchor", code, event: meal }];
      normalized.push(entry);
    }
  } else if (code === TimingEvent["After Meal"]) {
    for (const meal of getDefaultMealPairs(config)) {
      const base = eventClock[meal];
      if (!base) {
        continue;
      }
      const entry = applyOffset(normalizeClock(base), exactOffset !== undefined ? 0 : mealOffsets[code] ?? 0);
      if (capture) entry.origins = [{ kind: "anchor", code, event: meal }];
      normalized.push(entry);
    }
  } else if (code === TimingEvent.Meal) {
    for (const meal of getDefaultMealPairs(config)) {
      const base = eventClock[meal];
      if (!base) {
        continue;
      }
      const entry: ExpandedTime = { time: normalizeClock(base), dayShift: 0 };
      if (capture) entry.origins = [{ kind: "anchor", code, event: meal }];
      normalized.push(entry);
    }
  } else if (code in SPECIFIC_BEFORE_MEALS) {
    const mealCode = SPECIFIC_BEFORE_MEALS[code];
    const base = eventClock[mealCode];
    if (base) {
      const baseClock = normalizeClock(base);
      const offset =
        exactOffset !== undefined ? 0 : mealOffsets[code] ?? mealOffsets[TimingEvent["Before Meal"]] ?? 0;
      normalized.push(offset ? applyOffset(baseClock, offset) : { time: baseClock, dayShift: 0 });
    }
  } else if (code in SPECIFIC_AFTER_MEALS) {
    const mealCode = SPECIFIC_AFTER_MEALS[code];
    const base = eventClock[mealCode];
    if (base) {
      const baseClock = normalizeClock(base);
      const offset =
        exactOffset !== undefined ? 0 : mealOffsets[code] ?? mealOffsets[TimingEvent["After Meal"]] ?? 0;
      normalized.push(offset ? applyOffset(baseClock, offset) : { time: baseClock, dayShift: 0 });
    }
  }
  if (exactOffset !== undefined && normalized.length) {
    return normalized.map(entry => {
      const offsetEntry = exactEventClock(entry.time, signedEventOffset(code, exactOffset));
      if (entry.origins) offsetEntry.origins = entry.origins;
      return offsetEntry;
    });
  }
  return normalized;
}
/** The clocks this event gives on its own day; "with meals" gives several. */
export function eventVisitClocks(code: string, repeat: CanonicalRecurrence, config: Omit<NextDueDoseConfig, "timeZone">): string[] {
  return expandTiming(code, config as NextDueDoseConfig, repeat).filter(entry => !entry.dayShift).map(entry => entry.time);
}
/** Relative meal positions also identify their underlying meal, even
 * when a written clock directly supplies the administration time. */
function timingAnchorOrigin(code: TimingEvent): DueDoseOrigin {
  const event = SPECIFIC_BEFORE_MEALS[code] ?? SPECIFIC_AFTER_MEALS[code];
  return event ? { kind: "anchor", code, event } : { kind: "anchor", code };
}
/** Consolidates TimingEvent arrays into a deduplicated/sorted clock list. */
function expandWhenCodes(
  whenCodes: readonly TimingEvent[],
  config: NextDueDoseConfig,
  repeat: CanonicalRecurrence,
  allowFallback: boolean | "named-meals" = false, capture = false, requireComplete = false
): ExpandedTime[] {
  const entries: ExpandedTime[] = [];
  const seen = new Set<string>();
  const representatives = capture ? new Map<string, ExpandedTime>() : undefined;
  let missingPosition = false;
  for (const code of whenCodes) {
    if (code === TimingEvent.Immediate) {
      continue;
    }
    let expansions = expandTiming(code, config, repeat, capture);
    // A separate clock leaves an independent meal's default intact.
    // An unresolved range cannot use a default as a known event time.
    if (!expansions.length && (allowFallback === true ||
        allowFallback === "named-meals" && isSpecificMealTimingEvent(code)))
      expansions = inferWhenFallbackEntries(code, repeat, capture);
    // A coincident event has a known position even when its time merges.
    if (!expansions.length && requireComplete) missingPosition = true;
    for (const expansion of expansions) {
      const key = expansion.eventTime === undefined ? `${expansion.dayShift}|${expansion.time}`
        : `${expansion.dayShift}|${expansion.time}|${expansion.eventTime}|${expansion.elapsedOffsetMinutes}`;
      if (capture && !expansion.origins) expansion.origins = [timingAnchorOrigin(code)];
      if (seen.has(key)) {
        const selected = representatives?.get(key);
        if (selected) mergeDueOrigins(selected.origins!, expansion.origins);
        continue;
      }
      seen.add(key);
      representatives?.set(key, expansion);
      entries.push(expansion);
    }
  }
  // Only a wholly unpositioned plan can still use frequency defaults.
  if (missingPosition && (entries.length || repeat.clocks?.length)) incompleteDailyPositions();
  return entries.sort((a, b) => {
    if (a.dayShift !== b.dayShift) {
      return a.dayShift - b.dayShift;
    }
    return a.time.localeCompare(b.time);
  });
}
const DEFAULT_WHEN_FALLBACK_CLOCKS: Record<string, string[]> = {
  [TimingEvent.Wake]: ["06:00:00"],
  [TimingEvent["Early Morning"]]: ["06:00:00"],
  [TimingEvent.Morning]: ["08:00:00"],
  [TimingEvent["Late Morning"]]: ["10:00:00"],
  [TimingEvent.Breakfast]: ["08:00:00"],
  [TimingEvent["Before Breakfast"]]: ["07:30:00"],
  [TimingEvent["After Breakfast"]]: ["08:30:00"],
  [TimingEvent.Noon]: ["12:00:00"],
  [TimingEvent.Lunch]: ["12:30:00"],
  [TimingEvent["Before Lunch"]]: ["12:00:00"],
  [TimingEvent["After Lunch"]]: ["13:00:00"],
  [TimingEvent["Early Afternoon"]]: ["14:00:00"],
  [TimingEvent.Afternoon]: ["15:00:00"],
  [TimingEvent["Late Afternoon"]]: ["16:00:00"],
  [TimingEvent["Early Evening"]]: ["18:00:00"],
  [TimingEvent.Evening]: ["19:00:00"],
  [TimingEvent["Late Evening"]]: ["20:00:00"],
  [TimingEvent.Dinner]: ["18:30:00"],
  [TimingEvent["Before Dinner"]]: ["18:00:00"],
  [TimingEvent["After Dinner"]]: ["19:00:00"],
  [TimingEvent.Night]: ["21:00:00"],
  [TimingEvent["Before Sleep"]]: ["22:00:00"],
  [TimingEvent["After Sleep"]]: ["06:30:00"],
  [TimingEvent.Meal]: ["08:00:00", "12:30:00", "18:30:00"],
  [TimingEvent["Before Meal"]]: ["07:30:00", "12:00:00", "18:00:00"],
  [TimingEvent["After Meal"]]: ["08:30:00", "13:00:00", "19:00:00"],
};
function inferWhenFallbackEntries(code: string, repeat: CanonicalRecurrence, capture = false): ExpandedTime[] {
  const exactOffset = resolvedEventOffsetMinutes(repeat);
  if (exactOffset === null) return [];
  let fallbackClocks = DEFAULT_WHEN_FALLBACK_CLOCKS[code];
  if (exactOffset !== undefined) {
    if (code === TimingEvent["Before Meal"] || code === TimingEvent["After Meal"]) {
      fallbackClocks = DEFAULT_WHEN_FALLBACK_CLOCKS[TimingEvent.Meal];
    } else if (code in SPECIFIC_BEFORE_MEALS) {
      fallbackClocks = DEFAULT_WHEN_FALLBACK_CLOCKS[SPECIFIC_BEFORE_MEALS[code]];
    } else if (code in SPECIFIC_AFTER_MEALS) {
      fallbackClocks = DEFAULT_WHEN_FALLBACK_CLOCKS[SPECIFIC_AFTER_MEALS[code]];
    }
  }
  const meals = capture && (code === TimingEvent.Meal || code === TimingEvent["Before Meal"] ||
    code === TimingEvent["After Meal"])
    ? [TimingEvent.Breakfast, TimingEvent.Lunch, TimingEvent.Dinner] : undefined;
  const entries: ExpandedTime[] = [];
  for (const clock of fallbackClocks ?? []) {
    const normalized = normalizeClock(clock);
    const entry = exactOffset !== undefined
      ? exactEventClock(normalized, signedEventOffset(code, exactOffset))
      : { time: normalized, dayShift: 0 };
    if (meals) entry.origins = [{ kind: "anchor", code, event: meals[entries.length] }];
    entries.push(entry);
  }
  return entries;
}
/** Deferred callers retain their own quota and actual supply window. */
type ExplicitEventStatus = {
  possible: boolean; from?: Date; end?: Date;
  /** Only a resolved event position can independently open a dated visit. */
  requireClock?: boolean;
  unlocatedVisitDate?: true;
  /** An eligible suffix alone does not prove the whole appointment list opened. */
  clippedPrefix?: boolean;
  /** Complete source instants that belong outside this admission window. */
  outsideWindow?: number;
  /** The enclosing calendar filter also owns possible dates of a partial event. */
  eligibleDate?: (date: Date) => boolean;
  /** Range coordinates may precede the actual local-date domain after a delay. */
  eligibleDateOffsetMs?: number;
};
/** What one requested supply total could not include. Member, stage, cycle
 * and clock-plan owners only record here. calculateTotalUnits alone decides
 * between a labelled subtotal and the original diagnostic. */
type SupplyShortfall = {
  visit?: MedicationQuantityCalculationError;
  rounds?: MedicationQuantityCalculationError;
  coincident?: true;
};
const VISIT_SUBTOTAL_NOTE = "Subtotal only. An appointment without a resolved time was not counted.";
const COINCIDENT_CLOCK_NOTE =
  "Two prescribed daily positions resolve to the same time and were counted once. Review the clocks before using this total.";
const ROUNDS_SUBTOTAL_NOTE =
  "Scheduled subtotal only. The upper frequency needs rounds compatible with the time limits.";

/** A partial date without a parent event status: an untimed appointment
 * leaves a subtotal; any other partial precision keeps the diagnostic. */
function recordPartialSupply(unlocatedVisitDate: boolean | undefined, shortfall: SupplyShortfall | undefined): void {
  if (!shortfall || !unlocatedVisitDate) unresolvedExplicitEventSupply();
  shortfall.visit = unlocatedVisit();
}

function unlocatedVisit(): MedicationQuantityCalculationError {
  return new MedicationQuantityCalculationError("timing-required",
    "An independent appointment needs an administration time.");
}

/** An upper-frequency plan only raises a concrete plan. Rounds that cannot run
 * leave the concrete quantity as the known part. */
function optionalUpperPlan<T>(run: () => T, shortfall: SupplyShortfall | undefined): T | undefined {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof IncompatibleRounds) || !shortfall) throw error;
    shortfall.rounds = error;
    return undefined;
  }
}

/** The concrete plan keeps the authored lower frequency. Without clocks or a
 * code, best-effort timing would otherwise promote it to the upper one. */
function concreteSupplyCadence(dosage: CanonicalAdministration): CanonicalAdministration {
  const repeat = dosage.schedule?.recurrence;
  if (!repeat || repeat.frequencyMax === undefined || !positiveInteger(repeat.frequency) ||
      dosage.schedule!.code?.coding?.length || repeat.clocks?.length || repeat.anchors?.length) return dosage;
  return { ...dosage, schedule: { ...dosage.schedule!, recurrence: { ...repeat, frequencyMax: undefined } } };
}

/** A total that leaves eligible doses out is never the interval's maximum. */
function markSubtotal(result: TotalUnitsResult): void {
  result.quantityKind = "scheduled";
  result.incomplete = true;
}

/** The single reading of everything a requested total left out. */
function reportSupplyShortfall(result: TotalUnitsResult, shortfall: SupplyShortfall): TotalUnitsResult {
  const error = shortfall.visit ?? shortfall.rounds;
  if (!error && !shortfall.coincident) return result;
  if (error && !(result.totalUnits > 0)) throw error;
  markSubtotal(result);
  const notes = [
    shortfall.visit && VISIT_SUBTOTAL_NOTE,
    shortfall.rounds && ROUNDS_SUBTOTAL_NOTE,
    shortfall.coincident && COINCIDENT_CLOCK_NOTE,
  ].filter((note): note is string => !!note && !result.explanation?.includes(note));
  if (notes.length) result.explanation = [...notes, result.explanation].filter(Boolean).join(" ");
  return result;
}
function unresolvedExplicitEventSupply(): never {
  throw new MedicationQuantityCalculationError("timing-required",
    "The remaining explicit events have only year or month precision or an unresolved event offset; supply calculation requires a resolved administration date.");
}
function exactTimingEventOccurrences(
  dosage: CanonicalAdministration,
  timing: CanonicalTiming,
  repeat: CanonicalRecurrence | undefined,
  config: NextDueDoseConfig,
  from: Date,
  orderedAt: Date | null,
  courseEnd: Date | null,
  timeZone: string,
  limit: number,
  priorCount: number,
  derivePriorCount: boolean,
  quantityEstimation = false,
  eventStatus?: ExplicitEventStatus,
  dateEligibility?: Pick<ExplicitEventStatus, "eligibleDate" | "eligibleDateOffsetMs">,
  capture = false,
  unlocatedVisitDate = false,
  shortfall?: SupplyShortfall
): Occurrence[] | undefined {
  if (!timing.explicitEvents?.length) return undefined;
  const whenCodes = repeat?.anchors ?? [];
  const unresolvedOffset = !!repeat && whenCodes.some(code => code !== TimingEvent.Immediate) &&
    resolvedEventOffsetMinutes(repeat) === null;
  const qualified = repeat && singleQualifiedClock(dosage, repeat, capture, config);
  const expanded = qualified ? [qualified] : repeat ? selectDailyMealClockEntries(dosage, repeat,
    expandWhenCodes(whenCodes, config, repeat, repeat.clocks?.length ? "named-meals" : true, capture)) : [];
  if (!qualified) for (const clock of repeat?.clocks ?? []) {
    expanded.push(clockEntry(clock, capture));
  }
  // Only a date needs a clock. An explicit timestamp has its own instant.
  const unresolvedDate = hasUnlocatedMeasuredActivity(dosage) ||
    !expanded.length && !unresolvedOffset && (unlocatedVisitDate || eventStatus?.requireClock ||
      finiteCompletionCount(repeat) !== undefined && timing.explicitEvents.some(value => value.length > 10));
  // Explicit dates already select their occurrences; never infer an ordinal
  // from the query anchor. Apply only the supplied month-day membership here.
  const dayOfMonth = getTimingMonthDays(repeat);
  const calendarDays = dayOfMonth ? { dayOfMonth } : undefined;
  const candidates: Date[] = [];
  const origins = capture ? new Map<Date, DueDoseOrigin[]>() : undefined;
  const record = (candidate: Date, value: string, entry?: ExpandedTime) => {
    candidates.push(candidate);
    if (!expanded.length && eventStatus?.outsideWindow !== undefined && (candidate < begin || queryEnd && candidate >= queryEnd))
      eventStatus.outsideWindow++;
    if (origins) origins.set(candidate, [{ kind: "date", value }, ...entry?.origins ?? []]);
  };
  const queryFrom = eventStatus?.from ?? from;
  const queryEnd = earlierDate(courseEnd, eventStatus?.end ?? null);
  const begin = orderedAt && orderedAt > queryFrom ? orderedAt : queryFrom;
  // Calendar feasibility is independent of supply deferral. A due-time
  // query keeps its ordinary partial-date policy while honoring exclusions.
  const calendar = eventStatus?.eligibleDate ? eventStatus : dateEligibility;
  const eligibleDate = calendar?.eligibleDate;
  // Only prove disjointness from known calendar bounds. These widened bounds
  // are possibilities, never selected administration instants.
  const rangeClocks = unresolvedOffset && repeat?.offsetMin !== undefined && repeat.offsetMax !== undefined
    ? whenCodes.filter(code => code !== TimingEvent.Immediate).map(code => {
      const a = signedEventOffset(code, repeat.offsetMin!), b = signedEventOffset(code, repeat.offsetMax!);
      return { low: Math.min(a, b), high: Math.max(a, b),
        clocks: selectDailyMealClockEntries(dosage, repeat, expandWhenCodes([code], config,
          { ...repeat, offset: 0, offsetMin: undefined, offsetMax: undefined }, !repeat.clocks?.length)) };
    }) : undefined;
  let low = Number.POSITIVE_INFINITY, high = Number.NEGATIVE_INFINITY;
  if (rangeClocks) for (const entry of rangeClocks) {
    low = Math.min(low, entry.low);
    high = Math.max(high, entry.high);
  }
  const possibleRangeMayIntersect = (opening: number, closing: number, inclusiveEnd: boolean, checkCalendar = true): boolean => {
    const first = Math.max(opening, begin.getTime());
    const last = queryEnd ? Math.min(closing, queryEnd.getTime()) : closing;
    const closed = inclusiveEnd && (!queryEnd || closing < queryEnd.getTime());
    if (first > last || first === last && !closed) return false;
    if (!eligibleDate || !checkCalendar) return true;
    // These are possible local-date slices, never chosen dose instants.
    // The predicate already applies any administration delay; only the
    // slice boundaries must be visited in that same actual-date domain.
    const shift = calendar?.eligibleDateOffsetMs ?? 0;
    let day = new Date(first + shift);
    const stop = last + shift;
    while (day.getTime() < stop || closed && day.getTime() === stop) {
      if (eligibleDate(shift ? new Date(day.getTime() - shift) : day)) return true;
      day = addLocalDays(startOfLocalDay(day, timeZone), 1, timeZone);
    }
    return false;
  };
  const offsetRangeMayIntersect = (start: Date | null, end: Date | null, dated = false, checkCalendar = true): boolean => {
    if (queryEnd && begin >= queryEnd) return false;
    if (!start || !end || repeat?.offsetMin === undefined || repeat.offsetMax === undefined) return true;
    if (dated && rangeClocks?.length && rangeClocks.every(entry => entry.clocks.length)) {
      for (const entry of rangeClocks) for (const clock of entry.clocks) {
        const anchor = resolveExpandedTime(start, clock, timeZone);
        if (!anchor) continue;
        const opening = anchor.getTime() + entry.low * 60000;
        const closing = anchor.getTime() + entry.high * 60000;
        if (possibleRangeMayIntersect(opening, closing, true)) return true;
      }
      return false;
    }
    const opening = start.getTime() + low * 60000, closing = end.getTime() + high * 60000;
    return possibleRangeMayIntersect(opening, closing, false, checkCalendar);
  };
  let partialEvent = false;
  let unresolvedOffsetEvent = false;
  for (const value of timing.explicitEvents) {
    // FHIR dateTime permits year/month precision. It names no exact dose
    // instant and must not spend an occurrence slot or become midnight.
    if (/^\d{4}(?:-\d{2})?$/u.test(value)) {
      if ((quantityEstimation || eventStatus || unresolvedOffset) && !partialEvent) {
        const year = Number(value.slice(0, 4));
        const wholeYear = value.length === 4;
        const month = wholeYear ? 1 : Number(value.slice(5));
        // These bound the possible date range; they are never dose instants.
        const start = calendarBoundaryDate(timeZone, year, month, 1, 0, 0, 0);
        const end = calendarBoundaryDate(timeZone,
          wholeYear || month === 12 ? year + 1 : year,
          wholeYear || month === 12 ? 1 : month + 1, 1, 0, 0, 0);
        if (unresolvedOffset) {
          // Reject a wholly disjoint interval before visiting source days.
          // This coarse proof must not invoke calendar eligibility a second time.
          if (offsetRangeMayIntersect(start, end, false, false)) {
            if (start && end && (repeat?.dayOfWeek?.length || calendarDays ||
                rangeClocks?.length && rangeClocks.every(entry => entry.clocks.length) &&
                  whenCodes.every(code => code === TimingEvent.Immediate || expandTiming(code, config,
                    { ...repeat, offset: 0, offsetMin: undefined, offsetMax: undefined }).length))) {
              // Invert the extreme elapsed offsets before rounding to a source
              // day. Keep the original end for the exact, per-clock test below.
              const sourceBegin = Number.isFinite(high) ? new Date(begin.getTime() - high * 60000) : start;
              const stop = queryEnd && Number.isFinite(low) ? minDate(end, new Date(queryEnd.getTime() - low * 60000)) : end;
              let day = sourceBegin > start ? startOfLocalDay(sourceBegin, timeZone) : start;
              for (; day < stop && !unresolvedOffsetEvent; day = addLocalDays(day, 1, timeZone)) {
                if (matchesCalendarDaySelection(day, calendarDays, timeZone) &&
                    (!repeat?.dayOfWeek?.length || arrayIncludes(repeat.dayOfWeek, getLocalWeekday(day, timeZone))))
                  unresolvedOffsetEvent = offsetRangeMayIntersect(day,
                    earlierDate(addLocalDays(day, 1, timeZone), end), true);
              }
            } else unresolvedOffsetEvent ||= offsetRangeMayIntersect(start, end);
          }
          if (!expanded.length) continue;
        }
        partialEvent = !start || !end;
        if (start && end) {
          if (!expanded.length && !calendarDays && !repeat?.dayOfWeek?.length && !eligibleDate) partialEvent = end! > begin &&
            (!queryEnd || start < queryEnd && begin < queryEnd);
          else for (const entry of expanded.length ? expanded : [undefined]) {
            const elapsed = entry?.elapsedOffsetMinutes === undefined ? undefined : entry.elapsedOffsetMinutes * 60000;
            const opening = elapsed !== undefined ? start
              : entry?.dayShift ? addLocalDays(start, entry.dayShift, timeZone) : start;
            const closing = elapsed !== undefined ? end
              : entry?.dayShift ? addLocalDays(end, entry.dayShift, timeZone) : end;
            const sourceBegin = elapsed === undefined ? begin : new Date(begin.getTime() - elapsed);
            const sourceEnd = queryEnd && elapsed !== undefined ? new Date(queryEnd.getTime() - elapsed) : queryEnd;
            const stop = earlierDate(closing, sourceEnd)!;
            const actualStop = elapsed === undefined ? stop : new Date(stop.getTime() + elapsed);
            let day = sourceBegin > opening ? startOfLocalDay(sourceBegin, timeZone) : opening;
            // Test possibility only: these clocks never become a selected
            // event date or spend a count. Reuse exact-event local resolution,
            // including skipped clocks, before declaring a window disjoint.
            while (day < stop) {
              const nominalDay = elapsed === undefined && entry?.dayShift
                ? addLocalDays(day, -entry.dayShift, timeZone) : day;
              const possible = entry ? resolveExpandedTime(nominalDay, entry, timeZone) : day;
              if (possible && (entry ? possible >= begin : actualStop > begin) && possible < actualStop &&
                  matchesCalendarDaySelection(nominalDay, calendarDays, timeZone) &&
                  (!repeat?.dayOfWeek?.length || arrayIncludes(repeat.dayOfWeek, getLocalWeekday(nominalDay, timeZone))) &&
                  (entry ? !eligibleDate || eligibleDate(possible)
                    : possibleRangeMayIntersect(day.getTime(), Math.min(
                      addLocalDays(day, 1, timeZone).getTime(), stop.getTime(), end?.getTime() ?? Infinity), false))) {
                partialEvent = true; break;
              }
              day = addLocalDays(day, 1, timeZone);
            }
            if (partialEvent) break;
          }
        }
      }
      // A month or year appointment is as untimed as a bare date. A counted
      // owner reads this status, so the known doses can stay a subtotal.
      if (partialEvent && eventStatus && (eventStatus.requireClock || unlocatedVisitDate))
        eventStatus.unlocatedVisitDate = true;
      continue;
    }
    const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})$/u);
    if (dateOnly) {
      const day = calendarBoundaryDate(
        timeZone,
        Number(dateOnly[1]),
        Number(dateOnly[2]),
        Number(dateOnly[3]),
        0,
        0,
        0
      );
      // Calendar membership belongs to the authored event day. Its lead/lag
      // can move the administration into another day without changing that selector.
      if (!day || !matchesCalendarDaySelection(day, calendarDays, timeZone)) continue;
      if (unresolvedDate) {
        if (eventStatus && (eventStatus.requireClock || unlocatedVisitDate)) eventStatus.unlocatedVisitDate = true;
        // A date may admit an administration without specifying its instant.
        // Complete timestamps in this same list retain their independent proof.
        if ((quantityEstimation || eventStatus) &&
            (!repeat?.dayOfWeek?.length || arrayIncludes(repeat.dayOfWeek, getLocalWeekday(day, timeZone))))
          partialEvent ||= possibleRangeMayIntersect(day.getTime(),
            addLocalDays(day, 1, timeZone).getTime(), false);
        continue;
      }
      if (unresolvedOffset) unresolvedOffsetEvent ||= offsetRangeMayIntersect(day,
        startOfLocalDay(addLocalDays(day, 1, timeZone), timeZone), true);
      if (expanded.length) {
        for (const entry of expanded) {
          const target = resolveExpandedTime(day, entry, timeZone);
          if (target) record(target, value, entry);
        }
      } else if (!unresolvedOffset) {
        record(day, value);
      }
      continue;
    }
    const instant = new Date(value);
    if (!Number.isNaN(instant.getTime()) && matchesCalendarDaySelection(instant, calendarDays, timeZone))
      record(instant, value);
  }
  const countCap = repeat ? repeatOccurrenceCap(repeat) : undefined;
  candidates.sort((left, right) => left.getTime() - right.getTime());
  const unique: Date[] = [];
  let historicalCount = 0;
  let previousTime: number | undefined;
  for (const candidate of candidates) {
    const time = candidate.getTime();
    if (time === previousTime) {
      const previous = origins?.get(unique[unique.length - 1]);
      if (previous && unique[unique.length - 1].getTime() === time)
        mergeDueOrigins(previous, origins?.get(candidate));
      continue;
    }
    previousTime = time;
    if (
      derivePriorCount &&
      (!orderedAt || candidate >= orderedAt) &&
      candidate < from &&
      (!courseEnd || candidate < courseEnd)
    ) {
      historicalCount += 1;
    }
    if (candidate < from) {
      if (eventStatus?.requireClock) eventStatus.clippedPrefix = true;
      continue;
    }
    if (orderedAt && candidate < orderedAt) continue;
    if (courseEnd && candidate >= courseEnd) continue;
    unique.push(candidate);
  }
  // Actual records can prove that no allowance remains for unresolved dates.
  // An open non-PRN plan keeps its existing inferred-history policy; records
  // never turn a partial date into an invented administration timestamp.
  const unresolvedEvent = partialEvent || unresolvedOffsetEvent;
  const exhaustedPartialCount = quantityEstimation && unresolvedEvent && countCap !== undefined && priorCount >= countCap;
  const effectivePriorCount = derivePriorCount && !exhaustedPartialCount ? historicalCount : priorCount;
  const remaining =
    countCap === undefined ? limit : Math.max(0, Math.min(limit, countCap - effectivePriorCount));
  if (eventStatus) eventStatus.possible = eventStatus.possible || unresolvedEvent;
  else if (unresolvedEvent && remaining > unique.length && (quantityEstimation || !unique.length)) {
    if (unresolvedOffsetEvent) unresolvedEventOffset();
    if (quantityEstimation) recordPartialSupply(unlocatedVisitDate, shortfall);
  }
  return unique.slice(0, remaining).map(candidate =>
    withOccurrenceOrigin(formatZonedIso(candidate, timeZone), origins?.get(candidate)));
}
function mergeFrequencyDefaults(
  base?: FrequencyFallbackTimes,
  override?: FrequencyFallbackTimes
): FrequencyFallbackTimes | undefined {
  if (!base && !override) {
    return undefined;
  }
  const merged: FrequencyFallbackTimes = {};
  if (base?.byCode || override?.byCode) {
    merged.byCode = { ...(base?.byCode ?? {}), ...(override?.byCode ?? {}) };
  }
  if (base?.byFrequency || override?.byFrequency) {
    merged.byFrequency = { ...(base?.byFrequency ?? {}), ...(override?.byFrequency ?? {}) };
  }
  return merged;
}
/** Per-call clock and meal preferences override the shared configuration.
 * Each execution API keeps its own time-zone requirement and window policy. */
function resolveExecutionConfig(
  options: Pick<NextDueDoseOptions, "config" | "eventClock" | "mealOffsets" | "frequencyDefaults">,
  timeZone: string
): NextDueDoseConfig {
  return {
    timeZone,
    eventClock: { ...(options.config?.eventClock ?? {}), ...(options.eventClock ?? {}) },
    mealOffsets: { ...(options.config?.mealOffsets ?? {}), ...(options.mealOffsets ?? {}) },
    frequencyDefaults: mergeFrequencyDefaults(options.config?.frequencyDefaults, options.frequencyDefaults),
  };
}

function inferDailyFrequencyClocks(frequency: number): string[] {
  if (!Number.isFinite(frequency) || frequency <= 0) {
    return [];
  }
  if (frequency === 1) {
    return ["09:00:00"];
  }
  const startMinutes = 8 * 60;
  const endMinutes = 20 * 60;
  const spanMinutes = endMinutes - startMinutes;
  const clocks = new Set<string>();
  for (let index = 0; index < frequency; index += 1) {
    const minutes = startMinutes + Math.round((spanMinutes * index) / (frequency - 1));
    const hour = Math.floor(minutes / SECONDS_PER_MINUTE);
    const minute = minutes % SECONDS_PER_MINUTE;
    clocks.add(`${pad(hour)}:${pad(minute)}:00`);
  }
  return Array.from(clocks).sort();
}
type TimingCoding = NonNullable<NonNullable<CanonicalTiming["code"]>["coding"]>[number];
/** A supplied coding system owns code identity. Systemless abbreviations keep
 * the established shorthand policy; local codes remain institution-map keys. */
function isStandardTimingCoding(coding: TimingCoding | undefined): boolean {
  return hasStandardTimingSystem(coding);
}
/** Daily codes select institution clocks. Hourly cadence is used only for
 * consistency checks, never to turn elapsed intervals into daily clocks. */
function standardTimingCodeFrequency(coding: TimingCoding | undefined, includeIntervals = false): number | undefined {
  if (!isStandardTimingCoding(coding)) return undefined;
  const code = coding!.code!.toUpperCase();
  const daily = TIMING_CODE_DAILY_FREQUENCIES[code];
  if (daily !== undefined || !includeIntervals) return daily;
  const hours = TIMING_CODE_HOURLY_PERIODS[code];
  return hours === undefined ? undefined : 24 / hours;
}
/** Missing event clocks can defer to a complete cadence; an explicit clock
 * list remains authoritative even when none of its entries can be realized. */
function canFallbackToCadence(
  repeat: CanonicalRecurrence, expanded: readonly ClockEntry[], enforceDayFilter: boolean
): boolean {
  return expanded.length === 0 && !repeat.clocks?.length &&
    ((!!repeat.frequency && !!repeat.period && !!repeat.periodUnit) ||
      (repeat.anchors?.length === 1 && repeat.anchors[0] === TimingEvent.Immediate &&
        usesIntervalCadence(repeat) && isDayFilteredIntervalSupported(repeat, enforceDayFilter)));
}

/** A relative clock on the selected administration constrains default
 * rounds. It is not an exact clock or a limit on an unrelated instruction.
 * A single boundary applies throughout. Repeated boundaries with the same
 * relation pair in chronological order with their respective rounds. */
function checkAdministrationRounds(dosage: CanonicalAdministration, clocks: readonly string[]): void {
  if (!clocks.length) return;
  const limits = primaryRoundLimits(dosage.syntax?.instructionGraph);
  if (!limits) return;
  const difference = (time: string, anchor: string) => {
    const target = parseClockParts(anchor);
    const actual = parseClockParts(time);
    return ((actual.hour - target.hour) * 3600 + (actual.minute - target.minute) * 60 +
      actual.second - target.second) * 1000 + actual.milliseconds - target.milliseconds;
  };
  // A measured limit selects one exact same-day position. Use the same
  // displacement when ordering the limits and checking the chosen round.
  const displacement = (limit: AdviceClockLimit, ordering = false): number =>
    measuredClockShiftSeconds(limit.quantity, limit.relation === "before", ordering) * 1000;
  const chronological = (a: AdviceClockLimit, b: AdviceClockLimit, ordering = false) => {
    const left = normalizeClock(a.time), right = normalizeClock(b.time);
    return a.quantity || b.quantity
      ? difference(left, right) + displacement(a, ordering) - displacement(b, ordering)
      : left.localeCompare(right);
  };
  const byPosition = (a: AdviceClockLimit, b: AdviceClockLimit) => chronological(a, b, true);
  // The extractor owns these arrays, including for detached input.
  const before = limits.before?.sort(byPosition);
  const after = limits.after?.sort(byPosition);
  // Disjoint limits belong to separate rounds. Two exact positions can
  // also occur in reverse order. A shared window still applies throughout.
  const meets = (time: string) => (limit: AdviceClockLimit): boolean => {
      const anchor = normalizeClock(limit.time);
      if (!limit.quantity) return limit.relation === "before" ? time < anchor : time > anchor;
      const range = limit.quantity.range;
      const comparator = limit.quantity.comparator;
      const unit = getQuantityDurationUnit(limit.quantity);
      const seconds = unit && INFUSION_TIME_SECONDS[unit];
      const delay = difference(time, anchor) * (limit.relation === "before" ? -1 : 1);
      if (range && !comparator && range.low !== undefined && range.high !== undefined &&
          range.low >= 0 && range.high >= range.low && Number.isFinite(range.high)) {
        if (!seconds) return false;
        return delay >= range.low * seconds * 1000 && delay <= range.high * seconds * 1000;
      }
      if (comparator && !range && limit.quantity.value !== undefined &&
          Number.isFinite(limit.quantity.value) && limit.quantity.value >= 0) {
        if (!seconds) return false;
        const bound = limit.quantity.value * seconds * 1000;
        switch (comparator) {
          case ">=": return delay >= bound;
          case ">": return delay > bound;
          case "<=": return delay > 0 && delay <= bound;
          case "<": return delay > 0 && delay < bound;
          case "~": return delay === bound;
          default: return false;
        }
      }
      return difference(time, anchor) === displacement(limit);
  };
  let beforeRound: number | undefined;
  if (clocks.length === 2 && before?.length === 1 && after?.length === 1) {
    const order = chronological(before[0], after[0]);
    if (order <= 0) beforeRound = 0;
    else if (order > 0) {
      // A measured limit names one position, so the other limit, measured
      // or not, belongs to the other round.
      if (before[0].quantity || after[0].quantity) beforeRound = 1;
    } else {
      // A measured range has no single position to order. Its own range
      // check identifies the round each limit describes.
      const [first, second] = clocks.map(clock => meets(normalizeClock(clock)));
      if (!(first(before[0]) && first(after[0]) && second(before[0]) && second(after[0])))
        beforeRound = first(before[0]) && second(after[0]) ? 0 : second(before[0]) && first(after[0]) ? 1 : undefined;
    }
  }
  for (let i = 0; i < clocks.length; i++) {
    const satisfies = meets(normalizeClock(clocks[i]));
    if (limits.choices?.some(options =>
          !options.some(option => satisfies(option) && (!option.and || option.and.every(satisfies)))) ||
        before && (beforeRound === undefined || i === beforeRound) && (before.length !== 1 && before.length !== clocks.length ||
          !satisfies(before[before.length === 1 ? 0 : i])) ||
        after && (beforeRound === undefined || i !== beforeRound) && (after.length !== 1 && after.length !== clocks.length ||
          !satisfies(after[after.length === 1 ? 0 : i])))
      throw new IncompatibleRounds("timing-required",
        "The default rounds do not satisfy the administration time limits. Specify compatible clocks.");
  }
}

/** One owner for fallback clocks and daily-versus-period frequency routing.
 * Enumeration, historical counts and supply retain their own window loops. */
function resolveFrequencyCadence(
  dosage: CanonicalAdministration, timing: CanonicalTiming, effectiveRepeat: CanonicalRecurrence,
  config: NextDueDoseConfig, coding = executionTimingCoding(timing), capture = false,
  waking?: { wakeClock: string; sleepClock: string }
): { origins?: ClockOrigins; clocks: string[]; anchors?: CanonicalRecurrence["anchors"]; daily: boolean; configured: boolean } {
  let configuredClocks = false;
  let eventEntries: ExpandedTime[] | undefined;
  let codeAnchors: CanonicalRecurrence["anchors"];
  const configured = config.frequencyDefaults;
  const collected = new Set<string>();
  const normalizedCode = coding?.code?.toUpperCase();
  const repeat = effectiveRepeat;
  const codeFrequency = standardTimingCodeFrequency(coding);
  const liveDailyFrequency =
    repeat?.frequency !== undefined && repeat.period === 1 && repeat.periodUnit === "d"
      ? repeat.frequency
      : undefined;
  const staleDailyCode =
    codeFrequency !== undefined && liveDailyFrequency !== undefined && codeFrequency !== liveDailyFrequency;
  let configuredCodeClocks = normalizedCode ? configured?.byCode?.[normalizedCode] : undefined;
  if (!staleDailyCode && configuredCodeClocks === undefined && configured?.byCode && codeFrequency !== undefined) {
    // The standard coding owns cadence; a compatible local coding may own
    // clinic clocks when the standard code has no configured mapping.
    for (const alternative of timing.code?.coding ?? []) {
      const code = alternative.code?.toUpperCase();
      if (!code || (isStandardTimingCoding(alternative) && GTS_TIMING_CODES.has(code))) continue;
      const clocks = configured.byCode[code];
      if (clocks?.length === Math.ceil(codeFrequency)) {
        configuredCodeClocks = clocks;
        break;
      }
    }
  }
  let codeClocks: string[] | undefined;
  if (!staleDailyCode && normalizedCode) {
    codeClocks = configuredCodeClocks;
    // A bare daily count (QD/BID/etc.) and its numeric equivalent share
    // the frequency lookup below. Prefer an explicit clinic code mapping,
    // but do not let a stock code clock mask configured frequency rounds.
    // AM and PM carry their own daypart, even at the same frequency.
    const useDailyRounds = codeFrequency !== undefined && codeFrequency === liveDailyFrequency &&
      normalizedCode !== "AM" && normalizedCode !== "PM";
    if (codeClocks === undefined && !useDailyRounds && isStandardTimingCoding(coding)) {
      const meaning = timingCodeMeaning(coding);
      codeClocks = meaning ? DEFAULT_FREQUENCY_DEFAULTS.byCode[meaning.toUpperCase()] : undefined;
      if (codeClocks === undefined && isRegisteredTimingCoding(coding)) {
        const descriptor = meaning ? timingPreviewDescriptor(meaning) : undefined;
        // Event-only meanings without a clinic default use the same clock
        // resolution as an explicit timing anchor, retaining the cadence.
        if (descriptor?.when?.length && descriptor.frequency === undefined && descriptor.period === undefined) {
          const offset = resolvedEventOffsetMinutes(effectiveRepeat);
          // Nonzero or unresolved offsets already require the event owner;
          // occurrence enumeration resolves their clocks with its own fallback policy.
          const entries = offset === undefined || offset === 0
            ? expandWhenCodes(descriptor.when, config, effectiveRepeat, true, capture) : undefined;
          if (!entries || entries.some(entry => entry.dayShift !== 0 || entry.eventTime !== undefined)) {
            codeAnchors = descriptor.when;
            codeClocks = [];
          } else {
            codeClocks = entries.map(entry => entry.time);
            if (capture) eventEntries = entries;
          }
        }
      }
    }
  }
  if (codeClocks) {
    if (codeClocks.length && codeClocks === configuredCodeClocks)
      configuredClocks = true;
    for (const clock of codeClocks) collected.add(normalizeClock(clock));
  }
  // A code and a frequency describe the same opportunities. A local code can
  // use institution clocks without acquiring the standard code's cadence.
  if (!codeClocks && repeat?.frequency && repeat.period && repeat.periodUnit) {
    const key = `freq:${repeat.frequency}/${repeat.periodUnit}`;
    const perPeriodKey = `freq:${repeat.frequency}/per:${repeat.period}${repeat.periodUnit}`;
    const clocks = configured?.byFrequency?.[perPeriodKey] ?? DEFAULT_FREQUENCY_DEFAULTS.byFrequency[perPeriodKey] ??
      configured?.byFrequency?.[key] ?? DEFAULT_FREQUENCY_DEFAULTS.byFrequency[key];
    if (clocks) {
      if (clocks.length && (clocks === configured?.byFrequency?.[perPeriodKey] ||
          clocks === configured?.byFrequency?.[key])) configuredClocks = true;
      for (const clock of clocks) collected.add(normalizeClock(clock));
    }
    if (collected.size === 0 && repeat.period === 1 && repeat.periodUnit === "d") {
      for (const clock of inferDailyFrequencyClocks(repeat.frequency)) collected.add(clock);
    }
  }
  const result: ReturnType<typeof resolveFrequencyCadence> = {
    clocks: Array.from(collected).sort(),
    daily: (codeFrequency !== undefined && codeFrequency >= 1) ||
      (effectiveRepeat.period === 1 && effectiveRepeat.periodUnit === DurationUnit.Day),
    configured: configuredClocks,
  };
  if (waking) {
    const { wakeClock, sleepClock } = waking;
    result.clocks = result.clocks.filter(clock => sleepClock < wakeClock
      ? clock >= wakeClock || clock < sleepClock : clock >= wakeClock && clock < sleepClock);
    if (!result.clocks.length) result.clocks.push(wakeClock);
  }
  if (result.daily || waking) checkAdministrationRounds(dosage, result.clocks);
  if (codeAnchors) result.anchors = codeAnchors;
  if (capture) {
    const origins: ClockOrigins = new Map();
    if (configuredClocks)
      for (const clock of result.clocks) origins.set(clock, [{ kind: "configured-clock", clock }]);
    if (eventEntries)
      for (const entry of eventEntries) if (entry.origins) origins.set(entry.time, entry.origins);
    if (codeClocks?.length && !eventEntries && isRegisteredTimingCoding(coding)) {
      const meaning = timingCodeMeaning(coding);
      const descriptor = meaning ? timingPreviewDescriptor(meaning) : undefined;
      if (descriptor?.when?.length === 1 && descriptor.frequency === undefined && descriptor.period === undefined)
        for (const clock of result.clocks) {
          const origin: DueDoseOrigin = { kind: "anchor", code: descriptor.when[0] };
          const selected = origins.get(clock);
          if (selected) selected.push(origin);
          else origins.set(clock, [origin]);
        }
    }
    result.origins = origins;
  }
  return result;
}
/** A weekly frequency counts all administrations in the period. When one
 * round per eligible date cannot cover it, use the smallest daily grid that
 * can. The calendar walker still owns weekday eligibility and the period cap. */
function weekdayRounds(repeat: CanonicalRecurrence): number | undefined {
  if (!repeat.dayOfWeek?.length) return;
  const frequency = positiveInteger(repeat.frequency);
  if (!frequency || frequency <= 1) return;
  const weeks = wholeWeekPeriod(repeat.period, repeat.periodUnit, true);
  if (!weeks) return;
  const dates = weeks * new Set(repeat.dayOfWeek).size;
  return frequency > dates ? Math.ceil(frequency / dates) : undefined;
}

/** Resolve execution cadence without changing the authored recurrence:
 * an omitted daily frequency means once; QOD uses alternate-day institution
 * clocks, while hourly codes and intervals retain elapsed spacing. */
function executionRecurrence(
  dosage: CanonicalAdministration, config: NextDueDoseConfig, origins?: ResolvedClockOrigins
): CanonicalRecurrence | undefined {
  const timing = dosage.schedule;
  let repeat = timing?.recurrence;
  if (repeat?.frequencyUnresolved && repeat.frequency === undefined && repeat.frequencyMax === undefined &&
      !repeat.clocks?.length && !repeat.anchors?.length &&
      !repeat.activityTiming?.length && !timing?.explicitEvents?.length) {
    const coding = executionTimingCoding(timing!);
    if (!isRegisteredTimingCoding(coding) &&
        !resolveFrequencyCadence(dosage, timing!, repeat, config, coding).clocks.length)
      throw new MedicationQuantityCalculationError("frequency-unresolved",
        "The authored administration frequency is unknown. Resolve that frequency or supply an independent cadence before execution; the original annotation remains retained.");
  }
  // Only positionless one-day repeats need the daily execution default;
  // authored positions and registered cadence codes retain their existing owner.
  // Display text and opaque local labels cannot turn a daily clock into an interval;
  // configured local clocks still resolve through the shared frequency owner.
  if (repeat && repeat.frequency === undefined && repeat.frequencyMax === undefined &&
      !repeat.clocks?.length && !repeat.anchors?.length &&
      (!timing?.code || !isRegisteredTimingCoding(executionTimingCoding(timing))) && !timing?.explicitEvents?.length &&
      normalizedCalendarInterval(repeat.period, repeat.periodUnit)?.days === 1 && !isWakingHoursInterval(repeat))
    // Normalize only the execution copy so equivalent civil-day units use
    // the same clinic clock. The authored recurrence keeps its original unit.
    repeat = { ...repeat, frequency: 1, period: 1, periodUnit: DurationUnit.Day };
  if (repeat?.frequencyWithinDay && !isExactTreatmentDayCadence(repeat))
    throw new MedicationQuantityCalculationError("timing-required",
      "Divided treatment-day frequency requires an exact whole civil-day interval and administration count.");
  if (!repeat || repeat.clocks?.length || repeat.anchors?.length || timing?.explicitEvents?.length) return repeat;
  const coding = timing?.code ? executionTimingCoding(timing) : undefined;
  const meaning = coding && isRegisteredTimingCoding(coding) ? timingCodeMeaning(coding) : undefined;
  const descriptor = meaning ? timingPreviewDescriptor(meaning) : undefined;
  if (timing && !repeat.frequencyWithinDay && descriptor?.when?.length &&
      descriptor.frequency === undefined && descriptor.period === undefined) {
    const resolved = resolveFrequencyCadence(dosage, timing, repeat, config, coding, !!origins);
    if (origins && !resolved.anchors) origins.derived = resolved.origins;
    // An event anchor retains its signed day shift at the existing expansion
    // owner; clinic-selected clocks still have ordinary clock precedence.
    return resolved.anchors ? { ...repeat, anchors: resolved.anchors } : { ...repeat, clocks: resolved.clocks };
  }
  // A matching aggregate count (Q4H + 6/day) does not erase the code's
  // elapsed spacing. Explicit events and clocks remain authoritative above.
  const hours = coding?.code && isStandardTimingCoding(coding)
    ? TIMING_CODE_HOURLY_PERIODS[coding.code.toUpperCase()] : undefined;
  if (hours && !repeat.frequencyWithinDay && repeat.frequency && repeat.frequency > 1 && repeat.period && repeat.periodUnit &&
      matchesDailyCodeCadence(24 / hours, repeat))
    return { ...repeat, frequency: 1, period: hours, periodUnit: DurationUnit.Hour };
  const rounds = repeat.frequencyWithinDay ? repeat.frequency : weekdayRounds(repeat);
  if (rounds && !repeat.frequencyWithinDay && isWakingHoursInterval(repeat)) return repeat;
  if (rounds) {
    // Derive clinic clocks on the execution copy only. Keep the original
    // period and frequency for both dose generation and supply counting.
    const daily: CanonicalRecurrence = { frequency: rounds, period: 1, periodUnit: DurationUnit.Day };
    const resolved = resolveFrequencyCadence(dosage, { recurrence: daily }, daily, config, undefined, !!origins);
    if (origins) origins.derived = resolved.origins;
    return { ...repeat, clocks: resolved.clocks };
  }
  if (!timing?.code) return repeat;
  if (descriptor && isStandardTimingCoding(coding) && descriptor.period === repeat.period &&
      descriptor.periodUnit === repeat.periodUnit && repeat.frequency === (descriptor.frequency ?? 1) &&
      (repeat.periodUnit === DurationUnit.Week || repeat.periodUnit === DurationUnit.Month)) {
    const resolved = resolveFrequencyCadence(dosage, timing, repeat, config, coding, !!origins);
    if (resolved.clocks.length) {
      if (origins) origins.derived = resolved.origins;
      return { ...repeat, clocks: resolved.clocks };
    }
  }
  const clockFrequency = standardTimingCodeFrequency(coding) ??
    (coding?.system === SIG_TIMING_SHORTHAND_SYSTEM && coding.code
      ? TIMING_CODE_DAILY_FREQUENCIES[coding.code.toUpperCase()] : undefined);
  if (repeat.period &&
      (repeat.periodUnit === DurationUnit.Day || repeat.periodUnit === DurationUnit.Week) &&
      clockFrequency === 0.5 && matchesDailyCodeCadence(0.5, { ...repeat, frequency: repeat.frequency ?? 1 })) {
    // Count-restricted SIG shorthand keeps the same alternate-day clinic grid
    // without claiming an unrestricted standard identity on the prescription.
    const cadence = { ...repeat, frequency: 1, period: 2, periodUnit: DurationUnit.Day };
    const resolved = resolveFrequencyCadence(dosage, timing, cadence, config, coding, !!origins);
    checkAdministrationRounds(dosage, resolved.clocks);
    if (origins) origins.derived = resolved.origins;
    return { ...cadence, clocks: resolved.clocks };
  }
  return repeat;
}
/** The known code supplies one concrete cadence inside an authored
 * repeat range. Only the execution copy is resolved; neither endpoint nor
 * its code is changed on the prescription. Explicit positions keep ownership. */
function licensedDailyRangeRecurrence(
  timing: CanonicalTiming | undefined, repeat: CanonicalRecurrence,
  daily?: number
): CanonicalRecurrence | undefined {
  if ((repeat.frequencyMax === undefined && repeat.periodMax === undefined) ||
      !timing?.code || timing.explicitEvents?.length ||
      ((repeat.frequency ?? 1) !== 0 && !positiveInteger(repeat.frequency ?? 1)) ||
      !positiveNumber(repeat.period) || !repeat.periodUnit)
    return undefined;
  if (daily === undefined || !dailyCodeFitsRecurrenceRange(daily, repeat)) return undefined;
  const coding = executionTimingCoding(timing);
  const hours = isStandardTimingCoding(coding) && coding?.code
    ? TIMING_CODE_HOURLY_PERIODS[coding.code.toUpperCase()] : undefined;
  return { ...repeat, frequency: hours ? 1 : daily >= 1 ? daily : 1, frequencyMax: undefined,
    period: hours ?? (daily >= 1 ? 1 : 1 / daily), periodMax: undefined,
    periodUnit: hours ? DurationUnit.Hour : DurationUnit.Day };
}
/** Only a daily code can complete a partial daily allowance. An elapsed
 * interval does not impose a civil-day maximum on explicit appointments. */
function compatibleDailyCount(timing: CanonicalTiming, repeat: CanonicalRecurrence): number | undefined {
  if (repeat.frequencyUnresolved || repeat.frequencyMax !== undefined || repeat.periodMax !== undefined ||
      repeat.period !== undefined && repeat.period !== 1 ||
      repeat.periodUnit !== undefined && repeat.periodUnit !== DurationUnit.Day) return;
  for (const coding of timing.code?.coding ?? []) {
    if (!coding.code) continue;
    const count = positiveInteger(standardTimingCodeFrequency(coding));
    if (count && (repeat.frequency === undefined || repeat.frequency === count)) return count;
  }
}

/** Complete only the comparison of authored positions. Validation and
 * clock selection must see the same daily allowance without changing the
 * supplied repeat or turning an interval, visit or PRN cap into a schedule. */
function codedDailyPositions(member: CanonicalAdministration, repeat: CanonicalRecurrence): CanonicalRecurrence | undefined {
  const timing = member.schedule;
  if (!timing || member.asNeeded || timing.explicitEvents?.length || repeat.frequency !== undefined ||
      (repeat.clocks?.length ?? 0) + (repeat.anchors?.length ?? 0) < 2) return;
  const frequency = compatibleDailyCount(timing, repeat);
  if (frequency !== undefined) return { ...repeat, frequency, period: 1, periodUnit: DurationUnit.Day };
}

/** Resolve daily event anchors before reporting a frequency/position conflict. */
export function dailyPositionConflict(
  member: CanonicalAdministration | undefined,
  options?: NextDueDoseOptions
): DailyPositionConflict | undefined {
  const recurrence = member?.schedule?.recurrence;
  let config: NextDueDoseConfig | undefined;
  let datedOffset = false;
  const conflict = dailyClockConflict(member, recurrence?.anchors?.length
    ? anchor => {
        config ??= resolveExecutionConfig(options ?? {}, options?.timeZone ?? options?.config?.timeZone ?? "UTC");
        // A named meal enables the same event defaults used by
        // resolveExplicitClockEntries, even without a separate clock.
        const fallback = recurrence.clocks?.length ? "named-meals" : recurrence.anchors?.some(isSpecificMealTimingEvent);
        const resolved = fallback ? expandWhenCodes([anchor], config, recurrence, fallback)
          : expandTiming(anchor, config, recurrence);
        const entry = resolved[0];
        if (resolved.length !== 1 || entry.dayShift) return undefined;
        // A civil mismatch can coincide across a UTC offset transition.
        if (entry.elapsedOffsetMinutes && recurrence.clocks?.length) datedOffset = true;
        if (entry.elapsedOffsetMinutes && !Number.isInteger(entry.elapsedOffsetMinutes * SECONDS_PER_MINUTE)) return undefined;
        return entry.time;
      } : undefined);
  return conflict && !(datedOffset && conflict === "mixed") ? conflict : undefined;
}

function requireConsistentPositions(member: CanonicalAdministration, options?: NextDueDoseOptions): void {
  const conflict = dailyPositionConflict(member, options);
  if (conflict) throw new MedicationQuantityCalculationError("frequency-clock-count-conflict", formatDailyPositionConflict(conflict));
}
/** Standard codes must agree with one another and overlap a complete repeat.
 * A disjoint frequency/period range cannot make contradictory facts executable. */
function requireConsistentTiming(member: CanonicalAdministration, options?: NextDueDoseOptions): void {
  if (member.schedule?.recurrence?.frequency) requireConsistentPositions(member, options);
  const timing = member.schedule;
  const repeat = timing?.recurrence;
  const codings = timing?.code?.coding;
  if (!codings?.length) return;
  let cadence: number | undefined;
  for (const coding of codings) {
    if (!coding.code) continue;
    const daily = standardTimingCodeFrequency(coding, true);
    if (daily === undefined) continue;
    if (cadence !== undefined && cadence !== daily)
      throw new MedicationQuantityCalculationError("timing-code-repeat-conflict",
        "The timing codes specify different numeric cadences. Resolve the conflicting schedule before scheduling or calculating supply.");
    cadence = daily;
  }
  // A standard daily code can supply an omitted count for comparison.
  // First require agreement across the codings. A matching interval on
  // its own does not assign a civil-day count to the authored positions.
  const positions = repeat && cadence !== undefined ? codedDailyPositions(member, repeat) : undefined;
  if (positions && positions.frequency === cadence)
    requireConsistentPositions({ ...member, schedule: { ...timing, recurrence: positions } }, options);
  if (cadence === undefined || repeat?.frequency === undefined || repeat.period === undefined || !repeat.periodUnit) return;
  const ranged = (repeat.frequencyMax !== undefined && repeat.frequencyMax !== repeat.frequency) ||
    (repeat.periodMax !== undefined && repeat.periodMax !== repeat.period);
  const seconds = INFUSION_TIME_SECONDS[repeat.periodUnit];
  // Calendar months/years have no fixed elapsed duration. Existing range
  // interpretation stays intact when these units cannot prove disjointness.
  if (ranged && !seconds) return;
  // Every recognized code above has the same cadence. Reuse that proof
  // instead of resolving the identical code evidence a second time.
  if (ranged ? dailyCodeFitsRecurrenceRange(cadence, repeat) : matchesDailyCodeCadence(cadence, repeat)) return;
  throw new MedicationQuantityCalculationError("timing-code-repeat-conflict",
    "The timing code conflicts with the complete repeat recurrence. Resolve the conflicting schedule before scheduling or calculating supply.");
}
/** An occurrence ceiling without cadence cannot supply actual dose instants.
 * @param dosage Typed dose; explicit events and cadence remain authoritative.
 */
function unscheduledOccurrenceCapacity(
  dosage: CanonicalAdministration
): CanonicalOccurrenceCapExpr | undefined {
  const timing = dosage.schedule;
  if (timing?.explicitEvents?.length) return undefined;
  const repeat = timing?.recurrence;
  const cap = getTimingOccurrenceCap(repeat);
  // An authored civil-day frequency bounds use without supplying dose times.
  if (repeat?.period === 1 && repeat.periodUnit === DurationUnit.Day &&
      (repeat.periodMax === undefined || repeat.periodMax === 1) && !repeat.eventWindow &&
      (!cap || cap.period === 1 && cap.periodUnit === DurationUnit.Day) && requiresActivityClock(dosage)) {
    const maximum = positiveInteger(repeat.frequencyMax ?? repeat.frequency);
    if (maximum !== undefined)
      return cap && cap.max <= maximum ? cap : { max: maximum, period: 1, periodUnit: DurationUnit.Day };
  }
  return cap &&
    !timing?.code &&
    !repeat?.clocks?.length &&
    !repeat?.anchors?.length &&
    repeat?.frequency === undefined &&
    repeat?.frequencyMax === undefined &&
    repeat?.period === undefined &&
    repeat?.periodMax === undefined &&
    (dosage.asNeeded || !repeat || !isSingleAdministrationRepeat(repeat, dosage.schedule?.explicitEvents))
    ? cap
    : undefined;
}
/** Supply allowances share the capacity ledger even when their only bound is
 * a finite total-use allowance. Neither representation introduces a schedulable instant. */
function hasUntimedSupplyCapacity(dosage: CanonicalAdministration): boolean {
  return Boolean(unscheduledOccurrenceCapacity(dosage)) || isUntimedSupplyAllowance(dosage);
}
/** Hour/minute/second occurrence periods are elapsed windows. Calendar occurrence
 * periods retain their civil buckets; duration arithmetic stays shared. */
function elapsedOccurrencePeriod(cap: CanonicalOccurrenceCapExpr | undefined): number | undefined {
  return cap && (cap.periodUnit === DurationUnit.Second || cap.periodUnit === DurationUnit.Minute ||
    cap.periodUnit === DurationUnit.Hour) ? elapsedPeriodMilliseconds(cap) : undefined;
}
function occurrenceCapBucketIndex(date: Date, cap: CanonicalOccurrenceCapExpr, timeZone: string): number {
  switch (cap.periodUnit) {
    case DurationUnit.Second:
      return Math.floor(date.getTime() / (cap.period * 1000));
    case DurationUnit.Minute:
      return Math.floor(date.getTime() / (cap.period * 60 * 1000));
    case DurationUnit.Hour:
      return Math.floor(date.getTime() / (cap.period * 60 * 60 * 1000));
    case DurationUnit.Day:
      return Math.floor(getLocalDayNumber(date, timeZone) / cap.period);
    case DurationUnit.Week: {
      const mondayWeek = Math.floor((getLocalDayNumber(date, timeZone) + 3) / 7);
      return Math.floor(mondayWeek / cap.period);
    }
    case DurationUnit.Month:
      return Math.floor(getLocalMonthIndex(date, timeZone) / cap.period);
    case DurationUnit.Year: {
      const { year } = getTimeParts(date, timeZone);
      return Math.floor(year / cap.period);
    }
    default:
      return date.getTime();
  }
}
function occurrenceCapBucketKey(date: Date, cap: CanonicalOccurrenceCapExpr, timeZone: string): string {
  return `${cap.periodUnit}:${occurrenceCapBucketIndex(date, cap, timeZone)}`;
}
/** Pack possible administrations as early as the known ceilings allow.
 * These are mathematical capacity allocations, never scheduled patient doses.
 * Earlier feasible allocations cannot reduce a later rolling-window allowance.
 * @param intervals Eligible calendar intervals, with exclusive end points.
 * @param cap Calendar-period occurrence ceiling.
 * @param quantityCaps Rolling medication-quantity ceilings converted to dose counts.
 * @param priorDoseTimes Administrations already consuming the ceilings.
 * @param zone Calendar zone shared with the existing cap executor.
 */
/** Earliest release of an actual calendar-month/year quantity window.
 * Clamping a long month into a short month and DST can make the cutoff
 * retreat, so a binary search over the whole requested horizon is invalid.
 * Jump directly to the candidate expiry date, then search only monotone
 * pieces separated by civil days and source/target offset transitions. */
function calendarQuantityWindowCuts(
  begin: number, stop: number, cap: CanonicalOccurrenceCapExpr, zone: string
): number[] {
const day = startOfLocalDay(new Date(begin), zone), nextDay = addLocalDays(day, 1, zone);
const cuts = [begin, stop];
  const sourceTransition = calendarOffsetTransition(day, nextDay, zone);
  if (sourceTransition !== undefined && sourceTransition > begin && sourceTransition < stop)
    cuts.push(sourceTransition);
  const target = new Date(quantityCapWindowStart(new Date(begin), cap, zone));
  const targetDay = startOfLocalDay(target, zone), targetNext = addLocalDays(targetDay, 1, zone);
  // The first instant of a skipped-midnight day is already after its gap.
  const targetTransition = calendarOffsetTransition(new Date(targetDay.getTime() - 1), targetNext, zone);
  if (targetTransition !== undefined) {
    // A target gap's shifted clocks jump back at the end of its gap;
    // a target fold has two possible offsets. Place both wall-clock
    // edges into this source day, using both of its actual offsets.
    const before = getTimeParts(new Date(targetTransition - 1), zone);
    const after = getTimeParts(new Date(targetTransition), zone);
    const edges = [before.hour * 3600 + before.minute * 60 + before.second + 1,
      after.hour * 3600 + after.minute * 60 + after.second];
    const source = getTimeParts(day, zone);
    const offsets = [getOffset(day, zone), getOffset(new Date(nextDay.getTime() - 1), zone)];
    for (const edge of edges) for (const offset of offsets) {
      const at = Date.UTC(source.year, source.month - 1, source.day) + edge * 1000 - offset * 60000;
      if (at <= begin || at >= stop) continue;
      const actual = getTimeParts(new Date(at), zone);
      if (actual.year === source.year && actual.month === source.month && actual.day === source.day &&
          actual.hour * 3600 + actual.minute * 60 + actual.second === edge) cuts.push(at);
    }
  }
  cuts.sort((a, b) => a - b);
  return cuts;
}

function calendarQuantityCapRelease(
  from: number, oldest: number, cap: CanonicalOccurrenceCapExpr, end: number, zone: string
): number {
  const months = cap.period * (cap.periodUnit === DurationUnit.Year ? 12 : 1);
  const earliest = addCalendarMonths(new Date(oldest), months, zone);
  let day = startOfLocalDay(new Date(Math.max(from, startOfLocalDay(earliest, zone).getTime())), zone);
  while (day.getTime() < end) {
    const nextDay = addLocalDays(day, 1, zone);
    const begin = Math.max(from, day.getTime()), stop = Math.min(end, nextDay.getTime());
    const cuts = calendarQuantityWindowCuts(begin, stop, cap, zone);
    for (let index = 0; index + 1 < cuts.length; index++) {
      let low = cuts[index], high = cuts[index + 1] - 1;
      if (low > high) continue;
      if (quantityCapWindowStart(new Date(low), cap, zone) >= oldest) return low;
      if (quantityCapWindowStart(new Date(high), cap, zone) < oldest) continue;
      while (low < high) {
        const middle = low + Math.floor((high - low) / 2);
        if (quantityCapWindowStart(new Date(middle), cap, zone) >= oldest) high = middle;
        else low = middle + 1;
      }
      return low;
    }
    day = nextDay;
  }
  return end;
}

interface SupplyAllocation { at: number; count: number; quantity?: number; quota?: string }
interface SupplyCapacityInterval { start: number; end: number; quota?: string }
interface SupplyCapacityWindow {
  start: number;
  end: number;
  quota?: { id: string; maximum: number; start: number; end: number; priorCount?: number };
}
function maximumCapacityWithRollingLimits(
  intervals: readonly SupplyCapacityInterval[],
  cap: CanonicalOccurrenceCapExpr | undefined,
  quantityCaps: readonly ExecutableQuantityCap[],
  priorDoseTimes: CanonicalSupplyOptions["priorDoseTimes"],
  zone: string,
  allocations?: SupplyAllocation[],
  range?: ExecutableDoseRange,
  weightedPrior?: readonly SupplyAllocation[],
  remainingCount = Infinity,
  quotaLimits?: ReadonlyMap<string, number>
): number {
  if (!intervals.length || remainingCount <= 0) return 0;
  let end = intervals[intervals.length - 1].end;
  if (quotaLimits) for (const interval of intervals) end = Math.max(end, interval.end);
  const prior: SupplyAllocation[] = (priorDoseTimes ?? []).map((value) => ({
    at: coerceDate(value, "priorDoseTimes").getTime(),
    count: 1,
  }));
  if (weightedPrior?.length) prior.push(...weightedPrior);
  const allocated: SupplyAllocation[] = allocations ?? [];
  const rollingOccurrence = elapsedOccurrencePeriod(cap);
  const rollingCaps: readonly ExecutableQuantityCap[] = rollingOccurrence && cap ? [...quantityCaps, cap] : quantityCaps;
  const used = new Map<number, number>();
  if (cap && !rollingOccurrence) for (const item of prior) {
    const bucket = occurrenceCapBucketIndex(new Date(item.at), cap, zone);
    used.set(bucket, (used.get(bucket) ?? 0) + item.count);
  }
  const firstInstant = (from: number, fits: (at: number) => boolean): number => {
    if (!fits(end - 1)) return end;
    let lo = from,
      hi = end - 1;
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (fits(mid)) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  let count = 0, allocatedQuantity = 0;
  const quotaUsed = quotaLimits ? new Map<string, number>() : undefined;
  let at = intervals[0].start;
  for (const interval of intervals) {
    at = Math.max(at, interval.start);
    while (at < interval.end && count < remainingCount) {
      const bucket = cap && !rollingOccurrence ? occurrenceCapBucketIndex(new Date(at), cap, zone) : 0;
      const quotaRoom = interval.quota === undefined ? Infinity
        : (quotaLimits?.get(interval.quota) ?? Infinity) - (quotaUsed?.get(interval.quota) ?? 0);
      if (quotaRoom <= 0) break;
      let room = Math.min(cap && !rollingOccurrence ? cap.max - (used.get(bucket) ?? 0) : Infinity,
        remainingCount - count, quotaRoom);
      if (cap && room <= 0) {
        at = firstInstant(at + 1, (value) => occurrenceCapBucketIndex(new Date(value), cap, zone) > bucket);
        continue;
      }
      let release = at, quantityRoom = Number.POSITIVE_INFINITY;
      if (range?.maximum !== undefined) {
        quantityRoom = Math.max(0, range.maximum - allocatedQuantity);
        if (!rangeDoseFits(quantityRoom, range)) return count;
        room = Math.min(room, rangeDoseCapacity(quantityRoom, range));
      }
      for (const limit of rollingCaps) {
        const amountBound = range && limit !== cap;
        const first = quantityCapWindowStart(new Date(at), limit, zone);
        let occupied = 0,
          oldest = Number.POSITIVE_INFINITY;
        for (const history of [prior, allocated]) {
          for (const item of history) {
            if (item.at > first && item.at <= at) {
              occupied += amountBound ? item.quantity ?? item.count * range!.high : item.count;
              oldest = Math.min(oldest, item.at);
            }
          }
        }
        const available = Math.max(0, limit.max - occupied);
        if (amountBound) {
          quantityRoom = Math.min(quantityRoom, available);
          room = Math.min(room, rangeDoseCapacity(available, range!, limit.strict));
        } else room = Math.min(room, available);
        if (amountBound ? !rangeDoseFits(available, range!, limit.strict) : occupied >= limit.max) {
          release = Math.max(
            release,
            limit.periodUnit === DurationUnit.Month || limit.periodUnit === DurationUnit.Year
              ? calendarQuantityCapRelease(at + 1, oldest, limit, end, zone)
              : firstInstant(at + 1, (value) => quantityCapWindowStart(new Date(value), limit, zone) >= oldest)
          );
        }
      }
      if (room <= 0) {
        at = Math.max(at + 1, release);
      } else {
        const quantity = range ? Math.min(room * range.high, quantityRoom) : undefined;
        // Use the fewest administrations that deliver this maximum amount.
        // Spending two one-tablet slots instead of one two-tablet slot can
        // wrongly prevent a later dose when a shorter rolling cap expires.
        const taken = quantity === undefined ? room : Math.min(room, Math.ceil(quantity / range!.high - 1e-9));
        allocated.push({ at, count: taken, ...(quantity === undefined ? {} : { quantity }),
          ...(interval.quota === undefined ? {} : { quota: interval.quota }) });
        if (interval.quota !== undefined) quotaUsed?.set(interval.quota, (quotaUsed.get(interval.quota) ?? 0) + taken);
        count += taken;
        allocatedQuantity += quantity ?? 0;
        if (cap && !rollingOccurrence) used.set(bucket, (used.get(bucket) ?? 0) + taken);
      }
    }
  }
  return count;
}
/** This search is restricted to untimed ranged supply with interacting
 * occurrence/quantity allowances. Ordinary schedules and scalar doses never
 * enter it. Cheap attainable bounds handle common long-horizon capacity. */
const MAX_CAPACITY_SLOTS = 32;
const MAX_CAPACITY_STATES = 50000;
function capacityComplexity(): never {
  throw new MedicationQuantityCalculationError("ranged-capacity-complexity",
    "The ranged dose and interacting quantity/use limits exceed the exact supply planner's 32-slot or 50,000-state bound. Use a shorter supply window or provide a resolved per-administration quantity; the original constraints remain retained.");
}
interface QuantityDifferenceEdge { from: number; to: number; value: number; strict?: boolean }
function fixedCapacityQuantities(
  times: readonly number[], caps: readonly ExecutableQuantityCap[],
  prior: readonly SupplyAllocation[], range: ExecutableDoseRange, zone: string, objectiveStart = 0,
  rangeAt?: (index: number) => ExecutableDoseRange
): { quantity: number; values: number[]; attained: boolean } | undefined {
  const edges: QuantityDifferenceEdge[] = [];
  let hasStrict = range.strictLow || range.strictHigh;
  for (let index = 1; index <= times.length; index++) {
    const bounds = rangeAt?.(index - 1) ?? range;
    const strictLow = bounds.strictLow || Boolean(rangeAt && bounds.low === 0);
    edges.push({ from: index - 1, to: index, value: bounds.high, strict: bounds.strictHigh });
    edges.push({ from: index, to: index - 1, value: -bounds.low, strict: strictLow });
    hasStrict ||= strictLow || bounds.strictHigh;
    for (const cap of rangeAt ? bounds.caps : caps) {
      const since = quantityCapWindowStart(new Date(times[index - 1]), cap, zone);
      let first = 0;
      while (first < index && times[first] <= since) first++;
      let used = 0;
      for (const item of prior) if (item.at > since && item.at <= times[index - 1])
        used += item.quantity ?? item.count * range.high;
      edges.push({ from: first, to: index, value: cap.max - used, strict: cap.strict });
      hasStrict ||= Boolean(cap.strict);
    }
  }
  if (range.maximum !== undefined)
    edges.push({ from: objectiveStart, to: times.length, value: range.maximum });
  // Prefix sums turn all rolling quantities and per-dose endpoints into
  // difference inequalities. The shortest path from the query prefix fixes
  // its largest feasible remaining sum; a negative cycle means these event slots cannot fit.
  const solve = (strict: boolean, objective?: number) => {
    const graph = objective === undefined ? edges :
      [...edges, { from: times.length, to: objectiveStart, value: -objective }];
    const values = new Array<number>(times.length + 1).fill(Infinity);
    const infinitesimal = new Array<number>(times.length + 1).fill(0);
    values[objectiveStart] = 0;
    for (let pass = 0; pass <= times.length; pass++) {
      let changed = false;
      for (const edge of graph) {
        if (!Number.isFinite(values[edge.from])) continue;
        const candidate = values[edge.from] + edge.value;
        const epsilon = infinitesimal[edge.from] - (strict && edge.strict ? 1 : 0);
        const delta = candidate - values[edge.to];
        if (delta < -1e-10 || (Math.abs(delta) <= 1e-10 && epsilon < infinitesimal[edge.to])) {
          values[edge.to] = candidate; infinitesimal[edge.to] = epsilon; changed = true;
        }
      }
      if (!changed) return { values, infinitesimal, graph };
      if (pass === times.length) return undefined;
    }
    return undefined;
  };
  const closed = solve(false);
  if (!closed) return undefined;
  const quantity = closed.values[times.length];
  if (!hasStrict) return { quantity, attained: true,
    values: times.map((_, i) => closed.values[i + 1] - closed.values[i]) };
  if (!solve(true)) return undefined;
  const exact = solve(true, quantity);
  if (!exact) return { quantity, values: [], attained: false };
  // Choose a real positive perturbation satisfying every strict edge while
  // retaining the exact objective, rather than treating >low as >=low.
  let epsilon = Math.max(1, range.high) * 1e-7;
  for (const edge of exact.graph) {
    const slack = edge.value - (exact.values[edge.to] - exact.values[edge.from]);
    const coefficient = exact.infinitesimal[edge.to] - exact.infinitesimal[edge.from];
    if (slack > 1e-10 && coefficient > 0) epsilon = Math.min(epsilon, slack / (coefficient + 1) / 2);
  }
  const values = times.map((_, index) =>
    exact.values[index + 1] - exact.values[index] +
    epsilon * (exact.infinitesimal[index + 1] - exact.infinitesimal[index]));
  return { quantity, values, attained: true };
}
function elapsedPeriodMilliseconds(cap: Pick<CanonicalRecurrence, "period" | "periodUnit">): number | undefined {
  if (cap.period === undefined) return undefined;
  switch (cap.periodUnit) {
    case DurationUnit.Second: return cap.period * 1000;
    case DurationUnit.Minute: return cap.period * 60000;
    case DurationUnit.Hour: return cap.period * 3600000;
    case DurationUnit.Day: return cap.period * 86400000;
    case DurationUnit.Week: return cap.period * 604800000;
    default: return undefined;
  }
}
function maximumRangedCapacity(
  intervals: readonly SupplyCapacityInterval[], cap: CanonicalOccurrenceCapExpr | undefined,
  quantityCaps: readonly ExecutableQuantityCap[], priorDoseTimes: CanonicalSupplyOptions["priorDoseTimes"],
  zone: string, allocations: SupplyAllocation[], range: ExecutableDoseRange,
  weightedPrior: readonly SupplyAllocation[] | undefined, slotBudget: number,
  quotaLimits?: ReadonlyMap<string, number>
): number {
  const sum = (plan: readonly SupplyAllocation[]) => plan.reduce((value, item) => value +
    (item.quantity ?? item.count * range.high), 0);
  const greedyAttained = !quantityCaps.some(cap => cap.strict) && (!range.strictHigh || allocations.every(item =>
    (item.quantity ?? item.count * range.high) < item.count * range.high));
  let bestQuantity = greedyAttained ? sum(allocations) : 0;
  let best = greedyAttained ? allocations.slice() : [];
  const from = intervals[0]?.start;
  let end = intervals[intervals.length - 1]?.end;
  if (from === undefined || end === undefined || slotBudget <= 0) return 0;
  if (quotaLimits) for (const interval of intervals) end = Math.max(end, interval.end);
  let upper = slotBudget * range.high;
  for (const limit of quantityCaps) {
    const width = elapsedPeriodMilliseconds(limit);
    if (width) {
      const blocks = Math.ceil((end - from) / width);
      upper = Math.min(upper, blocks * limit.max);
      slotBudget = Math.min(slotBudget, blocks * rangeDoseCapacity(limit.max, range, limit.strict));
    }
  }
  if (range.maximum !== undefined) {
    slotBudget = Math.min(slotBudget, rangeDoseCapacity(range.maximum, range));
    upper = Math.min(upper, range.maximum);
  }
  upper = Math.min(upper, slotBudget * range.high);
  if (bestQuantity >= upper - 1e-9) return best.reduce((n, item) => n + item.count, 0);
  if (slotBudget > MAX_CAPACITY_SLOTS) capacityComplexity();
  const prior: SupplyAllocation[] = (priorDoseTimes ?? []).map(value => ({
    at: coerceDate(value, "priorDoseTimes").getTime(), count: 1, quantity: range.high,
  }));
  if (weightedPrior?.length) prior.push(...weightedPrior);
  const rollingOccurrence = elapsedOccurrencePeriod(cap);
  const priorByBucket = new Map<number, number>();
  if (cap && !rollingOccurrence) for (const item of prior) {
    const key = occurrenceCapBucketIndex(new Date(item.at), cap, zone);
    priorByBucket.set(key, (priorByBucket.get(key) ?? 0) + item.count);
  }
  const eligible = (at: number) => intervals.some(interval => at >= interval.start && at < interval.end);
  const base = new Set<number>();
  let states = 0;
  const spend = () => { if (++states > MAX_CAPACITY_STATES) capacityComplexity(); };
  for (const interval of intervals) {
    base.add(interval.start);
    let at = interval.start;
    while (cap && !rollingOccurrence && at < interval.end) {
      spend();
      const bucket = occurrenceCapBucketIndex(new Date(at), cap, zone);
      if (occurrenceCapBucketIndex(new Date(interval.end - 1), cap, zone) === bucket) break;
      let low = at + 1, high = interval.end - 1;
      while (low < high) {
        const middle = low + Math.floor((high - low) / 2);
        if (occurrenceCapBucketIndex(new Date(middle), cap, zone) > bucket) high = middle;
        else low = middle + 1;
      }
      base.add(low); at = low;
    }
  }
  const releaseCaps = rollingOccurrence && cap ? [...quantityCaps, cap] : quantityCaps;
  const expiries = (oldest: number, out: Set<number>) => {
    for (const limit of releaseCaps) {
      const width = elapsedPeriodMilliseconds(limit);
      if (width) {
        const at = oldest + width;
        if (eligible(at)) out.add(at);
      } else {
        // A calendar cutoff can release, re-include, and release the same
        // history again. Enumerate every civil/offset monotone piece.
        for (const interval of intervals) {
          // Pooled windows can cross midnight while retaining one phase
          // quota. Month-end clamping can retreat at each civil boundary.
          let day = startOfLocalDay(new Date(interval.start), zone);
          while (day.getTime() < interval.end) {
            const nextDay = addLocalDays(day, 1, zone);
            const cuts = calendarQuantityWindowCuts(
              Math.max(interval.start, day.getTime()), Math.min(interval.end, nextDay.getTime()), limit, zone);
            for (let index = 0; index + 1 < cuts.length; index++) {
              spend();
              let low = cuts[index], high = cuts[index + 1] - 1;
              out.add(low);
              if (quantityCapWindowStart(new Date(high), limit, zone) < oldest) continue;
              while (low < high) {
                const middle = low + Math.floor((high - low) / 2);
                if (quantityCapWindowStart(new Date(middle), limit, zone) >= oldest) high = middle;
                else low = middle + 1;
              }
              out.add(low);
            }
            day = nextDay;
          }
        }
      }
    }
  };
  for (const item of prior) expiries(item.at, base);
  let supremum = bestQuantity;
  const times: number[] = [], used = new Map<number, number>();
  const chosenQuotas: Array<string | undefined> = [], usedQuotas = new Map<string, number>();
  const eligibleQuotas = (at: number): Array<string | undefined> => {
    if (!quotaLimits) return [undefined];
    const choices = new Set<string | undefined>();
    for (const interval of intervals) if (at >= interval.start && at < interval.end) choices.add(interval.quota);
    return Array.from(choices);
  };
  const explore = (candidates: readonly number[]): void => {
    if (bestQuantity >= upper - 1e-9 || times.length >= slotBudget) return;
    const minimum = times.length ? times[times.length - 1] : from;
    for (const at of candidates) {
      if (at < minimum) continue;
      spend();
      const bucket = cap && !rollingOccurrence ? occurrenceCapBucketIndex(new Date(at), cap, zone) : 0;
      let occurrenceUsed = (used.get(bucket) ?? 0) + (priorByBucket.get(bucket) ?? 0);
      if (cap && rollingOccurrence) {
        const since = quantityCapWindowStart(new Date(at), cap, zone);
        occurrenceUsed = times.length - upperBoundTimestamp(times, since);
        for (const item of prior) if (item.at > since && item.at <= at) occurrenceUsed += item.count;
      }
      if (cap && occurrenceUsed >= cap.max) continue;
      for (const quota of eligibleQuotas(at)) {
        if (quotaLimits) spend();
        const quotaCount = quota === undefined ? 0 : usedQuotas.get(quota) ?? 0;
        if (quota !== undefined && quotaCount >= (quotaLimits?.get(quota) ?? Infinity)) continue;
        times.push(at); chosenQuotas.push(quota);
        const plan = fixedCapacityQuantities(times, quantityCaps, prior, range, zone);
        if (plan) {
          supremum = Math.max(supremum, plan.quantity);
          if (plan.attained && plan.quantity > bestQuantity + 1e-9) {
            bestQuantity = plan.quantity;
            best = [];
            for (let index = 0; index < times.length; index++) if (plan.values[index] > 0)
              best.push({ at: times[index], count: 1, quantity: plan.values[index],
                ...(chosenQuotas[index] === undefined ? {} : { quota: chosenQuotas[index] }) });
          }
          if (times.length < slotBudget && plan.quantity + (slotBudget - times.length) * range.high > bestQuantity + 1e-9) {
            if (cap && !rollingOccurrence) used.set(bucket, (used.get(bucket) ?? 0) + 1);
            if (quota !== undefined) usedQuotas.set(quota, quotaCount + 1);
            const next = new Set(candidates);
            expiries(at, next);
            explore(Array.from(next).sort((a, b) => a - b));
            if (cap && !rollingOccurrence) used.set(bucket, used.get(bucket)! - 1);
            if (quota !== undefined) usedQuotas.set(quota, quotaCount);
          }
        }
        times.pop(); chosenQuotas.pop();
        if (bestQuantity >= upper - 1e-9) return;
      }
    }
  };
  explore(Array.from(base).sort((a, b) => a - b));
  if (supremum > bestQuantity + 1e-9)
    throw new MedicationQuantityCalculationError("ranged-capacity-open-maximum",
      "These strict dose endpoints have a finite supply supremum but no attainable maximum. Provide a resolved per-administration quantity or a closed dose range before calculating supply; all source constraints remain retained.");
  allocations.splice(0, allocations.length, ...best);
  return best.reduce((n, item) => n + item.count, 0);
}

/** Count permitted capacity from a finite allowance or an explicit period cap.
 * @param dosage Typed calendar restrictions on the dosage.
 * @param cap Optional per-period maximum; an absent cap uses the finite count allowance.
 * @param from Inclusive query start clipped to treatment start.
 * @param end Exclusive course/query end.
 * @param options Known previous administrations.
 * @param timeZone Resolved calendar zone shared with the cap executor.
 * @param quantityCaps Additional rolling medication-quantity limits.
 */
function maximumUnscheduledCapCount(
  dosage: CanonicalAdministration,
  cap: CanonicalOccurrenceCapExpr | undefined,
  from: Date,
  end: Date,
  options: CanonicalSupplyOptions,
  timeZone: string,
  historyOrigin: Date | null,
  quantityCaps: readonly ExecutableQuantityCap[] = [],
  allocations?: SupplyAllocation[],
  range?: ExecutableDoseRange,
  weightedPrior?: readonly SupplyAllocation[],
  activeWindows?: readonly SupplyCapacityWindow[]
): number {
  if (from >= end) return 0;
  const repeat = dosage.schedule?.recurrence;
  const total = repeat ? repeatOccurrenceCap(repeat) : undefined;
  let allowanceUsed = options.priorCount ?? 0;
  if (total !== undefined && options.priorCount === undefined) {
    const eligibility = (options as PhaseCountOptions).countEligibilityStart;
    const start = eligibility && (!historyOrigin || eligibility > historyOrigin) ? eligibility : historyOrigin;
    // Only this order/phase spends its finite allowance. Older records still
    // enter the rolling-cap calculation below.
    for (const stamp of options.priorDoseTimes ?? []) {
      const at = coerceDate(stamp, "priorDoseTimes");
      if ((!start || at >= start) && at < from) allowanceUsed++;
    }
  }
  const remaining = total === undefined ? Infinity : Math.max(0, total - Math.floor(allowanceUsed));
  if (remaining <= 0) return 0;
  const rollingOccurrence = elapsedOccurrencePeriod(cap);
  const allowed = new Set((repeat?.dayOfWeek ?? []).map((day) => day.toLowerCase()));
  const excluded = new Set<string>(getDosageExcludedWeekdays(dosage));
  const dates = new Set(getDosageExcludedDates(dosage));
  const dayCondition = getDosageCalendarDayCondition(dosage);
  const clockWindow = getTimingClockWindow(repeat);
  const windowStart = clockWindow && normalizeClock(clockWindow.start);
  const windowEnd = clockWindow && normalizeClock(clockWindow.end);
  const overnight = windowStart !== undefined && windowEnd !== undefined && windowEnd < windowStart;
  // An unrestricted finite allowance needs no calendar traversal or placement.
  if (!cap && !quantityCaps.length && !allocations && !activeWindows && !clockWindow &&
      !allowed.size && !excluded.size && !dates.size && !dayCondition && !repeat?.monthDays?.length)
    return remaining;
  const ranges: Array<{
    first: number;
    last: number;
  }> = [];
  const intervals: SupplyCapacityInterval[] = [];
  let quotaLimits: Map<string, number> | undefined;
  for (const window of activeWindows ?? [{ start: +from, end: +end }]) {
    const quota = window.quota;
    if (quota && !quotaLimits?.has(quota.id)) {
      let used = quota.priorCount ?? 0;
      if (quota.priorCount === undefined) for (const stamp of options.priorDoseTimes ?? []) {
        const at = coerceDate(stamp, "priorDoseTimes").getTime();
        if (at >= quota.start && at < quota.end) used++;
      }
      for (const allocation of weightedPrior ?? []) if (allocation.quota === quota.id) used += allocation.count;
      (quotaLimits ??= new Map()).set(quota.id, Math.max(0, quota.maximum - used));
    }
    const begin = new Date(Math.max(+from, window.start));
    const stopAt = new Date(Math.min(+end, window.end));
    const ordinal = repeat ? resolveCalendarDaySelection(repeat, begin, timeZone) : undefined;
    let day = startOfLocalDay(begin, timeZone);
    // An overnight window belongs to its opening date, including its weekday.
    if (overnight) day = addLocalDays(day, -1, timeZone);
    while (day < stopAt) {
      const next = addLocalDays(day, 1, timeZone);
      if (
        matchesCalendarDay(day, allowed, allowed.size > 0, ordinal, timeZone) &&
        !excluded.has(getLocalWeekday(day, timeZone)) &&
        !dates.has(formatZonedIso(day, timeZone).slice(0, 10)) &&
        (!dayCondition ||
          !options.evaluateCondition ||
          options.evaluateCondition(dayCondition, formatZonedIso(new Date(Math.max(+begin, +day)), timeZone)) ===
            true)
      ) {
        const opening = windowStart === undefined ? day : makeZonedDateFromDay(day, timeZone, windowStart);
        const closing = windowEnd === undefined ? next
          : makeZonedDateFromDay(overnight ? next : day, timeZone, windowEnd);
        if (opening && closing) {
          const start = Math.max(+begin, +opening);
          const stop = Math.min(+stopAt, +closing + (clockWindow?.endInclusive ? 1 : 0));
          if (start < stop) {
            if (!cap || quantityCaps.length || allocations || rollingOccurrence || quota) {
              const previous = intervals[intervals.length - 1];
              if (activeWindows && previous && previous.quota === quota?.id && previous.end >= start)
                previous.end = Math.max(previous.end, stop);
              else intervals.push({ start, end: stop, ...(quota ? { quota: quota.id } : {}) });
            }
            if (cap && !rollingOccurrence) {
              const first = occurrenceCapBucketIndex(new Date(start), cap, timeZone);
              const last = occurrenceCapBucketIndex(new Date(stop - 1), cap, timeZone);
              const previous = ranges[ranges.length - 1];
              if (previous && first <= previous.last + 1) previous.last = Math.max(previous.last, last);
              else ranges.push({ first, last });
            }
          }
        }
      }
      day = next;
    }
  }
  if (!cap || quantityCaps.length || allocations || rollingOccurrence || quotaLimits) {
    const packed = allocations ?? [];
    const count = maximumCapacityWithRollingLimits(
      intervals, cap, quantityCaps, options.priorDoseTimes, timeZone, packed, range, weightedPrior, remaining, quotaLimits
    );
    if (!range || (!range.strictLow && !range.strictHigh && !quantityCaps.some(cap => cap.strict) &&
        (!quantityCaps.length && range.maximum === undefined || (range.low === range.high && !quotaLimits)))) return count;
    let possibleSlots = !cap ? remaining : rollingOccurrence
      ? maximumCapacityWithRollingLimits(intervals, cap, [], options.priorDoseTimes, timeZone,
        undefined, undefined, weightedPrior, remaining, quotaLimits)
      : ranges.reduce((total, range) => total + (range.last - range.first + 1) * cap.max, 0);
    if (cap && !rollingOccurrence && (options.priorDoseTimes?.length || weightedPrior?.length)) {
      const used = new Map<number, number>();
      const record = (at: number, count: number) => {
        const bucket = occurrenceCapBucketIndex(new Date(at), cap, timeZone);
        if (ranges.some(range => range.first <= bucket && bucket <= range.last))
          used.set(bucket, (used.get(bucket) ?? 0) + count);
      };
      for (const value of options.priorDoseTimes ?? []) record(coerceDate(value, "priorDoseTimes").getTime(), 1);
      for (const item of weightedPrior ?? []) record(item.at, item.count);
      for (const count of used.values()) possibleSlots -= Math.min(cap.max, count);
    }
    let quotaSlots = Infinity;
    if (quotaLimits && intervals.every(interval => interval.quota !== undefined)) {
      quotaSlots = 0;
      for (const remaining of quotaLimits.values()) quotaSlots += remaining;
    }
    const slotBudget = Math.min(remaining, possibleSlots, quotaSlots);
    return maximumRangedCapacity(intervals, cap, quantityCaps, options.priorDoseTimes,
      timeZone, packed, range, weightedPrior, slotBudget, quotaLimits);

  }
  let count = ranges.reduce((total, range) => total + (range.last - range.first + 1) * cap.max, 0);
  const used = new Map<number, number>();
  for (const at of options.priorDoseTimes ?? []) {
    const bucket = occurrenceCapBucketIndex(coerceDate(at, "priorDoseTimes"), cap, timeZone);
    if (ranges.some((range) => range.first <= bucket && bucket <= range.last)) {
      used.set(bucket, (used.get(bucket) ?? 0) + 1);
    }
  }
  for (const value of used.values()) count -= Math.min(cap.max, value);
  return Math.min(remaining, Math.max(0, count));
}
function applyOccurrenceCap<T extends Occurrence>(
  candidates: T[],
  cap: CanonicalOccurrenceCapExpr,
  priorDoseTimes: Array<Date | string> | undefined,
  timeZone: string,
  limit: number
): T[] {
  if (elapsedOccurrencePeriod(cap))
    return applyQuantityCaps(candidates, [cap], priorDoseTimes, timeZone, limit);
  const priorCounts = new Map<string, number>();
  for (const value of priorDoseTimes ?? []) {
    const date = coerceDate(value, "priorDoseTimes");
    const key = occurrenceCapBucketKey(date, cap, timeZone);
    priorCounts.set(key, (priorCounts.get(key) ?? 0) + 1);
  }
  const generatedCounts = new Map<string, number>();
  const accepted: T[] = [];
  for (const candidate of candidates) {
    const date = coerceDate(occurrenceTime(candidate), "candidate");
    const key = occurrenceCapBucketKey(date, cap, timeZone);
    const used = (priorCounts.get(key) ?? 0) + (generatedCounts.get(key) ?? 0);
    if (used >= cap.max) continue;
    generatedCounts.set(key, (generatedCounts.get(key) ?? 0) + 1);
    accepted.push(candidate);
    if (accepted.length >= limit) break;
  }
  return accepted;
}
/** Maximum medication quantity per time window is not the same as a
 * frequency cap: divide by the actual per-administration quantity first.
 * Do not silently discard a limit when the dose unit cannot be compared. */
function isQuantityCapPeriod(period: number, unit: string | undefined): boolean {
  if (!Number.isFinite(period) || period <= 0) return false;
  switch (unit) {
    case "s": case "min": case "h": case "d": case "wk": return true;
    case "mo": case "a": return Number.isInteger(period);
    default: return false;
  }
}
/** A rate-only infusion has a measurable PER-ADMINISTRATION quantity only
 * when its authored infusion duration resolves against the rate's time unit.
 * This conversion is shared by supply and the chronological cap ledger:
 * scheduling never guesses a quantity from a bare rate or unknown duration.
 * Regular scalar tablet/drop paths never invoke the rate calculation. */
/** A positive quotient reverses the denominator's inequality. Two qualified
 * inputs determine a single bound only when their resulting directions agree. */
function measuredRateComparator(
  numerator: CanonicalMeasure["comparator"],
  denominator: CanonicalMeasure["comparator"],
  product = false
): CanonicalMeasure["comparator"] {
  const inverse = product ? denominator : denominator === "<" ? ">" : denominator === "<=" ? ">="
    : denominator === ">" ? "<" : denominator === ">=" ? "<=" : denominator;
  if (!numerator) return inverse;
  if (!inverse) return numerator;
  if (numerator === "~" && inverse === "~") return "~";
  if (numerator[0] === "<" && inverse[0] === "<")
    return numerator === "<" || inverse === "<" ? "<" : "<=";
  if (numerator[0] === ">" && inverse[0] === ">")
    return numerator === ">" || inverse === ">" ? ">" : ">=";
  throw new MedicationQuantityCalculationError("rate-ratio-bound-unresolved",
    "The rate ratio's quantity bounds do not determine a usable dose bound. Retain the ratio and supply the applicable rate before calculating.");
}
function getCodedCalculationUnit(quantity: CanonicalMeasure): string | undefined {
  // The coded UCUM dimension owns calculation even beside a display label.
  // The shared reader removes annotations without changing the authored quantity.
  return quantity.system === "http://unitsofmeasure.org" && quantity.code
    ? getDoseQuantityUnit({ system: quantity.system, code: quantity.code }, false)
    : undefined;
}
function getRateQuantityUnit(rate: CanonicalMeasure): string | undefined {
  const unit = getCodedCalculationUnit(rate) ?? rate.unit ?? (getDoseQuantityUnit(rate, false) || undefined);
  // UCUM groups the same weight and elapsed-time denominator with a dot.
  // Both weight resolution and infusion measurement consume this one meaning.
  const dimensions = unit?.match(/^(.+?)\/(?:\(([^.()]+)\.([^.()]+)\)|([^/()]+)\/([^/()]+))$/);
  const first = dimensions?.[2] ?? dimensions?.[4], second = dimensions?.[3] ?? dimensions?.[5];
  const elapsed = first === "kg" ? second : second === "kg" ? first : undefined;
  return dimensions && elapsed && INFUSION_TIME_SECONDS[elapsed]
    ? dimensions[1] + "/kg/" + elapsed : unit;
}
function measuredRateQuantity(
  amount: CanonicalAmount,
  recurrence: CanonicalRecurrence | undefined,
  durationEndpoint?: CanonicalMeasure
): CanonicalMeasure | undefined {
  const duration = durationEndpoint ? durationEndpoint.value : recurrence?.occurrenceDuration;
  const durationUnit = durationEndpoint ? getQuantityDurationUnit(durationEndpoint) : recurrence?.occurrenceDurationUnit;
  const seconds = durationUnit ? INFUSION_TIME_SECONDS[durationUnit] : undefined;
  // Zero can bound a duration range without defining an exact infusion.
  if (duration === undefined || !Number.isFinite(duration) || duration < 0 ||
      duration === 0 && !durationEndpoint || !seconds)
    return undefined;
  let value: number | undefined;
  let unit: string | undefined;
  let code: string | undefined, system: string | undefined;
  let systemMetadata: unknown;
  let comparator: CanonicalMeasure["comparator"];
  if (amount.rate?.value !== undefined) {
    // The UCUM code owns a coded rate's dimension; the display label may
    // be absent or localized. Uncoded authoring retains its unit-label path.
    const rateUnit = getRateQuantityUnit(amount.rate);
    const match = rateUnit?.match(/^(.+?)\/(s|min|h|d|wk)$/i);
    const per = match ? INFUSION_TIME_SECONDS[match[2].toLowerCase()] : undefined;
    if (per) {
      value = amount.rate.value * duration * seconds / per;
      unit = match![1];
      if (amount.rate.system === "http://unitsofmeasure.org" && amount.rate.code) {
        // Keep the selected numerator identity on the computed amount. Its
        // display label alone can license a different unit interpretation.
        code = unit;
        system = amount.rate.system;
      }
      if (amount.rate.code)
        unit = getDoseQuantityUnit({ system: amount.rate.system, code: unit }, false) || unit;
      comparator = amount.rate.comparator;
    }
  } else if (
    amount.rateRatio?.numerator?.value !== undefined &&
    amount.rateRatio.denominator?.value !== undefined
  ) {
    const numerator = amount.rateRatio.numerator;
    const denominator = amount.rateRatio.denominator;
    const denominatorUnit = getQuantityDurationUnit(denominator);
    const per = denominatorUnit ? INFUSION_TIME_SECONDS[denominatorUnit] : undefined;
    if (per && denominator.value! > 0) {
      value = (numerator.value! / denominator.value!) * duration * seconds / per;
      // A code is not an independently authored label. Preserve namespace
      // uncertainty so the shared quantity owner decides dimensional conversion.
      unit = numerator.unit;
      code = numerator.code;
      system = numerator.system;
      systemMetadata = "_system" in numerator ? numerator._system : undefined;
      comparator = measuredRateComparator(numerator.comparator, denominator.comparator);
    }
  }
  if (value === undefined || !Number.isFinite(value) || value < 0 ||
      value === 0 && !durationEndpoint || !unit && !code)
    return undefined;
  const durationComparator = durationEndpoint ? getQuantityComparator(durationEndpoint) : recurrence?.occurrenceDurationComparator;
  if (durationComparator)
    comparator = measuredRateComparator(comparator, durationComparator, true);
  return { value, unit, ...(code ? { code } : {}), ...(system ? { system } : {}),
    ...(systemMetadata !== undefined ? { _system: systemMetadata } : {}),
    ...(comparator ? { comparator } : {}) };
}
/** Existing exact scalar quantity owner shared by cap conversion and
 * shared-ledger admission. A fixed rate needs its elapsed administration. */
function measuredAdministrationQuantity(
  amount: CanonicalAmount | undefined, recurrence: CanonicalRecurrence | undefined
): CanonicalMeasure | undefined {
  return amount?.quantity ?? (amount && !amount.expression && !amount.rateExpression &&
    (amount.rate || amount.rateRatio) ? measuredRateQuantity(amount, recurrence) : undefined);
}
/** Multiply corresponding nonnegative rate and elapsed-time endpoints through
 * the scalar dimensional owner. Missing endpoints stay open; authored values
 * and labels remain unchanged outside this execution-only quantity range. */
function measuredRateDurationRange(
  amount: CanonicalAmount, recurrence: CanonicalRecurrence
): CanonicalRange | undefined {
  const duration = readOccurrenceDurationRange(recurrence);
  const exact = duration ? undefined : { value: recurrence.occurrenceDuration,
    unit: recurrence.occurrenceDurationUnit, comparator: recurrence.occurrenceDurationComparator };
  const lowDuration = duration ? duration.low : exact;
  const highDuration = duration ? duration.high : exact;
  const rates = amount.rateRange;
  const lowRate = rates ? rates.low && { rate: rates.low } : amount;
  const highRate = rates ? rates.high && { rate: rates.high } : amount;
  const low = lowRate && lowDuration && measuredRateQuantity(lowRate, recurrence, lowDuration);
  const high = highRate && highDuration && measuredRateQuantity(highRate, recurrence, highDuration);
  // An uninterpretable authored bound is not an absent/open bound.
  if ((lowRate && lowDuration && !low) || (highRate && highDuration && !high)) return undefined;
  return { ...(low ? { low } : {}), ...(high ? { high } : {}) };
}
/** A rolling quantity allowance retains its open endpoint through ranged
 * admission and the existing quantity solver. Fixed-dose counts are closed. */
interface ExecutableQuantityCap extends CanonicalOccurrenceCapExpr { strict?: true }
/** True when even the smallest authored dose does not fit a period ceiling. */
function ceilingExcludesEveryDose(member: CanonicalAdministration, context?: MedicationContext): boolean {
  const first = member.amounts?.length === 1 ? member.amounts[0] : undefined;
  const probe = first?.range?.low && !first.quantity
    ? { ...member, amounts: [{ ...first, range: undefined, quantity: first.range.low }] } : member;
  return executableQuantityCaps(probe, context).some(cap => cap.max < 1);
}

function executableQuantityCaps(
  dosage: CanonicalAdministration,
  context?: MedicationContext,
  asQuantity = false,
  requireExactPeriod = false
): ExecutableQuantityCap[] {
  const limits = dosage.limits ?? [];
  if (!limits.length) return [];
  let strength: ReturnType<typeof measuredStrengthRatio>;
  let dose: CanonicalMeasure | undefined;
  let hasNumericDose = false;
  let doseMeasured = false;
  const caps: ExecutableQuantityCap[] = [];
  for (const limit of limits) {
    if (limit.scope !== "period" || limit.expression) continue;
    if (!doseMeasured) {
      strength = measuredStrengthRatio(context);
      // Only an executable periodic limit needs a dose-count conversion.
      // Retained lifetime/per-administration/expression limits do not.
      const first = dosage.amounts?.length === 1 ? dosage.amounts[0] : undefined;
      dose = first?.quantity ?? (asQuantity ? first?.range?.high : undefined) ??
        measuredAdministrationQuantity(first, dosage.schedule?.recurrence);
      const doseOperator = getQuantityComparator(dose);
      // Approximate amounts deliberately use their authored nominal values.
      // An inequality does not determine a unique dose-count conversion.
      hasNumericDose = dose?.value !== undefined && Number.isFinite(dose.value) && dose.value > 0 &&
        (!doseOperator || doseOperator === "~" ||
          (asQuantity && (doseOperator === "<" || doseOperator === "<=")));
      doseMeasured = true;
    }
    const numerator = limit.amount,
      denominator = limit.period;
    const maximum = numerator?.value;
    const period = denominator?.value;
    const periodUnit = getQuantityDurationUnit(denominator);
    const maximumOperator = getQuantityComparator(numerator);
    const periodOperator = getQuantityComparator(denominator);
    // A qualified window is not an exact rolling ceiling. Supply can explain
    // the retained, unevaluated limit; a bare due timestamp cannot carry that
    // qualification and must wait for a resolved period.
    if (requireExactPeriod && periodOperator && periodOperator !== "~" &&
        maximum !== undefined && Number.isFinite(maximum) &&
        period !== undefined && Number.isFinite(period) && period > 0) {
      throw new MedicationQuantityCalculationError("unresolved-cap-period",
        "The maximum-dose period has an unresolved inequality. Resolve that period before requesting administration timestamps; the limit and source remain retained.");
    }
    if (!hasNumericDose || !dose?.value) continue;
    if (
      (maximumOperator && maximumOperator !== "~" && maximumOperator !== "<=" && maximumOperator !== "<") ||
      (periodOperator && periodOperator !== "~") ||
      maximum === undefined ||
      !Number.isFinite(maximum) ||
      maximum < 0 ||
      period === undefined ||
      !isQuantityCapPeriod(period, periodUnit)
    ) {
      continue;
    }
    const perTargetDose = convertQuantityValue(dose.value, dose, numerator, strength);
    if (perTargetDose === null || !Number.isFinite(perTargetDose) || perTargetDose <= 0) {
      continue;
    }
    const equivalentDose = perTargetDose * getAdministrationTargetMultiplier(dosage, context);
    const doseCapacity = maximum / equivalentDose;
    const max = asQuantity ? doseCapacity * dose.value
      : maximumOperator === "<" ? Math.ceil(doseCapacity - 1e-9) - 1
      : Math.floor(doseCapacity + 1e-9);
    // A ceiling below one authored dose admits no administration: nothing is
    // due and supply refuses. The authored dose and schedule stay editable.
    if (asQuantity ? max <= 0 : max < 0) continue;
    const cap: ExecutableQuantityCap = { max, period, periodUnit: periodUnit as DurationUnit };
    if (asQuantity && maximumOperator === "<") cap.strict = true;
    caps.push(cap);
  }
  return caps;
}
interface ExecutableDoseRange {
  /** Comparison basis only; authored quantities remain on the administration. */
  unit: CanonicalMeasure;
  low: number;
  high: number;
  strictLow: boolean;
  strictHigh: boolean;
  multiplier: number;
  caps: ExecutableQuantityCap[];
  /** Remaining supply allowance in the same per-target unit as low/high. */
  maximum?: number;
}
/** Only a rate-based amount derives quantity variability from duration. */
function hasAuthoredQuantityRange(dosage: CanonicalAdministration): boolean {
  const amount = dosage.amounts?.length === 1 ? dosage.amounts[0] : undefined;
  return Boolean(amount?.range || amount && !amount.quantity && (amount.rateRange ||
    (amount.rate || amount.rateRatio) && dosage.schedule?.recurrence?.occurrenceDurationRange));
}

/** Scheduling admits feasible range doses; supply also maximizes their
 * real quantities. A 1–2 tablet range with a 3-tablet ceiling can admit 2+1,
 * while a one-tablet ceiling still permits the range's one-tablet dose. */
function executableDoseRange(
  dosage: CanonicalAdministration, context?: MedicationContext, requireExactPeriod = false,
  maximum?: number, retainUncapped = false, allowScalar = false
): ExecutableDoseRange | undefined {
  const amount = dosage.amounts?.length === 1 ? dosage.amounts[0] : undefined;
  let range = amount?.range;
  // Shared quantity ledgers use exact scalar bounds too. Every member must
  // contribute its own amount to the common history and allocation problem.
  const recurrence = dosage.schedule?.recurrence;
  const scalar = amount?.quantity ?? (!range && allowScalar && !recurrence?.occurrenceDurationRange
    ? measuredAdministrationQuantity(amount, recurrence) : undefined);
  if (!range && allowScalar && scalar &&
      (!getQuantityComparator(scalar) || getQuantityComparator(scalar) === "~"))
    range = { low: scalar, high: scalar };
  if (!range && amount && recurrence && hasAuthoredQuantityRange(dosage)) {
    range = measuredRateDurationRange(amount, recurrence);
    if (!range) return undefined;
    dosage = { ...dosage, amounts: [{ ...amount, range }] };
  }
  const high = amount?.quantity ?? range?.high;
  // A selected finite administration maximum also bounds a lower-only
  // range; its executable high need not have been authored as range.high.
  if (!range || !high?.value) return undefined;
  const highOperator = getQuantityComparator(high);
  if (highOperator && highOperator !== "~" && highOperator !== "<=" && highOperator !== "<") return undefined;
  const low = range.low?.value === undefined ? 0
    : convertQuantityValue(range.low.value, range.low, high, measuredStrengthRatio(context));
  if (low === null || !Number.isFinite(low) || low < 0 || low > high.value) return undefined;
  const strictLow = range.low?.comparator === ">";
  const caps = executableQuantityCaps(dosage, context, true, requireExactPeriod).filter(cap =>
    strictLow || cap.strict ? cap.max > low : cap.max >= low);
  if (!caps.length && maximum === undefined && !retainUncapped) return undefined;
  const multiplier = getAdministrationTargetMultiplier(dosage, context);
  return { unit: high, low, high: high.value, strictLow, strictHigh: highOperator === "<",
    multiplier, caps, maximum: maximum === undefined ? undefined : maximum / multiplier };
}
/** Shared history and allocation use one comparison unit. The multiplier
 * returns selected quantities to the member's authored unit for aggregation. */
function rangeInComparisonUnit(
  range: ExecutableDoseRange, unit: CanonicalMeasure, context?: MedicationContext
): ExecutableDoseRange {
  if (range.unit === unit || range.unit.unit === unit.unit &&
      range.unit.code === unit.code && range.unit.system === unit.system) return range;
  const scale = convertQuantityValue(1, range.unit, unit, measuredStrengthRatio(context));
  if (scale === null)
    throw new MedicationQuantityCalculationError("incompatible-dose-units",
      "Cannot compare shared medication quantities without a product strength or equivalent unit conversion. The authored doses and limits remain unchanged.");
  if (scale === 1) return range;
  return { ...range, unit, low: range.low * scale, high: range.high * scale,
    caps: range.caps.map(cap => ({ ...cap, max: cap.max * scale })),
    maximum: range.maximum === undefined ? undefined : range.maximum * scale,
    multiplier: range.multiplier / scale };
}
function rangeDoseFits(value: number, range: ExecutableDoseRange, strictMaximum = false): boolean {
  return value > 0 && (strictMaximum ? value > range.low + 1e-10
    : range.strictLow ? value > range.low : value + 1e-9 >= range.low);
}
/** Number of complete ranged administrations a quantity allowance can admit. */
function rangeDoseCapacity(value: number, range: ExecutableDoseRange, strictMaximum = false): number {
  if (!rangeDoseFits(value, range, strictMaximum)) return 0;
  return range.low > 0
    ? range.strictLow || strictMaximum ? Math.ceil(value / range.low - (strictMaximum ? 1e-9 : 0)) - 1
      : Math.floor(value / range.low + 1e-9)
    : Infinity;
}
/** Independent complete slots can share one feasible uniform amount.
 * The allowance and returned quantity use the range's per-target unit. */
function uniformRangeQuantity(
  availableCount: number, range: ExecutableDoseRange, maximum: number
): { count: number; quantity: number } | undefined {
  const count = Math.min(availableCount, rangeDoseCapacity(maximum, range));
  if (!count) return { count: 0, quantity: 0 };
  const quantity = Math.min(maximum, count * range.high);
  const value = quantity / count;
  if (!rangeDoseFits(value, range) || (range.strictHigh && value >= range.high)) return undefined;
  return { count, quantity };
}
/** Start of the existing rolling medication-quantity window at a hypothetical instant. */
function quantityCapWindowStart(at: Date, cap: CanonicalOccurrenceCapExpr, zone: string): number {
  const quantity = cap.period;
  switch (cap.periodUnit) {
    case DurationUnit.Second:
      return at.getTime() - quantity * 1000;
    case DurationUnit.Minute:
      return at.getTime() - quantity * 60000;
    case DurationUnit.Hour:
      return at.getTime() - quantity * 3600000;
    case DurationUnit.Day:
      return at.getTime() - quantity * 86400000;
    case DurationUnit.Week:
      return at.getTime() - quantity * 7 * 86400000;
    case DurationUnit.Month:
      return addCalendarMonths(at, -quantity, zone).getTime();
    case DurationUnit.Year:
      return addCalendarMonths(at, -quantity * 12, zone).getTime();
    default:
      throw new Error("Unsupported maximum dose interval");
  }
}
/** A clamped month/year cutoff can return to an earlier clock within its
 * target civil day. That day's boundary is a safe history-retirement floor. */
function quantityCapHistoryFloor(at: Date, cap: CanonicalOccurrenceCapExpr, zone: string): number {
  const start = quantityCapWindowStart(at, cap, zone);
  return cap.periodUnit === DurationUnit.Month || cap.periodUnit === DurationUnit.Year
    ? startOfLocalDay(new Date(start), zone).getTime() : start;
}
function applyQuantityCaps<T extends Occurrence>(
  candidates: T[],
  caps: readonly ExecutableQuantityCap[],
  priorDoseTimes: Array<Date | string> | undefined,
  zone: string,
  limit: number,
  occurrence?: CanonicalOccurrenceCapExpr,
  ledgerMember?: CanonicalAdministration,
  context?: MedicationContext
): T[] {
  if (ledgerMember) {
    const prior = (priorDoseTimes ?? []).map(time => coerceDate(time, "priorDoseTimes").getTime());
    if (prior.length > 1) prior.sort((a, b) => a - b);
    const accept = chronologicalCapAcceptor(prior, zone, context, false, false);
    const quota: CycleEventQuota = { remaining: Math.floor(limit) };
    const accepted: T[] = [];
    for (let serial = 0; serial < candidates.length; serial++) {
      const candidate = candidates[serial];
      const iso = occurrenceTime(candidate);
      if (accept({ at: Date.parse(iso), iso, key: "member", member: ledgerMember, quota, serial }))
        accepted.push(candidate);
      if (quota.remaining === 0) break;
    }
    return accepted;
  }
  if (elapsedOccurrencePeriod(occurrence)) {
    caps = [...caps, occurrence!];
    occurrence = undefined;
  }
  if (!caps.length) return occurrence
    ? applyOccurrenceCap(candidates, occurrence, priorDoseTimes, zone, limit)
    : candidates.slice(0, Math.floor(limit));
  // R5 Dosage.maxDosePerPeriod means a maximum QUANTITY in a duration.
  // It is not a calendar-midnight reset: two 2-tablet administrations
  // before midnight must not license another 4 tablets after midnight.
  const prior = (priorDoseTimes ?? [])
    .map((time) => coerceDate(time, "priorDoseTimes").getTime())
    .sort((a, b) => a - b);
  const accepted: T[] = [];
  const acceptedTimes: number[] = [];
  // All constraints admit the SAME candidate before either allowance is
  // consumed. A rolling-quantity rejection cannot spend the calendar-period
  // occurrence allowance and thereby hide a later eligible administration.
  const occurrenceCounts = occurrence ? new Map<string, number>() : undefined;
  if (occurrence && occurrenceCounts) {
    for (const timestamp of prior) {
      const key = occurrenceCapBucketKey(new Date(timestamp), occurrence, zone);
      occurrenceCounts.set(key, (occurrenceCounts.get(key) ?? 0) + 1);
    }
  }
  const after = (sorted: readonly number[], boundary: number) => {
    let lo = 0,
      hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (sorted[mid] <= boundary) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  for (const iso of candidates) {
    const at = new Date(occurrenceTime(iso));
    const timestamp = at.getTime();
    const occurrenceKey = occurrence ? occurrenceCapBucketKey(at, occurrence, zone) : undefined;
    if (occurrenceKey !== undefined && occurrence &&
        (occurrenceCounts!.get(occurrenceKey) ?? 0) >= occurrence.max) continue;
    const fitsEveryCap = caps.every((cap) => {
      const first = quantityCapWindowStart(at, cap, zone);
      const existing = after(prior, timestamp) - after(prior, first);
      const upcoming = after(acceptedTimes, timestamp) - after(acceptedTimes, first);
      return existing + upcoming < cap.max;
    });
    if (!fitsEveryCap) continue;
    accepted.push(iso);
    acceptedTimes.push(timestamp);
    if (occurrenceKey !== undefined)
      occurrenceCounts!.set(occurrenceKey, (occurrenceCounts!.get(occurrenceKey) ?? 0) + 1);
    if (accepted.length >= limit) break;
  }
  return accepted;
}
/** A calendar-frequency slot is spent only after the existing cap ledger
 * accepts it. The callback is used only by constrained weekly clock walks;
 * ordinary candidate generation retains its existing batch path. */
function quantityAllowanceEligibility(
  dosage: CanonicalAdministration, options: NextDueDoseOptions, zone: string,
  context: MedicationContext | undefined, requireExactPeriod: boolean,
  eligibility = (options as PhaseCountOptions).calendarEligibility
): (date: Date) => boolean {
  let accept: ChronologicalAcceptor | undefined;
  let prior: number[] | undefined;
  let serial = 0;
  const quota: CycleEventQuota = { remaining: undefined };
  return date => {
    if (eligibility && !eligibility(date)) return false;
    const at = date.getTime();
    // Recorded administrations already contribute to the cap history, and still
    // occupy their authored weekly position without being committed twice.
    if ((options as PhaseCountOptions).countedActualTimes?.has(at)) return true;
    if (!accept) {
      prior = (options.priorDoseTimes ?? []).map(value => coerceDate(value, "priorDoseTimes").getTime());
      if (prior.length > 1) prior.sort((left, right) => left - right);
      accept = chronologicalCapAcceptor(prior, zone, context, requireExactPeriod, false);
    }
    if (prior?.length && prior[upperBoundTimestamp(prior, at) - 1] === at) return true;
    return accept({ at, iso: formatZonedIso(date, zone), key: "calendar", member: dosage, quota, serial: serial++ });
  };
}

function withoutOccurrenceCap(dosage: CanonicalAdministration): CanonicalAdministration {
  const timing = dosage.schedule;
  const repeat = timing?.recurrence;
  if (!timing || !repeat?.occurrenceCap) return dosage;
  return {
    ...dosage,
    schedule: {
      ...timing,
      recurrence: {
        ...repeat,
        occurrenceCap: undefined,
      },
    },
  };
}
/**
 * Resolve a FHIR R6 RelativeTime tied to the standard "treatment-start"
 * event. Unlike Timing.repeat.startOffset, this is an offset from the
 * beginning of the entire treatment. Unsupported anchors are not guessed.
 */
type TreatmentWallClock = Pick<TimeParts, "hour" | "minute" | "second">;
const LOCAL_DAY_START_CLOCK: TreatmentWallClock = { hour: 0, minute: 0, second: 0 };
/** Calendar-relative stages inherit the original treatment wall clock.
 * A DST gap may shift this cycle's Date but must not redefine later days,
 * weeks, months or years to the shifted clock. */
function treatmentRelativeInstant(
  relative: CanonicalBoundary,
  orderedAt: Date,
  timeZone: string,
  sourceClock?: TreatmentWallClock
): Date {
  const dayStart = relative.anchor === "treatment-day-start";
  const knownAnchor = relative.anchor === "treatment-start" || dayStart;
  const duration = relative.displacement;
  if (!duration && relative.displacementRange) {
    const range = relative.displacementRange;
    const unresolved = "Unsupported R6 step RelativeTime: range endpoints must resolve to the same treatment-start offset";
    if (!range.low || !range.high) throw new Error(unresolved);
    // A range names one exact boundary only when both endpoints resolve to
    // the same instant at this treatment anchor. Reuse civil/calendar
    // arithmetic; never average a month or silently choose a lower bound.
    const low = treatmentRelativeInstant({ anchor: relative.anchor, displacement: range.low },
      orderedAt, timeZone, sourceClock);
    const high = treatmentRelativeInstant({ anchor: relative.anchor, displacement: range.high },
      orderedAt, timeZone, sourceClock);
    if (low.getTime() !== high.getTime()) throw new Error(unresolved);
    return low;
  }
  const quantity = duration ? duration.value : dayStart ? 0 : undefined;
  const unit = duration ? getQuantityDurationUnit(duration) : dayStart ? DurationUnit.Day : undefined;
  if (
    !knownAnchor ||
    getQuantityComparator(duration) ||
    quantity === undefined ||
    !Number.isFinite(quantity) ||
    quantity < 0
  ) {
    throw new Error("Unsupported R6 step RelativeTime: requires a treatment-start offset");
  }
  if (dayStart) {
    orderedAt = addLocalDays(orderedAt, 0, timeZone);
    sourceClock = LOCAL_DAY_START_CLOCK;
  }
  if (quantity === 0) return new Date(orderedAt.getTime());
  if (!unit) throw new Error("Unsupported R6 treatment-start time unit");
  const result = durationStepper(duration, timeZone, orderedAt, "recurrence", sourceClock)?.(orderedAt);
  if (!result) throw new Error("Invalid R6 treatment-start offset");
  return result;
}
/** A phase occupies instants strictly before its exclusive end. A point
 * completion already has the planner's +1ms fence; a duration ending at
 * midnight therefore opens that date, without inventing an empty extra day. */
function previousPhaseInstant(
  boundary: CanonicalBoundary, previousEnd: Date | undefined, timeZone: string
): Date {
  if (!previousEnd)
    throw new MedicationQuantityCalculationError("previous-phase-required",
      "A next-day phase boundary requires a completed preceding stage; retain the boundary and supply its predecessor before execution.");
  if (boundary.displacement && boundary.displacementRange)
    throw new MedicationQuantityCalculationError("phase-boundary-displacement-conflict",
      "A phase boundary must select one displacement choice; the supplied quantity and range remain retained.");
  const nextDay = boundary.anchor === "previous-phase-next-day";
  const origin = nextDay
    ? addLocalDays(new Date(previousEnd.getTime() - 1), 1, timeZone)
    : previousEnd;
  if (!boundary.displacement && !boundary.displacementRange) return origin;
  return treatmentRelativeInstant({ ...boundary, anchor: "treatment-start" },
    origin, timeZone, nextDay ? LOCAL_DAY_START_CLOCK : undefined);
}
/** A treatment stage has its own logical calendar clock. Calendar-relative
 * starts preserve the original prescribed wall clock across a DST gap;
 * elapsed hour/minute/second offsets establish a NEW stage-local clock.
 * Never apply a parent course's 02:30 clock to a stage started +3 hours at
 * 05:30, or that stage's 28-day cap would end three hours too early. */
function stageCalendarClock(
  course: CanonicalCourse,
  index: number,
  start: Date,
  anchor: Date,
  timeZone: string,
  sourceClock?: TreatmentWallClock,
  predecessorClock?: TreatmentWallClock,
  previousEnd?: Date
): TreatmentWallClock | undefined {
  const startBoundary = course.stages[index].start;
  const nextDay = startBoundary?.anchor === "previous-phase-next-day";
  const relative = startBoundary ?? (index > 0 ? course.stages[index - 1].end : undefined);
  const dayStart = relative?.anchor === "treatment-day-start";
  if (!relative) {
    // An implicit successor inherits the predecessor's logical clock, not
    // the original course's clock or a gap-shifted physical timestamp.
    return predecessorClock ?? sourceClock;
  }
  const offset = relative.displacement ?? relative.displacementRange?.low ?? relative.displacementRange?.high;
  const unit = getQuantityDurationUnit(offset);
  if (unit === DurationUnit.Second || unit === DurationUnit.Minute || unit === DurationUnit.Hour ||
      unit && (offset?.value ?? 0) > 0 && !normalizedCalendarInterval(offset?.value, unit))
    return getTimeParts(start, timeZone);
  return nextDay || dayStart ? LOCAL_DAY_START_CLOCK
    : startBoundary?.anchor === "previous-phase-end" && previousEnd ? getTimeParts(previousEnd, timeZone)
    : sourceClock ?? getTimeParts(anchor, timeZone);
}
/** Each component phase marker owns BOTH its cadence start and the civil
 * clock used by its calendar duration cap. Elapsed offsets create a fresh
 * local wall clock; calendar offsets inherit the prescribed source clock.
 * Without a marker the caller's established stage clock is unchanged.
 * Discover the marker once instead of filtering the extension array. */
function parallelComponentCadence(
  dosage: Pick<CanonicalAdministration, "phaseOrigin" | "phaseOriginIssue" | "phaseStart">,
  treatmentStart: Date,
  timeZone: string,
  fallback: Date,
  sourceClock?: TreatmentWallClock,
  stageClock?: TreatmentWallClock,
  previousPhaseEnd?: Date
): {
  origin: Date;
  capClock?: TreatmentWallClock;
  hasPhaseOrigin: boolean;
} {
  if (dosage.phaseOriginIssue) throw new Error("Parallel component phase origin is malformed or conflicting");
  const offset = dosage.phaseOrigin;
  const boundary = dosage.phaseStart;
  if (!offset && !boundary) return { origin: fallback, capClock: stageClock, hasPhaseOrigin: false };
  const nextDay = boundary?.anchor === "previous-phase-next-day";
  const origin = isPreviousPhaseAnchor(boundary?.anchor)
    ? previousPhaseInstant(boundary!, previousPhaseEnd, timeZone)
    : treatmentRelativeInstant(
        boundary ?? { anchor: "treatment-start", displacement: offset },
        treatmentStart,
        timeZone,
        sourceClock
      );
  const displacement = boundary
    ? boundary.displacement ?? boundary.displacementRange?.low ?? boundary.displacementRange?.high
    : offset;
  const unit = getQuantityDurationUnit(displacement);
  const elapsed = unit === DurationUnit.Second || unit === DurationUnit.Minute || unit === DurationUnit.Hour ||
    unit && (displacement?.value ?? 0) > 0 && !normalizedCalendarInterval(displacement?.value, unit);
  return {
    origin,
    capClock: elapsed
      ? getTimeParts(origin, timeZone)
      : nextDay || boundary?.anchor === "treatment-day-start" ? LOCAL_DAY_START_CLOCK
      : boundary?.anchor === "previous-phase-end" && previousPhaseEnd ? getTimeParts(previousPhaseEnd, timeZone)
      : sourceClock ?? getTimeParts(treatmentStart, timeZone),
    hasPhaseOrigin: true,
  };
}
/** A calendar recurrence is defined by its NORMALIZED whole local-day
 * or local-month interval, not by whether the input number is an integer.
 * Thus 0.25 year and 3 months share a civil clock, while 24 hours and
 * fractional days remain elapsed durations. Scheduling, caps and supply
 * must all use this exact same classification. */
function normalizedCalendarInterval(
  value: number | undefined,
  unit: DurationUnit | undefined
):
  | {
      days?: number;
      months?: number;
    }
  | undefined {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return undefined;
  if (unit === DurationUnit.Day || unit === DurationUnit.Week) {
    const days = value * (unit === DurationUnit.Week ? 7 : 1);
    return Number.isInteger(days) ? { days } : undefined;
  }
  if (unit === DurationUnit.Month || unit === DurationUnit.Year) {
    const months = value * (unit === DurationUnit.Year ? 12 : 1);
    return Number.isInteger(months) ? { months } : undefined;
  }
  return undefined;
}
function durationStepper(
  quantity: CanonicalMeasure | undefined,
  timeZone: string,
  anchor: Date,
  purpose: "recurrence" | "upper-bound" = "recurrence",
  sourceClock?: TreatmentWallClock
): ((value: Date) => Date | null) | null {
  const value = quantity?.value;
  const periodUnit = parseBoundsDurationUnit(quantity);
  // Approximate course length has an authored numeric center: run the
  // best-effort recurrence at that value, retaining "~" in the source.
  // An inequality is different: it does not determine one cycle length.
  const comparator = getQuantityComparator(quantity);
  if (
    (comparator &&
      comparator !== "~" &&
      !(purpose === "upper-bound" && (comparator === "<" || comparator === "<="))) ||
    value === undefined ||
    !Number.isFinite(value) ||
    value <= 0
  )
    return null;
  if (!periodUnit) {
    if (purpose === "upper-bound") throw new MedicationQuantityCalculationError(
      "course-duration-unresolved",
      "The authored course duration has no resolved time unit. Resolve that duration before scheduling or calculating supply; its quantity and source remain retained."
    );
    return null;
  }
  // Day/week course cycles follow calendar dates, not elapsed 24-hour
  // intervals. q24h interval scheduling still uses createIntervalStepper.
  const calendar = normalizedCalendarInterval(value, periodUnit);
  if (calendar?.days !== undefined) return calendarDayStepper(anchor, calendar.days, timeZone, sourceClock);
  if (sourceClock && calendar?.months !== undefined)
    return (instant) => addCalendarMonths(instant, calendar.months!, timeZone, sourceClock);
  return createIntervalStepper({ period: value, periodUnit }, timeZone);
}
/**
 * Administer one global step at a time, while retaining its simultaneous
 * site-specific components. All absolute boundaries derive from orderedAt;
 * querying halfway through a treatment cannot reset the course clock.
 */
/** A stage's final point and its exclusive clipping boundary are distinct.
 * The point determines an implicit successor's cadence/civil clock; the
 * exclusive boundary only prevents scheduling the same dose twice. */
/** A resolved administration has three independently owned timestamps:
 * recurrenceOrigin controls cadence, eligibleFrom controls membership, and
 * endExclusive clips the course from authored bounds or proved accepted
 * completion. Search limits stay in query options and never become completion.
 * A final administration is a point, never the exclusive (+1ms) replay fence. */
interface ResolvedAdministrationWindow {
  administration: CanonicalAdministration;
  recurrenceOrigin: Date;
  /** Event source-day cadence retained when its first occurrence owns the duration. */
  clockOrigin?: Date;
  eligibleFrom: Date;
  endExclusive: Date | null;
  /** A qualified clipping horizon does not prove completion. */
  completionEnd?: Date;
  /** An authored dated dose proves the occupied end without a phase opening. */
  datedCompletion?: true;
  completionPoint?: Date;
  /** False only when the planner's recurrence origin is an undated query fallback. */
  clinicalOpeningKnown?: false;
  unlocatedVisitDate?: true;
  /** Existing completion-owner result, before this window's independent fence. */
  ownedCompletion?: AcceptedStageCompletion;
  /** Accepted source-prefix candidates from this window's own count probe.
   * Their presence, including an empty list, says nothing about completion. */
  finiteCandidates?: Occurrence[];
  countEligibilityStart?: Date;
  /** Original allowance opening, retained across unrelated stage cuts. */
  allowanceStart?: Date;
  priorCount?: number;
  capClock?: TreatmentWallClock;
  completionPending?: boolean;
  /** Last dated opportunity, never evidence that the opportunity was admitted. */
  explicitThrough?: Date;
  /** Only dependency-bearing stages can resolve members out of source order. */
  sourceIndex?: number;
}
interface PendingPhaseAdministration {
  administration: CanonicalAdministration;
  sourceIndex: number;
  remaining: number;
}
interface PhaseDependencies {
  completed: Map<number, AcceptedStageCompletion>;
  waiting: Map<number, PendingPhaseAdministration[]>;
  members: Set<number>;
  pending: number;
  resolve: (administration: CanonicalAdministration, sourceIndex: number,
    predecessor: AcceptedStageCompletion) => ResolvedAdministrationWindow;
}
interface DatedSuccessorAdmission {
  readonly successor: CanonicalAdministration;
  readonly selectedEvent: boolean;
  readonly from: Date;
  readonly orderedAt: Date;
  readonly end?: Date;
}
interface DatedPhaseAdmission {
  readonly edge: "replacement" | "selected-replacement" | "next" | "closing";
  readonly sourceIndex: number;
  readonly admission: DatedSuccessorAdmission;
}
interface TreatmentStepWindow {
  start: Date;
  end?: Date;
  /** A query-derived boundary cannot locate a dependent clinical opening. */
  clinicalEndKnown?: false;
  /** The planner-owned independent restart clips only the unresolved tail. */
  unresolvedTailEnd?: Date;
  completionPoint?: Date;
  capClock?: TreatmentWallClock;
  administrations: ResolvedAdministrationWindow[];
  completionPending?: boolean;
  independentVisit?: boolean;
  dependencies?: PhaseDependencies;
  datedAdmissions?: ReadonlyArray<DatedPhaseAdmission>;
  nextUnlocatedVisits?: ReadonlySet<number>;
}
/** Shared component window resolution for initial planning and accepted
 * same-track continuations. Dependency resumption supplies only its own
 * predecessor endpoint; cadence, bounds and caps remain owned here. */
function resolveAdministrationWindow(
  administration: CanonicalAdministration, stage: CanonicalStage, index: number,
  anchor: Date, start: Date, previousEnd: Date | undefined, timeZone: string,
  sourceClock: TreatmentWallClock | undefined, capClock: TreatmentWallClock | undefined,
  options: NextDueDoseOptions | undefined, predecessorPoint: Date | undefined,
  successorFloor: Date | undefined, deferFiniteCompletion: boolean,
  capContext?: MedicationContext, ownPredecessor?: AcceptedStageCompletion, cycleEnd?: Date,
  replacementEnd?: Date, detail?: DetailedExecution,
  retainedCompletion?: (origin: Date, countEligibilityStart: Date | undefined) => AcceptedStageCompletion | undefined,
  captureCompletion = false,
  clinicalOpeningKnown = true
): ResolvedAdministrationWindow {
  const recurrence = administration.schedule?.recurrence;
  const delay = getAdministrationOffsetMinutes(administration);
  const displacement = (delay ?? 0) * 60000;
  const calendar = resolveRepeatBoundsPeriod(recurrence, timeZone, displacement);
  const absoluteStart = calendar.nominalStart, actualStart = calendar.start, absoluteEnd = calendar.end;
  if (recurrence?.calendarWindow?.start && !absoluteStart)
    throw new MedicationQuantityCalculationError(
      "invalid-calendar-bounds",
      "A calendar-bound dosage has an invalid start date; correct the date before execution."
    );
  if (recurrence?.calendarWindow?.end && !absoluteEnd)
    throw new MedicationQuantityCalculationError(
      "invalid-calendar-bounds",
      "A calendar-bound dosage has an invalid end date; correct the date before execution."
    );
  if (actualStart && absoluteEnd && absoluteEnd <= actualStart)
    throw new MedicationQuantityCalculationError(
      "invalid-calendar-order",
      "Absolute calendar component end precedes its start: the calendar-bound dosage ends before its stated start date; correct the date interval."
    );
  // An absolute member start or its resolved predecessor locates this member;
  // a treatment-relative quantity still needs the inherited clinical origin.
  if (absoluteStart) clinicalOpeningKnown = true;
  else if (ownPredecessor) clinicalOpeningKnown = ownPredecessor.clinicalEndKnown !== false;
  // Inherited opening belongs only to an implicit first member. Explicit
  // origins retain their source-anchor eligibility when a track is grouped.
  if (index === 0 && !stage.start && (options as PhaseCountOptions | undefined)?.initialStageCompletion &&
      (administration.phaseOrigin || absoluteStart || administration.phaseStart && !isPreviousPhaseAnchor(administration.phaseStart.anchor))) {
    start = anchor;
    predecessorPoint = successorFloor = undefined;
    capClock = sourceClock ?? getTimeParts(anchor, timeZone);
  }
  // A same-track implicit successor uses the same completed point and
  // exclusive eligibility fence as an ordinary next stage. Explicit member
  // origins remain authoritative; no unrelated track supplies this boundary.
  const implicitPredecessor = !administration.phaseStart && !administration.phaseOrigin ? ownPredecessor : undefined;
  if (implicitPredecessor?.point) successorFloor = implicitPredecessor.end;
  const implicitWindow = stage.start && !implicitPredecessor
    ? { recurrenceOrigin: start, eligibleFrom: start, clockOrigin: undefined }
    : successorIntervalStart(administration, implicitPredecessor ? implicitPredecessor.point : predecessorPoint,
        implicitPredecessor ? implicitPredecessor.point ?? implicitPredecessor.end : start,
        timeZone, displacement, options, calendar.nominalEnd);
  // A linked explicit-event successor inherits an actual predecessor endpoint.
  // Keep its origin nominal for the existing displacement wrapper; the window's
  // separate eligibility floor still owns actual-time admission.
  const implicitStart = implicitPredecessor && displacement && administration.schedule?.explicitEvents?.length
    ? new Date(implicitWindow.recurrenceOrigin.getTime() - displacement)
    : implicitWindow.recurrenceOrigin;
  const componentClock = implicitStart > start ? getTimeParts(implicitStart, timeZone) : capClock;
  // A calendar end only clips the window; an authored start can own cadence.
  const cadence = absoluteStart && !administration.phaseStart
    ? { origin: absoluteStart, capClock, hasPhaseOrigin: false }
    : parallelComponentCadence(
        administration,
        anchor,
        timeZone,
        implicitStart,
        sourceClock,
        componentClock,
        ownPredecessor?.end ?? (index > 0 || (options as PhaseCountOptions | undefined)?.initialStageCompletion ? previousEnd : undefined)
      );
  const initialStart = index === 0 && !stage.start && !implicitPredecessor
    ? absoluteEventCycleBoundary(administration, implicitWindow.eligibleFrom) ?? implicitWindow.eligibleFrom
    : implicitWindow.eligibleFrom;
  const stageStart = index === 0 && !stage.start && !implicitPredecessor && recurrence?.calendarWindow
    ? actualStart ?? initialStart : initialStart;
  let eligibleFrom = actualStart && actualStart > stageStart ? actualStart : stageStart;
  // An authored calendar origin cannot reopen an absolute event in a later
  // cycle. This actual-time floor also governs the completion probes below.
  const eventCycleStart = absoluteEventCycleBoundary(administration, anchor);
  if (eventCycleStart && eventCycleStart > eligibleFrom) eligibleFrom = eventCycleStart;
  if (cadence.hasPhaseOrigin && cadence.origin > eligibleFrom) eligibleFrom = cadence.origin;
  if (successorFloor && successorFloor > eligibleFrom &&
      !arrayIncludes(recurrence?.anchors ?? [], TimingEvent.Immediate)) eligibleFrom = successorFloor;
  const durationOrigin = displacement ? new Date(cadence.origin.getTime() + displacement) : cadence.origin;
  // A scalar parallel phaseOrigin survives unrelated global step cuts.
  // A relative phaseStart still honors later stage eligibility and takes
  // precedence over that marker, just as it does for cadence resolution.
  // A dated source member carries its original track allowance through
  // global cuts. An independent structured stage without that identity still
  // owns its eligibility floor; calendar cadence alone cannot erase the floor.
  const countFloor = (cadence.hasPhaseOrigin || absoluteStart && administration.sourceMember !== undefined) &&
      !administration.phaseStart && stage.start
    ? actualStart && actualStart > durationOrigin ? actualStart : durationOrigin
    : eligibleFrom;
  const allowanceStart = countFloor > durationOrigin ? countFloor : undefined;
  const countEligibilityStart = allowanceStart && recurrence && repeatOccurrenceCap(recurrence) !== undefined
    ? allowanceStart : undefined;
  const countOrigin = countEligibilityStart ?? durationOrigin;
  // Supplied consumption predates the query. A later phase cannot inherit
  // another phase's consumed count before it opens. The first query's fallback
  // origin alone does not prove a new phase and retains its supplied count.
  const priorCount = options?.priorCount !== undefined &&
    (index > 0 || ownPredecessor || countOrigin > anchor) && countOrigin >= coerceDate(options.from, "from")
    ? 0 : options?.priorCount;
  let countOptions: PhaseCountOptions | undefined = priorCount === options?.priorCount ? options : { ...options!, priorCount };
  if (!clinicalOpeningKnown && countOptions && countOptions.clinicalOpeningKnown !== false)
    countOptions = { ...countOptions, clinicalOpeningKnown: false };
  const durationEnd = resolveRepeatDurationCapEnd(administration, cadence.origin, timeZone,
    delay ? getTimeParts(cadence.origin, timeZone)
      : cadence.capClock && recurrence?.calendarWindow && absoluteStart ? getTimeParts(absoluteStart, timeZone)
      : cadence.capClock, displacement);
  let actualEnd = absoluteEnd;
  if (administration.phaseEnd)
    actualEnd = earlierDate(actualEnd,
      isPreviousPhaseAnchor(administration.phaseEnd.anchor)
        ? previousPhaseInstant(administration.phaseEnd,
            ownPredecessor?.end ?? (index > 0 || (options as PhaseCountOptions | undefined)?.initialStageCompletion ? previousEnd : undefined), timeZone)
        : treatmentRelativeInstant(administration.phaseEnd, anchor, timeZone, sourceClock));
  if (replacementEnd) actualEnd = earlierDate(actualEnd, replacementEnd);
  let endExclusive = earlierDate(durationEnd, actualEnd);
  // A qualified scalar retains its clipping policy. Independently authored
  // ends and accepted counts still own completion; range planning is unchanged.
  const duration = recurrence?.courseLength ?? getAnchoredCourseDuration(administration)?.quantity;
  let completionEnd = earlierDate(getQuantityComparator(duration) ? null : durationEnd, actualEnd);
  let completionPoint: Date | undefined;
  let ownedCompletion: AcceptedStageCompletion | undefined;
  let explicitThrough: Date | undefined;
  let datedCompletion = Boolean(absoluteEnd && completionEnd && completionEnd.getTime() === absoluteEnd.getTime());
  const hasCountCompletion = finiteCompletionCount(recurrence) !== undefined;
  const retained = retainedCompletion && (hasCountCompletion || administration.schedule?.explicitEvents?.length)
    ? retainedCompletion(cadence.origin, countEligibilityStart) : undefined;
  if (administration.schedule?.explicitEvents?.length && !hasCountCompletion && !retained) {
    // Absolute events belong to the cycle containing their authored instant.
    // A later cycle's event cannot complete this cycle's predecessor early.
    const completion = explicitAdministrationCompletion(administration, cadence.origin,
      eligibleFrom, countOptions ?? { from: cadence.origin, timeZone }, timeZone, cycleEnd, endExclusive,
      "exact", !deferFiniteCompletion);
    // The calendar probe cannot spend a rolling allowance. Defer only a
    // complete, independent scalar list with no other clinical end or history.
    // A qualified course length still clips starts, not occupied duration.
    if (completion?.explicitThrough && !completionEnd && !stage.end && (stage.count ?? 1) === 1 &&
        !stage.countUnresolved && !delay && !administration.asNeeded && !getDosageCondition(administration) &&
        !administration.conditionAllocationUnresolved && !administration.calendarPredicate &&
        !administration.excludedDates?.length && !administration.excludedWeekdays?.length &&
        !options?.priorDoseTimes?.length && !options?.priorCount &&
        (options as PhaseCountOptions | undefined)?.independentDatedSources?.has(administration) &&
        !recurrence?.sharedCount && recurrence?.count === undefined && recurrence?.countMax === undefined &&
        !getTimingOccurrenceCap(recurrence) && !readOccurrenceDurationRange(recurrence) &&
        !hasAuthoredQuantityRange(administration) && !hasLifetimeLimit(administration) && hasPeriodLimits(administration)) {
      const caps = executableQuantityCaps(administration, capContext);
      if (caps.length) explicitThrough = completion.explicitThrough;
    }
    if (completion && !explicitThrough) {
      const fence = completion.point ? new Date(completion.end.getTime() + 1) : completion.end;
      if (captureCompletion || retainedCompletion)
        ownedCompletion = { end: fence, point: completion.point ? completion.end : undefined };
      // The last accepted dated start owns its occupied end, just as an
      // accepted count does. A start cutoff does not shorten that infusion.
      endExclusive = earlierDate(endExclusive, fence);
      if (!completionEnd || fence <= completionEnd) {
        completionEnd = fence;
        datedCompletion = true;
        if (completion.point) completionPoint = completion.end;
      }
    }
  }
  // Overlapping capped cycles cannot close an exact-count phase using
  // its LOCAL pre-cap completion point: earlier accepted administrations
  // from another cycle may defer this component's third actual dose.
  // The shared chronological acceptor also owns recorded count completion:
  // an uncapped loading phase must finish from its actual administration when
  // a later capped component selects this route. Without history or a shared
  // cap, counted loading still completes locally.
  const deferCount = deferFiniteCompletion && hasCountCompletion &&
    Boolean(recurrence?.sharedCount || options?.priorDoseTimes?.length || getTimingOccurrenceCap(recurrence) ||
      (hasPeriodLimits(administration) &&
        (executableDoseRange(administration, capContext)?.caps.length ??
          executableQuantityCaps(administration, capContext).length)));
  let finiteCandidates: Occurrence[] | undefined;
  if (hasCountCompletion && !deferCount && !retained) {
    const result = finiteAdministrationCompletion(
      administration,
      {
        recurrenceOrigin: cadence.origin,
        clockOrigin: implicitWindow.clockOrigin,
        eligibleFrom: countOrigin,
        endExclusive: earlierDate(endExclusive, absoluteEventCycleBoundary(administration, cycleEnd) ?? null),
        countEligibilityStart,
      },
      (countOptions ?? { from: cadence.origin, orderedAt: cadence.origin, timeZone,
        clinicalOpeningKnown: clinicalOpeningKnown ? undefined : false }) as PhaseCountOptions,
      timeZone, "exact", detail
    );
    const completion = result?.completion;
    const phase = countOptions as PhaseCountOptions | undefined;
    // Only an unchanged source-prefix query can hand its admissions to this
    // same window. History, PRN, shared ledgers and partial/supply diagnostics
    // retain their separate query contexts; no public evaluator is memoized.
    if (!deferFiniteCompletion && !administration.asNeeded &&
        !administration.schedule?.explicitEvents?.length &&
        countOptions?.priorCount === undefined && countOptions?.priorDoseTimes === undefined &&
        !phase?.quantityEstimation && !phase?.completionSearchEnd &&
        !phase?.countedActualTimes && !phase?.prnOpportunityFrom &&
        !phase?.deferredCalendarAllowances && !phase?.calendarEligibility && !phase?.explicitEventStatus)
      finiteCandidates = result?.candidates;
    if (completion) {
      const fence = completion.point ? new Date(completion.end.getTime() + 1) : completion.end;
      if (captureCompletion || retainedCompletion)
        ownedCompletion = { end: fence, point: completion.point ? completion.end : undefined };
      // Admission clipping does not shorten an already accepted infusion.
      // Independently authored completion bounds still end the phase.
      endExclusive = earlierDate(endExclusive, fence);
      if (!completionEnd || fence <= completionEnd) {
        completionEnd = fence;
        datedCompletion = Boolean(administration.schedule?.explicitEvents?.length);
        if (completion.point) completionPoint = completion.end;
      }
    }
  }
  // A transferable prelude keeps its accepted completion. A calendar owner
  // that cannot transfer it has already resolved the new origin above.
  if (retained) {
    ownedCompletion = retained;
    if (!endExclusive || retained.end <= endExclusive) {
      endExclusive = completionEnd = retained.end;
      completionPoint = retained.point;
    } else if (!completionEnd || retained.end <= completionEnd) {
      completionEnd = retained.end;
      completionPoint = retained.point;
    }
  }
  const window: ResolvedAdministrationWindow = {
    administration,
    recurrenceOrigin: cadence.origin,
    clockOrigin: implicitWindow.clockOrigin,
    eligibleFrom,
    endExclusive,
    completionEnd: completionEnd ?? undefined,
    completionPoint,
  };
  if (!clinicalOpeningKnown) window.clinicalOpeningKnown = false;
  if (datedCompletion) window.datedCompletion = true;
  if (ownedCompletion) window.ownedCompletion = ownedCompletion;
  if (finiteCandidates !== undefined) window.finiteCandidates = finiteCandidates;
  window.countEligibilityStart = countEligibilityStart;
  window.allowanceStart = allowanceStart;
  window.priorCount = priorCount;
  window.capClock = cadence.capClock;
  if (explicitThrough) window.explicitThrough = explicitThrough;
  if (deferCount || explicitThrough) window.completionPending = true;
  return window;
}

function memberCompletion(window: ResolvedAdministrationWindow, end: Date): AcceptedStageCompletion {
  return { end, point: window.completionPoint,
    clinicalEndKnown: window.completionPoint || window.datedCompletion ? undefined : window.clinicalOpeningKnown };
}

/** Publish actual/known completion and wake only its explicit same-track
 * successors. Each edge is visited once; ordinary stages allocate no graph. */
function completePhaseDependency(
  dependencies: PhaseDependencies, sourceMember: number, completion: AcceptedStageCompletion
): ResolvedAdministrationWindow[] | undefined {
  if (dependencies.completed.has(sourceMember)) return undefined;
  const completions = [{ sourceMember, completion }];
  let ready: ResolvedAdministrationWindow[] | undefined;
  for (let index = 0; index < completions.length; index++) {
    const item = completions[index];
    dependencies.completed.set(item.sourceMember, item.completion);
    const waiting = dependencies.waiting.get(item.sourceMember);
    if (!waiting) continue;
    dependencies.waiting.delete(item.sourceMember);
    for (const pending of waiting) {
      if (--pending.remaining > 0) continue;
      dependencies.pending--;
      let latest = item.completion;
      for (const predecessor of pending.administration.phasePredecessors!) {
        const completed = dependencies.completed.get(predecessor)!;
        if (completed.end > latest.end || completed.end.getTime() === latest.end.getTime() && !completed.point)
          latest = completed;
      }
      const window = dependencies.resolve(pending.administration, pending.sourceIndex, latest);
      (ready ??= []).push(window);
      const end = window.completionEnd;
      if (!window.completionPending && end && window.administration.sourceMember !== undefined)
        completions.push({ sourceMember: window.administration.sourceMember,
          completion: memberCompletion(window, end) });
    }
  }
  return ready;
}
/** A declared completion keeps its owner when a later event has only an
 * admission date. Only an otherwise open recurrence needs that event to close it. */
function hasDeclaredAdministrationCompletion(a: CanonicalAdministration): boolean {
  const timing = a.schedule, repeat = timing?.recurrence;
  return Boolean(a.phaseEnd || a.anchoredLength?.quantity || a.anchoredLength?.range ||
    timing?.explicitEvents?.length || repeat?.calendarWindow?.end ||
    repeat?.courseLength || repeat?.courseLengthRange || repeat?.count !== undefined ||
    repeat?.countMax !== undefined || repeat?.sharedCount?.count !== undefined ||
    repeat?.sharedCount?.countMax !== undefined || finiteCompletionCount(repeat) !== undefined);
}

/** Only a linked calendar edge can use a date without a time. A partial
 * date can prevent proof of a first instant. An isolated visit may still
 * use an existing eligibility floor without establishing a phase start. */
function firstExplicitOpening(
  events: readonly string[], zone: string, displacement: number, acceptDate: boolean,
  allowLaterPartial = false, visitFloor?: Date, expiredBefore = visitFloor
): { instant: Date; clinicalOpeningKnown: boolean; unlocatedVisitDate?: true } | null {
  let start: Date | null = null;
  let earliestPartial: Date | null = null;
  let clipped = false;
  for (const event of events) {
    if (allowLaterPartial && !acceptDate && /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/u.test(event)) {
      // The calendar lower bound can disprove interference with the first
      // precise appointment. It is never an administration or a phase start.
      const floor = calendarBoundaryDate(zone, Number(event.slice(0, 4)),
        event.length === 4 ? 1 : Number(event.slice(5, 7)), event.length === 10 ? Number(event.slice(8)) : 1, 0, 0, 0);
      if (!floor) return null;
      if (expiredBefore) {
        const end = resolveRepeatBoundsEndExclusive({ calendarWindow: { end: event } }, zone);
        if (end && end.getTime() + displacement <= expiredBefore.getTime()) continue;
      }
      earliestPartial = earlierDate(earliestPartial,
        displacement ? new Date(floor.getTime() + displacement) : floor);
      continue;
    }
    if (event.length < 10 || !acceptDate && event.length === 10) return null;
    const opening = resolveRepeatBoundsPeriod({ calendarWindow: { start: event } },
      zone, event.length === 10 ? 0 : displacement).start;
    if (visitFloor && opening && opening < visitFloor) {
      // This independent list straddles the previous admission cutoff.
      // Its eligible suffix cannot establish the whole stage's opening.
      clipped = true;
      continue;
    }
    start = earlierDate(start, opening);
  }
  // An uncounted independent visit can reach the precision-aware reader
  // even when all remaining appointments have only year/month precision.
  if (earliestPartial && (!start || earliestPartial <= start))
    return visitFloor ? { instant: visitFloor, clinicalOpeningKnown: false, unlocatedVisitDate: true } : null;
  return start && { instant: start, clinicalOpeningKnown: !clipped,
    ...(earliestPartial && visitFloor ? { unlocatedVisitDate: true as const } : {}) };
}

function independentAppointmentOpening(
  member: CanonicalAdministration, zone: string, clippedAt?: Date, options?: NextDueDoseOptions,
  treatmentStart?: Date, sourceClock?: TreatmentWallClock
): ReturnType<typeof firstExplicitOpening> {
  if (member.calendarPredicate || isPreviousPhaseAnchor(member.phaseEnd?.anchor) ||
      member.phaseOrigin || member.phasePredecessors?.length || member.onsetReference) return null;
  if (member.phaseStart) {
    // Only the member owns this date. The preceding cutoff can admit it,
    // but cannot open the stage or prove completion for a following NEXT.
    if (!treatmentStart || !clippedAt || options?.orderedAt === undefined ||
        (options as PhaseCountOptions).clinicalOpeningKnown === false ||
        member.phaseStart.anchor !== "treatment-start" && member.phaseStart.anchor !== "treatment-day-start") return null;
    const instant = treatmentRelativeInstant(member.phaseStart, treatmentStart, zone, sourceClock);
    // The floor governs admission only. parallelComponentCadence keeps
    // the actual treatment-relative origin for the rhythm and duration.
    return { instant: instant < clippedAt ? clippedAt : instant, clinicalOpeningKnown: true };
  }
  const repeat = member.schedule?.recurrence;
  if (repeat?.calendarWindow?.start) {
    // A member-owned calendar opening has the same local admission authority
    // as an appointment. It cannot locate an undated parallel administration.
    const instant = datedSuccessorBoundary(member, undefined, zone, options);
    return instant ? { instant, clinicalOpeningKnown: true } : null;
  }
  const events = member.schedule?.explicitEvents;
  if (!events?.length) return null;
  const displacement = (getAdministrationOffsetMinutes(member) ?? 0) * 60000;
  // Only an isolated uncounted list can use a cutoff instead of a proved
  // first event. The ordinary event reader keeps the complete list and
  // decides whether a partial period affects this particular query.
  const visitFloor = clippedAt && !member.anchoredLength && !repeat?.courseLength && !repeat?.courseLengthRange &&
    !repeat?.countUnresolved && !repeat?.sharedCount && repeat?.count === undefined && repeat?.countMax === undefined &&
    !getTimingOccurrenceCap(repeat) && !hasPeriodLimits(member) && !hasLifetimeLimit(member) ? clippedAt : undefined;
  // Resolve complete dates with their event clock alongside any timestamps.
  // An uncounted visit can use the admission floor without claiming that
  // a partial calendar date or an offset range located its first dose.
  if (clippedAt && (repeat?.anchors?.length || repeat?.clocks?.length) && !repeat.calendarWindow?.start &&
      !member.choice && !member.choiceIssue &&
      !repeat.activityTiming?.length &&
      events.some(event => event.length <= 10) && (visitFloor || events.some(event => event.length >= 10))) {
    // Match the scalar event reader in nominal time. An end alone clips
    // the appointment list without supplying an opening to a sibling.
    const floor = displacement ? new Date(clippedAt.getTime() - displacement) : clippedAt;
    const end = resolveRepeatBoundsEndExclusive(repeat, zone);
    if (repeat.calendarWindow?.end && (!end || floor >= end)) return null;
    // Leave possible date/clock intersections to the dated reader with
    // the actual query bounds, including any shifts across midnight.
    if (visitFloor && resolvedEventOffsetMinutes(repeat) === null)
      return { instant: visitFloor, clinicalOpeningKnown: false };
    const status: ExplicitEventStatus = { possible: false, requireClock: true };
    const config = resolveExecutionConfig(options ?? {}, zone);
    const first = exactTimingEventOccurrences(member, member.schedule!, repeat,
      config, floor, null, end, zone, 1, 0, false, false, status)?.[0];
    if (status.possible && visitFloor)
      return { instant: visitFloor, clinicalOpeningKnown: false, unlocatedVisitDate: status.unlocatedVisitDate };
    if (!first || status.clippedPrefix && !visitFloor) return null;
    if (status.possible) {
      // Only a possible dose at or before the first appointment can
      // obscure a counted opening. Query the same dated-event resolver,
      // retaining its local clock, offset and calendar eligibility.
      status.possible = false;
      status.end = new Date(new Date(occurrenceTime(first)).getTime() + 1);
      exactTimingEventOccurrences(member, member.schedule!, repeat,
        config, floor, null, end, zone, 1, 0, false, false, status);
      if (status.possible) return null;
    }
    const opening = new Date(occurrenceTime(first)).getTime() + Math.min(0, displacement);
    // Recurrence starts at the written clock. A positive delay may carry
    // it across the actual admission floor of the preceding phase.
    return { instant: new Date(opening), clinicalOpeningKnown: !status.clippedPrefix,
      unlocatedVisitDate: status.unlocatedVisitDate };
  }
  // Advances already move the opening. Positive delays are applied by the
  // member window, so test each nominal instant against the shifted floor.
  const nominalCutoff = clippedAt && displacement > 0
    ? new Date(clippedAt.getTime() - displacement) : clippedAt;
  // A bare date does not locate a round after a clipped predecessor.
  // The uncounted visit retains its admission window so the precision-aware
  // reader can distinguish unresolved supply on that date from a disjoint query.
  if (visitFloor && !repeat?.clocks?.length && !repeat?.anchors?.length &&
      !repeat?.activityTiming?.length && events.some(event => event.length === 10))
    return { instant: visitFloor, clinicalOpeningKnown: false, unlocatedVisitDate: true };
  const first = firstExplicitOpening(events, zone, Math.min(0, displacement), false,
    !repeat?.anchors?.length && !repeat?.activityTiming?.length, visitFloor && nominalCutoff, nominalCutoff);
  return !visitFloor && first && nominalCutoff && first.instant < nominalCutoff ? null : first;
}

/** A dated replacement owns its calendar opening and selected clock/weekday.
 * Resolve these with the ordinary scheduling owner in the requested zone;
 * a clinical guard governs actual use after this structural opening. */
function datedSuccessorBoundary(
  successor: CanonicalAdministration, precedingStart: Date | undefined,
  zone: string, options?: NextDueDoseOptions, selectedEvent = false,
  retainedAdmission?: DatedSuccessorAdmission | null,
  captureAdmission?: (admission: DatedSuccessorAdmission) => void
): Date | undefined {
  let recurrence = successor.schedule?.recurrence;
  const displacement = (getAdministrationOffsetMinutes(successor) ?? 0) * 60000;
  let bounds = recurrence?.calendarWindow?.start ? resolveRepeatBoundsPeriod(recurrence, zone, displacement) : undefined;
  // A source-certified day condition defers admission, not the authored
  // calendar facts. Resolve its first eligible occurrence with the ordinary
  // scheduler below; changing clinical guards retain structural ownership.
  const structural = successor.calendarPredicate
    ? { ...successor, predicate: undefined, calendarPredicate: undefined } : successor;
  if (!administrationHasDatedStart(structural, bounds?.nominalStart, selectedEvent) &&
      !administrationHasDatedSelectedStart(structural, bounds?.nominalStart, selectedEvent)) {
    // A selected same-track calendar cut may be carried by a date list.
    // Its day boundary is already owned by that dependency, not by a clock
    // inferred from the event or by the predecessor's administration delay.
    if (!successor.phasePredecessors?.length) return undefined;
    const start = firstExplicitOpening(successor.schedule?.explicitEvents ?? [], zone, displacement, true)?.instant;
    if (!start || precedingStart && getLocalDayNumber(start, zone) < getLocalDayNumber(precedingStart, zone))
      return undefined;
    if (!successor.calendarPredicate) return start;
    // The existing link already owns this exact-event replacement. Its day
    // guard uses the same admission probe as a conditioned recurrence below.
  }
  if (!recurrence?.calendarWindow?.start) {
    // The shared dated-start owner also admits complete calendar dates with
    // explicit clocks. Resolve that same opening without rewriting the source.
    let firstDate = successor.schedule!.explicitEvents![0];
    for (const date of successor.schedule!.explicitEvents!) if (date < firstDate) firstDate = date;
    recurrence = { ...recurrence, calendarWindow: { ...recurrence?.calendarWindow, start: firstDate } };
  }
  bounds ??= resolveRepeatBoundsPeriod(recurrence, zone, displacement);
  if (!bounds.start || !bounds.nominalStart ||
      precedingStart && getLocalDayNumber(bounds.start, zone) < getLocalDayNumber(precedingStart, zone)) return undefined;
  // An unconditioned precise timestamp already owns its cutoff. A selected
  // calendar date or day condition resolves its first admitted occurrence.
  if (!successor.calendarPredicate && (recurrence.calendarWindow!.start!.length !== 10 ||
      !administrationHasDatedSelectedStart(successor, undefined, selectedEvent))) return bounds.start;
  // Both original nominal-opening gates above still own whether this
  // admission is reached. A missing earlier query is not an admitted rejection.
  if (retainedAdmission !== undefined) {
    if (!retainedAdmission || retainedAdmission.successor !== successor ||
        retainedAdmission.selectedEvent !== selectedEvent ||
        retainedAdmission.from.getTime() !== bounds.start.getTime() ||
        retainedAdmission.orderedAt.getTime() !== bounds.nominalStart.getTime())
      throw new MedicationQuantityCalculationError("repeat-cycle-unresolved",
        "This moved treatment boundary requires a clinical admission that the retained prelude did not perform.");
    return retainedAdmission.end;
  }
  const execution = { ...successor, phaseOrigin: undefined, phaseStart: undefined, phaseEnd: undefined,
    phaseOriginIssue: undefined, phasePredecessors: undefined, predicate: successor.calendarPredicate };
  const first = dueTimes(execution, {
    ...options, from: bounds.start, orderedAt: bounds.nominalStart, timeZone: zone, limit: 1,
    // This is the independently authored phase opening, not the next query
    // opportunity after prior use. History still belongs to actual execution.
    priorCount: undefined, priorDoseTimes: undefined, candidateOnly: true,
    countEligibilityStart: undefined, countedActualTimes: undefined,
    prnOpportunityFrom: undefined, explicitEventStatus: undefined, roundingLimits: undefined,
  } as PhaseCountOptions)[0];
  const end = first ? new Date(first) : undefined;
  captureAdmission?.({ successor, selectedEvent, from: bounds.start, orderedAt: bounds.nominalStart, end });
  return end;
}

/** Existing predecessor links distinguish replacement from intentional parallel
 * use. Index only linked stages; every edge is visited once. */
function datedMemberReplacementEnds(
  stage: CanonicalStage, zone: string, options?: NextDueDoseOptions,
  retained?: ReadonlyArray<DatedPhaseAdmission> | null,
  capture?: (edge: DatedPhaseAdmission["edge"], sourceIndex: number, admission: DatedSuccessorAdmission) => void
): Map<number, Date> | undefined {
  if (stage.administrations.length < 2) return undefined;
  let members: Map<number, CanonicalAdministration> | undefined;
  let ends: Map<number, Date> | undefined;
  let sourceIndex = -1;
  for (const successor of stage.administrations) {
    sourceIndex++;
    if (!successor.phasePredecessors?.length) continue;
    const boundary = datedSuccessorBoundary(successor, undefined, zone, options, false,
      retained === undefined ? undefined
        : retained?.find(item => item.edge === "replacement" && item.sourceIndex === sourceIndex)?.admission ?? null,
      capture && (admission => capture("replacement", sourceIndex, admission)));
    if (!boundary && !administrationHasDatedStart(successor, undefined, true)) continue;
    if (!members) {
      members = new Map();
      for (const member of stage.administrations)
        if (member.sourceMember !== undefined) members.set(member.sourceMember, member);
    }
    let eventBoundary: Date | undefined, eventResolved = false;
    for (const id of successor.phasePredecessors) {
      const predecessor = members.get(id);
      if (!predecessor) continue;
      let end = boundary;
      if (!end && !hasDeclaredAdministrationCompletion(predecessor)) {
        if (!eventResolved) {
          eventBoundary = datedSuccessorBoundary(successor, undefined, zone, options, true,
            retained === undefined ? undefined
              : retained?.find(item => item.edge === "selected-replacement" && item.sourceIndex === sourceIndex)?.admission ?? null,
            capture && (admission => capture("selected-replacement", sourceIndex, admission)));
          eventResolved = true;
        }
        end = eventBoundary;
      }
      if (!end) continue;
      const earlier = ends?.get(id);
      if (!earlier || end < earlier) (ends ??= new Map()).set(id, end);
    }
  }
  return ends;
}

/** Resolve clinical phase semantics ONCE for both event enumeration and
 * numerical supply. No caller is allowed to reconstruct a second onset/cap
 * policy from raw dosing fields. Ordinarily this is one linear component
 * walk; only an authored finite count needs occurrence enumeration.
 *
 * Absolute-calendar tracks keep their own cadence across global cuts.
 * An implicit counted successor inherits its predecessor's actual final
 * point, but its first eligible administration is strictly after that point.
 */
function treatmentStepWindow(
  course: CanonicalCourse,
  index: number,
  anchor: Date,
  previousEnd: Date | undefined,
  timeZone: string,
  sourceClock?: TreatmentWallClock,
  predecessorClock?: TreatmentWallClock,
  options?: NextDueDoseOptions,
  predecessorPoint?: Date,
  deferFiniteCompletion = false,
  capContext?: MedicationContext,
  repetitionWindow?: TreatmentStepRepetition["window"],
  cycleEnd?: Date,
  nextStageIndex = index + 1,
  boundFiniteCompletion = false,
  detail?: DetailedExecution,
  retainedCompletion?: (sourceIndex: number, origin: Date, countEligibilityStart: Date | undefined) => AcceptedStageCompletion | undefined,
  retainedDatedAdmissions?: ReadonlyArray<DatedPhaseAdmission> | null,
  capturePreludeCompletions = false,
  previousEndKnown = true
): TreatmentStepWindow {
  const stage = course.stages[index];
  // These are the actual dated clinical admissions of this one phase traversal.
  // Only the initial prelude records them; a moved traversal keeps each owner
  // occurrence, including an evaluated undefined result, without another call.
  const captured: DatedPhaseAdmission[] | undefined = capturePreludeCompletions ? [] : undefined;
  const datedAdmissions = captured ?? retainedDatedAdmissions ?? undefined;
  const captureDated = captured
    ? (edge: DatedPhaseAdmission["edge"], sourceIndex: number, admission: DatedSuccessorAdmission) => {
        captured.push({ edge, sourceIndex, admission });
      } : undefined;
  const treatmentOpeningKnown = options?.orderedAt !== undefined &&
    (options as PhaseCountOptions).clinicalOpeningKnown !== false;
  let clinicalOpeningKnown = repetitionWindow ? repetitionWindow.clinicalOpeningKnown : Boolean(
    treatmentOpeningKnown ||
    (!stage.start || isPreviousPhaseAnchor(stage.start.anchor)) &&
      (index > 0 || (options as PhaseCountOptions | undefined)?.initialStageCompletion) && previousEnd && previousEndKnown);
  let clinicalOpening = repetitionWindow ? repetitionWindow.start : stage.start
    ? isPreviousPhaseAnchor(stage.start.anchor)
      ? previousPhaseInstant(stage.start, index > 0 || (options as PhaseCountOptions | undefined)?.initialStageCompletion ? previousEnd : undefined, timeZone)
      : treatmentRelativeInstant(stage.start, anchor, timeZone, sourceClock)
    : predecessorPoint ?? previousEnd;
  // The query floor locates an otherwise undated plan; it is not evidence
  // that the clinical phase opened there. Authored bounds retain their origin.
  let start = clinicalOpening ?? anchor;
  if (stage.end && !clinicalOpening) clinicalOpening = start;
  if (index === 0 && !stage.start && !repetitionWindow && options?.orderedAt === undefined &&
      stage.administrations[0]?.schedule?.recurrence?.calendarWindow?.start) {
    // A fully dated initial phase supplies its own clinical opening. A late
    // query without an order date cannot move that opening past its known end.
    let opening: Date | undefined, allDated = true;
    for (const member of stage.administrations) {
      const dated = !member.phaseStart && !member.phaseOrigin && resolveRepeatBoundsPeriod(
        member.schedule?.recurrence, timeZone, (getAdministrationOffsetMinutes(member) ?? 0) * 60000).start;
      if (!dated) { allDated = false; break; }
      if (!opening || dated < opening) opening = dated;
    }
    if (allDated && opening) {
      clinicalOpening = start = opening;
      clinicalOpeningKnown = true;
    }
  }
  let end = repetitionWindow?.end ??
    (stage.end ? isPreviousPhaseAnchor(stage.end.anchor)
      ? previousPhaseInstant(stage.end, index > 0 || (options as PhaseCountOptions | undefined)?.initialStageCompletion ? previousEnd : undefined, timeZone)
      : treatmentRelativeInstant(stage.end, anchor, timeZone, sourceClock) : undefined);
  let clinicalEndKnown = repetitionWindow ? repetitionWindow.clinicalOpeningKnown
    : stage.end ? isPreviousPhaseAnchor(stage.end.anchor) ? previousEndKnown : treatmentOpeningKnown : false;
  // An authored global fence bounds discovery inside this slice, not the
  // continuing member's count completion. Preserve any earlier query fence;
  // backward/uncertain dependencies retain the unrestricted completion path.
  const queryEnd = (options as PhaseCountOptions | undefined)?.completionSearchEnd;
  const completionOptions = options && end && boundFiniteCompletion && (!queryEnd || end < queryEnd)
    ? Object.assign({}, options, { completionSearchEnd: end }) as PhaseCountOptions : options;
  const capClock = repetitionWindow ? repetitionWindow.capClock
    : stageCalendarClock(course, index, start, anchor, timeZone, sourceClock, predecessorClock, previousEnd);
  const administrations: ResolvedAdministrationWindow[] = [];
  let allFinite = stage.administrations.length > 0;
  let completionPending = false;
  let latest: { end: Date; point?: Date; clinicalEndKnown?: boolean } | undefined;
  const successorFloor =
    predecessorPoint && !stage.start ? new Date(predecessorPoint.getTime() + 1) : undefined;
  let dependencies: PhaseDependencies | undefined;
  const replacementEnds = datedMemberReplacementEnds(stage, timeZone, options, retainedDatedAdmissions, captureDated);
  for (let sourceIndex = 0; sourceIndex < stage.administrations.length; sourceIndex++) {
    const administration = stage.administrations[sourceIndex];
    const predecessors = administration.phasePredecessors;
    if (predecessors?.length && !dependencies) {
      dependencies = {
        completed: new Map(), waiting: new Map(), members: new Set(), pending: 0,
        resolve: (member, memberIndex, predecessor) => {
          const resolved = resolveAdministrationWindow(member, stage, index, anchor, start, previousEnd ?? anchor,
            timeZone, sourceClock, capClock, completionOptions, predecessorPoint, successorFloor,
            deferFiniteCompletion, capContext, predecessor, cycleEnd,
            member.sourceMember === undefined ? undefined : replacementEnds?.get(member.sourceMember), detail,
            retainedCompletion && ((origin, countEligibilityStart) => retainedCompletion(memberIndex, origin, countEligibilityStart)), capturePreludeCompletions, true);
          resolved.sourceIndex = memberIndex;
          return resolved;
        },
      };
      // The first edge can follow its parents. Retain their already-resolved
      // endpoints instead of rerunning cadence or finite-count execution.
      for (let prior = 0; prior < administrations.length; prior++) {
        const window = administrations[prior], id = window.administration.sourceMember;
        window.sourceIndex = prior;
        if (id === undefined) continue;
        dependencies.members.add(id);
        const end = window.completionEnd;
        if (!window.completionPending && end)
          dependencies.completed.set(id, memberCompletion(window, end));
      }
    }
    const sourceMember = administration.sourceMember;
    if (dependencies && sourceMember !== undefined) dependencies.members.add(sourceMember);
    let ownPredecessor: AcceptedStageCompletion | undefined;
    if (predecessors?.length) {
      const pending: PendingPhaseAdministration = { administration, sourceIndex, remaining: 0 };
      for (const predecessor of predecessors) {
        const completed = dependencies!.completed.get(predecessor);
        if (completed) {
          if (!ownPredecessor || completed.end > ownPredecessor.end ||
              completed.end.getTime() === ownPredecessor.end.getTime() && !completed.point) ownPredecessor = completed;
        } else {
          pending.remaining++;
          const waiting = dependencies!.waiting.get(predecessor);
          if (waiting) waiting.push(pending);
          else dependencies!.waiting.set(predecessor, [pending]);
        }
      }
      if (pending.remaining) { dependencies!.pending++; continue; }
    }
    const window = resolveAdministrationWindow(administration, stage, index, anchor, start, previousEnd ?? anchor,
      timeZone, sourceClock, capClock, completionOptions, predecessorPoint, successorFloor,
      deferFiniteCompletion, capContext, ownPredecessor, cycleEnd,
      sourceMember === undefined ? undefined : replacementEnds?.get(sourceMember), detail,
      retainedCompletion && ((origin, countEligibilityStart) => retainedCompletion(sourceIndex, origin, countEligibilityStart)), capturePreludeCompletions,
      clinicalOpeningKnown || Boolean(previousEnd && previousEndKnown &&
        isPreviousPhaseAnchor(administration.phaseStart?.anchor) &&
        (index > 0 || (options as PhaseCountOptions | undefined)?.initialStageCompletion)));
    if (dependencies) window.sourceIndex = sourceIndex;
    administrations.push(window);
    if (!clinicalOpening && (administration.phaseStart || administration.phaseOrigin ||
        administration.schedule?.recurrence?.calendarWindow?.start || administration.schedule?.explicitEvents?.length))
      clinicalOpening = window.recurrenceOrigin;
    completionPending ||= Boolean(window.completionPending);
    const completionEnd = window.completionEnd;
    const windowEndKnown = window.clinicalOpeningKnown !== false || !!window.completionPoint || !!window.datedCompletion;
    if (!completionEnd) allFinite = false;
    else if (!latest || completionEnd > latest.end)
      latest = { end: completionEnd, point: window.completionPoint, clinicalEndKnown: windowEndKnown };
    else if (completionEnd.getTime() === latest.end.getTime()) {
      if (!window.completionPoint) latest.point = undefined;
      if (!windowEndKnown) latest.clinicalEndKnown = false;
    }
    if (dependencies && sourceMember !== undefined && !window.completionPending && completionEnd) {
      const ready = completePhaseDependency(dependencies, sourceMember,
        memberCompletion(window, completionEnd));
      for (const resolved of ready ?? []) {
        administrations.push(resolved);
        completionPending ||= Boolean(resolved.completionPending);
        const end = resolved.completionEnd;
        const resolvedEndKnown = resolved.clinicalOpeningKnown !== false || !!resolved.completionPoint || !!resolved.datedCompletion;
        if (!end) allFinite = false;
        else if (!latest || end > latest.end)
          latest = { end, point: resolved.completionPoint, clinicalEndKnown: resolvedEndKnown };
        else if (end.getTime() === latest.end.getTime()) {
          if (!resolved.completionPoint) latest.point = undefined;
          if (!resolvedEndKnown) latest.clinicalEndKnown = false;
        }
      }
    }
  }
  if (dependencies?.pending) {
    allFinite = false;
    for (const predecessor of dependencies.waiting.keys())
      if (!dependencies.members.has(predecessor))
        throw new MedicationQuantityCalculationError("previous-phase-required",
          "The same-track predecessor is missing; retain that phase before executing its dependent dosage.");
  }
  let completionPoint: Date | undefined;
  let emptyAtKnownOrigin = false;
  // Use the counted member's actual completion, including its opening
  // and accepted opportunities. Copying its count to a different daily
  // position would close late when the order starts between positions.
  if (!end && !allFinite && !dependencies?.pending && administrations.some(member =>
      (member.administration as SelectedAdministration)[retainedChoice])) {
    // A longer independent branch can set the end of the whole phase, but
    // only counts on the retained branch can close this member's cadence.
    for (const member of administrations) {
      const path = (member.administration as SelectedAdministration)[retainedChoice];
      if (!path || member.completionEnd) continue;
      let boundary: Date | undefined;
      for (const sibling of administrations) {
        const counted = (sibling.administration as SelectedAdministration)[countedChoice];
        if (path === sharedPosition || counted === sharedPosition
            ? counted !== path : !sameChoicePath(counted, path)) continue;
        if (sibling.completionPending)
          throw new MedicationQuantityCalculationError("previous-phase-required",
            "The retained alternative needs a resolved count boundary before this phase can end.");
        if (!sibling.completionEnd) { boundary = undefined; break; }
        if (!boundary || sibling.completionEnd > boundary) boundary = sibling.completionEnd;
      }
      if (boundary) {
        member.endExclusive = earlierDate(member.endExclusive, boundary);
        member.completionEnd = boundary;
      }
    }
    allFinite = administrations.every(member => member.completionEnd);
  }
  if (!end && allFinite && latest) {
    // Independently bounded members can already be complete when another
    // track opens this global slice. Their retained origins prove an empty
    // intersection, not a backwards authored stage. Explicit ends still
    // pass the ordinary order check below.
    if (latest.end <= start && administrations.every(member => {
      const end = member.endExclusive;
      return end && end <= member.eligibleFrom && member.recurrenceOrigin < member.eligibleFrom;
    }))
      return { start, end: start, capClock, administrations: [],
        ...(!clinicalOpeningKnown ? { clinicalEndKnown: false as const } : {}),
        ...(datedAdmissions ? { datedAdmissions } : {}) };
    end = latest.end;
    completionPoint = latest.point;
    clinicalEndKnown = !!latest.point || latest.clinicalEndKnown !== false;
  }
  const nextStage = course.stages[nextStageIndex];
  let nextUnlocatedVisits: Set<number> | undefined;
  if (!nextStage?.start && nextStage?.administrations.length) {
    let opening = administrations[0]?.eligibleFrom ?? start;
    for (let member = 1; member < administrations.length; member++)
      if (administrations[member].eligibleFrom < opening) opening = administrations[member].eligibleFrom;
    const clipped = !end && !dependencies?.pending && clippedAdmissionEnd({ administrations, dependencies });
    const visitFloor = clipped ? independentVisitFloor({ administrations, dependencies }, nextStage) : undefined;
    let replacement: Date | undefined, independentOpening: Date | undefined, successorIndex = -1;
    let allIndependent = true;
    for (const successor of nextStage.administrations) {
      successorIndex++;
      // Undated concurrent members inherit the phase opening, not an invented
      // calendar start. An authored clock refines its date's opening.
      if (!successor.schedule?.recurrence?.calendarWindow?.start && !successor.schedule?.explicitEvents?.length) {
        allIndependent = false;
        continue;
      }
      // Resolve an appointment beside calendar starts in the same minimum.
      // It may open the whole stage only when every sibling owns an opening;
      // otherwise the existing isolated-visit path retains its local admission.
      if (clipped && !successor.phasePredecessors?.length && successor.schedule?.explicitEvents?.length &&
          !successor.schedule.recurrence?.calendarWindow?.start) {
        const first = independentAppointmentOpening(successor, timeZone, visitFloor, options);
        // A delay can admit a visit after the cutoff, but cannot move its
        // nominal opening or establish completion of an uncertain predecessor.
        if (!first?.clinicalOpeningKnown || first.instant < clipped) allIndependent = false;
        else {
          if (first.unlocatedVisitDate) (nextUnlocatedVisits ??= new Set()).add(successorIndex);
          if (!independentOpening || first.instant < independentOpening) independentOpening = first.instant;
        }
        continue;
      }
      const boundary = datedSuccessorBoundary(successor, opening, timeZone, options, false,
        retainedDatedAdmissions === undefined ? undefined
          : retainedDatedAdmissions?.find(item => item.edge === "next" && item.sourceIndex === successorIndex)?.admission ?? null,
        captureDated && (admission => captureDated("next", successorIndex, admission)));
      if (!boundary) { replacement = undefined; allIndependent = false; break; }
      if (!replacement || boundary < replacement) replacement = boundary;
    }
    // A closed admission is not a completed phase. Only a wholly located
    // successor can own its global opening; otherwise each dated member keeps
    // its local window and an undated sibling remains unresolved.
    if (clipped && !allIndependent) { replacement = undefined; nextUnlocatedVisits = undefined; }
    else if (independentOpening && (!replacement || independentOpening < replacement))
      replacement = independentOpening;
    if (replacement && (!end || replacement < end)) {
      end = replacement;
      clinicalEndKnown = true;
      completionPoint = undefined;
      if (clipped) completionPending = false;
    }
  }
  if (!end) {
    const nextStart = nextStage?.start;
    // A predecessor-dependent start cannot prove its own predecessor's end.
    if (nextStart && !isPreviousPhaseAnchor(nextStart.anchor)) {
      end = treatmentRelativeInstant(nextStart, anchor, timeZone, sourceClock);
      clinicalEndKnown = treatmentOpeningKnown;
      // This authored cutover closes the phase without resolving an infusion
      // duration or spending its finite count to establish the next start.
      if (end) completionPending = false;
    }
    else if (!nextStart && nextStage?.administrations.length === 1) {
      // A dated successor already owns an absolute boundary. It can close
      // this otherwise open execution window without inventing an authored
      // predecessor duration/count or combining disparate parallel origins.
      const successor = nextStage.administrations[0];
      const selectedEvent = successor.schedule?.recurrence?.anchors?.length &&
        administrationHasDatedStart(successor, undefined, true) &&
        !stage.end && stage.count === undefined && !stage.countUnresolved &&
        !repetitionWindow && !completionPending &&
        stage.administrations.every(member => !hasDeclaredAdministrationCompletion(member));
      end = selectedEvent ? datedSuccessorBoundary(successor, start, timeZone, options, true,
        retainedDatedAdmissions === undefined ? undefined
          : retainedDatedAdmissions?.find(item => item.edge === "closing" && item.sourceIndex === 0)?.admission ?? null,
        captureDated && (admission => captureDated("closing", 0, admission)))
        : successor.calendarPredicate ? undefined
        : resolveRepeatBoundsPeriod(successor.schedule?.recurrence, timeZone,
          (getAdministrationOffsetMinutes(successor) ?? 0) * 60000).start ?? undefined;
      if (end) clinicalEndKnown = true;
      // A retained empty predecessor cannot block an independently anchored
      // member. Resolve its typed origin through the same cadence owner.
      if (!end && !stage.administrations.length &&
          !isPreviousPhaseAnchor(successor.phaseStart?.anchor) &&
          (successor.phaseStart || successor.phaseOrigin)) {
        end = parallelComponentCadence(successor, anchor, timeZone, start, sourceClock).origin;
        clinicalEndKnown = treatmentOpeningKnown;
        // This empty placeholder needs no elapsed time before the known origin.
        // Authored boundaries and backwards origins retain their order checks.
        emptyAtKnownOrigin = end.getTime() === start.getTime();
      }
    }
  }
  // A known end can already precede the query fallback without an authored
  // opening. Resolve that empty window before checking clinical stage order.
  if (end && !clinicalOpening && end <= start)
    return { start: end, end, capClock, administrations: [],
      ...(!clinicalEndKnown ? { clinicalEndKnown: false as const } : {}),
      ...(datedAdmissions ? { datedAdmissions } : {}) };
  // Inferred windows include an absolute event's actual lead. Authored stage
  // bounds and the nominal member recurrence origins remain unchanged.
  let actualStart = start;
  if (!stage.start && !stage.end && !repetitionWindow)
    for (const member of administrations) if (member.eligibleFrom < actualStart) actualStart = member.eligibleFrom;
  if (end && end <= actualStart && !emptyAtKnownOrigin)
    throw new MedicationQuantityCalculationError(
      "invalid-stage-order",
      "R6 treatment step end must be after its start"
    );
  return { start: actualStart, end, completionPoint, capClock, administrations,
    ...(!clinicalEndKnown ? { clinicalEndKnown: false as const } : {}),
    ...(!stage.end && !repetitionWindow && completionPending ? { completionPending: true } : {}),
    ...(dependencies ? { dependencies } : {}),
    ...(datedAdmissions ? { datedAdmissions } : {}),
    ...(nextUnlocatedVisits ? { nextUnlocatedVisits } : {}) };
}
/** The window has already resolved both range endpoints to one instant.
 * Retain civil repetition only when they also share a calendar amount;
 * coincident elapsed/calendar offsets do not invent a common civil span. */
function stepRepeatDisplacement(boundary: CanonicalBoundary | undefined): CanonicalMeasure | undefined {
  if (boundary?.displacement) return boundary.displacement;
  const low = boundary?.displacementRange?.low, high = boundary?.displacementRange?.high;
  if (!low || !high) return undefined;
  if (low.value === 0 && high.value === 0) return low;
  const a = normalizedCalendarInterval(low.value, parseBoundsDurationUnit(low));
  const b = normalizedCalendarInterval(high.value, parseBoundsDurationUnit(high));
  return a && b && ((a.days !== undefined && a.days === b.days) ||
    (a.months !== undefined && a.months === b.months)) ? low : undefined;
}
/** A repeated step keeps its authored civil duration when both boundaries
 * use a compatible calendar unit. Other resolved spans remain elapsed; an
 * implicit finite-count step instead restarts after its accepted completion. */
function stepRepeatSpan(stage: CanonicalStage, window: TreatmentStepWindow, implicitTreatmentStart: boolean): CanonicalMeasure | undefined {
  if (!window.end || window.completionPoint) return undefined;
  const start = stepRepeatDisplacement(stage.start);
  const end = stepRepeatDisplacement(stage.end);
  const sameAnchor = stage.end?.anchor === "treatment-start"
    ? !stage.start || stage.start.anchor === "treatment-start"
    : stage.end?.anchor === "treatment-day-start" && stage.start?.anchor === "treatment-day-start";
  if (end && !end.comparator && sameAnchor && (!start || !start.comparator)) {
    const unit = parseBoundsDurationUnit(end), startUnit = parseBoundsDurationUnit(start);
    const z = normalizedCalendarInterval(end.value, unit);
    const a = (start?.value === 0 || (!stage.start && implicitTreatmentStart) ||
      (stage.start?.anchor === "treatment-day-start" && start?.value === undefined && !stage.start.displacementRange)) && z
      ? z.days !== undefined ? { days: 0 } : { months: 0 }
      : start ? normalizedCalendarInterval(start.value, startUnit) : undefined;
    if (a?.days !== undefined && z?.days !== undefined && z.days > a.days)
      return { value: z.days - a.days, unit: DurationUnit.Day };
    if (a?.months !== undefined && z?.months !== undefined && z.months > a.months)
      return { value: z.months - a.months, unit: DurationUnit.Month };
    // A missing start is only a zero offset for the first treatment step;
    // validate the resulting span against the resolved window below.
  }
  // A coincident member end cannot change an explicitly elapsed stage span
  // into civil repetition. Members supply the span only when they own its end.
  if (!stage.end) {
    for (const member of window.administrations) {
      const end = member.endExclusive;
      if (end?.getTime() !== window.end.getTime() ||
          member.recurrenceOrigin.getTime() !== window.start.getTime()) continue;
      const repeat = member.administration.schedule?.recurrence;
      const retained = getAnchoredCourseDuration(member.administration);
      const duration = repeat?.courseLength ?? retained?.quantity ??
        repeat?.courseLengthRange?.high ?? retained?.range?.high;
      if (duration && !duration.comparator) return duration;
    }
  }
  return { value: (window.end.getTime() - window.start.getTime()) / 1000, unit: DurationUnit.Second };
}

interface TreatmentStepRepetition {
  readonly course: CanonicalCourse;
  readonly anchor: Date;
  readonly clock?: TreatmentWallClock;
  readonly advance?: ((at: Date) => Date | null) | null;
  readonly civil: boolean;
  readonly window?: { start: Date; end: Date; capClock?: TreatmentWallClock; clinicalOpeningKnown: boolean };
}
interface PlannedTreatmentStep {
  index: number;
  stage: CanonicalStage;
  window: TreatmentStepWindow;
  repetition: number;
  nextStageIndex: number;
}
interface AcceptedStageCompletion {
  end: Date;
  point?: Date;
  /** Retained only for structural ends whose origin is the query fallback. */
  clinicalEndKnown?: false;
  /** Existing persistent interval ownership, first created by this track. */
  readonly intervalSteps?: {
    readonly end: (value: Date) => Date | null;
    readonly point?: (value: Date) => Date | null;
  };
  /** Current admitted members and predecessor ownership, not a query cache. */
  prelude?: {
    readonly previous?: AcceptedStageCompletion;
    readonly members?: ReadonlyArray<AcceptedStageCompletion | undefined>;
    readonly dated?: ReadonlyArray<DatedPhaseAdmission>;
    readonly repetition?: TreatmentStepRepetition;
    readonly repetitionClosed?: boolean;
    readonly clock?: TreatmentWallClock;
  };
}
/** The same local-repeat transition is used by execution and by a moved
 * independent prelude. Neither the input course nor its windows are changed. */
function nextTreatmentStepRepetition(
  course: CanonicalCourse, index: number, stage: CanonicalStage,
  window: TreatmentStepWindow & { end: Date }, timeZone: string,
  current: TreatmentStepRepetition
): TreatmentStepRepetition {
  let localCourse = current.course, localAnchor = current.anchor, localClock = current.clock;
  let advance = current.advance, civilRepetition = current.civil, repetitionWindow = current.window;
  if (window.completionPoint) {
    repetitionWindow = undefined;
    // A finite administration sequence owns a completion point, not an
    // elapsed duration. Its next occurrence starts strictly after that
    // point using the same successor cadence rule as any other stage.
    if (localCourse === course) {
      const stages = course.stages.slice();
      stages[index] = { ...stage, start: undefined, end: undefined };
      localCourse = { ...course, stages };
    }
    localAnchor = window.completionPoint;
    localClock = getTimeParts(window.completionPoint, timeZone);
  } else {
    if (advance === undefined) {
      const span = stepRepeatSpan(stage, window, index === 0 && window.start.getTime() === localAnchor.getTime());
      civilRepetition = !!normalizedCalendarInterval(span?.value, parseBoundsDurationUnit(span));
      advance = durationStepper(span, timeZone, window.end, "recurrence", window.capClock);
    }
    const nextEnd = advance?.(window.end);
    if (!nextEnd || nextEnd <= window.end)
      throw new MedicationQuantityCalculationError("step-repeat-unresolved",
        "The repeated treatment step does not define a usable duration.");
    // Repetition continues from the resolved exclusive end. Reapplying
    // the original offsets to a shifted treatment anchor can overlap
    // clamped months; member treatment anchors remain owned by the course.
    // Stepping an elapsed or civil window cannot turn a search origin into
    // a clinical order. Absolute member origins retain their own proof.
    repetitionWindow = { start: window.end, end: nextEnd,
      clinicalOpeningKnown: window.clinicalEndKnown !== false,
      capClock: civilRepetition ? window.capClock : getTimeParts(window.end, timeZone) };
  }
  return { course: localCourse, anchor: localAnchor, clock: localClock,
    advance, civil: civilRepetition, window: repetitionWindow };
}

// A standalone visit can supply its own opening only once every prior
// admission window has closed. The duration probe uses the same floor.
function independentVisitFloor(
  window: Pick<TreatmentStepWindow, "administrations" | "dependencies">, next: CanonicalStage
): Date | undefined {
  if (next.start || next.end && isPreviousPhaseAnchor(next.end.anchor) || next.countUnresolved || (next.count ?? 1) !== 1) return;
  return clippedAdmissionEnd(window);
}

/** Reaching a later treatment-relative stage requires a closed admission
 * window, not permission to open the intervening stage or any of its visits. */
function clippedAdmissionEnd(
  window: Pick<TreatmentStepWindow, "administrations" | "dependencies">
): Date | undefined {
  // A member waiting on one of these admissions has no open window of
  // its own. Only completion can wake it, never this independent visit floor.
  let closed: Date | undefined, clipped = false;
  for (const prior of window.administrations) {
    if (!prior.endExclusive) return;
    if (!prior.completionEnd) clipped = true;
    if (!closed || prior.endExclusive > closed) closed = prior.endExclusive;
  }
  return clipped ? closed : undefined;
}

/** A clipped phase cannot open an undated successor. A dated member
 * can own its opening independently. Its source index and resolved
 * window follow it through the same execution and supply traversal. */
function* independentAppointments(
  course: CanonicalCourse, step: PlannedTreatmentStep, nextStageIndex: number, anchor: Date, timeZone: string,
  sourceClock: TreatmentWallClock | undefined, options: NextDueDoseOptions | undefined,
  deferFiniteCompletion: boolean, capContext?: MedicationContext, cycleEnd?: Date, detail?: DetailedExecution,
  replacementEnd?: Date
): Generator<PlannedTreatmentStep> {
  const { window } = step;
  const next = course.stages[nextStageIndex];
  if (!next) return;
  const closed = independentVisitFloor(window, next);
  if (!closed) return;
  const stageEnd = next.end ? treatmentRelativeInstant(next.end, anchor, timeZone, sourceClock) : undefined;
  if (next.end && !stageEnd) return;
  const visitEnd = stageEnd && replacementEnd ? minDate(stageEnd, replacementEnd) : stageEnd ?? replacementEnd;
  for (let sourceIndex = 0; sourceIndex < next.administrations.length; sourceIndex++) {
    const member = next.administrations[sourceIndex];
    const eligible = independentAppointmentOpening(member, timeZone, closed, options, anchor, sourceClock);
    if (!eligible) continue;
    // An eligibility floor can admit an isolated visit. Neither a visit nor
    // its floor proves when the previous phase completed.
    const { instant: opening, clinicalOpeningKnown } = eligible;
    // An authored non-relative end fences which visits can be admitted without
    // opening or proving completion of the stage.
    if (visitEnd && opening >= visitEnd) continue;
    // The completion probe and the final reader must agree on date precision.
    const visitOptions: PhaseCountOptions | undefined = eligible.unlocatedVisitDate
      ? { ...options, from: options?.from ?? opening, unlocatedVisitDate: true } : options;
    const dated = resolveAdministrationWindow(member, next, nextStageIndex, anchor, opening, undefined,
      timeZone, sourceClock, window.capClock, visitOptions, undefined, closed, deferFiniteCompletion,
      capContext, undefined, cycleEnd, visitEnd, detail, undefined, false, clinicalOpeningKnown);
    dated.sourceIndex = sourceIndex;
    dated.unlocatedVisitDate = eligible.unlocatedVisitDate;
    yield { index: nextStageIndex, stage: next, repetition: 0, nextStageIndex: nextStageIndex + 1,
      window: { start: opening, ...(visitEnd ? { end: visitEnd } : {}), administrations: [dated], independentVisit: true } };
  }
}

/** One phase traversal for horizon, scheduling and supply. step.count repeats
 * this step locally in EACH course cycle; it never limits the number of
 * whole-course cycles. A chronological acceptor can resume a suspended phase
 * with its actual accepted completion, so a rejected candidate cannot open
 * the next step or the next repetition. */
function* treatmentStepWindows(
  course: CanonicalCourse,
  anchor: Date,
  timeZone: string,
  sourceClock?: TreatmentWallClock,
  options?: NextDueDoseOptions,
  deferFiniteCompletion = false,
  capContext?: MedicationContext,
  cycleEnd?: Date,
  stopBeforeStage = course.stages.length,
  resume?: { index: number; previousEnd: Date },
  detail?: DetailedExecution,
  capturePreludeCompletions = false
): Generator<PlannedTreatmentStep, void, AcceptedStageCompletion | undefined> {
  const initial: AcceptedStageCompletion | undefined = resume ? { end: resume.previousEnd }
    : (options as PhaseCountOptions | undefined)?.initialStageCompletion;
  let previousEnd: Date | undefined = initial?.end ?? (options?.orderedAt !== undefined ? anchor : undefined);
  let previousEndKnown = initial ? initial.clinicalEndKnown !== false
    : options?.orderedAt !== undefined && (options as PhaseCountOptions).clinicalOpeningKnown !== false;
  let predecessorPoint = initial?.point, predecessorClock = predecessorPoint
    ? getTimeParts(predecessorPoint, timeZone) : (options as PhaseCountOptions | undefined)?.initialStageClock ?? sourceClock;
  let forwardCompletionDependencies: boolean | undefined;
  let pendingUnlocatedVisits: ReadonlySet<number> | undefined;
  for (let index = resume?.index ?? 0; index < stopBeforeStage; index++) {
    const stage = course.stages[index];
    let nextStageIndex = index + 1;
    if (!stage.administrations.length && !stage.start && !stage.end && stage.count === undefined) {
      // Removed rows can retain consecutive empty placeholders. Find their
      // next boundary once; the window resolver still owns its actual onset.
      while (nextStageIndex < course.stages.length) {
        const next = course.stages[nextStageIndex];
        if (next.administrations.length || next.start || next.end || next.count !== undefined) break;
        nextStageIndex++;
      }
    }
    const repetitions = positiveInteger(stage.count) ?? 1;
    let repetitionContext: TreatmentStepRepetition = { course, anchor, clock: sourceClock, civil: false };
    for (let repetition = 0; repetition < repetitions; repetition++) {
      const boundFiniteCompletion = Boolean((stage.end || repetitionContext.window) &&
        (forwardCompletionDependencies ??= hasForwardCompletionDependencies(course)));
      const window = treatmentStepWindow(repetitionContext.course, index, repetitionContext.anchor, previousEnd,
        timeZone, repetitionContext.clock, predecessorClock, options, predecessorPoint,
        deferFiniteCompletion, capContext, repetitionContext.window, cycleEnd, nextStageIndex, boundFiniteCompletion, detail,
        undefined, undefined, capturePreludeCompletions, previousEndKnown);
      if (repetition === 0 && pendingUnlocatedVisits?.size) {
        for (let m = 0; m < window.administrations.length; m++) {
          const member = window.administrations[m];
          if (pendingUnlocatedVisits.has(member.sourceIndex ?? m)) member.unlocatedVisitDate = true;
        }
      }
      // Resolve the independently authored restart once, before either supply
      // consumer examines the unresolved tail. It does not complete this phase.
      const clipped = !window.end && clippedAdmissionEnd(window);
      const firstVisit = nextStageIndex;
      let restartIndex = nextStageIndex, replacementEnd: Date | undefined, canRestart = false;
      if (clipped) {
        for (; restartIndex < stopBeforeStage; restartIndex++) {
          const next = course.stages[restartIndex];
          if (next.start && !isPreviousPhaseAnchor(next.start.anchor)) break;
        }
        const restart = restartIndex < stopBeforeStage ? course.stages[restartIndex] : undefined;
        const origin = restart?.start;
        const fixed = origin && options?.orderedAt !== undefined &&
          (options as PhaseCountOptions).clinicalOpeningKnown !== false &&
          (origin.anchor === "treatment-start" || origin.anchor === "treatment-day-start");
        replacementEnd = fixed ? treatmentRelativeInstant(origin, anchor, timeZone, sourceClock) : undefined;
        canRestart = !!fixed && !isPreviousPhaseAnchor(restart!.end?.anchor) &&
          !restart!.administrations.some(member => isPreviousPhaseAnchor(member.phaseStart?.anchor) ||
            isPreviousPhaseAnchor(member.phaseEnd?.anchor));
        if (canRestart) window.unresolvedTailEnd = replacementEnd;
      }
      const step: PlannedTreatmentStep = { index, stage, window, repetition, nextStageIndex };
      const accepted = yield step;
      if (accepted) {
        window.end = accepted.end;
        window.completionPoint = accepted.point;
        window.clinicalEndKnown = accepted.clinicalEndKnown;
      }
      if (!window.end) {
        if (repetition + 1 < repetitions)
          throw new MedicationQuantityCalculationError("step-repeat-unresolved",
            "The repeated treatment step has no resolved completion or duration. Retain the step and supply its boundary before execution.");
        // A closed admission can expose later dated visits without opening
        // any intervening NEXT. Let the first fixed stage own its whole tail.
        if (!clipped) return;
        nextStageIndex = restartIndex;
        let resumedFromVisit: AcceptedStageCompletion | undefined;
        for (let visit = firstVisit; visit < nextStageIndex; visit++) {
          let visitCompletion: AcceptedStageCompletion | undefined;
          for (const yielded of independentAppointments(course, step, visit, anchor, timeZone, sourceClock, options,
              deferFiniteCompletion, capContext, cycleEnd, detail, replacementEnd)) {
            const visitAccepted = yield yielded;
            const member = yielded.window.administrations[0];
            const visitEnd = visitAccepted?.end ?? (course.stages[visit].end ? yielded.window.end : undefined) ?? member?.completionEnd;
            const visitPoint = visitAccepted?.point ?? member?.completionPoint;
            if (visitEnd && course.stages[visit].administrations.length === 1 &&
                yielded.window.administrations.length === 1 &&
                member?.administration.schedule?.explicitEvents?.length &&
                !member.unlocatedVisitDate &&
                member.clinicalOpeningKnown !== false) {
              visitCompletion = {
                end: visitEnd,
                point: visitPoint,
                ...(visitAccepted?.clinicalEndKnown === false ? { clinicalEndKnown: false as const } : {})
              };
            }
          }
          if (visitCompletion && visit + 1 < stopBeforeStage &&
              isPreviousPhaseAnchor(course.stages[visit + 1].start?.anchor)) {
            resumedFromVisit = visitCompletion;
            index = visit;
            nextStageIndex = visit + 1;
            break;
          }
        }
        if (resumedFromVisit) {
          previousEnd = resumedFromVisit.end;
          predecessorPoint = resumedFromVisit.point;
          previousEndKnown = resumedFromVisit.clinicalEndKnown !== false;
          predecessorClock = predecessorPoint ? getTimeParts(predecessorPoint, timeZone) : sourceClock;
          pendingUnlocatedVisits = undefined;
          break;
        }
        if (!canRestart) return;
        previousEnd = predecessorPoint = undefined;
        previousEndKnown = false;
        predecessorClock = undefined;
        pendingUnlocatedVisits = undefined;
        break;
      }
      pendingUnlocatedVisits = window.nextUnlocatedVisits;
      previousEnd = window.end;
      previousEndKnown = window.clinicalEndKnown !== false;
      predecessorPoint = window.completionPoint;
      predecessorClock = window.completionPoint
        ? getTimeParts(window.completionPoint, timeZone) : window.capClock;
      // An already-replaced phase has no remaining repetition to expand.
      if (!window.administrations.length && window.end.getTime() === window.start.getTime()) break;
      if (repetition + 1 < repetitions)
        repetitionContext = nextTreatmentStepRepetition(course, index, stage,
          window as TreatmentStepWindow & { end: Date }, timeZone, repetitionContext);
    }
    // Advance only after that empty execution window has resolved; retained
    // model stages and their provenance remain untouched.
    index = nextStageIndex - 1;
  }
}

/** The last finite cycle retains its remaining authored tail: no later cycle
 * exists to own an absolute event after that cycle's nominal interval. */
function nextAbsoluteEventCycleBoundary(
  course: CanonicalCourse, nextCycle?: Date, cycleIndex?: number
): Date | undefined {
  return nextCycle && (cycleIndex === undefined || cycleIndex + 1 < (positiveInteger(course.cycleCount) ?? Infinity))
    ? nextCycle : undefined;
}

/** Latest finite source bound in one cycle, retaining a prior cycle's tail.
 * Unbounded components still restart at the next cycle, as before. */
function repeatedCourseHorizon(
  course: CanonicalCourse,
  anchor: Date,
  nextCycle: Date,
  timeZone: string,
  sourceClock?: TreatmentWallClock,
  options?: NextDueDoseOptions,
  cycleIndex?: number
): Date {
  let horizon = nextCycle;
  const eventCycleEnd = nextAbsoluteEventCycleBoundary(course, nextCycle, cycleIndex);
  // The cycle traversal already owns this origin, even if the public query
  // omitted orderedAt. Its horizon must use the same anchor as execution.
  const cycleOptions: PhaseCountOptions | undefined = options?.orderedAt === undefined
    ? { ...options, from: options?.from ?? anchor, orderedAt: anchor, clinicalOpeningKnown: false } : options;
  for (const { window } of treatmentStepWindows(course, anchor, timeZone, sourceClock, cycleOptions, false, undefined, eventCycleEnd)) {
    if (window.end && window.end > horizon) horizon = window.end;
    for (const member of window.administrations)
      if (member.endExclusive && member.endExclusive > horizon) horizon = member.endExclusive;
  }
  return horizon;
}
function hasRepeatedStep(course: CanonicalCourse): boolean {
  for (const stage of course.stages) if (stage.count !== undefined && stage.count > 1) return true;
  return false;
}
/** Member-local accepted administrations across cycle or continuing-stage boundaries.
 * Allocate only for a course that actually declares a rolling cap. */
type RollingCycleUsage = Map<string, string[]>;
/** Lifetime supply is a quantity ceiling, not a ban on concrete scheduling.
 * Retain already calculated quantity (including a partial last allowance),
 * independently of the rolling ledger's finite timestamp window. */
type LifetimeCycleUsage = Map<string, number>;
type RangeCycleUsage = Map<string, SupplyAllocation[]>;
function hasLifetimeLimit(member: CanonicalAdministration): boolean {
  for (const limit of member.limits ?? []) if (limit.scope === "lifetime") return true;
  return false;
}
function lifetimeCycleUsage(course: CanonicalCourse): LifetimeCycleUsage | undefined {
  for (const stage of course.stages)
    for (const member of stage.administrations)
      if (hasLifetimeLimit(member)) return new Map();
  return undefined;
}
/** A cycle's exact administration count is independent of other cycles.
 * Shared rolling limits, however, are evaluated globally in timestamp order.
 * Quota is retained by the pending events of this one member/cycle; no map
 * of every historical cycle is required. */
interface UncommittedCycleEvent extends ChronologicalEvent {
  occurrence?: OccurrenceWithOrigin;
  key: string;
  member: CanonicalAdministration;
  quota: CycleEventQuota;
  /** Index in this member's own batch before interleaving other medications. */
  visitIndex?: number;
  /** Source-calendar frequency allowance, shared by this period's clock opportunities. */
  calendarAllowance?: CycleCountAllowance;
  /** Actual administration history, already charged to the quantity ledger. */
  recorded?: true;
  /** Accepted total amount, including target multiplication, for ranged supply. */
  quantity?: number;
}
interface CycleCountAllowance {
  remaining: number | undefined;
}
/** A source-calendar period owns actual use independently of nominal clocks. */
interface CalendarPeriodAllowance extends CycleCountAllowance {
  actualTimes?: ReadonlySet<number>;
}
interface CalendarFrequencyAllowances {
  events: Map<number, CalendarPeriodAllowance>;
  periods: Map<number, CalendarPeriodAllowance>;
  actualPeriods?: Map<number, Set<number>>;
}
interface SharedCycleCountAllowance extends CycleCountAllowance {
  key: string;
  members: CycleEventQuota[];
  hasActualHistory?: true;
  lastRecordedAt?: number;
  /** Initial remaining count for the query, independent of later plan selection. */
  rangeCapacity?: number;
  /** A sufficient uniform maximum, proved by separated eligible opportunities. */
  rangeWitness?: { remaining: number; quantity: number; maximum: number; historyAfter: number; after?: number; daily?: Map<CycleCountAllowance, number> } | null;
}
interface CycleEventQuota extends CycleCountAllowance {
  /** A selective hold belongs to this member, even when its count is shared. */
  hold?: SelectiveHold;
  /** A deliberately overlapping course retains its own daily PRN allowance. */
  daily?: { day: number; remaining: number };
  /** Continuing slices and timing daughters refer to one daily owner in this cycle. */
  dailyOwner?: CycleEventQuota;
  shared?: SharedCycleCountAllowance;
  /** Explicit-event uncertainty is checked after this phase's accepted plan. */
  explicitEventStatus?: ExplicitEventStatus;
  /** Only the rolling ledger can advance past blocked dated starts.
   * A truncated search is not proof of the last source occurrence. */
  dated?: { starts: readonly Occurrence[]; next: number; through: number; exhausted?: true };
  /** Eligible recorded use consumes this phase's finite allowance once. */
  historyStart?: number;
  historyEnd?: number;
  recordedTimes?: number[];
  recordedIndex?: number;
  /** Reservation precedes replay; excess daily uses remain for another eligible cycle. */
  recordedDays?: Map<number, number>;
  /** Source calendar allowances travel with opportunities to the shared acceptor. */
  calendarAllowances?: CalendarFrequencyAllowances;
  /** Actual history replaces inferred past opportunities for this resolved phase. */
  hasActualHistory?: true;
  /** Chronological replay must not spend a recorded instant again as a planned clock. */
  lastRecordedAt?: number;
  /** Lazily advance a finite capped phase after its candidate is decided. */
  advance?: (at: number, accepted: boolean, conditionEligible: boolean) => void;
}
function cycleCountAllowance(quota: CycleEventQuota): CycleCountAllowance {
  return quota.shared ?? quota;
}
function cycleDailyAllowance(quota: CycleEventQuota): CycleEventQuota {
  return quota.dailyOwner ?? quota;
}
function hasSharedAdministrationCount(course: CanonicalCourse): boolean {
  for (const stage of course.stages)
    for (const member of stage.administrations)
      if (member.schedule?.recurrence?.sharedCount) return true;
  return false;
}
function hasContinuingUntimedAllowance(course: CanonicalCourse): boolean {
  if (course.stages.length < 2) return false;
  let sourceMembers: Set<number> | undefined;
  for (const stage of course.stages) for (const member of stage.administrations) {
    const repeat = member.schedule?.recurrence;
    if (member.sourceMember === undefined || !repeat || repeatOccurrenceCap(repeat) === undefined ||
        !hasUntimedSupplyCapacity(member)) continue;
    if (sourceMembers?.has(member.sourceMember)) return true;
    (sourceMembers ??= new Set()).add(member.sourceMember);
  }
  return false;
}
/** An unrelated stage cut cannot reopen one authored member's cap. */
function hasContinuingCap(course: CanonicalCourse, kind: "rolling" | "lifetime"): boolean {
  if (course.stages.length < 2) return false;
  let stagesBySource: Map<number, number> | undefined;
  for (let index = 0; index < course.stages.length; index++) {
    for (const member of course.stages[index].administrations) {
      if (member.sourceMember === undefined || !(kind === "lifetime" ? hasLifetimeLimit(member)
        : hasPeriodLimits(member) || getTimingOccurrenceCap(member.schedule?.recurrence))) continue;
      const priorStage = stagesBySource?.get(member.sourceMember);
      if (priorStage !== undefined && priorStage !== index) return true;
      (stagesBySource ??= new Map()).set(member.sourceMember, index);
    }
  }
  return false;
}
type EmitCycleOpportunity = (
  iso: string | undefined, key: string, member: CanonicalAdministration,
  quota: CycleEventQuota, occurrence?: OccurrenceWithOrigin, visitIndex?: number
) => boolean;
function hasRollingCycleLimit(course: CanonicalCourse): boolean {
  for (const stage of course.stages)
    for (const component of stage.administrations)
      if (hasPeriodLimits(component) || getTimingOccurrenceCap(component.schedule?.recurrence) ||
          (component as PrnCycleMember)[cycleDailyMaximum])
        return true;
  return false;
}
/** Compare relative spans only when their calendar/elapsed meanings agree.
 * A 24-hour phase is not bounded by every one-day cycle at a clock change. */
function durationFitsEveryCycle(bound: CanonicalMeasure, cycle: CanonicalMeasure | undefined): boolean {
  if (!cycle || bound.value === undefined || cycle.value === undefined ||
      bound.value <= 0 || cycle.value <= 0 ||
      (bound.comparator && bound.comparator !== "~" && bound.comparator !== "<" && bound.comparator !== "<="))
    return false;
  const boundUnit = parseBoundsDurationUnit(bound), cycleUnit = parseBoundsDurationUnit(cycle);
  if (!boundUnit || !cycleUnit) return false;
  const left = normalizedCalendarInterval(bound.value, boundUnit);
  const right = normalizedCalendarInterval(cycle.value, cycleUnit);
  if (left || right) return !!left && !!right && (
    left.days !== undefined && right.days !== undefined && left.days <= right.days ||
    left.months !== undefined && right.months !== undefined && left.months <= right.months);
  const seconds = (value: number, unit: DurationUnit) => unit === DurationUnit.Second ? value :
    unit === DurationUnit.Minute ? value * 60 : unit === DurationUnit.Hour ? value * 3600 :
    unit === DurationUnit.Day ? value * 86400 : unit === DurationUnit.Week ? value * 604800 : NaN;
  return seconds(bound.value, boundUnit) <= seconds(cycle.value, cycleUnit);
}
/** Unbounded scalar members are clipped at the next cycle. Explicit civil
 * or elapsed lengths also prove nonoverlap when both spans share a scale.
 * Exact counted schedules and absolute event lists may extend farther. */
function definitelyNonOverlappingCycle(course: CanonicalCourse, cycle?: CanonicalMeasure): boolean {
  if (course.stages.length !== 1) return false;
  const stage = course.stages[0];
  if (stage.start || stage.end || (stage.count !== undefined && stage.count !== 1)) return false;
  for (const member of stage.administrations) {
    const repeat = member.schedule?.recurrence;
    if (member.phaseOrigin || member.phaseStart || member.phaseEnd || member.phaseOriginIssue ||
        member.anchoredLength || member.delayMinutes ||
        repeat?.calendarWindow?.end || repeat?.calendarWindow?.start ||
        (repeat?.count !== undefined && !hasUntimedSupplyCapacity(member)) ||
        repeat?.occurrenceDuration !== undefined || repeat?.occurrenceDurationRange !== undefined ||
        repeat?.startOffset || repeat?.endOffset ||
        member.schedule?.explicitEvents?.length) return false;
    if (repeat?.courseLength && !durationFitsEveryCycle(repeat.courseLength, cycle)) return false;
    if (repeat?.courseLengthRange && (!repeat.courseLengthRange.high ||
        !durationFitsEveryCycle(repeat.courseLengthRange.high, cycle))) return false;
  }
  return true;
}

function rollingCycleKey(stage: number, component: number, sourceMember?: number): string {
  return sourceMember === undefined ? stage + ":" + component : "source:" + sourceMember;
}
function rollingPriorTimes(
  usage: RollingCycleUsage | undefined,
  key: string,
  original: Array<Date | string> | undefined
): Array<Date | string> | undefined {
  const carried = usage?.get(key);
  if (!carried?.length) return original;
  return original?.length ? [...original, ...carried] : carried;
}
/** Keep only history that could still influence the NEXT cycle's
 * eligibility. Both rolling quantity and occurrence caps use their authored
 * periods; no query-global unbounded array and no per-candidate history scan
 * across every past cycle. This runs ONLY for capped repeated courses. */
function trimRollingCycleHistory<T extends string | SupplyAllocation>(
  course: CanonicalCourse, usage: Map<string, T[]>, upcoming: Date, zone: string
): void {
  for(let index=0;index<course.stages.length;index++) {
    const members=course.stages[index].administrations;
    for(let memberIndex=0;memberIndex<members.length;memberIndex++) {
      const member=members[memberIndex];
      const key=rollingCycleKey(index,memberIndex,member.sourceMember),times=usage.get(key);
      if(!times?.length)continue;
      let oldest=upcoming.getTime(),found=false;
      for(const limit of member.limits??[]) {
        if(limit.scope!=="period")continue;
        const period=limit.period?.value,unit=getQuantityDurationUnit(limit.period);
        if(period===undefined||!isQuantityCapPeriod(period,unit))continue;
        const since=quantityCapHistoryFloor(upcoming,
          {max:1,period,periodUnit:unit as DurationUnit},zone);
        if(since<oldest)oldest=since;
        found=true;
      }
      const occurrence: AdmissionCap | undefined = getTimingOccurrenceCap(member.schedule?.recurrence);
      // The local-day ceiling can outlive the separate rolling period.
      const dailyBucket = occurrence?.[prnDailyMaximum] !== undefined ? getLocalDayNumber(upcoming, zone) : undefined;
      const rollingOccurrence = elapsedOccurrencePeriod(occurrence);
      const occurrenceBucket = occurrence && !rollingOccurrence
        ? occurrenceCapBucketIndex(upcoming, occurrence, zone) : undefined;
      if (rollingOccurrence) oldest = Math.min(oldest, quantityCapHistoryFloor(upcoming, occurrence!, zone));
      if(occurrence)found=true;
      if(!found){usage.delete(key);continue;}
      // A source's events can overlap adjacent cycles. Keep stable event
      // order without assuming they were sorted or copying the whole list.
      let write=0;
      for(const item of times) {
        const at = typeof item === "string" ? Date.parse(item) : item.at;
        // Calendar occurrence ceilings include their civil bucket's first
        // instant. Elapsed count and quantity ceilings share the rolling cutoff.
        if (at > oldest || dailyBucket !== undefined && getLocalDayNumber(new Date(at), zone) >= dailyBucket ||
            occurrenceBucket !== undefined && occurrenceCapBucketIndex(new Date(at), occurrence!, zone) >= occurrenceBucket)
          times[write++]=item;
      }
      times.length=write;
      if(!write)usage.delete(key);
    }
  }
}

function absoluteEventCycleBoundary(
  administration: CanonicalAdministration, boundary?: Date
): Date | undefined {
  const displacement = absoluteEventCycleDisplacement(administration);
  return boundary && displacement !== undefined
    ? displacement ? new Date(boundary.getTime() + displacement) : boundary : undefined;
}
/** A later nominal cycle may already own an actual event before its start. */
function absoluteEventCycleLead(course: CanonicalCourse): number {
  let lead = 0;
  for (const stage of course.stages) for (const administration of stage.administrations) {
    const displacement = absoluteEventCycleDisplacement(administration);
    if (displacement !== undefined && displacement < lead) lead = displacement;
  }
  return lead;
}
function cycleOwnedAdministrationStart(member: ResolvedAdministrationWindow, cycleStart: Date): Date {
  const ownedStart = absoluteEventCycleBoundary(member.administration, cycleStart) ?? cycleStart;
  return member.eligibleFrom > ownedStart ? member.eligibleFrom : ownedStart;
}

/** Absolute events use one cycle interval even when a separate authored
 * relative duration extends the phase. Relative recurrence keeps its overlap. */
function cycleOwnedAdministrationEnd(
  window: TreatmentStepWindow, member: ResolvedAdministrationWindow, cycleEnd?: Date
): Date | null {
  return earlierDate(earlierDate(window.end ?? null, member.endExclusive),
    absoluteEventCycleBoundary(member.administration, cycleEnd) ?? null);
}

/** A resolved phase keeps its nominal grid after calendar eligibility has
 * moved into the caller's from/count gate. Source recurrence stays immutable. */
function recurrenceAtResolvedOrigin(
  repeat: CanonicalRecurrence | undefined, origin: Date
): CanonicalRecurrence | undefined {
  return repeat?.calendarWindow?.start ? {
    ...repeat, calendarWindow: { ...repeat.calendarWindow, start: origin.toISOString() },
  } : repeat;
}

/** Reuse a resolved phase origin without reopening its source dependencies. */
function administrationAtResolvedOrigin(
  dosage: CanonicalAdministration, origin: Date
): CanonicalAdministration {
  const repeat = dosage.schedule?.recurrence;
  const resolved = recurrenceAtResolvedOrigin(repeat, origin);
  return dosage.phaseOrigin || dosage.phaseStart || dosage.phaseEnd || dosage.phaseOriginIssue ||
      dosage.phasePredecessors?.length || resolved !== repeat
    ? { ...dosage, phaseOrigin: undefined, phaseStart: undefined, phaseEnd: undefined,
      phaseOriginIssue: undefined, phasePredecessors: undefined,
      ...(resolved !== repeat ? { schedule: { ...dosage.schedule, recurrence: resolved } } : {}) }
    : dosage;
}

interface ClippedSupplyTransition {
  unresolved: number;
  pendingMembers: number;
  independentVisits?: boolean;
}

function clippedSupplyTracker(course: CanonicalCourse): ClippedSupplyTransition | undefined {
  return course.stages.length > 1 || (course.stages[0]?.administrations.length ?? 0) > 1
    ? { unresolved: 0, pendingMembers: 0 } : undefined;
}

function canStartBeforeClip(member: ResolvedAdministrationWindow, zone: string): boolean {
  const events = member.administration.schedule?.explicitEvents;
  if (!events?.length || !member.endExclusive) return true;
  const shift = (getAdministrationOffsetMinutes(member.administration) ?? 0) * 60000;
  const first = firstExplicitOpening(events, zone, shift, false)?.instant;
  return !first || first < member.endExclusive;
}

function waitingBeyondClip(member: ResolvedAdministrationWindow, queryEnd: Date, zone: string): boolean {
  return !member.completionEnd && !!member.endExclusive && member.endExclusive < queryEnd &&
    canStartBeforeClip(member, zone);
}

/** A complete set of civil clocks can rule out a gap without choosing
 * an unproved phase start. Both clipping and duration ranges use the
 * same half-open interval in the member's nominal time domain. */
function outsideExplicitClocks(
  member: CanonicalAdministration, from: Date, end: Date, zone: string
): boolean {
  const repeat = member.schedule?.recurrence;
  if (!repeat?.clocks?.length || repeat.anchors?.length || member.schedule?.explicitEvents?.length ||
      repeat.clockWindow || repeat.activityTiming?.length || elapsedGridClock(repeat) !== undefined) return false;
  const delay = (getAdministrationOffsetMinutes(member) ?? 0) * 60000;
  const nominalFrom = new Date(from.getTime() - delay);
  const nominalEnd = new Date(end.getTime() - delay);
  const day = startOfLocalDay(nominalFrom, zone);
  if (nominalEnd > addLocalDays(day, 1, zone)) return false;
  for (const clock of repeat.clocks) {
    const possible = resolveExpandedTime(day, { time: normalizeClock(clock), dayShift: 0 }, zone);
    if (possible && possible >= nominalFrom && possible < nominalEnd) return false;
  }
  return true;
}

/** Independent visits can contribute a subtotal without closing their
 * stage. Follow the same unresolved tail as treatmentStepWindows, up to
 * the next independently anchored restart. Never invent a visit date. */
function needsClippedCompletion(
  window: TreatmentStepWindow, course: CanonicalCourse, index: number,
  queryStart: Date, queryEnd: Date, zone: string
): boolean {
  if (window.unresolvedTailEnd && window.unresolvedTailEnd < queryEnd) queryEnd = window.unresolvedTailEnd;
  if (queryStart >= queryEnd ||
      !window.administrations.every(member => member.endExclusive && member.endExclusive < queryEnd) ||
      !window.administrations.some(member => canStartBeforeClip(member, zone))) return false;
  for (let nextIndex = index + 1; nextIndex < course.stages.length; nextIndex++) {
    const next = course.stages[nextIndex];
    if (next.start && !isPreviousPhaseAnchor(next.start.anchor)) break;
    // Even the earliest possible completion of the admitting stage
    // cannot put its next-day successor on that opening day. Do not
    // synthesize a completion timestamp or assume a 24-hour civil day.
    if (next.start?.anchor === "previous-phase-next-day" && !next.start.displacement &&
        !next.start.displacementRange && queryEnd <= addLocalDays(startOfLocalDay(window.start, zone), 1, zone) &&
        next.administrations.every(member => (getAdministrationOffsetMinutes(member) ?? 0) >= 0)) break;
    for (const member of next.administrations) {
      const dependent = next.start || isPreviousPhaseAnchor(member.phaseEnd?.anchor) ||
        (member.phaseStart ? isPreviousPhaseAnchor(member.phaseStart.anchor) :
          !member.phaseOrigin && !member.schedule?.recurrence?.calendarWindow?.start &&
            !member.schedule?.explicitEvents?.length);
      if (dependent && (nextIndex === index + 1 || !outsideExplicitClocks(member, queryStart, queryEnd, zone)))
        return true;
    }
  }
  return false;
}
function requireKnownClippedSupply(entries: readonly SupplyEntry[]): void {
  if (entries.some(entry => entry.total.totalUnits > 0)) return;
  throw new MedicationQuantityCalculationError("course-duration-unresolved",
          "The earlier dosing window has closed, but its completion is unproved. Resolve the dependent stage's start before calculating supply for this window.");
}
const CLIPPED_MEMBER_NOTE =
  "Only known doses count. A dose in the same stage is waiting for its predecessor to finish.";
const CLIPPED_SUPPLY_NOTE =
  "The total includes only the available earlier doses. Later stages were not counted because their start depends on an uncertain course end.";
const CLIPPED_APPOINTMENT_NOTE =
  "Only known doses in the requested period count, including any independently dated appointments. Doses that depend on an uncertain course end were not counted.";

function scheduleTreatmentRelativeCourse(
  course: CanonicalCourse,
  options: NextDueDoseOptions,
  detail?: DetailedExecution,
  cycleDefaultEnd?: Date,
  cycleIndex?: number,
  sourceClock?: TreatmentWallClock,
  rollingUsage?: RollingCycleUsage,
  collect?: EmitCycleOpportunity,
  capContext?: MedicationContext,
  eventQueryFrom?: Date,
  eventQueryEnd?: Date,
  resolveCycleEnd?: () => Date, clippedSupply?: ClippedSupplyTransition,
  atAdmissionEnd?: (at: number, close: () => void) => void
): Occurrence[] {
  const limit = Math.floor(options.limit ?? 10);
  if (!Number.isFinite(limit) || limit <= 0) return [];
  const timeZone = options.timeZone ?? options.config?.timeZone;
  if (!timeZone) throw new Error("timeZone is required for relative treatment-step scheduling");
  const from = coerceDate(options.from, "from");
  const anchor = options.orderedAt !== undefined ? coerceDate(options.orderedAt, "orderedAt") : from;
  if (!collect && !rollingUsage && hasContinuingCap(course, "rolling")) rollingUsage = new Map();
  const doses: Occurrence[] = [];
  let sharedCounts: Map<string, SharedCycleCountAllowance> | undefined;
  let dailyOwners: Map<string, CycleEventQuota> | undefined;
  const eventCycleEnd = nextAbsoluteEventCycleBoundary(course, cycleDefaultEnd, cycleIndex);
  const planner = treatmentStepWindows(course, anchor, timeZone, sourceClock, options, Boolean(collect), capContext, eventCycleEnd, undefined, undefined, !collect && !rollingUsage ? detail : undefined);
  // A resumed planner settles only its own pending transition. Another
  // cycle may still have a clipped stage with no accepted completion.
  let awaitingCompletion = false;
  const consume = (planned = planner.next(), appointment = false): AcceptedStageCompletion | undefined => {
    if (!appointment && clippedSupply && awaitingCompletion) {
      clippedSupply.unresolved--;
      awaitingCompletion = false;
    }
    while (!planned.done) {
      const step = planned.value;
      const { index, stage, window } = step;
      if (collect && !appointment && window.independentVisit) {
        // Even a counted visit is an independent admission here. Its quota
        // still applies, but it cannot signal completion of the clipped phase.
        const visitCompletion = consume(planned, true);
        if (clippedSupply) clippedSupply.independentVisits = true;
        planned = planner.next(visitCompletion);
        continue;
      }
      // All members must complete before an implicit successor can begin.
      // Only finite counts and proved complete dated lists can resolve a
      // deferred end; an unbounded member cannot create a transition.
      const dependencies = window.dependencies;
      let pending = dependencies?.pending ?? 0,
        canComplete = Boolean(!appointment && collect && (window.completionPending || !window.end));
      let latest: AcceptedStageCompletion | undefined;
      let acceptedVisit: AcceptedStageCompletion | undefined;
      let unresolvedCount = 0;
      let earliestUnresolved: Date | undefined, latestUnresolved: Date | undefined;
      const checkUnresolvedCompletion = () => {
        if (pending !== unresolvedCount || !earliestUnresolved || !latestUnresolved || !eventQueryEnd) return;
        const earliest = latest && latest.end > earliestUnresolved ? latest.end : earliestUnresolved;
        const last = latest && latest.end > latestUnresolved ? latest.end : latestUnresolved;
        // A later exact concurrent completion can settle the stage without
        // choosing any endpoint of the earlier member's runtime range.
        if (earliest.getTime() === last.getTime()) {
          pending = unresolvedCount = 0;
          consume(planner.next({ end: last,
            point: latest && latestUnresolved < latest.end ? latest.point : undefined }));
          return;
        }
        requireResolvedSuccessorSupplyWindow(course, index, window, anchor, earliest, last,
          options, timeZone, eventQueryFrom ?? from, eventQueryEnd, sourceClock, window.capClock, eventCycleEnd,
          undefined, Boolean(clippedSupply && awaitingCompletion));
      };
      if (canComplete) {
        for (const member of window.administrations) {
          const end = member.completionEnd;
          if (member.completionPending && (member.explicitThrough ||
              finiteCompletionCount(member.administration.schedule?.recurrence) !== undefined)) {
            pending++;
          } else if (end) {
            const completion = memberCompletion(member, end);
            if (!latest || completion.end > latest.end)
              latest = completion;
            else if (completion.end.getTime() === latest.end.getTime()) {
              if (!completion.point) latest.point = undefined;
              if (completion.clinicalEndKnown === false) latest.clinicalEndKnown = false;
            }
          } else if (finiteCompletionCount(member.administration.schedule?.recurrence) !== undefined) {
            pending++;
          } else { canComplete = false; break; }
        }
      }
      // A bounded terminal range has no successor whose opening depends on
      // the first accepted dose. Its existing fixed-window collector can offer
      // all eligible opportunities to the final quota-constrained range plan.
      if (canComplete && (options as PhaseCountOptions).quantityEstimation &&
          index === course.stages.length - 1 && (stage.count ?? 1) === 1 &&
          !dependencies?.pending && window.administrations.every(member => member.endExclusive) &&
          window.administrations.some(member => member.administration.amounts?.[0]?.range))
        canComplete = false;
      const suspended = canComplete && pending > 0;
      if (!appointment && clippedSupply && !window.end && eventQueryEnd && index + 1 < course.stages.length &&
          window.administrations.some(member => member.endExclusive && !member.completionEnd) &&
          needsClippedCompletion(window, course, index, eventQueryFrom ?? from, eventQueryEnd, timeZone)) {
        clippedSupply.unresolved++;
        awaitingCompletion = true;
      }
      const finishMember = (completion: AcceptedStageCompletion) => {
        if (!latest || completion.end > latest.end) latest = completion;
        else if (completion.end.getTime() === latest.end.getTime()) {
          if (!completion.point) latest.point = undefined;
          if (completion.clinicalEndKnown === false) latest.clinicalEndKnown = false;
        }
        if (--pending === 0 && latest) consume(planner.next(latest));
        else if (unresolvedCount) checkUnresolvedCompletion();
      };
      const scheduleMember = (member: ResolvedAdministrationWindow, memberIndex: number, resumed = false): void => {
        // A released member has its own admission window. Include it in
        // the phase's closing bound without scheduling it a second time.
        if (resumed && canComplete) window.administrations.push(member);
        const key = rollingCycleKey(index, member.sourceIndex ?? memberIndex, member.administration.sourceMember);
        const trackCompletion = dependencies && member.administration.sourceMember !== undefined &&
          dependencies.waiting.has(member.administration.sourceMember);
        // This dependency can outlive its predecessor's admission cutoff
        // even in the last stage. Release it on actual completion below.
        const waitingSupply = trackCompletion && eventQueryEnd && clippedSupply &&
          waitingBeyondClip(member, eventQueryEnd, timeZone) ? clippedSupply : undefined;
        if (waitingSupply) waitingSupply.pendingMembers++;
        const trackVisitCompletion = Boolean(appointment && collect && window.independentVisit &&
          window.administrations.length === 1 && !member.unlocatedVisitDate &&
          member.clinicalOpeningKnown !== false &&
          member.administration.schedule?.explicitEvents?.length &&
          (member.completionPending || !member.completionEnd) &&
          finiteCompletionCount(member.administration.schedule?.recurrence) !== undefined);
        const deferred = Boolean(collect && (canComplete || trackCompletion || trackVisitCompletion) &&
          (member.completionPending || !member.completionEnd) &&
          (member.explicitThrough || finiteCompletionCount(member.administration.schedule?.recurrence) !== undefined));
        const effectiveEnd = cycleOwnedAdministrationEnd(window, member, eventCycleEnd) ??
          (deferred ? undefined : resolveCycleEnd ? resolveCycleEnd() : cycleDefaultEnd);
        if (effectiveEnd && from >= effectiveEnd) return;
        const original = member.administration;
        const memberStart = cycleOwnedAdministrationStart(member, anchor);
        const replayFrom = phaseReplayFrom(original, options, memberStart.getTime(), effectiveEnd?.getTime());
        const requestedFrom = replayFrom && replayFrom > from ? replayFrom : from;
        const effectiveFrom = requestedFrom > member.eligibleFrom ? requestedFrom : member.eligibleFrom;
        if (effectiveEnd && effectiveFrom >= effectiveEnd) return;
        if (collect && hasUntimedSupplyCapacity(original)) return;
        // A bare daily code still needs the known stage fence before scalar
        // expansion. Resolve only this execution copy, leaving source timing intact.
        const originalRepeat = original.schedule?.recurrence ??
          (effectiveEnd ? prepareBestEffortTiming(original).schedule?.recurrence : undefined);
        const shared = collect ? originalRepeat?.sharedCount : undefined;
        const quota: CycleEventQuota = {
          remaining: collect && originalRepeat && !shared ? repeatOccurrenceCap(originalRepeat) ??
            (deferred ? finiteCompletionCount(originalRepeat) : undefined) : undefined,
        };
        if (quota.remaining !== undefined && member.priorCount !== undefined)
          quota.remaining = Math.max(0, quota.remaining - Math.floor(member.priorCount));
        if (shared) {
          // The group owns one allowance through unrelated global stage cuts.
          // This map is local to a complete course cycle; only an explicitly
          // repeated stage opens another occurrence within that cycle.
          const maximum = repeatOccurrenceCap(originalRepeat!);
          // A count-free continuation keeps its shared policy identity without
          // reusing the preceding phase's finite occurrence allowance.
          const group = `${shared.groupId}:${maximum === undefined ? "unbounded" : "finite"}:${stageRepeatsSharedAllowance(stage) ? window.start.getTime() : 0}`;
          let allowance = sharedCounts?.get(group);
          if (!allowance) {
            allowance = { remaining: maximum === undefined ? undefined :
              Math.max(0, maximum - Math.floor(options.priorCount ?? 0)),
              key: `shared:${shared.groupId}`, members: [] };
            (sharedCounts ??= new Map()).set(group, allowance);
          }
          quota.shared = allowance;
          allowance.members.push(quota);
        }
        if (collect && (original as PrnCycleMember)[cycleDailyMaximum] !== undefined) {
          // The course invocation is the cycle owner. An unrelated stage cut
          // cannot grant another daily use to its continuing administration.
          const identity = shared?.sameAdministration ? quota.shared!.key : key;
          const dailyKey = `${identity}:${stageRepeatsSharedAllowance(stage) ? window.start.getTime() : 0}`;
          const owner = dailyOwners?.get(dailyKey);
          if (owner) quota.dailyOwner = owner;
          else (dailyOwners ??= new Map()).set(dailyKey, quota);
        }
        // Actual use owns this resolved phase's history, including an
        // uncounted member whose opportunity repeats in each cycle.
        if (collect && (cycleCountAllowance(quota).remaining !== undefined || options.priorDoseTimes?.length)) {
          // Absolute calendar eligibility may predate this repeated cycle.
          // Its earlier records still constrain rolling caps, not this quota.
          // The phase owns actual use only after its displaced opening.
          // Earlier records remain in the independent rolling-limit history.
          const displacement = (getAdministrationOffsetMinutes(original) ?? 0) * 60000;
          quota.historyStart = displacement > 0
            ? Math.max(memberStart.getTime(), member.recurrenceOrigin.getTime() + displacement)
            : memberStart.getTime();
          quota.historyEnd = effectiveEnd?.getTime();
        }
        const localOptions = Object.assign({}, options) as PhaseCountOptions;
        localOptions.from = effectiveFrom;
        localOptions.orderedAt = member.recurrenceOrigin;
        localOptions.clinicalOpeningKnown = member.clinicalOpeningKnown;
        localOptions.unlocatedVisitDate = member.unlocatedVisitDate;
        // Only the acceptor spends the original allowance. A displaced,
        // located count without a cadence offers just its first point.
        const counted = collect && originalRepeat && !isSingleAdministrationRepeat(originalRepeat, original.schedule?.explicitEvents)
          ? { ...originalRepeat, count: hasKnownFirstDelayedPoint(original, localOptions) ? 1 : undefined,
              countMax: undefined, sharedCount: undefined, occurrenceCap: undefined }
          : originalRepeat;
        // Eligibility is already owned by effectiveFrom/countEligibilityStart.
        // Keep the resolved nominal grid when a separate calendar floor exists.
        const executionRepeat = recurrenceAtResolvedOrigin(counted, member.recurrenceOrigin);
        // Collection and rolling usage retain their nominal execution copy.
        // Ordinary scheduling hands the resolved actual end to the scalar owner.
        const nominalEnd = effectiveEnd && originalRepeat && (collect || rollingUsage)
          ? new Date(effectiveEnd.getTime() - (getAdministrationOffsetMinutes(original) ?? 0) * 60000 - 1).toISOString()
          : undefined;
        const execution: CanonicalAdministration = Object.assign({}, original);
        execution.phaseOrigin = undefined;
        execution.phaseStart = undefined;
        execution.phaseEnd = undefined;
        execution.phaseOriginIssue = undefined;
        execution.phasePredecessors = undefined;
        // Lazy members offer raw opportunities; the chronological owner
        // evaluates their original condition before spending shared limits.
        if (collect && (deferred || shared)) execution.predicate = undefined;
        if (collect) {
          // The same chronological admission owns selective quantity allowances.
          execution.conditionAllocationUnresolved = undefined;
          execution.limits = original.limits?.filter(item => item.scope !== "period");
        }
        if (originalRepeat && (collect || rollingUsage && effectiveEnd)) {
          const recurrence = { ...executionRepeat };
          if (collect) recurrence.occurrenceCap = undefined;
          if (effectiveEnd) {
            const calendarWindow = { ...executionRepeat?.calendarWindow };
            calendarWindow.end = nominalEnd;
            recurrence.calendarWindow = calendarWindow;
          }
          const schedule = { ...original.schedule };
          schedule.recurrence = recurrence;
          execution.schedule = schedule;
        } else if (executionRepeat !== originalRepeat) {
          const schedule = { ...original.schedule };
          schedule.recurrence = executionRepeat;
          execution.schedule = schedule;
        }
        const eventStatus = collect && requiresCompleteSupplyTiming(options) &&
          original.schedule?.explicitEvents?.length
          ? quota.explicitEventStatus = { possible: false,
            from: eventQueryFrom && eventQueryFrom > effectiveFrom ? eventQueryFrom : effectiveFrom,
            end: earlierDate(effectiveEnd ?? null, eventQueryEnd ?? null) ?? undefined }
          : undefined;
        localOptions.clockOrigin = member.clockOrigin;
        localOptions.priorCount = member.priorCount;
        localOptions.eligibleFrom = member.allowanceStart;
        if (!collect && !rollingUsage && effectiveEnd && originalRepeat)
          localOptions.eligibleUntil = earlierDate(effectiveEnd, localOptions.eligibleUntil ?? null) ?? undefined;
        if (eventStatus) localOptions.explicitEventStatus = eventStatus;
        if (collect) {
          localOptions.priorDoseTimes = undefined;
          if (originalRepeat && (originalRepeat.periodUnit === DurationUnit.Week ||
              originalRepeat.periodUnit === DurationUnit.Month || originalRepeat.periodUnit === DurationUnit.Year) &&
              (originalRepeat.frequency !== undefined || originalRepeat.period !== undefined)) {
            localOptions.deferredCalendarAllowances = quota.calendarAllowances = { events: new Map(), periods: new Map() };
            if (!localOptions.countedActualTimes && options.priorDoseTimes?.length)
              localOptions.countedActualTimes = new Set(options.priorDoseTimes.map(value => coerceDate(value, "priorDoseTimes").getTime()));
          }
        } else if (rollingUsage)
          localOptions.priorDoseTimes = rollingPriorTimes(rollingUsage, key, options.priorDoseTimes);
        if (member.countEligibilityStart) localOptions.countEligibilityStart = member.countEligibilityStart;
        if (collect && original.conditionAllocationUnresolved && measuredPositionDose(original.conditionTarget)) {
          // A delayed visit's nominal date is not the date that an exclusion names.
          const unguarded = { ...execution, excludedDates: undefined, excludedWeekdays: undefined };
          localOptions.hold = quota.hold = selectiveHold(unguarded, localOptions, timeZone,
            dateEligibility(getDosageExcludedDates(original), new Set(getDosageExcludedWeekdays(original)), timeZone));
        }
        if ((deferred || shared) && collect) {
          // Search and cycle clipping bound the opportunities we can inspect.
          // Only this member's owned end or accepted dose can close its phase.
          const completionEnd = member.completionEnd;
          const completeMember = (completion: AcceptedStageCompletion) => {
            if (waitingSupply) waitingSupply.pendingMembers--;
            if (quota.shared) quota.advance = undefined;
            if (trackVisitCompletion) acceptedVisit = completion;
            if (canComplete) {
              if (resumed && (!member.endExclusive || completion.end < member.endExclusive))
                member.endExclusive = completion.end;
              finishMember(completion);
            }
            if (dependencies && original.sourceMember !== undefined) {
              const ready = completePhaseDependency(dependencies, original.sourceMember, completion);
              for (const resolved of ready ?? []) scheduleMember(resolved, resolved.sourceIndex!, true);
            }
          };
          // Retain this course search's opportunity bound even when every
          // member is withheld. Rejected opportunities never spend a dose.
          // Resolve the proved finite list once with its original detail owner.
          // Offer one start at a time; an empty or clipped search never closes it.
          if (member.explicitThrough) quota.dated = {
            starts: scheduleDue(execution, { ...localOptions, limit }, detail),
            next: 0, through: member.explicitThrough.getTime()
          };
          let remainingCandidates = limit;
          const emitNext = (after: Date) => {
            if (collect(undefined, key, original, quota)) return;
            const dated = quota.dated;
            // The ledger admits one visit at a time. A daypart needs the next
            // real opportunity too, even if this visit would exhaust the count.
            const starts = dated ? dated.starts : remainingCandidates-- > 0
              ? scheduleDue(execution, { ...localOptions, from: after, limit: quota.hold ? 2 : 1 }, detail) : [];
            const index = dated ? dated.next++ : 0;
            const next = starts[index];
            if (next && (!effectiveEnd || Date.parse(occurrenceTime(next)) < effectiveEnd.getTime())) {
              if (quota.hold) {
                // Lazy members offer one start per batch. Keep its predecessor
                // until the ledger has decided whether to spend the count.
                if (!dated) quota.hold.previous = quota.hold.visits?.[0];
                quota.hold.visits = starts;
              }
              collect(occurrenceTime(next), key, original, quota,
                detail && ownOccurrence(next, dueOwner(detail, original)), index);
            } else if (completionEnd)
              completeMember(memberCompletion(member, completionEnd));
          };
          quota.advance = (at, accepted, conditionEligible) => {
            // A condition-eligible candidate restarts the existing search
            // allowance even when a rolling cap withholds that opportunity.
            if (conditionEligible) remainingCandidates = limit;
            if (accepted && (quota.dated?.exhausted || cycleCountAllowance(quota).remaining === 0)) {
              const completion = completionAfterAcceptedAdministration(original, new Date(at), timeZone);
              if (!completion) {
                // The authored fence still completes this window when the
                // accepted infusion cannot supply an exact completion point.
                if (completionEnd)
                  completeMember(memberCompletion(member, completionEnd));
                else if (canComplete && requiresCompleteSupplyTiming(options) && eventQueryEnd) {
                  const first = completionAfterAcceptedAdministration(original, new Date(at), timeZone, "earliest");
                  const last = completionAfterAcceptedAdministration(original, new Date(at), timeZone, "latest");
                  if (first && last) {
                    unresolvedCount++;
                    if (!earliestUnresolved || first.end > earliestUnresolved) earliestUnresolved = first.end;
                    if (!latestUnresolved || last.end > latestUnresolved) latestUnresolved = last.end;
                    checkUnresolvedCompletion();
                  }
                }
                return;
              }
              const end = completion.point ? new Date(completion.end.getTime() + 1) : completion.end;
              completeMember(completionEnd && end > completionEnd
                ? memberCompletion(member, completionEnd)
                : { end, point: completion.point ? completion.end : undefined });
            } else emitNext(new Date(at + 1));
          };
          emitNext(effectiveFrom);
          return;
        }
        // The resolved member already owns this exact source-prefix search.
        // A later query selects its suffix without re-spending the source count.
        const times = (!collect && !rollingUsage ? member.finiteCandidates : undefined) ??
          scheduleDue(execution, Object.assign({}, localOptions, { limit }), detail);
        if (quota.hold) quota.hold.visits = times;
        // Register even an all-partial list so history can exhaust its quota.
        if (eventStatus) collect!(undefined, key, original, quota);
        let history = rollingUsage?.get(key), emitted = 0;
        for (let index = 0; index < times.length; index++) {
          const value = times[index];
          const at = occurrenceTime(value);
          const instant = Date.parse(at);
          if (instant < effectiveFrom.getTime()) continue;
          if (effectiveEnd && instant >= effectiveEnd.getTime()) break;
          const occurrence = detail && ownOccurrence(value, dueOwner(detail, original));
          if (collect) collect(at, key, original, quota, occurrence, index);
          else {
            doses.push(occurrence ?? at);
            if (rollingUsage) {
              if (!history) rollingUsage.set(key, history = []);
              history.push(at);
            }
          }
          if (++emitted >= limit) break;
        }
        const completionEnd = member.completionEnd;
        if (resumed && canComplete && completionEnd)
          finishMember(memberCompletion(member, completionEnd));
      };
      const admitted = window.administrations.length;
      for (let memberIndex = 0; memberIndex < admitted; memberIndex++) {
        scheduleMember(window.administrations[memberIndex], memberIndex);
      }
      if (appointment) return acceptedVisit;
      if (suspended && !window.end && step.repetition + 1 === (stage.count ?? 1) &&
          step.nextStageIndex < course.stages.length) {
        // An independent visit cannot precede this cutoff unless accepted
        // completion opens the stage earlier. Resolve its window only once,
        // on actual completion or when this admission cutoff is reached.
        const closed = clippedAdmissionEnd(window);
        if (closed && atAdmissionEnd) {
          // Earlier accepted doses may still exhaust a shared allowance.
          // Otherwise advance without an endpoint and retain the supply warning.
          // A release can extend this bound or finish inside it. Only a
          // genuine completion passes an endpoint back to the planner.
          const closeAt = (at: number): void => atAdmissionEnd(at, () => {
            if (!pending || !canComplete) return;
            const current = clippedAdmissionEnd(window);
            if (!current) return;
            if (current.getTime() > at) return closeAt(current.getTime());
            canComplete = false;
            awaitingCompletion = false;
            consume(planner.next());
          });
          closeAt(closed.getTime());
        }
      }
      if (suspended) return;
      planned = planner.next();
    }
  };
  consume();
  if (collect) return [];
  const ordered: { occurrence: Occurrence; at: number }[] = [];
  for (const occurrence of doses) ordered.push({ occurrence, at: Date.parse(occurrenceTime(occurrence)) });
  ordered.sort((left, right) => left.at - right.at);
  const result: Occurrence[] = [];
  const length = Math.min(limit, ordered.length);
  for (let index = 0; index < length; index++) result.push(ordered[index].occurrence);
  return result;
}
/** One clock-ownership decision for both repeated-course scheduling
 * and supply. Integral calendar day/week/month/year cycles keep the
 * source-prescribed local clock through DST. An elapsed cycle (e.g.
 * 24 hours, 168 hours, or fractional day/week) starts its own stage
 * at that cycle's actual wall time. Do not reuse the old course clock
 * after an elapsed cycle crosses a DST transition. */
function repeatedCycleWallClock(
  calendarCycle: boolean,
  firstClock: TreatmentWallClock,
  cycleStart: Date,
  timeZone: string
): TreatmentWallClock {
  // Calendar classification is computed once per course; only elapsed
  // cycles require a fresh time-zone lookup at each actual cycle start.
  return calendarCycle ? firstClock : getTimeParts(cycleStart, timeZone);
}
/** Approximate cycle ordinal from a civil or elapsed duration without
 * enumerating every historic cycle. No stage count, choice, or overlap state
 * is modified; callers can skip only when the real first cycle has no tail. */
function cycleOrdinalNearQuery(
  quantity: CanonicalMeasure | undefined, anchor: Date, from: Date, zone: string
): number {
  if (from <= anchor) return 0;
  const value = quantity?.value;
  const unit = parseBoundsDurationUnit(quantity);
  if (!value || !unit) return 0;
  const calendar = normalizedCalendarInterval(value, unit);
  if (calendar?.days) {
    const elapsed = getLocalDayNumber(from, zone) - getLocalDayNumber(anchor, zone);
    return Math.max(0, Math.floor(elapsed / calendar.days) - 1);
  }
  if (calendar?.months) {
    const origin = getTimeParts(anchor, zone);
    // Month-end recurrence may clamp February 31st, changing subsequent
    // month starts; never approximate that source cadence by a direct jump.
    if (origin.day >= 29) return 0;
    const elapsed = getLocalMonthIndex(from, zone) - getLocalMonthIndex(anchor, zone);
    return Math.max(0, Math.floor(elapsed / calendar.months) - 1);
  }
  const elapsed =
    unit === DurationUnit.Second ? value * 1000 :
    unit === DurationUnit.Minute ? value * 60000 :
    unit === DurationUnit.Hour ? value * 3600000 :
    unit === DurationUnit.Day || unit === DurationUnit.Week
      ? value * (unit === DurationUnit.Week ? 7 : 1) * 86400000 : undefined;
  return elapsed ? Math.max(0, Math.floor((from.getTime() - anchor.getTime()) / elapsed) - 1) : 0;
}

/** A cap ledger uses one chronologically appended stream per component.
 * Each accepted timestamp advances each cap's head at most once; unlike
 * repeatedly calling applyQuantityCaps on copied histories, this is O(C)
 * amortized per opportunity (C = authored number of caps). */
interface ChronologicalCapPolicy {
  caps: ExecutableQuantityCap[];
  heads: number[];
  range?: ExecutableDoseRange;
  occurrence?: AdmissionCap;
  daily?: { day: number; remaining: number };
  priorDays?: Map<number, number>;
  occurrenceKey?: string;
  occurrenceUsed: number;
  /** Generated occurrences belong to this member, unlike shared quantities. */
  occurrenceTimes?: number[];
  /** Supplied actual doses grouped once, not rescanned for every bucket. */
  priorByBucket?: Map<string, number[]>;
}
interface ChronologicalCapLedger extends ChronologicalCapPolicy {
  times: number[];
  /** Member period policies share the committed history and group count. */
  memberCaps?: Map<string, ChronologicalCapPolicy>;
  memberOccurrence?: boolean;
  mixedRangePolicy?: boolean;
  rangePlan?: TimedRangeLedger;
  quantityPrefix?: number[];
  remainingQuantity?: number;
}
function upperBoundTimestamp(sorted: readonly number[], target: number): number {
  let low = 0,
    high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sorted[mid] <= target) low = mid + 1;
    else high = mid;
  }
  return low;
}

interface TimedRangeLedger {
  candidates: UncommittedCycleEvent[];
  selected: UncommittedCycleEvent[];
  quotas: Map<CycleCountAllowance, number | undefined>;
}
interface ChronologicalAcceptor {
  (event: UncommittedCycleEvent): boolean;
  wantsRangeCandidate(event: UncommittedCycleEvent): boolean;
  finish(events: UncommittedCycleEvent[], from: number): UncommittedCycleEvent[];
}
/** Fixed authored clocks are opportunities, not greedy maximum quantities.
 * Solve their dose amounts together; only genuinely interacting selections
 * use the same bounded exact search as untimed range capacity. */
function maximumTimedRangePlan(
  ledger: TimedRangeLedger, sourceRange: ExecutableDoseRange, priorTimes: readonly number[],
  zone: string, from: number,
  rangeFor?: (event: UncommittedCycleEvent) => ExecutableDoseRange,
  memberPolicies?: ReadonlyMap<string, ChronologicalCapPolicy>
): UncommittedCycleEvent[] {
  const candidates = ledger.candidates;
  if (!candidates.length) return [];
  const range = sourceRange.low === 0 ? { ...sourceRange, strictLow: true } : sourceRange;
  const assign = (events: readonly UncommittedCycleEvent[], values: readonly number[]) => {
    const result: UncommittedCycleEvent[] = [];
    for (let index = 0; index < events.length; index++) {
      events[index].quantity = values[index] * (rangeFor?.(events[index]) ?? range).multiplier;
      if (events[index].at >= from) result.push(events[index]);
    }
    return result;
  };
  const authoredOccurrence = memberPolicies ? undefined : getTimingOccurrenceCap(candidates[0].member.schedule?.recurrence);
  const rollingOccurrence = elapsedOccurrencePeriod(authoredOccurrence);
  const occurrence = rollingOccurrence ? undefined : authoredOccurrence;
  const lifetimeUpper = range.maximum === undefined ? undefined : Math.min(range.maximum,
    rangeDoseCapacity(range.maximum, range) * range.high);
  // With only a lifetime allowance, accepted complete-dose slots already
  // attain the count bound. Prove their uniform amount before preparing
  // rolling-window partitions or search state; selected events are chronological.
  if (lifetimeUpper !== undefined && !rangeFor && !range.caps.length && !authoredOccurrence && !memberPolicies && !priorTimes.length &&
      (!ledger.selected.length || ledger.selected[0].at >= from)) {
    const uniform = uniformRangeQuantity(ledger.selected.length, range, lifetimeUpper);
    if (uniform && uniform.count === ledger.selected.length)
      return uniform.count ? assign(ledger.selected,
        new Array(uniform.count).fill(uniform.quantity / uniform.count)) : [];
  }
  const prior = priorTimes.map(at => ({ at, count: 1, quantity: range.high }));
  const buckets: string[] = [], supplied: number[] = [];
  const priorBuckets = new Map<string, number[]>();
  if (occurrence) for (const at of priorTimes) {
    const bucket = occurrenceCapBucketKey(new Date(at), occurrence, zone);
    let values = priorBuckets.get(bucket);
    if (!values) priorBuckets.set(bucket, values = []);
    values.push(at);
  }
  const futureCounts = new Map<CycleCountAllowance, number>();
  let calendarCounts: Map<CycleCountAllowance, { future: number; past: number }> | undefined;
  const futureBuckets = occurrence || memberPolicies ? new Map<string, number>() : undefined;
  const memberBucketMaximums = memberPolicies ? new Map<string, number>() : undefined;
  const capPartitions: Array<{ width: number; maximum: number; bucket: number; slots: number; last: number; total: number }> = [];
  const memberPartitions = memberPolicies ? new Map<string, typeof capPartitions[number]>() : undefined;
  if (memberPolicies) for (const [key, policy] of memberPolicies) {
    const width = elapsedOccurrencePeriod(policy.occurrence);
    if (width) memberPartitions!.set(key, { width, maximum: policy.occurrence!.max * range.high,
      bucket: 0, slots: 0, last: 0, total: 0 });
  }
  // A member-specific cap constrains its own event, not every event in the
  // group. Only a common policy can provide this global partition bound.
  for (const cap of rangeFor ? [] : range.caps) {
    const width = elapsedPeriodMilliseconds(cap);
    if (width) capPartitions.push({ width, maximum: cap.max, bucket: 0, slots: 0, last: 0, total: 0 });
  }
  if (rollingOccurrence) capPartitions.push({ width: rollingOccurrence,
    maximum: authoredOccurrence!.max * range.high, bucket: 0, slots: 0, last: 0, total: 0 });
  const partitionSupply = (partition: typeof capPartitions[number]) => {
    const recorded = priorTimes.length && partition.slots
      ? (upperBoundTimestamp(priorTimes, partition.last) -
          upperBoundTimestamp(priorTimes, partition.last - partition.width)) * range.high : 0;
    return Math.min(partition.slots * range.high, Math.max(0, partition.maximum - recorded));
  };
  let firstFuture = Infinity;
  const addPartitionSlot = (partition: typeof capPartitions[number], at: number) => {
    const bucket = Math.floor((at - firstFuture) / partition.width);
    if (bucket !== partition.bucket) {
      partition.total += partitionSupply(partition);
      partition.bucket = bucket;
      partition.slots = 0;
    }
    partition.slots++;
    partition.last = at;
  };
  const civilBucket = (event: UncommittedCycleEvent) => {
    const policy = memberPolicies?.get(event.key);
    const local = memberPolicies ? policy?.occurrence : occurrence;
    if (!local || elapsedOccurrencePeriod(local)) return "";
    const civil = occurrenceCapBucketKey(new Date(event.at), local, zone);
    if (!memberPolicies) return civil;
    const key = `${event.key}:${civil}`;
    memberBucketMaximums!.set(key, local.max);
    const actual = policy?.priorByBucket?.get(civil);
    if (actual) priorBuckets.set(key, actual);
    return key;
  };
  for (const event of candidates) {
    const bucket = civilBucket(event);
    const memberPartition = memberPartitions?.get(event.key);
    if (event.at >= from) {
      futureCounts.set(cycleCountAllowance(event.quota), (futureCounts.get(cycleCountAllowance(event.quota)) ?? 0) + 1);
      if (futureBuckets && !memberPartition) futureBuckets.set(bucket, (futureBuckets.get(bucket) ?? 0) + 1);
      firstFuture = Math.min(firstFuture, event.at);
      if (event.calendarAllowance) {
        const counts = (calendarCounts ??= new Map()).get(event.calendarAllowance) ?? { future: 0, past: 0 };
        counts.future++;
        calendarCounts.set(event.calendarAllowance, counts);
      }
      // Every partition spans less than a rolling window. Its supply is
      // bounded by both the cap and its actual available dose slots.
      for (const partition of capPartitions) addPartitionSlot(partition, event.at);
      if (memberPartition) addPartitionSlot(memberPartition, event.at);
    }
    buckets.push(bucket);
    const actual = priorBuckets.get(bucket);
    supplied.push(actual?.length ?? 0);
  }
  if (!Number.isFinite(firstFuture)) return [];
  const required = new Set<UncommittedCycleEvent>();
  let pastQuotaCounts: Map<CycleCountAllowance, number> | undefined;
  let pastBucketCounts: Map<string, number> | undefined;
  for (const event of ledger.selected) if (event.at < from) {
    required.add(event);
    pastQuotaCounts ??= new Map();
    pastQuotaCounts.set(cycleCountAllowance(event.quota), (pastQuotaCounts.get(cycleCountAllowance(event.quota)) ?? 0) + 1);
    const calendar = event.calendarAllowance && calendarCounts?.get(event.calendarAllowance);
    if (calendar) calendar.past++;
    const bucket = civilBucket(event);
    if (bucket) {
      pastBucketCounts ??= new Map();
      pastBucketCounts.set(bucket, (pastBucketCounts.get(bucket) ?? 0) + 1);
    }
  }
  // Required past administrations already spend the lifetime and civil
  // bucket allowances. The proof concerns only supply after the query.
  let upper = 0;
  for (const [quota, count] of futureCounts) {
    const allowance = ledger.quotas.get(quota);
    const remaining = allowance === undefined ? count
      : Math.max(0, allowance - (pastQuotaCounts?.get(quota) ?? 0));
    upper += Math.min(count, remaining) * range.high;
  }
  if (calendarCounts) {
    let calendarUpper = 0, otherSlots = 0;
    for (const count of futureCounts.values()) otherSlots += count;
    for (const [allowance, counts] of calendarCounts) {
      otherSlots -= counts.future;
      calendarUpper += Math.min(counts.future,
        Math.max(0, (ledger.quotas.get(allowance) ?? Infinity) - counts.past)) * range.high;
    }
    upper = Math.min(upper, calendarUpper + otherSlots * range.high);
  }
  if (futureBuckets) {
    let occurrenceUpper = 0;
    for (const [bucket, count] of futureBuckets) {
      const maximum = occurrence?.max ?? memberBucketMaximums?.get(bucket) ?? Infinity;
      const remaining = Math.max(0, maximum - (priorBuckets.get(bucket)?.length ?? 0) -
        (pastBucketCounts?.get(bucket) ?? 0));
      occurrenceUpper += Math.min(count, remaining) * range.high;
    }
    if (memberPartitions) for (const partition of memberPartitions.values())
      occurrenceUpper += partition.total + partitionSupply(partition);
    upper = Math.min(upper, occurrenceUpper);
  }
  for (const partition of capPartitions)
    upper = Math.min(upper, partition.total + partitionSupply(partition));
  if (lifetimeUpper !== undefined) upper = Math.min(upper, lifetimeUpper);
  const completed = new Map<CycleCountAllowance, number>();
  for (const event of candidates) {
    const quota = cycleCountAllowance(event.quota), count = ledger.quotas.get(quota);
    if ((event.quota.shared ? finiteCompletionCount(event.member.schedule?.recurrence) !== undefined : event.quota.advance) &&
        quota.remaining === 0 && count !== undefined) completed.set(quota, count);
  }
  // Long independent or completely filled ranges have a linear proof and
  // never enter the combinatorial planner or allocate a constraint graph.
  const attainableValues = [range.high, range.low];
  const futureSelected = ledger.selected.length - required.size;
  if (range.maximum !== undefined && futureSelected > 0)
    attainableValues.push(Math.min(range.high, upper / futureSelected));
  for (const value of attainableValues) {
    if (!rangeDoseFits(value, range) || (range.strictHigh && value >= range.high)) continue;
    let feasible = true, quantity = 0;
    const times = ledger.selected.map(event => event.at);
    for (let index = 0; index < times.length && feasible; index++) {
      const at = times[index];
      const bounds = rangeFor?.(ledger.selected[index]) ?? range;
      if (!rangeDoseFits(value, bounds) || (bounds.strictHigh ? value >= bounds.high : value > bounds.high)) {
        feasible = false; break;
      }
      if (at >= from) quantity += value;
      for (const cap of bounds.caps) {
        const since = quantityCapWindowStart(new Date(at), cap, zone);
        const used = (index + 1 - upperBoundTimestamp(times, since)) * value +
          (upperBoundTimestamp(priorTimes, at) - upperBoundTimestamp(priorTimes, since)) * range.high;
        if (cap.strict ? used >= cap.max - 1e-10 : used > cap.max + 1e-9) { feasible = false; break; }
      }
    }
    if (range.maximum !== undefined && quantity > range.maximum + 1e-9) feasible = false;
    if (feasible && quantity >= upper - 1e-9)
      return assign(ledger.selected, new Array(ledger.selected.length).fill(value));
  }
  let bestQuantity = 0, supremum = 0;
  let best: UncommittedCycleEvent[] = [], bestValues: number[] = [];
  const consider = (events: readonly UncommittedCycleEvent[]) => {
    const times = events.map(event => event.at);
    let objectiveStart = 0;
    while (objectiveStart < times.length && times[objectiveStart] < from) objectiveStart++;
    const plan = fixedCapacityQuantities(times, range.caps, prior, range, zone, objectiveStart,
      rangeFor ? index => rangeFor(events[index]) : undefined);
    if (!plan) return undefined;
    const counts = new Map<CycleCountAllowance, number>();
    let requiredCount = 0;
    for (const event of events) {
      counts.set(cycleCountAllowance(event.quota), (counts.get(cycleCountAllowance(event.quota)) ?? 0) + 1);
      if (required.has(event)) requiredCount++;
    }
    if (requiredCount !== required.size) return plan;
    for (const [quota, count] of completed) if ((counts.get(quota) ?? 0) !== count) return plan;
    supremum = Math.max(supremum, plan.quantity);
    if (plan.attained && (plan.quantity > bestQuantity + 1e-9 || !best.length)) {
      bestQuantity = plan.quantity; best = events.slice(); bestValues = plan.values;
    }
    return plan;
  };
  // The ordinary all-slot convex plan often attains the cap bound directly.
  // A larger graph is still polynomial; subset search remains limited to 32.
  if (ledger.selected.length <= 512) consider(ledger.selected);
  if (bestQuantity >= upper - 1e-9) return assign(best, bestValues);
  const chosen: UncommittedCycleEvent[] = [];
  const usedQuota = new Map<CycleCountAllowance, number>(), usedBucket = new Map<string, number>();
  // A prefix's maximum cannot increase when later rolling constraints are
  // added. Remaining count and source-calendar slots bound all future supply,
  // without enumerating interchangeable clocks in already spent periods.
  const remainingSlotUpper = (start: number): number => {
    const counts = new Map<CycleCountAllowance, number>();
    const calendars = new Map<CycleCountAllowance, number>();
    let otherSlots = 0;
    for (let index = start; index < candidates.length; index++) {
      const event = candidates[index];
      if (event.at < from) continue;
      const quota = cycleCountAllowance(event.quota);
      counts.set(quota, (counts.get(quota) ?? 0) + 1);
      if (event.calendarAllowance)
        calendars.set(event.calendarAllowance, (calendars.get(event.calendarAllowance) ?? 0) + 1);
      else otherSlots++;
    }
    const available = (quota: CycleCountAllowance, count: number) => Math.min(count,
      Math.max(0, (ledger.quotas.get(quota) ?? Infinity) - (usedQuota.get(quota) ?? 0)));
    let slots = 0;
    for (const [quota, count] of counts) slots += available(quota, count);
    if (calendars.size) {
      let calendarSlots = otherSlots;
      for (const [quota, count] of calendars) calendarSlots += available(quota, count);
      slots = Math.min(slots, calendarSlots);
    }
    return slots * range.high;
  };
  let states = 0;
  const explore = (start: number, singlePath = false): void => {
    for (let index = start; index < candidates.length; index++) {
      if (++states > MAX_CAPACITY_STATES) capacityComplexity();
      const event = candidates[index], quota = cycleCountAllowance(event.quota), quotaCount = usedQuota.get(quota) ?? 0;
      const quotaMax = ledger.quotas.get(quota), bucket = buckets[index];
      const calendar = event.calendarAllowance, calendarCount = calendar ? usedQuota.get(calendar) ?? 0 : 0;
      const calendarMax = calendar ? ledger.quotas.get(calendar) : undefined;
      const bucketCount = usedBucket.get(bucket) ?? 0;
      const candidateOccurrence = memberPolicies ? memberPolicies.get(event.key)?.occurrence : authoredOccurrence;
      let occurrenceUsed = bucketCount + supplied[index];
      if (elapsedOccurrencePeriod(candidateOccurrence)) {
        const since = quantityCapWindowStart(new Date(event.at), candidateOccurrence!, zone);
        occurrenceUsed = upperBoundTimestamp(priorTimes, event.at) - upperBoundTimestamp(priorTimes, since);
        for (let prior = chosen.length - 1; prior >= 0 && chosen[prior].at > since; prior--)
          if (!memberPolicies || chosen[prior].key === event.key) occurrenceUsed++;
      }
      if ((quotaMax === undefined || quotaCount < quotaMax) &&
          (calendarMax === undefined || calendarCount < calendarMax) &&
          (!candidateOccurrence || occurrenceUsed < candidateOccurrence.max)) {
        chosen.push(event); usedQuota.set(quota, quotaCount + 1); usedBucket.set(bucket, bucketCount + 1);
        if (calendar) usedQuota.set(calendar, calendarCount + 1);
        const plan = consider(chosen);
        const canImprove = plan && bestQuantity < upper - 1e-9 &&
          plan.quantity + remainingSlotUpper(index + 1) > bestQuantity + 1e-9;
        if (canImprove) explore(index + 1, singlePath);
        chosen.pop(); usedQuota.set(quota, quotaCount); usedBucket.set(bucket, bucketCount);
        if (calendar) usedQuota.set(calendar, calendarCount);
        if (singlePath && canImprove) return;
      }
      if (bestQuantity >= upper - 1e-9 || required.has(event)) return;
    }
  };
  // Above the subset limit, one chronological branch may still prove the
  // exact upper bound. It uses the same bounded convex plan as the all-slot
  // proof, with no backtracking; unresolved interactions keep both limits.
  if (candidates.length > MAX_CAPACITY_SLOTS && candidates.length <= 512) {
    explore(0, true);
    if (bestQuantity >= upper - 1e-9) return assign(best, bestValues);
  }
  if (candidates.length > MAX_CAPACITY_SLOTS) capacityComplexity();
  explore(0);
  if (supremum > bestQuantity + 1e-9)
    throw new MedicationQuantityCalculationError("ranged-capacity-open-maximum",
      "These strict dose endpoints have a finite supply supremum but no attainable maximum. Provide a resolved per-administration quantity or a closed dose range before calculating supply; all source constraints remain retained.");
  return assign(best, bestValues);
}
/** Shared chronological allowance decision. Scalar members use counts;
 * ranged supply members carry the quantity actually admitted at each event. */
function chronologicalCapAcceptor(
  prior: number[], zone: string, context?: MedicationContext, requireExactPeriod = false,
  optimizeRanges = true, from = -Infinity,
  remainingMaximum?: number, lifetimeUsage?: LifetimeCycleUsage, rangedSharedGroups?: ReadonlySet<string>,
  quantitySharedGroups?: ReadonlySet<string>
): ChronologicalAcceptor {
  const ledgers = new Map<string, ChronologicalCapLedger>();
  let hasRanges = false;
  const priorOccurrenceBuckets = (occurrence: CanonicalOccurrenceCapExpr | undefined) => {
    if (!occurrence || elapsedOccurrencePeriod(occurrence) || !prior.length) return undefined;
    const buckets = new Map<string, number[]>();
    for (const timestamp of prior) {
      const bucket = occurrenceCapBucketKey(new Date(timestamp), occurrence, zone);
      let values = buckets.get(bucket);
      if (!values) buckets.set(bucket, (values = []));
      values.push(timestamp);
    }
    return buckets;
  };
  const ensureState = (event: UncommittedCycleEvent): ChronologicalCapLedger => {
    const key = event.quota.shared?.key ?? event.key;
    let state = ledgers.get(key);
    if (!state) {
      let maximum = remainingMaximum;
      if (optimizeRanges && maximum === undefined && event.member.amounts?.[0]?.range && hasLifetimeLimit(event.member)) {
        const strength = measuredStrengthRatio(context);
        const lifetime = numericAdministrationLimits(event.member, strength).lifetime;
        if (lifetime) maximum = remainingLifetimeSupply(event.member, { context }, lifetime, strength,
          prior.length, lifetimeUsage?.get(event.key));
      }
      const sharedQuantity = Boolean(event.quota.shared && quantitySharedGroups?.has(
        event.member.schedule?.recurrence?.sharedCount?.groupId ?? ""));
      const range = executableDoseRange(event.member, context, requireExactPeriod, maximum,
        sharedQuantity, sharedQuantity);
      const optimizeGroup = optimizeRanges && (!event.quota.shared ||
        rangedSharedGroups?.has(event.member.schedule?.recurrence?.sharedCount?.groupId ?? ""));
      if (range && optimizeGroup) hasRanges = true;
      let caps = range?.caps ?? executableQuantityCaps(event.member, context, false, requireExactPeriod);
      const occurrence = getTimingOccurrenceCap(event.member.schedule?.recurrence);
      const rollingOccurrence = elapsedOccurrencePeriod(occurrence);
      if (rollingOccurrence) caps = [...caps, occurrence!];
      const priorByBucket = priorOccurrenceBuckets(occurrence);
      state = {
        caps,
        times: [],
        heads: new Array(caps.length).fill(0),
        range,
        rangePlan: range && optimizeGroup ? { candidates: [], selected: [], quotas: new Map() } : undefined,
        quantityPrefix: range ? [0] : undefined,
        remainingQuantity: range?.maximum,
        occurrence,
        occurrenceUsed: 0,
        priorByBucket,
      };
      // Scoped clock daughters retain one original policy; independently
      // authored members sharing only a total keep their individual policies.
      if (event.quota.shared && !event.member.schedule?.recurrence?.sharedCount?.sameAdministration) {
        state.memberOccurrence = Boolean(occurrence);
        state.memberCaps = new Map([[event.key, { caps, heads: state.heads, range,
          occurrence, occurrenceUsed: 0, priorByBucket,
          occurrenceTimes: rollingOccurrence ? [] : undefined }]]);
      }
      ledgers.set(key, state);
    }
    return state;
  };
  const memberPolicy = (event: UncommittedCycleEvent, state: ChronologicalCapLedger): ChronologicalCapPolicy => {
    if (!state.memberCaps) return state;
    let policy = state.memberCaps.get(event.key);
    if (policy) return policy;
    const authoredRange = state.range ? executableDoseRange(event.member, context, requireExactPeriod,
      undefined, true, true) : undefined;
    const range = authoredRange && state.range
      ? rangeInComparisonUnit(authoredRange, state.range.unit, context) : authoredRange;
    const quantityCaps = range?.caps ?? executableQuantityCaps(event.member, context, false, requireExactPeriod);
    const occurrence = getTimingOccurrenceCap(event.member.schedule?.recurrence);
    const rollingOccurrence = elapsedOccurrencePeriod(occurrence);
    const caps = rollingOccurrence ? [...quantityCaps, occurrence!] : quantityCaps;
    policy = { caps, heads: new Array(caps.length).fill(0), range, occurrence, occurrenceUsed: 0,
      priorByBucket: priorOccurrenceBuckets(occurrence), occurrenceTimes: rollingOccurrence ? [] : undefined };
    state.memberCaps.set(event.key, policy);
    state.memberOccurrence ||= Boolean(occurrence);
    if (range && state.range) {
      const priorRange = state.range;
      const differentBounds = range.low !== priorRange.low || range.high !== priorRange.high ||
        range.strictLow !== priorRange.strictLow || range.strictHigh !== priorRange.strictHigh ||
        range.multiplier !== priorRange.multiplier;
      state.mixedRangePolicy ||= differentBounds || range.caps.length !== priorRange.caps.length ||
        range.caps.some((cap, index) => {
          const original = priorRange.caps[index];
          return cap.max !== original.max || cap.period !== original.period ||
            cap.periodUnit !== original.periodUnit || cap.strict !== original.strict;
        });
      if (differentBounds) {
        // This envelope supplies only a group upper bound. Admission and the
        // quantity solver always consume each event's original endpoints.
        state.range = { ...priorRange, low: Math.min(priorRange.low, range.low),
          high: Math.max(priorRange.high, range.high),
          strictLow: priorRange.low < range.low ? priorRange.strictLow : range.low < priorRange.low
            ? range.strictLow : priorRange.strictLow && range.strictLow,
          strictHigh: priorRange.high > range.high ? priorRange.strictHigh : range.high > priorRange.high
            ? range.strictHigh : priorRange.strictHigh && range.strictHigh };
        if (event.quota.shared) event.quota.shared.rangeWitness = undefined;
      }
    }
    return policy;
  };
  const accept = (event: UncommittedCycleEvent): boolean => {
    const state = ensureState(event), allowance = cycleCountAllowance(event.quota);
    const policy = memberPolicy(event, state);
    const { caps, heads } = policy, memberRange = policy.range;
    const quantityCaps = memberRange?.caps;
    // A daily PRN frequency can coexist with a different occurrence period.
    // Reuse the calendar quota so ranged supply and chronological selection
    // charge the very same day, including already recorded administrations.
    const perCycle = (event.member as PrnCycleMember)[cycleDailyMaximum];
    const dailyMax = perCycle ?? policy.occurrence?.[prnDailyMaximum];
    if (dailyMax !== undefined) {
      const day = getLocalDayNumber(new Date(event.at), zone);
      const owner = perCycle ? cycleDailyAllowance(event.quota) : policy;
      if (owner.daily?.day !== day) {
        // An independent cycle is debited by its already-owned actual replay.
        // Other daily policies continue to share all recorded use.
        let counts = perCycle ? undefined : policy.priorDays;
        if (!perCycle && !counts && prior.length) {
          counts = new Map<number, number>();
          for (const time of prior) {
            const key = getLocalDayNumber(new Date(time), zone);
            counts.set(key, (counts.get(key) ?? 0) + 1);
          }
          policy.priorDays = counts;
        }
        const used = counts?.get(day) ?? 0;
        owner.daily = { day, remaining: Math.max(0, dailyMax - used) };
      }
      event.calendarAllowance = owner.daily;
    }
    if (state.rangePlan) {
      state.rangePlan.candidates.push(event);
      if (!state.rangePlan.quotas.has(allowance))
        state.rangePlan.quotas.set(allowance, allowance.remaining);
      if (event.calendarAllowance && !state.rangePlan.quotas.has(event.calendarAllowance))
        state.rangePlan.quotas.set(event.calendarAllowance, event.calendarAllowance.remaining);
      const shared = event.quota.shared;
      if (shared && event.at >= from) {
        const range = state.range!;
        if (shared.rangeWitness === undefined) {
          // Prove the count/range upper bound with actual opportunities. Each
          // member's own policy must admit its witness quantity against the
          // common history; an unseen member cannot inherit the first cap.
          const available = shared.rangeCapacity ??= allowance.remaining;
          const count = available === undefined ? undefined : range.maximum === undefined ? available :
            Math.min(available, rangeDoseCapacity(range.maximum, range));
          const upper = count === undefined ? undefined : Math.min(count * range.high, range.maximum ?? Infinity);
          const uniform = upper === undefined ? undefined : uniformRangeQuantity(available!, range, upper);
          const value = uniform?.count ? uniform.quantity / uniform.count : 0;
          const past = state.rangePlan.selected[state.rangePlan.selected.length - 1];
          const historyAfter = Math.max(prior[prior.length - 1] ?? -Infinity, past?.at ?? -Infinity);
          shared.rangeWitness = uniform && uniform.quantity >= upper! - 1e-9 &&
              (finiteCompletionCount(event.member.schedule?.recurrence) === undefined || uniform.count === available)
            ? { remaining: range.low === range.high ? 0 : uniform.count, quantity: value,
                maximum: upper!, historyAfter, after: historyAfter } : null;
        }
        const witness = shared.rangeWitness;
        if (witness && witness.remaining > 0) {
          const at = new Date(event.at), after = witness.after ?? -Infinity;
          const occurrence = policy.occurrence;
          const day = event.calendarAllowance;
          const used = day && witness.daily?.get(day) || 0;
          if ((!day || used < (state.rangePlan.quotas.get(day) ?? 0)) &&
              memberRange && rangeDoseFits(witness.quantity, memberRange) &&
              (memberRange.strictHigh ? witness.quantity < memberRange.high : witness.quantity <= memberRange.high) &&
              (quantityCaps ?? []).every(cap => {
                const since = quantityCapWindowStart(at, cap, zone);
                const fits = cap.strict ? witness.quantity < cap.max - 1e-10 : witness.quantity <= cap.max + 1e-9;
                const allFit = cap.strict ? witness.maximum < cap.max - 1e-10 : witness.maximum <= cap.max + 1e-9;
                return fits && (since >= after || allFit && since >= witness.historyAfter);
              }) &&
              (!occurrence || !Number.isFinite(after) ||
                (elapsedOccurrencePeriod(occurrence)
                  ? quantityCapWindowStart(at, occurrence, zone) >= after
                  : occurrenceCapBucketKey(at, occurrence, zone) !== occurrenceCapBucketKey(new Date(after), occurrence, zone)))) {
            if (day) (witness.daily ??= new Map()).set(day, used + 1);
            witness.after = event.at;
            witness.remaining--;
          }
        }
      }
    }
    if (allowance.remaining !== undefined && allowance.remaining <= 0 ||
        event.calendarAllowance?.remaining === 0) return false;
    const at = event.at;
    const quantity = memberRange?.low;
    if (memberRange && state.remainingQuantity !== undefined && at >= from &&
        !rangeDoseFits(state.remainingQuantity, memberRange)) return false;
    const occurrence = policy.occurrence;
    const rollingOccurrence = elapsedOccurrencePeriod(occurrence);
    const date = caps.length || occurrence ? new Date(at) : undefined;
    for (let index = 0; index < caps.length; index++) {
      const cap = caps[index],
        since = quantityCapWindowStart(date!, cap, zone);
      const times = cap === occurrence && policy.occurrenceTimes ? policy.occurrenceTimes : state.times;
      let head = heads[index];
      if (cap.periodUnit === DurationUnit.Month || cap.periodUnit === DurationUnit.Year) {
        // Clamping March 30/31 back into February can move this cutoff
        // backwards. Membership is reversible; elapsed-window heads remain
        // amortized O(1) and never pay a binary search.
        head = upperBoundTimestamp(times, since);
      } else {
        while (head < times.length && times[head] <= since) head++;
      }
      heads[index] = head;
      const previously = prior.length
        ? upperBoundTimestamp(prior, at) - upperBoundTimestamp(prior, since)
        : 0;
      if (memberRange && state.quantityPrefix && cap !== occurrence) {
        const used = state.quantityPrefix[state.times.length] - state.quantityPrefix[head] +
          previously * memberRange.high;
        const available = cap.max - used;
        if (cap.strict || memberRange.strictLow || memberRange.low === 0
          ? available <= memberRange.low + 1e-10 : available < memberRange.low - 1e-10) return false;
      } else if (times.length - head + previously >= cap.max) return false;
    }
    if (occurrence && !rollingOccurrence) {
      const bucket = occurrenceCapBucketKey(date!, occurrence, zone);
      if (policy.occurrenceKey !== bucket) {
        policy.occurrenceKey = bucket;
        policy.occurrenceUsed = 0;
      }
      // Recorded administrations reserve their whole civil occurrence bucket.
      // Nominal replay must not spend that allowance before the recorded clock.
      // Rolling quantity windows above continue to use actual timestamps.
      const supplied = policy.priorByBucket?.get(bucket);
      const past = supplied?.length ?? 0;
      if (policy.occurrenceUsed + past >= occurrence.max) return false;
    }
    if (allowance.remaining !== undefined) allowance.remaining--;
    if (event.calendarAllowance?.remaining !== undefined) event.calendarAllowance.remaining--;
    state.rangePlan?.selected.push(event);
    if (state.remainingQuantity !== undefined && at >= from) state.remainingQuantity -= quantity!;
    if (state.caps.length || state.memberCaps) {
      state.times.push(at);
      if (state.quantityPrefix) {
        state.quantityPrefix.push(state.quantityPrefix[state.quantityPrefix.length - 1] + quantity!);
      }
      // A later shared member may own a longer period than the current one.
      // Retain that finite group's one history for every supplied policy.
      if (!state.memberCaps && state.times.length > 256) {
        let trim = state.heads[0];
        for (let index = 0; index < state.heads.length; index++) {
          const cap = state.caps[index];
          // Later dates may reuse any part of the clamped target day.
          // Retire only history older than that day's boundary.
          const safeHead = cap.periodUnit === DurationUnit.Month || cap.periodUnit === DurationUnit.Year
            ? upperBoundTimestamp(state.times, quantityCapHistoryFloor(date!, cap, zone))
            : state.heads[index];
          if (safeHead < trim) trim = safeHead;
        }
        if (trim >= 128) {
          state.times.splice(0, trim);
          state.quantityPrefix?.splice(0, trim);
          for (let index = 0; index < state.heads.length; index++) state.heads[index] -= trim;
        }
      }
    }
    if (occurrence && !rollingOccurrence) policy.occurrenceUsed++;
    if (rollingOccurrence && policy.occurrenceTimes) policy.occurrenceTimes.push(at);
    const dated = event.quota.dated;
    if (dated && !event.quota.shared && !state.rangePlan && !memberRange) {
      // This independent fixed list has no other admissions or prior history.
      // Check actual candidate cutoffs, including month-end clamps. A rejected
      // start spends nothing, so the same ledger still governs the next one.
      // Settle at the last admission before queuing any later unrelated event.
      let last = at;
      while (last < dated.through && dated.next < dated.starts.length) {
        const next = new Date(occurrenceTime(dated.starts[dated.next]));
        if (!caps.some(cap => state.times.length >= cap.max &&
            state.times[state.times.length - cap.max] > quantityCapWindowStart(next, cap, zone))) break;
        last = next.getTime();
        dated.next++;
      }
      if (last === dated.through) dated.exhausted = true;
    }
    return true;
  };
  return Object.assign(accept, { wantsRangeCandidate(event: UncommittedCycleEvent): boolean {
    const state = ensureState(event);
    memberPolicy(event, state);
    return (state.rangePlan?.quotas.get(cycleCountAllowance(event.quota)) ?? 0) > 0 &&
      (event.quota.shared?.rangeWitness?.remaining !== 0 ||
        Boolean(state.memberCaps && event.quota.shared && state.memberCaps.size < event.quota.shared.members.length));
  }, finish(events: UncommittedCycleEvent[], from: number) {
    if (!hasRanges) return events;
    const selected = events.filter(event => !ledgers.get(event.quota.shared?.key ?? event.key)?.rangePlan && event.at >= from);
    for (const state of ledgers.values()) if (state.rangePlan)
      selected.push(...maximumTimedRangePlan(state.rangePlan, state.range!, prior, zone, from,
        state.mixedRangePolicy ? event => state.memberCaps!.get(event.key)!.range! : undefined,
        state.memberOccurrence ? state.memberCaps : undefined));
    selected.sort((a, b) => a.at - b.at || a.serial - b.serial);
    return selected;
  } });
}

function memberActualHistory(
  replay: Map<string, Map<number, number>>, key: string, prior: readonly number[]
): Map<number, number> {
  let unmatched = replay.get(key);
  if (!unmatched) {
    unmatched = new Map();
    for (const at of prior) unmatched.set(at, (unmatched.get(at) ?? 0) + 1);
    replay.set(key, unmatched);
  }
  return unmatched;
}
function claimActualHistory(unmatched: Map<number, number>, at: number): boolean {
  const count = unmatched.get(at);
  if (!count) return false;
  if (count === 1) unmatched.delete(at);
  else unmatched.set(at, count - 1);
  return true;
}
/** Supported overlapping treatment cycles require global chronological
 * acceptance. Source cycles are generated in ordinal order, but their
 * opportunities are queued until the next cycle's start proves that NO
 * later cycle can precede them. Shared rolling caps then see earlier
 * administrations before later ones. Scheduling and numeric supply both
 * consume this SAME event stream, without a second cap algorithm.
 *
 * This path is needed when overlapping capped cycles are possible. A
 * structural clipping proof keeps ordinary nonoverlapping cycles fast. */
function chronologicalRepeatedEvents(
  course: CanonicalCourse,
  options: NextDueDoseOptions,
  zone: string,
  until: Date | undefined,
  resultLimit: number,
  context?: MedicationContext,
  lifetimeUsage?: LifetimeCycleUsage,
  detail?: DetailedExecution, clippedSupply?: ClippedSupplyTransition
): UncommittedCycleEvent[] {
  const sharedGroup = !course.cycleInterval && course.stages.length === 1 && !hasRepeatedStep(course)
    ? course.stages[0].administrations[0]?.schedule?.recurrence?.sharedCount?.groupId : undefined;
  const sharedPriorCount = sharedGroup !== undefined && course.stages[0].administrations.every(
    member => member.schedule?.recurrence?.sharedCount?.groupId === sharedGroup) ? options.priorCount : undefined;
  const identifiedPriorCount = sharedPriorCount ?? singleCyclePriorCount(course, options.priorCount);
  if (options.priorCount !== undefined && options.priorCount > 0 && identifiedPriorCount === undefined)
    throw new MedicationQuantityCalculationError("repeated-course-history-needs-timestamps",
      "A prior count cannot identify which repeated phase or cycle was administered or when its rolling cap expires. Supply priorDoseTimes without priorCount for this course; its instructions and limits remain unchanged.");
  const from = coerceDate(options.from, "from"),
    anchor = options.orderedAt === undefined ? from : coerceDate(options.orderedAt, "orderedAt");
  // An internal cycle grid retains whether its opening came only from the query.
  if (options.orderedAt === undefined && (options as PhaseCountOptions).clinicalOpeningKnown !== false)
    options = { ...options, clinicalOpeningKnown: false } as PhaseCountOptions;
  const advance = durationStepper(course.cycleInterval, zone, anchor);
  if (course.cycleInterval && !advance)
    throw new MedicationQuantityCalculationError(
      "repeat-cycle-unresolved",
      "The supplied repeatCycle does not define a usable numeric interval."
    );
  const firstClock = getTimeParts(anchor, zone);
  const calendar = !!normalizedCalendarInterval(
    course.cycleInterval?.value,
    parseBoundsDurationUnit(course.cycleInterval)
  );
  const singleCycle = { ...course, cycleInterval: undefined };
  const cycleLead = absoluteEventCycleLead(course);
  type AdmissionBoundary = { at: number; serial: number; close: () => void };
  const queue = new ChronologicalQueue<UncommittedCycleEvent | AdmissionBoundary>();
  const results: UncommittedCycleEvent[] = [];
  const prior: number[] = [];
  for (const stamp of options.priorDoseTimes ?? []) prior.push(coerceDate(stamp, "priorDoseTimes").getTime());
  if (prior.length > 1) prior.sort((a, b) => a - b);
  let serial = 0;
  const actualReplay = prior.length ? new Map<string, Map<number, number>>() : undefined;
  const claimCycleActual = (
    key: string, member: CanonicalAdministration, quota: CycleEventQuota, at: number
  ): boolean => {
    const unmatched = memberActualHistory(actualReplay!, quota.shared?.key ?? key, prior);
    const maximum = (member as PrnCycleMember)[cycleDailyMaximum];
    if (maximum === undefined) return claimActualHistory(unmatched, at);
    const owner = cycleDailyAllowance(quota);
    const day = getLocalDayNumber(new Date(at), zone), used = owner.recordedDays?.get(day) ?? 0;
    if (used >= maximum || !claimActualHistory(unmatched, at)) return false;
    (owner.recordedDays ??= new Map()).set(day, used + 1);
    return true;
  };
  let explicitQuotas: Map<CycleEventQuota, number> | undefined;
  let explicitAllowanceDelta: Map<ReturnType<typeof cycleCountAllowance>, number> | undefined;
  const emit: EmitCycleOpportunity = (iso, key, member, quota, occurrence, visitIndex) => {
    if (quota.explicitEventStatus && !explicitQuotas?.has(quota))
      (explicitQuotas ??= new Map()).set(quota, 0);
    const at = iso === undefined ? undefined : Date.parse(iso);
    if (at !== undefined && !Number.isFinite(at)) return false;
    let queuedActual = false;
    if (actualReplay && quota.historyStart !== undefined) {
      const unmatched = memberActualHistory(actualReplay, quota.shared?.key ?? key, prior);
      for (const [recorded, count] of unmatched) {
        if (recorded < quota.historyStart || recorded >= from.getTime() ||
            quota.historyEnd !== undefined && recorded >= quota.historyEnd) continue;
        for (let index = 0; index < count; index++) (quota.recordedTimes ??= []).push(recorded);
      }
      // Select applicable history once per phase, never on every opportunity.
      quota.historyStart = undefined;
      quota.recordedIndex = 0;
    }
    if (quota.recordedTimes) {
      let available = cycleCountAllowance(quota).remaining ?? Infinity;
      while (available > 0 && quota.recordedIndex! < quota.recordedTimes.length) {
        const recorded = quota.recordedTimes[quota.recordedIndex!++];
        // Only queued records are guaranteed to be spent. A finite phase
        // may finish after one; leave its other candidates for the next phase.
        if (!claimCycleActual(key, member, quota, recorded)) continue;
        quota.hasActualHistory = true;
        if (quota.shared) quota.shared.hasActualHistory = true;
        available--;
        queue.push({ at: recorded, iso: formatZonedIso(new Date(recorded), zone),
          key, member, quota, recorded: true, serial: serial++ });
        // Deferred phases resume after the actual timestamp. Earlier unrecorded
        // PRN clocks did not happen and must not complete the phase or spend uses.
        queuedActual = true;
        if (quota.advance) return true;
      }
      quota.recordedTimes = undefined;
    }
    if (at !== undefined && iso !== undefined && (!until || at < until.getTime())) {
      const event: UncommittedCycleEvent = { at, iso, key, member, quota, serial: serial++ };
      if (occurrence) event.occurrence = occurrence;
      if (quota.hold) event.visitIndex = visitIndex;
      if (quota.calendarAllowances) event.calendarAllowance = quota.calendarAllowances.events.get(at);
      queue.push(event);
    }
    return queuedActual;
  };
  const quantityEstimation = (options as PhaseCountOptions).quantityEstimation === true;
  // A shared ledger needs quantity bounds from its first opportunity, even
  // when that opportunity is fixed and a later member has an authored range.
  // Fixed-only groups retain chronological supply; exact scalar quantities
  // still occupy their common quantity-cap ledger.
  let rangedSharedGroups: Set<string> | undefined;
  let quantitySharedGroups: Set<string> | undefined;
  let independentDatedSources: Set<CanonicalAdministration> | undefined;
  for (const stage of course.stages) for (const member of stage.administrations) {
    if (member.schedule?.explicitEvents?.length && hasPeriodLimits(member))
      (independentDatedSources ??= new Set()).add(member);
    const group = member.schedule?.recurrence?.sharedCount?.groupId;
    if (!group) continue;
    const ranged = hasAuthoredQuantityRange(member);
    if (ranged) (rangedSharedGroups ??= new Set()).add(group);
    // Count-only timestamps need no unit conversion. Quantity history is
    // required by a member's period cap or the group's ranged supply plan.
    if (hasPeriodLimits(member) || quantityEstimation && ranged)
      (quantitySharedGroups ??= new Set()).add(group);
  }
  if (independentDatedSources) {
    // A continuation can reuse an earlier rolling ledger without sharedCount.
    // Also leave independent stage cutovers to their authored boundary owner.
    const owners = new Map<number, CanonicalAdministration>();
    for (let index = 0; index < course.stages.length; index++) {
      const next = course.stages[index + 1];
      const cutover = next && (next.start ? !isPreviousPhaseAnchor(next.start.anchor)
        : next.administrations.some(member =>
          member.schedule?.recurrence?.calendarWindow?.start || member.schedule?.explicitEvents?.length));
      for (const member of course.stages[index].administrations) {
        if (cutover) independentDatedSources.delete(member);
        const id = member.sourceMember;
        if (id === undefined) continue;
        const previous = owners.get(id);
        if (previous) {
          independentDatedSources.delete(previous);
          independentDatedSources.delete(member);
        } else owners.set(id, member);
      }
    }
    options = { ...options, independentDatedSources } as PhaseCountOptions;
  }
  const accept = chronologicalCapAcceptor(prior, zone, context, !quantityEstimation, quantityEstimation,
    from.getTime(), undefined, lifetimeUsage, rangedSharedGroups, quantitySharedGroups);
  const drain = (before: number): void => {
    let next = queue.first();
    while (next && next.at < before) {
      const event = queue.pop()!;
      if ("close" in event) {
        event.close();
        next = queue.first();
        continue;
      }
      const allowance = cycleCountAllowance(event.quota);
      let rangeCandidate = false;
      if (event.quota.shared && allowance.remaining === 0) {
        rangeCandidate = quantityEstimation && accept.wantsRangeCandidate(event);
        if (!rangeCandidate) { next = queue.first(); continue; }
      }
      let actual = event.recorded === true;
      // Actual records are queued before coincident planned clocks. Stable
      // chronological order needs only the last recorded point, not a second
      // history set or another scan of the recorded administrations.
      if (!actual && (event.quota.shared ?? event.quota).lastRecordedAt === event.at) {
        event.quota.advance?.(event.at, false, false);
        next = queue.first();
        continue;
      }
      if (!actual && actualReplay && event.at < from.getTime() &&
          (allowance.remaining === undefined || allowance.remaining > 0)) {
        actual = claimCycleActual(event.key, event.member, event.quota, event.at);
      }
      // A recorded administration already occupies the rolling ledger. Its
      // matching replay spends its finite phase count, never another amount.
      // Earlier PRN opportunities are not evidence of administration.
      // A resolved phase with actual records follows the same policy as local
      // finite completion: replay those records, then offer its remaining uses
      // from the query. Nominal history must not spend the allowance again,
      // whether the record coincides with its planned clock or arrives later.
      // This also ensures a ranged plan first observes the quota after all
      // of this phase's actual history has drained.
      const eligibleOpportunity = event.at >= from.getTime() ||
        (!event.member.asNeeded && !(event.quota.shared ?? event.quota).hasActualHistory);
      // A selective hold is a condition too. Its rejected visits must not
      // renew the search allowance, or an open course never stops looking.
      let conditionEligible = true;
      if (!actual && eligibleOpportunity) {
        if (event.quota.advance)
          conditionEligible = conditionAllowsAdministration(getDosageCondition(event.member), options, event.iso);
        if (conditionEligible && event.member.conditionAllocationUnresolved)
          conditionEligible = allocationAllowsOccurrence(event.member, options, event.iso, !!quantityEstimation,
            event.quota.hold, detail, event.visitIndex);
      }
      const accepted = actual || eligibleOpportunity && conditionEligible && accept(event);
      if (actual) {
        (event.quota.shared ?? event.quota).lastRecordedAt = event.at;
        const dailyMax = (event.member as PrnCycleMember)[cycleDailyMaximum];
        if (dailyMax !== undefined) {
          const day = getLocalDayNumber(new Date(event.at), zone);
          const quota = cycleDailyAllowance(event.quota);
          if (quota.daily?.day !== day) quota.daily = { day, remaining: dailyMax };
          quota.daily.remaining = Math.max(0, quota.daily.remaining - 1);
        }
      }
      if (actual && identifiedPriorCount === undefined &&
          allowance.remaining !== undefined && allowance.remaining > 0) allowance.remaining--;
      if (event.quota.shared && allowance.remaining === 0) {
        rangeCandidate ||= quantityEstimation && accept.wantsRangeCandidate(event);
        if (!rangeCandidate) {
          for (const member of event.quota.shared.members) member.advance?.(event.at, true, true);
        } else event.quota.advance?.(event.at, false, conditionEligible);
      } else event.quota.advance?.(event.at, accepted, conditionEligible);
      if (accepted && event.at >= from.getTime()) {
        if (explicitQuotas) {
          const allowance = cycleCountAllowance(event.quota);
          const deltas = explicitAllowanceDelta ??= new Map();
          deltas.set(allowance, (deltas.get(allowance) ?? 0) + 1);
        }
        results.push(event);
        if (results.length >= resultLimit) return;
      }
      next = queue.first();
    }
  };
  // Without dated events, finite members own their complete windows. The
  // next prelude is needed only for an unbounded fence or another cycle.
  const openDeferredCycle = !until && !quantityEstimation
    ? deferredRepeatedCycleOpening(course, options, zone) : undefined;
  let cycleStart = anchor,
    cycleIndex = 0;
  while (
    cycleIndex < (advance ? Math.min(10000, positiveInteger(course.cycleCount) ?? Infinity) : 1) &&
    (!until || cycleStart.getTime() + cycleLead < until.getTime())
  ) {
    const next = advance?.(cycleStart);
    if (advance && (!next || next <= cycleStart)) break;
    const nextWithinQuery = !next || !until || next.getTime() + cycleLead < until.getTime();
    const opening = advance && nextWithinQuery ? openDeferredCycle?.(options, next!, cycleIndex) : undefined;
    const nextOptions = opening ? undefined : advance && nextWithinQuery
      ? advanceInitialStageCompletion(options, next!, course, cycleIndex) : options;
    const executionEnd = opening?.executionEnd ?? (next && repeatedCycleExecutionEnd(
      course, cycleIndex, next, zone, options, nextOptions ?? options, nextWithinQuery));
    const sourceClock = repeatedCycleWallClock(calendar, firstClock, cycleStart, zone);
    scheduleTreatmentRelativeCourse(
      singleCycle,
      {
        ...options,
        from: identifiedPriorCount !== undefined ? from : cycleLead ? new Date(cycleStart.getTime() + cycleLead) : cycleStart,
        orderedAt: cycleStart,
        priorCount: identifiedPriorCount,
        limit: 10000,
      },
      detail,
      executionEnd ?? undefined,
      cycleIndex,
      sourceClock,
      undefined,
      emit,
      context,
      from,
      until,
      opening?.resolveEnd, clippedSupply,
      (at, close) => {
        if (!until || at < until.getTime()) queue.push({ at, serial: serial++, close });
      }
    );
    drain(next ? next.getTime() + cycleLead : until?.getTime() ?? Number.POSITIVE_INFINITY);
    if (!next || results.length >= resultLimit) break;
    opening?.resolveEnd();
    cycleStart = next;
    options = opening?.nextOptions ?? nextOptions!;
    cycleIndex++;
  }
  if (results.length < resultLimit) drain(until?.getTime() ?? Number.POSITIVE_INFINITY);
  const selected = accept.finish(results, from.getTime());
  if (explicitQuotas) {
    for (const event of selected) {
      const allowance = cycleCountAllowance(event.quota);
      if (explicitAllowanceDelta?.has(allowance))
        explicitAllowanceDelta.set(allowance, explicitAllowanceDelta.get(allowance)! - 1);
    }
    // Past/recorded use is already spent. Replace only provisional future
    // admissions with the final range plan before deciding if a slot remains.
    for (const quota of explicitQuotas.keys()) {
      const allowance = cycleCountAllowance(quota);
      const difference = explicitAllowanceDelta?.get(allowance) ?? 0;
      if (quota.explicitEventStatus?.possible &&
          (allowance.remaining === undefined || allowance.remaining + difference > 0)) {
        // Supply measures the located events first, then judges the untimed visit.
        recordPartialSupply(quota.explicitEventStatus.unlocatedVisitDate,
          (options as PhaseCountOptions).shortfall);
      }
    }
  }
  return selected;
}

/** An untimed count can spend only one unambiguous cycle/member allowance. */
function singleCyclePriorCount(course: CanonicalCourse, count: number | undefined): number | undefined {
  if (count === undefined || course.cycleCount !== 1 || hasRepeatedStep(course)) return undefined;
  let members = 0;
  for (const stage of course.stages) {
    members += stage.administrations.length;
    if (members > 1) return undefined;
  }
  return members === 1 ? count : undefined;
}

function scheduleRepeatedCourse(
  course: CanonicalCourse,
  options: NextDueDoseOptions,
  timeZone: string,
  detail?: DetailedExecution
): Occurrence[] {
  const from = coerceDate(options.from, "from");
  const anchor = options.orderedAt === undefined ? from : coerceDate(options.orderedAt, "orderedAt");
  // Synthesizing orderedAt for a cycle cannot turn query fallback into a clinical origin.
  if (options.orderedAt === undefined && (options as PhaseCountOptions).clinicalOpeningKnown !== false)
    options = { ...options, clinicalOpeningKnown: false } as PhaseCountOptions;
  const advance = durationStepper(course.cycleInterval, timeZone, anchor);
  const firstClock = getTimeParts(anchor, timeZone);
  const calendarCycle = !!normalizedCalendarInterval(
    course.cycleInterval?.value,
    parseBoundsDurationUnit(course.cycleInterval)
  );
  if (!advance)
    throw new MedicationQuantityCalculationError(
      "repeat-cycle-unresolved",
      "The supplied repeatCycle does not define a usable numeric interval. Original recurrence is preserved; correct its unit or choose a duration before scheduling."
    );
  const limit = Math.floor(options.limit ?? 10);
  if (!Number.isFinite(limit) || limit <= 0) return [];
  const results: Occurrence[] = [];
  const singleCycle = { ...course, cycleInterval: undefined };
  const rollingUsage = hasRollingCycleLimit(singleCycle) ? new Map<string, string[]>() : undefined;
  if (hasSharedAdministrationCount(singleCycle) || rollingUsage && !definitelyNonOverlappingCycle(singleCycle, course.cycleInterval)) {
    // An elapsed phase can outlast a later civil cycle after a clock change,
    // even when the first cycle fits. Only structural clipping proves that
    // every cycle is disjoint; otherwise admit events in timestamp order.
    const events = chronologicalRepeatedEvents(course, options, timeZone, undefined, limit, undefined, undefined, detail);
    return events.map(event => event.occurrence ?? event.iso);
  }
  if (rollingUsage) options = withActualReplayHistory(options, from);
  const cyclePriorCount = singleCyclePriorCount(course, options.priorCount);
  const cycleLead = absoluteEventCycleLead(course);
  let cycleStart = anchor;
  let guard = 0;
  const historicalOrdinal = cycleOrdinalNearQuery(course.cycleInterval, anchor, from, timeZone);
  if (!(options as PhaseCountOptions).initialStageCompletion && !rollingUsage && historicalOrdinal > 0 && course.stages.length === 1 &&
      !course.stages[0].start && !course.stages[0].end) {
    const noOverlap = definitelyNonOverlappingCycle(singleCycle, course.cycleInterval);
    if (noOverlap) {
      const interval = normalizedCalendarInterval(
        course.cycleInterval?.value, parseBoundsDurationUnit(course.cycleInterval)
      );
      if (interval?.days) {
        cycleStart = addCalendarDaysAtClock(anchor, historicalOrdinal * interval.days, timeZone, firstClock) ?? anchor;
        guard = historicalOrdinal;
      } else if (interval?.months) {
        cycleStart = addCalendarMonths(anchor, historicalOrdinal * interval.months, timeZone, firstClock);
        guard = historicalOrdinal;
      } else {
        // Elapsed cycles need their exact authored period, never a quotient
        // derived from the calendar query distance.
        const unit = parseBoundsDurationUnit(course.cycleInterval);
        const value = course.cycleInterval?.value ?? 0;
        const span = unit === DurationUnit.Second ? value * 1000 :
          unit === DurationUnit.Minute ? value * 60000 :
          unit === DurationUnit.Hour ? value * 3600000 : 0;
        if (span > 0) {
          cycleStart = new Date(anchor.getTime() + historicalOrdinal * span);
          guard = historicalOrdinal;
        }
      }
    }
  }
  // The historical lookup horizon is independent of the requested output
  // count. One future result cannot cap a two-year course at 366 cycles.
  const maxCycles = Math.min(positiveInteger(course.cycleCount) ?? Infinity,
    Math.max(366, limit * 366, historicalOrdinal + 366));
  const openDeferredCycle = deferredRepeatedCycleOpening(course, options, timeZone);
  while (guard < maxCycles) {
    const cycleEnd = advance(cycleStart);
    if (!cycleEnd || cycleEnd <= cycleStart) break;
    const opening = openDeferredCycle?.(options, cycleEnd, guard);
    const nextOptions = opening ? undefined : advanceInitialStageCompletion(options, cycleEnd, course, guard);
    // A late query may need the unbounded current tail beyond the nominal
    // interval. Resolve its actual fence before using the horizon to skip it.
    if (from >= cycleEnd) opening?.resolveEnd();
    const executionEnd = opening?.executionEnd ?? repeatedCycleExecutionEnd(
      course, guard, cycleEnd, timeZone, options, nextOptions!);
    const sourceClock = repeatedCycleWallClock(calendarCycle, firstClock, cycleStart, timeZone);
    const actualStart = cycleLead ? new Date(cycleStart.getTime() + cycleLead) : cycleStart;
    const horizon = repeatedCourseHorizon(singleCycle, cycleStart, executionEnd, timeZone, sourceClock, options, guard);
    if (horizon > from || rollingUsage) {
      const candidates = scheduleTreatmentRelativeCourse(
        singleCycle,
        {
          ...options,
          // Earlier administrations are history for a rolling limit, not
          // results requested by the caller. Only capped courses do this.
          from: rollingUsage ? actualStart : from > actualStart ? from : actualStart,
          ...(rollingUsage ? { prnOpportunityFrom: from } : {}),
          orderedAt: cycleStart,
          priorCount: cyclePriorCount,
          limit: rollingUsage ? 10000 : limit,
        },
        detail,
        executionEnd,
        guard,
        sourceClock,
        rollingUsage,
        undefined,
        undefined,
        undefined,
        undefined,
        opening?.resolveEnd
      );
      if (rollingUsage) {
        for (const at of candidates) if (Date.parse(occurrenceTime(at)) >= from.getTime()) results.push(at);
      } else results.push(...candidates);
      // Keep multiplicity: two active cycle components at the same instant
      // are two administrations, not duplicate representation artifacts.
      results.sort((left, right) => Date.parse(occurrenceTime(left)) - Date.parse(occurrenceTime(right)));
      if (results.length > limit) results.length = limit;
    }
    if(rollingUsage)trimRollingCycleHistory(singleCycle,rollingUsage,cycleEnd,timeZone);
    cycleStart = cycleEnd;
    guard += 1;
    // A future cycle's absolute-event lead can precede its nominal start.
    // Stop only after every cycle that could improve the requested result ran.
    if (results.length === limit && cycleStart.getTime() + cycleLead > Date.parse(occurrenceTime(results[limit - 1]))) break;
    opening?.resolveEnd();
    options = opening?.nextOptions ?? nextOptions!;
  }
  return results;
}
/**
 * Produces the next dose timestamps in ascending order according to the
 * provided configuration and dosage metadata.
 */
/** A choice modifier changes execution, never the ability to parse/edit a SIG.
 * @param dosage A native R5/R6 administration component.
 * @returns Whether the original explicitly contains the choice marker.
 */
function hasAlternativeChoice(dosage: Pick<CanonicalAdministration, "choice" | "choiceIssue">): boolean {
  return Boolean(dosage.choice || dosage.choiceIssue);
}
/** Read mandatory membership while preserving malformed input for correction.
 * @param dosage An administration with an explicit choice modifier.
 */
function executionChoice(dosage: CanonicalAdministration) {
  const choice = getDosageAlternativeChoice(dosage);
  if (!choice && hasAlternativeChoice(dosage)) {
    throw new MedicationQuantityCalculationError(
      "invalid-alternative-choice",
      "An alternative-choice modifier has incomplete group/branch data. Edit or clear that choice on the affected dosage before calculating; the original instruction and all branches are retained."
    );
  }
  return choice;
}
/** A guard and its stated fallback are one choice that the reading itself
 * decides. Each member keeps its predicate, so every visit is still checked;
 * an unknown reading leaves the choice to the clinician.
 */
function guardDecidedChoices(
  members: readonly CanonicalAdministration[],
  options: NextDueDoseOptions,
  followed?: ReadonlySet<CanonicalAdministration>,
  stageOf?: ReadonlyMap<CanonicalAdministration, number>
): Set<string> | undefined {
  const evaluate = options.evaluateCondition;
  if (!evaluate) return undefined;
  const groups = new Map<string, CanonicalAdministration[]>();
  for (const member of members) {
    const choice = executionChoice(member);
    if (!choice) continue;
    const group = groups.get(choice.groupId);
    if (group) group.push(member);
    else groups.set(choice.groupId, [member]);
  }
  let decided: Set<string> | undefined;
  for (const [id, group] of groups) {
    if (options.alternativeChoices?.[id] || group.length !== 2) continue;
    const [first, second] = group;
    if (first.choice!.nested || second.choice!.nested ||
        first.choice!.branchId === second.choice!.branchId) continue;
    // The side that is never given cannot complete its own count or dates, so that phase needs a chosen branch.
    if (first.schedule?.explicitEvents?.length || second.schedule?.explicitEvents?.length) continue;
    if (finiteCompletionCount(first.schedule?.recurrence) !== undefined ||
        finiteCompletionCount(second.schedule?.recurrence) !== undefined) continue;
    // A later phase starts when the given side ends, so sides with different ends need a chosen branch too.
    const ends = (member: CanonicalAdministration) => {
      const repeat = member.schedule?.recurrence;
      return [repeat?.courseLength, repeat?.courseLengthRange, repeat?.calendarWindow, member.phaseStart, member.phaseEnd, member.phaseOrigin,
        member.phasePredecessors, member.delayMinutes, member.anchoredLength,
        // A branch in its own phase still takes that phase's time when it is not given.
        stageOf?.get(member)];
    };
    if (followed?.has(first) && !equalStructuredValues(ends(first), ends(second))) continue;
    const a = first.predicate, b = second.predicate;
    if (!a || !b) continue;
    const guard = b.kind === "not" && equalStructuredValues(b.condition, a) ? a
      : a.kind === "not" && equalStructuredValues(a.condition, b) ? b : undefined;
    if (!guard) continue;
    const start = options.from ?? options.orderedAt;
    const at = start instanceof Date ? start.toISOString() : String(start ?? "");
    if (evaluate(guard, at) !== undefined) (decided ??= new Set()).add(id);
  }
  return decided;
}

/** Resolve outer groups before considering choices in their selected branches.
 * Returned members retain identity; the course owner removes resolved markers.
 */
function selectedAlternativeMembers<T extends CanonicalAdministration>(
  members: readonly T[],
  options: NextDueDoseOptions,
  followed?: ReadonlySet<CanonicalAdministration>,
  stageOf?: ReadonlyMap<CanonicalAdministration, number>
): T[] {
  if (!members.some(hasAlternativeChoice)) return [...members];
  // A group can appear both on its own and under another selected plan.
  // Index each reachable membership, stopping at the first inactive parent.
  const groups = new Map<string, Set<string>>();
  const active: T[] = [];
  const decided = guardDecidedChoices(members, options, followed, stageOf);
  for (const member of members) {
    let choice = executionChoice(member);
    if (choice && decided?.has(choice.groupId)) choice = undefined;
    while (choice) {
      let branches = groups.get(choice.groupId);
      if (!branches) groups.set(choice.groupId, branches = new Set());
      branches.add(choice.branchId);
      if (options.alternativeChoices?.[choice.groupId] !== choice.branchId) break;
      choice = choice.nested;
    }
    if (!choice) active.push(member);
  }
  for (const [group, branches] of groups) {
    const selected = options.alternativeChoices?.[group];
    if (!selected || !branches.has(selected)) {
      const code = selected ? "unknown-alternative-branch" : "alternative-choice-required";
      throw new MedicationQuantityCalculationError(
        code,
        "Choose one branch for '" + group + "' using alternativeChoices['" + group + "']: " +
          [...branches].join(", ") + ". The alternatives remain editable; both are never administered or summed together."
      );
    }
  }
  return active;
}
/** A scalar member can know its own path, but not its sibling branch IDs. */
function selectedAlternativeMembership(
  choice: CanonicalChoice,
  options: NextDueDoseOptions,
  operation: "scheduling" | "calculating supply"
): boolean {
  for (let membership: CanonicalChoice | undefined = choice; membership; membership = membership.nested) {
    const selected = options.alternativeChoices?.[membership.groupId];
    if (!selected) {
      throw new MedicationQuantityCalculationError(
        "alternative-choice-required",
        "Select a branch for '" + membership.groupId + "' in alternativeChoices before " + operation +
          ". This dosage is '" + membership.branchId + "'; all alternatives remain editable."
      );
    }
    if (selected !== membership.branchId) return false;
  }
  return true;
}
/** Keep exact step timing while choosing one branch in a whole course.
 * @param course Native R6 course whose modifier fields survived R5/R6 lowering.
 * @param options Clinician-selected branch ids.
 */
// Private execution-only identity. A choice carried into a titration
// keeps its cadence, while the new count determines the phase boundary.
const retainedChoice = Symbol("retainedChoice");
const countedChoice = Symbol("countedChoice");
const sharedPosition = Symbol("sharedPosition");
/** This query's copies of predicates whose answer selects one side of a choice. */
const decidedGuards = new WeakSet<object>();
type CompletionPath = CanonicalChoice | typeof sharedPosition;
type SelectedAdministration = CanonicalAdministration & {
  [retainedChoice]?: CompletionPath;
  [countedChoice]?: CompletionPath;
};

// A dose at a standing clock can be common to every alternative. It can
// define the titration end only when the same unbranched position was
// present in the preceding stage. A new or independently timed track cannot.
function commonPositionClock(member: CanonicalAdministration): string | undefined {
  const repeat = member.schedule?.recurrence;
  return !member.choice && !member.phaseStart && !member.phaseOrigin && !member.phasePredecessors?.length &&
    !member.asNeeded && !repeat?.calendarWindow?.start && !member.schedule?.explicitEvents?.length &&
    repeat?.clocks?.length === 1 && !repeat.anchors?.length
    ? normalizeClock(repeat.clocks[0]) : undefined;
}

/** An unqualified clock repeats daily. More specific calendar selections
 * cannot inherit a counted completion from a different set of days. */
function sameScalarSet<T>(left: readonly T[] | undefined, right: readonly T[] | undefined): boolean {
  if (!left?.length && !right?.length) return true;
  if (!left?.length || !right?.length) return false;
  const a = new Set(left), b = new Set(right);
  if (a.size !== b.size) return false;
  for (const item of a) if (!b.has(item)) return false;
  return true;
}

function samePositionCalendar(left: CanonicalAdministration, right: CanonicalAdministration): boolean {
  const a = left.schedule?.recurrence, b = right.schedule?.recurrence;
  return (a?.period ?? 1) === (b?.period ?? 1) && (a?.periodUnit ?? "d") === (b?.periodUnit ?? "d") &&
    a?.periodMax === b?.periodMax && a?.weekdayOrdinal === b?.weekdayOrdinal &&
    sameScalarSet(a?.dayOfWeek, b?.dayOfWeek) && sameScalarSet(a?.monthDays, b?.monthDays) &&
    sameScalarSet(left.excludedWeekdays, right.excludedWeekdays) &&
    sameScalarSet(left.excludedDates, right.excludedDates) &&
    equalStructuredValues(left.calendarPredicate, right.calendarPredicate);
}

function sameChoicePath(a: CanonicalChoice | undefined, b: CanonicalChoice | undefined): boolean {
  while (a && b) {
    if (a.groupId !== b.groupId || a.branchId !== b.branchId) return false;
    a = a.nested;
    b = b.nested;
  }
  return !a && !b;
}

function selectedAlternativeCourse(
  course: CanonicalCourse, options: NextDueDoseOptions, detail?: DetailedExecution
): CanonicalCourse {
  // Ordinary courses stay allocation-free; only an explicit modifier needs
  // group selection. Flatten once, not by repeated growing-array copying.
  if (!course.stages.some((step) => step.administrations.some(hasAlternativeChoice))) return course;
  const members: CanonicalCourse["stages"][number]["administrations"] = [];
  for (const step of course.stages) members.push(...step.administrations);
  // Validate each active group across the whole course before filtering.
  // A repeated phase is followed by its own next repetition.
  const followed = new Set<CanonicalAdministration>(), stageOf = new Map<CanonicalAdministration, number>();
  course.stages.forEach((step, stage) => {
    const continues = stage < course.stages.length - 1 || (step.count ?? 1) > 1 || step.countUnresolved;
    for (const member of step.administrations) {
      stageOf.set(member, stage);
      if (continues) followed.add(member);
    }
  });
  const predecessors = new Set<number>();
  for (const member of members) for (const id of member.phasePredecessors ?? []) predecessors.add(id);
  for (const member of members) if (member.sourceMember !== undefined && predecessors.has(member.sourceMember)) followed.add(member);
  const selected = new Set(selectedAlternativeMembers(members, options, followed, stageOf));
  const retainedSourceMembers = new Set<number>();
  for (const member of selected) if (member.sourceMember !== undefined)
    retainedSourceMembers.add(member.sourceMember);
  const discardedMembers = new Set<number>();
  for (const member of members) {
    if (!selected.has(member) && member.sourceMember !== undefined &&
        !retainedSourceMembers.has(member.sourceMember)) discardedMembers.add(member.sourceMember);
  }
  return {
    ...course,
    instruction: undefined,
    stages: course.stages
      .map((step, index) => ({
        ...step,
        administrations: step.administrations
          .filter(component => selected.has(component))
          .map((component) => {
            // Common successors wait only for retained branches. Remove only
            // known discarded identities, preserving every other dependency.
            const predecessors = component.phasePredecessors;
            const selectedPredecessors = predecessors?.filter(id => !discardedMembers.has(id));
            const resolvedChoice = hasAlternativeChoice(component);
            const changedPredecessors = selectedPredecessors?.length !== predecessors?.length;
            const previous = index > 0 && !step.end ? course.stages[index - 1].administrations : undefined;
            const counted = previous && finiteCompletionCount(component.schedule?.recurrence) !== undefined;
            const clock = counted ? commonPositionClock(component) : undefined;
            const shared = clock !== undefined && previous?.some(prior =>
              selected.has(prior) && commonPositionClock(prior) === clock &&
              samePositionCalendar(prior, component) &&
              prior.targetCount === component.targetCount &&
              equalStructuredValues(prior.target, component.target) &&
              equalStructuredValues(prior.siteReference, component.siteReference) &&
              equalStructuredValues(prior.siteSpatialRelation, component.siteSpatialRelation));
            if (!resolvedChoice && !changedPredecessors && !shared) return component;
            const resolved: SelectedAdministration = {
              ...component,
              ...(resolvedChoice ? { choice: undefined, choiceIssue: undefined } : {}),
              ...(changedPredecessors ? { phasePredecessors: selectedPredecessors } : {}),
            };
            const choice = component.choice;
            if (choice && component.predicate && !options.alternativeChoices?.[choice.groupId])
              decidedGuards.add(resolved.predicate = { ...component.predicate });
            if (shared) resolved[countedChoice] = sharedPosition;
            else if (choice && counted) resolved[countedChoice] = choice;
            else if (choice && previous && !hasDeclaredAdministrationCompletion(component) &&
                !component.phaseStart && !component.phaseOrigin && !component.phasePredecessors?.length &&
                previous.some(prior => selected.has(prior) && sameChoicePath(prior.choice, choice))) {
              // A count explicitly attached to this path takes precedence.
              resolved[retainedChoice] = step.administrations.some(sibling => selected.has(sibling) &&
                sameChoicePath(sibling.choice, choice) && finiteCompletionCount(sibling.schedule?.recurrence) !== undefined)
                ? choice : sharedPosition;
            }
            if (detail) detail.owners.set(resolved, dueOwner(detail, component));
            return resolved;
          }),
      }))
      // Authored empty stages retain their timed pause. Only selection itself
      // can remove a formerly populated stage from the chosen branch.
      .filter((step, index) => step.administrations.length > 0 || course.stages[index].administrations.length === 0),
  };
}
/**
 * Interpret R6 Timing.repeat interlacing offsets for numeric execution only.
 * The authored R6/R5 course remains untouched and editable. The ordinary
 * no-offset route returns by reference, without an extra grammar/validation
 * pass. A single active-window track can use the existing repeat-cycle,
 * relative-step and per-period schedulers without another cadence algorithm.
 * Complex overlapping tracks remain non-executable instead of silently
 * administering outside their explicitly prescribed active window.
 */
function executionCourseWithPeriodOffsets(course: CanonicalCourse, detail?: DetailedExecution): CanonicalCourse {
  const step = course.stages[0];
  const one =
    course.stages.length === 1 && step?.administrations.length === 1 ? step.administrations[0] : undefined;
  const repeat = one?.schedule?.recurrence;
  if (!repeat?.startOffset && !repeat?.endOffset) {
    if (
      one ||
      !course.stages.some((item) =>
        item.administrations.some(
          (component) =>
            component.schedule?.recurrence?.startOffset || component.schedule?.recurrence?.endOffset
        )
      )
    ) {
      return course;
    }
    throw new MedicationQuantityCalculationError(
      "unsupported-r6-period-offset",
      "Interlaced R6 offsets in multiple components or steps cannot be executed reliably; the complete prescription remains editable."
    );
  }
  const fail = (): never => {
    throw new MedicationQuantityCalculationError(
      "unsupported-r6-period-offset",
      "R6 period offsets need a finite day/week cycle with exact active days; the original timing remains available for clinician review."
    );
  };
  if (
    !one ||
    !repeat ||
    step.start ||
    step.end ||
    repeat.frequency === undefined ||
    !Number.isInteger(repeat.frequency) ||
    repeat.frequency <= 1 ||
    repeat.period === undefined ||
    repeat.frequencyMax !== undefined ||
    repeat.periodMax !== undefined ||
    repeat.calendarWindow ||
    repeat.courseLength ||
    repeat.courseLengthRange ||
    repeat.count !== undefined ||
    repeat.countMax !== undefined
  )
    return fail();
  const periodUnit = repeat.periodUnit;
  const periodDays =
    periodUnit === DurationUnit.Day
      ? repeat.period
      : periodUnit === DurationUnit.Week
      ? repeat.period * 7
      : undefined;
  const offsetDays = (quantity: CanonicalMeasure | undefined): number | undefined => {
    if (!quantity) return 0;
    const unit = parseBoundsDurationUnit(quantity);
    // An approximate offset has a usable nominal day. An inequality does
    // not identify one start/rest boundary; never silently make it exact.
    const operator = getQuantityComparator(quantity);
    if ((operator && operator !== "~") || quantity.value === undefined) return undefined;
    return unit === DurationUnit.Day
      ? quantity.value
      : unit === DurationUnit.Week
      ? quantity.value * 7
      : undefined;
  };
  const startDays = offsetDays(repeat.startOffset);
  const endDays = offsetDays(repeat.endOffset);
  const activeDays =
    periodDays !== undefined && startDays !== undefined && endDays !== undefined
      ? periodDays - startDays - endDays
      : undefined;
  const cycleDays = course.cycleInterval ? offsetDays(course.cycleInterval) : periodDays;
  if (
    periodDays === undefined ||
    startDays === undefined ||
    endDays === undefined ||
    activeDays === undefined ||
    cycleDays !== periodDays ||
    !Number.isInteger(periodDays) ||
    !Number.isInteger(startDays) ||
    !Number.isInteger(endDays) ||
    !Number.isInteger(activeDays) ||
    activeDays <= 0 ||
    startDays < 0 ||
    endDays < 0
  )
    return fail();
  const relativeDay = (value: number): CanonicalBoundary => ({
    anchor: "treatment-start",
    displacement: { value, unit: "d", code: "d" },
  });
  const { startOffset: _startOffset, endOffset: _endOffset, ...schedule } = repeat;
  // The existing weekly day-filtered scheduler owns weekday eligibility.
  // Replacing its week with a shorter day period would dispatch to the
  // frequency distributor, which does not apply dayOfWeek restrictions.
  const weekdayFiltered = Boolean(repeat.dayOfWeek?.length);
  if (
    weekdayFiltered &&
    (repeat.periodUnit !== DurationUnit.Week ||
      repeat.period !== 1 ||
      repeat.frequency !== repeat.dayOfWeek?.length ||
      repeat.anchors?.length ||
      repeat.clocks?.length)
  )
    return fail();
  const cadence = weekdayFiltered
    ? schedule
    : {
        ...schedule,
        frequency: repeat.frequency,
        period: activeDays,
        periodUnit: DurationUnit.Day,
      };
  const execution = { ...one, schedule: { ...one.schedule, recurrence: cadence } };
  if (detail) detail.owners.set(execution, dueOwner(detail, one));
  return {
    ...course,
    cycleInterval: course.cycleInterval ?? { value: periodDays, unit: "d", code: "d" },
    stages: [
      {
        ...step,
        start: relativeDay(startDays),
        end: relativeDay(periodDays - endDays),
        administrations: [execution],
      },
    ],
  };
}
/** Internal phase execution must distinguish recurrence origin from first
 * eligible administration. This never becomes public options or FHIR state. */
type PhaseCountOptions = NextDueDoseOptions & {
  countEligibilityStart?: Date;
  /** A query-fallback phase cannot locate a new delayed count's first point. */
  clinicalOpeningKnown?: false;
  unlocatedVisitDate?: true;
  shortfall?: SupplyShortfall;
  /** Dated rolling sources whose key belongs to just one course member. */
  independentDatedSources?: ReadonlySet<CanonicalAdministration>;
  /** An independent view retains its original first stage's predecessor. */
  initialStageCompletion?: AcceptedStageCompletion;
  initialStageClock?: TreatmentWallClock;
  /** Reuse the owned boundary or persistent interval stepper, without replay. */
  advanceInitialStageCompletion?: (initial: AcceptedStageCompletion, anchor: Date) => AcceptedStageCompletion;
  /** Resolved event source-day cadence, separate from the finite duration origin. */
  clockOrigin?: Date;
  /** Cadence origin when no order time is known. It does not limit admission. */
  cadenceOrigin?: Date;
  /** The clock walker supplies its resolved slots before any selective admission. */
  hold?: SelectiveHold;
  /** Actual structural opening, independent of the nominal cadence anchor. */
  eligibleFrom?: Date;
  /** Already-resolved exclusive actual end of the enclosing phase. */
  eligibleUntil?: Date;
  /** Existing calendar and clinical eligibility, checked before a recurring allowance is spent. */
  calendarEligibility?: (date: Date) => boolean;
  /** Pure date exclusions can rule out uncertain events without evaluating
   * time-specific conditions or spending caps at speculative timestamps. */
  explicitEventDateEligibility?: Pick<ExplicitEventStatus, "eligibleDate" | "eligibleDateOffsetMs">;
  /** Ranged supply chooses quantities and recurring frequency together. The clock walk owns these period identities. */
  deferredCalendarAllowances?: CalendarFrequencyAllowances;
  /** Original query floor for PRN and actual-history phase replay. */
  prnOpportunityFrom?: Date;
  /** Actual doses already owned by history, excluded before nominal replay admission. */
  countedActualTimes?: ReadonlySet<number>;
  /** Exclusive query cutoff for counting. It never changes the prescription. */
  queryEnd?: Date;
  /** Numeric supply has an explanation field for retained unevaluated caps. */
  quantityEstimation?: true;
  /** A finite supply query needs completion only while it can affect that query.
   * This search fence never becomes an authored end or a completion point. */
  completionSearchEnd?: Date;
  /** Boundary probes need candidates, not query-level incomplete-timing diagnostics. */
  candidateOnly?: true;
  /** These visits complete a phase, so supply cannot assume that a selective hold allowed them. */
  provesCompletion?: true;
  /** Completion/range callers decide completeness after their own count admission. */
  explicitEventStatus?: ExplicitEventStatus;
  /** Only rounded course supply collects one remaining ceiling per contributing member. */
  roundingLimits?: Map<string, { remaining: number | undefined; unit: CanonicalMeasure | undefined }>;
};
/** Stop a scalar clock walk as soon as its requested doses have been
 * admitted. A calendar allowance may already have checked the condition. */
interface GuardedClockAdmission {
  accepts: (at: string) => boolean;
  limit: number;
  handled: boolean;
}

/** A supplied evaluator owns this candidate's clinical condition. Missing
 * evaluators retain the public opportunity-only scheduling contract. */
function conditionAllowsAdministration(
  condition: CanonicalAdministration["predicate"], options: NextDueDoseOptions, at: string
): boolean {
  if (!condition || !options.evaluateCondition) return true;
  const answer = options.evaluateCondition(condition, at);
  // Neither side of a guarded choice can be ruled out at this visit.
  if (answer === undefined && decidedGuards.has(condition) && requiresCompleteSupplyTiming(options))
    throw new MedicationQuantityCalculationError(
      "alternative-choice-required",
      "The condition that selects between these alternatives is unknown at " + at +
        ". Supply its answer or choose one branch using alternativeChoices."
    );
  return !!answer;
}
function requiresCompleteSupplyTiming(options: NextDueDoseOptions): boolean {
  const phase = options as PhaseCountOptions;
  return phase.quantityEstimation === true && !phase.candidateOnly;
}
/** Nonoverlapping cycle replay has at most one opportunity per member at
 * an instant. Reuse the scalar pre-admission filter; overlapping cycles keep
 * their identity-aware chronological ledger and distinct coincident doses. */
function withActualReplayHistory<T extends NextDueDoseOptions>(options: T, before: Date): T {
  if (!options.priorDoseTimes?.length) return options;
  const actual = new Set<number>(), cutoff = before.getTime();
  for (const stamp of options.priorDoseTimes) {
    const at = coerceDate(stamp, "priorDoseTimes").getTime();
    if (at < cutoff) actual.add(at);
  }
  return actual.size ? { ...options, countedActualTimes: actual } : options;
}
/** Recorded use replaces nominal history only within its resolved member
 * window. Other cycles still infer their own unrecorded opportunities. */
function phaseReplayFrom(
  member: CanonicalAdministration, options: NextDueDoseOptions,
  start: number, end?: number
): Date | undefined {
  const phase = options as PhaseCountOptions;
  if (!phase.prnOpportunityFrom) return undefined;
  if (member.asNeeded) return phase.prnOpportunityFrom;
  for (const at of phase.countedActualTimes ?? [])
    if (at >= start && (end === undefined || at < end)) return phase.prnOpportunityFrom;
  return undefined;
}
function unrecordedCountCandidates<T extends Occurrence>(candidates: T[], options: NextDueDoseOptions): T[] {
  const recorded = (options as PhaseCountOptions).countedActualTimes;
  return recorded ? candidates.filter(iso => !recorded.has(Date.parse(occurrenceTime(iso)))) : candidates;
}
/** A relationship or relative window needs the shared course resolver. */
function administrationRequiresCourseContext(one: CanonicalAdministration): boolean {
  return Boolean(one.phaseOrigin || one.phaseStart || one.phaseEnd || one.phaseOriginIssue ||
    one.phasePredecessors?.length || one.schedule?.recurrence?.sharedCount || one.schedule?.recurrence?.startOffset || one.schedule?.recurrence?.endOffset);
}

/** A single administration with no course relationship has scalar semantics,
 * including its authored window and order bound. Scheduling and supply use
 * this same shape proof; no phase planner is needed for a wire wrapper. */
function scalarCourseAdministration(course: CanonicalCourse): CanonicalAdministration | undefined {
  if (course.cycleInterval || course.trackCycles?.length || course.stages.length !== 1) return undefined;
  const stage = course.stages[0];
  if (stage.administrations.length !== 1 || (stage.count !== undefined && stage.count !== 1) ||
      stage.start || stage.end) return undefined;
  const single = stage.administrations[0];
  return administrationRequiresCourseContext(single) || hasAlternativeChoice(single) ? undefined : single;
}
/** A moved finite count must satisfy its date selection at the new origin. */
function requiresPreludeCalendarAdmission(administration: CanonicalAdministration): boolean {
  const repeat = administration.schedule?.recurrence;
  return finiteCompletionCount(repeat) !== undefined && Boolean(
    repeat?.dayOfWeek?.length || repeat && getTimingMonthDays(repeat)?.length ||
    administration.excludedWeekdays?.length || administration.excludedDates?.length ||
    administration.calendarPredicate || getCycleDayConstraint(administration));
}
/** Project an already-admitted point through the existing cadence proof. */
function independentPreludePointProjection(
  members: ReadonlyArray<ResolvedAdministrationWindow>, start: Date,
  completion: AcceptedStageCompletion, zone: string, config: NextDueDoseConfig
): ((origin: Date) => AcceptedStageCompletion | undefined) | undefined {
  if (!completion.point) return undefined;
  let basis: "civil" | "elapsed" | undefined;
  let usesOriginClock = true;
  for (const member of members) {
    const dosage = member.administration;
    const cadence = executionRecurrence(dosage, config);
    // Only a common, resolved cadence can position this accepted point.
    // Absolute events and independently anchored members keep their owner.
    if (!member.completionPoint || member.recurrenceOrigin.getTime() !== start.getTime() ||
        requiresPreludeCalendarAdmission(dosage) ||
        dosage.schedule?.explicitEvents?.length || cadence?.calendarWindow?.start ||
        !cadence || isWakingHoursInterval(cadence) || arrayIncludes(cadence.anchors ?? [], TimingEvent.Immediate) ||
        (cadence.clocks?.length ?? 0) + (cadence.anchors?.length ?? 0) > 1) { basis = undefined; break; }
    const calendar = normalizedCalendarInterval(cadence.period, cadence.periodUnit);
    const owned = calendar?.days !== undefined || !cadence.period && Boolean(cadence.clocks?.length || cadence.anchors?.length)
      ? "civil" : usesIntervalCadence(cadence) && !calendar && !cadence.clocks?.length && !cadence.anchors?.length &&
        cadence.periodUnit !== DurationUnit.Month && cadence.periodUnit !== DurationUnit.Year ? "elapsed" : undefined;
    if (!owned || basis && basis !== owned) { basis = undefined; break; }
    basis = owned;
    if (cadence.clocks?.length || cadence.anchors?.length || !usesIntervalCadence(cadence)) usesOriginClock = false;
  }
  if (!basis) return undefined;
  // Clockless civil intervals retain their recurrence-origin clock;
  // a gap-adjusted accepted point cannot redefine that clock.
  const point = completion.point, clock = getTimeParts(usesOriginClock ? start : point, zone);
  const distance = basis === "civil" ? getLocalDayNumber(point, zone) - getLocalDayNumber(start, zone)
    : point.getTime() - start.getTime();
  const exclusive = completion.end.getTime() - point.getTime();
  const startSameDay = basis === "civil" && !usesOriginClock ? addCalendarDaysAtClock(start, 0, zone, clock) : undefined;
  const startKeptClock = Boolean(startSameDay && start.getTime() <= startSameDay.getTime());
  return origin => {
    if (startSameDay) {
      const originSameDay = addCalendarDaysAtClock(origin, 0, zone, clock);
      if (originSameDay && (origin.getTime() <= originSameDay.getTime()) !== startKeptClock) return undefined;
    }
    const moved = basis === "civil" ? addCalendarDaysAtClock(origin, distance, zone, clock)
      : new Date(origin.getTime() + distance);
    if (!moved) throw new MedicationQuantityCalculationError("repeat-cycle-unresolved", "The preceding count completion cannot be resolved for this cycle.");
    return { point: moved, end: new Date(moved.getTime() + exclusive) };
  };
}
/** The existing per-track interval fallback consumes the CURRENT admitted
 * endpoint. Calendar clamping cannot be reconstructed from a mixed maximum. */
function advancePreludeInterval(
  first: AcceptedStageCompletion, current: AcceptedStageCompletion,
  interval: CanonicalMeasure | undefined, zone: string, clock?: TreatmentWallClock
): AcceptedStageCompletion {
  let steps = current.intervalSteps;
  if (!steps) {
    const stepEnd = durationStepper(interval, zone, first.end, "recurrence", first.point ? undefined : clock);
    const stepPoint = first.point ? durationStepper(interval, zone, first.point) : undefined;
    if (!stepEnd || first.point && !stepPoint)
      throw new MedicationQuantityCalculationError("repeat-cycle-unresolved", "The track opening cannot advance by its authored cycle interval.");
    steps = { end: stepEnd, point: stepPoint ?? undefined };
  }
  const end = steps.end(current.end), point = current.point ? steps.point!(current.point) : undefined;
  if (!end || current.point && !point)
    throw new MedicationQuantityCalculationError("repeat-cycle-unresolved", "The track opening cannot advance by its authored cycle interval.");
  return { end, point: point ?? undefined, intervalSteps: steps, clinicalEndKnown: current.clinicalEndKnown };
}
/** Resolve an omitted leading stage once before projecting independent tracks.
 * Its administrations remain in their own view, never in the repeated track. */
function independentExecutionTracks<T extends NextDueDoseOptions>(course: CanonicalCourse, options: T):
  Array<{ course: CanonicalCourse; options: T }> | undefined {
  if (!course.trackCycles?.length) return undefined;
  const firstStages: number[] = [];
  const tracks = independentTrackCourses(course, firstStages)!;
  const needed = new Set<number>();
  let lastNeededStage = 0;
  for (let index = 0; index < tracks.length; index++) {
    const stage = tracks[index].stages[0];
    if (firstStages[index] > 0 && (stage.start ? isPreviousPhaseAnchor(stage.start.anchor)
      : stage.administrations.some(member => !member.phaseOrigin &&
        (!member.phaseStart || isPreviousPhaseAnchor(member.phaseStart.anchor)) &&
        !member.schedule?.recurrence?.calendarWindow?.start))) {
      needed.add(firstStages[index]);
      lastNeededStage = firstStages[index];
    }
  }
  type Prelude = AcceptedStageCompletion & {
    clock?: TreatmentWallClock;
    originResolved: boolean;
    resolve: (anchor: Date, current: AcceptedStageCompletion, interval: CanonicalMeasure | undefined,
      repetitionContext?: boolean) => AcceptedStageCompletion;
  };
  const completions = new Map<number, Prelude>();
  const zone = options.timeZone ?? options.config?.timeZone;
  if (needed.size) {
    if (!zone) throw new MedicationQuantityCalculationError("time-zone-required",
      "Provide timeZone to resolve the preceding treatment stage.");
    const anchor = coerceDate(options.orderedAt ?? options.from, options.orderedAt === undefined ? "from" : "orderedAt");
    const rootClock = getTimeParts(anchor, zone);
    let preludeConfig: NextDueDoseConfig | undefined;
    let previous: Prelude | undefined, previousIndex = -1;
    for (const { index, stage, window, repetition, nextStageIndex } of
        treatmentStepWindows(course, anchor, zone, undefined, options, false, undefined, undefined, lastNeededStage, undefined, undefined, true)) {
      if (needed.has(index)) {
        if (!previous) break;
        completions.set(index, previous);
        if (completions.size === needed.size) break;
      }
      const predecessor = previous;
      const priorResolved = Boolean(predecessor?.originResolved);
      const repeated = previousIndex === index;
      const sourceStart = !repeated && stage.start;
      const startFrom = sourceStart && (!isPreviousPhaseAnchor(sourceStart.anchor) || priorResolved)
        ? (at: Date, preceding?: AcceptedStageCompletion) => isPreviousPhaseAnchor(sourceStart.anchor)
          ? previousPhaseInstant(sourceStart, preceding!.end, zone)
          : treatmentRelativeInstant(sourceStart, at, zone, rootClock)
        : priorResolved ? (_at: Date, preceding?: AcceptedStageCompletion) => preceding!.point ?? preceding!.end
          : window.start.getTime() === anchor.getTime() ? (at: Date) => at : undefined;
      let ordinary: ((at: Date, preceding?: AcceptedStageCompletion) => AcceptedStageCompletion | undefined) | undefined;
      if (window.end && window.completionPoint && startFrom?.(anchor, predecessor)?.getTime() === window.start.getTime()) {
        const point = independentPreludePointProjection(window.administrations, window.start,
          { end: window.end, point: window.completionPoint }, zone,
          preludeConfig ??= resolveExecutionConfig(options, zone));
        if (point) ordinary = (at, preceding) => point(startFrom!(at, preceding)!);
      } else if (window.end && !window.completionPoint) {
        const sourceEnd = !repeated && stage.end;
        const endFrom = sourceEnd && (!isPreviousPhaseAnchor(sourceEnd.anchor) || priorResolved)
          ? (at: Date, preceding?: AcceptedStageCompletion) => isPreviousPhaseAnchor(sourceEnd.anchor)
            ? previousPhaseInstant(sourceEnd, preceding!.end, zone)
            : treatmentRelativeInstant(sourceEnd, at, zone, rootClock) : undefined;
        if (endFrom?.(anchor, predecessor)?.getTime() === window.end.getTime()) {
          ordinary = (at, preceding) => ({ end: endFrom!(at, preceding)! });
        } else {
          const span = startFrom && stepRepeatSpan(stage, window, window.start.getTime() === anchor.getTime());
          if (span) ordinary = (at, preceding) => {
            const start = startFrom!(at, preceding)!;
            const end = durationStepper(span, zone, start, "recurrence", window.capClock)?.(start);
            if (!end) throw new MedicationQuantityCalculationError("repeat-cycle-unresolved", "The preceding stage boundary cannot be resolved for this cycle.");
            return { end };
          };
        }
      }
      // Member completion is current owned execution state in original source
      // order. A simultaneous maximum cannot replace these individual values.
      const members: Array<AcceptedStageCompletion | undefined> = stage.administrations.map(() => undefined);
      let structural = false;
      for (let position = 0; position < window.administrations.length; position++) {
        const member = window.administrations[position], sourceIndex = member.sourceIndex ?? position;
        const end = member.completionEnd;
        members[sourceIndex] = member.ownedCompletion ??
          (finiteCompletionCount(member.administration.schedule?.recurrence) === undefined &&
           !member.administration.schedule?.explicitEvents?.length && end ? { end, point: member.completionPoint } : undefined);
        structural ||= requiresPreludeCalendarAdmission(member.administration);
      }
      if (window.end) {
        const initial: AcceptedStageCompletion = { end: window.end, point: window.completionPoint, clinicalEndKnown: window.clinicalEndKnown,
          prelude: { previous: predecessor && { end: predecessor.end, point: predecessor.point,
            clinicalEndKnown: predecessor.clinicalEndKnown, prelude: predecessor.prelude },
            members, dated: window.datedAdmissions, clock: window.capClock } };
        const resolve: Prelude["resolve"] = (at, current, interval, needsRepetitionContext = false) => {
          // Ordinary origin resolvers retain their existing boundary policy.
          // A structural owner also needs a predecessor with the current
          // per-track fallback, including its local repetition context.
          const preceding = predecessor && (structural || needsRepetitionContext || priorResolved)
            ? predecessor.resolve(at, current.prelude?.previous ?? predecessor, interval,
                (structural || needsRepetitionContext) && repeated)
            : current.prelude?.previous;
          if (repeated && preceding?.prelude?.repetitionClosed) {
            // The existing planner stops all remaining local repetitions at an
            // already-replaced empty window. Preserve that transition without
            // running another member or dated admission owner.
            const carried = current.prelude?.members?.map((latest, sourceIndex) => {
              const first = members[sourceIndex];
              const owner = window.administrations.find((member, position) => (member.sourceIndex ?? position) === sourceIndex);
              return first && latest && owner?.ownedCompletion
                ? advancePreludeInterval(first, latest, interval, zone, owner.capClock) : latest;
            });
            return { end: preceding.end, point: preceding.point, intervalSteps: current.intervalSteps,
              prelude: { previous: preceding, members: carried, dated: current.prelude?.dated,
                repetitionClosed: true, clock: preceding.prelude.clock } };
          }
          let completion = structural ? undefined : ordinary?.(at, preceding);
          const replayMovedClock = !structural && Boolean(ordinary && !completion);
          let moved: TreatmentStepWindow | undefined, context: TreatmentStepRepetition | undefined;
          const retained: Array<AcceptedStageCompletion | undefined> = stage.administrations.map(() => undefined);
          if (structural || needsRepetitionContext || replayMovedClock) {
            context = repeated ? preceding?.prelude?.repetition
              : { course, anchor: at, clock: undefined, civil: false };
            if (!context)
              throw new MedicationQuantityCalculationError("repeat-cycle-unresolved",
                "The preceding treatment step has no retained repetition context for this independent track.");
            const retainedCompletion = (sourceIndex: number, origin: Date, countEligibilityStart: Date | undefined) => {
              const owner = window.administrations.find((member, position) => (member.sourceIndex ?? position) === sourceIndex);
              const first = members[sourceIndex], latest = current.prelude?.members?.[sourceIndex];
              if (!owner || !first || !latest) return undefined;
              if (requiresPreludeCalendarAdmission(owner.administration))
                return origin.getTime() === owner.recurrenceOrigin.getTime() &&
                  countEligibilityStart?.getTime() === owner.countEligibilityStart?.getTime() ? first : undefined;
              const project = independentPreludePointProjection([owner], owner.recurrenceOrigin, first, zone,
                preludeConfig ??= resolveExecutionConfig(options, zone));
              const result = project ? project(origin)
                : advancePreludeInterval(first, latest, interval, zone, owner.capClock);
              if (!result) return undefined;
              retained[sourceIndex] = result;
              return result;
            };
            moved = treatmentStepWindow(context.course, index, context.anchor,
              preceding?.end ?? (options.orderedAt !== undefined ? at : undefined), zone, context.clock,
              preceding?.point ? getTimeParts(preceding.point, zone) : preceding?.prelude?.clock ?? predecessor?.clock,
              options, preceding?.point, false, undefined, context.window, undefined, nextStageIndex,
              Boolean((stage.end || context.window) && hasForwardCompletionDependencies(course)),
              undefined, retainedCompletion, current.prelude?.dated ?? null, false,
              preceding ? preceding.clinicalEndKnown !== false :
                options.orderedAt !== undefined && (options as PhaseCountOptions).clinicalOpeningKnown !== false);
            if (!moved.end || moved.dependencies?.pending || moved.completionPending)
              throw new MedicationQuantityCalculationError("repeat-cycle-unresolved",
                "The preceding structural duration has no proved completion at this cycle's anchor.");
            for (let position = 0; position < moved.administrations.length; position++) {
              const member = moved.administrations[position], sourceIndex = member.sourceIndex ?? position;
              const end = member.completionEnd;
              retained[sourceIndex] = member.ownedCompletion ??
                (finiteCompletionCount(member.administration.schedule?.recurrence) === undefined &&
                 !member.administration.schedule?.explicitEvents?.length && end ? { end, point: member.completionPoint } : undefined);
            }
            if (structural || replayMovedClock) completion = { end: moved.end, point: moved.completionPoint };
          }
          completion ??= advancePreludeInterval(initial, current, interval, zone, window.capClock);
          let nextRepetition: TreatmentStepRepetition | undefined;
          if (moved && context && repetition + 1 < (positiveInteger(stage.count) ?? 1) &&
              (moved.administrations.length || moved.start.getTime() !== completion.end.getTime())) {
            // The ordinary acceptor can replace a projected window's end and
            // point before repeating it. Use that same transition here.
            const accepted = { ...moved, end: completion.end, completionPoint: completion.point,
              clinicalEndKnown: completion.point ? undefined : moved.clinicalEndKnown };
            nextRepetition = nextTreatmentStepRepetition(course, index, stage, accepted, zone, context);
          }
          return { end: completion.end, point: completion.point, intervalSteps: completion.intervalSteps,
            clinicalEndKnown: completion.point ? undefined : moved ? moved.clinicalEndKnown : current.clinicalEndKnown,
            prelude: { previous: preceding, members: moved ? retained : current.prelude?.members,
              dated: moved?.datedAdmissions ?? current.prelude?.dated,
              repetition: nextRepetition,
              repetitionClosed: Boolean(moved && !moved.administrations.length && moved.start.getTime() === completion.end.getTime()),
              clock: moved?.capClock ?? window.capClock } };
        };
        previous = { ...initial, clock: window.capClock, originResolved: structural || Boolean(ordinary), resolve };
      } else previous = undefined;
      previousIndex = index;
    }
    if (previous && needed.has(lastNeededStage)) completions.set(lastNeededStage, previous);
    if (completions.size !== needed.size)
      throw new MedicationQuantityCalculationError("repeat-cycle-unresolved",
        "The preceding treatment stage has no resolved completion for its independent track. " +
        "Retain the course and resolve that boundary before execution.");
  }
  return tracks.map((track, index) => {
    const initialStageCompletion = completions.get(firstStages[index]);
    let advanceInitialStageCompletion: PhaseCountOptions["advanceInitialStageCompletion"];
    if (initialStageCompletion?.originResolved) {
      const resolve = initialStageCompletion.resolve;
      advanceInitialStageCompletion = (initial, anchor) => resolve(anchor, initial, track.cycleInterval);
    } else if (initialStageCompletion && track.cycleInterval && zone) {
      const stepEnd = durationStepper(track.cycleInterval, zone, initialStageCompletion.end,
        "recurrence", initialStageCompletion.point ? undefined : initialStageCompletion.clock);
      const stepPoint = initialStageCompletion.point
        ? durationStepper(track.cycleInterval, zone, initialStageCompletion.point) : undefined;
      if (stepEnd && (!initialStageCompletion.point || stepPoint)) advanceInitialStageCompletion = initial => {
        const end = stepEnd(initial.end), point = initial.point ? stepPoint!(initial.point) : undefined;
        if (!end || initial.point && !point)
          throw new MedicationQuantityCalculationError("repeat-cycle-unresolved", "The track opening cannot advance by its authored cycle interval.");
        return { end, point: point ?? undefined, clinicalEndKnown: initial.clinicalEndKnown };
      };
    }
    return { course: track, options: initialStageCompletion
      ? { ...options, initialStageCompletion, initialStageClock: initialStageCompletion.clock,
          advanceInitialStageCompletion } : options };
  });
}
interface DeferredRepeatedCycleOpening {
  nextOptions?: NextDueDoseOptions;
  executionEnd: Date;
  resolveEnd: () => Date;
}
/** Share one deferred prelude/fence owner while dated events stay eager.
 * Eligibility is read once per course; each cycle retains its own resolution. */
function deferredRepeatedCycleOpening(
  course: CanonicalCourse, initialOptions: NextDueDoseOptions, timeZone: string
): ((options: NextDueDoseOptions, nominalEnd: Date, cycleIndex: number) => DeferredRepeatedCycleOpening) | undefined {
  if (!(initialOptions as PhaseCountOptions).initialStageCompletion ||
      course.stages.some(stage => stage.administrations.some(member => member.schedule?.explicitEvents?.length)))
    return undefined;
  return (options, nominalEnd, cycleIndex) => {
    const opening: DeferredRepeatedCycleOpening = {
      executionEnd: repeatedCycleExecutionEnd(course, cycleIndex, nominalEnd, timeZone, options, options, false),
      resolveEnd: () => {
        if (!opening.nextOptions) {
          opening.nextOptions = advanceInitialStageCompletion(options, nominalEnd, course, cycleIndex);
          opening.executionEnd = repeatedCycleExecutionEnd(
            course, cycleIndex, nominalEnd, timeZone, options, opening.nextOptions);
        }
        return opening.executionEnd;
      },
    };
    return opening;
  };
}

/** The final local window owns its interval without resolving another prelude.
 * Keep this execution fence separate from every accepted phase completion. */
function repeatedCycleExecutionEnd(
  course: CanonicalCourse, cycleIndex: number, nominalEnd: Date, timeZone: string,
  options: NextDueDoseOptions, nextOptions: NextDueDoseOptions, nextWithinQuery = true
): Date {
  let opening = (nextOptions as PhaseCountOptions).initialStageCompletion?.end;
  const phase = options as PhaseCountOptions;
  const initial = phase.initialStageCompletion;
  if (initial && (!nextWithinQuery || cycleIndex + 1 >= (positiveInteger(course.cycleCount) ?? Infinity))) {
    const advance = durationStepper(course.cycleInterval, timeZone, initial.end,
      "recurrence", initial.point ? undefined : phase.initialStageClock);
    const end = advance?.(initial.end);
    if (!end) throw new MedicationQuantityCalculationError("repeat-cycle-unresolved",
      "The track window cannot advance by its authored cycle interval.");
    opening = end;
  }
  return opening && opening > nominalEnd ? opening : nominalEnd;
}

/** Resolve a later prelude only when the current track owns another cycle.
 * The final cycle uses its separately owned local execution fence. */
function advanceInitialStageCompletion<T extends NextDueDoseOptions>(
  options: T, anchor: Date, course: CanonicalCourse, cycleIndex: number
): T {
  const initial = (options as PhaseCountOptions).initialStageCompletion;
  if (!initial || cycleIndex + 1 >= (positiveInteger(course.cycleCount) ?? Infinity)) return options;
  const advance = (options as PhaseCountOptions).advanceInitialStageCompletion;
  if (!advance) throw new MedicationQuantityCalculationError("repeat-cycle-unresolved",
    "The track opening cannot advance by its authored cycle interval.");
  return { ...options, initialStageCompletion: advance(initial, anchor) };
}

// A second period (e.g. three times per week) must share the same
// admission decision with the daily cadence. Keep it local to execution.
const prnDailyMaximum = Symbol("prnDailyMaximum");
const cycleDailyMaximum = Symbol("cycleDailyMaximum");
type PrnCycleMember = CanonicalAdministration & { [cycleDailyMaximum]?: number };
type AdmissionCap = CanonicalOccurrenceCapExpr & { [prnDailyMaximum]?: number };

/** Optional clocks retain the choice of which dose to take. The exact
 * daily frequency limits admitted administrations on the local calendar.
 * Apply once at the public boundary, before any uncapped candidate scan. */
function prnMemberForExecution(
  member: CanonicalAdministration, canRevisitDay: boolean, detail?: DetailedExecution, independentCycles = false, maximumSupply = false
): CanonicalAdministration {
  if (!member.asNeeded) return member;
  // A daily code can complete a partial recurrence as well as supply
  // one. An elapsed interval must not create a civil-day allowance.
  const timing = member.schedule;
  if (!timing) return member;
  const authored = timing.recurrence;
  // Explicit appointments can have a daily code without a repeat. Keep
  // their instants authoritative and add only the execution allowance.
  const repeat: CanonicalRecurrence | undefined = !authored && timing.explicitEvents?.length ? {}
    : !authored || timing.code && standardTimingCodeFrequency(executionTimingCoding(timing)) !== undefined
      ? prepareTimingCodeCadence(member).schedule?.recurrence : authored;
  // The exact daily allowance is independent of the number of displayed
  // positions. A clinic event can expand to several actual opportunities.
  if (!repeat || repeat.periodMax !== undefined && repeat.periodMax !== repeat.period) return member;
  // A declared day unit with an explicit frequency has the same unit-period
  // default as the daily preview. Keep the supplied recurrence intact;
  // this local value only selects its existing admission allowance.
  const period = repeat.period ?? 1;
  // Preserve the range on the order. Admission must spend the same
  // allowance as the concrete due plan or the upper supply plan.
  const upper = positiveInteger(repeat.frequencyMax);
  const ranged = repeat.frequencyMax !== undefined && repeat.frequencyMax !== repeat.frequency;
  let max: number | undefined;
  if (ranged) {
    if (!upper || upper < (repeat.frequency ?? 0) || repeat.frequencyUnresolved ||
        period !== 1 || repeat.periodUnit !== DurationUnit.Day) return member;
    const selected = maximumSupply ? undefined : prepareBestEffortTiming(member).schedule?.recurrence;
    if (selected && (selected.periodUnit !== DurationUnit.Day || (selected.period ?? 1) !== 1)) return member;
    max = repeat.clocks?.length ? upper : positiveInteger(selected?.frequency) ?? upper;
  } else {
    max = repeat.frequency !== undefined && period === 1 && repeat.periodUnit === DurationUnit.Day
      ? positiveInteger(repeat.frequency) : compatibleDailyCount(timing, repeat);
    // Use the same case-insensitive QD identity as the timing preview.
    // This positioned PRN allowance does not generate a clock.
    if (!max && repeat.clocks?.length && !repeat.frequencyUnresolved &&
        (repeat.frequency ?? 1) === 1 && (repeat.period ?? 1) === 1 &&
        (repeat.periodUnit ?? DurationUnit.Day) === DurationUnit.Day &&
        timing.code?.text?.toUpperCase() === "QD" && !executionTimingCoding(timing)) max = 1;
  }
  // A fixed list bounds generated opportunities only. Recorded administrations
  // may already have consumed today's allowance away from those positions.
  // Repeated windows can overlap the same local day, including when
  // elapsed cycles straddle a civil-day offset change. Their occurrences
  // share this member's allowance even if a single window fits it.
  // Explicit dates and instants can contribute opportunities beyond the
  // displayed clock list. They still pass through the same local-day ledger.
  if (!max) return member;
  if (!repeat.sharedCount?.sameAdministration &&
      !member.schedule?.explicitEvents?.length && !repeat.anchors?.length &&
      repeat.clocks?.length && repeat.clocks.length <= max) {
    if (!canRevisitDay) return member;
  }
  // The active cycle owns its daily frequency, whether an opportunity
  // came from a listed clock or a clinic event. Authored caps stay live.
  if (independentCycles) {
    const execution: PrnCycleMember = { ...member, [cycleDailyMaximum]: max };
    if (detail) detail.owners.set(execution, dueOwner(detail, member));
    return execution;
  }
  const cap = repeat.occurrenceCap;
  const daily = cap?.period === 1 && cap.periodUnit === DurationUnit.Day;
  if (daily && cap.max <= max) return member;
  const occurrenceCap: AdmissionCap = cap && !daily
    ? { ...cap, [prnDailyMaximum]: max }
    : { max, period: 1, periodUnit: DurationUnit.Day };
  const execution = { ...member, schedule: { ...timing, recurrence: { ...(authored ?? repeat), occurrenceCap } } };
  if (detail) detail.owners.set(execution, dueOwner(detail, member));
  return execution;
}

function prnExecutionInput(
  input: CanonicalScheduleInput, priorDoseTimes: NextDueDoseOptions["priorDoseTimes"], detail?: DetailedExecution, maximumSupply = false
): CanonicalScheduleInput {
  if (Array.isArray(input)) input = courseFromCanonicalRows(input);
  if (!("stages" in input)) return prnMemberForExecution(input as CanonicalAdministration, Boolean(priorDoseTimes?.length), detail, false, maximumSupply);
  let stages: CanonicalStage[] | undefined;
  const trackOwners = input.trackCycles?.length
    ? new Map<number, NonNullable<CanonicalCourse["trackCycles"]>[number]>() : undefined;
  if (trackOwners) for (const track of input.trackCycles!)
    for (const member of track.members) trackOwners.set(member, track);
  for (let i = 0; i < input.stages.length; i++) {
    const step = input.stages[i];
    let members: CanonicalAdministration[] | undefined;
    for (let j = 0; j < step.administrations.length; j++) {
      const item = step.administrations[j];
      if (!item.asNeeded) continue;
      // A prescribed course longer than its cycle explicitly overlaps
      // independent administrations. Only compare like duration scales.
      // A civil day vs 24 hours may overlap solely at a clock change.
      const track = item.sourceMember === undefined ? undefined : trackOwners?.get(item.sourceMember);
      const cycle = trackOwners ? track && track.count !== 1 ? track.interval : undefined
        : input.cycleCount !== 1 ? input.cycleInterval : undefined;
      // A calendar end may occupy the core bound, leaving the cycle-relative
      // length with its anchored owner.
      const length = item.schedule?.recurrence?.courseLength ?? item.anchoredLength?.quantity;
      const independent = cycle && length && !length.comparator && !cycle.comparator &&
        durationFitsEveryCycle(cycle, length) && !durationFitsEveryCycle(length, cycle);
      const sharedDay = (step.count ?? 1) > 1 || Boolean(cycle && !independent);
      const prepared = prnMemberForExecution(item, sharedDay || !!priorDoseTimes?.length,
        detail, !!independent && !sharedDay, maximumSupply);
      if (prepared !== item) (members ??= step.administrations.slice())[j] = prepared;
    }
    if (members) {
      // Resolve a split administration's allowance before any clock opens its ledger.
      let limits: Map<string, { max: number; perCycle: boolean }> | undefined;
      for (const member of members) {
        const repeat = member.schedule?.recurrence, shared = repeat?.sharedCount;
        if (!repeat || !shared?.sameAdministration || !member.asNeeded) continue;
        const cycle = (member as PrnCycleMember)[cycleDailyMaximum];
        const cap = repeat.occurrenceCap as AdmissionCap | undefined;
        const max = cycle ?? cap?.[prnDailyMaximum] ??
          (cap?.period === 1 && cap.periodUnit === DurationUnit.Day ? cap.max : undefined);
        if (max !== undefined && max < (limits?.get(shared.groupId)?.max ?? Infinity))
          (limits ??= new Map()).set(shared.groupId, { max, perCycle: cycle !== undefined });
      }
      if (limits) for (let j = 0; j < members.length; j++) {
        const member = members[j], repeat = member.schedule?.recurrence, shared = repeat?.sharedCount;
        if (!repeat || !shared?.sameAdministration || !member.asNeeded) continue;
        const limit = limits.get(shared.groupId);
        if (!limit) continue;
        const cap = repeat.occurrenceCap;
        const occurrenceCap: AdmissionCap = cap && (cap.period !== 1 || cap.periodUnit !== DurationUnit.Day)
          ? { ...cap, [prnDailyMaximum]: limit.max } : { max: limit.max, period: 1, periodUnit: DurationUnit.Day };
        const execution: PrnCycleMember = limit.perCycle ? { ...member, [cycleDailyMaximum]: limit.max }
          : { ...member, schedule: { ...member.schedule, recurrence: { ...repeat, occurrenceCap } } };
        if (detail) detail.owners.set(execution, dueOwner(detail, member));
        members[j] = execution;
      }
      (stages ??= input.stages.slice())[i] = { ...step, administrations: members };
    }
  }
  return stages ? { ...input, stages } : input;
}

export function nextDueDoses(dosage: CanonicalScheduleInput, options: NextDueDoseOptions): string[] {
  return dueTimes(prnExecutionInput(dosage, options?.priorDoseTimes), options);
}

function dueTimes(dosage: CanonicalScheduleInput, options: NextDueDoseOptions): string[] {
  return scheduleDue(dosage, options) as string[];
}

export function nextDueDosesDetailed(dosage: CanonicalScheduleInput, options: NextDueDoseOptions): DueDose[] {
  if (Array.isArray(dosage)) dosage = courseFromCanonicalRows(dosage);
  const detail: DetailedExecution = { owners: new Map() };
  let scalar: DueOwner | undefined;
  if ("stages" in dosage) {
    const tracks = new Map<number, number>();
    for (let index = 0; index < (dosage.trackCycles?.length ?? 0); index++)
      for (const id of dosage.trackCycles![index].members) tracks.set(id, index);
    for (let stageIndex = 0; stageIndex < dosage.stages.length; stageIndex++) {
      const stage = dosage.stages[stageIndex];
      for (let administrationIndex = 0; administrationIndex < stage.administrations.length; administrationIndex++) {
        const administration = stage.administrations[administrationIndex];
        const sourceMember = administration.sourceMember;
        const trackIndex = sourceMember === undefined ? undefined : tracks.get(sourceMember);
        // A caller may reuse a member object in different positions. Its
        // reference alone then proves no unique original stage or slot.
        const source = detail.owners.has(administration)
          ? { sourceMember, trackIndex } : { stageIndex, administrationIndex, sourceMember, trackIndex };
        detail.owners.set(administration, { administration, source });
      }
    }
  } else {
    const administration = dosage as CanonicalAdministration;
    scalar = dueOwner(detail, administration);
    detail.owners.set(administration, scalar);
  }
  const doses = scheduleDue(prnExecutionInput(dosage, options?.priorDoseTimes, detail), options, detail);
  return doses.map(value => {
    const occurrence = typeof value === "string" ? undefined : value;
    const { administration, source } = occurrence?.owner ?? scalar!;
    const time = occurrenceTime(value);
    const conditional = getDosageCondition(administration) ||
      administration.conditionTarget && detail.conditionalVisits?.get(administration.conditionTarget)?.has(time);
    return {
      time,
      administration: administration as DueDose["administration"],
      source,
      origins: occurrence?.origins?.length ? occurrence.origins : undefined,
      asNeeded: !!administration.asNeeded,
      condition: conditional ? options.evaluateCondition ? "evaluated" : "assumed" : "none",
    };
  });
}

/** A located order plus displacement proves its first point, not its remaining cadence. */
function hasKnownFirstDelayedPoint(dosage: CanonicalAdministration, options: NextDueDoseOptions): boolean {
  const recurrence = dosage.schedule?.recurrence;
  return getAdministrationOffsetMinutes(dosage) !== undefined &&
    (recurrence?.calendarWindow?.start !== undefined ||
      options.orderedAt !== undefined && (options as PhaseCountOptions).clinicalOpeningKnown !== false) &&
    !requiresCompleteSupplyTiming(options) && !dosage.asNeeded && !dosage.schedule?.code && !!recurrence &&
    !recurrence.sharedCount && (finiteCompletionCount(recurrence) ?? 0) > 1 &&
    isUnscheduledAdministrationAllowance(recurrence, dosage.schedule?.explicitEvents) &&
    !parseActivityTimingExtensions(recurrence)?.length;
}

function scheduleDue(
  dosage: CanonicalScheduleInput, options: NextDueDoseOptions, detail?: DetailedExecution
): Occurrence[] {
  if (Array.isArray(dosage))
    return scheduleDue(courseFromCanonicalRows(dosage), options, detail);
  if (dosage && "stages" in dosage) {
    const course = executionCourseWithPeriodOffsets(
      selectedAlternativeCourse(dosage as CanonicalCourse, options, detail), detail
    );
    requireExecutableCourseContext(course, "scheduling", options);
    const tracks = independentExecutionTracks(course, options);
    if (tracks) {
      const limit = Math.floor(options.limit ?? 10);
      if (!Number.isFinite(limit) || limit <= 0) return [];
      const doses: Occurrence[] = [];
      for (const track of tracks) doses.push(...scheduleDue(track.course, track.options, detail));
      // Different tracks can administer at the same instant; keep multiplicity.
      doses.sort((left, right) => Date.parse(occurrenceTime(left)) - Date.parse(occurrenceTime(right)));
      if (doses.length > limit) doses.length = limit;
      return doses;
    }
    const zone = options.timeZone ?? options.config?.timeZone;
    if (course.cycleInterval && zone) return scheduleRepeatedCourse(course, options, zone, detail);
    const single = !(options as PhaseCountOptions).initialStageCompletion && scalarCourseAdministration(course);
    if (single) {
      const doses = scheduleDue(single, options, detail);
      return detail ? doses.map(value => ownOccurrence(value, dueOwner(detail, single))) : doses;
    }
    if (zone && (hasSharedAdministrationCount(course) || hasRepeatedStep(course) && hasRollingCycleLimit(course))) {
      const events = chronologicalRepeatedEvents(course, options, zone, undefined, options.limit ?? 10, undefined, undefined, detail);
      return events.map(event => event.occurrence ?? event.iso);
    }
    return scheduleTreatmentRelativeCourse(course, options, detail);
  }
  let one = dosage as CanonicalAdministration;
  const choice = executionChoice(one);
  if (choice) {
    if (!selectedAlternativeMembership(choice, options, "scheduling")) return [];
    const execution = { ...one, choice: undefined, choiceIssue: undefined };
    if (detail) detail.owners.set(execution, dueOwner(detail, one));
    return scheduleDue(execution, options, detail);
  }
  requireConsistentTiming(one, options);
  if (administrationRequiresCourseContext(one))
    return scheduleDue(courseFromCanonicalRows([one]), options, detail);
  // The same known-code cadence must own both count eligibility and clock
  // generation. A coded daily count is not a one-time count-only order.
  one = prepareTimingCodeCadence(one);
  // The successor's cadence can be anchored to its predecessor's last
  // administration, even though that point belongs to the PREVIOUS phase.
  // Enumerate the first N actual eligible administrations once with the count
  // removed, using the ordinary conditional/capped clock implementation.
  // Late queries filter that same N rather than consuming the old origin.
  const eligibleAt = (options as PhaseCountOptions).countEligibilityStart;
  const repeatForCount = one.schedule?.recurrence;
  // Both exact counts and upper allowances belong to eligible doses.
  // Phase completion remains separately restricted to definite counts.
  const eligibleCount = eligibleAt && !one.asNeeded && repeatForCount
    ? repeatOccurrenceCap(repeatForCount) : undefined;
  // A recurrence's total count is another allowance on ADMINISTERED doses.
  // Caps and conditional eligibility must not spend it on rejected opportunities.
  // countMax participates here as a ceiling, without becoming a phase-end
  // promise. A one-time count-only instruction keeps its unique identity.
  const constrainedCount = repeatForCount &&
      (repeatForCount.count !== undefined || repeatForCount.countMax !== undefined) &&
      !isSingleAdministrationRepeat(repeatForCount, one.schedule?.explicitEvents) &&
      (hasPeriodLimits(one) || getTimingOccurrenceCap(repeatForCount) ||
       one.predicate || one.excludedDates?.length || one.excludedWeekdays?.length ||
       one.conditionAllocationUnresolved && measuredPositionDose(one.conditionTarget))
    ? repeatOccurrenceCap(repeatForCount) : undefined;
  const acceptedCount = eligibleCount ?? constrainedCount;
  if (acceptedCount !== undefined) {
    const requestedLimit = options.limit ?? 10;
    if (!Number.isFinite(requestedLimit) || requestedLimit <= 0) return [];
    if (options.priorCount !== undefined && (!Number.isFinite(options.priorCount) || options.priorCount < 0))
      throw new Error("Invalid priorCount supplied to nextDueDoses");
    const requestedFrom = coerceDate(options.from, "from");
    const zone = options.timeZone ?? options.config?.timeZone;
    if (!zone) throw new Error("A timeZone is required for counted capped scheduling");
    const displacement = (getAdministrationOffsetMinutes(one) ?? 0) * 60000;
    let origin = options.orderedAt === undefined ? undefined : coerceDate(options.orderedAt, "orderedAt");
    if (origin && displacement) origin = new Date(origin.getTime() + displacement);
    const calendarStart = resolveRepeatBoundsPeriod(repeatForCount, zone, displacement).start;
    if (calendarStart && (!origin || calendarStart > origin)) origin = calendarStart;
    // History and replay use actual admission time; an already resolved phase
    // eligibility floor is actual too and must not receive the offset again.
    if (eligibleAt && (!origin || eligibleAt > origin)) origin = eligibleAt;
    origin ??= requestedFrom;
    let used = options.priorCount ?? 0;
    let countedActualTimes: Set<number> | undefined;
    if (options.priorCount === undefined) {
      // Actual history consumes the total count once. A coincident planned
      // event is the same administration, so omit it from inferred replay
      // before either rolling or occurrence ceilings are admitted.
      for (const stamp of options.priorDoseTimes ?? []) {
        const actual = coerceDate(stamp, "priorDoseTimes");
        if (actual >= origin && actual < requestedFrom) {
          used++;
          (countedActualTimes ??= new Set()).add(actual.getTime());
        }
      }
    }
    const available = Math.max(0, acceptedCount - Math.floor(used));
    if (!available) return [];
    const capped = Math.min(available, 10000);
    // A count-only single administration has no recurrence after removing its
    // count. Keep that identity and anchor its one event at phase eligibility.
    const singleAdministration = repeatForCount && isSingleAdministrationRepeat(repeatForCount, one.schedule?.explicitEvents);
    const firstPointOnly = hasKnownFirstDelayedPoint(one, options);
    // Consumption belongs to the known first point before the recursive
    // execution copy removes history. It cannot recreate an already used dose.
    if (firstPointOnly && Math.floor(used) > 0) return [];
    const uncapped: CanonicalAdministration = singleAdministration ? one : {
      ...one,
      schedule: {
        ...one.schedule,
        recurrence: {
          ...repeatForCount,
          count: firstPointOnly ? 1 : undefined,
          countMax: firstPointOnly && repeatForCount?.countMax !== undefined ? 1 : undefined,
        },
      },
    };
    const eventStatus: ExplicitEventStatus | undefined = one.schedule?.explicitEvents?.length &&
      requiresCompleteSupplyTiming(options) && !(options as PhaseCountOptions).explicitEventStatus
      ? { possible: false, from: requestedFrom } : undefined;
    const candidates = scheduleDue(uncapped, {
      ...options,
      ...(singleAdministration ? { orderedAt: displacement ? new Date(origin.getTime() - displacement) : origin } : undefined),
      ...(eventStatus ? { explicitEventStatus: eventStatus } : undefined),
      countEligibilityStart: undefined,
      countedActualTimes,
      priorCount: undefined,
      // Actual history or an explicit consumed count already owns the spent
      // allowance. Enumerate the rest after the query and phase eligibility,
      // without changing the ordered cadence origin.
      from: (one.asNeeded || countedActualTimes?.size || options.priorCount !== undefined) && requestedFrom > origin
        ? requestedFrom : origin,
      limit: capped,
    } as PhaseCountOptions, detail);
    if (available > capped && candidates.length === capped)
      throw new MedicationQuantityCalculationError(
        "schedule-horizon-too-dense",
        "A counted successor exceeds 10,000 eligible administrations; shorten the clinically verified window."
      );
    if (eventStatus?.possible && candidates.length < available) unresolvedExplicitEventSupply();
    return candidates
      .filter((iso) => Date.parse(occurrenceTime(iso)) >= requestedFrom.getTime())
      .slice(0, Math.floor(requestedLimit));
  }
  if (hasUntimedSupplyCapacity(one)) return [];
  const guard = getDosageCondition(one);
  const selective = one.conditionAllocationUnresolved && !!measuredPositionDose(one.conditionTarget);
  const supply = requiresCompleteSupplyTiming(options) || !!selective &&
    !!(options as PhaseCountOptions).quantityEstimation && !!(options as PhaseCountOptions).provesCompletion;
  const allocationUnresolved = selective || supply && one.conditionAllocationUnresolved;
  const exclusions = getDosageExcludedDates(one);
  const excludedWeekdays = new Set<string>(getDosageExcludedWeekdays(one));
  if (guard || allocationUnresolved || exclusions.length || excludedWeekdays.size) {
    const limit = options?.limit ?? 10;
    if (!Number.isFinite(limit) || limit <= 0) return [];
    // A fully excluded week has no administration opportunities. This follows
    // the typed exclusion set; the prescription remains editable, and the
    // source and original cadence are not silently rewritten.
    if (Object.keys(WEEKDAY_TEXT).every((day) => excludedWeekdays.has(WEEKDAY_TEXT[day]))) {
      return [];
    }
    const timeZone = options?.timeZone ?? options?.config?.timeZone;
    if (!timeZone) throw new Error("A timeZone is required for excluded-date/weekday scheduling");
    const from = coerceDate(options.from, "from");
    const eligibleDate = dateEligibility(exclusions, excludedWeekdays, timeZone);
    const eventStatus = (options as PhaseCountOptions).explicitEventStatus;
    const inheritedDateEligibility = (options as PhaseCountOptions).explicitEventDateEligibility;
    const explicitEventDateEligibility = eligibleDate ? {
      ...inheritedDateEligibility,
      eligibleDate: inheritedDateEligibility?.eligibleDate
        ? (date: Date) => eligibleDate(date) && inheritedDateEligibility.eligibleDate!(date) : eligibleDate,
    } : inheritedDateEligibility;
    const filteredEventStatus: ExplicitEventStatus | undefined = eligibleDate && one.schedule?.explicitEvents?.length &&
      (eventStatus || requiresCompleteSupplyTiming(options)) ? {
        ...eventStatus, possible: false,
        eligibleDate: eventStatus?.eligibleDate
          ? date => eligibleDate(date) && eventStatus.eligibleDate!(date) : eligibleDate,
      } : undefined;
    // Native EzDosage mirrors conditional/date semantics as direct fields
    // AND in R5 modifiers. Clear both representations before enumerating
    // candidate times, otherwise recursively re-enter this very filter.
    const {
      predicate: _condition,
      conditionAllocationUnresolved: _conditionAllocation,
      excludedDates: _excludedDates,
      excludedWeekdays: _excludedWeekdays,
      ...plainDosage
    } = one;
    const capContext = (options as Partial<CanonicalSupplyOptions>).context;
    const requireExactPeriod = !(options as PhaseCountOptions).quantityEstimation;
    const range = hasAuthoredQuantityRange(one)
      ? executableDoseRange(one, capContext, requireExactPeriod) : undefined;
    const quantityCaps = range?.caps ?? executableQuantityCaps(one, capContext, false, requireExactPeriod);
    const occurrenceCap: AdmissionCap | undefined = getTimingOccurrenceCap(one.schedule?.recurrence);
    // The cap is an allowance for *administered* doses, not for candidate
    // opportunities. Remove it while evaluating exclusions and conditions,
    // then apply it to the accepted administrations below.
    const sourceRepeat = one.schedule?.recurrence;
    const exactCount = hasDefiniteAdministrationCount(sourceRepeat) && !one.asNeeded
      ? repeatOccurrenceCap(sourceRepeat) : undefined;
    const maximumEligible = exactCount === undefined ? undefined
      : Math.max(0, exactCount - Math.floor(options.priorCount ?? 0));
    if (maximumEligible === 0) return [];
    // The exact administration count belongs to accepted doses, NOT to
    // Tuesday/PRN opportunities later excluded by the clinician's predicate.
    // Evaluate a finite course from its stable order/bounds origin even when
    // the caller queries midway through treatment. Never re-anchor at from.
    const sourceOrigin = exactCount === undefined ? undefined :
      resolveRepeatBoundsStart(sourceRepeat, timeZone) ??
      (options.orderedAt === undefined ? from : coerceDate(options.orderedAt, "orderedAt"));
    // An explicit priorCount is the caller's already-consumed history.
    // Do not recount those same earlier administrations while also
    // subtracting them. Without priorCount, replay from the authored
    // origin to infer exact accepted administrations after exclusions.
    const eligibleFrom = options.priorCount !== undefined
      ? from : sourceOrigin && sourceOrigin < from ? sourceOrigin : from;
    const unconstrained: CanonicalAdministration = withoutOccurrenceCap({
      ...plainDosage,
      limits: one.limits?.filter((item) => item.scope !== "period"),
      ...(exactCount !== undefined && sourceRepeat && !isSingleAdministrationRepeat(sourceRepeat, one.schedule?.explicitEvents) ? {
        // Only multi-opportunity recurrences need their count removed
        // while evaluating eligibility. An authored one-time count=1
        // has NO cadence without this identity; keep its unique instant.
        schedule: { ...one.schedule, recurrence: {
          ...sourceRepeat, count: undefined, countMax: undefined
        } }
      } : {}),
      predicate: undefined,
      excludedDates: undefined,
      excludedWeekdays: undefined,
    });
    const hold = selective ? selectiveHold(unconstrained, options, timeZone, eligibleDate) : undefined;
    let candidateLimit = Math.min(10000,
      Math.max(16, Math.floor((maximumEligible ?? limit) * 2)));
    const recorded = (options as PhaseCountOptions).countedActualTimes;
    while (true) {
      // The weekly admission owner may evaluate a condition before the query
      // floor. Retain its accepted instants so the outer filter does not ask
      // the clinician's evaluator for a second decision on the same dose.
      let conditionEligibleTimes: Set<number> | undefined;
      const acceptsCondition = (at: string, index?: number): boolean => {
        if (!conditionAllowsAdministration(guard, options, at)) return false;
        if (!allocationUnresolved) return true;
        return allocationAllowsOccurrence(one, options, at, supply, hold, detail, index);
      };
      const allowanceEligibility = guard && options.evaluateCondition || allocationUnresolved ? (date: Date): boolean => {
        if (eligibleDate && !eligibleDate(date) ||
            !acceptsCondition(formatZonedIso(date, timeZone))) return false;
        (conditionEligibleTimes ??= new Set()).add(date.getTime());
        return true;
      } : eligibleDate;
      const accepts = (at: string, index?: number): boolean => {
        if (recorded?.has(Date.parse(at))) return false;
        if (eligibleDate && !eligibleDate(new Date(at))) return false;
        return conditionEligibleTimes?.has(Date.parse(at)) || acceptsCondition(at, index);
      };
      const clockAdmission: GuardedClockAdmission | undefined =
        !quantityCaps.length && !occurrenceCap && !(getAdministrationOffsetMinutes(one) ?? 0)
          ? { accepts, limit: maximumEligible ?? limit, handled: false } : undefined;
      const candidateOptions: PhaseCountOptions = {
        ...options, from: eligibleFrom, priorCount: exactCount === undefined ? options.priorCount : undefined, limit: candidateLimit,
        ...(filteredEventStatus ? { explicitEventStatus: filteredEventStatus } : {}),
        ...(explicitEventDateEligibility ? { explicitEventDateEligibility } : {}),
        ...((quantityCaps.length || occurrenceCap) ? {
          calendarEligibility: quantityAllowanceEligibility(one, options, timeZone, capContext,
            requireExactPeriod, allowanceEligibility)
        } : allowanceEligibility ? { calendarEligibility: allowanceEligibility } : {}),
      };
      if (hold) {
        candidateOptions.hold = hold;
        // One extra opportunity proves whether the final candidate is unique.
        candidateOptions.limit = candidateLimit + 1;
      }
      // This scalar has already resolved alternatives, cadence and count.
      // Other enumeration families return their ordinary candidate batch.
      const candidates = clockAdmission
        ? nextDueDosesSingle(unconstrained, candidateOptions, clockAdmission, detail)
        : scheduleDue(unconstrained, candidateOptions, detail);
      const accepted: Occurrence[] = clockAdmission?.handled ? candidates : [];
      if (hold && !clockAdmission?.handled) hold.visits = candidates;
      if (!clockAdmission?.handled) for (let index = 0; index < candidates.length && index < candidateLimit; index++) {
        const at = candidates[index];
        if (!accepts(occurrenceTime(at), index)) continue;
        accepted.push(at);
        if (!quantityCaps.length && !occurrenceCap &&
            accepted.length >= (maximumEligible ?? limit)) break;
      }
      // A conditionally withheld/excluded dose does not consume either cap.
      // Nor may a dose rejected by one cap consume the other's allowance.
      // Commit the eligible candidate only after every authored cap accepts it.
      const capped = applyQuantityCaps(
        accepted,
        quantityCaps,
        options.priorDoseTimes,
        timeZone,
        maximumEligible ?? limit,
        occurrenceCap,
        range || occurrenceCap?.[prnDailyMaximum] ? one : undefined,
        capContext
      );
      // Date queries after the treatment start must not count prior accepted
      // doses as new results, but they still consume the source count.
      const relevant: Occurrence[] = [];
      for (const instant of capped) if (Date.parse(occurrenceTime(instant)) >= from.getTime()) {
        relevant.push(instant);
        if (relevant.length >= limit) break;
      }
      if (clockAdmission?.handled || relevant.length >= limit ||
          (maximumEligible !== undefined && capped.length >= maximumEligible) ||
          candidates.length < candidateLimit || candidateLimit === 10000) {
        if (filteredEventStatus?.possible) {
          if (eventStatus) {
            eventStatus.possible = true;
            if (filteredEventStatus.unlocatedVisitDate) eventStatus.unlocatedVisitDate = true;
          } else if (maximumEligible === undefined || capped.length < maximumEligible)
            recordPartialSupply(filteredEventStatus.unlocatedVisitDate, (options as PhaseCountOptions).shortfall);
        }
        return relevant;
      }
      candidateLimit = Math.min(10000, candidateLimit * 2);
    }
  }
  return nextDueDosesSingle(one, options, undefined, detail);
}
/** A window of recurring opportunities is distinct from one punctual
 * WAKE dose. Typed FHIR event-window extensions are the authority; an existing
 * WAKE+subday interval is retained for legacy structured representations.
 */
function intervalEventWindow(repeat: CanonicalRecurrence | undefined):
  | {
      start: TimingEvent;
      end: TimingEvent;
    }
  | undefined {
  if (!repeat || (repeat.clocks?.length ?? 0) !== 0) return undefined;
  const interval = usesIntervalCadence(repeat);
  const typed = getTimingEventWindow(repeat);
  if (typed && (interval || usesClockWindowCadence(repeat))) return typed;
  if (!interval) return undefined;
  // The legacy WAKE-plus-interval shorthand remains limited to subday units.
  if (repeat.periodUnit !== DurationUnit.Second && repeat.periodUnit !== DurationUnit.Minute &&
      repeat.periodUnit !== DurationUnit.Hour) return undefined;
  const when = repeat.anchors;
  return when?.length === 1 && when[0] === TimingEvent.Wake
    ? { start: TimingEvent.Wake, end: TimingEvent["Before Sleep"] }
    : undefined;
}
/** A clockless dose shares the established explicit-window origin.
 * Authored dose clocks and event anchors keep their existing precedence. */
function usesClockWindowCadence(repeat: CanonicalRecurrence): boolean {
  return !repeat.clocks?.length && !repeat.anchors?.length &&
    (usesIntervalCadence(repeat) || positiveInteger(repeat.frequency) !== undefined &&
      (repeat.period === 1 && repeat.periodUnit === DurationUnit.Day ||
       repeat.periodUnit === DurationUnit.Week && positiveInteger(repeat.period) !== undefined ||
       weekdayWholeWeekPeriod(repeat, Boolean(repeat.dayOfWeek?.length)) !== undefined ||
       normalizedCalendarInterval(repeat.period, repeat.periodUnit)?.months !== undefined));
}
function isWakingHoursInterval(repeat: CanonicalRecurrence | undefined): boolean {
  return (
    intervalEventWindow(repeat) !== undefined ||
    Boolean(getTimingClockWindow(repeat) && repeat && usesClockWindowCadence(repeat))
  );
}
/** Execute WAKE as the daily recurrence origin and HS as the exclusive end of
 * the caller's configured waking window. Absent clocks are never guessed. */
function generateWakingHoursIntervalSeries<T extends Occurrence = string>(
  dosage: CanonicalAdministration,
  timing: CanonicalTiming,
  repeat: CanonicalRecurrence,
  config: NextDueDoseConfig,
  from: Date,
  orderedAt: Date | null,
  courseEnd: Date | null,
  timeZone: string,
  limit: number,
  dayFilter: Set<string>,
  enforceDayFilter: boolean,
  calendarDays: CalendarDaySelection | undefined,
  calendarOptions?: Pick<PhaseCountOptions, "eligibleFrom" | "clockOrigin" | "calendarEligibility" |
    "deferredCalendarAllowances" | "countedActualTimes">,
  inferPast = true,
  emit?: FrequencyOccurrence<T>
): T[] | undefined {
  const window = intervalEventWindow(repeat);
  const suppliedClockWindow = getTimingClockWindow(repeat);
  const clockWindow = suppliedClockWindow && usesClockWindowCadence(repeat) ? suppliedClockWindow : undefined;
  if (!window && !clockWindow) return undefined;
  const wakeValue = clockWindow?.start ?? (window && config.eventClock?.[window.start]);
  const sleepValue = clockWindow?.end ?? (window && config.eventClock?.[window.end]);
  const includeEnd = clockWindow?.endInclusive ?? false;
  if (!wakeValue || !sleepValue) {
    throw new Error("Cannot execute a waking-hours interval without configured WAKE and HS event clocks");
  }
  const wakeClock = normalizeClock(wakeValue);
  const sleepClock = normalizeClock(sleepValue);
  const openingEntry: ClockEntry | undefined = emit ? {
    time: wakeClock, dayShift: 0,
    origins: clockWindow ? [{ kind: "clock", clock: wakeValue }] : window ? [{ kind: "anchor", code: window.start }] : undefined,
  } : undefined;
  const advance = createIntervalStepper(repeat, timeZone);
  if (!advance) return undefined;
  // A patient may wake in the evening and go to sleep the next morning.
  // Anchor weekday rules to the wake date, not to the spillover date.
  const overnight = sleepClock < wakeClock;
  // An explicit daily frequency retains its institution clocks when the typed
  // event window admits them. An omitted frequency remains window-origin owned.
  const dailyClocks = window && !clockWindow && repeat.frequency === 1 && !usesIntervalCadence(repeat)
    ? resolveFrequencyCadence(dosage, timing, repeat, config, undefined, false, { wakeClock, sleepClock }).clocks
    : undefined;
  const eveningIndex = overnight && dailyClocks ? dailyClocks.findIndex(clock => clock >= wakeClock) : 0;
  const firstDailyClock = eveningIndex > 0 ? eveningIndex : 0;
  const firstWindowDay = overnight && orderedAt
    ? addLocalDays(startOfLocalDay(orderedAt, timeZone), -1, timeZone) : null;
  const calendarCadence = normalizedCalendarInterval(repeat.period, repeat.periodUnit);
  if (repeat.periodUnit === DurationUnit.Week && positiveInteger(repeat.period) !== undefined ||
      weekdayWholeWeekPeriod(repeat, enforceDayFilter) !== undefined ||
      calendarCadence?.months !== undefined) {
    // Calendar windows offer their opening clock to the existing period allowance.
    // Subday intervals below still restart within each daily window.
    const calendarAnchor = calendarOptions?.clockOrigin ??
      resolveRepeatBoundsStart(repeat, timeZone) ?? orderedAt ?? from;
    const calendarEligibility = calendarOptions?.calendarEligibility;
    const results: T[] = [];
    const openingClock = [openingEntry ?? { time: wakeClock, dayShift: 0 }];
    if (hasDistributedClockFrequency(repeat, openingClock, enforceDayFilter)) {
      return generateFrequencyPerPeriodSeries(
        startOfLocalDay(calendarAnchor, timeZone), from, limit, repeat, timeZone, orderedAt,
        courseEnd, openingClock, calendarDays, false, undefined,
        (at, periodDays) => {
          // One opening clock supplies the established calendar day slots.
          // A denser plan needs an intraday clock owner, not elapsed slots that
          // could escape the authored window.
          if (repeat.frequency! > periodDays)
            throw new MedicationQuantityCalculationError("timing-required",
              "This calendar frequency needs explicit intraday clocks within its authored window.");
          return !!calendarWindowEnd(at, sleepClock, overnight, timeZone) &&
            (!calendarOptions?.eligibleFrom || at >= calendarOptions.eligibleFrom) &&
            (!calendarEligibility || calendarEligibility(at));
        }, emit
      );
    }
    // Keep the source weekday and period allowance even when a round
    // lands after midnight. dayShift bounds the latest possible date,
    // the window close. Only the opening carries the authored origin.
    const count = weekdayRounds(repeat) ?? 1;
    const slots: ClockEntry[] = Array.from({ length: count }, (_, index) => ({
      time: wakeClock, dayShift: overnight ? 1 : 0, windowRound: { index, count, end: sleepClock },
      origins: index === 0 ? openingEntry?.origins : undefined,
    }));
    visitClockOccurrences(undefined, repeat, slots, calendarAnchor,
      from, orderedAt, courseEnd, timeZone, limit, dayFilter, enforceDayFilter, calendarDays, (at, origins) => {
        const iso = formatZonedIso(at, timeZone);
        results.push(emit ? emit(iso, origins ? openingEntry : undefined) : iso as T);
        return results.length >= limit;
      }, calendarOptions?.eligibleFrom, calendarOptions?.clockOrigin, calendarEligibility,
      calendarOptions?.deferredCalendarAllowances, calendarOptions?.countedActualTimes, inferPast,
      undefined, undefined, !!emit);
    return results;
  }
  const elapsedPeriod = calendarCadence ? undefined : elapsedPeriodMilliseconds(repeat);
  const continuousElapsed = elapsedPeriod !== undefined && elapsedPeriod >= MINUTES_PER_DAY * 60000;
  let cadenceAnchor = calendarCadence || continuousElapsed
    ? resolveRepeatBoundsStart(repeat, timeZone) ?? orderedAt ?? from : undefined;
  const results: T[] = [];
  let queryDay = startOfLocalDay(from, timeZone);
  if (overnight) queryDay = addLocalDays(queryDay, -1, timeZone);
  // An event window owns its initial opening. An explicit clock restriction
  // retains a reachable order grid and its existing whole-elapsed-day opening
  // fallback. Later queries preserve whichever source origin owns the grid.
  let openingPending = continuousElapsed && Boolean(cadenceAnchor) &&
    (!clockWindow || Number.isInteger(elapsedPeriod! / (MINUTES_PER_DAY * 60000)));
  let currentDay = openingPending ? startOfLocalDay(cadenceAnchor!, timeZone) : queryDay;
  if (openingPending && overnight) currentDay = addLocalDays(currentDay, -1, timeZone);
  let dayIterations = 0;
  const maxDays = calendarScanLimit(queryDay, courseEnd, limit, repeat);
  while (results.length < limit && dayIterations < maxDays && (!courseEnd || currentDay < courseEnd)) {
    if (openingPending ||
      (!firstWindowDay || currentDay >= firstWindowDay) &&
      matchesCalendarDay(currentDay, dayFilter, enforceDayFilter, calendarDays, timeZone) &&
      (!calendarCadence || !cadenceAnchor || clockCadenceEligible(currentDay, cadenceAnchor, repeat, timeZone, enforceDayFilter))
    ) {
      const wake = makeZonedDateFromDay(currentDay, timeZone, wakeClock);
      const sleepDay = overnight ? addLocalDays(currentDay, 1, timeZone) : currentDay;
      const sleep = makeZonedDateFromDay(sleepDay, timeZone, sleepClock);
      if (wake && sleep && sleep <= wake) {
        throw new Error("Cannot execute a waking-hours interval unless configured WAKE precedes HS");
      }
      if (wake && sleep) {
        if (openingPending) {
          // Resolve the window clock origin, then jump to the query's window.
          // Later slices retain this origin and the authored elapsed grid.
          if (cadenceAnchor! < sleep || includeEnd && cadenceAnchor!.getTime() === sleep.getTime()) {
            if (cadenceAnchor! < wake) cadenceAnchor = wake;
            openingPending = false;
            if (currentDay < queryDay) currentDay = queryDay;
            continue;
          }
        } else if (dailyClocks) {
          for (let index = 0; index < dailyClocks.length && results.length < limit; index++) {
            const clock = dailyClocks[(firstDailyClock + index) % dailyClocks.length];
            const candidate = makeZonedDateFromDay(overnight && clock < wakeClock ? sleepDay : currentDay, timeZone, clock);
            if (candidate && candidate >= from && (!orderedAt || candidate >= orderedAt) &&
                (!courseEnd || candidate < courseEnd)) {
              const iso = formatZonedIso(candidate, timeZone);
              results.push(emit ? emit(iso, clock === wakeClock ? openingEntry : undefined) : iso as T);
            }
          }
        } else if ((clockWindow || window) && repeat.frequency! > 1 && repeat.period === 1 && repeat.periodUnit === DurationUnit.Day) {
          // The authored window bounds the same evenly distributed frequency
          // plan as any elapsed period; institution clocks cannot escape it.
          const generated = generateFrequencyPerPeriodSeries<T>(wake, from, limit - results.length,
            { frequency: repeat.frequency, period: (sleep.getTime() - wake.getTime()) / 1000,
              periodUnit: DurationUnit.Second }, timeZone, orderedAt,
            courseEnd && courseEnd < sleep ? courseEnd : sleep,
            undefined, undefined, undefined, undefined, undefined, emit && ((iso, _entry, atOrigin) =>
              emit(iso, atOrigin ? openingEntry : undefined)));
          results.push(...generated);
        } else {
          let candidate = continuousElapsed && cadenceAnchor
            ? seekIntervalNearQuery(cadenceAnchor, wake, repeat, timeZone) : wake;
          if (candidate < wake) candidate = advance(candidate) ?? sleep;
          let intervalIterations = 0;
          while (
            (candidate < sleep || (includeEnd && candidate.getTime() === sleep.getTime())) &&
            intervalIterations < 10000
          ) {
            if (
              candidate >= from &&
              (!orderedAt || candidate >= orderedAt) &&
              (!courseEnd || candidate < courseEnd)
            ) {
              const iso = formatZonedIso(candidate, timeZone);
              results.push(emit ? emit(iso, candidate.getTime() === wake.getTime() ? openingEntry : undefined) : iso as T);
              if (results.length >= limit) break;
            }
            const next = advance(candidate);
            if (!next || next <= candidate) break;
            candidate = next;
            intervalIterations += 1;
          }
        }
      }
    }
    currentDay = addLocalDays(currentDay, 1, timeZone);
    dayIterations += 1;
  }
  return results;
}
/** An unknown authored finite count cannot become an open recurrence. */
function requireResolvedOccurrenceCount(dosage: CanonicalAdministration): void {
  if (dosage.schedule?.recurrence?.countUnresolved)
    throw new MedicationQuantityCalculationError("occurrence-count-unresolved",
      "The authored occurrence count is unknown. Resolve that count before scheduling or calculating supply; " +
      "the recurrence and original count annotation remain retained.");
}
function unresolvedConditionAllocation(): never {
  throw new MedicationQuantityCalculationError("condition-allocation-unresolved",
    "The authored amount has no allocation to the conditionally selected target. " +
    "Resolve that allocation or verify that its condition allows the complete dose at every occurrence; " +
    "the complete dose, target and condition remain retained.");
}
/** One scheduler-owned view per course member. A visit index always
 * refers to its own unfiltered batch, even while the ledger interleaves
 * it with another medication or another cycle. */
interface SelectiveHold {
  /** Resolved nominal origin, independent of a later query or a delay. */
  origin?: Date;
  slots?: readonly (ExpandedTime | string)[];
  visits?: readonly Occurrence[];
  previous?: Occurrence;
  selects(at: string, index?: number): boolean;
}

type SelectedPosition = string | { event: ExpandedTime; delayMs: number } | { startHour: number; endHour: number };

/** Match the prescribed target to the scheduler's slots once per member.
 * This never decides what kind of recurrence the member has. */
function selectedPosition(member: CanonicalAdministration, options: NextDueDoseOptions,
  slots: SelectiveHold["slots"], zone: string): SelectedPosition {
  const target = member.conditionTarget!;
  const limit = target.clockLimit;
  const offset = resolvedEventOffsetMinutes(target);
  const delay = getAdministrationOffsetMinutes(member) ?? 0;
  const anchor = target.when?.[0];
  const daypart = anchor && DOSE_TARGET_DAYPART_CLOCK_RANGES.get(anchor);
  let clock: string | undefined;
  if (target.timeOfDay?.length) {
    if (target.timeOfDay.length !== 1 || limit || target.when?.length || offset !== undefined)
      unresolvedConditionAllocation();
    clock = normalizeClock(target.timeOfDay[0]);
  } else if (limit) {
    const shift = measuredClockShiftSeconds(limit.quantity, limit.relation === "before");
    if (target.when?.length || offset !== undefined || !limit.quantity || !Number.isFinite(shift))
      unresolvedConditionAllocation();
    const point = applyOffset(normalizeClock(limit.time), shift / 60);
    if (point.dayShift) unresolvedConditionAllocation();
    clock = point.time;
  } else if (target.when?.length !== 1 || offset === null) unresolvedConditionAllocation();

  // A named slot wins over a second clock in the same part of the day.
  // Keep the source event for elapsed offsets across a clock change.
  // An explicit zero is the event's own time, so it cannot take a slot that
  // the schedule moves before or after that event.
  const ownOffset = offset === 0 ? resolvedEventOffsetMinutes(member.schedule?.recurrence ?? {}) : undefined;
  const bareEvent = offset === undefined || offset === 0 && (ownOffset === undefined || ownOffset === 0);
  if (slots && bareEvent && (anchor || delay || member.schedule?.recurrence?.anchors?.length)) {
    let selected: ExpandedTime | undefined;
    let named: ExpandedTime | undefined;
    let ambiguous = false;
    for (const slot of slots) {
      const entry = typeof slot === "string" ? { time: slot, dayShift: 0 } : slot;
      if (anchor && entry.origins?.some(origin => origin.kind === "anchor" && origin.code === anchor)) {
        if (named && named.time !== entry.time) unresolvedConditionAllocation();
        named = entry;
      }
      const time = delay ? applyOffset(entry.time, delay).time : entry.time;
      if (anchor) {
        // A clock change can move an elapsed visit into or out of the daypart.
        // Let the actual visit decide, unless the slot names this event.
        if (delay || entry.elapsedOffsetMinutes) {
          ambiguous = true;
          continue;
        }
        if (!daypart || !clockHourInRange(Number(time.slice(0, 2)), daypart)) continue;
      } else if (time !== clock) continue;
      if (selected && selected.time !== entry.time) ambiguous = true;
      selected = entry;
    }
    if (named) selected = named;
    else if (ambiguous) {
      // The course may admit only one of these slots on a given day.
      if (!anchor) unresolvedConditionAllocation();
      selected = undefined;
    }
    if (selected) {
      if (!delay && !selected.elapsedOffsetMinutes) return occurrenceClock(selected.time);
      if (selected.elapsedOffsetMinutes && selected.dayShift) unresolvedConditionAllocation();
      return { event: selected.dayShift ? { ...selected, dayShift: 0 } : selected, delayMs: delay * 60000 };
    }
  }
  if (!anchor) return occurrenceClock(clock!);
  if (bareEvent && daypart) return daypart;
  const positions = expandTiming(anchor, resolveExecutionConfig(options, zone), target);
  if (positions.length !== 1 || positions[0].dayShift) unresolvedConditionAllocation();
  return positions[0].elapsedOffsetMinutes ? { event: positions[0], delayMs: 0 } : occurrenceClock(positions[0].time);
}

/** The clock as an occurrence writes it, with whole milliseconds. */
function occurrenceClock(time: string): string {
  const { milliseconds } = parseClockParts(time);
  return time.slice(0, 8) + (milliseconds ? "." + String(1000 + milliseconds).slice(1) : "");
}

/** The dates an administration may use after its own exclusions. */
function dateEligibility(
  dates: readonly string[], weekdays: ReadonlySet<string>, zone: string
): ((date: Date) => boolean) | undefined {
  if (!dates.length && !weekdays.size) return undefined;
  // Small exclusion sets are common; avoid allocating a Set for one date.
  // Larger lists must not perform O(doses × excludedDates) array searches.
  const dateSet = dates.length > 1 ? new Set(dates) : undefined;
  return date => {
    if (weekdays.has(getLocalWeekday(date, zone))) return false;
    if (!dates.length) return true;
    const { year, month, day } = getTimeParts(date, zone);
    const localDate = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
    return dateSet ? !dateSet.has(localDate) : dates[0] !== localDate;
  };
}

/** Select against this scheduler's positions before evaluating a guard or
 * spending an allowance. At a clipped edge, look only inside the affected
 * civil daypart. The prescription and its cadence remain unchanged. */
function selectiveHold(member: CanonicalAdministration, options: PhaseCountOptions, zone: string,
  eligible?: (date: Date) => boolean): SelectiveHold {
  const target = member.conditionTarget!;
  const dates = target.excludedDates;
  const dateSet = dates && dates.length > 1 ? new Set(dates) : undefined;
  const weekdays: readonly string[] | undefined = target.excludedWeekdays;
  const selectedDate = (iso: string): boolean => {
    if (weekdays?.length && weekdays.indexOf(getLocalWeekday(new Date(iso), zone)) < 0) return false;
    if (!dates?.length) return true;
    const date = iso.slice(0, 10);
    return dateSet ? dateSet.has(date) : dates[0] === date;
  };
  // A visit the prescription excludes is no neighbor of the selected one.
  const inScope = (iso: string): boolean => selectedDate(iso) && (!eligible || eligible(new Date(iso)));
  let position: SelectedPosition | undefined;
  const hold: SelectiveHold = {
    selects(at, index) {
      if (!selectedDate(at)) return false;
      position ??= selectedPosition(member, options, hold.slots, zone);
      if (typeof position === "string") return at.slice(11, -6) === position;
      if ("event" in position) {
        const source = new Date(Date.parse(at) - position.delayMs);
        return resolveExpandedTime(source, position.event, zone)?.getTime() === source.getTime();
      }
      const range = position;
      const hour = Number(at.slice(11, 13));
      if (!clockHourInRange(hour, range)) return false;

      // Only adjacent opportunities on this member can make the selection
      // ambiguous. A night belongs to its opening date across midnight.
      const sameDaypart = (neighbor?: Occurrence): boolean => {
        if (!neighbor) return false;
        const other = occurrenceTime(neighbor);
        // An interval's nominal origin can precede the phase that gives it.
        if (options.eligibleFrom && Date.parse(other) < options.eligibleFrom.getTime()) return false;
        if (!clockHourInRange(Number(other.slice(11, 13)), range)) return false;
        if (range.startHour <= range.endHour) return at.slice(0, 10) === other.slice(0, 10);
        const night = (iso: string) => Date.parse(iso.slice(0, 10)) -
          (Number(iso.slice(11, 13)) < range.endHour ? 86400000 : 0);
        return night(at) === night(other) && inScope(other);
      };
      if (index !== undefined && hold.visits) {
        const previous = index ? hold.visits[index - 1] : hold.previous;
        const next = hold.visits[index + 1];
        if (sameDaypart(previous) || sameDaypart(next)) unresolvedConditionAllocation();
        if (previous && next) return true;
      }

      // Calendar callbacks can run before a batch exists. A short supply
      // window can also hide either neighbor. Ask the raw scheduler for at
      // most two visits, without the query cutoff, a calendar allowance or any
      // admission callbacks. A query start aligns the cadence but, unlike an
      // order time, does not rule out an earlier visit.
      const date = new Date(at);
      const day = hour < range.startHour ? addLocalDays(date, -1, zone) : date;
      let opening = makeZonedDateFromDay(day, zone, pad(range.startHour) + ":00:00");
      const closingDay = range.endHour === 24 || range.endHour < range.startHour ? addLocalDays(day, 1, zone) : day;
      let closing = makeZonedDateFromDay(closingDay, zone, pad(range.endHour % 24) + ":00:00");
      if (!opening || !closing) return true;
      // A night can cross into a date outside the target or excluded from
      // the prescription. Visits there must
      // not use up the two that this search reads.
      if (range.startHour > range.endHour && (weekdays?.length || dates?.length || eligible)) {
        const midnight = startOfLocalDay(closing, zone);
        if (hour < range.endHour) {
          if (!inScope(formatZonedIso(opening, zone))) opening = midnight;
        } else if (!inScope(formatZonedIso(midnight, zone))) closing = midnight;
      }
      if (options.eligibleFrom && opening < options.eligibleFrom) opening = options.eligibleFrom;
      const probe: PhaseCountOptions = {
        ...options, limit: 2, from: opening, queryEnd: closing, cadenceOrigin: hold.origin,
        orderedAt: options.orderedAt === undefined ? undefined : hold.origin ?? options.orderedAt,
        hold: undefined, calendarEligibility: undefined,
        deferredCalendarAllowances: { events: new Map(), periods: new Map() },
        explicitEventStatus: undefined, candidateOnly: true, evaluateCondition: undefined
      };
      for (const visit of nextDueDosesSingle(member, probe))
        if (occurrenceTime(visit) !== at && sameDaypart(visit)) unresolvedConditionAllocation();
      return true;
    }
  };
  return hold;
}

/** The scalar scheduler and the overlapping-cycle ledger admit the same
 * positions before spending any shared allowance. */
function allocationAllowsOccurrence(one: CanonicalAdministration, options: NextDueDoseOptions,
  at: string, supply: boolean, hold?: SelectiveHold, detail?: DetailedExecution,
  index?: number): boolean {
  if (!hold) {
    if (supply) requireResolvedConditionAllocation(one, options, at);
    return true;
  }
  const target = one.conditionTarget!;
  if (!hold.selects(at, index)) return true;
  if (target.condition) {
    // Detailed output follows the actual admission, including shared counts.
    if (detail) {
      const decisions = detail.conditionalVisits ??= new Map();
      let visits = decisions.get(target);
      if (!visits) decisions.set(target, visits = new Set());
      visits.add(at);
    }
    if (!options.evaluateCondition && !supply) return true;
    const allowed = options.evaluateCondition?.(target.condition, at);
    if (allowed === true) return true;
    if (allowed === undefined && supply) unresolvedConditionAllocation();
  }
  // A single known target, or an explicitly total dose, can be
  // withheld as a whole. Never divide a quantity among unknown sites.
  if (one.targetCount !== undefined) {
    if (one.targetCount !== 1) unresolvedConditionAllocation();
  } else if (one.doseAllocation === "per-target" || one.siteReference && one.doseAllocation !== "total")
    unresolvedConditionAllocation();
  const dose = target.dose!;
  if (one.amounts?.length !== 1 || dose.value === undefined) unresolvedConditionAllocation();
  const amount = one.amounts[0], quantity = amount.quantity;
  if (!quantity || quantity.value === undefined || getQuantityComparator(quantity)) unresolvedConditionAllocation();
  if (amount.range || amount.expression || amount.rateExpression) unresolvedConditionAllocation();
  if (amount.rate || amount.rateRange || amount.rateRatio) unresolvedConditionAllocation();
  const measure = dose.unitIdentity ? { unit: dose.unitIdentity } : dose;
  if (!sameConvertedQuantityValue(convertQuantityValue(dose.value, measure, quantity), quantity.value, measure, quantity))
    unresolvedConditionAllocation();
  return false;
}

/** Supply normally assumes upper-bound eligibility. Do not supply a
 * positive decision on behalf of a missing selective allowance. */
function supplyEvaluator(dosage: CanonicalAdministration, options: Pick<NextDueDoseOptions, "evaluateCondition">) {
  return options.evaluateCondition ?? (dosage.conditionAllocationUnresolved ? undefined : () => true);
}

/** A selective target allowance can preserve the full amount, but cannot
 * determine the affected share when that target is withheld. */
function requireResolvedConditionAllocation(
  dosage: CanonicalAdministration,
  options: Pick<NextDueDoseOptions, "evaluateCondition">,
  at?: string
): void {
  if (!dosage.conditionAllocationUnresolved || measuredPositionDose(dosage.conditionTarget)) return;
  const condition = dosage.conditionTarget?.condition;
  if (!condition || !options.evaluateCondition ||
      at !== undefined && options.evaluateCondition(condition, at) !== true)
    unresolvedConditionAllocation();
}
/** Known cycle-day eligibility cannot be replaced by an independent HS/QD cadence. */
function requireResolvedCycleDays(dosage: CanonicalAdministration): void {
  const cycle = getCycleDayConstraint(dosage);
  if (cycle) {
    throw new MedicationQuantityCalculationError(
      "unresolved-cycle-eligibility",
      `Cannot calculate cycle-day administrations until the cycle is resolved (${cycle.reason}). The dose, route, timing and source remain editable.`
    );
  }
}
function nextDueDosesSingle(
  dosage: CanonicalAdministration, options: NextDueDoseOptions, clockAdmission?: GuardedClockAdmission,
  detail?: DetailedExecution
): Occurrence[] {
  requireResolvedOccurrenceCount(dosage);
  requireResolvedCycleDays(dosage);
  if (!options || typeof options !== "object") {
    throw new Error("Options argument is required for nextDueDoses");
  }
  if (options.from === undefined) {
    throw new Error("The 'from' option is required for nextDueDoses");
  }
  const limit = options.limit ?? 10;
  if (!Number.isFinite(limit) || limit <= 0) {
    return [];
  }
  let from = coerceDate(options.from, "from");
  const orderedAt = options.orderedAt === undefined ? null : coerceDate(options.orderedAt, "orderedAt");
  const priorCountInput = options.priorCount;
  if (priorCountInput !== undefined) {
    if (!Number.isFinite(priorCountInput) || priorCountInput < 0) {
      throw new Error("Invalid priorCount supplied to nextDueDoses");
    }
  }
  let priorCount = priorCountInput !== undefined ? Math.floor(priorCountInput) : 0;
  // PRN calendars reserve supplied administrations, never unused nominal
  // opportunities. Keep that history available through cap wrappers.
  if (dosage.asNeeded && !(options as PhaseCountOptions).countedActualTimes && options.priorDoseTimes?.length)
    options = { ...options, countedActualTimes: new Set(options.priorDoseTimes.map(
      value => coerceDate(value, "priorDoseTimes").getTime())) } as PhaseCountOptions;
  const providedConfig = options.config;
  const timeZone = options.timeZone ?? providedConfig?.timeZone;
  if (!timeZone) {
    throw new Error("Configuration with a valid timeZone is required");
  }
  dosage = prepareBestEffortTiming(dosage);
  const capContext = (options as Partial<CanonicalSupplyOptions>).context;
  if (dosage.limits?.length && dosage.amounts?.[0] && !dosage.amounts[0].quantity) {
    const strength = measuredStrengthRatio(capContext);
    const ceiling = numericAdministrationLimits(dosage, strength).administration;
    if (ceiling?.value !== undefined) try {
      if (rateRequiresMoreThanMaximum(dosage, options as CanonicalSupplyOptions, strength,
          ceiling as typeof ceiling & { value: number })) return [];
    } catch (error) {
      // An unmeasurable rate keeps its schedule; supply reports why.
      if (!(error instanceof MedicationQuantityCalculationError)) throw error;
    }
  }
  const requireExactPeriod = !(options as PhaseCountOptions).quantityEstimation;
  const range = hasAuthoredQuantityRange(dosage)
      ? executableDoseRange(dosage, capContext, requireExactPeriod) : undefined;
  const quantityCaps = range?.caps ?? executableQuantityCaps(dosage, capContext, false, requireExactPeriod);
  const occurrence: AdmissionCap | undefined = getTimingOccurrenceCap(dosage.schedule?.recurrence);
  if (quantityCaps.length || occurrence?.[prnDailyMaximum]) {
    const requestLimit = Math.floor(limit);
    let candidateLimit = requestLimit === 1 && !options.priorDoseTimes?.length && !quantityCaps.length
      ? 1 : Math.min(10000, Math.max(16, requestLimit * 4));
    const unsafeguarded: CanonicalAdministration = withoutOccurrenceCap({
      ...dosage,
      limits: dosage.limits?.filter((limit) => limit.scope !== "period"),
    });
    while (true) {
      const candidates = scheduleDue(unsafeguarded, { ...options, limit: candidateLimit,
        calendarEligibility: quantityAllowanceEligibility(dosage, options, timeZone, capContext, requireExactPeriod)
      } as PhaseCountOptions, detail);
      const accepted = applyQuantityCaps(
        unrecordedCountCandidates(candidates, options),
        quantityCaps,
        options.priorDoseTimes,
        timeZone,
        requestLimit,
        occurrence,
        range || occurrence?.[prnDailyMaximum] ? dosage : undefined,
        capContext
      );
      if (accepted.length >= requestLimit || candidates.length < candidateLimit || candidateLimit >= 10000)
        return accepted;
      candidateLimit = Math.min(10000, candidateLimit * 2);
    }
  }
  if (occurrence) {
    const requestedLimit = Math.floor(limit);
    let candidateLimit = Math.min(10000, Math.max(16, requestedLimit * 4));
    while (true) {
      const uncapped = scheduleDue(withoutOccurrenceCap(dosage), {
        ...options,
        limit: candidateLimit,
        priorDoseTimes: undefined,
        calendarEligibility: quantityAllowanceEligibility(dosage, options, timeZone, capContext, requireExactPeriod)
      } as PhaseCountOptions, detail);
      const capped = applyOccurrenceCap(
        unrecordedCountCandidates(uncapped, options),
        occurrence,
        options.priorDoseTimes,
        timeZone,
        requestedLimit
      );
      if (capped.length >= requestedLimit || uncapped.length < candidateLimit || candidateLimit >= 10000)
        return capped;
      candidateLimit = Math.min(10000, candidateLimit * 2);
    }
  }
  // Generate the displaced clock before the outer condition/cap wrappers
  // admit administrations, so civil buckets use actual administration dates.
  const administrationOffset = getAdministrationOffsetMinutes(dosage);
  if (administrationOffset !== undefined) {
    const delta = administrationOffset * 60000;
    const shifted = (value: Date | string, amount: number) =>
      formatZonedIso(new Date(coerceDate(value, "administration time").getTime() + amount), timeZone);
    const recurrence = dosage.schedule?.recurrence;
    // The explicit displacement locates the first administration even when
    // the remaining exact count has no resolved cadence. Enumerate that one
    // point only; complete supply and phase completion still need the rest.
    const firstPointOnly = hasKnownFirstDelayedPoint(dosage, options);
    const base: CanonicalAdministration = {
      ...dosage,
      delayMinutes: undefined,
      ...(firstPointOnly ? { schedule: { ...dosage.schedule, recurrence: {
        ...recurrence, count: 1, ...(recurrence?.countMax === undefined ? {} : { countMax: 1 })
      } } } : {})
    };
    const recorded = (options as PhaseCountOptions).countedActualTimes;
    let countedActualTimes: Set<number> | undefined;
    if (recorded) {
      countedActualTimes = new Set<number>();
      for (const at of recorded) countedActualTimes.add(at - delta);
    }
    const eventStatus = (options as PhaseCountOptions).explicitEventStatus;
    const eventDates = (options as PhaseCountOptions).explicitEventDateEligibility;
    const nominalDateEligibility = eventDates?.eligibleDate ? {
      eligibleDate: (date: Date) => eventDates.eligibleDate!(new Date(date.getTime() + delta)),
      eligibleDateOffsetMs: (eventDates.eligibleDateOffsetMs ?? 0) + delta,
    } : eventDates;
    const calendarEligibility = (options as PhaseCountOptions).calendarEligibility;
    const calendarAllowances = (options as PhaseCountOptions).deferredCalendarAllowances;
    const nominalCalendarAllowances = calendarAllowances
      ? { ...calendarAllowances, events: new Map<number, CalendarPeriodAllowance>() } : undefined;
    const nominalStatus: ExplicitEventStatus | undefined = eventStatus ? {
      ...eventStatus,
      from: eventStatus.from && new Date(eventStatus.from.getTime() - delta),
      end: eventStatus.end && new Date(eventStatus.end.getTime() - delta),
      eligibleDate: eventStatus.eligibleDate
        ? date => eventStatus.eligibleDate!(new Date(date.getTime() + delta)) : undefined,
      eligibleDateOffsetMs: eventStatus.eligibleDate ? (eventStatus.eligibleDateOffsetMs ?? 0) + delta : undefined,
    } : undefined;
    const nominalOptions: PhaseCountOptions = {
      ...options,
      explicitEventStatus: nominalStatus,
      explicitEventDateEligibility: nominalDateEligibility,
      deferredCalendarAllowances: nominalCalendarAllowances,
      calendarEligibility: calendarEligibility
        ? date => calendarEligibility(new Date(date.getTime() + delta)) : undefined,
      from: shifted(options.from, -delta),
      queryEnd: (options as PhaseCountOptions).queryEnd &&
        new Date((options as PhaseCountOptions).queryEnd!.getTime() - delta),
      eligibleFrom: (options as PhaseCountOptions).eligibleFrom &&
        new Date((options as PhaseCountOptions).eligibleFrom!.getTime() - delta),
      eligibleUntil: (options as PhaseCountOptions).eligibleUntil &&
        new Date((options as PhaseCountOptions).eligibleUntil!.getTime() - delta),
      priorDoseTimes: options.priorDoseTimes?.map((value) => shifted(value, -delta)),
      countedActualTimes,
      evaluateCondition: options.evaluateCondition
        ? (condition, at) => options.evaluateCondition!(condition, shifted(at, delta))
        : undefined,
    };
    const result = (clockAdmission && delta === 0
      ? nextDueDosesSingle(base, nominalOptions, clockAdmission, detail)
      : scheduleDue(base, nominalOptions, detail)).map(value => {
        const time = shifted(occurrenceTime(value), delta);
        if (typeof value === "string") return time;
        value.time = time;
        return value;
      });
    if (calendarAllowances && nominalCalendarAllowances) {
      calendarAllowances.actualPeriods = nominalCalendarAllowances.actualPeriods;
      // The same period identity follows the nominal-to-actual clock boundary.
      for (const [at, allowance] of nominalCalendarAllowances.events)
        calendarAllowances.events.set(at + delta, allowance);
    }
    if (eventStatus && nominalStatus) {
      eventStatus.possible ||= nominalStatus.possible;
      if (nominalStatus.unlocatedVisitDate) eventStatus.unlocatedVisitDate = true;
    }
    return result;
  }
  const config = resolveExecutionConfig(options, timeZone);
  const timing: CanonicalTiming | undefined = dosage.schedule;
  const phase = options as PhaseCountOptions;
  // A selective hold matches the event behind a coded clock.
  const clockOrigins: ResolvedClockOrigins | undefined = detail || phase.hold ? {} : undefined;
  const repeat = executionRecurrence(dosage, config, clockOrigins);
  const { clockOrigin, calendarEligibility } = phase;
  const boundsPeriod = validateRepeatBoundsPeriod(repeat, timeZone);
  const boundsStart = boundsPeriod.start;
  if (boundsStart && boundsStart > from) {
    from = boundsStart;
  }
  const effectiveOrderedAt = boundsStart && (!orderedAt || boundsStart > orderedAt) ? boundsStart : orderedAt;
  const historyOrigin = effectiveOrderedAt;
  const recordedPriorCount = priorCountInput === undefined && repeatOccurrenceCap(repeat ?? {}) !== undefined
    ? recordedUseInWindow(options.priorDoseTimes, historyOrigin, from)?.count : undefined;
  if (recordedPriorCount !== undefined) priorCount = recordedPriorCount;
  const needsDerivedPriorCount = priorCountInput === undefined && !dosage.asNeeded && recordedPriorCount === undefined;
  const baseTime = effectiveOrderedAt ?? phase.cadenceOrigin ?? from;
  // Edge lookups reuse this exact cadence, including a calendar start
  // supplied without orderedAt. Explicit events carry their own dates.
  if (phase.hold && !timing?.explicitEvents?.length) phase.hold.origin ??= baseTime;
  const courseEnd = earlierDate(
    timing && repeat
      ? earlierDate(resolveRepeatDurationCapEnd(dosage, baseTime, timeZone), boundsPeriod.end)
      : null,
    earlierDate(phase.eligibleUntil ?? null, phase.queryEnd ?? null)
  );
  if (timing) {
    const exactEvents = exactTimingEventOccurrences(
      dosage,
      timing,
      repeat,
      config,
      from,
      effectiveOrderedAt,
      courseEnd,
      timeZone,
      Math.floor(limit),
      priorCount,
      needsDerivedPriorCount,
      requiresCompleteSupplyTiming(options),
      (options as PhaseCountOptions).explicitEventStatus,
      (options as PhaseCountOptions).explicitEventDateEligibility,
      !!detail, (options as PhaseCountOptions).unlocatedVisitDate,
      (options as PhaseCountOptions).shortfall
    );
    if (exactEvents !== undefined) {
      return exactEvents;
    }
  }
  if (courseEnd && from >= courseEnd) return [];
  if (repeat && requiresActivityClock(dosage)) {
    const count = repeatOccurrenceCap(repeat);
    if ((count === undefined || count > priorCount) && requiresCompleteSupplyTiming(options) &&
        !hasUntimedSupplyCapacity(dosage))
      throw new MedicationQuantityCalculationError("timing-required",
        "The measured activity has no resolved administration times.");
    return [];
  }
  if (
    needsDerivedPriorCount &&
    effectiveOrderedAt &&
    timing &&
    repeat &&
    repeatOccurrenceCap(repeat) !== undefined
  ) {
    priorCount = derivePriorCountFromHistory(
      dosage,
      timing,
      repeat,
      config,
      effectiveOrderedAt,
      from,
      timeZone,
      clockOrigin,
      calendarEligibility,
      (options as PhaseCountOptions).explicitEventDateEligibility?.eligibleDate
    );
  }
  if (!timing || !repeat) {
    if (requiresCompleteSupplyTiming(options) && !isQuantityFreeProcedure(dosage))
      throw new MedicationQuantityCalculationError("timing-required",
        "The dosage has no executable frequency or dosing time for supply calculation.");
    return [];
  }
  const normalizedCount = repeatOccurrenceCap(repeat);
  if (normalizedCount === 0) {
    return [];
  }
  const remainingCount =
    normalizedCount === undefined ? undefined : Math.max(0, normalizedCount - priorCount);
  if (remainingCount === 0) {
    return [];
  }
  const effectiveLimit = remainingCount !== undefined ? Math.min(limit, remainingCount) : limit;
  if (isSingleAdministrationRepeat(repeat, dosage.schedule?.explicitEvents)) {
    if (dosage.asNeeded || parseActivityTimingExtensions(repeat)?.length) {
      return [];
    }
    // A single future-dated administration is anchored to the later of
    // the order instant and the explicit start, not to an earlier order.
    // Without orderedAt, a boundsPeriod.start still anchors the one-time
    // dose so later queries cannot execute it a second time.
    const anchor = effectiveOrderedAt ?? boundsStart ?? from;
    if (anchor < from || (courseEnd && anchor >= courseEnd)) {
      return [];
    }
    return [formatZonedIso(anchor, timeZone)].slice(0, effectiveLimit);
  }
  const results: Occurrence[] = [];
  const seen = new Set<string>();
  const dayFilter = new Set((repeat.dayOfWeek ?? []).map((day) => day.toLowerCase()));
  const enforceDayFilter = dayFilter.size > 0;
  const dayFilteredSeriesRepeat = resolveDayFilteredSeriesRepeat(repeat, enforceDayFilter);
  const calendarDays = resolveCalendarDaySelection(repeat, clockOrigin ?? baseTime, timeZone);
  const structuralOpening = (options as PhaseCountOptions).eligibleFrom;
  const wakingHours = generateWakingHoursIntervalSeries(
    dosage,
    timing,
    repeat,
    config,
    from,
    effectiveOrderedAt,
    courseEnd,
    timeZone,
    effectiveLimit,
    dayFilter,
    enforceDayFilter,
    calendarDays,
    options as PhaseCountOptions,
    !dosage.asNeeded,
    detail && ((iso, entry) => withOccurrenceOrigin(iso, typeof entry === "object" ? entry.origins : undefined))
  );
  if (wakingHours) return wakingHours;
  const elapsedOrigin = clockAnchoredElapsedOrigin(repeat, baseTime, timeZone);
  if (elapsedOrigin) {
    const doses = generateIntervalSeries(
      elapsedOrigin,
      from,
      effectiveLimit,
      repeat,
      timeZone,
      dayFilter,
      enforceDayFilter,
      orderedAt,
      courseEnd,
      calendarDays
    );
    const origins = detail ? clockEntry(repeat.clocks![0], true, clockOrigins?.derived).origins : undefined;
    return origins ? doses.map(iso => withOccurrenceOrigin(iso, origins)) : doses;
  }
  const whenCodes = repeat.anchors ?? [];
  const timeOfDayEntries = repeat.clocks ?? [];
  if (whenCodes.length > 0 || timeOfDayEntries.length > 0) {
    const cadenceAnchor = clockOrigin ?? resolveRepeatBoundsStart(repeat, timeZone) ?? orderedAt ?? phase.cadenceOrigin ?? from;
    // Supply needs no clock for a daypart that cannot fall in its window.
    const supplyEnd = (options as PhaseCountOptions).queryEnd;
    const needAllPositions = requiresCompleteSupplyTiming(options) &&
      !(supplyEnd && historyExcludesDaypart(repeat, config, from, supplyEnd, timeZone));
    const hold = (options as PhaseCountOptions).hold;
    const expanded = resolveExplicitClockEntries(dosage, repeat, config, enforceDayFilter, needAllPositions,
      !!detail || !!hold && (!!whenCodes.length || !!clockOrigins?.derived), clockOrigins?.derived);
    const includesImmediate = arrayIncludes(whenCodes, TimingEvent.Immediate);
    if (includesImmediate) {
      const immediateOrder = orderedAt ? effectiveOrderedAt : null;
      const immediateSource = immediateOrder ?? from;
      if ((!immediateOrder || immediateOrder >= from) && (!courseEnd || immediateSource < courseEnd)) {
        const instantIso = formatZonedIso(immediateSource, timeZone);
        if (!seen.has(instantIso)) {
          seen.add(instantIso);
          results.push(withOccurrenceOrigin(instantIso, detail ? [{ kind: "anchor", code: TimingEvent.Immediate }] : undefined));
        }
      }
    }
    if (results.length >= effectiveLimit) {
      return results.slice(0, effectiveLimit);
    }
    if (!canFallbackToCadence(repeat, expanded, enforceDayFilter)) {
      if (expanded.length === 0) {
        return results.slice(0, effectiveLimit);
      }
      // These entries are the slots that either visitor below will actually use.
      if (hold) hold.slots = expanded;
      if (hasDistributedClockFrequency(repeat, expanded, enforceDayFilter)) {
        return results
          .concat(
            generateFrequencyPerPeriodSeries(
              startOfLocalDay(cadenceAnchor, timeZone),
              from,
              effectiveLimit - results.length,
              repeat,
              timeZone,
              orderedAt,
              courseEnd,
              expanded,
              calendarDays,
              false,
              enforceDayFilter ? dayFilter : undefined,
              undefined,
              detail && ((iso, entry) => withOccurrenceOrigin(iso, typeof entry === "object" ? entry.origins : undefined))
            )
          )
          .slice(0, effectiveLimit);
      }
      // IMMEDIATE owns an order-time opportunity outside this clock visitor.
      const admission = includesImmediate ? undefined : clockAdmission;
      visitClockOccurrences(dosage, repeat, expanded, cadenceAnchor, from, effectiveOrderedAt, courseEnd,
        timeZone, effectiveLimit, dayFilter, enforceDayFilter, calendarDays, (zoned, origins) =>
          collectClockCandidate(zoned, timeZone, seen, results, effectiveLimit, admission, origins),
        structuralOpening, clockOrigin, calendarEligibility,
        (options as PhaseCountOptions).deferredCalendarAllowances,
        (options as PhaseCountOptions).countedActualTimes, !dosage.asNeeded, undefined, admission, !!detail,
        (options as PhaseCountOptions).explicitEventDateEligibility?.eligibleDate);
      return results.slice(0, effectiveLimit);
    }
  }
  const treatAsInterval = usesIntervalCadence(repeat);
  const supportsDayFilteredInterval = isDayFilteredIntervalSupported(repeat, enforceDayFilter);
  if (treatAsInterval && supportsDayFilteredInterval) {
    // Known code/repeat conflicts were rejected before dispatch. A compatible
    // interval recurrence advances from the order start in fixed units.
    const candidates = generateIntervalSeries(
      baseTime,
      from,
      effectiveLimit,
      repeat,
      timeZone,
      dayFilter,
      enforceDayFilter,
      orderedAt,
      courseEnd,
      calendarDays
    );
    return candidates;
  }
  if (dayFilteredSeriesRepeat) {
    return generateDayFilteredPeriodSeries({
      recurrence: dayFilteredSeriesRepeat,
      defaultFrequency: repeat.period !== undefined,
      timeZone,
      dayFilter,
      anchorDay: startOfLocalDay(baseTime, timeZone),
      from,
      to: courseEnd ?? undefined,
      orderedAt: effectiveOrderedAt,
      eligibleFrom: structuralOpening,
      calendarEligibility,
      deferredCalendarAllowances: (options as PhaseCountOptions).deferredCalendarAllowances,
      countedActualTimes: (options as PhaseCountOptions).countedActualTimes,
      inferPast: !dosage.asNeeded,
      clockAdmission,
      limit: effectiveLimit,
      defaultClock: inferredLocalClock(baseTime, timeZone),
      calendarDays,
    }).slice(0, effectiveLimit);
  }
  if (repeat.frequency && repeat.period && repeat.periodUnit) {
    // Pure frequency schedules (e.g., BID/TID) rely on institution clocks that
    // clinicians expect. These can be overridden via configuration when
    // facilities use bespoke medication rounds.
    const { clocks, daily, configured, origins } = resolveFrequencyCadence(dosage, timing, repeat, config, undefined, !!detail);
    const emit: FrequencyOccurrence<Occurrence> | undefined = origins?.size
      ? (iso, entry) => withOccurrenceOrigin(iso, typeof entry === "string" ? origins.get(entry) : undefined)
      : undefined;
    if (!daily) {
      return generateFrequencyPerPeriodSeries(
        baseTime,
        from,
        effectiveLimit,
        repeat,
        timeZone,
        orderedAt,
        courseEnd,
        clocks,
        calendarDays,
        configured,
        enforceDayFilter ? dayFilter : undefined,
        undefined,
        emit
      );
    }
    if (clocks.length === 0) return [];
    const hold = (options as PhaseCountOptions).hold;
    if (hold) hold.slots = clocks;
    // The configured clocks stay fixed while each civil day resolves its own offset.
    const clockParts = clocks.map(parseClockParts);
    let currentDay = startOfLocalDay(from, timeZone);
    let iterations = 0;
    const maxIterations = calendarScanLimit(currentDay, courseEnd, effectiveLimit, repeat);
    while (
      results.length < effectiveLimit &&
      iterations < maxIterations &&
      (!courseEnd || currentDay < courseEnd)
    ) {
      if (matchesCalendarDay(currentDay, dayFilter, enforceDayFilter, calendarDays, timeZone)) {
        for (let clockIndex = 0; clockIndex < clocks.length; clockIndex++) {
          const zoned = makeZonedDateFromDay(currentDay, timeZone, clockParts[clockIndex]);
          if (!zoned) {
            continue;
          }
          if (zoned < from) {
            continue;
          }
          if (orderedAt && zoned < orderedAt) {
            continue;
          }
          if (courseEnd && zoned >= courseEnd) {
            continue;
          }
          const iso = formatZonedIso(zoned, timeZone);
          if (!seen.has(iso)) {
            seen.add(iso);
            results.push(emit ? emit(iso, clocks[clockIndex]) : iso);
            if (results.length === effectiveLimit) {
              break;
            }
          }
        }
      }
      currentDay = addLocalDays(currentDay, 1, timeZone);
      iterations += 1;
    }
    return results.slice(0, effectiveLimit);
  }
  // Candidate-only scheduling may remain empty when cadence is incomplete.
  // Numeric supply must distinguish that unknown plan from an executed zero.
  if (requiresCompleteSupplyTiming(options))
    throw new MedicationQuantityCalculationError("timing-required",
      "The dosage has no executable frequency or dosing time for supply calculation.");
  return [];
}
/** Recorded in-course administrations replace nominal history for a finite
 * count. Outside-window or absent history leaves the existing replay intact. */
function recordedUseInWindow(
  stamps: readonly (Date | string)[] | undefined, origin: Date | null, before: Date
): { count: number; last: Date } | undefined {
  if (!origin || before <= origin || !stamps?.length) return undefined;
  let count = 0, last: Date | undefined;
  for (const stamp of stamps) {
    const actual = coerceDate(stamp, "priorDoseTimes");
    if (actual < origin || actual >= before) continue;
    count++;
    if (!last || actual > last) last = actual;
  }
  return last && { count, last };
}
function missingDayparts(repeat: CanonicalRecurrence, config: NextDueDoseConfig) {
  if (!repeat.anchors?.length || !repeat.clocks?.length ||
      repeat.frequency !== repeat.clocks.length + repeat.anchors.length || resolvedEventOffsetMinutes(repeat) !== undefined) return;
  const ranges = [];
  for (const anchor of repeat.anchors) {
    if (config.eventClock?.[anchor] || anchor === TimingEvent.Noon) continue;
    const range = DOSE_TARGET_DAYPART_CLOCK_RANGES.get(anchor);
    if (!range) return;
    ranges.push(range);
  }
  return ranges.length ? ranges : undefined;
}
/** A missing daypart cannot spend a count outside its civil hours.
 * On consecutive dates check both sides of midnight. A full intervening
 * day, shifted event or offset transition keeps ordinary strict replay. */
function historyExcludesDaypart(
  repeat: CanonicalRecurrence, config: NextDueDoseConfig, start: Date, end: Date, zone: string
): boolean {
  const ranges = missingDayparts(repeat, config);
  if (!ranges) return false;
  const first = getTimeParts(start, zone), last = getTimeParts(new Date(end.getTime() - 1), zone);
  if (calendarOffsetTransition(start, end, zone) !== undefined) return false;
  if (first.year !== last.year || first.month !== last.month || first.day !== last.day) {
    return ranges.every(range => range.startHour < range.endHour && first.hour >= range.endHour && last.hour < range.startHour) &&
      getLocalDayNumber(new Date(end.getTime() - 1), zone) === getLocalDayNumber(start, zone) + 1;
  }
  return ranges.every(range => range.startHour <= range.endHour
    ? first.hour >= range.endHour || last.hour < range.startHour
    : first.hour >= range.endHour && last.hour < range.startHour);
}

function derivePriorCountFromHistory(
  dosage: CanonicalAdministration,
  timing: CanonicalTiming,
  repeat: CanonicalRecurrence,
  config: NextDueDoseConfig,
  orderedAt: Date,
  from: Date,
  timeZone: string,
  clockOrigin?: Date,
  calendarEligibility?: (date: Date) => boolean,
  eligibleDate?: (date: Date) => boolean
): number {
  if (from <= orderedAt) {
    return 0;
  }
  const normalizedCount = repeatOccurrenceCap(repeat);
  if (normalizedCount === 0) {
    return 0;
  }
  const dayFilter = new Set((repeat.dayOfWeek ?? []).map((day) => day.toLowerCase()));
  const enforceDayFilter = dayFilter.size > 0;
  const dayFilteredSeriesRepeat = resolveDayFilteredSeriesRepeat(repeat, enforceDayFilter);
  const calendarDays = resolveCalendarDaySelection(repeat, clockOrigin ?? orderedAt, timeZone);
  const seen = new Set<string>();
  let count = 0;
  const recordCandidate = (candidate: Date | string | null) => {
    if (!candidate) return false;
    // Private series generators already bound and format their timestamps.
    // Only raw date candidates need the window check and zoned rendering.
    let iso: string;
    if (typeof candidate === "string") iso = candidate;
    else {
      if (candidate < orderedAt || candidate >= from) return false;
      iso = formatZonedIso(candidate, timeZone);
    }
    if (seen.has(iso)) {
      return false;
    }
    seen.add(iso);
    count += 1;
    return true;
  };
  const waking = generateWakingHoursIntervalSeries(dosage, timing, repeat, config, orderedAt,
    orderedAt, from, timeZone, normalizedCount ?? 100000, dayFilter,
    enforceDayFilter, calendarDays, { clockOrigin, calendarEligibility });
  if (waking) return waking.length;
  // The caller has already selected the later order/bounds origin, exactly
  // as future interval enumeration does. Earlier bounds cannot spend slots
  // on a different historical clock grid.
  const elapsedOrigin = clockAnchoredElapsedOrigin(repeat, orderedAt, timeZone);
  if (elapsedOrigin) {
    return generateIntervalSeries(
      elapsedOrigin,
      orderedAt,
      normalizedCount ?? 100000,
      repeat,
      timeZone,
      dayFilter,
      enforceDayFilter,
      orderedAt,
      from,
      calendarDays
    ).length;
  }
  const whenCodes = repeat.anchors ?? [];
  const timeOfDayEntries = repeat.clocks ?? [];
  if (whenCodes.length > 0 || timeOfDayEntries.length > 0) {
    const cadenceAnchor = clockOrigin ?? resolveRepeatBoundsStart(repeat, timeZone) ?? orderedAt ?? from;
    const expanded = resolveExplicitClockEntries(dosage, repeat, config, enforceDayFilter,
      !historyExcludesDaypart(repeat, config, orderedAt, from, timeZone));
    if (arrayIncludes(whenCodes, TimingEvent.Immediate)) {
      if (recordCandidate(orderedAt) && normalizedCount !== undefined && seen.size >= normalizedCount) {
        return count;
      }
    }
    if (!canFallbackToCadence(repeat, expanded, enforceDayFilter)) {
      if (expanded.length === 0) {
        return count;
      }
      if (hasDistributedClockFrequency(repeat, expanded, enforceDayFilter)) {
        return (
          count +
          generateFrequencyPerPeriodSeries(
            startOfLocalDay(cadenceAnchor, timeZone),
            orderedAt,
            (normalizedCount ?? 100000) - count,
            repeat,
            timeZone,
            orderedAt,
            from,
            expanded,
            calendarDays,
            false,
            enforceDayFilter ? dayFilter : undefined
          ).length
        );
      }
      visitClockOccurrences(dosage, repeat, expanded, cadenceAnchor, orderedAt, orderedAt, from,
        timeZone, normalizedCount ?? 1, dayFilter, enforceDayFilter, calendarDays, at => {
          recordCandidate(at);
          return normalizedCount !== undefined && seen.size >= normalizedCount;
        }, undefined, clockOrigin, calendarEligibility, undefined, undefined, true, undefined, undefined, false, eligibleDate);
      return count;
    }
  }
  const treatAsInterval = usesIntervalCadence(repeat);
  const supportsDayFilteredInterval = isDayFilteredIntervalSupported(repeat, enforceDayFilter);
  if (treatAsInterval && supportsDayFilteredInterval) {
    const increment = createIntervalStepper(repeat, timeZone);
    if (!increment) {
      return count;
    }
    let current = orderedAt;
    let guard = 0;
    const maxIterations = normalizedCount !== undefined ? normalizedCount * 1000 : 1000;
    while (current < from && guard < maxIterations) {
      if (matchesCalendarDay(current, dayFilter, enforceDayFilter, calendarDays, timeZone)) {
        if (recordCandidate(current) && normalizedCount !== undefined && seen.size >= normalizedCount) {
          return count;
        }
      }
      const next = increment(current);
      if (!next || next.getTime() === current.getTime()) {
        break;
      }
      current = next;
      guard += 1;
    }
    return count;
  }
  if (dayFilteredSeriesRepeat) {
    const generated = generateDayFilteredPeriodSeries({
      recurrence: dayFilteredSeriesRepeat,
      defaultFrequency: repeat.period !== undefined,
      timeZone,
      dayFilter,
      anchorDay: startOfLocalDay(orderedAt, timeZone),
      from: orderedAt,
      to: from,
      orderedAt,
      calendarEligibility,
      limit: normalizedCount ?? 31 * 365,
      defaultClock: inferredLocalClock(orderedAt, timeZone),
      calendarDays,
    });
    return generated.length;
  }
  if (repeat.frequency && repeat.period && repeat.periodUnit) {
    const { clocks, daily, configured } = resolveFrequencyCadence(dosage, timing, repeat, config);
    if (!daily) {
      const generated = generateFrequencyPerPeriodSeries(
          orderedAt,
          orderedAt,
          normalizedCount ?? 100000,
          repeat,
          timeZone,
          orderedAt,
          from,
          clocks,
          calendarDays,
          configured,
          enforceDayFilter ? dayFilter : undefined
        );
      if (count === 0) return generated.length;
      for (const candidate of generated) recordCandidate(candidate);
      return count;
    }
    if (clocks.length === 0) {
      return count;
    }
    let currentDay = startOfLocalDay(orderedAt, timeZone);
    let iterations = 0;
    const maxIterations = calendarScanLimit(currentDay, from, normalizedCount ?? 1);
    while (currentDay < from && iterations < maxIterations) {
      if (matchesCalendarDay(currentDay, dayFilter, enforceDayFilter, calendarDays, timeZone)) {
        for (const clock of clocks) {
          const zoned = makeZonedDateFromDay(currentDay, timeZone, clock);
          if (!zoned) {
            continue;
          }
          if (zoned < orderedAt || zoned >= from) {
            continue;
          }
          if (recordCandidate(zoned) && normalizedCount !== undefined && seen.size >= normalizedCount) {
            return count;
          }
        }
      }
      currentDay = addLocalDays(currentDay, 1, timeZone);
      iterations += 1;
    }
  }
  return count;
}
/** When a clock seeds an elapsed grid it does not enumerate the possible
 * local administration times, even on the opening day. */
function elapsedGridClock(repeat: CanonicalRecurrence): string | undefined {
  if (
    repeat.clocks?.length !== 1 ||
    repeat.anchors?.length ||
    (repeat.periodUnit !== DurationUnit.Second &&
      repeat.periodUnit !== DurationUnit.Minute &&
      repeat.periodUnit !== DurationUnit.Hour &&
      !(repeat.periodUnit === DurationUnit.Day && !Number.isInteger(repeat.period)) &&
      !(repeat.periodUnit === DurationUnit.Week && !Number.isInteger(repeat.period! * 7))) ||
    !usesIntervalCadence(repeat)
  )
    return undefined;
  return repeat.clocks[0];
}
/** A single explicit clock anchors an elapsed-time recurrence; it does not erase its period.
 * Calendar-day recurrences and explicit clock lists keep their existing wall-clock semantics.
 * @param repeat Typed interval and clock, never interpreted source text.
 * @param baseTime Effective start of the treatment phase.
 * @param timeZone Calendar zone for the first explicit wall-clock instant only.
 */
function clockAnchoredElapsedOrigin(
  repeat: CanonicalRecurrence,
  baseTime: Date,
  timeZone: string
): Date | undefined {
  const origin = elapsedGridClock(repeat);
  if (origin === undefined) return undefined;
  const clock = normalizeClock(origin);
  let day = startOfLocalDay(baseTime, timeZone);
  const first = makeZonedDateFromDay(day, timeZone, clock);
  if (first && first >= baseTime) return first;
  // A missing wall clock on the following date is a DST gap, not a change
  // from elapsed recurrence to a once-daily clock list.
  let next: Date | null;
  do {
    day = addLocalDays(day, 1, timeZone);
    next = makeZonedDateFromDay(day, timeZone, clock);
  } while (!next);
  return next;
}
/** Seek by source recurrence arithmetic, NOT by the requested output limit.
 * Elapsed seconds/minutes/hours and fractional days/weeks use a fixed multiplier. Whole
 * civil days/weeks jump by calendar day count with the original clock; month
 * jumps are safe when month-end clipping cannot change the anchor day.
 * All irregular calendar intervals retain their real stepper semantics.
 * This is only an initial position; eligibility and caps remain untouched. */
function seekIntervalNearQuery(
  base: Date, from: Date, repeat: CanonicalRecurrence, zone: string
): Date {
  if (from <= base || !repeat.period || !repeat.periodUnit) return base;
  const unit = repeat.periodUnit;
  const elapsedUnit =
    unit === DurationUnit.Second ? 1000 :
    unit === DurationUnit.Minute ? 60000 :
    unit === DurationUnit.Hour ? 3600000 :
    unit === DurationUnit.Day && !Number.isInteger(repeat.period) ? 86400000 :
    unit === DurationUnit.Week && !Number.isInteger(repeat.period * 7) ? 604800000 : undefined;
  if (elapsedUnit !== undefined) {
    const increment = repeat.period * elapsedUnit;
    const count = Math.max(0, Math.floor((from.getTime() - base.getTime()) / increment));
    return new Date(base.getTime() + count * increment);
  }
  const clock = getTimeParts(base, zone);
  const wholeDays =
    unit === DurationUnit.Day ? repeat.period :
    unit === DurationUnit.Week ? repeat.period * 7 : undefined;
  if (wholeDays !== undefined && Number.isInteger(wholeDays)) {
    const elapsedDays = getLocalDayNumber(from, zone) - getLocalDayNumber(base, zone);
    const count = Math.max(0, Math.floor(elapsedDays / wholeDays) - 1);
    return count ? addCalendarDaysAtClock(base, count * wholeDays, zone, clock) ?? base : base;
  }
  const months = unit === DurationUnit.Month ? repeat.period
    : unit === DurationUnit.Year ? repeat.period * 12 : undefined;
  if (months !== undefined && Number.isInteger(months) && clock.day <= 28) {
    const elapsedMonths = getLocalMonthIndex(from, zone) - getLocalMonthIndex(base, zone);
    const count = Math.max(0, Math.floor(elapsedMonths / months) - 1);
    return count ? addCalendarMonths(base, count * months, zone, clock) : base;
  }
  return base;
}

/**
 * Generates an interval-based series by stepping forward from the base time
 * until the requested number of timestamps have been produced.
 */
function generateIntervalSeries(
  baseTime: Date,
  from: Date,
  effectiveLimit: number,
  repeat: CanonicalRecurrence,
  timeZone: string,
  dayFilter: Set<string>,
  enforceDayFilter: boolean,
  orderedAt: Date | null,
  upperBound?: Date | null,
  calendarDays?: CalendarDaySelection
): string[] {
  const increment = createIntervalStepper(repeat, timeZone);
  if (!increment) {
    return [];
  }
  const results: string[] = [];
  const seen = new Set<string>();
  let current = seekIntervalNearQuery(baseTime, from, repeat, timeZone);
  // The day/month stepper captures its source clock on the FIRST call.
  // Seed it from the true anchor, not a DST-shifted jump target.
  if (current !== baseTime) increment(baseTime);
  let guard = 0;
  // The lookback is a separate concern from the number of emitted results.
  // A one-result request made months later is not a 1000-step history budget.
  while (current < from) {
    const next = increment(current);
    if (!next || next.getTime() === current.getTime()) break;
    current = next;
  }
  const maxIterations = effectiveLimit * 1000;
  while (results.length < effectiveLimit && guard < maxIterations && (!upperBound || current < upperBound)) {
    if (matchesCalendarDay(current, dayFilter, enforceDayFilter, calendarDays, timeZone)) {
      if (current < from) {
        // Ensure the current candidate respects the evaluation window.
        guard += 1;
        const next = increment(current);
        if (!next || next.getTime() === current.getTime()) {
          break;
        }
        current = next;
        continue;
      }
      if (orderedAt && current < orderedAt) {
        guard += 1;
        const next = increment(current);
        if (!next || next.getTime() === current.getTime()) {
          break;
        }
        current = next;
        continue;
      }
      if (upperBound && current >= upperBound) {
        break;
      }
      const iso = formatZonedIso(current, timeZone);
      if (!seen.has(iso)) {
        seen.add(iso);
        results.push(iso);
      }
    }
    const next = increment(current);
    if (!next || next.getTime() === current.getTime()) {
      break;
    }
    current = next;
    guard += 1;
  }
  return results.slice(0, effectiveLimit);
}
/** Evenly place a frequency within a multi-day/non-daily period when no
 * weekday or event anchors were supplied. Calendar periods retain the local
 * anchor clock and use whole-day offsets where possible (2/week => day 0 and
 * day 3), avoiding surprising half-day wall-clock drift.
 */
type FrequencyOccurrence<T extends Occurrence> = (iso: string, entry?: string | ClockEntry, atOrigin?: boolean) => T;
function generateFrequencyPerPeriodSeries<T extends Occurrence = string>(
  baseTime: Date,
  from: Date,
  effectiveLimit: number,
  repeat: CanonicalRecurrence,
  timeZone: string,
  orderedAt: Date | null,
  upperBound?: Date | null,
  clocks: readonly (string | ClockEntry)[] = [],
  calendarDays?: CalendarDaySelection,
  configuredClock = false,
  dayFilter?: Set<string>,
  calendarEligibility?: (at: Date, periodDays: number) => boolean,
  emit?: FrequencyOccurrence<T>
): T[] {
  const frequency = positiveInteger(repeat.frequency);
  const period = positiveNumber(repeat.period);
  const periodUnit = repeat.periodUnit;
  if (!frequency || !period || !periodUnit || effectiveLimit <= 0) return [];
  const calendarInterval = normalizedCalendarInterval(period, periodUnit);
  // Explicit calendar clocks own the same hour across a DST boundary.
  // Only exact per-day clock schedules take this branch: ordinary elapsed
  // intervals and generic frequency distributions keep their old semantics.
  const dayCount =
    periodUnit === DurationUnit.Day ? period : periodUnit === DurationUnit.Week ? period * 7 : undefined;
  const exactDailyClocks =
    dayCount !== undefined &&
    Number.isInteger(dayCount) &&
    clocks.length > 0 &&
    frequency === dayCount * clocks.length;
  // An integral FHIR day/week period is a CALENDAR interval even with no
  // specified clock: q7d/once-weekly preserves the source local clock at
  // DST, just like 7/21d and 42/21d. Only explicit hour/minute/second units
  // (q24h/q168h), fractional periods and other elapsed definitions drift.
  const clocklessCalendarPeriod =
    dayCount !== undefined && Number.isInteger(dayCount) && dayCount >= 1 && clocks.length === 0;
  const advanceCycle =
    exactDailyClocks || clocklessCalendarPeriod
      ? calendarDayStepper(baseTime, dayCount!, timeZone)
      : createIntervalStepper({ period, periodUnit }, timeZone);
  // A gap-adjusted calendar boundary does not replace the source clock for
  // later inferred slots, including slots inside a month/year period.
  const implicitClock = calendarInterval && clocks.length === 0 ? toLocalClock(baseTime, timeZone) : undefined;
  const inferredMilliseconds = !configuredClock && !repeat.clocks?.length && !repeat.anchors?.length
    ? baseTime.getUTCMilliseconds() : 0;
  if (!advanceCycle) return [];
  const results: T[] = [];
  const seen = new Set<string>();
  const selectedDetails = emit ? new Map<string, OccurrenceWithOrigin>() : undefined;
  let earliestDayShift = 0;
  let latestDayShift = 0;
  const firstShift = typeof clocks[0] === "object" ? clocks[0].dayShift : 0;
  let interlacingClocks = false;
  for (const entry of clocks) {
    const shift = typeof entry === "object" ? entry.dayShift : 0;
    earliestDayShift = Math.min(earliestDayShift, shift);
    latestDayShift = Math.max(latestDayShift, shift);
    interlacingClocks ||= shift !== firstShift;
  }
  const elapsedRange = clockOffsetRange(clocks);
  const pending = interlacingClocks || elapsedRange?.differingOffsets
    ? new ChronologicalQueue<{ at: number; occurrence: T; serial: number }>() : undefined;
  let serial = 0;
  let cycleStart = baseTime;
  let elapsedClockOffsets: number[] | undefined;
  let elapsedEntries: Map<number, string | ClockEntry> | undefined;
  if (!calendarInterval) {
    const firstEnd = advanceCycle(baseTime);
    if (!firstEnd || firstEnd <= baseTime) return results;
    const width = firstEnd.getTime() - baseTime.getTime();
    if (configuredClock && clocks.length === frequency) {
      const offsets: number[] = [];
      for (const entry of clocks) {
        const clock = typeof entry === "string" ? { time: entry, dayShift: 0 } : entry;
        let at = resolveExpandedTime(baseTime, clock, timeZone);
        if (at && at < baseTime) at = resolveExpandedTime(addLocalDays(baseTime, 1, timeZone), clock, timeZone);
        if (!at || at < baseTime || at >= firstEnd) break;
        const offset = at.getTime() - baseTime.getTime();
        offsets.push(offset);
        if (emit) (elapsedEntries ??= new Map()).set(offset, entry);
      }
      // Select positions once, then retain the authored elapsed cycle across clock changes.
      if (offsets.length === frequency) elapsedClockOffsets = offsets.sort((a, b) => a - b);
    }
    let seek = latestDayShift ? addLocalDays(from, -latestDayShift, timeZone) : from;
    if (elapsedRange?.high) {
      const eventFloor = new Date(from.getTime() - elapsedRange.high);
      if (eventFloor < seek) seek = eventFloor;
    }
    const periods = Math.max(0, Math.floor((seek.getTime() - baseTime.getTime()) / width));
    cycleStart = new Date(baseTime.getTime() + periods * width);
  }
  // Locating the current calendar period does not spend the result budget.
  while (true) {
    const next = advanceCycle(cycleStart);
    if (!next || next <= cycleStart) return results;
    if ((latestDayShift ? addLocalDays(next, latestDayShift, timeZone) : next) > from ||
        elapsedRange && next.getTime() + elapsedRange.high > from.getTime()) break;
    cycleStart = next;
  }
  let guard = 0;
  const maxCycles = Math.max(366, effectiveLimit * 366);
  while (
    results.length < effectiveLimit &&
    guard < maxCycles &&
    (!upperBound ||
      (earliestDayShift ? addLocalDays(cycleStart, earliestDayShift, timeZone) : cycleStart) < upperBound ||
      elapsedRange && cycleStart.getTime() + elapsedRange.low < upperBound.getTime())
  ) {
    const cycleEnd = advanceCycle(cycleStart);
    if (!cycleEnd || cycleEnd <= cycleStart) break;
    const spanDays = calendarInterval
      ? Math.max(1, getLocalDayNumber(cycleEnd, timeZone) - getLocalDayNumber(cycleStart, timeZone))
      : 0;
    const baseClock = implicitClock ?? toLocalClock(cycleStart, timeZone);
    // Explicit daily clocks must remain authoritative when a multi-day
    // frequency is their exact total (e.g. 42 doses/21 days at 08:00/20:00).
    // Without a matching clock count, retain the existing distributor.
    const clockedDays = calendarInterval && clocks.length > 0 && frequency === spanDays * clocks.length;
    // A cycle may begin partway through a local day. The first day's
    // earlier clocks are excluded, but the following boundary day's
    // earlier clocks still belong to this cycle. Inspect that final
    // partial day instead of silently scheduling one dose fewer.
    const candidates = frequency + (clockedDays ? clocks.length : 0);
    for (let index = 0; index < candidates && results.length < effectiveLimit; index++) {
      let candidate: Date | null;
      let origin: string | ClockEntry | undefined;
      let shiftedClock = false;
      let elapsedEvent = false;
      if (implicitClock && index === 0) {
        // Zero displacement already has an exact instant, including which
        // occurrence of a folded wall clock and its source milliseconds.
        candidate = cycleStart;
      } else if (calendarInterval && (frequency <= spanDays || clockedDays || clocklessCalendarPeriod)) {
        const entry = clocks[index % Math.max(1, clocks.length)];
        origin = entry;
        const dayShift = typeof entry === "object" ? entry.dayShift : 0;
        shiftedClock = dayShift !== 0;
        elapsedEvent = typeof entry === "object" && entry.elapsedOffsetMinutes !== undefined;
        // Cross-midnight shifted clocks are already accounted for by their
        // source day; an extra shifted anchor could invent a next-cycle dose.
        if (index >= frequency && shiftedClock) continue;
        const day = addLocalDays(
          startOfLocalDay(cycleStart, timeZone),
          (clockedDays ? Math.floor(index / clocks.length) : Math.floor((index * spanDays) / frequency)),
          timeZone
        );
        const clock = typeof entry === "string" ? entry : entry?.time ?? baseClock;
        // The inferred original clock survives DST gaps as a valid
        // calendar boundary, without permanently adopting a gap shift.
        if (implicitClock) {
          // Distribute 42/21d into two source-clock-anchored slots per
          // calendar date. Fractional elapsed Date milliseconds would drift
          // across DST and even produce invalid fractional ISO offsets.
          const exactDay = (index * spanDays) / frequency;
          // <= one dose/day uses its original whole-day slots (2/week
          // means day 0 and day 3, not day 3 at noon). Only multiple
          // administrations per local date need fractional clocks.
          const fractionalDay = frequency > spanDays ? exactDay - Math.floor(exactDay) : 0;
          const [hour, minute, second] = clock.split(":").map(Number);
          const totalSeconds =
            (hour ?? 0) * 3600 + (minute ?? 0) * 60 + (second ?? 0) + Math.round(fractionalDay * 86400);
          const shiftedDay = Math.floor(totalSeconds / 86400);
          const clockSeconds = ((totalSeconds % 86400) + 86400) % 86400;
          const localDay = shiftedDay ? addLocalDays(day, shiftedDay, timeZone) : day;
          const parts = getTimeParts(localDay, timeZone);
          candidate = calendarBoundaryDate(
            timeZone,
            parts.year,
            parts.month,
            parts.day,
            Math.floor(clockSeconds / 3600),
            Math.floor((clockSeconds % 3600) / 60),
            clockSeconds % 60
          );
        } else {
          candidate = typeof entry === "object"
            ? resolveExpandedTime(day, entry, timeZone)
            : makeZonedDateFromDay(day, timeZone, clock);
        }
        // Inferred calendar clocks inherit the source fractional second.
        // Authored/caller-configured clocks and elapsed distributions retain their own precision.
        if (candidate && inferredMilliseconds) candidate.setUTCMilliseconds(inferredMilliseconds);
      } else {
        if (elapsedClockOffsets) origin = elapsedEntries?.get(elapsedClockOffsets[index]);
        candidate = new Date(
          cycleStart.getTime() + (elapsedClockOffsets?.[index] ??
            Math.floor(((cycleEnd.getTime() - cycleStart.getTime()) * index) / frequency))
        );
      }
      // Meal offsets may place the administration outside its anchor cycle.
      // Keep those occurrences when they are inside the actual query window.
      if (
        !candidate ||
        candidate < from ||
        // An elapsed event offset may cross the actual cycle fence even
        // when its nominal wall-clock dayShift is zero. The source-day
        // extra-candidate rule above still uses only that nominal shift.
        (!shiftedClock && !elapsedEvent && (candidate < cycleStart || candidate >= cycleEnd)) ||
        (orderedAt && candidate < orderedAt) ||
        (upperBound && candidate >= upperBound) ||
        (dayFilter && !dayFilter.has(getLocalWeekday(candidate, timeZone))) ||
        !matchesCalendarDaySelection(candidate, calendarDays, timeZone) ||
        (calendarEligibility && !calendarEligibility(candidate, spanDays))
      )
        continue;
      const iso = formatZonedIso(candidate, timeZone);
      if (!seen.has(iso)) {
        seen.add(iso);
        let occurrence = emit ? emit(iso, origin, candidate.getTime() === baseTime.getTime()) : iso as T;
        if (selectedDetails) {
          const selected: OccurrenceWithOrigin = typeof occurrence === "string" ? { time: occurrence } : occurrence;
          // Coalescing belongs to this occurrence, not the reusable clock entry.
          if (selected.origins) selected.origins = selected.origins.slice();
          selectedDetails.set(iso, selected);
          occurrence = selected as T;
        }
        if (pending) pending.push({ at: candidate.getTime(), occurrence, serial: serial++ });
        else results.push(occurrence);
      } else if (emit) {
        const additional = emit(iso, origin, candidate.getTime() === baseTime.getTime());
        if (typeof additional !== "string" && additional.origins?.length)
          mergeDueOrigins(selectedDetails!.get(iso)!.origins ??= [], additional.origins);
      }
    }
    cycleStart = cycleEnd;
    if (pending) {
      // An unvisited cycle can only emit on or after its earliest shifted
      // anchor day. Drain proven earlier events before spending result slots.
      let before = startOfLocalDay(earliestDayShift
        ? addLocalDays(cycleStart, earliestDayShift, timeZone) : cycleStart, timeZone).getTime();
      if (elapsedRange) before = Math.min(before,
        startOfLocalDay(cycleStart, timeZone).getTime() + elapsedRange.low);
      while (pending.first() && pending.first()!.at < before && results.length < effectiveLimit)
        results.push(pending.pop()!.occurrence);
    }
    guard += 1;
  }
  while (pending?.first() && results.length < effectiveLimit) results.push(pending.pop()!.occurrence);
  return results;
}
/**
 * Builds a function that advances a Date according to repeat.period/unit.
 *
 * @param repeat FHIR repeat object containing `period` and `periodUnit`.
 * @param timeZone IANA timezone used for calendar-aware month/year stepping.
 * @returns Stepper function advancing one interval, or `null` when unsupported.
 */
function createIntervalStepper(
  repeat: CanonicalRecurrence,
  timeZone: string
): ((value: Date) => Date | null) | null {
  const { period, periodUnit } = repeat;
  if (!period || !periodUnit) {
    return null;
  }
  if (periodUnit === "s" || periodUnit === "min" || periodUnit === "h") {
    const multiplier = periodUnit === "s" ? 1000 : periodUnit === "min" ? 60 * 1000 : 60 * 60 * 1000;
    const delta = period * multiplier;
    return (value: Date) => new Date(value.getTime() + delta);
  }
  if (periodUnit === "d" || periodUnit === "wk") {
    const days = period * (periodUnit === "wk" ? 7 : 1);
    if (Number.isInteger(days)) {
      // A source period in days/weeks is a local calendar recurrence.
      // This is distinct from explicitly elapsed q24h/q168h, which use
      // the hour branch above. Capture the original civil clock once:
      // a spring-gap 02:30->03:30 must not permanently change the series.
      let sourceClock: Pick<TimeParts, "hour" | "minute" | "second"> | undefined;
      return (instant) => {
        if (!sourceClock) sourceClock = getTimeParts(instant, timeZone);
        return addCalendarDaysAtClock(instant, days, timeZone, sourceClock);
      };
    }
    const delta = days * 24 * 60 * 60 * 1000;
    return (instant) => new Date(instant.getTime() + delta);
  }
  if (periodUnit === "mo" || periodUnit === "a") {
    const months = periodUnit === "mo" ? period : period * 12;
    let clock: Pick<TimeParts, "hour" | "minute" | "second"> | undefined;
    return (value: Date) => {
      // Calendar intervals retain their clock across DST, but each step
      // advances the prior day, including any shorter-month clamping.
      if (!clock) {
        const { hour, minute, second } = getTimeParts(value, timeZone);
        clock = { hour, minute, second };
      }
      return addCalendarMonths(value, months, timeZone, clock);
    };
  }
  return null;
}
/**
 * Determines whether interval stepping can safely combine with a day-of-week filter.
 *
 * @param repeat FHIR timing repeat object containing period unit metadata.
 * @param enforceDayFilter Whether a `dayOfWeek` filter is active for this schedule.
 * @returns `true` when interval stepping should be used directly; otherwise fallback logic is required.
 */
function isDayFilteredIntervalSupported(repeat: CanonicalRecurrence, enforceDayFilter: boolean): boolean {
  // An explicit month-day chooses the date inside each eligible month. Stepping
  // from the order's day-of-month can miss every selected date.
  if (repeat.monthDays?.length && (repeat.periodUnit === DurationUnit.Month || repeat.periodUnit === DurationUnit.Year)) return false;
  if (!enforceDayFilter) {
    return true;
  }
  return (
    repeat.periodUnit === "s" ||
    repeat.periodUnit === "min" ||
    repeat.periodUnit === "h" ||
    (repeat.periodUnit === "d" && weekdayWholeWeekPeriod(repeat, enforceDayFilter) === undefined) ||
    (repeat.periodUnit === "wk" && repeat.period !== undefined && !Number.isInteger(repeat.period))
  );
}
function inferredLocalClock(at: Date, timeZone: string): string {
  const clock = toLocalClock(at, timeZone), milliseconds = at.getUTCMilliseconds();
  return milliseconds ? clock + "." + pad(milliseconds, 3) : clock;
}
type DayFilteredPeriodSeriesOptions = {
  recurrence: CanonicalRecurrence;
  /** A temporary shorthand period must not create an authored frequency default. */
  defaultFrequency: boolean;
  timeZone: string;
  dayFilter: Set<string>;
  anchorDay: Date;
  from: Date;
  to?: Date;
  orderedAt?: Date | null;
  eligibleFrom?: Date;
  calendarEligibility?: (date: Date) => boolean;
  deferredCalendarAllowances?: CalendarFrequencyAllowances;
  countedActualTimes?: ReadonlySet<number>;
  inferPast?: boolean;
  clockAdmission?: GuardedClockAdmission;
  limit: number;
  defaultClock?: string;
  calendarDays?: CalendarDaySelection;
};
/**
 * Expands weekly/monthly/yearly day-filtered schedules into concrete dose timestamps.
 *
 * @param options Configuration describing bounds, cadence, and clock defaults.
 * @param options.repeat FHIR repeat block driving cadence and cycle alignment.
 * @param options.timeZone IANA timezone used for local weekday and clock resolution.
 * @param options.dayFilter Set of lowercased weekdays that are allowed (e.g. `mon`, `tue`).
 * @param options.anchorDay Cycle anchor day used to determine period alignment.
 * @param options.from Inclusive lower bound for candidate timestamps.
 * @param options.to Optional exclusive upper bound for candidate timestamps.
 * @param options.orderedAt Optional lower bound representing the order start.
 * @param options.limit Maximum number of timestamps to emit.
 * @param options.defaultClock Default local clock (`HH:MM:SS`) when no explicit clock is provided.
 * @returns Sorted zoned ISO timestamps matching the requested cadence and bounds.
 */
function generateDayFilteredPeriodSeries(options: DayFilteredPeriodSeriesOptions): string[] {
  const { recurrence: repeat, timeZone, dayFilter, anchorDay, from, to,
    orderedAt, eligibleFrom, calendarEligibility, deferredCalendarAllowances, countedActualTimes,
    inferPast, defaultFrequency, limit, defaultClock, calendarDays, clockAdmission } = options;
  if (limit <= 0) return [];
  const results: string[] = [];
  const seen = new Set<string>();
  visitClockOccurrences(undefined, repeat, [{ time: defaultClock ?? "08:00:00", dayShift: 0 }],
    anchorDay, from, orderedAt ?? null, to, timeZone, limit, dayFilter,
    dayFilter.size > 0, calendarDays, at =>
      collectClockCandidate(at, timeZone, seen, results, limit, clockAdmission),
    eligibleFrom, undefined, calendarEligibility, deferredCalendarAllowances, countedActualTimes, inferPast, defaultFrequency, clockAdmission);
  return results;
}
/** Deduplication precedes raw-candidate accounting and clinical admission.
 * Exhausting the existing search budget is not a treatment completion. */
function collectClockCandidate<T extends Occurrence>(
  date: Date, zone: string, seen: Set<string>, results: T[], limit: number,
  admission?: GuardedClockAdmission, origins?: DueDoseOrigin[]
): boolean {
  const iso = formatZonedIso(date, zone);
  if (!seen.has(iso)) {
    seen.add(iso);
    // A coalesced detail buffer may acquire origins after the first selector
    // emits, before the visitor returns. Keep that occurrence-local reference.
    if (!admission?.handled || admission.accepts(iso)) results.push((origins ? { time: iso, origins } : iso) as T);
  }
  return admission?.handled
    ? seen.size >= 10000 || results.length >= admission.limit
    : results.length >= limit;
}

/** Resolved clock entries are sorted by dayShift. The last entry determines
 * how many earlier anchor dates may still yield an event inside this query. */
function firstClockAnchorDay(
  from: Date, entries: readonly ExpandedTime[], zone: string, orderedAt?: Date | null,
  elapsedRange?: { low: number; high: number }
): Date {
  const shift = entries[entries.length - 1]?.dayShift ?? 0;
  // Unshifted clocks need only the query's civil date. Their consumers bound
  // each instant and use addLocalDays to normalize the following date.
  // Nonpositive offsets cannot bring an earlier source day into the query.
  // A later order floor keeps the existing normalized/clamped path below.
  if (shift === 0 && entries[0]?.dayShift === 0 &&
      (!elapsedRange || (elapsedRange.high === 0 &&
        (!orderedAt || orderedAt.getTime() <= from.getTime())))) return from;
  const day = startOfLocalDay(from, zone);
  if (!elapsedRange && shift <= 0) return day;
  let first = shift > 0 ? addLocalDays(day, -shift, zone) : day;
  if (elapsedRange?.high) {
    const eventDay = startOfLocalDay(new Date(from.getTime() - elapsedRange.high), zone);
    if (eventDay < first) first = eventDay;
  }
  const treatmentDay = orderedAt ? startOfLocalDay(orderedAt, zone) : undefined;
  return treatmentDay && treatmentDay > first ? treatmentDay : first;
}
/** A nominal collision involving an elapsed event offset is
 * provisional until both instants are resolved on a selected source day.
 * Use the same declared daily count, including a code-only daily count. */
function measuredDailyLimit(dosage: CanonicalAdministration): { count: number; reason: string } | undefined {
  const timing = dosage.schedule, recurrence = timing?.recurrence;
  if (!timing || !recurrence?.anchors?.length || dosage.asNeeded) return;
  const count = recurrence.frequency ?? compatibleDailyCount(timing, recurrence);
  if (!count || (recurrence.clocks?.length ?? 0) + recurrence.anchors.length <= count) return;
  const reason = dailyClockConflict(recurrence.frequency !== undefined ? dosage : {
    ...dosage, schedule: { ...timing, recurrence: { ...recurrence, frequency: count, period: 1, periodUnit: DurationUnit.Day } }
  });
  return reason ? { count, reason: formatDailyPositionConflict(reason) } : undefined;
}
/** Walk the selected clock opportunities once. The consumer owns representation
 * and deduplication, and stops only after its accepted result limit is reached. */
function visitClockOccurrences(
  dosage: CanonicalAdministration | undefined,
  repeat: CanonicalRecurrence, expanded: readonly ClockEntry[], cadenceAnchor: Date,
  from: Date, orderedAt: Date | null, courseEnd: Date | null | undefined,
  timeZone: string, effectiveLimit: number, dayFilter: Set<string>, enforceDayFilter: boolean,
  calendarDays: CalendarDaySelection | undefined, emit: (at: Date, origins?: DueDoseOrigin[]) => boolean,
  eligibleFrom?: Date, clockOrigin?: Date, calendarEligibility?: (date: Date) => boolean,
  deferredCalendarAllowances?: CalendarFrequencyAllowances,
  countedActualTimes?: ReadonlySet<number>, inferPast = true,
  defaultFrequency = repeat.period !== undefined,
  clockAdmission?: GuardedClockAdmission,
  capture = false,
  eligibleDate?: (date: Date) => boolean
): void {
  const fromTime = from.getTime();
  const orderedTime = orderedAt?.getTime();
  const eligibleTime = eligibleFrom?.getTime();
  const endTime = courseEnd?.getTime();
  const elapsedRange = clockOffsetRange(expanded);
  const dailyLimit = dosage && elapsedRange?.differingOffsets ? measuredDailyLimit(dosage) : undefined;
  let currentDay = firstClockAnchorDay(from, expanded, timeZone, clockOrigin ?? orderedAt, elapsedRange);
  const firstShift = expanded[0].dayShift;
  // The existing weekday-series allowance also owns explicit clocks: frequency
  // counts administrations across the selected weekday/clock opportunities.
  // Shifted anchors retain their chronological merge policy. When every
  // possible opportunity fits, the ordinary clock walk needs no quota state.
  const frequencyPeriodMonths = repeat.periodUnit === DurationUnit.Month || repeat.periodUnit === DurationUnit.Year
    ? normalizedCalendarInterval(repeat.period ?? 1, repeat.periodUnit)?.months : undefined;
  const wholeWeeks = repeat.periodUnit === DurationUnit.Week ? positiveInteger(repeat.period ?? 1)
    : weekdayWholeWeekPeriod(repeat, enforceDayFilter);
  const calendarAllowanceApplies = enforceDayFilter || calendarDays !== undefined ||
    (repeat.period !== undefined && (wholeWeeks !== undefined || frequencyPeriodMonths !== undefined));
  // Fractional weeks retain their existing alignment; a seven-day quota
  // cannot stand in for their authored fractional period.
  const defaultForPeriod = defaultFrequency &&
    (repeat.periodUnit !== DurationUnit.Week || positiveInteger(repeat.period) !== undefined);
  const frequency = (repeat.periodUnit === DurationUnit.Week || wholeWeeks !== undefined || frequencyPeriodMonths !== undefined) &&
    calendarAllowanceApplies
    ? positiveInteger(repeat.frequency ?? (defaultForPeriod ? 1 : undefined)) : undefined;
  const frequencyPeriodDays = (wholeWeeks ?? 1) * 7;
  // Filtered weekly allowances span all selected days in their period.
  // Unfiltered clocks and month/year selectors retain their original date grid.
  const fullPeriodFrequency = frequency !== undefined && enforceDayFilter &&
    wholeWeeks !== undefined;
  const maximumOpportunities = (enforceDayFilter ? dayFilter.size : 7) * expanded.length *
    (frequencyPeriodMonths === undefined ? wholeWeeks ?? 1 : Math.ceil(frequencyPeriodMonths * 31 / 7));
  const periodFrequency = frequency !== undefined &&
    (frequency < maximumOpportunities || countedActualTimes?.size) ? frequency : undefined;
  if (clockAdmission) {
    clockAdmission.handled = true;
    // Calendar allowances already filter before emission. Keep their scan
    // horizon, but stop after the requested number of accepted visits too.
    // Plain clocks filter on emission and need the full raw candidate budget.
    if (periodFrequency === undefined) effectiveLimit = 10000;
  }
  const anchorNumber = periodFrequency === undefined && !fullPeriodFrequency
    ? 0 : getLocalDayNumber(cadenceAnchor, timeZone);
  const anchorMonth = periodFrequency !== undefined && frequencyPeriodMonths !== undefined
    ? getLocalMonthIndex(cadenceAnchor, timeZone) : 0;
  const periodOf = (day: Date, dayNumber?: number) => frequencyPeriodMonths === undefined
    ? Math.floor(((dayNumber ?? getLocalDayNumber(day, timeZone)) - anchorNumber) / frequencyPeriodDays)
    : Math.floor((getLocalMonthIndex(day, timeZone) - anchorMonth) / frequencyPeriodMonths);
  if (periodFrequency !== undefined) {
    // Earlier opportunities spend this complete source period's allowance.
    // Month/year periods begin with their source calendar month, even when
    // the order itself starts partway through that month.
    const period = Math.max(0, periodOf(currentDay));
    currentDay = frequencyPeriodMonths === undefined
      ? addLocalDays(cadenceAnchor, period * frequencyPeriodDays, timeZone)
      : addCalendarMonths(addLocalDays(cadenceAnchor, 1 - getTimeParts(cadenceAnchor, timeZone).day, timeZone),
        period * frequencyPeriodMonths, timeZone);
  }
  let actualPeriods = deferredCalendarAllowances?.actualPeriods;
  if (!actualPeriods && periodFrequency !== undefined && countedActualTimes?.size) {
    actualPeriods = new Map();
    // Build once per calendar owner, including a lazy repeated/shared phase.
    // Its period index is the same index used by nominal source days below.
    for (const at of countedActualTimes) {
      if (orderedTime !== undefined && at < orderedTime ||
          eligibleTime !== undefined && at < eligibleTime ||
          endTime !== undefined && at >= endTime) continue;
      const actualDate = new Date(at);
      let matchedPeriod: number | undefined;
      // Only an exact known displaced opportunity establishes a different
      // source period. Unmatched actual use retains its actual-day policy.
      if (elapsedRange || firstShift !== 0 || expanded[expanded.length - 1].dayShift !== 0) {
        const actualDay = startOfLocalDay(actualDate, timeZone);
        for (const entry of expanded) {
          const nominalDay = entry.elapsedOffsetMinutes !== undefined
            ? startOfLocalDay(new Date(at - entry.elapsedOffsetMinutes! * 60000), timeZone)
            : entry.dayShift && (!entry.windowRound || inferredLocalClock(actualDate, timeZone) < entry.time)
              ? addLocalDays(actualDay, -entry.dayShift, timeZone) : actualDay;
          const sourceDay = getLocalDayNumber(nominalDay, timeZone);
          if (!matchesCalendarDay(nominalDay, dayFilter, enforceDayFilter, calendarDays, timeZone) ||
              (fullPeriodFrequency ? sourceDay < anchorNumber
                : !clockCadenceEligible(nominalDay, cadenceAnchor, repeat, timeZone, enforceDayFilter)) ||
              resolveExpandedTime(nominalDay, entry, timeZone)?.getTime() !== at) continue;
          const candidate = periodOf(nominalDay, sourceDay);
          if (matchedPeriod !== undefined && matchedPeriod !== candidate) {
            matchedPeriod = undefined;
            break;
          }
          matchedPeriod = candidate;
        }
      }
      const period = matchedPeriod ?? periodOf(actualDate);
      if (period < 0) continue;
      let times = actualPeriods.get(period);
      if (!times) actualPeriods.set(period, times = new Set());
      times.add(at);
    }
    if (deferredCalendarAllowances) deferredCalendarAllowances.actualPeriods = actualPeriods;
  }
  let selectedPeriod = -1;
  let selectedTimes: Set<number> | undefined;
  const periodAllowances = (deferredCalendarAllowances || actualPeriods?.size) && periodFrequency !== undefined
    ? new WeakMap<Set<number>, CalendarPeriodAllowance>() : undefined;
  // Shifted anchors can interlace adjacent source days. Keep their existing
  // chronological merge before either the period allowance or result limit.
  // A configured civil meal shift also needs occurrence-level origin merging:
  // calendar eligibility is applied before this existing queue coalesces ties.
  const pending = firstShift !== expanded[expanded.length - 1].dayShift || elapsedRange?.differingOffsets ||
      capture && expanded.length > 1 && expanded.some(entry => entry.eventTime !== undefined)
    ? new ChronologicalQueue<{ at: number; date: Date; serial: number; allowance?: Set<number>; origins?: DueDoseOrigin[] }>() : undefined;
  const admit = (
    date: Date, at: number, allowance?: Set<number>, coalescing = false, reuseAcceptedInstant = false
  ): boolean => {
    const quota = allowance && periodAllowances?.get(allowance);
    // Applicable actual use replaces inferred past opportunities for this
    // period. Reserving it here does not spend the phase's separate count.
    if (at < fromTime && (!inferPast || quota?.actualTimes?.size)) return false;
    if (allowance) {
      // Another selector of this already admitted source-period occurrence
      // remains a valid origin without spending a second allowance.
      if (allowance.has(at)) return coalescing && at >= fromTime;
      if (quota?.actualTimes?.has(at) ||
          !deferredCalendarAllowances && allowance.size + (quota?.actualTimes?.size ?? 0) >= periodFrequency!) return false;
      if (!reuseAcceptedInstant) {
        if (calendarEligibility && !calendarEligibility(date)) return false;
        if (deferredCalendarAllowances) deferredCalendarAllowances.events.set(at, quota!);
        allowance.add(at);
      }
    }
    return at >= fromTime;
  };
  // Emit at the same accepted selector as the timestamp visitor. After its
  // stop, reuse that instant's eligibility only to finish the origin buffer.
  const emitCoalesced = capture && pending ? (): boolean => {
    const first = pending.pop()!;
    let next = first, emitted = false, stop = false;
    const origins: DueDoseOrigin[] = [];
    while (true) {
      if (admit(next.date, next.at, next.allowance, true, stop)) {
        mergeDueOrigins(origins, next.origins);
        if (!emitted) {
          stop = emit(next.date, origins);
          emitted = true;
        }
      }
      if (pending.first()?.at !== first.at) break;
      next = pending.pop()!;
    }
    return stop;
  } : undefined;
  let serial = 0;
  let iterations = 0;
  const scanEnd = courseEnd && elapsedRange
    ? new Date(courseEnd.getTime() - elapsedRange.low) : courseEnd;
  const maxIterations = calendarScanLimit(currentDay, scanEnd, effectiveLimit, repeat) + Math.max(0, -firstShift);
  while (
    iterations < maxIterations &&
    (endTime === undefined || (elapsedRange ? Math.min(
      (firstShift < 0 ? addLocalDays(currentDay, firstShift, timeZone) : currentDay).getTime(),
      currentDay.getTime() + elapsedRange.low
    ) : (firstShift < 0 ? addLocalDays(currentDay, firstShift, timeZone) : currentDay).getTime()) < endTime)
  ) {
    const sourceDay = periodFrequency !== undefined || fullPeriodFrequency
      ? getLocalDayNumber(currentDay, timeZone) : 0;
    if (periodFrequency !== undefined) {
      const period = periodOf(currentDay, sourceDay);
      if (period !== selectedPeriod) {
        selectedPeriod = period;
        // Queued events retain their source period's allowance across a boundary.
        // The direct chronological path reuses one Set.
        if (!selectedTimes || pending || deferredCalendarAllowances) selectedTimes = new Set<number>();
        else selectedTimes.clear();
        const actualTimes = actualPeriods?.get(period);
        let quota = deferredCalendarAllowances?.periods.get(period);
        if (!quota && (deferredCalendarAllowances || actualTimes)) {
          quota = { remaining: Math.max(0, periodFrequency - (actualTimes?.size ?? 0)), actualTimes };
          deferredCalendarAllowances?.periods.set(period, quota);
        }
        if (quota) periodAllowances!.set(selectedTimes, quota);
        else periodAllowances?.delete(selectedTimes);
      }
    }
    if (
      matchesCalendarDay(currentDay, dayFilter, enforceDayFilter, calendarDays, timeZone) &&
      (fullPeriodFrequency ? sourceDay >= anchorNumber
        : clockCadenceEligible(currentDay, cadenceAnchor, repeat, timeZone, enforceDayFilter))
    ) {
      // A resolved event offset can cross a gap/fold and change its order
      // relative to another clock. Spend the existing allowance in actual order.
      let resolved: Date[] | undefined;
      const selectedOrigins = capture && elapsedRange?.differingOffsets ? new Map<Date, DueDoseOrigin[]>() : undefined;
      if (elapsedRange?.differingOffsets) {
        resolved = [];
        for (const entry of expanded) {
          const date = resolveExpandedTime(currentDay, entry, timeZone);
          if (date) {
            resolved.push(date);
            if (entry.origins) selectedOrigins?.set(date, entry.origins);
          }
        }
        resolved.sort((a, b) => a.getTime() - b.getTime());
        // The scan can look beyond the requested window to account for
        // shifted events. Only a source day contributing an actual instant
        // needs proof. Test pure date exclusions only, without evaluating
        // conditions or spending allowances. A contributing day still needs
        // every position checked, including any earlier than the query.
        if (dailyLimit && resolved.some(at => at >= from && (!orderedAt || at >= orderedAt) &&
            (!eligibleFrom || at >= eligibleFrom) && (!courseEnd || at < courseEnd) &&
            (!eligibleDate || eligibleDate(at)))) {
          let distinct = 0;
          for (let i = 0; i < resolved.length; i++)
            if (!i || resolved[i].getTime() !== resolved[i - 1].getTime()) distinct++;
          // A spring-forward gap can remove one selector. Only real instants
          // can exceed the prescribed daily count.
          if (distinct > dailyLimit.count)
            throw new MedicationQuantityCalculationError("frequency-clock-count-conflict", dailyLimit.reason);
        }
      }
      for (let index = 0; index < (resolved?.length ?? expanded.length); index++) {
        const zoned = resolved ? resolved[index] : resolveExpandedTime(currentDay, expanded[index], timeZone);
        if (!zoned) continue;
        const at = zoned.getTime();
        if (endTime !== undefined && at >= endTime) {
          // This branch already emits in order; only a queue may retain earlier events.
          if (!pending) return;
          continue;
        }
        if (orderedTime !== undefined && at < orderedTime ||
            eligibleTime !== undefined && at < eligibleTime) continue;
        const origins = capture ? resolved ? selectedOrigins?.get(zoned) : expanded[index].origins : undefined;
        if (pending) {
          // Pre-query opportunities still spend the same source-period allowance.
          if (!selectedTimes && at < fromTime) continue;
          const selected = { at, date: zoned, serial: serial++, allowance: selectedTimes };
          pending.push(capture ? { ...selected, origins } : selected);
        } else if (admit(zoned, at, selectedTimes) && emit(zoned, origins)) return;
      }
    }
    currentDay = addLocalDays(currentDay, 1, timeZone);
    if (pending) {
      let before = (firstShift === 0 ? currentDay : addLocalDays(currentDay, firstShift, timeZone)).getTime();
      if (elapsedRange) before = Math.min(before, currentDay.getTime() + elapsedRange.low);
      while (pending.first() && pending.first()!.at < before) {
        if (emitCoalesced) {
          if (emitCoalesced()) return;
        } else {
          const next = pending.pop()!;
          if (admit(next.date, next.at, next.allowance) && emit(next.date, next.origins)) return;
        }
      }
    }
    iterations += 1;
  }
  while (pending?.first()) {
    if (emitCoalesced) {
      if (emitCoalesced()) return;
    } else {
      const next = pending.pop()!;
      if (admit(next.date, next.at, next.allowance) && emit(next.date, next.origins)) return;
    }
  }
}

/**
 * Internal helper to count dose events within a time range.
 *
 * @param dosage Dosage definition with timing metadata.
 * @param from Inclusive lower time bound for counting.
 * @param to Exclusive upper time bound for counting.
 * @param config Scheduling configuration (timezone, clocks, offsets).
 * @param baseTime Anchor instant used for interval alignment.
 * @param orderedAt Optional order timestamp used as an additional lower bound.
 * @param limit Optional hard cap on emitted candidates to avoid runaway loops.
 * @returns Number of unique dose events in the requested window.
 */
function countScheduleEvents(
  dosage: CanonicalAdministration,
  from: Date,
  to: Date,
  config: NextDueDoseConfig,
  baseTime: Date,
  orderedAt: Date | null,
  limit?: number,
  explicitPriorCount = 0,
  derivePriorCount = true,
  eligibleFrom?: Date,
  clockOrigin?: Date,
  countedActualTimes?: ReadonlySet<number>,
  shortfall?: SupplyShortfall
): number {
  const timing = dosage.schedule;
  const repeat = executionRecurrence(dosage, config);
  if (!timing || !repeat)
    throw new MedicationQuantityCalculationError("timing-required",
      "The dosage has no executable frequency or dosing time for supply calculation.");
  const normalizedCount = repeatOccurrenceCap(repeat);
  if (normalizedCount === 0) {
    return 0;
  }
  const dayFilter = new Set((repeat.dayOfWeek ?? []).map((day) => day.toLowerCase()));
  const enforceDayFilter = dayFilter.size > 0;
  const dayFilteredSeriesRepeat = resolveDayFilteredSeriesRepeat(repeat, enforceDayFilter);
  const seen = new Set<string | number>();
  let count = 0;
  const timeZone = config.timeZone!;
  const calendarDays = resolveCalendarDaySelection(repeat, clockOrigin ?? baseTime, timeZone);
  const priorCount =
    derivePriorCount && normalizedCount !== undefined && orderedAt && from > orderedAt
      ? derivePriorCountFromHistory(dosage, timing, repeat, config, orderedAt, from, timeZone, clockOrigin)
      : explicitPriorCount;
  const countLimit =
    normalizedCount === undefined
      ? limit ?? Number.POSITIVE_INFINITY
      : Math.min(limit ?? normalizedCount, Math.max(0, normalizedCount - priorCount));
  if (countLimit <= 0) {
    return 0;
  }
  const hardLimit = Number.isFinite(countLimit) ? countLimit : 365 * 31;
  if (isSingleAdministrationAllowance(repeat, dosage.schedule?.explicitEvents)) {
    if (isUntimedSupplyAllowance(dosage, repeat)) {
      // An upper allowance, untimed PRN use or activity trigger has no executable timestamp.
      // Its remaining allowance is available after the order, never before it.
      return orderedAt && to <= orderedAt ? 0 : 1;
    }
    const anchor = orderedAt ?? baseTime;
    if (anchor < from || anchor >= to) {
      return 0;
    }
    return 1;
  }
  const recordCandidate = (candidate: Date | null, useInstantKey = false) => {
    // A calendar day may contain multiple prescribed clocks. Enforce the
    // exact remaining count when recording each dose, not only per-day.
    if (!candidate || count >= countLimit) return false;
    if (candidate < from || candidate >= to) return false;
    const key = useInstantKey ? candidate.getTime() : formatZonedIso(candidate, timeZone);
    if (seen.has(key)) return false;
    seen.add(key);
    count += 1;
    return true;
  };
  const elapsedOrigin = clockAnchoredElapsedOrigin(repeat, baseTime, timeZone);
  if (elapsedOrigin) {
    return generateIntervalSeries(
      elapsedOrigin,
      from,
      hardLimit,
      repeat,
      timeZone,
      dayFilter,
      enforceDayFilter,
      orderedAt,
      to,
      calendarDays
    ).length;
  }
  const whenCodes = repeat.anchors ?? [];
  const timeOfDayEntries = repeat.clocks ?? [];
  if (whenCodes.length > 0 || timeOfDayEntries.length > 0) {
    const cadenceAnchor = clockOrigin ?? resolveRepeatBoundsStart(repeat, timeZone) ?? orderedAt ?? from;
    const review = !!shortfall && reviewDailyPositions(repeat);
    const needAllPositions = !historyExcludesDaypart(repeat, config, from, to, timeZone);
    const expanded = resolveExplicitClockEntries(dosage, repeat, config, enforceDayFilter, needAllPositions, review);
    if (arrayIncludes(whenCodes, TimingEvent.Immediate)) {
      const immediateSource = orderedAt ?? from;
      if (!orderedAt || orderedAt >= from) {
        recordCandidate(immediateSource);
      }
    }
    if (!canFallbackToCadence(repeat, expanded, enforceDayFilter)) {
      if (expanded.length === 0) return count;
      if (hasDistributedClockFrequency(repeat, expanded, enforceDayFilter)) {
        return (
          count +
          generateFrequencyPerPeriodSeries(
            startOfLocalDay(cadenceAnchor, timeZone),
            from,
            hardLimit - count,
            repeat,
            timeZone,
            orderedAt,
            to,
            expanded,
            calendarDays,
            false,
            enforceDayFilter ? dayFilter : undefined
          ).length
        );
      }
      if (count >= countLimit) return count;
      visitClockOccurrences(dosage, repeat, expanded, cadenceAnchor, from, orderedAt, to,
        timeZone, hardLimit, dayFilter, enforceDayFilter, calendarDays, (at, origins) => {
          if (recordCandidate(at) && review && origins && origins.length > 1) shortfall!.coincident = true;
          return count >= countLimit;
        }, eligibleFrom, clockOrigin, undefined, undefined, countedActualTimes, !dosage.asNeeded,
        undefined, undefined, review);
      return count;
    }
  }
  const treatAsInterval = usesIntervalCadence(repeat);
  const supportsDayFilteredInterval = isDayFilteredIntervalSupported(repeat, enforceDayFilter);
  if (treatAsInterval && supportsDayFilteredInterval) {
    const increment = createIntervalStepper(repeat, timeZone);
    if (!increment) return count;
    let current = seekIntervalNearQuery(baseTime, from, repeat, timeZone);
    // Preserve the original calendar clock when the query skips historical intervals.
    if (current !== baseTime) increment(baseTime);
    let guard = 0;
    const maxIterations = hardLimit * 1000;
    // Advance to "from"
    while (current < from && guard < maxIterations) {
      const next = increment(current);
      if (!next || next.getTime() === current.getTime()) break;
      current = next;
      guard++;
    }
    while (current < to && count < countLimit && guard < maxIterations) {
      if (matchesCalendarDay(current, dayFilter, enforceDayFilter, calendarDays, timeZone)) {
        recordCandidate(current);
      }
      const next = increment(current);
      if (!next || next.getTime() === current.getTime()) break;
      current = next;
      guard += 1;
    }
    return count;
  }
  // Weekday membership owns non-daily frequency placement, not a generic distributor.
  if (dayFilteredSeriesRepeat) {
    const generated = generateDayFilteredPeriodSeries({
      recurrence: dayFilteredSeriesRepeat,
      defaultFrequency: repeat.period !== undefined,
      timeZone,
      dayFilter,
      anchorDay: startOfLocalDay(baseTime, timeZone),
      from,
      to,
      orderedAt,
      eligibleFrom,
      countedActualTimes,
      inferPast: !dosage.asNeeded,
      limit: hardLimit,
      defaultClock: inferredLocalClock(baseTime, timeZone),
      calendarDays,
    });
    if (count === 0) return generated.length;
    for (const at of generated) recordCandidate(new Date(at));
    return count;
  }
  if (repeat.frequency && repeat.period && repeat.periodUnit) {
    const { clocks, daily, configured } = resolveFrequencyCadence(dosage, timing, repeat, config);
    if (!daily) {
      const generated = generateFrequencyPerPeriodSeries(
        baseTime,
        from,
        hardLimit,
        repeat,
        timeZone,
        orderedAt,
        to,
        clocks,
        calendarDays,
        configured,
        enforceDayFilter ? dayFilter : undefined
      );
      if (count === 0) return generated.length;
      for (const at of generated) recordCandidate(new Date(at));
      return count;
    }
    if (clocks.length === 0) return count;
    // No earlier immediate occurrence means this private set is empty.
    // Freeze the key domain; fractional clock aliases still share one instant.
    const useInstantKeys = count === 0;
    let currentDay = startOfLocalDay(from, timeZone);
    let iterations = 0;
    const maxIterations = calendarScanLimit(currentDay, to, hardLimit);
    while (count < countLimit && currentDay < to && iterations < maxIterations) {
      if (matchesCalendarDay(currentDay, dayFilter, enforceDayFilter, calendarDays, timeZone)) {
        for (const clock of clocks) {
          if (count >= countLimit) break;
          const zoned = makeZonedDateFromDay(currentDay, timeZone, clock);
          if (zoned) recordCandidate(zoned, useInstantKeys);
        }
      }
      currentDay = addLocalDays(currentDay, 1, timeZone);
      iterations += 1;
    }
    return count;
  }
  throw new MedicationQuantityCalculationError("timing-required",
    "The dosage has no executable frequency or dosing time for supply calculation.");
}
/** Supply math is deterministic only when the administered amount is known.
 * Clinical conditions/PRN are represented as a maximum permitted supply,
 * not as a claim that every available dose will actually be administered. */
export class MedicationQuantityCalculationError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "MedicationQuantityCalculationError";
  }
}
// Distinguish an incompatible alternative from an unresolved primary plan.
// Other timing failures must still reach the caller.
class IncompatibleRounds extends MedicationQuantityCalculationError {}

/** Require an unambiguous phase context for numerical utilities.
 * @param course Editable course whose context may be missing or contradictory.
 * @param operation The numeric operation reported to the caller.
 */
function requireExecutableCourseContext(
  course: CanonicalCourse,
  operation: "scheduling" | "calculating",
  options: Pick<NextDueDoseOptions, "from" | "orderedAt" | "timeZone" | "config" | "evaluateCondition">,
  cycleIndex?: number
): void {
  if (course.cycleCountUnresolved)
    throw new MedicationQuantityCalculationError("course-cycle-count-unresolved",
      "The authored finite course count is unknown. Resolve that count before " + operation +
      "; the recurrence and original count annotation remain retained.");
  if (course.trackCycles?.length && (course.cycleInterval || course.cycleCount !== undefined))
    throw new MedicationQuantityCalculationError("repeat-cycle-unresolved",
      "Whole-course and independent-track repetition are both retained. Resolve their nested " +
      "repetition before " + operation + "; neither repetition scope can be discarded.");
  if (cycleIndex === undefined && course.cycleCount !== undefined && course.cycleCount > 1 && !course.cycleInterval)
    throw new MedicationQuantityCalculationError("repeat-cycle-unresolved",
      "The authored course count requires a repeat interval before " + operation +
      "; the finite count and course remain retained.");
  let anchor: Date | undefined;
  const checkBoundary = (boundary: CanonicalBoundary | undefined): void => {
    // Contextual NEXT still needs the actual preceding completion. All other
    // retained boundaries use the same resolver as the selected stage walk.
    if (!boundary || isPreviousPhaseAnchor(boundary.anchor)) return;
    const zone = options.timeZone ?? options.config?.timeZone;
    if (!zone) return; // The public entry point retains its time-zone diagnostic.
    anchor ??= coerceDate(options.orderedAt ?? options.from, options.orderedAt === undefined ? "from" : "orderedAt");
    treatmentRelativeInstant(boundary, anchor, zone);
  };
  for (const stage of course.stages) {
    if (stage.countUnresolved)
      throw new MedicationQuantityCalculationError("step-repeat-unresolved",
        "The authored treatment step count is unknown. Resolve that count before " + operation +
        "; the stage and original count annotation remain retained.");
    checkBoundary(stage.start);
    checkBoundary(stage.end);
    for (const member of stage.administrations) {
      requireResolvedOccurrenceCount(member);
      if (operation === "calculating") requireResolvedConditionAllocation(member, options);
      checkBoundary(member.phaseStart);
      checkBoundary(member.phaseEnd);
    }
  }
  const issue = getCourseContextIssue(course);
  if (issue)
    throw new MedicationQuantityCalculationError(
      issue,
      issue === "conflicting-course-phase"
        ? `Resolve conflicting course phase metadata before ${operation}; the surviving rows remain editable.`
        : `Supply the complete dosage array or restore its shared course metadata before ${operation}; the surviving rows remain editable.`
    );
}
function calculationHorizon(options: CanonicalSupplyOptions, zone: string): Date {
  if (!Number.isFinite(options.durationValue) || options.durationValue <= 0)
    throw new MedicationQuantityCalculationError(
      "invalid-horizon",
      "Supply duration must be a positive number of supported calendar/time units."
    );
  const advance = createIntervalStepper(
    {
      period: options.durationValue,
      periodUnit: options.durationUnit,
    },
    zone
  );
  if (!advance)
    throw new MedicationQuantityCalculationError(
      "unsupported-horizon",
      "The requested dispensing duration has no supported time unit; supply a duration in minutes, hours, days, weeks, months or years."
    );
  const from = coerceDate(options.from, "from");
  const end = advance(from);
  if (!end || end <= from)
    throw new MedicationQuantityCalculationError(
      "invalid-horizon",
      "Dispensing duration does not produce a date after the start of the dispensing window."
    );
  return minDate(end, (options as PhaseCountOptions).queryEnd ?? null);
}
/** Read the existing typed or standard occurrence-duration range once.
 * The upper-only allowance remains a distinct supply policy. */
function readOccurrenceDurationRange(repeat: CanonicalRecurrence | undefined): CanonicalRange | undefined {
  if (repeat?.occurrenceDurationRange) return repeat.occurrenceDurationRange;
  if (repeat?.occurrenceDurationMax === undefined || !repeat.occurrenceDurationUnit) return undefined;
  const low = repeat.occurrenceDuration === 0 ? 0 : positiveNumber(repeat.occurrenceDuration);
  const high = positiveNumber(repeat.occurrenceDurationMax);
  if (low === undefined || high === undefined || high <= low) return undefined;
  return {
    low: { value: low, unit: repeat.occurrenceDurationUnit,
      ...(repeat.occurrenceDurationComparator ? { comparator: repeat.occurrenceDurationComparator } : {}) },
    high: { value: high, unit: repeat.occurrenceDurationUnit }
  };
}
// A generated ceiling can select more clinic clocks. It cannot turn a
// single authored event into an obligation for another time. Only the
// private upper plan carries this marker through the scheduler.
const upperFrequencyPlan = Symbol("upperFrequencyPlan");
type SupplyRecurrence = CanonicalRecurrence & { [upperFrequencyPlan]?: true };
function maximumSupplyOpportunities(repeat: CanonicalRecurrence, frequencyMaximum: boolean): SupplyRecurrence {
  if (!frequencyMaximum) return repeat;
  // A named event and a separate clock are both authored opportunities.
  // Removing the clock would leave the named event to supply the whole range.
  if (repeat.anchors?.length) return { ...repeat, [upperFrequencyPlan]: true };
  return repeat.clocks?.length ? { ...repeat, clocks: undefined } : repeat;
}
function prepareMaximumSupplyTiming(dosage: CanonicalAdministration, preserveCadence = false): {
  dosage: CanonicalAdministration;
  maximumRecurrence?: CanonicalRecurrence;
  countMaximum: boolean;
  frequencyMaximum: boolean;
  periodMinimum: boolean;
  infusionDurationMaximum: boolean;
} {
  const authoredMinimumPeriod = dosage.schedule?.recurrence?.period;
  dosage = prepareTimingCodeCadence(dosage);
  const repeat = dosage.schedule?.recurrence;
  if (!repeat)
    return {
      dosage: prepareBestEffortTiming(dosage),
      countMaximum: false,
      frequencyMaximum: false,
      periodMinimum: false,
      infusionDurationMaximum: false,
    };
  let nextRepeat = repeat;
  let countMaximum = false;
  let frequencyMaximum = false;
  let periodMinimum = false;
  let infusionDurationMaximum = false;
  const declaredCount = repeat.sharedCount ?? repeat;
  const count = positiveInteger(declaredCount.count);
  const countMax = positiveInteger(declaredCount.countMax);
  if (countMax && (!count || countMax >= count) && countMax !== count) {
    // An upper count limits admissions but cannot promise stage completion,
    // whether supplied alone or as a range. The acceptor already owns its quota.
    countMaximum = true;
  }
  const frequency = positiveInteger(repeat.frequency);
  const frequencyMax = positiveInteger(repeat.frequencyMax);
  // A ceiling cannot add a second opportunity at one named meal. Retain
  // any required lower count so unresolved authored multiplicity still
  // reaches the shared clock-expansion check.
  const maximumFrequency = !repeat.clocks?.length && repeat.anchors?.length === 1 &&
      isSpecificMealTimingEvent(repeat.anchors[0]) &&
      repeat.period === 1 && repeat.periodUnit === DurationUnit.Day
    ? frequency ?? 1 : frequencyMax;
  // A compatible code supplies the concrete plan even when the authored
  // minimum is zero or absent. Resolve only this supply copy, retaining the upper plan.
  if (preserveCadence && (repeat.frequency === undefined || repeat.frequency === 0) && dosage.schedule?.code) {
    const daily = standardTimingCodeFrequency(executionTimingCoding(dosage.schedule), true);
    nextRepeat = licensedDailyRangeRecurrence(dosage.schedule, repeat, daily) ?? repeat;
  }
  if (
    !dosage.schedule?.explicitEvents?.length &&
    frequencyMax &&
    (!frequency || frequencyMax >= frequency) &&
    frequencyMax !== frequency &&
    positiveNumber(repeat.period ?? repeat.periodMax) &&
    repeat.periodUnit
  ) {
    // A zero/absent lower frequency has no concrete plan unless clocks or a
    // timing code supply one. Use the executable upper recurrence directly.
    if (!frequency && !repeat.clocks?.length && !repeat.anchors?.length &&
        standardTimingCodeFrequency(executionTimingCoding(dosage.schedule!), true) === undefined)
      preserveCadence = false;
    if (!preserveCadence) nextRepeat = {
      ...nextRepeat,
      frequency: maximumFrequency,
      frequencyMax: undefined,
    };
    frequencyMaximum = true;
  }
  const period = positiveNumber(repeat.period);
  const periodMax = positiveNumber(repeat.periodMax);
  // A code can complete the execution copy at the authored upper endpoint;
  // it does not turn an upper-only constraint into an authored exact interval.
  if (periodMax && (!period || periodMax >= period) &&
      (periodMax !== period || authoredMinimumPeriod === undefined) && !dosage.schedule?.explicitEvents?.length) {
    // Only a lower interval endpoint bounds maximum supply. A compatible
    // declared timing code can independently supply that exact cadence; an
    // upper-only constraint remains preserved without selecting its endpoint.
    const coded = !period && dosage.schedule?.code
      ? prepareTimingCodeCadence({ ...dosage, schedule: { ...dosage.schedule,
        recurrence: { ...nextRepeat, periodMax: undefined } } }).schedule?.recurrence : undefined;
    const minimum = period ?? positiveNumber(coded?.period);
    if (!minimum) throw new MedicationQuantityCalculationError("timing-required",
      "The upper interval bound does not establish a minimum interval for maximum supply calculation.");
    if (!preserveCadence || !period) nextRepeat = { ...nextRepeat, period: minimum,
      periodUnit: repeat.periodUnit ?? coded?.periodUnit, periodMax: undefined };
    periodMinimum = true;
  }
  const first = dosage.amounts?.length === 1 ? dosage.amounts[0] : undefined;
  const isRateDose = !!first && !first.quantity && !first.range && !!(first.rate || first.rateRatio || first.rateRange);
  const durationRange = isRateDose ? readOccurrenceDurationRange(repeat) : undefined;
  if (durationRange) {
    // Endpoint units remain authored. prepareMeasuredDose multiplies each
    // duration independently, then uses the existing ranged quantity planner.
    if (!repeat.occurrenceDurationRange) nextRepeat = { ...nextRepeat, occurrenceDurationRange: durationRange };
    infusionDurationMaximum = true;
  } else if (isRateDose && repeat.occurrenceDurationMax !== undefined) {
    const duration = repeat.occurrenceDuration === 0 ? 0 : positiveNumber(repeat.occurrenceDuration);
    const durationMax = positiveNumber(repeat.occurrenceDurationMax);
    if (duration === undefined && durationMax && repeat.occurrenceDurationUnit) {
      nextRepeat = { ...nextRepeat, occurrenceDurationRange: {
        high: { value: durationMax, unit: repeat.occurrenceDurationUnit },
      } };
      infusionDurationMaximum = true;
    }
  }
  // Keep the authored cadence/code for its concrete clock plan. Construct
  // the inferred cadence once; both scalar and ranged supply reuse it.
  // A code-only lower interval supplies its clinic clock, not an independent
  // shorter-period plan. Preserve maximum classification without dropping it.
  let maximumRecurrence = frequencyMaximum || periodMinimum && positiveNumber(authoredMinimumPeriod) !== undefined
    ? nextRepeat : undefined;
  if (preserveCadence && maximumRecurrence) {
    maximumRecurrence = { ...nextRepeat, frequency: repeat.frequency, frequencyMax: repeat.frequencyMax,
      period: repeat.period, periodMax: repeat.periodMax, periodUnit: repeat.periodUnit };
    if (frequencyMaximum) {
      maximumRecurrence.frequency = maximumFrequency;
      maximumRecurrence.frequencyMax = undefined;
    }
    if (periodMinimum) {
      maximumRecurrence.period = period ?? periodMax;
      maximumRecurrence.periodMax = undefined;
    }
  }
  return {
    maximumRecurrence,
    dosage:
      nextRepeat === repeat
        ? dosage
        : {
            ...dosage,
            schedule: {
              ...dosage.schedule!,
              recurrence: nextRepeat,
            },
          },
    countMaximum,
    frequencyMaximum,
    periodMinimum,
    infusionDurationMaximum,
  };
}
/** Measure a timed range plan with the same quantity-aware acceptor used
 * across course cycles. Counts are spent only after all caps admit a dose. */
function measureRangedSchedule(
  dosage: CanonicalAdministration, options: CanonicalSupplyOptions,
  from: Date, end: Date, origin: Date, historyOrigin: Date, zone: string,
  lifetimeMaximum?: number
): { count: number; quantity: number; times: string[] } {
  const repeat = dosage.schedule?.recurrence;
  const totalCount = repeat ? repeatOccurrenceCap(repeat) : undefined;
  const eligibility = (options as PhaseCountOptions).countEligibilityStart;
  // Cadence stays nominal; the resolved admission origin owns actual history.
  const countStart = eligibility && eligibility > historyOrigin ? eligibility : historyOrigin;
  const prior: number[] = [];
  let used = options.priorCount ?? 0;
  let countedActual: Set<number> | undefined;
  for (const stamp of options.priorDoseTimes ?? []) {
    const at = coerceDate(stamp, "priorDoseTimes").getTime();
    prior.push(at);
    if (at >= countStart.getTime() && at < from.getTime()) {
      if (options.priorCount === undefined) used++;
      (countedActual ??= new Set()).add(at);
    }
  }
  const quota: CycleEventQuota = { remaining: totalCount === undefined ? undefined :
    Math.max(0, totalCount - used) };
  if (quota.remaining === 0) return { count: 0, quantity: 0, times: [] };
  if (prior.length > 1) prior.sort((a, b) => a - b);
  const accept = chronologicalCapAcceptor(prior, zone, options.context, false, true,
    from.getTime(), lifetimeMaximum);
  const begin = totalCount !== undefined && !dosage.asNeeded && options.priorCount === undefined && !countedActual?.size
    ? countStart : from;
  const execution: CanonicalAdministration = {
    ...dosage, limits: dosage.limits?.filter(limit => limit.scope !== "period"),
    schedule: { ...dosage.schedule, recurrence: {
      ...repeat,
      ...(!isSingleAdministrationRepeat(repeat ?? {}, dosage.schedule?.explicitEvents) ? { count: undefined, countMax: undefined } : {}),
      occurrenceCap: undefined,
    } },
  };
  const eventStatus: ExplicitEventStatus | undefined = dosage.schedule?.explicitEvents?.length
    ? { possible: false, from } : undefined;
  const calendarAllowances: CalendarFrequencyAllowances | undefined =
    repeat && (repeat.periodUnit === DurationUnit.Week || repeat.periodUnit === DurationUnit.Month ||
      repeat.periodUnit === DurationUnit.Year) && (repeat.frequency !== undefined || repeat.period !== undefined)
      ? { events: new Map(), periods: new Map() } : undefined;
  const review = reviewDailyPositions(repeat) && !dosage.schedule?.explicitEvents?.length;
  const candidates = scheduleDue(execution, {
    ...options, from: begin, orderedAt: origin, priorCount: undefined,
    deferredCalendarAllowances: calendarAllowances, countedActualTimes: countedActual,
    explicitEventStatus: eventStatus,
    priorDoseTimes: undefined, limit: 10000, quantityEstimation: true, queryEnd: end,
    evaluateCondition: supplyEvaluator(dosage, options),
  } as PhaseCountOptions, review ? { owners: new Map() } : undefined);
  if (candidates.length === 10000 && Date.parse(occurrenceTime(candidates[9999])) < end.getTime())
    throw new MedicationQuantityCalculationError("schedule-horizon-too-dense",
      "More than 10,000 administrations could occur in the requested supply window. Use a shorter calculation window.");
  // The clock owner also visits earlier opportunities in this same source
  // period. They retain their allowance when a query starts later in the week.
  let opportunities = candidates;
  if (calendarAllowances?.events.size) {
    const earlier: string[] = [];
    for (const at of calendarAllowances.events.keys())
      if (at < begin.getTime()) earlier.push(formatZonedIso(new Date(at), zone));
    if (earlier.length) opportunities = [...earlier, ...candidates];
  }
  const accepted: UncommittedCycleEvent[] = [];
  let provisionalFutureCount = 0;
  for (let index = 0; index < opportunities.length; index++) {
    const dose = opportunities[index], iso = occurrenceTime(dose), at = Date.parse(iso);
    if (countedActual?.has(at)) continue;
    const event: UncommittedCycleEvent = { at, iso, key: "range", member: dosage, quota, serial: index };
    if (typeof dose !== "string") event.occurrence = dose;
    if (calendarAllowances) event.calendarAllowance = calendarAllowances.events.get(at);
    if (accept(event)) {
      accepted.push(event);
      if (at >= from.getTime()) provisionalFutureCount++;
    }
  }
  const selected = accept.finish(accepted, from.getTime());
  if (eventStatus?.possible && (quota.remaining === undefined ||
      quota.remaining + provisionalFutureCount - selected.length > 0))
    recordPartialSupply(eventStatus.unlocatedVisitDate, (options as PhaseCountOptions).shortfall);
  let quantity = 0;
  const times: string[] = [];
  for (const event of selected) {
    if (review) reviewCountedClock(options, event.occurrence);
    quantity += event.quantity ?? 0;
    times.push(event.iso);
  }
  return { count: selected.length, quantity, times };
}
function hasTimedRangedCaps(course: CanonicalCourse): boolean {
  for (const stage of course.stages) for (const member of stage.administrations) {
    if (!(hasPeriodLimits(member) || hasLifetimeLimit(member)) || hasUntimedSupplyCapacity(member)) continue;
    const amount = member.amounts?.[0];
    if (amount?.range || amount?.rateRange && !amount.quantity || (amount?.rate || amount?.rateRatio) &&
        prepareMaximumSupplyTiming(member).infusionDurationMaximum) return true;
  }
  return false;
}
/** The ordinary schedule remains the clinician's CONCRETE clocks. Numeric
 * supply, however, may use the upper frequency/count/infusion-duration
 * choices. For overlapping capped cycles those extra opportunities MUST
 * pass through the same chronological cap ledger, not a post hoc count.
 *
 * Only repeated supply with shared caps constructs this shallow
 * projection. Preserve the original member for units, explanations and
 * source metadata; the projected member exists solely for scheduling.
 */
function maximumChronologicalSupplyCourse(
  course: CanonicalCourse,
  options: CanonicalSupplyOptions,
  preserveClocks = false
): {
  course: CanonicalCourse;
  hasClockAlternative: boolean;
  originalOf: Map<CanonicalAdministration, CanonicalAdministration>;
} {
  let alteredStages: CanonicalStage[] | undefined;
  let hasClockAlternative = false;
  const originalOf = new Map<CanonicalAdministration, CanonicalAdministration>();
  const strength = measuredStrengthRatio(options.context);
  for (let i = 0; i < course.stages.length; i++) {
    const stage = course.stages[i];
    let members: CanonicalAdministration[] | undefined;
    for (let j = 0; j < stage.administrations.length; j++) {
      const source = stage.administrations[j];
      const maximal = prepareMaximumSupplyTiming(source, preserveClocks);
      let generated = maximal.dosage;
      if (maximal.infusionDurationMaximum && !source.schedule?.recurrence?.occurrenceDurationRange) {
        const authored = source.schedule!.recurrence!;
        // Measure the upper infusion amount, but keep the authored duration
        // bounds for the planner's independent exact-completion decision.
        generated = prepareMeasuredDose(generated, options, strength);
        generated = { ...generated, schedule: { ...generated.schedule, recurrence: {
          ...generated.schedule!.recurrence,
          occurrenceDuration: authored.occurrenceDuration,
          occurrenceDurationMax: authored.occurrenceDurationMax,
          occurrenceDurationComparator: authored.occurrenceDurationComparator,
        } } };
      }
      // The cap ledger must count the same per-administration quantity as
      // numeric supply. A range has no scalar amount until its applicable
      // maximum is selected; otherwise overlapping cycles bypass the cap
      // while the final measurement still multiplies by the upper dose.
      // A supplied patient weight must resolve scalar and infusion amounts
      // before admission too. Reuse the final supply measurer; original
      // amounts and their per-kg units remain on the source member.
      const amounts = generated.amounts;
      if (amounts?.length === 1 &&
          ((!amounts[0].quantity && (amounts[0].range || amounts[0].rateRange ||
            ((amounts[0].rate || amounts[0].rateRatio) && generated.schedule?.recurrence?.occurrenceDurationRange))) ||
            options.patientWeightKg !== undefined) &&
          (hasPeriodLimits(generated) || hasLifetimeLimit(generated)))
        generated = prepareMeasuredDose(generated, options, strength);
      if (maximal.maximumRecurrence && !preserveClocks) {
        const repeat = generated.schedule!.recurrence!;
        hasClockAlternative ||= !!(generated.schedule!.code ||
          maximal.frequencyMaximum && (repeat.clocks?.length || repeat.anchors?.length ||
            positiveInteger(source.schedule?.recurrence?.frequency)));
        generated = {
          ...generated,
          schedule: {
            ...generated.schedule!,
            code: undefined,
            recurrence: maximumSupplyOpportunities(repeat, maximal.frequencyMaximum),
          },
        };
      } else if (preserveClocks && maximal.frequencyMaximum) {
        generated = concreteSupplyCadence(generated);
      }
      if (generated === source) continue;
      if (!members) members = stage.administrations.slice();
      members[j] = generated;
      originalOf.set(generated, source);
    }
    if (members) {
      if (!alteredStages) alteredStages = course.stages.slice();
      alteredStages[i] = { ...stage, administrations: members };
    }
  }
  return {
    course: alteredStages ? { ...course, stages: alteredStages } : course,
    hasClockAlternative, originalOf,
  };
}
/** True when even the shortest permitted run of a rate exceeds the
 * per-administration maximum, so no dose honors both. A stated quantity keeps
 * its editable estimate; a runtime range can still fit at its floor. */
function rateRequiresMoreThanMaximum(
  dosage: CanonicalAdministration,
  options: CanonicalSupplyOptions,
  strength: ReturnType<typeof measuredStrengthRatio>,
  limit: NonNullable<ReturnType<typeof numericAdministrationLimits>["administration"]> & { value?: number }
): boolean {
  const amount = dosage.amounts?.length === 1 ? dosage.amounts[0] : undefined;
  if (!amount || amount.quantity || !(amount.rate || amount.rateRatio) ||
      dosage.schedule?.recurrence?.occurrenceDuration === undefined) return false;
  const least = prepareMeasuredDose(dosage, options, strength).amounts?.[0]?.quantity;
  if (least?.value === undefined || getQuantityComparator(least)) return false;
  const smallest = convertQuantityValue(least.value, least, limit, strength);
  return smallest !== null && limit.value !== undefined &&
    smallest * getAdministrationTargetMultiplier(dosage, options.context) > limit.value + 1e-9;
}
function prepareMeasuredDose(
  dosage: CanonicalAdministration,
  options: CanonicalSupplyOptions,
  strength: ReturnType<typeof measuredStrengthRatio>
): CanonicalAdministration {
  const weight = options.patientWeightKg;
  if (weight !== undefined && Number.isFinite(weight) && weight > 0)
    dosage = weightResolvedAdministration(dosage, weight, options.context, strength);
  const values = dosage.amounts ?? [];
  if (
    values.some((entry) => (entry as CanonicalAmount).expression || (entry as CanonicalAmount).rateExpression)
  ) {
    throw new MedicationQuantityCalculationError(
      "dose-expression-needs-evaluation",
      "The prescription contains a calculated dose/rate expression. Provide the evaluated patient-specific dose before calculating medication supply."
    );
  }
  const first = values.length === 1 ? values[0] : undefined;
  if (!first)
    throw new MedicationQuantityCalculationError(
      "missing-dose",
      "The prescribed quantity per administration is missing or contains alternative doses. Select the applicable dose before calculating supply."
    );
  let quantity = first.quantity;
  const operator = quantity?.comparator;
  if (operator === ">" || operator === ">=")
    throw new MedicationQuantityCalculationError(
      "dose-amount-lower-bound",
      "The prescribed dose is a lower bound, so required supply has no finite numeric upper estimate. Provide the applicable dose before calculating supply."
    );
  // The usual known tablet/drop/capsule amount needs no object allocation,
  // expression evaluation or rate conversion. This is also the dominant
  // calculation path for pre-existing callers.
  if (
    quantity && operator !== "ad" &&
    Number.isFinite(quantity.value) &&
    quantity.value! > 0
  )
    // A finite upper or approximate amount remains useful; an ad target
    // does not state the administered quantity. Source qualifiers stay intact.
    return dosage;
  let range = first.range;
  if (!quantity && !range && (first.rate || first.rateRatio || first.rateRange)) {
    const repeat = dosage.schedule?.recurrence;
    const durationRange = repeat?.occurrenceDurationRange;
    if (durationRange) {
      range = measuredRateDurationRange(first, repeat!);
      if (!range || (!range.low && !range.high))
        throw new MedicationQuantityCalculationError("rate-units-unresolved",
          "The infusion rate's units cannot be converted to the provided duration. Supply a compatible rate/duration pair or a computed dose quantity.");
    } else {
      if (repeat?.occurrenceDuration === undefined ||
          !repeat.occurrenceDurationUnit ||
          repeat.occurrenceDuration <= 0)
        throw new MedicationQuantityCalculationError(
          "infusion-duration-required",
          "Infusion rate is specified, but duration per infusion is not. Supply the infusion duration before computing volume/amount."
        );
      if (first.rateRange) range = measuredRateDurationRange(first, repeat);
      else quantity = measuredRateQuantity(first, repeat);
      if (!quantity && !range)
        throw new MedicationQuantityCalculationError(
          "rate-units-unresolved",
          "The infusion rate's units cannot be converted to the provided duration. Supply a compatible rate/duration pair or a computed dose quantity."
        );
    }
  }
  if (!quantity && range) {
    const high = range.high;
    const low = range.low;
    const measured = range === first.range ? dosage :
      { ...dosage, amounts: [{ ...first, range }] };
    const maximum = numericAdministrationLimits(measured, strength).administration;
    const operator = maximum?.comparator;
    quantity = high?.value !== undefined && Number.isFinite(high.value) && high.value > 0
      ? high : undefined;
    if (!quantity && low?.value !== undefined && Number.isFinite(low.value) && low.value > 0) {
      if (maximum?.value !== undefined && (!operator || operator === "~" || operator === "<=" || operator === "<")) {
        const amount = convertQuantityValue(maximum.value, maximum, low, strength);
        const value = amount === null ? undefined : amount / getAdministrationTargetMultiplier(dosage, options.context);
        if (value !== undefined && (low.comparator === ">" || operator === "<" ? value > low.value : value >= low.value))
          quantity = { ...low, value, comparator: operator === "<" ? "<" : undefined };
      }
      if (!quantity) throw new MedicationQuantityCalculationError("dose-amount-lower-bound",
        "The prescribed dose range has no finite upper bound. Provide the applicable dose or a compatible administration maximum before calculating supply.");
    }
    if (quantity) {
      if (maximum?.value !== undefined && (!operator || operator === "~" || operator === "<=" || operator === "<")) {
        const converted = convertQuantityValue(maximum.value, maximum, quantity, strength);
        const bound = converted === null ? undefined : converted / getAdministrationTargetMultiplier(dosage, options.context);
        const minimum = low?.value === undefined ? 0 :
          convertQuantityValue(low.value, low, quantity, strength);
        if (bound !== undefined && minimum !== null &&
            (bound < quantity.value! || operator === "<" && bound === quantity.value) &&
            (low?.comparator === ">" || operator === "<" ? bound > minimum : bound >= minimum))
          quantity = { ...quantity, value: bound, comparator: operator === "<" ? "<" : undefined };
      }
    }
  }
  if (!quantity || quantity.comparator === "ad" || quantity.value === undefined ||
      !Number.isFinite(quantity.value) || quantity.value <= 0) {
    throw new MedicationQuantityCalculationError(
      "dose-amount-unresolved",
      "The administered dose is not a single known positive quantity. Provide the applicable dose, range choice, or evaluated expression."
    );
  }
  if (quantity.comparator === ">" || quantity.comparator === ">=")
    throw new MedicationQuantityCalculationError("dose-amount-lower-bound",
      "The prescribed dose is a lower bound, so required supply has no finite numeric upper estimate. Provide the applicable dose before calculating supply.");
  if (weight !== undefined && Number.isFinite(weight) && weight > 0)
    quantity = weightResolvedQuantity(quantity, weight);
  return {
    ...dosage,
    amounts: [{ ...first, quantity, ...(range ? { range } : {}) }],
  };
}
function weightResolvedQuantity(quantity: CanonicalMeasure, weight: number): CanonicalMeasure {
  const unit = getCodedCalculationUnit(quantity) ?? getDoseQuantityUnit(quantity, false);
  const perKg = unit.trim().match(/^(.+?)\/kg$/i);
  return perKg && quantity.value !== undefined ? {
    ...quantity, value: roundCalculatedUnits(quantity.value * weight),
    unit: perKg[1], code: quantity.code ? perKg[1] : undefined,
  } : quantity;
}
/** Resolve only numeric weight dimensions. Keep the authored rate so later
 * supply measurement still owns infusion-duration ranges and maxima. */
function weightResolvedRate(rate: CanonicalMeasure, weight: number): CanonicalMeasure {
  const perKg = getRateQuantityUnit(rate)?.match(/^(.+?)\/kg\/(s|min|h|d|wk)$/i);
  if (!perKg || rate.value === undefined) return rate;
  const unit = perKg[1] + "/" + perKg[2];
  return { ...rate, value: rate.value * weight, unit, code: rate.code ? unit : undefined };
}
function weightResolvedAdministration(
  dosage: CanonicalAdministration, weight: number, context: MedicationContext | undefined,
  strength: ReturnType<typeof measuredStrengthRatio>
): CanonicalAdministration {
  let amounts: typeof dosage.amounts | undefined;
  for (let index = 0; index < (dosage.amounts?.length ?? 0); index++) {
    const source = dosage.amounts![index];
    const quantity = source.quantity && weightResolvedQuantity(source.quantity, weight);
    const rate = source.rate && weightResolvedRate(source.rate, weight);
    let range = source.range, rateRange = source.rateRange, rateRatio = source.rateRatio;
    if (range) {
      const low = range.low && weightResolvedQuantity(range.low, weight);
      const high = range.high && weightResolvedQuantity(range.high, weight);
      if (low !== range.low || high !== range.high) range = { ...range, low, high };
    }
    if (rateRange) {
      const low = rateRange.low && weightResolvedRate(rateRange.low, weight);
      const high = rateRange.high && weightResolvedRate(rateRange.high, weight);
      if (low !== rateRange.low || high !== rateRange.high) rateRange = { ...rateRange, low, high };
    }
    if (rateRatio?.numerator) {
      const numerator = weightResolvedQuantity(rateRatio.numerator, weight);
      if (numerator !== rateRatio.numerator) rateRatio = { ...rateRatio, numerator };
    }
    if (quantity !== source.quantity || range !== source.range || rate !== source.rate ||
        rateRange !== source.rateRange || rateRatio !== source.rateRatio) {
      amounts ??= dosage.amounts!.slice();
      amounts[index] = { ...source, quantity, range, rate, rateRange, rateRatio };
    }
  }
  let limits: typeof dosage.limits | undefined;
  for (let index = 0; index < (dosage.limits?.length ?? 0); index++) {
    const source = dosage.limits![index];
    if (!source.amount) continue;
    const amount = weightResolvedQuantity(source.amount, weight);
    if (amount !== source.amount) {
      limits ??= dosage.limits!.slice();
      limits[index] = { ...source, amount };
    }
  }
  const resolved = amounts || limits ? { ...dosage,
    ...(amounts ? { amounts } : {}), ...(limits ? { limits } : {}) } : dosage;
  const first = amounts?.length === 1 ? amounts[0] : undefined;
  const authored = dosage.amounts?.[0];
  // Apply an absolute upper bound to computed patient-specific quantities,
  // including range endpoints, before chronological cap admission.
  // Authored scalar doses and absolute range endpoints stay authored.
  if (first && (first.quantity !== authored?.quantity || first.range !== authored?.range)) {
    const maximum = numericAdministrationLimits(resolved, strength).administration;
    const maximumValue = maximum?.value;
    // Open range ceilings are selected after measurement, where attainability is evaluated.
    if (maximum && maximumValue !== undefined && maximum.comparator !== "<") {
      const multiplier = getAdministrationTargetMultiplier(resolved, context);
      const boundedComputedQuantity = (
        quantity: CanonicalMeasure | undefined, source: CanonicalMeasure | undefined
      ): CanonicalMeasure | undefined => {
        if (!quantity || quantity === source || quantity.value === undefined) return quantity;
        const converted = convertQuantityValue(maximumValue, maximum, quantity, strength);
        const bound = converted === null ? undefined : converted / multiplier;
        return bound !== undefined && bound < quantity.value ? { ...quantity, value: bound } : quantity;
      };
      const quantity = boundedComputedQuantity(first.quantity, authored?.quantity);
      const low = boundedComputedQuantity(first.range?.low, authored?.range?.low);
      const high = boundedComputedQuantity(first.range?.high, authored?.range?.high);
      let bounded: CanonicalAmount | undefined;
      if (quantity !== first.quantity) bounded = { ...first, quantity };
      if (low !== first.range?.low || high !== first.range?.high)
        (bounded ??= { ...first }).range = { ...first.range, low, high };
      if (bounded) return { ...resolved, amounts: [bounded] };
    }
  }
  return resolved;
}
function weightResolvedSupplyCourse(
  course: CanonicalCourse, weight: number | undefined, context: MedicationContext | undefined
): CanonicalCourse {
  if (weight === undefined || !Number.isFinite(weight) || weight <= 0) return course;
  const strength = measuredStrengthRatio(context);
  let stages: CanonicalCourse["stages"] | undefined;
  for (let index = 0; index < course.stages.length; index++) {
    const source = course.stages[index];
    let administrations: typeof source.administrations | undefined;
    for (let memberIndex = 0; memberIndex < source.administrations.length; memberIndex++) {
      const member = source.administrations[memberIndex];
      const resolved = weightResolvedAdministration(member, weight, context, strength);
      if (resolved !== member) {
        administrations ??= source.administrations.slice();
        administrations[memberIndex] = resolved;
      }
    }
    if (administrations) {
      stages ??= course.stages.slice();
      stages[index] = { ...source, administrations };
    }
  }
  return stages ? { ...course, stages } : course;
}
type SupplyUnitResult = { unit?: CanonicalMeasure };
type SupplyEntry = { total: TotalUnitsResult; unit?: CanonicalMeasure; clipped?: ClippedSupplyTransition };
function sumCourseUnits(
  entries: SupplyEntry[],
  options: CanonicalSupplyOptions,
  lifetimeCeiling?: number,
  unitResult?: SupplyUnitResult
): TotalUnitsResult {
  let commonUnit: string | undefined;
  let commonBasis: CanonicalMeasure | undefined;
  let zeroUnit: string | undefined;
  let zeroBasis: CanonicalMeasure | undefined;
  let hasQuantity = false;
  let totalUnits = 0;
  let approximate: TotalUnitsResult["totalApproximateQuantity"];
  let ingredient: TotalUnitsResult["totalApproximateIngredientQuantity"];
  let mixedApproximate = false,
    mixedIngredient = false;
  let containerComparable = true;
  let maximum = false;
  let incomplete = false;
  const details: string[] = [];
  const strength = measuredStrengthRatio(options.context);
  for (const { total, unit } of entries) {
    let quantity = total.totalUnits;
    if (quantity === 0) {
      zeroUnit ??= total.unit;
      zeroBasis ??= unit;
    } else {
      if (hasQuantity) {
        const translated = convertQuantityValue(quantity, unit, commonBasis, strength);
        if (translated === null)
          throw new MedicationQuantityCalculationError(
            "incompatible-dose-units",
            `Cannot sum medication supply expressed in ${commonUnit} and ${total.unit}. Provide a product strength or equivalent conversion before combining the dosages.`
          );
        quantity = translated;
      } else {
        commonUnit = total.unit;
        commonBasis = unit;
      }
      hasQuantity = true;
    }
    totalUnits = roundCalculatedUnits(totalUnits + quantity);
    if (total.quantityKind === "maximum") maximum = true;
    if (total.incomplete) incomplete = true;
    if (total.explanation) details.push(total.explanation);
    if (quantity === 0) continue;
    // Aggregation cannot infer a container dimension from an opaque display
    // label when the component could not calculate its container quantity.
    if (total.totalContainers === undefined) containerComparable = false;
    if (total.totalApproximateQuantity && !mixedApproximate) {
      const q = total.totalApproximateQuantity;
      if (!approximate) approximate = { ...q };
      else if (
        approximate.unit === q.unit &&
        approximate.confidence === q.confidence &&
        approximate.basis === q.basis &&
        approximate.source === q.source
      )
        approximate.value = roundCalculatedUnits((approximate.value ?? 0) + (q.value ?? 0));
      else {
        approximate = undefined;
        mixedApproximate = true;
      }
    } else if (!total.totalApproximateQuantity) {
      approximate = undefined;
      mixedApproximate = true;
    }
    if (total.totalApproximateIngredientQuantity && !mixedIngredient) {
      const q = total.totalApproximateIngredientQuantity;
      if (!ingredient) ingredient = { ...q };
      else if (
        ingredient.unit === q.unit &&
        ingredient.confidence === q.confidence &&
        ingredient.basis === q.basis &&
        ingredient.source === q.source
      )
        ingredient.value = roundCalculatedUnits((ingredient.value ?? 0) + (q.value ?? 0));
      else {
        ingredient = undefined;
        mixedIngredient = true;
      }
    } else if (!total.totalApproximateIngredientQuantity) {
      ingredient = undefined;
      mixedIngredient = true;
    }
  }
  if (!hasQuantity) commonUnit = zeroUnit;
  // Round only the combined supply, never each treatment stage separately.
  const scheduledUnits = totalUnits;
  if (options.roundToMultiple && options.roundToMultiple > 0)
    totalUnits = roundCalculatedUnits(
      Math.ceil(totalUnits / options.roundToMultiple) * options.roundToMultiple
    );
  if (lifetimeCeiling !== undefined)
    totalUnits = roundCalculatedUnits(Math.min(totalUnits, lifetimeCeiling));
  if (scheduledUnits > 0 && totalUnits !== scheduledUnits) {
    // Each per-stage approximation describes its unrounded supply. Estimate
    // the extra dispensed units at the same combined per-unit rate; otherwise
    // bottle counts and strength estimates disagree with totalUnits.
    const roundedShare = totalUnits / scheduledUnits;
    if (approximate?.value !== undefined) {
      approximate.value = roundCalculatedUnits(approximate.value * roundedShare);
      // Recompute ingredient amount from the rounded volume/weight and
      // product strength, just like the single-dosage path.
      ingredient =
        estimateIngredientQuantity(approximate, options.context) ??
        (ingredient?.value !== undefined
          ? { ...ingredient, value: roundCalculatedUnits(ingredient.value * roundedShare) }
          : undefined);
    } else if (ingredient?.value !== undefined) {
      ingredient.value = roundCalculatedUnits(ingredient.value * roundedShare);
    }
  }
  const result: TotalUnitsResult = {
    totalUnits,
    ...(commonUnit ? { unit: commonUnit } : {}),
    quantityKind: maximum && !incomplete ? "maximum" : "scheduled",
    ...(incomplete ? { incomplete: true as const } : {}),
    ...(maximum || details.length
      ? {
          explanation:
            [...new Set(details)].join(" ") ||
            "Maximum scheduled supply; PRN/conditional administrations may not all be used.",
        }
      : {}),
    ...(approximate ? { totalApproximateQuantity: approximate } : {}),
    ...(ingredient ? { totalApproximateIngredientQuantity: ingredient } : {}),
  };
  if (unitResult) unitResult.unit = hasQuantity ? commonBasis : zeroBasis;
  const context = options.context;
  const scalarContainer = !context?.containerUnit && !context?.packageUnit &&
      entries.length === 1 && entries[0].total.totalUnits === totalUnits
    ? entries[0].total : undefined;
  if (scalarContainer?.totalContainers !== undefined) {
    result.totalContainers = scalarContainer.totalContainers;
    if (scalarContainer.totalContainerQuantity !== undefined)
      result.totalContainerQuantity = scalarContainer.totalContainerQuantity;
  } else if (containerComparable && context?.containerValue && context.containerValue > 0) {
    const containerUnit = context.containerUnit;
    const packageUnit = context.packageUnit;
    // Product amount uses compatible container dimensions; ingredient strength
    // does not establish product density.
    const estimateValue = approximate?.value !== undefined && approximate.unit && containerUnit
      ? convertValue(approximate.value, approximate.unit.trim(), containerUnit.trim()) : null;
    const useEstimate = estimateValue !== null;
    const matchesPackage =
      commonUnit && packageUnit && normalizeQuantityCapUnit(commonUnit) === normalizeQuantityCapUnit(packageUnit);
    if (useEstimate || matchesPackage) {
      const effective = useEstimate ? estimateValue! : totalUnits;
      const divisor = matchesPackage && !useEstimate ? 1 : context.containerValue;
      result.totalContainers = Math.ceil(effective / divisor);
      if (containerUnit)
        result.totalContainerQuantity = {
          // Quantity describes the prescribed amount, not the capacity of all
          // dispensed packages. A half-bottle course requires 60 mL from a
          // 120 mL bottle even though totalContainers is one.
          value: useEstimate ? estimateValue! : roundCalculatedUnits(totalUnits * context.containerValue),
          unit: containerUnit,
        };
    } else if (commonUnit && containerUnit) {
      const containerQuantity = convertQuantityValue(totalUnits, commonBasis,
        { unit: containerUnit }, strength);
      if (containerQuantity !== null) {
        result.totalContainers = Math.ceil(containerQuantity / context.containerValue);
        result.totalContainerQuantity = { value: containerQuantity, unit: containerUnit };
      }
    }
  }
  return result;
}
/** The same remaining lifetime allowance bounds scalar and rounded course
 * supply. Actual records consume it; scheduled pre-query opportunities do not. */
function remainingLifetimeSupply(
  dosage: CanonicalAdministration,
  options: Pick<CanonicalSupplyOptions, "context" | "priorDoseTimes">,
  lifetime: CanonicalMeasure,
  strength: ReturnType<typeof measuredStrengthRatio>,
  actualPriorCount = options.priorDoseTimes?.length ?? 0,
  usedQuantity = 0
): number | undefined {
  const operator = getQuantityComparator(lifetime);
  if (lifetime.value === undefined || !Number.isFinite(lifetime.value) || lifetime.value < 0 ||
      (operator && operator !== "~" && operator !== "<=" && operator !== "<")) return undefined;
  const dose = dosage.amounts?.[0]?.quantity;
  const converted = convertQuantityValue(lifetime.value, lifetime, dose, strength);
  if (converted === null || !Number.isFinite(converted)) return undefined;
  const wholeDose = (dose?.value ?? 0) * getAdministrationTargetMultiplier(dosage, options.context);
  const remaining = Math.max(0, converted - actualPriorCount * wholeDose - usedQuantity);
  if (operator === "<") {
    const doseOperator = getQuantityComparator(dose);
    if (dosage.amounts?.[0]?.range || !(wholeDose > 0) || doseOperator && doseOperator !== "~") return undefined;
    // A strict lifetime bound admits only complete fixed doses. Do not turn
    // the excluded endpoint into either a partial dose or an inclusive limit.
    return Math.max(0, Math.ceil(remaining / wholeDose - 1e-9) - 1) * wholeDose;
  }
  return remaining;
}
/** An identified non-dose procedure has an appointment but no medication
 * quantity. Unknown or administration methods still require an authored dose. */
function isQuantityFreeProcedure(member: CanonicalAdministration): boolean {
  if (member.amounts?.length || member.carrierVolume) return false;
  const coding = selectMedicationInstructionMethodCoding(member.method?.coding);
  const action = coding?.code ? resolveMedicationInstructionActionByMethod(coding)
    : resolveMedicationInstructionActionForMethod({ text: member.method?.text });
  return action?.procedural === true && action.definesDose !== true;
}

function calculateTotalUnitsSingle(
  options: Omit<CanonicalSupplyOptions, "dosage"> & {
    dosage: CanonicalAdministration;
  },
  acceptedEventCount?: number,
  supplyAccounting?: {
    usedQuantity?: number;
    actualPriorCount: number;
    /** Accepted plan history for another supply cycle, never patient due times. */
    acceptedTimes?: string[];
    acceptedQuantity?: number;
    rangePrior?: readonly SupplyAllocation[];
    rangeAccepted?: SupplyAllocation[];
    capacityWindows?: readonly SupplyCapacityWindow[];
    roundingKey?: string;
  },
  unitResult?: SupplyUnitResult
): TotalUnitsResult {
  const { dosage: sourceDosage, roundToMultiple, context } = options;
  requireConsistentTiming(sourceDosage, options);
  requireResolvedOccurrenceCount(sourceDosage);
  requireResolvedConditionAllocation(sourceDosage, options);
  requireResolvedCycleDays(sourceDosage);
  const providedConfig = options.config;
  const timeZone = options.timeZone ?? providedConfig?.timeZone;
  if (!timeZone) throw new Error("timeZone is required for calculateTotalUnits");
  const from = coerceDate(options.from, "from");
  const administrationOffset = getAdministrationOffsetMinutes(sourceDosage);
  // Selected positions, civil occurrence allowances and month/year caps see
  // actual dates. Keep elapsed-cap arithmetic shifted, while the existing
  // filtered enumerator owns displaced candidates for civil admission.
  const shiftedAdmission = administrationOffset !== undefined &&
    (!!sourceDosage.conditionAllocationUnresolved && !!measuredPositionDose(sourceDosage.conditionTarget) ||
      !!sourceDosage.excludedDates?.length || !!sourceDosage.excludedWeekdays?.length ||
      !!getTimingOccurrenceCap(sourceDosage.schedule?.recurrence) ||
      !!sourceDosage.limits?.some(limit => {
        const unit = limit.scope === "period" ? parseBoundsDurationUnit(limit.period) : undefined;
        return unit === DurationUnit.Month || unit === DurationUnit.Year;
      })) &&
    !hasUntimedSupplyCapacity(sourceDosage);
  const admissionDisplacement = shiftedAdmission ? administrationOffset * 60000 : 0;
  if (administrationOffset !== undefined && !shiftedAdmission) {
    const delta = administrationOffset * 60000;
    const shift = (value: Date | string, amount: number) =>
      new Date(coerceDate(value, "administration time").getTime() + amount);
    const end = calculationHorizon(options, timeZone);
    const localAccounting = supplyAccounting?.acceptedTimes
      ? { ...supplyAccounting, acceptedTimes: [] as string[] } : supplyAccounting;
    const eligibility = (options as PhaseCountOptions).countEligibilityStart;
    const structuralOpening = (options as PhaseCountOptions).eligibleFrom;
    const result = calculateTotalUnitsSingle({
      ...options,
      dosage: {
        ...sourceDosage,
        delayMinutes: undefined,
      },
      from: shift(from, -delta),
      // Duration below already represents the clipped horizon in nominal time.
      ...((options as PhaseCountOptions).queryEnd ? { queryEnd: undefined } : {}),
      ...(eligibility ? { countEligibilityStart: shift(eligibility, -delta) } : {}),
      ...(structuralOpening ? { eligibleFrom: shift(structuralOpening, -delta) } : {}),
      durationValue: (end.getTime() - from.getTime()) / 1000,
      durationUnit: DurationUnit.Second,
      priorDoseTimes: options.priorDoseTimes?.map((value) => shift(value, -delta)),
      evaluateCondition: options.evaluateCondition
        ? (condition, at) => options.evaluateCondition!(condition, formatZonedIso(shift(at, delta), timeZone))
        : undefined,
    }, acceptedEventCount, localAccounting, unitResult);
    if (supplyAccounting?.acceptedTimes && localAccounting?.acceptedTimes)
      for (const stamp of localAccounting.acceptedTimes)
        supplyAccounting.acceptedTimes.push(shift(stamp, delta).toISOString());
    return result;
  }
  if (options.priorCount !== undefined && (!Number.isFinite(options.priorCount) || options.priorCount < 0))
    throw new MedicationQuantityCalculationError(
      "invalid-prior-count",
      "priorCount must be a non-negative finite number."
    );
  // Validate single-dosage horizons exactly like whole-course horizons,
  // before unrelated dose details can mask an invalid dispensing window.
  let endDay = calculationHorizon(options, timeZone);
  if (isQuantityFreeProcedure(sourceDosage)) return { totalUnits: 0, quantityKind: "scheduled" };
  const maximalTiming = prepareMaximumSupplyTiming(sourceDosage, true);
  const strength = measuredStrengthRatio(context);
  const dosage = prepareMeasuredDose(maximalTiming.dosage, options, strength);
  const numericLimits = numericAdministrationLimits(dosage, strength);
  // Applicable maxima intersect; retained incomplete bounds still explain
  // why only part of the authored constraints could be evaluated.
  let unevaluatedMaximumDose = numericLimits.multiple;
  const doseForLimits = dosage.amounts?.[0]?.quantity;
  if (unitResult) unitResult.unit = doseForLimits;
  const doseUnitForLimits = getDoseQuantityUnit(doseForLimits);
  const lifetime = numericLimits.lifetime;
  const lifetimeMaximum = lifetime ? remainingLifetimeSupply(dosage, options, lifetime, strength,
    supplyAccounting?.actualPriorCount, supplyAccounting?.usedQuantity) : undefined;
  if (lifetime && lifetimeMaximum === undefined) unevaluatedMaximumDose = true;
  const rangePlan = dosage.amounts?.[0]?.range ? executableDoseRange(dosage, context, false, lifetimeMaximum) : undefined;
  const perAdministration = numericLimits.administration;
  if (perAdministration) {
    const dose = dosage.amounts?.[0]?.quantity;
    const limit = perAdministration;
    const limitOperator = getQuantityComparator(limit);
    if (
      !dose?.value ||
      limit.value === undefined ||
      !Number.isFinite(limit.value) ||
      limit.value < 0 ||
      (limitOperator && limitOperator !== "~" && limitOperator !== "<=" && limitOperator !== "<")
    ) {
      unevaluatedMaximumDose = true;
    } else {
      const perTarget = convertQuantityValue(dose.value, dose, limit, strength);
      if (perTarget === null || !Number.isFinite(perTarget)) {
        unevaluatedMaximumDose = true;
      } else {
        const actual = perTarget * getAdministrationTargetMultiplier(dosage, context);
        const doseOperator = getQuantityComparator(dose);
        // "At most 2" still allows one tablet; the limit cannot be applied exactly.
        if (actual > limit.value && (doseOperator === "<=" || doseOperator === "<") ||
            limitOperator === "<" && doseOperator === "<=" && actual >= limit.value) unevaluatedMaximumDose = true;
        else if (actual > limit.value + 1e-9 || limitOperator === "<" &&
            actual >= limit.value - 1e-9 && getQuantityComparator(dose) !== "<") {
          if (rateRequiresMoreThanMaximum(sourceDosage, options, strength, limit))
            throw new MedicationQuantityCalculationError("dose-exceeds-maximum",
              "The stated rate and duration require more than the stated maximum for one administration. Correct the rate, duration or maximum; all are retained.");
          throw new MedicationQuantityCalculationError("dose-exceeds-maximum",
            "The stated dose is above the stated maximum for one administration. Correct the dose or maximum; both are retained.");
        }
      }
    }
  }
  let quantityCaps = rangePlan?.caps;
  if (hasPeriodLimits(dosage)) {
    quantityCaps ??= executableQuantityCaps(dosage, context);
    let suppliedPeriodLimits = 0;
    for (const limit of dosage.limits ?? []) if (limit.scope === "period") suppliedPeriodLimits++;
    if (quantityCaps.length < suppliedPeriodLimits)
      unevaluatedMaximumDose = true;
    if (!rangePlan && quantityCaps.some(cap => cap.max < 1))
      throw new MedicationQuantityCalculationError("dose-exceeds-maximum",
        "One stated dose is above the stated maximum for its period. Correct the dose or maximum; both are retained.");
  }
  const hasSafetyPolicy = Boolean(dosage.safety);
  const unresolvedOneTimeActivity = Boolean(
    dosage.schedule?.recurrence &&
      isSingleAdministrationRepeat(dosage.schedule.recurrence, dosage.schedule.explicitEvents) &&
      parseActivityTimingExtensions(dosage.schedule.recurrence)?.length
  );
  const conditional = getDosageCondition(dosage);
  const excludedDates = getDosageExcludedDates(dosage);
  const excludedWeekdays = getDosageExcludedWeekdays(dosage);
  const useMaximalPlan =
    !!dosage.asNeeded ||
    (!!conditional && !options.evaluateCondition) ||
    maximalTiming.countMaximum ||
    maximalTiming.frequencyMaximum ||
    maximalTiming.periodMinimum ||
    maximalTiming.infusionDurationMaximum ||
    !!sourceDosage.amounts?.[0]?.range ||
    !!sourceDosage.amounts?.[0]?.rateRange && !sourceDosage.amounts[0].quantity ||
    doseForLimits?.comparator === "<" || doseForLimits?.comparator === "<=" ||
    lifetimeMaximum !== undefined ||
    unevaluatedMaximumDose ||
    hasSafetyPolicy ||
    unresolvedOneTimeActivity;
  const orderedAtDate = options.orderedAt === undefined ? null : coerceDate(options.orderedAt, "orderedAt");
  const config = resolveExecutionConfig(options, timeZone);
  const repeat = dosage.schedule?.recurrence;
  const unresolvedActivity = !dosage.schedule?.explicitEvents?.length &&
    requiresActivityClock(dosage);
  // Maximum-supply preparation has already realized executable bare codes.
  // Missing cadence is unknown, including conditional/capped scalar paths;
  // an explicit event list or already accepted event count still owns a plan.
  if (!repeat && !dosage.schedule?.explicitEvents?.length && acceptedEventCount === undefined)
    throw new MedicationQuantityCalculationError("timing-required",
      "The dosage has no executable frequency or dosing time for supply calculation.");
  const capacityCap = unscheduledOccurrenceCapacity(dosage);
  const capacityOnly = Boolean(capacityCap || supplyAccounting?.capacityWindows) || isUntimedSupplyAllowance(dosage);
  const boundsPeriod = validateRepeatBoundsPeriod(repeat, timeZone, admissionDisplacement);
  const nominalBoundsStart = boundsPeriod.nominalStart;
  const boundsStart = boundsPeriod.start;
  let countFrom = boundsStart && boundsStart > from ? boundsStart : from;
  const effectiveOrderedAt =
    nominalBoundsStart && (!orderedAtDate || nominalBoundsStart > orderedAtDate) ? nominalBoundsStart : orderedAtDate;
  // All count paths share the order/window lower bound, including the cheap
  // unfiltered clock counter. The requested horizon still ends at endDay.
  const admissionStart = effectiveOrderedAt && admissionDisplacement
    ? new Date(effectiveOrderedAt.getTime() + admissionDisplacement) : effectiveOrderedAt;
  if (admissionStart && admissionStart > countFrom) countFrom = admissionStart;
  const baseCandidate = effectiveOrderedAt ?? nominalBoundsStart ??
    (admissionDisplacement ? new Date(countFrom.getTime() - admissionDisplacement) : countFrom);
  const baseTime = nominalBoundsStart && nominalBoundsStart > baseCandidate ? nominalBoundsStart : baseCandidate;
  const durationEnd = resolveRepeatDurationCapEnd(dosage, baseTime, timeZone, undefined, admissionDisplacement);
  endDay = minDate(endDay, durationEnd);
  endDay = minDate(endDay, boundsPeriod.end);
  const needsFilteredEnumeration =
    dosage.conditionAllocationUnresolved ||
    conditional ||
    excludedDates.length ||
    excludedWeekdays.length ||
    hasPeriodLimits(dosage) ||
    !!getTimingOccurrenceCap(repeat) ||
    isWakingHoursInterval(repeat) ||
    Boolean((options as PhaseCountOptions).countEligibilityStart);
  // Independent lifetime-only supply needs an eligible count, not a list
  // of concrete events. History and coupled constraints keep their existing plan.
  const countOnlyRange = !capacityOnly && rangePlan?.maximum !== undefined && !needsFilteredEnumeration &&
    options.priorCount === undefined && !options.priorDoseTimes?.length &&
    !dosage.schedule?.explicitEvents?.length && !unresolvedOneTimeActivity &&
    !maximalTiming.frequencyMaximum && !maximalTiming.periodMinimum && !rangePlan.strictHigh &&
    acceptedEventCount === undefined && supplyAccounting?.acceptedQuantity === undefined &&
    !supplyAccounting?.acceptedTimes ? rangePlan : undefined;
  let count: number;
  let measuredRangeQuantity: number | undefined;
  let selectedTimes: string[] | undefined;
  const capacityAllocations = capacityOnly && (supplyAccounting?.acceptedTimes || rangePlan)
    ? [] as SupplyAllocation[] : undefined;
  if (acceptedEventCount !== undefined) {
    // The overlapping-cycle ledger has already evaluated and accepted every
    // concrete opportunity in global timestamp order. Count its accepted
    // administrations directly: the ordinary Timing.event reader correctly
    // deduplicates repeated spellings of ONE event, but two overlapping
    // treatment cycles can prescribe TWO real doses at the same instant.
    count = acceptedEventCount;
  } else if (endDay <= countFrom) {
    count = 0;
  } else if (capacityOnly) {
    // Untimed capacity cannot prove a selective allowance at actual doses.
    if (dosage.conditionAllocationUnresolved) unresolvedConditionAllocation();
    count = maximumUnscheduledCapCount(
      dosage,
      capacityCap,
      countFrom,
      endDay,
      options,
      timeZone,
      admissionStart,
      quantityCaps ?? executableQuantityCaps(dosage, context),
      capacityAllocations, rangePlan, supplyAccounting?.rangePrior, supplyAccounting?.capacityWindows
    );
  } else if (repeat && unresolvedActivity) {
    const cap = repeatOccurrenceCap(repeat);
    const used = options.priorCount ?? recordedUseInWindow(options.priorDoseTimes, admissionStart, countFrom)?.count ?? 0;
    if (countFrom < endDay && (cap === undefined || cap > Math.floor(used)))
      throw new MedicationQuantityCalculationError("timing-required",
        "The measured activity has no resolved administration times.");
    count = 0;
  } else if (rangePlan && !countOnlyRange) {
    const historyOrigin = admissionStart ?? countFrom;
    const canTryUpper = Boolean(maximalTiming.maximumRecurrence && dosage.schedule?.recurrence);
    const concreteShortfall: SupplyShortfall | undefined = canTryUpper ? {} : undefined;
    const concrete = optionalUpperPlan(() => measureRangedSchedule(maximalTiming.frequencyMaximum ? concreteSupplyCadence(dosage) : dosage,
      options, countFrom, endDay, baseTime, historyOrigin, timeZone, lifetimeMaximum), concreteShortfall);
    let selected = concrete;
    const rangeFiniteCap = dosage.schedule?.recurrence ? repeatOccurrenceCap(dosage.schedule.recurrence) : undefined;
    const rangeUsedCount = options.priorCount !== undefined
      ? Math.floor(options.priorCount)
      : recordedUseInWindow(options.priorDoseTimes, effectiveOrderedAt ?? boundsStart, countFrom)?.count ?? 0;
    const rangeAllowanceExhausted = concrete !== undefined && (
      (rangeFiniteCap !== undefined && concrete.count + rangeUsedCount >= rangeFiniteCap) ||
      (lifetimeMaximum !== undefined && concrete.quantity >= lifetimeMaximum - 1e-9));
    if (!rangeAllowanceExhausted && canTryUpper) {
      const maximum: CanonicalAdministration = { ...dosage, schedule: {
        ...dosage.schedule!, code: undefined,
        recurrence: maximumSupplyOpportunities(maximalTiming.maximumRecurrence!, maximalTiming.frequencyMaximum),
      } };
      const upper = optionalUpperPlan(() => measureRangedSchedule(maximum, options, countFrom, endDay, baseTime,
        historyOrigin, timeZone, lifetimeMaximum), concrete ? (options as PhaseCountOptions).shortfall : undefined);
      if (upper && (!selected || upper.quantity > selected.quantity)) selected = upper;
    }
    if (!selected) throw concreteShortfall!.rounds!;
    count = selected.count;
    measuredRangeQuantity = selected.quantity;
    selectedTimes = selected.times;
  } else if (needsFilteredEnumeration) {
    // A constrained course may exclude individual administration instants
    // (dates, conditions or quantity limits); counting the raw cadence would
    // silently inflate supply. Enumerate only within the requested window.
    const concrete = maximalTiming.frequencyMaximum ? concreteSupplyCadence(dosage) : dosage;
    const maximumCandidates = 10000;
    const review = reviewDailyPositions(repeat) && !dosage.schedule?.explicitEvents?.length;
    const scheduled = scheduleDue(concrete, {
      ...options,
      quantityEstimation: true,
      queryEnd: endDay,
      from: countFrom,
      limit: maximumCandidates,
      orderedAt: effectiveOrderedAt ?? options.orderedAt,
      evaluateCondition: supplyEvaluator(dosage, options),
    } as PhaseCountOptions, review ? { owners: new Map() } : undefined);
    if (
      scheduled.length === maximumCandidates &&
      Date.parse(occurrenceTime(scheduled[scheduled.length - 1])) < endDay.getTime()
    ) {
      throw new MedicationQuantityCalculationError(
        "schedule-horizon-too-dense",
        "More than 10,000 administrations could occur in the requested supply window. Use a shorter calculation window or a verified interval-count integration."
      );
    }
    count = 0;
    if (supplyAccounting?.acceptedTimes) selectedTimes = [];
    for (const dose of scheduled) {
      const stamp = occurrenceTime(dose);
      if (Date.parse(stamp) >= endDay.getTime()) continue;
      count++;
      selectedTimes?.push(stamp);
      if (review) reviewCountedClock(options, dose);
    }
  } else {
    const recordedPriorCount = options.priorCount === undefined && repeatOccurrenceCap(repeat ?? {}) !== undefined
      ? recordedUseInWindow(options.priorDoseTimes, effectiveOrderedAt ?? boundsStart, countFrom)?.count : undefined;
    const suppliedPriorCount = options.priorCount === undefined ? recordedPriorCount ?? 0 : Math.floor(options.priorCount);
    const derivePriorCount = options.priorCount === undefined && !dosage.asNeeded && recordedPriorCount === undefined;
    const exactEvents = dosage.schedule
      ? exactTimingEventOccurrences(
          dosage,
          dosage.schedule,
          repeat,
          config,
          countFrom,
          effectiveOrderedAt,
          endDay,
          timeZone,
          100000,
          suppliedPriorCount,
          derivePriorCount,
          true, undefined, undefined, false, (options as PhaseCountOptions).unlocatedVisitDate,
          (options as PhaseCountOptions).shortfall
        )
      : undefined;
    // An unresolved one-time activity has no generated event history.
    // Caller-supplied administrations therefore own its remaining capacity.
    const activityPriorCount = unresolvedOneTimeActivity ? options.priorDoseTimes?.length ?? 0 : 0;
    count =
      exactEvents !== undefined
        ? exactEvents.length
        : countScheduleEvents(
            dosage,
            countFrom,
            endDay,
            config,
            baseTime,
            effectiveOrderedAt,
            100000,
            options.priorCount === undefined ? Math.max(activityPriorCount, recordedPriorCount ?? 0) : suppliedPriorCount,
            derivePriorCount && !unresolvedOneTimeActivity,
            (options as PhaseCountOptions).eligibleFrom,
            (options as PhaseCountOptions).clockOrigin,
            (options as PhaseCountOptions).countedActualTimes ??
              (dosage.asNeeded && options.priorDoseTimes?.length ? new Set(options.priorDoseTimes.map(
                value => coerceDate(value, "priorDoseTimes").getTime())) : undefined),
            (options as PhaseCountOptions).shortfall
          );
  }
  if (countOnlyRange) {
    const uniform = uniformRangeQuantity(count, countOnlyRange, countOnlyRange.maximum!);
    if (uniform) {
      count = uniform.count;
      measuredRangeQuantity = uniform.quantity * countOnlyRange.multiplier;
    } else {
      const selected = measureRangedSchedule(dosage, options, countFrom, endDay, baseTime,
        admissionStart ?? countFrom, timeZone, lifetimeMaximum);
      count = selected.count;
      measuredRangeQuantity = selected.quantity;
      selectedTimes = selected.times;
    }
  }
  if (acceptedEventCount === undefined && countFrom < endDay && !rangePlan && !unresolvedActivity &&
      !dosage.schedule?.explicitEvents?.length && maximalTiming.maximumRecurrence && dosage.schedule?.recurrence) {
    // Scheduling keeps every stated clock/code as the concrete partial plan.
    // Numeric supply can still report the prescribed upper bound without
    // mutating or deleting those anchors on the caller's FHIR object.
    // The query only bounds counting. The course keeps its own end.
    const maximumRepeat: CanonicalRecurrence = {
      ...maximumSupplyOpportunities(maximalTiming.maximumRecurrence!, maximalTiming.frequencyMaximum),
      calendarWindow: dosage.schedule.recurrence.calendarWindow,
    };
    const maximumDosage: CanonicalAdministration = {
      ...dosage,
      text: undefined,
      patientInstruction: undefined,
      schedule: { ...dosage.schedule, explicitEvents: undefined, code: undefined, recurrence: maximumRepeat },
    };
    const finiteCap = repeatOccurrenceCap(dosage.schedule.recurrence);
    const usedCount = options.priorCount !== undefined
      ? Math.floor(options.priorCount)
      : recordedUseInWindow(options.priorDoseTimes, effectiveOrderedAt ?? boundsStart, countFrom)?.count ?? 0;
    const fixedDose = dosage.amounts?.[0]?.quantity?.value;
    const finiteAllowanceExhausted = (finiteCap !== undefined && count + usedCount >= finiteCap) ||
      (lifetimeMaximum !== undefined && fixedDose !== undefined && fixedDose > 0 &&
        count * fixedDose * getAdministrationTargetMultiplier(dosage, context) >= lifetimeMaximum - 1e-9);
    const upperBoundTimes = finiteAllowanceExhausted ? [] : (optionalUpperPlan(() => dueTimes(maximumDosage, {
      ...options,
      quantityEstimation: true,
      queryEnd: endDay,
      from: countFrom,
      orderedAt: effectiveOrderedAt ?? options.orderedAt,
      evaluateCondition: supplyEvaluator(dosage, options),
      limit: 10000,
    } as PhaseCountOptions), (options as PhaseCountOptions).shortfall) ?? []);
    const upperCount = upperBoundTimes.filter((date) => Date.parse(date) < endDay.getTime()).length;
    if (upperCount > count) {
      count = upperCount;
      if (supplyAccounting?.acceptedTimes) selectedTimes = upperBoundTimes;
    }
  }
  if (rangePlan && capacityAllocations) {
    measuredRangeQuantity = 0;
    let remaining = count;
    for (const allocation of capacityAllocations) {
      const take = Math.min(remaining, allocation.count);
      if (!take) break;
      const quantity = Math.min(allocation.quantity ?? allocation.count * rangePlan.high, take * rangePlan.high);
      measuredRangeQuantity += quantity * rangePlan.multiplier;
      supplyAccounting?.rangeAccepted?.push({ at: allocation.at, count: take, quantity });
      remaining -= take;
    }
  }
  if (supplyAccounting?.acceptedTimes) {
    // A subsequent cycle consumes the SAME plan that produced this number.
    // Capacity allocations are mathematical placements under known ceilings,
    // not newly invented clinical times; they stay inside supply accounting.
    const history = supplyAccounting.acceptedTimes;
    let remaining = count;
    if (capacityAllocations) {
      for (const allocation of capacityAllocations) {
        const take = Math.min(remaining, allocation.count);
        const stamp = new Date(allocation.at).toISOString();
        for (let index = 0; index < take; index++) history.push(stamp);
        remaining -= take;
        if (!remaining) break;
      }
    } else if (selectedTimes) {
      for (const stamp of selectedTimes) {
        if (!remaining) break;
        if (Date.parse(stamp) >= endDay.getTime()) continue;
        history.push(stamp);
        remaining--;
      }
    }
  }
  const doseQuantity = dosage.amounts?.[0]?.quantity?.value ?? 0;
  const targetMultiplier = getAdministrationTargetMultiplier(dosage, context);
  const acceptedQuantity = supplyAccounting?.acceptedQuantity ??
    measuredRangeQuantity ?? count * doseQuantity * targetMultiplier;
  let totalUnits = roundCalculatedUnits(acceptedQuantity);
  // An excluded endpoint is a supremum even without a rolling-cap plan.
  // A tighter closed administration maximum was selected in prepareMeasuredDose;
  // a smaller lifetime ceiling can likewise supply an attainable interior total.
  if (!rangePlan && dosage.amounts?.[0]?.range && count > 0 &&
      getQuantityComparator(doseForLimits) === "<" &&
      (lifetimeMaximum === undefined || lifetimeMaximum >= totalUnits))
    throw new MedicationQuantityCalculationError("ranged-capacity-open-maximum",
      "These strict dose endpoints have a finite supply supremum but no attainable maximum. Provide a resolved per-administration quantity or a closed dose range before calculating supply; all source constraints remain retained.");
  if (roundToMultiple && roundToMultiple > 0) {
    totalUnits = roundCalculatedUnits(Math.ceil(totalUnits / roundToMultiple) * roundToMultiple);
  }
  if (lifetimeMaximum !== undefined) {
    totalUnits = roundCalculatedUnits(Math.min(totalUnits, lifetimeMaximum));
  }
  const maximumExplanations: string[] = [];
  if (sourceDosage.amounts?.[0]?.range) {
    maximumExplanations.push(rangePlan
      ? "the largest admissible amount within the prescribed dose range was used for each accepted administration"
      : "the upper bound of the prescribed dose range was used");
    if ((supplyAccounting?.actualPriorCount ?? options.priorDoseTimes?.length ?? 0) > 0)
      maximumExplanations.push(
        `each recorded prior ranged administration was assumed to use the upper dose bound (${roundCalculatedUnits(doseQuantity * targetMultiplier)} ${doseUnitForLimits ?? "units"})`
      );
  }
  if (sourceDosage.amounts?.[0]?.rateRange && dosage.amounts?.[0]?.range)
    maximumExplanations.push("the prescribed infusion-rate range was evaluated for maximum supply");
  if (doseForLimits?.comparator === "<" || doseForLimits?.comparator === "<=")
    maximumExplanations.push("the prescribed upper dose bound was used");
  if (capacityOnly)
    maximumExplanations.push(capacityCap
      ? "the remaining capacity of each intersecting cap period was used without assigning administration times"
      : "the remaining finite untimed allowance was used without assigning administration times"
    );
  if (conditional && capacityOnly)
    maximumExplanations.push(
      getDosageCalendarDayCondition(dosage) && options.evaluateCondition
        ? "source-certified calendar-day conditions were evaluated per eligible day without assigning administration times"
        : "conditional use remains a capacity ceiling because administration times are unspecified"
    );
  else if (conditional && !options.evaluateCondition)
    maximumExplanations.push(
      "every scheduled clinical condition was assumed true; supply an evaluateCondition callback to calculate a patient-specific conditional schedule"
    );
  if (dosage.asNeeded)
    maximumExplanations.push("PRN doses may be used less frequently than the available opportunities");
  if (maximalTiming.countMaximum) maximumExplanations.push("the upper count bound was used");
  const incompleteRounds = maximalTiming.frequencyMaximum && !!(options as PhaseCountOptions).shortfall?.rounds;
  if (maximalTiming.frequencyMaximum && !incompleteRounds)
    maximumExplanations.push("the prescribed frequency range was evaluated for maximum supply");
  if (maximalTiming.periodMinimum) maximumExplanations.push("the shortest executable period bound was used");
  if (maximalTiming.infusionDurationMaximum) {
    const high = dosage.amounts?.[0]?.range?.high;
    const upperDose = high?.value !== undefined && doseForLimits
      ? convertQuantityValue(high.value, high, doseForLimits, strength) : doseQuantity;
    const attainedUpper = upperDose !== null &&
      Math.min(acceptedQuantity, lifetimeMaximum ?? Infinity) >= count * upperDose * targetMultiplier - 1e-9;
    maximumExplanations.push(attainedUpper
      ? "the upper bound of the infusion-duration range was used"
      : "the infusion-duration range was evaluated jointly with the applicable quantity limits");
  }
  if (lifetimeMaximum !== undefined)
    maximumExplanations.push(
      (supplyAccounting?.usedQuantity ?? 0) > 0
        ? (supplyAccounting?.actualPriorCount ?? options.priorDoseTimes?.length ?? 0) > 0
          ? "the lifetime maximum was reduced by supplied prior administrations and accepted earlier cycle supply"
          : "the lifetime maximum was reduced by accepted earlier cycle supply"
        : (supplyAccounting?.actualPriorCount ?? options.priorDoseTimes?.length ?? 0) > 0
          ? "the lifetime maximum was reduced by the supplied prior administrations"
          : "the full lifetime maximum was treated as still available because no prior administrations were supplied"
    );
  if (unevaluatedMaximumDose)
    maximumExplanations.push("an unevaluable maximum-dose constraint was retained but could not be applied");
  if (hasUnevaluatedSafety(dosage.safety))
    maximumExplanations.push(UNEVALUATED_SAFETY_NOTE);
  else if (dosage.safety?.maximaDeclared)
    maximumExplanations.push("the course retains declared maximum-dose limits");
  if (unresolvedOneTimeActivity)
    maximumExplanations.push(
      "the activity trigger has no known timestamp; a one-time dose is only a maximum supply estimate, not a scheduled administration"
    );
  const result: TotalUnitsResult = {
    totalUnits,
    // Numerical totals use the recognized calculation dimension; source
    // quantities and their localized display labels remain untouched.
    ...(doseUnitForLimits ? { unit: doseUnitForLimits } : {}),
    ...(incompleteRounds ? {
      quantityKind: "scheduled" as const,
      incomplete: true as const,
      explanation: ROUNDS_SUBTOTAL_NOTE +
        (maximumExplanations.length ? " Assumptions: " + maximumExplanations.join("; ") + "." : "")
    } : useMaximalPlan || capacityOnly
      ? {
          quantityKind: "maximum" as const,
          explanation: `Maximum possible supply: ${maximumExplanations.join("; ")}.`,
        }
      : {}),
  };
  if (
    /\/kg$/i.test(result.unit ?? "") &&
    !(
      options.patientWeightKg !== undefined &&
      Number.isFinite(options.patientWeightKg) &&
      options.patientWeightKg > 0
    )
  ) {
    result.quantityKind ??= "scheduled";
    result.explanation = (result.explanation ? result.explanation + " " : "") +
      "Weight-normalized total; provide patientWeightKg for an absolute quantity.";
  }
  const roundingLimits = (options as PhaseCountOptions).roundingLimits;
  const roundingKey = supplyAccounting?.roundingKey;
  if (roundingLimits && roundingKey !== undefined && totalUnits > 0 && !roundingLimits.has(roundingKey))
    roundingLimits.set(roundingKey, {
      remaining: lifetimeMaximum === undefined ? undefined :
        lifetimeMaximum + (supplyAccounting?.usedQuantity ?? 0),
      unit: doseForLimits,
    });
  // Handle containers
  const containerValue = context?.containerValue;
  const containerUnit = context?.containerUnit;
  const packageUnit = context?.packageUnit;
  const doseUnit = getDoseQuantityUnit(doseForLimits, false);
  const unitSemantics = getDoseUnitSemantics(doseUnit, context);
  if (unitSemantics?.approximateQuantity) {
    const approximation = unitSemantics.approximateQuantity;
    result.totalApproximateQuantity = {
      value: roundCalculatedUnits(totalUnits * approximation.value),
      unit: approximation.unit,
      confidence: approximation.confidence,
      basis: approximation.basis,
      source: approximation.source,
    };
    result.totalApproximateIngredientQuantity = estimateIngredientQuantity(
      result.totalApproximateQuantity,
      context
    );
  }
  if (containerValue && containerValue > 0 && (doseUnit || !doseUnitForLimits)) {
    let effectiveUnits = totalUnits;
    let effectiveContainerValue = containerValue;
    let containerComparable = true;
    const approximate = result.totalApproximateQuantity;
    // Ingredient concentration belongs to the separate ingredient estimate.
    const containerEstimate = containerUnit && approximate?.unit && approximate.value !== undefined
      ? convertValue(approximate.value, approximate.unit.trim(), containerUnit.trim()) : null;
    if (containerUnit && containerEstimate !== null) {
      effectiveUnits = containerEstimate;
      result.totalContainerQuantity = {
        value: containerEstimate,
        unit: containerUnit,
      };
    } else if (
      packageUnit &&
      doseUnit &&
      normalizeQuantityCapUnit(doseUnit) === normalizeQuantityCapUnit(packageUnit)
    ) {
      effectiveUnits = totalUnits;
      effectiveContainerValue = 1;
      if (containerUnit) {
        result.totalContainerQuantity = {
          value: roundCalculatedUnits(totalUnits * containerValue),
          unit: containerUnit,
        };
      }
    } else if (
      containerUnit &&
      doseUnit &&
      containerUnit.trim().toLowerCase() === doseUnit.trim().toLowerCase()
    ) {
      // The prescription already counts in the container's exact unit.
      result.totalContainerQuantity = { value: totalUnits, unit: containerUnit };
    } else if (containerUnit && doseUnit && containerUnit !== doseUnit) {
      const converted = convertValue(totalUnits, doseUnit, containerUnit, strength);
      if (converted !== null) {
        effectiveUnits = converted;
        result.totalContainerQuantity = { value: converted, unit: containerUnit };
      } else {
        // A multi-ingredient strength cannot provide a single concentration
        // to infer container volume. Do not equate incompatible dose units.
        containerComparable = false;
      }
    }
    if (containerComparable) {
      result.totalContainers = Math.ceil(effectiveUnits / effectiveContainerValue);
    }
  }
  return result;
}
function calculateChronologicalCourseUnits(
  course: CanonicalCourse, originalOf: Map<CanonicalAdministration, CanonicalAdministration>,
  options: CanonicalSupplyOptions, zone: string, queryStart: Date, queryEnd: Date,
  anchor: Date, lifetimeUsage?: LifetimeCycleUsage,
  memberTotals?: Map<string, SupplyEntry>
): SupplyEntry {
      const clippedSupply = queryStart < queryEnd ? clippedSupplyTracker(course) : undefined;
      const review = course.stages.some(stage => stage.administrations.some(member =>
        reviewDailyPositions(member.schedule?.recurrence)));
      const events=chronologicalRepeatedEvents(course,{
        ...options,from:queryStart,orderedAt:anchor,limit:10000
      },zone,queryEnd,Number.POSITIVE_INFINITY,options.context,lifetimeUsage,review ? { owners: new Map() } : undefined,clippedSupply);
      // Each accepted cycle event is one clinical administration, even when
      // two cycles overlap at the exact same clock time. Keep its count,
      // not a deduplicated list of dates or a second scheduling projection.
      const byMember=new Map<string,{member:CanonicalAdministration;count:number;quantity?:number}>();
      for(const event of events){
        let group=byMember.get(event.key);
        if(!group) {
          group={member:originalOf.get(event.member) ?? event.member,count:0};
          byMember.set(event.key,group);
        }
        group.count++;
        if (review && !event.member.schedule?.explicitEvents?.length && reviewDailyPositions(event.member.schedule?.recurrence))
          reviewCountedClock(options, event.occurrence);
        if (event.quantity !== undefined) group.quantity = (group.quantity ?? 0) + event.quantity;
      }
      const entries: SupplyEntry[] = [];
      for(const [key, group] of byMember){
        const dosage:CanonicalAdministration={
          ...group.member,
          delayMinutes:undefined,phaseOrigin:undefined,phaseStart:undefined,phaseEnd:undefined,phaseOriginIssue:undefined,
          // Retain authored period limits for the final supply explanation.
          // The acceptedEventCount path never re-enforces them; any cap that
          // could NOT be executed in the chronological ledger must still be
          // visible as an unevaluated maximum, rather than vanishing.
          // Eligibility was already evaluated on each concrete event.
          // Without a patient-specific condition evaluator, the accepted
          // opportunities still represent a MAXIMUM rather than a promise
          // of doses administered, so retain that typed condition as an
          // explanation source for calculateTotalUnitsSingle.
          predicate:options.evaluateCondition?undefined:group.member.predicate,
          calendarPredicate:options.evaluateCondition?undefined:group.member.calendarPredicate,
          excludedDates:undefined,excludedWeekdays:undefined,
        };
        const measuredUnit: SupplyUnitResult = {};
        const total=calculateTotalUnitsSingle({
          ...options,dosage,from:queryStart,orderedAt:anchor,
          durationValue:(queryEnd.getTime()-queryStart.getTime())/1000,
          durationUnit:DurationUnit.Second,roundToMultiple:undefined,
          evaluateCondition:undefined,
        }, group.count, lifetimeUsage || group.quantity !== undefined || (options as PhaseCountOptions).roundingLimits ? {
          usedQuantity: lifetimeUsage?.get(key) ?? 0,
          actualPriorCount: options.priorDoseTimes?.length ?? 0,
          acceptedQuantity: group.quantity,
          roundingKey: key,
        } : undefined, measuredUnit);
        if (lifetimeUsage && hasLifetimeLimit(group.member))
          lifetimeUsage.set(key, (lifetimeUsage.get(key) ?? 0) + total.totalUnits);
        const entry = { total, unit: measuredUnit.unit };
        entries.push(entry);
        memberTotals?.set(key, entry);
      }
      // Empty timed supply is a feasible candidate. Another clock plan or
      // the same course's untimed allowance can still contribute.
      const measured: SupplyUnitResult = {};
      const total = sumCourseUnits(entries, options, undefined, measured);
      return { total, unit: measured.unit, clipped: clippedSupply };
}
/** A single component shares its rolling quantity ceiling across active
 * cycles. If a feasible plan fills a cap-width partition of this query, no
 * alternative clock plan can increase its total. Calendar month/year caps
 * need their actual cutoff history and do not use this elapsed-time proof. */
function attainedChronologicalSupplyBound(
  course: CanonicalCourse, result: TotalUnitsResult, options: CanonicalSupplyOptions,
  start: Date, end: Date
): boolean {
  if (course.stages.length !== 1 || course.stages[0].administrations.length !== 1) return false;
  const member = course.stages[0].administrations[0];
  const quantity = member.amounts?.length === 1 ? member.amounts[0].quantity : undefined;
  const unit = quantity?.unit ?? quantity?.code;
  if (!quantity || result.unit !== unit || /\/kg$/i.test(unit ?? "")) return false;
  const range = member.amounts![0].range ? executableDoseRange(member, options.context) : undefined;
  if (member.amounts![0].range && !range) return false;
  const multiplier = getAdministrationTargetMultiplier(member, options.context);
  const caps = range?.caps ?? executableQuantityCaps(member, options.context);
  for (const cap of caps) {
    const width = elapsedPeriodMilliseconds(cap);
    if (!width || !Number.isFinite(width) || !Number.isFinite(cap.max) || cap.max <= 0) continue;
    let bound = Math.ceil((end.getTime() - start.getTime()) / width) * cap.max *
      (range ? 1 : quantity.value!) * multiplier;
    if (options.roundToMultiple && options.roundToMultiple > 0)
      bound = Math.ceil(bound / options.roundToMultiple) * options.roundToMultiple;
    if (result.totalUnits >= bound - 1e-9) return true;
  }
  return false;
}
function largerSupplyPlan(
  first: SupplyEntry, second: SupplyEntry, context?: MedicationContext
): SupplyEntry {
  const comparable = !first.total.totalUnits || !second.total.totalUnits
    ? second.total.totalUnits
    : convertQuantityValue(second.total.totalUnits, second.unit, first.unit, measuredStrengthRatio(context));
  if (comparable === null)
    throw new MedicationQuantityCalculationError("incompatible-dose-units",
      "Alternative supply plans have incompatible quantity units; provide a product strength before comparing them.");
  return comparable > first.total.totalUnits ? second : first;
}
/** Independently bounded stages and members can choose their feasible clock
 * plans separately. Shared caps and phase dependencies retain a joint plan. */
function hasIndependentClockAlternatives(course: CanonicalCourse, zone: string, anchor: Date): boolean {
  if (course.safety) return false;
  const parallelOnly = course.stages.length === 1;
  const repeatedCycles = course.cycleInterval && course.cycleCount !== 1;
  let members = 0;
  for (const stage of course.stages) {
    if (stage.safety) return false;
    // Separate stages must have authored windows independent of prior completion.
    if (!parallelOnly && (!stage.start || !stage.end ||
        stage.start.anchor !== "treatment-start" && stage.start.anchor !== "treatment-day-start" ||
        stage.end.anchor !== "treatment-start" && stage.end.anchor !== "treatment-day-start")) return false;
    if (!stage.end && stage.count !== undefined && stage.count !== 1) return false;
    members += stage.administrations.length;
    for (const member of stage.administrations) {
      if (member.phasePredecessors?.length || member.schedule?.recurrence?.sharedCount) return false;
      // Unbounded members may use a shared completion horizon. Fixed local
      // duration caps keep the existing parallel-cycle independence.
      if (!stage.end && repeatedCycles && !resolveRepeatDurationCapEnd(member, anchor, zone)) return false;
    }
  }
  return members > 1;
}
/** Compare feasible supply plans; inferred upper-frequency clocks cannot
 * erase larger authored-clock quantities in a short query window. */
function maximumChronologicalTimedCourseUnits(
  course: CanonicalCourse, options: CanonicalSupplyOptions, zone: string,
  queryStart: Date, queryEnd: Date, anchor: Date, lifetimeUsage?: LifetimeCycleUsage
): SupplyEntry {
  const maximum = maximumChronologicalSupplyCourse(course, options);
  if (!maximum.hasClockAlternative) return calculateChronologicalCourseUnits(
    maximum.course, maximum.originalOf, options, zone, queryStart, queryEnd, anchor, lifetimeUsage);
  const independent = hasIndependentClockAlternatives(course, zone, anchor);
  const upperMembers = independent ? new Map<string, SupplyEntry>() : undefined;
  const upperUsage = lifetimeUsage ? new Map(lifetimeUsage) : undefined;
  // A discarded clock plan must not contribute a member's rounding ceiling or shortfall.
  const callerShortfall = (options as PhaseCountOptions).shortfall;
  const upperShortfall: SupplyShortfall | undefined = callerShortfall ? {} : undefined;
  const mergeShortfall = (target: SupplyShortfall | undefined, source: SupplyShortfall | undefined): void => {
    if (!target || !source) return;
    if (source.visit) target.visit = source.visit;
    if (source.rounds) target.rounds = source.rounds;
    if (source.coincident) target.coincident = source.coincident;
  };
  const roundingLimits = (options as PhaseCountOptions).roundingLimits;
  const upperLimits = roundingLimits ? new Map(roundingLimits) : undefined;
  const upperOptions = upperLimits || upperShortfall
    ? { ...options, ...(upperLimits ? { roundingLimits: upperLimits } : {}), ...(upperShortfall ? { shortfall: upperShortfall } : {}) }
    : options;
  const upperEntry = optionalUpperPlan(() => calculateChronologicalCourseUnits(maximum.course, maximum.originalOf,
    upperOptions, zone, queryStart, queryEnd, anchor, upperUsage, upperMembers), upperShortfall);
  if (upperEntry && attainedChronologicalSupplyBound(maximum.course, upperEntry.total, options, queryStart, queryEnd)) {
    if (lifetimeUsage && upperUsage) {
      lifetimeUsage.clear();
      for (const [key, value] of upperUsage) lifetimeUsage.set(key, value);
    }
    if (roundingLimits && upperLimits)
      for (const [key, limit] of upperLimits) roundingLimits.set(key, limit);
    mergeShortfall(callerShortfall, upperShortfall);
    return upperEntry;
  }
  const authored = maximumChronologicalSupplyCourse(course, options, true);
  const authoredUsage = lifetimeUsage ? new Map(lifetimeUsage) : undefined;
  const authoredMembers = independent ? new Map<string, SupplyEntry>() : undefined;
  const authoredLimits = roundingLimits ? new Map(roundingLimits) : undefined;
  const authoredOptions = authoredLimits ? { ...options, roundingLimits: authoredLimits } : options;
  const concreteShortfall: SupplyShortfall | undefined = upperEntry ? {} : undefined;
  const concreteEntry = optionalUpperPlan(() => calculateChronologicalCourseUnits(authored.course, authored.originalOf,
    authoredOptions, zone, queryStart, queryEnd, anchor, authoredUsage, authoredMembers), concreteShortfall);
  const selected = upperEntry && concreteEntry
    ? largerSupplyPlan(upperEntry, concreteEntry, options.context)
    : (concreteEntry ?? upperEntry)!;
  if (selected === upperEntry) mergeShortfall(callerShortfall, upperShortfall);
  else if (callerShortfall && !upperEntry && upperShortfall?.rounds &&
      !attainedChronologicalSupplyBound(authored.course, selected.total, options, queryStart, queryEnd)) {
    callerShortfall.rounds ??= upperShortfall.rounds;
  }
  const selectedLimits = selected === concreteEntry ? authoredLimits : upperLimits;
  if (independent && !upperEntry && upperMembers && authoredMembers) {
    upperMembers.clear();
    upperUsage?.clear();
    upperLimits?.clear();
    const shortfall = (options as PhaseCountOptions).shortfall;
    for (let stageIndex = 0; stageIndex < maximum.course.stages.length; stageIndex++) {
      const stage = maximum.course.stages[stageIndex];
      for (let memberIndex = 0; memberIndex < stage.administrations.length; memberIndex++) {
        const member = stage.administrations[memberIndex];
        const key = rollingCycleKey(stageIndex, memberIndex, member.sourceMember);
        const singleKey = rollingCycleKey(0, 0, member.sourceMember);
        const memberMap = new Map<string, SupplyEntry>();
        const memberUsage = lifetimeUsage ? new Map<string, number>() : undefined;
        if (memberUsage && lifetimeUsage?.has(key)) memberUsage.set(singleKey, lifetimeUsage.get(key)!);
        const memberLimits = roundingLimits ? new Map(roundingLimits) : undefined;
        const memberOptions = memberLimits ? { ...options, roundingLimits: memberLimits } : options;
        const singleCourse: CanonicalCourse = { ...maximum.course, stages: [{ ...stage, administrations: [member] }] };
        const singleEntry = optionalUpperPlan(() => calculateChronologicalCourseUnits(singleCourse, maximum.originalOf,
          memberOptions, zone, queryStart, queryEnd, anchor, memberUsage, memberMap), shortfall);
        if (!singleEntry) continue;
        upperMembers.set(key, memberMap.values().next().value ?? singleEntry);
        if (upperUsage && memberUsage?.has(singleKey)) upperUsage.set(key, memberUsage.get(singleKey)!);
        if (upperLimits && memberLimits?.has(singleKey)) upperLimits.set(key, memberLimits.get(singleKey)!);
      }
    }
  }
  if (upperMembers?.size && authoredMembers && concreteEntry) {
    const independentLimits = roundingLimits ? new Map(roundingLimits) : undefined;
    const entries: SupplyEntry[] = [];
    for (const [key, upperTotal] of upperMembers) {
      const authoredTotal = authoredMembers.get(key);
      const total = authoredTotal ? largerSupplyPlan(upperTotal, authoredTotal, options.context) : upperTotal;
      entries.push(total);
      const usage = total === authoredTotal ? authoredUsage : upperUsage;
      if (lifetimeUsage && usage?.has(key)) lifetimeUsage.set(key, usage.get(key)!);
      if (independentLimits && total.total.totalUnits > 0) {
        const limit = (total === authoredTotal ? authoredLimits : upperLimits)?.get(key);
        if (limit) independentLimits.set(key, limit);
      }
    }
    for (const [key, total] of authoredMembers) {
      if (upperMembers.has(key)) continue;
      entries.push(total);
      if (lifetimeUsage && authoredUsage?.has(key)) lifetimeUsage.set(key, authoredUsage.get(key)!);
      if (independentLimits && total.total.totalUnits > 0) {
        const limit = authoredLimits?.get(key);
        if (limit) independentLimits.set(key, limit);
      }
    }
    // Preserve the established whole-plan units/explanation when independently
    // choosing clocks does not increase the feasible supply.
    const independentUnit: SupplyUnitResult = {};
    const independentTotal = sumCourseUnits(entries, options, undefined, independentUnit);
    const result = largerSupplyPlan(selected, { total: independentTotal, unit: independentUnit.unit }, options.context);
    const limits = result === selected ? selectedLimits : independentLimits;
    if (roundingLimits && limits)
      for (const [key, limit] of limits) roundingLimits.set(key, limit);
    return result;
  }
  const selectedUsage = selected === concreteEntry ? authoredUsage : upperUsage;
  if (lifetimeUsage && selectedUsage) {
    lifetimeUsage.clear();
    for (const [key, value] of selectedUsage) lifetimeUsage.set(key, value);
  }
  if (roundingLimits && selectedLimits)
    for (const [key, limit] of selectedLimits) roundingLimits.set(key, limit);
  return selected;
}
/** Untimed use allowances have no event timestamps. Resolve their original
 * phase windows through the capacity planner alongside the timed ledger. */
function maximumChronologicalCourseUnits(
  course: CanonicalCourse, options: CanonicalSupplyOptions, zone: string,
  queryStart: Date, queryEnd: Date, anchor: Date, lifetimeUsage: LifetimeCycleUsage | undefined,
  unitResult: SupplyUnitResult | undefined, trackTransitions: ClippedSupplyTransition | undefined
): TotalUnitsResult {
  const timed = maximumChronologicalTimedCourseUnits(
    course, { ...options, roundToMultiple: undefined }, zone, queryStart, queryEnd, anchor, lifetimeUsage);
  let combined: SupplyEntry[] | undefined;
  for (const stage of course.stages) {
    if (!stage.administrations.some(hasUntimedSupplyCapacity)) continue;
    const capacityUnit: SupplyUnitResult = {};
    const capacity = calculateCourseTotalUnits(course, { ...options, roundToMultiple: undefined },
      undefined, undefined, undefined, undefined, lifetimeUsage, undefined, true, undefined, capacityUnit);
    combined = [timed, { total: capacity, unit: capacityUnit.unit }];
    break;
  }
  // Only the winning plan and its independent capacity own this decision.
  if (timed.clipped && (timed.clipped.unresolved || timed.clipped.pendingMembers)) {
    // Only the enclosing track aggregate can rule out an independent subtotal.
    if (trackTransitions) trackTransitions.unresolved++;
    else requireKnownClippedSupply(combined ?? [timed]);
    timed.total.explanation = [timed.total.explanation, timed.clipped.pendingMembers ? CLIPPED_MEMBER_NOTE :
      timed.clipped.independentVisits ? CLIPPED_APPOINTMENT_NOTE : CLIPPED_SUPPLY_NOTE].filter(Boolean).join(" ");
    markSubtotal(timed.total);
  }
  if (combined) return sumCourseUnits(combined, options, undefined, unitResult);
  if (unitResult) unitResult.unit = timed.unit;
  return options.roundToMultiple ? sumCourseUnits([timed], options) : timed.total;
}
interface UnscheduledWindowPlan {
  dosage: CanonicalAdministration;
  windows: SupplyCapacityWindow[];
}
/** A variable phase completion may exclude a successor from this query,
 * but cannot silently make an eligible successor contribute zero supply. */
function requireResolvedSuccessorSupplyWindow(
  course: CanonicalCourse, index: number, window: TreatmentStepWindow, treatmentStart: Date,
  earliestCompletion: Date, latestCompletion: Date | undefined,
  options: NextDueDoseOptions, zone: string, queryStart: Date, queryEnd: Date,
  sourceClock?: TreatmentWallClock, capClock?: TreatmentWallClock, eventCycleEnd?: Date,
  accounting?: { cycleIndex?: number; cycleDefaultEnd?: Date; rollingUsage?: RollingCycleUsage;
    rangeUsage?: RangeCycleUsage; capacityWindows?: Map<string, UnscheduledWindowPlan> },
  trackClippedVisits = false
): (() => { capacity?: TreatmentStepWindow; resumeAfter?: Date; dependent?: boolean }) | undefined {
  if (earliestCompletion >= queryEnd || index + 1 >= course.stages.length) return undefined;
  // The successor's own offset, calendar and clocks can keep every dose
  // outside this query even after the earliest predecessor completion.
  // This diagnostic window never becomes the actual phase cutover.
  const unresolved = () => new MedicationQuantityCalculationError("course-duration-unresolved",
    "An administration duration range leaves the next treatment stage's start unresolved within the requested supply window. Resolve that duration before calculating the complete supply; its endpoints and source remain retained.");
  const firstBounds = new Map<number, number>();
  const next = course.stages[index + 1];
  const visitFloor = independentVisitFloor(window, next);
  // A separate visit can still contribute to this query. In that case
  // defer the incomplete-subtotal decision to the clipped supply owner.
  let dependent = false;
  const uncertainPosition = () => {
    if (dependent) return;
    if (!trackClippedVisits || !visitFloor || !next.administrations.some(row =>
        independentAppointmentOpening(row, zone, visitFloor, options, treatmentStart, sourceClock)))
      throw unresolved();
    dependent = true;
  };
  const inspectCompletion = (completion: Date, endpoint: boolean) => {
    const successor = treatmentStepWindow(course, index + 1, treatmentStart, completion,
      zone, sourceClock, capClock, options, undefined, false, undefined, undefined, eventCycleEnd);
    for (let memberIndex = 0; memberIndex < successor.administrations.length; memberIndex++) {
      const member = successor.administrations[memberIndex];
      // The ordinary visit traversal accounts for this appointment. Its
      // own clock cannot witness ambiguity in a different member's opening.
      if (visitFloor && independentAppointmentOpening(member.administration, zone, visitFloor, options,
          treatmentStart, sourceClock)) continue;
      const end = minDate(queryEnd, cycleOwnedAdministrationEnd(successor, member, eventCycleEnd));
      const query: PhaseCountOptions = {
        ...options, from: member.eligibleFrom, orderedAt: member.recurrenceOrigin,
        priorCount: member.priorCount, countEligibilityStart: member.countEligibilityStart,
        eligibleFrom: member.allowanceStart, clockOrigin: member.clockOrigin,
        candidateOnly: true, limit: 1
      };
      const current = administrationAtResolvedOrigin(member.administration, member.recurrenceOrigin);
      // Untimed capacity is inspected below; an empty due list cannot prove zero supply.
      if (hasUntimedSupplyCapacity(current)) continue;
      const first = dueTimes(current, query)[0];
      if (!first) continue;
      const at = Date.parse(first);
      if (endpoint) {
        const previous = firstBounds.get(memberIndex);
        firstBounds.set(memberIndex, at);
        // Distinct endpoint dates can straddle the window even when neither
        // endpoint itself lands inside it. Do not silently choose one bound.
        if (previous !== undefined && previous !== at &&
            Math.min(previous, at) < queryEnd.getTime() && Math.max(previous, at) >= queryStart.getTime()) {
          // A complete explicit clock set can prove a gap within one
          // civil day without choosing a completion or enumerating phases.
          // All other straddles keep the existing conservative diagnostic.
          if (!outsideExplicitClocks(current, queryStart, end, zone)) uncertainPosition();
        }
      }
      if (at >= queryStart.getTime() && at < end.getTime()) uncertainPosition();
      if (at < queryStart.getTime() && end > queryStart) {
        const within = dueTimes(current, { ...query, from: queryStart })[0];
        if (within && Date.parse(within) < end.getTime()) uncertainPosition();
      }
    }
    return successor;
  };
  const earliest = inspectCompletion(earliestCompletion, true);
  let latest = earliest;
  if (latestCompletion && latestCompletion.getTime() !== earliestCompletion.getTime()) {
    latest = inspectCompletion(latestCompletion, true);
    const witnessed = new Set<number>([earliestCompletion.getTime(), latestCompletion.getTime()]);
    for (const member of latest.administrations) {
      const current = administrationAtResolvedOrigin(member.administration, member.recurrenceOrigin);
      const timing = current.schedule;
      const repeat = executionRecurrence(current, resolveExecutionConfig(options, zone));
      if (!repeat || !usesIntervalCadence(repeat) || repeat.clocks?.length ||
          repeat.anchors?.length || timing?.explicitEvents?.length) continue;
      const end = minDate(queryEnd, cycleOwnedAdministrationEnd(latest, member, eventCycleEnd));
      const offset = (getAdministrationOffsetMinutes(current) ?? 0) * 60000;
      const from = new Date(queryStart.getTime() - offset);
      const to = new Date(end.getTime() - offset);
      const dayFilter = new Set((repeat.dayOfWeek ?? []).map(day => day.toLowerCase()));
      const calendarDays = resolveCalendarDaySelection(repeat, member.clockOrigin ?? member.recurrenceOrigin, zone);
      // Query eligibility owns civil-day slices. The existing interval
      // seeker supplies a nominal opportunity before endpoint admission:
      // both endpoint grids may be filtered out while an interior grid fits.
      // No duration values are enumerated and no phase origin is selected.
      for (let day = startOfLocalDay(from, zone); day < to; day = addLocalDays(day, 1, zone)) {
        if (!matchesCalendarDay(day, dayFilter, dayFilter.size > 0, calendarDays, zone)) continue;
        const opening = day > from ? day : from;
        const nominal = generateIntervalSeries(member.recurrenceOrigin, opening, 1,
          repeat, zone, dayFilter, false, null)[0];
        if (!nominal) continue;
        const witness = latestCompletion.getTime() - (Date.parse(nominal) - opening.getTime());
        if (witness <= earliestCompletion.getTime() || witness >= latestCompletion.getTime() || witnessed.has(witness)) continue;
        witnessed.add(witness);
        // Full phase, count, calendar and cap admission remains the proof.
        inspectCompletion(new Date(witness), false);
      }
    }
  }
  // The current stage may still add history or a pooled quota. Defer only
  // this capacity proof until the existing accumulator has recorded it.
  return () => {
    const capacity: ResolvedAdministrationWindow[] = [];
    const stage = course.stages[index + 1];
    for (let memberIndex = 0; memberIndex < earliest.administrations.length; memberIndex++) {
      const member = earliest.administrations[memberIndex], last = latest.administrations[memberIndex];
      const dosage = member.administration, repeat = dosage.schedule?.recurrence;
      if (!hasUntimedSupplyCapacity(dosage)) continue;
      // The proof is the complete accounting window, not equality of sampled
      // endpoint totals. Relative ends or calendar-displaced predecessor bounds
      // can expose an interior opportunity; retain uncertainty for those shapes.
      if (!latestCompletion || !last || last.administration !== dosage || (stage.count ?? 1) > 1 ||
          isPreviousPhaseAnchor(stage.start?.anchor) || isPreviousPhaseAnchor(stage.end?.anchor) ||
          isPreviousPhaseAnchor(dosage.phaseStart?.anchor) || isPreviousPhaseAnchor(dosage.phaseEnd?.anchor) ||
          isPreviousPhaseAnchor(dosage.onsetReference) || dosage.phasePredecessors?.length)
        throw unresolved();
      const endFor = (window: TreatmentStepWindow, value: ResolvedAdministrationWindow) =>
        minDate(queryEnd, cycleOwnedAdministrationEnd(window, value, eventCycleEnd) ?? accounting?.cycleDefaultEnd ?? null);
      const fromFor = (value: ResolvedAdministrationWindow, end: Date) => {
        const start = cycleOwnedAdministrationStart(value, treatmentStart);
        const replay = phaseReplayFrom(value.administration, options, start.getTime(), end.getTime());
        const begin = replay && replay > value.eligibleFrom ? replay : value.eligibleFrom;
        return begin > queryStart ? begin : queryStart;
      };
      const firstEnd = endFor(earliest, member), lastEnd = endFor(latest, last);
      // An elapsed scalar course length moves monotonically with its opening.
      // Both resolved ends before the query prove expiry without a cutover.
      // Calendar, anchored or still-active lengths retain the unresolved result.
      const lengthUnit = parseBoundsDurationUnit(repeat?.courseLength);
      if ((lengthUnit === DurationUnit.Second || lengthUnit === DurationUnit.Minute || lengthUnit === DurationUnit.Hour) &&
          !repeat?.courseLengthRange && !dosage.anchoredLength &&
          firstEnd <= queryStart && lastEnd <= queryStart) continue;
      if (repeat?.courseLength || repeat?.courseLengthRange || dosage.anchoredLength) throw unresolved();
      const firstFrom = fromFor(member, firstEnd), lastFrom = fromFor(last, lastEnd);
      if (firstEnd <= queryStart && lastEnd <= queryStart || firstFrom >= queryEnd && lastFrom >= queryEnd) continue;
      // With no predecessor-relative displacement/end, possible openings lie
      // between the resolved bounds. Both must precede the same query/replay
      // floor, so every opening exposes the same capacity opportunity set.
      if (firstFrom.getTime() !== lastFrom.getTime() || firstEnd.getTime() !== lastEnd.getTime() ||
          member.priorCount !== last.priorCount) throw unresolved();
      const sourceIndex = member.sourceIndex ?? memberIndex;
      const key = rollingCycleKey(index + 1, sourceIndex, dosage.sourceMember);
      const history = accounting?.rollingUsage
        ? rollingPriorTimes(accounting.rollingUsage, key, options.priorDoseTimes) : options.priorDoseTimes;
      const delay = (getAdministrationOffsetMinutes(dosage) ?? 0) * 60000;
      const historyStart = (value: ResolvedAdministrationWindow) => Math.max(
        value.recurrenceOrigin.getTime() + delay, value.countEligibilityStart?.getTime() ?? -Infinity);
      const count = repeat ? repeatOccurrenceCap(repeat) : undefined;
      const quotaStart = (value: ResolvedAdministrationWindow) => dosage.sourceMember !== undefined && count !== undefined
        ? (value.countEligibilityStart ?? value.recurrenceOrigin).getTime()
        : Math.max(value.eligibleFrom.getTime(), treatmentStart.getTime());
      const quotaEnd = (window: TreatmentStepWindow, value: ResolvedAdministrationWindow) =>
        (dosage.sourceMember !== undefined && count !== undefined ? value.endExclusive
          : cycleOwnedAdministrationEnd(window, value, eventCycleEnd))?.getTime() ??
        accounting?.cycleDefaultEnd?.getTime() ?? Infinity;
      for (const stamp of history ?? []) {
        const at = coerceDate(stamp, "priorDoseTimes").getTime();
        if (member.priorCount === undefined && count !== undefined &&
            ((at >= historyStart(member) && at < firstFrom.getTime()) !==
             (at >= historyStart(last) && at < lastFrom.getTime()) ||
             (at >= quotaStart(member) && at < quotaEnd(earliest, member)) !==
             (at >= quotaStart(last) && at < quotaEnd(latest, last)))) throw unresolved();
      }
      const firstQuota = (accounting?.cycleIndex ?? 0) + ":" + quotaStart(member);
      const lastQuota = (accounting?.cycleIndex ?? 0) + ":" + quotaStart(last);
      if (firstQuota !== lastQuota &&
          (accounting?.capacityWindows?.get(key)?.windows.some(value =>
            value.quota?.id === firstQuota || value.quota?.id === lastQuota) ||
           accounting?.rangeUsage?.get(key)?.some(value => value.quota === firstQuota || value.quota === lastQuota)))
        throw unresolved();
      // Preserve original member indices for quota/history keys after omitting
      // timed members. Capacity does not establish the phase's completion.
      capacity.push({ ...member, sourceIndex });
    }
    // An authored global end is independent of the unresolved opening.
    // Resume only beyond that known fence; neither endpoint becomes an
    // invented completion for the infusion or its dependent successor.
    const resumeAfter = stage.end && !isPreviousPhaseAnchor(stage.end.anchor) &&
      earliest.clinicalEndKnown !== false && latest.clinicalEndKnown !== false &&
      !stage.countUnresolved && (stage.count === undefined || stage.count === 1) &&
      earliest.end && latest.end?.getTime() === earliest.end.getTime()
      ? earliest.end : undefined;
    return { capacity: capacity.length ? { ...earliest, administrations: capacity } : undefined, resumeAfter, dependent };
  };
}

/** Only forward dependencies let a query or authored global fence bound
 * completion discovery. Backward or unresolved displacement retains the search. */
function hasForwardCompletionDependencies(course: CanonicalCourse): boolean {
  const forward = (boundary: CanonicalBoundary | undefined): boolean =>
    !boundary || !isPreviousPhaseAnchor(boundary.anchor) || !boundary.displacementRange &&
      (!boundary.displacement || boundary.displacement.value !== undefined &&
        boundary.displacement.value >= 0 && !boundary.displacement.comparator);
  for (const stage of course.stages) {
    if (!forward(stage.start) || !forward(stage.end)) return false;
    for (const member of stage.administrations) {
      if (!forward(member.phaseStart) || !forward(member.phaseEnd) ||
          (getAdministrationOffsetMinutes(member) ?? 0) < 0 ||
          isPreviousPhaseAnchor(member.onsetReference) && (member.onsetDays ?? 0) < 0) return false;
    }
  }
  return true;
}

/**
 * Calculate a complete sequential/parallel regimen with the same global R6
 * step windows that the scheduler uses. Supply is summed per component,
 * never by pretending that all stages run through the whole request window.
 */
function calculateCourseTotalUnits(
  course: CanonicalCourse,
  options: CanonicalSupplyOptions,
  cycleDefaultEnd?: Date,
  cycleIndex?: number,
  sourceClock?: TreatmentWallClock,
  rollingUsage?: RollingCycleUsage,
  lifetimeUsage?: LifetimeCycleUsage,
  rangeUsage?: RangeCycleUsage,
  capacityOnly = false,
  capacityWindows?: Map<string, UnscheduledWindowPlan>,
  unitResult?: SupplyUnitResult,
  cycleTransitions?: ClippedSupplyTransition
): TotalUnitsResult {
  if (!(options as PhaseCountOptions).quantityEstimation)
    options = Object.assign({}, options, { quantityEstimation: true }) as CanonicalSupplyOptions & PhaseCountOptions;
  // Choice validation belongs to the complete group before local repetition.
  if (course.trackCycles?.length) course = selectedAlternativeCourse(course, options);
  if (course.trackCycles?.length) requireExecutableCourseContext(course, "calculating", options);
  const tracks = independentExecutionTracks(course, options);
  if (tracks) {
    const entries: SupplyEntry[] = [];
    // Only the aggregate knows whether an independent track supplied
    // a definite subtotal while another track waits for completion.
    const transitions = cycleTransitions ?? (!capacityOnly ? clippedSupplyTracker(course) : undefined);
    for (const track of tracks) {
      const measuredUnit: SupplyUnitResult = {};
      const total = calculateCourseTotalUnits(track.course, { ...track.options, roundToMultiple: undefined },
        cycleDefaultEnd, cycleIndex, sourceClock, rollingUsage, lifetimeUsage, rangeUsage,
        capacityOnly, capacityWindows, measuredUnit, transitions);
      entries.push({ total, unit: measuredUnit.unit });
    }
    if (!cycleTransitions && transitions?.unresolved) requireKnownClippedSupply(entries);
    return qualifyCourseSupply(course, sumCourseUnits(entries, options, undefined, unitResult));
  }
  if (!capacityWindows && (capacityOnly || hasContinuingUntimedAllowance(course))) {
    const collected = new Map<string, UnscheduledWindowPlan>();
    const ordinaryUnit: SupplyUnitResult = {};
    const ordinary = calculateCourseTotalUnits(course, { ...options, roundToMultiple: undefined },
      cycleDefaultEnd, cycleIndex, sourceClock, rollingUsage, lifetimeUsage, rangeUsage, capacityOnly, collected, ordinaryUnit, cycleTransitions);
    const entries: SupplyEntry[] = [{ total: ordinary, unit: ordinaryUnit.unit }];
    for (const [key, plan] of collected) {
      plan.windows.sort((a, b) => a.start - b.start);
      const source = plan.dosage;
      const dosage: CanonicalAdministration = { ...source, phaseOrigin: undefined, phaseStart: undefined, phaseEnd: undefined, phaseOriginIssue: undefined, phasePredecessors: undefined,
        schedule: { ...source.schedule, recurrence: { ...source.schedule?.recurrence,
          // Each collected window retains its original finite quota.
          count: undefined, countMax: undefined,
          courseLength: undefined, courseLengthRange: undefined, calendarWindow: undefined } } };
      const from = coerceDate(options.from, "from").getTime();
      const past: SupplyCapacityWindow[] = [], future: SupplyCapacityWindow[] = [];
      for (const window of plan.windows) {
        if (window.start < from) past.push({ ...window, end: Math.min(from, window.end) });
        if (window.end > from) future.push({ ...window, start: Math.max(from, window.start) });
      }
      const ranged = !!source.amounts?.[0]?.range;
      const history: SupplyAllocation[] = [], historyTimes: string[] = [];
      if (past.length) calculateTotalUnitsSingle({ ...options, dosage,
        from: new Date(past[0].start), durationValue: (from - past[0].start) / 1000,
        durationUnit: DurationUnit.Second, roundToMultiple: undefined,
      }, undefined, { actualPriorCount: options.priorDoseTimes?.length ?? 0, capacityWindows: past,
        ...(ranged ? { rangeAccepted: history } : { acceptedTimes: historyTimes }) });
      const measuredUnit: SupplyUnitResult = {};
      const total = calculateTotalUnitsSingle({ ...options, dosage, roundToMultiple: undefined,
        ...(!ranged && historyTimes.length ? {
          priorDoseTimes: [...(options.priorDoseTimes ?? []), ...historyTimes],
        } : {}),
      }, undefined, {
        actualPriorCount: options.priorDoseTimes?.length ?? 0,
        usedQuantity: lifetimeUsage?.get(key) ?? 0, capacityWindows: future, roundingKey: key,
        ...(ranged && history.length ? { rangePrior: history } : {}),
      }, measuredUnit);
      if (lifetimeUsage && hasLifetimeLimit(source))
        lifetimeUsage.set(key, (lifetimeUsage.get(key) ?? 0) + total.totalUnits);
      entries.push({ total, unit: measuredUnit.unit });
    }
    return qualifyCourseSupply(course, sumCourseUnits(entries, options, undefined, unitResult));
  }
  course = executionCourseWithPeriodOffsets(selectedAlternativeCourse(course, options));
  // Finite phase completion and supply must see the same quantity dimensions.
  // This execution copy changes neither cadence nor source/phase provenance.
  course = weightResolvedSupplyCourse(course, options.patientWeightKg, options.context);
  requireExecutableCourseContext(course, "calculating", options, cycleIndex);
  const zone = requireCourseSupplyTimeZone(options);
  const queryStart = coerceDate(options.from, "from");
  const queryEnd = calculationHorizon(options, zone);
  if (hasForwardCompletionDependencies(course))
    options = { ...options, completionSearchEnd: queryEnd } as CanonicalSupplyOptions & PhaseCountOptions;
  if (!course.stages.length || course.stages.every((step) => !step.administrations.length))
    throw new MedicationQuantityCalculationError(
      "missing-regimen",
      "A medication dosage or complete treatment course is required for supply calculation."
    );
  const anchor = options.orderedAt === undefined ? queryStart : coerceDate(options.orderedAt, "orderedAt");
  const repeatedStep = hasRepeatedStep(course);
  if (!lifetimeUsage && (repeatedStep || hasContinuingCap(course, "lifetime")))
    lifetimeUsage = lifetimeCycleUsage(course);
  // A source continued across an unrelated stage cut retains one ranged
  // quantity plan, just like a repeated step. Timestamp-only carry would
  // replace a previously admitted smaller quantity with the upper endpoint.
  const continuingTimedRange = !capacityOnly && !course.cycleInterval &&
    course.stages.length > 1 && hasTimedRangedCaps(course) &&
    hasContinuingCap(course, "rolling");
  if (!capacityOnly && !course.cycleInterval && (hasSharedAdministrationCount(course) || continuingTimedRange || repeatedStep &&
      (hasRollingCycleLimit(course) || hasTimedRangedCaps(course)))) {
    return qualifyCourseSupply(course,
      maximumChronologicalCourseUnits(course, options, zone, queryStart, queryEnd, anchor,
        lifetimeUsage, unitResult, cycleTransitions));
  }
  const cycleAdvance = durationStepper(course.cycleInterval, zone, anchor);
  if (course.cycleInterval && !cycleAdvance)
    throw new MedicationQuantityCalculationError(
      "repeat-cycle-unresolved",
      "The supplied repeatCycle does not define a usable numeric interval. Original recurrence is preserved; correct its unit or choose a duration before calculating supply."
    );
  if (cycleAdvance) {
    const firstClock = getTimeParts(anchor, zone);
    const calendarCycle = !!normalizedCalendarInterval(
      course.cycleInterval?.value,
      parseBoundsDurationUnit(course.cycleInterval)
    );
    const entries: SupplyEntry[] = [];
    const transitions = cycleTransitions ?? (!capacityOnly ? clippedSupplyTracker(course) : undefined);
    const singleCycle = { ...course, cycleInterval: undefined };
    const priorCycleUsage = hasRollingCycleLimit(singleCycle)
      ? new Map<string, string[]>() : undefined;
    // Lifetime consumption before this requested supply plan belongs to
    // supplied ACTUAL administrations, exactly as in the single-cycle API.
    // Do not invent historic consumption from scheduled opportunities. This
    // ledger carries only accepted quantity within the current supply plan.
    lifetimeUsage ??= lifetimeCycleUsage(singleCycle);
    if (!rangeUsage) for (const stage of singleCycle.stages) for (const member of stage.administrations)
      if (member.amounts?.[0]?.range && hasPeriodLimits(member) && hasUntimedSupplyCapacity(member)) {
        rangeUsage = new Map(); break;
      }
    const timedRangedCaps = hasTimedRangedCaps(singleCycle);
    if (!capacityOnly && (hasSharedAdministrationCount(singleCycle) || timedRangedCaps || priorCycleUsage && (rangeUsage || !definitelyNonOverlappingCycle(singleCycle, course.cycleInterval)))) {
      return qualifyCourseSupply(course, maximumChronologicalCourseUnits(course, options, zone,
        queryStart, queryEnd, anchor, lifetimeUsage, unitResult, cycleTransitions));
    }
    if (priorCycleUsage) options = { ...withActualReplayHistory(options, queryStart),
      prnOpportunityFrom: queryStart } as CanonicalSupplyOptions & PhaseCountOptions;
    const cyclePriorCount = singleCyclePriorCount(course, options.priorCount);
    const cycleLead = absoluteEventCycleLead(course);
    let cycleStart = anchor;
    let guard = 0;
    while (
      cycleStart.getTime() + cycleLead < queryEnd.getTime() &&
      guard < Math.min(10000, positiveInteger(course.cycleCount) ?? Infinity)
    ) {
      const cycleEnd = cycleAdvance(cycleStart);
      if (!cycleEnd || cycleEnd <= cycleStart) break;
      const nextWithinQuery = cycleEnd.getTime() + cycleLead < queryEnd.getTime();
      const nextOptions = nextWithinQuery
        ? advanceInitialStageCompletion(options, cycleEnd, course, guard) : options;
      const executionEnd = repeatedCycleExecutionEnd(course, guard, cycleEnd, zone, options, nextOptions, nextWithinQuery);
      const originalClock = repeatedCycleWallClock(calendarCycle, firstClock, cycleStart, zone);
      const horizon = repeatedCourseHorizon(singleCycle, cycleStart, executionEnd, zone, originalClock, options, guard);
      const actualStart = cycleLead ? new Date(cycleStart.getTime() + cycleLead) : cycleStart;
      const windowStart = actualStart > queryStart ? actualStart : queryStart;
      const windowEnd = horizon < queryEnd ? horizon : queryEnd;
      if (priorCycleUsage && cycleStart < queryStart) {
        // Establish the existing rolling history from the same maximum
        // supply plan, including cap-only capacity. These prior plan
        // allocations do not claim actual historical lifetime consumption.
        const priorEnd = horizon < queryStart ? horizon : queryStart;
        if (priorEnd > cycleStart) calculateCourseTotalUnits(singleCycle, {
          ...options, from: cycleStart, orderedAt: cycleStart,
          durationValue: (priorEnd.getTime() - cycleStart.getTime()) / 1000,
          durationUnit: DurationUnit.Second, priorCount: undefined,
          // History owns rolling admission capacity, not the queried window's rounding ceiling.
          roundToMultiple: undefined, roundingLimits: undefined, shortfall: {},
        } as CanonicalSupplyOptions & PhaseCountOptions, executionEnd, guard, originalClock, priorCycleUsage, undefined, rangeUsage, capacityOnly, capacityWindows);
      }
      if (windowEnd > windowStart) {
        const measuredUnit: SupplyUnitResult = {};
        const total = calculateCourseTotalUnits(
          singleCycle,
          {
            ...options,
            from: windowStart,
            orderedAt: cycleStart,
            durationValue: (windowEnd.getTime() - windowStart.getTime()) / 1000,
            durationUnit: DurationUnit.Second,
            priorCount: cyclePriorCount,
            roundToMultiple: undefined,
          },
          executionEnd,
          guard,
          originalClock,
          priorCycleUsage,
          lifetimeUsage,
          rangeUsage,
          capacityOnly,
          capacityWindows,
          measuredUnit,
          transitions
        );
        entries.push({ total, unit: measuredUnit.unit });
      }
      if(priorCycleUsage)trimRollingCycleHistory(singleCycle,priorCycleUsage,cycleEnd,zone);
      if(rangeUsage)trimRollingCycleHistory(singleCycle,rangeUsage,cycleEnd,zone);
      cycleStart = cycleEnd;
      options = nextOptions;
      guard += 1;
    }
    if (!cycleTransitions && transitions?.unresolved) requireKnownClippedSupply(entries);
    return qualifyCourseSupply(course, sumCourseUnits(entries, options, undefined, unitResult));
  }
  if (!rollingUsage && hasContinuingCap(course, "rolling")) rollingUsage = new Map();
  const anchored = options.orderedAt !== undefined;
  const assumedTreatmentStart = course.stages.length > 1 && !anchored;
  const treatmentStart = anchored ? coerceDate(options.orderedAt!, "orderedAt") : queryStart;
  const entries: SupplyEntry[] = [];
  let assumedOpenTransition = false;
  let unresolvedClippedTransition = false;
  let dependentInQuery = false;
  let waitingMemberInQuery = false;
  let countedIndependentAppointment = false;
  const eventCycleEnd = nextAbsoluteEventCycleBoundary(course, cycleDefaultEnd, cycleIndex);
  let plannedWindows = treatmentStepWindows(
    course, treatmentStart, zone, sourceClock, options, false, undefined, eventCycleEnd);
  let invariantCapacity: Pick<PlannedTreatmentStep, "index" | "stage" | "window"> | undefined;
  for (let planned = plannedWindows.next(); !planned.done || invariantCapacity;
      planned = invariantCapacity ? planned : plannedWindows.next()) {
    const { index, window } = invariantCapacity ?? (planned.value as PlannedTreatmentStep);
    invariantCapacity = undefined;
    let proveSuccessor: ReturnType<typeof requireResolvedSuccessorSupplyWindow>;
    const dependencies = window.dependencies;
    if (!capacityOnly && queryStart < queryEnd && dependencies?.pending)
      waitingMemberInQuery ||= window.administrations.some(member =>
        member.administration.sourceMember !== undefined &&
        dependencies.waiting.has(member.administration.sourceMember) && waitingBeyondClip(member, queryEnd, zone));
    // A visit cannot open dependent siblings. A later authored treatment
    // start owns a normal window and may have transitions of its own.
    const needsTransition = !window.independentVisit && !window.end && index + 1 < course.stages.length;
    const clippedWithoutCompletion = needsTransition &&
      window.administrations.some(member => member.endExclusive && !member.completionEnd);
    if (needsTransition) {
      if (!clippedWithoutCompletion) assumedOpenTransition = true;
      // An unresolved finite infusion must not make its dependent successor
      // contribute an exact zero. Before its earliest possible completion,
      // however, the current stage's supply remains determinate.
      let earliestCompletion: Date | undefined;
      let latestCompletion: Date | undefined;
      let unresolvedDuration = false;
      if (!window.dependencies?.pending) for (const member of window.administrations) {
        let end = member.completionEnd, latest = end;
        if (!end) {
          const memberOptions = member.priorCount === options.priorCount
            ? options : { ...options, priorCount: member.priorCount };
          const explicit = member.administration.schedule?.explicitEvents?.length &&
            finiteCompletionCount(member.administration.schedule?.recurrence) === undefined;
          const completion = explicit
            ? explicitAdministrationCompletion(member.administration, member.recurrenceOrigin, member.eligibleFrom,
                memberOptions, zone, eventCycleEnd, member.endExclusive, "earliest", true)
            : finiteAdministrationCompletion(member.administration, member, memberOptions, zone, "earliest")?.completion;
          const lastCompletion = explicit
            ? explicitAdministrationCompletion(member.administration, member.recurrenceOrigin, member.eligibleFrom,
                memberOptions, zone, eventCycleEnd, member.endExclusive, "latest", true)
            : finiteAdministrationCompletion(member.administration, member, memberOptions, zone, "latest")?.completion;
          if (!completion || !lastCompletion) {
            earliestCompletion = latestCompletion = undefined;
            break;
          }
          end = completion.end;
          latest = lastCompletion.end;
          unresolvedDuration = true;
        }
        // Every concurrent member must complete before this stage can end.
        if (!earliestCompletion || end > earliestCompletion) earliestCompletion = end;
        if (latest && (!latestCompletion || latest > latestCompletion)) latestCompletion = latest;
      }
      if (unresolvedDuration && earliestCompletion) {
        proveSuccessor = requireResolvedSuccessorSupplyWindow(
          course, index, window, treatmentStart, earliestCompletion, latestCompletion,
          options, zone, queryStart, queryEnd, sourceClock, window.capClock, eventCycleEnd,
          { cycleIndex, cycleDefaultEnd, rollingUsage, rangeUsage, capacityWindows }, !capacityOnly);
      }
    }
    for (let memberIndex=0;memberIndex<window.administrations.length;memberIndex++) {
      const member = window.administrations[memberIndex];
      const dosage = member.administration.schedule?.recurrence
        ? member.administration : prepareBestEffortTiming(member.administration);
      const nativeEnd = cycleOwnedAdministrationEnd(window, member, eventCycleEnd);
      const memberEnd = nativeEnd ?? cycleDefaultEnd;
      const end = minDate(queryEnd, memberEnd ?? null);
      const memberStart = cycleOwnedAdministrationStart(member, treatmentStart);
      const replayFrom = phaseReplayFrom(dosage, options, memberStart.getTime(), end.getTime());
      const begin = replayFrom && replayFrom > member.eligibleFrom ? replayFrom : member.eligibleFrom;
      if (capacityOnly && !hasUntimedSupplyCapacity(dosage)) continue;
      if (end <= begin || end <= queryStart) continue;
      // A pooled capacity plan keeps every resolved cycle/step count as a
      // separate quota, including finite allowances with no occurrence cap.
      // Clearing the recurrence count below never removes these window quotas.
      if (capacityWindows && hasUntimedSupplyCapacity(dosage) && !dosage.delayMinutes) {
        const repeat = dosage.schedule?.recurrence;
        const count = repeat ? repeatOccurrenceCap(repeat) : undefined;
        const cap = unscheduledOccurrenceCapacity(dosage);
        const rollingOccurrence = elapsedOccurrencePeriod(cap);
        const buckets = !cap ? 0 : rollingOccurrence
          ? Math.ceil((end.getTime() - begin.getTime()) / rollingOccurrence)
          : occurrenceCapBucketIndex(new Date(end.getTime() - 1), cap, zone) -
            occurrenceCapBucketIndex(begin, cap, zone) + 1;
        const sourceAllowance = dosage.sourceMember !== undefined && count !== undefined;
        if (sourceAllowance || count === undefined || (options.priorCount === undefined &&
            ((dosage.amounts?.[0]?.range && hasPeriodLimits(dosage)) ||
             (!options.priorDoseTimes?.length && (!cap || buckets * cap.max <= count))))) {
          const key = rollingCycleKey(index, member.sourceIndex ?? memberIndex, dosage.sourceMember);
          let plan = capacityWindows.get(key);
          if (!plan) capacityWindows.set(key, plan = { dosage, windows: [] });
          // An unrelated global cut does not open another original-source
          // allowance. Explicit step repetition still opens a distinct quota.
          const originalSource = sourceAllowance && !(course.stages[index].count! > 1);
          const quotaStart = originalSource
            ? (member.countEligibilityStart ?? member.recurrenceOrigin).getTime()
            : Math.max(member.eligibleFrom.getTime(), treatmentStart.getTime());
          plan.windows.push({ start: Math.max(begin.getTime(), queryStart.getTime()), end: end.getTime(),
            ...(count === undefined ? {} : { quota: {
              id: (cycleIndex ?? 0) + ":" + (originalSource ? quotaStart : window.start.getTime()),
              maximum: count, priorCount: member.priorCount, start: quotaStart,
              end: (originalSource ? member.endExclusive : nativeEnd)?.getTime() ?? cycleDefaultEnd?.getTime() ?? Infinity,
            } }) });
          continue;
        }
      }
      if (isQuantityFreeProcedure(dosage)) continue;
      if (!dosage.schedule?.recurrence && !dosage.schedule?.explicitEvents?.length)
        throw new MedicationQuantityCalculationError(
          "timing-required",
          "Stage " + (index + 1) + " has no executable frequency or dosing time for one component."
        );
      const displacement = (getAdministrationOffsetMinutes(dosage) ?? 0) * 60000;
      const nominalEnd = end.getTime() - displacement;
      // A delayed member may open at or after the actual query cutoff.
      // Clip that empty nominal window before constructing local bounds.
      if (nominalEnd <= member.recurrenceOrigin.getTime()) continue;
      const bounded: CanonicalAdministration = Object.assign({}, dosage);
      bounded.phaseOrigin = undefined;
      bounded.phaseStart = undefined;
      bounded.phaseEnd = undefined;
      bounded.phaseOriginIssue = undefined;
      bounded.phasePredecessors = undefined;
      bounded.schedule = Object.assign({}, dosage.schedule);
      const boundedRepeat: CanonicalRecurrence = Object.assign({}, dosage.schedule.recurrence);
      // Keep the resolved phase origin and end on the prescription. The
      // requested horizon only limits what this supply calculation counts.
      boundedRepeat.courseLength = undefined;
      boundedRepeat.courseLengthRange = undefined;
      boundedRepeat.calendarWindow = { start: member.recurrenceOrigin.toISOString() };
      if (memberEnd) boundedRepeat.calendarWindow.end = new Date(memberEnd.getTime() - displacement - 1).toISOString();
      bounded.schedule.recurrence = boundedRepeat;
      const key = rollingCycleKey(index, member.sourceIndex ?? memberIndex, dosage.sourceMember);
      const weighted = rangeUsage && dosage.amounts?.[0]?.range && hasUntimedSupplyCapacity(dosage);
      const rangeAccepted: SupplyAllocation[] | undefined = weighted ? [] : undefined;
      const rangePrior = weighted ? rangeUsage!.get(key) : undefined;
      const acceptedTimes: string[] | undefined = rollingUsage &&
          (hasPeriodLimits(dosage) || getTimingOccurrenceCap(dosage.schedule?.recurrence))
        ? [] : undefined;
      const measuredUnit: SupplyUnitResult = {};
      const memberOptions = Object.assign({}, options) as CanonicalSupplyOptions & PhaseCountOptions & {
        dosage: CanonicalAdministration;
      };
      memberOptions.dosage = bounded;
      memberOptions.unlocatedVisitDate = member.unlocatedVisitDate;
      memberOptions.from = begin > queryStart ? begin : queryStart;
      memberOptions.orderedAt = member.recurrenceOrigin;
      memberOptions.clockOrigin = member.clockOrigin;
      memberOptions.eligibleFrom = member.allowanceStart;
      memberOptions.queryEnd = end;
      memberOptions.priorCount = member.priorCount;
      memberOptions.roundToMultiple = undefined;
      if (rollingUsage && !weighted)
        memberOptions.priorDoseTimes = rollingPriorTimes(rollingUsage, key, options.priorDoseTimes);
      if (member.countEligibilityStart) memberOptions.countEligibilityStart = member.countEligibilityStart;
      const total = calculateTotalUnitsSingle(memberOptions,
          undefined, lifetimeUsage || acceptedTimes || rangeAccepted || (options as PhaseCountOptions).roundingLimits ? {
            usedQuantity: lifetimeUsage?.get(key) ?? 0,
            actualPriorCount: options.priorDoseTimes?.length ?? 0,
            acceptedTimes, rangePrior, rangeAccepted, roundingKey: key,
          } : undefined, measuredUnit);
      if (rangeAccepted?.length && rangeUsage) {
        if (rangePrior) (rangePrior as SupplyAllocation[]).push(...rangeAccepted);
        else rangeUsage.set(key, rangeAccepted);
      }
      if (acceptedTimes?.length && rollingUsage) {
        const history = rollingUsage.get(key);
        if (history) history.push(...acceptedTimes);
        else rollingUsage.set(key, acceptedTimes);
      }
      if (lifetimeUsage && hasLifetimeLimit(dosage))
        lifetimeUsage.set(key, (lifetimeUsage.get(key) ?? 0) + total.totalUnits);
      entries.push({ total, unit: measuredUnit.unit });
      if (unresolvedClippedTransition && total.totalUnits > 0) countedIndependentAppointment = true;
    }
    const successor = proveSuccessor?.();
    if (successor?.dependent) dependentInQuery = unresolvedClippedTransition = true;
    if (clippedWithoutCompletion && !successor?.capacity && !successor?.resumeAfter) {
      // Even a zero subtotal has an entry when the query overlaps the earlier
      // window. It proves nothing about a dependent stage beyond the clip.
      const reachesClip = queryStart < queryEnd &&
        needsClippedCompletion(window, course, index, queryStart, queryEnd, zone);
      if (reachesClip) {
        dependentInQuery ||= !capacityOnly && !proveSuccessor;
        unresolvedClippedTransition = true;
      }
    }
    if (successor?.capacity) invariantCapacity = { index: index + 1,
      stage: course.stages[index + 1], window: successor.capacity };
    if (successor?.resumeAfter) plannedWindows = treatmentStepWindows(
      course, treatmentStart, zone, sourceClock, options, false, undefined, eventCycleEnd,
      course.stages.length, { index: index + 2, previousEnd: successor.resumeAfter });
  }
  if (dependentInQuery || waitingMemberInQuery) {
    if (cycleTransitions) cycleTransitions.unresolved++;
    else requireKnownClippedSupply(entries);
  }
  const result = sumCourseUnits(entries, options, undefined, unitResult);
  const assumptions: string[] = [];
  if (assumedTreatmentStart)
    assumptions.push(
      "Treatment start was assumed to be the requested from time because orderedAt was not supplied."
    );
  if (assumedOpenTransition)
    assumptions.push(
      "A stage without a stated cutover was continued through the requested calculation horizon."
    );
  // The combined chronological plan explains the transition once.
  if (waitingMemberInQuery) assumptions.push(CLIPPED_MEMBER_NOTE);
  else if (unresolvedClippedTransition && !capacityOnly)
    assumptions.push(countedIndependentAppointment ? CLIPPED_APPOINTMENT_NOTE : CLIPPED_SUPPLY_NOTE);
  if (waitingMemberInQuery || unresolvedClippedTransition && !capacityOnly) markSubtotal(result);
  if (assumptions.length) result.explanation = [result.explanation, ...assumptions].filter(Boolean).join(" ");
  return qualifyCourseSupply(course, result);
}
const UNEVALUATED_SAFETY_NOTE =
  "R6 safety details not expressible as numeric calendar limits were retained but not evaluated";

/** Declared numeric maxima keep their existing upper-supply policy without
 * claiming that their separately owned limits were not evaluated. */
function hasUnevaluatedSafety(safety: CanonicalAdministration["safety"]): boolean {
  return Boolean(safety && (safety.maximaDeclared !== true || safety.ifExceeded !== undefined ||
    safety.requiresReview || safety.limits?.length));
}
function qualifyCourseSupply(course: CanonicalCourse, result: TotalUnitsResult): TotalUnitsResult {
  let hasSafety = Boolean(course.safety);
  let hasPartialSafety = hasUnevaluatedSafety(course.safety);
  if (!hasPartialSafety) for (const step of course.stages) {
    if (step.safety) {
      hasSafety = true;
      if (hasUnevaluatedSafety(step.safety)) { hasPartialSafety = true; break; }
    }
    for (const component of step.administrations) {
      if (!component.safety) continue;
      hasSafety = true;
      if (hasUnevaluatedSafety(component.safety)) { hasPartialSafety = true; break; }
    }
    if (hasPartialSafety) break;
  }
  // A declared maximum cannot turn an incomplete subtotal into an upper claim.
  const quantityKind = result.incomplete ? "scheduled" as const : "maximum" as const;
  if (!hasPartialSafety)
    return hasSafety && result.quantityKind !== quantityKind ? { ...result, quantityKind } : result;
  if (result.explanation?.includes(UNEVALUATED_SAFETY_NOTE))
    return result.quantityKind === quantityKind ? result : { ...result, quantityKind };
  const note = `${UNEVALUATED_SAFETY_NOTE}.`;
  return {
    ...result,
    quantityKind,
    explanation: result.explanation ? `${result.explanation} ${note}` : note,
  };
}
function requireCourseSupplyTimeZone(options: Pick<CanonicalSupplyOptions, "timeZone" | "config">): string {
  const zone = options.timeZone ?? options.config?.timeZone;
  if (!zone) throw new MedicationQuantityCalculationError("time-zone-required",
    "Provide timeZone to calculate local administration times and calendar-month transitions.");
  return zone;
}
export function calculateTotalUnits(options: CanonicalSupplyOptions): TotalUnitsResult {
  const shortfall: SupplyShortfall = {};
  return reportSupplyShortfall(calculateSupply({ ...options,
    dosage: options?.dosage && prnExecutionInput(options.dosage, options.priorDoseTimes, undefined, true),
    shortfall } as CanonicalSupplyOptions), shortfall);
}

function calculateSupply(options: CanonicalSupplyOptions): TotalUnitsResult {
  if (!options || !options.dosage)
    throw new MedicationQuantityCalculationError(
      "missing-regimen",
      "A medication dosage or complete treatment course is required for supply calculation."
    );
  const input = options.dosage;
  const course = Array.isArray(input) ? courseFromCanonicalRows(input)
    : "stages" in input ? input as CanonicalCourse : undefined;
  if (course) {
    // A ceiling below every authored dose is a conflict on every supply path;
    // a bare zero would not say why nothing can be supplied.
    for (const stage of course.stages) for (const member of stage.administrations)
      if (!executionChoice(member) && ceilingExcludesEveryDose(member, options.context))
        throw new MedicationQuantityCalculationError("dose-exceeds-maximum",
          "One stated dose is above the stated maximum for its period. Correct the dose or maximum; both are retained.");
    const single = scalarCourseAdministration(course);
    if (!single) {
      if (options.roundToMultiple && options.roundToMultiple > 0) {
        const roundingLimits: NonNullable<PhaseCountOptions["roundingLimits"]> = new Map();
        const measuredUnit: SupplyUnitResult = {};
        const total = calculateCourseTotalUnits(course, {
          ...options, roundToMultiple: undefined, roundingLimits,
        } as CanonicalSupplyOptions & PhaseCountOptions,
          undefined, undefined, undefined, undefined, undefined, undefined, false, undefined, measuredUnit);
        if (total.totalUnits === 0) return total;
        const strength = measuredStrengthRatio(options.context);
        let ceiling: number | undefined = 0;
        for (const limit of roundingLimits.values()) {
          if (limit.remaining === undefined) { ceiling = undefined; break; }
          const amount = convertQuantityValue(limit.remaining, limit.unit, measuredUnit.unit, strength);
          if (amount === null) { ceiling = undefined; break; }
          ceiling += amount;
        }
        // Each contributing member owns one lifetime allowance across repeated
        // windows. An uncapped member leaves the combined course uncapped.
        return sumCourseUnits([{ total, unit: measuredUnit.unit }], options, ceiling);
      }
      return calculateCourseTotalUnits(course, options);
    }
    requireExecutableCourseContext(course, "calculating", options);
    requireCourseSupplyTimeZone(options);
    const measuredUnit: SupplyUnitResult = {};
    const total = calculateTotalUnitsSingle({ ...options, dosage: single }, undefined, undefined, measuredUnit);
    // Scalar rounding precedes its lifetime ceiling. The course summary owns
    // converted container totals and qualification without rounding again.
    return qualifyCourseSupply(course,
      sumCourseUnits([{ total, unit: measuredUnit.unit }], { ...options, roundToMultiple: undefined }));
  }
  const one = input as CanonicalAdministration;
  const choice = executionChoice(one);
  if (choice) {
    if (!selectedAlternativeMembership(choice, options, "calculating supply")) {
      return {
        totalUnits: 0,
        unit: one.amounts?.[0]?.quantity?.unit,
        quantityKind: "scheduled",
        explanation: "This is an unselected alternative; it contributes no administrations or supply.",
      };
    }
    return calculateSupply({
      ...options,
      dosage: {
        ...one,
        choice: undefined,
        choiceIssue: undefined,
      },
    });
  }
  if (administrationRequiresCourseContext(one))
    return calculateSupply({ ...options, dosage: courseFromCanonicalRows([one]) });
  return calculateTotalUnitsSingle(
    options as Omit<CanonicalSupplyOptions, "dosage"> & {
      dosage: CanonicalAdministration;
    }
  );
}
type ClockEntry = ExpandedTime;
/** Select the authored daily cardinality from the existing generic meal opportunities. */
function selectDailyMealClockEntries(
  dosage: CanonicalAdministration, repeat: CanonicalRecurrence, entries: ExpandedTime[]
): ExpandedTime[] {
  // For an exact daily PRN allowance, history and local-day admission
  // select among the eligible meals after the query window is applied.
  if (dosage.asNeeded && repeat.period === 1 && repeat.periodUnit === DurationUnit.Day &&
      (repeat.periodMax === undefined || repeat.periodMax === repeat.period) &&
      (repeat.frequencyMax === undefined || repeat.frequencyMax === repeat.frequency) &&
      positiveInteger(repeat.frequency)) return entries;
  const when = repeat.anchors ?? [], clocks = repeat.clocks ?? [];
  // An unspecific meal anchor supplies eligible opportunities. The authored
  // daily frequency selects evenly across those existing clocks, retaining
  // their event offsets rather than replacing them with institution clocks.
  if (
    when.length === 1 &&
    clocks.length === 0 &&
    (when[0] === "C" || when[0] === "AC" || when[0] === "PC") &&
    repeat.period === 1 &&
    repeat.periodUnit === "d" &&
    repeat.frequency !== undefined &&
    entries.length !== repeat.frequency
  ) {
    const frequency = positiveInteger(repeat.frequency);
    if (frequency !== undefined && frequency < entries.length) {
      if (frequency === 1) return [entries[0]];
      const selected: ClockEntry[] = [];
      for (let index = 0; index < frequency; index++) {
        selected.push(entries[Math.round((entries.length - 1) * index / (frequency - 1))]);
      }
      return selected;
    }
    return [];
  }
  return entries;
}
/** An explicit clock and an independent event can coexist on a daily order.
 * The coded position can qualify the single daily clock. Display text
 * stays on the instruction and cannot create an extra administration. */
function singleQualifiedClock(
  dosage: CanonicalAdministration, repeat: CanonicalRecurrence, capture: boolean, config: NextDueDoseConfig
): ExpandedTime | undefined {
  if (repeat.clocks?.length !== 1 || repeat.anchors?.length !== 1 ||
      !isUnshiftedSingleDailyPosition(codedDailyPositions(dosage, repeat) ?? repeat)) return undefined;
  const anchor = repeat.anchors[0], clock = repeat.clocks[0];
  // An event shifted across midnight belongs to another source day.
  // A clock on the current day cannot stand in for that occurrence.
  if (config.mealOffsets && config.eventClock && expandTiming(anchor, config, repeat).some(entry => entry.dayShift !== 0))
    return undefined;
  // A PRN frequency caps use, so it cannot by itself identify a named
  // meal with the explicit clock. Equal resolved clocks merge downstream.
  if (dosage.asNeeded && isSpecificMealTimingEvent(anchor)) return undefined;
  if (!hasDailyClockQualifier(dosage, anchor, clock)) return undefined;
  const entry = clockEntry(clock, capture);
  if (capture) entry.origins!.unshift(timingAnchorOrigin(anchor));
  return entry;
}
/** Reuse the occurrence's distinct origins. A selector alone is not a
 * counted dose: the window, guards and any shared ledger must admit it. */
function reviewDailyPositions(repeat?: CanonicalRecurrence): boolean {
  if (!repeat?.anchors?.length || repeat.period !== 1 || repeat.periodUnit !== DurationUnit.Day ||
      repeat.frequencyMax !== undefined && repeat.frequencyMax !== repeat.frequency ||
      repeat.periodMax !== undefined && repeat.periodMax !== repeat.period ||
      repeatOccurrenceCap(repeat) === 1) return false;
  const positions = repeat.anchors.length + (repeat.clocks?.length ?? 0);
  return positions > 1 && repeat.frequency === positions;
}
function reviewCountedClock(options: NextDueDoseOptions, occurrence?: Occurrence): void {
  const shortfall = (options as PhaseCountOptions).shortfall;
  if (shortfall && occurrence && typeof occurrence !== "string" && (occurrence.origins?.length ?? 0) > 1)
    shortfall.coincident = true;
}
function incompleteDailyPositions(): never {
  throw new MedicationQuantityCalculationError("timing-required",
    "The known times do not cover the prescribed daily frequency. Resolve the remaining times before calculating supply.");
}
/** Occurrence enumeration, historical caps and totals use exactly the same clock defaults. */
function resolveExplicitClockEntries(
  dosage: CanonicalAdministration,
  repeat: SupplyRecurrence,
  config: NextDueDoseConfig,
  dayFiltered: boolean,
  requireComplete = true,
  capture = false, derived?: ClockOrigins
): ClockEntry[] {
  const when = repeat.anchors ?? [],
    clocks = repeat.clocks ?? [];
  const qualified = clocks.length && when.length && singleQualifiedClock(dosage, repeat, capture, config);
  if (qualified) return [qualified];
  if (when.some(code => code !== TimingEvent.Immediate) && resolvedEventOffsetMinutes(repeat) === null &&
      (requireComplete || !clocks.length)) unresolvedEventOffset();
  // A named meal or measured event offset retains its existing event clock.
  // Coarse dayparts without an offset keep the ordinary frequency-round policy.
  const allowFallback = clocks.length ? "named-meals" : (dayFiltered || !repeat.frequency || !repeat.period || !repeat.periodUnit ||
    resolvedEventOffsetMinutes(repeat) !== undefined || when.some(isSpecificMealTimingEvent));
  const positions = when.length + clocks.length;
  const frequency = repeat.frequency ?? 0;
  // PRN frequencies cap opportunities. A named meal does not require
  // additional invented positions just to exhaust that allowance.
  const independent = requireComplete && !dosage.asNeeded && !repeat[upperFrequencyPlan] &&
    repeat.period === 1 && repeat.periodUnit === DurationUnit.Day && frequency >= positions;
  const entries = expandWhenCodes(when, config, repeat, allowFallback, capture, independent);
  for (const clock of clocks) entries.push(clockEntry(clock, capture, derived));
  if (clocks.length) entries.sort((a, b) => a.dayShift - b.dayShift || a.time.localeCompare(b.time));
  if (capture && clocks.length) {
    const byClock = new Map<string, DueDoseOrigin[]>();
    for (const entry of entries) {
      if (entry.dayShift || entry.eventTime !== undefined) continue;
      const origins = byClock.get(entry.time);
      if (origins) {
        mergeDueOrigins(origins, entry.origins);
        entry.origins = origins;
      } else if (entry.origins) byClock.set(entry.time, entry.origins);
    }
  }
  if (!dosage.asNeeded && !clocks.length && when.length === 1 && isSpecificMealTimingEvent(when[0]) &&
      repeat.period === 1 && repeat.periodUnit === DurationUnit.Day &&
      (positiveInteger(repeat.frequency) ?? 0) > entries.length)
    throw new MedicationQuantityCalculationError("timing-required",
      "The daily administration count exceeds the available times at the named meal. Retain the authored count and meal, and resolve the remaining administration times before execution.");
  const selected = selectDailyMealClockEntries(dosage, repeat, entries);
  // Count authored positions before merging equal times. A generic meal
  // can resolve to more than one time, and a one-dose cap ends the course.
  if (independent && selected.length && frequency > positions && frequency > selected.length &&
      repeatOccurrenceCap(repeat) !== 1 && !arrayIncludes(when, TimingEvent.Immediate)) incompleteDailyPositions();
  return selected;
}
/** Whether a calendar-period frequency needs more days than its clock anchors.
 * @param repeat Typed frequency and calendar period.
 * @param entries Resolved clocks, including meal offsets across midnight.
 * @param dayFiltered Whether explicit weekdays already select eligible days.
 * @returns True when the existing per-period distributor supplies the cadence.
 */
function hasDistributedClockFrequency(
  repeat: CanonicalRecurrence,
  entries: readonly ClockEntry[],
  dayFiltered: boolean
): boolean {
  if (
    dayFiltered ||
    (repeat.monthDays?.length && (repeat.periodUnit === DurationUnit.Month || repeat.periodUnit === DurationUnit.Year)) ||
    !entries.length ||
    !positiveInteger(repeat.frequency) ||
    repeat.frequency! <= entries.length ||
    !positiveNumber(repeat.period) ||
    arrayIncludes(repeat.anchors ?? [], TimingEvent.Immediate)
  )
    return false;
  return (
    repeat.periodUnit === DurationUnit.Week ||
    repeat.periodUnit === DurationUnit.Month ||
    repeat.periodUnit === DurationUnit.Year ||
    (repeat.periodUnit === DurationUnit.Day && repeat.period! > 1)
  );
}
/** Clock anchors restrict time within an eligible period; they do not erase its cadence. */
function clockCadenceEligible(
  day: Date,
  anchor: Date,
  repeat: CanonicalRecurrence,
  timeZone: string,
  dayFiltered: boolean
): boolean {
  if (!repeat.period || !repeat.periodUnit || (repeat.periodUnit === "d" && repeat.period <= 1)) return true;
  const weekdayWeeks = weekdayWholeWeekPeriod(repeat, dayFiltered);
  if (weekdayWeeks !== undefined) {
    // Without a weekday, the ordinary order-anchored q7d grid stays intact.
    const delta = getLocalDayNumber(day, timeZone) - getLocalDayNumber(anchor, timeZone);
    return delta >= 0 && Math.floor(delta / 7) % weekdayWeeks === 0;
  }
  if (repeat.periodUnit === "wk" && !dayFiltered) {
    const delta = getLocalDayNumber(day, timeZone) - getLocalDayNumber(anchor, timeZone);
    return delta >= 0 && delta % (7 * repeat.period) === 0;
  }
  if (repeat.periodUnit === "mo" || repeat.periodUnit === "a") {
    const months = getLocalMonthIndex(day, timeZone) - getLocalMonthIndex(anchor, timeZone);
    const period = repeat.period * (repeat.periodUnit === "a" ? 12 : 1);
    if (months < 0 || months % period !== 0) return false;
    // A weekday or explicit selector owns the date within an eligible month.
    if (dayFiltered || repeat.monthDays?.length) return true;
    return (
      getTimeParts(day, timeZone).day ===
      getTimeParts(addCalendarMonths(anchor, months, timeZone), timeZone).day
    );
  }
  return isDateAlignedToPeriodCycle(day, anchor, repeat, timeZone);
}
/**
 * Generate due times for one whole medication regimen using R5 sequence / R6 steps.
 * The public nextDueDoses accepts a single Dosage, an array, or DosageDetails.
 *
 * Required phase boundaries must resolve from explicit dates or finite durations;
 * unresolved boundaries fail whole-course execution. A separately selected track
 * uses its own resolvable boundaries.
 * "orderedAt" is required for relative multi-phase regimens, so a later
 * "from" query does not shift the treatment's start date.
 */
/** An unanchored interval successor starts one interval after a point event. */
function successorIntervalStart(
  dosage: CanonicalAdministration,
  predecessorPoint: Date | undefined,
  fallback: Date,
  zone: string,
  displacement: number,
  options?: NextDueDoseOptions,
  nominalCalendarEnd?: Date | null
): Pick<ResolvedAdministrationWindow, "recurrenceOrigin" | "eligibleFrom" | "clockOrigin"> {
  const repeat = dosage.schedule?.recurrence;
  const hasRecurringAnchors = repeat?.anchors?.some(event => event !== TimingEvent.Immediate);
  if (predecessorPoint && repeat &&
      ((repeat.clocks?.length && !repeat.anchors?.length) || hasRecurringAnchors) &&
      (repeat.courseLength || repeat.courseLengthRange || getAnchoredCourseDuration(dosage)) &&
      !repeat.calendarWindow?.start && !dosage.phaseStart && !dosage.phaseOrigin &&
      !dosage.schedule?.explicitEvents?.length) {
    const nominalPredecessor = displacement
      ? new Date(predecessorPoint.getTime() - displacement) : predecessorPoint;
    // A recurring event clock can refine this opening. A waking window or
    // inferred cadence keeps its existing origin and dispatch owner.
    if (hasRecurringAnchors && isWakingHoursInterval(repeat))
      return { recurrenceOrigin: fallback, eligibleFrom: fallback };
    const eventDays = hasRecurringAnchors
      ? new Set((repeat.dayOfWeek ?? []).map(day => day.toLowerCase())) : undefined;
    const eventConfig = eventDays ? resolveExecutionConfig(options ?? {}, zone) : undefined;
    // A missing daypart need not locate a dose between completion and
    // the first known clock. Prove the whole gap before using that clock
    // as the duration origin. Supply still needs every prescribed position.
    const probeDaypart = eventConfig && repeat.period === 1 && repeat.periodUnit === DurationUnit.Day &&
      missingDayparts(repeat, eventConfig);
    const eventEntries = eventDays && eventConfig
      ? resolveExplicitClockEntries(dosage, repeat, eventConfig, eventDays.size > 0, !probeDaypart) : undefined;
    const checkOpening = (first?: Date) => {
      if (probeDaypart && (!first || !historyExcludesDaypart(repeat, eventConfig!, nominalPredecessor, first, zone)))
        incompleteDailyPositions();
    };
    if (eventEntries && canFallbackToCadence(repeat, eventEntries, eventDays!.size > 0))
      return { recurrenceOrigin: fallback, eligibleFrom: fallback };
    // Event offsets retain their existing source-day grid. The first actual
    // opportunity may belong to an earlier source day than its nominal instant.
    const clockOrigin = hasRecurringAnchors ? fallback : undefined;
    const cadenceAnchor = clockOrigin ?? nominalPredecessor;
    // The finite successor owns its duration from its first post-completion
    // clock. This standalone cadence query has no phase origin or predecessor,
    // so it cannot re-enter successor resolution. Actual eligibility and
    // count/quantity admission remain on the original administration.
    // The ordinary clock walk can return its structural instant directly.
    // Other cadence and actual-admission owners keep the standalone query.
    // Ranged repeats keep the existing best-effort cadence preparation.
    if (repeat.frequencyMax === undefined && repeat.periodMax === undefined &&
      !getDosageExcludedDates(dosage).length && !getDosageExcludedWeekdays(dosage).length &&
        !getTimingOccurrenceCap(repeat) && !isWakingHoursInterval(repeat) &&
        !clockAnchoredElapsedOrigin(repeat, nominalPredecessor, zone)) {
      requireConsistentTiming(dosage, options);
      const dayFilter = eventDays ?? new Set((repeat.dayOfWeek ?? []).map(day => day.toLowerCase()));
      const enforceDayFilter = dayFilter.size > 0;
      const config = eventConfig ?? resolveExecutionConfig(options ?? {}, zone);
      const expanded = eventEntries ?? resolveExplicitClockEntries(dosage, repeat, config, enforceDayFilter);
      if (expanded.length && !canFallbackToCadence(repeat, expanded, enforceDayFilter) &&
          !hasDistributedClockFrequency(repeat, expanded, enforceDayFilter)) {
        const from = new Date(nominalPredecessor.getTime() + 1);
        let first: Date | undefined;
        visitClockOccurrences(dosage, repeat, expanded, cadenceAnchor, from, nominalPredecessor, nominalCalendarEnd,
          zone, 1, dayFilter, enforceDayFilter, resolveCalendarDaySelection(repeat, cadenceAnchor, zone), at => {
            first = at;
            return true;
          }, from, clockOrigin);
        checkOpening(first);
        if (first) return {
          recurrenceOrigin: new Date(first.getTime()),
          clockOrigin,
          eligibleFrom: displacement ? new Date(first.getTime() + displacement) : first,
        };
        return { recurrenceOrigin: fallback, eligibleFrom: fallback };
      }
    }
    const candidateRepeat = { ...repeat };
    candidateRepeat.courseLength = undefined;
    candidateRepeat.courseLengthRange = undefined;
    candidateRepeat.count = undefined;
    candidateRepeat.countMax = undefined;
    candidateRepeat.sharedCount = undefined;
    const candidateSchedule = { ...dosage.schedule };
    candidateSchedule.recurrence = candidateRepeat;
    const candidateOptions = { ...options } as PhaseCountOptions;
    candidateOptions.from = new Date(predecessorPoint.getTime() + 1);
    candidateOptions.eligibleFrom = candidateOptions.from;
    candidateOptions.orderedAt = nominalPredecessor;
    candidateOptions.clockOrigin = clockOrigin;
    candidateOptions.timeZone = zone;
    candidateOptions.priorCount = 0;
    candidateOptions.priorDoseTimes = undefined;
    candidateOptions.limit = 1;
    candidateOptions.candidateOnly = true;
    candidateOptions.countEligibilityStart = undefined;
    candidateOptions.countedActualTimes = undefined;
    candidateOptions.prnOpportunityFrom = undefined;
    candidateOptions.explicitEventStatus = undefined;
    candidateOptions.roundingLimits = undefined;
    const first = dueTimes({
      kind: "administration", delayMinutes: dosage.delayMinutes,
      excludedDates: dosage.excludedDates, excludedWeekdays: dosage.excludedWeekdays,
      additionalInstructions: dosage.additionalInstructions, schedule: candidateSchedule,
    }, candidateOptions)[0];
    if (probeDaypart) checkOpening(first ? new Date(Date.parse(first) - displacement) : undefined);
    // Keep the actual opening distinct from the nominal cadence origin;
    // the caller displaces only the latter and its duration fence.
    if (first) {
      const eligibleFrom = new Date(first);
      return { recurrenceOrigin: new Date(eligibleFrom.getTime() - displacement), eligibleFrom, clockOrigin };
    }
    return { recurrenceOrigin: fallback, eligibleFrom: fallback };
  }
  if (
    predecessorPoint && !dosage.phaseStart && !dosage.phaseOrigin &&
    !repeat?.calendarWindow?.start &&
    repeat?.period &&
    repeat.periodUnit &&
    !repeat.anchors?.length &&
    !repeat.clocks?.length &&
    !repeat.dayOfWeek?.length &&
    !repeat.monthDays?.length &&
    !isWakingHoursInterval(repeat) &&
    !dosage.schedule?.explicitEvents?.length
  ) {
    const cadence = executionRecurrence(dosage, resolveExecutionConfig(options ?? {}, zone)) ?? repeat;
    // A matching elapsed code owns spacing, not an independent clock anchor.
    // Resolved daily/event clocks keep their existing origin instead.
    if (!cadence.clocks?.length && !cadence.anchors?.length && usesIntervalCadence(cadence)) {
      const origin = createIntervalStepper(
        {
          period: cadence.period! / (cadence.frequency ?? 1),
          periodUnit: cadence.periodUnit,
        },
        zone
      )?.(predecessorPoint) ?? fallback;
      return { recurrenceOrigin: origin, eligibleFrom: origin };
    }
  }
  return { recurrenceOrigin: fallback, eligibleFrom: fallback };
}
/** Completion of a finite administration count, independent of query window. */
/** A local explicit phase completes after its last admitted event. A shared
 * chronological caller separately retains the authored opportunity horizon:
 * its own ledger decides acceptance, and a rejected date cannot move. */
function explicitAdministrationCompletion(
  dosage: CanonicalAdministration, start: Date, eligibleFrom: Date,
  options: NextDueDoseOptions, zone: string, cycleEnd?: Date, admissionEnd?: Date | null,
  purpose: "exact" | "earliest" | "latest" = "exact",
  localAdmission = false
): { end: Date; point: boolean; explicitThrough?: Date } | undefined {
  const repeat = dosage.schedule?.recurrence;
  const raw = {
    ...dosage, phaseOrigin: undefined, phaseStart: undefined, phaseEnd: undefined, phaseOriginIssue: undefined, phasePredecessors: undefined,
    limits: localAdmission ? dosage.limits : dosage.limits?.filter(limit => limit.scope !== "period"),
    schedule: { ...dosage.schedule, recurrence: repeat
      ? localAdmission ? repeat : { ...repeat, count: undefined, countMax: undefined } : undefined },
  };
  const ownedEnd = earlierDate(absoluteEventCycleBoundary(dosage, cycleEnd) ?? null, admissionEnd ?? null) ?? undefined;
  const eventStatus: ExplicitEventStatus = { possible: false, end: ownedEnd };
  if (!localAdmission) eventStatus.outsideWindow = 0;
  const count = repeat ? repeatOccurrenceCap(repeat) : undefined;
  // A recorded start owns occupancy independently of any finite allowance.
  // The chronological collector still owns all of its own history.
  const query = localAdmission && (options.priorDoseTimes?.length || options.priorCount !== undefined)
    ? coerceDate(options.from, "from") : undefined;
  const recorded = query && options.priorCount !== 0
    ? recordedUseInWindow(options.priorDoseTimes, eligibleFrom > start ? eligibleFrom : start,
        ownedEnd && ownedEnd < query ? ownedEnd : query) : undefined;
  // Actual usage needs dated coverage even without a finite allowance.
  // Only a declared cap consumes this count in the scheduling probe.
  const used = query ? options.priorCount ?? recorded?.count : undefined;
  const consumed = Math.floor(used ?? 0);
  const priorCount = count !== undefined ? used : undefined;
  const from = query && (consumed > 0 || priorCount !== undefined) && query > eligibleFrom ? query : eligibleFrom;
  const due = dueTimes(localAdmission ? raw : withoutOccurrenceCap(raw), { ...options, from, orderedAt: start,
    candidateOnly: true, provesCompletion: true, explicitEventStatus: eventStatus,
    priorCount, priorDoseTimes: localAdmission ? options.priorDoseTimes : undefined,
    limit: 10000 } as PhaseCountOptions);
  // The sorted probe can include later absolute events. Only this cycle's
  // opportunities determine its completion; a final finite tail has no fence.
  let ownedCount = due.length;
  if (ownedEnd) while (ownedCount && new Date(due[ownedCount - 1]) >= ownedEnd) ownedCount--;
  if (eventStatus.possible && (count === undefined || ownedCount < count - consumed)) return undefined;
  // Later admitted starts follow all history. Without one, the recorded
  // maximum proves completion only if the timestamps cover the consumed count.
  const last = ownedCount ? new Date(due[ownedCount - 1])
    : recorded && recorded.count >= consumed ? recorded.last : undefined;
  if (!last) return undefined;
  const completion = completionAfterAcceptedAdministration(dosage, last, zone, purpose);
  // With no clock expansion each source event contributes at most one start.
  // Account for every source row: one distinct admitted-window opportunity
  // or an instant proved outside by the same date reader. Duplicates, partial
  // dates and a truncated in-window prefix cannot establish exhaustion.
  return completion && !localAdmission && !eventStatus.possible && !dosage.schedule?.code &&
    !repeat?.clocks?.length && !repeat?.anchors?.length && !repeat?.activityTiming?.length &&
    ownedCount + (eventStatus.outsideWindow ?? 0) === dosage.schedule?.explicitEvents?.length
    ? { ...completion, explicitThrough: last } : completion;
}
interface FiniteAdministrationResult {
  completion?: { end: Date; point: boolean };
  /** The actual accepted list, even when it cannot establish a phase end. */
  candidates?: Occurrence[];
}
function finiteAdministrationCompletion(
  dosage: CanonicalAdministration,
  window: Pick<ResolvedAdministrationWindow, "recurrenceOrigin" | "eligibleFrom" | "endExclusive" | "countEligibilityStart" | "clockOrigin">,
  options: NextDueDoseOptions,
  zone: string,
  purpose: "exact" | "earliest" | "latest" = "exact",
  detail?: DetailedExecution
): FiniteAdministrationResult | undefined {
  const repeat = dosage.schedule?.recurrence;
  if (!repeat) return undefined;
  const count = finiteCompletionCount(repeat);
  if (count === undefined) return undefined;
  const durationRange = purpose !== "exact" ? readOccurrenceDurationRange(repeat) : undefined;
  if (purpose !== "exact" && !durationRange) return undefined;
  const { recurrenceOrigin: start, clockOrigin, eligibleFrom, endExclusive, countEligibilityStart } = window;
  // The enclosing course has already supplied the predecessor/cycle context
  // and resolved this component's cadence origin. Count only this local
  // execution copy, rather than reopening it as an isolated persisted row.
  const local = administrationAtResolvedOrigin(dosage, start);
  const executionRepeat = local.schedule!.recurrence!;
  // Completion is a historical boundary, not the number of doses still due.
  // Only records inside this phase can complete it; older records still belong
  // to the rolling-cap history and can defer its first eligible opportunity.
  const queryFrom = coerceDate(options.from, "from");
  const actual: number[] = [];
  for (const stamp of options.priorDoseTimes ?? []) {
    const at = coerceDate(stamp, "priorDoseTimes").getTime();
    if (at >= eligibleFrom.getTime() && at < queryFrom.getTime() &&
        (!endExclusive || at < endExclusive.getTime())) actual.push(at);
  }
  if (actual.length > 1) actual.sort((a, b) => a - b);
  if (actual.length >= count) {
    const last = new Date(actual[count - 1]);
    return !endExclusive || last < endExclusive
      ? { completion: completionAfterAcceptedAdministration(dosage, last, zone, purpose, durationRange) } : undefined;
  }
  // Supplied consumption and PRN use do not imply nominal past events.
  // A count alone reduces the allowance without supplying a completion time.
  const used = options.priorCount ?? actual.length;
  const remaining = count - used;
  if (remaining <= 0) return undefined;
  const future = options.priorCount !== undefined || !!actual.length || !!dosage.asNeeded;
  let probe = future && !isSingleAdministrationRepeat(executionRepeat ?? {}, dosage.schedule?.explicitEvents) ? {
    ...local, schedule: { ...local.schedule, recurrence: { ...executionRepeat, count: undefined, countMax: undefined } },
  } : local;
  const phase = options as PhaseCountOptions;
  const searchEnd = earlierDate(endExclusive, phase.completionSearchEnd ?? null);
  if (searchEnd && (searchEnd <= eligibleFrom || future && searchEnd <= queryFrom)) return undefined;
  if (endExclusive) {
    const nominalEnd = endExclusive.getTime() - (getAdministrationOffsetMinutes(dosage) ?? 0) * 60000;
    // The member's own end closes its calendar. A search fence only limits
    // the query, so a selective hold can still see the visit after it.
    const recurrence = probe.schedule!.recurrence!;
    probe = { ...probe, schedule: { ...probe.schedule, recurrence: { ...recurrence,
      calendarWindow: { ...recurrence.calendarWindow, end: new Date(nominalEnd - 1).toISOString() }
    } } };
  }
  const due = scheduleDue(probe, {
    ...options,
    candidateOnly: true,
    provesCompletion: true,
    from: future && queryFrom > eligibleFrom ? queryFrom : eligibleFrom,
    eligibleFrom,
    orderedAt: start,
    clockOrigin,
    priorCount: undefined,
    queryEnd: earlierDate(phase.queryEnd ?? null, phase.completionSearchEnd ?? null) ?? undefined,
    limit: remaining,
    // The resolved window owns this gate. A positive delay alone is not a
    // later eligibility cut and must not re-anchor a count-only administration.
    countEligibilityStart,
  } as PhaseCountOptions, detail);
  const last = due.length === remaining ? new Date(occurrenceTime(due[due.length - 1])) : undefined;
  return { candidates: due,
    completion: last && (!endExclusive || last < endExclusive)
      ? completionAfterAcceptedAdministration(dosage, last, zone, purpose, durationRange) : undefined };
}

/** The occurrence's duration extends its final accepted point. Both local
 * finite phases and the chronological ledger use this same completion rule. */
function completionAfterAcceptedAdministration(
  dosage: CanonicalAdministration, last: Date, zone: string,
  purpose: "exact" | "earliest" | "latest" = "exact",
  durationRange = readOccurrenceDurationRange(dosage.schedule?.recurrence)
): { end: Date; point: boolean } | undefined {
  const repeat = dosage.schedule?.recurrence;
  if (durationRange) {
    const { low, high } = durationRange;
    const lowUnit = getQuantityDurationUnit(low), highUnit = getQuantityDurationUnit(high);
    if (low?.value === undefined || !high?.value || getQuantityComparator(low) || getQuantityComparator(high) ||
        !lowUnit || !highUnit) return undefined;
    // The custom range carrier retains its established civil interval policy:
    // whole days/weeks are civil; fractional days and smaller units are elapsed.
    const lowDays = lowUnit === "d" ? low.value : lowUnit === "wk" ? low.value * 7 : undefined;
    const highDays = highUnit === "d" ? high.value : highUnit === "wk" ? high.value * 7 : undefined;
    const lowElapsed = lowUnit === "s" || lowUnit === "min" || lowUnit === "h" ||
      lowDays !== undefined && !Number.isInteger(lowDays);
    const highElapsed = highUnit === "s" || highUnit === "min" || highUnit === "h" ||
      highDays !== undefined && !Number.isInteger(highDays);
    const sameDuration = lowUnit === highUnit ? low.value === high.value :
      lowElapsed && highElapsed
        ? low.value * INFUSION_TIME_SECONDS[lowUnit] === high.value * INFUSION_TIME_SECONDS[highUnit]
        : lowDays !== undefined && Number.isInteger(lowDays) && lowDays === highDays;
    // A variable duration cannot supply an exact completion point for an
    // implicit successor. A supply diagnostic may ask for its earliest bound,
    // but never installs that bound as an actual phase cutover.
    if (!sameDuration && purpose === "exact") return undefined;
    const durationEnd = (value: number, unit: DurationUnit): Date | null | undefined => {
      // Zero is a possible earliest completion, not an interval to advance.
      if (value === 0) return last;
      // Standard duration ranges use the scalar duration's elapsed UCUM policy.
      // The custom range carrier retains its civil interval policy above.
      const seconds = !repeat?.occurrenceDurationRange && INFUSION_TIME_SECONDS[unit];
      return seconds ? new Date(last.getTime() + value * seconds * 1000)
        : createIntervalStepper({ period: value, periodUnit: unit }, zone)?.(last);
    };
    let end = durationEnd(low.value, lowUnit);
    if (!sameDuration && end) {
      const highEnd = durationEnd(high.value, highUnit);
      if (!highEnd) return undefined;
      if (purpose === "latest" ? highEnd > end : highEnd < end) end = highEnd;
    }
    return end ? { end, point: false } : undefined;
  }
  if (repeat?.occurrenceDurationComparator ||
      repeat?.occurrenceDurationMax !== undefined &&
        repeat.occurrenceDurationMax !== repeat.occurrenceDuration) return undefined;
  // An authored duration with no recognized unit is still a duration.
  // Only a genuinely absent duration can complete at the dose instant.
  if (repeat?.occurrenceDuration !== undefined && !repeat.occurrenceDurationUnit) return undefined;
  if (repeat?.occurrenceDuration && repeat.occurrenceDurationUnit) {
    // Standard Timing.durationUnit uses the same elapsed UCUM measure as
    // rate supply. Calendar course lengths and custom ranges retain their owners.
    const seconds = INFUSION_TIME_SECONDS[repeat.occurrenceDurationUnit];
    const end = seconds ? new Date(last.getTime() + repeat.occurrenceDuration * seconds * 1000)
      : createIntervalStepper({ period: repeat.occurrenceDuration, periodUnit: repeat.occurrenceDurationUnit }, zone)?.(last);
    if (end) return { end, point: false };
  }
  return { end: last, point: true };
}
