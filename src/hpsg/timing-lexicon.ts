import { LexKind, type LexToken } from "../lexer/token-types";
import { TIMING_ABBREVIATIONS } from "../maps";
import { ParserState } from "../parser-state";
import { EventTiming, FhirPeriodUnit } from "../types";
import {
  mapPeriodUnitLabel, mapIntervalUnit,
  COUNT_CONNECTOR_WORDS_DATA,
  CALENDAR_COMPLEMENT_DAY_MODIFIERS, CALENDAR_COMPLEMENT_DETERMINERS, CALENDAR_UNIVERSAL_DAY_QUANTIFIERS,
  COURSE_CONTINUATION_MODIFIERS, COURSE_INITIAL_MODIFIERS, COURSE_DURATION_UNITS, DURATION_LEAD_TOKENS,
  EVENT_ARTICLE_TOKENS, EVENT_OFFSET_ARTICLES, EVENT_OFFSET_UNRESOLVED_CONNECTORS,
  TEMPORAL_RELATION_LEAD_WORDS, AS_NEEDED_LEAD_PHRASES, coordinationConnectorKind,
  OCCURRENCE_COUNT_MODIFIERS, INSTRUCTION_DURATION_UNITS, normalizeTokenLower, doseRangeNumberAt,
  COUNT_MARKER_TOKENS_DATA,
  EVERY_INTERVAL_TOKENS_DATA,
  FREQUENCY_ADVERB_UNITS_DATA,
  FREQUENCY_CONNECTOR_WORDS_DATA,
  FREQUENCY_NUMBER_WORDS_DATA,
  FREQUENCY_SIMPLE_WORDS_DATA,
  FREQUENCY_TIMES_WORDS_DATA,
  INTERVAL_UNIT_TOKENS_DATA
} from "./lexical-classes";
import { HpsgScheduleFeature } from "./signature";

export const EVERY_INTERVAL_TOKENS = EVERY_INTERVAL_TOKENS_DATA;
export const COUNT_MARKER_TOKENS = COUNT_MARKER_TOKENS_DATA;
export const COUNT_CONNECTOR_WORDS = COUNT_CONNECTOR_WORDS_DATA;
export const FREQUENCY_SIMPLE_WORDS: Record<string, number> = FREQUENCY_SIMPLE_WORDS_DATA;
export const FREQUENCY_NUMBER_WORDS: Record<string, number> = FREQUENCY_NUMBER_WORDS_DATA;
export const FREQUENCY_TIMES_WORDS = FREQUENCY_TIMES_WORDS_DATA;
export const FREQUENCY_CONNECTOR_WORDS = FREQUENCY_CONNECTOR_WORDS_DATA;

const FREQUENCY_ADVERB_UNITS = new Map<string, FhirPeriodUnit>(
  Array.from(FREQUENCY_ADVERB_UNITS_DATA.entries())
    .map(([token, label]) => [token, mapPeriodUnitLabel(label)] as const)
    .filter((entry): entry is readonly [string, FhirPeriodUnit] => Boolean(entry[1]))
);

export function normalizePeriodValue(value: number, unit: FhirPeriodUnit): {
  value: number;
  unit: FhirPeriodUnit;
} {
  // Avoid fractional-hour repeats in FHIR output: q0.5h/q0.25h become minutes.
  if (unit === FhirPeriodUnit.Hour && (!Number.isInteger(value) || value < 1)) {
    return { value: Math.round(value * 60 * 1000) / 1000, unit: FhirPeriodUnit.Minute };
  }
  return { value, unit };
}

export function normalizePeriodRange(
  low: number,
  high: number,
  unit: FhirPeriodUnit
): { low: number; high: number; unit: FhirPeriodUnit } {
  if (
    unit === FhirPeriodUnit.Hour &&
    (!Number.isInteger(low) || !Number.isInteger(high) || low < 1 || high < 1)
  ) {
    return {
      low: Math.round(low * 60 * 1000) / 1000,
      high: Math.round(high * 60 * 1000) / 1000,
      unit: FhirPeriodUnit.Minute
    };
  }
  return { low, high, unit };
}

const FIXED_PERIOD_SECONDS: Partial<Record<FhirPeriodUnit, number>> = {
  [FhirPeriodUnit.Second]: 1,
  [FhirPeriodUnit.Minute]: 60,
  [FhirPeriodUnit.Hour]: 60 * 60,
  [FhirPeriodUnit.Day]: 24 * 60 * 60,
  [FhirPeriodUnit.Week]: 7 * 24 * 60 * 60
};

