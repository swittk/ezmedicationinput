import { routeLexicalRule } from "./core-rules";
import { formatCycleScheduleWarning, resolveCourseLanguage, resolveSigLocalization } from "../../i18n";
import { clinicalMassTerm, quantityTokenAvailable, type QuantityLexicalContext } from "../quantity-lexicon";
import type { CanonicalBoundary } from "../../canonical/course";
import { appendCycleDays, medicationConditionLexicalFeatures, namedCycleTreatmentMaxima } from "../../medication-condition";
import { compoundAdviceNominalSpanLimit, resolveCompoundAdviceNominalEndingAt, resolveRegisteredAdditionalInstruction } from "../../advice";
import { coordinatedTypedArgumentFromParts, definitionCanRepresentPrimaryAdministration } from "../../instruction-action-parser";
import { getInstructionActionLocaleAdapter } from "../../instruction-action-locale-adapter";
import { readDefaultSymptomDefinition } from "../../symptom-terminology";
import { localizedValue } from "../../localization";
import { joinLocalizedTokens, localizedTimeArgument } from "../../locale-realization";
import { clinicalRateHeadAt, clinicalRatePeriodUnit, volumeOrMassTerm } from "./clinical-quantity-rules";
import { frameActionDefinition, realizeInstructionAction } from "../../instruction-graph";
import { ALTERNATE_INTERVAL_QUANTITIES, courseContinuationDurationAt, weeklyWeekdayFromSurface } from "../lexical-classes";
import { courseDurationUnit, followingCourseDurationHeaderAt } from "../timing-lexicon";
import { parseMedicationDateListAt, type MedicationDateListMatch } from "../../date-interpretation";
import { inferMedicationLocale } from "../../locale-detection";
import { argumentFromConceptDefinition } from "../../instruction-concept-terminology";
import { lexInput } from "../../lexer/lex";
import {
  DAY_OF_WEEK_TOKENS,
  EVENT_TIMING_TOKENS,
  TIMING_ABBREVIATIONS,
  WORD_FREQUENCIES
} from "../../maps";
import { annotateLexTokens, getDayOfWeekMeaning, TokenWordClass } from "../../lexer/meaning";
import { LexKind } from "../../lexer/token-types";
import { Token } from "../../parser-state";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, type AdviceFrame, AdviceRelation, EventTiming, FhirDayOfWeek, FhirPeriodUnit, type CanonicalCalendarEventExpr, type CanonicalAdditionalInstructionExpr, type FhirCoding, type FhirQuantity, type ParseOptions } from "../../types";
import {
  eventTimingExpressionAt,
  MAX_EVENT_TIMING_EXPRESSION_PARTS,
  resolveEventTimingExpression,
  isNegatedEventComplement, qualifiedMealStateNominalEnd,
  type EventTimingExpression
} from "../../event-timing-expression";
import {
  EVERY_INTERVAL_TOKENS,
  COUNT_MARKER_TOKENS,
  FREQUENCY_CONNECTOR_WORDS,
  FREQUENCY_NUMBER_WORDS,
  FREQUENCY_SIMPLE_WORDS,
  FREQUENCY_TIMES_WORDS,
  buildDurationScheduleFeature,
  buildPeriodScheduleFeature,
  mapFrequencyAdverb,
  mapIntervalUnit,
  normalizeMixedPeriodRange,
  normalizePeriodRange,
  normalizePeriodValue,
  parseNumericRange
} from "../timing-lexicon";
import {
  ACTION_COORDINATION_CONNECTORS,
  coordinationConnectorKind,
  BODY_SITE_PARTITIVE_CONNECTORS,
  TREATMENT_DAY_RULE,
  ACTION_SEQUENCE_MARKERS,
  OPEN_ENDED_MARKERS,
  OPEN_ENDED_COURSE_END_CONDITIONS,
  OPEN_ENDED_COURSE_STATE_CHANGES,
  OPEN_ENDED_COURSE_END_LEADS,
  ALTERNATE_EVENT_CADENCES,
  CLOCK_LEAD_TOKENS,
  COMPACT_LIST_SEPARATORS,
  DAY_RANGE_CONNECTORS,
  DAYPART_INTERVAL_TOKENS,
  CALENDAR_MONTH_DAY_FRAMES,
  DOSE_TARGET_EVENT_MEMBERS,
  DOSE_FRACTION_ARTICLES,
  doseRangeNumberAt,
  DURATION_LEAD_TOKENS,
  DURATION_ARGUMENT_LEAD_TOKENS,
  parseClockAt,
  NEXT_DAY_MODIFIERS,
  NEXT_DAY_HEADS,
  NEXT_DAY_PREPOSITIONS,
  NEXT_DAY_START_LEADS,
  RELATIVE_TIME_END_LEADS,
  attachedNumberUnitAt,
  NEXT_DAY_SCHEDULE_RULE,
  NEXT_DAY_ONSET_RULE,
  compactDurationParts,
  compactFrequencyParts, compactIntervalParts,
  EVENT_ARTICLE_TOKENS, EVENT_DISTRIBUTIVE_DETERMINERS,
  INSTRUCTION_NOMINAL_ARTICLES,
  EVENT_OFFSET_ARTICLES,
  EVENT_OFFSET_FRACTIONS,
  EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES,
  DOSE_COMPARATOR_PREFIXES, DOSE_COMPARATOR_SYMBOLS, doseComparatorPrefixAt, doseComparatorNumberAt,
  doseComparatorPrefixStartsEndingAt, clinicalDurationStartsEndingAt, FIXED_EVENT_PHRASES,
  EVENT_OFFSET_MINIMUM_LEAD_SEQUENCES, PROVISIONAL_TIMING_SEQUENCES,
  EVENT_PREPOSITIONS,
  TIMING_ANAPHORA_PHRASES,
  FOOD_EVENT_ALIASES,
  FREQUENCY_ALTERNATIVE_CONNECTORS,
  LIST_SEPARATORS,
  isClockListSeparator,
  isCompactDaypartListSeparator,
  MEAL_RELATION_BY_TOKEN,
  MEAL_TIMING_BY_RELATION,
  OCCURRENCE_COUNT_WORDS,
  MAXIMUM_COUNT_LEAD_FIRST_TOKENS,
  MAXIMUM_COUNT_LEAD_TOKENS,
  INSTRUCTION_LEADING_SEPARATORS,
  OCCURRENCE_COUNT_MODIFIERS,
  PAIRED_REPEATED_DURATION_RULE,
  RANGE_CONNECTORS, RANGE_HEAD_CONNECTORS,
  RELATIVE_INTERVAL_TRAILING_RELATIONS,
  SCHEDULE_UNIT_SEPARATOR_TOKENS,
  SINGLE_OCCURRENCE_PHRASES,
  SLEEP_EVENT_ALIASES,
  WAKE_EVENT_ALIASES,
  CYCLE_COUNT_HEADS,
  sequenceConnectorEnd,
  TRAILING_PHASE_RELATION_ADVERBS
} from "../lexical-classes";
import {
  HpsgClauseContext,
  activityEventNominalAt,
  administrationWindowTemplateAt,
  nextDayOnsetAt,
  isEndBoundDaypartAt,
  courseEndClockAt,
  maximumCountLeadAt,
  maximumCountValueIndex,
  maximumDosePerPeriodAt,
  maximumDosePeriodAt,
  compactMaximumPeriodAt,
  occurrenceCapPeriodAt,
  isAmPmLower,
  isClockLikeLower,
  isPunctuation,
  lexicalRule,
  normalizeTokenLower,
  precedingMethodDurationAt,
  rangeFromTokens,
  treatmentStartOriginAt,
  clinicalDurationAt,
  clinicalDurationRangeAfter,
  type ClinicalDurationMatch,
  infusionDurationAt,
  parseClockToken,
  splitByLexicalSeparators,
  tokensAvailable
} from "../rule-context";
import { HpsgLexicalRule, HpsgScheduleFeature, HpsgSign, lexicalSign } from "../signature";
import { actionArgumentSpan, actionEventRelationAt, followingProcedureOwnsTemporalAdjunct, getProceduralActionProgram, getProceduralFrames, preparedUseOwnsActivity, relativeClockProcedure, sourceRangeAttachmentClass, isConditionalAdviceFrame } from "../procedural-context";
import { listMedicationInstructionActions, resolveMedicationInstructionAction } from "../../instruction-action-terminology";
import { combineSignFeatureStructures } from "../feature-structure";
import { medicationInstructionConceptCodings, medicationInstructionConceptSpanLimit, resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import { getDoseUnitKind, normalizeUnit } from "../../unit-lexicon";
import { resolveActionRelationSurface, resolveAdviceRelationSurface } from "../../relation-terminology";
import lexicalClasses from "../lexical-classes.json";

function timingCodeForDailyFrequency(value: number): string | undefined {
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

const MONTHLY_WEEKDAY_ORDINALS = lexicalClasses.monthlyWeekdayOrdinals as
  Readonly<Record<string, 1 | 2 | 3 | 4 | -1>>;

export { followingCourseDurationHeaderAt } from "../timing-lexicon";

const ORDINAL_WEEK_STAGE_HEADERS = lexicalClasses.ordinalWeekStageHeaders;
const ORDINAL_WEEK_STAGE_UNITS = new Set(ORDINAL_WEEK_STAGE_HEADERS.unitTokens);
const ORDINAL_WEEK_STAGE_FILLERS = new Set(ORDINAL_WEEK_STAGE_HEADERS.ordinalFillers);
const ORDINAL_WEEK_STAGE_VALUES: Readonly<Record<string, number>> =
  ORDINAL_WEEK_STAGE_HEADERS.ordinalValues;

export interface OrdinalWeekStageHeader {
  tokenStart: number;
  tokenEnd: number;
  start: number;
  end: number;
  ordinal: number;
  openEnded: boolean;
}

/**
 * Recognize a bounded ordinal-week regimen header as a typed lexical shape.
 * The caller decides whether several headers form a treatment sequence; this
 * matcher does not split text or infer a regimen from a lone occurrence.
 */
export function ordinalWeekStageHeaderAt(
  tokens: readonly Token[],
  start: number
): OrdinalWeekStageHeader | undefined {
  const headerLexeme = (token: Token): string =>
    normalizeTokenLower(token).replace(/^[.:]+|[.:]+$/gu, "");
  const unit = tokens[start];
  if (!unit || !ORDINAL_WEEK_STAGE_UNITS.has(headerLexeme(unit))) return undefined;
  let cursor = start + 1;
  const filler = tokens[cursor];
  if (filler && ORDINAL_WEEK_STAGE_FILLERS.has(headerLexeme(filler))) cursor += 1;
  const ordinalToken = tokens[cursor];
  if (!ordinalToken) return undefined;
  const ordinalLexeme = headerLexeme(ordinalToken);
  const ordinal = ordinalToken.kind === LexKind.Number
    ? ordinalToken.value
    : /^\d+$/u.test(ordinalLexeme)
      ? Number(ordinalLexeme)
      : ORDINAL_WEEK_STAGE_VALUES[ordinalLexeme];
  if (ordinal === undefined || !Number.isInteger(ordinal) || ordinal <= 0) return undefined;
  cursor += 1;

  let openEnded = false;
  for (const sequence of ORDINAL_WEEK_STAGE_HEADERS.openEndedSequences) {
    const members = tokens.slice(cursor, cursor + sequence.length);
    if (members.length !== sequence.length ||
        !members.every((token, index) => headerLexeme(token) === sequence[index])) continue;
    cursor += sequence.length;
    openEnded = true;
    break;
  }
  const punctuation = tokens[cursor];
  if (punctuation?.original === ":") cursor += 1;
  const last = tokens[cursor - 1];
  return {
    tokenStart: start,
    tokenEnd: cursor,
    start: unit.sourceStart,
    end: last.sourceEnd,
    ordinal,
    openEnded
  };
}

export function ordinalWeekStageHeaders(tokens: readonly Token[]): OrdinalWeekStageHeader[] {
  const headers: OrdinalWeekStageHeader[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const header = ordinalWeekStageHeaderAt(tokens, index);
    if (!header) continue;
    headers.push(header);
    index = header.tokenEnd - 1;
  }
  return headers;
}

/** A regimen-stage construction requires at least Week 1 + Week 2. */
export function ordinalWeekStageSequence(tokens: readonly Token[]): OrdinalWeekStageHeader[] {
  const headers = ordinalWeekStageHeaders(tokens);
  if (headers.length < 2 || headers[0].tokenStart !== 0 || headers[0].ordinal !== 1 ||
      headers.some((header, index) => index > 0 &&
        header.ordinal !== headers[index - 1].ordinal + 1)) return [];
  return headers;
}

const UTC_DAY_BY_FHIR_WEEKDAY: Readonly<Record<FhirDayOfWeek, number>> = {
  [FhirDayOfWeek.Monday]: 1,
  [FhirDayOfWeek.Tuesday]: 2,
  [FhirDayOfWeek.Wednesday]: 3,
  [FhirDayOfWeek.Thursday]: 4,
  [FhirDayOfWeek.Friday]: 5,
  [FhirDayOfWeek.Saturday]: 6,
  [FhirDayOfWeek.Sunday]: 0
};

function validReferenceDate(value: string | undefined): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? date : undefined;
}

function monthlyOrdinalWeekdayDate(
  year: number,
  month: number,
  weekday: FhirDayOfWeek,
  ordinal: 1 | 2 | 3 | 4 | -1
): Date {
  const targetDay = UTC_DAY_BY_FHIR_WEEKDAY[weekday];
  if (ordinal === -1) {
    const last = new Date(Date.UTC(year, month + 1, 0));
    last.setUTCDate(last.getUTCDate() - ((last.getUTCDay() - targetDay + 7) % 7));
    return last;
  }
  const first = new Date(Date.UTC(year, month, 1));
  first.setUTCDate(1 + ((targetDay - first.getUTCDay() + 7) % 7) + (ordinal - 1) * 7);
  return first;
}

/** Resolve the next occurrence so the ordinary monthly recurrence has a
 * typed calendar anchor. The rare construction allocates only after its full
 * lexical shape has matched; ordinary timing tokens stay on the cheap path. */
function nextMonthlyOrdinalWeekday(
  context: HpsgClauseContext,
  weekday: FhirDayOfWeek,
  ordinal: 1 | 2 | 3 | 4 | -1
): string {
  const reference = validReferenceDate(context.options?.datePolicy?.referenceDate) ??
    new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  let year = reference.getUTCFullYear();
  let month = reference.getUTCMonth();
  let occurrence = monthlyOrdinalWeekdayDate(year, month, weekday, ordinal);
  if (occurrence < reference) {
    month += 1;
    if (month === 12) {
      year += 1;
      month = 0;
    }
    occurrence = monthlyOrdinalWeekdayDate(year, month, weekday, ordinal);
  }
  return occurrence.toISOString().slice(0, 10);
}

export function monthlyOrdinalWeekdayParts(
  context: HpsgClauseContext,
  start: number
): { members: Token[]; weekday: FhirDayOfWeek; ordinal: 1 | 2 | 3 | 4 | -1 } | undefined {
  let cursor = start;
  const members: Token[] = [];
  const take = (expected?: string): Token | undefined => {
    const token = context.tokens[cursor];
    if (!token || context.state.consumed.has(token.index)) return undefined;
    if (expected !== undefined && normalizeTokenLower(token) !== expected) return undefined;
    members.push(token);
    cursor += 1;
    return token;
  };

  const lowerAt = (index: number): string => {
    const token = context.tokens[index];
    return token ? normalizeTokenLower(token) : "";
  };
  if (lowerAt(cursor) === "on") take("on");
  if (EVENT_ARTICLE_TOKENS.has(lowerAt(cursor))) take();

  const ordinalToken = context.tokens[cursor];
  const ordinal = ordinalToken
    ? MONTHLY_WEEKDAY_ORDINALS[normalizeTokenLower(ordinalToken)]
    : undefined;
  if (ordinal === undefined || !take()) return undefined;

  const weekdayToken = context.tokens[cursor];
  const weekdays = weekdayToken ? getDayOfWeekMeaning(weekdayToken) : undefined;
  if (!weekdays || weekdays.length !== 1 || !take()) return undefined;
  if (!take("of")) return undefined;

  const recurrenceToken = context.tokens[cursor];
  const recurrence = recurrenceToken ? normalizeTokenLower(recurrenceToken) : "";
  if (!EVERY_INTERVAL_TOKENS.has(recurrence) || !take()) return undefined;
  const monthToken = context.tokens[cursor];
  if (!monthToken || mapIntervalUnit(normalizeTokenLower(monthToken)) !== FhirPeriodUnit.Month || !take()) {
    return undefined;
  }

  return { members, weekday: weekdays[0], ordinal };
}

function monthlyOrdinalWeekdaySign(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const parts = monthlyOrdinalWeekdayParts(context, start);
  if (!parts) return undefined;
  const { members, weekday, ordinal } = parts;
  return lexicalSign({
    type: "schedule-sign",
    rule: `hpsg.lex.schedule.monthlyOrdinalWeekday.${ordinal === -1 ? "last" : ordinal}`,
    tokens: members,
    synsem: {
      head: {
        schedule: {
          timingCode: "MO",
          frequency: 1,
          period: 1,
          periodUnit: FhirPeriodUnit.Month,
          dayOfWeek: [weekday],
          weekdayOrdinal: ordinal,
          boundsStart: nextMonthlyOrdinalWeekday(context, weekday, ordinal)
        }
      },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    score: 48 + members.length
  });
}

/** Recognize the separated operands of the existing dose-times-frequency SIG.
 * @param context Source tokens and availability shared by lexical constructions.
 * @param start First dose operand; this bounded lookahead creates no signs.
 */
function separatedDoseFrequencyAt(context: HpsgClauseContext, start: number): {
  dose: number; frequency: number; tokens: Token[];
} | undefined {
  const dose = context.tokens[start];
  if (dose?.kind !== LexKind.Number || dose.value === undefined || dose.value <= 0) return undefined;
  const marker = context.tokens[start + 1];
  if (!marker) return undefined;
  const surface = normalizeTokenLower(marker);
  if (surface !== "x" && surface !== "*") return undefined;
  const frequency = context.tokens[start + 2];
  if (frequency?.kind !== LexKind.Number || frequency.value === undefined ||
      !Number.isInteger(frequency.value) || frequency.value <= 0) return undefined;
  const tokens = tokensAvailable(context, start, 3);
  return tokens ? { dose: dose.value, frequency: frequency.value, tokens } : undefined;
}

export function multiplicativeDoseFrequencyRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.doseFrequency.multiplicative", (context, start) => {
    const first = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!first) {
      return [];
    }
    const firstLower = normalizeTokenLower(first);
    let dose: number | undefined;
    let frequency: number | undefined;
    let tokens: Token[] = [first];

    const compact = firstLower.match(/^([0-9]+(?:\.[0-9]+)?)[x*]([0-9]+)$/);
    if (compact) {
      dose = parseFloat(compact[1]);
      frequency = parseFloat(compact[2]);
    } else if (first.kind === LexKind.Number && first.value !== undefined) {
      const second = context.tokens[start + 1];
      if (!second || context.state.consumed.has(second.index)) {
        return [];
      }
      const secondLower = normalizeTokenLower(second);
      const spaced = secondLower.match(/^[x*]([0-9]+)$/);
      if (spaced) {
        dose = first.value;
        frequency = parseFloat(spaced[1]);
        tokens = [first, second];
      } else if (secondLower === "x" || secondLower === "*") {
        const separated = separatedDoseFrequencyAt(context, start);
        if (!separated) return [];
        dose = separated.dose;
        frequency = separated.frequency;
        tokens = separated.tokens;
      }
    }

    if (
      dose === undefined ||
      frequency === undefined ||
      !Number.isFinite(dose) ||
      !Number.isFinite(frequency) ||
      dose <= 0 ||
      frequency <= 0
    ) {
      return [];
    }
    return [
      lexicalSign({
        type: "phrase-sign",
        rule: "hpsg.lex.doseFrequency.multiplicative",
        tokens,
        synsem: {
          head: {
            dose: { value: dose },
            schedule: {
              frequency,
              period: 1,
              periodUnit: FhirPeriodUnit.Day,
              timingCode: timingCodeForDailyFrequency(frequency)
            }
          },
          valence: {},
          cont: { clauseKind: "administration" }
        },
        score: 12
      })
    ];
  });
}

function compactCadenceAt(context: QuantityLexicalContext, start: number): CadenceNominal | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const lower = normalizeTokenLower(context.tokens[start]);
  const compactFrequency = compactFrequencyParts(lower);
  if (compactFrequency) {
    const { frequency, frequencyMax, unitSurface } = compactFrequency;
    const unit = mapIntervalUnit(unitSurface);
    if (!unit || (frequencyMax === undefined ? frequency <= 0
      : frequency < 0 || frequencyMax <= 0 || frequencyMax < frequency)) return undefined;
    const normalized = normalizePeriodValue(1, unit);
    const when = DAYPART_INTERVAL_TOKENS.get(unitSurface);
    return {
      end: start + 1,
      rule: frequencyMax === undefined ? "hpsg.lex.schedule.compactFrequency" : "hpsg.lex.schedule.compactFrequencyRange",
      score: frequencyMax === undefined ? 15 : 16,
      schedule: {
        frequency, ...(frequencyMax === undefined ? {} : { frequencyMax }),
        period: normalized.value, periodUnit: normalized.unit,
        ...(when ? { when: [when] } : {}),
        ...(frequencyMax === undefined ? { timingCode: normalized.value === 1 && normalized.unit === FhirPeriodUnit.Day
          ? timingCodeForDailyFrequency(frequency) : undefined } : {})
      }
    };
  }

  if (lower[0] !== "q" && lower[0] !== "Q") return undefined;
  const interval = compactIntervalParts(lower);
  if (interval) {
    const unit = mapIntervalUnit(interval.unitSurface);
    if (!unit) return undefined;
    const when = DAYPART_INTERVAL_TOKENS.get(interval.unitSurface);
    return interval.periodMax === undefined
      ? {
          end: start + 1, rule: "hpsg.lex.schedule.compactInterval", score: 9,
          schedule: buildPeriodScheduleFeature(interval.period, unit, when)
        }
      : rangedInterval(start + 1, normalizePeriodRange(interval.period, interval.periodMax, unit), when,
          "hpsg.lex.schedule.compactIntervalRange", 10);
  }
  const splitQuantity = /^q([0-9]+(?:\.[0-9]+)?)$/.exec(lower);
  if (!splitQuantity || !quantityTokenAvailable(context, start + 1)) return undefined;
  const unitSurface = normalizeTokenLower(context.tokens[start + 1]);
  const unit = mapIntervalUnit(unitSurface);
  if (!unit) return undefined;
  return {
    end: start + 2, rule: "hpsg.lex.schedule.compactIntervalSplitUnit", score: 9,
    schedule: buildPeriodScheduleFeature(parseFloat(splitQuantity[1]), unit, DAYPART_INTERVAL_TOKENS.get(unitSurface))
  };
}

export function compactIntervalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.compactInterval", (context, start) =>
    cadenceSigns(context.tokens, start, compactCadenceAt(context, start)));
}

interface CadenceNominal {
  end: number;
  schedule: HpsgScheduleFeature;
  rule: string;
  score: number;
  scheduleDefault?: HpsgSign["evidence"][number]["scheduleDefault"];
  countedIntervalStart?: number;
  /** Complete authored timing whose event occurrences have no day interval. */
  unresolved?: true;
}

/** Shared interval daughter. Only the caller that selects it builds a sign. */
function separatedIntervalAt(context: QuantityLexicalContext, start: number): CadenceNominal | undefined {
  const lead = context.tokens[start];
  if (!lead || !quantityTokenAvailable(context, start) || !quantityTokenAvailable(context, start + 1)) return undefined;
  const quantity = context.tokens[start + 1];
  // "Once a day on alternate days": the daily frequency describes the dosing day.
  if (/^(?:od|qd|daily)$/u.test(normalizeTokenLower(lead))) {
    const on = normalizeTokenLower(quantity) === "on" ? 1 : 0;
    const word = (offset: number) => quantityTokenAvailable(context, start + on + offset)
      ? normalizeTokenLower(context.tokens[start + on + offset]) : "";
    const length = word(1) === "alternate" ? 2 :
      EVERY_INTERVAL_TOKENS.has(word(1)) && ALTERNATE_INTERVAL_QUANTITIES.has(word(2)) ? 3 : 0;
    if (!length || mapIntervalUnit(word(length)) !== FhirPeriodUnit.Day) return undefined;
    return { end: start + on + length + 1, rule: "hpsg.lex.schedule.everyOtherInterval", score: 24,
      schedule: { frequency: 1, period: 2, periodUnit: FhirPeriodUnit.Day } };
  }
  // "(on) alternate days" is every other day.
  if (normalizeTokenLower(lead) === "alternate") {
    const alternated = mapIntervalUnit(normalizeTokenLower(quantity));
    return alternated === FhirPeriodUnit.Day || alternated === FhirPeriodUnit.Week ? {
      end: start + 2, rule: "hpsg.lex.schedule.everyOtherInterval", score: 13,
      schedule: buildPeriodScheduleFeature(2, alternated, DAYPART_INTERVAL_TOKENS.get(normalizeTokenLower(quantity)))
    } : undefined;
  }
  if (!EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(lead))) return undefined;
  const quantityLower = normalizeTokenLower(quantity);
  const directUnit = mapIntervalUnit(quantityLower);
  if (directUnit) {
    return {
      end: start + 2,
      schedule: buildPeriodScheduleFeature(1, directUnit, DAYPART_INTERVAL_TOKENS.get(quantityLower)),
      rule: "hpsg.lex.schedule.separatedInterval",
      score: 9,
      scheduleDefault: directUnit === FhirPeriodUnit.Day ? "daily-frequency" : undefined
    };
  }
  const unitSurface = quantityTokenAvailable(context, start + 2)
    ? normalizeTokenLower(context.tokens[start + 2]) : undefined;
  const unit = unitSurface && mapIntervalUnit(unitSurface);
  const when = unitSurface ? DAYPART_INTERVAL_TOKENS.get(unitSurface) : undefined;
  const alternateDays = ALTERNATE_INTERVAL_QUANTITIES.has(quantityLower) && unitSurface && weekdayRangeAt(context, start + 2);
  if (alternateDays) {
    return {
      end: alternateDays.end,
      schedule: { frequency: 1, period: 2, periodUnit: FhirPeriodUnit.Week, dayOfWeek: [...alternateDays.dayOfWeek] },
      scheduleDefault: "weekday-recurrence",
      rule: "hpsg.lex.schedule.everyOtherInterval",
      score: 16
    };
  }
  if (ALTERNATE_INTERVAL_QUANTITIES.has(quantityLower) && unit) {
    return {
      end: start + 3,
      schedule: buildPeriodScheduleFeature(2, unit, when),
      rule: "hpsg.lex.schedule.everyOtherInterval",
      score: 13
    };
  }

  const range = parseNumericRange(quantityLower);
  const cardinal = quantity.kind === LexKind.Number ? quantity.value : FREQUENCY_NUMBER_WORDS[quantityLower];

  if (unit) {
    if (range) {
      return rangedInterval(start + 3, normalizePeriodRange(range.low, range.high, unit), when,
        "hpsg.lex.schedule.separatedIntervalRange", 11);
    }
    const connector = quantityTokenAvailable(context, start + 3)
      ? normalizeTokenLower(context.tokens[start + 3]) : undefined;
    if (connector && RANGE_CONNECTORS.has(connector) &&
        quantityTokenAvailable(context, start + 4) && quantityTokenAvailable(context, start + 5)) {
      const high = normalizeTokenLower(context.tokens[start + 4]);
      const highSurface = normalizeTokenLower(context.tokens[start + 5]);
      const highUnit = mapIntervalUnit(highSurface);
      if (highUnit && /^[0-9]+(?:\.[0-9]+)?$/.test(quantityLower) && /^[0-9]+(?:\.[0-9]+)?$/.test(high)) {
        const mixed = normalizeMixedPeriodRange(parseFloat(quantityLower), unit, parseFloat(high), highUnit);
        if (mixed) return rangedInterval(start + 6, mixed,
          when === DAYPART_INTERVAL_TOKENS.get(highSurface) ? when : undefined,
          "hpsg.lex.schedule.separatedMixedUnitIntervalRange", 14);
      }
    }
    if (cardinal === undefined || !Number.isFinite(cardinal) || cardinal <= 0) return undefined;
    return {
      end: start + 3,
      schedule: buildPeriodScheduleFeature(cardinal, unit, when),
      rule: "hpsg.lex.schedule.separatedInterval",
      scheduleDefault: cardinal === 1 && unit === FhirPeriodUnit.Day ? "daily-frequency" : undefined,
      score: 10
    };
  }
  if (unitSurface && RANGE_CONNECTORS.has(unitSurface) &&
      quantityTokenAvailable(context, start + 3) && quantityTokenAvailable(context, start + 4)) {
    const high = normalizeTokenLower(context.tokens[start + 3]);
    const rangeSurface = normalizeTokenLower(context.tokens[start + 4]);
    const rangeUnit = mapIntervalUnit(rangeSurface);
    if (rangeUnit && /^[0-9]+(?:\.[0-9]+)?$/.test(quantityLower) && /^[0-9]+(?:\.[0-9]+)?$/.test(high)) {
      return rangedInterval(start + 5, normalizePeriodRange(parseFloat(quantityLower), parseFloat(high), rangeUnit),
        DAYPART_INTERVAL_TOKENS.get(rangeSurface), "hpsg.lex.schedule.separatedIntervalRangeSpelled", 12);
    }
  }
  return undefined;
}

function rangedInterval(
  end: number, range: ReturnType<typeof normalizePeriodRange>, when: EventTiming | undefined, rule: string, score: number
): CadenceNominal {
  return {
    end, rule, score,
    schedule: {
      period: range.low, periodMax: range.high, periodUnit: range.unit,
      ...(when ? { when: [when] } : {})
    }
  };
}

function cadenceSigns(tokens: readonly Token[], start: number, nominal: CadenceNominal | undefined): HpsgSign[] {
  if (!nominal) return [];
  const sign = lexicalSign({
    type: "schedule-sign", rule: nominal.rule, tokens: tokens.slice(start, nominal.end),
    synsem: { head: { schedule: nominal.schedule }, valence: {}, cont: { clauseKind: "administration" } },
    scheduleDefault: nominal.scheduleDefault, score: nominal.score
  });
  if (nominal.countedIntervalStart !== undefined) sign.ownedScheduleDaughterStart = nominal.countedIntervalStart;
  return [sign];
}

/** Longer registered meal complements own the whole bounded cadence. */
function longerMealCadenceEnd(
  context: QuantityLexicalContext, start: number, intervalEnd: number | undefined
): number | undefined {
  const end = qualifiedMealStateNominalEnd(context.tokens, start + 1, context.options);
  if (end === undefined || intervalEnd !== undefined && end <= intervalEnd) return undefined;
  for (let index = start + 1; index < end; index++)
    if (!quantityTokenAvailable(context, index)) return undefined;
  return end;
}

export function separatedIntervalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.separatedInterval", (context, start) => {
    if (context.clinicalCache.ownedScheduleDaughterStarts?.has(start)) return [];
    const interval = separatedIntervalAt(context, start);
    if (!interval) return [];
    const end = longerMealCadenceEnd(context, start, interval.end);
    return end === undefined ? cadenceSigns(context.tokens, start, interval)
      : [authoredEventOffset(context, context.tokens.slice(start, end), interval.rule, true)];
  });
}

function frequencyCardinalValue(token: Token | undefined): number | undefined {
  if (!token) return undefined;
  const lower = normalizeTokenLower(token);
  const value =
    FREQUENCY_SIMPLE_WORDS[lower] ??
    FREQUENCY_NUMBER_WORDS[lower] ??
    (token.kind === LexKind.Number ? token.value : undefined);
  return value !== undefined && value >= 0 ? value : undefined;
}

/** Read the compact count marker used by total-dose and course-count nouns.
 * @param token Source lexical token; the following noun licenses its meaning.
 */
function compactMarkedCountValue(token: Token | undefined): number | undefined {
  if (!token) return undefined;
  const matched = normalizeTokenLower(token).match(/^[x*]([0-9]+(?:\.[0-9]+)?)$/u);
  return matched ? Number(matched[1]) : undefined;
}

/** Counts are exact positive integers; unlike durations and frequencies they cannot be ranges. */
function exactCountCardinalValue(token: Token | undefined): number | undefined {
  if (!token || token.kind === LexKind.NumberRange) return undefined;
  const value = token.kind === LexKind.Number
    ? token.value
    : FREQUENCY_NUMBER_WORDS[normalizeTokenLower(token)];
  return value !== undefined && Number.isFinite(value) && Number.isInteger(value) && value > 0
    ? value
    : undefined;
}

/** The same marked occurrence constituent licenses a schedule sign and
 * closes a repeat head before an independent recurrence. A range reserves
 * its source but cannot license an exact number of repeats. */
