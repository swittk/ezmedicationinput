import type { CanonicalOccurrenceCapExpr, FhirR6Quantity } from "./types";
import {
  quantityComparatorPrefixes as fixedLexicalQuantityComparatorPrefixes
} from "./hpsg/lexical-classes.json";

export type I18nRecord = Record<string, string>;

export function cloneLocaleAliases(
  aliases: Record<string, string[]> | undefined
): Record<string, string[]> | undefined {
  if (!aliases) return undefined;
  const cloned: Record<string, string[]> = {};
  for (const locale of Object.keys(aliases)) {
    const values = aliases[locale];
    if (values?.length) cloned[locale] = [...values];
  }
  return Object.keys(cloned).length ? cloned : undefined;
}

export function flattenLocaleAliases(aliases: Record<string, string[]> | undefined): string[] {
  const values: string[] = [];
  for (const locale of Object.keys(aliases ?? {})) values.push(...(aliases?.[locale] ?? []));
  return values;
}

export function normalizeLocaleTag(locale: string | undefined): string | undefined {
  const normalized = locale?.trim().toLowerCase().replace(/_/gu, "-");
  return normalized || undefined;
}

function baseLanguageTagFromNormalized(locale: string): string {
  const separator = locale.indexOf("-");
  return separator < 0 ? locale : locale.slice(0, separator);
}

export function baseLanguageTag(locale: string | undefined): string | undefined {
  const normalized = normalizeLocaleTag(locale);
  return normalized === undefined ? undefined : baseLanguageTagFromNormalized(normalized);
}

export function localeFallbackChain(locale: string | undefined): string[] {
  const exact = normalizeLocaleTag(locale);
  if (!exact) return [];
  const base = baseLanguageTagFromNormalized(exact);
  return base && base !== exact ? [exact, base] : [exact];
}

function normalizedRecordExact<T>(
  record: Record<string, T> | undefined,
  locale: string
): T | undefined {
  if (!record) return undefined;
  for (const key of Object.keys(record)) {
    if (normalizeLocaleTag(key) === locale) return record[key];
  }
  return undefined;
}

function normalizedRecordCompatible<T>(
  record: Record<string, T> | undefined,
  locale: string
): T | undefined {
  if (!record) return undefined;
  for (const key of Object.keys(record)) {
    const normalizedKey = normalizeLocaleTag(key);
    if (!normalizedKey || normalizedKey === locale) continue;
    if (locale.startsWith(`${normalizedKey}-`) || normalizedKey.startsWith(`${locale}-`)) {
      return record[key];
    }
  }
  return undefined;
}

function localizedRecordEntry<T>(
  record: Record<string, T> | undefined,
  locale: string | undefined
): T | undefined {
  const chain = localeFallbackChain(locale);
  for (const candidate of chain) {
    const exact = normalizedRecordExact(record, candidate);
    if (exact !== undefined) return exact;
  }
  const target = chain[0];
  return target ? normalizedRecordCompatible(record, target) : undefined;
}

/** A Coding label may translate the current nominal only if that nominal
 * is actually one of its own labels, not new independently authored text. */
export function isLocalizedLabel(i18n:Record<string,string|undefined>|undefined,text:string|undefined):boolean {
  if(!i18n||!text)return false;
  for(const locale in i18n)if(i18n[locale]===text)return true;
  return false;
}

export function localizedValue(
  i18n: Record<string, string | undefined> | undefined,
  locale: string | undefined
): string | undefined {
  if (!i18n) return undefined;
  const target = normalizeLocaleTag(locale);
  if (!target) return undefined;
  const base = baseLanguageTagFromNormalized(target);
  let baseValue: string | undefined, compatibleValue: string | undefined;
  // Preserve key order within each priority while examining a key once.
  // A later exact label always wins over an earlier fallback.
  for (const key in i18n) {
    const normalizedKey = normalizeLocaleTag(key);
    if (!normalizedKey) continue;
    if (normalizedKey === target) {
      const value = i18n[key]?.trim();
      if (value) return value;
    } else if (base !== target && normalizedKey === base) {
      if (baseValue === undefined) {
        const value = i18n[key]?.trim();
        if (value) baseValue = value;
      }
    } else if (compatibleValue === undefined &&
        (target.startsWith(normalizedKey + "-") || normalizedKey.startsWith(target + "-"))) {
      const value = i18n[key]?.trim();
      if (value) compatibleValue = value;
    }
  }
  return baseValue ?? compatibleValue;
}

