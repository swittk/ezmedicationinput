/** Shared cadence and clock-domain data. Independent of grammar execution,
 * formatters and parser state. */
import source from "./hpsg/lexical-classes.json";
import { FhirPeriodUnit, type EventTiming } from "./types";
import { objectEntries } from "./utils/object";

/** Broad named dayparts can select a unique already stated clock, never invent one. */
export const DOSE_TARGET_DAYPART_CLOCK_RANGES = new Map<EventTiming, { startHour: number; endHour: number }>(
  Object.keys(source.doseTargetDaypartClockRanges).map(key => [key as EventTiming,
    (source.doseTargetDaypartClockRanges as Record<string, { startHour: number; endHour: number }>)[key]])
);
/** Select an existing clock within a named daypart, including one crossing midnight. */
export function clockHourInRange(hour: number, range: { startHour: number; endHour: number }): boolean {
  return range.startHour <= range.endHour
    ? hour >= range.startHour && hour < range.endHour
    : hour >= range.startHour || hour < range.endHour;
}
export const DOSE_TARGET_EVENT_MEMBERS = new Map<EventTiming, readonly EventTiming[]>(
  Object.keys(source.doseTargetEventMembers).map(key => [key as EventTiming,
    (source.doseTargetEventMembers as Record<string, EventTiming[]>)[key]])
);
export const INTERVAL_UNIT_TOKENS_DATA = new Map<string, string>(objectEntries(source.intervalUnitTokens));

export function mapPeriodUnitLabel(label: string): FhirPeriodUnit | undefined {
  return FhirPeriodUnit[label as keyof typeof FhirPeriodUnit];
}

function mappedIntervalUnits(): Map<string, FhirPeriodUnit> {
  const units = new Map<string, FhirPeriodUnit>();
  for (const [token, label] of INTERVAL_UNIT_TOKENS_DATA) {
    const unit = mapPeriodUnitLabel(label);
    if (unit) units.set(token, unit);
  }
  return units;
}
const INTERVAL_UNITS = mappedIntervalUnits();
const ADVERB_UNITS=new Map<string,FhirPeriodUnit>();
for(const [token,label] of objectEntries(source.frequencyAdverbUnits)){const unit=mapPeriodUnitLabel(label);if(unit)ADVERB_UNITS.set(token,unit);}
export const frequencyAdverbs=():string[]=>Array.from(ADVERB_UNITS.keys());
export function mapFrequencyAdverb(token:string):FhirPeriodUnit|undefined{return ADVERB_UNITS.get(token);}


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

const COMPACT_INTERVAL_RE = /^q([0-9]+(?:\.[0-9]+)?)(?:[-–—]([0-9]+(?:\.[0-9]+)?))?([a-z]+)$/iu;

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


export function fixedIntervalMinutes(value: number, unit: FhirPeriodUnit): number | undefined {
  const factor = unit === FhirPeriodUnit.Second ? 1 / 60
    : unit === FhirPeriodUnit.Minute ? 1
    : unit === FhirPeriodUnit.Hour ? 60
    : unit === FhirPeriodUnit.Day ? 24 * 60
    : unit === FhirPeriodUnit.Week ? 7 * 24 * 60
    : undefined;
  if (factor === undefined || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.round(value * factor * 1_000_000) / 1_000_000;
}