export function markedOccurrenceAt(
  context: QuantityLexicalContext, start: number, lower: string
): { tokens: Token[]; headed: boolean; count?: number } | undefined {
  if (!COUNT_MARKER_TOKENS.has(lower) && !DURATION_LEAD_TOKENS.has(lower)) return;
  const headed = DURATION_LEAD_TOKENS.has(lower);
  const article = headed && context.tokens[start + 1] &&
    EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[start + 1]));
  const valueIndex = start + (article ? 2 : 1);
  const valueToken = context.tokens[valueIndex];
  const value = frequencyCardinalValue(valueToken);
  const range = doseRangeNumberAt(context.tokens, valueIndex, context.limit ?? context.tokens.length, false);
  const numericEnd = range?.numericIndex ?? valueIndex;
  const possibleModifier = context.tokens[numericEnd + 1];
  const hasModifier = headed && possibleModifier &&
    OCCURRENCE_COUNT_MODIFIERS.has(normalizeTokenLower(possibleModifier));
  const noun = context.tokens[numericEnd + (hasModifier ? 2 : 1)];
  if (noun && mapIntervalUnit(normalizeTokenLower(noun))) return;
  const occurrence = noun && !context.state?.consumed.has(noun.index) &&
    (OCCURRENCE_COUNT_WORDS.has(normalizeTokenLower(noun)) ||
     (noun.annotations?.wordClasses?.indexOf(TokenWordClass.CountKeyword) ?? -1) >= 0);
  if ((range || headed) && !occurrence) return;
  if (!range && (value === undefined || value <= 0 || !Number.isInteger(value))) return;
  const end = numericEnd + (occurrence ? hasModifier ? 3 : 2 : 1);
  const tokens = tokensAvailable(context, start, end - start);
  return tokens && { tokens, headed, count: range ? undefined : value };
}

/** An exact number of further occurrences can bound either side of
 * a recurrence. Require one complete cadence under the same optional
 * Repeat head. Never reach back across an earlier dose or an object. */
export function additionalOccurrenceAt(context: QuantityLexicalContext, start: number): number | undefined {
  const tokens = context.tokens;
  if (!tokens[start + 1] || !tokens[start + 2] ||
      !OCCURRENCE_COUNT_MODIFIERS.has(normalizeTokenLower(tokens[start + 1])) ||
      !OCCURRENCE_COUNT_WORDS.has(normalizeTokenLower(tokens[start + 2])) ||
      !quantityTokenAvailable(context, start + 2) || !quantityTokenAvailable(context, start + 1) ||
      !quantityTokenAvailable(context, start)) return;
  const count = exactCountCardinalValue(tokens[start]);
  if (count === undefined) return;
  const first = start && resolveMedicationInstructionAction(normalizeTokenLower(tokens[0]), context.options)?.semanticClass === "repeat"
    ? 1 : 0;
  if (start === first) return cadenceNominalEnd(context, start + 3) !== undefined ? count : undefined;
  return cadenceNominalEnd({ ...context, limit: start }, first) === start ? count : undefined;
}

/** One complete occurrence maximum is shared by the schedule chart and guard scope. */
export function maximumOccurrenceAt(
  context: Parameters<typeof maximumCountLeadAt>[0], start: number,
  lead = maximumCountLeadAt(context, start)
): { tokens: Token[]; headStart: number; count: number; occurrenceScope: "generic" | "medication"; comparative: boolean;
  period?: NonNullable<ReturnType<typeof maximumDosePeriodAt>> } | undefined {
  if (!lead) return undefined;
  const valueIndex = maximumCountValueIndex(context, lead);
  const valueToken = context.tokens[valueIndex], occurrenceToken = context.tokens[valueIndex + 1];
  // Once/twice/thrice lexicalize both the cardinal and occurrence noun.
  const fusedCount = valueToken ? FREQUENCY_SIMPLE_WORDS[normalizeTokenLower(valueToken)] : undefined;
  const count = fusedCount ?? exactCountCardinalValue(valueToken);
  const occurrenceSurface = occurrenceToken && normalizeTokenLower(occurrenceToken);
  const compact = occurrenceSurface ? compactMaximumPeriodAt(context, valueIndex + 1, occurrenceSurface) : undefined;
  const explicitOccurrence = occurrenceToken && !context.state?.consumed.has(occurrenceToken.index) &&
    OCCURRENCE_COUNT_WORDS.has(compact?.unitSurface ?? occurrenceSurface!);
  if (!valueToken || context.state?.consumed.has(valueToken.index) ||
      count === undefined || !explicitOccurrence && fusedCount === undefined) return undefined;
  const countTokens = explicitOccurrence ? [valueToken, occurrenceToken] : [valueToken];
  const period = compact?.period ?? maximumDosePeriodAt(context, valueIndex + countTokens.length);
  return { tokens: [...context.tokens.slice(lead.headStart, valueIndex), ...countTokens, ...(period?.tokens ?? [])],
    headStart: lead.headStart, count, comparative: lead.comparative,
    occurrenceScope: fusedCount !== undefined && !explicitOccurrence ||
      explicitOccurrence && FREQUENCY_TIMES_WORDS.has(compact?.unitSurface ?? occurrenceSurface!)
      ? "generic" : "medication",
    ...(period ? { period } : {}) };
}

/** Evidence from the selected final predicate, without reparsing its text.
 * An ordinary condition can still take an episode count; a measurement or
 * lexical PRN condition has already supplied its complete complement. */
export type MaximumPredicateScope = "unresolved" | "condition" | "measurement" | "prn";

/** A comparative maximum needs a complete preceding predicate and its own
 * complete daughter. A conjunction alone cannot detach a count prefix from
 * an opaque Boolean predicate. Explicit separators/maximum heads retain their
 * independent instruction license. */
export function isIndependentMaximum(
  context: Parameters<typeof maximumCountLeadAt>[0], start: number,
  maximum: NonNullable<ReturnType<typeof maximumOccurrenceAt> | ReturnType<typeof maximumDosePerPeriodAt>>,
  predicateScope: MaximumPredicateScope = "unresolved", endSource?: number
): boolean {
  if (!maximum.comparative || MAXIMUM_COUNT_LEAD_TOKENS.has(normalizeTokenLower(context.tokens[maximum.headStart])) ||
      context.tokens.slice(start, maximum.headStart).some(token =>
        INSTRUCTION_LEADING_SEPARATORS.has(token.original))) return true;
  // Generic occurrences can qualify a condition's episodes. A medication
  // noun, closed measurement or closed PRN predicate owns a separate limit.
  if (predicateScope === "unresolved" ||
      "occurrenceScope" in maximum && maximum.occurrenceScope === "generic" &&
      predicateScope === "condition") return false;
  const nextIndex = maximum.headStart + maximum.tokens.length;
  const next = nextIndex < (context.limit ?? context.tokens.length) ? context.tokens[nextIndex] : undefined;
  if (!next || endSource !== undefined && next.sourceStart >= endSource) return true;
  const nextSurface = normalizeTokenLower(next);
  // A selected indication and complete medication cap end before a sequence.
  return isPunctuation(nextSurface) || coordinationConnectorKind(next.original) !== "unknown" ||
    predicateScope === "prn" && ACTION_SEQUENCE_MARKERS.has(nextSurface);
}

function frequencyRangeConnector(token: Token | undefined): boolean {
  if (!token) return false;
  const lower = normalizeTokenLower(token);
  return RANGE_CONNECTORS.has(lower) || FREQUENCY_ALTERNATIVE_CONNECTORS.has(lower);
}

/** A complete frequency range owns its low cardinal before scalar count rules. */
function separatedFrequencyRangeAt(
  context: QuantityLexicalContext, start: number, low: number, lowIsSimple: boolean
): CadenceNominal | undefined {
  if (!quantityTokenAvailable(context, start + 1) || !quantityTokenAvailable(context, start + 2)) return undefined;
  const highToken = context.tokens[start + 2];
  const high = frequencyCardinalValue(highToken);
  if (high === undefined || high <= 0 || high < low) return undefined;

  let cursor = start + 3;
  const timesToken = context.tokens[cursor];
  if (
    timesToken &&
    quantityTokenAvailable(context, cursor) &&
    FREQUENCY_TIMES_WORDS.has(normalizeTokenLower(timesToken))
  ) {
    cursor += 1;
  } else if (!lowIsSimple || !(normalizeTokenLower(highToken) in FREQUENCY_SIMPLE_WORDS)) {
    return undefined;
  }

  const next = context.tokens[cursor];
  if (!next) return undefined;
  const lower = normalizeTokenLower(next);
  if (EVERY_INTERVAL_TOKENS.has(lower) || FREQUENCY_CONNECTOR_WORDS.has(lower)) {
    const interval = countedIntervalAt(context, cursor);
    if (interval?.unresolved) return interval;
    if (interval) return {
      end: interval.end,
      schedule: withCountedCadence(interval.schedule, low, high),
      rule: "hpsg.lex.schedule.separatedFrequencyRange",
      score: 22 + interval.score
    };
    if (EVERY_INTERVAL_TOKENS.has(lower)) return undefined;
  }

  const unitIndex = SCHEDULE_UNIT_SEPARATOR_TOKENS.has(lower) || FREQUENCY_CONNECTOR_WORDS.has(lower)
    ? cursor + 1 : cursor;
  if (!quantityTokenAvailable(context, unitIndex)) return undefined;
  const schedule = singleUnitCadence(normalizeTokenLower(context.tokens[unitIndex]));
  return schedule ? {
    end: unitIndex + 1,
    schedule: withCountedCadence(schedule, low, high),
    rule: "hpsg.lex.schedule.separatedFrequencyRange",
    score: 22
  } : undefined;
}

const DISTRIBUTIVE_SINGLE_DOSE_KINDS = new Set([
  "counted_presentation",
  "device_actuation",
  "product_specific_amount"
]);

/**
 * A distributive cadence followed directly by a discrete unit licenses an
 * elided cardinal one: Thai `วันละเม็ด` => one tablet daily. This is narrower
 * than globally treating every bare unit as one dose.
 */
export function cadenceFirstImplicitSingleDoseRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.cadenceFirstImplicitSingleDose", (context, start) => {
    const cadence = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!cadence) return [];
    const periodUnit = mapFrequencyAdverb(normalizeTokenLower(cadence));
    if (!periodUnit) return [];
    const unitToken = context.tokens[start + 1];
    if (!unitToken || context.state.consumed.has(unitToken.index)) return [];
    const unit = normalizeUnit(normalizeTokenLower(unitToken), context.options);
    if (!unit || !DISTRIBUTIVE_SINGLE_DOSE_KINDS.has(getDoseUnitKind(unit) ?? "")) return [];
    const normalizedPeriod = normalizePeriodValue(1, periodUnit);
    return [lexicalSign({
      type: "schedule-sign",
      rule: "hpsg.lex.schedule.cadenceFirstImplicitSingleDose",
      tokens: [cadence, unitToken],
      synsem: {
        head: {
          dose: { value: 1, unit },
          schedule: {
            frequency: 1,
            period: normalizedPeriod.value,
            periodUnit: normalizedPeriod.unit
          }
        },
        valence: {},
        cont: { clauseKind: "administration" }
      },
      score: 20
    })];
  });
}

/**
 * Parses languages and clinical shorthand that place the cadence adverb before
 * the count, e.g. `daily 2 times`. Thai `วันละ 2 ครั้ง` is normalized by the
 * locale lexer to exactly this feature sequence, without pretending Thai has
 * English word order.
 */
function cadenceFirstFrequencyAt(context: QuantityLexicalContext, start: number): CadenceNominal | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const periodUnit = mapFrequencyAdverb(normalizeTokenLower(context.tokens[start]));
  if (!periodUnit || !quantityTokenAvailable(context, start + 1) ||
      !quantityTokenAvailable(context, start + 2)) return undefined;
  const count = context.tokens[start + 1];
  const marker = context.tokens[start + 2];
  const rangeRule = "hpsg.lex.schedule.cadenceFirstFrequencyRange";
  if (frequencyRangeConnector(marker) && quantityTokenAvailable(context, start + 3) &&
      quantityTokenAvailable(context, start + 4) &&
      FREQUENCY_TIMES_WORDS.has(normalizeTokenLower(context.tokens[start + 4]))) {
    const low = frequencyCardinalValue(count);
    const high = frequencyCardinalValue(context.tokens[start + 3]);
    if (low !== undefined && high !== undefined && high > 0 && high >= low)
      return {
        end: start + 5, rule: rangeRule, score: 22,
        schedule: { frequency: low, frequencyMax: high, period: 1, periodUnit }
      };
  }
  if (!FREQUENCY_TIMES_WORDS.has(normalizeTokenLower(marker))) return undefined;
  const range = count.kind === LexKind.NumberRange ? parseNumericRange(normalizeTokenLower(count)) : undefined;
  if (range) {
    if (range.low < 0 || range.high <= 0 || range.high < range.low) return undefined;
    return {
      end: start + 3, rule: rangeRule, score: 15,
      schedule: {
        frequency: range.low, frequencyMax: range.high, period: 1, periodUnit,
        timingCode: range.low === range.high && range.low > 0 && periodUnit === FhirPeriodUnit.Day
          ? timingCodeForDailyFrequency(range.low) : undefined
      }
    };
  }
  const frequency = exactCountCardinalValue(count);
  if (frequency === undefined) return undefined;
  return {
    end: start + 3, rule: "hpsg.lex.schedule.cadenceFirstFrequency", score: 13,
    schedule: {
      frequency, period: 1, periodUnit,
      timingCode: periodUnit === FhirPeriodUnit.Day ? timingCodeForDailyFrequency(frequency) : undefined
    }
  };
}

export function cadenceFirstFrequencyRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.cadenceFirstFrequency", (context, start) =>
    cadenceSigns(context.tokens, start, cadenceFirstFrequencyAt(context, start)));
}

export function singleOccurrencePhraseRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.singleOccurrencePhrase", (context, start) => {
    if (!quantityTokenAvailable(context, start)) return [];
    const firstLower = normalizeTokenLower(context.tokens[start]);
    for (const phrase of SINGLE_OCCURRENCE_PHRASES) {
      if (firstLower !== phrase[0]) continue;
      const tokens = tokensAvailable(context, start, phrase.length);
      if (!tokens) continue;
      let matches = true;
      for (let index = 0; index < phrase.length; index += 1) {
        if (normalizeTokenLower(tokens[index]) !== phrase[index]) {
          matches = false;
          break;
        }
      }
      if (!matches) continue;
      return [lexicalSign({
        type: "schedule-sign",
        rule: "hpsg.lex.schedule.singleOccurrencePhrase",
        tokens,
        synsem: {
          head: { schedule: { count: 1 } },
          valence: {},
          cont: { clauseKind: "administration" }
        },
        score: 20 + tokens.length
      })];
    }
    return [];
  });
}

function singleUnitCadence(surface: string): HpsgScheduleFeature | undefined {
  // A list introducer can close the cadence immediately before its positions.
  if (surface.endsWith(":")) surface = surface.slice(0, -1);
  const unit = mapFrequencyAdverb(surface) ?? mapIntervalUnit(surface);
  if (!unit) return undefined;
  const period = normalizePeriodValue(1, unit);
  const when = DAYPART_INTERVAL_TOKENS.get(surface);
  return { period: period.value, periodUnit: period.unit, ...(when ? { when: [when] } : {}) };
}

function withCountedCadence(
  cadence: HpsgScheduleFeature, frequency: number, frequencyMax?: number
): HpsgScheduleFeature {
  return {
    ...cadence, frequency, frequencyMax,
    // Interval defaults describe one administration per interval. The
    // authored count licenses its own code when it is an exact daily count.
    timingCode: frequencyMax === undefined && cadence.periodMax === undefined &&
      cadence.period === 1 && cadence.periodUnit === FhirPeriodUnit.Day
      ? timingCodeForDailyFrequency(frequency) : undefined
  };
}

/** Resolve the complete registered event within the counted cadence's bounds. */
function eventComplementAt(context: QuantityLexicalContext, start: number):
  { end: number; when: EventTiming } | undefined {
  const { parts } = eventExpressionPartsAt(context, start);
  // Keep this cadence's existing article admission while sharing event meaning.
  if (!parts.length || INSTRUCTION_NOMINAL_ARTICLES.has(parts[0]) && !EVENT_ARTICLE_TOKENS.has(parts[0]))
    return undefined;
  const event = resolveEventTimingExpression(parts);
  return event ? { end: start + event.length, when: event.timing } : undefined;
}

function genericMealCount(when: EventTiming): boolean {
  return when === EventTiming.Meal || when === EventTiming["Before Meal"] || when === EventTiming["After Meal"];
}

function countedIntervalAt(context: QuantityLexicalContext, start: number): CadenceNominal | undefined {
  // A complete registered event nominal precedes a shorter interval spelling.
  const alternate = alternateEventCadenceAt(context, start);
  const qualifiedEnd = qualifiedMealStateNominalEnd(context.tokens, start + 1, context.options);
  if (qualifiedEnd !== undefined) {
    for (let index = start + 1; index < qualifiedEnd; index++) if (!quantityTokenAvailable(context, index)) return undefined;
    return { end: qualifiedEnd, unresolved: true, schedule: {}, rule: "hpsg.lex.schedule.frequency", score: 0 };
  }
  const interval = alternate && "unresolved" in alternate
    ? alternate : separatedIntervalAt(context, start) ?? alternate;
  if (interval) {
    if ("unresolved" in interval) return {
      end: interval.end, unresolved: true, schedule: {},
      rule: "hpsg.lex.instruction.alternateEventCadence", score: 0
    };
    // Keep the interval's period while completing its registered event daughter.
    const event = interval.schedule.when?.length === 1 && quantityTokenAvailable(context, interval.end)
      ? eventComplementAt(context, interval.end - 1) : undefined;
    return event && event.end > interval.end ? {
      ...interval, end: event.end,
      schedule: { ...interval.schedule, when: [event.when] }
    } : interval;
  }
  const days = weekdayNominalAt(context, start + 1);
  if (days && !days.alternative) return {
    end: days.end, schedule: { period: 1, periodUnit: days.dayOfWeek.length === 1
      ? FhirPeriodUnit.Week : FhirPeriodUnit.Day, dayOfWeek: days.dayOfWeek },
    rule: "hpsg.lex.schedule.distributiveWeekday", score: 16
  };
  const event = eventComplementAt(context, start + 1);
  if (!event || event.when === EventTiming.Immediate) return undefined;
  // A generic meal can have several configured positions per day. The
  // selected count applies to each meal, not to an invented daily interval.
  if (genericMealCount(event.when)) return {
    end: event.end, unresolved: true, schedule: {}, rule: "hpsg.lex.schedule.frequency", score: 0
  };
  return {
    end: event.end, schedule: { period: 1, periodUnit: FhirPeriodUnit.Day, when: [event.when] },
    rule: "hpsg.lex.schedule.eventPhrase.preposition", score: 14 + event.end - start
  };
}

/** A complete count selects a cadence daughter or denotes the course count.
 * Action boundaries share this reading without allocating a chart sign. */
export function countFrequencyNominalAt(context: QuantityLexicalContext, start: number): CadenceNominal | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const token = context.tokens[start];
  const lower = normalizeTokenLower(token);
  // The cardinal in "every four hours" is the interval quantity.
  const previous = context.tokens[start - 1];
  const following = context.tokens[start + 1];
  if (previous && EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(previous)) &&
      following && mapIntervalUnit(normalizeTokenLower(following)) &&
      (FREQUENCY_NUMBER_WORDS[lower] !== undefined || token.kind === LexKind.Number)) return undefined;

  const simple = FREQUENCY_SIMPLE_WORDS[lower];
  const frequencyRange = token.kind === LexKind.NumberRange ? parseNumericRange(lower) : undefined;
  const value = simple ?? FREQUENCY_NUMBER_WORDS[lower] ??
    (token.kind === LexKind.Number ? token.value : frequencyRange?.low);
  const valueMax = frequencyRange?.high;
  if (value === undefined || value < 0 ||
      (valueMax !== undefined && (valueMax <= 0 || valueMax < value))) return undefined;

  if (valueMax === undefined && frequencyRangeConnector(following)) {
    const range = separatedFrequencyRangeAt(context, start, value, simple !== undefined);
    if (range) return range;
  }
  if (value === 0 && valueMax === undefined) return undefined;

  let cursor = start + 1;
  let sawCue = simple !== undefined, perEvent = false;
  let cadence: HpsgScheduleFeature | undefined;
  let countedIntervalStart: number | undefined;
  let score = 10;
  while (quantityTokenAvailable(context, cursor)) {
    const surface = normalizeTokenLower(context.tokens[cursor]);
    if (SCHEDULE_UNIT_SEPARATOR_TOKENS.has(surface) && quantityTokenAvailable(context, cursor + 1)) {
      cadence = singleUnitCadence(normalizeTokenLower(context.tokens[cursor + 1]));
      if (cadence) cursor += 2;
      break;
    }
    if (EVERY_INTERVAL_TOKENS.has(surface)) {
      const interval = countedIntervalAt(context, cursor);
      if (interval) {
        if (interval.unresolved) return interval;
        // The complete "once EVERY N unit" already carries the same exact
        // interval. Alternatives with a different scope or lexical meaning
        // still enter the chart.
        if (simple === 1 && interval.rule === "hpsg.lex.schedule.separatedInterval") countedIntervalStart = cursor;
        cursor = interval.end;
        cadence = interval.schedule;
        score += interval.score;
        break;
      }
      // EVERY requires a complete complement. The count alone cannot
      // assign a daily cadence to its unfinished interval.
      return undefined;
    } else if (!FREQUENCY_TIMES_WORDS.has(surface) && !FREQUENCY_CONNECTOR_WORDS.has(surface)) {
      const event = sawCue ? EVENT_TIMING_TOKENS[surface] : undefined;
      if (event && event !== EventTiming.Immediate) {
        const qualifiedEnd = qualifiedMealStateNominalEnd(context.tokens, cursor, context.options);
        if (qualifiedEnd !== undefined) {
          for (let index = cursor; index < qualifiedEnd; index++) if (!quantityTokenAvailable(context, index)) return undefined;
          return { end: qualifiedEnd, unresolved: true, schedule: {}, rule: "hpsg.lex.schedule.frequency", score: 0 };
        }
        const complete = resolveEventTimingExpression(eventExpressionPartsAt(context, cursor).parts);
        const when = complete?.timing ?? event;
        cursor += complete?.length ?? 1;
        if (perEvent && genericMealCount(when))
          return { end: cursor, unresolved: true, schedule: {}, rule: "hpsg.lex.schedule.frequency", score: 0 };
        cadence = { period: 1, periodUnit: FhirPeriodUnit.Day, when: [when] };
        break;
      } else if (!sawCue && surface === "hourly") {
        // "4 hourly" is the clinical "every 4 hours", not four doses an hour.
        return {
          end: cursor + 1, rule: "hpsg.lex.schedule.separatedInterval", score,
          schedule: { period: value, ...(valueMax === undefined ? {} : { periodMax: valueMax }),
            periodUnit: FhirPeriodUnit.Hour }
        };
      } else if (sawCue || mapFrequencyAdverb(surface)) {
        // A bare cardinal before a unit measures it ("four hours before");
        // only a times cue or an adverb such as "daily" makes it a count.
        cadence = singleUnitCadence(surface);
      }
      if (cadence) cursor += 1;
      break;
    }
    if (FREQUENCY_CONNECTOR_WORDS.has(surface)) perEvent = true;
    sawCue = true;
    cursor += 1;
  }
  if (!cadence) {
    if (valueMax !== undefined || !sawCue) return undefined;
    if (simple !== undefined && cursor > start + 1) cadence = { period: 1, periodUnit: FhirPeriodUnit.Day };
    else return { end: cursor, schedule: { count: value }, rule: "hpsg.lex.schedule.singleOccurrence", score };
  }
  return {
    end: cursor, schedule: withCountedCadence(cadence, value, valueMax),
    rule: "hpsg.lex.schedule.frequency", score, countedIntervalStart
  };
}

/** Reuse the provider's annotated abbreviation while keeping exact compact
 * spellings available to consumers of raw (unannotated) action tokens. */
export function timingAbbreviationAt(token: Token, lower: string) {
  return TIMING_ABBREVIATIONS[lower] ??
    (lower.includes(".") ? TIMING_ABBREVIATIONS[lower.replace(/\./g, "")] : undefined) ??
    token.annotations?.timingAbbreviation;
}

/** Complete recurrence morphology shared with action-valence boundaries. */
export function cadenceNominalEnd(context: QuantityLexicalContext, start: number): number | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const lower = normalizeTokenLower(context.tokens[start]);
  const cadenceFirst = cadenceFirstFrequencyAt(context, start);
  if (cadenceFirst) return cadenceFirst.end;
  const count = countFrequencyNominalAt(context, start);
  if (count?.unresolved || count?.schedule.period !== undefined && count.schedule.periodUnit) return count.end;
  const descriptor = timingAbbreviationAt(context.tokens[start], lower);
  if (descriptor?.period !== undefined && descriptor.periodUnit || WORD_FREQUENCIES[lower]) return start + 1;
  const every = EVERY_INTERVAL_TOKENS.has(lower);
  const interval = every ? separatedIntervalAt(context, start) : compactCadenceAt(context, start);
  const alternate = alternateEventCadenceAt(context, start);
  const end = alternate && (!interval || alternate.end > interval.end) ? alternate.end : interval?.end;
  if (every) {
    const qualified = longerMealCadenceEnd(context, start, end);
    if (qualified !== undefined) return qualified;
  }
  if (end !== undefined) return end;
  const weekday = weekdayNominalAt(context, start);
  if (weekday) return weekday.end;
  const event = every ? eventTimingNominalAt(context, start + 1) : undefined;
  return event ? start + 1 + event.event.length : undefined;
}

export function countFrequencyRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.frequency", (context, start) => {
    const nominal = independentCountFrequencyAt(context, start);
    return nominal?.unresolved ? [authoredEventOffset(
      context, context.tokens.slice(start, nominal.end), nominal.rule, true)]
      : cadenceSigns(context.tokens, start, nominal);
  });
}

function independentCountFrequencyAt(context: HpsgClauseContext, start: number): CadenceNominal | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  // Multiplication and relative-interval constituents retain their ownership.
  if (context.tokens[start].kind === LexKind.Number && separatedDoseFrequencyAt(context, start)) return undefined;
  const nominal = countFrequencyNominalAt(context, start);
  return nominal && !precedingLeadingRelativeAdministrationInterval(context, start) ? nominal : undefined;
}

const RECURRING_TIMING_RULE = timingLexicalRule();
const RECURRING_EVENT_RULE = eventTimingPhraseRule();

/** A complete standalone cadence between two independently owned constituents. */
export function recurrenceFillsSpan(context: HpsgClauseContext, start: number, end: number): boolean {
  const bounded = { ...context, limit: end };
  if (cadenceFirstFrequencyAt(bounded, start)?.end === end ||
      (!context.clinicalCache.ownedScheduleDaughterStarts?.has(start) && separatedIntervalAt(bounded, start)?.end === end) ||
      compactCadenceAt(bounded, start)?.end === end) return true;

  // The general timing rule owns weekday and ordinal recurrence alongside
  // event-only and discourse readings. Only recurrence can bridge this span.
  const last = context.tokens[end - 1];
  if (RECURRING_TIMING_RULE.match(bounded, start).some(sign =>
    sign.synsem.head.schedule?.periodUnit !== undefined && sign.tokens[sign.tokens.length - 1] === last
  )) return true;

  // EVERY can select a weekday or an event. Require the complete daughter
  // in either case so a bare event or a following direction cannot bridge.
  if (context.tokens[start] && EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(context.tokens[start]))) {
    if (weekdayNominalAt(bounded, start)?.end === end) return true;
    if (start + 2 < end && ALTERNATE_INTERVAL_QUANTITIES.has(normalizeTokenLower(context.tokens[start + 1])) &&
        weekdayNominalAt(bounded, start + 2)?.end === end) return true;
    if (RECURRING_EVENT_RULE.match(bounded, start).some(sign =>
      sign.synsem.head.schedule?.periodUnit !== undefined && sign.tokens[sign.tokens.length - 1] === last
    )) return true;
  }
  const count = independentCountFrequencyAt(bounded, start);
  return count?.end === end && count.schedule.periodUnit !== undefined;
}

const ALTERNATE_EVENT_CADENCE_FIRST_TOKENS = new Set(
  ALTERNATE_EVENT_CADENCES.map((definition) => definition.parts[0]).filter(Boolean)
);

function alternateEventCadenceAt(
  context: QuantityLexicalContext, start: number
): CadenceNominal | { end: number; unresolved: true } | undefined {
  const first = context.tokens[start];
  if (!first || !ALTERNATE_EVENT_CADENCE_FIRST_TOKENS.has(normalizeTokenLower(first))) return undefined;
  for (const definition of ALTERNATE_EVENT_CADENCES) {
    const end = start + definition.parts.length;
    const eventOffset = definition.parts.length - 1;
    const selectsEvent = EVERY_INTERVAL_TOKENS.has(definition.parts[0]);
    if (!definition.parts.every((part, offset) => (selectsEvent && offset === eventOffset) ||
        quantityTokenAvailable(context, start + offset) &&
        normalizeTokenLower(context.tokens[start + offset]) === part)) continue;
    // A registered recurrence prefix selects the complete registered event.
    // Other registered templates retain their exact lexical admission.
    // A complete selected meal nominal owns the cadence before a stock
    // event prefix can supply a definite alternate-day anchor.
    const nominalEnd = selectsEvent
      ? qualifiedMealStateNominalEnd(context.tokens, start + eventOffset, context.options) : undefined;
    if (nominalEnd !== undefined) {
      for (let index = start + eventOffset; index < nominalEnd; index++)
        if (!quantityTokenAvailable(context, index)) return undefined;
      return { end: nominalEnd, unresolved: true };
    }
    const event = selectsEvent ? eventComplementAt(context, start + eventOffset) : undefined;
    if (selectsEvent && (!event || event.when === EventTiming.Immediate)) continue;
    // An unspecified meal can occur several times per day. Alternating its
    // occurrences does not license the day interval of a named daily event.
    if (event && (event.when === EventTiming.Meal || event.when === EventTiming["Before Meal"] ||
        event.when === EventTiming["After Meal"])) return { end: event.end, unresolved: true };
    const periodUnit = mapIntervalUnit(definition.periodUnit);
    if (!periodUnit) continue;
    return {
      end: event?.end ?? end, rule: "hpsg.lex.schedule.alternateEventCadence",
      schedule: { period: definition.period, periodUnit, when: [event?.when ?? definition.when] },
      score: 24 + definition.parts.length
    };
  }
  return undefined;
}

export function alternateEventCadenceRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.alternateEventCadence", (context, start) => {
    const cadence = alternateEventCadenceAt(context, start);
    if (cadence && "unresolved" in cadence) return [authoredEventOffset(
      context, context.tokens.slice(start, cadence.end), "hpsg.lex.instruction.alternateEventCadence", true)];
    return cadenceSigns(context.tokens, start, cadence);
  });
}

function shiftCalendarIsoDate(value: string, days: number): string | undefined {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/u);
  if (!match) return undefined;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return undefined;
  date.setUTCDate(date.getUTCDate() + days);
  const year = String(date.getUTCFullYear());
  const monthValue = String(date.getUTCMonth() + 1);
  const dayValue = String(date.getUTCDate());
  const month = monthValue.length < 2 ? `0${monthValue}` : monthValue;
  const day = dayValue.length < 2 ? `0${dayValue}` : dayValue;
  return `${year}-${month}-${day}`;
}

export function calendarDateListRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.calendarDateList", (context, start) => {
    const first = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!first) return [];
    const match = context.dateSpans.find((span) => span.start === first.sourceStart);
    if (!match || match.unresolved || !match.events.length) return [];

    const members: Token[] = [];
    for (let cursor = start; cursor < context.limit; cursor += 1) {
      const token = context.tokens[cursor];
      if (!token || context.state.consumed.has(token.index)) break;
      if (token.sourceStart >= match.end) break;
      members.push(token);
    }
    if (!members.length || members[members.length - 1].sourceEnd > match.end) return [];

    let schedule: HpsgScheduleFeature | undefined;
    if (match.relation === "event") {
      schedule = { calendarEvents: match.events };
    } else {
      const event = match.events.length === 1 ? match.events[0] : undefined;
      if (!event) return [];
      if (match.relation === "start-inclusive") {
        schedule = { boundsStart: event.isoDate };
      } else if (match.relation === "start-exclusive") {
        const start = shiftCalendarIsoDate(event.isoDate, 1);
        if (!start) return [];
        schedule = { boundsStart: start };
      } else if (match.relation === "end-inclusive") {
        schedule = { boundsEnd: event.isoDate };
      } else if (match.relation === "end-exclusive") {
        const end = shiftCalendarIsoDate(event.isoDate, -1);
        if (!end) return [];
        schedule = { boundsEnd: end };
      }
    }
    if (!schedule) return [];
    // Calendar constituent itself owns the exact typed source span. Generic
    // HPSG projection can retain this provenance without a rule-name switch.
    schedule.sourceRanges = [{ start: match.start, end: match.end }];

    return [lexicalSign({
      type: "schedule-sign",
      rule: "hpsg.lex.schedule.calendarDateList",
      tokens: members,
      synsem: {
        head: { schedule },
        valence: {},
        cont: { clauseKind: "administration" }
      },
      score: 36 + members.length
    })];
  });
}

