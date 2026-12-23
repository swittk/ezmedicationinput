import { isExactTreatmentDayCadence } from "../../timing-summary";
import { preserveSelectedActionOrigin } from "../../action-origin";
import {
  timingCodeForDailyFrequency, mapIntervalUnit, normalizePeriodRange, normalizePeriodValue,
  DOSE_TARGET_EVENT_MEMBERS, compactIntervalParts
} from "../../timing-period";
import { predicateOwnsElapsedWindow } from "../constructions";
import { EvidenceHistory, EvidenceLeaf, type EvidenceSource } from "../evidence-history";
import { exactSourceTokenIndex } from "../source-ranges";
import { hardConditionDelimiter } from "../condition-source";
import { terminalClockStop, weeklyWeekdayFromSurface } from "../lexical-classes";
import { treatmentPeriodLabels } from "../../locale-realization";
import type { ActionValenceSelection } from "../action-valence";
import { framesStartingAt, prepareInstructionCandidates, preposedProcedureTime, selectedActionValenceAt } from "../procedural-context";
import { fitsNumberedWeek, lexicalCompanionTime } from "../schedule-recurrence";
import { stockLetterClass } from "../../unicode-patterns";
import { licensesStockEvent, eventComplementCandidatesAt, eventConstituentLexicalRule, opaqueNominalWord } from "../event-constituents";
import { relatedEventTimingExpression, eventTimingForRelation, mealRelationFromToken, eventExpressionPartsAt,
  eventOffsetQuantityAt, isEventOffsetQualifiedLead, eventOffsetMinutes, type EventOffsetQuantity } from "../event-lexicon";
export { relatedEventTimingExpression, eventOffsetQuantityAt } from "../event-lexicon";
import { incompleteClockRangeAt, clinicalMassTerm, directDoseUnitAfter, medicationAmountAt, precedingMedicationAmountEnd, quantityTokenAvailable, type QuantityLexicalContext } from "../quantity-lexicon";
import type { CanonicalBoundary } from "../../canonical/course";
import { medicationConditionLexicalFeatures, namedCycleTreatmentMaxima } from "../../medication-condition";
import { resolveRegisteredAdditionalInstruction } from "../../advice";
import { isRecurringWeekdayForm } from "../../weekday-wording";
import { clinicalRateHeadAt, clinicalRatePeriodUnit, volumeOrMassTerm } from "./clinical-quantity-rules";
import { frameActionDefinition } from "../../instruction-graph-ownership";
import { isRepeatOccurrence } from "../cadence-argument";
import { clockTimeArgument, repeatPurposeAt } from "../../instruction-action-parser";
import { isAdviceConditionCue } from "../../advice-locale-adapter";
import { ALTERNATE_INTERVAL_LEADS, INTERVAL_ORDINAL_WORDS, ALTERNATE_INTERVAL_QUANTITIES, courseContinuationDurationAt } from "../lexical-classes";
import { courseDurationUnit, followingCourseDurationHeaderAt } from "../timing-lexicon";
import { parseMedicationDateListAt, type MedicationDateListMatch } from "../../date-interpretation";
import { inferMedicationLocale } from "../../locale-detection";
import { lexInput, tokenBoundaryAtOrAfter } from "../../lexer/lex";
import {
  DAY_OF_WEEK_TOKENS,
  EVENT_TIMING_TOKENS,
  TIMING_ABBREVIATIONS,
  WORD_FREQUENCIES
} from "../../maps";
import { annotateLexTokens, getDayOfWeekMeaning, TokenWordClass } from "../../lexer/meaning";
import { LexKind } from "../../lexer/token-types";
import { Token } from "../../parser-state";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, type AdviceFrame, type AdviceArgument, AdviceRelation, EventTiming, FhirDayOfWeek, FhirPeriodUnit, type CanonicalCalendarEventExpr, type CanonicalAdditionalInstructionExpr, type FhirCoding, type FhirQuantity, type ParseOptions, type TextRange } from "../../types";
import {
  eventTimingExpressionAt,
  MAX_EVENT_TIMING_EXPRESSION_PARTS,
  resolveEventTimingExpression,
  eventTimingNominalFacts,
  qualifiedMealStateNominalEnd,
  isAccompanimentClauseBoundary, isExplicitPrnClauseLead,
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
  normalizeMixedPeriodRange,
  parseNumericRange
} from "../timing-lexicon";
import {
  ACTION_COORDINATION_CONNECTORS,
  coordinationConnectorKind,
  ACTION_SEQUENCE_MARKERS,
  OPEN_ENDED_MARKERS,
  OPEN_ENDED_COURSE_END_CONDITIONS,
  OPEN_ENDED_COURSE_END_LEADS,
  DURATION_MEASURE_PREFIXES, DURATION_BOUND_PREFIXES,
  DURATION_COMPLETION_LEADS,
  ALTERNATE_EVENT_CADENCES,
  CALENDAR_EXCLUSION_TOKENS,
  CLOCK_LEAD_TOKENS,
  COMPACT_LIST_SEPARATORS,
  DAY_RANGE_CONNECTORS,
  DAYPART_INTERVAL_TOKENS,
  CALENDAR_MONTH_DAY_FRAMES,
  DOSE_FRACTION_ARTICLES,
  doseRangeNumberAt,
  DURATION_LEAD_TOKENS,
  DURATION_ARGUMENT_LEAD_TOKENS,
  parseClockAt, relativeNoonAt, clockRangeAt, clockOperandStartBefore, framedClockRangeAt,
  NEXT_DAY_MODIFIERS,
  NEXT_DAY_HEADS,
  NEXT_DAY_PREPOSITIONS,
  NEXT_DAY_START_LEADS,
  EVENT_COURSE_START_LEADS,
  RELATIVE_TIME_END_LEADS,
  attachedNumberUnitAt,
  NEXT_DAY_SCHEDULE_RULE,
  NEXT_DAY_ONSET_RULE,
  compactDurationParts,
  compactFrequencyParts, EVENT_ARTICLE_TOKENS, INDEFINITE_COURSE_EVENT_ARTICLES,
  INSTRUCTION_NOMINAL_ARTICLES,
  EVENT_OFFSET_ARTICLES,
  EVENT_OFFSET_FRACTIONS,
  EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES,
  DOSE_COMPARATOR_PREFIXES, DOSE_COMPARATOR_SYMBOLS, doseComparatorPrefixAt, doseComparatorNumberAt,
  EVENT_OFFSET_MINIMUM_LEAD_SEQUENCES,
  EVENT_PREPOSITIONS,
  TIMING_ANAPHORA_PHRASES, matchesTimingAnaphora,
  FOOD_EVENT_ALIASES,
  FREQUENCY_ALTERNATIVE_CONNECTORS,
  LIST_SEPARATORS,
  isClockListSeparator,
  isCompactDaypartListSeparator,
  MEAL_RELATION_BY_TOKEN,
  MEAL_TIMING_BY_RELATION, guardConsequentPrefixAt,
  OCCURRENCE_COUNT_WORDS,
  MAXIMUM_COUNT_LEAD_FIRST_TOKENS,
  INSTRUCTION_LEADING_SEPARATORS,
  COURSE_INITIAL_MODIFIERS, OCCURRENCE_COUNT_MODIFIERS,
  PAIRED_REPEATED_DURATION_RULE,
  INFUSION_DURATION_LEADS,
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
  maximumConstituentAt,
  isIndependentMaximum,
  maximumCountValueIndex,
  compactMaximumPeriodAt,
  occurrenceCapPeriodAt,
  maximumDosePeriodAt,
  maximumDosePerPeriodAt,
  maximumOccurrenceAt,
  exactCountCardinalValue,
  isAmPmLower,
  unresolvedGovernedClockPoint,
  isClockLikeLower,
  isPunctuation,
  lexicalRule,
  contextDateAt,
  sourceRangeOverlapsContextDate,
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
  tokensAvailable,
  UNRESOLVED_CALENDAR_WARNING
} from "../rule-context";
import { HpsgLexicalRule, HpsgScheduleFeature, HpsgSign, lexicalSign } from "../signature";
import { acceptsElidedRepeatDose, listMedicationInstructionActions, resolveMedicationInstructionAction } from "../../instruction-action-terminology";
import { combineSignFeatureStructures } from "../feature-structure";
import {
  argumentFromConceptDefinition, instructionConceptDefinitionForWording, medicationInstructionConceptCodings, medicationInstructionConceptSpanLimit,
  registeredConceptSurfaceState, resolveMedicationInstructionConcept
} from "../../instruction-concept-terminology";
import { getDoseUnitKind, normalizeUnit } from "../../unit-lexicon";
import { resolveActionRelationSurface, resolveAdviceRelationSurface } from "../../relation-terminology";
import lexicalClasses, {
  openEndedContinuationTokens as fixedLexicalOpenEndedContinuationTokens,
  clinicalWeekdayAbbreviations as fixedLexicalClinicalWeekdayAbbreviations,
  treatmentDayFrequencyMarkers,
  treatmentPeriodRestrictors as fixedLexicalTreatmentPeriodRestrictors,
  treatmentPeriodBoundLeads as fixedLexicalTreatmentPeriodBoundLeads,
  treatmentPeriodStartLeads as fixedLexicalTreatmentPeriodStartLeads,
  treatmentPeriodArticles as fixedLexicalTreatmentPeriodArticles,
  clockWindowFrames as fixedLexicalClockWindowFrames
} from "../lexical-classes.json";

const MONTHLY_WEEKDAY_ORDINALS = lexicalClasses.monthlyWeekdayOrdinals as
  Readonly<Record<string, 1 | 2 | 3 | 4 | -1>>;

export { followingCourseDurationHeaderAt } from "../timing-lexicon";

const ORDINAL_WEEK_STAGE_HEADERS = lexicalClasses.ordinalWeekStageHeaders;
const ORDINAL_WEEK_STAGE_UNITS = new Set(ORDINAL_WEEK_STAGE_HEADERS.unitTokens);
const ORDINAL_WEEK_STAGE_FILLERS = new Set(ORDINAL_WEEK_STAGE_HEADERS.ordinalFillers);
const ORDINAL_WEEK_STAGE_VALUES: Readonly<Record<string, number>> =
  ORDINAL_WEEK_STAGE_HEADERS.ordinalValues;

export interface OrdinalPeriodStageHeader {
  unit: FhirPeriodUnit.Week | FhirPeriodUnit.Day;
  tokenStart: number;
  tokenEnd: number;
  start: number;
  end: number;
  ordinal: number;
  openEnded: boolean;
}

/** An open-ended marker extends the complete ordinal in either a
 * phase header or a postposed restriction on an indicated course. */
function onwardEnd(tokens: readonly Token[], start: number): number | undefined {
  // A conjunction can introduce the open marker. It belongs to
  // the ordinal only when a whole marker follows it.
  if (tokens[start] && coordinationConnectorKind(normalizeTokenLower(tokens[start])) === "conjunction") start++;
  for (const sequence of ORDINAL_WEEK_STAGE_HEADERS.openEndedSequences) {
    if (start + sequence.length <= tokens.length && sequence.every((word, index) =>
        normalizeTokenLower(tokens[start + index]).replace(/^[.:]+|[.:]+$/gu, "") === word))
      return start + sequence.length;
  }
}

/**
 * Recognize an ordinal regimen header as a typed lexical shape.
 * The caller decides whether several headers form a treatment sequence; this
 * matcher does not split text or infer a regimen from a lone occurrence.
 */
export function ordinalPeriodStageHeaderAt(
  tokens: readonly Token[],
  start: number
): OrdinalPeriodStageHeader | undefined {
  const headerLexeme = (token: Token): string =>
    normalizeTokenLower(token).replace(/^[.:]+|[.:]+$/gu, "");
  const unit = tokens[start];
  if (!unit) return undefined;
  const label = headerLexeme(unit);
  const period = ORDINAL_WEEK_STAGE_UNITS.has(label) ? FhirPeriodUnit.Week :
    mapIntervalUnit(label) === FhirPeriodUnit.Day ? FhirPeriodUnit.Day : undefined;
  if (!period) return undefined;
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

  const onward = onwardEnd(tokens, cursor);
  const openEnded = onward !== undefined;
  if (onward) cursor = onward;
  const punctuation = tokens[cursor];
  if (punctuation?.original === ":") cursor += 1;
  const last = tokens[cursor - 1];
  return {
    tokenStart: start,
    tokenEnd: cursor,
    unit: period,
    start: unit.sourceStart,
    end: last.sourceEnd,
    ordinal,
    openEnded
  };
}

export function ordinalPeriodStageHeaders(tokens: readonly Token[]): OrdinalPeriodStageHeader[] {
  const headers: OrdinalPeriodStageHeader[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const header = ordinalPeriodStageHeaderAt(tokens, index);
    if (!header) continue;
    headers.push(header);
    index = header.tokenEnd - 1;
  }
  return headers;
}

/** A regimen-stage construction requires a sequence starting at period one. */
export function ordinalPeriodStageSequence(tokens: readonly Token[]): OrdinalPeriodStageHeader[] {
  const headers = ordinalPeriodStageHeaders(tokens);
  if (headers.length < 2 || headers[0].tokenStart !== 0 || headers[0].ordinal !== 1 ||
      headers.some((header, index) => header.tokenEnd >= (headers[index + 1]?.tokenStart ?? tokens.length) ||
        index > 0 && (header.unit !== headers[0].unit || headers[index - 1].openEnded || header.ordinal !== headers[index - 1].ordinal + 1 ||
          TREATMENT_PERIOD_LEAD_TOKENS.has(normalizeTokenLower(tokens[header.tokenStart - 1]))))) return [];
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

export function compactCadenceAt(context: QuantityLexicalContext, start: number): CadenceNominal | undefined {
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
  dailyFrequencyDefault?: true;
  countedIntervalStart?: number;
  /** The cadence head still selects its actual event nominal in the chart. */
  eventStart?: number;
  /** Complete authored timing whose event occurrences have no day interval. */
  unresolved?: { eventStart: number };
}

/** Shared interval daughter. Only the caller that selects it builds a sign. */
function separatedIntervalAt(context: QuantityLexicalContext, start: number): CadenceNominal | undefined {
  const lead = context.tokens[start];
  // "alternate days" marks the interval itself; an adjacent "on" is its preposition.
  const alternateAt = lead && normalizeTokenLower(lead) === "on" && quantityTokenAvailable(context, start + 1)
    ? start + 1 : start;
  const alternateLead = context.tokens[alternateAt];
  if (alternateLead && ALTERNATE_INTERVAL_LEADS.has(normalizeTokenLower(alternateLead)) &&
      quantityTokenAvailable(context, alternateAt) && quantityTokenAvailable(context, alternateAt + 1)) {
    const alternateUnit = mapIntervalUnit(normalizeTokenLower(context.tokens[alternateAt + 1]));
    return alternateUnit ? {
      end: alternateAt + 2,
      schedule: buildPeriodScheduleFeature(2, alternateUnit, undefined),
      rule: "hpsg.lex.schedule.everyOtherInterval",
      score: 13
    } : undefined;
  }
  if (!lead || !EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(lead)) ||
      !quantityTokenAvailable(context, start) || !quantityTokenAvailable(context, start + 1)) return undefined;
  const quantity = context.tokens[start + 1];
  const quantityLower = normalizeTokenLower(quantity);
  // "every third day" / "every 3rd day": the ordinal counts the interval.
  const ordinalCount = INTERVAL_ORDINAL_WORDS[quantityLower] ??
    (quantity.kind === LexKind.Ordinal ? parseInt(quantityLower, 10) : undefined);
  const ordinalUnit = ordinalCount && ordinalCount > 1 && quantityTokenAvailable(context, start + 2)
    ? mapIntervalUnit(normalizeTokenLower(context.tokens[start + 2])) : undefined;
  if (ordinalCount && ordinalUnit) {
    return {
      end: start + 3,
      schedule: buildPeriodScheduleFeature(ordinalCount, ordinalUnit,
        DAYPART_INTERVAL_TOKENS.get(normalizeTokenLower(context.tokens[start + 2]))),
      rule: "hpsg.lex.schedule.separatedInterval",
      score: 12
    };
  }
  const directUnit = mapIntervalUnit(quantityLower);
  if (directUnit) {
    return {
      end: start + 2,
      schedule: buildPeriodScheduleFeature(1, directUnit, DAYPART_INTERVAL_TOKENS.get(quantityLower)),
      rule: "hpsg.lex.schedule.separatedInterval",
      score: 9,
      dailyFrequencyDefault: directUnit === FhirPeriodUnit.Day ? true : undefined
    };
  }
  const unitSurface = quantityTokenAvailable(context, start + 2)
    ? normalizeTokenLower(context.tokens[start + 2]) : undefined;
  const unit = unitSurface && mapIntervalUnit(unitSurface);
  const when = unitSurface ? DAYPART_INTERVAL_TOKENS.get(unitSurface) : undefined;
  if (ALTERNATE_INTERVAL_QUANTITIES.has(quantityLower) && unitSurface) {
    // The named weekday or range selects positions in a two-week
    // period. A separately stated frequency retains its own authority.
    const days = weekdayRangeAt(context, start + 2);
    if (days) return {
      end: days.end,
      schedule: { frequency: 1, period: 2, periodUnit: FhirPeriodUnit.Week, dayOfWeek: [...days.dayOfWeek] },
      rule: "hpsg.lex.schedule.everyOtherInterval",
      score: 16
    };
    if (unit) return {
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
    // A registered interval abbreviation may end before a postposed
    // indication. The lexical daughter owns its adjacent period.
    const abbreviation = context.tokens[start + 2].dottedCanonical;
    const dotted = abbreviation && mapIntervalUnit(abbreviation) === unit &&
      quantityTokenAvailable(context, start + 3) && context.tokens[start + 3].original === "." &&
      isExplicitPrnClauseLead(context.tokens, start + 4);
    return {
      end: start + (dotted ? 4 : 3),
      schedule: buildPeriodScheduleFeature(cardinal, unit, when),
      // The numeral measures the interval. It does not prescribe a dose count.
      dailyFrequencyDefault: cardinal === 1 && unit === FhirPeriodUnit.Day ? true : undefined,
      rule: "hpsg.lex.schedule.separatedInterval",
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
    synsem: { head: { schedule: nominal.schedule },
      valence: nominal.dailyFrequencyDefault ? { temporal: { dailyFrequencyDefault: true } } : {},
      cont: { clauseKind: "administration" } },
    score: nominal.score
  });
  if (nominal.countedIntervalStart !== undefined) sign.ownedScheduleDaughterStart = nominal.countedIntervalStart;
  return [sign];
}

export function separatedIntervalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.separatedInterval", (context, start) => {
      return cadenceSigns(context.tokens, start, separatedIntervalAt(context, start));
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
  if (EVERY_INTERVAL_TOKENS.has(lower)) {
    const interval = countedIntervalAt(context, cursor);
    return interval ? {
      end: interval.end,
      // Keep the selected event complement open for the same cadence mother.
      // The count range must not collapse its complete nominal to a stock word.
      eventStart: interval.eventStart,
      schedule: withCountedCadence(interval.schedule, low, high),
      rule: "hpsg.lex.schedule.separatedFrequencyRange",
      score: 22 + interval.score
    } : undefined;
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
export function cadenceFirstImplicitSingleDoseAt(context: QuantityLexicalContext, start: number) {
  if (!quantityTokenAvailable(context, start) || !quantityTokenAvailable(context, start + 1)) return;
  const cadence = context.tokens[start], unitToken = context.tokens[start + 1];
  const periodUnit = mapFrequencyAdverb(normalizeTokenLower(cadence));
  if (!periodUnit) return;
  const unit = normalizeUnit(normalizeTokenLower(unitToken), context.options);
  if (!unit || !DISTRIBUTIVE_SINGLE_DOSE_KINDS.has(getDoseUnitKind(unit) ?? "")) return;
  const normalizedPeriod = normalizePeriodValue(1, periodUnit);
  return { end: start + 2, dose: { value: 1, unit },
    schedule: { frequency: 1, period: normalizedPeriod.value, periodUnit: normalizedPeriod.unit } };
}

export function cadenceFirstImplicitSingleDoseRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.cadenceFirstImplicitSingleDose", (context, start) => {
    const nominal = cadenceFirstImplicitSingleDoseAt(context, start);
    if (!nominal) return [];
    return [lexicalSign({
      type: "schedule-sign",
      rule: "hpsg.lex.schedule.cadenceFirstImplicitSingleDose",
      tokens: [context.tokens[start], context.tokens[start + 1]],
      synsem: { head: { dose: nominal.dose, schedule: nominal.schedule },
        valence: {}, cont: { clauseKind: "administration" } },
      score: 20
    })];
  });
}

/** A count on treatment days modifies only those days of the selected interval.
 * A count without the local-day marker still distributes over the whole interval. */
function treatmentDayCadence(context: QuantityLexicalContext, from: number, frequency: number): CadenceNominal | undefined {
  if (frequency < 1 || !quantityTokenAvailable(context, from)) return;
  for (const phrase of treatmentDayFrequencyMarkers) {
    if (phrase[0] !== context.tokens[from].lower) continue;
    let at = from + 1;
    while (at - from < phrase.length && quantityTokenAvailable(context, at) &&
        context.tokens[at].lower === phrase[at - from]) at++;
    if (at - from !== phrase.length) continue;
    if (quantityTokenAvailable(context, at) && context.tokens[at].original === ",") at++;
    const interval = separatedIntervalAt(context, at);
    if (!interval || interval.eventStart !== undefined || interval.unresolved) continue;
    const schedule = { ...interval.schedule, frequency, frequencyWithinDay: true as const, timingCode: undefined };
    if (isExactTreatmentDayCadence(schedule)) return { end: interval.end,
      rule: "hpsg.lex.schedule.treatmentDayFrequency", score: interval.score + 13, schedule };
  }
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
  const local = periodUnit === FhirPeriodUnit.Day && treatmentDayCadence(context, start + 3, frequency);
  if (local) return local;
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
    context.clinicalCache.maximumRangeTokenIndices?.has(context.tokens[start]?.index)
      ? [] : cadenceSigns(context.tokens, start, cadenceFirstFrequencyAt(context, start)));
}

