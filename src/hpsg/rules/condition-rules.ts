import { isNextDoseReference } from "../../locale-realization";
import { hasPrecedingMedicationAmount } from "../quantity-lexicon";
export { actionArgumentSpan } from "../procedural-context";
import { medicationConditionLexicalFeatures, type MedicationConditionLexicalFeatures } from "../../medication-condition";
import { inferMedicationLocale } from "../../locale-detection";
import { CALENDAR_EXCLUSION_TOKENS, CLOCK_LEAD_TOKENS, parseClockAt } from "../lexical-classes";
import { medicationGuardLeadLexeme } from "../../medication-condition";
import { registeredActivityDayAt, isProceduralInstructionFrame } from "./instruction-rules";
import { isMedicationAdministrationMethod } from "../method-lexicon";
import { frameActionDefinition, parseQuantityArgument } from "../../instruction-graph";
import { argumentEventTiming } from "../../instruction-graph-ownership";
import { resolveBodySiteLexeme } from "../../body-site-grammar";
import { AdviceArgumentRole, AdviceFrame, AdviceModality, AdvicePolarity, AdviceRelation, EventTiming, FhirDayOfWeek, MedicationCondition, ParseOptions } from "../../types";
import {
  findMedicationDateListSpans,
  MedicationDateListMatch,
  parseMedicationDateListAt
} from "../../date-interpretation";
import { resolveMedicationInstructionAction, medicationInstructionActionTypedWithholdingTarget, refineMedicationInstructionWithholdingSense } from "../../instruction-action-terminology";
import { resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import { closedInstructionPredicate, sharedNegativeActionGroupStart, guardHasMeasurement, parseMedicationGuard, scopeMedicationGuardSign, type ParsedMedicationGuard } from "../constructions";
import {
  relationHasGrammarFeature,
  relationHasSemanticClass,
  resolveActionRelationSurface,
  restrictedConditionRelation
} from "../../relation-terminology";
import { actionArgumentSpan, getProceduralActionProgram, getProceduralFrames, sourceRangeAttachmentClass, actionEventRelationAt, conditionalAdviceOwnerAt, countedAdviceAntecedentAt, conditionalAdviceProgramAt, hasSelectedProcedurePrn, isConditionalAdviceFrame, hasConditionalAdviceBoundary, isIndependentAdviceConditionLead, instructionActionsAreAlternatives, instructionActionsAreSequenced as explicitlySequences, proceduralInstructionProgram as prefixProgram } from "../procedural-context";
import { hasSymptomOnsetPrnAt, prnAt } from "./prn-rules";
import { ACTION_SEQUENCE_MARKERS, LIST_SEPARATORS, coordinationConnectorKind, CALENDAR_EXCLUSION_DAY_HEADS, NEGATIVE_ACTION_DIRECTIVE_LEADS, SUPPLEMENTAL_DOSE_MODIFIERS, DOSE_TARGET_QUANTIFIERS, DOSE_TARGET_MERIDIEM_CLOCK_RANGES, DOSE_TARGET_DAYPART_CLOCK_RANGES, DOSE_TARGET_EVENT_MEMBERS, DOSE_TARGET_NOMINAL_MODIFIERS, DOSE_TARGET_SLOT_HEADS, MEDICATION_OBJECT_MODIFIERS, INSTRUCTION_NOMINAL_ARTICLES, MEAL_RELATION_BY_TOKEN, MEAL_TIMING_BY_RELATION } from "../lexical-classes";
import { EVENT_TIMING_TOKENS } from "../../maps";
import { isMedicationDoseSlotNominal, medicationDoseSlotNominalEnd, type MedicationDoseSlotEventSelection, MAX_EVENT_TIMING_EXPRESSION_PARTS, resolveEventTimingExpression } from "../../event-timing-expression";
import { eventOffsetMinutes, relatedEventTimingExpression, weekdayNominalAt, recurrenceFillsSpan, countAndDurationRule, countFrequencyRule, timingLexicalRule, eventTimingPhraseRule, dayRangeLexicalRule, maximumOccurrenceAt, isIndependentMaximum, cycleSchedulesForContext } from "./timing-rules";
import { LexKind } from "../../lexer/token-types";
import { dottedDoseUnitAt } from "../../lexer/lex";
import { hasDayOfWeekMeaning, hasPrnMeaning, hasSiteMeaningCandidate } from "../../lexer/meaning";
import { getQuantityDurationUnit, normalizeUnit } from "../../unit-lexicon";
import { explicitDoseLexicalEnd } from "./core-rules";
import { siteLexicalRule } from "./site-rules";
import { mapIntervalUnit, weekdayComplementNominalEnd } from "../timing-lexicon";
import {
  HpsgClauseContext,
  lexicalRule,
  tokensAvailable,
  rangeFromTokens,
  medicationGuardForContext,
  maximumDosePerPeriodAt,
  maximumCountLeadAt,
  normalizeTokenLower,
  parseClockToken,
  startsMedicationGuard,
  isMedicationGuardMarker
} from "../rule-context";
import {
  HpsgClinicalAdjunctFeature,
  HpsgConditionFeature,
  HpsgLexicalRule,
  HpsgSign,
  lexicalSign
} from "../signature";

const DAYS = [
  FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday,
  FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday, FhirDayOfWeek.Saturday,
  FhirDayOfWeek.Sunday
] as const;


export interface CalendarExclusion {
  start: number;
  end: number;
  excluded: FhirDayOfWeek[];
  dates: string[];
}

/** Each single-search probe starts at its selected source origin. Sticky
 * anchoring remains intact; registration owns the only stateful cue copy. */
function calendarExclusionPattern(lexicon: MedicationConditionLexicalFeatures["calendar"]): RegExp {
  const cue = lexicon.cue;
  if (cue.sticky) cue.lastIndex = 0;
  return cue;
}

export function containsCalendarExclusionCue(source: string, locale?: string): boolean {
  return calendarExclusionPattern(medicationConditionLexicalFeatures(locale ?? inferMedicationLocale(source)).calendar).test(source);
}

/** Whole-source admission searches the provider cue independently of local
 * sticky anchoring. Registration derives this stateless search expression. */
export function calendarExclusionSourceCue(
  source: string, locale?: string
): { start: number; end: number } | undefined {
  const lexicon = medicationConditionLexicalFeatures(locale ?? inferMedicationLocale(source)).calendar;
  const cue = (lexicon.sourceCue ?? calendarExclusionPattern(lexicon)).exec(source);
  return cue?.[0].length ? { start: cue.index, end: cue.index + cue[0].length } : undefined;
}

export function containsCalendarExclusionSourceCue(source: string, locale?: string): boolean {
  return calendarExclusionSourceCue(source, locale) !== undefined;
}

/** A universal weekday quantifier denotes the existing complete weekday
 * domain. It is NOT a post-parse schedule veto; the typed exclusion carries
 * all seven members and is editable alongside the original positive cadence.
 */
function universalDayScope(source: string, lexicon: MedicationConditionLexicalFeatures["calendar"]): boolean {
  const words = source.trim().toLowerCase().split(/\s+/u);
  return words.length === 2 &&
    lexicon.universalQuantifiers.has(words[0]) &&
    lexicon.dayHeads.has(words[1]);
}

function uniqueDays(source: string, lexicon: MedicationConditionLexicalFeatures["calendar"]): FhirDayOfWeek[] {
  const values = new Set<FhirDayOfWeek>();
  if (universalDayScope(source, lexicon)) {
    for (const day of DAYS) values.add(day);
  }
  for (const definition of lexicon.weekdays) {
    if (definition.patterns.some(pattern => {
      pattern.lastIndex = 0;
      return pattern.test(source);
    })) values.add(definition.day);
  }
  for (const group of lexicon.groups) {
    group.pattern.lastIndex = 0;
    if (group.pattern.test(source)) for (const day of group.days) values.add(day);
  }
  return DAYS.filter((day) => values.has(day));
}

function isOnlyWeekdays(source: string, lexicon: MedicationConditionLexicalFeatures["calendar"]): boolean {
  const phrase = source.trim().replace(/[.!?]+$/u, "").trim();
  if (universalDayScope(phrase, lexicon)) return true;
  let remainder = phrase;
  for (const group of lexicon.groups) {
    group.pattern.lastIndex = 0;
    remainder = remainder.replace(group.pattern, " ");
  }
  for (const definition of lexicon.weekdays) {
    for (const pattern of definition.patterns) {
      pattern.lastIndex = 0;
      remainder = remainder.replace(pattern, " ");
    }
  }
  remainder = remainder.replace(lexicon.connectors, "");
  return remainder.length === 0;
}

/** Resolve the lexical payload for a typed calendar-exclusion sign. */
export function matchCalendarExclusion(
  source: string,
  options?: ParseOptions,
  knownDateSpans?: MedicationDateListMatch[],
  scopeEnd?: number,
  from = 0,
  selectedCue?: { start: number; end: number }
): CalendarExclusion | undefined {
  // Match from the lexical sign's own source offset. Another earlier
  // exclusion is a separate constituent, never this sign's payload.
  const lexicon = medicationConditionLexicalFeatures(options?.locale ?? inferMedicationLocale(source)).calendar;
  let cue = selectedCue;
  if (!cue) {
    const match = calendarExclusionPattern(lexicon).exec(source.slice(from));
    if (!match) return undefined;
    cue = { start: match.index + from, end: match.index + from + match[0].length };
  }
  const cueStart = cue.start;
  const clauseEnd = source.indexOf(";", cueStart) >= 0
    ? source.indexOf(";", cueStart)
    : source.length;
  const end = Math.min(clauseEnd, scopeEnd ?? clauseEnd);
  const rawStart = cue.end;
  const rawSuffix = source.slice(rawStart, end);
  const leadingWhitespace = rawSuffix.search(/\S/u);
  if (leadingWhitespace < 0) return undefined;
  const suffixStart = rawStart + leadingWhitespace;
  const suffix = rawSuffix.slice(leadingWhitespace).replace(/\s+$/u, "");
  const excluded: FhirDayOfWeek[] = [];
  let residual = suffix;
  const dates: string[] = [];
  const whole = parseMedicationDateListAt(suffix, 0, options, true);
  if (whole && !whole.unresolved && whole.end === suffix.length && whole.events.length) {
    for (const event of whole.events) dates.push(event.isoDate);
    residual = "";
  } else {
    const found = knownDateSpans
      ? knownDateSpans.filter((match) =>
        match.start >= suffixStart && match.end <= suffixStart + suffix.length
      ).map((match) => ({
        ...match,
        start: match.start - suffixStart,
        end: match.end - suffixStart
      }))
      : findMedicationDateListSpans(suffix, options);
    const collect = (matches: MedicationDateListMatch[]): boolean => {
      for (const match of matches) {
        if (match.unresolved || !match.events.length) return false;
        for (const event of match.events) dates.push(event.isoDate);
        residual = residual.slice(0, match.start) +
          " ".repeat(match.end - match.start) + residual.slice(match.end);
      }
      return true;
    };
    if (!collect(found)) return undefined;
    // The recognized exclusion licenses yearless members even when weekdays
    // interrupt the list. Read the original payload so masking a yearful member
    // cannot remove the shared year. Ordinary SIG scans keep their year requirement.
    if (residual.trim() && !isOnlyWeekdays(residual, lexicon) &&
      !collect(findMedicationDateListSpans(suffix, options, true))) return undefined;
  }
  residual = residual.replace(/\b\d{4}-\d{2}-\d{2}\b/gu, (value: string) => {
    const date = new Date(value + "T00:00:00Z");
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) {
      dates.push(value);
      return " ";
    }
    return value;
  });
  const weekdayValues = uniqueDays(residual, lexicon);
  if (weekdayValues.length) excluded.push(...weekdayValues);
  if (residual.trim() && !isOnlyWeekdays(residual, lexicon)) return undefined;
  if (!excluded.length && !dates.length) return undefined;
  return { start: cueStart, end, excluded, dates: [...new Set(dates)].sort() };
}