export function timingLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.timing", (context, start) => {
    const monthlyOrdinal = monthlyOrdinalWeekdaySign(context, start);
    if (monthlyOrdinal) return [monthlyOrdinal];
    const token = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!token) {
      return [];
    }
    const lower = normalizeTokenLower(token);
    if (PROVISIONAL_TIMING_LEADS.has(lower)) {
      const length = timingSequenceLength(context, start, PROVISIONAL_TIMING_SEQUENCES);
      if (length) {
        const tokens = context.tokens.slice(start, start + length);
        const range = rangeFromTokens(tokens)!;
        // This is a known qualification of the schedule. The provisional
        // cadence already renders its own cue, so it is not a second instruction.
        return [lexicalSign({
          type: "schedule-sign", rule: "hpsg.lex.schedule.provisionalTiming", tokens,
          synsem: {
            head: { schedule: { sourceRanges: [range] } }, valence: {},
            cont: { clauseKind: "administration",
              clinicalAdjunct: { unresolvedTiming: true, localRanges: [range], evidence: [] } }
          }, score: 52 + length
        })];
      }
    }
    // A postposed discourse adjunct can restate a transition already licensed
    // by the regimen sequence construction ("then ... afterwards"). It owns
    // its source token as a typed temporal adjunct, without creating another
    // dosage, phase, event clock, or patient instruction. Never claim a token
    // inside a procedural action (e.g. "rinse mouth afterwards").
    if (TRAILING_PHASE_RELATION_ADVERBS.has(lower) && start > 0 &&
        !context.tokens.slice(start + 1, context.limit).some(next => !isPunctuation(normalizeTokenLower(next))) &&
        !getProceduralFrames(context).some(frame =>
          frame.span.start <= token.sourceStart && token.sourceEnd <= frame.span.end &&
          sourceRangeAttachmentClass(context, frame.span.start, frame.span.end) === "procedure")) {
      return [lexicalSign({
        type: "schedule-sign", rule: "hpsg.lex.schedule.trailing-phase-relation",
        tokens: [token],
        synsem: {
          head: { schedule: { sourceRanges: [{ start: token.sourceStart, end: token.sourceEnd }] } },
          valence: {}, cont: { clauseKind: "administration" }
        },
        score: 31
      })];
    }
    for (const parts of TIMING_ANAPHORA_PHRASES) {
      if (parts[0] !== lower) continue;
      const members = tokensAvailable(context, start, parts.length);
      if (!members || members.some((member, index) =>
        normalizeTokenLower(member) !== parts[index])) continue;
      const continuation = context.tokens[start + parts.length];
      const extended = continuation && !context.state.consumed.has(continuation.index) &&
        lexicalClasses.openEndedContinuationTokens.indexOf(normalizeTokenLower(continuation)) >= 0
        ? [...members, continuation] : members;
      // Only a complete registered time nominal supplies localized wording.
      // Its anaphoric schedule fact and source range remain unchanged.
      let timeReference;
      if (extended === members) for (let index = 0; index < parts.length; index++) {
        const concept = resolveMedicationInstructionConcept(parts.slice(index).join(" "), context.options);
        if (concept?.role !== AdviceArgumentRole.Time) continue;
        timeReference = argumentFromConceptDefinition(concept,
          context.state.input.slice(members[index].sourceStart, members[members.length - 1].sourceEnd));
        break;
      }
      return [lexicalSign({
        type: "schedule-sign",
        rule: "hpsg.lex.schedule.previousTimingReference",
        tokens: extended,
        synsem: {
          head: { schedule: { timingReference: "previous" } },
          valence: { instructions: [{
            text: context.state.input.slice(extended[0].sourceStart, extended[extended.length - 1].sourceEnd),
            ...(timeReference ? { coding: timeReference.coding, i18n: timeReference.i18n } : {}),
            evidence: [{ rule: "hpsg.lex.schedule.previousTimingReference",
              spans: [{ start: extended[0].sourceStart, end: extended[extended.length - 1].sourceEnd,
                text: context.state.input.slice(extended[0].sourceStart, extended[extended.length - 1].sourceEnd) }],
              scheduleFields: ["timingReference"] }]
          }] }, cont: { clauseKind: "administration" }
        },
        score: 32 + members.length
      })];
    }
    const descriptor = timingAbbreviationAt(token, lower);
    const followingCount = context.tokens[start + 1];
    const followingTimes = context.tokens[start + 2];
    const beginsCadenceFirstFrequency = Boolean(
      mapFrequencyAdverb(lower) &&
      exactCountCardinalValue(followingCount) !== undefined &&
      followingTimes &&
      FREQUENCY_TIMES_WORDS.has(normalizeTokenLower(followingTimes))
    );
    if (descriptor && !beginsCadenceFirstFrequency) {
      return [
        lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.timingAbbreviation",
          tokens: [token],
          synsem: {
            head: {
              schedule: {
                timingCode: descriptor.code,
                frequency: descriptor.frequency,
                frequencyMax: descriptor.frequencyMax,
                period: descriptor.period,
                periodMax: descriptor.periodMax,
                periodUnit: descriptor.periodUnit,
                when: descriptor.when ? descriptor.when.slice() : undefined
              }
            },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          warnings: descriptor.discouraged
            ? [`Avoid ambiguous timing abbreviation ${descriptor.discouraged}.`]
            : undefined,
          score: 8
        })
      ];
    }
    const weeklyWeekday = weeklyWeekdayFromSurface(lower);
    if (weeklyWeekday) {
      return [
        lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.weekdayRecurrence",
          tokens: [token],
          synsem: {
            head: {
              schedule: {
                frequency: 1,
                period: 1,
                periodUnit: FhirPeriodUnit.Week,
                dayOfWeek: [weeklyWeekday]
              }
            },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          scheduleDefault: "weekday-recurrence",
          score: 18
        })
      ];
    }
    const wordFrequency = WORD_FREQUENCIES[lower];
    if (wordFrequency) {
      // The complete counted cadence owns its count and timing code.
      // A second, shorter reading could let the bare interval bind again.
      if (beginsCadenceFirstFrequency ||
          (wordFrequency.frequency > 1 && independentCountFrequencyAt(context, start)?.schedule.timingCode)) {
        return [];
      }
      return [
        lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.wordFrequency",
          scheduleDefault: !token.explicitFrequency && wordFrequency.frequency === 1 && wordFrequency.periodUnit === FhirPeriodUnit.Day
            ? "daily-frequency" : undefined,
          tokens: [token],
          synsem: {
            head: {
              schedule: {
                frequency: wordFrequency.frequency,
                period: 1,
                periodUnit: wordFrequency.periodUnit
              }
            },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: 7
        })
      ];
    }
    const when = EVENT_TIMING_TOKENS[lower];
    if (when) {
      const preceding = context.tokens[start - 1];
      const governor = preceding && EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(preceding))
        ? context.tokens[start - 2] : preceding;
      // A registered end governor owns its named event; the endpoint cannot
      // also contribute a recurring administration anchor.
      if (governor && RELATIVE_TIME_END_LEADS.has(normalizeTokenLower(governor)) ||
          isEndBoundDaypartAt(context.tokens, start) ||
          isNegatedEventComplement(context.tokens, start, context.state.consumed, context.options, context.state.input) ||
          qualifiedEventAdviceAt(context, start)) return [];
      // The same immediate lexeme cannot simultaneously schedule the whole
      // medication STAT and modify an explicit relative event. A typed
      // before/after + event daughter owns that atom compositionally.
      if (when === EventTiming.Immediate) {
        const relationToken = context.tokens[start + 1];
        if (relationToken &&
            mealRelationFromToken(normalizeTokenLower(relationToken)) &&
            (resolveEventTimingExpression(eventExpressionPartsAt(context, start + 2).parts) ||
              qualifiedMealStateNominalEnd(context.tokens, start + 2, context.options, context.state.input) !== undefined)) {
          return [];
        }
      }
      if (sourceRangeAttachmentClass(context, token.sourceStart, token.sourceEnd) === "procedure") {
        return [];
      }
      return [
        lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.eventTiming",
          tokens: [token],
          synsem: {
            head: { schedule: { when: [when] } },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: 6
        })
      ];
    }
    const days = getDayOfWeekMeaning(token);
    if (days) {
      return [
        lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.dayOfWeek",
          tokens: [token],
          synsem: {
            head: { schedule: { dayOfWeek: days } },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: 6
        })
      ];
    }
    return [];
  });
}

function mealTimingForRelation(
  relation: "before" | "after" | "with",
  meal: EventTiming
): EventTiming | undefined {
  return MEAL_TIMING_BY_RELATION.get(relation)?.get(meal);
}

/** The same relation-selected event owns bare, immediate, and quantified
 * timing constituents. Sleep and wake keep their established lexical aliases. */
export function relatedEventTimingExpression(parts: readonly string[], relation: "before" | "after" | "with") {
  if (!EVENT_DISTRIBUTIVE_DETERMINERS.has(parts[0]))
    return eventTimingForRelation(resolveEventTimingExpression(parts), parts[0], relation);
  const event = eventTimingForRelation(resolveEventTimingExpression(parts, 1), undefined, relation);
  return event && { timing: event.timing, length: event.length + 1 };
}

function eventTimingForRelation(
  resolved: EventTimingExpression | undefined,
  lead: string | undefined,
  relation: "before" | "after" | "with"
): EventTimingExpression | undefined {
  const timing = resolved && mealTimingForRelation(relation, resolved.timing);
  if (timing) return { timing, length: resolved!.length };
  if (relation === "before" && SLEEP_EVENT_ALIASES.has(lead ?? ""))
    return { timing: EventTiming["Before Sleep"], length: 1 };
  if (relation === "after" && WAKE_EVENT_ALIASES.has(lead ?? ""))
    return { timing: EventTiming.Wake, length: 1 };
  return undefined;
}

function mealRelationFromToken(lower: string): "before" | "after" | "with" | undefined {
  return MEAL_RELATION_BY_TOKEN.get(lower);
}



interface QualifiedEventAdvice {
  start: number;
  end: number;
  frame?: AdviceFrame;
  alternative?: true;
  measuredAlternative?: { left: EventTiming[]; right: EventTiming[]; quantity: EventOffsetQuantity };
  eventAlternatives?: NonNullable<HpsgScheduleFeature["eventAlternatives"]>;
  registeredInstruction?: CanonicalAdditionalInstructionExpr;
}

interface QualifiedEventAdviceMember {
  nominalStart: number;
  end: number;
  qualifiedNominal: boolean;
  substance: boolean;
  accompaniment: boolean;
  nominalEnd?: number;
}

function qualifiedEventAdviceHasGovernor(lower: string): boolean {
  return Boolean(mealRelationFromToken(lower) || EVENT_PREPOSITIONS.has(lower) ||
    resolveAdviceRelationSurface(lower) === AdviceRelation.Without);
}

/** First and later alternatives share the same bounded nominal selector.
 * A WITH substance is an accompanying nominal, not a definite meal event. */
function qualifiedEventAdviceMemberAt(
  context: HpsgClauseContext, start: number, accompaniment = false
): QualifiedEventAdviceMember | undefined {
  const lead = context.tokens[start];
  if (!lead) return undefined;
  const lower = normalizeTokenLower(lead), relation = mealRelationFromToken(lower);
  const memberStart = qualifiedEventAdviceHasGovernor(lower) ? start + 1 : start;
  const member = context.tokens[memberStart];
  if (!member) return undefined;
  const expression = eventExpressionPartsAt(context, memberStart);
  const event = relation ? relatedEventTimingExpression(expression.parts, relation) : resolveEventTimingExpression(expression.parts);
  const nominalEnd = qualifiedMealStateNominalEnd(context.tokens, memberStart, context.options, context.state.input);
  const accompanimentMember = relation === "with" || accompaniment && memberStart === start;
  let substanceEnd: number | undefined;
  if (accompanimentMember && !event && nominalEnd === undefined) {
    const limit = Math.min(context.limit, memberStart +
      medicationInstructionConceptSpanLimit(normalizeTokenLower(member), context.options));
    for (let next = limit; next > memberStart; next--) {
      const source = context.state.input.slice(member.sourceStart, context.tokens[next - 1].sourceEnd);
      const selected = resolveMedicationInstructionConcept(source, context.options) ??
        resolveMedicationInstructionConcept(context.tokens.slice(memberStart, next).map(normalizeTokenLower).join(" "), context.options);
      if (!selected) continue;
      if (selected.role === AdviceArgumentRole.Substance) substanceEnd = next;
      break;
    }
  }
  const end = nominalEnd ?? (event ? memberStart + event.length : substanceEnd);
  return end === undefined ? undefined : {
    nominalStart: memberStart, end, qualifiedNominal: nominalEnd !== undefined || substanceEnd !== undefined,
    substance: substanceEnd !== undefined, accompaniment: accompanimentMember,
    ...(nominalEnd === undefined ? {} : { nominalEnd })
  };
}

/** A qualified nominal has no exact executable event. Its explicit alternative
 * therefore remains one authored timing constituent, including known daughters. */
function completeQualifiedEventAdvice(
  context: HpsgClauseContext, start: number, end: number, frame?: AdviceFrame,
  firstMember?: QualifiedEventAdviceMember
): QualifiedEventAdvice {
  const nominalEnd = end;
  let hasQualifiedNominal = firstMember?.qualifiedNominal ?? true;
  let substanceAlternative = firstMember?.substance ?? false;
  const accompaniment = mealRelationFromToken(normalizeTokenLower(context.tokens[start])) === "with";
  let sameAccompaniment = accompaniment && firstMember?.end === end && firstMember.accompaniment;
  let selectedMembers: Array<{ start: number; end: number; connector: string }> | undefined;
  while (end < context.limit && coordinationConnectorKind(normalizeTokenLower(context.tokens[end])) === "disjunction") {
    const member = qualifiedEventAdviceMemberAt(context, end + 1, accompaniment);
    if (!member || member.end > context.limit || !tokensAvailable(context, end, member.end - end)) break;
    hasQualifiedNominal ||= member.qualifiedNominal;
    substanceAlternative ||= member.substance;
    sameAccompaniment &&= member.accompaniment;
    if (sameAccompaniment) {
      selectedMembers ??= [{ start: firstMember!.nominalStart, end: nominalEnd, connector: "" }];
      selectedMembers.push({ start: member.nominalStart, end: member.end,
        connector: normalizeTokenLower(context.tokens[end]) });
    }
    end = member.end;
  }
  let registeredInstruction: CanonicalAdditionalInstructionExpr | undefined;
  if (substanceAlternative && end > nominalEnd) {
    const nominalStart = firstMember?.nominalStart ?? start + 1;
    const span = { start: context.tokens[start].sourceStart, end: context.tokens[end - 1].sourceEnd };
    const nominalText = context.state.input.slice(context.tokens[nominalStart].sourceStart, span.end);
    const selected = resolveMedicationInstructionConcept(nominalText, context.options) ??
      resolveMedicationInstructionConcept(context.tokens.slice(nominalStart, end).map(normalizeTokenLower).join(" "), context.options);
    const argument = selected ? argumentFromConceptDefinition(selected, nominalText)
      : coordinatedTypedArgumentFromParts(context.tokens, nominalStart, end, context.state.input, context.options,
          sameAccompaniment ? selectedMembers : undefined);
    if (argument?.role === AdviceArgumentRole.Substance) {
      const text = context.state.input.slice(span.start, span.end);
      const accompanimentFrame: AdviceFrame = {
        force: AdviceForce.Instruction,
        predicate: { lemma: "take", semanticClass: "administration" },
        args: [{ ...argument, relation: AdviceRelation.With,
          span: { start: context.tokens[nominalStart].sourceStart, end: span.end } }],
        relation: AdviceRelation.With, span, sourceText: text, sequenceIndex: 0
      };
      registeredInstruction = {
        text: realizeInstructionAction(accompanimentFrame, "en") || text,
        frames: [accompanimentFrame],
        evidence: [{ rule: "hpsg.lex.instruction.qualifiedNominal", lexicalCategory: "instruction",
          spans: [{ ...span, text }] }]
      };
    }
  }
  return { start, end, frame, ...(end > nominalEnd && hasQualifiedNominal ? { alternative: true as const } : {}),
    ...(registeredInstruction ? { registeredInstruction } : {}) };
}

/** Select a complete forward constituent without revisiting earlier alternatives. */
function qualifiedEventAdviceForwardAt(
  context: HpsgClauseContext, index: number, relation: ReturnType<typeof mealRelationFromToken>,
  member: QualifiedEventAdviceMember | undefined
): QualifiedEventAdvice | undefined {
  const last = context.tokens[index];
  // A registered relation alternative can share its single event nominal.
  // Its exact lexical owner precedes the executable right-hand event; all
  // other relation/event combinations retain the existing typed productions.
  if (relation && index + 3 < context.limit &&
      coordinationConnectorKind(normalizeTokenLower(context.tokens[index + 1])) === "disjunction") {
    const followingQuantity = eventOffsetQuantityAt(context, index + 2);
    const followingIndex = followingQuantity?.next ?? index + 2;
    const following = context.tokens[followingIndex];
    const followingRelation = following && mealRelationFromToken(normalizeTokenLower(following));
    if (followingRelation) {
      const nominalEnd = qualifiedMealStateNominalEnd(
        context.tokens, followingIndex + 1, context.options, context.state.input);
      const expression = eventExpressionPartsAt(context, followingIndex + 1);
      const event = nominalEnd === undefined ? resolveEventTimingExpression(expression.parts) : undefined;
      const end = nominalEnd ?? (event ? followingIndex + 1 + event.length : undefined);
      const tokens = end === undefined ? undefined : tokensAvailable(context, index, end - index);
      if (tokens?.length) {
        // A measured alternative shares this event nominal with the left
        // relation. Preserve the complete choice without selecting either
        // offset as a definite administration schedule.
        // Each relation selects the same complete event list, whether its
        // displacement is measured or unmeasured. A qualified daughter keeps
        // the whole shared list authored instead of releasing a bare event.
        const qualifiedEndAt = (start: number): number | undefined => {
          const end = qualifiedMealStateNominalEnd(
            context.tokens, start, context.options, context.state.input);
          return end !== undefined && tokensAvailable(context, start, end - start) ? end : undefined;
        };
        const left = relatedEventSpanAt(context, followingIndex + 1, relation, relation !== "with", 1, undefined, qualifiedEndAt, true);
        const right = !followingQuantity || followingRelation === "before" || followingRelation === "after"
          ? relatedEventSpanAt(context, followingIndex + 1, followingRelation, followingRelation !== "with", 1, undefined, qualifiedEndAt, true)
          : undefined;
        const shared = left && right && left.next === right.next;
        const executable = shared && !left.hasQualifiedNominal && !right.hasQualifiedNominal;
        const completeEnd = Math.max(end!, left?.next ?? end!, right?.next ?? end!);
        if (followingQuantity) {
          return { start: index, end: completeEnd, alternative: true,
            ...(executable ? { measuredAlternative: {
              left: left.timings, right: right.timings, quantity: followingQuantity
            } } : {}) };
        }
        const span = { start: last.sourceStart, end: context.tokens[completeEnd - 1].sourceEnd };
        const frames = getProceduralFrames(context);
        const frame = frames.find(candidate =>
          candidate.span.start <= span.start && span.end <= candidate.span.end);
        const action = frame && frameActionDefinition(frame, context.options);
        // Both relations select the same complete event daughter. The advice
        // registry can therefore select the existing alternative meaning
        // without requiring one authored ordering of those relations.
        const eventAlternative: readonly [EventTiming, EventTiming] | undefined =
          executable && left.timings.length === 1 && right.timings.length === 1
            ? [left.timings[0], right.timings[0]] : undefined;
        let route = action?.verbRouteHint;
        if (eventAlternative && frame && route) {
          const rule = routeLexicalRule();
          for (let i = 0; i < context.limit; i++) {
            const token = context.tokens[i];
            if (token.sourceStart < frame.span.start || token.sourceStart >= frame.span.end) continue;
            const explicit = rule.match(context, i).find(sign =>
              sign.tokens[sign.tokens.length - 1].sourceEnd <= frame.span.end)?.synsem.head.route;
            if (explicit) { route = explicit.code; break; }
          }
        }
        const registered = !frame || action
          ? resolveRegisteredAdditionalInstruction(
              context.state.input.slice(span.start, span.end), span, action, eventAlternative, route) : undefined;
        if (registered?.frames.length === 0) {
          const trailing = index > 0 && !/^[.!?;]$/u.test(context.tokens[index - 1].original);
          // A fronted pair can be inside its selected frame or immediately
          // precede it. A sentence boundary or an unrelated procedure cannot
          // donate a schedule to an otherwise neutral advice phrase.
          const following = executable && !trailing && completeEnd < context.limit
            ? frame ?? frames.find(candidate => candidate.span.start >= span.end) : undefined;
          const fronted = following && following.span.end > span.end &&
            (following === frame || /^[\s,:]*$/u.test(context.state.input.slice(span.end, following.span.start))) &&
            following.polarity !== AdvicePolarity.Negate &&
            definitionCanRepresentPrimaryAdministration(
              following === frame ? action : frameActionDefinition(following, context.options)) &&
            sourceRangeAttachmentClass(context, following.span.start, following.span.end) === "administration";
          return { start: index, end: completeEnd, alternative: true,
            ...(executable && (trailing || fronted)
              ? { eventAlternatives: [{ when: left.timings }, { when: right.timings }] } : {}),
            registeredInstruction: {
              ...registered,
              evidence: [{ rule: "hpsg.lex.instruction.qualifiedNominal", lexicalCategory: "instruction",
                spans: [{ ...span, text: context.state.input.slice(span.start, span.end) }] }]
            } };
        }
        // Preserve the complete authored alternative when relation extents
        // differ; only shared unqualified daughters supply executable choices.
        if (!registered)
          return { start: index, end: completeEnd, alternative: true,
            ...(executable ? { eventAlternatives: [{ when: left.timings }, { when: right.timings }] } : {}) };
      }
    }
  }
  // Either side may supply the qualified nominal; an ordinary executable
  // event list keeps its existing regimen choice construction.
  // Every daughter of a shared relation selects its complete nominal. A
  // qualified meal anywhere in the conjunctive list keeps that whole list
  // authored, including when an ordinary first meal precedes it.
  if (relation && member) {
    const qualifiedEndAt = (start: number): number | undefined => {
      const end = qualifiedMealStateNominalEnd(
        context.tokens, start, context.options, context.state.input);
      return end !== undefined && tokensAvailable(context, start, end - start) ? end : undefined;
    };
    const events = relatedEventSpanAt(context, index + 1, relation, relation !== "with", 2,
      undefined, qualifiedEndAt);
    if (events?.hasQualifiedNominal && tokensAvailable(context, index, events.next - index))
      return completeQualifiedEventAdvice(context, index, events.next);
  }
  // A complete nominal can be governed by a recurrence as well as a meal
  // preposition; its contained stock event cannot escape that selected meaning.
  if (member?.nominalEnd !== undefined && member.nominalStart === index)
    return completeQualifiedEventAdvice(context, index, member.end, undefined, member);
  if (member && (!member.qualifiedNominal || member.substance)) {
    const connector = context.tokens[member.end];
    if (connector && coordinationConnectorKind(normalizeTokenLower(connector)) === "disjunction") {
      const choice = completeQualifiedEventAdvice(context, index, member.end, undefined, member);
      if (choice.alternative) return choice;
    }
  }
  return undefined;
}

function qualifiedEventAdviceWithinFrameAt(
  context: HpsgClauseContext, index: number, member: QualifiedEventAdviceMember | undefined,
  containing?: { start?: number }
): QualifiedEventAdvice | undefined {
  const last = context.tokens[index], lower = normalizeTokenLower(last);
  let firstFrame: QualifiedEventAdvice | undefined;
  for (const frame of getProceduralFrames(context)) {
    if (last.sourceStart < frame.span.start || last.sourceEnd > frame.span.end) continue;
    for (const argument of frame.args) {
      if (argument.role !== AdviceArgumentRole.MealState) continue;
      const span = actionArgumentSpan(context.state.input, frame, argument);
      if (!span || last.sourceStart > span.end || last.sourceEnd < span.start &&
          context.tokens[index + 1]?.sourceStart !== span.start) continue;
      let start = index;
      while (start >= 0 && context.tokens[start].sourceStart >= span.start) start--;
      if (start < 0 || context.tokens[start + 1]?.sourceStart !== span.start) continue;
      let end = Math.max(index + 1, start + 1);
      while (end < context.limit && context.tokens[end].sourceEnd <= span.end) end++;
      if (context.tokens[end - 1]?.sourceEnd !== span.end) continue;
      const relation = resolveAdviceRelationSurface(normalizeTokenLower(context.tokens[start]));
      if (!relation || relation !== (argument.relation ?? frame.relation) ||
          !mealRelationFromToken(normalizeTokenLower(context.tokens[start])) &&
          relation !== AdviceRelation.Without) continue;
      let available = true;
      for (let cursor = start; cursor < end; cursor++)
        if (context.state.consumed.has(context.tokens[cursor].index)) { available = false; break; }
      if (available) {
        if (!containing) return completeQualifiedEventAdvice(context, start, end, frame,
          start === index ? member : qualifiedEventAdviceMemberAt(context, start));
        containing.start = Math.min(containing.start ?? start, start);
        firstFrame ??= completeQualifiedEventAdvice(context, start, end, frame,
          start === index ? member : qualifiedEventAdviceMemberAt(context, start));
      }
    }
  }
  if (firstFrame) return firstFrame;
  if (mealRelationFromToken(lower) || resolveAdviceRelationSurface(lower) === AdviceRelation.Without) {
    const end = member?.nominalEnd;
    if (end === undefined || end > context.limit) return undefined;
    for (let cursor = index; cursor < end; cursor++)
      if (context.state.consumed.has(context.tokens[cursor].index)) return undefined;
    return completeQualifiedEventAdvice(context, index, end, undefined, member);
  }
  if (!EVENT_TIMING_TOKENS[lower]) return undefined;
  const nominal = resolveCompoundAdviceNominalEndingAt(context.tokens, index + 1);
  let first = nominal?.argument.role === AdviceArgumentRole.MealState ? nominal.start : undefined;
  if (context.options?.instructionConceptMap) {
    const providerStart = Math.max(0, index + 1 -
      medicationInstructionConceptSpanLimit(lower, context.options, "end"));
    first = Math.min(first ?? index, providerStart);
  }
  if (first === undefined) return undefined;
  // A provider compound has the same bounded ending lookup as a stock nominal.
  // The exact forward owner still decides role and caller precedence.
  for (let start = index - 1; start >= Math.max(0, first - 2); start--) {
    const relation = normalizeTokenLower(context.tokens[start]);
    if (!(mealRelationFromToken(relation) || resolveAdviceRelationSurface(relation) === AdviceRelation.Without) ||
        qualifiedMealStateNominalEnd(context.tokens, start + 1, context.options, context.state.input) !== index + 1)
      continue;
    for (let cursor = start; cursor <= index; cursor++)
      if (context.state.consumed.has(context.tokens[cursor].index)) return undefined;
    return completeQualifiedEventAdvice(context, start, index + 1, undefined, qualifiedEventAdviceMemberAt(context, start));
  }
  return undefined;
}

/** The existing list source boundary is shared with predecessor discovery. */
function relatedEventListSeparatorAt(
  context: QuantityLexicalContext, index: number, previous: Token | undefined
): boolean {
  const token = context.tokens[index];
  return Boolean(token && !context.state?.consumed.has(token.index) &&
    (LIST_SEPARATORS.has(normalizeTokenLower(token)) ||
      isCompactDaypartListSeparator(token, previous, context.tokens[index + 1])));
}

/** A comma may be followed by any registered conjunction in this list. */
function relatedEventFollowingConjunctionAt(
  context: QuantityLexicalContext, separatorIndex: number
): Token | undefined {
  const separator = context.tokens[separatorIndex];
  const following = context.tokens[separatorIndex + 1];
  return separator?.original === "," && following &&
    !context.state?.consumed.has(following.index) &&
    coordinationConnectorKind(normalizeTokenLower(following)) === "conjunction"
    ? following : undefined;
}

/** Shared nominal-head ellipsis has one relation-aware lexical owner. */
function relatedSharedEventTimingExpression(
  sharedHead: readonly string[], eventParts: readonly string[],
  relation: "before" | "after" | "with"
): EventTimingExpression | undefined {
  if (!sharedHead.length || !eventParts.length) return undefined;
  const synthetic = [...sharedHead, eventParts[0]];
  const resolved = relatedEventTimingExpression(synthetic, relation);
  return resolved?.length === synthetic.length ? { timing: resolved.timing, length: 1 } : undefined;
}

/** This only identifies a possible omitted-head daughter. It never supplies
 * timing; the complete original forward list still proves its actual head. */
function isRelatedSharedEventTail(lower: string): boolean {
  for (const phrase of FIXED_EVENT_PHRASES.keys()) {
    const split = phrase.lastIndexOf(" ");
    if (split < 0 || phrase.slice(split + 1) !== lower) continue;
    const head = phrase.slice(0, split).split(" "), tail = [lower];
    if (relatedSharedEventTimingExpression(head, tail, "before") ||
        relatedSharedEventTimingExpression(head, tail, "after") ||
        relatedSharedEventTimingExpression(head, tail, "with")) return true;
  }
  return false;
}

/** One adjacent predecessor, selected only by the existing constituent owners.
 * A containing nominal may start before this boundary and end after it. */
function qualifiedEventAdvicePredecessorStart(
  context: HpsgClauseContext, boundary: number, nominalParts: number
): number | undefined {
  const current = context.tokens[boundary], previous = context.tokens[boundary - 1];
  if (!previous) return undefined;
  if (current && mealRelationFromToken(normalizeTokenLower(current))) {
    const quantity = eventOffsetQuantityStartsEndingAt(context, boundary);
    if (quantity.length) return Math.min(...quantity);
  }
  if (relatedEventListSeparatorAt(context, boundary - 2, context.tokens[boundary - 3]) &&
      relatedEventFollowingConjunctionAt(context, boundary - 2)) return boundary - 2;
  const lower = normalizeTokenLower(previous);
  if (coordinationConnectorKind(lower) === "disjunction" || qualifiedEventAdviceHasGovernor(lower) ||
      relatedEventListSeparatorAt(context, boundary - 1, context.tokens[boundary - 2])) return boundary - 1;
  for (let start = Math.max(0, boundary - nominalParts); start < boundary; start++) {
    const member = qualifiedEventAdviceMemberAt(context, start, true);
    if (member && member.end >= boundary) return start;
    // The related-list owner can select a bare complete nominal whose first
    // token also looks like a governor. Do not strip that supplied head while
    // discovering its span; the original forward owner decides its role.
    if (qualifiedEventAdviceHasGovernor(normalizeTokenLower(context.tokens[start]))) {
      const end = qualifiedMealStateNominalEnd(
        context.tokens, start, context.options, context.state.input);
      if (end !== undefined && end >= boundary) return start;
      const parts = eventExpressionPartsAt(context, start).parts;
      const before = relatedEventTimingExpression(parts, "before");
      const after = relatedEventTimingExpression(parts, "after");
      const withEvent = relatedEventTimingExpression(parts, "with");
      if (before && start + before.length >= boundary ||
          after && start + after.length >= boundary ||
          withEvent && start + withEvent.length >= boundary) return start;
    }
  }
  // Relation-specific sleep/wake aliases and actual declared shared tails
  // remain candidates without inventing an inherited governor.
  if (relatedEventTimingExpression([lower], "before") ||
      relatedEventTimingExpression([lower], "after") ||
      relatedEventTimingExpression([lower], "with") || isRelatedSharedEventTail(lower)) return boundary - 1;
  return undefined;
}

/** A selected MealState owns its complete nominal before a contained generic
 * event. Earlier OR seams use the same complete forward owner once per start. */