export function singleOccurrencePhraseAt(context: QuantityLexicalContext, start: number) {
  if (!quantityTokenAvailable(context, start)) return;
  const first = normalizeTokenLower(context.tokens[start]);
  for (const phrase of SINGLE_OCCURRENCE_PHRASES) {
    if (first !== phrase[0]) continue;
    const tokens = tokensAvailable(context, start, phrase.length);
    if (!tokens) continue;
    let i = 1;
    while (i < tokens.length && normalizeTokenLower(tokens[i]) === phrase[i]) i++;
    if (i === tokens.length) return tokens;
  }
}

export function singleOccurrencePhraseRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.singleOccurrencePhrase", (context, start) => {
    const tokens = singleOccurrencePhraseAt(context, start);
    if (!tokens) return [];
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
  });
}

function singleUnitCadence(surface: string): HpsgScheduleFeature | undefined {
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

function countedIntervalAt(context: QuantityLexicalContext, start: number): CadenceNominal | undefined {
  // An event cadence selects its complete nominal in the chart. A shorter
  // interval spelling cannot supply that nominal\'s event meaning eagerly.
  const alternate = alternateEventCadenceAt(context, start);
  const interval = alternate?.unresolved || alternate?.eventStart !== undefined
    ? alternate : separatedIntervalAt(context, start) ?? alternate;
  if (interval) {
    // A complete Event daughter already owns its full multiword extent.
    // Count modification retains that selection rather than selecting its last word.
    if (interval.unresolved || interval.eventStart !== undefined) return interval;
    // Keep the interval's period while completing its registered event daughter.
    const eventStart = interval.end - 1;
    const event = interval.schedule.when?.length === 1
      ? eventComplementAt(context, eventStart) : undefined;
    return event ? {
      ...interval, end: event.end, eventStart,
      schedule: { ...interval.schedule, when: [event.when] }
    } : interval;
  }
  const event = eventComplementAt(context, start + 1);
  if (!event || event.when === EventTiming.Immediate) return undefined;
  return {
    end: event.end, eventStart: start + 1, schedule: { period: 1, periodUnit: FhirPeriodUnit.Day, when: [event.when] },
    rule: "hpsg.lex.schedule.eventPhrase.preposition", score: 14 + event.end - start
  };
}

/** Only an expressly repeated weekday licenses a count per selected day.
 * A singular weekday can still locate a one-off occurrence. */
function repeatedWeekdayAt(context: QuantityLexicalContext, cursor: number, surface: string): boolean {
  const governed = resolveActionRelationSurface(surface) === AdviceRelation.On;
  const first = governed ? cursor + 1 : cursor;
  if (!quantityTokenAvailable(context, first)) return false;
  const word = normalizeTokenLower(context.tokens[first]);
  return !!weeklyWeekdayFromSurface(word) || isRecurringWeekdayForm(word) ||
    EVERY_INTERVAL_TOKENS.has(word) && weekdayRangeAt(context, first)?.rule === "hpsg.lex.schedule.distributiveWeekday";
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
  // A headed Duration owns its cardinal and time-unit daughter. A number word
  // within that constituent cannot supply a separate occurrence count.
  if (previous && DURATION_LEAD_TOKENS.has(normalizeTokenLower(previous)) &&
      clinicalDurationAt(context, start, true)) return undefined;

  const simple = FREQUENCY_SIMPLE_WORDS[lower];
  const frequencyRange = token.kind === LexKind.NumberRange ? parseNumericRange(lower) : undefined;
  const value = simple ?? FREQUENCY_NUMBER_WORDS[lower] ??
    (token.kind === LexKind.Number ? token.value : frequencyRange?.low);
  const valueMax = frequencyRange?.high;
  // Recurrence counts are integral cardinals. A decimal clock or dose
  // quantity is a separate lexical daughter, not a fractional occurrence.
  if (value === undefined || !Number.isInteger(value) || value < 0 ||
      (valueMax !== undefined && (!Number.isInteger(valueMax) || valueMax <= 0 || valueMax < value))) return undefined;

  if (valueMax === undefined && frequencyRangeConnector(following)) {
    const range = separatedFrequencyRangeAt(context, start, value, simple !== undefined);
    if (range) return range;
  }
  if (value === 0 && valueMax === undefined) return undefined;

  let cursor = start + 1;
  let sawCue = simple !== undefined;
  let cadence: HpsgScheduleFeature | undefined;
  let countedIntervalStart: number | undefined, eventStart: number | undefined;
  let score = 10;
  while (quantityTokenAvailable(context, cursor)) {
    const surface = normalizeTokenLower(context.tokens[cursor]);
    if (sawCue && valueMax === undefined) {
      const local = treatmentDayCadence(context, cursor, value);
      if (local) return local;
    }
    if (sawCue && repeatedWeekdayAt(context, cursor, surface)) {
      cadence = { period: 1, periodUnit: FhirPeriodUnit.Day };
      break;
    }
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
        eventStart = interval.eventStart;
        score += interval.score;
        break;
      }
      // Preserve the established partial cue reading when the complement
      // cannot be interpreted as a cadence.
    } else if (!FREQUENCY_TIMES_WORDS.has(surface) && !FREQUENCY_CONNECTOR_WORDS.has(surface)) {
      const event = sawCue ? EVENT_TIMING_TOKENS[surface] : undefined;
      if (event && event !== EventTiming.Immediate) {
        const complete = eventTimingExpressionAt(context.tokens, cursor, context.state?.consumed, context.limit);
        cadence = { period: 1, periodUnit: FhirPeriodUnit.Day, when: [complete?.timing ?? event] };
        cursor += complete?.length ?? 1;
        break;
      } else if (sawCue || mapFrequencyAdverb(surface)) {
        // A bare cardinal plus time unit is an elapsed Duration, whether
        // written as digits or words. A frequency needs its own count cue
        // or frequency adverb before selecting a cadence.
        cadence = singleUnitCadence(surface);
      }
      if (cadence) cursor += 1;
      break;
    }
    sawCue = true;
    cursor += 1;
  }
  if (!cadence) {
    if (valueMax !== undefined || !sawCue) return undefined;
    // A final restrictor can close the count. Before a condition or
    // calendar it belongs to that following constituent instead.
    if (quantityTokenAvailable(context, cursor) &&
        fixedLexicalTreatmentPeriodRestrictors.indexOf(normalizeTokenLower(context.tokens[cursor])) >= 0 &&
        (!quantityTokenAvailable(context, cursor + 1) || context.tokens[cursor + 1].kind === LexKind.Separator ||
          ACTION_COORDINATION_CONNECTORS.has(normalizeTokenLower(context.tokens[cursor + 1]))))
      return { end: cursor + 1, schedule: { count: value }, rule: "hpsg.lex.schedule.singleOccurrence", score };
    if (simple !== undefined && cursor > start + 1) cadence = { period: 1, periodUnit: FhirPeriodUnit.Day };
    else return { end: cursor, schedule: { count: value }, rule: "hpsg.lex.schedule.singleOccurrence", score };
  }
  return {
    end: cursor, schedule: withCountedCadence(cadence, value, valueMax),
    rule: "hpsg.lex.schedule.frequency", score, countedIntervalStart, eventStart
  };
}

/** Reuse the provider's annotated abbreviation while keeping exact compact
 * spellings available to consumers of raw (unannotated) action tokens. */
export function timingAbbreviationAt(token: Token, lower: string) {
  return TIMING_ABBREVIATIONS[lower] ??
    (lower.includes(".") ? TIMING_ABBREVIATIONS[lower.replace(/\./g, "")] : undefined) ??
    token.annotations?.timingAbbreviation;
}

type CadenceBoundary = Pick<CadenceNominal, "end" | "eventStart" | "unresolved" | "schedule">;

/** The span reader must see the same complete MealState nominal as the
 * Event daughter. A daypart prefix cannot close that longer obligation or
 * donate its own executable clock to the qualified phrase. */
function cadenceEventBoundary(context: QuantityLexicalContext, nominal: CadenceBoundary): CadenceBoundary {
  if (!quantityTokenAvailable(context, nominal.end)) return nominal;
  let eventStart = nominal.eventStart ?? nominal.unresolved?.eventStart;
  if (eventStart === undefined) {
    const when = nominal.schedule.when;
    if (when?.length !== 1 || DAYPART_INTERVAL_TOKENS.get(normalizeTokenLower(context.tokens[nominal.end - 1])) !== when[0])
      return nominal;
    eventStart = nominal.end - 1;
  }
  const end = qualifiedMealStateNominalEnd(context.tokens, eventStart, context.options);
  if (end === undefined || end <= nominal.end) return nominal;
  for (let i = nominal.end + 1; i < end; i++) if (!quantityTokenAvailable(context, i)) return nominal;
  return { end, schedule: {}, unresolved: { eventStart } };
}

export function cadenceBoundaryNominalAt(
  context: QuantityLexicalContext, start: number, includeOccurrence = false
): CadenceBoundary | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const lower = normalizeTokenLower(context.tokens[start]);
  const cadenceFirst = cadenceFirstFrequencyAt(context, start);
  if (cadenceFirst) return cadenceFirst;
  const count = countFrequencyNominalAt(context, start);
  // A Repeat can select a count without a period as well as a
  // cadence. Other heads still require recurrence morphology.
  if (includeOccurrence && count?.schedule.count) return count;
  if (count?.unresolved || count?.schedule.period !== undefined && count.schedule.periodUnit)
    return cadenceEventBoundary(context, count);
  const descriptor = timingAbbreviationAt(context.tokens[start], lower);
  if (descriptor?.period !== undefined && descriptor.periodUnit)
    return { end: start + 1, schedule: { ...descriptor, timingCode: descriptor.code } };
  const word = WORD_FREQUENCIES[lower];
  if (word) return { end: start + 1, schedule: { ...word, period: 1 } };
  const interval = EVERY_INTERVAL_TOKENS.has(lower) ? separatedIntervalAt(context, start) : compactCadenceAt(context, start);
  const alternate = alternateEventCadenceAt(context, start);
  const selected = alternate && (!interval || alternate.end > interval.end) ? alternate : interval;
  return selected && cadenceEventBoundary(context, selected);
}

/** Complete recurrence morphology shared with action-valence boundaries. */
export function cadenceNominalEnd(context: QuantityLexicalContext, start: number): number | undefined {
  return cadenceBoundaryNominalAt(context, start)?.end;
}

/** The same nominal is closed only when no selected event daughter is pending. */
export function closedCadenceNominalEnd(context: QuantityLexicalContext, start: number): number | undefined {
  const nominal = cadenceBoundaryNominalAt(context, start);
  return nominal && !nominal.unresolved && nominal.eventStart === undefined ? nominal.end : undefined;
}

/** A postposed cadence or maximum can complete an indicated administration. */
export function hasCadenceOrLimit(context: QuantityLexicalContext, start: number): boolean {
  return closedCadenceNominalEnd(context, start) !== undefined || !!maximumConstituentAt(context, start);
}

function unresolvedEventCadenceHead(
  context: HpsgClauseContext, start: number, eventStart: number, rule: string
): HpsgSign {
  return lexicalSign({
    type: "event-head-sign", rule, tokens: context.tokens.slice(start, eventStart),
    synsem: { head: {}, valence: {}, cont: { eventSyntax: {
      kind: "head", heads: [{ start, end: eventStart, recurring: true, unresolved: true }]
    } } }, score: 0
  });
}

/** The cadence contributes only its own frequency/interval; the selected
 * complete nominal supplies the event or retains unresolved authored timing. */
function eventCadenceHead(context: HpsgClauseContext, start: number, cadence: CadenceNominal): HpsgSign {
  const eventStart = cadence.eventStart!, schedule = cadence.schedule;
  return lexicalSign({
    type: "event-head-sign", rule: cadence.rule, tokens: context.tokens.slice(start, eventStart),
    synsem: { head: {}, valence: {}, cont: { eventSyntax: {
      kind: "head", heads: [{ start, end: eventStart, recurring: true, cadence: {
        period: schedule.period!, periodUnit: schedule.periodUnit!,
        frequency: schedule.frequency, frequencyMax: schedule.frequencyMax, timingCode: schedule.timingCode
      } }]
    } } }, score: cadence.score - (cadence.end - eventStart)
  });
}

export function countFrequencyRule(
  complete?: (context: HpsgClauseContext, cadence: HpsgSign) => HpsgSign | undefined
): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.frequency", (context, start) => {
    // The count and period of a complete bound are not a cadence.
    if (context.clinicalCache.maximumRangeTokenIndices?.has(context.tokens[start]?.index)) return [];
    const nominal = independentCountFrequencyAt(context, start);
    const signs = nominal?.unresolved ? [unresolvedEventCadenceHead(
      context, start, nominal.unresolved.eventStart, nominal.rule)]
      : nominal?.eventStart !== undefined ? [eventCadenceHead(context, start, nominal)]
      : cadenceSigns(context.tokens, start, nominal);
    // Nominal lookups inside other rules retain the cadence alone.
    const phrase = complete && signs.length && nominal && !nominal.unresolved &&
      nominal.eventStart === undefined && complete(context, signs[0]);
    return phrase ? [phrase] : signs;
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

/** A complete standalone cadence between two independently owned constituents. */
export function recurrenceFillsSpan(context: HpsgClauseContext, start: number, end: number): boolean {
  const bounded = { ...context, limit: end };
  if (cadenceFirstFrequencyAt(bounded, start)?.end === end ||
      (separatedIntervalAt(bounded, start)?.end === end) ||
      compactCadenceAt(bounded, start)?.end === end) return true;

  // The general timing rule owns weekday and ordinal recurrence alongside
  // event-only and discourse readings. Only recurrence can bridge this span.
  const last = context.tokens[end - 1];
  if (RECURRING_TIMING_RULE.match(bounded, start).some(sign =>
    sign.synsem.head.schedule?.periodUnit !== undefined && sign.tokens[sign.tokens.length - 1] === last
  )) return true;

  const count = independentCountFrequencyAt(bounded, start);
  return count?.end === end && count.schedule.periodUnit !== undefined;
}

const ALTERNATE_EVENT_CADENCE_FIRST_TOKENS = new Set(
  ALTERNATE_EVENT_CADENCES.map((definition) => definition.parts[0]).filter(Boolean)
);

function alternateEventCadenceAt(
  context: QuantityLexicalContext, start: number
): CadenceNominal | undefined {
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
    const event = selectsEvent ? eventComplementAt(context, start + eventOffset) : undefined;
    if (selectsEvent && (!event || event.when === EventTiming.Immediate)) continue;
    // An unspecified meal can occur several times per day. Alternating its
    // occurrences does not license the day interval of a named daily event.
    if (event && (event.when === EventTiming.Meal || event.when === EventTiming["Before Meal"] ||
        event.when === EventTiming["After Meal"])) return {
      end: event.end, unresolved: { eventStart: start + eventOffset }, schedule: {},
      rule: "hpsg.lex.instruction.alternateEventCadence", score: 0
    };
    const periodUnit = mapIntervalUnit(definition.periodUnit);
    if (!periodUnit) continue;
    return {
      end: event?.end ?? end, ...(selectsEvent ? { eventStart: start + eventOffset } : {}),
      rule: "hpsg.lex.schedule.alternateEventCadence",
      schedule: { period: definition.period, periodUnit, when: [event?.when ?? definition.when] },
      score: 24 + definition.parts.length
    };
  }
  return undefined;
}

export function alternateEventCadenceRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.alternateEventCadence", (context, start) => {
    const cadence = alternateEventCadenceAt(context, start);
    if (cadence?.unresolved) return [unresolvedEventCadenceHead(
      context, start, cadence.unresolved.eventStart, cadence.rule)];
    return cadence?.eventStart !== undefined ? [eventCadenceHead(context, start, cadence)]
      : cadenceSigns(context.tokens, start, cadence);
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

/** The same resolved dates and inclusive bounds serve schedule and action Time. */
export function calendarDateSchedule(match: MedicationDateListMatch): HpsgScheduleFeature | undefined {
  let schedule: HpsgScheduleFeature | undefined;
  if (match.relation === "event") {
    schedule = { calendarEvents: match.events };
  } else {
    const event = match.events.length === 1 ? match.events[0] : undefined;
    if (!event) return;
    if (match.relation === "start-inclusive") {
      schedule = { boundsStart: event.isoDate };
    } else if (match.relation === "start-exclusive") {
      const start = shiftCalendarIsoDate(event.isoDate, 1);
      if (!start) return;
      schedule = { boundsStart: start };
    } else if (match.relation === "end-inclusive") {
      schedule = { boundsEnd: event.isoDate };
    } else if (match.relation === "end-exclusive") {
      const end = shiftCalendarIsoDate(event.isoDate, -1);
      if (!end) return;
      schedule = { boundsEnd: end };
    }
  }
  return schedule;
}

export function calendarDateListRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.calendarDateList", (context, start) => {
    const first = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    // A full quantity noun disambiguates a numeric range from a date.
    if (!first || context.clinicalCache.maximumRangeTokenIndices?.has(first.index)) return [];
    const match = contextDateAt(context, first.sourceStart);
    if (!match || match.unresolved && !match.explicitLead) return [];

    const members: Token[] = [];
    for (let cursor = start; cursor < context.limit; cursor += 1) {
      const token = context.tokens[cursor];
      if (!token || context.state.consumed.has(token.index)) break;
      if (token.sourceStart >= match.end) break;
      members.push(token);
    }
    if (!members.length || members[members.length - 1].sourceEnd > match.end) return [];

    // An unresolved event or start supplies no eligible first day.
    // A bare end can leave the preceding cadence as an editable
    // suggestion. Before an indication it must retain that recipient.
    const edge = start + members.length;
    const endBound = match.relation === "end-inclusive" || match.relation === "end-exclusive";
    if (match.unresolved && endBound && !(edge < context.limit &&
        (isExplicitPrnClauseLead(context.tokens, edge) || repeatPurposeAt(context.tokens, edge) ||
          isAdviceConditionCue(normalizeTokenLower(context.tokens[edge]))))) return [];
    const schedule: HpsgScheduleFeature | undefined = match.unresolved
      ? { unresolvedCalendar: { start: match.start, end: match.end } }
      : calendarDateSchedule(match);
    if (!schedule) return [];
    // Calendar constituent itself owns the exact typed source span. Generic
    // HPSG projection can retain this provenance without a rule-name switch.
    schedule.sourceRanges = [{ start: match.start, end: match.end }];

    return [lexicalSign({
      type: "schedule-sign",
      rule: "hpsg.lex.schedule.calendarDateList",
      tokens: members,
      warnings: match.unresolved ? [UNRESOLVED_CALENDAR_WARNING] : undefined,
      synsem: {
        head: { schedule },
        valence: {},
        cont: { clauseKind: "administration" }
      },
      score: 36 + members.length
    })];
  });
}

/** Return the complete two-word recurrence shared by its count and adverb. */
function countedAdverbAt(context: HpsgClauseContext, start: number): HpsgScheduleFeature | undefined {
  const countToken = context.tokens[start], adverb = context.tokens[start + 1];
  if (!countToken || !adverb || adverb.countedFrequency ||
      context.clinicalCache.maximumRangeTokenIndices?.has(countToken.index)) return;
  const count = FREQUENCY_SIMPLE_WORDS[normalizeTokenLower(countToken)];
  const period = count !== undefined && mapFrequencyAdverb(normalizeTokenLower(adverb));
  if (!period) return;
  const pair = independentCountFrequencyAt(context, start);
  if (pair?.end === start + 2 && pair.schedule.frequency === count &&
      pair.schedule.period === 1 && pair.schedule.periodUnit === period &&
      !pair.schedule.when?.length && !pair.unresolved) return pair.schedule;
}

/** A multiword caller lexeme can end on a homographic count. In
 * that reading the next adverb still supplies an independent cadence. */