export function localizedConfig<T>(
  configs: Record<string, T> | undefined,
  locale: string | undefined,
  fallbackLocale?: string
): T | undefined {
  if (!configs) return undefined;
  const primary = localizedRecordEntry(configs, locale);
  if (primary !== undefined) return primary;
  return localizedRecordEntry(configs, fallbackLocale);
}

export function localeKeys(
  ...records: Array<Record<string, unknown> | undefined>
): string[] {
  const keys = new Set<string>();
  for (const record of records) {
    for (const key of Object.keys(record ?? {})) {
      const normalized = normalizeLocaleTag(key);
      if (normalized) keys.add(normalized);
    }
  }
  return Array.from(keys).sort();
}

export function composeLocalizedRecords(
  records: Array<I18nRecord | undefined>,
  compose: (values: string[], locale: string) => string | undefined
): I18nRecord | undefined {
  const output: I18nRecord = {};
  for (const locale of localeKeys(...records)) {
    const values = records.map((record) => localizedValue(record, locale));
    if (values.some((value) => value === undefined)) continue;
    const composed = compose(values as string[], locale)?.trim();
    if (composed) output[locale] = composed;
  }
  return Object.keys(output).length ? output : undefined;
}

/** Spoken quantity operator shared by medication and action-graph renderers.
 * No qualifier means no prefix; amounts must not become exact when the
 * instruction graph supplies a richer sentence than the ordinary dose body. */
export function quantityComparatorText(
  comparator: FhirR6Quantity["comparator"], locale: string
): string {
  if (!comparator) return "";
  const prefixes: Readonly<Record<string, Readonly<Record<NonNullable<FhirR6Quantity["comparator"]>, string>>>> =
    fixedLexicalQuantityComparatorPrefixes;
  return (prefixes[baseLanguageTag(locale) ?? "en"] ?? prefixes.en)[comparator];
}

/** Locale-owned realization of already-resolved course semantics.
 * The canonical formatter chooses clinical facts and scope; this contract
 * supplies wording only. A language pack can provide it through the existing
 * SigLocalization registry alongside its clause grammar. No second parser,
 * external serialization, or locale checks belong in the canonical course.
 */