export function qualifiedEventAdviceAt(context: HpsgClauseContext, index: number): QualifiedEventAdvice | undefined {
  const last = context.tokens[index];
  if (!last || context.state.consumed.has(last.index)) return undefined;
  const lower = normalizeTokenLower(last), relation = mealRelationFromToken(lower);
  if (EVERY_INTERVAL_TOKENS.has(lower)) {
    const nominalEnd = qualifiedMealStateNominalEnd(
      context.tokens, index + 1, context.options, context.state.input);
    if (nominalEnd !== undefined && tokensAvailable(context, index, nominalEnd - index))
      return completeQualifiedEventAdvice(context, index, nominalEnd);
  }
  const eventOrGovernor = EVENT_TIMING_TOKENS[lower] || relation ||
    resolveAdviceRelationSurface(lower) === AdviceRelation.Without;
  if (!eventOrGovernor && !EVENT_PREPOSITIONS.has(lower)) return undefined;
  const member = qualifiedEventAdviceMemberAt(context, index);
  const forward = qualifiedEventAdviceForwardAt(context, index, relation, member);
  if (forward) return forward;
  if (!eventOrGovernor) return undefined;
  let earlier: QualifiedEventAdvice | undefined;
  let fallback: QualifiedEventAdvice | undefined, fallbackRead = false;
  const containing: { start?: number } = {};
  // These extents come from every actually declared nominal. The article and
  // governor are the two existing separate grammar operands.
  const nominalParts = Math.max(MAX_EVENT_TIMING_EXPRESSION_PARTS + 1,
    compoundAdviceNominalSpanLimit() + 2,
    medicationInstructionConceptSpanLimit(undefined, context.options) + 2);
  let boundary = index;
  for (let memberStart = index; memberStart >= 1; memberStart--) {
    if (memberStart < boundary) {
      const preceding = qualifiedEventAdvicePredecessorStart(context, boundary, nominalParts);
      if (preceding !== undefined) {
        boundary = preceding;
        const nominalStart = EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(context.tokens[boundary]))
          ? boundary + 1 : boundary;
        const governor = context.tokens[nominalStart - 1];
        if (governor && EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(governor))) {
          const end = qualifiedMealStateNominalEnd(
            context.tokens, nominalStart, context.options, context.state.input);
          if (end !== undefined && end > index &&
              tokensAvailable(context, nominalStart - 1, end - nominalStart + 1))
            return completeQualifiedEventAdvice(context, nominalStart - 1, end);
        }
      } else {
        if (!fallbackRead) {
          fallback = qualifiedEventAdviceWithinFrameAt(context, index, member, containing);
          fallbackRead = true;
        }
        const selectedStart = Math.min(containing.start ?? boundary, fallback?.start ?? boundary);
        if (selectedStart >= boundary) break;
        boundary = selectedStart;
      }
    }
    // A leading EVERY can own the first nominal; OR keeps its original seam.
    if (memberStart < 2) break;
    if (coordinationConnectorKind(normalizeTokenLower(context.tokens[memberStart - 1])) !== "disjunction") continue;
    const leftEnd = memberStart - 1;
    const bound = Math.max(MAX_EVENT_TIMING_EXPRESSION_PARTS,
      medicationInstructionConceptSpanLimit(normalizeTokenLower(context.tokens[leftEnd - 1]), context.options, "end"));
    for (let ownerStart = Math.max(0, leftEnd - bound - 1); ownerStart < leftEnd; ownerStart++) {
      const token = context.tokens[ownerStart];
      if (context.state.consumed.has(token.index)) continue;
      const ownerLower = normalizeTokenLower(token), ownerRelation = mealRelationFromToken(ownerLower);
      const sharedNominalGovernor = ownerStart === leftEnd - 1 && ownerRelation;
      const ownerMember = qualifiedEventAdviceMemberAt(context, ownerStart);
      if (!sharedNominalGovernor && ownerMember?.end !== leftEnd) continue;
      const ownerEvent = EVENT_TIMING_TOKENS[ownerLower] || ownerRelation ||
        resolveAdviceRelationSurface(ownerLower) === AdviceRelation.Without;
      if (!ownerEvent && !EVENT_PREPOSITIONS.has(ownerLower)) continue;
      const direct = qualifiedEventAdviceForwardAt(context, ownerStart, ownerRelation, ownerMember);
      if (direct) {
        if (direct.alternative && direct.end > index) return direct;
        continue;
      }
      if (!ownerEvent) continue;
      const contained = qualifiedEventAdviceWithinFrameAt(context, ownerStart, ownerMember);
      if (contained?.alternative && contained.end > index) {
        // Retain the earlier-seam precedence and the actual opaque source
        // operand that made this containing fallback available.
        earlier = contained;
        boundary = Math.min(boundary, contained.start);
        break;
      }
    }
  }
  return earlier ?? (fallbackRead ? fallback : qualifiedEventAdviceWithinFrameAt(context, index, member));
}

const BASE_MEAL_EVENTS = new Set<EventTiming>([
  EventTiming.Breakfast,
  EventTiming.Lunch,
  EventTiming.Dinner
]);
const MEAL_ANCHOR_BY_DAYPART = new Map<EventTiming, EventTiming>();
for (const [daypart, members] of DOSE_TARGET_EVENT_MEMBERS) {
  const meal = members.find((member) => BASE_MEAL_EVENTS.has(member));
  if (!meal) continue;
  for (const member of members) {
    if (member === daypart || member.startsWith(`${daypart}.`)) {
      MEAL_ANCHOR_BY_DAYPART.set(member, meal);
    }
  }
}

function mealAnchorForDaypart(timing: EventTiming): EventTiming | undefined {
  return MEAL_ANCHOR_BY_DAYPART.get(timing);
}

/**
 * Thai commonly places a shared meal relation after its daypart daughters:
 * `เช้า เย็น หลังอาหาร`. The dayparts select breakfast/dinner and the shared
 * relation scopes over both, so they are two related meal events rather than
 * three independent administrations (MORN + EVE + PC).
 */
function daypartMealRelationSign(
  context: HpsgClauseContext,
  start: number
): HpsgSign | undefined {
  const previous = context.tokens[start - 1];
  const beforePrevious = context.tokens[start - 2];
  const previousEvent = previous && !context.state.consumed.has(previous.index)
    ? EVENT_TIMING_TOKENS[normalizeTokenLower(previous)]
    : undefined;
  const previousConnectorKind = previous
    ? coordinationConnectorKind(normalizeTokenLower(previous))
    : "unknown";
  const beforePreviousEvent = beforePrevious && !context.state.consumed.has(beforePrevious.index)
    ? EVENT_TIMING_TOKENS[normalizeTokenLower(beforePrevious)]
    : undefined;
  if (
    (previousEvent && mealAnchorForDaypart(previousEvent)) ||
    (
      previous &&
      (
        LIST_SEPARATORS.has(normalizeTokenLower(previous)) ||
        isCompactDaypartListSeparator(previous, beforePrevious, context.tokens[start]) ||
        previousConnectorKind !== "unknown"
      ) &&
      beforePreviousEvent && mealAnchorForDaypart(beforePreviousEvent)
    )
  ) return undefined;

  const tokens: Token[] = [];
  const mealAnchors: EventTiming[] = [];
  let cursor = start;

  while (cursor < context.limit) {
    const token = context.tokens[cursor];
    if (!token || context.state.consumed.has(token.index)) break;
    const event = EVENT_TIMING_TOKENS[normalizeTokenLower(token)];
    const mealAnchor = event ? mealAnchorForDaypart(event) : undefined;
    if (!mealAnchor || mealAnchors.indexOf(mealAnchor) !== -1) break;
    tokens.push(token);
    mealAnchors.push(mealAnchor);
    cursor += 1;

    const separator = context.tokens[cursor];
    const next = context.tokens[cursor + 1];
    const nextEvent = next && !context.state.consumed.has(next.index)
      ? EVENT_TIMING_TOKENS[normalizeTokenLower(next)]
      : undefined;
    const separatorKind = separator
      ? coordinationConnectorKind(normalizeTokenLower(separator))
      : "unknown";
    const joinsDayparts = Boolean(separator && (
      LIST_SEPARATORS.has(normalizeTokenLower(separator)) ||
      isCompactDaypartListSeparator(separator, token, next) ||
      separatorKind === "conjunction"
    ));
    if (
      separatorKind === "disjunction" && nextEvent && mealAnchorForDaypart(nextEvent)
    ) return undefined;
    if (
      separator && !context.state.consumed.has(separator.index) &&
      joinsDayparts &&
      nextEvent && mealAnchorForDaypart(nextEvent)
    ) {
      tokens.push(separator);
      cursor += 1;
    }
  }
  if (!mealAnchors.length) return undefined;

  const relationToken = context.tokens[cursor];
  if (!relationToken || context.state.consumed.has(relationToken.index)) return undefined;
  const relation = mealRelationFromToken(normalizeTokenLower(relationToken));
  if (!relation) return undefined;
  const relatedExpression = eventExpressionPartsAt(context, cursor + 1);
  const relatedEvent = resolveEventTimingExpression(relatedExpression.parts);
  if (!relatedEvent || relatedEvent.timing !== EventTiming.Meal) return undefined;

  const when: EventTiming[] = [];
  for (const meal of mealAnchors) {
    const timing = mealTimingForRelation(relation, meal);
    if (!timing) return undefined;
    when.push(timing);
  }
  const frequency = when.length;
  const matched = [
    ...tokens,
    relationToken,
    ...relatedExpression.members.slice(0, relatedEvent.length)
  ];
  return lexicalSign({
    type: "schedule-sign",
    rule: "hpsg.lex.schedule.eventPhrase.daypartMealRelation",
    tokens: matched,
    synsem: {
      head: {
        schedule: {
          frequency,
          period: 1,
          periodUnit: FhirPeriodUnit.Day,
          timingCode: timingCodeForDailyFrequency(frequency),
          when
        }
      },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    // Prefer the maximal scoped construction over independent bare dayparts.
    score: 34 + matched.length
  });
}

function eventExpressionPartsAt(
  context: QuantityLexicalContext,
  start: number
): { parts: string[]; members: Token[] } {
  const parts: string[] = [];
  const members: Token[] = [];
  for (let offset = 0; offset < MAX_EVENT_TIMING_EXPRESSION_PARTS; offset += 1) {
    const member = context.tokens[start + offset];
    if (!member || !quantityTokenAvailable(context, start + offset)) break;
    members.push(member);
    parts.push(normalizeTokenLower(member));
  }
  return { parts, members };
}

/** The same complete registered event nominal serves its governor and cadence boundary. */
function eventTimingNominalAt(context: QuantityLexicalContext, start: number) {
  const expression = eventExpressionPartsAt(context, start);
  const event = resolveEventTimingExpression(expression.parts);
  return event ? { event, members: expression.members } : undefined;
}

interface RelatedEventSpan {
  timings: EventTiming[];
  members: Token[];
  next: number;
  conjunctive: boolean;
  hasQualifiedNominal: boolean;
}

/**
 * Compose a relation-scoped list of event daughters. English commonly names
 * every meal (`breakfast, lunch and dinner`), while Thai commonly shares the
 * nominal head (`อาหารเช้า กลางวัน และเย็น`). Both are the same typed list;
 * disjunction remains outside this conjunctive construction.
 */
function relatedEventSpanAt(
  context: QuantityLexicalContext,
  start: number,
  relation: "before" | "after" | "with",
  measuredOffset: boolean,
  minimumEvents: 1 | 2 = 1,
  unqualifiedHead?: EventTimingExpression,
  qualifiedNominalEndAt?: (start: number) => number | undefined,
  sharedGovernor = false
): RelatedEventSpan | undefined {
  const firstQualifiedEnd = qualifiedNominalEndAt?.(start);
  const firstParts = unqualifiedHead || firstQualifiedEnd !== undefined
    ? undefined : eventExpressionPartsAt(context, start).parts;
  const first = firstQualifiedEnd !== undefined ? undefined : firstParts
    ? relatedEventTimingExpression(firstParts, relation)
    : eventTimingForRelation(unqualifiedHead, normalizeTokenLower(context.tokens[start]), relation);
  if (!first && firstQualifiedEnd === undefined) return undefined;

  const firstEnd = firstQualifiedEnd ?? start + first!.length;
  const members = context.tokens.slice(start, firstEnd);
  const sharedHead = first && first.length > 1
    ? firstParts?.slice(0, first.length - 1) ?? members.slice(0, -1).map(normalizeTokenLower)
    : [];
  const timings: EventTiming[] = first ? [first.timing] : [];
  let hasQualifiedNominal = firstQualifiedEnd !== undefined, conjunctive = false;
  let eventCount = 1;
  let inheritedRelation = relation;
  let cursor = firstEnd;

  while (cursor < (context.limit ?? context.tokens.length)) {
    const connectors: Token[] = [];
    let tailStart = cursor;
    const separator = context.tokens[tailStart];
    const separatorLower = separator ? normalizeTokenLower(separator) : "";
    if (separator && relatedEventListSeparatorAt(context, tailStart, members[members.length - 1])) {
      if (coordinationConnectorKind(separatorLower) === "disjunction") break;
      connectors.push(separator);
      tailStart += 1;
      const followingConnector = relatedEventFollowingConjunctionAt(context, tailStart - 1);
      if (followingConnector) {
        connectors.push(followingConnector);
        tailStart += 1;
      }
    }

    // Clinical lists may omit commas/conjunctions (pc breakfast lunch dinner).
    // The next daughter must still resolve as a meal event; another dosage
    // or unrelated advice therefore terminates this constituent naturally.
    const tailExpression = eventExpressionPartsAt(context, tailStart);
    // An overt relation starts its own coordinated phrase. Only an omitted
    // relation inherits from the nearest source head (before breakfast,
    // after lunch and dinner), never from the first phrase unconditionally.
    const overtRelation = mealRelationFromToken(tailExpression.parts[0] ?? "");
    // Alternative offsets share an omitted governor, not a following overt
    // relation whose event is an independent administration position.
    if (sharedGovernor && overtRelation) break;
    const tailRelation = overtRelation ?? inheritedRelation;
    // WITH owns the event itself; it cannot inherit a measured BEFORE/AFTER
    // displacement from the preceding conjunct. The ordinary list keeps it.
    if (measuredOffset && tailRelation === "with") break;
    const relationLength = overtRelation ? 1 : 0;
    const eventParts = tailExpression.parts.slice(relationLength);
    // A qualified daughter owns its complete nominal before any contained
    // generic event. Its presence keeps the whole shared choice authored.
    const qualifiedEnd = qualifiedNominalEndAt?.(tailStart + relationLength);
    const direct = qualifiedEnd === undefined
      ? relatedEventTimingExpression(eventParts, tailRelation) : undefined;
    let consumed = qualifiedEnd !== undefined ? qualifiedEnd - tailStart
      : direct ? direct.length + relationLength : 0;
    let timing = direct?.timing;
    if (qualifiedEnd === undefined && !timing && sharedHead.length && eventParts.length) {
      const resolved = relatedSharedEventTimingExpression(sharedHead, eventParts, tailRelation);
      if (resolved) {
        timing = resolved.timing;
        consumed = resolved.length + relationLength;
      }
    }
    if (consumed < 1 || (qualifiedEnd === undefined && (!timing || timings.indexOf(timing) !== -1))) break;
    if (!connectors.length || connectors.some(token => token.original === "," ||
        coordinationConnectorKind(normalizeTokenLower(token)) === "conjunction")) conjunctive = true;
    members.push(...connectors, ...context.tokens.slice(tailStart, tailStart + consumed));
    if (timing) timings.push(timing);
    hasQualifiedNominal ||= qualifiedEnd !== undefined;
    eventCount += 1;
    inheritedRelation = tailRelation;
    cursor = tailStart + consumed;
  }
  return eventCount >= minimumEvents ? { timings, members, next: cursor, hasQualifiedNominal, conjunctive } : undefined;
}

/** Action lookahead admits an unqualified event, then extends its measured meal list. */
export function measuredActionEventEnd(
  tokens: readonly Token[],
  start: number,
  relation: AdviceRelation | undefined
): number | undefined {
  const event = eventTimingExpressionAt(tokens, start);
  if (!event) return undefined;
  if (relation === AdviceRelation.Before || relation === AdviceRelation.After) {
    const list = relatedEventSpanAt({ tokens }, start, relation, true, 2, event);
    if (list) return list.next;
  }
  return start + event.length;
}

function coordinatedRelatedEventSign(
  context: HpsgClauseContext,
  start: number,
  relation: "before" | "after" | "with"
): HpsgSign | undefined {
  const relationToken = context.tokens[start];
  if (!relationToken || context.state.consumed.has(relationToken.index)) return undefined;
  const list = relatedEventSpanAt(context, start + 1, relation, false, 2);
  if (!list) return undefined;
  const members = [relationToken, ...list.members];
  const sign = lexicalSign({
    type: "schedule-sign",
    rule: "hpsg.lex.schedule.eventPhrase.coordinatedHeadEllipsis",
    tokens: members,
    synsem: {
      head: { schedule: { when: list.timings } },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    // Coordinated head ellipsis is a single, more specific construction than
    // independently attaching the first meal phrase and a bare daypart.
    score: 28 + members.length
  });
  if (list.conjunctive) sign.evidence[0].conjunctivePositionCount = list.timings.length;
  return sign;
}

const PROVISIONAL_TIMING_LEADS = new Set(PROVISIONAL_TIMING_SEQUENCES.map(parts => parts[0]));

function timingSequenceLength(
  context: QuantityLexicalContext,
  start: number,
  sequences: readonly (readonly string[])[]
): number {
  for (const sequence of sequences) {
    let matches = true;
    for (let offset = 0; offset < sequence.length; offset += 1) {
      const token = context.tokens[start + offset];
      if (
        !token ||
        !quantityTokenAvailable(context, start + offset) ||
        normalizeTokenLower(token) !== sequence[offset]
      ) {
        matches = false;
        break;
      }
    }
    if (matches) return sequence.length;
  }
  return 0;
}

const EVENT_OFFSET_BOUND_COMPARATORS = new Set([">=", "<=", ">", "<"]);
const EVENT_OFFSET_BOUND_LEADS = new Set([
  ...EVENT_OFFSET_MINIMUM_LEAD_SEQUENCES.map((sequence) => sequence[0]),
  ...EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES.map((sequence) => sequence[0]),
  ...Array.from(DOSE_COMPARATOR_PREFIXES, ([lead, meanings]) =>
    meanings.some(meaning => EVENT_OFFSET_BOUND_COMPARATORS.has(meaning.comparator)) ? lead : undefined),
  ...Object.keys(DOSE_COMPARATOR_SYMBOLS).filter(lead =>
    EVENT_OFFSET_BOUND_COMPARATORS.has(DOSE_COMPARATOR_SYMBOLS[lead]))
].filter((value): value is string => Boolean(value)));

/** Keep attached comparison numerals under the same bounded-duration owner. */
function isEventOffsetBoundLead(context: QuantityLexicalContext, start: number, lower: string): boolean {
  if (EVENT_OFFSET_BOUND_LEADS.has(lower)) return true;
  if (!DOSE_COMPARATOR_SYMBOLS[lower[0]]) return false;
  const comparison = doseComparatorNumberAt(context.tokens, start,
    context.limit ?? context.tokens.length, lower, false);
  return comparison !== undefined && EVENT_OFFSET_BOUND_COMPARATORS.has(comparison.comparator);
}

export function eventOffsetMinutes(value: number, unit: FhirPeriodUnit): number | undefined {
  const minutes = unit === FhirPeriodUnit.Minute
    ? value
    : unit === FhirPeriodUnit.Hour
      ? value * 60
      : unit === FhirPeriodUnit.Day
        ? value * 24 * 60
        : unit === FhirPeriodUnit.Second
          ? value / 60
          : undefined;
  if (minutes === undefined || !Number.isFinite(minutes) || minutes < 0) return undefined;
  const seconds = minutes * 60;
  const roundedSeconds = Math.round(seconds);
  if (Math.abs(seconds - roundedSeconds) > 1e-9) return undefined;
  return roundedSeconds / 60;
}

type EventOffsetQuantity = {
  value: number;
  unit: FhirPeriodUnit;
  bound: "minimum" | "maximum" | undefined;
  next: number;
  comparator?: NonNullable<ReturnType<typeof clinicalDurationAt>>["comparator"];
  ranged?: boolean;
  minutes?: number;
};

export function eventOffsetQuantityAt(
  context: QuantityLexicalContext,
  start: number
): EventOffsetQuantity | undefined {
  const first = context.tokens[start];
  if (!first || !quantityTokenAvailable(context, start)) return undefined;
  // A quantity selected by EVERY is the recurrence interval. It cannot
  // also displace the following meal by that interval.
  if (start > 0 && EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(context.tokens[start - 1])) &&
      separatedIntervalAt(context, start - 1)) return undefined;
  const firstLower = normalizeTokenLower(first);
  const canStartWithValue =
    (first.kind === LexKind.Number && first.value !== undefined) || first.kind === LexKind.NumberRange ||
    FREQUENCY_NUMBER_WORDS[firstLower] !== undefined || EVENT_OFFSET_FRACTIONS.has(firstLower) ||
    RANGE_HEAD_CONNECTORS.has(firstLower);
  if (!canStartWithValue && !isEventOffsetBoundLead(context, start, firstLower)) return undefined;
  // The shared duration owns the complete comparison. Inclusive scalar bounds
  // retain their existing execution; strict bounds and ranges remain authored
  // adjuncts without a fabricated exact minute offset.
  const qualified = !canStartWithValue ? clinicalDurationAt(context, start, true) : undefined;
  if (qualified?.comparator && EVENT_OFFSET_BOUND_COMPARATORS.has(qualified.comparator)) {
    for (let index = start + 1; index < qualified.end; index++)
      if (!quantityTokenAvailable(context, index)) return undefined;
    if (qualified.comparator === ">" || qualified.comparator === "<") return {
      value: qualified.value, unit: qualified.unit, comparator: qualified.comparator,
      bound: undefined, next: qualified.end
    };
    const minutes = eventOffsetMinutes(qualified.value, qualified.unit);
    if (minutes === undefined) return undefined;
    return { value: qualified.value, unit: qualified.unit, minutes,
      bound: qualified.comparator === ">=" ? "minimum" : "maximum", next: qualified.end };
  }

  const minimumLead = timingSequenceLength(context, start, EVENT_OFFSET_MINIMUM_LEAD_SEQUENCES);
  const maximumLead = minimumLead
    ? 0
    : timingSequenceLength(context, start, EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES);
  const comparison = !canStartWithValue
    ? doseComparatorPrefixAt(context.tokens, start, context.limit ?? context.tokens.length, firstLower) : undefined;
  const cursor = comparison?.numericIndex ?? start + (minimumLead || maximumLead);
  for (let index = start + 1; index < cursor; index++)
    if (!quantityTokenAvailable(context, index)) return undefined;
  const valueToken = context.tokens[cursor];
  if (!valueToken || !quantityTokenAvailable(context, cursor)) return undefined;
  // The existing complete duration range owns its source. A bound on a range
  // does not establish an exact offset or an inferred minimum window.
  const ranged = clinicalDurationAt(context, cursor, true);
  if (ranged?.range) return {
    value: ranged.value, unit: ranged.unit, ranged: true,
    comparator: comparison?.comparator,
    bound: comparison?.comparator === ">=" || minimumLead ? "minimum"
      : comparison?.comparator === "<=" || maximumLead ? "maximum" : undefined, next: ranged.end
  };
  // Complete mixed quantities keep the existing offset unit vocabulary.
  // Procedure-only seconds must not take ownership of an adjacent meal event.
  if (ranged && !ranged.comparator && mapIntervalUnit(ranged.unitSurface)) {
    const minutes = eventOffsetMinutes(ranged.value, ranged.unit);
    if (minutes === undefined) return undefined;
    return { value: ranged.value, unit: ranged.unit, minutes,
      bound: minimumLead ? "minimum" : maximumLead ? "maximum" : undefined, next: ranged.end };
  }
  const value = valueToken.kind === LexKind.Number && valueToken.value !== undefined
    ? valueToken.value
    : FREQUENCY_NUMBER_WORDS[normalizeTokenLower(valueToken)] ??
      EVENT_OFFSET_FRACTIONS.get(normalizeTokenLower(valueToken));
  if (value === undefined) return undefined;

  let unitIndex = cursor + 1;
  const article = context.tokens[unitIndex];
  if (article && EVENT_OFFSET_ARTICLES.has(normalizeTokenLower(article))) unitIndex += 1;
  const unitToken = context.tokens[unitIndex];
  if (!unitToken || !quantityTokenAvailable(context, unitIndex)) return undefined;
  const unit = mapIntervalUnit(normalizeTokenLower(unitToken));
  if (!unit) return undefined;
  const minutes = eventOffsetMinutes(value, unit);
  if (minutes === undefined) return undefined;
  return {
    value, unit, minutes,
    bound: minimumLead ? "minimum" : maximumLead ? "maximum" : undefined,
    next: unitIndex + 1
  };
}

/** Ending lookup delegates every admission branch to the current offset
 * reader, including its legacy values and branch-specific seconds behavior. */
function eventOffsetQuantityStartsEndingAt(context: QuantityLexicalContext, end: number): number[] {
  const starts = clinicalDurationStartsEndingAt(context, end, true);
  // The older scalar arm may admit a value declined by clinicalDurationNumber.
  for (const start of [end - 3, end - 2]) if (start >= 0 && starts.indexOf(start) < 0) starts.push(start);
  const baseCount = starts.length;
  for (let index = 0; index < baseCount; index++) {
    const base = starts[index];
    for (const start of doseComparatorPrefixStartsEndingAt(
      context.tokens, base, context.limit ?? context.tokens.length))
      if (starts.indexOf(start) < 0) starts.push(start);
    for (const sequences of [EVENT_OFFSET_MINIMUM_LEAD_SEQUENCES, EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES])
      for (const sequence of sequences) {
        const start = base - sequence.length;
        if (start >= 0 && timingSequenceLength(context, start, sequences) === sequence.length &&
            starts.indexOf(start) < 0) starts.push(start);
      }
  }
  return starts.filter(start => eventOffsetQuantityAt(context, start)?.next === end);
}

/** Preserve an understood event constituent whose quantified bound has no
 * exact execution interpretation. The original wording remains one adjunct. */
function authoredEventOffset(context: HpsgClauseContext, tokens: Token[],
  rule = "hpsg.lex.instruction.eventOffsetRange", unresolved = false): HpsgSign {
  const text = context.state.input.slice(tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd);
  const range = unresolved ? rangeFromTokens(tokens) : undefined;
  return lexicalSign({
    type: "instruction-sign", rule,
    tokens, synsem: {
      head: {}, valence: { instructions: [{ text }] }, cont: {
        clauseKind: "administration",
        ...(range ? { clinicalAdjunct: { unresolved: true, unresolvedTiming: true, localRanges: [range],
          evidence: [{ rule, kind: "unresolved" as const, ranges: [range] }] } } : {})
      }
    }, score: 52 + tokens.length
  });
}

export function semanticActivityWindowAt(
  context: QuantityLexicalContext,
  start: number,
  includeRegisteredActivity = false
) {
  const definition = administrationWindowTemplateAt(context, start, "offset");
  let nominal: ReturnType<typeof activityEventNominalAt>;
  if (definition?.relation) {
    nominal = includeRegisteredActivity ? activityEventNominalAt(context, start + 1) : undefined;
    // The whole event phase owns its source beyond a shorter stock activity.
    if (!nominal?.hasEventPhase || nominal.end <= start + definition.parts.length) {
      const tokens = context.tokens.slice(start, start + definition.parts.length);
      return { definition, tokens, relation: definition.relation, activity: undefined,
        everyOccurrence: false };
    }
  }
  if (!includeRegisteredActivity || !quantityTokenAvailable(context, start)) return undefined;
  const relation = resolveActionRelationSurface(normalizeTokenLower(context.tokens[start]));
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return undefined;
  nominal ??= activityEventNominalAt(context, start + 1);
  if (!nominal?.activity && !nominal?.phaseNominal) return undefined;
  const tokens = tokensAvailable(context, start, nominal.end - start);
  return tokens ? { definition: undefined, tokens, relation, everyOccurrence: nominal.everyOccurrence,
    activity: nominal.hasEventPhase ? undefined : nominal.activity,
    phaseStart: nominal.phaseNominal ? nominal.start : undefined } : undefined;
}

/** The selected action program already retains an unknown governed complement.
 * Its preceding temporal quantity belongs to that same unresolved offset. */
function opaqueEventOffsetTokens(
  context: HpsgClauseContext, start: number, relationIndex: number
): Token[] | undefined {
  const relationToken = context.tokens[relationIndex];
  const relation = relationToken && resolveActionRelationSurface(normalizeTokenLower(relationToken));
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return undefined;
  const previous = context.tokens[start - 1];
  if (previous && DURATION_LEAD_TOKENS.has(normalizeTokenLower(previous))) return undefined;
  const opaque = getProceduralActionProgram(context).opaqueSpans?.find(span =>
    span.start === relationToken.sourceStart && span.end > relationToken.sourceEnd);
  if (!opaque || sourceRangeAttachmentClass(context,
      context.tokens[start].sourceStart, relationToken.sourceStart) === "procedure") return undefined;
  let end = relationIndex + 1;
  while (end < context.limit && context.tokens[end].sourceEnd <= opaque.end) end++;
  if (context.tokens[end - 1].sourceEnd !== opaque.end) return undefined;
  return tokensAvailable(context, start, end - start);
}

function measuredActivityOffsetSign(
  context: HpsgClauseContext, start: number, leading: EventOffsetQuantity | undefined
): HpsgSign | undefined {
  if (!leading && (!quantityTokenAvailable(context, start) ||
      !MEAL_RELATION_BY_TOKEN.has(normalizeTokenLower(context.tokens[start])))) return undefined;
  const relationIndex = leading?.next ?? start;
  const window = semanticActivityWindowAt(context, relationIndex, true);
  if (!window) {
    const opaque = leading && opaqueEventOffsetTokens(context, start, relationIndex);
    return opaque ? authoredEventOffset(context, opaque, "hpsg.lex.instruction.eventOffset.opaque") : undefined;
  }
  const windowEnd = relationIndex + window.tokens.length;
  const quantity = leading ?? eventOffsetQuantityAt(context, windowEnd);
  if (!quantity) return undefined;
  // Keep the established whole-day course reading after an event.
  if (!leading && !quantity.bound && quantity.unit === FhirPeriodUnit.Day &&
      Number.isInteger(quantity.value) && quantity.value >= 1) return undefined;
  const tokens = tokensAvailable(context, start, (leading ? windowEnd : quantity.next) - start);
  if (!tokens) return undefined;
  const range = rangeFromTokens(tokens)!;
  const template = window.definition?.activity &&
    resolveMedicationInstructionConcept(window.definition.activity, context.options);
  const activity = window.phaseStart !== undefined ? {
    display: context.state.input.slice(context.tokens[window.phaseStart].sourceStart, context.tokens[windowEnd - 1].sourceEnd),
    i18n: undefined, coding: undefined
  } : window.activity ?? (template ? {
    display: template.display, i18n: template.i18n,
    coding: medicationInstructionConceptCodings(template)[0]
  } : undefined);
  // A declared quantity-first template keeps its established ownership.
  // A free Activity nominal or trailing measure must be selected for the
  // administration, not an independent procedure or event linker.
  if (!window.definition || !leading) {
    if (preparedUseOwnsActivity(context, range.start, range.end, true)) {
      return authoredEventOffset(context, tokens, "hpsg.lex.instruction.eventOffset.activity");
    }
    if (actionEventRelationAt(context, relationIndex) ||
        sourceRangeAttachmentClass(context, range.start, range.end) !== "administration" ||
        followingProcedureOwnsTemporalAdjunct(context, range.start, range.end)) {
      return leading && !window.definition
        ? authoredEventOffset(context, tokens, "hpsg.lex.instruction.eventOffset.activity") : undefined;
    }
  }
  if (quantity.minutes === undefined || !activity) return authoredEventOffset(context, tokens,
    quantity.ranged ? "hpsg.lex.instruction.eventOffsetRange" : quantity.minutes === undefined
      ? "hpsg.lex.instruction.eventOffset.comparison" : "hpsg.lex.instruction.eventOffset.activity");
  const { minutes, bound } = quantity;
  const activityTiming = {
    relation: window.relation,
    activity: { text: activity.display, i18n: activity.i18n, coding: activity.coding },
    ...(window.everyOccurrence ? { everyOccurrence: true as const } : {}),
    ...(bound === "minimum" ? { offsetMin: minutes } : bound === "maximum" ? { offsetMax: minutes } : { offset: minutes })
  };
  return lexicalSign({
    type: "schedule-sign",
    rule: leading ? "hpsg.lex.schedule.activityTiming.quantityFirst" : "hpsg.lex.schedule.activityTiming.relationFirst",
    tokens,
    synsem: {
      head: { schedule: { sourceRanges: [range], activityTiming: [activityTiming] } },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    score: 52 + tokens.length
  });
}

export function quantityFirstActivityTimingRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.activityTiming.quantityFirst", (context, start) => {
    const sign = measuredActivityOffsetSign(context, start, eventOffsetQuantityAt(context, start));
    return sign ? [sign] : [];
  });
}