function declaredNominalEndsAt(context: HpsgClauseContext, end: number): boolean {
  if (!context.options?.instructionConceptMap) return false;
  const tail = context.tokens[end - 1];
  let canonical = normalizeTokenLower(tail);
  const limit = end - medicationInstructionConceptSpanLimit(canonical, context.options, "end");
  for (let start = end - 2; start >= 0 && start >= limit; start--) {
    const token = context.tokens[start];
    if (token.kind === LexKind.Separator || !quantityTokenAvailable(context, start)) break;
    canonical = normalizeTokenLower(token) + " " + canonical;
    const raw = context.state.input.slice(token.sourceStart, tail.sourceEnd);
    if (registeredConceptSurfaceState(raw, context.options) === 2 ||
        raw !== canonical && registeredConceptSurfaceState(canonical, context.options) === 2) return true;
  }
  return false;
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
    // A postposed discourse adjunct can restate a transition already licensed
    // by the regimen sequence construction ("then ... afterwards"). It owns
    // its source token as a typed temporal adjunct, without creating another
    // dosage, phase, event clock, or patient instruction. The actual selected
    // action mother determines whether this daughter belongs to a procedure.
    if (TRAILING_PHASE_RELATION_ADVERBS.has(lower) && start > 0 &&
        !context.tokens.slice(start + 1, context.limit).some(next => !isPunctuation(normalizeTokenLower(next)))) {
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
      if (!members || !matchesTimingAnaphora(members, 0, members.length, parts)) continue;
      const continuation = context.tokens[start + parts.length];
      const extended = continuation && !context.state.consumed.has(continuation.index) &&
        fixedLexicalOpenEndedContinuationTokens.indexOf(normalizeTokenLower(continuation)) >= 0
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
      context.clinicalCache.previousTimingDaughter = true;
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
    // A distributive adverb belongs to the following complete bound.
    // Its timing abbreviation cannot impose a separate once-per-period schedule.
    if (token.distributivePeriod && (context.clinicalCache.maximumRangeTokenIndices?.has(token.index) ||
        maximumConstituentAt(context, start)?.headStart === start)) return [];
    const descriptor = timingAbbreviationAt(token, lower);
    // A registered meridiem on a relative clock cannot introduce
    // a separate daypart recurrence when the hour is already consumed.
    if (descriptor && start >= 2 && isAmPmLower(lower)) {
      if (pendingClockRange(context, start - 3) === start + 1 ||
          pendingClockRange(context, start - 1) === start + 3) return [];
      const relation = resolveActionRelationSurface(normalizeTokenLower(context.tokens[start - 2]));
      if ((relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
          parseClockAt(context.tokens, start - 1, context.limit, context.state.consumed)?.tokens[1] === token) return [];
    }
    const countCadenceUnit = token.countedFrequency ? undefined : mapFrequencyAdverb(lower);
    const followingCount = context.tokens[start + 1];
    const followingTimes = context.tokens[start + 2];
    const beginsCadenceFirstFrequency = Boolean(
      countCadenceUnit &&
      exactCountCardinalValue(followingCount) !== undefined &&
      followingTimes &&
      FREQUENCY_TIMES_WORDS.has(normalizeTokenLower(followingTimes))
    );
    // Both timing abbreviations and frequency words can realize an
    // adverb. A registered nominal ending on the count may take that
    // adverb independently only if the full explicit cadence survives.
    const wordFrequency = WORD_FREQUENCIES[lower];
    if (wordFrequency || descriptor && countCadenceUnit) {
      const pair = countedAdverbAt(context, countCadenceUnit ? start - 1 : start);
      const adverb = descriptor ?? wordFrequency;
      if (pair && (!countCadenceUnit || adverb.frequency !== pair.frequency ||
          adverb.periodUnit !== pair.periodUnit || !declaredNominalEndsAt(context, start))) return [];
    }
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
                frequency: descriptor.frequency ?? (token.countedFrequency ? 1 : undefined),
                frequencyMax: descriptor.frequencyMax,
                period: descriptor.period,
                periodMax: descriptor.periodMax,
                periodUnit: descriptor.periodUnit,
                when: descriptor.when ? descriptor.when.slice() : undefined
              }
            },
            valence: { ...(descriptor.when?.length || countCadenceUnit ? { temporal: {
              ...(descriptor.when?.length ? { eventAnchors: descriptor.when.map(event => ({
                event, ...eventTimingNominalFacts(event),
                sourceRange: { start: token.sourceStart, end: token.sourceEnd } })) } : {}),
              ...(countCadenceUnit ? { countCadences: [{ start: token.sourceStart, end: token.sourceEnd }] } : {})
            } } : {}) },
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
            valence: { temporal: { weeklySelectorFrequency: true } },
            cont: { clauseKind: "administration" }
          },
          score: 18
        })
      ];
    }
    if (wordFrequency) {
      // An exact occurrence count has no period. A legacy frequency
      // alias cannot supply its missing day.
      if (FREQUENCY_SIMPLE_WORDS[lower] !== undefined && independentCountFrequencyAt(context, start)?.schedule.count) return [];
      // A fused occurrence selected as the Repeat's own Time has
      // no period. It cannot also supply a daily frequency to a dose.
      if (FREQUENCY_SIMPLE_WORDS[lower] !== undefined) {
        const frame = selectedActionValenceAt(context, token.sourceStart, token.sourceEnd)?.frame;
        if (frame?.predicate.semanticClass === "repeat" && frame.args.some(arg =>
            isRepeatOccurrence(arg) && arg.span?.start === token.sourceStart && arg.span.end === token.sourceEnd)) return [];
      }
      // A complete counted Event supplies the period. The same
      // count cannot also introduce an implicit daily schedule.
      if (FREQUENCY_SIMPLE_WORDS[lower] !== undefined && context.tokens[start + 1] &&
          EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(context.tokens[start + 1]))) {
        const counted = independentCountFrequencyAt(context, start);
        if (counted?.eventStart === start + 2 && !counted.unresolved &&
            isAccompanimentClauseBoundary(context.tokens, counted.end, context.state?.consumed, false)) return [];
      }
      if (beginsCadenceFirstFrequency) {
        return [];
      }
      return [
        lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.wordFrequency",
          tokens: [token],
          synsem: {
            head: {
              schedule: {
                frequency: wordFrequency.frequency,
                period: 1,
                periodUnit: wordFrequency.periodUnit
              }
            },
            valence: countCadenceUnit ? {
              temporal: { countCadences: [{ start: token.sourceStart, end: token.sourceEnd }] }
            } : {},
            cont: { clauseKind: "administration" }
          },
          score: 7
        })
      ];
    }
    const when = EVENT_TIMING_TOKENS[lower];
    if (when && licensesStockEvent(context, start, start + 1, when)) {
      if (isEndBoundDaypartAt(context.tokens, start)) return [];
      // The registered negative Activity determiner selects the meal
      // nominal; it is not the positive temporal governor. Its authored
      // instruction stays available to the negative and Duration rules.
      if (start > 0 && MEAL_TIMING_BY_RELATION.get("with")?.has(when)) {
        const { prefix } = guardConsequentPrefixAt(context.tokens, start, context.tokens[0].sourceStart);
        if (prefix?.complement === "activity" && prefix.polarity === AdvicePolarity.Negate) return [];
      }
      // A direct Immediate has a registered Time nominal as well as its
      // executable event value. Retain that actual lexical argument so a
      // prepared-use mother can select it after an intervening cadence.
      const nominal = when === EventTiming.Immediate
        ? resolveMedicationInstructionConcept(token.original, context.options) ??
          resolveMedicationInstructionConcept(lower, context.options) : undefined;
      const lexicalArgument = nominal?.role === AdviceArgumentRole.Time
        ? { ...argumentFromConceptDefinition(nominal, token.original),
          span: { start: token.sourceStart, end: token.sourceEnd } } : undefined;
      if (lexicalArgument && preposedProcedureTime(context, start, nominal?.code)) return [];
      return [
        lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.eventTiming",
          tokens: [token],
          synsem: {
            head: { schedule: { when: [when] } },
            valence: { temporal: { eventAnchors: [{ event: when, ...eventTimingNominalFacts(when),
              sourceRange: { start: token.sourceStart, end: token.sourceEnd },
              ...(lexicalArgument ? { lexicalArgument } : {}) }] } },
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




interface RelatedEventSpan {
  timings: EventTiming[];
  members: Token[];
  next: number;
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
  unqualifiedHead?: EventTimingExpression
): RelatedEventSpan | undefined {
  const firstParts = unqualifiedHead ? undefined : eventExpressionPartsAt(context, start).parts;
  const first = firstParts
    ? relatedEventTimingExpression(firstParts, relation)
    : eventTimingForRelation(unqualifiedHead, normalizeTokenLower(context.tokens[start]), relation);
  if (!first) return undefined;

  const members = context.tokens.slice(start, start + first.length);
  const sharedHead = first.length > 1
    ? firstParts?.slice(0, first.length - 1) ?? members.slice(0, -1).map(normalizeTokenLower)
    : [];
  const timings: EventTiming[] = [first.timing];
  let inheritedRelation = relation;
  let cursor = start + first.length;

  while (cursor < (context.limit ?? context.tokens.length)) {
    const connectors: Token[] = [];
    let tailStart = cursor;
    const separator = context.tokens[tailStart];
    const separatorLower = separator ? normalizeTokenLower(separator) : "";
    if (separator && !context.state?.consumed.has(separator.index) &&
        (LIST_SEPARATORS.has(separatorLower) ||
         isCompactDaypartListSeparator(separator, members[members.length - 1], context.tokens[tailStart + 1]))) {
      if (coordinationConnectorKind(separatorLower) === "disjunction") break;
      connectors.push(separator);
      tailStart += 1;
      const followingConnector = context.tokens[tailStart];
      const followingLower = followingConnector
        ? normalizeTokenLower(followingConnector)
        : "";
      if (separator.original === "," && followingConnector &&
          !context.state?.consumed.has(followingConnector.index) &&
          coordinationConnectorKind(followingLower) === "conjunction") {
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
    const tailRelation = overtRelation ?? inheritedRelation;
    // WITH owns the event itself; it cannot inherit a measured BEFORE/AFTER
    // displacement from the preceding conjunct. The ordinary list keeps it.
    if (measuredOffset && tailRelation === "with") break;
    const relationLength = overtRelation ? 1 : 0;
    const eventParts = tailExpression.parts.slice(relationLength);
    const direct = relatedEventTimingExpression(eventParts, tailRelation);
    let consumed = direct ? direct.length + relationLength : 0;
    let timing = direct?.timing;
    if (!timing && sharedHead.length && eventParts.length) {
      const synthetic = [...sharedHead, eventParts[0]];
      const resolved = relatedEventTimingExpression(synthetic, tailRelation);
      if (resolved?.length === synthetic.length) {
        timing = resolved.timing;
        consumed = 1 + relationLength;
      }
    }
    if (!timing || consumed < 1 || timings.indexOf(timing) !== -1) break;
    members.push(...connectors, ...tailExpression.members.slice(0, consumed));
    timings.push(timing);
    inheritedRelation = tailRelation;
    cursor = tailStart + consumed;
  }
  return timings.length >= minimumEvents ? { timings, members, next: cursor } : undefined;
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

/** Preserve an understood event constituent whose quantified bound has no
 * exact execution interpretation. The original wording remains one adjunct. */
function authoredEventOffset(context: HpsgClauseContext, tokens: Token[],
  rule = "hpsg.lex.instruction.eventOffsetRange"): HpsgSign {
  const text = context.state.input.slice(tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd);
  return lexicalSign({
    type: "instruction-sign", rule,
    tokens, synsem: {
      head: {}, valence: { instructions: [{ text }] }, cont: { clauseKind: "administration" }
    }, score: 52 + tokens.length
  });
}

export function semanticActivityWindowAt(
  context: QuantityLexicalContext,
  start: number,
  includeRegisteredActivity = false
) {
  const definition = administrationWindowTemplateAt(context, start, "offset");
  if (definition?.relation) {
    const tokens = context.tokens.slice(start, start + definition.parts.length);
    return { definition, tokens, relation: definition.relation, activity: undefined };
  }
  if (!includeRegisteredActivity || !quantityTokenAvailable(context, start)) return undefined;
  const relation = resolveActionRelationSurface(normalizeTokenLower(context.tokens[start]));
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return undefined;
  const nominal = activityEventNominalAt(context, start + 1);
  // A complete phase can be measured without a code for its workflow.
  // Keep the full nominal as the anchor and leave its clock unresolved.
  if (!nominal || !nominal.activity && nominal.phase !== "nominal") return undefined;
  const tokens = tokensAvailable(context, start, nominal.end - start);
  return tokens ? { definition: undefined, tokens, relation,
    activity: nominal.phase ? undefined : nominal.activity } : undefined;
}

/** A nominal can end where an independently sourced Time begins. Keep all
 * original Event readings; neither caller creates a schedule or picks its value. */
export function hasIndependentEventTime(context: HpsgClauseContext, at: number,
  accepts?: (end: number) => boolean): boolean {
  for (const phrase of eventComplementCandidatesAt(context, at)) {
    if (phrase.span.start !== at || phrase.warnings?.length ||
        !lexicalCompanionTime(phrase)) continue;
    let owned = false;
    for (const event of phrase.synsem.cont.eventSelections ?? [])
      if (event.owner || event.administration) { owned = true; break; }
    if (!owned && (!accepts || accepts(phrase.span.end))) return true;
  }
  return false;
}

export function eventTimingPhraseRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.eventPhrase", (context, start) => {
    const first = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!first) {
      return [];
    }
    const firstLower = normalizeTokenLower(first);
    const signs: HpsgSign[] = eventComplementCandidatesAt(context, start);

    const second = context.tokens[start + 1];
    const secondLower = second && !context.state.consumed.has(second.index)
      ? normalizeTokenLower(second)
      : undefined;

    const fixedPhrase = eventTimingExpressionAt(context.tokens, start, context.state.consumed, context.limit);
    if (fixedPhrase && fixedPhrase.length > 1) {
      signs.push(
        lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.eventPhrase.fixed",
          tokens: context.tokens.slice(start, start + fixedPhrase.length),
          synsem: {
            head: { schedule: { when: [fixedPhrase.timing] } },
            valence: { temporal: { eventAnchors: [{ event: fixedPhrase.timing,
              ...eventTimingNominalFacts(fixedPhrase.timing),
              ...(fixedPhrase.nominalEllipsis ? { nominalEllipsis: fixedPhrase.nominalEllipsis } : {}),
              sourceRange: { start: first.sourceStart,
                end: context.tokens[start + fixedPhrase.length - 1].sourceEnd } }] } },
            cont: { clauseKind: "administration" }
          },
          score: 13 + fixedPhrase.length
        })
      );
    }
    // Declared Event prepositions use the actual head/nominal construction
    // above. Other recurrence leads retain their existing lexical entry.
    if (EVERY_INTERVAL_TOKENS.has(firstLower) && !EVENT_PREPOSITIONS.has(firstLower) && secondLower) {
      const third = context.tokens[start + 2];
      const thirdLower = third && !context.state.consumed.has(third.index)
        ? normalizeTokenLower(third)
        : undefined;
      const direct = EVENT_TIMING_TOKENS[secondLower];
      const withArticle = secondLower && EVENT_ARTICLE_TOKENS.has(secondLower) && thirdLower
        ? EVENT_TIMING_TOKENS[thirdLower]
        : undefined;
      const when = direct ?? withArticle;
      if (when) {
        const tokens = withArticle && third ? [first, second, third] : [first, second];
        signs.push(
          lexicalSign({
            type: "schedule-sign",
            rule: "hpsg.lex.schedule.eventPhrase.preposition",
            tokens,
            synsem: {
              // Recurrence remains explicit beside a finite NEXT onset.
              head: { schedule: { when: [when],
                ...(EVERY_INTERVAL_TOKENS.has(firstLower)
                  ? { period: 1, periodUnit: FhirPeriodUnit.Day } : {}) } },
              valence: { temporal: { eventAnchors: [{ event: when,
                ...eventTimingNominalFacts(when),
                sourceRange: { start: tokens[0].sourceStart,
                  end: tokens[tokens.length - 1].sourceEnd } }] } },
              cont: { clauseKind: "administration" }
            },
            score: 14 + tokens.length
          })
        );
      }
    }

    return signs;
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

export { weeklyWeekdayFromSurface } from "../lexical-classes";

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
        const startOffset = members[0].sourceStart;
        const endOffset = members[members.length - 1].sourceEnd;
        return [lexicalSign({
          type: "schedule-sign", rule: "hpsg.lex.schedule.monthlyDayOfMonth", tokens: members,
          synsem: { head: { schedule: {
            dayOfMonth: days,
            sourceRanges: [{ start: startOffset, end: endOffset }]
          } }, valence: {}, cont: { clauseKind: "administration" } },
          scheduleFields: ["dayOfMonth"],
          score: 48 + members.length
        })];
      }
    }
    return [];
  });
}

/** Existing weekday lexical atoms, shared by schedule signs and complete
 * calendar nominals. No action or execution policy is selected here. */
export function weekdayRangeAt(context: QuantityLexicalContext, start: number) {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const first = context.tokens[start], firstLower = normalizeTokenLower(first);
  const abbreviation = (fixedLexicalClinicalWeekdayAbbreviations as Record<string, FhirDayOfWeek[]>)[firstLower];
  if (abbreviation) return { end: start + 1, dayOfWeek: abbreviation,
    rule: "hpsg.lex.schedule.clinicalWeekdayAbbreviation", score: 13 };
  const next = quantityTokenAvailable(context, start + 1) ? context.tokens[start + 1] : undefined;
  if (EVERY_INTERVAL_TOKENS.has(firstLower) && next) {
    const nextDay = dayFromSurface(normalizeTokenLower(next));
    if (nextDay) return {
      end: start + 2, dayOfWeek: [nextDay], rule: "hpsg.lex.schedule.distributiveWeekday", score: 16
    };
  }
  const dash = firstLower.indexOf("-");
  let listParts: string[] | undefined;
  if (dash >= 0) {
    if (firstLower.indexOf("-", dash + 1) >= 0) listParts = firstLower.split("-");
  }
  if (!listParts) {
    for (const separator of COMPACT_LIST_SEPARATORS) {
      if (separator && firstLower.indexOf(separator) >= 0) {
        listParts = splitByLexicalSeparators(firstLower, COMPACT_LIST_SEPARATORS);
        break;
      }
    }
  }
  if (listParts && listParts.length > 1) {
    const days: FhirDayOfWeek[] = [];
    let allDays = true;
    for (let i = 0; i < listParts.length; i++) {
      const day = dayFromSurface(listParts[i]);
      if (!day) { allDays = false; break; }
      days.push(day);
    }
    if (allDays) return { end: start + 1, dayOfWeek: days,
      rule: "hpsg.lex.schedule.dayList.compact", score: 13 };
  }
  if (dash > 0 && dash < firstLower.length - 1) {
    const lastDash = firstLower.lastIndexOf("-");
    if (lastDash > 0 && lastDash < firstLower.length - 1) {
      const firstDay = dayFromSurface(firstLower.slice(0, lastDash)), lastDay = dayFromSurface(firstLower.slice(lastDash + 1));
      if (firstDay && lastDay) return { end: start + 1, dayOfWeek: expandDayRange(firstDay, lastDay),
        rule: "hpsg.lex.schedule.dayRange.compact", score: 20 };
    }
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
/** Closed weekday daughters remain available when an outer conjunct begins. */
export function weekdayNominalPrefixAt(context: QuantityLexicalContext, start: number) {
  const days: FhirDayOfWeek[] = [];
  let cursor = start, end = start, pendingMember = false, alternative = false;
  while (quantityTokenAvailable(context, cursor)) {
    const atom = weekdayRangeAt(context, cursor);
    if (!atom) {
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
  return days.length ? { end, dayOfWeek: days, alternative, pendingMember } : undefined;
}

/** The connector after a closed weekday list can introduce a Clock
 * or a named Event. Share its actual boundary with the action lexicon.
 * A further alternative or open PRN needs its own larger constituent. */
export function coordinatedWeekdayTimeAt(
  context: QuantityLexicalContext, first: number, scopeEnd: number
): number | undefined {
  if (!quantityTokenAvailable(context, first)) return undefined;
  const tokens = context.tokens, limit = context.limit ?? tokens.length;
  const governed = resolveActionRelationSurface(normalizeTokenLower(tokens[first])) === AdviceRelation.On;
  const weekday = weekdayNominalPrefixAt(context, governed ? first + 1 : first);
  if (!weekday || weekday.end + 1 >= limit) return undefined;
  // A complete weekday exclusion can be followed directly by its
  // administration clock. An open list still needs a coordinator.
  const connector = tokens[weekday.end], head = tokens[weekday.end + 1];
  const direct = !weekday.pendingMember;
  if (direct && (weekday.alternative || !CLOCK_LEAD_TOKENS.has(normalizeTokenLower(connector)))) return undefined;
  // The pending OR may introduce a separate temporal alternative.
  // Only a complete Time after it releases the edge to the utterance.
  const kind = coordinationConnectorKind(normalizeTokenLower(connector));
  if (head.sourceStart >= scopeEnd ||
      !direct && kind !== "disjunction" && (kind !== "conjunction" || weekday.alternative)) return undefined;
  const word = normalizeTokenLower(head);
  const clock = parseClockAt(tokens, weekday.end + (!direct && CLOCK_LEAD_TOKENS.has(word) ? 2 : 1), limit, context.state?.consumed);
  if (clock) {
    // A registered clock unit may supply the punctuation at the clause
    // boundary. Only the complete Clock licenses that token.
    const last = clock.tokens[clock.tokens.length - 1];
    if (last.sourceEnd <= scopeEnd || last.sourceStart === scopeEnd &&
        (last.kind === LexKind.Punctuation || last.kind === LexKind.Separator))
      return connector.sourceStart;
  }
  if (direct) return undefined;
  const relation = mealRelationFromToken(word);
  const start = weekday.end + (relation || EVENT_PREPOSITIONS.has(word) ? 2 : 1);
  const time = eventExpressionPartsAt(context, start);
  const named = relation ? relatedEventTimingExpression(time.parts, relation) : resolveEventTimingExpression(time.parts);
  if (!named || time.members[named.length - 1].sourceEnd > scopeEnd) return undefined;
  const next = start + named.length;
  if (next >= limit || tokens[next].sourceStart >= scopeEnd) return connector.sourceStart;
  const after = normalizeTokenLower(tokens[next]);
  return CALENDAR_EXCLUSION_TOKENS.has(after) || resolveActionRelationSurface(after) === AdviceRelation.For ||
    medicationConditionLexicalFeatures(context.options?.locale).calendar.startCue?.test(tokens[next].original)
    ? connector.sourceStart : undefined;
}

export function weekdayNominalAt(context: QuantityLexicalContext, start: number) {
  const selected = weekdayNominalPrefixAt(context, start);
  if (!selected || selected.pendingMember) return undefined;
  return { end: selected.end, dayOfWeek: selected.dayOfWeek, alternative: selected.alternative };
}

function weekdayAdjunctPrefix(context: QuantityLexicalContext, start: number) {
  const first = context.tokens[start];
  if (!first) return;
  const lead = resolveActionRelationSurface(normalizeTokenLower(first));
  return weekdayNominalPrefixAt(context, lead === AdviceRelation.On ? start + 1 : start);
}

function boundedWeekdayRead(context: QuantityLexicalContext, end: number): QuantityLexicalContext {
  return { tokens: context.tokens, options: context.options, state: context.state, limit: end };
}

/** A complete Day adjunct can include its registered governor. */
export function closedWeekdayAdjunct(context: QuantityLexicalContext, start: number, end: number): boolean {
  if (start >= end) return false;
  const selected = weekdayAdjunctPrefix(boundedWeekdayRead(context, end), start);
  return !!selected && !selected.alternative && !selected.pendingMember && selected.end === end;
}

/** Check an existing measured Time's remaining Calendar/Time valence
 * without constructing or choosing any new schedule alternatives. */
export function closedWeekdayPositionTail(context: QuantityLexicalContext, start: number, end: number): boolean {
  const reading = boundedWeekdayRead(context, end), tokens = reading.tokens;
  while (start < end) {
    const day = weekdayAdjunctPrefix(reading, start);
    if (!day || day.alternative || day.end <= start) return false;
    if (!day.pendingMember) return day.end === end;
    const next = day.end + 1;
    if (next >= end || coordinationConnectorKind(normalizeTokenLower(tokens[day.end])) !== "conjunction") return false;
    const word = normalizeTokenLower(tokens[next]);
    const clockStart = next + Number(CLOCK_LEAD_TOKENS.has(word));
    const clock = parseClockAt(tokens, clockStart, end, context.state?.consumed);
    if (clock) { start = clockStart + clock.tokens.length; continue; }
    const relation = mealRelationFromToken(word);
    const eventStart = next + Number(Boolean(relation || EVENT_PREPOSITIONS.has(word)));
    const event = eventExpressionPartsAt(reading, eventStart);
    const named = relation ? relatedEventTimingExpression(event.parts, relation) : resolveEventTimingExpression(event.parts);
    if (!named?.length) return false;
    start = eventStart + named.length;
  }
  return false;
}

export function dayRangeLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.dayRange", (context, start) => {
    const selected = weekdayRangeAt(context, start);
    if (!selected?.rule) return [];
    return [lexicalSign({
      type: "schedule-sign", rule: selected.rule,
      tokens: context.tokens.slice(start, selected.end),
      synsem: {
        head: { schedule: { dayOfWeek: [...selected.dayOfWeek] } },
        valence: selected.rule === "hpsg.lex.schedule.distributiveWeekday" ? { temporal: { weeklySelectorFrequency: true } } : {},
        cont: selected.rule === "hpsg.lex.schedule.distributiveWeekday" ? {} : { clauseKind: "administration" }
      },
      score: selected.score
    })];
  });
}

/** A Maximum over a range has no single executable ceiling. Its
 * occurrence or medication nominal and optional period remain one
 * source-backed constituent. A dimensional flow rate keeps its own head. */
export function maximumRangeAt<T extends QuantityLexicalContext>(
  context: T, head: NonNullable<ReturnType<typeof maximumCountLeadAt>>,
  opaque?: (context: T, index: number) => boolean
) {
  const { headStart, comparative } = head;
  const valueIndex = maximumCountValueIndex(context, head);
  const leading = !head.tokens[0].distributivePeriod ? occurrenceCapPeriodAt(context, valueIndex) : undefined;
  const leadingPeriod = leading?.tokens.length === 1 ? leading : undefined;
  const range = doseRangeNumberAt(context.tokens, valueIndex + (leadingPeriod ? 1 : 0), context.limit ?? context.tokens.length, false);
  if (!range) return;
  const index = range.numericIndex + 1;
  if (!quantityTokenAvailable(context, index)) return;
  const surface = normalizeTokenLower(context.tokens[index]);
  const compact = compactMaximumPeriodAt(context, index, surface);
  const count = OCCURRENCE_COUNT_WORDS.has(compact?.unitSurface ?? surface);
  const unit = count ? undefined : directDoseUnitAfter(context, index,
    (i, name) => compactMaximumPeriodAt(context, i, name)?.unitSurface);
  // An explicit maximum can retain a single unknown nominal without
  // borrowing the medication unit. Time and action vocabulary stays typed.
  if (!count && !unit && (comparative || mapIntervalUnit(surface) || isPunctuation(surface) ||
      !opaque?.(context, index))) return;
  const end = unit?.end ?? index + 1;
  const terminal = end === index + 1 ? compact :
    compactMaximumPeriodAt(context, end - 1, normalizeTokenLower(context.tokens[end - 1]));
  const prefix = head.tokens[0].distributivePeriod ? occurrenceCapPeriodAt(context, headStart) : undefined;
  const period = prefix ?? leadingPeriod ?? terminal?.period ?? maximumDosePeriodAt(context, end);
  if (!count && comparative && !period) return;
  if (unit && period && "periodUnit" in period && period.unitDenominator &&
      clinicalRatePeriodUnit(period.periodUnit) && volumeOrMassTerm(range.range.low, unit.unit)) return;
  const stop = prefix || leadingPeriod ? end : end + (period?.tokens.length ?? 0);
  const tokens = tokensAvailable(context, headStart, stop - headStart);
  if (!tokens) return;
  const bound: NonNullable<CanonicalAdditionalInstructionExpr["textualMaximum"]> = {
    scope: !period ? "dosage" : "administration" in period ? "administration" : "period",
    valueAsText: count ? "count" : "quantity"
  };
  const occurrenceScope = count && FREQUENCY_TIMES_WORDS.has(compact?.unitSurface ?? surface)
    ? "generic" as const : undefined;
  return { tokens, headStart, comparative, bound, occurrenceScope, period };
}

/** A measured administration's temporal argument closes before a
 * separate Maximum. Keep complete registered Activity names intact
 * and leave ambiguous comparative episode counts with the predicate. */
export function independentActivityMaximumAt(
  context: QuantityLexicalContext, relation: AdviceRelation | undefined, nominal: number, index: number
): boolean {
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After || nominal >= index ||
      !MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(normalizeTokenLower(context.tokens[index]))) return false;
  const head = maximumCountLeadAt(context, index);
  if (!head || head.headStart !== index) return false;
  // Argument boundaries require a declared count or quantity. Only the
  // complete lexical rule can keep an opaque noun as an unresolved range.
  const maximum = maximumConstituentAt(context, index, head) ?? maximumRangeAt(context, head);
  if (!maximum || !isIndependentMaximum(context, nominal, maximum, "condition")) return false;
  const activity = activityEventNominalAt(context, nominal);
  return !activity || activity.end <= index;
}