const FOLLOWING_CADENCE_RULES = [eventTimingPhraseRule(), timingLexicalRule(), countFrequencyRule()];

/** An exclusion's unresolved nominal must not consume a following complete
 * cadence sign. This lightweight scan runs only for an explicit exclusion
 * cue and reuses the installed timing grammar, rather than reparsing text.
 */
function followingCadenceBoundary(
  context: HpsgClauseContext,
  exclusionLeadEnd: number,
  clauseEnd: number
): number | undefined {
  for (const token of context.tokens) {
    if (token.sourceStart < exclusionLeadEnd || token.sourceStart >= clauseEnd ||
        context.state.consumed.has(token.index)) continue;
    for (const rule of FOLLOWING_CADENCE_RULES) {
      for (const sign of rule.match(context, token.index)) {
        const schedule = sign.synsem.head.schedule;
        if (!schedule || (!schedule.frequency && schedule.period === undefined &&
            !schedule.timingCode && !schedule.when?.length)) continue;
        if (!sign.tokens.length || sign.tokens[0].sourceStart !== token.sourceStart ||
            sign.tokens[sign.tokens.length - 1].sourceEnd > clauseEnd) continue;
        // The timing daughter can have a registered administration head.
        // Its head belongs to that following constituent, not the calendar list.
        const previous = context.tokens[token.index - 1];
        if (previous && previous.sourceStart >= exclusionLeadEnd &&
            !context.state.consumed.has(previous.index) &&
            isMedicationAdministrationMethod(normalizeTokenLower(previous), context.options) &&
            !resolveMedicationInstructionAction(normalizeTokenLower(previous), context.options)?.procedural &&
            !context.state.input.slice(previous.sourceEnd, token.sourceStart).trim()) return previous.sourceStart;
        return token.sourceStart;
      }
    }
  }
  return undefined;
}

const COURSE_DURATION_RULE = countAndDurationRule();

/** Locate a trailing typed course-duration daughter without consuming it as
 * part of the weekday/date exclusion. The shared timing rule remains the
 * authority for which article/quantity/modifier/unit forms are licensed. */
function trailingCourseDurationBoundary(
  context: HpsgClauseContext,
  exclusionStart: number,
  clauseEnd: number
): number | undefined {
  let boundary: number | undefined;
  for (let index = 0; index < context.limit; index += 1) {
    const token = context.tokens[index];
    if (!token || token.sourceStart <= exclusionStart || token.sourceStart >= clauseEnd) continue;
    for (const sign of COURSE_DURATION_RULE.match(context, index)) {
      if (sign.synsem.head.schedule?.duration === undefined || !sign.tokens.length) continue;
      const start = Math.min(...sign.tokens.map((item) => item.sourceStart));
      const end = Math.max(...sign.tokens.map((item) => item.sourceEnd));
      if (start <= exclusionStart || end > clauseEnd) continue;
      if (!/^[\s.,!?]*$/u.test(context.state.input.slice(end, clauseEnd))) {
        let next = sign.tokens[sign.tokens.length - 1].index + 1;
        while (next < context.limit && LIST_SEPARATORS.has(normalizeTokenLower(context.tokens[next]))) next++;
        if (next >= context.limit || !guardedCourseEnd(context, next, clauseEnd)) continue;
      }
      boundary = boundary === undefined ? start : Math.min(boundary, start);
    }
  }
  return boundary;
}

/** A complete guard or PRN after a course modifies its administration.
 * Leave both constituents outside the preceding excluded dose nominal. */
function guardedCourseEnd(context: HpsgClauseContext, at: number, end: number): boolean {
  const closes = (stop: number) => stop <= end && /^[\s.,!?]*$/u.test(context.state.input.slice(stop, end));
  const guard = medicationGuardForContext(context);
  if (guard && guard.start === context.tokens[at].sourceStart &&
      guard.end > guard.markerEnd && closes(guard.end)) return true;
  return prnAt(context, at).some(sign => {
    const need = sign.synsem.valence.prn;
    if (!need || !sign.tokens.length || !closes(sign.tokens[sign.tokens.length - 1].sourceEnd)) return false;
    return !!need.reasonText || sign.tokens.length > 1 || !isMedicationGuardMarker(context, at);
  });
}

function overlappingAvailableTokens(
  context: HpsgClauseContext,
  start: number,
  end: number
) {
  return context.tokens.filter((token) =>
    token.sourceStart < end && start < token.sourceEnd &&
    !context.state.consumed.has(token.index)
  );
}

function tokenContainsOffset(
  context: HpsgClauseContext,
  tokenIndex: number,
  offset: number
): boolean {
  const token = context.tokens[tokenIndex];
  return Boolean(token && token.sourceStart <= offset && offset < token.sourceEnd);
}

function clinicalAdjunctSign(
  rule: string,
  context: HpsgClauseContext,
  tokens: ReturnType<typeof overlappingAvailableTokens>,
  feature: HpsgClinicalAdjunctFeature,
  consumedTokens = tokens,
  scopedCondition?: HpsgConditionFeature,
  instructions?: HpsgSign["synsem"]["valence"]["instructions"]
) {
  return lexicalSign({
    type: "clinical-adjunct-sign",
    rule,
    tokens,
    consumedTokenIndices: consumedTokens.map((token) => token.index),
    synsem: {
      head: {},
      valence: instructions ? { instructions } : {},
      cont: { clauseKind: "administration", clinicalAdjunct: feature,
        ...(scopedCondition ? { scopedAdministrations: [{ condition: scopedCondition, head: {} }] } : {}) }
    },
    score: 56 + consumedTokens.length
  });
}

/** Admission and target binding share the same registered anatomy constituent. */
function withholdingSiteAt(
  context: HpsgClauseContext, frame: AdviceFrame, tokens: Readonly<HpsgClauseContext["tokens"]>, start: number, limit: number
) {
  for (let end = limit; end > start; end--) {
    const site = resolveBodySiteLexeme(
      context.state.input.slice(tokens[start].sourceStart, tokens[end - 1].sourceEnd),
      context.options?.siteCodeMap,
      { bodySiteContext: context.options?.context?.bodySiteContext }
    );
    if (site?.definition || site?.coding) return { end, site: {
      text: site.displayText,
      coding: site.coding?.code ? { ...site.coding, code: site.coding.code } : undefined,
      administrationTargetCount: site.definition?.administrationTargetCount,
      spatialRelation: site.spatialRelation
    } };
  }
  // Abbreviations retain the site grammar's contextual licensing, including
  // suppression beside systemic doses. They are not new anatomy aliases.
  if (hasSiteMeaningCandidate(tokens[start])) {
    const sourceIndex = tokens === context.tokens ? start : context.tokens.indexOf(tokens[start]);
    const governorStart = context.tokens.findIndex(token => token.sourceStart >= frame.span.start);
    for (const sign of siteLexicalRule(governorStart).match(context, sourceIndex)) {
      const site = sign.synsem.valence.site;
      const end = start + sign.tokens.length;
      if (!site?.coding?.code || end > limit || tokens[end - 1] !== sign.tokens[sign.tokens.length - 1]) continue;
      return { end, site: {
        text: site.text, coding: { ...site.coding, code: site.coding.code },
        administrationTargetCount: site.administrationTargetCount, spatialRelation: site.spatialRelation
      } };
    }
  }
  return undefined;
}

/** A calendar-advice target must be the complete selected weekday nominal. */
function isCompleteWithholdingWeekdayArgument(
  context: HpsgClauseContext, frame: AdviceFrame, argument: AdviceFrame["args"][number]
): boolean {
  if (argument.role !== AdviceArgumentRole.Time) return false;
  const span = actionArgumentSpan(context.state.input, frame, argument);
  const tokens = span ? context.tokens.filter(token =>
    span.start <= token.sourceStart && token.sourceEnd <= span.end) : [];
  const calendar = weekdayNominalAt({ tokens, options: context.options }, 0);
  return Boolean(calendar && !calendar.alternative && calendar.end === tokens.length);
}

/**
 * A conditional withhold action contributes the inverse administration
 * guard, not a positive permission to administer when the HOLD predicate is
 * true.  Its object daughter must resolve to a medication-dose noun; holding
 * one's breath or retaining a physical object is a different lexical sense.
 * Predicate and object semantics are already part of the HPSG action frames.
 */