/**
 * Quantity-first event offsets are the ordinary English inverse of
 * relation-first forms: `30 min before breakfast`, `half an hour after food`.
 * They project to the same canonical event-offset feature as `before meals
 * 30 minutes`, so ordering is grammar rather than a separate semantic model.
 */
/** Immediate modifies a RELATIVE event when it governs before/after + event.
 * It is zero distance from that event, not an additional stat administration.
 */
function zeroEventOffsetSign(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const immediate = context.tokens[start];
  const relationToken = context.tokens[start + 1];
  if (!immediate || !relationToken || context.state.consumed.has(immediate.index) ||
      context.state.consumed.has(relationToken.index) ||
      EVENT_TIMING_TOKENS[normalizeTokenLower(immediate)] !== EventTiming.Immediate ||
      sourceRangeAttachmentClass(context, immediate.sourceStart, immediate.sourceEnd) === "procedure") {
    return undefined;
  }
  const relation = mealRelationFromToken(normalizeTokenLower(relationToken));
  if (relation !== "before" && relation !== "after") return undefined;
  const expression = eventExpressionPartsAt(context, start + 2);
  const event = relatedEventTimingExpression(expression.parts, relation);
  const timing = event?.timing;
  const qualifiedEnd = qualifiedMealStateNominalEnd(context.tokens, start + 2, context.options, context.state.input);
  if (qualifiedEnd !== undefined && (!event || qualifiedEnd > start + 2 + event.length)) {
    const list = relatedEventSpanAt(context, start + 2, relation, true, 1, undefined, index =>
      index === start + 2 ? qualifiedEnd :
        qualifiedMealStateNominalEnd(context.tokens, index, context.options, context.state.input));
    return authoredEventOffset(context, context.tokens.slice(start, list?.next ?? qualifiedEnd),
      "hpsg.lex.instruction.eventOffset.qualifiedNominal", true);
  }
  if (!event || !timing) return undefined;
  const tokens = [immediate, relationToken, ...expression.members.slice(0, event.length)];
  const events: EventTiming[] = [timing];
  let cursor = start + 2 + event.length;
  while (cursor + 1 < context.limit) {
    const connective = context.tokens[cursor];
    if (!connective || context.state.consumed.has(connective.index)) break;
    const connector = normalizeTokenLower(connective);
    if (!LIST_SEPARATORS.has(connector) ||
        coordinationConnectorKind(connector) === "disjunction") break;
    // Homogeneous coordinated event daughters inherit the leading exact
    // zero offset. Their event anchors remain individually typed; OR remains
    // a choice and is NOT flattened into multiple simultaneous events.
    let tailStart = cursor + 1;
    if (connector === "," && context.tokens[tailStart] &&
        coordinationConnectorKind(normalizeTokenLower(context.tokens[tailStart])) === "conjunction") tailStart++;
    const firstTail = context.tokens[tailStart];
    if (!firstTail || context.state.consumed.has(firstTail.index)) break;
    const firstKey = normalizeTokenLower(firstTail);
    const explicitImmediacy = EVENT_TIMING_TOKENS[firstKey] === EventTiming.Immediate;
    if (explicitImmediacy) {
      const secondTail = context.tokens[tailStart + 1];
      if (!secondTail || context.state.consumed.has(secondTail.index) ||
          mealRelationFromToken(normalizeTokenLower(secondTail)) !== relation) break;
      tailStart += 2;
    } else if (mealRelationFromToken(firstKey) === relation) {
      tailStart += 1;
    }
    const tailExpression = eventExpressionPartsAt(context, tailStart);
    const tailEvent = relatedEventTimingExpression(tailExpression.parts, relation);
    const tailTiming = tailEvent?.timing;
    const qualifiedTail = qualifiedMealStateNominalEnd(context.tokens, tailStart, context.options, context.state.input);
    if (qualifiedTail !== undefined && (!tailEvent || qualifiedTail > tailStart + tailEvent.length)) {
      const list = relatedEventSpanAt(context, tailStart, relation, true, 1, undefined, index =>
        qualifiedMealStateNominalEnd(context.tokens, index, context.options, context.state.input));
      return authoredEventOffset(context, context.tokens.slice(start, list?.next ?? qualifiedTail),
        "hpsg.lex.instruction.eventOffset.qualifiedNominal", true);
    }
    if (!tailEvent || !tailTiming) break;
    const prefixes = context.tokens.slice(cursor + 1, tailStart);
    if (prefixes.some(token => context.state.consumed.has(token.index))) break;
    tokens.push(connective, ...prefixes, ...tailExpression.members.slice(0, tailEvent.length));
    events.push(tailTiming);
    cursor = tailStart + tailEvent.length;
  }
  const sign = lexicalSign({
    type: "schedule-sign", rule: "hpsg.lex.schedule.eventOffset.immediate",
    tokens, synsem: { head: { schedule: { when: events, offset: 0 } },
      valence: {}, cont: { clauseKind: "administration" } },
    score: 42 + tokens.length
  });
  if (events.length > 1) sign.evidence[0].conjunctivePositionCount = events.length;
  return sign;
}

function eventOffsetSchedule(quantity: EventOffsetQuantity, when: EventTiming[]) {
  const { minutes, bound } = quantity;
  if (minutes === undefined) return undefined;
  return bound === "minimum" ? { when, offsetMin: minutes }
    : bound === "maximum" ? { when, offsetMax: minutes } : { when, offset: minutes };
}

function eventOffsetAlternativeSign(
  context: HpsgClauseContext, start: number, end: number,
  eventAlternatives: NonNullable<HpsgScheduleFeature["eventAlternatives"]>,
  registeredInstruction?: CanonicalAdditionalInstructionExpr
): HpsgSign {
  const tokens = context.tokens.slice(start, end);
  return lexicalSign({
    type: "schedule-sign", rule: "hpsg.lex.schedule.eventOffset.alternative",
    tokens, synsem: { head: { schedule: { eventAlternatives,
      sourceRanges: [{ start: tokens[0].sourceStart, end: tokens[tokens.length - 1].sourceEnd }] } },
      valence: registeredInstruction ? { instructions: [registeredInstruction] } : {},
      cont: { clauseKind: "administration" } }, score: 52 + tokens.length
  });
}

function measuredEventOffsetSign(
  context: HpsgClauseContext, start: number, quantity: EventOffsetQuantity
): HpsgSign | undefined {
  // Two complete offset quantities may share one following relation and
  // event nominal. The registered disjunction retains their separate choices.
  const connective = context.tokens[quantity.next];
  const sharedQuantity = connective && !context.state.consumed.has(connective.index) &&
    coordinationConnectorKind(normalizeTokenLower(connective)) === "disjunction"
    ? eventOffsetQuantityAt(context, quantity.next + 1) : undefined;
  const relationIndex = sharedQuantity?.next ?? quantity.next;
  const relationToken = context.tokens[relationIndex];
  if (!relationToken || context.state.consumed.has(relationToken.index)) return undefined;
  const relation = mealRelationFromToken(normalizeTokenLower(relationToken));
  if (relation !== "before" && relation !== "after") return undefined;
  const qualified = qualifiedEventAdviceAt(context, relationIndex);
  if (qualified?.alternative && qualified.start < relationIndex) return undefined;
  if (qualified?.start === relationIndex) {
    if (sourceRangeAttachmentClass(context, context.tokens[start].sourceStart, context.tokens[qualified.end - 1].sourceEnd) !== "administration") {
      return undefined;
    }
    const alternative = !sharedQuantity ? qualified.measuredAlternative : undefined;
    const left = alternative && eventOffsetSchedule(quantity, alternative.left);
    const right = alternative && eventOffsetSchedule(alternative.quantity, alternative.right);
    if (left && right) return eventOffsetAlternativeSign(context, start, qualified.end, [left, right]);
    const unmeasured = !sharedQuantity ? qualified.eventAlternatives : undefined;
    const measuredLeft = unmeasured?.[0].when && eventOffsetSchedule(quantity, unmeasured[0].when);
    // This production owns relation OR relation over one shared event head.
    // A leading measure distributes over compatible BEFORE/AFTER daughters;
    // an explicitly right-measured daughter was handled separately above.
    const rightRelation = unmeasured && mealRelationFromToken(normalizeTokenLower(context.tokens[relationIndex + 2]));
    const measuredRight = (rightRelation === "before" || rightRelation === "after") && unmeasured?.[1].when
      ? eventOffsetSchedule(quantity, unmeasured[1].when) : undefined;
    if (measuredLeft) return eventOffsetAlternativeSign(context, start, qualified.end,
      [measuredLeft, measuredRight ?? unmeasured![1]]);
    return authoredEventOffset(context, context.tokens.slice(start, qualified.end),
      "hpsg.lex.instruction.eventOffset.qualifiedNominal", true);
  }

  const qualifiedEndAt = (start: number): number | undefined => {
    const end = qualifiedMealStateNominalEnd(context.tokens, start, context.options, context.state.input);
    return end !== undefined && tokensAvailable(context, start, end - start) ? end : undefined;
  };
  const precedingConnective = context.tokens[start - 1];
  const priorArms = !sharedQuantity && precedingConnective &&
    !context.state.consumed.has(precedingConnective.index) &&
    coordinationConnectorKind(normalizeTokenLower(precedingConnective)) === "disjunction"
    ? eventOffsetQuantityStartsEndingAt(context, start - 1) : undefined;
  const followsQuantityChoice = Boolean(priorArms?.length);
  const events = relatedEventSpanAt(context, relationIndex + 1, relation, true, 1, undefined, qualifiedEndAt,
    Boolean(sharedQuantity || followsQuantityChoice));
  if (!events) return undefined;
  if (events.hasQualifiedNominal) return authoredEventOffset(context, context.tokens.slice(start, events.next),
    "hpsg.lex.instruction.eventOffset.qualifiedNominal", true);
  // The complete comparison owns both quantities. Its exact second arm
  // cannot independently establish an executable offset.
  if (priorArms?.length) {
    const first = Math.min(...priorArms);
    if (tokensAvailable(context, first, events.next - first)) return undefined;
  }
  const { timings, members: eventTokens } = events;
  const schedule = eventOffsetSchedule(quantity, timings);
  if (sharedQuantity) {
    const right = eventOffsetSchedule(sharedQuantity, timings);
    if (schedule && right) return eventOffsetAlternativeSign(context, start, events.next, [schedule, right]);
  }

  const tokens = [
    ...context.tokens.slice(start, relationIndex),
    relationToken,
    ...eventTokens
  ];
  if (!schedule || sharedQuantity) return authoredEventOffset(context, tokens,
    quantity.ranged || sharedQuantity?.ranged ? undefined : "hpsg.lex.instruction.eventOffset.comparison",
    sharedQuantity !== undefined);

  const sign = lexicalSign({
    type: "schedule-sign",
    rule: "hpsg.lex.schedule.eventOffset.quantityFirst",
    tokens,
    synsem: {
      head: { schedule },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    // This maximal offset+event-list constituent must outrank the otherwise
    // compatible bare-duration plus relation-list analysis.
    score: 52 + tokens.length
  });
  if (events.conjunctive) sign.evidence[0].conjunctivePositionCount = timings.length;
  return sign;
}

export function quantityFirstEventOffsetRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.eventOffset.quantityFirst", (context, start) => {
    const zero = zeroEventOffsetSign(context, start);
    if (zero) return [zero];
    const quantity = eventOffsetQuantityAt(context, start);
    const sign = quantity && measuredEventOffsetSign(context, start, quantity);
    return sign ? [sign] : [];
  });
}

/**
 * Relative event offsets are timing semantics, not treatment duration.
 * `ก่อนอาหารอย่างน้อยครึ่งชั่วโมง` becomes Before Meal + offsetMin 30 min.
 */
export function eventOffsetRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.eventOffset", (context, start) => {
    if (!quantityTokenAvailable(context, start)) return [];
    const relationToken = context.tokens[start];
    const relation = mealRelationFromToken(normalizeTokenLower(relationToken));
    if (relation !== "before" && relation !== "after") return [];

    const qualifiedEndAt = (index: number): number | undefined => {
      const end = qualifiedMealStateNominalEnd(context.tokens, index, context.options, context.state.input);
      return end !== undefined && tokensAvailable(context, index, end - index) ? end : undefined;
    };
    const events = relatedEventSpanAt(context, start + 1, relation, true, 1, undefined, qualifiedEndAt);
    if (!events) return [];
    const { timings, members: eventTokens, next: offsetStart } = events;
    const immediate = context.tokens[offsetStart];
    if (immediate && !context.state.consumed.has(immediate.index) &&
        EVENT_TIMING_TOKENS[normalizeTokenLower(immediate)] === EventTiming.Immediate &&
        sourceRangeAttachmentClass(context, immediate.sourceStart, immediate.sourceEnd) !== "procedure") {
      const tokens = [relationToken, ...eventTokens, immediate];
      if (events.hasQualifiedNominal) return [authoredEventOffset(context, tokens,
        "hpsg.lex.instruction.eventOffset.qualifiedNominal", true)];
      const sign = lexicalSign({
        type: "schedule-sign", rule: "hpsg.lex.schedule.eventOffset.immediate",
        tokens, synsem: { head: { schedule: { when: timings, offset: 0 } },
          valence: {}, cont: { clauseKind: "administration" } },
        score: 42 + tokens.length
      });
      if (events.conjunctive) sign.evidence[0].conjunctivePositionCount = timings.length;
      return [sign];
    }
    const quantity = eventOffsetQuantityAt(context, offsetStart);
    if (!quantity) return [];
    const { value, unit, bound } = quantity;
    // A whole-day constituent following a recurring meal anchor is an
    // ordinary course adjunct, not a displacement from every meal.
    // Fractional-day and quantity-first offsets retain day-scale support.
    if (!bound && unit === FhirPeriodUnit.Day && Number.isInteger(value) && value >= 1) return [];

    const tokens = [
      relationToken,
      ...eventTokens,
      ...context.tokens.slice(offsetStart, quantity.next)
    ];
    if (events.hasQualifiedNominal) return [authoredEventOffset(context, tokens,
      "hpsg.lex.instruction.eventOffset.qualifiedNominal", true)];
    if (quantity.minutes === undefined) return [authoredEventOffset(context, tokens,
      quantity.ranged ? undefined : "hpsg.lex.instruction.eventOffset.comparison")];
    const { minutes } = quantity;
    const schedule = bound === "minimum"
      ? { when: timings, offsetMin: minutes }
      : bound === "maximum"
        ? { when: timings, offsetMax: minutes }
        : { when: timings, offset: minutes };

    const sign = lexicalSign({
      type: "schedule-sign",
      rule: "hpsg.lex.schedule.eventOffset",
      tokens,
      synsem: {
        head: { schedule },
        valence: {},
        cont: { clauseKind: "administration" }
      },
      // Prefer one exact event-offset constituent over an invented treatment
      // duration composed beside a relation-scoped event list.
      score: 52 + tokens.length
    });
    if (events.conjunctive) sign.evidence[0].conjunctivePositionCount = timings.length;
    return [sign];
  });
}

/** "Between breakfast and lunch" bounds when a dose may be taken. It is not a
 * dose at each of the two events. */
function eventWindowSign(context: HpsgClauseContext, start: number, head: string): HpsgSign | undefined {
  const connector = RANGE_HEAD_CONNECTORS.get(head);
  const opening = connector && eventTimingNominalAt(context, start + 1);
  if (!connector || !opening) return undefined;
  const at = start + 1 + opening.event.length;
  const link = quantityTokenAvailable(context, at) ? context.tokens[at] : undefined;
  const closing = link && normalizeTokenLower(link) === connector ? eventTimingNominalAt(context, at + 1) : undefined;
  if (!closing || closing.event.timing === opening.event.timing) return undefined;
  const tokens = tokensAvailable(context, start, at + 1 + closing.event.length - start);
  if (!tokens || sourceRangeAttachmentClass(context, tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd) === "procedure")
    return undefined;
  return lexicalSign({
    type: "schedule-sign",
    rule: "hpsg.lex.schedule.eventPhrase.window",
    tokens,
    synsem: {
      head: { schedule: { eventWindow: { start: opening.event.timing, end: closing.event.timing } } },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    score: 30 + tokens.length
  });
}

export function eventTimingPhraseRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.eventPhrase", (context, start) => {
    const first = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!first || isNegatedEventComplement(context.tokens, start, context.state.consumed, context.options, context.state.input)) {
      return [];
    }
    const firstLower = normalizeTokenLower(first);
    const window = eventWindowSign(context, start, firstLower);
    if (window) return [window];
    const qualified = qualifiedEventAdviceAt(context, start);
    if (qualified) {
      // The selected unmeasured relation contributes one branch beside the
      // measured relation. Both own the same complete event daughter.
      const alternative = qualified.start === start ? qualified.measuredAlternative : undefined;
      const right = alternative && eventOffsetSchedule(alternative.quantity, alternative.right);
      const choices = qualified.start === start ? qualified.eventAlternatives ??
        (alternative && right ? [{ when: alternative.left }, right] : undefined) : undefined;
      // Only the quantity-led rule can decide whether both sides have
      // executable offsets or the complete comparison must stay as advice.
      if (choices && eventOffsetQuantityStartsEndingAt(context, start).length) return [];
      return choices && sourceRangeAttachmentClass(
        context, first.sourceStart, context.tokens[qualified.end - 1].sourceEnd
      ) !== "procedure" ? [eventOffsetAlternativeSign(
        context, start, qualified.end, choices, qualified.registeredInstruction
      )] : [];
    }
    const offsetRelation = mealRelationFromToken(firstLower);
    // An opaque ranged offset still owns its complete event constituent.
    // Its bare anchor cannot compete as an independently executable schedule.
    if ((offsetRelation === "before" || offsetRelation === "after") &&
        eventOffsetRule().match(context, start).some(sign => sign.type === "instruction-sign")) return [];
    const signs: HpsgSign[] = [];

    const second = context.tokens[start + 1];
    const secondLower = second && !context.state.consumed.has(second.index)
      ? normalizeTokenLower(second)
      : undefined;

    const eventExpression = eventExpressionPartsAt(context, start);
    const fixedPhrase = resolveEventTimingExpression(eventExpression.parts);
    if (fixedPhrase && fixedPhrase.length > 1) {
      signs.push(
        lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.eventPhrase.fixed",
          tokens: eventExpression.members.slice(0, fixedPhrase.length),
          synsem: {
            head: { schedule: { when: [fixedPhrase.timing] } },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: 13 + fixedPhrase.length
        })
      );
    }
    if (fixedPhrase && mealAnchorForDaypart(fixedPhrase.timing)) {
      const daypartMealRelation = daypartMealRelationSign(context, start);
      if (daypartMealRelation) signs.push(daypartMealRelation);
    }

    if ((EVENT_PREPOSITIONS.has(firstLower) || EVERY_INTERVAL_TOKENS.has(firstLower)) && secondLower) {
      const nominal = eventTimingNominalAt(context, start + 1);
      if (nominal) {
        const { event, members } = nominal;
        const when = event.timing;
        const tokens = [first, ...members.slice(0, event.length)];
        signs.push(
          lexicalSign({
            type: "schedule-sign",
            rule: "hpsg.lex.schedule.eventPhrase.preposition",
            tokens,
            synsem: {
              // EVERY owns explicit recurrence, even beside a finite NEXT
              // onset. An ordinary AT/IN event retains its existing scope.
              head: { schedule: { when: [when],
                ...(EVERY_INTERVAL_TOKENS.has(firstLower)
                  ? { period: 1, periodUnit: FhirPeriodUnit.Day } : {}) } },
              valence: {},
              cont: { clauseKind: "administration" }
            },
            score: 14 + tokens.length
          })
        );
      }
    }

    const relation = mealRelationFromToken(firstLower);
    if (relation) {
      const coordinated = coordinatedRelatedEventSign(context, start, relation);
      if (coordinated) signs.push(coordinated);
    }
    let combinedMealTiming: EventTiming | undefined;
    if (relation && secondLower) {
      const relatedExpression = eventExpressionPartsAt(context, start + 1);
      const resolvedEvent = relatedEventTimingExpression(relatedExpression.parts, relation);
      combinedMealTiming = resolvedEvent?.timing;
      if (combinedMealTiming && resolvedEvent) {
        signs.push(
          lexicalSign({
            type: "schedule-sign",
            rule: combinedMealTiming === EventTiming["Before Sleep"] ? "hpsg.lex.schedule.eventPhrase.beforeSleep"
              : combinedMealTiming === EventTiming.Wake ? "hpsg.lex.schedule.eventPhrase.afterWake"
              : "hpsg.lex.schedule.eventPhrase.mealRelation",
            tokens: [first, ...relatedExpression.members.slice(0, resolvedEvent.length)],
            synsem: {
              head: { schedule: { when: [combinedMealTiming] } },
              valence: {},
              cont: { clauseKind: "administration" }
            },
            score: 15 + resolvedEvent.length
          })
        );
      }

    }

    if (!combinedMealTiming && relation && secondLower && FOOD_EVENT_ALIASES.has(secondLower)) {
      const combined = relation === MEAL_RELATION_BY_TOKEN.get("before")
        ? EventTiming["Before Meal"]
        : relation === MEAL_RELATION_BY_TOKEN.get("after")
          ? EventTiming["After Meal"]
          : EventTiming.Meal;
      signs.push(
        lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.eventPhrase.foodRelation",
          tokens: [first, second],
          synsem: {
            head: { schedule: { when: [combined] } },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: 16
        })
      );
    }

    return signs.filter((sign) => {
      if (!sign.tokens.length) return true;
      const firstToken = sign.tokens[0];
      const lastToken = sign.tokens[sign.tokens.length - 1];
      return sourceRangeAttachmentClass(
        context, firstToken.sourceStart, lastToken.sourceEnd
      ) !== "procedure";
    });
  });
}

const DAY_ORDER = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun"
] as const;

function dayFromSurface(surface: string): FhirDayOfWeek | undefined {
  const normalized = surface.toLowerCase().replace(/[.]/g, "");
  const day = DAY_OF_WEEK_TOKENS[normalized];
  return day;
}

function expandDayRange(
  startDay: FhirDayOfWeek,
  endDay: FhirDayOfWeek
): FhirDayOfWeek[] {
  const startIndex = DAY_ORDER.indexOf(startDay as typeof DAY_ORDER[number]);
  const endIndex = DAY_ORDER.indexOf(endDay as typeof DAY_ORDER[number]);
  if (startIndex < 0 || endIndex < 0) {
    return [];
  }
  const result: FhirDayOfWeek[] = [];
  let cursor = startIndex;
  while (true) {
    result.push(DAY_ORDER[cursor] as FhirDayOfWeek);
    if (cursor === endIndex) {
      break;
    }
    cursor = (cursor + 1) % DAY_ORDER.length;
  }
  return result;
}

const CALENDAR_MONTH_DAY_PREFIXES_BY_FIRST = new Map<string, Array<readonly string[]>>();
for (const prefix of CALENDAR_MONTH_DAY_FRAMES.prefixes) {
  const bucket = CALENDAR_MONTH_DAY_PREFIXES_BY_FIRST.get(prefix[0]) ?? [];
  bucket.push(prefix);
  CALENDAR_MONTH_DAY_PREFIXES_BY_FIRST.set(prefix[0], bucket);
}

/** "On the 1st and 15th of each month", "on the first day of the month": an
 * ordinal names the date. A word ordinal needs "day"; "first Monday" is not a date. */
function ordinalMonthDaysAt(context: HpsgClauseContext, start: number): { days: number[]; end: number } | undefined {
  const word = (index: number) => index < context.limit ? context.tokens[index]?.original.toLowerCase() : undefined;
  let cursor = start;
  if (/^(?:on|for|from|during)$/u.test(word(cursor) ?? "")) cursor++;
  if (word(cursor) === "the") cursor++;
  if (cursor === start) return undefined;
  const days: number[] = [];
  let through: number | undefined;
  const addThrough = (from: number, to: number) => {
    for (let day = from; day <= to; day++) if (days.indexOf(day) < 0) days.push(day);
  };
  const count = word(cursor) === "first" && word(cursor + 2) === "days"
    ? context.tokens[cursor + 1].value ?? FREQUENCY_NUMBER_WORDS[word(cursor + 1)!] : undefined;
  if (count !== undefined) {
    if (!Number.isInteger(count) || count < 1 || count > 31) return undefined;
    addThrough(1, count);
    cursor += 3;
  } else for (;;) {
    const written = /^(\d{1,2})(?:st|nd|rd|th)$/u.exec(word(cursor) ?? "");
    const day = written ? Number(written[1]) : word(cursor + 1) === "day" ? ORDINAL_WEEK_STAGE_VALUES[word(cursor) ?? ""] : undefined;
    if (!day || day > 31) return undefined;
    if (through !== undefined && day <= through) return undefined;
    addThrough(through ?? day, day);
    through = undefined;
    cursor += word(cursor + 1) === "day" ? 2 : 1;
    let next = cursor;
    if (/^(?:to|through|until|-|–)$/u.test(word(cursor) ?? "")) {
      through = day;
      cursor += word(cursor + 1) === "the" ? 2 : 1;
      continue;
    }
    while (/^(?:,|&|and)$/u.test(word(next) ?? "")) next++;
    if (next === cursor) break;
    cursor = word(next) === "the" ? next + 1 : next;
  }
  const of = word(cursor) === "of" ? 1 : 0;
  if (!/^(?:each|every|the)$/u.test(word(cursor + of) ?? "") || !of && word(cursor) === "the" ||
      word(cursor + of + 1) !== "month") return undefined;
  return { days: days.sort((a, b) => a - b), end: cursor + of + 2 };
}

function monthDaysSign(members: Token[], days: number[]): HpsgSign {
  return lexicalSign({
    type: "schedule-sign", rule: "hpsg.lex.schedule.monthlyDayOfMonth", tokens: members,
    synsem: { head: { schedule: {
      dayOfMonth: days,
      sourceRanges: [{ start: members[0].sourceStart, end: members[members.length - 1].sourceEnd }]
    } }, valence: {}, cont: { clauseKind: "administration" } },
    scheduleFields: ["dayOfMonth"],
    score: 48 + members.length
  });
}

/** A calendar-month day range is a recurrence selector, never a dose range.
 * Both the headed day noun and its explicit monthly complement must be present,
 * so ordinary “1–14 tablets”, duration ranges and menstrual cycle offsets
 * cannot satisfy this constituent.
 * @returns A lexical rule yielding typed calendar-day membership.
 */
export function monthlyDayOfMonthLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.monthlyDayOfMonth", (context, start) => {
    const firstToken = context.tokens[start];
    if (!firstToken) return [];
    const dated = ordinalMonthDaysAt(context, start);
    const datedTokens = dated && tokensAvailable(context, start, dated.end - start);
    if (datedTokens) return [monthDaysSign(datedTokens, dated!.days)];
    const normalizedFirst = normalizeTokenLower(firstToken);
    const canonicalPrefixes = CALENDAR_MONTH_DAY_PREFIXES_BY_FIRST.get(normalizedFirst);
    const surfacePrefixes = normalizedFirst !== firstToken.lower
      ? CALENDAR_MONTH_DAY_PREFIXES_BY_FIRST.get(firstToken.lower) : undefined;
    if (!canonicalPrefixes && !surfacePrefixes) return [];
    const prefixes = canonicalPrefixes && surfacePrefixes
      ? [...surfacePrefixes, ...canonicalPrefixes] : surfacePrefixes ?? canonicalPrefixes!;
    const frames = CALENDAR_MONTH_DAY_FRAMES;
    const read = (index: number): string | undefined =>
      index < context.limit && context.tokens[index]
        ? normalizeTokenLower(context.tokens[index]) : undefined;
    const matches = (parts: readonly string[], index: number): boolean =>
      parts.every((part, offset) => {
        const token = context.tokens[index + offset];
        return token && (read(index + offset) === part || token.lower === part);
      });
    for (const prefix of prefixes) {
      if (!matches(prefix, start)) continue;
      let cursor = start + prefix.length;
      const first = context.tokens[cursor];
      if (!first) continue;
      let lower: number | undefined;
      let upper: number | undefined;
      const compact = read(cursor)?.match(/^(\d{1,2})[-–](\d{1,2})$/u);
      if (compact) {
        lower = Number(compact[1]); upper = Number(compact[2]);
        cursor++;
      } else {
        const firstDay = first.value;
        const connector = read(cursor + 1);
        const secondDay = context.tokens[cursor + 2]?.value;
        if (typeof firstDay === "number" && Number.isInteger(firstDay)) {
          lower = firstDay;
          if (connector && frames.rangeConnectors.indexOf(connector) >= 0 &&
              typeof secondDay === "number" && Number.isInteger(secondDay)) {
            upper = secondDay;
            cursor += 3;
          } else {
            upper = lower;
            cursor++;
          }
        }
      }
      if (lower === undefined || upper === undefined || lower < 1 ||
          upper < lower || upper > 31) continue;
      const days = Array.from({ length: upper - lower + 1 }, (_, index) => lower! + index);
      // Coordinated day ordinals are licensed only within an explicit monthly
      // heading. An unheaded numeric AND remains normal dose/quantity syntax.
      while (cursor + 1 < context.limit) {
        const connector = context.tokens[cursor];
        const head = context.tokens[cursor + 1];
        if (!connector || !head ||
            (frames.listConnectors.indexOf(read(cursor) ?? "") < 0 &&
              frames.listConnectors.indexOf(connector.lower) < 0) ||
            typeof head.value !== "number" || !Number.isInteger(head.value) ||
            head.value < 1 || head.value > 31) break;
        if (days.indexOf(head.value) < 0) days.push(head.value);
        cursor += 2;
      }
      days.sort((a, b) => a - b);
      for (const suffix of frames.suffixes) {
        if (!matches(suffix, cursor)) continue;
        const members = tokensAvailable(context, start, cursor + suffix.length - start);
        if (!members) continue;
        return [monthDaysSign(members, days)];
      }
    }
    return [];
  });
}

/** Existing weekday lexical atoms, shared by schedule signs and complete
 * calendar nominals. No action or execution policy is selected here. */
function weekdayRangeAt(context: QuantityLexicalContext, start: number) {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const first = context.tokens[start], firstLower = normalizeTokenLower(first);
  const abbreviation = (lexicalClasses.clinicalWeekdayAbbreviations as Record<string, FhirDayOfWeek[]>)[firstLower];
  if (abbreviation) return { end: start + 1, dayOfWeek: abbreviation,
    rule: "hpsg.lex.schedule.clinicalWeekdayAbbreviation", score: 13 };
  const next = quantityTokenAvailable(context, start + 1) ? context.tokens[start + 1] : undefined;
  if (EVERY_INTERVAL_TOKENS.has(firstLower) && next) {
    const nextDay = dayFromSurface(normalizeTokenLower(next));
    if (nextDay) return {
      end: start + 2, dayOfWeek: [nextDay], rule: "hpsg.lex.schedule.distributiveWeekday", score: 16
    };
  }
  const hyphen = firstLower.indexOf("-");
  let listParts = hyphen >= 0 && firstLower.indexOf("-", hyphen + 1) >= 0 ? firstLower.split("-") : undefined;
  if (!listParts) {
    for (const separator of COMPACT_LIST_SEPARATORS) {
      if (separator && firstLower.indexOf(separator) >= 0) {
        listParts = splitByLexicalSeparators(firstLower, COMPACT_LIST_SEPARATORS);
        break;
      }
    }
  }
  if (listParts && listParts.length > 1) {
    const days = listParts.map(dayFromSurface);
    if (days.every(Boolean)) return { end: start + 1, dayOfWeek: days as FhirDayOfWeek[],
      rule: "hpsg.lex.schedule.dayList.compact", score: 13 };
  }
  const compactRange = hyphen >= 0 && firstLower.match(/^(.+)-(.+)$/);
  if (compactRange) {
    const firstDay = dayFromSurface(compactRange[1]), lastDay = dayFromSurface(compactRange[2]);
    if (firstDay && lastDay) return { end: start + 1, dayOfWeek: expandDayRange(firstDay, lastDay),
      rule: "hpsg.lex.schedule.dayRange.compact", score: 20 };
  }
  const firstDay = dayFromSurface(firstLower);
  const second = quantityTokenAvailable(context, start + 2) ? context.tokens[start + 2] : undefined;
  if (firstDay && next && second && DAY_RANGE_CONNECTORS.has(normalizeTokenLower(next))) {
    const secondDay = dayFromSurface(normalizeTokenLower(second));
    if (secondDay) return {
      end: start + 3, dayOfWeek: expandDayRange(firstDay, secondDay),
      rule: "hpsg.lex.schedule.dayRange.spelled", score: 20
    };
  }
  const weekly = weeklyWeekdayFromSurface(firstLower);
  const days = firstDay ? [firstDay] : weekly ? [weekly] : getDayOfWeekMeaning(first);
  return days?.length ? { end: start + 1, dayOfWeek: days, rule: undefined, score: 0 } : undefined;
}