/** Normalize a range whose endpoints use different exact-duration units. */
export function normalizeMixedPeriodRange(
  low: number,
  lowUnit: FhirPeriodUnit,
  high: number,
  highUnit: FhirPeriodUnit
): { low: number; high: number; unit: FhirPeriodUnit } | undefined {
  if (lowUnit === highUnit) {
    const normalized = normalizePeriodRange(low, high, lowUnit);
    return normalized.low <= normalized.high ? normalized : undefined;
  }
  const lowScale = FIXED_PERIOD_SECONDS[lowUnit];
  const highScale = FIXED_PERIOD_SECONDS[highUnit];
  if (!lowScale || !highScale) return undefined;
  const unit = lowScale <= highScale ? lowUnit : highUnit;
  const unitScale = FIXED_PERIOD_SECONDS[unit]!;
  const normalizedLow = Math.round((low * lowScale / unitScale) * 1000) / 1000;
  const normalizedHigh = Math.round((high * highScale / unitScale) * 1000) / 1000;
  if (normalizedLow > normalizedHigh) return undefined;
  return { low: normalizedLow, high: normalizedHigh, unit };
}

export function periodUnitSuffix(unit: FhirPeriodUnit): string | undefined {
  switch (unit) {
    case FhirPeriodUnit.Minute:
      return "min";
    case FhirPeriodUnit.Hour:
      return "h";
    case FhirPeriodUnit.Day:
      return "d";
    case FhirPeriodUnit.Week:
      return "wk";
    case FhirPeriodUnit.Month:
      return "mo";
    case FhirPeriodUnit.Year:
      return "a";
    default:
      return undefined;
  }
}

function maybeAssignTimingCode(
  internal: ParserState,
  value: number,
  unit: FhirPeriodUnit
) {
  const suffix = periodUnitSuffix(unit);
  if (!suffix) {
    return;
  }
  const key = `q${value}${suffix}`;
  const descriptor = TIMING_ABBREVIATIONS[key];
  if (descriptor?.code && !internal.timingCode) {
    internal.timingCode = descriptor.code;
  }
}

/** Standard code for a selected exact daily count, shared by lexical and local cadence. */
export function timingCodeForDailyFrequency(value: number): string | undefined {
  switch (value) {
    case 1:
      return "QD";
    case 2:
      return "BID";
    case 3:
      return "TID";
    case 4:
      return "QID";
    default:
      return undefined;
  }
}

function deriveDefaultTimingForPeriod(
  value: number,
  unit: FhirPeriodUnit,
  currentTimingCode?: string
): { frequency?: number; timingCode?: string } {
  let timingCode = currentTimingCode;
  const suffix = periodUnitSuffix(unit);
  if (suffix) {
    const key = `q${value}${suffix}`;
    const descriptor = TIMING_ABBREVIATIONS[key];
    if (descriptor?.code) {
      timingCode = timingCode ?? descriptor.code;
    }
  }
  if (unit === FhirPeriodUnit.Week && value === 1) {
    timingCode = timingCode ?? "WK";
  }
  if (unit === FhirPeriodUnit.Month && value === 1) {
    timingCode = timingCode ?? "MO";
  }
  return {
    frequency: unit === FhirPeriodUnit.Day && value === 1 ? 1 : undefined,
    timingCode
  };
}

export function applyPeriod(
  internal: ParserState,
  period: number,
  unit: FhirPeriodUnit
) {
  const normalized = normalizePeriodValue(period, unit);
  internal.period = normalized.value;
  internal.periodUnit = normalized.unit;
  maybeAssignTimingCode(internal, normalized.value, normalized.unit);
  const defaults = deriveDefaultTimingForPeriod(
    normalized.value,
    normalized.unit,
    internal.timingCode
  );
  if (defaults.frequency !== undefined) {
    internal.frequency = internal.frequency ?? defaults.frequency;
  }
  internal.timingCode = defaults.timingCode;
}

export function buildPeriodScheduleFeature(
  period: number,
  unit: FhirPeriodUnit,
  when?: EventTiming
): HpsgScheduleFeature {
  const normalized = normalizePeriodValue(period, unit);
  const defaults = deriveDefaultTimingForPeriod(normalized.value, normalized.unit);
  return {
    period: normalized.value,
    periodUnit: normalized.unit,
    frequency: defaults.frequency,
    timingCode: defaults.timingCode,
    ...(when ? { when: [when] } : {})
  };
}

export { mapIntervalUnit } from "./lexical-classes";

