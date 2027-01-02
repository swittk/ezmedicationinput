import { completeProductMethod } from "./locale-realization";
import { shouldJoinAdjacentSourceTokens } from "./locale-detection";
import { extendsInstructionWording } from "./instruction-action-locale-adapter";
import { firstTranslationContent, getPrimitiveTranslation } from "./fhir-translations";
import type { CanonicalMeasure } from "./canonical/course";
import type { FhirR6PrimitiveElement } from "./types";
import { WORD_FREQUENCIES } from "./maps";
import { getQuantityDurationUnit } from "./unit-lexicon";

import type { CourseLanguage } from "./localization";
import { canonicalClauseHasAdministrationSemantics } from "./ir";

import { ParserState } from "./parser-state";
import { appendClinicalConditionText, hasClauseFormatOverride, resolveNativeClauseRendering, resolveCourseLanguage, resolveSigWordingLocale, type SigLocalization, type SigLongContext, type SigShortContext } from "./i18n";

import { findAdditionalInstructionDefinitionByCoding, isStockAdditionalInstructionWording } from "./advice";

import { getMedicationInstructionAction, resolveMedicationInstructionAction, resolveMedicationInstructionActionByMethod, resolveMedicationInstructionActionForMethod } from "./instruction-action-terminology";
import { flattenLocaleAliases, localizedValue, quantityComparatorText } from "./localization";
import { getMedicationInstructionConcept, instructionConceptDefinitionForWording, normalizeConceptSurface, resolveMedicationInstructionConcept } from "./instruction-concept-terminology";
import { appendCycleDays, medicationConditionLexicalFeatures, namedCycleTreatmentMaxima } from "./medication-condition";
import { canonicalSiteOwnsPrimaryPhrase, realizeInstructionAction, type InstructionGraphPrimaryCondition } from "./instruction-graph";
import { primaryDoseAmountOwner, quantityCoveredByDose } from "./instruction-graph-ownership";

import { relationHasGrammarFeature, relationHasSemanticClass } from "./relation-terminology";
import { AdviceArgumentRole, type AdviceFrame, type CanonicalAdditionalInstructionExpr, AdvicePolarity, AdviceRelation, CanonicalScheduleExpr, CanonicalSigClause, EventTiming, FhirPeriodUnit, type MedicationCondition, type FhirDayOfWeek } from "./types";
import { intervalTimingPreviewDescriptor, isCompactIntervalTimingCode, TIMING_CODE_DAILY_FREQUENCIES, TIMING_CODE_HOURLY_PERIODS, FIXED_TIMING_PERIOD_SECONDS, matchesDailyCodeCadence, dailyCodeFitsRecurrenceRange, isExactTreatmentDayCadence, timingPreviewDescriptor, wholeWeekPeriod, type TimingSummaryOptions } from "./timing-summary";
import { ADMINISTRATION_WINDOW_INSTRUCTIONS } from "./hpsg/lexical-classes";

import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "./snomed";
import { usesExplicitPairedSiteWording } from "./body-site-target";

const EMPTY_STOMACH_QUALIFIER_CODE = "717154004";

export function scheduleOf(clause: CanonicalSigClause): CanonicalScheduleExpr {
  return clause.schedule ?? clause.provisionalSchedule ?? {};
}

/** A daily cadence and its explicit exclusion own the weekday complement.
 * Other recurrence periods still need their scheduled weekday positions. */
export function calendarExclusionOwnsWeekdayDisplay(clause: CanonicalSigClause): boolean {
  const schedule = scheduleOf(clause), days = schedule.dayOfWeek;
  const excluded = clause.clinicalAdjuncts?.excludedWeekdays;
  if (!schedule || !days?.length || !excluded?.length || schedule.weekdayOrdinal !== undefined) return false;
  // Unqualified clocks recur on each eligible civil day. A typed period or
  // cadence still owns its weekday positions independently of the exclusion.
  const implicitClocks = Boolean(schedule.timeOfDay?.length) && !schedule.when?.length &&
    schedule.frequency === undefined &&
    schedule.frequencyMax === undefined && schedule.period === undefined && schedule.periodMax === undefined &&
    schedule.periodUnit === undefined && schedule.timingCode === undefined && schedule.timingText === undefined;
  if (!implicitClocks && (schedule.periodUnit !== FhirPeriodUnit.Day || (schedule.period ?? 1) !== 1 ||
      (schedule.periodMax ?? 1) !== 1 || !(schedule.frequency && schedule.frequency > 0))) return false;
  const allowedSet = new Set(days), excludedSet = new Set(excluded);
  return allowedSet.size + excludedSet.size === 7 &&
    days.every(day => !excludedSet.has(day));
}

/** Companion-only method wording may be the sole description of a local
 * technique. Keep the source visible when the target language is absent. */
export function methodDisplayWording(
  coding: { _display?: FhirR6PrimitiveElement; i18n?: Record<string, string>;
    code?: string; system?: string; display?: string } | undefined, locale: string
): { text: string; retained?: boolean; keptSource?: boolean } | undefined {
  if (!coding) return undefined;
  const selected = getPrimitiveTranslation(coding._display, locale) ?? localizedValue(coding.i18n, locale);
  if (selected) {
    // A bare verb cannot replace a Coding display that also restricts the
    // technique or placement. A registered code keeps its translated label
    // unless its display is that verb with a qualification.
    const display = coding.display?.trim();
    if (!display || display === selected || !resolveMedicationInstructionAction(selected) ||
        resolveMedicationInstructionAction(display)) return { text: selected };
    const registered = resolveMedicationInstructionActionByMethod(coding);
    const lower = display.toLowerCase();
    const qualified = !registered || (
      ![registered.display, ...registered.aliases ?? []].some(verb =>
        lower === verb.toLowerCase() + " - dosing instruction imperative") &&
      includesMethodHead(display, registered.display, registered)
    );
    return qualified ? { text: display, keptSource: true } : { text: selected };
  }
  const source = firstTranslationContent(coding._display);
  return source ? { text: source, retained: true } : undefined;
}

/** The method head and its placement may appear in either order, on
 * either the scalar or a companion translation. */
function includesMethodHead(
  label: string, head: string, action: NonNullable<ReturnType<typeof resolveMedicationInstructionAction>>
): boolean {
  const lower = label.toLowerCase();
  const includesHead = (head: string) => {
    if (!head) return false;
    const key = head.toLowerCase();
    for (let i = lower.indexOf(key); i >= 0; i = lower.indexOf(key, i + 1)) {
      if (i && !/[\s,;:()]/u.test(label[i - 1]) &&
          !shouldJoinAdjacentSourceTokens(label[i - 1], key)) continue;
      if (i + head.length === label.length || extendsInstructionWording(label.slice(i), head)) return true;
    }
    return false;
  };
  if (includesHead(head.trim()) || includesHead(action.display)) return true;
  for (const alias of action.aliases ?? []) if (includesHead(alias)) return true;
  for (const alias of flattenLocaleAliases(action.localeAliases)) if (includesHead(alias)) return true;
  for (const locale in action.i18n) if (includesHead(action.i18n[locale])) return true;
  return false;
}

/** A translated verb alone cannot replace a whole method that also
 * specifies placement or technique. Share the selection with the audit. */
export function showMethodInDosePreview(method: NonNullable<CanonicalSigClause["method"]>, locale: string): boolean {
  const selected = methodTextWording(method, locale);
  const text = selected?.text;
  if (text && (!method.text || !resolveMedicationInstructionAction(text) &&
      (!!resolveMedicationInstructionAction(method.text) || Boolean(selected?.retained)))) return true;
  if (method.text && method.text !== method.coding?.display &&
      !resolveMedicationInstructionAction(method.text))
    return !method.coding?.display;
  const display = methodDisplayWording(method.coding, locale)?.text;
  if (display) return !method.coding?.display || !!method.coding._display &&
    !resolveMedicationInstructionAction(display);
  const scalarDisplay = method.coding?.display?.trim();
  return Boolean(scalarDisplay && !resolveMedicationInstructionAction(scalarDisplay));
}

export function methodTextWording(
  method: { text?: string; _text?: FhirR6PrimitiveElement; coding?: { code?: string; system?: string; display?: string; _display?: FhirR6PrimitiveElement } } | undefined, locale: string
): { text: string; retained?: boolean } | undefined {
  if (!method?._text?.extension?.length && !method?.coding?._display?.extension?.length) return;
  const action = method.text && resolveMedicationInstructionAction(method.text);
  if (action) {
    const qualified = (label: string) => {
      if (resolveMedicationInstructionAction(label)?.code === action.code) return false;
      for (const locale in action.i18n) if (action.i18n[locale] === label) return false;
      return true;
    };
    const selected = getPrimitiveTranslation(method._text, locale, qualified);
    if (selected) return { text: selected };
    // Placement can precede the verb. Keep the current action at a word
    // boundary so an unrelated label cannot restore an edited method.
    const source = firstTranslationContent(method._text, label => {
      if (!qualified(label)) return false;
      return includesMethodHead(label, method.text!, action);
    });
    if (source) return { text: source, retained: true };
    const display = method.coding?._display;
    const scalarDisplay = method.coding?.display?.trim();
    if (display && (!scalarDisplay || resolveMedicationInstructionAction(scalarDisplay)?.code === action.code) &&
        resolveMedicationInstructionActionByMethod(method.coding)?.code === action.code) {
      const translated = getPrimitiveTranslation(display, locale, label =>
        qualified(label) && !resolveMedicationInstructionAction(label));
      if (translated) return { text: translated };
      const retained = firstTranslationContent(display, label =>
        qualified(label) && includesMethodHead(label, method.text!, action));
      if (retained) return { text: retained, retained: true };
    }
  }
  const text = getPrimitiveTranslation(method._text, locale);
  const scalar = method.text?.trim();
  if (text && scalar && !action) {
    // The qualification may instead be on the scalar, with only its verb
    // translated. Try another complete label in the requested language.
    const complete = (label: string) => {
      const head = resolveMedicationInstructionAction(label);
      return !head || !includesMethodHead(scalar, label, head) ||
        completeProductMethod(scalar, label, locale);
    };
    if (!complete(text)) {
      const selected = getPrimitiveTranslation(method._text, locale, complete);
      return selected ? { text: selected } : { text: scalar, retained: true };
    }
  }
  if (text) return { text };
  const retained = !scalar && !method.coding?.display?.trim() && firstTranslationContent(method._text);
  return retained ? { text: retained, retained: true } : undefined;
}