/** Conjunction and juxtaposition compose already registered weekday atoms.
 * An authored disjunction remains a choice, not a set of excluded days. */
export function weekdayNominalAt(context: QuantityLexicalContext, start: number) {
  const days: FhirDayOfWeek[] = [];
  let cursor = start, end = start, pendingMember = false, alternative = false;
  while (quantityTokenAvailable(context, cursor)) {
    const atom = weekdayRangeAt(context, cursor);
    if (!atom) {
      if (pendingMember) return undefined;
      break;
    }
    for (const day of atom.dayOfWeek) if (days.indexOf(day) < 0) days.push(day);
    end = cursor = atom.end;
    pendingMember = false;
    while (quantityTokenAvailable(context, cursor)) {
      const word = normalizeTokenLower(context.tokens[cursor]), connector = coordinationConnectorKind(word);
      if (connector === "disjunction") alternative = true;
      if (!LIST_SEPARATORS.has(word) && connector !== "conjunction" && connector !== "disjunction") break;
      cursor++;
      if (connector === "conjunction" || connector === "disjunction") pendingMember = true;
    }
  }
  return days.length && !pendingMember ? { end, dayOfWeek: days, alternative } : undefined;
}

export function dayRangeLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.dayRange", (context, start) => {
    const selected = weekdayRangeAt(context, start);
    if (!selected?.rule) return [];
    return [lexicalSign({
      type: "schedule-sign", rule: selected.rule,
      tokens: context.tokens.slice(start, selected.end),
      synsem: {
        head: { schedule: { dayOfWeek: [...selected.dayOfWeek] } }, valence: {},
        cont: selected.rule === "hpsg.lex.schedule.distributiveWeekday" ? {} : { clauseKind: "administration" }
      },
      score: selected.score
    })];
  });
}

function timingRangeIsProcedureLocalDuration(
  context: HpsgClauseContext,
  start: number,
  end: number
): boolean {
  for (const frame of getProceduralFrames(context)) {
    const definition = frameActionDefinition(frame, context.options);
    if (definition?.procedural) {
      for (const arg of frame.args) {
        if (!arg.span || arg.role !== AdviceArgumentRole.Duration &&
            !(arg.role === AdviceArgumentRole.Time && (arg.quantity || arg.clockAlternatives?.length))) continue;
        if (arg.span.start <= start && end <= arg.span.end) return true;
      }
      continue;
    }
    if (
      definition?.administrationMethod?.code &&
      frame.span.start <= start && end <= frame.span.end
    ) {
      const earlierAdministration = context.tokens.some((candidate) => {
        if (candidate.sourceEnd > frame.span.start) return false;
        return Boolean(
          resolveMedicationInstructionAction(
            normalizeTokenLower(candidate), context.options
          )?.administrationMethod?.code
        );
      });
      if (earlierAdministration) return true;
    }
  }
  return false;
}

function authoredMaximumConstraint(
  context: HpsgClauseContext, tokens: Token[], rateConstraint = false,
  unresolvedMaximum?: CanonicalAdditionalInstructionExpr["unresolvedMaximum"]
): HpsgSign {
  const text = context.state.input.slice(tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd);
  return lexicalSign({
    type: "instruction-sign", rule: rateConstraint ? "hpsg.lex.instruction.rateConstraint" : "hpsg.lex.instruction.maximumPerDaypart",
    tokens, synsem: {
      head: {}, valence: { instructions: [{ text, ...(unresolvedMaximum ? { unresolvedMaximum } : {}) }] }, cont: { clauseKind: "administration" }
    }, score: 35 + tokens.length
  });
}

/**
 * A maximum medication quantity is a typed schedule adjunct, not another
 * administration dose. The full lexical sign owns its source span so a
 * trailing cap cannot be reparsed from Dosage.text after FHIR projection.
 */
export function maximumDosePerPeriodRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.maximumDosePerPeriod", (context, start) => {
    const maximum = maximumDosePerPeriodAt(context, start);
    if (!maximum || maximum.headStart !== start) return [];
    const { tokens: matched, amount, unit, period, headStart, comparative } = maximum;
    // An explicit maximum with a numeric window is a cumulative ceiling.
    // Comparative infusion constraints retain their existing licensed owner.
    const rateHead = maximum.rateDenominator && !("daypart" in period) && !("administration" in period) && (period.period === 1 || comparative) &&
      clinicalRatePeriodUnit(period.periodUnit) && (volumeOrMassTerm(amount, unit) ||
        unit.endsWith("/kg") && clinicalMassTerm(amount, unit.slice(0, -3)))
      ? clinicalRateHeadAt(context, headStart, headStart + matched.length,
          comparative && period.period <= 1, period.period) : undefined;
    // The earlier clinical quantity rule already owns a licensed rate, including
    // its external AT marker. That same constituent cannot also be a dose cap.
    for (const sign of context.clinicalCache.quantityLookahead?.get(rateHead?.marker ?? headStart) ?? [])
      if (sign.synsem.head.dose?.clinicalQuantity?.representation === "rate-quantity") return [];
    const rateConstraint = rateHead?.licensed;
    // Publish the same typed ownership as dimensional quantities. Advice and
    // scalar fallbacks must not compete for a complete maximum's daughters.
    const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
    for (const token of matched) owned.add(token.index);
    if ("daypart" in period || rateConstraint) {
      // Unsupported dimensional constraints and dayparts retain their complete
      // authored instruction without inventing a rate or cumulative limit.
      return [authoredMaximumConstraint(context, matched, Boolean(rateConstraint))];
    }

    return [lexicalSign({
      type: "schedule-sign",
      rule: "hpsg.lex.schedule.maximumDosePerPeriod",
      tokens: matched,
      synsem: {
        head: {
          schedule: {
            ...("administration" in period
              ? { maxDosePerAdministration: [{ amount, unit }] }
              : { maxDosePerPeriod: [{ amount, unit, period: period.period, periodUnit: period.periodUnit }] })
          }
        },
        valence: {},
        cont: { clauseKind: "administration" }
      },
      score: 35 + matched.length
    })];
  });
}

function fixedIntervalMinutes(value: number, unit: FhirPeriodUnit): number | undefined {
  const factor = unit === FhirPeriodUnit.Second ? 1 / 60
    : unit === FhirPeriodUnit.Minute ? 1
    : unit === FhirPeriodUnit.Hour ? 60
    : unit === FhirPeriodUnit.Day ? 24 * 60
    : unit === FhirPeriodUnit.Week ? 7 * 24 * 60
    : undefined;
  if (factor === undefined || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.round(value * factor * 1_000_000) / 1_000_000;
}

function isMaximumWindowLead(context: HpsgClauseContext, start: number): boolean {
  for (let index = start - 2; index >= 0 && index >= start - 6; index--) {
    const lead = maximumCountLeadAt(context, index);
    if (!lead) continue;
    const value = maximumCountValueIndex(context, lead);
    return value < start && start - value <= 2 && context.tokens[value].value !== undefined;
  }
  return false;
}

/** A relation plus a fixed interval denotes a delayed administration, not
 * the length of treatment. The lexical sign owns the complete constituent so
 * generic connector, site and bare-duration analyses cannot split it apart. */
function relativeAdministrationIntervalSign(
  context: HpsgClauseContext,
  start: number,
  firstLower: string,
  recognized?: ClinicalDurationMatch
): HpsgSign | undefined {
  const hasStartLead = NEXT_DAY_START_LEADS.has(firstLower);
  const relationStart = start + (hasStartLead ? 1 : 0);
  const relationLower = hasStartLead && context.tokens[relationStart]
    ? normalizeTokenLower(context.tokens[relationStart]) : firstLower;
  const isPossibleLeadingRelation = relationLower === AdviceRelation.After ||
    relationLower === AdviceRelation.In;
  const relation = isPossibleLeadingRelation
    ? resolveActionRelationSurface(relationLower, ["temporal"])
    : undefined;
  const hasLeadingRelation = relation === AdviceRelation.After || relation === AdviceRelation.In;
  if (hasStartLead && !hasLeadingRelation) return undefined;
  // "no more than 8 in 24 hours": the period is the ceiling's window, not a delay.
  if (relation === AdviceRelation.In && isMaximumWindowLead(context, start)) return undefined;
  const durationStart = relationStart + (hasLeadingRelation ? 1 : 0);
  const duration = recognized ?? clinicalDurationAt(context, durationStart, true);
  // A qualified or ranged interval does not assert an exact administration instant.
  if (!duration || duration.comparator || duration.maximum !== undefined) return undefined;
  // The registered onset relation plus Immediate names the treatment origin;
  // it cannot be selected as the inherited method's run time.
  const hasOriginTail = treatmentStartOriginAt(context, duration.end, durationStart);
  const treatmentOrigin = hasStartLead || hasOriginTail;
  if (!treatmentOrigin && hasLeadingRelation && precedingMethodDurationAt(
    context, start, firstLower, duration
  )) return undefined;
  const trailing = hasLeadingRelation ? undefined : context.tokens[duration.end];
  const trailingRelation = trailing
    ? RELATIVE_INTERVAL_TRAILING_RELATIONS.get(normalizeTokenLower(trailing))
    : undefined;
  if (!treatmentOrigin && !hasLeadingRelation && (!trailing || context.state.consumed.has(trailing.index) ||
      trailingRelation !== AdviceRelation.After)) return undefined;
  const minutes = fixedIntervalMinutes(duration.value, duration.unit);
  const civilMonth = duration.unit === FhirPeriodUnit.Month && Number.isInteger(duration.value) && duration.value > 0;
  if (minutes === undefined && !civilMonth || timingRangeIsProcedureLocalDuration(
    context, context.tokens[durationStart].sourceStart, context.tokens[duration.end - 1].sourceEnd
  )) return undefined;
  const tokens = tokensAvailable(context, start, duration.end - start + (hasOriginTail ? 2 : hasLeadingRelation ? 0 : 1));
  if (!tokens) return undefined;
  const wholeDays = hasStartLead && minutes && minutes % 1440 === 0;
  const schedule: HpsgScheduleFeature = wholeDays
    ? { treatmentStartOffsetDays: minutes / 1440, phaseStartReference: "treatment-day-start" }
    : { administrationOffsetMinutes: minutes,
    relativeAdministrationInterval: { value: duration.value, unit: duration.unit },
    ...(treatmentOrigin ? { treatmentStartOffsetDays: 0 } : {}) };
  return lexicalSign({
    type: "schedule-sign",
    rule: "hpsg.lex.schedule.administrationOffset.relativeInterval",
    tokens,
    synsem: {
      head: { schedule },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    score: 32 + tokens.length
  });
}

function precedingLeadingRelativeAdministrationInterval(
  context: HpsgClauseContext,
  start: number
): boolean {
  const relationToken = context.tokens[start - 1];
  if (!relationToken || context.state.consumed.has(relationToken.index)) return false;
  const lower = normalizeTokenLower(relationToken);
  if (lower !== AdviceRelation.After && lower !== AdviceRelation.In) return false;
  const duration = clinicalDurationAt(context, start, true);
  if (!duration || duration.comparator) return false;
  // A ranged delay still belongs to its temporal relation. Keep its authored
  // window as source text rather than promoting it to treatment duration;
  // the scalar delay field does not license a chosen instant from a range.
  return duration.maximum !== undefined
    ? !precedingMethodDurationAt(context, start - 1, lower, duration)
    : Boolean(relativeAdministrationIntervalSign(context, start - 1, lower, duration));
}

/** The same bounded lexical treatment-period daughter is consumed by the
 * HPSG schedule chart and the regimen seam proposer. A source "for week 1"
 * supplies its finite duration; "from week 2" / "ในสัปดาห์ที่ 2"
 * supplies its onset. Cardinal-first "for 2 weeks" is ordinary duration.
 * This is a lexical constituent, not a separate source-string parser.
 */
const TREATMENT_PERIOD_LEAD_TOKENS = new Set([
  ...lexicalClasses.treatmentPeriodRestrictors,
  ...lexicalClasses.treatmentPeriodBoundLeads,
  ...lexicalClasses.treatmentPeriodStartLeads,
  ...lexicalClasses.treatmentDayLeads
]);
/** "On day 8 of each month" and "on days 1, 8 and 15" select calendar or
 * cycle days; only a complete single day or day range is a treatment phase. */
function treatmentDayEndsAt(tokens: readonly Token[], index: number): boolean {
  const text = (at: number) => tokens[at] ? normalizeTokenLower(tokens[at]) : "";
  const joins = (at: number) => /^[,&/-]$/u.test(text(at)) || coordinationConnectorKind(text(at)) !== "unknown" || RANGE_CONNECTORS.has(text(at));
  if (!tokens[index]) return true;
  if (BODY_SITE_PARTITIVE_CONNECTORS.has(text(index))) return false;
  let member = index;
  while (tokens[member] && joins(member)) member++;
  if (member === index) return true;
  const named = member;
  if (lexicalClasses.treatmentDayLeads.indexOf(text(member)) >= 0) member++;
  if (mapIntervalUnit(text(member)) === "d") member++;
  const day = tokens[member];
  if (!day || day.kind !== LexKind.Number && day.kind !== LexKind.NumberRange) return true;
  const after = tokens[member + 1];

  // "Day 1 and day 8" lists days. "Day 1, 1 tablet" and "day 1, day 2 take
  // one tablet" start another dose, because more than a separator follows.
  return member === named ? Boolean(after && normalizeUnit(text(member + 1)))
    : Boolean(after && !joins(member + 1) && !/^[.;]$/u.test(text(member + 1)));
}
/** A day name right after a dose unit or a daily frequency, not followed by a
 * counted unit: "every day 1 tablet" and "5 days 1 tablet" are not day names. */
function bareTreatmentDayAt(tokens: readonly Token[], start: number): boolean {
  const previous = tokens[start - 1], day = tokens[start + 1];
  if (!previous || !day || day.kind !== LexKind.Number && day.kind !== LexKind.NumberRange ||
      mapIntervalUnit(normalizeTokenLower(tokens[start])) !== "d") return false;
  const lead = normalizeTokenLower(previous), after = tokens[start + 2] && normalizeTokenLower(tokens[start + 2]);
  return Boolean(normalizeUnit(lead) || lexicalClasses.treatmentDayFrequencyLeads.indexOf(lead) >= 0) &&
    !(after && (normalizeUnit(after) || mapIntervalUnit(after)));
}
function treatmentRelativePeriodHeaderAt(tokens: readonly Token[], start: number):
  { tokenEnd: number; offsetDays: number; unit: FhirPeriodUnit.Week | FhirPeriodUnit.Day; bounded: boolean; length?: number; namedDay?: boolean } | undefined {
  // Cheap gate before creating any per-candidate grammar closures; normal
  // medication doses have no treatment-relative week/day introducer.
  const first = tokens[start];
  if (!first || !TREATMENT_PERIOD_LEAD_TOKENS.has(normalizeTokenLower(first)) && !bareTreatmentDayAt(tokens, start)) return undefined;
  let cursor = start;
  const text = (index: number) => tokens[index] ? normalizeTokenLower(tokens[index]) : "";
  if (lexicalClasses.treatmentPeriodRestrictors.indexOf(text(cursor)) >= 0) cursor++;
  const bounded = lexicalClasses.treatmentPeriodBoundLeads.indexOf(text(cursor)) >= 0;
  const starts = lexicalClasses.treatmentPeriodStartLeads.indexOf(text(cursor)) >= 0;
  // "2 tabs day 1" and "1 tab daily days 2-5" leave out "on".
  const bareDay = !bounded && !starts && bareTreatmentDayAt(tokens, cursor);
  const onDay = bareDay || lexicalClasses.treatmentDayLeads.indexOf(text(cursor)) >= 0;
  if (!bounded && !starts && !onDay) return undefined;
  // "On day 1 AND on day 8": neither day of a list is the only one.
  if (onDay && start > 2 && tokens[start - 2].kind === LexKind.Number && mapIntervalUnit(text(start - 3)) === "d" &&
      (/^[,&/]$/u.test(text(start - 1)) || coordinationConnectorKind(text(start - 1)) !== "unknown")) return undefined;
  if (!bareDay) cursor++;
  if (lexicalClasses.treatmentPeriodArticles.indexOf(text(cursor)) >= 0) cursor++;
  let unit = mapIntervalUnit(text(cursor));
  let ordinalToken: Token | undefined;
  let tokenEnd: number;
  if (unit === "wk" || unit === "d") {
    cursor++;
    // A headed ordinal in Thai may have the grammatical particle "ที่",
    // normalized to the same filler class as English "at/the".
    if (tokens[cursor] && ORDINAL_WEEK_STAGE_FILLERS.has(text(cursor))) cursor++;
    ordinalToken = tokens[cursor];
    tokenEnd = cursor + 1;
    if (unit === "d" && (onDay || bounded) && ordinalToken) {
      const range = ordinalToken.kind === LexKind.NumberRange
        ? { low: ordinalToken.low, high: ordinalToken.high, end: tokenEnd }
        : ordinalToken.kind === LexKind.Number && tokens[cursor + 2]?.kind === LexKind.Number &&
            (text(cursor + 1) === "-" || RANGE_CONNECTORS.has(text(cursor + 1)))
        ? { low: ordinalToken.value, high: tokens[cursor + 2].value, end: cursor + 3 } : undefined;
      if (range) return range.low !== undefined && range.high !== undefined && Number.isInteger(range.low) &&
          Number.isInteger(range.high) && range.low >= 1 && range.high > range.low && treatmentDayEndsAt(tokens, range.end)
        ? { tokenEnd: range.end, offsetDays: range.low - 1, unit, bounded: true, length: range.high - range.low + 1, namedDay: onDay } : undefined;
    }
  } else {
    ordinalToken = tokens[cursor];
    unit = mapIntervalUnit(text(cursor + 1));
    // Cardinal-before-unit denotes a quantity of periods, whether written
    // with digits or number words. Only an actual ordinal can precede the
    // unit in an indexed period; unit-first "week two" remains licensed.
    if (!ordinalToken || ordinalToken.kind === LexKind.Number ||
        FREQUENCY_NUMBER_WORDS[text(cursor)] !== undefined ||
        ORDINAL_WEEK_STAGE_VALUES[text(cursor)] === undefined) return undefined;
    tokenEnd = cursor + 2;
  }
  if (!ordinalToken || (unit !== "wk" && unit !== "d")) return undefined;
  const ordinal = ordinalToken.kind === LexKind.Number ? ordinalToken.value :
    ORDINAL_WEEK_STAGE_VALUES[normalizeTokenLower(ordinalToken)];
  if (!ordinal || !Number.isInteger(ordinal) || ordinal < 1) return undefined;
  if (onDay && (unit !== "d" || !treatmentDayEndsAt(tokens, tokenEnd))) return undefined;
  return { tokenEnd, offsetDays: (ordinal - 1) * (unit === "wk" ? 7 : 1),
    unit, bounded: bounded || onDay, namedDay: onDay };
}

/** Does a source lead license a new treatment-relative phase onset? No
 * arbitrary numeric quantity or isolated "in/from" qualifies.
 */
export function treatmentRelativePeriodStartAt(tokens: readonly Token[], start: number):
  { tokenEnd: number; offsetDays: number } | undefined {
  const header = treatmentRelativePeriodHeaderAt(tokens, start);
  return header && !header.bounded
    ? { tokenEnd: header.tokenEnd, offsetDays: header.offsetDays } : undefined;
}

/** NEXT selects a day/daypart relative to the preceding administration phase.
 * The lexical daughter owns its whole phrase and retains the relation in its
 * typed evidence; regimen composition resolves the local day displacement. */
function nextDayScheduleSign(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const onset = nextDayOnsetAt(context.tokens, start, context.limit);
  if (!onset) return undefined;
  const members = tokensAvailable(context, start, onset.tokenEnd - start);
  if (!members) return undefined;
  const event = EVENT_TIMING_TOKENS[normalizeTokenLower(context.tokens[onset.headIndex])];
  return lexicalSign({
    type: "schedule-sign", rule: onset.explicitStart ? NEXT_DAY_ONSET_RULE : NEXT_DAY_SCHEDULE_RULE, tokens: members,
    synsem: { head: { schedule: {
      treatmentStartOffsetDays: 1, phaseStartReference: "treatment-day-start",
      ...(event ? { when: [event] } : {})
    } }, valence: {}, cont: { clauseKind: "administration" } },
    score: 60 + members.length
  });
}

function treatmentRelativePeriodSign(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const header = treatmentRelativePeriodHeaderAt(context.tokens, start);
  if (!header) return undefined;
  const members = tokensAvailable(context, start, header.tokenEnd - start);
  if (!members) return undefined;
  return lexicalSign({
    type: "schedule-sign", rule: header.namedDay ? TREATMENT_DAY_RULE : "hpsg.lex.schedule.treatmentRelativePeriod", tokens: members,
    synsem: { head: { schedule: {
      treatmentStartOffsetDays: header.offsetDays,
      phaseStartReference: "treatment-day-start",
      ...(header.bounded ? { duration: header.length ?? 1, durationUnit: header.unit } : {})
    } }, valence: {}, cont: { clauseKind: "administration" } },
    score: 52 + members.length
  });
}

const COUNT_MARKER_COMPACT_DURATION = new RegExp("^[x*]([0-9]+(?:\\.[0-9]+)?)([\\p{L}-]+)$", "u");

/**
 * A duration noun phrase contributes a quantity and a time dimension. Its
 * governing construction decides whether it is an active course, a rest
 * interval, or a local procedural duration; the lexical daughter does not.
 * @param tokens Existing normalized source tokens, never retokenized text.
 * @param start First token of the duration daughter.
 * @param limit Exclusive end of the containing constituent.
 */
export function durationNominalAt(
  tokens: readonly Token[],
  start: number,
  limit = tokens.length
): HpsgSign | undefined {
  const first = tokens[start];
  if (!first || start >= limit) return undefined;
  const lower = normalizeTokenLower(first);
  const headed = DURATION_LEAD_TOKENS.has(lower);
  const marked = COUNT_MARKER_TOKENS.has(lower);
  const make = (
    end: number, value: number | undefined, unit: FhirPeriodUnit | undefined,
    rule: string, score: number, maximum?: number, upper?: { value: number; unit: FhirPeriodUnit }
  ): HpsgSign | undefined => {
    if (end > limit) return undefined;
    const schedule = buildDurationScheduleFeature(value, unit, maximum);
    if (!schedule) return undefined;
    if (upper && (upper.unit !== unit || rule === PAIRED_REPEATED_DURATION_RULE)) {
      schedule.durationMax = upper.value;
      if (upper.unit !== unit) schedule.durationMaxUnit = upper.unit;
    }
    return lexicalSign({
      type: "schedule-sign", rule, tokens: tokens.slice(start, end),
      synsem: { head: { schedule: {
        ...schedule,
        // An overt course head owns its quantity complement. Bare temporal
        // quantities remain available to relative-event offset constructions.
        ...(headed || marked ? {
          sourceRanges: [{ start: first.sourceStart, end: tokens[end - 1].sourceEnd }]
        } : {})
      } }, valence: {}, cont: { clauseKind: "administration" } },
      score
    });
  };
  const compactPrefixed = compactDurationParts(lower);
  if (compactPrefixed) return make(
    start + 1, compactPrefixed.value, courseDurationUnit(compactPrefixed.unitSurface),
    "hpsg.lex.schedule.duration.compactQuantity", 20
  );
  const compact = lower.match(COUNT_MARKER_COMPACT_DURATION);
  if (compact) return make(
    start + 1, Number(compact[1]), courseDurationUnit(compact[2]),
    "hpsg.lex.schedule.duration.compact", 8
  );
  const splitCompact = lower.match(/^[x*]([0-9]+(?:\.[0-9]+)?)$/);
  if (splitCompact) return make(
    start + 2, Number(splitCompact[1]),
    tokens[start + 1] && courseDurationUnit(normalizeTokenLower(tokens[start + 1])),
    "hpsg.lex.schedule.duration.splitCompact", 9
  );
  const continuation = courseContinuationDurationAt(tokens, start, limit);
  if (continuation) return make(
    continuation.end, continuation.value, continuation.unit,
    "hpsg.lex.schedule.duration.continuation", 18 + continuation.end - start
  );
  // British course shorthand: "for 5/7" days, "x 1/52" weeks, "for 1/12" months.
  // It needs the course head and a closed tail, so a fractional dose stays one.
  const shorthand = (headed || marked) && tokens[start + 1]?.sourceText?.match(/^([1-9][0-9]?)\/(7|52|12)$/u);
  if (shorthand && /^(?:then|[,;.)])?$/u.test(tokens[start + 2] ? normalizeTokenLower(tokens[start + 2]) : ""))
    return make(start + 2, Number(shorthand[1]), shorthand[2] === "7" ? FhirPeriodUnit.Day :
      shorthand[2] === "52" ? FhirPeriodUnit.Week : FhirPeriodUnit.Month,
      "hpsg.lex.schedule.duration.fractionShorthand", 22);
  let cursor = start + (headed || marked ? 1 : 0);
  const article = tokens[cursor];
  const hasArticle = Boolean(article && EVENT_OFFSET_ARTICLES.has(normalizeTokenLower(article)));
  const articleModifiesCount = Boolean(hasArticle &&
    OCCURRENCE_COUNT_MODIFIERS.has(normalizeTokenLower(article)));
  if (hasArticle) cursor += 1;
  const modifier = tokens[cursor];
  const hasFollowingModifier = Boolean(modifier &&
    OCCURRENCE_COUNT_MODIFIERS.has(normalizeTokenLower(modifier)));
  const hasModifier = articleModifiesCount || hasFollowingModifier;
  if (hasFollowingModifier) cursor += 1;
  // An indefinite determiner contributes one across its count modifier;
  // an explicit cardinal below supplies its own value instead.
  if (headed && hasArticle) {
    const unitToken = tokens[cursor];
    const unit = unitToken ? courseDurationUnit(normalizeTokenLower(unitToken)) : undefined;
    if (unit) return make(cursor + 1, 1, unit,
      "hpsg.lex.schedule.duration.indefiniteQuantity", 21);
  }
  if (headed && tokens[cursor] && EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(tokens[cursor]))) cursor += 1;
  // "For the first 2 days" counts the opening days of the course; the ordinal
  // never turns that span into a reason for use.
  const ordinal = tokens[cursor];
  const counted = tokens[cursor + 1];
  if (headed && ordinal && normalizeTokenLower(ordinal) === "first" && counted &&
      tokens[cursor + 2] && courseDurationUnit(normalizeTokenLower(tokens[cursor + 2])) &&
      (counted.kind === LexKind.Number || FREQUENCY_NUMBER_WORDS[normalizeTokenLower(counted)] !== undefined)) cursor += 1;
  // "For a total of 5 days" states the whole length of the course.
  if (headed && tokens[cursor + 2] && normalizeTokenLower(tokens[cursor]) === "total" &&
      normalizeTokenLower(tokens[cursor + 1]) === "of") cursor += 2;
  const following = headed ? followingCourseDurationHeaderAt(tokens, start) : undefined;
  if (following?.implicitSingle) {
    const unit = tokens[following.valueIndex];
    return make(following.tokenEnd, 1,
      unit && courseDurationUnit(normalizeTokenLower(unit)),
      "hpsg.lex.schedule.duration.followingImplicitOne", 21);
  }
  if (following?.duration) {
    const duration = following.duration;
    return make(duration.end, duration.value, duration.unit,
      "hpsg.lex.schedule.duration.quantityModified", 18 + duration.end - start,
      duration.maximum, duration.range?.high);
  }
  if (following) cursor = following.valueIndex;
  const valueToken = tokens[cursor];
  if (!valueToken || cursor >= limit) return undefined;
  const valueWord = normalizeTokenLower(valueToken);
  // The fronted header already selected both timing-cardinal daughters.
  // Keep that complete range when it enters the ordinary duration chart.
  const ranged = following?.range ? undefined : doseRangeNumberAt(tokens, cursor, limit, false,
    token => FREQUENCY_NUMBER_WORDS[normalizeTokenLower(token)]);
  const range = following?.range ?? ranged?.range;
  const pairedConnector = !range && RANGE_HEAD_CONNECTORS.get(valueWord);
  if (pairedConnector) {
    // The shared-unit reading has no connector after its lower number when
    // that endpoint has its own unit. Select the two complete measures.
    const context = { tokens, limit };
    const firstDuration = clinicalDurationAt(context, cursor + 1, false, courseDurationUnit);
    const complete = firstDuration && clinicalDurationRangeAfter(context, firstDuration, courseDurationUnit, pairedConnector);
    return complete && make(complete.end, complete.value, complete.unit,
      PAIRED_REPEATED_DURATION_RULE, 8 + complete.end - cursor, complete.maximum, complete.range.high);
  }
  const value = range?.low ?? (valueToken.kind === LexKind.Number ? valueToken.value :
    headed && valueWord === "first" ? 1 : FREQUENCY_NUMBER_WORDS[valueWord]);
  // Unheaded cardinal words are ambiguous dose modifiers. They need the same
  // duration/continuation license as in the ordinary course grammar.
  if (!headed && !marked && !hasModifier && !range && valueToken.kind !== LexKind.Number) return undefined;
  cursor = following?.range ? following.tokenEnd - 1 : (ranged?.numericIndex ?? cursor) + 1;
  const trailingModifier = tokens[cursor];
  const hasTrailingModifier = headed && trailingModifier &&
    OCCURRENCE_COUNT_MODIFIERS.has(normalizeTokenLower(trailingModifier));
  if (hasTrailingModifier) cursor += 1;
  const unitToken = tokens[cursor];
  const unit = unitToken && courseDurationUnit(normalizeTokenLower(unitToken));
  const rule = hasModifier ? "hpsg.lex.schedule.duration.quantityModified" :
    headed ? hasTrailingModifier ? "hpsg.lex.schedule.duration.postQuantityModified" :
      "hpsg.lex.schedule.duration.for" :
    marked ? "hpsg.lex.schedule.duration.marked" : "hpsg.lex.schedule.duration.bare";
  const score = hasModifier ? 18 + cursor + 1 - start : headed || marked ? 8 : 7;
  // A repeated-unit range is one duration nominal. Its existing selecting
  // construction still decides course versus administration scope.
  const end = cursor + 1;
  // "3 days a week" counts days in each week. It is not a 3-day course.
  if (!headed && !marked && unit === FhirPeriodUnit.Day && end + 1 < limit &&
      /^(?:a|per|each)$/u.test(normalizeTokenLower(tokens[end])) &&
      mapIntervalUnit(normalizeTokenLower(tokens[end + 1])) === FhirPeriodUnit.Week) return undefined;
  const rangeConnector = tokens[end];
  if (unit && value !== undefined && !range && end < limit && rangeConnector &&
      RANGE_CONNECTORS.has(normalizeTokenLower(rangeConnector))) {
    const complete = clinicalDurationRangeAfter({ tokens, limit }, {
      value, unit, unitSurface: normalizeTokenLower(unitToken), end
    }, courseDurationUnit);
    if (complete) return make(complete.end, complete.value, complete.unit,
      rule, score + complete.end - end, complete.maximum, complete.range.high);
  }
  return make(end, value, unit, rule, score, range?.high);
}