export interface CourseLanguage {
  /** Upper bound on administrations inside its stated period, not a required frequency. */
  occurrenceCap?(cap: CanonicalOccurrenceCapExpr): string;
  /** Localized explanation of a recognized but unresolved cycle constraint. */
  cycleScheduleWarning?(reason: string): string;
  readonly notPrefix: string;
  readonly allSeparator: string;
  readonly anySeparator: string;
  readonly onlyIf: string;
  readonly otherwise?: string;
  readonly unless: string;
  readonly exceptDates: string;
  readonly exceptWeekdays: string;
  readonly choicePrefix: string;
  /** Other original correlatives that open this same disjunctive phrase;
   * a real OR is still required. Never emitted instead of choicePrefix. */
  readonly choiceIntroducers?:readonly string[];
  /** Original labels for a physically scoped administration budget. One
   * source dose partitioned by position is distinct from independent doses
   * which only share a finite allowance. */
  readonly allowanceScope?:{readonly one:string;readonly pooled:string;readonly total:string;readonly maximum:string;readonly unit:string;readonly units:string};
  readonly alternativeIntroducers?: readonly string[];
  /** An unconditional choice can also apply within a branch. */
  readonly sharedSelectionFor?: string;
  readonly stageSeparator: string;
  /** Contextual sequence wording; authored/custom text is never inflected. */
  sequentialPhase?(text: string, style: "short" | "long", generatedPrimary: boolean): string;
  readonly doseLabel: string;
  readonly amountRoleNames?: Readonly<Record<"ordered" | "calculated", string>>;
  amountRoleLabel(kind: "dose" | "rate" | "rateRange", role: "ordered" | "calculated" | undefined, sourceRole: string): string;
  applicationSites(count: number): string;
  /** Local authored wording for elapsed duration of one administration, distinct from a course. */
  readonly occurrenceRuntimePrefix?: string;
  readonly rateLabel: string;
  readonly rateRangeLabel: string;
  readonly carrierVolumeLabel: string;
  readonly unspecified: string;
  withAuthoredDirections(current: string, source: string): string;
  readonly treatmentStart: string;
  readonly cycleStart: string;
  readonly treatmentDayStart: string;
  readonly afterPreviousPhase: string;
  readonly nextDayAfterPreviousPhase: string;
  readonly previousPhaseEnd?: string;
  readonly incompleteInterpretation: string;
  readonly retainedStructure: string;
  readonly maxAdministrationLabel: string;
  readonly maxLifetimeLabel: string;
  readonly maxPeriodLabel: string;
  /** Compose the localized limit and period in the language pack's word order. */
  limitPeriod?(value: string, period: string, style: "short" | "long"): string;
  readonly maxDosageLabel: string;
  readonly courseLimitsLabel: string;
  readonly stageLimitsLabel: string;
  ifLimitExceeded(action: string): string;
  eventWindow(start: string, end: string): string;
  unresolvedCycleTiming(days: string, periodDays?: number, cycles?: number, anchor?: string): string;
  namedCycleTiming?(cycle: string, days: string, startDay?: number, maxTreatmentDays?: number): string;
  cycleDayOneDefinition?(event: string): string;
  weekdayName(day: string): string;
  /** Observation wording with the established source-name fallback. */
  measurementName(name: string): string;
  /** The same provider's registered wording before its source-name fallback. */
  lookupMeasurementName?(name: string): string | undefined;
  conditionFindingName?(fallback: string, translations?: Readonly<Record<string, string>>, label?: string): string;
  /** Optional finite negation of the provider's own selected finding label. */
  negateConditionFinding?(name: string, words: CourseLanguage): string | undefined;
  joinList(items: readonly string[]): string;
  timeUnit(unit: string, value: number | undefined): string | undefined;
  expression(kind: "dose" | "rate", detail: string | undefined): string;
  upTo(value: string): string;
  administrations(frequency: string, period?: string): string;
  dosingPeriod(period: string): string;
  periodContext(period: string): string;
  dividedParts?(count:number): string;
  unresolvedDividedParts?(counts:import("./types").CanonicalUnresolvedPartition["counts"]): string;
  startsWithinPeriod(offset: string, context: string): string;
  endsWithinPeriod(offset: string, context: string): string;
  afterTreatmentStart(offset: string): string;
  relativeEvent(offset: string, event: string | undefined, before: boolean): string;
  /** Compare event-relative time points without narrowing an open-ended range. */
  relativeTimeLimit?(point: string, comparator: "<" | "<=" | ">" | ">="): string;
  /** Simple event source joined to the receiving administration, not a stage caption. */
  eventCourseBoundary?(event: string, start: boolean): string;
  calendarWindow(start?: string, end?: string): string;
  calendarEvents(events: readonly string[]): string;
  reviewTiming(source?: string, boundary?: "end"): string;
  dayRange(first: number, last: number): string;
  fromDay(first: number): string;
  throughDay(last: number, inline?: boolean): string;
  onTreatmentDays?(first: number, last: number): string;
  noDoseDays(first: number, last: number): string;
  noDoseWindow(start: string, end: string): string;
  phaseCount(count: number): string;
  unresolvedPhaseCount: string;
  repeatCount(count: number): string;
  repeatCycle(interval: string, exact: boolean, count?: number, pause?: string): string;
}