/** A method can name a registered manner rather than an action head. */
export function registeredMethodManner(
  method: CanonicalSigClause["method"],
  resolvedMethod?: SigLongContext["resolvedMethod"]
) {
  if (resolvedMethod && resolvedMethod !== getMedicationInstructionAction(resolvedMethod.code)) return undefined;
  const coding = method?.coding;
  if (!coding?.code || getMedicationInstructionConcept(coding.code, coding.system)?.role !== AdviceArgumentRole.Manner)
    return undefined;
  return findAdditionalInstructionDefinitionByCoding(coding.system ?? "http://snomed.info/sct", coding.code);
}

export function alternateDayEvent(
  schedule: CanonicalScheduleExpr | undefined
): EventTiming | undefined {
  if (
    schedule?.period !== 2 || schedule.periodUnit !== FhirPeriodUnit.Day ||
    (schedule.periodMax !== undefined && schedule.periodMax !== 2) ||
    schedule.when?.length !== 1 || schedule.frequency !== undefined || schedule.frequencyMax !== undefined ||
    schedule.timeOfDay?.length ||
    schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined
  ) return undefined;
  const event = schedule.when[0];
  return event === EventTiming.Night || event === EventTiming.Morning ? event : undefined;
}

/** A clock list may supply the positions for a daily interval. Preserve
 * an explicit once-per-day count even when it conflicts with the list
 * or limits the number of optional administrations.
 * @param schedule Typed timing to realize; source text is never inspected.
 */
export function hasDailyRecurrenceAcrossClocks(schedule: CanonicalScheduleExpr | undefined): boolean {
  if (!schedule || schedule.frequencyMax !== undefined || schedule.periodMax !== undefined ||
      schedule.frequency !== undefined && (schedule.period === undefined || schedule.period === 1) &&
        schedule.periodUnit === FhirPeriodUnit.Day ||
      (schedule.period !== undefined && schedule.period !== 1)) return false;
  const daily = schedule.frequency === 1 && schedule.periodUnit === FhirPeriodUnit.Day ||
    schedule.timingCode === "QD" &&
    (schedule.frequency === undefined || schedule.frequency === 1) &&
    (schedule.periodUnit === undefined || schedule.periodUnit === FhirPeriodUnit.Day);
  const clocks = schedule.timeOfDay;
  if (!daily || !clocks || clocks.length < 2) return false;
  const first = clocks[0].length === 5 ? clocks[0] + ":00" : clocks[0];
  return clocks.some(clock => (clock.length === 5 ? clock + ":00" : clock) !== first);
}

type FrequencyDisplayMode =
  | "daily" | "daily-count" | "daily-range" | "daily-maximum"
  | "period" | "period-maximum" | "alternate-days" | "treatment-day-count"
  | "calendar-count" | "calendar-range" | "calendar-maximum"
  | "calendar-daily" | "code" | "code-period" | "count" | "count-bounds";

interface FrequencyDisplay {
  mode: FrequencyDisplayMode;
  countPrefix: "none" | "count" | "range" | "maximum";
  frequency?: number;
  frequencyMax?: number;
  period?: number;
  periodMax?: number;
  periodUnit?: FhirPeriodUnit;
  rangeEnd?: number;
  timingCode?: string;
  codePeriod?: { period: number; periodUnit: FhirPeriodUnit };
}

/** Select the independent cadence label; a selected event owns its own identity. */
export function timingPreviewCadenceCode(code: string, schedule: CanonicalScheduleExpr): string | undefined {
  const descriptor = timingPreviewDescriptor(code);
  if (descriptor?.when?.length && (schedule.offset !== undefined ||
      schedule.offsetMin !== undefined || schedule.offsetMax !== undefined)) {
    // The shifted event owns its wording; its registered daily cadence is
    // still independent meaning, even when repeat omits redundant fields.
    return descriptor.code === "QD" || descriptor.frequency === 1 && descriptor.period === 1 &&
      descriptor.periodUnit === FhirPeriodUnit.Day ? "QD" : undefined;
  }
  if (schedule.when?.length === 1 && schedule.when[0] === code &&
      descriptor?.when?.length === 1 && descriptor.when[0] === code) return undefined;
  return !schedule.when?.length && !schedule.timeOfDay?.length
    ? descriptor?.code ?? code : code;
}

/** One allowance covers all eligible days and times in a whole-week
 * period, including the default allowance when the count is omitted. */
export function singleWeeklyAllowance(schedule: CanonicalScheduleExpr): boolean {
  const allowance = schedule.timingCode && !schedule.calendarEvents?.length &&
      (schedule.period === undefined || schedule.periodUnit === undefined)
    ? timingPreviewDescriptor(schedule.timingCode) : undefined;
  const weekly = allowance?.periodUnit === FhirPeriodUnit.Week ? allowance : undefined;
  const period = schedule.period ?? weekly?.period;
  return wholeWeekPeriod(period, schedule.periodUnit ?? weekly?.periodUnit, !!schedule.dayOfWeek?.length) !== undefined &&
    (!weekly || period === weekly.period && (weekly.frequency ?? 1) === 1) &&
    (schedule.frequency ?? 1) === 1 && (schedule.frequencyMax ?? 1) === 1 &&
    (schedule.periodMax === undefined || schedule.periodMax === period);
}

/** A daily clock list offers alternatives only for one as-needed dose.
 * A required schedule can instead have a count conflict. */
export function alternativeClockTimes(schedule: CanonicalScheduleExpr, asNeeded?: boolean): boolean {
  return singleWeeklyAllowance(schedule) || !!asNeeded &&
    (schedule.frequency === 1 && (schedule.period ?? 1) === 1 && schedule.periodUnit === FhirPeriodUnit.Day ||
      schedule.timingCode?.toUpperCase() === "QD" && (schedule.frequency ?? 1) === 1 && (schedule.period ?? 1) === 1 &&
      (schedule.periodUnit ?? FhirPeriodUnit.Day) === FhirPeriodUnit.Day) &&
    (schedule.frequencyMax ?? 1) === 1 && (schedule.periodMax ?? 1) === 1;
}

/** The clocks on each eligible weekday draw from one fixed weekly count. */
export function sharesWeeklyPositions(schedule: CanonicalScheduleExpr | undefined): boolean {
  if (!schedule || schedule.periodUnit !== FhirPeriodUnit.Week || schedule.frequencyWithinDay) return false;
  const { period, frequency, frequencyMax, periodMax, dayOfWeek, timeOfDay } = schedule;
  return period !== undefined && period > 0 && Number.isInteger(period) && (periodMax ?? period) === period &&
    frequency !== undefined && frequency > 1 && Number.isInteger(frequency) && (frequencyMax ?? frequency) === frequency &&
    !!dayOfWeek && dayOfWeek.length > 1 && !!timeOfDay && timeOfDay.length > 1 &&
    frequency < period * dayOfWeek.length * timeOfDay.length;
}

export function defaultWeeklyDayChoice(schedule: CanonicalScheduleExpr): boolean {
  return (schedule.dayOfWeek?.length ?? 0) > 1 && singleWeeklyAllowance(schedule);
}