export function countAndDurationRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.limit", (context, start) => {
    const token = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!token) {
      return [];
    }
    const lower = normalizeTokenLower(token);
    const signs: HpsgSign[] = [];
    // "3 days a week" stays readable as written: the days are not chosen.
    const perWeek = context.tokens[start + 3];
    if (token.kind === LexKind.Number && perWeek && quantityTokenAvailable(context, start + 3) &&
        mapIntervalUnit(normalizeTokenLower(context.tokens[start + 1])) === FhirPeriodUnit.Day &&
        /^(?:a|per|each)$/u.test(normalizeTokenLower(context.tokens[start + 2])) &&
        mapIntervalUnit(normalizeTokenLower(perWeek)) === FhirPeriodUnit.Week &&
        !DURATION_LEAD_TOKENS.has(normalizeTokenLower(context.tokens[start - 1] ?? token)) &&
        // A separated phrase already stays as its own wording.
        !/[,;.]/u.test(context.state.input.slice(context.tokens[start - 1]?.sourceEnd ?? 0, token.sourceStart)) &&
        !/^[,;.]$/u.test(context.tokens[start - 1]?.original ?? ""))
      return [authoredEventOffset(context, context.tokens.slice(start, start + 4),
        "hpsg.lex.instruction.daysPerWeek", true)];
    const nextDay = nextDayScheduleSign(context, start);
    if (nextDay) return [nextDay];
    const relativePeriod = treatmentRelativePeriodSign(context, start);
    if (relativePeriod) return [relativePeriod];
    const ordinalWeekStage = ordinalWeekStageHeaderAt(context.tokens, start);
    // A prefixed relative period is one larger licensed schedule daughter:
    // "from week 2" / "ในสัปดาห์ที่ 2" must not be reduced to the
    // unanchored "week 2" header with its treatment onset discarded.
    const prefixedRelativePeriod = ordinalWeekStage && (
      start > 0 && treatmentRelativePeriodStartAt(context.tokens, start - 1)
        ?.tokenEnd === ordinalWeekStage.tokenEnd ||
      start > 1 && treatmentRelativePeriodStartAt(context.tokens, start - 2)
        ?.tokenEnd === ordinalWeekStage.tokenEnd
    );
    if (ordinalWeekStage && !prefixedRelativePeriod &&
        ordinalWeekStage.tokenEnd <= context.limit) {
      const members = context.tokens.slice(start, ordinalWeekStage.tokenEnd);
      if (members.every(member => !context.state.consumed.has(member.index))) {
        const schedule: HpsgScheduleFeature = {
          sourceRanges: [{ start: ordinalWeekStage.start, end: ordinalWeekStage.end }]
        };
        return [lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.ordinalWeekStage.header",
          tokens: members,
          synsem: { head: { schedule }, valence: {}, cont: { clauseKind: "administration" } },
          score: 54 + members.length
        })];
      }
    }
    const relativeInterval = relativeAdministrationIntervalSign(context, start, lower);
    if (relativeInterval?.synsem.head.schedule?.treatmentStartOffsetDays !== undefined) return [relativeInterval];
    // FOR can bound the recurring course or the selected administration.
    // Keep its supported duration nominal until selected cadence and source
    // order resolve that scope. Adjacent clinical quantities retain their
    // existing, more specific runtime constituent.
    const durationRelation = resolveActionRelationSurface(lower, ["temporal"]);
    const courseDuration = durationRelation === AdviceRelation.For
      ? durationNominalAt(context.tokens, start, context.limit) : undefined;
    const elapsed = durationRelation && !courseDuration
      ? precedingMethodDurationAt(context, start, lower) : undefined;
    if (elapsed) {
      const members = context.tokens.slice(start + 1, elapsed.end);
      if (members.every(member => !context.state.consumed.has(member.index))) {
        const sign = lexicalSign({ type: "schedule-sign", rule: "hpsg.lex.schedule.administrationDuration.method",
          tokens: [token, ...members], synsem: { head: { schedule: {
            administrationDuration: elapsed.value,
            administrationDurationMax: elapsed.maximum,
            administrationDurationComparator: elapsed.comparator,
            administrationDurationRange: elapsed.range,
            administrationDurationUnit: elapsed.unit,
            sourceRanges: [{ start: token.sourceStart, end: members[members.length - 1].sourceEnd }]
          } }, valence: {}, cont: { clauseKind: "administration" } }, score: 30 + members.length
        });
        if (!elapsed.range && !elapsed.comparator && elapsed.maximum === undefined &&
            members.length === 2 && members[0].kind === LexKind.Number) {
          sign.ownedScheduleDaughterStart = start + 1;
        }
        return [sign];
      }
    }
    if (relativeInterval) return [relativeInterval];
    // The shared duration NP supplies one lexical meaning. Clinical scope is
    // decided here for an administration and by the cycle construction for a
    // rest interval; neither consumer maintains its own duration interpreter.
    if (precedingLeadingRelativeAdministrationInterval(context, start)) return signs;
    const duration = courseDuration ?? (context.clinicalCache.ownedScheduleDaughterStarts?.has(start)
      ? undefined : durationNominalAt(context.tokens, start, context.limit));
    if (duration) {
      const previous = context.tokens[start - 1];
      const bare = token.kind === LexKind.Number || RANGE_HEAD_CONNECTORS.has(lower);
      const intervalOwned = bare && previous &&
        (EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(previous)) ||
         RANGE_CONNECTORS.has(normalizeTokenLower(previous)));
      const next = context.tokens[duration.span.end];
      const sharedQuantity = bare && next && coordinationConnectorKind(normalizeTokenLower(next)) === "disjunction"
        ? eventOffsetQuantityAt(context, start) : undefined;
      const governor = bare && next && mealRelationFromToken(normalizeTokenLower(next));
      const activityOwned = bare && (semanticActivityWindowAt(context, duration.span.end, true) ||
        (governor === "before" || governor === "after") && qualifiedEventAdviceAt(context, duration.span.end) ||
        opaqueEventOffsetTokens(context, start, duration.span.end) ||
        sharedQuantity && measuredEventOffsetSign(context, start, sharedQuantity));
      // A bounded temporal nominal is not a course merely because its event
      // complement is unregistered. Its source remains available as advice.
      const boundedNominalOwned = bare && previous &&
        DURATION_ARGUMENT_LEAD_TOKENS.has(normalizeTokenLower(previous)) &&
        !DURATION_LEAD_TOKENS.has(normalizeTokenLower(previous));
      if (!intervalOwned && !activityOwned && !boundedNominalOwned &&
          duration.tokens.every(member => !context.state.consumed.has(member.index)) &&
          !timingRangeIsProcedureLocalDuration(
            context, token.sourceStart, duration.tokens[duration.tokens.length - 1].sourceEnd
          )) {
        // The headed duration licenses both its measure and its attachment.
        if (courseDuration && duration.tokens.length === 3 && duration.tokens[1].kind === LexKind.Number &&
            duration.synsem.head.schedule?.durationMax === undefined) duration.ownedScheduleDaughterStart = start + 1;
        return [duration];
      }
    }
    // The existing FOR relation selects a complete bounded occurrence count,
    // just as it selects an exact count below. Its marker cannot become PRN.
    const maximumStart = durationRelation === AdviceRelation.For ? start + 1 : start;
    const maximumLower = maximumStart === start ? lower : context.tokens[maximumStart] &&
      normalizeTokenLower(context.tokens[maximumStart]);
    const maximumHead = maximumLower && MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(maximumLower)
      ? maximumCountLeadAt(context, maximumStart, maximumLower) : undefined;
    const maximum = maximumHead ? maximumOccurrenceAt(context, maximumStart, maximumHead) : undefined;
    if (maximum?.headStart === maximumStart) {
      const { tokens: maximumTokens, count: countValue, period } = maximum;
      const matched = maximumStart === start ? maximumTokens : [token, ...maximumTokens];
      if (period && ("daypart" in period || "administration" in period || period.rolling &&
          period.periodUnit !== FhirPeriodUnit.Hour && period.periodUnit !== FhirPeriodUnit.Minute &&
          period.periodUnit !== FhirPeriodUnit.Second)) {
        // Elapsed-unit occurrence caps use the existing rolling ledger. Dayparts
        // and rolling civil periods remain complete authored instructions.
        const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
        for (const token of matched) owned.add(token.index);
        return [authoredMaximumConstraint(context, matched, false, {
          count: countValue, scope: "administration" in period ? "administration" : "period"
        })];
      }
      if (period) {
        signs.push(lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.occurrenceCap.maximum",
          tokens: matched,
          synsem: {
            head: {
              schedule: {
                sourceRanges: [{ start: matched[0].sourceStart, end: matched[matched.length - 1].sourceEnd }],
                occurrenceCap: {
                  max: countValue,
                  period: period.period,
                  periodUnit: period.periodUnit
                }
              }
            },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: 25 + matched.length
        }));
        return signs;
      }
      signs.push(lexicalSign({
        type: "schedule-sign",
        rule: "hpsg.lex.schedule.count.maximum",
        tokens: matched,
        synsem: {
          head: { schedule: { countMax: countValue,
            sourceRanges: [{ start: matched[0].sourceStart, end: matched[matched.length - 1].sourceEnd }] } },
          valence: {},
          cont: { clauseKind: "administration" }
        },
        score: 18 + matched.length
      }));
      return signs;
    }
    const additional = additionalOccurrenceAt(context, start);
    if (additional !== undefined) {
      const matched = context.tokens.slice(start, start + 3);
      const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
      for (const member of matched) owned.add(member.index);
      return [lexicalSign({
        type: "schedule-sign", rule: "hpsg.lex.schedule.count.additional",
        tokens: matched,
        synsem: { head: { schedule: { count: additional } }, valence: {},
          cont: { clauseKind: "administration" } },
        score: 22
      })];
    }
    const trailingOccurrenceToken = context.tokens[start + 1];
    const trailingTotalToken = context.tokens[start + 2];
    const trailingCountValue = exactCountCardinalValue(token);
    if (
      trailingCountValue !== undefined &&
      trailingOccurrenceToken && !context.state.consumed.has(trailingOccurrenceToken.index) &&
      OCCURRENCE_COUNT_WORDS.has(normalizeTokenLower(trailingOccurrenceToken)) &&
      trailingTotalToken && !context.state.consumed.has(trailingTotalToken.index) &&
      normalizeTokenLower(trailingTotalToken) === "total"
    ) {
      const matched = [token, trailingOccurrenceToken, trailingTotalToken];
      return [lexicalSign({
        type: "schedule-sign",
        rule: "hpsg.lex.schedule.count.trailingTotal",
        tokens: matched,
        synsem: {
          head: { schedule: { count: trailingCountValue } },
          valence: {},
          cont: { clauseKind: "administration" }
        },
        score: 18 + matched.length
      })];
    }
    // Remaining count constructions select an occurrence noun or omit it.
    // A following time unit belongs exclusively to durationNominalAt above.
    const compactCount = compactMarkedCountValue(token);
    if (compactCount !== undefined) {
      const next = context.tokens[start + 1];
      if (next && mapIntervalUnit(normalizeTokenLower(next))) return signs;
      const occurrence = next && !context.state.consumed.has(next.index) &&
        OCCURRENCE_COUNT_WORDS.has(normalizeTokenLower(next)) ? next : undefined;
      const matched = occurrence ? [token, occurrence] : [token];
      return [lexicalSign({
        type: "schedule-sign", rule: "hpsg.lex.schedule.count.compact", tokens: matched,
        synsem: { head: { schedule: { count: compactCount } },
          valence: {}, cont: { clauseKind: "administration" } },
        score: occurrence ? 7 : 6
      })];
    }
    const marked = markedOccurrenceAt(context, start, lower);
    if (marked) {
      const matched = marked.tokens;
      if (marked.count === undefined) {
        // Neither endpoint of a ranged count can be used as a dose.
        const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
        for (const member of matched) owned.add(member.index);
        return signs;
      }
      signs.push(lexicalSign({
        type: "schedule-sign",
        rule: marked.headed ? "hpsg.lex.schedule.count.for" : "hpsg.lex.schedule.count.marked",
        tokens: matched,
        synsem: { head: { schedule: { count: marked.count } }, valence: {},
          cont: { clauseKind: "administration" } },
        score: marked.headed ? 22 : 8
      }));
    }
    return signs;
  });
}

const CLOCK_WINDOW_HEADS = new Set(lexicalClasses.clockWindowFrames.map(frame => frame[0]));

function clockWindowSign(
  context: HpsgClauseContext, start: number, clockStart: number,
  left: ReturnType<typeof parseClockAt>, expectedConnector?: string
): HpsgSign | undefined {
  const first = context.tokens[clockStart];
  if (!first || context.state.consumed.has(first.index)) return;
  // A headed interval may license one bare hour through its closing meridiem.
  if (!left && (!expectedConnector || first.kind !== LexKind.Number ||
      first.value === undefined || first.value < 1 || first.value > 12 ||
      !/^\p{Nd}{1,2}$/u.test(normalizeTokenLower(first)))) return;
  const openingLength = left?.tokens.length ?? 1;
  const seam = clockStart + openingLength;
  const connector = context.tokens[seam];
  if (!connector || seam + 1 >= context.limit || context.state.consumed.has(connector.index)) return;
  const join = normalizeTokenLower(connector);
  if (expectedConnector ? join !== expectedConnector : !RANGE_CONNECTORS.has(join)) return;
  for (const index of [clockStart, seam + 1]) {
    const token = context.tokens[index];
    if (context.clinicalCache.quantityTokenIndices?.has(token.index) ||
        context.clinicalCache.unlicensedRateTokenIndices?.has(token.index)) return;
  }
  const right = parseClockAt(context.tokens, seam + 1, context.limit, context.state.consumed);
  if (!right || seam + 1 + right.tokens.length > context.limit) return;
  if (!left && !right.explicitMeridiem) return;
  // Keep zero-padded 24-hour spellings. A bare hour or a shorter range
  // spelling may share the final meridiem across noon or midnight.
  let opening = left?.value ?? (first.value! < 10 ? "0" : "") + first.value + ":00:00";
  // A clock with authored seconds is complete; it is not meridiem shorthand.
  if (right.explicitMeridiem && !left?.explicitMeridiem && !left?.secondsSpecified && openingLength === 1 &&
      !/^@?0[0-9][:.]/.test(normalizeTokenLower(first))) {
    const hour = Number(opening.slice(0, 2));
    if (hour >= 1 && hour <= 12) {
      const endHour = Number(right.value.slice(0, 2));
      let startHour = hour % 12 + (endHour >= 12 ? 12 : 0);
      if (startHour > endHour || startHour === endHour && opening.slice(2) > right.value.slice(2))
        startHour = (startHour + 12) % 24;
      opening = (startHour < 10 ? "0" : "") + startHour + opening.slice(2);
    }
  }
  return lexicalSign({
    type: "schedule-sign", rule: "hpsg.lex.schedule.clockWindow",
    tokens: context.tokens.slice(start, seam + 1 + right.tokens.length),
    synsem: {
      head: { schedule: { clockWindow: { start: opening, end: right.value, endInclusive: true } } },
      valence: {}, cont: { clauseKind: "administration" }
    }, score: 26 + openingLength + right.tokens.length
  });
}

export function timeOfDayRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.timeOfDay", (context, start) => {
    const windowHead = context.tokens[start];
    if (windowHead && context.clinicalCache.quantityTokenIndices?.has(windowHead.index)) return [];
    const windowHeadLower = windowHead ? normalizeTokenLower(windowHead) : "";
    if (windowHead && CLOCK_WINDOW_HEADS.has(windowHeadLower)) for (const [head, join] of lexicalClasses.clockWindowFrames) {
      if (windowHeadLower !== head) continue;
      const clockLead = context.tokens[start + 1];
      const clockStart = start + 1 + (clockLead && CLOCK_LEAD_TOKENS.has(normalizeTokenLower(clockLead)) ? 1 : 0);
      const left = parseClockAt(context.tokens, clockStart, context.limit, context.state.consumed);
      const window = clockWindowSign(context, start, clockStart, left, join);
      if (window) return [window];
    }
    let cursor = start;
    const consumed: Token[] = [];
    while (cursor < context.limit) {
      const connector = context.tokens[cursor];
      const lower = connector ? normalizeTokenLower(connector) : "";
      if (!connector || context.state.consumed.has(connector.index) || !isClockListSeparator(lower)) {
        break;
      }
      consumed.push(connector);
      cursor += 1;
    }
    const lead = context.tokens[cursor];
    if (!lead || context.state.consumed.has(lead.index)) {
      return [];
    }
    const leadLower = normalizeTokenLower(lead);
    if (CLOCK_LEAD_TOKENS.has(leadLower)) {
      consumed.push(lead);
      cursor += 1;
    }

    const timeOfDay: string[] = [];
    let pendingSeparator: Token | undefined;
    while (cursor < context.limit) {
      const token = context.tokens[cursor];
      // Complete medication quantities own their numeric daughters, even after
      // AT. A clock cannot detach an endpoint from their typed quantity span.
      if (!token || context.state.consumed.has(token.index) ||
          context.clinicalCache.quantityTokenIndices?.has(token.index) ||
          context.clinicalCache.unlicensedRateTokenIndices?.has(token.index)) {
        break;
      }
      const parsed = parseClockAt(context.tokens, cursor, context.limit, context.state.consumed);
      if (!parsed) {
        break;
      }
      // A selected BEFORE/AFTER clock of a measured procedure is a time
      // reference. Its exact hour is already owned by that action.
      const governor = context.tokens[cursor - 1];
      const leadWord = governor && normalizeTokenLower(governor);
      const relative = leadWord && resolveActionRelationSurface(leadWord);
      // A coordinated clock may inherit its relation. Cover the connector
      // and clock together so its number cannot form a second dose.
      const procedure = leadWord && (relative === AdviceRelation.Before || relative === AdviceRelation.After ||
          isClockListSeparator(leadWord) || coordinationConnectorKind(leadWord) === "disjunction") &&
        relativeClockProcedure(context, token.sourceStart, parsed.value);
      if (procedure) {
        if (cursor !== start || context.state.consumed.has(governor.index)) break;
        // Keep the selected window together. Its internal clock bounds
        // cannot independently supply a dose or a daypart.
        const window = procedure.args.find(arg => arg.clockAlternatives?.length && arg.span?.start === governor.sourceStart);
        let end = cursor + parsed.tokens.length;
        if (window?.span) {
          while (end < context.limit && context.tokens[end].sourceEnd <= window.span.end) {
            if (context.state.consumed.has(context.tokens[end].index)) return [];
            end++;
          }
        }
        return [lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.procedureRelativeClock",
          tokens: context.tokens.slice(cursor - 1, end),
          synsem: {
            head: { schedule: { timeOfDay: [parsed.value], attachmentClass: "procedure" } },
            valence: {}, cont: { clauseKind: "administration" }
          },
          score: 11
        })];
      }
      // Two complete clocks linked by a range connector define one
      // window. The same clocks linked by a list separator remain additive.
      if (timeOfDay.length === 0) {
        const window = clockWindowSign(context, start, cursor, parsed);
        if (window) return [window];
      }
      // A separator belongs to the list only with its next complete clock.
      // Keep an Oxford comma before AND outside the preceding clock daughter.
      // Each separator admitted by isClockListSeparator is additive
      // between two complete clocks, including the compact list form.
      if (pendingSeparator) consumed.push(pendingSeparator);
      consumed.push(...parsed.tokens);
      timeOfDay.push(parsed.value);
      cursor += parsed.tokens.length;
      const separator = context.tokens[cursor];
      if (!separator || context.state.consumed.has(separator.index)) {
        break;
      }
      const separatorLower = normalizeTokenLower(separator);
      if (!isClockListSeparator(separatorLower)) {
        break;
      }
      pendingSeparator = separator;
      cursor += 1;
    }

    if (!timeOfDay.length) {
      return [];
    }
    const sign = lexicalSign({
      type: "schedule-sign",
      rule: "hpsg.lex.schedule.timeOfDay",
      tokens: consumed,
      synsem: {
        head: { schedule: { timeOfDay } },
        valence: {},
        cont: { clauseKind: "administration" }
      },
      score: 10 + timeOfDay.length
    });
    if (timeOfDay.length > 1) sign.evidence[0].conjunctivePositionCount = timeOfDay.length;
    return [sign];
  });
}

export function isScheduleLead(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens[index];
  if (!token || context.state.consumed.has(token.index)) {
    return false;
  }
  const lower = normalizeTokenLower(token);
  if (EVENT_TIMING_TOKENS[lower]) return !isNegatedEventComplement(context.tokens, index, context.state.consumed,
    context.options, context.state.input) &&
    !qualifiedEventAdviceAt(context, index);
  if (monthlyOrdinalWeekdaySign(context, index)) return true;
  // Keep a complete bounded event constituent with timing after punctuation;
  // its governor alone must not become an independent advice fragment.
  if (isEventOffsetBoundLead(context, index, lower)) {
    const quantity = eventOffsetQuantityAt(context, index);
    if ((quantity && measuredEventOffsetSign(context, index, quantity)) ||
        measuredActivityOffsetSign(context, index, quantity)) return true;
  }
  // A licensed leading relative interval locates the administration.
  // The existing timing sign still excludes procedure-owned durations.
  if ((lower === AdviceRelation.In || lower === AdviceRelation.After) &&
      precedingLeadingRelativeAdministrationInterval(context, index + 1)) return true;
  // Reuse the same typed duration constituent as the clause chart. Generic
  // administration advice must not consume its FOR + amount prefix and leave
  // only the unit behind, while procedure-owned durations stay procedural.
  if (DURATION_LEAD_TOKENS.has(lower) && countAndDurationRule().match(context, index).some(sign =>
    sign.synsem.head.schedule?.duration !== undefined &&
    sign.synsem.head.schedule.attachmentClass !== "procedure"
  )) return true;
  if (token.kind === LexKind.Number && token.value !== undefined) {
    const unitToken = context.tokens[index + 1];
    const unit = unitToken ? mapIntervalUnit(normalizeTokenLower(unitToken)) : undefined;
    if (unit) {
      const window = semanticActivityWindowAt(context, index + 2, true);
      if (window) return true;
      // The complete selected quantity owns any shared relation after a
      // second measured alternative; index + 2 need not be the relation.
      const quantity = eventOffsetQuantityAt(context, index);
      if (quantity && measuredEventOffsetSign(context, index, quantity)) return true;
    }
  }
  if (compactFrequencyParts(lower)) return true;
  if (
    timingAbbreviationAt(token, lower) ||
    WORD_FREQUENCIES[lower] ||
    EVERY_INTERVAL_TOKENS.has(lower) ||
    FREQUENCY_SIMPLE_WORDS[lower] !== undefined ||
    FREQUENCY_NUMBER_WORDS[lower] !== undefined ||
    mapFrequencyAdverb(lower) ||
    mapIntervalUnit(lower) ||
    weekdayRangeAt(context, index) ||
    getDayOfWeekMeaning(token) ||
    parseClockToken(token, context.tokens[index + 1])
  ) {
    return true;
  }
  if (CLOCK_LEAD_TOKENS.has(lower)) {
    const next = context.tokens[index + 1];
    const nextLower = next ? normalizeTokenLower(next) : "";
    return Boolean(
      parseClockAt(context.tokens, index + 1, context.limit, context.state.consumed) ||
      EVENT_TIMING_TOKENS[nextLower] !== undefined
    );
  }
  if (MEAL_RELATION_BY_TOKEN.has(lower)) {
    const next = context.tokens[index + 1];
    const nextLower = next ? normalizeTokenLower(next) : "";
    const parts = eventExpressionPartsAt(context, index + 1).parts;
    return (
      resolveEventTimingExpression(parts) !== undefined ||
      relatedEventTimingExpression(parts, MEAL_RELATION_BY_TOKEN.get(lower)!) !== undefined ||
      FOOD_EVENT_ALIASES.has(nextLower) ||
      SLEEP_EVENT_ALIASES.has(nextLower) ||
      WAKE_EVENT_ALIASES.has(nextLower)
    );
  }
  if (LIST_SEPARATORS.has(lower)) {
    return isScheduleLead(context, index + 1);
  }
  return false;
}


interface OpenEndedMarkerMatch {
  start: number;
  markerStart: number;
  end: number;
  date: MedicationDateListMatch;
}

function openEndedMarkerEnd(tokens: readonly Token[], index: number): { end: number; requiresStartRelation?: boolean } | undefined {
  const surface = (offset: number) => tokens[offset] && normalizeTokenLower(tokens[offset]).replace(/^[.,;:]+|[.,;:]+$/gu, '');
  for (const marker of OPEN_ENDED_MARKERS) {
    if ((marker.excludedPredecessors?.indexOf(surface(index - 1) ?? '') ?? -1) >= 0) continue;
    if (marker.parts.every((part, offset) => surface(index + offset) === part))
      return { end: tokens[index + marker.parts.length - 1].sourceEnd, requiresStartRelation: marker.requiresStartRelation };
  }
  return undefined;
}

function openEndedHasBlockingBoundary(tokens: readonly Token[], start: number, end: number): boolean {
  return tokens.some(token => token.sourceStart >= start && token.sourceEnd <= end && (
    ACTION_COORDINATION_CONNECTORS.has(normalizeTokenLower(token)) ||
    ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(token)) ||
    /[;!?]/u.test(token.original)
  ));
}

function resolveOpenEndedMarkers(
  tokens: readonly Token[],
  spans: readonly MedicationDateListMatch[]
): OpenEndedMarkerMatch[] {
  const output: OpenEndedMarkerMatch[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const marker = openEndedMarkerEnd(tokens, index);
    if (!marker) continue;
    const end = marker.end;
    const markerStart = tokens[index].sourceStart;
    const date = [...spans]
      .filter(span => span.end <= markerStart && !openEndedHasBlockingBoundary(tokens, span.end, markerStart))
      .sort((left, right) => right.end - left.end)[0];
    if (!date) continue;
    if (marker.requiresStartRelation && date.relation !== 'start-inclusive' && date.relation !== 'start-exclusive') continue;
    const event = date.events.length === 1 && !date.unresolved ? date.events[0] : undefined;
    if (!event || (date.relation !== 'event' && date.relation !== 'start-inclusive' && date.relation !== 'start-exclusive')) continue;
    output.push({ start: date.start, markerStart, end, date });
  }
  return output;
}

const OPEN_ENDED_CONTEXT_MARKERS = new WeakMap<HpsgClauseContext, OpenEndedMarkerMatch[]>();
function openEndedContextMarkers(context: HpsgClauseContext): OpenEndedMarkerMatch[] {
  const cached = OPEN_ENDED_CONTEXT_MARKERS.get(context);
  if (cached) return cached;
  const markers = resolveOpenEndedMarkers(context.tokens, context.dateSpans);
  OPEN_ENDED_CONTEXT_MARKERS.set(context, markers);
  return markers;
}

/** Retain an authored relative day ending whose clock remains unresolved. */
function unresolvedRelativeCourseEndSign(
  context: HpsgClauseContext, start: number, endIndex: number
): HpsgSign | undefined {
  const tokens = tokensAvailable(context, start, endIndex - start);
  if (!tokens) return undefined;
  const range = rangeFromTokens(tokens)!;
  const sourceText = context.state.input.slice(range.start, range.end);
  const rule = "hpsg.lex.instruction.relativeCourseEnd";
  return lexicalSign({
    type: "instruction-sign", rule, tokens,
    synsem: { head: {}, valence: { instructions: [{ text: sourceText }] },
      cont: { clauseKind: "administration", clinicalAdjunct: {
        unresolved: true, localRanges: [range],
        evidence: [{ rule, kind: "unresolved", ranges: [range] }]
      } } },
    score: 58 + tokens.length
  });
}

/** An event boundary owns its complete source once. A registered event keeps
 * its identity; neither a known event nor an opaque event invents a date. */
function eventCourseBoundarySign(
  context: HpsgClauseContext, start: number, endIndex: number, edge: "Start" | "End",
  activity?: NonNullable<ReturnType<typeof activityEventNominalAt>>["activity"]
): HpsgSign | undefined {
  const tokens = tokensAvailable(context, start, endIndex - start);
  if (!tokens) return undefined;
  const range = rangeFromTokens(tokens)!;
  const boundary: CanonicalBoundary = {
    anchor: activity ? "coded-event" : "unresolved",
    description: context.state.input.slice(range.start, range.end),
    ...(activity ? { contextCode: { text: activity.display, i18n: activity.i18n,
      coding: activity.coding ? [{ ...activity.coding }] : undefined } } : {})
  };
  const rule = "hpsg.lex.instruction.eventCourse" + edge;
  return lexicalSign({
    type: "instruction-sign", rule, tokens,
    synsem: { head: {}, valence: {},
      cont: { clauseKind: "administration", clinicalAdjunct: {
        ...(edge === "Start" ? { courseStart: boundary } : { courseEnd: boundary }),
        localRanges: [range], evidence: [{ rule, kind: "course-boundary", ranges: [range] }]
      } } },
    score: 58 + tokens.length
  });
}

/** A selected event boundary owns the same trailing clock at either edge. */
function eventBoundaryClockAt(context: HpsgClauseContext, endIndex: number, lead: Token) {
  const trailingLead = context.tokens[endIndex];
  const clockLeadLength = trailingLead && CLOCK_LEAD_TOKENS.has(normalizeTokenLower(trailingLead)) ? 1 : 0;
  const candidate = courseEndClockAt(context.tokens, endIndex + clockLeadLength, context.limit, lead);
  return candidate && (!candidate.event || clockLeadLength || candidate.relation)
    ? { clock: candidate, endIndex: endIndex + clockLeadLength + candidate.tokens.length } : undefined;
}

/** Complete event wording owns the clock; the selected head keeps its labels. */
function clockQualifiedBoundaryActivity(
  activity: NonNullable<ReturnType<typeof activityEventNominalAt>>["activity"], text: string
) {
  return activity ? { ...activity, display: text, i18n: undefined,
    coding: activity.coding ? { ...activity.coding, display: activity.coding.display ?? activity.display,
      i18n: activity.coding.i18n ?? activity.i18n } : undefined
  } : undefined;
}

export function courseStartNominalAt(context: QuantityLexicalContext, start: number) {
  const lead = context.tokens[start];
  if (!lead || !NEXT_DAY_START_LEADS.has(normalizeTokenLower(lead))) return undefined;
  let next = start + 1;
  if (context.tokens[next] && EVENT_PREPOSITIONS.has(normalizeTokenLower(context.tokens[next]))) next++;
  const nominal = activityEventNominalAt(context, next);
  return nominal?.activity || nominal?.hasEventPhase ? { nominal, next } : undefined;
}

function codedCourseStartCondition(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const opening = courseStartNominalAt(context, start);
  if (!opening) return undefined;
  const { nominal, next } = opening;
  const lead = context.tokens[start];
  if (context.dateSpans.some(span => span.start <= lead.sourceStart && span.end > lead.sourceStart)) return undefined;
  const trailing = eventBoundaryClockAt(context, nominal.end, lead);
  const endIndex = trailing?.endIndex ?? nominal.end;
  const end = context.tokens[endIndex - 1].sourceEnd;
  if (preparedUseOwnsActivity(context, lead.sourceStart, end) ||
      sourceRangeAttachmentClass(context, lead.sourceStart, end) !== "administration" ||
      followingProcedureOwnsTemporalAdjunct(context, lead.sourceStart, end)) return undefined;
  const activity = nominal.hasEventPhase ? undefined : nominal.activity;
  return eventCourseBoundarySign(context, start, endIndex, "Start", trailing
    ? clockQualifiedBoundaryActivity(activity, context.state.input.slice(context.tokens[next].sourceStart, end))
    : activity);
}

/** The existing end-nominal selector is shared with action endpoint admission.
 * Recognizing a clock prefix does not take it from its complete coded ending. */
const UNSTATED_SYMPTOM_CHANGES: Readonly<Record<string, string>> = {
  clear: "clear", cleared: "cleared", healed: "healed", resolved: "resolved", better: "better", improved: "improved", worse: "worse",
  "จะหาย": "resolved", "หาย": "resolved", "จะหายดี": "resolved", "จะดีขึ้น": "better", "ดีขึ้น": "better", "จะแย่ลง": "worse"
};

/** "Until the rash clears" and "จนกว่าผื่นจะหาย" name a symptom and how it changes.
 * Neither supplies a date, so the end stays an instruction. */
function symptomStateChangeAt(context: QuantityLexicalContext, start: number):
  { definition: typeof OPEN_ENDED_COURSE_END_CONDITIONS[number]; length: number } | undefined {
  const limit = Math.min(context.limit ?? context.tokens.length, start + 8);
  const words = (from: number, to: number): string => {
    let text = "";
    for (let index = from; index < to; index++)
      text += (index > from && context.tokens[index - 1].sourceEnd !== context.tokens[index].sourceStart ? " " : "") +
        context.tokens[index].original.toLowerCase();
    return text;
  };
  // "Until healed" leaves the symptom unsaid. "Until gone" is about the medicine.
  const bare = UNSTATED_SYMPTOM_CHANGES[words(start, start + 1)] ? start + 1
    : UNSTATED_SYMPTOM_CHANGES[words(start, limit)] ? limit : undefined;
  if (bare !== undefined && (bare >= (context.limit ?? context.tokens.length) || context.tokens[bare]?.kind !== "WORD")) {
    const word = UNSTATED_SYMPTOM_CHANGES[words(start, bare)];
    const display = "Until " + word, change = OPEN_ENDED_COURSE_STATE_CHANGES.get(word)!;
    return { length: bare - start, definition: { kind: "state-change", subjects: [], predicates: [], code: null, display,
      i18n: { en: display, th: "ใช้ยาจนกว่าจะ" + change.th } } as unknown as typeof OPEN_ENDED_COURSE_END_CONDITIONS[number] };
  }
  for (let end = limit; end > start + 1; end--) for (let split = start + 1; split < end; split++) {
    const change = OPEN_ENDED_COURSE_STATE_CHANGES.get(words(split, end).replace(/^จะ\s*/u, ""));
    if (!change) continue;
    const name = words(start, split);
    const general = /^(?:symptoms?|อาการ)$/u.test(name);
    const symptom = general ? undefined : readDefaultSymptomDefinition(name) ??
      (name.startsWith("อาการ") ? readDefaultSymptomDefinition(name.slice("อาการ".length)) : undefined);
    if (!general && !symptom) continue;
    const english = general ? "symptoms" : symptom!.text!.toLowerCase();
    const label = localizedValue(symptom?.i18n, "th");
    // "มีผื่น" shows a noun. A bare predicate such as "ปวด" needs its noun head.
    const thai = general ? "อาการ" : !label ? undefined
      : label.startsWith("อาการ") || localizedValue(symptom!.conditionI18n, "th") === "มี" + label ? label : "อาการ" + label;
    // Keep an authored English verb: "hives resolve", "a rash resolves".
    const verb = words(split, end);
    const display = "Until " + english + " " + (/^[a-z\s]+$/u.test(verb) ? verb : general ? change.en.slice(0, -1) : change.en);
    return { length: end - start, definition: { kind: "state-change", subjects: [], predicates: [], code: null, display,
      i18n: { en: display, ...(thai ? { th: "ใช้ยาจนกว่า" + thai + "จะ" + change.th } : {}) } } as unknown as
        typeof OPEN_ENDED_COURSE_END_CONDITIONS[number] };
  }
  return undefined;
}