function withholdsMedicationAdministration(
  context: HpsgClauseContext,
  frame: AdviceFrame,
  calendarAdvice = false
): boolean {
  const action = frameActionDefinition(frame, context.options);
  // Absence of a requirement does not prohibit the selected dose.
  if (frame.polarity === AdvicePolarity.Negate && frame.modality === AdviceModality.Need) return false;
  const prohibitedAdministration = frame.polarity === AdvicePolarity.Negate &&
    (action?.semanticClass === "administration" || action?.semanticClass === "ingest") &&
    (action.primaryAdministrationHead || action.definesDose && action.administrationMethod);
  const effect = prohibitedAdministration ? "withhold" : action?.argumentParserConfig?.medicationConditionEffect;
  if (frame.polarity === AdvicePolarity.Negate && !prohibitedAdministration || !effect) return false;
  // A choice of medication targets/calendars cannot license withholding every
  // alternative. Conditional predicate disjunctions are separate daughters.
  if (frame.args.some(argument => {
    if (argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme &&
        argument.role !== AdviceArgumentRole.Time && argument.role !== AdviceArgumentRole.Site) return false;
    const span = actionArgumentSpan(context.state.input, frame, argument);
    return span && context.tokens.some(token => token.sourceStart >= span.start && token.sourceEnd <= span.end &&
      coordinationConnectorKind(normalizeTokenLower(token)) === "disjunction");
  })) return false;
  // An explicit supplemental target belongs to a different dose. Its modifier
  // may be retained on the nominal while the typed Amount has a narrower span.
  for (const argument of frame.args) {
    if (argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme &&
        argument.role !== AdviceArgumentRole.Amount) continue;
    const span = actionArgumentSpan(context.state.input, frame, argument);
    if (span && context.tokens.some(token => token.sourceStart >= span.start && token.sourceEnd <= span.end &&
      SUPPLEMENTAL_DOSE_MODIFIERS.has(normalizeTokenLower(token)))) return false;
  }
  // A directional limit can name a dose only when the existing event owner
  // represents that complete relation. AFTER bedtime is not the bedtime dose;
  // ordinary AT bedtime and supported meal/sleep relations keep their meaning.
  for (const argument of frame.args) {
    // A weekday endpoint identifies a local medication hold. The calendar
    // reader keeps that sense without selecting a dose or excluding a day.
    if (argument.role === AdviceArgumentRole.Time &&
        (argument.relation ?? frame.relation) === AdviceRelation.Until) {
      if (calendarAdvice && isCompleteWithholdingWeekdayArgument(context, frame, argument)) continue;
      return false;
    }
    const relation = argument.relation;
    if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) continue;
    const eventTiming = argumentEventTiming(argument);
    if (!eventTiming) {
      // The calendar owner may retain a directional weekday as local advice.
      // Conditional dose targeting still requires the complete event relation.
      if (calendarAdvice && isCompleteWithholdingWeekdayArgument(context, frame, argument)) continue;
      return false;
    }
    // A selected measured event already carries both its complete anchor and
    // quantity. Its source includes that measurement before the governor.
    if (argument.quantity && eventTiming && MEAL_TIMING_BY_RELATION.get(relation)?.get(eventTiming)) continue;
    const span = actionArgumentSpan(context.state.input, frame, argument);
    if (!span) return false;
    const parts = context.tokens.filter(token => token.sourceStart >= span.start &&
      token.sourceEnd <= span.end).map(normalizeTokenLower);
    if (resolveActionRelationSurface(parts[0] ?? "") === relation) parts.shift();
    const event = relatedEventTimingExpression(parts, relation);
    if (!event || event.length !== parts.length) return false;
  }
  const typedTarget = action && medicationInstructionActionTypedWithholdingTarget(
    action, frame.args, Boolean(prohibitedAdministration));
  if (typedTarget !== undefined) return typedTarget;
  // Only a selected conditional/calendar constituent licenses an omitted
  // medication target. An unguarded physical HOLD duration keeps its sense.
  if (!frame.args.length || frame.args.every(argument =>
      argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Duration ||
      argument.role === AdviceArgumentRole.Site && Boolean(argument.coding?.code))) {
    // A complete calendar can select the already authored medication amount
    // for an elliptical avoidance head. No physical or unresolved nominal,
    // standalone calendar, or independent clause supplies that proof.
    if (effect === "withhold-selected-dose" && frame.args.length && frame.args.every(argument =>
      isCompleteWithholdingWeekdayArgument(context, frame, argument))) {
      const head = context.tokens.findIndex(token => token.sourceStart === frame.span.start);
      if (head > 0 && hasPrecedingMedicationAmount({ tokens: context.tokens, options: context.options, limit: head }, head))
        return true;
    }
    return effect === "withhold" && (!prohibitedAdministration ||
      action?.semanticClass === "administration" || action?.primaryAdministrationHead === true);
  }
  return frame.args.some((argument) => {
    // Registered avoidance uses a Theme argument, whereas HOLD uses Object.
    // A medication/product noun is a legitimate explicit medication target;
    // unrelated food, breath, container and activity objects remain distinct.
    if (argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme) return false;
    const span = actionArgumentSpan(context.state.input, frame, argument);
    const nominalTokens = span ? context.tokens.filter(token =>
      token.sourceStart >= span.start && token.sourceEnd <= span.end) : [];
    const words = nominalTokens.map(normalizeTokenLower);
    // An exact object reference can inherit a medication reading only from a
    // selected negative administration head and its known temporal daughter.
    // The existing target binder must still match that slot to an authored
    // administration; the reference itself is never a product/dose alias.
    if (prohibitedAdministration &&
        (action?.semanticClass === "administration" || action?.primaryAdministrationHead === true) &&
        !argument.conceptId && !argument.coding && !argument.relation && words.length === 1 &&
        medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(context.state.input))
          .medicationTargetReferences?.has(words[0]) &&
        frame.args.every(member => member === argument ||
          member.role === AdviceArgumentRole.Time ||
          member.role === AdviceArgumentRole.Duration ||
          member.role === AdviceArgumentRole.Site && Boolean(member.coding?.code)) &&
        frame.args.some(member => {
          if (argumentEventTiming(member)) return true;
          if (member.role !== AdviceArgumentRole.Time || !member.normalized) return false;
          const span = actionArgumentSpan(context.state.input, frame, member);
          if (!span) return false;
          const start = context.tokens.findIndex(token => token.sourceStart >= span.start);
          if (start < 0) return false;
          let end = start;
          while (end < context.tokens.length && context.tokens[end].sourceEnd <= span.end) end++;
          // A suffix period can lie just outside the selected semantic span.
          const limit = end + (context.tokens[end]?.sourceStart === span.end &&
            context.tokens[end].original === "." ? 1 : 0);
          const clock = parseClockAt(context.tokens, start, limit);
          return Boolean(clock && clock.value === member.normalized && start + clock.tokens.length >= end);
        })) return true;
    // A registered withholding predicate can select a temporal noun with an
    // elliptical DOSE head (hold 20:00 / omit PM). Physical objects remain
    // distinct; every token must belong to the temporal nominal constituent.
    const temporal = (token: typeof nominalTokens[number], index: number) =>
      Boolean(parseClockToken(token, nominalTokens[index + 1])) ||
      DOSE_TARGET_EVENT_MEMBERS.has(EVENT_TIMING_TOKENS[normalizeTokenLower(token)]) ||
      DOSE_TARGET_MERIDIEM_CLOCK_RANGES.has(normalizeTokenLower(token));
    if (nominalTokens.some(temporal) && nominalTokens.every((token, index) => temporal(token, index) ||
        DOSE_TARGET_NOMINAL_MODIFIERS.has(normalizeTokenLower(token)) ||
        DOSE_TARGET_QUANTIFIERS.has(normalizeTokenLower(token)) ||
        LIST_SEPARATORS.has(normalizeTokenLower(token)) ||
        coordinationConnectorKind(normalizeTokenLower(token)) !== "unknown")) return true;
    if (words.some(word => {
      const concept = resolveMedicationInstructionConcept(word, context.options)?.code;
      return concept === "medication-dose" || concept === "product";
    })) return true;
    if (effect === "withhold") {
      let medicationHead = false, index = 0;
      // A dose noun can carry registered site qualifiers before or after its
      // quantity/unit. Every token must still belong to that medication target.
      while (index < nominalTokens.length) {
        const word = words[index];
        const doseEnd = explicitDoseLexicalEnd(nominalTokens, index, context.options);
        if (doseEnd !== undefined) { medicationHead = true; index = doseEnd; continue; }
        if (normalizeUnit(word, context.options)) { medicationHead = true; index++; continue; }
        if (DOSE_TARGET_NOMINAL_MODIFIERS.has(word) || DOSE_TARGET_QUANTIFIERS.has(word) ||
            DOSE_TARGET_EVENT_MEMBERS.has(EVENT_TIMING_TOKENS[word])) { index++; continue; }
        const site = withholdingSiteAt(context, frame, nominalTokens, index, nominalTokens.length);
        if (!site) break;
        index = site.end;
      }
      if (medicationHead && index === nominalTokens.length) return true;
    }

    // A selected dose slot is a nominal head plus its event modifier, not a
    // food object. The typed conditionTarget below must subsequently bind to
    // an actual compatible administration daughter before it is executable.
    // Every object token must belong to that constituent: an explicit food
    // noun outside the slot head keeps its ordinary avoidance interpretation.
    return isMedicationDoseSlotNominal(words, context.options);
  });
}

/** Resolve either the broad daypart head or one of its meal-relative members
 * to the same typed dose-slot family. Thus BREAKFAST can select a BEFORE
 * BREAKFAST administration just as MORNING can, without rewriting either
 * surface form or widening ordinary food objects into medication doses. */
const directionalMealEvents = new Set<EventTiming>();
for (const relations of MEAL_TIMING_BY_RELATION.values()) {
  for (const [meal, qualified] of relations) if (meal !== qualified) directionalMealEvents.add(qualified);
}

function doseTargetEventFamily(event: EventTiming): readonly EventTiming[] {
  const direct = DOSE_TARGET_EVENT_MEMBERS.get(event);
  if (direct) return direct;
  for (const members of DOSE_TARGET_EVENT_MEMBERS.values()) {
    if (members.indexOf(event) >= 0) return members;
  }
  return [event];
}

/** Resolve the nominal target inside a withholding action. Event words here
 * qualify the dose noun; they are not additional administration occurrences. */