/** A selected nominal ends before this independent lexical limit,
 * optionally across its authored local separator. */
export function independentActivityMaximumAfter(
  context: HpsgClauseContext, relation: AdviceRelation | undefined, start: number, end: number
): boolean {
  if (end < context.limit && context.tokens[end].kind === LexKind.Separator) end++;
  return end < context.limit && independentActivityMaximumAt(context, relation, start, end);
}

const authoredActivityEpisodeEnds = new WeakMap<HpsgClauseContext, ReadonlyMap<number, number>>();

/** The Action may own an episode qualifier inside the Activity, or end
 * directly before an independent medication cap. Both are typed extent
 * witnesses. An episode is never reinterpreted as a medication limit. */
export function boundedAuthoredActivity(context: HpsgClauseContext,
  relation: AdviceRelation | undefined, start: number, end: number): boolean {
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return false;
  if (independentActivityMaximumAfter(context, relation, start, end)) return true;
  let endpoints = authoredActivityEpisodeEnds.get(context);
  if (!endpoints) {
    const indexed = new Map<number, number>();
    for (let at = 0; at < context.limit; at++) {
      const token = context.tokens[at];
      if (!MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(normalizeTokenLower(token))) continue;
      const head = maximumCountLeadAt(context, at);
      if (!head?.comparative || head.headStart !== at) continue;
      const bound = maximumOccurrenceAt(context, at, head) ?? maximumRangeAt(context, head);
      if (bound?.occurrenceScope === "generic" && !bound.period) indexed.set(at + bound.tokens.length, at);
    }
    authoredActivityEpisodeEnds.set(context, endpoints = indexed);
  }
  const limit = endpoints.get(end);
  return limit !== undefined && limit > start;
}

type AuthoredOccurrencePeriod = NonNullable<NonNullable<ReturnType<typeof maximumOccurrenceAt>>["period"]>;

function executableOccurrencePeriod(period: AuthoredOccurrencePeriod) {
  return !("daypart" in period) && !("administration" in period) &&
    (!period.rolling || period.periodUnit === FhirPeriodUnit.Hour ||
      period.periodUnit === FhirPeriodUnit.Minute || period.periodUnit === FhirPeriodUnit.Second)
    ? period : undefined;
}

/** FOR on a maximum is not a licensed period denominator. Its original
 * quantity and elapsed modifier are one authored bound, not a second dose. */
export function maximumForQuantityEnd(context: QuantityLexicalContext, head: NonNullable<ReturnType<typeof maximumCountLeadAt>>) {
  if (head.comparative || head.headStart && maximumCountLeadAt(context, head.headStart - 1)?.headStart !== head.headStart) return;
  const at = maximumCountValueIndex(context, head), q = medicationAmountAt(context, at);
  if (!q?.unit || q.range || q.end >= (context.limit ?? context.tokens.length) ||
      resolveActionRelationSurface(normalizeTokenLower(context.tokens[q.end]), ["temporal"]) !== AdviceRelation.For) return;
  const dur = durationNominalAt(context.tokens, q.end, context.limit);
  const source = dur?.synsem.valence.temporal?.durations?.[0];
  return source?.relation === AdviceRelation.For ? dur?.span.end : undefined;
}

/** A maximum head selects its quantity and duration in the chart. */
export function maximumBoundHeadRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.maximum-bound-head", (context, start) => {
    const maximum = maximumCountLeadAt(context, start);
    if (!maximum || maximum.headStart !== start) return [];
    const end = maximumForQuantityEnd(context, maximum);
    if (end !== undefined) {
      const matched = context.tokens.slice(start, end);
      const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
      for (const member of matched) owned.add(member.index);
      const selected = authoredMaximumConstraint(context, matched, false, { scope: "dosage", valueAsText: "quantity" }, true);
      const sources = context.clinicalCache.unresolvedQuantityCeilings ??= new Map(), prior = sources.get(end);
      sources.set(end, prior === undefined || prior && prior.span.start === start ? selected : null);
      return [selected];
    }
    const ranged = maximumRangeAt(context, maximum, opaqueNominalWord);
    if (ranged) {
      const matched = ranged.tokens;
      const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
      const range = context.clinicalCache.maximumRangeTokenIndices ??= new Set<number>();
      for (const member of matched) {
        owned.add(member.index);
        range.add(member.index);
      }
      return [authoredMaximumConstraint(context, matched, false, ranged.bound)];
    }
    // A complete executable occurrence period consumes this governor's
    // whole count and denominator. The same lexical reading below owns
    // that occurrence; a competing open head would let its prefix escape
    // to an utterance while its authored period still belongs to it.
    const bound = maximumOccurrenceAt(context, start, maximum);
    if (bound && (bound.period ? executableOccurrencePeriod(bound.period) :
        start + bound.tokens.length === context.limit)) return [];
    const tokens = context.tokens.slice(start, maximumCountValueIndex(context, maximum));
    return [lexicalSign({
      type: "instruction-sign", rule: "hpsg.lex.maximum-bound-head", tokens,
      // The governor is recognized, but its bound interpretation remains
      // unresolved. Actual quantity/duration daughters keep their own coverage.
      consumedTokenIndices: [],
      synsem: {
        head: {},
        valence: { maximumBound: { sourceRange: {
          start: tokens[0].sourceStart, end: tokens[tokens.length - 1].sourceEnd
        } } },
        cont: {}
      }
    })];
  });
}

function authoredMaximumConstraint(
  context: HpsgClauseContext, tokens: Token[], rateConstraint = false,
  maximum?: CanonicalAdditionalInstructionExpr["unresolvedMaximum" | "textualMaximum"], unresolvedQuantity = false
): HpsgSign {
  const textual = maximum && "valueAsText" in maximum;
  const rule = unresolvedQuantity ? "hpsg.lex.instruction.maximumForQuantity" : textual ? "hpsg.lex.instruction.maximumRange" :
    rateConstraint ? "hpsg.lex.instruction.rateConstraint" : "hpsg.lex.instruction.maximumPerDaypart";
  const sourceRange = { start: tokens[0].sourceStart, end: tokens[tokens.length - 1].sourceEnd };
  const text = context.state.input.slice(sourceRange.start, sourceRange.end);
  return lexicalSign({
    type: "instruction-sign", rule,
    ...(textual && !unresolvedQuantity ? { consumedTokenIndices: [] } : {}),
    tokens, synsem: {
      // The authored constraint modifies its administration even when no
      // executable numeric limit is licensed.
      head: { schedule: { attachmentClass: "administration", sourceRanges: [sourceRange] } },
      valence: { instructions: [{ text, attachment: "administration",
        ...(textual ? { textualMaximum: maximum, evidence: [{
          rule, ...(unresolvedQuantity ? { clinicalKind: "unresolved" as const } : {}), spans: [{ ...sourceRange, text }]
        }] } :
          maximum ? { unresolvedMaximum: maximum } : {}) }] },
      cont: { clauseKind: "administration" }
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

/** A relation plus a fixed interval denotes a delayed administration, not
 * the length of treatment. The lexical sign owns the complete constituent so
 * generic connector, site and bare-duration analyses cannot split it apart. */
export function relativeAdministrationIntervalSign(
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
  const durationStart = relationStart + (hasLeadingRelation ? 1 : 0);
  const duration = recognized ?? clinicalDurationAt(context, durationStart, true);
  if (!duration || duration.comparator) return undefined;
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
  const tokens = tokensAvailable(context, start, duration.end - start + (hasOriginTail ? 2 : hasLeadingRelation ? 0 : 1));
  if (!tokens) return undefined;
  if (duration.maximum !== undefined) {
    // The complete temporal range owns both endpoints without choosing an instant.
    const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
    for (const token of tokens) owned.add(token.index);
    const consumedTokenIndices: number[] = [];
    for (let index = 0; index < tokens.length; index++)
      if (start + index < durationStart || start + index >= duration.end)
        consumedTokenIndices.push(tokens[index].index);
    return {
      ...authoredEventOffset(context, tokens, "hpsg.lex.instruction.relativeIntervalRange"),
      // Its relation is understood; the unresolved measure remains authored source.
      consumedTokenIndices
    };
  }
  if (hasLeadingRelation && !treatmentOrigin && predicateOwnsElapsedWindow(context, start, duration.end)) return;
  const minutes = fixedIntervalMinutes(duration.value, duration.unit);
  const civilMonth = duration.unit === FhirPeriodUnit.Month && Number.isInteger(duration.value) && duration.value > 0;
  if (minutes === undefined && !civilMonth) return undefined;
  const measure = { value: duration.value, unit: duration.unit };
  if (!treatmentOrigin && relation === AdviceRelation.After && duration.end < context.limit) {
    // The elapsed phrase can be the local argument of an adjacent
    // procedure. The whole phrase, including its governor, belongs
    // to that action. Only its measure belongs to the Duration.
    const next = context.tokens[duration.end];
    const comma = LIST_SEPARATORS.has(normalizeTokenLower(next));
    const at = duration.end + (comma ? 1 : 0);
    const token = at < context.limit && context.tokens[at];
    const action = token && selectedActionValenceAt(context, token.sourceStart, token.sourceEnd);
    const members = comma ? tokensAvailable(context, start, at - start) : tokens;
    const initialDays = start === 0 && Number.isInteger(duration.value) &&
      (duration.unit === FhirPeriodUnit.Day || duration.unit === FhirPeriodUnit.Week);
    const scope = token && action && action.definition?.administrationMethod &&
      action.frame.span.start === token.sourceStart && action.frame.args.every(a => !a.relation) &&
      periodProcedureAt(context, at, action, initialDays);
    if (members && scope === "shared") {
      // A whole-day delay locates the course once. A later clock must
      // not turn that onset into a repeated offset on each application.
      const days = duration.value * (duration.unit === FhirPeriodUnit.Week ? 7 : 1);
      return lexicalSign({
        type: "schedule-sign", rule: "hpsg.lex.schedule.treatmentRelativePeriod", tokens: members,
        synsem: { head: { schedule: { treatmentStartOffsetDays: days, phaseStartReference: "treatment-day-start" } },
          valence: {},
          cont: { clauseKind: "administration" } }, score: 52 + members.length
      });
    }
    if (members && scope === "local") {
      const sourceRange = { start: tokens[0].sourceStart, end: tokens[tokens.length - 1].sourceEnd };
      const span = { start: context.tokens[durationStart].sourceStart, end: sourceRange.end };
      const argument: AdviceArgument = { role: AdviceArgumentRole.Duration, relation, span,
        text: context.state.input.slice(span.start, span.end), quantity: measure,
        normalized: String(measure.value) + " " + measure.unit };
      const value = { relativeAdministrationInterval: measure, sourceRanges: [sourceRange] };
      return lexicalSign({
        type: "schedule-sign", rule: "hpsg.lex.schedule.procedureInterval", tokens: members,
        synsem: { head: { schedule: { sourceRanges: [sourceRange], attachmentClass: "procedure" } },
          valence: { temporal: { constraints: [{ value, sourceRange, argument }] } },
          cont: { clauseKind: "administration" } }, score: 52 + members.length
      });
    }
  }
  const selectedRelation = relation ?? (!treatmentOrigin ? trailingRelation : undefined);
  const selectedSurface = !hasLeadingRelation && !treatmentOrigin && trailing ? normalizeTokenLower(trailing) : relationLower;
  const schedule: HpsgScheduleFeature = { administrationOffsetMinutes: minutes,
    relativeAdministrationInterval: measure,
    ...(treatmentOrigin ? { treatmentStartOffsetDays: 0 } : {}) };
  return lexicalSign({
    type: "schedule-sign",
    rule: "hpsg.lex.schedule.administrationOffset.relativeInterval",
    tokens,
    synsem: {
      head: { schedule },
      valence: {
        relativeInterval: { kind: "relative-interval", relation: selectedRelation,
          sourceRange: { start: tokens[0].sourceStart, end: tokens[tokens.length - 1].sourceEnd } },
        temporal: { durations: [{
          kind: "relative-interval",
          sourceRange: { start: tokens[0].sourceStart, end: tokens[tokens.length - 1].sourceEnd },
          introducer: selectedSurface,
          relation: selectedRelation,
          ...(!hasLeadingRelation && !treatmentOrigin ? { timingReference: "previous" as const } : {}),
          ...(civilMonth ? { phaseOrigin: treatmentOrigin ? "treatment-start" : "unresolved" } : {}),
          ...(treatmentOrigin ? { treatmentOrigin: true } : {})
        }] }
      },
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
  AdviceRelation.On
]);

/** An initial delay can govern an entire instruction. In particular,
 * a procedure with an Activity can introduce a scheduled administration
 * whose cadence extends beyond its lexical frame. The Activity alone
 * cannot absorb the onset of the following command. */
function followingAdministrationTime(context: HpsgClauseContext, start: number): boolean {
  for (const next of prepareInstructionCandidates(context).actions) {
    const frame = next.frame;
    if (frame.span.start <= context.tokens[start].sourceStart || next.attachmentClass !== "administration" ||
        frame.polarity === AdvicePolarity.Negate ||
        !next.dose && !frame.args.some(a => a.role === AdviceArgumentRole.Site)) continue;
    if (frame.args.some(a => a.role === AdviceArgumentRole.Time)) return true;
    for (let i = start + 1; i < context.limit; i++) {
      const token = context.tokens[i];
      if (token.sourceStart >= frame.span.end) return !isPunctuation(normalizeTokenLower(token));
    }
    return false;
  }
  return false;
}

/** A local calendar position requires a direct, undosed procedure.
 * A competing cadence or a separate administration keeps its own
 * temporal valence. The selected Method and object are checked again
 * when the two daughters combine. */
function periodProcedureAt(context: HpsgClauseContext, at: number, action: ActionValenceSelection, initialDays = false):
  "local" | "shared" | undefined {
  const tokens = context.tokens;
  if (!action.definition?.procedural || action.dose ||
      action.frame.args.some(arg => arg.role === AdviceArgumentRole.Time) ||
      !action.frame.args.some(arg => !arg.relation && (arg.role === AdviceArgumentRole.Site ||
        arg.role === AdviceArgumentRole.Object && !arg.quantity))) return;
  let end = at;
  while (end < context.limit && tokens[end].sourceEnd <= action.frame.span.end) end++;
  if (end === context.limit) return "local";
  const tail = normalizeTokenLower(tokens[end]);
  if (ACTION_COORDINATION_CONNECTORS.has(tail) || ACTION_SEQUENCE_MARKERS.has(tail)) return "local";
  const relation = resolveActionRelationSurface(tail, ["temporal"]);
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return;
  return initialDays && followingAdministrationTime(context, end) ? "shared" : "local";
}

function treatmentRelativePeriodHeaderAt(tokens: readonly Token[], start: number, context?: HpsgClauseContext):
  { tokenEnd: number; offsetDays: number; unit: FhirPeriodUnit.Week | FhirPeriodUnit.Day;
    bounded: boolean; indicatedOnset?: boolean; procedure?: { nominalEnd: number; ordinal: number } } | undefined {
  // Cheap gate before creating any per-candidate grammar closures; normal
  // medication doses have no treatment-relative week/day introducer.
  const first = tokens[start];
  if (!first) return;
  const lead = normalizeTokenLower(first);
  if (!TREATMENT_PERIOD_LEAD_TOKENS.has(lead) &&
      !ORDINAL_WEEK_STAGE_UNITS.has(lead) && mapIntervalUnit(lead) !== FhirPeriodUnit.Day) return;
  let cursor = start;
  const text = (index: number) => tokens[index] ? normalizeTokenLower(tokens[index]) : "";
  if (fixedLexicalTreatmentPeriodRestrictors.indexOf(text(cursor)) >= 0) cursor++;
  const bound = fixedLexicalTreatmentPeriodBoundLeads.indexOf(text(cursor)) >= 0;
  const starts = fixedLexicalTreatmentPeriodStartLeads.indexOf(text(cursor)) >= 0;
  const governor = cursor;
  if (bound || starts || text(cursor) === AdviceRelation.On) cursor++;
  else {
    // A unit inside a duration or a quantified cadence cannot
    // simultaneously introduce a postposed ordinal.
    const previous = text(start - 1);
    if (!start ? !context : tokens[start - 1].kind === LexKind.Number || FREQUENCY_NUMBER_WORDS[previous] !== undefined ||
        EVERY_INTERVAL_TOKENS.has(previous) || SCHEDULE_UNIT_SEPARATOR_TOKENS.has(previous) ||
        FREQUENCY_CONNECTOR_WORDS.has(previous) || TREATMENT_PERIOD_LEAD_TOKENS.has(previous)) return;
  }
  // A registered start can govern the indexed period through ON, just as it
  // governs a next-day onset. The inner ON alone would bound it to one day.
  if (starts && NEXT_DAY_START_LEADS.has(text(governor)) && NEXT_DAY_PREPOSITIONS.has(text(cursor))) cursor++;
  if (fixedLexicalTreatmentPeriodArticles.indexOf(text(cursor)) >= 0) cursor++;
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
  // In postposition a closed ordinal followed by an indication
  // bounds the indicated course. A forward header and an explicit
  // phase onset keep their own independent readings.
  const onward = !bound ? onwardEnd(tokens, tokenEnd) : undefined;
  const edge = onward ?? tokenEnd;
  const indicated = start > 0 && edge < tokens.length && (isExplicitPrnClauseLead(tokens, edge) ||
    repeatPurposeAt(tokens, edge) || edge + 1 < tokens.length && isAdviceConditionCue(text(edge)));
  const position = !starts || resolveActionRelationSurface(text(governor), ["temporal"]) === AdviceRelation.In;
  const at = edge + (LIST_SEPARATORS.has(text(edge)) ? 1 : 0);
  // The head must start at the right edge of the whole indexed
  // nominal. A named cycle, a month or an elapsed onset retains its
  // own construction instead of inheriting a one-period bound.
  const token = context && at < context.limit && (onward || position &&
    (!start || starts || bound || text(governor) === AdviceRelation.On)) ? tokens[at] : undefined;
  const selected = token && context && selectedActionValenceAt(context, token.sourceStart, token.sourceEnd);
  const action = selected?.definition && selected.frame.span.start === token?.sourceStart ? selected : undefined;
  const procedure = !onward && action && context && periodProcedureAt(context, at, action) ? { nominalEnd: tokenEnd, ordinal } : undefined;
  // A headless measured administration has two distinct sources: the day
  // index and its own explicit amount. Neither can already belong to an
  // Action (including a withholding head's selected Time).
  const measured = token && context && !selected && !starts && !onward && medicationAmountAt(context, at);
  const measuredWindow = measured && measured.unit && context &&
    !selectedActionValenceAt(context, first.sourceStart, tokens[tokenEnd - 1].sourceEnd);
  const window = measuredWindow || !onward && !starts && action &&
    (action.attachmentClass === "administration" || action.definition?.administrationMethod);
  const bounded = bound || !!procedure || !!window || indicated && !onward && position;
  const indicatedOnset = indicated && !bounded && (starts || !!onward);
  const onset = !!onward && !!action;
  if (!bounded && !starts && !indicatedOnset && !onset) return;
  return { tokenEnd: procedure || window || onset ? at : indicatedOnset ? edge : tokenEnd,
    offsetDays: (ordinal - 1) * (unit === "wk" ? 7 : 1), unit, bounded, indicatedOnset, procedure };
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
    } }, valence: { temporal: {
      ...(onset.explicitStart ? { continuingOnset: true } : { singleDayOnset: true }),
      dayOnset: { ...(event ? { event } : {}),
        sourceRange: { start: members[0].sourceStart, end: members[members.length - 1].sourceEnd } }
    } }, cont: { clauseKind: "administration" } },
    score: 60 + members.length
  });
}

const COMPACT_DURATION = new RegExp(stockLetterClass(String.raw`^[x*]([0-9]+(?:\.[0-9]+)?)([\p{L}-]+)$`), "u");

/** A marked, single-token course quantity (x7d, *2wk), as distinct
 * from an ungoverned quantity available to a relative Event. */
export function markedCompactCourse(surface: string) {
  const match = COMPACT_DURATION.exec(surface);
  if (match) return { value: Number(match[1]), unit: courseDurationUnit(match[2]) };
}

/** A provisional Object can include the next header after a clock.
 * Its preceding part must be a complete clock or coordinated clock list. */
function periodClock(context: HpsgClauseContext, start: number, end: number, sourceStart: number): boolean {
  const { tokens, state } = context;
  while (start < end && tokens[start].sourceStart < sourceStart) start++;
  if (start === end || tokens[start].sourceStart !== sourceStart) return false;
  while (start < end) {
    if (context.clinicalCache.quantityTokenIndices?.has(tokens[start].index)) return false;
    const clock = parseClockAt(tokens, start, end, state.consumed);
    if (!clock) return false;
    start += clock.tokens.length;
    if (start === end) return true;
    if (!isClockListSeparator(normalizeTokenLower(tokens[start]))) return false;
    start++;
  }
  return false;
}

/** A numbered day can locate a procedure or bound its own course.
 * A sequence of measured commands also licenses bare juxtaposition. */
function measuredPeriodSeries(context: HpsgClauseContext, series: readonly OrdinalPeriodStageHeader[],
  endOfSeries = context.tokens.length): "independent" | "measured" | undefined {
  if (!series.length) return;
  let independent = true;
  for (let i = 0; i < series.length; i++) {
    const stage = series[i], next = series[i + 1];
    const head = context.tokens[stage.tokenEnd];
    const action = selectedActionValenceAt(context, head.sourceStart, head.sourceEnd);
    if (!action?.dose || action.attachmentClass !== "administration" ||
        action.frame.span.start !== head.sourceStart || action.frame.polarity === AdvicePolarity.Negate ||
        next && action.frame.args.some(arg => arg.role === AdviceArgumentRole.Object &&
          arg.span && arg.span.end > next.start && (arg.coding || arg.span.end !== next.end ||
            arg.relation !== AdviceRelation.On ||
            !periodClock(context, stage.tokenEnd, next.tokenStart, arg.span.start)))) return;
    const end = next?.tokenStart ?? endOfSeries;
    // A connector introducing the next labelled phase is not part of
    // the current phase's duration or its source range.
    const separator = next && context.tokens[end - 1];
    const courseEnd = separator && (ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(separator)) ||
      LIST_SEPARATORS.has(normalizeTokenLower(separator)) || hardConditionDelimiter(separator)) ? end - 1 : end;
    let durationStart: number | undefined;
    if (independent && !closedPeriodCadence(context, action, stage.tokenEnd, end)) independent = false;
    // A stated course may end within its own labelled week. A
    // duration crossing its boundary still competes with the header.
    for (let at = stage.tokenEnd; at < end; at++) {
      const word = normalizeTokenLower(context.tokens[at]);
      if (coordinationConnectorKind(word) === "disjunction") return;
      if (!DURATION_LEAD_TOKENS.has(word)) continue;
      const bound = durationNominalAt(context.tokens, at, courseEnd);
      if (!bound) continue;
      if (stage.unit !== FhirPeriodUnit.Week || bound.span.end !== courseEnd ||
          !fitsNumberedWeek(bound.synsem.head.schedule)) return;
      durationStart = context.tokens[at].sourceStart;
    }
    // An Action can already own the same trailing Duration. Require
    // its complete span to agree with the course inside this week.
    for (const arg of action.frame.args) {
      if (arg.role === AdviceArgumentRole.Duration && (!arg.span ||
          arg.span.start !== durationStart || arg.span.end !== context.tokens[courseEnd - 1].sourceEnd)) return;
    }
  }
  return independent ? "independent" : "measured";
}