export function courseEndNominalAt(context: QuantityLexicalContext, start: number) {
  const lead = context.tokens[start];
  if (!lead || !RELATIVE_TIME_END_LEADS.has(normalizeTokenLower(lead))) return undefined;
  let next = start + 1;
  const clock = courseEndClockAt(context.tokens, next, context.limit);
  if (clock) next += clock.tokens.length;
  const preposition = context.tokens[next];
  if (preposition && NEXT_DAY_PREPOSITIONS.has(normalizeTokenLower(preposition))) next += 1;
  const article = context.tokens[next];
  if (article && EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(article))) next += 1;
  const modifier = context.tokens[next], head = context.tokens[next + 1];
  if (!modifier) return undefined;
  const left = normalizeTokenLower(modifier), right = head ? normalizeTokenLower(head) : "";
  const relativeDay = NEXT_DAY_MODIFIERS.has(left) && NEXT_DAY_HEADS.has(right);
  let nominalLength = relativeDay ? 2 : 0;
  let definition: typeof OPEN_ENDED_COURSE_END_CONDITIONS[number] | undefined;
  if (!relativeDay) {
    // These terminology entries describe UNTIL, not every relative end relation.
    if (!OPEN_ENDED_COURSE_END_LEADS.has(normalizeTokenLower(lead))) return undefined;
    for (const candidate of OPEN_ENDED_COURSE_END_CONDITIONS) {
      const atomic = Boolean(candidate.nominals && candidate.nominals.indexOf(left) >= 0) ||
        candidate.kind === 'event' && candidate.heads?.indexOf(left) !== -1;
      const matches = atomic || (candidate.kind === 'next-event'
        ? candidate.modifiers?.indexOf(left) !== -1 && candidate.heads?.indexOf(right) !== -1
        : candidate.kind === 'state-change' && candidate.subjects?.indexOf(left) !== -1 &&
          candidate.predicates?.indexOf(right) !== -1);
      if (matches) { definition = candidate; nominalLength = atomic ? 1 : 2; break; }
    }
    if (!definition) {
      const change = symptomStateChangeAt(context, next);
      if (change) { definition = change.definition; nominalLength = change.length; }
    }
  }
  return { clock, next, relativeDay, nominalLength, definition };
}

function codedCourseEndCondition(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const lead = context.tokens[start];
  if (!lead || !RELATIVE_TIME_END_LEADS.has(normalizeTokenLower(lead))) return undefined;
  // A dated bound has executable calendar semantics and owns this span.
  if (context.dateSpans.some(span => span.start <= lead.sourceStart && span.end > lead.sourceStart)) {
    return undefined;
  }
  const nominal = courseEndNominalAt(context, start);
  if (!nominal) return undefined;
  const { clock, next, relativeDay } = nominal;
  let { nominalLength, definition } = nominal;
  const event = !relativeDay && (!definition || definition.kind === "event" && context.tokens[next + nominalLength])
    ? activityEventNominalAt(context, next) : undefined;
  if ((event?.hasEventPhase || event?.activity) && event.end > next + nominalLength) definition = undefined;
  if (!relativeDay && !definition) {
    if (!event || !event.activity && !event.hasEventPhase || actionEventRelationAt(context, start) ||
        sourceRangeAttachmentClass(context, lead.sourceStart, context.tokens[event.end - 1].sourceEnd) !== "administration")
      return undefined;
    nominalLength = event.end - next;
  }
  // Every selected end nominal owns the same optional clock complement. It
  // remains part of the ending instruction, never a new recurring dose clock.
  const trailing = eventBoundaryClockAt(context, next + nominalLength, lead);
  const trailingClock = trailing?.clock;
  const endIndex = trailing?.endIndex ?? next + nominalLength;
  const tokens = tokensAvailable(context, start, endIndex - start);
  if (!tokens) return undefined;
  const end = tokens[tokens.length - 1].sourceEnd;
  const sourceText = context.state.input.slice(lead.sourceStart, end);
  if (!definition) {
    if (!event) return unresolvedRelativeCourseEndSign(context, start, endIndex);
    const activity = event.hasEventPhase ? undefined : event.activity;
    // A clock qualifies the complete event text, not its selected concept.
    // Head labels stay with the coding; they cannot replace the full nominal.
    const qualifiedActivity = clock || trailingClock
      ? clockQualifiedBoundaryActivity(activity, context.state.input.slice(lead.sourceEnd, end).trim()) : activity;
    return eventCourseBoundarySign(context, start, endIndex, "End", qualifiedActivity);
  }
  const endClock = clock ?? trailingClock;
  const text = endClock ? sourceText : definition.display;
  const i18n: Record<string, string> = {};
  Object.assign(i18n, definition.i18n);
  if (endClock) {
    // The terminology identifies the end event; its authored clock is a
    // separate typed complement, retained without inventing a calendar date.
    const sourceClock = context.state.input.slice(endClock.tokens[0].sourceStart, endClock.tokens[endClock.tokens.length - 1].sourceEnd);
    for (const locale of Object.keys(i18n)) {
      const localizedClock = endClock.event ? localizedTimeArgument(endClock.event, locale) ?? sourceClock
        : endClock.value ?? sourceClock;
      i18n[locale] = joinLocalizedTokens(locale, [i18n[locale],
        getInstructionActionLocaleAdapter(locale).directTime?.(localizedClock) ?? localizedClock]);
    }
    // The authored locale keeps its complete end nominal and clock; the
    // registered labels supply equivalent wording for other locales.
    i18n[inferMedicationLocale(sourceText, context.options?.locale)] = sourceText;
  }
  return lexicalSign({
    type: 'instruction-sign',
    rule: 'hpsg.lex.instruction.openEndedCourseCondition',
    tokens,
    synsem: {
      head: {},
      // R5 has no executable end-date when the patient visit/clinical
      // outcome is unknown. This is a typed, coded NON-calendar directive,
      // never a fabricated boundsPeriod or asNeeded trigger.
      valence: { instructions: [{
        text,
        i18n,
        evidence: [{
          rule: 'hpsg.lex.instruction.openEndedCourseCondition',
          spans: [{ start: lead.sourceStart, end, text: sourceText }]
        }],
        // Clinical state changes without an independently established
        // terminology identity remain typed, editable, and source-backed.
        // Never borrow a code for a different clinical improvement concept.
        ...(definition.code ? { coding: {
          system: 'http://snomed.info/sct',
          code: definition.code,
          display: definition.display
        } } : {})
      }] },
      cont: { clauseKind: 'administration' }
    },
    score: 58 + tokens.length
  });
}

export function openEndedScheduleRule() {
  return lexicalRule('hpsg.lex.schedule.openEndedDate', (context: HpsgClauseContext, start: number) => {
    const first = context.tokens[start];
    if (!first) return [];
    const match = openEndedContextMarkers(context).find(value => value.start === first.sourceStart);
    if (!match) {
      const condition = codedCourseStartCondition(context, start) ?? codedCourseEndCondition(context, start);
      return condition ? [condition] : [];
    }
    const members = context.tokens
      .slice(start, context.limit)
      .filter(token => token.sourceStart >= match.start && token.sourceEnd <= match.end);
    const event = match.date.events[0];
    const boundsStart = match.date.relation === 'start-exclusive'
      ? shiftCalendarIsoDate(event.isoDate, 1) : event.isoDate;
    if (!boundsStart || !members.length || !members.some(token => token.sourceStart >= match.markerStart)) return [];
    return [lexicalSign({
      type: 'schedule-sign',
      rule: 'hpsg.lex.schedule.openEndedDate',
      tokens: members,
      synsem: {
        head: {
          schedule: {
            boundsStart,
            openEndedStart: true,
            sourceRanges: [{ start: match.start, end: match.end }]
          }
        },
        valence: {},
        cont: { clauseKind: 'administration' }
      },
      score: 42 + members.length
    })];
  });
}


/** A licensed active/rest/repeat phrase, with both duration daughters retained. */
export interface HpsgRecurringCourseConstituent {
  sign: HpsgSign;
  onDuration: FhirQuantity;
  offDuration: FhirQuantity;
  repeatCycle: FhirQuantity;
  repeatCount?: number;
}

const COURSE_REPEAT_HEADS = new Set(
  listMedicationInstructionActions()
    .filter(action => action.semanticClass === "repeat")
    .reduce<string[]>((aliases, action) => aliases.concat(action.aliases ?? []), [])
    .map(alias => alias.toLowerCase().split(/\s+/u)[0])
);

/** Cheap lexical activation only; the course construction must still compose. */
export function hasRecurringCourseCue(tokens: readonly Token[], options?: ParseOptions): boolean {
  return tokens.some(token =>
    COURSE_REPEAT_HEADS.has(token.lower) ||
    COURSE_REPEAT_HEADS.has(normalizeTokenLower(token)) ||
    Boolean(options?.instructionActionMap &&
      resolveMedicationInstructionAction(token.sourceText ?? token.original, options)?.semanticClass === "repeat")
  );
}

function cycleSeamEnd(tokens: readonly Token[], start: number): number {
  let cursor = start;
  while (tokens[cursor] && /^[,;.]$/u.test(tokens[cursor].original)) cursor++;
  const sequence = sequenceConnectorEnd(tokens, cursor);
  if (sequence !== undefined) cursor = sequence;
  else if (tokens[cursor] && coordinationConnectorKind(normalizeTokenLower(tokens[cursor])) === "conjunction") {
    cursor++;
    cursor = sequenceConnectorEnd(tokens, cursor) ?? cursor;
  }
  while (tokens[cursor] && /^[,;.]$/u.test(tokens[cursor].original)) cursor++;
  return cursor;
}

/** Select the registered action head; an object such as 'hold your breath'
 * cannot satisfy the rest-duration complement that follows this constituent. */
function courseActionEnd(
  input: string, tokens: readonly Token[], start: number,
  role: "stop" | "repeat", options?: ParseOptions
): number | undefined {
  const first = tokens[start];
  if (!first) return undefined;
  let matched: number | undefined;
  let canonical = "";
  for (let end = start + 1; end <= tokens.length; end++) {
    const token = tokens[end - 1];
    if (end > start + 1 && (isPunctuation(token.original) ||
        token.kind === LexKind.Number || token.kind === LexKind.NumberRange ||
        DURATION_LEAD_TOKENS.has(normalizeTokenLower(token)))) break;
    canonical += (canonical ? " " : "") + normalizeTokenLower(token);
    const surface = input.slice(first.sourceStart, token.sourceEnd);
    const action = resolveMedicationInstructionAction(surface, options) ??
      resolveMedicationInstructionAction(canonical, options);
    if (action && (action.semanticClass === role || role === "stop" &&
        action.argumentParserConfig?.medicationConditionEffect === "withhold")) matched = end;
    // Once a known action is followed by an independently licensed connective,
    // its lexical span is closed. Unknown object text stays outside its valence.
    if (end > start + 1 && (sequenceConnectorEnd(tokens, end - 1) !== undefined ||
        coordinationConnectorKind(normalizeTokenLower(token)) !== "unknown")) break;
  }
  return matched;
}

/** A registered withholding head selects one complete finite duration NP.
 * Selected Duration arguments retain their registered head/complement order;
 * objects, conditional tails, and negative directives are not medication pauses. */
export function finiteTreatmentPauseAt(
  context: HpsgClauseContext, frame: AdviceFrame, start: number
): { headTokens: Token[]; headSide: "left" | "right"; duration: HpsgSign;
  pause: { durationDays: number; range: { start: number; end: number } } } | undefined {
  if (frame.polarity === AdvicePolarity.Negate) return undefined;
  const definition = frameActionDefinition(frame, context.options);
  if (definition?.semanticClass !== "stop" &&
      definition?.argumentParserConfig?.medicationConditionEffect !== "withhold") return undefined;
  if (isConditionalAdviceFrame(context, frame)) return undefined;
  const selected = frame.args.length === 1 && frame.args[0].role === AdviceArgumentRole.Duration
    ? frame.args[0] : undefined;
  let duration: HpsgSign | undefined;
  let headTokens: Token[];
  let headSide: "left" | "right" = "left";
  if (selected?.span && selected.quantity) {
    const quantity = selected.quantity;
    const relation = selected.relation ?? frame.relation;
    if (quantity.range || quantity.comparator || relation && relation !== AdviceRelation.For) return undefined;
    const unit = quantity.unit === FhirPeriodUnit.Day || quantity.unit === FhirPeriodUnit.Week
      ? quantity.unit : undefined;
    const schedule = buildDurationScheduleFeature(quantity.value, unit);
    if (!schedule) return undefined;
    let first = start;
    while (first < context.limit && context.tokens[first].sourceStart < selected.span.start) first++;
    let end = first;
    while (end < context.limit && context.tokens[end].sourceEnd <= selected.span.end) end++;
    if (first === end || context.tokens[first].sourceStart !== selected.span.start ||
        context.tokens[end - 1].sourceEnd !== selected.span.end) return undefined;
    if (first === start) {
      if (definition?.argumentParser !== "preposed-duration") return undefined;
      const headEnd = courseActionEnd(context.state.input, context.tokens, end, "stop", context.options);
      if (headEnd === undefined || !/^[\s,;.]*$/u.test(
          context.state.input.slice(context.tokens[headEnd - 1].sourceEnd, frame.span.end))) return undefined;
      headTokens = context.tokens.slice(end, headEnd);
      headSide = "right";
    } else {
      if (!/^[\s,;.]*$/u.test(context.state.input.slice(selected.span.end, frame.span.end))) return undefined;
      headTokens = context.tokens.slice(start, first);
    }
    duration = lexicalSign({
      type: "schedule-sign", rule: "hpsg.lex.schedule.duration.selectedProcedure",
      tokens: context.tokens.slice(first, end),
      synsem: { head: { schedule }, valence: {}, cont: { clauseKind: "administration" } }
    });
  } else {
    // The existing compact-duration daughter also licenses HOLD x1wk, whose
    // action frame has not selected a Duration argument of its own.
    const actionEnd = courseActionEnd(context.state.input, context.tokens, start, "stop", context.options);
    if (actionEnd === undefined || actionEnd >= context.limit) return undefined;
    duration = durationNominalAt(context.tokens, actionEnd, context.limit);
    if (!duration) return undefined;
    const last = duration.tokens[duration.tokens.length - 1];
    if (!last || last.sourceEnd > frame.span.end ||
        !/^[\s,;.]*$/u.test(context.state.input.slice(last.sourceEnd, frame.span.end))) return undefined;
    headTokens = context.tokens.slice(start, actionEnd);
  }
  const quantity = durationQuantity(duration);
  const days = quantity?.value === undefined ? undefined :
    quantity.code === FhirPeriodUnit.Day ? quantity.value :
    quantity.code === FhirPeriodUnit.Week ? quantity.value * 7 : undefined;
  if (days === undefined || !Number.isInteger(days) || days <= 0) return undefined;
  return { headTokens, headSide, duration, pause: { durationDays: days, range: { ...frame.span } } };
}

function durationQuantity(sign: HpsgSign): FhirQuantity | undefined {
  const duration = sign.synsem.head.schedule;
  if (duration?.duration === undefined || !duration.durationUnit ||
      duration.durationMax !== undefined) return undefined;
  return { value: duration.duration, unit: duration.durationUnit,
    code: duration.durationUnit, system: "http://unitsofmeasure.org" };
}

function sumCourseDurations(on: FhirQuantity, off: FhirQuantity): FhirQuantity | undefined {
  if (on.value === undefined || off.value === undefined) return undefined;
  if (on.code === off.code) return { ...on, value: on.value + off.value };
  const fixedDays = (quantity: FhirQuantity) => quantity.value === undefined ? undefined :
    quantity.code === FhirPeriodUnit.Day ? quantity.value :
    quantity.code === FhirPeriodUnit.Week ? quantity.value * 7 : undefined;
  const onDays = fixedDays(on), offDays = fixedDays(off);
  return onDays !== undefined && offDays !== undefined
    ? { value: onDays + offDays, unit: FhirPeriodUnit.Day,
        code: FhirPeriodUnit.Day, system: "http://unitsofmeasure.org" }
    : undefined;
}

/**
 * Compose duration + stopped-duration + repetition as one headed course
 * phrase. Ordinary duration morphology, registered action meaning and shared
 * discourse markers are the only language authorities; no whole-SIG regex.
 * @param input Unchanged source for lexical action aliases and provenance.
 * @param tokens Existing normalized source tokens.
 * @param start Candidate active-duration daughter.
 * @param options Caller terminology, including registered action synonyms.
 */
export function recurringCourseAt(
  input: string, tokens: readonly Token[], start: number, options?: ParseOptions
): HpsgRecurringCourseConstituent | undefined {
  const active = durationNominalAt(tokens, start);
  if (!active) return undefined;
  const onDuration = durationQuantity(active);
  if (!onDuration) return undefined;
  const stopStart = cycleSeamEnd(tokens, active.span.end);
  const stopEnd = courseActionEnd(input, tokens, stopStart, "stop", options);
  if (stopEnd === undefined) return undefined;
  const rest = durationNominalAt(tokens, stopEnd);
  if (!rest) return undefined;
  const offDuration = durationQuantity(rest);
  if (!offDuration) return undefined;
  const repeatStart = cycleSeamEnd(tokens, rest.span.end);
  const repeatEnd = courseActionEnd(input, tokens, repeatStart, "repeat", options);
  if (repeatEnd === undefined) return undefined;
  const repeatCycle = sumCourseDurations(onDuration, offDuration);
  if (!repeatCycle) return undefined;
  let end = repeatEnd;
  const countLead = tokens[end];
  const headedCount = countLead && (DURATION_LEAD_TOKENS.has(normalizeTokenLower(countLead)) ||
    COUNT_MARKER_TOKENS.has(normalizeTokenLower(countLead)));
  const compactCount = compactMarkedCountValue(countLead);
  const countIndex = end + (headedCount ? 1 : 0);
  const count = compactCount ?? frequencyCardinalValue(tokens[countIndex]);
  const countNounIndex = compactCount !== undefined ? end + 1 : countIndex + 1;
  const countNoun = tokens[countNounIndex];
  let repeatCount: number | undefined;
  if (count !== undefined && countNoun &&
      CYCLE_COUNT_HEADS.has(normalizeTokenLower(countNoun))) {
    repeatCount = count;
    end = countNounIndex + 1;
  }
  const members = tokens.slice(start, end);
  const schedule: HpsgScheduleFeature = {
    duration: onDuration.value, durationUnit: active.synsem.head.schedule!.durationUnit,
    repeatCycle, ...(repeatCount !== undefined ? { repeatCount } : {}),
    sourceRanges: [{ start: members[0].sourceStart, end: members[members.length - 1].sourceEnd }]
  };
  const synsem = { head: { schedule }, valence: {}, cont: { clauseKind: "administration" as const } };
  const fs = combineSignFeatureStructures(
    active.fs, rest.fs, "recurring-course-phrase", "left", synsem
  );
  if (!fs) return undefined;
  const scheduleFields: NonNullable<HpsgSign["evidence"][number]["scheduleFields"]> =
    ["duration", "durationUnit", "repeatCycle"];
  if (repeatCount !== undefined) scheduleFields.push("repeatCount");
  const sign: HpsgSign = {
    type: "recurring-course-phrase", span: { start: active.span.start, end },
    tokens: members, synsem, fs,
    construction: { kind: "head-adjunct", operation: "repeat-course",
      headSide: "left", leftType: active.type, rightType: rest.type },
    consumedTokenIndices: members.map(token => token.index),
    evidence: [{
      rule: "hpsg.cx.course.active-rest-repeat",
      tokenIndices: members.map(token => token.index), scheduleFields
    }],
    score: 48 + members.length
  };
  return { sign, onDuration, offDuration, repeatCycle, repeatCount };
}

/** Share the same selected cycle constituents with segmentation and the chart. */
export function recurringCourseConstituents(
  input: string, tokens: readonly Token[], options?: ParseOptions
): HpsgRecurringCourseConstituent[] {
  if (!hasRecurringCourseCue(tokens, options)) return [];
  const result: HpsgRecurringCourseConstituent[] = [];
  for (let start = 0; start < tokens.length; start++) {
    const constituent = recurringCourseAt(input, tokens, start, options);
    if (!constituent) continue;
    result.push(constituent);
    start = constituent.sign.span.end - 1;
  }
  return result;
}

export interface CycleSchedule {
  start: number; end: number; sourceText: string; days: number[]; cycles: number; periodDays?: number;
  anchor?: string; events: CanonicalCalendarEventExpr[]; error?: string;
  cycleConcept?: FhirCoding;
  startDay?: number;
  maxTreatmentDays?: number;
  dayOneEvent?: FhirCoding;
  kind?: 'calendar-days' | 'recurring-on-off';
  onDuration?: FhirQuantity;
  offDuration?: FhirQuantity;
  repeatCycle?: FhirQuantity;
  repeatCount?: number;
  unbounded?: boolean;
  /** Selected HPSG phrase reused by chart ownership and schedule projection. */
  sign?: HpsgSign;
}
/** Project the already-composed HPSG course phrase into the shared cycle
 * inventory. This adapter assigns no grammatical meaning from source text. */
function recurringCycles(
  input: string, tokens: readonly Token[], options?: ParseOptions
): CycleSchedule[] {
  return recurringCourseConstituents(input, tokens, options).map(constituent => {
    const { sign, onDuration, offDuration, repeatCycle, repeatCount } = constituent;
    const members = sign.tokens;
    const start = members[0].sourceStart, end = members[members.length - 1].sourceEnd;
    const onDays = onDuration.code === FhirPeriodUnit.Day ? onDuration.value :
      onDuration.code === FhirPeriodUnit.Week && onDuration.value !== undefined
        ? onDuration.value * 7 : undefined;
    const periodDays = repeatCycle.code === FhirPeriodUnit.Day ? repeatCycle.value :
      repeatCycle.code === FhirPeriodUnit.Week && repeatCycle.value !== undefined
        ? repeatCycle.value * 7 : undefined;
    return {
      kind: 'recurring-on-off', start, end, sourceText: input.slice(start, end),
      days: onDays !== undefined && Number.isInteger(onDays) && onDays <= 366
        ? Array.from({ length: onDays }, (_, index) => index + 1) : [],
      cycles: repeatCount ?? 1, periodDays, events: [],
      onDuration, offDuration, repeatCycle, repeatCount,
      unbounded: repeatCount === undefined || undefined, sign,
      error: repeatCount !== undefined &&
        (!Number.isInteger(repeatCount) || repeatCount < 1 || repeatCount > 100)
        ? 'invalid-cycle-size' : undefined
    };
  });
}

/** Recognize finite anchored cycle/day-offset expressions; never guess an absent anchor or cycle length. */
export function recognizeCycles(
  input: string, options?: ParseOptions, sourceTokens?: readonly Token[]
): CycleSchedule[] {
  const tokens = sourceTokens ?? annotateLexTokens(lexInput(input, options));
  const result = recurringCycles(input, tokens, options);
  const cycle = medicationConditionLexicalFeatures(options?.locale ?? inferMedicationLocale(input)).calendar.cycle;
  if (!cycle.cue.test(input)) return result;
  for (const maximum of namedCycleTreatmentMaxima(input, cycle)) {
    const definition = resolveMedicationInstructionConcept(maximum.conceptId, options);
    const cycleConcept = definition && medicationInstructionConceptCodings(definition)[0];
    if (!cycleConcept) continue;
    const { start, end, days } = maximum;
    result.push({ kind: "calendar-days", start, end, sourceText: input.slice(start, end),
      days: [], cycles: 1, events: [], cycleConcept, maxTreatmentDays: days,
      error: "missing-or-unresolved-cycle-anchor" });
  }
  const pattern = new RegExp(cycle.frame, 'giu');
  const dayParts = cycle.dayPart && new RegExp(cycle.dayPart, "giu");
  for (let match = pattern.exec(input); match; match = pattern.exec(input)) {
    const [, namedLead, list, periodValue, namedTail] = match;
    let end = match.index + match[0].length;
    const lead = cycle.startLead.exec(input.slice(end));
    const anchorMatch = lead ? parseMedicationDateListAt(input.slice(end + lead[0].length), 0,
      { ...options, locale: inferMedicationLocale(input, options?.locale ?? 'en') }, true) : undefined;
    if (lead) end += lead[0].length + (anchorMatch ? anchorMatch.end : 0);
    const countMatch = cycle.repeatCount.exec(input.slice(end));
    const count = countMatch?.[1];
    if (countMatch) end += countMatch[0].length;
    // A list of treatment days stays together even without a calendar anchor.
    // A single ordinary day reference still requires a cycle or anchor.
    if (!periodValue && !countMatch && !lead && !namedLead && !namedTail) {
      if (!/\d\s*(?:,|and)\s*\d/iu.test(list)) continue;
      // The final number may introduce the next dose ("days 1–3, 20 mg").
      const after = tokens.find(token => token.sourceStart >= end);
      if (after && normalizeUnit(normalizeTokenLower(after), options)) continue;
    }
    const sourceText = input.slice(match.index, end);
    pattern.lastIndex = Math.max(pattern.lastIndex, end);
    const days: number[] = [];
    let error = appendCycleDays(days, list, dayParts);
    const cycles = count ? Number(count) : 1, periodDays = periodValue ? Number(periodValue) : undefined;
    if (!days.length || cycles < 1 || cycles > 100 || cycles * days.length > 10000) error ??= 'invalid-cycle-size';
    if (periodDays !== undefined && (periodDays < 1 || days.some(d => d > periodDays))) error ??= 'day-outside-cycle';
    if (cycles > 1 && !periodDays) error ??= 'missing-cycle-length';
    if (periodDays && !count) error ??= 'unbounded-cycle-count';
    const anchor = anchorMatch?.events.length === 1 && !anchorMatch.unresolved ? anchorMatch.events[0] : undefined;
    const named = namedLead || namedTail ? cycle.identifyNamedCycle?.(match[0]) : undefined;
    const definition = named && resolveMedicationInstructionConcept(named.conceptId, options);
    const cycleConcept = definition && medicationInstructionConceptCodings(definition)[0];
    const startDay = cycleConcept && named?.startsOnDay && days.length === 1 ? days[0] : undefined;
    if (!anchor || startDay !== undefined) error ??= 'missing-or-unresolved-cycle-anchor';
    const events: CanonicalCalendarEventExpr[] = [];
    if (!error && anchor) for (let cycle = 0; cycle < cycles; cycle++) for (const day of days) {
      const date = new Date(`${anchor.isoDate}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + cycle * (periodDays ?? 0) + day - 1);
      const isoDate = date.toISOString().slice(0, 10);
      events.push({ isoDate, calendar: 'gregory', calendarYear: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1, day: date.getUTCDate(), sourceText, inferredYear: anchor.inferredYear });
    }
    result.push({ kind: 'calendar-days', start: match.index, end, sourceText,
      days: startDay === undefined ? days : [], cycles, cycleConcept, startDay,
      ...(count ? { repeatCount: cycles } : {}),
      periodDays, anchor: anchor?.isoDate, events, error });
  }
  if (result.length && cycle.dayOneDefinitions) for (const definition of cycle.dayOneDefinitions) {
    const pattern = new RegExp(definition.frame, "giu");
    let match = pattern.exec(input);
    if (!match) continue;
    const domainDefinition = resolveMedicationInstructionConcept(definition.cycleConceptId, options);
    const domain = domainDefinition && medicationInstructionConceptCodings(domainDefinition)[0];
    if (!domain || !result.some(member => member.error && !member.dayOneEvent &&
        member.cycleConcept?.system === domain.system && member.cycleConcept?.code === domain.code)) continue;
    const eventDefinition = resolveMedicationInstructionConcept(definition.eventConceptId, options);
    const dayOneEvent = eventDefinition && medicationInstructionConceptCodings(eventDefinition)[0];
    if (!dayOneEvent) continue;
    // The definition is an independent daughter of the selected named cycle.
    // An occurrence date still needs its own authored anchor.
    for (; match; match = pattern.exec(input)) {
      const start = match.index;
      result.push({ kind: "calendar-days", start, end: start + match[0].length, sourceText: match[0],
        days: [], cycles: 1, events: [], cycleConcept: domain, dayOneEvent,
        error: "missing-or-unresolved-cycle-anchor" });
    }
  }
  return result.sort((left, right) => left.start - right.start || right.end - left.end);
}
type CycleClauseContext = Pick<HpsgClauseContext, "state" | "options">;
// Planning and lexical wrappers share one ParserState and its parse options.
const CYCLES_BY_STATE = new WeakMap<CycleClauseContext["state"], CycleSchedule[]>();
export function cycleSchedulesForContext(context: CycleClauseContext): readonly CycleSchedule[] {
  let list = CYCLES_BY_STATE.get(context.state);
  if (!list) {
    list = recognizeCycles(context.state.input, context.options, context.state.tokens);
    CYCLES_BY_STATE.set(context.state, list);
  }
  return list;
}
/** Finite cycles emit exact events; recurring active/rest cycles emit their
 * typed active duration and whole-course repeat interval on the same sign. */
export function cycleScheduleRule() {
  return lexicalRule('hpsg.lex.schedule.finiteCycle', (context, start) => {
    const first = context.tokens[start];
    const cycle = cycleSchedulesForContext(context).find(c => c.start === first?.sourceStart);
    if (!cycle) return [];
    const tokens = context.tokens.slice(start).filter(t => t.sourceStart < cycle.end);
    if (!tokens.length || tokens[tokens.length - 1].sourceEnd > cycle.end) return [];
    // Every recognizable but non-executable cycle is a SINGLE typed
    // calendar-ordinal constituent, even if its anchor/count is invalid.
    // Its day ordinals are NEVER medication doses; preserve the source
    // for correction while retaining the independent prescribed quantity.
    // Executable cycles still produce real calendar events below.
    if (cycle.error) {
      return [lexicalSign({
        type: cycle.cycleConcept ? 'schedule-sign' : 'instruction-sign',
        rule: 'hpsg.lex.instruction.unanchoredCycle',
        tokens,
        synsem: {
          head: { schedule: { cycleDayConstraint: {
            days: cycle.days,
            ...(cycle.cycleConcept ? { cycleConcept: cycle.cycleConcept } : {}),
            ...(cycle.startDay !== undefined ? { startDay: cycle.startDay } : {}),
            ...(cycle.maxTreatmentDays !== undefined ? { maxTreatmentDays: cycle.maxTreatmentDays } : {}),
            ...(cycle.dayOneEvent ? { dayOneEvent: cycle.dayOneEvent, dayOneSourceText: cycle.sourceText } : {}),
            ...(cycle.periodDays !== undefined ? { periodDays: cycle.periodDays } : {}),
            ...(cycle.repeatCount !== undefined ? { cycles: cycle.repeatCount } : {}),
            ...(cycle.anchor ? { anchor: cycle.anchor } : {}),
            reason: cycle.error,
            sourceText: cycle.sourceText
          }, sourceRanges: [{ start: cycle.start, end: cycle.end }] } },
          // Multiple independent counseling actions can follow this cycle.
          // Use the repeatable typed instruction valence, not the singular
          // patientInstruction slot that a subsequent HOLD could overwrite.
          valence: cycle.cycleConcept ? {} : { instructions: [{ text: cycle.sourceText }] },
          cont: { clauseKind: 'administration' }
        },
        scheduleFields: ['cycleDayConstraint'],
        warnings: [formatCycleScheduleWarning(cycle.error,
          resolveCourseLanguage(context.options?.locale, context.options?.i18n,
            resolveSigLocalization(context.options?.locale, context.options?.i18n)))],
        score: 30 + tokens.length
      })];
    }
    if (cycle.sign) return [cycle.sign];
    const schedule = { calendarEvents: cycle.events };
    return [lexicalSign({ type: 'schedule-sign', rule: 'hpsg.lex.schedule.finiteCycle', tokens,
      synsem: { head: { schedule: {
        ...schedule,
        // Calendar day-list ownership retains its exact lexical source.
        sourceRanges: [{ start: cycle.start, end: cycle.end }]
      } }, valence: {}, cont: { clauseKind: 'administration' } },
      scheduleFields: ['calendarEvents'],
      score: 48 + tokens.length })];
  });
}