function withholdingDoseTarget(
  context: HpsgClauseContext, frame: AdviceFrame
): NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]> {
  const target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]> = {};
  let selectors: typeof target[] = [];
  const nominalSpans: Array<AdviceFrame["span"] & {
    allowsSite: boolean; selectedNominal: boolean;
    measuredEvent?: Pick<typeof target, "when" | "offset" | "offsetMin" | "offsetMax" |
      "offsetMinExclusive" | "offsetMaxExclusive" | "offsetUnresolved">;
  }> = [];
  const siteArguments: AdviceFrame["args"] = [];
  for (const argument of frame.args) {
    if (argument.role === AdviceArgumentRole.Duration ||
        argument.role === AdviceArgumentRole.Object && isNextDoseReference(argument.text)) {
      target.durationBounded = true;
      continue;
    }
    if (argument.quantity && (argument.role === AdviceArgumentRole.Amount ||
        (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
          (argument.conceptId === "medication-dose" || argument.conceptId === "product"))) {
      target.dose = argument.quantity;
      if (argument.role === AdviceArgumentRole.Amount) continue;
    }
    if (!argument.coding?.code && (argument.role === AdviceArgumentRole.Site ||
        relationHasSemanticClass(argument.relation, "locative"))) siteArguments.push(argument);
    if (argument.role === AdviceArgumentRole.Site) {
      target.site = { text: argument.normalized ?? argument.text,
        coding: argument.coding?.code ? { ...argument.coding, code: argument.coding.code } : undefined,
        administrationTargetCount: argument.administrationTargetCount };
      continue;
    }
    if (argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme &&
        argument.role !== AdviceArgumentRole.Time) continue;
    // Resolve source ownership once, then reuse the grammatical tokens.
    const span = actionArgumentSpan(context.state.input, frame, argument);
    if (span) {
      let measuredEvent: typeof nominalSpans[number]["measuredEvent"];
      if (argument.role === AdviceArgumentRole.Time && argument.quantity &&
          (argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After)) {
        const event = argumentEventTiming(argument);
        const when = event && MEAL_TIMING_BY_RELATION.get(argument.relation)?.get(event);
        const quantity = argument.quantity, unit = getQuantityDurationUnit(quantity);
        const minutes = unit && quantity.value !== undefined && !quantity.range
          ? eventOffsetMinutes(quantity.value, unit) : undefined;
        if (when && unit && quantity.range && quantity.comparator === undefined) {
          const minimum = quantity.range.low === undefined ? undefined : eventOffsetMinutes(quantity.range.low, unit);
          const maximum = quantity.range.high === undefined ? undefined : eventOffsetMinutes(quantity.range.high, unit);
          if (minimum !== undefined || maximum !== undefined) measuredEvent = { when: [when],
            ...(minimum === undefined ? {} : { offsetMin: minimum }),
            ...(maximum === undefined ? {} : { offsetMax: maximum }) };
        } else if (when && minutes !== undefined &&
            (quantity.comparator === undefined || quantity.comparator === ">=" || quantity.comparator === "<=" ||
              quantity.comparator === ">" || quantity.comparator === "<")) {
          measuredEvent = { when: [when],
            ...(quantity.comparator === ">=" || quantity.comparator === ">"
              ? { offsetMin: minutes, ...(quantity.comparator === ">" ? { offsetMinExclusive: true as const } : {}) }
              : quantity.comparator === "<=" || quantity.comparator === "<"
                ? { offsetMax: minutes, ...(quantity.comparator === "<" ? { offsetMaxExclusive: true as const } : {}) }
                : { offset: minutes }) };
        }
        // A measured Time cannot become an unmeasured event target merely
        // because its selected quantity has no executable offset predicate.
        if (when && !measuredEvent) measuredEvent = { when: [when], offsetUnresolved: true };
      }
      nominalSpans.push({ ...span, allowsSite: argument.role !== AdviceArgumentRole.Time,
        selectedNominal: Boolean(argument.conceptId || argument.coding?.code || argument.i18n), measuredEvent });
    }
  }
  // A selected measured Time owns its quantity and event before the enclosing
  // dose noun. Other wider nominals still precede less-specific Time tokens.
  nominalSpans.sort((a, b) => Number(Boolean(b.measuredEvent)) - Number(Boolean(a.measuredEvent)) ||
    a.start - b.start || b.end - a.end);
  let measuredAt: Map<number, typeof target> | undefined;
  const qualifierTokens = new Set<number>();
  const words = context.tokens.map(normalizeTokenLower);
  let targetLexicon: MedicationConditionLexicalFeatures | undefined;
  for (const span of nominalSpans) {
    let selector: typeof target | undefined;
    const start = context.tokens.findIndex(token => token.sourceStart >= span.start);
    if (start < 0) continue;
    let end = start;
    while (end < context.tokens.length && context.tokens[end].sourceEnd <= span.end) end++;
    if (span.measuredEvent) {
      Object.assign(target, span.measuredEvent);
      const measured = { ...span.measuredEvent };
      selectors.push(measured);
      (measuredAt ??= new Map()).set(start, measured);
      for (let index = start; index < end; index++) qualifierTokens.add(index);
      continue;
    }
    // A physical unit establishes quantity, while the generic dose-slot noun
    // does not turn a recognized dotted clock into a numeric dose count.
    const amountAt = (index: number) => {
      while (index < end) {
        const amount = parseQuantityArgument(context.tokens, index, end, context.state.input, 0, context.options);
        if (amount?.quantity?.unit !== "dose" || !amount.span) return amount;
        const amountSpan = amount.span;
        const numberIndex = context.tokens.findIndex(token => token.sourceStart === amountSpan.start);
        if (numberIndex < index || !parseClockToken(context.tokens[numberIndex],
          numberIndex + 1 < end ? context.tokens[numberIndex + 1] : undefined)) return amount;
        index = numberIndex + 1;
        while (index < end && context.tokens[index].sourceEnd <= amountSpan.end) index++;
      }
      return undefined;
    };
    // Keep each quantity with its own slot's clock/site qualifiers even when
    // HOLD has no independent Amount valence.
    let amount = span.allowsSite ? amountAt(start) : undefined;
    for (let index = start; index < end; index++) {
      const token = context.tokens[index];
      if (amount?.span && token.sourceStart >= amount.span.end) amount = amountAt(index);
      if (qualifierTokens.has(index)) {
        // A measured Time nested in this same dose noun qualifies its
        // current slot. A coordination boundary resets that slot below.
        const measured = span.allowsSite && measuredAt?.get(index);
        if (measured) {
          if (selector && selector !== measured) {
            Object.assign(selector, measured);
            selectors.splice(selectors.indexOf(measured), 1);
            measuredAt!.set(index, selector);
          } else selector = measured;
        }
        continue;
      }
      if (amount?.span && token.sourceStart >= amount.span.start && token.sourceEnd <= amount.span.end) {
        if (!selector) selectors.push(selector = {});
        selector.dose = amount.quantity;
        qualifierTokens.add(index);
        continue;
      }
      const word = words[index];
      // One nominal owns intersecting qualifiers; overt coordination starts
      // another named slot with alternative anchors.
      if (LIST_SEPARATORS.has(word) || coordinationConnectorKind(word) !== "unknown") {
        selector = undefined;
        continue;
      }
      if (!selector?.site && span.allowsSite) {
        let end = index + 1;
        while (end < context.tokens.length && context.tokens[end].sourceEnd <= span.end) end++;
        // The registered anatomy inside this medication-dose noun phrase
        // qualifies its target just as the event/clock modifiers below do.
        const selectedSite = withholdingSiteAt(context, frame, context.tokens, index, end);
        if (selectedSite) {
          if (!selector) selectors.push(selector = {});
          selector.site = selectedSite.site;
          for (let cursor = index; cursor < selectedSite.end; cursor++) qualifierTokens.add(cursor);
          continue;
        }
      }
      // Quantity daughters were consumed above; remaining dotted, colon,
      // meridiem and registered suffix clocks keep their temporal meaning.
      // The action nominal may end before the terminal punctuation that
      // completes a registered clock suffix. Only that adjacent dot belongs
      // to this clock reader; the nominal and other target readers stay bounded.
      const clock = (context.tokens[end]?.sourceStart === span.end && context.tokens[end].original === "."
          ? parseClockAt(context.tokens, index, end + 1) : undefined) ??
        parseClockAt(context.tokens, index, end);
      if (clock) {
        target.timeOfDay = [...new Set([...(target.timeOfDay ?? []), clock.value])];
        if (!selector) selectors.push(selector = {});
        if (!selector.timeOfDay) selector.timeOfDay = [];
        if (selector.timeOfDay.indexOf(clock.value) < 0) selector.timeOfDay.push(clock.value);
        for (let offset = 0; offset < clock.tokens.length; offset++) qualifierTokens.add(index + offset);
        continue;
      }
      const meridiemRange = DOSE_TARGET_MERIDIEM_CLOCK_RANGES.get(word);
      if (meridiemRange) {
        if (!selector) selectors.push(selector = {});
        (target.clockRanges ??= []).push({ ...meridiemRange });
        (selector.clockRanges ??= []).push({ ...meridiemRange });
      }
      const quantifier = DOSE_TARGET_QUANTIFIERS.get(word);
      if (quantifier) target.quantifier = quantifier;
      let eventEnd = Math.min(context.tokens.length, index + MAX_EVENT_TIMING_EXPRESSION_PARTS);
      while (eventEnd > index && context.tokens[eventEnd - 1].sourceEnd > span.end) eventEnd--;
      const event = resolveEventTimingExpression(words, index, eventEnd);
      if (!event) {
        // Keep every recognized target fact, but do not let a partial match
        // cover unrelated authored directions inside the same opaque nominal.
        if (!target.hasUnconsumedSource && !span.selectedNominal && !meridiemRange && !quantifier &&
            !DOSE_TARGET_NOMINAL_MODIFIERS.has(word) && !DOSE_TARGET_SLOT_HEADS.has(word) &&
            !MEDICATION_OBJECT_MODIFIERS.has(word) && !INSTRUCTION_NOMINAL_ARTICLES.has(word) &&
            !relationHasGrammarFeature(resolveActionRelationSurface(word), "timeComplement")) {
          const concept = resolveMedicationInstructionConcept(word, context.options);
          if (concept?.code !== "medication-dose" && concept?.code !== "product") {
            targetLexicon ??= medicationConditionLexicalFeatures(context.options?.locale ??
              inferMedicationLocale(context.state.input));
            if (!targetLexicon.medicationTargetReferences?.has(word)) target.hasUnconsumedSource = true;
          }
        }
        continue;
      }
      if (!selector) selectors.push(selector = {});
      for (let offset = 0; offset < event.length; offset++) qualifierTokens.add(index + offset);
      // The lexical governor may sit just outside the Time nominal's span.
      // Keep its exact qualified event even when the wider dose Object owns
      // the same words. Only a bare nominal denotes the broader family.
      const governor = index > 0 && context.tokens[index - 1].sourceStart >= frame.span.start
        ? MEAL_RELATION_BY_TOKEN.get(words[index - 1]) : undefined;
      const governed = governor && MEAL_TIMING_BY_RELATION.get(governor)?.get(event.timing);
      const exactEvent = governed ?? (directionalMealEvents.has(event.timing) ? event.timing : undefined);
      const members = exactEvent ? [exactEvent] : doseTargetEventFamily(event.timing);
      const clockRange = exactEvent ? undefined : DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event.timing);
      if (clockRange) {
        (target.clockRanges ??= []).push({ ...clockRange });
        (selector.clockRanges ??= []).push({ ...clockRange });
      }
      target.when = [...new Set([...(target.when ?? []), ...members])];
      if (!selector.when) selector.when = [];
      for (const member of members) if (selector.when.indexOf(member) < 0) selector.when.push(member);
    }
  }
  // A single named site can qualify coordinated times. Independently named
  // sites stay with their own slots; the aggregate retains cardinality only.
  let siteCount = 0, singleSite: typeof target.site;
  for (const selector of selectors) if (selector.site) {
    siteCount++;
    singleSite = selector.site;
  }
  if (!target.site && siteCount === 1) target.site = singleSite;
  let doseCount = 0, singleDose: typeof target.dose;
  for (const selector of selectors) if (selector.dose) {
    doseCount++;
    singleDose = selector.dose;
  }
  // One amount may qualify coordinated times. Independently quantified slots
  // keep their own amounts; the first must not prefilter the other members.
  if (doseCount === 1) target.dose = singleDose;
  else if (doseCount > 1) delete target.dose;
  // A separate locative daughter qualifies the selected dose/clock nominals.
  // Preserve each resolved anatomical member instead of comparing an opaque
  // coordinated display string with one administration's site.
  for (const argument of siteArguments) {
    const span = actionArgumentSpan(context.state.input, frame, argument);
    if (!span) continue;
    let index = context.tokens.findIndex(token => token.sourceStart >= span.start);
    if (index < 0) continue;
    let end = index;
    while (end < context.tokens.length && context.tokens[end].sourceEnd <= span.end) end++;
    const sites: NonNullable<typeof target.site>[] = [];
    let completeSite = true;
    while (index < end) {
      const site = withholdingSiteAt(context, frame, context.tokens, index, end);
      if (site) { sites.push(site.site); index = site.end; continue; }
      const word = words[index];
      if (DOSE_TARGET_NOMINAL_MODIFIERS.has(word) || DOSE_TARGET_QUANTIFIERS.has(word) ||
          LIST_SEPARATORS.has(word) || coordinationConnectorKind(word) !== "unknown") { index++; continue; }
      completeSite = false;
      index++;
    }
    if (!completeSite || !sites.length) {
      // Partial anatomy cannot donate only its dose to an unrestricted target.
      // Keep the complete locative for the existing unresolved-target path.
      if (sites.length) target.site ??= { text: argument.normalized ?? argument.text };
      continue;
    }
    if (sites.length === 1) target.site = sites[0];
    else {
      delete target.site;
      const qualified: typeof selectors = [];
      for (const selector of selectors.length ? selectors : [{}]) {
        // A shared locative fills missing anatomy; a named member keeps its
        // own site paired with its amount and clock exactly once.
        if (selector.site) qualified.push(selector);
        else for (const site of sites) qualified.push({ ...selector, site });
      }
      selectors = qualified;
    }
  }
  if (selectors.length > 1) {
    for (const selector of selectors) {
      selector.site ??= target.site;
      selector.dose ??= target.dose;
      if (target.hasUnconsumedSource) selector.hasUnconsumedSource = true;
      if (target.durationBounded) selector.durationBounded = true;
    }
    // Shared anatomy has been donated to missing members. It must not also
    // prefilter independently named sites carried by the member selectors.
    if (siteCount) delete target.site;
    target.members = selectors;
  }
  return target;
}