/** The overt Method selects an adjacent Amount, then a single
 * complete cadence fills the remaining period. No modifier can
 * still be waiting for a recipient outside this boundary. */
function closedPeriodCadence(context: HpsgClauseContext, action: ActionValenceSelection, at: number, end: number): boolean {
  const amount = action.dose?.actionBinding?.argument.span, tokens = context.tokens;
  if (!amount || tokens[at + 1]?.sourceStart !== amount.start) return false;
  let next = at + 1;
  while (next < end && tokens[next].sourceEnd <= amount.end) next++;
  if (next >= end || tokens[next - 1].sourceEnd !== amount.end) return false;
  const cadenceEnd = closedCadenceNominalEnd(context, next);
  // The registered punctuation belongs to the outer period link, not
  // to the closed Cadence that proves this independent phase.
  return cadenceEnd === end || cadenceEnd !== undefined && cadenceEnd + 1 === end &&
    hardConditionDelimiter(tokens[cadenceEnd]);
}

/** The final labelled stage owns the rest of the sentence only when no
 * further delimited phase follows it. A trailing phase is observed by the
 * successor-aware series reader instead, which can close it independently. */
function stageIsFinalPhase(context: HpsgClauseContext): boolean {
  const series = ordinalPeriodStageSequence(context.tokens);
  const last = series[series.length - 1];
  if (!last) return false;
  for (let i = last.tokenEnd; i < context.tokens.length - 1; i++) {
    if (hardConditionDelimiter(context.tokens[i])) return false;
  }
  return true;
}

export function observeMeasuredPeriods(context: HpsgClauseContext, successor?: number): void {
  const cache = context.clinicalCache;
  if (!cache.periodSeries) {
    const series = ordinalPeriodStageSequence(context.tokens);
    if (successor !== undefined && (!series.length || series[series.length - 1].tokenEnd >= successor)) return;
    const whole = measuredPeriodSeries(context, series, successor);
    // Closing each labelled period does not close an independent phase
    // that follows. Its own Amount, cadence and duration still compete.
    if (successor !== undefined && whole !== "independent") return;
    const kind = successor === undefined ? whole : "measured";
    const starts = new Set<number>();
    // Weekly labels also select schedules without an overt measured
    // verb. These still require the existing connector construction.
    if (kind || series[0]?.unit === FhirPeriodUnit.Week) {
      for (const stage of series) starts.add(stage.tokenStart);
    }
    // An Action may provisionally own a clock and the next label as one
    // Object. That series still needs its reference resolved by the full
    // temporal construction before individual labels can act locally.
    let local = !!kind;
    for (let i = 1; local && i < series.length; i++) {
      const head = context.tokens[series[i - 1].tokenEnd];
      const action = selectedActionValenceAt(context, head.sourceStart, head.sourceEnd);
      const boundary = series[i].start;
      if (!action || action.frame.args.some(arg => arg.span && arg.span.end > boundary)) local = false;
    }
    let completePhases: { open: Int32Array; close: Int32Array } | undefined;
    if (kind === "independent" && local) {
      const open = new Int32Array(context.limit), close = new Int32Array(context.limit);
      let start = 0;
      for (let i = 1; i <= series.length; i++) {
        const header = series[i]?.tokenStart;
        const end = header === undefined ? context.limit : hardConditionDelimiter(context.tokens[header - 1]) ? header - 1 : header;
        open.fill(start, start, end);
        close.fill(end, start, end);
        start = end;
      }
      completePhases = { open, close };
    }
    cache.periodSeries = { starts, kind, local, completePhases };

  }
}

function inPeriodSeries(context: HpsgClauseContext, start: number): boolean {
  observeMeasuredPeriods(context);
  return context.clinicalCache.periodSeries!.starts.has(start);
}

/** Only a registered sequence of measured commands owns its header
 * numbers. An isolated unit followed by a number can still start a dose. */
export function measuredPeriodOrdinal(context: HpsgClauseContext, start: number): boolean {
  for (let i = Math.max(0, start - 2); i < start; i++) {
    const header = ordinalPeriodStageHeaderAt(context.tokens, i);
    if (header && start < header.tokenEnd && inPeriodSeries(context, i) &&
        context.clinicalCache.periodSeries?.local) return true;
  }
  return false;
}

/** An unframed prefix of an actual treatment index has no independent
 * text meaning. Keep the original temporal sign and its full extent. */
export function prefixOfSelectedTreatmentIndex(context: HpsgClauseContext, start: number, end: number): boolean {
  const header = treatmentRelativePeriodStartAt(context.tokens, start);
  if (!header || end >= header.tokenEnd) return false;
  const sign = treatmentRelativePeriodSign(context, start);
  return !!sign && sign.span.end === header.tokenEnd &&
    sign.synsem.head.schedule?.phaseStartReference === "treatment-day-start";
}

function treatmentRelativePeriodSign(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const header = treatmentRelativePeriodHeaderAt(context.tokens, start, context);
  if (!header) return undefined;
  // A single local interval cannot consume a position in a series.
  if (inPeriodSeries(context, start)) return undefined;
  // A selected date may end in a fraction-shaped day/month token.
  // Its leading value cannot also be an ordinal treatment day.
  if (context.dateSpans.some(date => !date.unresolved &&
      date.start <= context.tokens[start].sourceStart && context.tokens[header.tokenEnd - 1].sourceEnd <= date.end))
    return;
  const members = tokensAvailable(context, start, header.tokenEnd - start);
  if (!members) return undefined;
  if (header.procedure) {
    const { nominalEnd, ordinal } = header.procedure;
    const sourceRange = { start: members[0].sourceStart, end: context.tokens[nominalEnd - 1].sourceEnd };
    const text = context.deps.sourceText?.(sourceRange.start, sourceRange.end);
    if (!text) return;
    const value = { duration: 1, durationUnit: header.unit, treatmentStartOffsetDays: header.offsetDays,
      phaseStartReference: "treatment-day-start" as const, sourceRanges: [sourceRange] };
    // Retain the whole authored position on the argument. The length
    // of its interval alone would be identical on every treatment day.
    const normalized = "treatment-period/" + header.unit;
    const argument: AdviceArgument = { role: AdviceArgumentRole.Time, span: sourceRange, text, authoredPhrase: true,
      normalized, quantity: { value: ordinal, unit: header.unit }, i18n: treatmentPeriodLabels(normalized, ordinal) };
    return lexicalSign({
      type: "schedule-sign", rule: "hpsg.lex.schedule.treatmentRelativePeriod", tokens: members,
      synsem: { head: { schedule: { sourceRanges: [sourceRange], attachmentClass: "procedure" } },
        valence: { temporal: { constraints: [{ value, sourceRange, argument }] } },
        cont: { clauseKind: "administration" } }, score: 52 + members.length
    });
  }
  // An initial bounded period can also be a local Action duration.
  // Keep the same complete daughter so the existing ownership check
  // prevents its measure from bounding a second prescription.
  const duration = header.bounded && header.offsetDays === 0
    ? durationNominalAt(context.tokens, start, header.tokenEnd) : undefined;
  const measure = duration?.span.end === header.tokenEnd ? duration.synsem : undefined;
  // A bounded ordinal is a whole period at an explicit origin.
  // Its occurrence can be selected locally just like an initial
  // bound, but the ordinal must travel with the duration.
  // Two independently specified origins cannot form a single bound.
  const period = (header.bounded || header.indicatedOnset) && !measure &&
    !treatmentRelativePeriodStartAt(context.tokens, header.tokenEnd)
    ? { start: members[0].sourceStart, end: members[members.length - 1].sourceEnd } : undefined;
  return lexicalSign({
    type: "schedule-sign", rule: "hpsg.lex.schedule.treatmentRelativePeriod", tokens: members,
    synsem: { head: { schedule: {
      treatmentStartOffsetDays: header.offsetDays,
      phaseStartReference: "treatment-day-start",
      ...(header.bounded ? { duration: 1, durationUnit: header.unit } : {}),
      ...(period ? { sourceRanges: [period] } :
        measure?.head.schedule?.sourceRanges ? { sourceRanges: measure.head.schedule.sourceRanges } : {})
    } }, valence: period && header.bounded ? { temporal: { durations: [{
      kind: "duration", relation: AdviceRelation.For, treatmentOrigin: true, sourceRange: period
    }] } } : measure?.valence ?? {}, cont: { clauseKind: "administration" } },
    score: 52 + members.length
  });
}

/**
 * A duration noun phrase contributes a quantity and a time dimension. Its
 * governing construction decides whether it is an active course, a rest
 * interval, or a local procedural duration; the lexical daughter does not.
 * @param tokens Existing normalized source tokens, never retokenized text.
 * @param start First token of the duration daughter.
 * @param limit Exclusive end of the containing constituent.
 */
const HEADED_COURSE_MEASURE_PREFIXES = [...DURATION_MEASURE_PREFIXES, ...lexicalClasses.headedCourseMeasurePrefixes];

function durationMeasureLength(tokens: readonly Token[], at: number, headedCourse = false): number {
  return (headedCourse ? HEADED_COURSE_MEASURE_PREFIXES : DURATION_MEASURE_PREFIXES).find(words => words.every((word, i) =>
    tokens[at + i] !== undefined && normalizeTokenLower(tokens[at + i]) === word))?.length ?? 0;
}

/** "a maximum of" bounds a length of time only. The same words before a
 * medication amount belong to the dose limit, so no quantity reader shares them. */
function durationBoundAt(tokens: readonly Token[], at: number) {
  const article = tokens[at] && EVENT_OFFSET_ARTICLES.has(normalizeTokenLower(tokens[at]));
  const lead = article ? at + 1 : at;
  const bound = DURATION_BOUND_PREFIXES.find(({ words }) => words.every((word, i) =>
    tokens[lead + i] !== undefined && normalizeTokenLower(tokens[lead + i]) === word));
  return bound && { comparator: bound.comparator, end: lead + bound.words.length };
}

/** A Duration whose lead also owns measure words, as in "for a total of 7
 * days". Those words cannot be read separately as anything else. */
export function measuredDurationAt(tokens: readonly Token[], lead: number, limit = tokens.length): HpsgSign | undefined {
  return durationMeasureLength(tokens, lead + 1, true) || durationBoundAt(tokens, lead + 1)
    ? durationNominalAt(tokens, lead, limit) : undefined;
}

/** Article attachment belongs to the selected occurrence governor. */
function courseOccurrenceBoundStart(tokens: readonly Token[], lead: number): number {
  const start = lead + 1;
  return tokens[start] && EVENT_OFFSET_ARTICLES.has(normalizeTokenLower(tokens[start])) &&
    durationBoundAt(tokens, start) ? start + 1 : start;
}

/** A course total can use a cardinal from the Count inventory before
 * a registered medication unit, without broadening the scalar Dose lexicon. */
function statedCourseAmount(context: QuantityLexicalContext, at: number): boolean {
  if (medicationAmountAt(context, at)?.unit) return true;
  return quantityTokenAvailable(context, at) && exactCountCardinalValue(context.tokens[at]) !== undefined &&
    !!directDoseUnitAfter(context, at + 1)?.unit;
}

/** A lead selects an actual duration or occurrence daughter, not just
 * words that could start one. An unfilled head cannot suppress PRN. */
export function measuredCourseAt(context: QuantityLexicalContext, lead: number): boolean {
  if (measuredDurationAt(context.tokens, lead, context.limit)) return true;
  const measure = durationMeasureLength(context.tokens, lead + 1, true);
  if (measure && (markedCountNominalAt(context, lead) ||
      statedCourseAmount(context, lead + 1 + measure))) return true;
  const bound = durationBoundAt(context.tokens, lead + 1);
  if (!bound) return false;
  const start = courseOccurrenceBoundStart(context.tokens, lead);
  if (maximumOccurrenceAt(context, start)?.headStart === start) return true;
  // A measured amount after the bound is not a treatment duration or
  // a reason. Without a registered denominator leave it as authored text.
  return statedCourseAmount(context, bound.end);
}

/** The course's measured total is not the amount of one administration.
 * Both quantity consumers use the original registered measure and Amount. */
export function courseTotalAmountAt(context: QuantityLexicalContext, at: number): boolean {
  const tokens = context.tokens;
  for (const parts of HEADED_COURSE_MEASURE_PREFIXES) {
    const lead = at - parts.length - 1;
    if (lead < 0 || resolveActionRelationSurface(normalizeTokenLower(tokens[lead])) !== AdviceRelation.For) continue;
    let matches = true;
    for (let i = 0; i < parts.length; i++) if (normalizeTokenLower(tokens[lead + 1 + i]) !== parts[i]) {
      matches = false;
      break;
    }
    if (matches) return statedCourseAmount(context, at);
  }
  return false;
}

/** The registered elapsed governor selects this same complete duration NP
 * whether it qualifies an occurrence or its medication course. */
export function elapsedDurationNominalAt(tokens: readonly Token[], start: number, limit: number, lower: string) {
  return INFUSION_DURATION_LEADS.get(lower)?.unheaded ? durationNominalAt(tokens, start + 1, limit) : undefined;
}

export function durationNominalAt(
  tokens: readonly Token[],
  start: number,
  limit = tokens.length
): HpsgSign | undefined {
  const first = tokens[start];
  if (!first || start >= limit) return undefined;
  let head = start;
  let lower = normalizeTokenLower(first);
  // The same treatment-period restrictor can modify a bounded quantity
  // as well as an ordinal period. The duration head supplies its relation,
  // while the whole nominal retains the restrictor in its source.
  if (lexicalClasses.treatmentPeriodRestrictors.indexOf(lower) >= 0 && start + 1 < limit && tokens[start + 1]) {
    const bound = normalizeTokenLower(tokens[start + 1]);
    if (lexicalClasses.treatmentPeriodBoundLeads.indexOf(bound) >= 0 && DURATION_LEAD_TOKENS.has(bound)) {
      head++;
      lower = bound;
    }
  }
  // "จนครบ 7 วัน" completes a stated length; its words are one duration lead.
  const completion = DURATION_COMPLETION_LEADS.find(words => words.every((word, i) =>
    tokens[start + i] !== undefined && normalizeTokenLower(tokens[start + i]) === word));
  if (completion) {
    head = start + completion.length - 1;
    lower = "for";
  }
  const headed = DURATION_LEAD_TOKENS.has(lower);
  const marked = COUNT_MARKER_TOKENS.has(lower);
  const following = headed ? followingCourseDurationHeaderAt(tokens, head) : undefined;
  const make = (
    end: number, value: number | undefined, unit: FhirPeriodUnit | undefined,
    rule: string, score: number, maximum?: number, upper?: { value: number; unit: FhirPeriodUnit },
    pairedRange?: true, comparator?: HpsgScheduleFeature["durationComparator"]
  ): HpsgSign | undefined => {
    if (end > limit) return undefined;
    const schedule = buildDurationScheduleFeature(value, unit, maximum);
    if (!schedule) return undefined;
    if (comparator) schedule.durationComparator = comparator;
    if (upper && (upper.unit !== unit || pairedRange)) {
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
      } }, valence: { temporal: { durations: [{
        kind: "duration",
        sourceRange: { start: first.sourceStart, end: tokens[end - 1].sourceEnd },
        ...(headed || marked ? { introducer: lower,
          relation: resolveActionRelationSurface(lower, ["temporal"]) } : {}),
        ...(pairedRange ? { pairedRange } : {}),
        ...(following?.prospective ? { followsCourse: true } : {})
      }] } }, cont: { clauseKind: "administration" } },
      score
    });
  };
  const compactPrefixed = compactDurationParts(lower);
  if (compactPrefixed) return make(
    start + 1, compactPrefixed.value, courseDurationUnit(compactPrefixed.unitSurface),
    "hpsg.lex.schedule.duration.compactQuantity", 20
  );
  const compact = markedCompactCourse(lower);
  if (compact) return make(
    start + 1, compact.value, compact.unit,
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
  let cursor = head + (headed || marked ? 1 : 0);
  // "for a total of 7 days": the measure words belong to the Duration and
  // must not be left to read as an indication after "for".
  if (headed) cursor += durationMeasureLength(tokens, cursor, true);
  const stated = headed ? durationBoundAt(tokens, cursor) : undefined;
  if (stated) {
    const value = clinicalDurationAt({ tokens, limit }, stated.end, true, courseDurationUnit);
    return value && !value.comparator && !value.range && value.maximum === undefined
      ? make(value.end, value.value, value.unit, "hpsg.lex.schedule.duration.qualified",
          8 + value.end - start, undefined, undefined, undefined, stated.comparator)
      : undefined;
  }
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
  if (following?.implicitSingle) {
    const unit = tokens[following.valueIndex];
    return make(following.tokenEnd, 1,
      unit && courseDurationUnit(normalizeTokenLower(unit)),
      "hpsg.lex.schedule.duration.followingImplicitOne", 21);
  }
  if (following) cursor = following.valueIndex;
  const valueToken = tokens[cursor];
  if (!valueToken || cursor >= limit) return undefined;
  const valueWord = normalizeTokenLower(valueToken);
  const qualified = DOSE_COMPARATOR_PREFIXES.has(valueWord) || DOSE_COMPARATOR_SYMBOLS[valueWord[0]]
    ? clinicalDurationAt({ tokens, limit }, cursor, true, courseDurationUnit) : undefined;
  if (qualified?.comparator && !qualified.range) return make(
    qualified.end, qualified.value, qualified.unit,
    "hpsg.lex.schedule.duration.qualified", 8 + qualified.end - start,
    undefined, undefined, undefined, qualified.comparator
  );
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
      PAIRED_REPEATED_DURATION_RULE, 8 + complete.end - cursor, complete.maximum, complete.range.high, true);
  }
  const value = range?.low ?? (valueToken.kind === LexKind.Number ? valueToken.value :
    headed && COURSE_INITIAL_MODIFIERS.has(valueWord) ? 1 : FREQUENCY_NUMBER_WORDS[valueWord]);
  // Unheaded cardinal words are ambiguous dose modifiers. They need the same
  // duration/continuation license as in the ordinary course grammar.
  if (!headed && !marked && !hasModifier && !range && valueToken.kind !== LexKind.Number &&
      valueToken.kind !== LexKind.NumberRange) return undefined;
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