/** Complete remaining-day nominal shared by calendar and preposition ownership. */
export function weekdayComplementNominalEnd(tokens: readonly LexToken[], start: number, limit = tokens.length): number | undefined {
  const wordAt = (index: number) => index < limit && tokens[index] ? normalizeTokenLower(tokens[index]) : "";
  const previous = wordAt(start - 1);
  // EVERY OTHER DAY is an interval, never a weekday-set anaphor.
  if (CALENDAR_UNIVERSAL_DAY_QUANTIFIERS.has(previous) &&
      !CALENDAR_COMPLEMENT_DETERMINERS.has(previous)) return undefined;
  let cursor = start;
  while (CALENDAR_COMPLEMENT_DETERMINERS.has(wordAt(cursor))) cursor += 1;
  const first = wordAt(cursor), second = wordAt(cursor + 1);
  const modifierFirst = CALENDAR_COMPLEMENT_DAY_MODIFIERS.has(first) && mapIntervalUnit(second) === "d";
  const nounFirst = mapIntervalUnit(first) === "d" && CALENDAR_COMPLEMENT_DAY_MODIFIERS.has(second);
  return modifierFirst || nounFirst ? cursor + 2 : undefined;
}

/** A course licenses temporal units from the shared instruction vocabulary. */
export function courseDurationUnit(surface: string): FhirPeriodUnit | undefined {
  const unit = mapIntervalUnit(surface) ?? INSTRUCTION_DURATION_UNITS.get(surface);
  return unit && COURSE_DURATION_UNITS.has(unit) ? unit as FhirPeriodUnit : undefined;
}

/** A part of a longer period or an offset from another Event
 * cannot license a simple treatment length on its own. */
function completeInitialPeriod(tokens: readonly LexToken[], unitIndex: number): boolean {
  if (!courseDurationUnit(normalizeTokenLower(tokens[unitIndex]))) return false;
  const tail = tokens[unitIndex + 1], next = tokens[unitIndex + 2];
  if (!tail) return true;
  const lead = normalizeTokenLower(tail);
  // A coordinated second value leaves the extent open.
  if (next && (next.kind === LexKind.Number || next.kind === LexKind.NumberRange ||
      FREQUENCY_NUMBER_WORDS[normalizeTokenLower(next)] !== undefined) &&
      coordinationConnectorKind(lead) === "disjunction") return false;
  return !EVENT_OFFSET_UNRESOLVED_CONNECTORS.has(lead) &&
    (!TEMPORAL_RELATION_LEAD_WORDS.has(lead) ||
      Boolean(next && AS_NEEDED_LEAD_PHRASES.has(lead + " " + normalizeTokenLower(next))));
}

/** Bounded lexical constituent for a qualified treatment course.
 * The planner reuses its source extent; duration consumers retain the
 * same selected numeric daughter.
 * @param tokens Source lexical tokens.
 * @param start Candidate duration-lead index.
 */