/** One typed effect shared by prefix/postfix IF constructions and the
 * medication adjunct sign. The condition owner and nominal target survive
 * until the related regimen daughters have been composed. */
function withholdingAdjunct(
  context: HpsgClauseContext,
  scope: HpsgConditionFeature,
  markerEnd: number,
  selectedGuard?: ParsedMedicationGuard
): HpsgClinicalAdjunctFeature | undefined {
  if (relationHasSemanticClass(scope.relation, "concessive")) return undefined;
  const range = { start: scope.sourceStart, end: scope.sourceEnd };
  let applicable: ParsedMedicationGuard | undefined;
  let guardSelected = false;
  const targets: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>[] = [];
  const selectedFrames: AdviceFrame[] = [];
  for (const frame of scope.frames) {
    if (!withholdsMedicationAdministration(context, frame)) continue;
    if (!guardSelected) {
      const cached = selectedGuard ?? medicationGuardForContext(context);
      applicable = cached?.start === range.start ? cached : undefined;
      // For a hold, "only if" adds nothing to "if": both name when to omit the dose.
      if (scope.relation === AdviceRelation.OnlyIf && !applicable?.alternative) applicable = undefined;
      guardSelected = true;
    }
    // An explicit ELSE branch does not invert the earlier permission guard.
    if (applicable?.alternative && applicable.alternative.end <= frame.span.start) continue;
    const target = withholdingDoseTarget(context, frame);
    target.sourceActionRanges = [{ ...frame.span }];
    for (const member of target.members ?? []) member.sourceActionRanges = target.sourceActionRanges;
    targets.push(target);
    selectedFrames.push(frame);
  }
  if (!targets.length) return undefined;
  // A choice of actions does not license a mandatory hold. Keep the full
  // conditional program for the instruction graph, before refining any verb.
  for (let i = 1; i < scope.frames.length; i++) {
    const left = scope.frames[i - 1], right = scope.frames[i];
    if ((selectedFrames.indexOf(left) >= 0 || selectedFrames.indexOf(right) >= 0) &&
        instructionActionsAreAlternatives(context, left.span.end, right.span.start) &&
        // An OR inside a shared prohibition forbids both actions. Independent
        // alternatives (skip the dose or call) do not require withholding.
        (sharedNegativeActionGroupStart(scope.frames, i) ?? i) === i)
      return undefined;
  }
  // All selected targets share this already closed conditional daughter.
  const guard = applicable && (range.end >= applicable.end ||
      !context.state.input.slice(range.end, applicable.end).trim()) ? applicable
    : parseMedicationGuard(context.state.input, context.tokens, true, context.options,
      { relation: scope.relation === AdviceRelation.OnlyIf ? AdviceRelation.If : scope.relation,
        start: range.start, markerEnd, end: range.end });
  if (!guard) return undefined;
  for (const frame of selectedFrames)
    refineMedicationInstructionWithholdingSense(frame, frameActionDefinition(frame, context.options));
  if (selectedFrames.length > 1) scope.targetRanges = selectedFrames.map(frame => frame.span);
  const condition = guard.condition.kind === "not" ? guard.condition.condition
    : { kind: "not" as const, condition: guard.condition };
  const dayInvariant = guard.sign.synsem.cont.clinicalAdjunct?.calendarDayCondition;
  const target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]> =
    targets.length === 1 ? targets[0] : { members: targets };
  const localRanges = [range];
  if (guard.alternative) {
    const alternative = guard.alternative;
    const fallback = getProceduralFrames(context).find(frame => frame.span.start >= alternative.end);
    const marker = context.tokens.findIndex(token =>
      guard.start <= token.sourceStart && token.sourceStart < guard.markerEnd);
    // A selected positive fallback owns its own guard alongside the
    // withheld sibling's target predicate. A procedural ELSE does not.
    if (guard.alternativeDoseStart !== undefined ||
        fallback && marker >= 0 && targetHasClinicalCondition(context, marker, fallback, guard)) {
      target.condition = condition;
      // The selected positive fallback also owns its alternative marker;
      // the intervening procedure and the dose retain their own ranges.
      localRanges.push(alternative);
    }
  }
  return {
    condition,
    ...(dayInvariant ? { calendarDayCondition: condition } : {}),
    conditionTarget: target,
    localRanges,
    evidence: [{
      rule: "hpsg.cx.medication-withholding-conditional",
      kind: "condition",
      ranges: localRanges
    }]
  };
}

/** Consume only the exact discontinuous ranges owned by the clinical sign. */
function clinicalRangeTokens(
  context: HpsgClauseContext,
  ranges: NonNullable<HpsgClinicalAdjunctFeature["localRanges"]>
) {
  return overlappingAvailableTokens(context,
    Math.min(...ranges.map(range => range.start)),
    Math.max(...ranges.map(range => range.end))
  ).filter(token => ranges.some(range =>
    token.sourceStart < range.end && range.start < token.sourceEnd));
}

/** Preserve the selected guard derivation and its independently typed scope. */
function medicationGuardSign(
  context: HpsgClauseContext,
  guard: ParsedMedicationGuard,
  withheld?: HpsgClinicalAdjunctFeature,
  scopedCondition?: HpsgConditionFeature
): HpsgSign | undefined {
  const tokens = overlappingAvailableTokens(context, guard.start, guard.end);
  if (!tokens.length) return undefined;
  let localRanges = withheld?.localRanges ?? [{ start: guard.start, end: guard.end }];
  if (guard.otherwise) localRanges = [...localRanges, guard.otherwise];
  const consumedTokens = clinicalRangeTokens(context, localRanges);
  const scope = clinicalAdjunctSign("hpsg.lex.clinical.condition", context, tokens, {
    condition: withheld?.condition ?? guard.condition,
    ...(withheld ? { conditionTarget: withheld.conditionTarget } : {}),
    localRanges,
    evidence: [{
      rule: "hpsg.lex.clinical.condition",
      kind: "condition",
      ranges: localRanges.map((range) => ({ ...range }))
    }]
  }, consumedTokens, scopedCondition);
  return scopeMedicationGuardSign(guard, scope);
}

export function medicationGuardLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.clinical.condition", (context, start) => {
    const lead = context.tokens[start];
    if (!lead || context.state.consumed.has(lead.index) ||
        !startsMedicationGuard(context, start)) {
      return [];
    }
    const guard = medicationGuardForContext(context);
    if (!guard) return [];
    // Discovery selects the consequent once. Clinical targets keep their head;
    // procedural targets still use the ordinary conditional scope construction.
    const discovery = conditionDiscovery(context);
    const clinical = discovery.signs.find(sign => sign.synsem.cont.scopedAdministrations?.some(
      scoped => scoped.condition.sourceStart === guard.start));
    if (clinical) return [clinical];
    const scoped = discovery.features.find(feature => feature.sourceStart === guard.start);
    const withheld = scoped && withholdingAdjunct(context, scoped, guard.markerEnd, guard);
    // The selected ordinary advice scope owns this predicate. A generic guard
    // must not reinterpret it as a condition on the standing medication.
    if (scoped && !withheld) return [];
    const sign = medicationGuardSign(context, guard, withheld, withheld ? scoped : undefined);
    return sign ? [sign] : [];
  });
}

/** Weekday/date omissions are typed adjuncts; projection applies them to cadence. */
/** Recognize a complement adjective plus a calendar-day noun. Its weekday
 * antecedent belongs to regimen composition, not this local lexical rule.
 * @param context Shared source tokens and lexical ownership.
 * @param start Optional preposition/determiner or first noun constituent.
 */
function weekdayComplementReferenceAt(context: HpsgClauseContext, start: number) {
  const token = context.tokens[start];
  const relation = token && resolveActionRelationSurface(normalizeTokenLower(token));
  const nominalStart = relation === AdviceRelation.On || relation === AdviceRelation.In ? start + 1 : start;
  const end = weekdayComplementNominalEnd(context.tokens, nominalStart, context.limit);
  if (end === undefined) return undefined;
  const tokens = tokensAvailable(context, start, end - start);
  if (!tokens) return undefined;
  const range = rangeFromTokens(tokens);
  if (!range) return undefined;
  const rule = "hpsg.lex.schedule.weekdayComplementReference";
  return lexicalSign({
    type: "schedule-sign", rule, tokens,
    synsem: {
      head: { schedule: { timingReference: "previous-weekday-complement" } },
      valence: { instructions: [{
        text: context.state.input.slice(range.start, range.end),
        evidence: [{ rule, spans: [{ ...range, text: context.state.input.slice(range.start, range.end) }],
          scheduleFields: ["timingReference"] }]
      }] },
      cont: { clauseKind: "administration" }
    },
    score: 48 + tokens.length
  });
}

export function weekdayComplementReferenceLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.schedule.weekdayComplementReference", (context, start) => {
    const sign = weekdayComplementReferenceAt(context, start);
    return sign ? [sign] : [];
  });
}

/** A withholding action can exclude calendar members for its selected dose
 * noun. The registered action, target NP and temporal argument already own
 * their meanings; a calendar exclusion must not apply to unrelated slots.
 * @param context Shared source action frames and lexical tokens.
 * @param start Explicit calendar-exclusion marker token.
 */