/** The number in an additional occurrence nominal belongs to its
 * count, not the inherited Amount. Require a complete adjacent cadence
 * and the same Repeat governor in either order. */
function additionalRepeatCountAt(
  context: QuantityLexicalContext, start: number, selectedRepeat: boolean
): { end: number; headed: boolean; value: number; additional: true } | undefined {
  const tokens = context.tokens;
  if (!quantityTokenAvailable(context, start + 2) || !quantityTokenAvailable(context, start + 1)) return;
  const article = INSTRUCTION_NOMINAL_ARTICLES.has(normalizeTokenLower(tokens[start])) &&
    OCCURRENCE_COUNT_MODIFIERS.has(normalizeTokenLower(tokens[start + 1]));
  const at = article ? start + 1 : start;
  if (article && !quantityTokenAvailable(context, at + 2) ||
      !OCCURRENCE_COUNT_WORDS.has(normalizeTokenLower(tokens[at + 2]))) return;
  const fronted = OCCURRENCE_COUNT_MODIFIERS.has(normalizeTokenLower(tokens[at]));
  if (!fronted && !OCCURRENCE_COUNT_MODIFIERS.has(normalizeTokenLower(tokens[at + 1]))) return;
  const value = exactCountCardinalValue(tokens[fronted ? at + 1 : at]);
  if (value === undefined) return;
  const end = at + 3;
  // The action lexicon already selected the governing Repeat. Its
  // direct Object can intervene. The caller checks the adjacent cadence.
  if (selectedRepeat) return { end, headed: true, value, additional: true };
  for (let i = start - 1; i >= 0; i--) {
    const token = tokens[i];
    const governor = resolveMedicationInstructionAction(normalizeTokenLower(token), context.options);
    if (!governor) continue;
    if (governor.semanticClass !== "repeat") return;
    // A complete stated Amount may intervene between Repeat and
    // the bound. A number inside an Object is not such a daughter.
    const measured = i + 1 < start && medicationAmountAt({ ...context, limit: start }, i + 1);
    const direct = measured && measured.unit && measured.end === start && acceptsElidedRepeatDose(governor);
    if (fronted && !acceptsElidedRepeatDose(governor)) return;
    if (i + 1 === start || direct) {
      if (closedCadenceNominalEnd(context, end) === undefined) return;
    } else {
      const from = measured && measured.unit && acceptsElidedRepeatDose(governor) ? measured.end : i + 1;
      if (closedCadenceNominalEnd({ ...context, limit: start }, from) !== start) return;
    }
    return { end, headed: true, value, additional: true };
  }
  return;
}

/** The marked occurrence quantity is shared by its sign and lexical valence.
 * A range remains unresolved; the caller that selects it owns consumption. */
export function markedCountNominalAt(context: QuantityLexicalContext, start: number, selectedRepeat = false): {
  end: number; headed: boolean; value?: number; unresolvedRange?: true; additional?: true;
} | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const lower = normalizeTokenLower(context.tokens[start]);
  const headed = DURATION_LEAD_TOKENS.has(lower);
  // "for a total of 14 doses" counts occurrences with the same measure words
  // that introduce a stated length.
  const measureStart = headed ? start + 1 : start;
  const measure = durationMeasureLength(context.tokens, measureStart);
  // A total that requires an occurrence noun cannot govern a bare
  // numeral, a medication amount or a recurring frequency.
  const total = lexicalClasses.occurrenceTotalHeads.indexOf(lower) >= 0 || !headed && measure > 0;
  if (!headed && !total && !COUNT_MARKER_TOKENS.has(lower)) return additionalRepeatCountAt(context, start, selectedRepeat);
  const article = headed && context.tokens[start + 1] &&
    EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[start + 1]));
  const valueIndex = measure ? measureStart + measure : start + (article ? 2 : 1);
  const valueToken = context.tokens[valueIndex];
  const value = frequencyCardinalValue(valueToken);
  const range = doseRangeNumberAt(context.tokens, valueIndex, context.limit ?? context.tokens.length, false);
  const numericEnd = range?.numericIndex ?? valueIndex;
  const possibleModifier = context.tokens[numericEnd + 1];
  const hasModifier = headed && possibleModifier &&
    OCCURRENCE_COUNT_MODIFIERS.has(normalizeTokenLower(possibleModifier));
  const nounIndex = numericEnd + (hasModifier ? 2 : 1);
  const noun = context.tokens[nounIndex];
  if (noun && mapIntervalUnit(normalizeTokenLower(noun))) return undefined;
  const occurrence = noun && quantityTokenAvailable(context, nounIndex) &&
    (OCCURRENCE_COUNT_WORDS.has(normalizeTokenLower(noun)) ||
     (noun.annotations?.wordClasses?.indexOf(TokenWordClass.CountKeyword) ?? -1) >= 0);
  if (total && (!occurrence || occurrenceCapPeriodAt(context, nounIndex + 1))) return undefined;
  if (range) return occurrence
    ? { end: numericEnd + (hasModifier ? 3 : 2), headed, unresolvedRange: true } : undefined;
  if (!valueToken || value === undefined || value <= 0 || !Number.isInteger(value) ||
      headed && !occurrence) return undefined;
  if (occurrence && hasModifier) return { end: valueIndex + 3, headed, value, additional: true };
  return { end: valueIndex + (occurrence ? 2 : 1), headed, value };
}

/** The registered maximum reading used by both the lexical daughter
 * and its outstanding recipient dependency. */
export function authoredOccurrenceMaximumAt(context: QuantityLexicalContext, start: number,
  lower = normalizeTokenLower(context.tokens[start]),
  relation = resolveActionRelationSurface(lower, ["temporal"])) {
  const at = relation === AdviceRelation.For ? courseOccurrenceBoundStart(context.tokens, start) : start;
  const surface = at === start ? lower : context.tokens[at] && normalizeTokenLower(context.tokens[at]);
  if (!surface || !(MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(surface) || context.tokens[at].distributivePeriod)) return;
  const head = maximumCountLeadAt(context, at, surface);
  const maximum = head && maximumOccurrenceAt(context, at, head);
  if (maximum?.headStart === at) return maximum;
}

/** Reads only the source dependencies of executable occurrence adjuncts.
 * Each occupied port can close once: exact/upper total or period cap.
 * The actual Schedule sign remains the only producer of numeric values. */
export function pendingOccurrenceExtent(context: HpsgClauseContext, first: number, extent: number,
  terminal?: (after: number) => boolean): boolean {
  let total = false, period = false, at = first;
  for (let token = context.tokens[at]; token && token.sourceStart < extent; token = context.tokens[at]) {
    // A list separator can connect two adjuncts; a sentence boundary
    // cannot make the later cap part of this lexical Action.
    if ((total || period) && token.kind === LexKind.Separator && LIST_SEPARATORS.has(normalizeTokenLower(token))) at++;
    if (!quantityTokenAvailable(context, at) || context.clinicalCache.maximumRangeTokenIndices?.has(context.tokens[at].index))
      return false;
    const maximum = authoredOccurrenceMaximumAt(context, at);
    let next: number;
    if (maximum?.period) {
      if (period || !executableOccurrencePeriod(maximum.period)) return false;
      period = true;
      next = maximum.headStart + maximum.tokens.length;
    } else {
      if (total) return false;
      total = true;
      if (maximum) next = maximum.headStart + maximum.tokens.length;
      else {
        const count = markedCountNominalAt(context, at);
        if (!count?.headed || count.value === undefined || count.additional) return false;
        next = count.end;
      }
    }
    const end = context.tokens[next - 1]?.sourceEnd;
    if (end === extent) return true;
    if (end === undefined || end > extent) return false;
    if (!maximum && total && !period && terminal?.(next)) return true;
    at = next;
  }
  return false;
}

/** The exact original Count constituent, shared by the standalone
 * schedule producer and a procedure selecting it after its calendar. */
export function authoredMarkedOccurrenceAt(context: HpsgClauseContext, start: number) {
  const marked = markedCountNominalAt(context, start);
  const tokens = marked && tokensAvailable(context, start, marked.end - start);
  if (!marked || !tokens) return;
  const span = rangeFromTokens(tokens)!;
  const value = marked.unresolvedRange ? {} : { count: marked.value };
  const argument: AdviceArgument = { role: AdviceArgumentRole.Time, authoredPhrase: true,
    text: context.state.input.slice(span.start, span.end), span };
  const noun = normalizeTokenLower(tokens[tokens.length - 1]);
  const wording = marked.additional ? "additional" as const :
    OCCURRENCE_COUNT_WORDS.has(noun) && !FREQUENCY_TIMES_WORDS.has(noun) ? "bounded" as const : undefined;
  return { marked, tokens, constraint: { sourceRange: span, value, argument }, wording };
}

export function countAndDurationRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.limit", (context, start) => {
    const token = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    // An IN-period selected by a maximum cannot also delay treatment.
    if (!token || context.clinicalCache.maximumRangeTokenIndices?.has(token.index)) {
      return [];
    }
    const lower = normalizeTokenLower(token);
    const signs: HpsgSign[] = [];
    const nextDay = nextDayScheduleSign(context, start);
    if (nextDay) return [nextDay];
    const relativePeriod = treatmentRelativePeriodSign(context, start);
    if (relativePeriod) return [relativePeriod];
    const ordinalPeriodStage = ordinalPeriodStageHeaderAt(context.tokens, start);
    // A prefixed relative period is one larger licensed schedule daughter:
    // "from week 2" / "ในสัปดาห์ที่ 2" must not be reduced to the
    // unanchored "week 2" header with its treatment onset discarded.
    const prefixedRelativePeriod = ordinalPeriodStage && (
      start > 0 && treatmentRelativePeriodStartAt(context.tokens, start - 1)
        ?.tokenEnd === ordinalPeriodStage.tokenEnd ||
      start > 1 && treatmentRelativePeriodStartAt(context.tokens, start - 2)
        ?.tokenEnd === ordinalPeriodStage.tokenEnd
    );
    // A weekly label is licensed on its own. Observing the registered series
    // first lets a connector-less final stage keep its own measured command.
    const weekStage = ordinalPeriodStage?.unit === FhirPeriodUnit.Week;
    if (weekStage && stageIsFinalPhase(context)) inPeriodSeries(context, start);
    if (ordinalPeriodStage && !prefixedRelativePeriod &&
        (weekStage || inPeriodSeries(context, start)) &&
        ordinalPeriodStage.tokenEnd <= context.limit) {
      const members = context.tokens.slice(start, ordinalPeriodStage.tokenEnd);
      if (members.every(member => !context.state.consumed.has(member.index))) {
        const { ordinal, openEnded, unit } = ordinalPeriodStage;
        const sourceRange = { start: ordinalPeriodStage.start, end: ordinalPeriodStage.end };
        return [lexicalSign({
          type: "schedule-sign",
          rule: unit === FhirPeriodUnit.Week ? "hpsg.lex.schedule.ordinalWeekStage.header" : "hpsg.lex.schedule.ordinalDayStage.header",
          tokens: members,
          // An explicit onward marker supplies its own origin, even
          // outside a series of consecutively labelled periods.
          synsem: { head: { schedule: { sourceRanges: [sourceRange],
              ...(openEnded ? { phaseStartReference: "treatment-day-start" as const,
                treatmentStartOffsetDays: (ordinal - 1) * (unit === FhirPeriodUnit.Week ? 7 : 1) } : {}) } },
            valence: { temporal: { periodHeader: { unit, ordinal, openEnded, sourceRange } } },
            cont: { clauseKind: "administration" } },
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
    // A local elapsed onset followed by a delimiter can still receive
    // the same Method's separately licensed runtime. Keep the original
    // Course candidate as well; native binding selects the real owner.
    const priorIntervalEnd = courseDuration && context.tokens[start - 1]?.original === ","
      ? context.tokens[start - 2] : undefined;
    const priorMethod = priorIntervalEnd && selectedActionValenceAt(context, priorIntervalEnd.sourceStart, priorIntervalEnd.sourceEnd);
    const afterElapsedOnset = priorIntervalEnd && priorMethod?.frame.args.some(argument => {
      const range = argument.span;
      if (argument.role !== AdviceArgumentRole.Duration || !range ||
          range.end !== priorIntervalEnd.sourceEnd || !argument.quantity ||
          argument.quantity.range || argument.quantity.comparator) return false;
      const first = exactSourceTokenIndex(context.tokens, "starts", range.start);
      const governor = first > 0 ? context.tokens[first - 1] : undefined;
      const relation = governor && resolveActionRelationSurface(normalizeTokenLower(governor), ["temporal"]);
      return relation === AdviceRelation.In && (!argument.relation || argument.relation === relation);
    });
    const elapsed = durationRelation && (!courseDuration || afterElapsedOnset)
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
        return courseDuration ? [sign, courseDuration] : [sign];
      }
    }
    if (relativeInterval) return [relativeInterval];
    // The shared duration NP supplies one lexical meaning. Clinical scope is
    // decided here for an administration and by the cycle construction for a
    // rest interval; neither consumer maintains its own duration interpreter.
    if (precedingLeadingRelativeAdministrationInterval(context, start)) return signs;
    // An elapsed head can select its complete duration daughter before an
    // omitted administration method is supplied by the regimen construction.
    // Its relation is retained here, never recovered from earlier tokens later.
    const elapsedNominal = elapsedDurationNominalAt(context.tokens, start, context.limit, lower);
    const elapsedComplement = elapsedNominal && lexicalSign({
      type: "schedule-sign", rule: "hpsg.cx.schedule.elapsed-duration-complement",
      tokens: [token, ...elapsedNominal.tokens],
      synsem: { head: { schedule: {
        ...elapsedNominal.synsem.head.schedule,
        sourceRanges: [{ start: token.sourceStart,
          end: elapsedNominal.tokens[elapsedNominal.tokens.length - 1].sourceEnd }]
      } }, valence: { temporal: { durations: [{
        ...elapsedNominal.synsem.valence.temporal!.durations![0],
        introducer: lower, relation: durationRelation,
        sourceRange: { start: token.sourceStart,
          end: elapsedNominal.tokens[elapsedNominal.tokens.length - 1].sourceEnd }
      }] } }, cont: { clauseKind: "administration" } },
      score: elapsedNominal.score + 4
    });
    const duration = courseDuration ?? elapsedComplement ??
      durationNominalAt(context.tokens, start, context.limit);
    if (duration) {
      if (coordinatedTimedDuration(context, start)) return [];
      const previous = context.tokens[start - 1];
      // A compact numeric range is as unheaded as two separate
      // endpoints. Its interval governor still owns the measure.
      const bare = token.kind === LexKind.Number || token.kind === LexKind.NumberRange ||
        RANGE_HEAD_CONNECTORS.has(lower);
      const intervalOwned = bare && previous &&
        (EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(previous)) ||
         RANGE_CONNECTORS.has(normalizeTokenLower(previous)));
      const activityOwned = bare && semanticActivityWindowAt(context, duration.span.end, true);
      // The exact measure daughter immediately before a relative event head
      // belongs to that head's valence. It cannot simultaneously close a course
      // while the event is selected without its authored offset.
      const measure = !courseDuration && !elapsedComplement ? eventOffsetQuantityAt(context, start) : undefined;
      const measuredEventHead = measure?.next === duration.span.end &&
        eventConstituentLexicalRule().match(context, duration.span.end).some(sign => {
          const syntax = sign.synsem.cont.eventSyntax;
          return syntax?.kind === "head" && syntax.heads.some(head =>
            head.relation === "before" || head.relation === "after");
        });
      // An After head can instead introduce its own complete interval.
      // In that reading the preceding measure remains available to the
      // course. Keep the Event with its original offset in competition.
      let independentInterval = false;
      if (measuredEventHead) {
        const next = duration.span.end;
        const window = pendingClockRange(context, next);
        if (window && !intervalOwned && !activityOwned && !medicationAmountAt(context, start))
          return [unresolvedClockRange(context, start, window)];
        const own = clinicalDurationAt(context, next + 1, true);
        if (own && own.maximum === undefined && !own.comparator) {
          const relation = normalizeTokenLower(context.tokens[next]);
          independentInterval = relation === AdviceRelation.After &&
            !!relativeAdministrationIntervalSign(context, next, relation, own)?.synsem.valence.relativeInterval;
        }
      }
      // A second local clock preceded by a bare elapsed quantity
      // cannot turn that quantity into the first clock's course.
      if (bare && previous && coordinationConnectorKind(normalizeTokenLower(previous)) === "conjunction" &&
          duration.span.end < context.limit && !medicationAmountAt(context, start)) {
        const first = precedingMedicationAmountEnd(context, start - 1);
        if (first !== undefined && first < start - 1) {
          const amount = context.tokens[first - 1];
          const clocks = timeOfDayRule();
          if (selectedActionValenceAt(context, amount.sourceStart, amount.sourceEnd)?.attachmentClass !== "procedure" &&
              clocks.match(context, first).some(t => t.span.end === start - 1 && t.synsem.valence.temporal?.clocks?.length) &&
              (clocks.match(context, duration.span.end).some(t => t.span.start === duration.span.end &&
                t.synsem.valence.temporal?.clocks?.length) ||
               eventTimingPhraseRule().match(context, duration.span.end).some(t =>
                 t.span.start === duration.span.end && t.synsem.head.schedule?.when?.length))) return [];
        }
      }
      // A bounded temporal nominal is not a course merely because its event
      // complement is unregistered. Its source remains available as advice.
      const boundedNominalOwned = bare && previous &&
        DURATION_ARGUMENT_LEAD_TOKENS.has(normalizeTokenLower(previous)) &&
        !DURATION_LEAD_TOKENS.has(normalizeTokenLower(previous));
      if (!intervalOwned && !activityOwned && (!measuredEventHead || independentInterval) && !boundedNominalOwned &&
          duration.tokens.every(member => !context.state.consumed.has(member.index))) {
        // The headed duration licenses both its measure and its attachment.
        if (courseDuration && duration.tokens.length === 3 && duration.tokens[1].kind === LexKind.Number &&
            duration.synsem.head.schedule?.durationMax === undefined) duration.ownedScheduleDaughterStart = start + 1;
        return [duration];
      }
    }
    // The existing FOR relation selects a complete bounded occurrence count,
    // just as it selects an exact count below. Its marker cannot become PRN.
    // "for a maximum of 14 doses": the article belongs to the bound's lead.
    const maximum = authoredOccurrenceMaximumAt(context, start, lower, durationRelation);
    if (maximum) {
      const { tokens: maximumTokens, headStart: maximumStart, count: countValue, period } = maximum;
      const matched = maximumStart === start ? maximumTokens
        : [...context.tokens.slice(start, maximumStart), ...maximumTokens];
      const sourceRange = rangeFromTokens(matched)!;
      const argument: AdviceArgument = { role: AdviceArgumentRole.Time, authoredPhrase: true,
        text: context.state.input.slice(sourceRange.start, sourceRange.end), span: sourceRange };
      const scheduledPeriod = period && executableOccurrencePeriod(period);
      if (period && !scheduledPeriod) {
        // Elapsed-unit occurrence caps use the existing rolling ledger. Dayparts
        // and rolling civil periods remain complete authored instructions.
        const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
        for (const token of matched) owned.add(token.index);
        return [authoredMaximumConstraint(context, matched, false, {
          count: countValue, scope: "administration" in period ? "administration" : "period"
        })];
      }
      if (scheduledPeriod) {
        signs.push(lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.occurrenceCap.maximum",
          tokens: matched,
          synsem: {
            head: {
              schedule: {
                sourceRanges: [sourceRange],
                occurrenceCap: {
                  max: countValue,
                  period: scheduledPeriod.period,
                  periodUnit: scheduledPeriod.periodUnit
                }
              }
            },
            valence: { temporal: { constraints: [{ sourceRange, argument, occurrenceScope: maximum.occurrenceScope,
              value: { occurrenceCap: { max: countValue, period: scheduledPeriod.period, periodUnit: scheduledPeriod.periodUnit } } }] } },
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
          head: { schedule: { countMax: countValue, sourceRanges: [sourceRange] } },
          valence: { temporal: { constraints: [{ sourceRange, value: { countMax: countValue },
            occurrenceScope: maximum.occurrenceScope, argument }] } },
          cont: { clauseKind: "administration" }
        },
        score: 18 + matched.length
      }));
      return signs;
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
    const authoredOccurrence = authoredMarkedOccurrenceAt(context, start);
    if (authoredOccurrence) {
      const { marked, tokens: matched, constraint } = authoredOccurrence;
      // This complete count owns its occurrence quantity; neither a range
      // nor its separated endpoint can also seed a medication amount.
      const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
      for (const member of matched) owned.add(member.index);
      const { sourceRange, value: count } = constraint;
      const occurrence = lexicalSign({
        type: "schedule-sign",
        rule: marked.unresolvedRange ? "hpsg.lex.schedule.count.unresolvedRange"
          : marked.headed ? "hpsg.lex.schedule.count.for" : "hpsg.lex.schedule.count.marked",
        tokens: matched,
        ...(marked.unresolvedRange ? { consumedTokenIndices: [] } : {}),
        synsem: {
          head: { schedule: marked.unresolvedRange ? { attachmentClass: "administration", sourceRanges: [sourceRange] } : count },
          valence: { temporal: { constraints: [constraint] } },
          cont: { clauseKind: "administration" }
        },
        score: marked.unresolvedRange ? matched.length : marked.headed ? 22 : 8
      });
      signs.push(occurrence);
      // An exact occurrence noun can select an upper bound on its course.
      // Keep its count independent of the clipping horizon. A continuing
      // measure remains available to its Event or Activity complement.
      if (marked.headed && marked.value !== undefined && quantityTokenAvailable(context, marked.end)) {
        const lead = context.tokens[marked.end], introducer = normalizeTokenLower(lead);
        const relation = resolveActionRelationSurface(introducer, ["temporal"]);
        const nominal = relation === AdviceRelation.Within
          ? durationNominalAt(context.tokens, marked.end + 1, context.limit) : undefined;
        const schedule = nominal?.synsem.head.schedule, duration = nominal?.synsem.valence.temporal?.durations?.[0];
        if (nominal && schedule && duration && !duration.introducer && !duration.followsCourse &&
            !schedule.durationComparator && schedule.durationMax === undefined &&
            (nominal.span.end === context.limit ||
              INSTRUCTION_LEADING_SEPARATORS.has(normalizeTokenLower(context.tokens[nominal.span.end]))) &&
            nominal.tokens.every(member => !context.state.consumed.has(member.index))) {
          const bound = { start: lead.sourceStart, end: duration.sourceRange.end };
          signs.push(lexicalSign({
            type: "schedule-sign", rule: "hpsg.lex.schedule.count.courseBound",
            tokens: [...matched, lead, ...nominal.tokens],
            synsem: {
              head: { schedule: { ...schedule, count: marked.value, durationComparator: "<=",
                sourceRanges: [sourceRange, bound] } },
              valence: { temporal: { constraints: occurrence.synsem.valence.temporal!.constraints,
                durations: [{ ...duration, relation, introducer, sourceRange: bound }] } },
              cont: { clauseKind: "administration" }
            },
            score: occurrence.score + nominal.score + 4
          }));
        }
      }
    }
    return signs;
  });
}