export function followingCourseDurationHeaderAt(tokens: readonly LexToken[], start: number):
  { valueIndex: number; tokenEnd: number; implicitSingle?: boolean; prospective?: true;
    range?: { low: number; high: number } } | undefined {
  const lead = tokens[start];
  if (!lead || !DURATION_LEAD_TOKENS.has(normalizeTokenLower(lead))) return undefined;
  let cursor = start + 1;
  const article = tokens[cursor] && normalizeTokenLower(tokens[cursor]);
  const hasArticle = Boolean(article && EVENT_OFFSET_ARTICLES.has(article));
  const articleModifiesCount = Boolean(article && hasArticle && OCCURRENCE_COUNT_MODIFIERS.has(article));
  if (hasArticle || article && EVENT_ARTICLE_TOKENS.has(article)) cursor++;
  const modifier = tokens[cursor] && normalizeTokenLower(tokens[cursor]);
  const followingCourse = Boolean(modifier && COURSE_CONTINUATION_MODIFIERS.has(modifier));
  const prospectiveCourse = followingCourse || Boolean(article && hasArticle && COURSE_CONTINUATION_MODIFIERS.has(article));
  // An initial period takes its own cardinal when present.
  // It names the start of this course and cannot license a successor.
  const initial = Boolean(modifier && COURSE_INITIAL_MODIFIERS.has(modifier));
  const countModifier = initial || followingCourse || Boolean(modifier && OCCURRENCE_COUNT_MODIFIERS.has(modifier));
  if (countModifier) cursor++;
  const hasModifier = articleModifiesCount || countModifier;
  const valueIndex = cursor;
  const value = tokens[valueIndex];
  // A qualified unit, such as "the next week" or "another week", names one.
  if (hasModifier && (initial || hasArticle || followingCourse) && value &&
      (mapIntervalUnit(normalizeTokenLower(value)) ?? INSTRUCTION_DURATION_UNITS.get(normalizeTokenLower(value)))) {
    if (initial && !completeInitialPeriod(tokens, valueIndex)) return undefined;
    return { valueIndex, tokenEnd: valueIndex + 1, implicitSingle: true,
      ...(prospectiveCourse && courseDurationUnit(normalizeTokenLower(value)) ? { prospective: true } : {}) };
  }
  if (!value || !(value.kind === LexKind.Number || value.kind === LexKind.NumberRange ||
      FREQUENCY_NUMBER_WORDS[normalizeTokenLower(value)] !== undefined)) return undefined;
  const range = doseRangeNumberAt(tokens, valueIndex, tokens.length, false,
    token => FREQUENCY_NUMBER_WORDS[normalizeTokenLower(token)]);
  let unitIndex = (range?.numericIndex ?? valueIndex) + 1;
  const trailingModifier = tokens[unitIndex] && OCCURRENCE_COUNT_MODIFIERS.has(normalizeTokenLower(tokens[unitIndex]));
  if (!hasModifier && !trailingModifier) return undefined;
  if (trailingModifier) unitIndex++;
  const unit = tokens[unitIndex];
  if (!unit || !(mapIntervalUnit(normalizeTokenLower(unit)) ?? INSTRUCTION_DURATION_UNITS.get(normalizeTokenLower(unit)))) return undefined;
  if (initial && !completeInitialPeriod(tokens, unitIndex)) return undefined;
  const count = range?.range.low ?? (value.kind === LexKind.Number ? value.value : FREQUENCY_NUMBER_WORDS[normalizeTokenLower(value)]);
  return { valueIndex, tokenEnd: unitIndex + 1,
    ...(prospectiveCourse && count !== undefined && Number.isFinite(count) && count > 0 &&
      courseDurationUnit(normalizeTokenLower(unit)) ? { prospective: true } : {}),
    ...(range ? { range: range.range } : {}) };
}

/** True only for an opaque duplicate of the modifier and value of a
 * complete qualified Course. A bare Duration beginning at its value
 * and a real instruction at the same range retain their own readings. */
export function interiorFollowingCourseHeader(tokens: readonly LexToken[], start: number, end: number): boolean {
  if (start <= 0 || end <= start) return false;
  let lead = start - 1;
  const prior = normalizeTokenLower(tokens[lead]);
  if (EVENT_OFFSET_ARTICLES.has(prior) || EVENT_ARTICLE_TOKENS.has(prior)) lead--;
  const course = lead >= 0 ? followingCourseDurationHeaderAt(tokens, lead) : undefined;
  return !!course?.prospective && start < course.valueIndex && course.tokenEnd === end;
}

export function mapFrequencyAdverb(token: string): FhirPeriodUnit | undefined {
  return FREQUENCY_ADVERB_UNITS.get(token);
}

export function parseNumericRange(
  token: string
): { low: number; high: number } | undefined {
  const rangeMatch = token.match(/^([0-9]+(?:\.[0-9]+)?)[-–—]([0-9]+(?:\.[0-9]+)?)$/);
  if (!rangeMatch) {
    return undefined;
  }
  const low = parseFloat(rangeMatch[1]);
  const high = parseFloat(rangeMatch[2]);
  if (!Number.isFinite(low) || !Number.isFinite(high) || high < low) {
    return undefined;
  }
  return { low, high };
}

export function normalizeCountLimitValue(
  value: number | undefined
): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  const rounded = Math.round(value);
  return rounded > 0 ? rounded : undefined;
}

export function applyDurationLimit(
  internal: ParserState,
  value: number | undefined,
  unit: FhirPeriodUnit | undefined,
  max?: number
): boolean {
  if (value === undefined || !Number.isFinite(value) || value <= 0 || !unit) {
    return false;
  }
  if (internal.duration !== undefined || internal.durationUnit !== undefined) {
    return false;
  }
  internal.duration = value;
  internal.durationMax =
    max !== undefined && Number.isFinite(max) && max > value ? max : undefined;
  internal.durationUnit = unit;
  return true;
}

export function buildDurationScheduleFeature(
  value: number | undefined,
  unit: FhirPeriodUnit | undefined,
  max?: number
): HpsgScheduleFeature | undefined {
  if (value === undefined || !Number.isFinite(value) || value <= 0 || !unit) {
    return undefined;
  }
  return {
    duration: value,
    durationMax:
      max !== undefined && Number.isFinite(max) && max > value ? max : undefined,
    durationUnit: unit
  };
}