function targetedWithholdingCalendarAt(context: HpsgClauseContext, start: number) {
  const lead = context.tokens[start];
  if (!lead) return undefined;
  const word = normalizeTokenLower(lead);
  const action = resolveMedicationInstructionAction(word, context.options);
  const relation = resolveActionRelationSurface(word);
  const isExclusion = CALENDAR_EXCLUSION_TOKENS.has(word) || calendarExclusionPattern(medicationConditionLexicalFeatures(context.options?.locale).calendar).test(lead.original);
  const negativeLead = NEGATIVE_ACTION_DIRECTIVE_LEADS.has(word);
  if (!isExclusion && !action?.argumentParserConfig?.medicationConditionEffect &&
      !action?.primaryAdministrationHead && relation !== AdviceRelation.On && !negativeLead &&
      !weekdayNominalAt({ tokens: context.tokens, state: context.state, limit: context.limit }, start)) return undefined;
  const weekdayAt = (index: number, limit = context.limit) => {
    const on = context.tokens[index] && resolveActionRelationSurface(normalizeTokenLower(context.tokens[index])) === AdviceRelation.On;
    const head = index + (on ? 1 : 0);
    const nominal = weekdayNominalAt({ tokens: context.tokens, state: context.state, limit }, head);
    return nominal && !nominal.alternative ? { tokens: context.tokens.slice(head, nominal.end), dayOfWeek: nominal.dayOfWeek } : undefined;
  };
  for (const frame of getProceduralFrames(context)) {
    if (!withholdsMedicationAdministration(context, frame, true)) continue;
    if (frame.span.start === lead.sourceStart) {
      // The very same registered activity-day constituent can modify a
      // withholding head. Its inverse belongs to administration, with the
      // day-domain certificate retained; physical HOLD objects cannot enter
      // this construction because their valence was rejected above.
      for (const token of context.tokens) {
        if (token.sourceStart < frame.span.start || token.sourceEnd > frame.span.end) continue;
        const day = registeredActivityDayAt(context, token.index, true);
        const predicate = day?.synsem.cont.clinicalAdjunct?.condition;
        if (!day || !predicate) continue;
        const condition: MedicationCondition = predicate.kind === "not"
          ? predicate.condition : { kind: "not", condition: predicate };
        const range = { start: frame.span.start, end: frame.span.end };
        const members = overlappingAvailableTokens(context, range.start, range.end);
        refineMedicationInstructionWithholdingSense(frame, frameActionDefinition(frame, context.options));
        return clinicalAdjunctSign("hpsg.cx.medication-withholding-activity-day", context, members, {
          condition, calendarDayCondition: condition, conditionTarget: withholdingDoseTarget(context, frame), localRanges: [range],
          evidence: [{ rule: "hpsg.cx.medication-withholding-activity-day", kind: "condition", ranges: [range] }]
        });
      }
    }
    let rangeStart = frame.span.start, rangeEnd = frame.span.end;
    let calendarSpan: { start: number; end: number } | undefined;
    let hasSelectedCalendar = false;
    let hasTemporalBoundary = false;
    let excluded: FhirDayOfWeek[] = [];
    for (const argument of frame.args) {
      if (argument.role !== AdviceArgumentRole.Time &&
          !(frame.relation === AdviceRelation.On && argument.role === AdviceArgumentRole.Object)) continue;
      const argumentSpan = actionArgumentSpan(context.state.input, frame, argument);
      if (!argumentSpan) continue;
      const members = context.tokens.filter(token =>
        token.sourceStart >= argumentSpan.start && token.sourceEnd <= argumentSpan.end);
      if (!members.length) continue;
      const days = weekdayAt(members[0].index, members[members.length - 1].index + 1);
      if (!days || !days.tokens.every(token =>
        token.sourceStart >= argumentSpan.start && token.sourceEnd <= argumentSpan.end)) continue;
      const calendarRelation = argument.relation ?? frame.relation;
      if (relationHasSemanticClass(calendarRelation, "temporal")) {
        // The selected calendar still proves the omitted medication target.
        // Its directional boundary is local advice, not a recurring exclusion.
        refineMedicationInstructionWithholdingSense(frame, frameActionDefinition(frame, context.options));
        hasTemporalBoundary = true;
        continue;
      }
      for (const day of days.dayOfWeek) {
        if (excluded.indexOf(day) < 0) excluded.push(day);
      }
      const span = rangeFromTokens(days.tokens)!;
      calendarSpan = calendarSpan
        ? { start: Math.min(calendarSpan.start, span.start), end: Math.max(calendarSpan.end, span.end) }
        : span;
      hasSelectedCalendar = true;
    }
    if (hasTemporalBoundary) continue;
    if (isExclusion && frame.span.start >= lead.sourceEnd &&
        !context.state.input.slice(lead.sourceEnd, frame.span.start).trim()) rangeStart = lead.sourceStart;
    else if (relation === AdviceRelation.On && frame.span.start > lead.sourceStart) {
      const days = weekdayAt(start);
      const end = days?.tokens[days.tokens.length - 1]?.sourceEnd;
      if (!days || end === undefined || end > frame.span.start ||
          context.state.input.slice(end, frame.span.start).replace(/[,]/gu, '').trim()) continue;
      excluded = days.dayOfWeek;
      calendarSpan = rangeFromTokens(days.tokens);
      // This lexical constituent starts at its ON head. The preceding
      // sentence delimiter remains a separate connector daughter, not an
      // overlapping token silently consumed by a later lexical rule.
      rangeStart = lead.sourceStart;
    } else if (frame.span.start !== lead.sourceStart) continue;
    if (!excluded.length) {
      const next = context.tokens.findIndex(token => token.sourceStart >= frame.span.end);
      if (next < 0 || context.state.input.slice(frame.span.end, context.tokens[next].sourceStart).trim()) continue;
      const days = weekdayAt(next);
      if (!days) continue;
      excluded = days.dayOfWeek;
      calendarSpan = rangeFromTokens(days.tokens);
      rangeEnd = days.tokens[days.tokens.length - 1].sourceEnd;
    }
    // Medication target proof above also licenses whole-medication ellipsis.
    // The existing regimen binder supplies the connected standing dose scope.
    const target = withholdingDoseTarget(context, frame);
    const range = { start: rangeStart, end: rangeEnd };
    const members = overlappingAvailableTokens(context, range.start, range.end);
    refineMedicationInstructionWithholdingSense(frame, frameActionDefinition(frame, context.options));
    const selectedFrame = calendarSpan ? {
      ...frame,
      // Existing selected daughters retain their individual weekday meanings,
      // optional metadata and source spans. Only a newly attached calendar
      // supplies another Time argument; the binder does not rewrite its valence.
      args: hasSelectedCalendar ? frame.args : [...frame.args, {
        role: AdviceArgumentRole.Time,
        relation: AdviceRelation.On,
        text: context.state.input.slice(calendarSpan.start, calendarSpan.end),
        span: calendarSpan
      }],
      span: range,
      sourceText: context.state.input.slice(range.start, range.end)
    } : frame;
    return clinicalAdjunctSign("hpsg.cx.medication-withholding-calendar-target", context, members, {
      conditionTarget: { ...target, excludedWeekdays: excluded }, localRanges: [range],
      evidence: [{ rule: "hpsg.cx.medication-withholding-calendar-target", kind: "calendar-exclusion", ranges: [range] }]
    }, members, undefined, calendarSpan ? [{
      text: selectedFrame.sourceText!, frames: [selectedFrame],
      evidence: [{ rule: "hpsg.cx.medication-withholding-calendar-target", lexicalCategory: "instruction",
        spans: [{ ...range, text: selectedFrame.sourceText! }] }]
    }] : undefined);
  }
  return undefined;
}

/** A complete dose nominal owns the clock or event in the exception,
 * even when the same modifier could begin a positive cadence. */
function excludedDoseNominal(
  context: HpsgClauseContext, start: number, afterCue: number, end: number, beforeCourse: boolean,
  clockBoundary?: HpsgClauseContext["tokens"][number]
): HpsgSign | undefined {
  const nominal = overlappingAvailableTokens(context, afterCue, end);
  // A verified course duration closes the preceding dose nominal.
  // Its separating punctuation does not request another dose member.
  const last = nominal[nominal.length - 1];
  const separator = beforeCourse && last && (last.kind === LexKind.Punctuation || last.kind === LexKind.Separator) &&
    LIST_SEPARATORS.has(normalizeTokenLower(last)) ? nominal.pop() : undefined;
  if (!nominal.length || nominal[0].sourceStart < afterCue) return;
  const words = nominal.map(token => normalizeTokenLower(token));
  const clockStart = INSTRUCTION_NOMINAL_ARTICLES.has(words[0]) ? 1 : 0;
  // Only a provider-licensed clock may consume its adjacent terminal dot.
  // Other nominal readers retain the original sentence boundary.
  const suffix = clockBoundary?.sourceStart === end && clockBoundary.original === "." ? clockBoundary : undefined;
  const clockTokens = suffix ? [...nominal, suffix] : nominal;
  const pointClockAt = (index: number) => {
    const extended = suffix ? parseClockAt(clockTokens, index) : undefined;
    return extended && index + extended.tokens.length === clockTokens.length
      ? extended : parseClockAt(nominal, index);
  };
  const clock = pointClockAt(clockStart);
  // The anchor inside a dose nominal cannot double as a positive schedule.
  // If its trailing qualification has no unique attachment, keep a local
  // exception for review instead of applying it to every occurrence.
  const own = (count: number, target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>): HpsgSign => {
    const range = { start, end: nominal[count - 1].sourceEnd };
    const rule = "hpsg.lex.clinical.excluded-dose";
    const through = separator && count === nominal.length ? separator.sourceEnd : range.end;
    return clinicalAdjunctSign(rule, context, overlappingAvailableTokens(context, start, through), {
      conditionTarget: { ...target, localException: true },
      localRanges: [range], evidence: [{ rule, kind: "calendar-exclusion", ranges: [range] }]
    });
  };
  const doseHead = (word: string | undefined) => !!word && (DOSE_TARGET_SLOT_HEADS.has(word) ||
    resolveMedicationInstructionConcept(word, context.options)?.code === "medication-dose");
  // A dose head can take a point clock after it. A directional
  // governor or an incomplete complement cannot identify that slot.
  const headFirst = !clock && doseHead(words[clockStart]);
  const point = clockStart + 1 + (CLOCK_LEAD_TOKENS.has(words[clockStart + 1]) ? 1 : 0);
  const selectedClock = clock ?? (headFirst ? pointClockAt(point) : undefined);
  if (selectedClock) {
    if (suffix && selectedClock.tokens.indexOf(suffix) >= 0) nominal.push(suffix);
    const count = (headFirst ? point : clockStart + 1) + selectedClock.tokens.length;
    if (!headFirst && !doseHead(words[count - 1])) return;
    const tail = resolveActionRelationSurface(words[count] ?? "") === AdviceRelation.On ? count + 1 : count;
    const days = tail < nominal.length && weekdayNominalAt({ tokens: nominal, options: context.options }, tail);
    if (days) return own(days.end, { allocationUnresolved: true });
    let end = count;
    while (end < words.length && coordinationConnectorKind(words[end]) !== "unknown") {
      const length = medicationDoseSlotNominalEnd(words.slice(end + 1), context.options, true);
      if (!length) break;
      end += 1 + length;
    }
    return own(end, count === nominal.length ? { timeOfDay: [selectedClock.value] } : { allocationUnresolved: true });
  } else {
    const selected: MedicationDoseSlotEventSelection = {};
    const count = medicationDoseSlotNominalEnd(words, context.options, true, selected);
    if (!count) return;
    if (!selected.timing || selected.restrictive) return own(count, { allocationUnresolved: true });
    const event = selected.timing;
    // Use the same lexical event as a positive relative time. Its
    // governor can select sleep or waking as well as a meal.
    const relation = selected.relation;
    const governed = selected.eventStart !== undefined &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After || relation === AdviceRelation.With)
      ? relatedEventTimingExpression(words.slice(selected.eventStart), relation)?.timing : undefined;
    // A registered locative point governor does not displace its event.
    // Keep the bare daypart selector, including its actual clock range.
    if (relation && !governed && !relationHasGrammarFeature(relation, "directTimeRealization"))
      return own(count, { allocationUnresolved: true });
    const exact = governed ?? (directionalMealEvents.has(event) ? event : undefined);
    const range = exact ? undefined : DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event);
    return own(count, { when: exact ? [exact] : [...doseTargetEventFamily(event)],
      ...(range && { clockRanges: [{ ...range }] }) });
  }
}

