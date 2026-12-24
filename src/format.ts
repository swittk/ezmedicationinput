import {isStandardTimingCoding,SIG_TIMING_SHORTHAND_SYSTEM} from "./timing-coding";
import {cycleSourceAgreement} from "./canonical/modifier-source";
import { registeredCadenceArgument } from "./locale-realization";
import { timingCodeForDailyFrequency, fixedIntervalMinutes, FIXED_TIMING_PERIOD_SECONDS } from "./timing-period";
export { doseUnitUsesTargetScope } from "./body-site-selection";
import { productMethodRealizations, productStrength } from "./hpsg/lexical-classes.json";
import { firstTranslationContent, getPrimitiveTranslation } from "./fhir-translations";
import { medicationConditionLexicalFeatures } from "./medication-condition";
import { timedRepeatFollowUp, type CanonicalMeasure } from "./canonical/course";
import type { FhirR6PrimitiveElement } from "./types";
import { WORD_FREQUENCIES } from "./maps";
import {getUnitCategory} from "./utils/units";
import {getDoseUnitKind} from "./unit-lexicon";
import { getQuantityDurationUnit } from "./unit-lexicon";

import type { CourseLanguage } from "./localization";
import { ENGLISH_COURSE } from "./locales/course/en";
import { THAI_COURSE } from "./locales/course/th";
import { canonicalClauseHasAdministrationSemantics } from "./ir";

import { appendClinicalConditionText, hasClauseFormatOverride, resolveNativeClauseRendering, resolveCourseLanguage, type SigLocalization, type SigLongContext, type SigShortContext } from "./i18n";

import { hasAdviceArgumentFacts, findAdditionalInstructionDefinitionByCoding, isStockAdditionalInstructionWording } from "./advice";

import { shouldJoinAdjacentSourceTokens } from "./locale-detection";
import { getMedicationInstructionAction, resolveMedicationInstructionAction, normalizeActionSurface, resolveMedicationInstructionActionByMethod, resolveMedicationInstructionActionForMethod } from "./instruction-action-terminology";
import { flattenLocaleAliases, localizedValue, quantityComparatorText } from "./localization";
import { getMedicationInstructionConcept, instructionConceptDefinitionForWording, isMeasuredFollowUpAdministration, isElapsedRepeatReference, isFirstAdministrationReference } from "./instruction-concept-terminology";
import { canonicalSiteOwnsPrimaryPhrase, realizeClauseInstructions, realizeCompleteTemporalAdministration, type InstructionGraphPrimaryCondition } from "./instruction-graph";
import { instructionGraphPreparationOwnsDose, primaryDoseAmountOwner, quantityCoveredByDose, siteArgumentCoveredByClause } from "./instruction-graph-ownership";

import { relationHasGrammarFeature, relationHasSemanticClass } from "./relation-terminology";
import { AdviceArgumentRole, type AdviceFrame, type CanonicalAdditionalInstructionExpr, AdvicePolarity, CanonicalScheduleExpr, CanonicalSigClause, EventTiming, FhirPeriodUnit, type MedicationCondition, type MedicationInstructionActionDefinition, type FhirDayOfWeek } from "./types";
import { agreedCadencePairText,dailyClockCountConflict, dailyEventCountConflict, namedDailyEventCount, singleDailyEventClock, intervalTimingPreviewDescriptor, isCompactIntervalTimingCode, TIMING_CODE_DAILY_FREQUENCIES, TIMING_CODE_HOURLY_PERIODS, matchesDailyCodeCadence, dailyCodeFitsRecurrenceRange, isExactTreatmentDayCadence, timingPreviewDescriptor, type TimingSummaryOptions } from "./timing-summary";

import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "./snomed";
import { usesExplicitPairedSiteWording } from "./body-site-target";

const EMPTY_STOMACH_QUALIFIER_CODE = "717154004";

export function scheduleOf(clause: CanonicalSigClause): CanonicalScheduleExpr {
  return clause.schedule ?? clause.provisionalSchedule ?? {};
}

/** A daily cadence and its explicit exclusion own the weekday complement.
 * Other recurrence periods still need their scheduled weekday positions. */