export const CLOCK_WINDOW_HEADS = new Set(lexicalClasses.clockWindowFrames.map(frame => frame[0]));

export function timedQuantitySeparator(surface: string): boolean {
  return /^[-–—]$/u.test(surface) || LIST_SEPARATORS.has(surface) ||
    coordinationConnectorKind(surface) === "conjunction";
}

/** A list delimiter after a complete lexical Clock. */
function followsClockSeparator(context: HpsgClauseContext, index: number): boolean {
  const tokens = context.tokens;
  if (index < 2 || !quantityTokenAvailable(context, index - 1)) return false;
  const prior = tokens[index - 2];
  if (prior.kind !== LexKind.TimeLike && prior.kind !== LexKind.Number &&
      (index < 3 || tokens[index - 3].kind !== LexKind.TimeLike && tokens[index - 3].kind !== LexKind.Number)) return false;
  if (!timedQuantitySeparator(normalizeTokenLower(tokens[index - 1]))) return false;
  return !!parseClockToken(tokens[index - 2]) || index > 2 &&
    parseClockToken(tokens[index - 3], tokens[index - 2])?.tokens.length === 2;
}

/** A governed clock closes the lexical elapsed qualifier without
 * making the qualifier itself a dosage or a treatment course. */
export function elapsedQualifierClockEnd(context: QuantityLexicalContext, lead: number): number | undefined {
  const { tokens, limit = tokens.length } = context;
  if (lead + 1 >= limit || !quantityTokenAvailable(context, lead)) return;
  const word = normalizeTokenLower(tokens[lead]), relation = resolveActionRelationSurface(word, ["temporal"]);
  if (!CLOCK_LEAD_TOKENS.has(word) && relation !== AdviceRelation.After && relation !== AdviceRelation.Before) return;
  const clock = parseClockAt(tokens, lead + 1, limit, context.state?.consumed);
  return clock ? lead + 1 + clock.tokens.length : undefined;
}

/** An elapsed measure with a governed clock is one qualifier. A bare
 * decimal in that Duration cannot supply a Clock, another medication
 * Amount, or a course length for the preceding administration. */
export function coordinatedTimedDuration(context: HpsgClauseContext, index: number): boolean {
  if (index + 1 >= context.limit || !followsClockSeparator(context, index)) return false;
  const duration = clinicalDurationAt(context, index, true);
  if (!duration || medicationAmountAt(context, index) || EVENT_TIMING_TOKENS[duration.unitSurface!]) return false;
  const lead = duration.end < context.limit ? normalizeTokenLower(context.tokens[duration.end]) : undefined;
  if (lead === undefined || isPunctuation(lead)) {
    // A complete bare decimal duration cannot be detached as a clock
    // with an orphaned unit. Explicit clock suffixes retain their reading.
    const clock = parseClockAt(context.tokens, index, context.limit, context.state.consumed);
    if (clock?.tokens.length !== 1 || context.tokens[index].kind !== LexKind.Number) return false;
  } else if (elapsedQualifierClockEnd(context, duration.end) === undefined) return false;
  const end = precedingMedicationAmountEnd(context, index - 1);
  if (end === undefined) return false;
  const owner = context.tokens[end - 1];
  return selectedActionValenceAt(context, owner.sourceStart, owner.sourceEnd)?.attachmentClass !== "procedure";
}

/** A number with an unresolved nominal and its own governed Clock
 * cannot take a unit from a previous timed dose. The unresolved Amount retains
 * a provisional Clock. A standalone number can still elide
 * the unit, and a known unit or registered modifier has its own grammar. */
export function unresolvedTimedMeasureEnd(context: HpsgClauseContext, index: number): number | undefined {
  const tokens = context.tokens;
  if (index < 2 || index + 3 >= context.limit || tokens[index]?.kind !== LexKind.Number ||
      !CLOCK_LEAD_TOKENS.has(normalizeTokenLower(tokens[index + 2]))) return;
  if (!followsClockSeparator(context, index)) return;
  const clock = parseClockAt(tokens, index + 3, context.limit, context.state.consumed);
  if (!clock || medicationAmountAt(context, index) || !quantityTokenAvailable(context, index + 1) ||
      !quantityTokenAvailable(context, index + 2)) return;
  const word = tokens[index + 1];
  if (clinicalDurationAt(context, index, true) || !opaqueNominalWord(context, index + 1) ||
      resolveMedicationInstructionConcept(word.original, context.options) ||
      resolveRegisteredAdditionalInstruction(word.original, { start: word.sourceStart, end: word.sourceEnd }, undefined)) return;
  if (precedingMedicationAmountEnd(context, index - 1) === undefined) return;
  return index + 2;
}

type ClockConnector = { token: Token; coordination: "conjunction" | "disjunction" };
const nativeClockChoices = new WeakMap<NonNullable<HpsgScheduleFeature["eventAlternatives"]>, TextRange>();

export function selectedClockChoiceRange(alternatives: HpsgScheduleFeature["eventAlternatives"]): TextRange | undefined {
  return alternatives && nativeClockChoices.get(alternatives);
}


/** A lexical choice can fill a single Action argument only while its full
 * schedule consists of that exact original alternative vector. */
export function closedClockChoiceOperand(schedule?: HpsgScheduleFeature) {
  const span = selectedClockChoiceRange(schedule?.eventAlternatives);
  if (!span || !schedule || schedule.sourceRanges?.length !== 1 ||
      schedule.sourceRanges[0].start !== span.start || schedule.sourceRanges[0].end !== span.end) return;
  for (const key in schedule) if (key !== "eventAlternatives" && key !== "sourceRanges" && key !== "attachmentClass" &&
      schedule[key as keyof typeof schedule] !== undefined) return;
  return span;
}

// List daughters with different starts can share the same connector
// suffix. The lexical token, its selected role and the entire following
// proof identify one link. A shorter prefix may stop at this same token.
interface ConnectorProof {
  leaf: EvidenceLeaf;
  tails?: WeakMap<EvidenceSource, EvidenceHistory>;
}
const connectorProofs = new WeakMap<Token, Partial<Record<ClockConnector["coordination"], ConnectorProof>>>();
const noTail: HpsgSign["evidence"] = [];

function prependConnector(token: Token, coordination: ClockConnector["coordination"],
  following?: EvidenceSource): EvidenceSource {
  let roles = connectorProofs.get(token);
  if (!roles) connectorProofs.set(token, roles = {});
  const row = roles[coordination] ??= { leaf: new EvidenceLeaf([{
    rule: "hpsg.lex.connector", lexicalCategory: "connector", coordination, tokenIndices: [token.index]
  }]) };
  if (!following) return row.leaf;
  const tails = row.tails ??= new WeakMap();
  let proof = tails.get(following);
  if (!proof) tails.set(following, proof = new EvidenceHistory(row.leaf, following, noTail));
  return proof;
}

function clockListSign(
  consumed: Token[], timeOfDay: string[], clockArguments: AdviceArgument[] | undefined,
  clockConnectors?: ClockConnector[]
): HpsgSign {
  let isChoice = !!clockConnectors?.length && clockConnectors.length === timeOfDay.length - 1;
  let connectors: EvidenceSource | undefined;
  let coordinationRanges: Array<TextRange & Pick<ClockConnector, "coordination">> | undefined;
  if (clockConnectors) {
    coordinationRanges = new Array(clockConnectors.length);
    for (let i = clockConnectors.length - 1; i >= 0; i--) {
      const { token, coordination } = clockConnectors[i];
      if (coordination !== "disjunction") isChoice = false;
      coordinationRanges[i] = { start: token.sourceStart, end: token.sourceEnd, coordination };
      connectors = prependConnector(token, coordination, connectors);
    }
  }
  let schedule: HpsgScheduleFeature = { timeOfDay };
  if (isChoice) {
    const alternatives: NonNullable<HpsgScheduleFeature["eventAlternatives"]> = [];
    for (let i = 0; i < timeOfDay.length; i++) {
      const span = clockArguments?.[i]?.span;
      alternatives.push({ timeOfDay: [timeOfDay[i]], sourceRanges: span ? [span] : undefined });
    }
    nativeClockChoices.set(alternatives, { start: consumed[0].sourceStart,
      end: consumed[consumed.length - 1].sourceEnd });
    schedule = { eventAlternatives: alternatives };
  }
  const sign = lexicalSign({
    type: "schedule-sign",
    rule: "hpsg.lex.schedule.timeOfDay",
    tokens: consumed,
    synsem: {
      head: { schedule },
      valence: { temporal: {
        ...(coordinationRanges ? { coordinationRanges } : {}),
        clocks: [{ values: timeOfDay, arguments: clockArguments,
          sourceRange: { start: consumed[0].sourceStart, end: consumed[consumed.length - 1].sourceEnd } }] } },
      cont: { clauseKind: "administration" }
    },
    score: 10 + timeOfDay.length
  });
  if (!connectors) return sign;
  const history = new EvidenceHistory(sign, connectors, noTail);
  // Retain the lexical sign and expose its ordered array on demand.
  Object.defineProperty(sign, "evidence", { get: () => history.read() });
  return history.attach(sign);
}

function clockWindowSign(tokens: Token[], left: { value: string; tokens: Token[] }, right: { value: string; tokens: Token[] }) {
  const clockWindow = { start: left.value, end: right.value, endInclusive: true };
  const sourceRange = rangeFromTokens(tokens)!;
  return lexicalSign({
    type: "schedule-sign", rule: "hpsg.lex.schedule.clockWindow", tokens,
    synsem: {
      head: { schedule: { clockWindow } },
      valence: { temporal: { constraints: [{ sourceRange, value: { clockWindow } }] } },
      cont: { clauseKind: "administration" }
    }, score: 26 + left.tokens.length + right.tokens.length
  });
}

/** A complete but invalid temporal expression has a syntactic owner.
 * Its time stays unresolved so the adjacent dose cannot donate a clock. */
function unresolvedClockSign(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const owned = unresolvedGovernedClockPoint(context, start, context.state.input);
  if (!owned) return;
  const tokens = context.tokens.slice(start, owned.end);
  return lexicalSign({
    type: "schedule-sign", rule: "hpsg.lex.schedule.unresolvedClock", tokens,
    synsem: {
      head: { schedule: { unresolvedClock: rangeFromTokens(tokens)! } },
      valence: {}, cont: { clauseKind: "administration" }
    }, score: 10
  });
}

export function pendingClockRange(context: HpsgClauseContext, start: number): number | undefined {
  const end = incompleteClockRangeAt(context, start);
  if (!end) return;
  for (let i = start; i < end; i++) {
    const index = context.tokens[i].index;
    if (context.clinicalCache.quantityTokenIndices?.has(index) ||
        context.clinicalCache.unlicensedRateTokenIndices?.has(index)) return;
  }
  return end;
}

/** The numeral is the final operand, not an independent dose or point. */
export function pendingClockEndpoint(context: HpsgClauseContext, start: number): boolean {
  // The governor of a framed interval also owns its opening operand.
  if (start > 0 && CLOCK_WINDOW_HEADS.has(normalizeTokenLower(context.tokens[start - 1])) &&
      pendingClockRange(context, start - 1) === start + 3) return true;
  if (start < 2) return false;
  const join = normalizeTokenLower(context.tokens[start - 1]);
  if (!RANGE_CONNECTORS.has(join) && !fixedLexicalClockWindowFrames.some(([, link]) => join === link)) return false;
  const left = clockOperandStartBefore(context.tokens, start - 1, context.state.consumed);
  if (left) {
    const end = pendingClockRange(context, left - 1);
    if (end && end > start) return true;
  }
  if (pendingClockRange(context, start - 2) === start + 2) return true;
  if (context.tokens[start - 2].kind === LexKind.TimeLike)
    return pendingClockRange(context, start - 2) === start + 1;
  return pendingClockRange(context, start - 3) === start + 1;
}

function unresolvedClockRange(context: HpsgClauseContext, start: number, end: number): HpsgSign {
  const tokens = context.tokens.slice(start, end);
  const span = rangeFromTokens(tokens)!;
  const text = context.state.input.slice(span.start, span.end);
  return lexicalSign({
    type: "schedule-sign", rule: "hpsg.lex.schedule.unresolvedClock", tokens,
    synsem: {
      head: { schedule: { unresolvedClock: span } },
      valence: { instructions: [{ text, attachment: "administration" }] },
      cont: { clauseKind: "administration" }
    }
  });
}