export function calendarExclusionLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.clinical.calendar-exclusion", (context, start) => {
    const lead = context.tokens[start];
    if (!lead || context.state.consumed.has(lead.index)) return [];
    const lexicon = medicationConditionLexicalFeatures(context.options?.locale).calendar;
    // An anchored provider cue can span words without searching for a later
    // exclusion at each token. Reuse the selected span in the payload reader.
    const cueMatch = lexicon.startCue?.exec(context.state.input.slice(lead.sourceStart));
    const cue = cueMatch?.index === 0 && cueMatch[0].length
      ? { start: lead.sourceStart, end: lead.sourceStart + cueMatch[0].length } : undefined;
    const lower = normalizeTokenLower(lead);
    // "Not on Monday" and "but not on Monday" omit the day just as "except Monday" does.
    if (!cue && !CALENDAR_EXCLUSION_TOKENS.has(lower) && !((lower === "not" || lower === "but") &&
        calendarExclusionPattern(lexicon).exec(context.state.input.slice(lead.sourceStart))?.index === 0)) return [];
    const clauseBoundary = context.tokens.find((token, index) => {
      if (token.index >= context.limit || token.sourceStart <= lead.sourceStart ||
          (token.kind !== LexKind.Punctuation && token.kind !== LexKind.Separator) ||
          !hasStrongBoundary(token.original)) return false;
      const previous = context.tokens[index - 1];
      // A weekday period continues its list when the next registered weekday
      // or known date is adjacent or reached through declared list connectors.
      if (token.original !== "." || previous?.sourceEnd !== token.sourceStart) return true;
      if (!hasDayOfWeekMeaning(previous)) {
        const before = context.tokens[index - 2];
        const following = context.tokens[index + 1];
        return !(before && following && following.index < context.limit &&
          hasDayOfWeekMeaning(following) && parseClockAt([before, previous, token], 0));
      }
      let next = index + 1;
      while (next < context.tokens.length && context.tokens[next].index < context.limit &&
          (LIST_SEPARATORS.has(normalizeTokenLower(context.tokens[next])) ||
            coordinationConnectorKind(normalizeTokenLower(context.tokens[next])) !== "unknown")) next++;
      const member = context.tokens[next];
      if (!member || member.index >= context.limit) return true;
      if (hasDayOfWeekMeaning(member) ||
          context.dateSpans.some(span => span.start === member.sourceStart)) return false;
      // The exclusion already licenses yearless dates. Its punctuation boundary
      // must use the same date reader as the payload, without widening SIG scans.
      const date = parseMedicationDateListAt(context.state.input, member.sourceStart, context.options, true);
      return !date || date.unresolved || !date.events.length;
    });
    const clauseEnd = clauseBoundary?.sourceStart ?? context.state.input.length;
    const durationBoundary = trailingCourseDurationBoundary(
      context, lead.sourceStart, clauseEnd
    );
    const cadenceBoundary = followingCadenceBoundary(context, cue?.end ?? lead.sourceEnd, clauseEnd);
    const boundary = Math.min(durationBoundary ?? clauseEnd, cadenceBoundary ?? clauseEnd);
    const scopeEnd = context.state.input.slice(0, boundary).replace(/\s+$/u, "").length;
    const exclusion = matchCalendarExclusion(
      context.state.input,
      context.options,
      context.dateSpans,
      scopeEnd,
      lead.sourceStart,
      cue
    );
    if (!exclusion) {
      const targeted = targetedWithholdingCalendarAt(context, start);
      if (targeted) return [targeted];
      const slot = excludedDoseNominal(context, lead.sourceStart, cue?.end ?? lead.sourceEnd,
        durationBoundary ?? clauseEnd, durationBoundary !== undefined,
        durationBoundary === undefined ? clauseBoundary : undefined);
      if (slot) return [slot];
      // A registered activity DAY is a known calendar-domain predicate, even
      // when no static dates were supplied. Reuse its typed lexical sign before
      // falling back to source-only unknown-calendar preservation.
      const activityDay = registeredActivityDayAt(context, start);
      if (activityDay) return [activityDay];
      const range = {
        start: lead.sourceStart,
        end: scopeEnd
      };
      const tokens = overlappingAvailableTokens(context, range.start, range.end);
      if (!tokens.length) return [];
      return [clinicalAdjunctSign(
        "hpsg.lex.clinical.calendar-exclusion.unresolved",
        context,
        tokens,
        {
          unresolved: true,
          localRanges: [range],
          evidence: [{
            rule: "hpsg.lex.clinical.calendar-exclusion.unresolved",
            kind: "unresolved",
            ranges: [range]
          }]
        }
      )];
    }
    if (!tokenContainsOffset(context, start, exclusion.start)) return [];
    const tokens = overlappingAvailableTokens(context, exclusion.start, exclusion.end);
    if (!tokens.length) return [];
    return [clinicalAdjunctSign("hpsg.lex.clinical.calendar-exclusion", context, tokens, {
      excludedDates: exclusion.dates,
      excludedWeekdays: exclusion.excluded,
      localRanges: [{ start: exclusion.start, end: exclusion.end }],
      evidence: [{
        rule: "hpsg.lex.clinical.calendar-exclusion",
        kind: "calendar-exclusion",
        ranges: [{ start: exclusion.start, end: exclusion.end }]
      }]
    })];
  });
}

function isSafetyTarget(
  context: HpsgClauseContext, frame: ReturnType<typeof getProceduralFrames>[number],
  selected: ReturnType<typeof frameActionDefinition>
): boolean {
  if (frame.polarity === AdvicePolarity.Negate) return true;
  // Selected identity owns code collisions; unresolved lexical frames can
  // still carry a surface rather than a saved predicate code.
  const definition = selected ?? resolveMedicationInstructionAction(frame.predicate.lemma, context.options);
  return definition?.safetyScopeTarget === true;
}

function isScopeTarget(context: HpsgClauseContext, frame: ReturnType<typeof getProceduralFrames>[number]): boolean {
  const definition = frameActionDefinition(frame, context.options);
  return Boolean(
    definition?.procedural || isConditionalAdviceFrame(context, frame) ||
    isSafetyTarget(context, frame, definition)
  );
}

/** A selected positive dose keeps an already licensed clinical condition.
 * Unknown predicates and procedural/negative targets retain their scope owner. */
function targetHasClinicalCondition(
  context: HpsgClauseContext, start: number, frame: AdviceFrame, guard: ParsedMedicationGuard | undefined
): boolean {
  // A workflow head can be excluded from procedural lexical admission while
  // its complements still belong to a procedure rather than an administration.
  if (isProceduralInstructionFrame(context, frame) ||
      sourceRangeAttachmentClass(context, frame.span.start, frame.span.end) !== "administration") return false;
  const lead = context.tokens[start];
  if (guard && guard.start <= lead.sourceStart && lead.sourceStart < guard.markerEnd) return true;
  return prnAt(context, start).some(sign => {
    const requests = sign.synsem.valence.prn?.lookupRequests;
    return Boolean(requests?.length && requests.every(request => request.canonical));
  });
}

/** The clinical consequent already selected by the conditional owner retains
 * source scope without becoming a procedure or losing its medication head. */
function selectedClinicalGuardSign(
  context: HpsgClauseContext, start: number, relation: AdviceRelation,
  frame: AdviceFrame, guard: ParsedMedicationGuard | undefined, frames: readonly AdviceFrame[]
): HpsgSign | undefined {
  const lead = context.tokens[start];
  if (!guard || lead.sourceStart < guard.start || lead.sourceStart >= guard.markerEnd) return undefined;
  // Only an activity wholly owned by this antecedent needs graph exclusion.
  // The default cached guard already has its ordinary clinical lexical path.
  // A locally selected guard uses that same construction without extra scope data.
  if (!frames.some(candidate => candidate.span.start >= guard.start && candidate.span.end <= guard.end)) {
    return guard === medicationGuardForContext(context) ? undefined : medicationGuardSign(context, guard);
  }
  const condition: HpsgConditionFeature = {
    relation, text: guard.text,
    fullText: context.state.input.slice(Math.min(guard.start, frame.span.start), Math.max(guard.end, frame.span.end)).trim(),
    sourceStart: guard.start, sourceEnd: guard.end,
    targetStart: frame.span.start, targetEnd: frame.span.end,
    safety: false, frames: [frame]
  };
  return medicationGuardSign(context, guard, undefined, condition);
}

function hasStrongBoundary(text: string): boolean {
  return /[.!?;]/u.test(text);
}

/** A complete cadence can continue a registered dotted dose unit. The period
 * still separates independent directions when the intervening text has no
 * single cadence daughter. */
function dottedDoseCadenceBeforeGuard(context: HpsgClauseContext, doseEnd: number, guardIndex: number): boolean {
  const dotIndex = context.tokens.findIndex(token => token.sourceStart === doseEnd);
  if (dotIndex < 1 || dotIndex + 1 >= guardIndex || !dottedDoseUnitAt(context.tokens, dotIndex - 1)) return false;
  return recurrenceFillsSpan(context, dotIndex + 1, guardIndex);
}

function conditionTokens(
  context: HpsgClauseContext,
  startSource: number,
  endSource: number
) {
  return context.tokens.filter((token) =>
    token.sourceStart >= startSource && token.sourceEnd <= endSource && !context.state.consumed.has(token.index)
  );
}

/** The selected guard already owns its complete Boolean predicate and any
 * independent-limit boundary; the condition consumer retains that extent. */
function postfixConditionEnd(
  context: HpsgClauseContext, start: number, guard: ParsedMedicationGuard | undefined
): number {
  const first = context.tokens[start];
  if (!first) return 0;
  const predicateEnd = guard?.start === first.sourceStart ? guard.end : first.sourceStart;
  let end = guard && guard.start <= first.sourceStart && first.sourceStart < guard.markerEnd
    ? guard.alternative?.start ?? context.state.input.length : context.state.input.length;
  for (const cycle of cycleSchedulesForContext(context)) {
    if (cycle.start >= end) break;
    if (cycle.start > predicateEnd && cycle.maxTreatmentDays !== undefined) {
      end = cycle.start;
      break;
    }
  }
  // A postfix predicate ends before the next coordinated action clause.
  // The selected action and existing connector tokens own this boundary;
  // an activity inside an already admitted predicate remains inside it.
  for (const frame of getProceduralFrames(context)) {
    if (frame.span.start < first.sourceEnd ||
        guard && guard.start === first.sourceStart && frame.span.start < guard.end) continue;
    let boundary = context.tokens.findIndex(token => token.sourceStart >= frame.span.start);
    const actionStart = boundary;
    while (boundary > start + 1 && (LIST_SEPARATORS.has(normalizeTokenLower(context.tokens[boundary - 1])) ||
        coordinationConnectorKind(normalizeTokenLower(context.tokens[boundary - 1])) !== "unknown")) boundary--;
    if (boundary < actionStart) {
      end = Math.min(end, context.tokens[boundary].sourceStart);
      break;
    }
  }
  for (let index = start + 1; index < context.limit; index += 1) {
    const current = context.tokens[index];
    if (!current || current.sourceStart >= end) break;
    if (/^[.;!?]$/u.test(current.original.trim()) ||
        isIndependentAdviceConditionLead(context, index, predicateEnd)) {
      end = current.sourceStart;
      break;
    }
    if (current.sourceStart < predicateEnd) continue;
    const maximumHead = maximumCountLeadAt(context, index);
    if (!maximumHead) continue;
    const maximum = maximumDosePerPeriodAt(context, index, maximumHead) ??
      maximumOccurrenceAt(context, index, maximumHead);
    if (maximum) {
      // A complete lexical PRN predicate has no comparative complement;
      // an opaque observation history can still own the following count.
      if (!isIndependentMaximum(context, index, maximum,
          index === start + 2 && hasPrnMeaning(context.tokens[start + 1]) ? "prn" : "unresolved")) continue;
    } else if (maximumHead.headStart !== index) continue;
    end = current.sourceStart;
    break;
  }
  return end;
}