export function calendarExclusionOwnsWeekdayDisplay(clause: CanonicalSigClause): boolean {
  const schedule = clause.schedule, days = schedule?.dayOfWeek;
  const excluded = clause.clinicalAdjuncts?.excludedWeekdays;
  if (!schedule || !days?.length || !excluded?.length || schedule.weekdayOrdinal !== undefined) return false;
  // An actual daily event (including a displaced meal) has the same
  // civil-day domain as an unqualified clock. A different period, or a
  // named activity without daily positions, still needs the positive days.
  const dailyPosition = schedule.when?.length ? namedDailyEventCount(schedule.when) :
    schedule.timeOfDay?.length;
  const implicitDaily = !!dailyPosition && schedule.frequency === undefined &&
    schedule.frequencyMax === undefined && (schedule.period === undefined || schedule.period === 1) &&
    schedule.periodMax === undefined && (schedule.periodUnit === undefined || schedule.periodUnit === FhirPeriodUnit.Day) &&
    schedule.timingCode === undefined && schedule.timingText === undefined && !schedule.eventAlternatives?.length;
  if (!implicitDaily && (schedule.periodUnit !== FhirPeriodUnit.Day || (schedule.period ?? 1) !== 1 ||
      (schedule.periodMax ?? 1) !== 1 || !(schedule.frequency && schedule.frequency > 0))) return false;
  const allowedSet = new Set(days), excludedSet = new Set(excluded);
  return allowedSet.size + excludedSet.size === 7 &&
    days.every(day => !excludedSet.has(day));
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

/** A registered product may have a one-word translation that is also a
 * verb. Match the entire registered pair, including the product. */
function completeProductMethod(source: string, label: string, locale: string): boolean {
  const methods: Record<string, Record<string, Record<string, string>>> = productMethodRealizations;
  for (const head in methods) for (const product in methods[head]) {
    const words = methods[head][product];
    if (words.en === source && localizedValue(words, locale) === label) return true;
  }
  return false;
}

function includesMethodHead(
  label: string, verb: string, action: NonNullable<ReturnType<typeof resolveMedicationInstructionAction>>
): boolean {
  const lower = label.toLowerCase();
  const head = (verb: string) => {
    if (!verb) return false;
    const key = verb.toLowerCase();
    for (let i = lower.indexOf(key); i >= 0; i = lower.indexOf(key, i + 1)) {
      if (i && !/[\s,;:()]/u.test(label[i - 1])) continue;
      const end = i + key.length;
      if (end === label.length || /[\s,;:()]/u.test(label[end]) ||
          shouldJoinAdjacentSourceTokens(verb, label.slice(end))) return true;
    }
    return false;
  };
  if (head(verb.trim()) || head(action.display) || action.aliases?.some(head)) return true;
  if (flattenLocaleAliases(action.localeAliases).some(head)) return true;
  for (const key in action.i18n) if (head(action.i18n[key])) return true;
  return false;
}

/** A complete verb sharing a method code with a different live verb
 * cannot qualify that verb. Product and placement labels remain whole. */
function competingMethodVerb(
  current: ReturnType<typeof resolveMedicationInstructionAction>,
  translated: ReturnType<typeof resolveMedicationInstructionAction>
): boolean {
  const method = translated?.administrationMethod;
  return !!current && !!translated && translated.code !== current.code && !!method?.code &&
    method.code === current.administrationMethod?.code && method.system === current.administrationMethod.system;
}

export function currentMethodTranslation(method: CanonicalSigClause["method"], locale: string): string | undefined {
  if (!method?._text?.extension?.length) return;
  const head = resolveMedicationInstructionActionForMethod(method, undefined, true);
  return getPrimitiveTranslation(method._text, locale,
    label => !competingMethodVerb(head, resolveMedicationInstructionAction(label)));
}

/** A placement can precede or follow the method. An unrelated translation
 * of an earlier method must not overwrite a newly selected verb. */
export function qualifiedMethodWording(method: { text?: string; _text?: FhirR6PrimitiveElement } | undefined, locale: string) {
  if (!method?._text?.extension?.length || !method.text) return;
  const action = resolveMedicationInstructionAction(method.text);
  if (!action) {
    const scalar = method.text.trim();
    const selected = getPrimitiveTranslation(method._text, locale);
    if (!scalar || !selected) return;
    const complete = (label: string) => {
      const verb = resolveMedicationInstructionAction(label);
      return !verb || !includesMethodHead(scalar, label, verb) ||
        completeProductMethod(scalar, label, locale);
    };
    if (complete(selected)) return { text: selected, retained: false };
    const alternative = getPrimitiveTranslation(method._text, locale, complete);
    return alternative ? { text: alternative, retained: false } : { text: scalar, retained: true };
  }
  const qualified = (label: string) => {
    const verb = resolveMedicationInstructionAction(label);
    if (verb?.code === action.code || competingMethodVerb(action, verb)) return false;
    return !Object.keys(action.i18n ?? {}).some(key => action.i18n![key] === label);
  };
  const translated = getPrimitiveTranslation(method._text, locale, qualified);
  if (translated) return { text: translated, retained: false };
  const source = firstTranslationContent(method._text, label => {
    if (!qualified(label)) return false;
    return includesMethodHead(label, method.text!, action);
  });
  return source ? { text: source, retained: true } : undefined;
}

/** The selected local method may have only a translated Coding.display.
 * Keep its label in the presentation slot, separate from the verb used
 * for action identity, route agreement and argument realization. */
export function companionMethodWording(
  method: CanonicalSigClause["method"], requestedLocale: string,
  resolvedMethod?: SigLongContext["resolvedMethod"], options?: TimingSummaryOptions
): string | undefined {
  const locale = options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? requestedLocale;
  if (method?._text && (!resolvedMethod || resolvedMethod === getMedicationInstructionAction(resolvedMethod.code))) {
    const wording = qualifiedMethodWording(method, locale);
    if (wording && (wording.retained || !competingMethodVerb(
        resolveMedicationInstructionActionForMethod(method, undefined, true),
        resolveMedicationInstructionAction(wording.text)))) return wording.text;
  }
  const coding = method?.coding;
  if (!coding?._display?.extension?.length || !coding.code || method?.text?.trim() || coding.display?.trim() ||
      resolvedMethod || resolveMedicationInstructionActionByMethod(coding) || registeredMethodManner(method)) return undefined;
  return getPrimitiveTranslation(method?._text, locale) ?? localizedValue(coding.i18n, locale) ??
    getPrimitiveTranslation(coding._display, locale) ?? firstTranslationContent(coding._display);
}

export function alternateDayEvent(
  schedule: CanonicalScheduleExpr | undefined,mode?:TimingSummaryOptions["realizationMode"]
): EventTiming | undefined {
  if (
    mode==="normalized"&&authoredAlternateDayCode(schedule) ||
    schedule?.period !== 2 || schedule.periodUnit !== FhirPeriodUnit.Day ||
    (schedule.periodMax !== undefined && schedule.periodMax !== 2) ||
    schedule.when?.length !== 1 || schedule.frequency !== undefined || schedule.frequencyMax !== undefined ||
    schedule.timeOfDay?.length ||
    schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined
  ) return undefined;
  const event = schedule.when[0];
  return event === EventTiming.Night || event === EventTiming.Morning ? event : undefined;
}

/** The amount-bearing Action can already have rendered every daily
 * clock. Its exact count belongs to those positions. A distinct event
 * retains the daily period without inheriting that count. */
export function remainingEventCadence(
  schedule: CanonicalScheduleExpr, renderedDoseClocks?: readonly string[]
): CanonicalScheduleExpr {
  const clocks = schedule.timeOfDay;
  if (!renderedDoseClocks || !clocks?.length || !schedule.when?.length ||
      schedule.frequency !== clocks.length || renderedDoseClocks.length !== clocks.length ||
      schedule.frequencyMax !== undefined || schedule.period !== 1 || schedule.periodMax !== undefined ||
      schedule.periodUnit !== FhirPeriodUnit.Day || schedule.frequencyWithinDay ||
      schedule.timingCode || schedule.timingText) return schedule;
  const pending = new Set(clocks);
  for (const time of renderedDoseClocks) if (!pending.delete(time)) return schedule;
  // Only the remaining Event is being described. A single daily clock
  // already spoken on the dose is no longer a second position here.
  if (clocks.length === 1) return { ...schedule, timeOfDay: undefined };
  return { ...schedule, frequency: undefined };
}

/** Daily recurrence applies to every explicit clock, not one occurrence in total.
 * Presentation may say "daily at ..." without rewriting the stored frequency.
 * Explicit ranges and counts other than one retain their authored summary.
 * @param schedule Typed timing to realize; source text is never inspected.
 */
export function hasDailyRecurrenceAcrossClocks(schedule: CanonicalScheduleExpr | undefined): boolean {
  if (!schedule || schedule.frequencyMax !== undefined || schedule.periodMax !== undefined ||
      (schedule.period !== undefined && schedule.period !== 1)) return false;
  const daily = schedule.frequency === 1 && schedule.periodUnit === FhirPeriodUnit.Day ||
    schedule.timingCode === "QD" &&
    (schedule.frequency === undefined || schedule.frequency === 1) &&
    (schedule.periodUnit === undefined || schedule.periodUnit === FhirPeriodUnit.Day);
  const clocks = schedule.timeOfDay;
  if (!daily) return false;
  // A bare daily period also distributes over independent named events.
  // The same qualification as in clock realization keeps a single meal
  // or bedtime with its own clock. A coded count remains explicit.
  if (!schedule.timingCode && !schedule.frequencyWithinDay && !schedule.clockQualifier &&
      !schedule.calendarEvents?.length && !schedule.eventAlternatives?.length && schedule.when?.length) {
    const positions = namedDailyEventCount(schedule.when);
    if (positions && (positions > 1 || clocks?.length &&
        !singleDailyEventClock(schedule, schedule.when[0], clocks))) return true;
  }
  if (!clocks || clocks.length < 2) return false;
  // A separately stated once-daily count must remain visible alongside
  // conflicting positions. A generic daily period still distributes normally.
  if (!schedule.calendarEvents?.length && !schedule.eventAlternatives?.length &&
      dailyClockCountConflict(schedule, schedule.timingCode, clocks, schedule.when, schedule.dayOfMonth)) return false;
  const first = clocks[0].length === 5 ? clocks[0] + ":00" : clocks[0];
  return clocks.some(clock => (clock.length === 5 ? clock + ":00" : clock) !== first);
}

type FrequencyDisplayMode =
  | "daily" | "daily-count" | "daily-range" | "daily-maximum"
  | "period" | "period-maximum" | "alternate-days" | "treatment-day-count"
  | "calendar-count" | "calendar-range" | "calendar-maximum"
  | "code" | "code-period" | "count" | "count-bounds";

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

/** A whole-week allowance covers all permitted positions. Execution
 * defaults the allowance to one, while an omitted count stays implicit. */
export function singleWeeklyAllowance(schedule: CanonicalScheduleExpr): boolean {
  const period = schedule.period;
  return period !== undefined && Number.isInteger(period) && period > 0 && schedule.periodUnit === FhirPeriodUnit.Week &&
    (schedule.frequency ?? 1) === 1 && (schedule.frequencyMax ?? 1) === 1 &&
    (schedule.periodMax === undefined || schedule.periodMax === period);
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

export function singleWeeklyDayChoice(schedule: CanonicalScheduleExpr): boolean {
  return (schedule.dayOfWeek?.length ?? 0) > 1 && singleWeeklyAllowance(schedule);
}

/** An independently supplied literal timing note is not a gloss of the
 * structured count. Keep it visible rather than assigning it to that code. */
function reviewedCadenceGloss(s:CanonicalScheduleExpr|undefined,mode:TimingSummaryOptions["realizationMode"],locale:string|undefined){
 return mode==="normalized" && s?.timingCode && s.timingText===s.timingCode && s.when?.length &&
   !s.calendarEvents?.length&&!s.eventAlternatives?.length&&dailyEventCountConflict(s,s.timingCode,s.when,s.timeOfDay)
   ?registeredCadenceArgument(s.timingCode,locale):undefined;
}

/** A standard code and a numeric frequency can select *different* clinic
 * clock configurations. In a generated label keep both readable wording
 * and an actual standard code, but do not add one to numeric instructions.
 * Once a clock or clinical event explicitly owns the visits the abbreviation
 * supplies no missing schedule position. QD need not be printed: an ordinary
 * daily period already denotes its single standard opportunity. */
export function normalizedDailyFrequency(s:CanonicalScheduleExpr|undefined,wording:string,mode:TimingSummaryOptions["realizationMode"],locale:string,codedDaily:string,numericOnce:string){
 const reviewed=reviewedCadenceGloss(s,mode,locale);
 if(reviewed && reviewed===wording)return wording+" ("+resolveCourseLanguage(locale).reviewTiming(s!.timingCode)+")";
 if(mode!=="normalized"||!s||s.frequencyWithinDay||s.frequency===undefined||s.frequencyMax!==undefined||s.period!==1||s.periodMax!==undefined||
    s.periodUnit!==FhirPeriodUnit.Day||s.when?.length||s.timeOfDay?.length||s.clockWindow||s.eventWindow||s.offset!==undefined)return wording;
 const code=timingCodeForDailyFrequency(s.frequency);
 if(!code||!isStandardTimingCoding(s.sourceTimingCoding)||s.sourceTimingCoding?.code!==code)return s.frequency===1&&!s.timingCode?numericOnce:wording;
 if(code==="QD")return codedDaily;
 return normalizedCadenceGloss(wording,code,mode,locale);
}

/** Retain the clock selection key only when its registered gloss agrees. */
export function normalizedCadenceGloss(wording:string,code:string|undefined,mode:TimingSummaryOptions["realizationMode"],locale:string){
 return mode==="normalized"&&code&&registeredCadenceArgument(code,locale)===wording?wording+" ("+code+")":wording;
}

/** Both an unpositioned standard QOD and a locally coded QOD qualified by
 * a clock retain the original abbreviation; unrelated namespaces do not. */
function authoredAlternateDayCode(s:CanonicalScheduleExpr|undefined){
 const c=s?.sourceTimingCoding;return c?.code==="QOD"&&(isStandardTimingCoding(c)||c.system===SIG_TIMING_SHORTHAND_SYSTEM);
}

/** Select clinical display meaning once; each locale retains its wording. */
export function frequencyDisplay(
  schedule: CanonicalScheduleExpr | undefined, uppercaseTimingCode = false, realizationMode?:TimingSummaryOptions["realizationMode"]
): FrequencyDisplay | undefined {
  if (hasDailyRecurrenceAcrossClocks(schedule)) return { mode: "daily", countPrefix: "none" };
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
  // An explicit weekly allowance can cover several weekdays and positions.
  // Show a count beside those positions only when it was supplied.
  const weeklyChoice = periodUnit === FhirPeriodUnit.Week && frequency === 1 &&
    (schedule?.timeOfDay?.length ?? 0) + (schedule?.when?.length ?? 0) > 1;
  const countPrefix = frequency !== undefined &&
    (weeklyChoice || rangedPeriod || frequency !== 1 || frequencyMax !== undefined && frequencyMax !== frequency)
    ? frequencyMax !== undefined && frequencyMax !== frequency ? "range" : "count"
    : frequencyMax !== undefined && frequency === undefined ? "maximum" : "none";
  let mode: FrequencyDisplayMode | undefined;
  let rangeEnd: number | undefined;
  let codePeriod: FrequencyDisplay["codePeriod"];

  // Treatment-day wording has the same exact civil-day scope as execution.
  // Other supplied bounds and units retain their ordinary display meaning.
  if (schedule?.frequencyWithinDay && isExactTreatmentDayCadence(schedule)) {
    mode = "treatment-day-count";
  } else if (period === undefined && periodMax !== undefined && periodUnit) {
    mode = "period-maximum";
  } else if (timingCode?.toUpperCase() === "QOD" && (realizationMode!=="normalized"||authoredAlternateDayCode(schedule)) && !rangedPeriod &&
      (frequencyMax === undefined || frequencyMax === frequency) && timingCodeMatchesRecurrence(schedule!)) {
    return { mode: "alternate-days", countPrefix: "none",timingCode:authoredAlternateDayCode(schedule)?"QOD":undefined };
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
    mode = realizationMode!=="normalized" && countPrefix === "none" && period === 2 && (!periodMax || periodMax === 2)
      ? "alternate-days" : "period";
    if (periodMax !== undefined && periodMax !== period) rangeEnd = periodMax;
  } else if ((periodUnit === FhirPeriodUnit.Week || periodUnit === FhirPeriodUnit.Month ||
      periodUnit === FhirPeriodUnit.Year) && period !== undefined) {
    if (period === 1 && (!periodMax || periodMax === 1)) {
      if (frequency === undefined && frequencyMax !== undefined) mode = "calendar-maximum";
      else if (frequency !== undefined && frequencyMax !== undefined && frequencyMax !== frequency)
        mode = "calendar-range";
      else if (frequency === undefined && ((schedule?.timeOfDay?.length ?? 0) + (schedule?.when?.length ?? 0) > 1 ||
          (periodUnit === FhirPeriodUnit.Month || periodUnit === FhirPeriodUnit.Week) &&
          (schedule?.dayOfWeek?.length ?? 0) > 1)) mode = "period";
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
      const word = short && translated && translated !== unit &&
        (quantity.unit ?? unit) === getQuantityDurationUnit(quantity);
      if (word) expanded = true;
      const label = translated ?? (short ? quantity.unit ?? unit :
        (recognizedUnit && words.timeUnit(recognizedUnit, quantity.value)) || quantity.unit || unit);
      return (short ? quantity.comparator ?? "" : quantityComparatorText(quantity.comparator, text.locale)) +
        (quantity.value === undefined ? "" : stripTrailingZero(quantity.value)) + (short && !word ? "" : " ") + label;
    };
    // A simple range in one physical unit has a single shared unit, just as
    // an ordinary course duration does. Keep independent coding, translation,
    // comparators or displayed units on their respective endpoints.
    const commonUnit = !short && range.low && range.high && !range.low.comparator && !range.high.comparator &&
      range.low.system === range.high.system && range.low.code === range.high.code && range.low.unit === range.high.unit &&
      getQuantityDurationUnit(range.low) && getQuantityDurationUnit(range.low) === getQuantityDurationUnit(range.high) &&
      !measureUnitTranslation(range.low, locale) && !measureUnitTranslation(range.high, locale);
    const low = range.low?.value !== undefined ? commonUnit && range.high?.value !== undefined
      ? stripTrailingZero(range.low.value) : endpoint(range.low) : undefined;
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
  if (!frequency || !schedule.timingTextIsLiteral || !label) return frequency;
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

/** The event can already be displayed beside an independent clock.
 * Only the typed clock qualifier combines their phrasing. A measured
 * offset remains distinct from a bare additional instruction. */
export function displayedTimingQualifier(schedule: CanonicalScheduleExpr): EventTiming | undefined {
  if (schedule.clockQualifier) return schedule.clockQualifier;
  if (schedule.offset !== undefined || schedule.offsetMin !== undefined || schedule.offsetMax !== undefined)
    return undefined;
  const events = timingEventPreviewSchedule(schedule)?.when;
  return events?.length === 1 ? events[0] : undefined;
}

export interface LongAdministrationTimingParts {
  frequency?: string;
  event?: string;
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
  siteBeforeNeed: boolean;
  site?: string;
  coversSingleEvent: boolean;
}

/** An independently written Method with only an inclusive Window is
 * still missing its Amount. A generic medication object would falsely
 * refer back to the standing dose; the Method already names its Route. */
export function bareMedicationClockWindow(clause: CanonicalSigClause,
  method: MedicationInstructionActionDefinition | undefined): boolean {
  const schedule = clause.schedule, route = method?.methodRouteOverride ?? method?.verbRouteHint;
  if (!schedule?.clockWindow?.endInclusive || !method?.administrationMethod || !route ||
      clause.route?.code !== route || !hasExplicitAdministrationMethod(clause) ||
      clause.dose || clause.site || clause.prn?.enabled || clause.clinicalAdjuncts?.condition ||
      clause.instructionGraph?.actions.length || clause.additionalInstructions?.length || clause.regimenAdjustment) return false;
  for (const key in schedule) {
    if (key !== "clockWindow" && key !== "evidence" && schedule[key as keyof CanonicalScheduleExpr] !== undefined) return false;
  }
  return true;
}

/** Locale realizers supply words; their clinical timing order is shared. */
export function describeClockWindow(
  schedule: CanonicalScheduleExpr | undefined, timing: ReturnType<typeof resolveNativeClauseRendering>["timing"],
  bareMedication = false
): string | undefined {
  const window = schedule?.clockWindow;
  if (!window) return undefined;
  const clock = (value: string): string => value.length === 8 && value.slice(5) === ":00" ? value.slice(0, 5) : value;
  const start = clock(window.start), end = clock(window.end);
  return bareMedication ? timing.unmeasuredClockWindow(start, end) :
    timing.clockWindow(start, end, Boolean(window.endInclusive));
}

export function appendLongAdministrationTiming(
  parts: string[], timing: LongAdministrationTimingParts, richTiming?: RichAdministrationParts
): void {
  const frequency = richTiming?.coversSingleEvent ? richTiming.frequencyWithoutEvent : timing.frequency;
  if (frequency) parts.push(frequency);
  if (timing.event && !richTiming?.coversSingleEvent) parts.push(timing.event);
  // Restore independent details only when the action displaced the event.
  // A missing separate event can mean it already joined the frequency.
  else if (richTiming?.coversSingleEvent) {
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
  // A spatial administration complement qualifies the action, not the
  // finding inside the PRN reason. Keep the two scopes separate.
  if (parts.asNeeded && !parts.siteBeforeNeed) result.push(parts.asNeeded);
  const actionHasSite = !canonicalSiteOwnsPrimaryPhrase(clause) &&
    action.args.some((arg) => arg.role === AdviceArgumentRole.Site ||
      // A Destination can already render this same current anatomical label.
      // A changed label or a canonical spatial/count qualifier keeps its tail.
      arg.role === AdviceArgumentRole.Destination && clause.site?.text &&
      normalizeActionSurface(arg.normalized ?? arg.text) === normalizeActionSurface(clause.site.text));
  if (parts.site && !actionHasSite) result.push(parts.site);
  if (parts.asNeeded && parts.siteBeforeNeed) result.push(parts.asNeeded);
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
  const graph = clause.instructionGraph;
  return actionIndex >= 0 && Boolean(graph?.relations?.some(relation => {
    if (relation.fromActionIndex !== actionIndex || !relationHasSemanticClass(relation.kind, "sequence")) return false;
    // Punctuation encodes adjacency. An opaque complement may itself
    // specify order, so adding an explicit Then can reverse the direction.
    const target = graph.actions[relation.toActionIndex];
    return !relation.implicit || !target?.args.some(arg =>
      arg.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(arg));
  }));
}

export function hasExplicitAdministrationMethod(clause: CanonicalSigClause): boolean {
  return Boolean(clause.method?.text?.trim() || clause.method?.coding?.code);
}

/** Render a measured prescription without a predicate as a noun. Neither
 * Route nor presentation can name the missing lexical Method: printing
 * Take or Instill would wrongly authorize Method-addressed references on
 * reparse. Preserve a true original primary, technique or prepared action. */
export function rendersPrescriptionNominal(clause:CanonicalSigClause,mode:TimingSummaryOptions["realizationMode"]){
 const o=clause.instructionGraph?.primaryOwnership;
 // A wholly source-less exchange has no authored nominal presentation to
 // preserve. Retain its ordinary generic directions unless the typed
 // Route + target would otherwise manufacture a specific Method.
 // A native selected member has an authored span. An imported row can
 // carry the equivalent verified source agreement; the presence or length
 // of arbitrary Dosage.text does not establish an authored presentation.
 const stated=!!clause.span || clause.sourceWordingAgreed || !!clause.route?.code&&!!clause.site?.coding?.code;
 return mode==="normalized" && stated && !!clause.dose && !hasExplicitAdministrationMethod(clause) &&
   !clause.administrationTechnique && o?.administrationActionIndex===undefined && !o?.dose?.preparation;
}

/** A scalar with neither a Method nor a dosage unit needs its stated
 * multiplication relation: a bare number followed by ordinary frequency
 * prose could denote a clock, strength, or dimensional measurement. */
export function nominalDailyFactor(clause:CanonicalSigClause,nominal:boolean){
 const d=clause.dose,s=scheduleOf(clause);
 return nominal&&!clause.route&&!clause.site&&d?.value!==undefined&&d.value>0&&!d.unit&&!d.unitIdentity&&!d.range&&!d.comparator&&!d.allocation&&
   s?.period===1&&s.periodUnit===FhirPeriodUnit.Day&&s.frequency!==undefined&&s.frequency>0&&Number.isInteger(s.frequency)&&!s.frequencyMax&&!s.periodMax&&!s.timingCode&&!s.sourceTimingCoding&&!s.timingText
   ? s.frequency : undefined;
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
      hasExplicitAdministrationMethod(clause) || clause.prn?.enabled || clause.route ||
      clause.clinicalAdjuncts?.excludedDates?.length || clause.clinicalAdjuncts?.excludedWeekdays?.length ||
      primaryConditions?.length) return false;
  // A complete procedure can already express its selected site. Do not add a
  // new generic administration merely because that same site has a typed field.
  // Counted/spatially qualified targets still require the canonical phrase.
  if (clause.site && (canonicalSiteOwnsPrimaryPhrase(clause) ||
      !clause.instructionGraph.actions.some(action =>
        action.args.some(argument => siteArgumentCoveredByClause(argument, clause))))) return false;
  const schedule = scheduleOf(clause);
  const hasAdministrationTiming = Boolean(
    timingText || schedule.frequency !== undefined || schedule.frequencyMax !== undefined ||
    schedule.period !== undefined || schedule.periodMax !== undefined ||
    schedule.when?.length || schedule.eventWindow || schedule.clockWindow || schedule.dayOfWeek?.length || schedule.dayOfMonth?.length ||
    schedule.timeOfDay?.length || schedule.calendarEvents?.length ||
    schedule.boundsStart !== undefined || schedule.boundsEnd !== undefined ||
    schedule.count !== undefined || schedule.countMax !== undefined || schedule.timingCode ||
    schedule.duration !== undefined || schedule.durationMax !== undefined ||
    schedule.durationUnit !== undefined || schedule.administrationDuration !== undefined ||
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
  if (dates?.length) {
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

export interface NativePrimaryDirections {
  text?: string;
  current?: string;
  postInstructions?: string[];
  courseEvent?: string;
  amountModifier?: string;
  /** Local to the measured noun, before its Route, Time or other direction. */
  doseQualifier?: string;
  frontedNeed?: string;
}

/** A source-only primary and its recognized cadence describe one medication.
 * Qualify that complete primary before independent advice is composed. */
export function composeNativePrimaryDirections(
  rendered: string, authored: string | undefined,
  condition: MedicationCondition | undefined, words: CourseLanguage,
  deferredDirections?: NativePrimaryDirections,
  clause?: CanonicalSigClause, locale?: string
): string {
  if (deferredDirections?.amountModifier)
    rendered = rendered.trim().replace(/[.!?]+$/u, "") + " " + deferredDirections.amountModifier + ".";
  if (deferredDirections?.courseEvent)
    rendered = (deferredDirections.frontedNeed ? deferredDirections.frontedNeed + ", " : "") +
      rendered.trim().replace(/[.!?]+$/u, "") + " " + deferredDirections.courseEvent + ".";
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

function resolvedSitePlacement(options: TimingSummaryOptions | undefined): "natural" | "trailing" {
  return options?.sitePlacement ?? (options?.realizationMode === "roundtrip" ? "trailing" : "natural");
}

/** One locale-owned allowance label for a selected shared administration group. */
export function formatSharedAdministration(
  body: string,
  shared: Pick<NonNullable<CanonicalScheduleExpr["sharedCount"]>, "count" | "countMax" | "sameAdministration">,
  localization?: SigLocalization,
  concreteGroup = false
): string {
  const words = resolveCourseLanguage(localization?.locale, undefined, localization);
  const s=words.allowanceScope;
  // A renewable PRN frequency with no whole-course visit count already has
  // its own shared-limit wording. Do not relabel it as a course count.
  if(s&&concreteGroup&&(shared.count!==undefined||shared.countMax!==undefined)){
    const n=shared.count??shared.countMax;
    const v=shared.count!==undefined&&shared.countMax!==undefined&&shared.countMax!==shared.count ? shared.count+"–"+shared.countMax : n;
    const scope=shared.sameAdministration?s.one:s.pooled;
    const bound=v===undefined?"":" "+(shared.count===undefined?s.maximum:s.total)+" "+v+" "+(v===1?s.unit:s.units);
    return scope+" ("+body+")"+bound;
  }
  const count = shared.count === undefined
    ? shared.countMax === undefined ? undefined : words.upTo(String(shared.countMax))
    : shared.countMax !== undefined && shared.countMax !== shared.count
      ? `${shared.count}-${shared.countMax}` : String(shared.count);
  return resolveNativeClauseRendering(localization).timing.sharedAdministration(
    body, count === undefined ? undefined : words.administrations(count));
}

function cycleDayLabels(cycle: NonNullable<CanonicalScheduleExpr["cycleDayConstraint"]>): string {
  const days=cycle.days;
  let labels = "";
  for (let index = 0; index < days.length;) {
    const first = days[index++];
    let last = first;
    while (index < days.length && days[index] === last + 1) last = days[index++];
    labels += (labels ? ", " : "") + first + (last === first ? "" : "-" + last);
  }
  for (const span of cycle.dayRanges??[]) labels+=(labels?", ":"")+span.low+(span.high===span.low?"":"-"+span.high);
  return labels;
}

/** A rendered timing can cover an identical stock label without covering
 * independent wording after it. Use only current facts and never derive
 * days, eligibility or any other condition from the retained wording. */
export function retainedNamedCycleText(
  cycle: NonNullable<CanonicalScheduleExpr["cycleDayConstraint"]>,
  named = cycle.cycleConcept?.code
    ? getMedicationInstructionConcept(cycle.cycleConcept.code, cycle.cycleConcept.system) : undefined,
  days = cycleDayLabels(cycle)
): string | undefined {
  const authored = cycle.sourceText.trim();
  let source = authored;
  if (!named || !source) return undefined;
  // The selected day-one definition can also start a longer source note.
  // Keep any independent text beyond its complete occurrence.
  const definition = cycle.dayOneSourceText?.trim();
  if (definition && source.startsWith(definition)) {
    const rest = source.slice(definition.length);
    if (!rest || /^[\s,;:.。]/u.test(rest) || /[.。]$/u.test(definition)) {
      source = rest.replace(/^[\s,;:.。]+|[.。]$/gu, "").trim();
      if (!source) return undefined;
    }
  }
  const normalized = source.replace(/[–—]/gu, "-");
  for (const locale of ["en", "th"]) {
    const words = locale === "th" ? THAI_COURSE : ENGLISH_COURSE;
    const label = localizedValue(named.i18n, locale) ?? named.display;
    const timing = words.namedCycleTiming?.(label, days, cycle.startDay, cycle.maxTreatmentDays);
    if (!timing || !normalized.toLowerCase().startsWith(timing.toLowerCase())) continue;
    const rest = source.slice(timing.length);
    if (!rest) return undefined;
    if (!/^[\s,;:.。]/u.test(rest)) continue;
    const extra = rest.replace(/^[\s,;:.。]+|[.。]$/gu, "").trim();
    if (!extra || extra === definition?.replace(/[.。]$/u, "").trim()) return undefined;
    // A count displayed in the unresolved timing covers only the same
    // complete repeat. Preserve a disagreement or an independent condition.
    const repeat = medicationConditionLexicalFeatures(locale).calendar.cycle.repeatCount.exec(" " + extra);
    if (repeat?.index === 0 && repeat[0].length > 1)
      return repeat[0].length === extra.length + 1 && Number(repeat[1]) === cycle.cycles ? undefined : source;
    return extra;
  }
  // A count alone does not cover an independently supplied day frame.
  return source !== authored || cycle.cycles !== undefined ? source : undefined;
}

export function selectedCycleDayOneWording(
  cycle: NonNullable<CanonicalScheduleExpr["cycleDayConstraint"]>, locale: string, words: CourseLanguage
): { text?: string; sourceText?: string; retainedText?: string } {
  const event = cycle.dayOneEvent;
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
  return { text: definitionText || sourceText, sourceText,
    retainedText: definitionText ? translated === undefined ? label : undefined : sourceText };
}

export function formatNativeCanonicalClause(
  clause: CanonicalSigClause,
  style: "short" | "long",
  localization?: SigLocalization,
  options?: TimingSummaryOptions,
  authoredPrimary?: string,
  deferredDirections?: NativePrimaryDirections,
  sharedCountAlreadyDisplayed = false,
  administrationTimingNote?: string,
  displayedWarnings?: Set<string>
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
  // A partition count modifies the gross amount; a separate warning or
  // prescription remains a separate sentence. No cadence is inferred.
  if (clause.additionalInstructions) {
    // A coded formulation describes the actual amount's product. Write it
    // beside that noun, never as a freestanding second patient direction.
    // Imported/edited incompatible wording stays an authored note.
    if(style==="long" && options?.realizationMode!=="roundtrip" && !authoredPrimary &&
       clause.dose && (clause.dose.value!==undefined||clause.dose.range) && !instructionGraphPreparationOwnsDose(clause,options)){
      const coding=getUnitCategory(clause.dose.unit)==="volume"?productStrength.concentrationCoding:
        getDoseUnitKind(clause.dose.unit)==="counted_presentation"?productStrength.coding:undefined;
      const qualifiers=coding?clause.additionalInstructions.filter(q=>q.coding?.system===coding.system&&q.coding.code===coding.code):[];
      const instruction=qualifiers.length===1?qualifiers[0]:undefined,source=instruction?.text;
      const prefix=source&&[productStrength.labels.en,productStrength.labels.th].find(x=>source.startsWith(x+" "));
      const locale=(options?.locale??localization?.locale??"en").split("-")[0],connector=(productStrength.qualifiers as Record<string,string>)[locale];
      if(instruction&&source&&prefix&&connector&&source.length>prefix.length+1){
        deferredDirections={...deferredDirections,doseQualifier:connector+" "+source.slice(prefix.length+1)};
        clause={...clause,additionalInstructions:clause.additionalInstructions.filter(q=>q!==instruction)};
      }
    }
    const review=clause.additionalInstructions?.find(i=>i.attachment==="administration"&&i.unresolvedPartition);
    // This is a display-only view of a qualified gross amount. Do not
    // reinterpret a newly authored per-visit quantity or schedule as that total.
    if(review?.unresolvedPartition && !clause.schedule && clause.dose?.value===undefined && !clause.dose?.range) {
      const p=review.unresolvedPartition;
      const modifier=resolveCourseLanguage(localization?.locale,undefined,localization).unresolvedDividedParts?.(p.counts);
      if(modifier){
        clause={...clause,dose:p.gross,schedule:p.interval,additionalInstructions:clause.additionalInstructions?.filter(i=>i!==review)};
        deferredDirections={...deferredDirections,amountModifier:modifier};
      }
    }
    const division = clause.additionalInstructions?.find(i => i.attachment === "administration" && i.undatedPartitionCount !== undefined);
    if (division && clause.schedule) {
      // A caller supplied a schedule for this previously undated dose. Its
      // current per-visit amount and timing win. The original split remains
      // in canonical provenance, not a second instruction to divide again.
      clause = { ...clause, additionalInstructions: clause.additionalInstructions?.filter(i => i !== division) };
    } else if (division?.undatedPartitionCount !== undefined) {
      const count = division.undatedPartitionCount, part = clause.dose;
      const words = resolveCourseLanguage(localization?.locale, undefined, localization);
      const amountModifier = words.dividedParts?.(count) ?? division.text;
      if (amountModifier && part && (part.value !== undefined || part.range)) {
        // Reconstruct the display total from current per-part amounts; never
        // replay the gross text after an independent amount edit.
        const gross={...part,...(part.value!==undefined?{value:part.value*count}:{}),...(part.range?{range:{
          ...part.range,low:part.range.low===undefined?undefined:part.range.low*count,
          high:part.range.high===undefined?undefined:part.range.high*count}}:{})};
        clause={...clause,dose:gross,additionalInstructions:clause.additionalInstructions?.filter(i=>i!==division)};
        deferredDirections={...deferredDirections,amountModifier};
      }
    }
  }
  const shared = clause.schedule?.sharedCount;
  if (shared) {
    // A partition can carry only administration identity so its coincident
    // times resolve together. That identity is not a patient-facing limit.
    const identityOnly = shared.sameAdministration && shared.count === undefined &&
      shared.countMax === undefined && !clause.schedule?.occurrenceCap &&
      !clause.schedule?.maxDosePerPeriod?.length && !clause.schedule?.maxDosePerAdministration?.length;
    const rendered = formatNativeCanonicalClause({ ...clause,
      schedule: { ...clause.schedule, sharedCount: undefined }
    }, style, localization, options, authoredPrimary, deferredDirections,
        sharedCountAlreadyDisplayed, administrationTimingNote, displayedWarnings);
    return identityOnly || sharedCountAlreadyDisplayed ? rendered : formatSharedAdministration(rendered, shared, localization);
  }
  if (style === "long" && options?.realizationMode !== "roundtrip" && !options?.sitePlacement &&
      !authoredPrimary && !administrationTimingNote && !deferredDirections?.doseQualifier && !deferredDirections?.amountModifier && !deferredDirections?.current &&
      !deferredDirections?.text && !deferredDirections?.postInstructions?.length) {
    const whole = realizeCompleteTemporalAdministration(clause, localization?.locale ?? "en",
      { instructionActionMap: options?.instructionActionMap });
    if (whole) return /[.!?]$/u.test(whole) ? whole : whole + ".";
  }
  const native = resolveNativeClauseRendering(localization);
  const cycle = clause.schedule?.cycleDayConstraint;
  if (cycle) {
    const words = resolveCourseLanguage(localization?.locale, undefined, localization);
    const coding = cycle.cycleConcept;
    const named = coding?.code && getMedicationInstructionConcept(coding.code, coding.system);
    const namedTiming = named && words.namedCycleTiming;
    const dayOne = selectedCycleDayOneWording(cycle, localization?.locale ?? "en", words);
    const dayOneSource = dayOne.sourceText;
    const dayOneText = dayOne.text;
    const retainedQualifier = cycle.sourceText.trim();
    const localAgreement = cycleSourceAgreement(cycle);
    const sourceQualifier = (localAgreement ?? clause.sourceProjectionVerified) === false ? "" : retainedQualifier;
    const alreadyRealized = style === "long" && sourceQualifier &&
      clause.additionalInstructions?.some(instruction => instruction.text?.trim() === sourceQualifier);
    if (namedTiming || dayOneText || !alreadyRealized) {
      // Current typed cycle fields own display after a source disagreement.
      // Keep their old wording in source, including a duplicate advice entry,
      // but do not replay that entry alongside the edited cycle.
      const dropCycle = (namedTiming || !sourceQualifier) && retainedQualifier;
      const dropDefinition = dayOneText && dayOneSource;
      const instructions = dropCycle || dropDefinition ? clause.additionalInstructions?.filter(instruction => {
        const text = instruction.text?.trim();
        return !(dropCycle && text === dropCycle || dropDefinition && text === dropDefinition);
      }) : clause.additionalInstructions;
      const rendered = formatNativeCanonicalClause({ ...clause,
        additionalInstructions: instructions,
        schedule: { ...clause.schedule, cycleDayConstraint: undefined }
      }, style, localization, options, authoredPrimary, deferredDirections,
        sharedCountAlreadyDisplayed, administrationTimingNote, displayedWarnings);
      let qualifier = "";
      if (namedTiming || !sourceQualifier) {
        const days = cycleDayLabels(cycle);
        if (namedTiming && named) {
          const label = localizedValue(named.i18n, localization?.locale ?? "en") ?? named.display;
          qualifier = namedTiming(label, days, cycle.startDay, cycle.maxTreatmentDays);
          const extra = qualifier && localAgreement !== false && retainedNamedCycleText(cycle, named, days);
          if (extra) qualifier += "; " + extra;
          if (qualifier && (cycle.periodDays !== undefined || cycle.cycles !== undefined || cycle.anchor))
            qualifier += "; " + words.unresolvedCycleTiming("", cycle.periodDays, cycle.cycles, cycle.anchor);
        }
        if (!qualifier && !sourceQualifier)
          qualifier = words.unresolvedCycleTiming(days, cycle.periodDays, cycle.cycles, cycle.anchor);
      }
      qualifier ||= sourceQualifier;
      const withCycle = !namedTiming && alreadyRealized ? rendered
        : `${rendered.replace(/[.。]$/u, "")}; ${qualifier.replace(/[.。]$/u, "")}.`;
      return dayOneText ? withCycle + " " + dayOneText.replace(/[.。]$/u, "") + "." : withCycle;
    }
  }
  const offset = clause.schedule?.administrationOffsetMinutes;
  if (offset !== undefined && Number.isFinite(offset)) {
    const schedule = { ...clause.schedule, administrationOffsetMinutes: undefined };
    // A measured action can already express the complete one-shot
    // displacement in its own selected argument. Do not display that same
    // point again as a recurring offset. Other doses and ramps retain their
    // distinct timing, including offsets absent from the selected action.
    const graph = clause.instructionGraph;
    const owner = graph && primaryDoseAmountOwner(graph, clause);
    if (style === "long" && offset > 0 && schedule.count === 1 && schedule.frequency === undefined &&
        schedule.period === undefined && owner && clause.dose && graph?.primaryOwnership?.administrationActionIndex !== undefined &&
        graph.actions[graph.primaryOwnership.administrationActionIndex] === owner.action && isMeasuredFollowUpAdministration(owner.action)) {
      const index = owner.action.args.findIndex(a => isElapsedRepeatReference(a) || isFirstAdministrationReference(a));
      const argument = owner.action.args[index], q = argument?.quantity, unit = q && getQuantityDurationUnit(q);
      const factor = unit && fixedIntervalMinutes(1, unit);
      if (factor && q?.value !== undefined) {
        let current = graph;
        if (q.value * factor !== offset) {
          // A structured wire edit owns the new displacement. Reuse only the
          // linguistic role of the selected source, not its stale quantity.
          const value = offset / factor, args = owner.action.args.slice();
          const quantity = Number.isInteger(value) ? {value,unit} : {value:offset,unit:FhirPeriodUnit.Minute};
          args[index] = {...argument,quantity,text:"",i18n:undefined};
          const actions = graph.actions.slice();
          actions[graph.primaryOwnership.administrationActionIndex] = {...owner.action,args,sourceText:""};
          current = {...graph,actions,sourceProjectionVerified:false};
        }
        return formatNativeCanonicalClause({ ...clause, instructionGraph:current, schedule: { ...schedule, count: undefined } }, style, localization, options,
          authoredPrimary, deferredDirections, sharedCountAlreadyDisplayed, administrationTimingNote, displayedWarnings);
      }
    }
    if(style==="long" && offset!==0 && schedule.timeOfDay?.length===1 && !schedule.when?.length &&
        !schedule.calendarEvents?.length && !schedule.eventAlternatives?.length && (!schedule.timingText||schedule.timingText===schedule.timingCode&&timingCodeMatchesRecurrence(schedule))){
      const words=resolveCourseLanguage(localization?.locale,undefined,localization),minutes=Math.abs(offset);
      const label=words.relativeEvent(minutes+" "+words.timeUnit(FhirPeriodUnit.Minute,minutes),schedule.timeOfDay[0],offset<0);
      return formatNativeCanonicalClause({...clause,schedule:{...schedule,timeOfDay:undefined,timingText:label,timingTextIsLiteral:true}},
        style,localization,options,authoredPrimary,deferredDirections,sharedCountAlreadyDisplayed,administrationTimingNote,displayedWarnings);
    }
    // Elapsed displacement is relative to each resolved instant. A preview
    // has no execution date or zone with which to substitute a wall clock.
    const note = offset === 0 ? administrationTimingNote : administrationTimingNote
      ? administrationTimingNote + "; " + native.timing.offset(offset) : native.timing.offset(offset);
    return formatNativeCanonicalClause({ ...clause, schedule }, style, localization, options,
      authoredPrimary, deferredDirections, sharedCountAlreadyDisplayed, note, displayedWarnings);
  }
  const words = resolveCourseLanguage(localization?.locale, undefined, localization);
  // Preserve the clocks, anchors and eligible weekdays separately from a
  // proven conflict between the numeric recurrence and its coded rate.
  // The original label supplies wording only.
  const timing = clause.schedule;
  if (timing?.when && !timing.calendarEvents?.length && !timing.eventAlternatives?.length &&
      dailyEventCountConflict(timing, timing.timingCode, timing.when, timing.timeOfDay)) {
    // The authored qualifier remains a review note beside the incompatible
    // cadence and Events. It never supplies another administration position.
    const note = words.reviewTiming(timing.timingText);
    // A normalized long label displays the review beside the original
    // counted cadence, not as an unrelated instruction after the last Clock.
    if (style !== "long" || !reviewedCadenceGloss(timing,options?.realizationMode,options?.locale??localization?.locale))
      administrationTimingNote = administrationTimingNote ? administrationTimingNote + "; " + note : note;
  }
  if (timing?.independentCadenceConflict && timing.frequency && timing.period && timing.periodUnit &&
      !timing.calendarEvents?.length) {
    const code = timing.independentCadenceConflict;
    const period = timing.period + " " + (words.timeUnit(timing.periodUnit, timing.period) ?? timing.periodUnit);
    const recurrence = timing.period === 1
      ? words.administrations(String(timing.frequency), period)
      : native.timing.repeatInterval(timing.frequency, period, timing.period + timing.periodUnit, style);
    const wording = [code, recurrence];
    if (timing.timingText && timing.timingText !== code) wording.push(timing.timingText);
    const note = words.reviewTiming(agreedCadencePairText(timing)??wording.join(", "));
    administrationTimingNote = administrationTimingNote ? administrationTimingNote + "; " + note : note;
    clause = { ...clause, schedule: { ...timing,
      frequency: undefined, period: undefined, periodUnit: undefined,
      timingCode: undefined, timingText: undefined } };
  }
  // With invalid source projection, preparation and use must share the
  // generated view of the current Amount and selected sequence. Mixing a
  // source preparation with a generated administration loses that relation.
  const generatedPreparation = style === "long" && options?.realizationMode === "roundtrip" &&
    (clause.sourceProjectionVerified === false || clause.instructionGraph?.sourceProjectionVerified === false) &&
    instructionGraphPreparationOwnsDose(clause, options);
  const longOptions = generatedPreparation
    ? { ...options, realizationMode: "normalized" as const }
    : options?.realizationMode === "roundtrip" && options.sitePlacement === undefined
      ? { ...options, sitePlacement: resolvedSitePlacement(options) } : options;
  // Dose abbreviations cannot express an independent monitoring
  // instruction. Keep its selected object, guard and time together.
  const monitoring = style === "short" && clause.instructionGraph?.actions.some(action =>
    action.predicate.semanticClass === "observe" && action.args.some(arg =>
      arg.role === "time" || arg.role === "activity" || arg.role === "object"));
  let rendered = style === "short" && !monitoring && !deferredDirections?.amountModifier
    ? native.short(clause, words, resolvedMethod,
      options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? localization?.locale, administrationTimingNote)
    : native.long(clause, longOptions, words, resolvedMethod, authoredPrimary, deferredDirections, localization?.locale, administrationTimingNote, displayedWarnings);
  // Abbreviations describe the administered amount. Display a selected
  // product qualifier alongside it, including after a wire round trip.
  if (style === "short" && !monitoring && clause.additionalInstructions) {
    for (const instruction of clause.additionalInstructions) {
      if (instruction.coding?.system !== productStrength.coding.system ||
          instruction.coding.code !== productStrength.coding.code && instruction.coding.code !== productStrength.concentrationCoding.code) continue;
      const locale = options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? localization?.locale;
      const qualifier = localizedValue(instruction.i18n, locale) ?? instruction.text;
      if (qualifier) rendered = rendered ? rendered + " (" + qualifier + ")" : qualifier;
    }
  }
  // The abbreviated primary schedule cannot express a separate
  // follow-up schedule. Keep its selected indication and timing together.
  const graph = clause.instructionGraph;
  if (style === "short" && !monitoring && graph) {
    const sequence = timedRepeatFollowUp(graph, true);
    const conjunction = graph.connectorSpans?.some(span => span.coordination === "conjunction") &&
      graph.actions.some((action, index) => action.predicate.semanticClass === "repeat" &&
        index !== graph.primaryOwnership?.administrationActionIndex);
    // A condition on the whole administration already qualifies the
    // short schedule. A position-specific Hold needs its own wording.
    const hold = !clause.clinicalAdjuncts?.condition &&
      graph.relations?.some(edge => edge.condition &&
        graph.actions[edge.toActionIndex]?.predicate.semanticClass === "withhold-administration");
    // A conditional instruction can precede a separately scheduled
    // administration. Keep the predicate on its own action.
    const prior = graph.relations?.find(edge => edge.administrationTarget && edge.kind === "then");
    const guarded = prior && graph.relations?.some(edge => edge.condition && !edge.administrationTarget &&
      edge.toActionIndex === prior.toActionIndex);
    if (sequence || conjunction || hold || guarded) {
      const locale = options?.i18n?.locale ?? options?.i18n?.inherit ?? options?.locale ?? localization?.locale;
      // The primary administration can be represented by its clause alone.
      // Use the full label's selected connector at the actual boundary.
      // Only a sequence can supply a missing separator.
      const preview = realizeClauseInstructions(clause, locale ?? graph.sourceLocale ?? "en", {
        omitCanonicalAdministration: clause, instructionActionMap: options?.instructionActionMap
      }, () => undefined);
      if (guarded && preview.pre) {
        const before = preview.preAdministrationSeparator ?? ". ";
        rendered = rendered ? preview.pre + before + rendered : preview.pre;
      }
      const separator = preview.postAdministrationSeparator ?? (sequence || hold ? words.stageSeparator : undefined);
      if ((sequence || conjunction || hold) && preview.post && separator !== undefined)
        rendered = rendered ? rendered + separator + preview.post : preview.post;
    }
  }
  const schedule = clause.schedule;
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

  if (!localization || !hasClauseFormatOverride(localization, style)) {
    return formatDefault(style);
  }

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

export function stripTrailingZero(value: number): string {
  const text = value.toString();
  if (text.includes(".")) {
    return text.replace(/\.0+$/, "").replace(/0+$/, "");
  }
  return text;
}

export { DAY_NAMES, formatDoseEnglish, joinWithAnd } from "./locales/clause/en";
