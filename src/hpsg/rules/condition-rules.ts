import { containingRanges } from "../source-ranges";
import { markDetachedWithholdingSense, publishMixedWithholdingCalendar, WithholdingSources } from "../withholding-source";
import { conditionInputToken, type HpsgConditionInput } from "../condition-input";
import { preserveSelectedActionOrigin } from "../../action-origin";
import {
  DOSE_TARGET_DAYPART_CLOCK_RANGES, DOSE_TARGET_EVENT_MEMBERS, mapIntervalUnit
} from "../../timing-period";
import { absorbsIndicationAndPredicate, indicationDoseAt, prnAt } from "./prn-rules";
import { hasAdviceArgumentFacts } from "../../advice";
import { canPlanNativeUnification } from "../native-unification-context";
import { argumentEventTiming, selectedDirectClock, terminalDirectionalClock } from "../../instruction-graph-ownership";
import { intrinsicActionDirective, permissiveAction } from "../action-binding";
import { actionActivityForm, actionDirectiveLicenseAt, actionMatchAt, unresolvedHourAt } from "../../instruction-action-parser";
import { combineSignFeatureStructures, signFeatureStructure, synsemFeatureStructure } from "../feature-structure";
export { actionArgumentSpan } from "../procedural-context";
import { medicationConditionLexicalFeatures, type MedicationConditionLexicalFeatures } from "../../medication-condition";
import { inferMedicationLocale } from "../../locale-detection";
import { incompleteClockRangeAt, medicationAmountAt } from "../quantity-lexicon";
import { CALENDAR_EXCLUSION_TOKENS, CLOCK_LEAD_TOKENS, clockRangeAt, doseIntervalPositionAt, framedClockRangeAt, parseClockAt } from "../lexical-classes";
import { isMedicationAdministrationMethod } from "../method-lexicon";
import { frameActionDefinition } from "../../instruction-graph-ownership";
import { parseQuantityArgument } from "../../instruction-action-parser";
import { lookupBodySiteDefinition, resolveBodySiteLexemeMeaning } from "../../body-site-grammar";
import { AdviceArgumentRole, AdviceFrame, AdviceModality, AdvicePolarity, AdviceRelation, EventTiming, FhirDayOfWeek, MedicationCondition, ParseOptions, type TextRange } from "../../types";
import {
  findMedicationDateListSpans,
  MedicationDateListMatch,
  parseMedicationDateListAt
} from "../../date-interpretation";
import { resolveMedicationInstructionAction, medicationInstructionActionTypedWithholdingTarget, refineMedicationInstructionWithholdingSense } from "../../instruction-action-terminology";
import { getMedicationInstructionConcept, isMedicationDosageFormConcept, resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import { conditionTokens, intrinsicConditionCandidatesAt, intrinsicConditionMarkerAt, otherwiseConditionMarkerAt, guardHasMeasurement } from "../constructions";
import {
  relationHasGrammarFeature,
  relationHasSemanticClass,
  resolveActionRelationSurface
} from "../../relation-terminology";
import { actionArgumentSpan, actionCandidatePositions, getInstructionActionCandidates, prepareInstructionCandidates } from "../procedural-context";
import { clinicalQuantityAt } from "./clinical-quantity-rules";
import { ACTION_DIRECTIVE_PREFIXES, sequenceConnectorEnd, LIST_SEPARATORS, coordinationConnectorKind, CALENDAR_EXCLUSION_DAY_HEADS, NEGATIVE_ACTION_DIRECTIVE_LEADS, SUPPLEMENTAL_DOSE_MODIFIERS, DOSE_TARGET_QUANTIFIERS, DOSE_TARGET_MERIDIEM_CLOCK_RANGES, DOSE_TARGET_NOMINAL_MODIFIERS, DOSE_TARGET_SLOT_HEADS, MEDICATION_OBJECT_MODIFIERS, INSTRUCTION_NOMINAL_ARTICLES, DOSE_INTERVAL_DETERMINERS, MEAL_RELATION_BY_TOKEN, MEAL_TIMING_BY_RELATION } from "../lexical-classes";
import { EVENT_TIMING_TOKENS, normalizeBodySiteKey } from "../../maps";
import { isMedicationDoseSlotNominal, medicationDoseSlotNominalEnd, type MedicationDoseSlotEventSelection, MAX_EVENT_TIMING_EXPRESSION_PARTS, resolveEventTimingExpression } from "../../event-timing-expression";
import { CLOCK_WINDOW_HEADS, hasCadenceOrLimit, closedCadenceNominalEnd, coordinatedWeekdayTimeAt, weekdayNominalPrefixAt, countAndDurationRule, countFrequencyRule, timingLexicalRule, eventTimingPhraseRule } from "./timing-rules";
import { eventOffsetMinutes, eventOffsetQuantityAt, eventExpressionPartsAt, relatedEventTimingExpression } from "../event-lexicon";
import { LexKind } from "../../lexer/token-types";
import { isClockTimeArgument, isWeekdayTimeArgument } from "../../action-complements";
import { dottedDoseUnitAt, tokenBoundaryAtOrAfter } from "../../lexer/lex";
import { hasDayOfWeekMeaning, hasPrnMeaning, hasSiteMeaningCandidate } from "../../lexer/meaning";
import { getDoseUnitKind, getQuantityDurationUnit, normalizeUnit } from "../../unit-lexicon";
import { explicitDoseLexicalEnd } from "./core-rules";
import { siteLexicalRule } from "./site-rules";
import { governedWeekdayComplementEnd } from "../timing-lexicon";
import {
  HpsgClauseContext,
  isMedicationGuardMarker,
  lexicalRule,
  contextDateAt,
  tokensAvailable,
  rangeFromTokens,
  normalizeTokenLower,
  parseClockToken,
  registeredActivityDayNominalAt
} from "../rule-context";
import {
  HpsgClinicalAdjunctFeature,
  HpsgInstructionWithholdingDaughter,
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

let followingCadenceLexicalRules: readonly HpsgLexicalRule<HpsgClauseContext>[] | undefined;
function followingCadenceRules() {
  return followingCadenceLexicalRules ??= [eventTimingPhraseRule(), timingLexicalRule(), countFrequencyRule()];
}

/** An exclusion's unresolved nominal must not consume a following complete
 * cadence sign. This lightweight scan runs only for an explicit exclusion
 * cue and reuses the installed timing grammar, rather than reparsing text.
 */
function followingCadenceBoundary(
  context: HpsgClauseContext,
  exclusionLeadEnd: number,
  clauseEnd: number
): number | undefined {
  // A complete weekday nominal closes before a new registered medication
  // head. Its complement can now be a chart-owned event phrase, so a lexical
  // timing-rule query is neither necessary nor sufficient to delimit it.
  const first = context.tokens.findIndex(token => token.sourceStart >= exclusionLeadEnd);
  const weekdays = first >= 0 ? weekdayNominalPrefixAt(context, first) : undefined;
  const connector = weekdays ? context.tokens[weekdays.end] : undefined;
  const connectorKind = connector ? coordinationConnectorKind(normalizeTokenLower(connector)) : "unknown";
  const outerConnector = connector && (connectorKind !== "unknown" ||
    LIST_SEPARATORS.has(normalizeTokenLower(connector)));
  const following = weekdays && (!weekdays.pendingMember || outerConnector)
    ? context.tokens[weekdays.end + (outerConnector ? 1 : 0)] : undefined;
  if (following && following.sourceStart < clauseEnd &&
      isMedicationAdministrationMethod(normalizeTokenLower(following), context.options) &&
      !resolveMedicationInstructionAction(normalizeTokenLower(following), context.options)?.procedural)
    // A declared list separator closes this fronted calendar nominal; an
    // overt logical coordinator remains available to the outer construction.
    return connector && connectorKind !== "unknown"
      ? connector.sourceStart : following.sourceStart;
  for (const token of context.tokens) {
    if (token.sourceStart < exclusionLeadEnd || token.sourceStart >= clauseEnd ||
        context.state.consumed.has(token.index)) continue;
    for (const rule of followingCadenceRules()) {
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

/** A closed calendar nominal can precede an outer coordinated event complement. */
function calendarPrefixBeforeTime(
  context: HpsgClauseContext, exclusionLeadEnd: number, scopeEnd: number
): number | undefined {
  const first = context.tokens.findIndex(token => token.sourceStart >= exclusionLeadEnd);
  const outer = first >= 0 ? coordinatedWeekdayTimeAt(context, first, scopeEnd) : undefined;
  if (outer !== undefined) return outer;
  const nominal = first >= 0 ? weekdayNominalPrefixAt(context, first) : undefined;
  // The date lexer and the weekday nominal can each license a complete
  // prefix. A connector before another temporal head is not a list member.
  let end = nominal?.pendingMember ? nominal.end : -1;
  if (end < 0 && first >= 0) {
    const date = contextDateAt(context, context.tokens[first].sourceStart);
    if (!date || date.unresolved || !date.events.length) return undefined;
    end = first;
    while (end < context.limit && context.tokens[end].sourceStart < date.end) end++;
  }
  if (end < 0 || end + 1 >= context.limit) return undefined;
  const connector = context.tokens[end], head = context.tokens[end + 1];
  if (!connector || !head || head.sourceStart >= scopeEnd ||
      coordinationConnectorKind(normalizeTokenLower(connector)) === "unknown") return undefined;
  // A new measured Dose can start a conjunct in its own right.
  // Leave its amount and timing for the ordinary Dose and Event signs.
  const dose = explicitDoseLexicalEnd(context.tokens, end + 1, context.options, context.limit);
  if (dose !== undefined && context.tokens[dose - 1].sourceEnd <= scopeEnd) return connector.sourceStart;
  const start = CLOCK_LEAD_TOKENS.has(normalizeTokenLower(head)) ? end + 2 : end + 1;
  const clock = parseClockAt(context.tokens, start, context.limit, context.state.consumed);
  if (clock && clock.tokens[clock.tokens.length - 1].sourceEnd <= scopeEnd) return connector.sourceStart;
  // An offset starts the same Event complement as a bare relation.
  // Only a complete licensed Event closes the preceding calendar here.
  const offset = eventOffsetQuantityAt(context, end + 1);
  const index = offset?.next ?? end + 1;
  const lead = context.tokens[index];
  if (!lead || index >= context.limit || lead.sourceStart >= scopeEnd) return undefined;
  const relation = MEAL_RELATION_BY_TOKEN.get(normalizeTokenLower(lead));
  if (!relation) return undefined;
  const event = eventExpressionPartsAt(context, index + 1);
  const selected = relatedEventTimingExpression(event.parts, relation);
  return selected && event.members[selected.length - 1].sourceEnd <= scopeEnd ? connector.sourceStart : undefined;
}

let courseDurationRule: HpsgLexicalRule<HpsgClauseContext> | undefined;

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
    for (const sign of (courseDurationRule ??= countAndDurationRule()).match(context, index)) {
      if (sign.synsem.head.schedule?.duration === undefined || !sign.tokens.length) continue;
      const start = Math.min(...sign.tokens.map((item) => item.sourceStart));
      const end = Math.max(...sign.tokens.map((item) => item.sourceEnd));
      if (start <= exclusionStart || end > clauseEnd) continue;
      if (!/^[\s.,!?]*$/u.test(context.state.input.slice(end, clauseEnd))) {
        // A registered phase connector also closes the local Course.
        // Its successor cannot be part of the excluded dose nominal.
        let next = sign.tokens[sign.tokens.length - 1].index + 1;
        while (next < context.limit && LIST_SEPARATORS.has(normalizeTokenLower(context.tokens[next]))) next++;
        if (next >= context.limit || context.tokens[next].sourceStart >= clauseEnd) continue;
        const successor = sequenceConnectorEnd(context.tokens, next);
        if ((successor === undefined || successor >= context.limit ||
            context.tokens[successor].sourceStart >= clauseEnd) && !guardedCourseEnd(context, next, clauseEnd)) continue;
      }
      boundary = boundary === undefined ? start : Math.min(boundary, start);
    }
  }
  return boundary;
}

/** A complete predicate or need after a Course stays with its own
 * administration. Do not absorb it into an earlier exclusion nominal. */
function guardedCourseEnd(context: HpsgClauseContext, at: number, end: number): boolean {
  const closes = (sign: HpsgSign): boolean => {
    let next = sign.span.end;
    while (next < context.limit && LIST_SEPARATORS.has(normalizeTokenLower(context.tokens[next]))) next++;
    if (next >= context.limit || context.tokens[next].sourceStart >= end) return true;
    const successor = sequenceConnectorEnd(context.tokens, next);
    return successor !== undefined && successor < context.limit && context.tokens[successor].sourceStart < end;
  };
  if (intrinsicConditionCandidatesAt(context, at).some(sign =>
      sign.synsem.valence.instructionCondition?.clinicalGuard && closes(sign))) return true;
  return prnAt(context, at).some(sign => {
    const need = sign.synsem.valence.prn;
    if (!need || !closes(sign)) return false;
    if (!need.conditional || need.reasonText) return true;
    // A multi-token indication such as “when needed” supplies its own
    // predicate. A bare conditional marker still needs a complement.
    const marker = intrinsicConditionMarkerAt(context, at);
    return !!marker && !!need.sourceRange && need.sourceRange.end > marker.markerEnd;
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
    const site = resolveBodySiteLexemeMeaning(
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

/** The Time argument must be a complete nominal. A weekday list can
 * coordinate with an already resolved event-date constituent. Only actual
 * schedule daughters can subsequently supply either exclusion. */
export function completeWithholdingCalendar(
  context: HpsgClauseContext, tokens: HpsgClauseContext["tokens"], relation: AdviceFrame["args"][number]["relation"]
): boolean {
  return !!withholdingCalendarNominal(context, tokens, relation);
}

function withholdingCalendarNominal(
  context: HpsgClauseContext, tokens: HpsgClauseContext["tokens"], relation: AdviceFrame["args"][number]["relation"]
) {
  const calendar = weekdayNominalPrefixAt({ tokens, options: context.options }, 0);
  if (!calendar || calendar.alternative) return;
  if (!calendar.pendingMember) return calendar.end === tokens.length ? { weekday: calendar } : undefined;
  const first = tokens[calendar.end + 1];
  if (relation !== AdviceRelation.On || !first ||
      coordinationConnectorKind(normalizeTokenLower(tokens[calendar.end])) !== "conjunction") return;
  const date = context.dateSpans.find(date => date.start === first.sourceStart && date.end === tokens[tokens.length - 1].sourceEnd &&
    date.relation === "event" && !date.unresolved && date.events.length > 0);
  if (date) return { weekday: calendar, date };
}

/** Invert the membership query. A token contributes to each actual
 * Time argument that encloses it, in the lexical carrier's order. The
 * first matching position also identifies its original governor. */
function withholdingTimes(tokens: HpsgSign["tokens"],
  members: readonly HpsgInstructionWithholdingDaughter[]) {
  const times: { range: TextRange; relation?: AdviceRelation; member: HpsgInstructionWithholdingDaughter;
    argument: AdviceFrame["args"][number]; nominalOnly: boolean; tokens: HpsgSign["tokens"]; first: number }[] = [];
  for (const member of members) for (const arg of member.frame.args)
    if (arg.role === AdviceArgumentRole.Time && arg.span)
      times.push({ range: arg.span, relation: arg.relation, member, argument: arg, nominalOnly: postposedLimitWeekday(member, arg),
        tokens: [], first: -1 });
  if (!times.length) return times;
  const owners = containingRanges(times.map(t => t.range));
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    owners(token.sourceStart, token.sourceEnd, index => {
      const time = times[index];
      if (time.first < 0) time.first = i;
      time.tokens.push(token);
    });
  }
  return times;
}

/** Detach the calendar selected by the originally registered withholding
 * target. The lexical product retains that Action's other valences. */
export function selectLexicalWithholdingCalendarDaughters(context: HpsgClauseContext, sign: HpsgSign,
  members: readonly HpsgInstructionWithholdingDaughter[]): HpsgSign {
  if (sign.fs.features.LEFT_DTR) return sign;
  const omitted = new Set<number>();
  const slots = [...sign.selectedScheduleDaughters ?? []];
  for (const { tokens: temporal, first, relation, nominalOnly, member, argument } of withholdingTimes(sign.tokens, members)) {
    const nominal = withholdingCalendarNominal(context, temporal, relation);
    if (!nominal) continue;
    if (nominal.date) publishMixedWithholdingCalendar(context.deps, member, argument, nominal.weekday.dayOfWeek, nominal.date.events);
    const marker = sign.tokens[first - 1];
    if (marker && relation && !nominalOnly && relation !== AdviceRelation.Until &&
        resolveActionRelationSurface(normalizeTokenLower(marker)) === relation)
      temporal.unshift(marker);
    for (const token of temporal) omitted.add(token.index);
    slots.push({ role: "administration-schedule",
      span: { start: temporal[0].index, end: temporal[temporal.length - 1].index + 1 },
      sourceRange: { start: temporal[0].sourceStart, end: temporal[temporal.length - 1].sourceEnd },
      tokenIndices: temporal.map(token => token.index) });
  }
  return omitted.size ? { ...sign, tokens: sign.tokens.filter(token => !omitted.has(token.index)),
    consumedTokenIndices: sign.consumedTokenIndices.filter(index => !omitted.has(index)),
    selectedScheduleDaughters: slots,
    evidence: sign.evidence.map(value => ({ ...value,
      tokenIndices: value.tokenIndices.filter(index => !omitted.has(index)) })) } : sign;
}

/** Source offsets are ordered even when a lexical daughter covers several
 * tokens. A selected argument only needs the tokens inside its own span. */
function argumentTokens(tokens: HpsgClauseContext["tokens"], span: { start: number; end: number }) {
  const start = tokenBoundaryAtOrAfter(tokens, "sourceStart", span.start);
  let end = start;
  while (end < tokens.length && tokens[end].sourceEnd <= span.end) end++;
  return tokens.slice(start, end);
}

function isCompleteWithholdingWeekdayArgument(
  context: HpsgClauseContext, frame: AdviceFrame, argument: AdviceFrame["args"][number]
): boolean {
  if (argument.role !== AdviceArgumentRole.Time) return false;
  const span = actionArgumentSpan(context.state.input, frame, argument);
  const tokens = span ? argumentTokens(context.tokens, span) : [];
  return completeWithholdingCalendar(context, tokens, argument.relation);
}

/** A scalar medication measure must exhaust its own nominal. A registered
 * object, including a configured sense of a unit, retains its own reading.
 * False means a provider proved a physical object. Undefined leaves other
 * nominal readings open, including separately licensed dose references. */
export function selectedMedicationMeasure(
  context: HpsgClauseContext, frame: AdviceFrame, amount: AdviceFrame["args"][number]
) {
  if (amount.relation || amount.coding || amount.conceptId ||
      amount.role !== AdviceArgumentRole.Amount && amount.role !== AdviceArgumentRole.Object &&
      amount.role !== AdviceArgumentRole.Theme) return;
  const span = actionArgumentSpan(context.state.input, frame, amount);
  const tokens = span ? argumentTokens(context.tokens, span) : [];
  if (!span || !tokens.length) return;
  const parsed = amount.role === AdviceArgumentRole.Amount ? amount :
    parseQuantityArgument(tokens, 0, tokens.length, context.state.input, 0, context.options);
  const quantity = parsed?.quantity;
  if (parsed?.span?.start !== span.start || parsed.span.end !== span.end ||
      !quantity?.value || !quantity.unit || quantity.comparator || quantity.range) return;
  const last = tokens[tokens.length - 1];
  const surface = context.state.input.slice(last.sourceStart, last.sourceEnd);
  const head = resolveMedicationInstructionConcept(surface, context.options);
  if (context.options?.instructionConceptMap && head && head !== resolveMedicationInstructionConcept(surface) &&
      head.code !== "product" && head.code !== "medication-dose" && !isMedicationDosageFormConcept(head.code))
    return false;
  // A counted presentation may be a physical container.
  const kind = getDoseUnitKind(quantity.unit);
  if (head ? isMedicationDosageFormConcept(head.code) :
      quantity.unit === "tab" || quantity.unit === "cap" || kind === "metric" ||
      kind === "biologic_unit" || kind === "device_actuation" || kind === "product_specific_amount") return quantity;
}

/** The relation introducing a postposed weekday belongs to the directive.
 * Only the weekday nominal fills its selected schedule slot. */
export function postposedLimitWeekday(
  member: HpsgInstructionWithholdingDaughter, day: AdviceFrame["args"][number]
): boolean {
  const limit = member.target.clockLimit, span = day.span;
  return day.relation === AdviceRelation.In && !!span && !!limit && !limit.quantity &&
    isWeekdayTimeArgument(day) && member.frame.args.some(clock =>
      clock.relation === limit.relation && isClockTimeArgument(clock) &&
      clock.normalized === limit.time && !!clock.span && clock.span.end <= span.start);
}

/** A weekday scopes an actual clock limit. An incomplete hour remains
 * a local Time even without a day, and cannot supply a new Amount. */
function measuredWeekdayLimit(context: HpsgClauseContext, frame: AdviceFrame) {
  if (frame.modality || frame.args.length !== 3 && frame.args.length !== 2) return;
  const clock = frame.args.find(arg => arg.role === AdviceArgumentRole.Time &&
    (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After));
  if (!clock || clock.quantity || clock.clockAlternatives?.length ||
      clock.relation !== AdviceRelation.Before && clock.relation !== AdviceRelation.After) return;
  const day = frame.args.find(arg => arg !== clock && arg.role === AdviceArgumentRole.Time);
  if (frame.args.length === 3 && (!day || day.relation !== AdviceRelation.On && day.relation !== AdviceRelation.In ||
      !isCompleteWithholdingWeekdayArgument(context, frame, day))) return;
  const complete = isClockTimeArgument(clock);
  if (complete && !day) return;
  if (!complete) {
    if (clock.normalized || !clock.span || clock.coding || clock.conceptId || clock.authoredPhrase) return;
    const at = tokenBoundaryAtOrAfter(context.tokens, "sourceStart", clock.span.start);
    if (context.tokens[at]?.sourceEnd !== clock.span.end ||
        !unresolvedHourAt(context.tokens, at, context.limit, context.options)) return;
  }
  const amount = frame.args.find(arg => arg !== clock && arg !== day);
  const dose = amount && selectedMedicationMeasure(context, frame, amount);
  if (!dose) return;
  return complete ? { dose, clockLimit: { relation: clock.relation, time: clock.normalized } } as const
    : { dose, incompleteClockWindow: true } as const;
}

/** Direction belongs to the complete selected Time, never to its bare clock. */
function withholdingDirectionalTargetScope(
  context: HpsgClauseContext, frame: AdviceFrame
): "medication-target" | "calendar-advice" | "advice" {
  let calendarAdviceOnly = false;
  for (const argument of frame.args) {
    const relation = argument.relation;
    // An endpoint bounds the warning. It does not name the dose to
    // suppress, even when its own clock has a local AT relation.
    // A complete weekday retains the local calendar use of HOLD.
    if (relation === AdviceRelation.Until || frame.relation === AdviceRelation.Until &&
        (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Result)) {
      if (!isCompleteWithholdingWeekdayArgument(context, frame, argument)) return "advice";
      calendarAdviceOnly = true;
      continue;
    }
    if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) continue;
    const eventTiming = argumentEventTiming(argument);
    if (!eventTiming) {
      if (isCompleteWithholdingWeekdayArgument(context, frame, argument)) {
        calendarAdviceOnly = true;
        continue;
      }
      return "advice";
    }
    // A measured Event already owns its complete anchor and directional offset.
    if (argument.quantity && MEAL_TIMING_BY_RELATION.get(relation)?.get(eventTiming)) continue;
    const span = actionArgumentSpan(context.state.input, frame, argument);
    if (!span) return "advice";
    const parts = argumentTokens(context.tokens, span).map(normalizeTokenLower);
    if (resolveActionRelationSurface(parts[0] ?? "") === relation) parts.shift();
    const event = relatedEventTimingExpression(parts, relation);
    if (!event || event.length !== parts.length) return "advice";
  }
  return calendarAdviceOnly ? "calendar-advice" : "medication-target";
}

/**
 * A conditional withhold action contributes the inverse administration
 * guard, not a positive permission to administer when the HOLD predicate is
 * true.  Its object daughter must resolve to a medication-dose noun; holding
 * one's breath or retaining a physical object is a different lexical sense.
 * Predicate and object semantics are already part of the HPSG action frames.
 */
function selectMedicationWithholdingFrame(
  context: HpsgClauseContext,
  frame: AdviceFrame,
  action: ReturnType<typeof frameActionDefinition>,
  prohibitedAdministration: boolean, limit: ReturnType<typeof measuredWeekdayLimit>
): AdviceFrame | undefined {
  const effect = prohibitedAdministration ? "withhold" : action?.argumentParserConfig?.medicationConditionEffect;
  if (!effect) return undefined;
  // A choice of medication targets/calendars cannot license withholding every
  // alternative. Conditional predicate disjunctions are separate daughters.
  if (frame.args.some(argument => {
    if (argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme &&
        argument.role !== AdviceArgumentRole.Time && argument.role !== AdviceArgumentRole.Site) return false;
    const span = actionArgumentSpan(context.state.input, frame, argument);
    return span && argumentTokens(context.tokens, span).some(token =>
      coordinationConnectorKind(normalizeTokenLower(token)) === "disjunction");
  })) return undefined;
  // An explicit supplemental target belongs to a different dose. Its modifier
  // may be retained on the nominal while the typed Amount has a narrower span.
  for (const argument of frame.args) {
    if (argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme &&
        argument.role !== AdviceArgumentRole.Amount) continue;
    const span = actionArgumentSpan(context.state.input, frame, argument);
    if (span && argumentTokens(context.tokens, span).some(token =>
      SUPPLEMENTAL_DOSE_MODIFIERS.has(normalizeTokenLower(token)))) return undefined;
  }
  // Unit normalization does not override a physical classifier. Check
  // both the Amount and Object valences before a typed head can accept it.
  if (context.options?.instructionConceptMap) {
    for (const arg of frame.args) if (selectedMedicationMeasure(context, frame, arg) === false) return;
  }
  const typedTarget = action && medicationInstructionActionTypedWithholdingTarget(
    action, frame.args, Boolean(prohibitedAdministration));
  if (typedTarget !== undefined) return typedTarget ? frame : undefined;
  if (limit) return frame;
  // A measured target followed by a point or clock window licenses
  // the medication reading. A physical location, duration or extra
  // material requires its own interpretation.
  if ((frame.args.length === 2 || frame.args.length === 3) && !frame.modality) {
    const [amount, first, second] = frame.args;
    // A complete weekday restricts the Time and supplies no other Object.
    const time = !second || isCompleteWithholdingWeekdayArgument(context, frame, second) ? first :
      isCompleteWithholdingWeekdayArgument(context, frame, first) ? second : undefined;
    // A complete weekday can select a measured Object on its own.
    // A direct clock can also narrow the choice to one position. The
    // recipient still has to agree with the measure and calendar.
    if (effect === "withhold-selected-dose" && time &&
        (selectedDirectClock(frame, time) &&
          (!frame.relation || relationHasGrammarFeature(frame.relation, "directTimeRealization")) ||
         !second && terminalDirectionalClock(frame, time) ||
         !second && (time.relation === AdviceRelation.On || time.relation === AdviceRelation.In) &&
          isCompleteWithholdingWeekdayArgument(context, frame, time)) &&
        (amount.role === AdviceArgumentRole.Object || amount.role === AdviceArgumentRole.Theme) &&
        selectedMedicationMeasure(context, frame, amount)) return frame;
    if (time && amount.role === AdviceArgumentRole.Amount && amount.quantity?.unit && amount.quantity.value &&
        !amount.quantity.comparator && !amount.relation && time.role === AdviceArgumentRole.Time &&
        time.span && !time.quantity && !time.relation) {
      const tokens = argumentTokens(context.tokens, time.span);
      const window = framedClockRangeAt(tokens, 0, tokens.length) ?? clockRangeAt(tokens, 0, tokens.length);
      if (window?.end === tokens.length) return frame;
      // A framed range with an unresolved endpoint still targets this
      // measured dose. Its unproved endpoint stays unavailable for use.
      if (time.authoredPhrase && tokens.length && CLOCK_WINDOW_HEADS.has(normalizeTokenLower(tokens[0])) &&
          incompleteClockRangeAt({ tokens, options: context.options }, 0) === tokens.length) return frame;
    }
  }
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
      return frame;
    }
    return effect === "withhold" && (!prohibitedAdministration ||
      action?.semanticClass === "administration" || action?.primaryAdministrationHead === true) ? frame : undefined;
  }
  let selectedReference: { argument: AdviceFrame["args"][number]; labels: Readonly<Record<string, string>> } | undefined;
  const selected = frame.args.some((argument) => {
    // Registered avoidance uses a Theme argument, whereas HOLD uses Object.
    // A medication/product noun is a legitimate explicit medication target;
    // unrelated food, breath, container and activity objects remain distinct.
    if (argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme) return false;
    const span = actionArgumentSpan(context.state.input, frame, argument);
    const nominalTokens = span ? argumentTokens(context.tokens, span) : [];
    const words = nominalTokens.map(normalizeTokenLower);
    // An exact object reference can inherit a medication reading only from a
    // selected negative administration head and its known temporal daughter.
    // The existing target binder must still match that slot to an authored
    // administration; the reference itself is never a product/dose alias.
    const referenceLabels = prohibitedAdministration &&
      (action?.semanticClass === "administration" || action?.primaryAdministrationHead === true) &&
      !argument.conceptId && !argument.coding && !argument.relation && words.length === 1
      ? medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(context.state.input))
        .medicationTargetReferences?.get(words[0]) : undefined;
    if (referenceLabels &&
        frame.args.every(member => member === argument ||
          member.role === AdviceArgumentRole.Time || member.role === AdviceArgumentRole.Duration ||
          member.role === AdviceArgumentRole.Site && Boolean(member.coding?.code)) &&
        frame.args.some(member => member.role === AdviceArgumentRole.Time &&
          (argumentEventTiming(member) || selectedDirectClock(frame, member)))) {
      selectedReference = { argument, labels: referenceLabels };
      return true;
    }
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
    // A registered dose-slot noun is a medication head in its own right
    // when qualified by an actual clock or a measured event daughter.
    if (words.length === 1 && !argument.conceptId && !argument.coding && !argument.relation &&
        DOSE_TARGET_SLOT_HEADS.has(words[0]) && frame.args.some(member =>
          member.role === AdviceArgumentRole.Time && selectedDirectClock(frame, member))) {
      const dose = getMedicationInstructionConcept("medication-dose");
      if (dose && !argument.i18n) selectedReference = { argument, labels: { en: dose.display, ...dose.i18n } };
      return true;
    }
    if (words.some(word => {
      const concept = resolveMedicationInstructionConcept(word, context.options)?.code;
      return concept === "medication-dose" || concept === "product";
    })) return true;
    if (effect === "withhold") {
      // An explicit medication hold supplies the medication sense of a
      // quantified slot noun even without an event modifier. A general
      // avoidance or physical retention head alone cannot select that sense.
      if (action?.semanticClass === "withhold-administration" &&
          words.some(word => DOSE_TARGET_QUANTIFIERS.has(word)) &&
          medicationDoseSlotNominalEnd(words, context.options, false) === words.length) return true;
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
  if (!selected) return undefined;
  if (!selectedReference) return frame;
  const reference = selectedReference;
  return preserveSelectedActionOrigin(frame, { ...frame,
    args: frame.args.map(argument => argument === reference.argument
      ? { ...argument, medicationReferenceI18n: reference.labels } : argument)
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

/** A complete clock suffix can also close a directive. The selected
 * point and optional weekday must exhaust their measured head. A pending governor,
 * coordination or guard still needs the ordinary open Time daughter. */
export function terminalWithholdingClock(
  context: HpsgClauseContext, frame: AdviceFrame
): AdviceFrame["args"][number] | undefined {
  if (frame.modality) return;
  const point = frame.args.find(isClockTimeArgument);
  if (!point?.span || point.span.end !== frame.span.end ||
      point.relation !== AdviceRelation.On && point.relation !== AdviceRelation.Before &&
      point.relation !== AdviceRelation.After || point.quantity) return;
  const tokens = context.tokens;
  const at = tokens.findIndex(t => t.sourceStart === point.span!.start);
  if (at < 2 || !CLOCK_LEAD_TOKENS.has(normalizeTokenLower(tokens[at - 1]))) return;
  const clock = parseClockAt(tokens, at, context.limit);
  if (clock?.value !== point.normalized) return;
  const last = at + clock.tokens.length - 1;
  if (tokens[last].kind !== LexKind.Separator || tokens[last - 1].sourceEnd !== point.span.end ||
      !clock.tokens.some((t, i) => t.clockSuffixLength && t.clockSuffixLength > 1 &&
        i + t.clockSuffixLength === clock.tokens.length)) return;
  // The clock stop is a boundary at the end of the clause or before a
  // registered directive prefix. A following guard or range remains open.
  if (last + 1 < context.limit && !ACTION_DIRECTIVE_PREFIXES.some(prefix =>
      last + prefix.parts.length < context.limit &&
      prefix.parts.every((part, i) => normalizeTokenLower(tokens[last + 1 + i]) === part))) return;
  const governor = point.relation === AdviceRelation.On ? at - 1 : at - 2;
  if (governor < 1 || governor < at - 1 &&
      resolveActionRelationSurface(normalizeTokenLower(tokens[governor])) !== point.relation) return;
  const day = frame.args.find(a => a.role === AdviceArgumentRole.Time &&
    (a.relation === AdviceRelation.On || a.relation === AdviceRelation.In) && a.span?.end === tokens[governor - 1].sourceEnd);
  if (!day && governor !== at - 1) return;
  if (day && (!day.span || !isCompleteWithholdingWeekdayArgument(context, frame, day))) return;
  let first = day ? tokens.findIndex(t => t.sourceStart === day.span!.start) : at - 1;
  if (day && first > 0 && resolveActionRelationSurface(normalizeTokenLower(tokens[first - 1])) === day.relation) first--;
  // The same measure can occupy an Object slot on an affirmative head.
  // Require the entire unit, preserving any separately named object.
  const amount = frame.args.find(a => a.role === AdviceArgumentRole.Amount && a.quantity ||
    day && a.role === AdviceArgumentRole.Object && !a.relation && !a.coding && !a.conceptId);
  if (!amount?.span || first < 1 || !frame.args.every(a => a === amount || a === day || a === point)) return;
  if (amount.role === AdviceArgumentRole.Object) {
    const lower = tokenBoundaryAtOrAfter(tokens, "sourceStart", amount.span.start);
    const dose = medicationAmountAt({ tokens, options: context.options, limit: first }, lower);
    if (!dose?.unit || dose.range || dose.end > first) return;
    if (dose.end + 1 === first && dottedDoseUnitAt(tokens, dose.end - 1) === dose.unit) first--;
    if (dose.end !== first) return;
  }
  if (tokens[first - 1].sourceEnd !== amount.span.end) return;
  return point;
}

/** Resolve the nominal target inside a withholding action. Event words here
 * qualify the dose noun; they are not additional administration occurrences. */
function withholdingDoseTarget(
  context: HpsgClauseContext, frame: AdviceFrame,
  selection: Pick<HpsgInstructionWithholdingDaughter, "clockWindowRange">,
  terminalClock?: AdviceFrame["args"][number]
): NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]> {
  const target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]> = {};
  let selectors: typeof target[] = [];
  const nominalSpans: Array<AdviceFrame["span"] & {
    allowsSite: boolean; selectedNominal: boolean; permitsClockWindow: boolean;
    measuredEvent?: Pick<typeof target, "when" | "offset" | "offsetMin" | "offsetMax">;
  }> = [];
  const siteArguments: AdviceFrame["args"] = [];
  for (const argument of frame.args) {
    if (argument.quantity && (argument.role === AdviceArgumentRole.Amount ||
        (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
          (argument.conceptId === "medication-dose" || argument.conceptId === "product"))) {
      target.dose = argument.quantity;
      // A quantified medication noun and its separately selected Time
      // name one target. Reading that measure again as a bare slot would
      // also restrict administrations outside the selected interval.
      if (argument.role === AdviceArgumentRole.Amount ||
          argument.conceptId === "medication-dose" && !argument.relation && argument.quantity.unit &&
          frame.args.some(a => a.role === AdviceArgumentRole.Time && a.authoredPhrase &&
            a.span && argument.span && a.span.start >= argument.span.end)) continue;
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
    // A complete lexical weekday complement is not a medication-target noun.
    // Its actual schedule daughter must still select this head at composition.
    if (isCompleteWithholdingWeekdayArgument(context, frame, argument)) continue;
    if (argument === terminalClock && argument.normalized) {
      target.timeOfDay = [...new Set([...(target.timeOfDay ?? []), argument.normalized])];
      selectors.push({ timeOfDay: [argument.normalized] });
      continue;
    }
    if (span) {
      let measuredEvent: typeof nominalSpans[number]["measuredEvent"];
      if (argument.role === AdviceArgumentRole.Time && argument.quantity &&
          (argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After)) {
        const event = argumentEventTiming(argument);
        const when = event && MEAL_TIMING_BY_RELATION.get(argument.relation)?.get(event);
        const quantity = argument.quantity, unit = getQuantityDurationUnit(quantity);
        const minutes = unit && quantity.value !== undefined && !quantity.range
          ? eventOffsetMinutes(quantity.value, unit) : undefined;
        if (when && minutes !== undefined &&
            (quantity.comparator === undefined || quantity.comparator === ">=" || quantity.comparator === "<=")) {
          measuredEvent = { when: [when],
            ...(quantity.comparator === ">=" ? { offsetMin: minutes }
              : quantity.comparator === "<=" ? { offsetMax: minutes } : { offset: minutes }) };
        }
      }
      nominalSpans.push({ ...span, allowsSite: argument.role !== AdviceArgumentRole.Time,
        permitsClockWindow: argument.role === AdviceArgumentRole.Time || argument.conceptId === "medication-dose",
        selectedNominal: Boolean(argument.conceptId || argument.coding?.code || argument.i18n), measuredEvent });
    }
  }
  // Visit the enclosing nominal first. Its measured Time is a qualifier at
  // its own position, so a conjunction in that nominal starts a fresh slot.
  nominalSpans.sort((a, b) => a.start - b.start || b.end - a.end);
  const measuredTimes = nominalSpans.filter(span => span.measuredEvent);
  const qualifierTokens = new Set<number>();
  let targetLexicon: MedicationConditionLexicalFeatures | undefined;
  for (const span of nominalSpans) {
    let selector: typeof target | undefined;
    const start = tokenBoundaryAtOrAfter(context.tokens, "sourceStart", span.start);
    if (start === context.tokens.length) continue;
    let end = start;
    while (end < context.tokens.length && context.tokens[end].sourceEnd <= span.end) end++;
    if (span.permitsClockWindow && !span.allowsSite && !target.clockWindow && !target.timeOfDay && !selectors.length) {
      if (incompleteClockRangeAt(context, start) === end) {
        selection.clockWindowRange = { start: span.start, end: span.end };
        target.hasUnconsumedSource = true;
        continue;
      }
      const interval = framedClockRangeAt(context.tokens, start, end) ?? clockRangeAt(context.tokens, start, end);
      if (interval?.end === end) {
        selection.clockWindowRange = { start: span.start, end: span.end };
        target.clockWindow = { start: interval.left.value, end: interval.right.value, endInclusive: true };
        continue;
      }
    }
    // A selected single dose head and its complete interval exhaust
    // this nominal. Only a competing registered anatomy can require
    // another Site analysis of one of its interior phrases.
    if (span.permitsClockWindow && span.allowsSite && !target.clockWindow &&
        !target.timeOfDay && !selectors.length) {
      const first = start + (DOSE_INTERVAL_DETERMINERS.has(normalizeTokenLower(context.tokens[start])) ? 1 : 0);
      if (incompleteClockRangeAt(context, first, first > start) === end - 1 &&
          resolveMedicationInstructionConcept(normalizeTokenLower(context.tokens[end - 1]), context.options)?.code === "medication-dose") {
        selection.clockWindowRange = { start: span.start, end: span.end };
        target.hasUnconsumedSource = true;
        continue;
      }
      const position = doseIntervalPositionAt(context.tokens, first, end);
      if (position?.end === end && (DOSE_TARGET_SLOT_HEADS.has(normalizeTokenLower(context.tokens[position.head])) ||
          resolveMedicationInstructionConcept(normalizeTokenLower(context.tokens[position.head]), context.options)?.code === "medication-dose")) {
        let competingSite = false;
        const sites = context.options?.siteCodeMap;
        if (sites) for (let left = start; left < end && !competingSite; left++) {
          for (let right = end; right > left; right--) {
            const text = context.state.input.slice(context.tokens[left].sourceStart, context.tokens[right - 1].sourceEnd);
            if (lookupBodySiteDefinition(sites, normalizeBodySiteKey(text))) {
              competingSite = true;
              break;
            }
          }
        }
        if (!competingSite) {
          const { left, right } = position.interval;
          target.clockWindow = { start: left.value, end: right.value, endInclusive: true };
          continue;
        }
      }
    }
    // A physical unit establishes quantity, while the generic dose-slot noun
    // does not turn a recognized dotted clock into a numeric dose count.
    const amountAt = (index: number) => {
      while (index < end) {
        const amount = parseQuantityArgument(context.tokens, index, end, context.state.input, 0, context.options);
        if (amount?.quantity?.unit !== "dose" || !amount.span) return amount;
        const amountSpan = amount.span;
        const at = tokenBoundaryAtOrAfter(context.tokens, "sourceStart", amountSpan.start);
        const numberIndex = context.tokens[at]?.sourceStart === amountSpan.start ? at : -1;
        if (numberIndex < index || !parseClockToken(context.tokens[numberIndex],
          numberIndex + 1 < end ? context.tokens[numberIndex + 1] : undefined)) return amount;
        index = numberIndex + 1;
        while (index < end && context.tokens[index].sourceEnd <= amountSpan.end) index++;
      }
      return undefined;
    };
    // A Time nominal can stop just before a period that also closes a
    // registered clock suffix. Only the clock grammar may consume it.
    const clockEnd = !span.allowsSite && context.tokens[end]?.original === "." ? end + 1 : end;
    // Keep each quantity with its own slot's clock/site qualifiers even when
    // HOLD has no independent Amount valence.
    let amount = span.allowsSite ? amountAt(start) : undefined;
    // A complete quantity Object is the amount of the same Action as
    // its Time complements. A separate unqualified slot would also
    // withhold that amount at every other clock.
    if (amount?.quantity && amount.span?.start === span.start && amount.span.end === span.end &&
        (nominalSpans.length > 1 || terminalClock) &&
        !nominalSpans.some(other => other !== span &&
          (other.allowsSite || other.start < span.end && other.end > span.start))) {
      target.dose = amount.quantity;
      continue;
    }
    for (let index = start; index < end; index++) {
      const token = context.tokens[index];
      if (amount?.span && token.sourceStart >= amount.span.end) amount = amountAt(index);
      if (qualifierTokens.has(index)) continue;
      const time = measuredTimes.find(t => t.start === token.sourceStart && t.end <= span.end);
      if (time?.measuredEvent) {
        Object.assign(target, time.measuredEvent);
        if (!selector) selectors.push(selector = {});
        Object.assign(selector, time.measuredEvent);
        for (let cursor = index; cursor < end && context.tokens[cursor].sourceEnd <= time.end; cursor++)
          qualifierTokens.add(cursor);
        continue;
      }
      if (amount?.span && token.sourceStart >= amount.span.start && token.sourceEnd <= amount.span.end) {
        if (!selector) selectors.push(selector = {});
        selector.dose = amount.quantity;
        qualifierTokens.add(index);
        continue;
      }
      const word = normalizeTokenLower(context.tokens[index]);
      // The withholding head already licenses a complete registered physical
      // unit nominal without a scalar amount. Retain that unit as a selector,
      // rather than treating its authored token as an unknown remainder.
      const unit = span.allowsSite && normalizeUnit(word, context.options);
      if (unit && unit !== "dose") {
        if (!selector) selectors.push(selector = {});
        selector.dose ??= { unit };
        qualifierTokens.add(index);
        continue;
      }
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
      const clock = parseClockAt(context.tokens, index, clockEnd);
      if (clock) {
        const window = clockRangeAt(context.tokens, index, end, undefined, clock);
        if (window) {
          // The selected target contains a continuous time restriction.
          // Discrete slots cannot represent either bound as a separate dose.
          if (!span.permitsClockWindow || target.clockWindow || target.timeOfDay || selectors.length)
            target.hasUnconsumedSource = true;
          else target.clockWindow = { start: window.left.value, end: window.right.value, endInclusive: true };
          index = window.end - 1;
          continue;
        }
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
      const event = resolveEventTimingExpression(context.tokens, index, eventEnd);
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
        ? MEAL_RELATION_BY_TOKEN.get(normalizeTokenLower(context.tokens[index - 1])) : undefined;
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
    let index = tokenBoundaryAtOrAfter(context.tokens, "sourceStart", span.start);
    if (index === context.tokens.length) continue;
    let end = index;
    while (end < context.tokens.length && context.tokens[end].sourceEnd <= span.end) end++;
    const sites: NonNullable<typeof target.site>[] = [];
    let completeSite = true;
    while (index < end) {
      const site = withholdingSiteAt(context, frame, context.tokens, index, end);
      if (site) { sites.push(site.site); index = site.end; continue; }
      const word = normalizeTokenLower(context.tokens[index]);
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
    }
    // Shared anatomy has been donated to missing members. It must not also
    // prefilter independently named sites carried by the member selectors.
    if (siteCount) delete target.site;
    target.members = selectors;
  }
  return target;
}

// Lexical and phrasal projections may request the same sense of one
// immutable head. Its actual predecessor and predicate must agree.
const withholdingSenses = new WeakMap<HpsgClauseContext, WeakMap<AdviceFrame, AdviceFrame>>();

/** One typed effect shared by prefix/postfix IF constructions and the
 * medication adjunct sign. The condition owner and nominal target survive
 * until the related regimen daughters have been composed. */
/** The registered head and its own complete nominal provide a target candidate.
 * The condition mother decides whether that selected candidate withholds a dose. */
export function selectedWithholdingDaughter(
  context: HpsgClauseContext, frame: AdviceFrame, includePositiveAdministration = false,
  terminalClock?: AdviceFrame["args"][number]
): HpsgInstructionWithholdingDaughter | undefined {
  const definition = frameActionDefinition(frame, context.options);
  const negative = frame.polarity === AdvicePolarity.Negate;
  const administration = (definition?.semanticClass === "administration" || definition?.semanticClass === "ingest") &&
    Boolean(definition.primaryAdministrationHead || definition.definesDose && definition.administrationMethod);
  // A Method can supply the target of a later prohibition. Carry that
  // obligation on its daughter without fabricating a negated action frame.
  const pendingNegation = includePositiveAdministration && !negative && administration;
  if (negative && !administration || (negative || pendingNegation) && frame.modality === AdviceModality.Need)
    return undefined;
  const limit = measuredWeekdayLimit(context, frame);
  // A complete alternative selects the withholding sense for advice.
  // It cannot contribute either weekday to an exclusion.
  const [amount, time] = frame.args;
  let adviceDose: ReturnType<typeof selectedMedicationMeasure> | undefined;
  if (!negative && !pendingNegation && !frame.modality && frame.args.length === 2 &&
      definition?.argumentParserConfig?.medicationConditionEffect === "withhold" &&
      amount.role === AdviceArgumentRole.Object && time.role === AdviceArgumentRole.Time &&
      time.relation === AdviceRelation.On && time.span) {
    const tokens = argumentTokens(context.tokens, time.span);
    const days = weekdayNominalPrefixAt({ tokens, options: context.options }, 0);
    if (days?.alternative && !days.pendingMember && days.end === tokens.length)
      adviceDose = selectedMedicationMeasure(context, frame, amount);
  }
  const selected = adviceDose ? frame : selectMedicationWithholdingFrame(context, frame, definition, negative || pendingNegation, limit);
  if (!selected) return undefined;
  const targetScope = adviceDose || !pendingNegation && permissiveAction(frame) ? "advice"
    : limit ? "medication-target" : withholdingDirectionalTargetScope(context, selected);
  // A pending negative reading has a different valence. A refined
  // reference can also carry a newly selected nominal argument.
  const shared = !pendingNegation && selected === frame;
  let senses = shared ? withholdingSenses.get(context) : undefined;
  let candidate = senses?.get(frame);
  if (!candidate) {
    candidate = preserveSelectedActionOrigin(frame, { ...selected,
      polarity: frame.polarity, predicate: { ...selected.predicate } });
    markDetachedWithholdingSense(candidate);
    if (!pendingNegation) refineMedicationInstructionWithholdingSense(candidate, definition);
    if (shared) {
      if (!senses) withholdingSenses.set(context, senses = new WeakMap());
      senses.set(frame, candidate);
    }
  }
  const selection: Pick<HpsgInstructionWithholdingDaughter, "clockWindowRange"> = {};
  const target = adviceDose ? { dose: adviceDose } : limit ?? withholdingDoseTarget(context, selected, selection, terminalClock);
  return { frame: candidate, target, ...selection,
    ...(targetScope === "calendar-advice" ? { calendarAdviceOnly: true as const }
      : targetScope === "advice" ? { adviceOnly: true as const } : {}),
    ...(pendingNegation ? { requiresNegation: true as const,
      targetSource: argumentTokens(context.tokens, frame.span)
        .map(token => ({ start: token.sourceStart, end: token.sourceEnd })) } : {}) };
}

/** Complete the original lexical product's own withholding valence.
 * A potential Method remains pending negation and cannot assert a warning. */
export function publishLexicalWithholdingDaughters(context: HpsgClauseContext, sign: HpsgSign): HpsgSign {
  const source = sign.synsem;
  let valence = source.valence;
  let members = valence.instructionWithholding;
  if (!members?.length && valence.instructionActions?.length) {
    let selected: HpsgInstructionWithholdingDaughter[] | undefined;
    for (const action of valence.instructionActions) {
      const daughter = selectedWithholdingDaughter(context, action, Boolean(source.head.method));
      if (daughter) (selected ??= []).push(daughter);
    }
    if (selected) {
      members = selected;
      valence = { ...valence, instructionWithholding: members };
    }
  }
  if (!members?.length) return sign;
  sign = selectLexicalWithholdingCalendarDaughters(context, sign, members);
  // Covered tokens are measured after the original calendar freely remains
  // a separate daughter of this very lexical occurrence.
  if (members.some(member => member.targetSource)) {
    const covered = new WithholdingSources(sign.tokens.map(token =>
      ({ start: token.sourceStart, end: token.sourceEnd })));
    valence = { ...valence, instructionWithholding: members.map(member => member.targetSource
      ? { ...member, targetComplete: member.targetSource.every(range => covered.at(range)) ? true : undefined }
      : member) };
  }
  if (valence === source.valence) return sign;
  const synsem = { ...source, valence };
  const left = sign.fs.features.LEFT_DTR, right = sign.fs.features.RIGHT_DTR;
  const fs = left?.kind === "node" && right?.kind === "node"
    ? combineSignFeatureStructures(left, right, sign.type, sign.construction?.headSide, synsem)!
    : signFeatureStructure(sign.type, synsem);
  return { ...sign, synsem, fs };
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

/** Weekday/date omissions are typed adjuncts; projection applies them to cadence. */
/** Recognize a complement adjective plus a calendar-day noun. Its weekday
 * antecedent belongs to regimen composition, not this local lexical rule.
 * @param context Shared source tokens and lexical ownership.
 * @param start Optional preposition/determiner or first noun constituent.
 */
function weekdayComplementReferenceAt(context: HpsgClauseContext, start: number) {
  const end = governedWeekdayComplementEnd(context.tokens, start, context.limit);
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
    if (sign) context.clinicalCache.weekdayComplementReference = true;
    return sign ? [sign] : [];
  });
}

/** A complete qualifier without an identifiable excluded position can
 * remain attached as original text, but it cannot donate timing. The
 * following actual measured action keeps its own Then boundary. */
function qualifiedExcludedExtent(context: HpsgClauseContext, next: number, courseStart: number): number | undefined {
  const closesBeforeMeasured = (sign: HpsgSign) => {
    let at = sign.span.end;
    while (at < context.limit && LIST_SEPARATORS.has(normalizeTokenLower(context.tokens[at]))) at++;
    const next = sequenceConnectorEnd(context.tokens, at);
    if (next === undefined || next >= context.limit) return false;
    const action = actionMatchAt(context.tokens, next, context.options);
    return !!action?.definition.acceptsAmount &&
      explicitDoseLexicalEnd(context.tokens, next + action.length, context.options, context.limit) !== undefined;
  };
  let end: number | undefined;
  for (const sign of intrinsicConditionCandidatesAt(context, next)) {
    const condition = sign.synsem.valence.instructionCondition;
    if (condition?.relation !== AdviceRelation.If || !condition.predicate || "operands" in condition.predicate ||
        condition.sourceStart !== context.tokens[next].sourceStart || condition.sourceEnd <= courseStart ||
        condition.predicate.span?.end !== condition.sourceEnd || !condition.clinicalCondition ||
        condition.prnReading || !closesBeforeMeasured(sign)) continue;
    if (end !== undefined && end !== condition.sourceEnd) return;
    end = condition.sourceEnd;
  }

  return end;
}

/** A complete dose nominal owns its clock or event even when that
 * modifier can also introduce a positive cadence. */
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
  // A following distinct phase cannot qualify the preceding nominal.
  for (let i = 1; i < nominal.length; i++) {
    const next = sequenceConnectorEnd(context.tokens, nominal[i].index);
    if (next === undefined || next >= context.limit || context.tokens[next].sourceStart >= end) continue;
    if (LIST_SEPARATORS.has(normalizeTokenLower(nominal[i - 1]))) i--;
    nominal.length = i;
    break;
  }
  const words = nominal.map(token => normalizeTokenLower(token));
  const clockStart = INSTRUCTION_NOMINAL_ARTICLES.has(words[0]) ? 1 : 0;
  // A registered suffix owns its terminal dot only when the clock reader
  // consumes that exact adjacent boundary. Other nominals keep the boundary.
  const suffix = clockBoundary?.sourceStart === end && clockBoundary.original === "." ? clockBoundary : undefined;
  const clockTokens = suffix ? [...nominal, suffix] : nominal;
  const pointClockAt = (index: number) => {
    const extended = suffix ? parseClockAt(clockTokens, index) : undefined;
    return extended && index + extended.tokens.length === clockTokens.length
      ? extended : parseClockAt(nominal, index);
  };
  const named = pointClockAt(clockStart);
  // A clock or event inside a dose noun cannot double as a positive
  // schedule. If its qualification has no unique attachment, keep the
  // nominal without a matching position for the allocation check.
  const own = (count: number, position: Pick<NonNullable<HpsgClinicalAdjunctFeature["excludedPosition"]>,
      "timeOfDay" | "when" | "clock">): HpsgSign => {
    const next = nominal[count];
    const qualified = beforeCourse && next && !position.timeOfDay && !position.when.length &&
      qualifiedExcludedExtent(context, next.index, end);
    const range = { start, end: qualified || nominal[count - 1].sourceEnd };
    const rule = "hpsg.lex.clinical.excluded-dose";
    const through = separator && count === nominal.length ? separator.sourceEnd : range.end;
    return clinicalAdjunctSign(rule, context, overlappingAvailableTokens(context, start, through), {
      excludedPosition: { range, text: context.state.input.slice(range.start, range.end), ...position },
      localRanges: [range], evidence: [{ rule, kind: "calendar-exclusion", ranges: [range] }]
    });
  };
  const doseHead = (head: string | undefined) => !!head && (DOSE_TARGET_SLOT_HEADS.has(head) ||
    resolveMedicationInstructionConcept(head, context.options)?.code === "medication-dose");
  const headFirst = !named && doseHead(words[clockStart]);
  const point = clockStart + 1 + (CLOCK_LEAD_TOKENS.has(words[clockStart + 1]) ? 1 : 0);
  const selectedClock = named ?? (headFirst ? pointClockAt(point) : undefined);
  if (selectedClock) {
    if (suffix && selectedClock.tokens.indexOf(suffix) >= 0) nominal.push(suffix);
    let count = (headFirst ? point : clockStart + 1) + selectedClock.tokens.length;
    if (!headFirst && !doseHead(words[count - 1])) return;
    let coordinated = false;
    if (headFirst) {
      while (count < nominal.length) {
        const connector = words[count];
        if (!LIST_SEPARATORS.has(connector) && coordinationConnectorKind(connector) === "unknown") break;
        const nextStart = count + 1 + (CLOCK_LEAD_TOKENS.has(words[count + 1]) ? 1 : 0);
        const nextClock = pointClockAt(nextStart);
        if (!nextClock) break;
        if (suffix && nextClock.tokens.indexOf(suffix) >= 0) nominal.push(suffix);
        count = nextStart + nextClock.tokens.length;
        coordinated = true;
      }
    }
    return own(count, { when: [], timeOfDay: !coordinated && count === nominal.length ? selectedClock.value : undefined });
  } else {
    const selected: MedicationDoseSlotEventSelection = {};
    const count = medicationDoseSlotNominalEnd(words, context.options, true, selected);
    if (!count) return;
    if (!selected.timing || selected.restrictive) return own(count, { when: [] });
    const event = selected.timing;
    const governed = selected.governed;
    if (selected.relation && !governed &&
        !relationHasGrammarFeature(selected.relation, "directTimeRealization")) return own(count, { when: [] });
    const exact = governed ?? (directionalMealEvents.has(event) ? event : undefined);
    const clock = exact ? undefined : DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event);
    return own(count, { when: exact ? [exact] : doseTargetEventFamily(event), clock });
  }
}

/** A withholding action can exclude calendar members for its selected dose
 * noun. The registered action, target NP and temporal argument already own
 * their meanings; a calendar exclusion must not apply to unrelated slots.
 * @param context Shared source action frames and lexical tokens.
 * @param start Explicit calendar-exclusion marker token.
 */
export function calendarExclusionLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.clinical.calendar-exclusion", (context, start) => {
    const commaToken = context.tokens[start];
    const comma = Boolean(commaToken && commaToken.kind === LexKind.Separator &&
      commaToken.original === "," && !context.state.consumed.has(commaToken.index));
    const leadIndex = comma ? start + 1 : start;
    const lead = context.tokens[leadIndex];
    if (!lead || context.state.consumed.has(lead.index)) return [];
    const withComma = (sign: ReturnType<typeof clinicalAdjunctSign>) => {
      if (!comma) return sign;
      const tokens = [commaToken, ...sign.tokens];
      const consumedTokenIndices = [commaToken.index, ...sign.consumedTokenIndices];
      return { ...sign, tokens, consumedTokenIndices, span: { start, end: sign.span.end } };
    };
    const lexicon = medicationConditionLexicalFeatures(context.options?.locale).calendar;
    // An anchored provider cue can span words without searching for a later
    // exclusion at each token. Reuse the selected span in the payload reader.
    const cueMatch = lexicon.startCue?.exec(context.state.input.slice(lead.sourceStart));
    const cue = cueMatch?.index === 0 && cueMatch[0].length
      ? { start: lead.sourceStart, end: lead.sourceStart + cueMatch[0].length } : undefined;
    if (!cue && !CALENDAR_EXCLUSION_TOKENS.has(normalizeTokenLower(lead))) return [];
    const clauseBoundary = context.tokens.find((token, index) => {
      if (token.index >= context.limit || token.sourceStart <= lead.sourceStart ||
          (token.kind !== LexKind.Punctuation && token.kind !== LexKind.Separator) ||
          !hasStrongBoundary(token.original)) return false;
      const previous = context.tokens[index - 1];
      // A weekday period continues its list when the next registered weekday
      // or known date is adjacent or reached through declared list connectors.
      if (token.original !== "." || previous?.sourceEnd !== token.sourceStart ||
          !hasDayOfWeekMeaning(previous)) return true;
      let next = index + 1;
      while (next < context.tokens.length && context.tokens[next].index < context.limit &&
          (LIST_SEPARATORS.has(normalizeTokenLower(context.tokens[next])) ||
            coordinationConnectorKind(normalizeTokenLower(context.tokens[next])) !== "unknown")) next++;
      const member = context.tokens[next];
      if (!member || member.index >= context.limit) return true;
      if (hasDayOfWeekMeaning(member) ||
          contextDateAt(context, member.sourceStart)) return false;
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
    let scopeEnd = context.state.input.slice(0, boundary).replace(/\s+$/u, "").length;
    let exclusion = matchCalendarExclusion(
      context.state.input,
      context.options,
      context.dateSpans,
      scopeEnd,
      lead.sourceStart,
      cue
    );
    // A complete configured/list nominal keeps precedence. A pending calendar
    // coordinator before an actual event complement belongs to the outer chart;
    // the permissive weekday text recognizer must not consume that connector.
    const prefixEnd = calendarPrefixBeforeTime(context, cue?.end ?? lead.sourceEnd, clauseEnd);
    const danglingConnector = prefixEnd !== undefined && context.tokens.some(token =>
      token.sourceStart === prefixEnd && token.sourceEnd === scopeEnd);
    if (prefixEnd !== undefined && (!exclusion || danglingConnector)) {
      const prefix = matchCalendarExclusion(context.state.input, context.options, context.dateSpans,
        prefixEnd, lead.sourceStart, cue);
      if (prefix) { scopeEnd = prefixEnd; exclusion = prefix; }
    }
    if (!exclusion) {
      const slot = excludedDoseNominal(context, lead.sourceStart, cue?.end ?? lead.sourceEnd,
        durationBoundary ?? clauseEnd, durationBoundary !== undefined,
        durationBoundary === undefined ? clauseBoundary : undefined);
      if (slot) return [withComma(slot)];
      // This registered lexical operand already has one producer. An
      // unresolved exclusion must not publish a second occurrence of it
      // or compete with its valid Calendar predicate.
      if (registeredActivityDayNominalAt(context, leadIndex)) return [];
      // An actual conditional complement owns a resolved exception.
      // Keep genuine calendar alternatives, not a second unresolved
      // interpretation of that same complete lexical relation.
      if (intrinsicConditionMarkerAt(context, leadIndex)?.lexical?.exclusionComplement &&
          intrinsicConditionCandidatesAt(context, leadIndex).some(sign => sign.synsem.valence.instructionCondition?.clinicalGuard)) return [];
      const range = {
        start: lead.sourceStart,
        end: scopeEnd
      };
      const tokens = overlappingAvailableTokens(context, range.start, range.end);
      if (!tokens.length) return [];
      return [withComma(clinicalAdjunctSign(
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
      ))];
    }
    if (!tokenContainsOffset(context, leadIndex, exclusion.start)) return [];
    const tokens = overlappingAvailableTokens(context, exclusion.start, exclusion.end);
    if (!tokens.length) return [];
    return [withComma(clinicalAdjunctSign("hpsg.lex.clinical.calendar-exclusion", context, tokens, {
      excludedDates: exclusion.dates,
      excludedWeekdays: exclusion.excluded,
      localRanges: [{ start: exclusion.start, end: exclusion.end }],
      evidence: [{
        rule: "hpsg.lex.clinical.calendar-exclusion",
        kind: "calendar-exclusion",
        ranges: [{ start: exclusion.start, end: exclusion.end }]
      }]
    }))];
  });
}

function hasStrongBoundary(text: string): boolean { return /[.!?;]/u.test(text); }

/** Native token boundaries after each lexical head or argument, in
 * occurrence order. A source offset can cover multiple lexical tokens. */
const guardBoundaries = new WeakMap<HpsgClauseContext["tokens"], Map<number, number[]>>();
function boundariesAfter(tokens: HpsgClauseContext["tokens"], sourceEnd: number): readonly number[] {
  let positions = guardBoundaries.get(tokens);
  if (!positions) {
    positions = new Map();
    for (let i = 0; i < tokens.length; i++) {
      const end = tokens[i].sourceEnd, prior = positions.get(end);
      if (prior) prior.push(i + 1);
      else positions.set(end, [i + 1]);
    }
    guardBoundaries.set(tokens, positions);
  }
  return positions.get(sourceEnd) ?? [];
}

function endsInOpaqueState(atom: MedicationCondition): boolean {
  while (atom.kind === "not" || "conditions" in atom) {
    if (atom.kind === "not") atom = atom.condition;
    else {
      if (!atom.conditions.length) return false;
      atom = atom.conditions[atom.conditions.length - 1];
    }
  }
  return atom.kind === "state" && !atom.finding && !atom.wording;
}

/** After a measured hold, a fronted indication can license its own
 * Amount. Neither the indication alone nor its opaque extension over
 * the command can then serve as the hold's postfix predicate. */
function selectsFollowingAmount(context: HpsgClauseContext, state: Pick<HpsgConditionInput, "span">, atom: MedicationCondition): boolean {
  const { tokens, options } = context;
  for (const sign of prnAt(context, state.span.start)) {
    const end = sign.span.end;
    if (!sign.synsem.valence.prn?.conditional || end > state.span.end || end >= context.limit) continue;
    const action = actionMatchAt(tokens, end, options);
    // A dependent activity or a governed quantity ("after two doses")
    // remains inside the condition. A maximum cannot supply a new dose.
    if (action && (!action.definition.acceptsAmount || action.definition.procedural ||
        actionDirectiveLicenseAt(tokens, end) === false ||
        actionActivityForm(tokens, end, end + action.length, action.definition, options) === "nonfinite")) continue;
    const amount = indicationDoseAt(context, action ? end + action.length : end);
    if (!amount || amount.end < context.limit && intrinsicConditionMarkerAt(context, amount.end) ||
        hasCadenceOrLimit(context, end) ||
        sign.tokens.some(token => token.index > state.span.start &&
          resolveActionRelationSurface(normalizeTokenLower(token)))) continue;
    if (end === state.span.end || amount.end <= state.span.end && endsInOpaqueState(atom)) return true;
  }
  return false;
}

/** A complete selected head may take its own lexical predicate. It
 * cannot take an opaque extension of that predicate across an adjacent
 * finite action with its own condition or cadence. Consult only the signed
 * readings already available at this join, without parsing a later guard. */
export function crossesGuardedAction(
  context: HpsgClauseContext, owner: Pick<HpsgConditionInput, "span" | "tokens" | "synsem">, state: Pick<HpsgConditionInput, "span" | "synsem">
): boolean {
  const whole = state.synsem.valence.instructionCondition;
  const atom = whole?.clinicalCondition;
  if (whole?.predicate && atom && !whole.alternative && !whole.predicateTiming &&
      owner.span.end === state.span.start && owner.synsem.valence.instructionWithholding?.some(d => !d.requiresNegation && d.target.dose) &&
      selectsFollowingAmount(context, state, atom)) return true;
  if (!whole?.predicate || whole.alternative || whole.prnReading || whole.predicateTiming ||
      atom?.kind !== "state" || atom.finding || atom.wording || whole.predicate.span?.end !== whole.sourceEnd)
    return false;
  const guards = context.clinicalCache.conditionLookahead;
  const readings = guards?.get(state.span.start);
  if (!guards || !readings || readings.length < 2) return false;
  const last = conditionInputToken(owner.tokens, owner.tokens.length - 1);
  if (!last || last.sourceEnd > whole.sourceStart || !owner.synsem.valence.instructionActions?.some(
    frame => frame.span.end === last.sourceEnd)) return false;
  for (const reading of readings) {
    const part = reading.synsem.valence.instructionCondition, first = part?.clinicalCondition;
    if (!part?.predicate || first?.kind !== "state" ||
        !first.finding && !("role" in part.predicate && part.predicate.conceptId) ||
        part.sourceStart !== whole.sourceStart || part.relation !== whole.relation ||
        part.predicate.span?.end !== part.sourceEnd || reading.span.end >= state.span.end ||
        context.tokens[reading.span.end - 1]?.sourceEnd !== part.sourceEnd) continue;
    const next = context.tokens[reading.span.end];
    const { actions } = prepareInstructionCandidates(context);
    for (const pos of actionCandidatePositions(getInstructionActionCandidates(context), next.sourceStart)) {
      const { frame } = actions[pos];
      if (frame.span.end >= whole.sourceEnd) continue;
      const directive = intrinsicActionDirective(frame);
      if (!directive || directive.activityForm === "nonfinite") continue;
      // A warning cannot absorb a second prohibition. At the start of
      // the instruction it also supplies no positive antecedent to a
      // procedural Repeat. Its own measured Object and complete cadence
      // close that imperative. A registered Object retains its own sense.
      const argument = frame.args.length === 1 ? frame.args[0] : undefined;
      if (argument?.span && argument.span.end === frame.span.end &&
          (frame.polarity === AdvicePolarity.Negate && argument.role === AdviceArgumentRole.Amount ||
           frame.predicate.semanticClass === "repeat" && argument.role === AdviceArgumentRole.Object &&
             !hasAdviceArgumentFacts(argument) && !owner.span.start && !owner.synsem.head.dose) &&
          owner.synsem.valence.instructionActions?.length === 1 &&
          owner.synsem.valence.instructionActions[0].polarity === AdvicePolarity.Negate &&
          owner.synsem.valence.instructionActions[0].args.some(arg => arg.role === AdviceArgumentRole.Amount)) {
        for (const i of boundariesAfter(context.tokens, directive.head.end)) {
          if (i <= reading.span.end || i >= state.span.end || context.tokens[i].sourceStart !== argument.span.start) continue;
          const amount = medicationAmountAt(context, i);
          if (!amount || context.tokens[amount.end - 1].sourceEnd !== frame.span.end) continue;
          const end = closedCadenceNominalEnd(context, amount.end);
          if (end && context.tokens[end - 1].sourceEnd === whole.sourceEnd) return true;
        }
      }
      if (!first.finding || directive.head.start !== frame.span.start) continue;
      for (const i of boundariesAfter(context.tokens, frame.span.end)) {
        if (i <= reading.span.end || i >= state.span.end) continue;
        for (const candidate of guards.get(i) ?? []) {
          const trailing = candidate.synsem.valence.instructionCondition;
          if (trailing?.sourceEnd === whole.sourceEnd && trailing.predicate?.span?.end === whole.sourceEnd &&
              trailing.clinicalCondition && !trailing.alternative && !trailing.predicateTiming) return true;
        }
      }
    }
  }
  return false;
}

/** A bare unresolved state cannot swallow both an independently licensed
 * predicate and a complete finite administration ending in its own rate.
 * The existing quantity lookahead supplies the very same lexical daughter
 * to the chart. Scope and any intervening opaque material remain unselected. */
function absorbsGuardedRate(context: HpsgClauseContext, state: HpsgSign, readings: HpsgSign[]): boolean {
  const whole = state.synsem.valence.instructionCondition;
  if (!whole?.clinicalCondition) return false;
  // A restrictive marker or an earlier measured conjunct can license
  // the whole phrase even when its final operand swallowed the command.
  // Test just that operand for opacity. The shorter selected predicate
  // retains the full original polarity and Boolean structure.
  if (!endsInOpaqueState(whole.clinicalCondition)) return false;
  // Only a fronted indication can select an otherwise unlinked
  // administration on its right. A postfix indication may already
  // belong to the preceding command. Test the entire registered
  // marker so the inner IF of ONLY IF keeps the outer eligibility.
  const fronted = state.span.start === 0 ||
    (intrinsicConditionMarkerAt(context, 0)?.markerEnd ?? 0) > whole.sourceStart;
  for (const reading of readings) {
    const guard = reading.synsem.valence.instructionCondition;
    if (!guard || !fronted && (!guard.clinicalGuard || whole.clinicalGuard || whole.clinicalCondition.kind !== "state") ||
        guard.sourceStart !== whole.sourceStart ||
        guard.relation !== whole.relation || guard.sourceEnd >= whole.sourceEnd) continue;
    // Adjacency belongs to the selected tokens. Whitespace after the
    // predicate is outside both daughters. Do not cross an intervening
    // token or an unconsumed part of the predicate's final token.
    const next = context.tokens[reading.span.end];
    if (!next || next.sourceStart < guard.sourceEnd ||
        context.state.input.slice(guard.sourceEnd, next.sourceStart).trim()) continue;
    for (const action of prepareInstructionCandidates(context).actions) {
      if (action.attachmentClass !== "administration" || !action.definition?.acceptsAmount ||
          action.frame.span.start !== next.sourceStart || action.frame.span.end !== whole.sourceEnd) continue;
      const head = intrinsicActionDirective(action.frame);
      if (!head || head.head.start !== next.sourceStart || head.activityForm === "nonfinite") continue;
      for (let i = reading.span.end; i < state.span.end; i++) {
        if (context.tokens[i].sourceStart < head.head.end) continue;
        for (const sign of clinicalQuantityAt(context, i)) {
          const quantity = sign.synsem.head.dose?.clinicalQuantity;
          if (sign.span.end !== state.span.end || quantity?.representation !== "rate-quantity" ||
              quantity.status !== "resolved") continue;
          // Bare IF can introduce an indication. Require the same complete
          // conditional PRN daughter at this boundary. It keeps its own
          // interpretation when the chart attaches it to the administration.
          // The inner marker of an explicit eligibility phrase shares
          // its licensed predicate, only at that very same right edge.
          if (guard.clinicalGuard || isMedicationGuardMarker(context, state.span.start, reading.span.end)) return true;
          for (const prn of prnAt(context, state.span.start)) {
            if (!prn.synsem.valence.prn?.conditional || prn.span.end > reading.span.end) continue;
            if (prn.span.end === reading.span.end) return true;
            // The indication may precede a selected scheduling phrase.
            // Require its complete lexical complement up to the actual
            // finite head. Only the chart can attach that Event or Dose.
            for (const rule of followingCadenceRules()) {
              for (const event of rule.match(context, prn.span.end)) {
                if (event.span.end === reading.span.end && event.synsem.head.schedule?.when?.length &&
                    event.synsem.head.schedule.attachmentClass !== "procedure") return true;
              }
            }
          }
        }
      }
    }
  }
  return false;
}

/** A complete comparison licenses its unit as one constituent. An
 * otherwise opaque prefix ending inside that unit cannot turn its
 * denominator into the head of a separate imperative. A predicate
 * licensed in its own right still competes at its own boundary. */
export function splitsMeasurementUnit(context: HpsgClauseContext, sign: HpsgSign, readings: readonly HpsgSign[]): boolean {
  const part = sign.synsem.valence.instructionCondition;
  const state = part?.clinicalCondition;
  if (!part?.predicate?.span || part.clinicalGuard || part.prnReading || part.predicateTiming ||
      state?.kind !== "state" || state.finding || state.wording ||
      part.predicate.span.end !== part.sourceEnd) return false;
  for (const reading of readings) {
    const whole = reading.synsem.valence.instructionCondition;
    const measurement = whole?.clinicalCondition;
    if (!whole?.clinicalGuard || measurement?.kind !== "measurement" || !measurement.unit ||
        whole.sourceStart !== part.sourceStart || whole.relation !== part.relation ||
        whole.predicate?.span?.start !== part.predicate.span.start ||
        whole.predicate.span.end !== whole.sourceEnd || whole.sourceEnd <= part.sourceEnd) continue;
    const unitStart = whole.sourceEnd - measurement.unit.length;
    if (unitStart < part.sourceEnd && context.state.input.slice(unitStart, whole.sourceEnd) === measurement.unit) return true;
  }
  return false;
}

export function conditionLexicalRule(
  allowOverlappingGuard = false,
  nextLexicalRule?: HpsgLexicalRule<HpsgClauseContext>
): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.condition", (context, start) => {
    const alternative = otherwiseConditionMarkerAt(context, start);
    const intrinsic = alternative ? [alternative] : intrinsicConditionCandidatesAt(context, start);
    const primary = intrinsic.length ? intrinsic.filter(sign =>
      (intrinsic.length < 2 || !absorbsGuardedRate(context, sign, intrinsic) &&
        !(splitsMeasurementUnit(context, sign, intrinsic) && canPlanNativeUnification(context.deps))) &&
      !absorbsIndicationAndPredicate(context, sign)) : intrinsic;
    const next = nextLexicalRule?.match(context, start);
    // Clinical guards are already among the intrinsic candidates. The only
    // extra readings are guards shadowed by an overlapping alternative cue.
    // Keep the optional next rule in its original lexical receipt order.
    const extra = alternative && allowOverlappingGuard
      ? intrinsicConditionCandidatesAt(context, start).filter(sign =>
        sign.synsem.valence.instructionCondition?.clinicalGuard)
      : undefined;
    if (next?.length) return extra?.length ? primary.concat(next, extra)
      : primary.length ? primary.concat(next) : next;
    return extra?.length ? primary.concat(extra) : primary;
  });
}