export function timeOfDayRule(allowJuxtaposed = false): HpsgLexicalRule<HpsgClauseContext> {
  const terminal = new WeakMap<HpsgClauseContext, HpsgSign | null>();
  function match(context: HpsgClauseContext, start: number, allowClosedChoice: boolean): HpsgSign[] {
    const windowHead = context.tokens[start];
    if (windowHead && context.clinicalCache.quantityTokenIndices?.has(windowHead.index)) return [];
    const windowHeadLower = windowHead ? normalizeTokenLower(windowHead) : "";
    if (windowHead && (windowHead.kind === LexKind.Number || windowHead.kind === LexKind.TimeLike ||
        CLOCK_LEAD_TOKENS.has(windowHeadLower) ||
        CLOCK_WINDOW_HEADS.has(windowHeadLower))) {
      if (windowHead.kind === LexKind.Number || windowHead.kind === LexKind.TimeLike) {
        const prior = context.tokens[start - 1];
        const relation = prior && resolveActionRelationSurface(normalizeTokenLower(prior));
        if (relation === AdviceRelation.Before || relation === AdviceRelation.After) {
          const end = pendingClockRange(context, start - 1);
          if (end) return [unresolvedClockRange(context, start - 1, end)];
        }
        if (pendingClockEndpoint(context, start)) return [];
      }
      const end = pendingClockRange(context, start);
      if (end) {
        const previous = context.tokens[start - 1];
        if (previous && (CLOCK_WINDOW_HEADS.has(normalizeTokenLower(previous)) ||
            CLOCK_LEAD_TOKENS.has(normalizeTokenLower(previous))) && pendingClockRange(context, start - 1) === end)
          return [];
        return [unresolvedClockRange(context, start, end)];
      }
    }
    if (windowHead && CLOCK_WINDOW_HEADS.has(windowHeadLower)) {
      const window = framedClockRangeAt(context.tokens, start, context.limit);
      if (window) return [clockWindowSign(context.tokens.slice(start, window.end), window.left, window.right)];
    }
    let cursor = start;
    const consumed: Token[] = [];
    // A leading coordinator belongs to the phrase grammar. The clock list
    // below owns only separators between its actual clock daughters.
    const lead = context.tokens[cursor];
    if (!lead || context.state.consumed.has(lead.index)) {
      return [];
    }
    const leadLower = normalizeTokenLower(lead);
    if (CLOCK_LEAD_TOKENS.has(leadLower)) {
      consumed.push(lead);
      cursor += 1;
    } else {
      // The shared approximation lexeme selects a complete clock daughter;
      // a medication quantity still retains its independently typed source.
      const approximation = doseComparatorPrefixAt(context.tokens, cursor, context.limit, leadLower);
      if (approximation?.comparator === "~") {
        consumed.push(...context.tokens.slice(cursor, approximation.numericIndex));
        cursor = approximation.numericIndex;
      }
    }

    const timeOfDay: string[] = [];
    let clockArguments: AdviceArgument[] | undefined;
    let clockConnectors: ClockConnector[] | undefined;
    const clockRelation = CLOCK_LEAD_TOKENS.has(leadLower)
      ? resolveActionRelationSurface(leadLower) : undefined;
    let pendingSeparator: Token | undefined;
    let initialClock: HpsgSign | undefined;
    let choiceRun = false;
    let prefixes: HpsgSign[] | undefined;
    while (cursor < context.limit) {
      const token = context.tokens[cursor];
      // Complete medication quantities own their numeric daughters, even after
      // AT. A clock cannot detach an endpoint from their typed quantity span.
      if (!token || context.state.consumed.has(token.index) ||
          context.clinicalCache.quantityTokenIndices?.has(token.index) ||
          context.clinicalCache.unlicensedRateTokenIndices?.has(token.index)) {
        break;
      }
      const parsed = parseClockAt(context.tokens, cursor, context.limit, context.state.consumed) ??
        (cursor === start && !context.options?.eventClock?.[EventTiming.Noon]
          ? relativeNoonAt(context.tokens, cursor, context.limit, context.state.consumed) : undefined);
      if (!parsed) {
        if (cursor === start + 1 && CLOCK_LEAD_TOKENS.has(leadLower)) {
          const unresolved = unresolvedClockSign(context, start);
          if (unresolved) return [unresolved];
        }
        break;
      }
      // Two complete clock daughters and a range connector license the
      // interval with or without AT. Keep the independent point daughter
      // live as well. Neither endpoint can come from another dose.
      if (cursor === start || cursor === start + 1 && CLOCK_LEAD_TOKENS.has(leadLower)) {
        const range = clockRangeAt(context.tokens, cursor, context.limit, context.state.consumed, parsed);
        if (range && range.right.tokens.every(part => !context.clinicalCache.quantityTokenIndices?.has(part.index) &&
            !context.clinicalCache.unlicensedRateTokenIndices?.has(part.index) && !context.state.consumed.has(part.index)))
          (prefixes ??= []).push(clockWindowSign(context.tokens.slice(start, range.end), range.left, range.right));
      }
      // A bare decimal followed by its own dose unit begins another
      // Amount, even beside a clock list. A local clock lead, suffix
      // or meridiem already supplies the explicit Time reading.
      if (token.kind === LexKind.Number && parsed.tokens.length === 1 &&
          (timeOfDay.length || !consumed.length)) {
        if (medicationAmountAt(context, cursor)?.unit || unresolvedTimedMeasureEnd(context, cursor) !== undefined) break;
        // A complete elapsed measure keeps its numeral. A later
        // governor may select the measure, but never its unit alone.
        const duration = clinicalDurationAt(context, cursor, true);
        if (duration && !EVENT_TIMING_TOKENS[duration.unitSurface!]) break;
      }
      // The lexical relation and clock retain their source as one daughter.
      // Its actual selected action mother determines local or dose timing.
      // AT can introduce the clock within a relative complement.
      // Preserve the governing relation together with that entire point.
      const introduced = cursor === start + 1 && clockRelation === AdviceRelation.On;
      const governor = context.tokens[(introduced ? start : cursor) - 1];
      const relative = governor && resolveActionRelationSurface(normalizeTokenLower(governor));
      if (relative === AdviceRelation.Before || relative === AdviceRelation.After) {
        if (cursor !== start && !introduced || context.state.consumed.has(governor.index)) break;
        const argument = clockTimeArgument(parsed.tokens, 0, parsed.tokens.length, context.state.input, parsed.value);
        argument.relation = relative;
        argument.span = { start: parsed.tokens[0].sourceStart,
          end: parsed.tokens[0].sourceStart + argument.text.length };
        return [lexicalSign({
          type: "schedule-sign",
          rule: "hpsg.lex.schedule.relativeClock",
          tokens: [governor, ...consumed, ...parsed.tokens],
          synsem: {
            head: { schedule: { timeOfDay: [parsed.value] } },
            valence: { temporal: { clocks: [{ values: [parsed.value], relation: relative, arguments: [argument],
              sourceRange: { start: governor.sourceStart,
                end: parsed.tokens[parsed.tokens.length - 1].sourceEnd } }] } },
            cont: { clauseKind: "administration" }
          },
          score: 11
        })];
      }
      // A compact coordinator also licenses the complete preceding clock
      // daughter. Its selected mother decides between a list and another dose.
      if (pendingSeparator && COMPACT_LIST_SEPARATORS.has(normalizeTokenLower(pendingSeparator))) {
        (prefixes ??= []).push(clockListSign(consumed.slice(), timeOfDay.slice(), clockArguments?.slice(), clockConnectors?.slice()));
      }
      // A separator belongs to the list only with its next complete clock.
      // Keep an Oxford comma before AND outside the preceding clock daughter.
      if (pendingSeparator) {
        consumed.push(pendingSeparator);
        const coordination = coordinationConnectorKind(normalizeTokenLower(pendingSeparator));
        if (coordination !== "unknown") (clockConnectors ??= []).push({ token: pendingSeparator, coordination });
      }
      consumed.push(...parsed.tokens);
      timeOfDay.push(parsed.value);
      const argument = clockTimeArgument(parsed.tokens, 0, parsed.tokens.length, context.state.input, parsed.value);
      if (clockRelation) argument.relation = clockRelation;
      argument.span = { start: parsed.tokens[0].sourceStart,
        end: parsed.tokens[0].sourceStart + argument.text.length };
      (clockArguments ??= []).push(argument);
      cursor += parsed.tokens.length;
      const separator = context.tokens[cursor];
      if (!separator || context.state.consumed.has(separator.index)) {
        break;
      }
      // Adjacent complete numeric Clock atoms can share the authored
      // Clock head; a later unheaded number or a signed choice cannot.
      if (allowJuxtaposed && !choiceRun && CLOCK_LEAD_TOKENS.has(leadLower) &&
          token.kind === LexKind.TimeLike && separator.kind === LexKind.TimeLike &&
          parsed.tokens.length === 1) continue;
      const separatorLower = normalizeTokenLower(separator);
      const disjunction = !isClockListSeparator(separatorLower) &&
        coordinationConnectorKind(separatorLower) === "disjunction";
      if (choiceRun ? !disjunction : !isClockListSeparator(separatorLower) &&
          (!allowClosedChoice || !disjunction || timeOfDay.length !== 1 || !CLOCK_LEAD_TOKENS.has(leadLower))) break;
      if (disjunction && !choiceRun && timeOfDay.length !== 1) break;
      if (disjunction && !choiceRun) {
        initialClock = clockListSign(consumed.slice(), timeOfDay.slice(), clockArguments?.slice(), clockConnectors?.slice());
        choiceRun = true;
      }
      pendingSeparator = separator;
      cursor += 1;
    }

    if (!timeOfDay.length) {
      return [];
    }
    const maximal = clockListSign(consumed, timeOfDay, clockArguments, clockConnectors);
    // A registered Clock suffix can share its final stop with a sentence
    // boundary before another Action. At the end only an existing
    // procedure Time selects the shorter argument, leaving the stop free.
    const stop = consumed[consumed.length - 1], following = cursor < context.limit && context.tokens[cursor];
    const lastTime = clockArguments?.[clockArguments.length - 1].span;
    if (stop.kind === LexKind.Separator && !choiceRun &&
        lastTime && lastTime.end === consumed[consumed.length - 2]?.sourceEnd &&
        terminalClockStop(consumed, { start: consumed[0].sourceStart, end: stop.sourceEnd }) &&
        // An affirmative administration already starts its own measured
        // position. Its predecessor retains the full Clock suffix.
        (following ? framesStartingAt(context, following.sourceStart).some(frame =>
          frame.predicate.semanticClass !== "administration" || frame.polarity === AdvicePolarity.Negate) :
          selectedActionValenceAt(context, lastTime.start, lastTime.end)?.attachmentClass === "procedure"))
      (prefixes ??= []).push(clockListSign(consumed.slice(0, -1), timeOfDay, clockArguments, clockConnectors));
    if (maximal.synsem.head.schedule?.eventAlternatives) {
      const close = maximal.span.end;
      if (close !== context.limit && !(close + 1 === context.limit && hardConditionDelimiter(context.tokens[close])))
        return initialClock ? [initialClock] : [];
    }
    return prefixes ? [maximal, ...prefixes] : [maximal];
  }

  function soleMeasuredClockGovernor(context: HpsgClauseContext, start: number): boolean {
    // A closed list can replace its internal clock offers only when one
    // registered, positively measured Action can take it as a unit.
    // A signed, procedural or second Action keeps the original open
    // dependency, even if its clocks are at the end of the input.
    const boundary = context.tokens[start].sourceStart;
    let owner: number | undefined;
    let measured = false;
    for (const candidate of prepareInstructionCandidates(context).actions) {
      const frame = candidate.frame;
      if (frame.span.start >= boundary) continue;
      if (frame.predicate.semanticClass !== "administration" || frame.polarity || frame.modality ||
          owner !== undefined && owner !== frame.span.start) return false;
      owner = frame.span.start;
      if (candidate.dose?.actionBinding?.argument.span &&
          candidate.dose.actionBinding.argument.span.end <= boundary && !candidate.dose.actionBinding.preparation)
        measured = true;
    }
    return measured;
  }

  function terminalClockChoice(context: HpsgClauseContext): HpsgSign | null {
    const known = terminal.get(context);
    if (known !== undefined) return known;
    // This is the existing clock rule's closed, explicitly governed
    // complement, computed once regardless of lexical query order.
    // If a previous connector can share that governor, the phrase
    // grammar still owns the interaction, not this closed lexical row.
    let start = context.limit - 1;
    if (start >= 0 && hardConditionDelimiter(context.tokens[start])) start--;
    let sign: HpsgSign | null = null;
    for (; start >= 0; start--) {
      const token = context.tokens[start];
      if (hardConditionDelimiter(token)) break;
      if (!CLOCK_LEAD_TOKENS.has(normalizeTokenLower(token))) continue;
      const previous = context.tokens[start - 1];
      if (!previous || coordinationConnectorKind(normalizeTokenLower(previous)) === "unknown") {
        const candidates = match(context, start, true);
        for (const candidate of candidates)
          if (candidate.synsem.head.schedule?.eventAlternatives && soleMeasuredClockGovernor(context, start)) {
            sign = candidate; break;
          }
      }
      break;
    }
    terminal.set(context, sign);
    return sign;
  }

  return lexicalRule("hpsg.lex.schedule.timeOfDay", (context, start) => {
    const closed = terminalClockChoice(context);
    if (closed && start >= closed.span.start && start < closed.span.end)
      return start === closed.span.start ? [closed] : [];
    return match(context, start, false);
  });
}

/** The qualifier belongs to the complete measure before a relative Event
 * head. The chart still chooses its nominal and administration. */
export function startsQualifiedEventOffset(context: HpsgClauseContext, index: number, lower: string): boolean {
  if (!isEventOffsetQualifiedLead(context, index, lower)) return false;
  const quantity = eventOffsetQuantityAt(context, index);
  const relationToken = quantity && context.tokens[quantity.next];
  const relation = relationToken && mealRelationFromToken(normalizeTokenLower(relationToken));
  return relation === "before" || relation === "after";
}

export function isScheduleLead(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens[index];
  if (!token || context.state.consumed.has(token.index)) {
    return false;
  }
  const lower = normalizeTokenLower(token);
  if (EVENT_TIMING_TOKENS[lower]) return true;
  if (monthlyOrdinalWeekdaySign(context, index)) return true;
  // Keep a complete bounded event constituent with timing after punctuation;
  // its governor alone must not become an independent advice fragment.
  if (startsQualifiedEventOffset(context, index, lower)) return true;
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
      const relationToken = context.tokens[index + 2];
      const relation = relationToken ? mealRelationFromToken(normalizeTokenLower(relationToken)) : undefined;
      if (relation === "before" || relation === "after") {
        // This is a lexical lead, not a completed event or an ownership claim.
        // The main chart discharges the measured head's nominal valence.
        if (eventOffsetQuantityAt(context, index)) return true;
      }
    }
  }
  if (compactFrequencyParts(lower)) return true;
  if ((lower === "on" || ALTERNATE_INTERVAL_LEADS.has(lower)) && separatedIntervalAt(context, index)) return true;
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
    parseClockAt(context.tokens, index, context.limit, context.state.consumed)
  ) {
    return true;
  }
  // A registered Event noun can be new to the bundled vocabulary. Its
  // complete governed lexical reading, not the preposition or label alone,
  // tells an adjacent free-text constituent where to stop.
  if (context.options?.instructionConceptMap && (EVENT_PREPOSITIONS.has(lower) || MEAL_RELATION_BY_TOKEN.has(lower))) {
    const next = context.tokens[index + 1];
    if (next && registeredConceptSurfaceState(normalizeTokenLower(next), context.options)) {
      for (const sign of eventComplementCandidatesAt(context, index)) {
        const event = sign.synsem.cont.eventSelections?.[0];
        if (event?.representation === "schedule" && event.timing?.anchors?.length) return true;
      }
    }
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
    return (
      eventTimingExpressionAt(context.tokens, index + 1, context.state?.consumed, context.limit) !== undefined ||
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
  const head = surface(index);
  for (const marker of OPEN_ENDED_MARKERS) {
    if (marker.parts[0] !== head ||
        (marker.excludedPredecessors?.indexOf(surface(index - 1) ?? '') ?? -1) >= 0) continue;
    if (marker.parts.every((part, offset) => !offset || surface(index + offset) === part))
      return { end: tokens[index + marker.parts.length - 1].sourceEnd, requiresStartRelation: marker.requiresStartRelation };
  }
  return undefined;
}

const OPEN_ENDED_CONTEXT_MARKERS = new WeakMap<HpsgClauseContext, Map<number, OpenEndedMarkerMatch>>();

function openEndedContextMarker(context: HpsgClauseContext, start: number): OpenEndedMarkerMatch | undefined {
  const { tokens, dateSpans } = context;
  if (!dateSpans.length) return;
  const cached = OPEN_ENDED_CONTEXT_MARKERS.get(context);
  if (cached) return cached.get(start);

  // A marker selects the nearest preceding date, even when that date
  // cannot take the marker. A boundary blocking it blocks every earlier
  // date too. Visit each interval once and retain its first licensed end.
  const markers = new Map<number, OpenEndedMarkerMatch>();
  let index = 0;
  for (let i = 0; i < dateSpans.length; i++) {
    const date = dateSpans[i];
    if (date.unresolved || date.events.length !== 1 ||
        date.relation !== 'event' && date.relation !== 'start-inclusive' && date.relation !== 'start-exclusive') continue;
    while (index < tokens.length && tokens[index].sourceStart < date.end) index++;
    let limit = dateSpans[i + 1]?.end ?? Infinity;
    for (; index < tokens.length && tokens[index].sourceStart < limit; index++) {
      const token = tokens[index], marker = openEndedMarkerEnd(tokens, index);
      if (marker && (!marker.requiresStartRelation || date.relation !== 'event')) {
        markers.set(date.start, { start: date.start, markerStart: token.sourceStart, end: marker.end, date });
        break;
      }
      const lower = normalizeTokenLower(token);
      if (ACTION_COORDINATION_CONNECTORS.has(lower) || ACTION_SEQUENCE_MARKERS.has(lower) || /[;!?]/u.test(token.original))
        limit = Math.min(limit, token.sourceEnd);
    }
  }
  OPEN_ENDED_CONTEXT_MARKERS.set(context, markers);
  return markers.get(start);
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
        unresolved: true, courseEnd: { anchor: "unresolved", description: sourceText },
        localRanges: [range],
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
    anchor: activity?.coding?.code ? "coded-event" : "unresolved",
    description: context.state.input.slice(range.start, range.end),
    ...((activity ? !instructionConceptDefinitionForWording(activity.display, activity.coding) : edge === "End")
      ? { selectedEventSpan: activity?.coding?.code ? { ...range,
        coding: {system:activity.coding.system, code:activity.coding.code} } : range } : {}),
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
function qualifiedBoundaryActivity(
  activity: NonNullable<ReturnType<typeof activityEventNominalAt>>["activity"], text: string, clocked: boolean
) {
  return activity ? { ...activity, display: text, i18n: undefined,
    coding: clocked && activity.coding ? { ...activity.coding, display: activity.coding.display ?? activity.display,
      i18n: activity.coding.i18n ?? activity.i18n } : activity.coding
  } : undefined;
}

/** An indefinite course anchor can refer to a declared Activity
 * without selecting a particular occurrence or an executable day. */
function indefiniteCourseActivity(context: HpsgClauseContext, start: number, lead: Token) {
  const article = context.tokens[start];
  if (!article || !INDEFINITE_COURSE_EVENT_ARTICLES.has(normalizeTokenLower(article))) return;
  const nominal = activityEventNominalAt(context, start + 1);
  if (!nominal?.activity || nominal.start !== start + 1) return;
  const end = eventBoundaryClockAt(context, nominal.end, lead)?.endIndex ?? nominal.end;
  const edge = context.tokens[end];
  if (end === context.limit || edge?.kind === LexKind.Separator && hardConditionDelimiter(edge)) return nominal;
}

function codedCourseStartCondition(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const lead = context.tokens[start];
  if (!lead || !EVENT_COURSE_START_LEADS.has(normalizeTokenLower(lead)) ||
      sourceRangeOverlapsContextDate(context, lead.sourceStart, lead.sourceStart + 1)) return undefined;
  let next = start + 1;
  if (context.tokens[next] && EVENT_PREPOSITIONS.has(normalizeTokenLower(context.tokens[next]))) next++;
  const nominal = activityEventNominalAt(context, next) ?? indefiniteCourseActivity(context, next, lead);
  if (!nominal || !nominal.activity && !nominal.phase) return undefined;
  const trailing = eventBoundaryClockAt(context, nominal.end, lead);
  const endIndex = trailing?.endIndex ?? nominal.end;
  const end = context.tokens[endIndex - 1].sourceEnd;
  const activity = nominal.phase ? undefined : nominal.activity;
  // Preserve the complete selected occurrence, not just its concept code.
  // An explicitly indefinite session is no more a bare event label than
  // a session qualified by its own clock.
  const indefinite = INDEFINITE_COURSE_EVENT_ARTICLES.has(normalizeTokenLower(context.tokens[next]));
  return eventCourseBoundarySign(context, start, endIndex, "Start", trailing || indefinite
    ? qualifiedBoundaryActivity(activity, context.state.input.slice(context.tokens[next].sourceStart, end), !!trailing)
    : activity);
}

function codedCourseEndCondition(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const lead = context.tokens[start];
  if (!lead || !RELATIVE_TIME_END_LEADS.has(normalizeTokenLower(lead)) &&
      !OPEN_ENDED_COURSE_END_LEADS.has(normalizeTokenLower(lead))) return undefined;
  // A dated bound has executable calendar semantics and owns this span.
  if (sourceRangeOverlapsContextDate(context, lead.sourceStart, lead.sourceStart + 1)) {
    return undefined;
  }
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
  let event: ReturnType<typeof activityEventNominalAt>;
  if (!relativeDay) {
    // These terminology entries describe UNTIL, not every relative end relation.
    if (!OPEN_ENDED_COURSE_END_LEADS.has(normalizeTokenLower(lead))) return undefined;
    for (const candidate of OPEN_ENDED_COURSE_END_CONDITIONS) {
      const atomic = Boolean(candidate.nominals && candidate.nominals.indexOf(left) >= 0) ||
        candidate.kind === 'event' && candidate.heads?.indexOf(left) !== -1;
      // A registered terminal nominal cannot take an unconsumed lexical
      // operand. A longer candidate must be selected as its own Event.
      if (candidate.terminalNominal && head && !isPunctuation(normalizeTokenLower(head))) continue;
      const matches = atomic || (candidate.kind === 'next-event'
        ? candidate.modifiers?.indexOf(left) !== -1 && candidate.heads?.indexOf(right) !== -1
        : candidate.kind === 'state-change' && candidate.subjects?.indexOf(left) !== -1 &&
          candidate.predicates?.indexOf(right) !== -1);
      if (matches) { definition = candidate; nominalLength = atomic ? 1 : 2; break; }
    }
    if (!definition || definition.kind === "event" && context.tokens[next + nominalLength])
      event = activityEventNominalAt(context, next) ?? indefiniteCourseActivity(context, next, lead);
    if (event?.phase && event.end > next + nominalLength) definition = undefined;
    if (!definition) {
      if (!event || !event.activity && !event.phase) return undefined;
      nominalLength = event.end - next;
    }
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
    const activity = event.phase ? undefined : event.activity;
    // A clock qualifies the complete event text, not its selected concept.
    // Head labels stay with the coding; they cannot replace the full nominal.
    const indefinite = INDEFINITE_COURSE_EVENT_ARTICLES.has(normalizeTokenLower(context.tokens[next]));
    const qualifiedActivity = clock || trailingClock || indefinite
      ? qualifiedBoundaryActivity(activity, context.state.input.slice(lead.sourceEnd, end).trim(), !!(clock || trailingClock)) : activity;
    return eventCourseBoundarySign(context, start, endIndex, "End", qualifiedActivity);
  }
  const endClock = clock ?? trailingClock;
  const text = endClock ? sourceText : definition.display;
  const i18n: Record<string, string> = {};
  Object.assign(i18n, definition.i18n);
  const wordingIntent = endClock ? {
    kind: "append-selected-clock" as const,
    sourceLocale: inferMedicationLocale(sourceText, context.options?.locale),
    sourceClock: context.state.input.slice(endClock.tokens[0].sourceStart, endClock.tokens[endClock.tokens.length - 1].sourceEnd),
    event: endClock.event, clock: endClock.value
  } : undefined;
  // The same selected Result can be carried by the Action and by this
  // lexical end instruction. Record only that actual argument subset;
  // downstream occurrence matching decides whether its Action was selected.
  const owner = selectedActionValenceAt(context, lead.sourceStart, end);
  let frames: AdviceFrame[] | undefined;
  if (owner?.attachmentClass === "administration") {
    const result = owner.frame.args.find(argument => argument.role === AdviceArgumentRole.Result &&
      argument.relation === AdviceRelation.Until &&
      argument.span?.start === context.tokens[start + 1]?.sourceStart && argument.span?.end === end);
    if (result) frames = [preserveSelectedActionOrigin(owner.frame, { ...owner.frame, args: [result] })];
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
        ...(wordingIntent ? { wordingIntent } : {}),
        ...(frames ? { frames, attachment: "administration" as const } : {}),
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
    const match = openEndedContextMarker(context, first.sourceStart);
    if (!match) {
      const condition = codedCourseStartCondition(context, start) ?? codedCourseEndCondition(context, start);
      return condition ? [condition] : [];
    }
    let end = start;
    while (end < context.limit && context.tokens[end].sourceEnd <= match.end) end++;
    const members = context.tokens.slice(start, end);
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
      duration.durationMax !== undefined || duration.durationComparator !== undefined) return undefined;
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
    // A named cycle head licenses its complete day-ordinal constituent even
    // when the calendar anchor is still unknown. Ordinary unqualified day
    // references require the existing cycle length, count or anchor daughter.
    if (!periodValue && !countMatch && !lead && !namedLead && !namedTail) continue;
    const sourceText = input.slice(match.index, end);
    pattern.lastIndex = Math.max(pattern.lastIndex, end);
    const days: number[] = [], seen = new Set<number>();
    let error: string | undefined;
    for (const part of list.match(dayParts || /\d{1,3}(?:\s*[-–]\s*\d{1,3})?/gu) ?? []) {
      const [first, last = first] = (part.match(/\d{1,3}/gu) ?? []).map(Number);
      if (first < 1 || last < first || last > 366) { error = 'invalid-cycle-day-range'; break; }
      for (let d = first; d <= last; d++) if (!seen.has(d)) { seen.add(d); days.push(d); }
    }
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
// Preserve the first recognized candidate at each authored source position.
const CYCLES_BY_STATE = new WeakMap<CycleClauseContext["state"], ReadonlyMap<number, CycleSchedule>>();
const CYCLE_WARNINGS_BY_STATE = new WeakMap<CycleClauseContext["state"], Map<string, { kind: "unresolved-cycle"; reason: string }>>();
function cycleWarningForState(state: CycleClauseContext["state"], reason: string) {
  let entries = CYCLE_WARNINGS_BY_STATE.get(state);
  if (!entries) { entries = new Map(); CYCLE_WARNINGS_BY_STATE.set(state, entries); }
  let warning = entries.get(reason);
  if (!warning) { warning = { kind: "unresolved-cycle", reason }; entries.set(reason, warning); }
  return warning;
}
export function cycleSchedulesForContext(context: CycleClauseContext): ReadonlyMap<number, CycleSchedule> {
  let starts = CYCLES_BY_STATE.get(context.state);
  if (!starts) {
    const index = new Map<number, CycleSchedule>();
    for (const cycle of recognizeCycles(context.state.input, context.options, context.state.tokens))
      if (!index.has(cycle.start)) index.set(cycle.start, cycle);
    CYCLES_BY_STATE.set(context.state, starts = index);
  }
  return starts;
}
/** Finite cycles emit exact events; recurring active/rest cycles emit their
 * typed active duration and whole-course repeat interval on the same sign. */
export function cycleScheduleRule() {
  return lexicalRule('hpsg.lex.schedule.finiteCycle', (context, start) => {
    const first = context.tokens[start];
    const cycle = cycleSchedulesForContext(context).get(first?.sourceStart);
    if (!cycle) return [];
    const tokens = context.tokens.slice(start, tokenBoundaryAtOrAfter(context.tokens, "sourceStart", cycle.end, start));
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
        warnings: [cycleWarningForState(context.state, cycle.error)],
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