/** Select clinical display meaning once; each locale retains its wording. */
export function frequencyDisplay(
  schedule: CanonicalScheduleExpr | undefined, uppercaseTimingCode = false
): FrequencyDisplay | undefined {
  if (hasDailyRecurrenceAcrossClocks(schedule)) {
    if (schedule?.timingCode === "QD")
      return { mode: "daily-count", countPrefix: "count", frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
    return { mode: "daily", countPrefix: "none" };
  }
  const frequency = schedule?.frequency;
  const frequencyMax = schedule?.frequencyMax;
  const period = schedule?.period;
  const periodMax = schedule?.periodMax;
  const periodUnit = schedule?.periodUnit;
  let timingCode = uppercaseTimingCode ? schedule?.timingCode?.toUpperCase() : schedule?.timingCode;
  const hours = timingCode ? TIMING_CODE_HOURLY_PERIODS[timingCode.toUpperCase()] : undefined;
  if (hours && !schedule?.when?.length && !schedule?.timeOfDay?.length &&
      (frequencyMax === undefined || frequencyMax === frequency) &&
      (periodMax === undefined || periodMax === period) &&
      matchesDailyCodeCadence(24 / hours, schedule!))
    return { mode: "code-period", countPrefix: "none", timingCode,
      codePeriod: { period: hours, periodUnit: FhirPeriodUnit.Hour } };
  const rangedPeriod = periodMax !== undefined && periodMax !== period;
  // One allowance can cover multiple weekdays and clock positions.
  // A missing count does not make that allowance explicit.
  const weeklyChoice = periodUnit === FhirPeriodUnit.Week && frequency === 1 &&
    (schedule?.timeOfDay?.length ?? 0) + (schedule?.when?.length ?? 0) > 1;
  const countPrefix = frequency !== undefined &&
    (weeklyChoice || rangedPeriod || frequency !== 1 || frequencyMax !== undefined && frequencyMax !== frequency)
    ? frequencyMax !== undefined && frequencyMax !== frequency ? "range" : "count"
    : frequencyMax !== undefined && frequency === undefined ? "maximum" : "none";
  let mode: FrequencyDisplayMode | undefined;
  let rangeEnd: number | undefined;
  let codePeriod: FrequencyDisplay["codePeriod"];

  // A clinic may assign different clocks to a shorthand and a numeric
  // frequency. Keep that identity on an otherwise untimed weekday list.
  if (schedule?.dayOfWeek?.length && !schedule.timeOfDay?.length && !schedule.when?.length &&
      frequency === 1 && (frequencyMax ?? 1) === 1 && period === 1 && !rangedPeriod &&
      periodUnit === FhirPeriodUnit.Day && !schedule.frequencyWithinDay) {
    if (!timingCode || timingCode.toUpperCase() === "QD")
      return { mode: "calendar-daily", countPrefix: "none",
        timingCode: schedule.timingCodeTextOnly ? undefined : timingCode?.toUpperCase() };
  }
  // Treatment-day wording has the same exact civil-day scope as execution.
  // Other supplied bounds and units retain their ordinary display meaning.
  if (schedule?.frequencyWithinDay && isExactTreatmentDayCadence(schedule)) {
    mode = "treatment-day-count";
  } else if (period === undefined && periodMax !== undefined && periodUnit) {
    mode = "period-maximum";
  } else if (timingCode?.toUpperCase() === "QOD" && !rangedPeriod &&
      (frequencyMax === undefined || frequencyMax === frequency) && timingCodeMatchesRecurrence(schedule!)) {
    return { mode: "alternate-days", countPrefix: "none" };
  } else if (frequency !== undefined && frequencyMax !== undefined &&
      periodUnit === FhirPeriodUnit.Day && (period === undefined || period === 1) && !rangedPeriod) {
    mode = frequency === frequencyMax ? "daily-count" : "daily-range";
  } else if (frequency === undefined && frequencyMax !== undefined &&
      periodUnit === FhirPeriodUnit.Day && (period === undefined || period === 1) && !rangedPeriod) {
    mode = "daily-maximum";
  } else if (frequency && periodUnit === FhirPeriodUnit.Day && (period === undefined || period === 1) && !rangedPeriod) {
    mode = "daily-count";
  } else if (periodUnit === FhirPeriodUnit.Second && period !== undefined) {
    mode = "period";
    if (periodMax !== undefined && periodMax !== period) rangeEnd = periodMax;
  } else if ((periodUnit === FhirPeriodUnit.Minute || periodUnit === FhirPeriodUnit.Hour) && period !== undefined) {
    mode = "period";
    if (periodMax !== undefined && periodMax !== period) rangeEnd = periodMax;
  } else if (periodUnit === FhirPeriodUnit.Day && period !== undefined && (period !== 1 || rangedPeriod)) {
    mode = countPrefix === "none" && period === 2 && (!periodMax || periodMax === 2)
      ? "alternate-days" : "period";
    if (periodMax !== undefined && periodMax !== period) rangeEnd = periodMax;
  } else if ((periodUnit === FhirPeriodUnit.Week || periodUnit === FhirPeriodUnit.Month ||
      periodUnit === FhirPeriodUnit.Year) && period !== undefined) {
    if (period === 1 && (!periodMax || periodMax === 1)) {
      if (frequency === undefined && frequencyMax !== undefined) mode = "calendar-maximum";
      else if (frequency !== undefined && frequencyMax !== undefined && frequencyMax !== frequency)
        mode = "calendar-range";
      else if (frequency === undefined && ((schedule?.timeOfDay?.length ?? 0) + (schedule?.when?.length ?? 0) > 1 ||
          periodUnit === FhirPeriodUnit.Month && (schedule?.dayOfWeek?.length ?? 0) > 1)) mode = "period";
      else if (frequency === undefined && periodUnit === FhirPeriodUnit.Month &&
          (schedule?.dayOfMonth?.length ?? 0) > 1) return undefined;
      else mode = "calendar-count";
    } else {
      mode = "period";
      if (periodMax !== undefined && periodMax !== period) rangeEnd = periodMax;
    }
  } else if (timingCode && timingCodeMatchesRecurrence(schedule!)) {
    timingCode = timingPreviewCadenceCode(timingCode, schedule!);
    switch (timingCode?.toUpperCase()) {
      case "BID": case "TID": case "QID": case "QD": case "QOD": case "WK": case "MO":
        mode = "code";
        break;
      default:
        const interval = timingCode ? intervalTimingPreviewDescriptor(timingCode) : undefined;
        if (interval?.periodMax !== undefined)
          return { mode: "period", countPrefix, period: interval.period, periodMax: interval.periodMax,
            periodUnit: interval.periodUnit, rangeEnd: interval.periodMax !== interval.period ? interval.periodMax : undefined };
        codePeriod = interval;
        if (codePeriod) mode = "code-period";
    }
  }
  if (!mode) {
    if (frequency === undefined && frequencyMax === undefined && period === 1 &&
        periodUnit === FhirPeriodUnit.Day && !rangedPeriod) mode = "daily";
    else if (frequencyMax !== undefined && frequencyMax !== frequency &&
        periodUnit === undefined && period === undefined) mode = "count-bounds";
    else if (frequency && periodUnit === undefined && period === undefined) mode = "count";
    else return undefined;
  }
  return { mode, countPrefix, frequency, frequencyMax, period, periodMax, periodUnit, rangeEnd, timingCode, codePeriod };
}

export function standaloneOccurrenceCount(
  schedule: CanonicalScheduleExpr | undefined
): number | undefined {
  const count = schedule?.count;
  if (!count || count <= 0 || schedule?.countMax !== undefined) {
    return undefined;
  }
  if (
    schedule?.frequency !== undefined ||
    schedule?.frequencyMax !== undefined ||
    schedule?.period !== undefined ||
    schedule?.periodMax !== undefined ||
    schedule?.periodUnit !== undefined ||
    schedule?.dayOfWeek?.length ||
    schedule?.dayOfMonth?.length ||
    schedule?.when?.length ||
    schedule?.timeOfDay?.length ||
    schedule?.duration !== undefined ||
    schedule?.durationMax !== undefined ||
    schedule?.durationUnit !== undefined ||
    schedule?.offset !== undefined ||
    schedule?.offsetMin !== undefined ||
    schedule?.offsetMax !== undefined ||
    Boolean(schedule?.activityTiming?.length) ||
    schedule?.timingCode
  ) {
    return undefined;
  }
  return count;
}

export { doseUnitUsesTargetScope } from "./body-site-target";

/** Whether the recurrence supports describing selected days as occurring each month. */
export function dayOfMonthUsesSingleMonth(schedule: CanonicalScheduleExpr | undefined): boolean {
  if (!schedule || schedule.periodMax !== undefined && schedule.periodMax !== schedule.period ||
      schedule.frequency !== undefined && schedule.frequencyMax !== undefined &&
      schedule.frequencyMax !== schedule.frequency) return false;
  const period = schedule.period;
  // A bare calendar selection retains its monthly domain. An unresolved
  // cadence reference or code does not establish that same guarantee.
  if (period === undefined) return schedule.periodUnit === undefined &&
    schedule.timingCode === undefined && schedule.timingReference === undefined;
  if (period <= 0) return false;
  switch (schedule.periodUnit) {
    case FhirPeriodUnit.Second: return period <= 86400;
    case FhirPeriodUnit.Minute: return period <= 1440;
    case FhirPeriodUnit.Hour: return period <= 24;
    case FhirPeriodUnit.Day: return period <= 1;
    case FhirPeriodUnit.Month: return period === 1;
    default: return false;
  }
}

function durationEndpointPrefix(comparator: CanonicalScheduleExpr["durationComparator"], bound: string): string {
  return (!comparator || comparator === "~" ? bound : "") + (comparator ?? "");
}

export function formatDurationShort(schedule: CanonicalScheduleExpr): string | undefined {
  const durationUnit = schedule.durationUnit ??
    (schedule.durationUnitLabel ? " " + schedule.durationUnitLabel : undefined);
  const durationMaxUnit = schedule.durationMaxUnit ??
    (schedule.durationMaxUnitLabel ? " " + schedule.durationMaxUnitLabel : undefined);
  if (schedule.durationIsRange && schedule.duration !== undefined && schedule.durationMax !== undefined &&
      (!schedule.durationUnit || !schedule.durationMaxUnit)) {
    const low = (schedule.durationComparator ?? "") + stripTrailingZero(schedule.duration) + (durationUnit ?? "");
    const high = (schedule.durationMaxComparator ?? "") + stripTrailingZero(schedule.durationMax) + (durationMaxUnit ?? "");
    return `x${low} – ${high}`;
  }
  if ((schedule.duration === undefined && schedule.durationMax === undefined) || !durationUnit && !schedule.durationIsRange) {
    return undefined;
  }
  const upperUnit = durationMaxUnit ?? durationUnit ?? "";
  if (schedule.duration === undefined)
    return `x${durationEndpointPrefix(schedule.durationMaxComparator, "<=")}${stripTrailingZero(schedule.durationMax!)}${upperUnit}`;
  const base = (schedule.durationComparator ?? "") + stripTrailingZero(schedule.duration);
  if (schedule.durationMax !== undefined &&
      (schedule.durationMax !== schedule.duration || upperUnit !== durationUnit ||
        schedule.durationComparator !== undefined || schedule.durationMaxComparator !== undefined)) {
    const lowerUnit = upperUnit !== durationUnit ? durationUnit : "";
    return `x${base}${lowerUnit}-${schedule.durationMaxComparator ?? ""}${stripTrailingZero(schedule.durationMax)}${upperUnit}`;
  }
  const lowerBound = schedule.durationIsRange && schedule.durationMax === undefined &&
    (!schedule.durationComparator || schedule.durationComparator === "~") ? ">=" : "";
  return `x${lowerBound}${base}${durationUnit ?? ""}`;
}

export interface DurationWording {
  readonly locale: string;
  readonly coursePrefix: string;
  readonly administrationPrefix: string;
  readonly administrationShortPrefix: string;
  readonly range: string;
  readonly upper: string;
  readonly lower: string;
  administrationUnit(unit: FhirPeriodUnit, value: number | undefined, maximum: number | undefined,
    short: boolean, words: CourseLanguage): string;
}

export function describeDuration(
  schedule: CanonicalScheduleExpr | undefined, words: CourseLanguage,
  text: DurationWording
): string | undefined {
  if (schedule?.durationIsRange && schedule.duration !== undefined && schedule.durationMax !== undefined &&
      (!schedule.durationUnit || !schedule.durationMaxUnit)) {
    const endpoint = (value: number, unit: string | undefined, authoredUnit: string | undefined, comparator: string | undefined): string => {
      const label = unit ? words.timeUnit(unit, value) ?? authoredUnit ?? unit : authoredUnit;
      return (comparator ?? "") + stripTrailingZero(value) + (label ? " " + label : "");
    };
    return `${text.coursePrefix} ${endpoint(schedule.duration, schedule.durationUnit, schedule.durationUnitLabel, schedule.durationComparator)} – ${endpoint(schedule.durationMax, schedule.durationMaxUnit, schedule.durationMaxUnitLabel, schedule.durationMaxComparator)}`;
  }
  if (!schedule || (schedule.duration === undefined && schedule.durationMax === undefined) || !schedule.durationUnit && !schedule.durationUnitLabel && !schedule.durationIsRange) {
    return undefined;
  }
  const unit = schedule.durationUnit ?? schedule.durationUnitLabel ?? "";
  const upperUnit = schedule.durationMaxUnit ?? schedule.durationMaxUnitLabel ?? unit;
  const upperUnitCode = schedule.durationMaxUnit ?? schedule.durationUnit;
  const label = (value: number, endpointUnit = unit, unitCode = schedule.durationUnit): string =>
    unitCode ? words.timeUnit(unitCode, value) ?? endpointUnit : endpointUnit;
  if (schedule.duration === undefined)
    return `${text.coursePrefix} ${durationEndpointPrefix(schedule.durationMaxComparator, text.upper)}${stripTrailingZero(schedule.durationMax!)} ${label(schedule.durationMax!, upperUnit, upperUnitCode)}`.trim();
  const lower = (schedule.durationComparator ?? "") + stripTrailingZero(schedule.duration);
  if (schedule.durationMax !== undefined &&
      (schedule.durationMax !== schedule.duration || upperUnit !== unit ||
        schedule.durationComparator !== undefined || schedule.durationMaxComparator !== undefined)) {
    const lowerUnit = upperUnit !== unit ? " " + label(schedule.duration) : "";
    return `${text.coursePrefix} ${lower}${lowerUnit}${text.range}${schedule.durationMaxComparator ?? ""}${stripTrailingZero(schedule.durationMax)} ${label(schedule.durationMax, upperUnit, upperUnitCode)}`.trim();
  }
  const lowerBound = schedule.durationIsRange && schedule.durationMax === undefined &&
    (!schedule.durationComparator || schedule.durationComparator === "~") ? text.lower : "";
  return `${text.coursePrefix} ${lowerBound}${lower} ${label(schedule.duration)}`.trim();
}

export function measureUnitTranslation(measure: CanonicalMeasure | undefined, locale?: string): string | undefined {
  const element = (measure as (CanonicalMeasure & { _unit?: FhirR6PrimitiveElement }) | undefined)?._unit;
  if (!element?.extension?.length) return undefined;
  const wording = getPrimitiveTranslation(element, locale);
  return wording?.trim() ? wording : undefined;
}

export function describeAdministrationDuration(
  schedule: CanonicalScheduleExpr | undefined, short: boolean, words: CourseLanguage,
  text: DurationWording, prefix = text.administrationPrefix, locale = text.locale
): string | undefined {
  const range = schedule?.administrationDurationRange;
  if (range) {
    let expanded = false;
    const endpoint = (quantity: NonNullable<typeof range.low>): string => {
      const unit = quantity.code ?? quantity.unit ?? "";
      const recognizedUnit = short ? undefined : getQuantityDurationUnit(quantity);
      const translated = measureUnitTranslation(quantity, locale);
      // Expanding a compact unit into words requires a separator. Preserve
      // the existing compact layout of authored full-label ranges in every locale.
      const word = short && translated && translated !== unit && translated !== quantity.unit;
      if (word) expanded = true;
      const label = translated ?? (short ? quantity.unit ?? unit :
        (recognizedUnit && words.timeUnit(recognizedUnit, quantity.value)) || quantity.unit || unit);
      return (short ? quantity.comparator ?? "" : quantityComparatorText(quantity.comparator, text.locale)) +
        (quantity.value === undefined ? "" : stripTrailingZero(quantity.value)) + (short && !word ? "" : " ") + label;
    };
    const low = range.low?.value !== undefined ? endpoint(range.low) : undefined;
    const high = range.high?.value !== undefined ? endpoint(range.high) : undefined;
    const shortPrefix = expanded ? text.administrationShortPrefix.replace(/\s*$/u, " ") : text.administrationShortPrefix;
    if (low && high) return short ? shortPrefix + low + "-" + high : prefix + " " + low + text.range + high;
    if (high) return short ? shortPrefix + (range.high?.comparator && range.high.comparator !== "~" ? "" : "<=") + high : prefix + " " + (range.high?.comparator && range.high.comparator !== "~" ? "" : text.upper) + high;
    if (low) return short ? shortPrefix + (range.low?.comparator && range.low.comparator !== "~" ? "" : ">=") + low : prefix + " " + (range.low?.comparator && range.low.comparator !== "~" ? "" : text.lower) + low;
    return undefined;
  }
  const value = schedule?.administrationDuration;
  const unit = schedule?.administrationDurationUnit;
  const max = schedule?.administrationDurationMax;
  if ((value === undefined && max === undefined) || !unit) return undefined;
  const lower = value === undefined
    ? (short ? "<=" : text.upper) + stripTrailingZero(max!)
    : (short ? schedule?.administrationDurationComparator ?? ""
      : quantityComparatorText(schedule?.administrationDurationComparator, text.locale)) + stripTrailingZero(value);
  const duration = value !== undefined && max !== undefined && max !== value
    ? lower + (short ? "-" : text.range) + stripTrailingZero(max)
    : lower;
  if (short) return text.administrationShortPrefix + duration + text.administrationUnit(unit, value, max, true, words);
  const label = text.administrationUnit(unit, value, max, false, words);
  return `${prefix} ${duration} ${label}`;
}

/** A count bound cannot use an authored exact cadence as its active period. */
function authoredCountTimingText(
  code: string | undefined,
  recurrence: Pick<CanonicalScheduleExpr, "frequency" | "frequencyMax" | "periodUnit"> | undefined
): string | undefined {
  if (!code || recurrence?.frequencyMax === undefined ||
      recurrence.frequencyMax === recurrence.frequency || recurrence.periodUnit !== undefined) return undefined;
  return WORD_FREQUENCIES[code.toLowerCase()] === undefined ? undefined : code;
}

type TimingPreviewRecurrence = Pick<CanonicalScheduleExpr,
  "frequency" | "frequencyMax" | "period" | "periodMax" | "periodUnit"> & {
  when?: readonly (string | null)[];
  timeOfDay?: readonly (string | null)[];
};

/** Preserve free labels and independently selected cadence beside a range. */
export function frequencyBesideTimingLabel(
  schedule: CanonicalScheduleExpr, frequency: string | undefined, label: string | undefined, joinsWords = false
): string | undefined {
  if (!frequency || !label || !schedule.timingTextIsLiteral &&
      !(schedule.periodUnit === undefined && schedule.frequency !== undefined && schedule.frequencyMax === undefined))
    return frequency;
  // A qualified label can already start with the complete generated cadence.
  // Never elide a differing frequency, range or unrelated instruction.
  const prefix = label.slice(0, frequency.length);
  return prefix.toLowerCase() === frequency.toLowerCase() &&
    (label.length === frequency.length || /[\s,;(]/u.test(label[frequency.length]) ||
      joinsWords) ? undefined : frequency;
}

export function independentTimingText(
  code: string | undefined,
  recurrence?: TimingPreviewRecurrence
): string | undefined {
  if (code && recurrence && !recurrence.when?.length && !recurrence.timeOfDay?.length &&
      (recurrence.frequencyMax !== undefined && recurrence.frequencyMax !== recurrence.frequency ||
       recurrence.periodMax !== undefined && recurrence.periodMax !== recurrence.period)) {
    const hours = TIMING_CODE_HOURLY_PERIODS[code.toUpperCase()];
    const daily = TIMING_CODE_DAILY_FREQUENCIES[code.toUpperCase()] ?? (hours ? 24 / hours : undefined);
    if (daily !== undefined && dailyCodeFitsRecurrenceRange(daily, recurrence)) return code;
  }
  if (!code || TIMING_CODE_DAILY_FREQUENCIES[code] !== undefined ||
      authoredCountTimingText(code, recurrence)) return undefined;
  const lower = code.toLowerCase();
  if (timingPreviewDescriptor(code)) return undefined;
  if (WORD_FREQUENCIES[lower] && recurrence?.periodUnit !== undefined &&
      (recurrence.frequency !== undefined || recurrence.frequencyMax !== undefined ||
       recurrence.period !== undefined || recurrence.periodMax !== undefined)) return undefined;
  // Compact shorthand yields when a typed cadence replaces it.
  // Otherwise retain the source label.
  if (!isCompactIntervalTimingCode(code)) return code;
  if (recurrence?.periodUnit !== undefined &&
      (recurrence.period !== undefined || recurrence.periodMax !== undefined)) return undefined;
  return intervalTimingPreviewDescriptor(code) &&
    timingCodeMatchesRecurrence({ ...recurrence, timingCode: code }) ? undefined : code;
}

export function timingCodeMatchesRecurrence(
  schedule: TimingPreviewRecurrence & Pick<CanonicalScheduleExpr, "timingCode">,
  code = schedule.timingCode
): boolean {
  if (!code) return true;
  const daily = TIMING_CODE_DAILY_FREQUENCIES[code];
  const interval = daily === undefined || schedule.when?.length || schedule.timeOfDay?.length
    ? timingPreviewDescriptor(code) : undefined;
  if (interval?.when?.length && (schedule.when?.length
      ? interval.when.length !== schedule.when.length ||
        schedule.when.some((event, index) => event !== interval.when![index])
      : Boolean(schedule.timeOfDay?.length))) return false;
  if (daily === undefined && !interval) {
    // Free text is not a recurrence abbreviation. Typed cadence owns the
    // preview while the authored label stays on the source timing.
    return schedule.frequency === undefined &&
      schedule.frequencyMax === undefined && schedule.period === undefined &&
      schedule.periodMax === undefined && schedule.periodUnit === undefined;
  }
  const hours = TIMING_CODE_HOURLY_PERIODS[code.toUpperCase()];
  const rangeCadence = daily ?? (hours ? 24 / hours : undefined);
  if (rangeCadence !== undefined && !schedule.when?.length && !schedule.timeOfDay?.length &&
      dailyCodeFitsRecurrenceRange(rangeCadence, schedule)) return true;
  const codedCadence = hours ? 24 / hours
    : code === "QOD" && (schedule.periodUnit === FhirPeriodUnit.Day || schedule.periodUnit === FhirPeriodUnit.Week)
      ? daily : undefined;
  if (codedCadence !== undefined && !schedule.when?.length && !schedule.timeOfDay?.length &&
      schedule.frequencyMax === undefined && schedule.periodMax === undefined &&
      matchesDailyCodeCadence(codedCadence, schedule)) return true;
  const frequency = code === "QOD" ? 1 : daily ?? interval!.frequency ?? 1;
  const period = code === "QOD" ? 2 : interval?.period ?? 1;
  const unit = interval?.periodUnit ?? FhirPeriodUnit.Day;
  if ((schedule.frequency === undefined || schedule.frequency === frequency) &&
    (schedule.frequencyMax === undefined || schedule.frequency !== undefined && schedule.frequencyMax === frequency) &&
    (schedule.period === undefined || schedule.period === period) &&
    (schedule.periodMax === undefined || schedule.periodMax === period) &&
    (schedule.periodUnit === undefined || schedule.periodUnit === unit)) return true;
  // A coded anchor retains its meaning when an exact authored cadence uses
  // equivalent fixed units. Conflicting clocks/events were rejected above.
  const anchored = interval ?? timingPreviewDescriptor(code);
  const seconds = anchored?.periodUnit && FIXED_TIMING_PERIOD_SECONDS[anchored.periodUnit];
  return Boolean(anchored?.when?.length && anchored.frequency !== undefined &&
    anchored.period !== undefined && seconds &&
    (schedule.frequencyMax === undefined || schedule.frequencyMax === schedule.frequency) &&
    (schedule.periodMax === undefined || schedule.periodMax === schedule.period) &&
    matchesDailyCodeCadence(anchored.frequency * 86400 / (anchored.period * seconds), schedule));
}

/** A code-only event supplies display meaning without changing authored timing. */
export function timingEventPreviewSchedule(
  schedule: CanonicalScheduleExpr | undefined
): CanonicalScheduleExpr | undefined {
  if (!schedule?.timingCode || schedule.when?.length || schedule.timeOfDay?.length) return schedule;
  const descriptor = timingPreviewDescriptor(schedule.timingCode);
  const when = descriptor?.when;
  const anchorOnly = descriptor?.frequency === undefined && descriptor?.period === undefined &&
    descriptor?.periodUnit === undefined;
  return when?.length && (anchorOnly || timingCodeMatchesRecurrence(schedule)) ? { ...schedule, when } : schedule;
}

export interface LongAdministrationTimingParts {
  frequency?: string;
  event?: string;
  /** Liquid taken with the dose, also part of `event`, for an action that already names the event. */
  material?: string;
  eventWindow?: string;
  clockWindow?: string;
  activities: string[];
  calendarEvents?: string;
  dayOfWeek?: string;
  dayOfMonth?: string;
  calendarBounds?: string;
  count?: string;
  administrationDuration?: string;
  duration?: string;
  occurrenceCap?: string;
  administrationNote?: string;
}

interface RichAdministrationParts {
  route?: string;
  frequencyWithoutEvent?: string;
  independentTiming?: string;
  clock?: string;
  asNeeded?: string;
  site?: string;
  coversSingleEvent: boolean;
}

/** Locale realizers supply words; their clinical timing order is shared. */
export function describeClockWindow(
  schedule: CanonicalScheduleExpr | undefined, timing: ReturnType<typeof resolveNativeClauseRendering>["timing"]
): string | undefined {
  const window = schedule?.clockWindow;
  if (!window) return undefined;
  const clock = (value: string): string => value.length === 8 && value.slice(5) === ":00" ? value.slice(0, 5) : value;
  return timing.clockWindow(clock(window.start), clock(window.end), Boolean(window.endInclusive));
}

export function appendLongAdministrationTiming(
  parts: string[], timing: LongAdministrationTimingParts, richTiming?: RichAdministrationParts
): void {
  const frequency = richTiming?.coversSingleEvent ? richTiming.frequencyWithoutEvent : timing.frequency;
  if (frequency) parts.push(frequency);
  if (timing.event && !richTiming?.coversSingleEvent) parts.push(timing.event);
  // A joined frequency already includes the event, qualifier and clock.
  // Restore the latter two only when the action displaced that event.
  else if (richTiming?.coversSingleEvent) {
    if (timing.material) parts.push(timing.material);
    if (richTiming.independentTiming) parts.push(richTiming.independentTiming);
    if (richTiming.clock) parts.push(richTiming.clock);
  }
  if (timing.eventWindow) parts.push(timing.eventWindow);
  if (timing.clockWindow) parts.push(timing.clockWindow);
  if (!richTiming) for (const activity of timing.activities) parts.push(activity);
  if (timing.calendarEvents) parts.push(timing.calendarEvents);
  if (timing.dayOfWeek) parts.push(timing.dayOfWeek);
  if (timing.dayOfMonth) parts.push(timing.dayOfMonth);
  if (timing.calendarBounds) parts.push(timing.calendarBounds);
  if (timing.count) parts.push(timing.count);
  if (timing.administrationDuration) parts.push(timing.administrationDuration);
  if (timing.duration) parts.push(timing.duration);
  if (timing.occurrenceCap) parts.push(timing.occurrenceCap);
  if (timing.administrationNote) parts.push("(" + timing.administrationNote + ")");
}

export function richGraphAdministrationTail(
  clause: CanonicalSigClause,
  action: AdviceFrame,
  timing: LongAdministrationTimingParts,
  parts: RichAdministrationParts
): string[] {
  const result: string[] = [];
  if (parts.route) result.push(parts.route);
  appendLongAdministrationTiming(result, timing, parts);
  if (parts.asNeeded) result.push(parts.asNeeded);
  const actionHasSite = !canonicalSiteOwnsPrimaryPhrase(clause) &&
    action.args.some((arg) => arg.role === AdviceArgumentRole.Site);
  if (parts.site && !actionHasSite) result.push(parts.site);
  // Finish this administration's regimen/site before an event's own wording,
  // so the cadence cannot be read as modifying the preparatory activity.
  for (const activity of timing.activities) result.push(activity);
  return result;
}

export function instructionGraphMatchesDose(clause: CanonicalSigClause): boolean {
  if (!clause.dose) return true;
  const graph = clause.instructionGraph;
  const owner = graph && primaryDoseAmountOwner(graph, clause);
  return Boolean(owner && quantityCoveredByDose(owner.argument, clause.dose));
}

export function instructionGraphActionHasSequenceSuccessor(
  clause: CanonicalSigClause, action: AdviceFrame | undefined
): boolean {
  const actionIndex = action && clause.instructionGraph ? clause.instructionGraph.actions.indexOf(action) : -1;
  return actionIndex >= 0 && Boolean(clause.instructionGraph?.relations?.some((relation) =>
    relationHasSemanticClass(relation.kind, "sequence") && relation.fromActionIndex === actionIndex
  ));
}

export function hasExplicitAdministrationMethod(clause: CanonicalSigClause): boolean {
  return Boolean(clause.method?.text?.trim() || clause.method?.coding?.code);
}

export function instructionGraphCanStandAlone(
  clause: CanonicalSigClause,
  timingText: string | undefined,
  richPrimaryAction: AdviceFrame | undefined,
  graphText: string | undefined,
  primaryConditions: InstructionGraphPrimaryCondition[] | undefined,
  preparationSuppliesDose = false
): boolean {
  if (richPrimaryAction || !graphText || !clause.instructionGraph?.actions.length ||
      hasExplicitAdministrationMethod(clause) || clause.prn?.enabled || clause.route || clause.site ||
      clause.clinicalAdjuncts?.excludedDates?.length || clause.clinicalAdjuncts?.excludedWeekdays?.length ||
      primaryConditions?.length) return false;
  const schedule = scheduleOf(clause);
  // A standalone course instruction already words its own matching bound.
  const action = clause.instructionGraph.actions.length === 1 && clause.instructionGraph.actions[0];
  const bound = action && action.predicate.semanticClass === "course" && !action.modality &&
    action.polarity !== AdvicePolarity.Negate && !clause.instructionGraph.relations?.length
    ? action.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity : undefined;
  const stated = bound && bound.value !== undefined && bound.value === schedule.duration &&
    bound.unit === schedule.durationUnit && !schedule.durationComparator && !schedule.durationIsRange;
  const hasAdministrationTiming = Boolean(
    timingText || schedule.frequency !== undefined || schedule.frequencyMax !== undefined ||
    schedule.period !== undefined || schedule.periodMax !== undefined ||
    schedule.when?.length || schedule.eventWindow || schedule.clockWindow || schedule.dayOfWeek?.length || schedule.dayOfMonth?.length ||
    schedule.timeOfDay?.length || schedule.calendarEvents?.length ||
    schedule.boundsStart !== undefined || schedule.boundsEnd !== undefined ||
    schedule.count !== undefined || schedule.countMax !== undefined || schedule.timingCode ||
    !stated && (schedule.duration !== undefined || schedule.durationUnit !== undefined) ||
    schedule.durationMax !== undefined || schedule.administrationDuration !== undefined ||
    schedule.administrationDurationMax !== undefined || schedule.administrationDurationUnit !== undefined ||
    schedule.administrationDurationRange !== undefined || schedule.offset !== undefined ||
    schedule.offsetMin !== undefined || schedule.offsetMax !== undefined ||
    Boolean(schedule.activityTiming?.length) || schedule.occurrenceCap !== undefined
  );
  return !hasAdministrationTiming && (preparationSuppliesDose || instructionGraphMatchesDose(clause));
}

/** Calendar qualifiers use locale-owned labels and stay on their medication
 * primary before independent instructions are composed. */
export function appendClinicalCalendarText(
  text: string, dates: readonly string[] | undefined,
  weekdays: readonly FhirDayOfWeek[] | undefined, words: CourseLanguage
): string {
  // One "except" covers weekdays and dates together.
  if (dates?.length && !weekdays?.length) {
    const trimmed = text.trim().replace(/[.!?]+$/u, "");
    text = (trimmed ? trimmed + " " : "") + words.exceptDates + " " + dates.join(words.allSeparator) + ".";
  }
  if (weekdays?.length) {
    const seen = new Set<FhirDayOfWeek>(), labels: string[] = [];
    for (const day of weekdays) if (!seen.has(day)) {
      seen.add(day);
      labels.push(words.weekdayName(day));
    }
    const trimmed = text.trim().replace(/[.!?]+$/u, "");
    if (dates?.length) labels.push(...dates);
    text = (trimmed ? trimmed + " " : "") + words.exceptWeekdays + words.joinList(labels) + ".";
  }
  return text;
}

function qualifyNativePrimaryDirections(
  text: string, condition: MedicationCondition | undefined, words: CourseLanguage,
  calendar?: CanonicalSigClause["clinicalAdjuncts"], locale?: string
): string {
  if (condition) text = appendClinicalConditionText(text, condition, words, locale);
  return appendClinicalCalendarText(text, calendar?.excludedDates, calendar?.excludedWeekdays, words);
}

/** A source-only primary and its recognized cadence describe one medication.
 * Qualify that complete primary before independent advice is composed. */
export function composeNativePrimaryDirections(
  rendered: string, authored: string | undefined,
  condition: MedicationCondition | undefined, words: CourseLanguage,
  deferredDirections?: { text?: string; current?: string },
  clause?: CanonicalSigClause, locale?: string
): string {
  const calendar = clause?.clinicalAdjuncts;
  const qualified = condition || calendar?.excludedDates?.length || calendar?.excludedWeekdays?.length;
  if (deferredDirections?.current) {
    // Rich native amounts belong to the same primary administration. Compose
    // them before its qualifiers and before the locale adds independent advice.
    const primary = rendered.trim().replace(/[.!?]+$/u, "");
    const current = (primary ? primary + "; " : "") + deferredDirections.current;
    if (authored) deferredDirections.text = qualified
      ? qualifyNativePrimaryDirections(authored, condition, words, calendar, locale) : authored;
    return qualified ? qualifyNativePrimaryDirections(current, condition, words, calendar, locale) : current;
  }
  if (!authored) return qualified ? qualifyNativePrimaryDirections(rendered, condition, words, calendar, locale) : rendered;
  const current = rendered.trim().replace(/[.!?]+$/u, "");
  const source = authored.trim().replace(/[.!?]+$/u, "");
  if (!current) return qualified ? qualifyNativePrimaryDirections(authored, condition, words, calendar, locale)
    : /[.!?]$/u.test(authored.trim()) ? authored.trim() : authored.trim() + ".";
  if (qualified) {
    // The typed caller selected the authored primary. Qualify that dose
    // before suppressing duplicate wording or composing independent advice.
    const directions = qualifyNativePrimaryDirections(authored, condition, words, calendar, locale);
    const qualifiedCurrent = qualifyNativePrimaryDirections(rendered, condition, words, calendar, locale);
    if (qualifiedCurrent.trim().replace(/[.!?]+$/u, "") === directions.trim().replace(/[.!?]+$/u, ""))
      return directions;
    // A current administration carries the same live qualifier as its authored
    // dose. A standalone maximum remains a constraint, not a replacement dose.
    const currentDirections = clause && canonicalClauseHasAdministrationSemantics(clause, false)
      ? qualifiedCurrent : rendered;
    if (deferredDirections) {
      deferredDirections.text = directions;
      return currentDirections;
    }
    return words.withAuthoredDirections(currentDirections.trim().replace(/[.!?]+$/u, ""), directions);
  }
  if (current === source) return rendered;
  return words.withAuthoredDirections(current, source) + ".";
}

export function isEmptyStomachInstruction(instruction: CanonicalAdditionalInstructionExpr): boolean {
  const emptyStomach = instruction.coding?.code === EMPTY_STOMACH_QUALIFIER_CODE &&
    codingSystemWithSnomedDefault(instruction.coding) === SNOMED_SYSTEM || Boolean(instruction.frames?.some((frame) =>
    frame.polarity !== AdvicePolarity.Negate &&
    relationHasGrammarFeature(frame.relation, "mealStateComplement") && frame.args.some((arg) =>
      arg.role === AdviceArgumentRole.MealState && arg.conceptId === "empty_stomach"
    )
  ));
  if (!emptyStomach) return false;
  const definition = findAdditionalInstructionDefinitionByCoding("http://snomed.info/sct", EMPTY_STOMACH_QUALIFIER_CODE);
  return !!definition && isStockAdditionalInstructionWording(instruction.text, definition);
}

function firstCanonicalClause(internal: ParserState): CanonicalSigClause {
  const clauses = internal.clauses;
  if (clauses.length > 0) {
    return clauses[0];
  }
  return {
    kind: "administration",
    rawText: internal.input,
    raw: { start: 0, end: internal.input.length, text: internal.input },
    leftovers: [],
    evidence: [],
    confidence: 0
  };
}

function resolvedSitePlacement(options: TimingSummaryOptions | undefined): "natural" | "trailing" {
  return options?.sitePlacement ?? (options?.realizationMode === "roundtrip" ? "trailing" : "natural");
}

/** One locale-owned allowance label for a selected shared administration group. */
export function formatSharedAdministration(
  body: string,
  shared: Pick<NonNullable<CanonicalScheduleExpr["sharedCount"]>, "count" | "countMax">,
  localization?: SigLocalization
): string {
  const words = resolveCourseLanguage(localization?.locale, undefined, localization);
  const count = shared.count === undefined
    ? shared.countMax === undefined ? undefined : words.upTo(String(shared.countMax))
    : shared.countMax !== undefined && shared.countMax !== shared.count
      ? `${shared.count}-${shared.countMax}` : String(shared.count);
  return resolveNativeClauseRendering(localization).timing.sharedAdministration(
    body, count === undefined ? undefined : words.administrations(count));
}

/** The day-one definition and any source wording it retains have one owner. */
export function selectedCycleDayOneWording(
  cycle: NonNullable<CanonicalScheduleExpr["cycleDayConstraint"]>, locale: string, words: CourseLanguage
): { text?: string; sourceText?: string; retainedText?: string } {
  const event = cycle.dayOneEvent;
  const definition = event?.code && getMedicationInstructionConcept(event.code, event.system);
  // A stock onset display cannot discharge a more specific definition
  // retained on its primitive. A supplied complete local label still wins.
  const baseDisplay = event?.display?.trim();
  const display = baseDisplay && !instructionConceptDefinitionForWording(baseDisplay, event)
    ? baseDisplay : firstTranslationContent(event?._display,
      text => !instructionConceptDefinitionForWording(text, event)) ?? baseDisplay;
  const displayDefinition = instructionConceptDefinitionForWording(display, event);
  const complete = (label: string) => !display || !!displayDefinition || !instructionConceptDefinitionForWording(label, event);
  const local = localizedValue(event?.i18n, locale);
  const suppliedTranslation = local && complete(local) ? local : getPrimitiveTranslation(event?._display, locale, complete);
  const translated = suppliedTranslation ?? (displayDefinition ? localizedValue(displayDefinition.i18n, locale) : undefined);
  const label = translated ?? (displayDefinition ? displayDefinition.display : display);
  const sourceText = cycle.dayOneSourceText?.trim();
  const definitionText = label && words.cycleDayOneDefinition?.(label);
  if (sourceText && definitionText) {
    const completeSource = sourceText.replace(/[.。]$/u, "").trim();
    // Supplied Coding wording covers its own complete display; a stock label
    // covers only its whole registered nominal or day-one definition frame.
    const displayCovered = event?.display !== undefined &&
      normalizeConceptSurface(completeSource) === normalizeConceptSurface(event.display.replace(/[.。]$/u, "")) &&
      (suppliedTranslation !== undefined || !definition || !displayDefinition);
    const registeredCovered = definition && (
      instructionConceptDefinitionForWording(completeSource, event) === definition ||
      medicationConditionLexicalFeatures(locale).calendar.cycle.dayOneDefinitions?.some(frame =>
        resolveMedicationInstructionConcept(frame.eventConceptId) === definition &&
        new RegExp("^(?:" + frame.frame + ")$", "iu").test(completeSource))
    );
    if (!displayCovered && !registeredCovered)
      return { text: definitionText + "; " + sourceText, sourceText,
        retainedText: translated === undefined ? label + "; " + sourceText : sourceText };
  }
  return { text: definitionText || sourceText, sourceText,
    retainedText: definitionText ? translated === undefined ? label : undefined : sourceText };
}

/** Retain any source not covered by the typed ordinal, cap and separately
 * rendered day-one definition. A complete leading definition has already
 * been accounted for even when followed by an independent instruction. */
function uncoveredNamedCycleSource(
  cycle: NonNullable<CanonicalScheduleExpr["cycleDayConstraint"]>,
  locale: string, named: NonNullable<ReturnType<typeof getMedicationInstructionConcept>>,
  source: string, rendered: string
): string | undefined {
  let rest = source.replace(/[.。]$/u, "").trim();
  if (rest === rendered.replace(/[.。]$/u, "").trim()) return undefined;
  const lexicon = medicationConditionLexicalFeatures(locale).calendar.cycle;
  const definition = cycle.dayOneSourceText?.trim();
  let ordinal = false, cap = false, dayOne = false, repeated = false;
  while (rest) {
    let consumed = 0;
    if (!dayOne && definition) {
      // Consume one sentence terminator with the selected definition.
      // The boundary check below still rejects a partial word or decimal.
      const phrase = definition.replace(/[.。]$/u, "").trim();
      if (phrase && rest.startsWith(phrase)) {
        consumed = phrase.length;
        if (rest[consumed] === "." || rest[consumed] === "。") consumed++;
      }
      dayOne = consumed > 0;
    }
    if (!consumed && !cap && cycle.maxTreatmentDays !== undefined) {
      for (const maximum of namedCycleTreatmentMaxima(rest, lexicon)) {
        if (maximum.start === 0 && maximum.days === cycle.maxTreatmentDays &&
            resolveMedicationInstructionConcept(maximum.conceptId) === named) {
          consumed = maximum.end;
          cap = true;
        }
        break;
      }
    }
    if (!consumed && !ordinal && (cycle.days.length || cycle.startDay !== undefined)) {
      const match = new RegExp("^(?:" + lexicon.frame + ")", "iu").exec(rest);
      const selected = match && lexicon.identifyNamedCycle?.(match[0]);
      if (!match?.[2] || !selected || resolveMedicationInstructionConcept(selected.conceptId) !== named ||
          match[3] !== undefined && Number(match[3]) !== cycle.periodDays) return source;
      const days: number[] = [];
      if (appendCycleDays(days, match[2], lexicon.dayPart && new RegExp(lexicon.dayPart, "giu")) ||
          !days.length) return source;
      if (selected.startsOnDay && days.length === 1 ? days[0] !== cycle.startDay :
          days.length !== cycle.days.length || days.some((day, i) => day !== cycle.days[i])) return source;
      consumed = match[0].length;
      ordinal = true;
    }
    if (!consumed && ordinal && !repeated && cycle.cycles !== undefined) {
      // The parser's repeat recognizer starts at the space after the day frame.
      const repeat = lexicon.repeatCount.exec(" " + rest);
      if (repeat?.index === 0 && repeat[0].length > 1 && Number(repeat[1]) === cycle.cycles) {
        consumed = repeat[0].length - 1;
        repeated = true;
      }
    }
    if (consumed && ordinal && /^(?:[,;，。]|\.(?=\s|$))/u.test(rest.slice(consumed))) {
      const tail = rest.slice(consumed + 1).trim();
      if (tail && (!cap && cycle.maxTreatmentDays !== undefined || !repeated && cycle.cycles !== undefined ||
          !dayOne && definition)) {
        // A separated maximum, repeat or definition still has to agree with the typed cycle.
        rest = source = tail;
        continue;
      }
      return tail || undefined;
    }
    if (!consumed || consumed < rest.length && !/\s/u.test(rest[consumed])) return source;
    if (dayOne && !ordinal && !cap) source = source.slice(consumed).trim();
    rest = rest.slice(consumed).trim();
  }
  return undefined;
}

function simpleCycleOrdinal(cycle: NonNullable<CanonicalScheduleExpr["cycleDayConstraint"]>): boolean {
  if (cycle.cycleConcept || cycle.dayOneEvent || !cycle.days.length || cycle.anchor) return false;
  const lexicon = medicationConditionLexicalFeatures("en").calendar.cycle;
  const source = cycle.sourceText.trim();
  const match = new RegExp("^(?:" + lexicon.frame + ")", "iu").exec(source);
  if (!match || match[3] || cycle.periodDays) return false;
  const tail = source.slice(match[0].length), count = lexicon.repeatCount.exec(tail);
  const days: number[] = [];
  return (!tail || count?.[0] === tail && Number(count[1]) === cycle.cycles) &&
    !appendCycleDays(days, match[2], lexicon.dayPart && new RegExp(lexicon.dayPart, "giu")) &&
    days.length === cycle.days.length && days.every((day, i) => day === cycle.days[i]);
}

/** Keep the complete source qualifier separate from the translated day-one
 * definition; the audit uses precisely the qualifier selected for rendering. */
export function selectedCycleQualifierWording(
  cycle: NonNullable<CanonicalScheduleExpr["cycleDayConstraint"]>, locale: string, words: CourseLanguage,
  sourceProjectionVerified?: boolean,
  named?: ReturnType<typeof getMedicationInstructionConcept>
): { text: string; retainedText?: string } {
  const namedTiming = named && words.namedCycleTiming;
  const sourceQualifier = sourceProjectionVerified === false || locale.startsWith("th") && simpleCycleOrdinal(cycle)
    ? "" : cycle.sourceText.trim();
  let qualifier = "";
  if (namedTiming || !sourceQualifier) {
    let days = "";
    for (let index = 0; index < cycle.days.length;) {
      const first = cycle.days[index++];
      let last = first;
      while (index < cycle.days.length && cycle.days[index] === last + 1)
        last = cycle.days[index++];
      days += (days ? ", " : "") + first + (last === first ? "" : "-" + last);
    }
    if (namedTiming && named) {
      const label = localizedValue(named.i18n, locale) ?? named.display;
      qualifier = namedTiming(label, days, cycle.startDay, cycle.maxTreatmentDays);
      if (qualifier && (cycle.periodDays !== undefined || cycle.cycles !== undefined || cycle.anchor))
        qualifier += "; " + words.unresolvedCycleTiming("", cycle.periodDays, cycle.cycles, cycle.anchor);
      // This source is a field on the live cycle modifier, independent of
      // whether a retained instruction header is eligible for replay.
      const source = cycle.sourceText.trim();
      const retainedText = qualifier && source && uncoveredNamedCycleSource(cycle, locale, named, source, qualifier);
      if (retainedText) return { text: qualifier + "; " + retainedText, retainedText };
    }
    if (!qualifier && !sourceQualifier)
      qualifier = words.unresolvedCycleTiming(days, cycle.periodDays, cycle.cycles, cycle.anchor);
  }
  const retainedText = !qualifier && sourceQualifier || undefined;
  qualifier ||= sourceQualifier;
  return { text: qualifier, retainedText };
}

// Keep each recursive projection behind its own schedule guard. A cycle
// already stated by an instruction can still fall through to an offset.
function formatSharedCountClause(
  shared: NonNullable<CanonicalScheduleExpr["sharedCount"]>,
  clause: CanonicalSigClause,
  style: "short" | "long",
  localization: SigLocalization | undefined,
  options: TimingSummaryOptions | undefined,
  authoredPrimary: string | undefined,
  deferredDirections: { text?: string; current?: string } | undefined,
  sharedCountAlreadyDisplayed: boolean,
  administrationTimingNote: string | undefined
): string {
  const rendered = formatNativeCanonicalClause({ ...clause,
    [clause.schedule ? "schedule" : "provisionalSchedule"]: { ...scheduleOf(clause), sharedCount: undefined }
  }, style, localization, options, authoredPrimary, deferredDirections,
      sharedCountAlreadyDisplayed, administrationTimingNote);
  return sharedCountAlreadyDisplayed ? rendered : formatSharedAdministration(rendered, shared, localization);
}

function formatCycleMemberClause(
  dropCycle: string | false,
  dropDefinition: string | undefined,
  clause: CanonicalSigClause,
  style: "short" | "long",
  localization: SigLocalization | undefined,
  options: TimingSummaryOptions | undefined,
  authoredPrimary: string | undefined,
  deferredDirections: { text?: string; current?: string } | undefined,
  sharedCountAlreadyDisplayed: boolean,
  administrationTimingNote: string | undefined
): string {
  const instructions = dropCycle || dropDefinition ? clause.additionalInstructions?.filter(instruction => {
    const text = instruction.text?.trim();
    return !(dropCycle && text === dropCycle || dropDefinition && text === dropDefinition);
  }) : clause.additionalInstructions;
  return formatNativeCanonicalClause({ ...clause,
    additionalInstructions: instructions,
    [clause.schedule ? "schedule" : "provisionalSchedule"]: { ...scheduleOf(clause), cycleDayConstraint: undefined }
  }, style, localization, options, authoredPrimary, deferredDirections,
    sharedCountAlreadyDisplayed, administrationTimingNote);
}

function formatElapsedOffsetClause(
  offset: number,
  native: ReturnType<typeof resolveNativeClauseRendering>,
  clause: CanonicalSigClause,
  style: "short" | "long",
  localization: SigLocalization | undefined,
  options: TimingSummaryOptions | undefined,
  authoredPrimary: string | undefined,
  deferredDirections: { text?: string; current?: string } | undefined,
  sharedCountAlreadyDisplayed: boolean,
  administrationTimingNote: string | undefined
): string {
  const schedule = { ...scheduleOf(clause), administrationOffsetMinutes: undefined };
  // Elapsed displacement is relative to each resolved instant. A preview
  // has no execution date or zone with which to substitute a wall clock.
  const wording = offset > 0 && options?.delayAfterDose && native.timing.delayAfterDose
    ? native.timing.delayAfterDose(options.delayAfterDose) : native.timing.offset(offset);
  const baseNote = offset === 0 ? administrationTimingNote : administrationTimingNote
    ? administrationTimingNote + "; " + wording : wording;
  return formatNativeCanonicalClause({ ...clause,
    [clause.schedule ? "schedule" : "provisionalSchedule"]: schedule }, style, localization, options,
    authoredPrimary, deferredDirections, sharedCountAlreadyDisplayed, baseNote);
}

function formatCycleConstraint(
  cycle: NonNullable<NonNullable<CanonicalSigClause["schedule"]>["cycleDayConstraint"]>,
  clause: CanonicalSigClause,
  style: "short" | "long",
  localization?: SigLocalization,
  options?: TimingSummaryOptions,
  authoredPrimary?: string,
  deferredDirections?: { text?: string; current?: string },
  sharedCountAlreadyDisplayed = false,
  administrationTimingNote?: string
): string | undefined {
  const words = resolveCourseLanguage(localization?.locale, undefined, localization);
  const coding = cycle.cycleConcept;
  const named = coding?.code && getMedicationInstructionConcept(coding.code, coding.system);
  const namedTiming = named && words.namedCycleTiming;
  const wordingLocale = resolveSigWordingLocale(options?.locale, options?.i18n);
  const { text: dayOneText, sourceText: dayOneSource } =
    selectedCycleDayOneWording(cycle, wordingLocale, words);
  const retainedQualifier = cycle.sourceText.trim();
  const sourceQualifier = clause.sourceProjectionVerified === false ? "" : retainedQualifier;
  // Current typed cycle fields own display after a source disagreement.
  // An instruction removed below cannot already realize the retained qualifier.
  const dropCycle = (namedTiming || clause.sourceProjectionVerified === false || wordingLocale.startsWith("th") && simpleCycleOrdinal(cycle)) && retainedQualifier;
  const dropDefinition = dayOneText && dayOneSource;
  const alreadyRealized = style === "long" && sourceQualifier &&
    clause.additionalInstructions?.some(instruction => {
      const text = instruction.text?.trim();
      return text === sourceQualifier &&
        !(dropCycle && text === dropCycle || dropDefinition && text === dropDefinition);
    });
  if (namedTiming || dayOneText || !alreadyRealized) {
    const rendered = formatCycleMemberClause(dropCycle, dropDefinition,
      clause, style, localization, options, authoredPrimary,
      deferredDirections, sharedCountAlreadyDisplayed, administrationTimingNote);
    const qualifier = selectedCycleQualifierWording(cycle, wordingLocale, words,
      clause.sourceProjectionVerified, named || undefined).text;
    // A live day-one definition already owns this exact complete qualifier.
    const definitionOwnsQualifier = dayOneText && dayOneSource && qualifier === dayOneSource;
    const withCycle = definitionOwnsQualifier || !namedTiming && alreadyRealized ? rendered
      : `${rendered.replace(/[.。]$/u, "")}; ${qualifier.replace(/[.。]$/u, "")}.`;
    return dayOneText ? withCycle + " " + dayOneText.replace(/[.。]$/u, "") + "." : withCycle;
  }
}


/** "While awake" names the whole daily window. Say it there, once, instead of
 * printing the window's two events and then the phrase again. */
function authoredEventWindow(
  clause: CanonicalSigClause, window: NonNullable<CanonicalScheduleExpr["eventWindow"]>, locale: string | undefined
): { label: string; instructions: CanonicalSigClause["additionalInstructions"] } | undefined {
  const rows = clause.additionalInstructions;
  if (!rows?.length) return undefined;
  for (let index = 0; index < rows.length; index++) {
    const text = rows[index].text?.trim().toLowerCase();
    const definition = text && ADMINISTRATION_WINDOW_INSTRUCTIONS.find(item => item.text === text &&
      item.eventWindow?.start === window.start && item.eventWindow.end === window.end);
    if (!definition) continue;
    const label = localizedValue(rows[index].i18n ?? definition.i18n, locale) ??
      localizedValue(definition.i18n, locale) ?? definition.text;
    const rest = rows.filter((_, other) => other !== index);
    return { label, instructions: rest.length ? rest : undefined };
  }
  return undefined;
}

/** "Take 2 tablets, then 1 tablet a week later": a compact label names the
 * first dose only, so a later administration with its own amount follows it. */
function laterStatedDoses(
  clause: CanonicalSigClause, locale: string, options?: Parameters<typeof primaryDoseAmountOwner>[2]
): string | undefined {
  const graph = clause.instructionGraph, primary = graph?.primaryAdministrationSpan;
  if (!graph || !primary || !clause.dose ||
      graph.relations?.some(relation => relation.fromActionIndex === undefined)) return undefined;
  const owner = primaryDoseAmountOwner(graph, clause, options)?.action;
  const later = graph.actions.filter(action => action !== owner && action.span.start >= primary.end &&
    action.predicate.semanticClass === "administration" && action.polarity !== AdvicePolarity.Negate && !action.modality &&
    action.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity) &&
    // "Swish after taking 1 tablet": the tablet dates the swish and does not follow it.
    !graph.relations?.some(relation => relation.kind === AdviceRelation.After && graph.actions[relation.toActionIndex] === action));
  return later.length ? later.map(action => {
    const text = realizeInstructionAction(action, locale, graph);
    return text.charAt(0).toLowerCase() + text.slice(1);
  }).join("; ") : undefined;
}

export function formatNativeCanonicalClause(
  clause: CanonicalSigClause,
  style: "short" | "long",
  localization?: SigLocalization,
  options?: TimingSummaryOptions,
  authoredPrimary?: string,
  deferredDirections?: { text?: string; current?: string },
  sharedCountAlreadyDisplayed = false,
  administrationTimingNote?: string
): string {
  // Per-call vocabulary can declare method identities beyond the built-in
  // compiler dictionary. Resolve that head for every locale's display view
  // without replacing source method text or adding work to ordinary clauses.
  let resolvedMethod: SigLongContext["resolvedMethod"];
  if (options?.instructionActionMap && clause.method) {
    resolvedMethod = resolveMedicationInstructionActionForMethod(clause.method, options);
    if (resolvedMethod && resolvedMethod.display !== clause.method.text)
      clause = { ...clause, method: { ...clause.method, text: resolvedMethod.display } };
  }
  const schedule = scheduleOf(clause);
  const shared = schedule.sharedCount;
  if (shared) {
    return formatSharedCountClause(shared, clause, style, localization, options, authoredPrimary,
      deferredDirections, sharedCountAlreadyDisplayed, administrationTimingNote);
  }
  const native = resolveNativeClauseRendering(localization);
  const cycle = schedule.cycleDayConstraint;
  if (cycle) {
    const rendered = formatCycleConstraint(cycle, clause, style, localization, options, authoredPrimary,
      deferredDirections, sharedCountAlreadyDisplayed, administrationTimingNote);
    if (rendered !== undefined) return rendered;
  }
  const offset = schedule.administrationOffsetMinutes;
  if (offset !== undefined && Number.isFinite(offset)) {
    return formatElapsedOffsetClause(offset, native, clause, style, localization, options, authoredPrimary,
      deferredDirections, sharedCountAlreadyDisplayed, administrationTimingNote);
  }
  let words = resolveCourseLanguage(localization?.locale, undefined, localization);
  const window = schedule.eventWindow && authoredEventWindow(clause, schedule.eventWindow, localization?.locale ?? options?.locale);
  if (window) {
    clause = { ...clause, additionalInstructions: window.instructions };
    words = { ...words, eventWindow: () => window.label };
  }
  const longOptions = options?.realizationMode === "roundtrip" && options.sitePlacement === undefined
    ? { ...options, sitePlacement: resolvedSitePlacement(options) } : options;
  const provisionalCue = !clause.schedule && clause.provisionalSchedule ? native.timing.provisional : undefined;
  const timingNote = provisionalCue && !(administrationTimingNote?.includes(provisionalCue))
    ? (administrationTimingNote ? administrationTimingNote + "; " + provisionalCue : provisionalCue)
    : administrationTimingNote;
  const rendered = style === "short"
    ? native.short(clause, words, resolvedMethod,
      options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? localization?.locale, timingNote)
    : native.long(clause, longOptions, words, resolvedMethod, authoredPrimary, deferredDirections,
      // An action adapter can be registered without a matching clause pack.
      localization?.locale ?? options?.locale, timingNote);
  const laterDoses = style === "short" ? laterStatedDoses(clause, localization?.locale ?? options?.locale ?? "en",
    options?.instructionActionMap ? { instructionActionMap: options.instructionActionMap } : undefined) : undefined;
  if (laterDoses) return rendered.replace(/\.\s*$/u, "") + "; " + laterDoses;
  const authoredTiming = !schedule?.timingTextIsLiteral &&
    authoredCountTimingText(schedule?.timingText ?? schedule?.timingCode, schedule);
  return authoredTiming
    ? words.withAuthoredDirections(rendered.replace(/\.\s*$/u, ""), authoredTiming) + "." : rendered;
}

export function formatCanonicalClause(
  clause: CanonicalSigClause,
  style: "short" | "long",
  localization?: SigLocalization,
  options?: TimingSummaryOptions,
  nativeDefault?: (target: "short" | "long") => string
): string {
  const resolvedMethod = options?.instructionActionMap && clause.method
    ? resolveMedicationInstructionActionForMethod(clause.method, options) : undefined;
  if (!localization || !hasClauseFormatOverride(localization, style)) {
    return nativeDefault ? nativeDefault(style) : formatNativeCanonicalClause(clause, style, localization, options);
  }
  let shortDefault: string | undefined;
  let longDefault: string | undefined;

  const formatDefault = (target: "short" | "long") => {
    switch (target) {
      case "short":
        if (shortDefault === undefined) {
          shortDefault = nativeDefault ? nativeDefault("short") : formatNativeCanonicalClause(clause, "short", localization, options);
        }
        return shortDefault;
      case "long":
        if (longDefault === undefined) {
          longDefault = nativeDefault ? nativeDefault("long") : formatNativeCanonicalClause(clause, "long", localization, options);
        }
        return longDefault;
    }
  };

  if (style === "short" && localization.formatShort) {
    const context: SigShortContext = {
      style: "short",
      clause,
      defaultText: formatDefault("short"),
      course: localization.course,
      groupMealTimingsByRelation: Boolean(options?.groupMealTimingsByRelation),
      includeTimesPerDaySummary: Boolean(options?.includeTimesPerDaySummary),
      realizationMode: options?.realizationMode ?? "normalized",
      sitePlacement: resolvedSitePlacement(options),
      pairedSiteWording: usesExplicitPairedSiteWording(options) ? "both" : "each",
      formatDefault,
      instructionActionMap: options?.instructionActionMap,
      resolvedMethod
    };
    return localization.formatShort(context);
  }

  if (style === "long" && localization.formatLong) {
    const context: SigLongContext = {
      style: "long",
      clause,
      defaultText: formatDefault("long"),
      course: localization.course,
      groupMealTimingsByRelation: Boolean(options?.groupMealTimingsByRelation),
      includeTimesPerDaySummary: Boolean(options?.includeTimesPerDaySummary),
      realizationMode: options?.realizationMode ?? "normalized",
      sitePlacement: resolvedSitePlacement(options),
      pairedSiteWording: usesExplicitPairedSiteWording(options) ? "both" : "each",
      formatDefault,
      instructionActionMap: options?.instructionActionMap,
      resolvedMethod
    };
    return localization.formatLong(context);
  }

  return formatDefault(style);
}

export function formatInternal(
  internal: ParserState,
  style: "short" | "long",
  localization?: SigLocalization,
  options?: TimingSummaryOptions
): string {
  return formatCanonicalClause(firstCanonicalClause(internal), style, localization, options);
}

export function stripTrailingZero(value: number): string {
  let text = value.toString();
  // A label never prints a binary fraction: 10 mg/kg/day in 3 doses reads 3.3333.
  // Only a floating-point artifact has this many decimals; authored precision stays.
  if (/\.\d{12,}/u.test(text))
    text = Number(Math.abs(value) >= 1 ? value.toFixed(3) : value.toPrecision(4)).toString();
  if (text.includes(".")) {
    return text.replace(/\.0+$/, "").replace(/0+$/, "");
  }
  return text;
}

export { DAY_NAMES, formatDoseEnglish, joinWithAnd } from "./locales/clause/en";