export function conditionLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.condition", (context, start) => {
    const lead = context.tokens[start];
    if (!lead || context.state.consumed.has(lead.index)) return [];
    const calendarWithholding = targetedWithholdingCalendarAt(context, start);
    if (calendarWithholding) return [calendarWithholding];
    if (actionEventRelationAt(context, start)) return [];
    const lexicon = medicationConditionLexicalFeatures(context.options?.locale);
    const lower = normalizeTokenLower(lead);
    const lexicalConditional = (lexicon.circumstantialCue?.test(lower) || lexicon.tokenCue.test(lower))
      ? medicationGuardLeadLexeme(context.state.input.slice(lead.sourceStart), true, lexicon) : undefined;
    const holdReason = lower === AdviceRelation.For && start > 0 &&
      getProceduralFrames(context).some(frame => frame.span.end === context.tokens[start - 1].sourceEnd &&
        withholdsMedicationAdministration(context, frame));
    const relation = holdReason || lexicalConditional?.start === 0 && lexicalConditional.circumstantial
      ? AdviceRelation.If : resolveActionRelationSurface(lower) ?? restrictedConditionRelation(lower,
        context.tokens[start + 1] && normalizeTokenLower(context.tokens[start + 1]));
    if (!relation || !relationHasGrammarFeature(relation, "conditionalTail")) return [];
    const selectedOwner = conditionalAdviceOwnerAt(context, start);
    if (!selectedOwner && (hasSelectedProcedurePrn(context, start) ||
        relationHasGrammarFeature(relation, "symptomOnsetPrnLead") && hasSymptomOnsetPrnAt(context, start))) return [];

    const frames = getProceduralFrames(context).slice().sort((a, b) =>
      a.span.start - b.span.start || a.span.end - b.span.end
    );

    const concession = relationHasSemanticClass(relation, "concessive");
    let guard = concession ? undefined : medicationGuardForContext(context);
    const markerEnd = lexicalConditional?.start === 0
      ? lead.sourceStart + lexicalConditional.end
      : relation === AdviceRelation.OnlyIf ? context.tokens[start + 1].sourceEnd : lead.sourceEnd;
    if (!concession && (!guard || lead.sourceStart < guard.start || lead.sourceStart >= guard.markerEnd)) {
      // The registered conditional lead uses the same predicate/consequent
      // composition as other clinical guards, with or without an activity.
      guard = parseMedicationGuard(context.state.input, context.tokens, undefined, context.options,
        { relation, start: lead.sourceStart, markerEnd });
    }
    const countedAntecedent = selectedOwner ? countedAdviceAntecedentAt(context, start) : undefined;
    if (countedAntecedent !== undefined) guard = undefined;
    const postfixOwner = selectedOwner && selectedOwner.span.end <= lead.sourceStart ? selectedOwner : undefined;
    // In "avoid X unless ..., do Y", the immediately preceding directive
    // owns the exception. The comma begins a new, independent directive.
    const trailingException = relation === AdviceRelation.Unless && frames.some(frame =>
      frame.span.end <= lead.sourceStart && !context.state.input.slice(frame.span.end, lead.sourceStart).trim() &&
      isScopeTarget(context, frame));
    let nextIndex = -1;
    for (let index = 0; !postfixOwner && !trailingException && index < frames.length; index++) {
      const frame = frames[index];
      if (guard?.alternative && frame.span.start >= guard.alternative.start) break;
      if (frame.span.start < lead.sourceEnd || selectedOwner && frame.span.start < selectedOwner.span.start) continue;
      // An activity inside the admitted predicate is not its consequent.
      if (guard && guard.start <= frame.span.start && frame.span.start < guard.end) continue;
      // A completed directive ends this conditional's target search.
      if (hasConditionalAdviceBoundary(context, lead.sourceEnd, frame.span.start, countedAntecedent ?? guard?.end ?? lead.sourceEnd, start)) break;
      // Select the positive dose before procedural eligibility can skip it.
      // Its clinical condition cannot transfer to later counseling.
      if (!concession && targetHasClinicalCondition(context, start, frame, guard)) {
        const sign = selectedClinicalGuardSign(context, start, relation, frame, guard, frames);
        return sign ? [sign] : [];
      }
      if (isScopeTarget(context, frame)) {
        nextIndex = index;
        break;
      }
    }
    if (nextIndex >= 0) {
      const program = countedAntecedent !== undefined ? conditionalAdviceProgramAt(context, start)!
        : prefixProgram(context, nextIndex, frames, guard?.alternative?.start);
      const targetStart = program[0].span.start;
      const targetEnd = program[program.length - 1].span.end;
      const tokens = conditionTokens(context, lead.sourceStart, targetStart);
      if (!tokens.length) return [];
      const conditionEnd = Math.max(...tokens.map((token) => token.sourceEnd));
      // The comma and selected sequence marker belong to the consequent link.
      // Keep their authored relation extent while bounding only its predicate.
      const marker = tokens[tokens.length - 1];
      const beforeSequence = tokens[tokens.length - 2];
      const predicateEnd = ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(marker))
        ? beforeSequence?.original === "," ? beforeSequence.sourceStart : marker.sourceStart
        : conditionEnd;
      const text = context.state.input.slice(lead.sourceStart, conditionEnd).trim();
      const fullText = context.state.input.slice(lead.sourceStart, targetEnd).trim();
      const safety = program.some((frame) => frame.polarity === AdvicePolarity.Negate ||
        isSafetyTarget(context, frame, frameActionDefinition(frame, context.options)));
      const condition: HpsgConditionFeature = {
        relation, text, fullText, sourceStart: lead.sourceStart, sourceEnd: conditionEnd,
        targetStart, targetEnd, safety, frames: program,
        ...closedInstructionPredicate(context.state.input, context.tokens, markerEnd, predicateEnd,
          medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(text)), context.options)
      };
      const withheld = withholdingAdjunct(context, condition, markerEnd, guard);
      return [lexicalSign({
        type: "conditional-sign",
        rule: "hpsg.lex.condition",
        tokens,
        consumedTokenIndices: withheld?.localRanges
          ? clinicalRangeTokens(context, withheld.localRanges).map(token => token.index) : undefined,
        synsem: {
          head: {},
          valence: {},
          cont: {
            clauseKind: "administration",
            condition,
            ...(withheld ? { clinicalAdjunct: withheld } : {})
          }
        },
        score: 34 + tokens.length + program.length * 3
      })];
    }

    const previous = postfixOwner ?? frames
      .filter((frame) => frame.span.end <= lead.sourceStart &&
        ((!concession && targetHasClinicalCondition(context, start, frame, guard)) || isScopeTarget(context, frame)))
      .sort((a, b) => b.span.end - a.span.end)[0];
    if (!previous) return [];
    const gap = context.state.input.slice(previous.span.end, lead.sourceStart);
    if (hasStrongBoundary(gap) && (!guard || !dottedDoseCadenceBeforeGuard(context, previous.span.end, start))) return [];
    if (!concession && targetHasClinicalCondition(context, start, previous, guard)) {
      const sign = selectedClinicalGuardSign(context, start, relation, previous, guard, frames);
      return sign ? [sign] : [];
    }
    // The shared postfix owner already proved an empty gap or complete cadence.
    if (gap.trim() && !postfixOwner && !explicitlySequences(context, previous.span.end, lead.sourceStart)) return [];
    const conditionEnd = postfixConditionEnd(context, start, guard);
    const tokens = conditionTokens(context, lead.sourceStart, conditionEnd);
    if (!tokens.length) return [];
    const sourceEnd = Math.max(...tokens.map((token) => token.sourceEnd));
    const text = context.state.input.slice(lead.sourceStart, sourceEnd).trim();
    const program = postfixOwner ? conditionalAdviceProgramAt(context, start)! : [previous];
    const targetStart = program[0].span.start;
    // The selected postfix owner admits only a complete cadence in this gap.
    // Include that daughter in the target constituent, leaving later caps outside.
    const targetEnd = postfixOwner && gap.trim() ? context.tokens[start - 1].sourceEnd : previous.span.end;
    const fullText = context.state.input.slice(targetStart, sourceEnd).trim();
    const safety = program.some(frame => frame.polarity === AdvicePolarity.Negate ||
      isSafetyTarget(context, frame, frameActionDefinition(frame, context.options)));
    const condition: HpsgConditionFeature = {
      relation, text, fullText, sourceStart: lead.sourceStart, sourceEnd,
      targetStart, targetEnd, safety, frames: program,
      ...closedInstructionPredicate(context.state.input, context.tokens, markerEnd, sourceEnd,
          medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(text)), context.options)
    };
    const withheld = withholdingAdjunct(context, condition, markerEnd, guard);
    return [lexicalSign({
      type: "conditional-sign",
      rule: "hpsg.lex.condition",
      tokens,
      consumedTokenIndices: withheld?.localRanges
        ? clinicalRangeTokens(context, withheld.localRanges).map(token => token.index) : undefined,
      synsem: {
        head: {},
        valence: {},
        cont: {
          clauseKind: "administration",
          condition,
          ...(withheld ? { clinicalAdjunct: withheld } : {})
        }
      },
      score: 34 + tokens.length
    })];
  });
}


const CONDITION_FEATURE_CACHE = new WeakMap<HpsgClauseContext, {
  signs: HpsgSign[]; features: HpsgConditionFeature[];
}>();

function conditionDiscovery(context: HpsgClauseContext) {
  const cached = CONDITION_FEATURE_CACHE.get(context);
  if (cached) return cached;
  const result = { signs: [] as HpsgSign[], features: [] as HpsgConditionFeature[] };
  const rule = conditionLexicalRule();
  const { frontedConditionSpans: opaqueSpans } = getProceduralActionProgram(context);
  let opaqueIndex = 0;
  for (let index = 0; index < context.limit; index += 1) {
    if (opaqueSpans) {
      const token = context.tokens[index];
      let span = opaqueSpans[opaqueIndex];
      while (span && span.end <= token.sourceStart) span = opaqueSpans[++opaqueIndex];
      if (span && span.start <= token.sourceStart && token.sourceEnd <= span.end) continue;
    }
    for (const sign of rule.match(context, index)) {
      result.signs.push(sign);
      const condition = sign.synsem.cont.condition;
      // Source-order discovery sees the complete antecedent before its
      // repeated-marker suffixes. That constituent owns one scope obligation
      // for its exact target; a contained suffix cannot close independently.
      if (condition && !result.features.some((candidate) =>
        candidate.targetStart === condition.targetStart && candidate.targetEnd === condition.targetEnd &&
        candidate.sourceStart <= condition.sourceStart && condition.sourceEnd <= candidate.sourceEnd
      )) result.features.push(condition);
    }
  }
  CONDITION_FEATURE_CACHE.set(context, result);
  return result;
}

export function getConditionFeatures(context: HpsgClauseContext): HpsgConditionFeature[] {
  return conditionDiscovery(context).features;
}
