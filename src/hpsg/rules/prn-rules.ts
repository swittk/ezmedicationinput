import { unmeasuredDirectCareSite } from "../action-binding";
import { localAsNeededLabels } from "../../locale-realization";
import { publishLexicalWithholdingDaughters } from "./condition-rules";
import { selectedSymptomOnset, symptomOnsetLead } from "../symptom-onset-lexicon";
import { mapIntervalUnit } from "../../timing-period";
import { conditionInputToken, type HpsgConditionInput } from "../condition-input";
import { isRepeatTime } from "../cadence-argument";
import { actionValencesEndingAtSource, framesStartingAt, licensesAdministrationSite, prepareInstructionCandidates, selectedActionValenceAt } from "../procedural-context";
import { medicationAmountAt, precedingMedicationAmountEnd, quantityTokenAvailable } from "../quantity-lexicon";
import { eventOffsetQuantityAt } from "../event-lexicon";
import { argumentFromConceptDefinition, getMedicationInstructionConcept, hasNeedRecipient, isElapsedRepeatReference,
  medicationInstructionConceptCodings, resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import { relationHasGrammarFeature, resolveActionRelationSurface } from "../../relation-terminology";
import { actionMatchAt } from "../../instruction-action-parser";
import {
  EVENT_TIMING_TOKENS,
  TIMING_ABBREVIATIONS,
  WORD_FREQUENCIES,
  normalizeBodySiteKey
} from "../../maps";
import { resolveBodySiteLexemeMeaning, type ResolvedBodySitePhrase } from "../../body-site-grammar";
import { conditionNegationPrefixLength, negatesConditionLead, medicationConditionAtomLexeme, medicationConditionLexicalFeatures, medicationGuardLeadLexeme,
  normalizeMedicationConditionStateText } from "../../medication-condition";
import { inferMedicationLocale } from "../../locale-detection";
import { guardHasMeasurement, instructionConditionDaughter, intrinsicConditionCandidatesAt, intrinsicConditionMarkerAt,
  selectedNeedOperand, indicationMother, indicationMotherSynsem } from "../constructions";
import { combineSignFeatureStructures } from "../feature-structure";
import {
  normalizeSymptomKey,
  resolveSymptomDefinition,
  matchPrnReasonSelection,
  buildCombinedPrnReasonCanonical
} from "../../symptom-terminology";
import { LexKind } from "../../lexer/token-types";
import {
  eventTimingExpressionAt, eventTimingNominalFacts, isExplicitPrnClauseLead, isMedicationDoseSlotNominal
} from "../../event-timing-expression";
import { isExplicitlyUndosedTest, medicationInstructionActionIsSafetyScopeTarget, resolveMedicationInstructionAction } from "../../instruction-action-terminology";
import { frameActionDefinition } from "../../instruction-graph-ownership";
import { getProceduralFrames } from "../procedural-context";
import { Token } from "../../parser-state";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, EventTiming, PrnReasonLookupRequest, type InstructionConceptComponent, type TextRange } from "../../types";
import { normalizeUnit } from "../../unit-lexicon";
import {
  EVERY_INTERVAL_TOKENS,
  FREQUENCY_NUMBER_WORDS,
  FREQUENCY_SIMPLE_WORDS,
  FREQUENCY_TIMES_WORDS,
  mapFrequencyAdverb,
} from "../timing-lexicon";
import {
  ACTION_COORDINATION_CONNECTORS,
  doseComparatorPrefixAt,
  ACTION_DIRECTIVE_PREFIXES,
  AS_NEEDED_LEAD_PHRASES,
  CLOCK_LEAD_TOKENS,
  MEAL_RELATION_BY_TOKEN,
  EVENT_PREPOSITIONS,
  DURATION_LEAD_TOKENS,
  DURATION_ARGUMENT_LEAD_TOKENS,
  INSTRUCTION_START_WORDS,
  MAXIMUM_COUNT_LEAD_FIRST_TOKENS,
  MAXIMUM_COUNT_LEAD_TOKENS,
  NEGATIVE_ACTION_DIRECTIVE_LEADS,
  OBSERVATION_EPISODE_WORDS,
  PRN_BREAKING_COORDINATORS,
  PRN_COMPACT_REASON_SEPARATORS,
  PRN_CONTEXTUAL_REASON_LEADS,
  PRN_CONDITIONAL_SITE_BOUNDARY_ANCHORS,
  PRN_DEFAULT_SITE_CONNECTOR,
  PRN_GENERIC_LOCATED_HEADS,
  PRN_LEADS,
  PRN_PREDICATE_REASON_NORMALIZATIONS,
  PRN_REASON_COORDINATORS,
  RECURRING_EVENT_RESTRICTORS,
  PRN_REASON_LEAD_INS,
  PRN_REASON_MULTIWORD_LEAD_INS,
  PRN_REASON_SITE_CONNECTORS,
  PRN_STANDALONE_REASON_LEADS,
  SUBORDINATE_ACTION_NOMINALIZERS,
  RELATIVE_INTERVAL_TRAILING_RELATIONS,
  SITE_DISPLAY_FILLERS,
  SYMPTOM_ADJUSTMENT_CONNECTORS,
  SYMPTOM_ADJUSTMENT_LEADS,
  SYMPTOM_ADJUSTMENT_PATIENT_INSTRUCTION_LEADS,
  coordinationConnectorKind, isPerDoseMarker, parseClockAt
} from "../lexical-classes";
import { isMedicationAdministrationMethod } from "../method-lexicon";
import { ACTION_SEQUENCE_MARKERS } from "../../relation-terminology";
import {
  clinicalDurationAt,
  activityEventNominalAt,
  hasPrecedingMedicationAmount,
  timedActivityNominalAt,
  HpsgClauseContext,
  maximumCountLeadAt,
  maximumDosePeriodAt,
  compactMaximumPeriodAt,
  maximumConstituentAt,
  exactCountCardinalValue,
  maximumOccurrenceAt,
  hasLexicalSeparator,
  isPunctuation,
  joinTokenText,
  lexicalRule,
  normalizeTokenLower,
  rangeFromTokens,
  splitByLexicalSeparators,
  startsMedicationGuard,
  isMedicationGuardMarker,
  tokensAvailable
} from "../rule-context";
import { HpsgLexicalRule, HpsgSign, HpsgSynsem, HpsgInstructionConditionDaughter, lexicalSign } from "../signature";
import { measuredCourseAt, weekdayNominalAt, weekdayRangeAt, singleOccurrencePhraseAt, cadenceBoundaryNominalAt, cadenceNominalEnd, closedCadenceNominalEnd, durationNominalAt, isScheduleLead, followingCourseDurationHeaderAt, eventTimingPhraseRule, measuredActionEventEnd } from "./timing-rules";
import { productRouteHint } from "./product-route";
import { selectedAnchoredSites } from "./site-rules";
import { explicitDoseLexicalEnd, routeLexicalRule } from "./core-rules";

export const MEDICATION_PURPOSE_RULE = "hpsg.lex.instruction.medicationPurpose";

/** The complete qualified medication Activity after a measured dose is
 * a purpose nominal. Only an actual selected indication can compete. */
export function medicationPurposeEnd(context: HpsgClauseContext, start: number): number | undefined {
  const purpose = medicationPurposeAt(context, start);
  return purpose && purpose.reasonEnd === undefined ? purpose.end : undefined;
}

/** A purpose may follow a measured dose directly or after its need.
 * Without a delimiter, an independently targeted dose needs a distinct
 * unit and Site. A marked upper limit cannot supply a new amount. */
function separateNeedAmount(context: HpsgClauseContext, start: number, end: number, delimited = false): boolean {
  const lead = precedingMedicationAmountEnd(context, start);
  if (!lead) return false;
  const first = normalizeTokenLower(context.tokens[lead]);
  if (!(lead === start || lead + 1 === start && PRN_LEADS.has(first) || lead + 2 === start &&
      AS_NEEDED_LEAD_PHRASES.has(first + " " + normalizeTokenLower(context.tokens[lead + 1])))) return false;
  const left = normalizeUnit(normalizeTokenLower(context.tokens[lead - 1]), context.options);
  const right = medicationAmountAt(context, end);
  if (!left || !right?.unit) return false;
  if (delimited) return right.end === context.limit || !startsMaximumCountLead(context, right.end);
  return left !== right.unit && right.end < context.limit &&
    selectedAnchoredSites(context, right.end).some(sign => !!sign.synsem.valence.site?.coding?.code);
}

/** A selected opaque nominal without a need must occupy the whole
 * interval between the signed medication and the next amount. */
export function directPurposeAt(context: HpsgClauseContext, start: number, end: number): boolean {
  return start < end && resolveActionRelationSurface(normalizeTokenLower(context.tokens[start])) === AdviceRelation.For &&
    timedActivityNominalAt(context, start + 1)?.end === end;
}

/** A clinical Activity inside a purpose can share a lexical head
 * with a quantified command. The nominal reading still needs the
 * complete, independently selected right-hand administration. */
export function purposeBeforeAmount(context: HpsgClauseContext, amount: number, head: TextRange): boolean {
  // A comma may belong to the coordination instead of an Action's
  // argument list. Keep both attachments for the actual marker to select.
  const end = amount && context.tokens[amount - 1].original === "," &&
    quantityTokenAvailable(context, amount - 1) ? amount - 1 : amount;
  if (!end || context.tokens[end - 1].sourceEnd !== head.end ||
      resolveMedicationInstructionConcept(context.tokens[end - 1].original, context.options)?.role !== AdviceArgumentRole.Activity)
    return false;
  for (let i = end - 2; i > 0; i--) {
    const token = context.tokens[i];
    if (token.sourceStart >= head.start) continue;
    if (isPunctuation(normalizeTokenLower(token))) break;
    const relation = resolveActionRelationSurface(normalizeTokenLower(token));
    if (!relation) continue;
    if (relation !== AdviceRelation.For || !separateNeedAmount(context, i, amount, end < amount)) return false;
    const nominal = timedActivityNominalAt(context, i + 1);
    return !!nominal && nominal.end === end && context.tokens[nominal.start].sourceStart === head.start;
  }
  return false;
}

/** A dose noun can own a preceding event in a purpose. Require a complete
 * registered dose slot, leaving an event alone available as timing. */
function eventDosePurposeEnd(context: HpsgClauseContext, start: number): number | undefined {
  const event = eventTimingExpressionAt(context.tokens, start, context.state.consumed, context.limit);
  if (!event || !eventTimingNominalFacts(event.timing).bare) return;
  const slot = tokensAvailable(context, start, event.length + 1);
  if (slot && isMedicationDoseSlotNominal(slot.map(normalizeTokenLower), context.options)) return start + slot.length;
}

function medicationPurposeAt(context: HpsgClauseContext, start: number) {
  const noun = timedActivityNominalAt(context, start + 1);
  if (noun && !isMedicationAdministrationMethod(normalizeTokenLower(context.tokens[noun.start]), context.options)) return;
  const end = noun?.end ?? eventDosePurposeEnd(context, start + 1);
  if (end === undefined || !hasPrecedingMedicationAmount(context, start) ||
      startsDoseComplement(context, end) && (!noun || !separateNeedAmount(context, start, end))) return;
  const reason = context.tokens.slice(start + 1, end);
  const reasonEnd = isKnownPrnReasonText(context, joinTokenText(reason)) ? end
    : selectedPrnReasonEnd(context, [], start + 1, true);
  return { end, reasonEnd };
}

/** A marked Amount starts at its introducer. A number or modifier
 * alone cannot supply the boundary of an otherwise open indication. */
export function indicationDoseAt(context: HpsgClauseContext, start: number) {
  const token = context.tokens[start];
  if (!token || !quantityTokenAvailable(context, start)) return;
  if (isPerDoseMarker(normalizeTokenLower(token))) start++;
  return medicationAmountAt(context, start);
}

function startsDoseComplement(context: HpsgClauseContext, start: number): boolean {
  return !!indicationDoseAt(context, start);
}

export function startsMaximumCountLead(context: HpsgClauseContext, start: number): boolean {
  return maximumCountLeadAt(context, start)?.headStart === start;
}

function prnReasonBoundary(lower: string, context: HpsgClauseContext): boolean {
  return (
    /^x[0-9]+(?:\.[0-9]+)?$/.test(lower) ||
    // A detached multiplication marker opens the course count ("prn pain x 5 days").
    (lower === "x" || lower === "*" || lower === "×") ||
    (DURATION_LEAD_TOKENS.has(lower) || DURATION_ARGUMENT_LEAD_TOKENS.has(lower)) ||
    MAXIMUM_COUNT_LEAD_TOKENS.has(lower) ||
    (isPunctuation(lower) && !PRN_REASON_COORDINATORS.has(lower)) ||
    Boolean(
      isMedicationAdministrationMethod(lower, context.options) ||
      INSTRUCTION_START_WORDS.has(lower) ||
      productRouteHint(lower) ||
      normalizeUnit(lower, context.options) ||
      TIMING_ABBREVIATIONS[lower] ||
      WORD_FREQUENCIES[lower] ||
      EVERY_INTERVAL_TOKENS.has(lower) ||
      mapFrequencyAdverb(lower) ||
      mapIntervalUnit(lower)
    )
  );
}

interface ParsedPrnReasonAtom {
  text: string;
  tokens: Token[];
  request: PrnReasonLookupRequest;
  /** The complete state lead selects one unqualified nominal finding. */
  nominalState?: true;
  conjuncts?: PrnReasonLookupRequest[];
  locatedHead?: {
    text: string;
    canonical?: string;
  };
}

interface PrnReasonParseOptions {
  predicative?: boolean;
  observedTokens?: ReadonlySet<Token>;
}

function isKnownPrnReasonText(context: HpsgClauseContext, text: string): boolean {
  return Boolean(resolveSymptomDefinition(
    text,
    context.options?.prnReasonMap,
    context.options?.symptomMap
  ));
}

function normalizeLocatedReasonHead(text: string): string | undefined {
  const canonical = normalizeSymptomKey(text);
  if (!canonical) {
    return undefined;
  }
  return PRN_GENERIC_LOCATED_HEADS.get(canonical) ?? canonical;
}

function isLocatedReasonHead(context: HpsgClauseContext, text: string): boolean {
  const canonical = normalizeLocatedReasonHead(text);
  return Boolean(canonical && (
    resolveSymptomDefinition(
      canonical,
      context.options?.prnReasonMap,
      context.options?.symptomMap
    ) ||
    PRN_GENERIC_LOCATED_HEADS.has(canonical)
  ));
}

function normalizePredicativeReasonText(text: string): string {
  return PRN_PREDICATE_REASON_NORMALIZATIONS.get(normalizeSymptomKey(text) ?? "") ?? text;
}

function normalizePredicativeReasonHead(
  context: HpsgClauseContext, text: string, options?: PrnReasonParseOptions
): string {
  const normalized = normalizePredicativeReasonText(text);
  if (!options?.predicative) return normalized;
  let stateText = text;
  for (const prefix of medicationConditionLexicalFeatures(context.options?.locale).stateLeads) {
    stateText = stateText.replace(prefix, "").trim();
  }
  if (stateText === text) return normalized;
  // A complete selected head keeps priority over a stock state predicate.
  if (isKnownPrnReasonText(context, text)) return text;
  const predicate = normalizePredicativeReasonText(stateText);
  return isKnownPrnReasonText(context, predicate) ? predicate : normalized;
}

/** Opaque retained wording is not evidence for a site boundary or ellipsis. */
function isResolvedBodySite(site: ResolvedBodySitePhrase | undefined): boolean {
  return Boolean(site?.coding || site?.definition || site?.spatialRelation?.targetCoding?.code);
}

function canStartPrnReasonAtom(context: HpsgClauseContext, start: number): boolean {
  const first = context.tokens[start];
  if (!first || context.state.consumed.has(first.index)) {
    return false;
  }
  const firstLower = normalizeTokenLower(first);
  if (!firstLower || PRN_REASON_COORDINATORS.has(firstLower) || prnReasonBoundary(firstLower, context)) {
    return false;
  }

  const parts: Token[] = [];
  for (let cursor = start; cursor < Math.min(context.limit, start + 5); cursor += 1) {
    const token = context.tokens[cursor];
    if (!token || context.state.consumed.has(token.index)) {
      break;
    }
    const lower = normalizeTokenLower(token);
    if (!lower || PRN_REASON_COORDINATORS.has(lower) || prnReasonBoundary(lower, context)) {
      break;
    }
    parts.push(token);
    if (isKnownPrnReasonText(context, joinTokenText(parts)) || isLocatedReasonHead(context, joinTokenText(parts))) {
      return true;
    }
  }

  const resolvedSite = resolveBodySiteLexemeMeaning(first.original, context.options?.siteCodeMap, {
    bodySiteContext: context.options?.context?.bodySiteContext
  });
  return isResolvedBodySite(resolvedSite);
}

function canContinuePrnReasonAfterSeparator(context: HpsgClauseContext, index: number): boolean {
  for (let cursor = index + 1; cursor < context.limit; cursor += 1) {
    const token = context.tokens[cursor];
    if (!token || context.state.consumed.has(token.index)) {
      return false;
    }
    const lower = normalizeTokenLower(token);
    if (!lower) {
      continue;
    }
    if (PRN_REASON_COORDINATORS.has(lower)) {
      continue;
    }
    return canStartPrnReasonAtom(context, cursor);
  }
  return false;
}

function startsDosageSiteComplement(context: HpsgClauseContext, start: number): boolean {
  const anchor = context.tokens[start];
  if (!anchor || !PRN_CONDITIONAL_SITE_BOUNDARY_ANCHORS.has(normalizeTokenLower(anchor))) {
    return false;
  }
  const displayTokens: Token[] = [];
  for (let cursor = start + 1; cursor < context.limit; cursor += 1) {
    const token = context.tokens[cursor];
    if (!token || context.state.consumed.has(token.index)) {
      break;
    }
    const lower = normalizeTokenLower(token);
    if (
      !lower ||
      PRN_REASON_COORDINATORS.has(lower) ||
      prnReasonBoundary(lower, context)
    ) {
      break;
    }
    if (!SITE_DISPLAY_FILLERS.has(lower)) {
      displayTokens.push(token);
    }
    const sourceText = joinTokenText(displayTokens).replace(/[{}]/g, "").trim();
    if (
      sourceText &&
      isResolvedBodySite(resolveBodySiteLexemeMeaning(sourceText, context.options?.siteCodeMap, {
        bodySiteContext: context.options?.context?.bodySiteContext
      }))
    ) {
      return true;
    }
  }
  return false;
}

function countedCadenceAt(context: HpsgClauseContext, cursor: number, lower: string, allowCount = false): boolean {
  const kind = context.tokens[cursor].kind;
  return (kind === LexKind.Number || kind === LexKind.NumberRange ||
    FREQUENCY_SIMPLE_WORDS[lower] !== undefined || FREQUENCY_NUMBER_WORDS[lower] !== undefined) &&
    !!cadenceBoundaryNominalAt(context, cursor, allowCount) || allowCount && !!singleOccurrencePhraseAt(context, cursor);
}

/** A timed adjunct need not be preceded by an indication. Its complete
 * temporal complement keeps the governor with the Event or Clock. */
/** A word naming an Event can also begin an indication. Require
 * its complete extent. A following marked need belongs to its own position. */
function prnComplementBoundary(context: HpsgClauseContext, end: number): boolean {
  return end === context.limit || isPunctuation(normalizeTokenLower(context.tokens[end])) ||
    startsMedicationGuard(context, end) || isExplicitPrnClauseLead(context.tokens, end, context.state.consumed);
}

function completePrnEvent(context: HpsgClauseContext, at: number): boolean {
  if (!quantityTokenAvailable(context, at)) return false;
  const word = normalizeTokenLower(context.tokens[at]);
  const complete = (end: number) => prnComplementBoundary(context, end);
  const event = eventTimingExpressionAt(context.tokens, at, context.state.consumed, context.limit);
  if (event && complete(at + event.length) || EVENT_TIMING_TOKENS[word] && complete(at + 1)) return true;
  const relation = resolveActionRelationSurface(word, ["temporal"]);
  if (relation && MEAL_RELATION_BY_TOKEN.has(word) && quantityTokenAvailable(context, at + 1)) {
    const end = measuredActionEventEnd(context.tokens, at + 1, relation);
    if (end !== undefined && end <= context.limit && tokensAvailable(context, at, end - at) && complete(end)) return true;
  }
  return EVENT_PREPOSITIONS.has(word) && eventTimingPhraseRule().match(context, at).some(sign =>
    sign.synsem.head.schedule?.when?.length && sign.synsem.head.schedule.attachmentClass !== "procedure" &&
    complete(sign.span.end));
}

function prnTimeAt(context: HpsgClauseContext, cursor: number, lower: string, hasReason: boolean): boolean {
  if (EVENT_TIMING_TOKENS[lower] && cursor + 1 < context.limit &&
      PRN_REASON_COORDINATORS.has(normalizeTokenLower(context.tokens[cursor + 1])) &&
      completePrnEvent(context, cursor + 2)) return true;
  // A measured relative interval keeps its governor. Neither the
  // governor nor its number can be part of an open indication.
  const relation = resolveActionRelationSurface(lower, ["temporal"]);
  if ((relation === AdviceRelation.In || relation === AdviceRelation.After) &&
      clinicalDurationAt(context, cursor + 1, true)) return true;
  // A complete need can take a standalone count. A named symptom
  // can itself contain a count, so require a period there.
  if (countedCadenceAt(context, cursor, lower, !hasReason) || !hasReason && weekdayRangeAt(context, cursor)) return true;
  if ((hasReason || CLOCK_LEAD_TOKENS.has(lower) || MEAL_RELATION_BY_TOKEN.has(lower) ||
      context.tokens[cursor].kind === LexKind.Number) && isScheduleLead(context, cursor)) return true;
  if (MEAL_RELATION_BY_TOKEN.has(lower) &&
      relationHasGrammarFeature(resolveActionRelationSurface(lower), "activityFallback") &&
      activityEventNominalAt(context, cursor + 1)?.activity) return true;
  if (EVENT_TIMING_TOKENS[lower] && (cursor + 1 >= context.limit ||
      isPunctuation(normalizeTokenLower(context.tokens[cursor + 1])))) return true;
  return EVENT_PREPOSITIONS.has(lower) && eventTimingPhraseRule().match(context, cursor)
    .some(sign => sign.synsem.head.schedule?.when?.length && sign.synsem.head.schedule.attachmentClass !== "procedure");
}

/** An overt Amount can follow a leading anatomical argument. The
 * selected Action already knows its Dose even when the site has not
 * yet unified. A Site alone can also license the administration. */
function markedAdministration(context: HpsgClauseContext, start: number): boolean {
  if (start >= context.limit || !quantityTokenAvailable(context, start)) return false;
  const head = context.tokens[start];
  const action = selectedActionValenceAt(context, head.sourceStart, head.sourceEnd);
  return !!action && action.attachmentClass === "administration" &&
    action.frame.span.start === head.sourceStart && action.frame.polarity !== AdvicePolarity.Negate &&
    (action.dose?.attachmentClass === "administration" && !action.dose.actionBinding?.preparation ||
      licensesAdministrationSite(action.frame, action.definition));
}

/** Once the following Action selects its own Dose or Site, the coordinator
 * can no longer be the last token of the preceding need predicate.
 * Preserve a longer explicitly selected nominal. */
function separateAdministration(context: HpsgClauseContext, at: number, lower: string, reason: Token[]): boolean {
  return ACTION_COORDINATION_CONNECTORS.has(lower) && PRN_REASON_COORDINATORS.has(lower) &&
    markedAdministration(context, at + 1) && selectedPrnReasonEnd(context, reason, at, true) === undefined;
}

/** The ordinary reason boundary is shared with bounded selected-extent lookup. */
/** A predicate negator stays with its complement. A negative command
 * retains its own action head and closes the preceding indication. */
function negatedPrnStateAt(context: HpsgClauseContext, start: number): boolean {
  if (!quantityTokenAvailable(context, start) || start + 1 >= context.limit ||
      startsMaximumCountLead(context, start)) return false;
  const text = context.state.input.slice(context.tokens[start].sourceStart,
    context.tokens[context.limit - 1].sourceEnd);
  const lexicon = medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(text));
  const prefix = conditionNegationPrefixLength(text, lexicon);
  if (prefix === undefined) return false;
  const end = context.tokens[start].sourceStart + prefix;
  let body = start;
  while (body < context.limit && context.tokens[body].sourceStart < end) body++;
  return body < context.limit && !actionMatchAt(context.tokens, body, context.options);
}

function endsPrnReasonAt(
  context: HpsgClauseContext, cursor: number, hasReason: boolean, conditional = false
): boolean {
  const lower = normalizeTokenLower(context.tokens[cursor]);
  if (startsMedicationGuard(context, cursor)) return true;
  // A coordinator opening a selected Time complement cannot be
  // the preceding need's reason. Keep the governor and nominal intact.
  if (PRN_REASON_COORDINATORS.has(lower) && coordinationConnectorKind(lower) !== "unknown" &&
      quantityTokenAvailable(context, cursor + 1)) {
    const next = cursor + 1, word = normalizeTokenLower(context.tokens[next]);
    const clock = CLOCK_LEAD_TOKENS.has(word) ? next + 1 : next;
    const day = resolveActionRelationSurface(word) === AdviceRelation.On ? next + 1 : next;
    const cadence = closedCadenceNominalEnd(context, next);
    if ((quantityTokenAvailable(context, clock) &&
        parseClockAt(context.tokens, clock, context.limit, context.state.consumed) || weekdayRangeAt(context, day) ||
        completePrnEvent(context, next) || cadence !== undefined && prnComplementBoundary(context, cadence)) &&
        selectedPrnReasonEnd(context, [], cursor, true) === undefined &&
        selectedPrnReasonEnd(context, [], next, true) === undefined) return true;
  }
  // A repeated PRN or onset head introduces its own indication daughter.
  // Its phase cannot be absorbed into the preceding reason noun phrase.
  if (hasReason && PRN_REASON_COORDINATORS.has(lower) && (
      isExplicitPrnClauseLead(context.tokens, cursor + 1, context.state.consumed) ||
      hasSymptomOnsetPrnAt(context, cursor + 1))) return true;
  if (hasReason) {
    // A registered procedural head takes its own conjunction or disjunction.
    // Without that head the separator remains available to coordinate reasons.
    const actionStart = ACTION_SEQUENCE_MARKERS.has(lower) ||
      PRN_REASON_COORDINATORS.has(lower) && coordinationConnectorKind(lower) !== "unknown"
      ? cursor + 1 : cursor;
    const head = context.tokens[actionStart];
    if (head && actionStart < context.limit && !context.state.consumed.has(head.index)) {
      if (actionMatchAt(context.tokens, actionStart, context.options)?.definition.procedural) return true;
      // A registered negative prefix belongs with its following action head.
      if (NEGATIVE_ACTION_DIRECTIVE_LEADS.has(normalizeTokenLower(head))) {
        for (const prefix of ACTION_DIRECTIVE_PREFIXES) {
          const body = actionStart + prefix.parts.length;
          if (prefix.polarity !== AdvicePolarity.Negate || body >= context.limit ||
              !prefix.parts.every((part, offset) =>
                normalizeTokenLower(context.tokens[actionStart + offset]) === part)) continue;
          const action = actionMatchAt(context.tokens, body, context.options, false, body);
          if (action && body + action.length <= context.limit) return true;
        }
      }
      // A measured conjunct can inherit its Method. The coordinator
      // belongs to the two administrations, not to the first reason.
      if (actionStart !== cursor) {
        const doseStart = isMedicationAdministrationMethod(normalizeTokenLower(head), context.options)
          ? actionStart + 1 : actionStart;
        const end = explicitDoseLexicalEnd(context.tokens, doseStart, context.options, context.limit);
        if (end !== undefined && tokensAvailable(context, doseStart, end - doseStart)) return true;
      }
    }
  }
  if (PRN_REASON_COORDINATORS.has(lower) && PRN_BREAKING_COORDINATORS.has(lower) &&
      !canContinuePrnReasonAfterSeparator(context, cursor)) return true;
  const boundary = !PRN_REASON_COORDINATORS.has(lower) &&
    (startsMaximumCountLead(context, cursor) || prnReasonBoundary(lower, context) ||
      startsDoseComplement(context, cursor) ||
      prnTimeAt(context, cursor, lower, hasReason)) &&
    !isKnownPrnReasonText(context, lower);
  return boundary && !(conditional && negatedPrnStateAt(context, cursor));
}

/** A location before an observed count belongs inside the finding.
 * A bare administration Site or an independent weekday has no such
 * count. Keep the signed site and its following observation together. */
function observedSiteEnd(context: HpsgClauseContext, first: Token, start: number): number | undefined {
  for (const site of selectedAnchoredSites(context, start)) {
    const at = site.span.end;
    if (site.synsem.valence.site && !site.synsem.valence.site.actionOwner && at < context.limit &&
        observedFrequencyEnd(context, first, at) !== undefined) return at;
  }
}

/** A configured indication can own a complete site or time expression.
 * A selected symptom head alone does not choose its attachment. */
function selectedPrnReasonEnd(
  context: HpsgClauseContext, reasonTokens: Token[], start: number, temporal = false
): number | undefined {
  const options = context.options;
  const selections = options?.prnReasonSelections;
  if (!options?.prnReasonMap && !options?.symptomMap &&
      (!selections || Array.isArray(selections) && !selections.length)) return undefined;
  const selectionList = selections && (Array.isArray(selections) ? selections : [selections]);
  const parts = reasonTokens.slice();
  for (let cursor = start; cursor < context.limit; cursor++) {
    const token = context.tokens[cursor];
    if (!token || context.state.consumed.has(token.index)) break;
    if (temporal ? isPunctuation(normalizeTokenLower(token)) ||
        startsMedicationGuard(context, cursor) || startsDoseComplement(context, cursor)
        : endsPrnReasonAt(context, cursor, true)) break;
    parts.push(token);
    const text = joinTokenText(parts);
    if (isKnownPrnReasonText(context, text)) return cursor + 1;
    if (!selectionList) continue;
    const atom = parseLocatedPrnAtom(context, parts, undefined, { predicative: true });
    if (!atom) continue;
    const combined = buildCombinedPrnReasonCanonical(atom.request);
    for (const selection of selectionList) {
      if (!selection) continue;
      const key = normalizeSymptomKey(selection.canonical ?? selection.text ?? "");
      // Only complete extents choose this attachment. A head-only selection
      // must not hide a later complete selection; coding keeps its own order.
      if (!selection.range && key !== atom.request.canonical && key !== combined) continue;
      if (matchPrnReasonSelection(selection, atom.request)) return cursor + 1;
    }
  }
  return undefined;
}

function createPrnReasonRequest(
  context: HpsgClauseContext,
  text: string,
  tokens: Token[],
  headText?: string,
  siteText?: string
): ParsedPrnReasonAtom {
  text = text.replace(/[.,;:!?]+$/g, "").trim();
  if (siteText) siteText = siteText.replace(/[.,;:!?]+$/g, "").trim();
  const range = rangeFromTokens(tokens);
  const rawText = joinTokenText(tokens);
  const isProbe = rawText.includes("{") || rawText.includes("}");
  let effectiveRange = range;
  if (isProbe && range) {
    let start = range.start;
    let end = range.end;
    while (start < end && /[\s{]/.test(context.state.input[start] ?? "")) {
      start += 1;
    }
    while (end > start && /[\s}]/.test(context.state.input[end - 1] ?? "")) {
      end -= 1;
    }
    effectiveRange = { start, end };
  }
  const site = siteText
    ? resolveBodySiteLexemeMeaning(siteText, context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    })
    : undefined;
  const spatialTargetCoding = site?.spatialRelation?.targetCoding;
  const canonical = normalizeSymptomKey(text);
  const headCanonical = headText ? normalizeLocatedReasonHead(headText) : undefined;
  return {
    text,
    tokens,
    request: {
      originalText: text,
      text,
      normalized: text.toLowerCase(),
      canonical: canonical ?? "",
      headCanonical,
      locativeSiteCanonical: siteText
        ? site?.canonical ?? normalizeBodySiteKey(siteText)
        : undefined,
      locativeSiteCoding: site?.coding ?? (spatialTargetCoding?.code
        ? {
          code: spatialTargetCoding.code,
          display: spatialTargetCoding.display,
          system: spatialTargetCoding.system
        }
        : undefined),
      locativeSiteSpatialRelation: site?.spatialRelation,
      isProbe,
      inputText: context.state.input,
      sourceText: effectiveRange ? context.state.input.slice(effectiveRange.start, effectiveRange.end) : text,
      range: effectiveRange
    },
    locatedHead: headText
      ? {
        text: headText,
        canonical: headCanonical
      }
      : undefined
  };
}

function parseLocatedPrnAtom(
  context: HpsgClauseContext,
  tokens: Token[],
  previousLocatedHead?: ParsedPrnReasonAtom["locatedHead"],
  options?: PrnReasonParseOptions
): ParsedPrnReasonAtom | undefined {
  const observed = options?.observedTokens;
  const directText = observed && tokens.some(token => observed.has(token))
    ? context.state.input.slice(tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd)
    : joinTokenText(tokens);
  const cleanDirectText = directText.replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
  if (!cleanDirectText) {
    return undefined;
  }
  const predicativeText = options?.predicative
    ? normalizePredicativeReasonText(cleanDirectText)
    : cleanDirectText;
  if (
    isKnownPrnReasonText(context, cleanDirectText) ||
    (predicativeText !== cleanDirectText && isKnownPrnReasonText(context, predicativeText))
  ) {
    return createPrnReasonRequest(context, predicativeText, tokens);
  }

  if (options?.predicative) {
    const statePredicate = normalizePredicativeReasonHead(context, cleanDirectText, options);
    if (statePredicate !== cleanDirectText && isKnownPrnReasonText(context, statePredicate)) {
      // A registered state lead belongs to the complete symptom predicate,
      // not an opaque anatomical site. Keep the authored wording and range.
      const atom = createPrnReasonRequest(context, cleanDirectText, tokens);
      atom.request.canonical = normalizeSymptomKey(statePredicate);
      atom.nominalState = true;
      return atom;
    }
  }

  if (options?.predicative) {
    const lexicon = medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(cleanDirectText));
    const state = normalizeMedicationConditionStateText(cleanDirectText, lexicon, true);
    // A negator is part of the predicate, never an opaque anatomical
    // site before the named finding. Exact registered wholes won above.
    if (conditionNegationPrefixLength(state, lexicon) !== undefined)
      return createPrnReasonRequest(context, cleanDirectText, tokens);
    for (const token of tokens) {
      if (!lexicon.negationPrefix.test(token.original + " ")) continue;
      const suffix = context.state.input.slice(token.sourceStart, tokens[tokens.length - 1].sourceEnd);
      if (conditionNegationPrefixLength(suffix, lexicon) !== undefined)
        return createPrnReasonRequest(context, cleanDirectText, tokens);
    }
  }

  const connectorIndex = tokens.findIndex((token) =>
    PRN_REASON_SITE_CONNECTORS.has(normalizeTokenLower(token))
  );
  if (connectorIndex > 0 && connectorIndex < tokens.length - 1) {
    const headText = joinTokenText(tokens.slice(0, connectorIndex));
    const normalizedHead = normalizePredicativeReasonHead(context, headText, options);
    const siteText = joinTokenText(tokens.slice(connectorIndex + 1));
    if (headText && siteText) {
      return createPrnReasonRequest(context, cleanDirectText, tokens, normalizedHead, siteText);
    }
  }

  for (let index = 1; index < tokens.length; index += 1) {
    const headText = joinTokenText(tokens.slice(0, index));
    const normalizedHead = normalizePredicativeReasonHead(context, headText, options);
    const siteText = joinTokenText(tokens.slice(index));
    if (
      isLocatedReasonHead(context, normalizedHead) &&
      resolveBodySiteLexemeMeaning(siteText, context.options?.siteCodeMap, {
        bodySiteContext: context.options?.context?.bodySiteContext
      })
    ) {
      return createPrnReasonRequest(context, cleanDirectText, tokens, normalizedHead, siteText);
    }
  }

  let reverseFallback: { headText: string; siteText: string } | undefined;
  for (let index = tokens.length - 1; index > 0; index -= 1) {
    const siteText = joinTokenText(tokens.slice(0, index));
    const headText = joinTokenText(tokens.slice(index));
    const normalizedHead = normalizePredicativeReasonHead(context, headText, options);
    if (!isLocatedReasonHead(context, normalizedHead)) continue;
    const site = resolveBodySiteLexemeMeaning(siteText, context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    });
    if (!site) continue;
    // A complete recognized site wins over an earlier opaque remainder such
    // as "left ear is" before the registered predicate "is painful".
    if (isResolvedBodySite(site)) {
      return createPrnReasonRequest(context, cleanDirectText, tokens, normalizedHead, siteText);
    }
    reverseFallback ??= { headText: normalizedHead, siteText };
  }
  if (reverseFallback) {
    return createPrnReasonRequest(context, cleanDirectText, tokens,
      reverseFallback.headText, reverseFallback.siteText);
  }

  if (
    previousLocatedHead &&
    isResolvedBodySite(resolveBodySiteLexemeMeaning(cleanDirectText, context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    }))
  ) {
    const normalizedHead = normalizePredicativeReasonHead(context, previousLocatedHead.text, options);
    const text = `${normalizedHead} ${PRN_DEFAULT_SITE_CONNECTOR} ${cleanDirectText}`;
    return createPrnReasonRequest(context, text, tokens, normalizedHead, cleanDirectText);
  }

  return createPrnReasonRequest(context, cleanDirectText, tokens);
}

function parsePrnReasonAtoms(
  context: HpsgClauseContext,
  reasonTokens: Token[],
  options?: PrnReasonParseOptions
): ParsedPrnReasonAtom[] {
  if (reasonTokens.length === 1) {
    const token = reasonTokens[0];
    const text = token.original.trim();
    if (hasLexicalSeparator(text, PRN_COMPACT_REASON_SEPARATORS) && !isKnownPrnReasonText(context, text)) {
      const parts = splitByLexicalSeparators(text, PRN_COMPACT_REASON_SEPARATORS)
        .map((part) => part.trim())
        .filter(Boolean);
      if (parts.length > 1 && parts.every((part) => isKnownPrnReasonText(context, part) || isLocatedReasonHead(context, part))) {
        return parts.map((part) => createPrnReasonRequest(context, part, [token]));
      }
    }
  }

  // The wire list denotes alternatives. A conjunction forms ONE
  // indication. In a homogeneous list an overt conjunction
  // also governs commas. A comma or slash alone remains OR.
  const atoms: ParsedPrnReasonAtom[] = [];
  let previousLocatedHead: ParsedPrnReasonAtom["locatedHead"];
  const insideObservation = (token: Token) => options?.observedTokens?.has(token);
  let sharedConjunction = false;
  for (const token of reasonTokens) {
    if (insideObservation(token)) continue;
    const lower = normalizeTokenLower(token);
    if (!PRN_REASON_COORDINATORS.has(lower) || lower === ",") continue;
    sharedConjunction = coordinationConnectorKind(lower) === "conjunction";
    if (!sharedConjunction) break;
  }
  let group = 0;
  let conjuncts: PrnReasonLookupRequest[] | undefined;
  let start = 0;
  while (start < reasonTokens.length) {
    let end = start;
    while (end < reasonTokens.length &&
        (insideObservation(reasonTokens[end]) || !PRN_REASON_COORDINATORS.has(normalizeTokenLower(reasonTokens[end])))) end++;
    // Resolve a separator run together (including an Oxford comma).
    // A trailing separator cannot open another symptom.
    let next = end, joined = sharedConjunction;
    while (next < reasonTokens.length) {
      const lower = normalizeTokenLower(reasonTokens[next]);
      if (!PRN_REASON_COORDINATORS.has(lower)) break;
      if (lower !== ",") joined = coordinationConnectorKind(lower) === "conjunction";
      next++;
    }
    const part = start;
    start = next;
    if (part === end) continue;
    const atom = parseLocatedPrnAtom(context, reasonTokens.slice(part, end), previousLocatedHead, options);
    if (!atom) continue;
    if (atom.locatedHead) previousLocatedHead = atom.locatedHead;
    if (joined && next < reasonTokens.length) {
      if (!conjuncts) {
        group = part;
        conjuncts = [];
      }
      conjuncts.push(atom.request);
    } else if (conjuncts) {
      const tokens = reasonTokens.slice(group, end);
      const phrase = createPrnReasonRequest(context, context.state.input.slice(
        tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd), tokens);
      conjuncts.push(atom.request);
      phrase.conjuncts = conjuncts;
      atoms.push(phrase);
      conjuncts = undefined;
    } else atoms.push(atom);
  }
  return atoms;
}


export function symptomAdjustmentLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.symptomAdjustment", (context, start) => {
    const lead = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!lead || !SYMPTOM_ADJUSTMENT_LEADS.has(normalizeTokenLower(lead))) return [];

    const body: Token[] = [];
    for (let cursor = start; cursor < context.limit; cursor += 1) {
      const item = context.tokens[cursor];
      if (!item || context.state.consumed.has(item.index)) break;
      const lower = normalizeTokenLower(item);
      const adjustmentConnector = body.length <= 2 && SYMPTOM_ADJUSTMENT_CONNECTORS.has(lower);
      if (cursor > start && !adjustmentConnector && (
        prnReasonBoundary(lower, context) ||
        startsDoseComplement(context, cursor) ||
        isScheduleLead(context, cursor)
      ) && !isKnownPrnReasonText(context, lower)) {
        break;
      }
      body.push(item);
    }
    if (body.length < 2) return [];

    let reasonTokens: Token[] | undefined;
    for (let index = 1; index < body.length; index += 1) {
      const candidate = body.slice(index);
      if (isKnownPrnReasonText(context, joinTokenText(candidate))) {
        reasonTokens = candidate;
        break;
      }
    }
    if (!reasonTokens) {
      for (let index = 1; index < body.length; index += 1) {
        const candidate = [body[index]];
        if (isKnownPrnReasonText(context, joinTokenText(candidate))) {
          reasonTokens = candidate;
          break;
        }
      }
    }
    if (!reasonTokens) return [];
    const atoms = parsePrnReasonAtoms(context, reasonTokens, { predicative: true });
    if (!atoms.length) return [];
    const range = rangeFromTokens(body);
    if (!range) return [];
    const text = context.state.input.slice(range.start, range.end).trim();
    const reasonText = joinTokenText(reasonTokens);
    const canonical = normalizeSymptomKey(reasonText);
    const retainsAdjustment = SYMPTOM_ADJUSTMENT_PATIENT_INSTRUCTION_LEADS.has(normalizeTokenLower(lead));
    // The adjustment head and the selected indication are both daughters of
    // this construction. Consuming its PRN phrase must not discard the actual
    // authored adjustment action retained in the patient instruction.
    const adjustment = retainsAdjustment ? getProceduralFrames(context).find(frame =>
      frame.span.start === range.start && frame.span.end === range.end) : undefined;

    return [
      publishLexicalWithholdingDaughters(context, lexicalSign({
        type: "adjustment-sign",
        rule: "hpsg.lex.symptomAdjustment",
        tokens: body,
        synsem: {
          head: {},
          valence: {
            prn: {
              enabled: true,
              reasonText,
              lookupRequest: atoms.length === 1 ? atoms[0].request : undefined,
              reasons: atoms.map((atom) => ({ text: atom.text, lookupRequest: atom.request,
                ...(atom.conjuncts ? { conjuncts: atom.conjuncts } : {}) })),
              lookupRequests: atoms.map((atom) => atom.request)
            },
            instructionActions: adjustment ? [adjustment] : undefined,
            patientInstruction: retainsAdjustment ? { text } : undefined
          },
          cont: { clauseKind: "administration" }
        },
        score: 24 + body.length + (canonical ? 4 : 0)
      }))
    ];
  });
}

function previousTokensEndNegatedDirectivePrefix(
  context: HpsgClauseContext,
  endExclusive: number
): boolean {
  // A registered predicate negator can directly scope IF/WHEN when the action
  // is elided. It cannot become a positive medication indication.
  const lead = context.tokens[endExclusive], previous = context.tokens[endExclusive - 1];
  if (lead && previous && negatesConditionLead(
      context.state.input.slice(previous.sourceStart, lead.sourceEnd), lead.sourceStart - previous.sourceStart,
      medicationConditionLexicalFeatures(context.options?.locale))) return true;
  return ACTION_DIRECTIVE_PREFIXES.some((prefix) => {
    if (prefix.polarity !== AdvicePolarity.Negate || prefix.parts.length < 2) return false;
    const prefixStart = endExclusive - prefix.parts.length;
    if (prefixStart < 0) return false;
    return prefix.parts.every((part, offset) => {
      const token = context.tokens[prefixStart + offset];
      return Boolean(token && normalizeTokenLower(token) === part);
    });
  });
}

function previousTokensEndDirectivePrefix(
  context: HpsgClauseContext,
  endExclusive: number
): boolean {
  return ACTION_DIRECTIVE_PREFIXES.some((prefix) => {
    const prefixStart = endExclusive - prefix.parts.length;
    if (prefixStart < 0) return false;
    return prefix.parts.every((part, offset) => {
      const token = context.tokens[prefixStart + offset];
      return Boolean(token && normalizeTokenLower(token) === part);
    });
  });
}


export function matchContextualPrnReasonLead(
  context: HpsgClauseContext,
  start: number
): { tokens: Token[]; canonical: string; next: number } | undefined {
  for (const lead of PRN_CONTEXTUAL_REASON_LEADS) {
    const tokens: Token[] = [];
    let matched = true;
    for (let offset = 0; offset < lead.parts.length; offset += 1) {
      const token = context.tokens[start + offset];
      if (
        !token ||
        context.state.consumed.has(token.index) ||
        token.original.trim().toLowerCase() !== lead.parts[offset].toLowerCase()
      ) {
        matched = false;
        break;
      }
      tokens.push(token);
    }
    if (!matched) continue;
    const next = start + lead.parts.length;
    if (lead.requiresKnownReason && !canStartPrnReasonAtom(context, next)) continue;
    return { tokens, canonical: lead.canonical, next };
  }
  return undefined;
}

export function tokenBelongsToContextualPrnReasonLead(
  context: HpsgClauseContext,
  tokenIndex: number
): boolean {
  const maxLength = PRN_CONTEXTUAL_REASON_LEADS.reduce(
    (maximum, lead) => Math.max(maximum, lead.parts.length),
    0
  );
  for (let start = Math.max(0, tokenIndex - maxLength + 1); start <= tokenIndex; start += 1) {
    const match = matchContextualPrnReasonLead(context, start);
    if (match?.tokens.some((token) => token.index === tokenIndex)) return true;
  }
  return false;
}

function symptomOnsetMatch(context: HpsgClauseContext, start: number) {
  if (!symptomOnsetLead(context.tokens[start]) || previousTokensEndNegatedDirectivePrefix(context, start)) return;
  return selectedSymptomOnset(context.tokens, start, context.limit, context.state.input, context.options, context.state.consumed);
}

export function hasSymptomOnsetPrnAt(context: HpsgClauseContext, start: number, through?: Token): boolean {
  const match = symptomOnsetMatch(context, start);
  return Boolean(match && (!through || match.tokens[match.tokens.length - 1] === through));
}

export function symptomOnsetPrnRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.prn.symptomOnset", (context, start) => {
    const match = symptomOnsetMatch(context, start);
    if (!match) return [];
    const atoms = parsePrnReasonAtoms(context, match.reasonTokens, { predicative: true });
    const primary = atoms[0];
    if (!primary) return [];
    const request: PrnReasonLookupRequest = { ...primary.request, triggerPhase: "onset" };
    const conditional = relationHasGrammarFeature(
      resolveActionRelationSurface(normalizeTokenLower(match.tokens[0])),
      "conditionalTail"
    );
    const sign = lexicalSign({
      type: "prn-sign",
      rule: "hpsg.lex.prn.symptomOnset",
      tokens: match.tokens,
      synsem: {
        head: {},
        valence: {
          prn: {
            enabled: true,
            sourceRange: rangeFromTokens(match.tokens),
            ...(conditional ? { conditional: true as const } : {}),
            reasonText: primary.text || match.reasonText,
            triggerPhase: "onset",
            lookupRequest: request,
            reasons: [{
              text: primary.text || match.reasonText,
              triggerPhase: request.triggerPhase,
              lookupRequest: request
            }],
            lookupRequests: [request]
          }
        },
        cont: { clauseKind: "administration" }
      },
      score: 48 + match.tokens.length
    });
    recordPrn(context, start, [sign]);
    return [conditionalPrnDaughter(context, sign)];
  });
}

/** Overlapping indications can own the same token. Replacing a
 * reading at one start withdraws only that reading's contribution. */
function recordPrn(context: HpsgClauseContext, start: number, signs: HpsgSign[]): void {
  const index = context.clinicalCache.prnLookahead ??= { byStart: new Map(), owned: new Map() };
  function update(rows: HpsgSign[], change: number): void {
    for (const row of rows) if (row.synsem.valence.prn?.lookupRequests?.length) {
      for (let i = row.span.start; i < row.span.end; i++) {
        const count = (index.owned.get(i) ?? 0) + change;
        if (count) index.owned.set(i, count);
        else index.owned.delete(i);
      }
    }
  }
  const prior = index.byStart.get(start);
  if (prior) update(prior, -1);
  index.byStart.set(start, signs);
  update(signs, 1);
}

/** A selected indication owns its interior before generic opaque advice. */
export function prnNominalOwnsUnresolvedToken(context: HpsgClauseContext, index: number): boolean {
  return context.clinicalCache.prnLookahead?.owned.has(index) ?? false;
}

/** The second marker needs its own registered predicate and a following
 * target. A terminal or opaque modifier cannot supply this boundary. */
function followingInstructionPredicate(context: HpsgClauseContext, cursor: number): HpsgSign | undefined {
  for (const sign of intrinsicConditionCandidatesAt(context, cursor)) {
    const predicate = sign.synsem.valence.instructionCondition?.predicate;
    if (!predicate || !("role" in predicate) ||
        !(predicate.coding?.code || predicate.conceptId || predicate.measurement ||
          isKnownPrnReasonText(context, predicate.text))) continue;
    // A terminal condition before a period does not introduce a consequent.
    // Match the actual following action, including its directive prefix.
    let next = sign.span.end;
    if (next < context.limit && context.tokens[next].original === ",") next++;
    if (next < context.limit && framesStartingAt(context, context.tokens[next].sourceStart).length) return sign;
  }
  return undefined;
}

/** A sequence link stays between the two predicates. A bare marker
 * or a final modifier still lacks a separate selected Action. */
function nextMarkedPredicate(context: HpsgClauseContext, at: number) {
  if (at >= context.limit) return;
  if (ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(context.tokens[at]))) at++;
  if (at < context.limit && relationHasGrammarFeature(
      resolveActionRelationSurface(normalizeTokenLower(context.tokens[at])), "conditionalTail"))
    return followingInstructionPredicate(context, at);
}

/** An unresolved state cannot absorb a registered indication and a complete
 * second predicate. Reuse the same lexical constituents as the chart. */
export function absorbsIndicationAndPredicate(context: HpsgClauseContext, state: HpsgSign): boolean {
  const whole = state.synsem.valence.instructionCondition, predicate = whole?.predicate;
  if (!whole || whole.clinicalGuard || whole.clinicalCondition?.kind !== "state" || !predicate ||
      !("role" in predicate) || predicate.coding?.code || predicate.conceptId || predicate.measurement) return false;
  for (const indication of prnAt(context, state.span.start)) {
    const end = indication.span.end, reason = indication.synsem.valence.prn?.reasonText;
    if (end >= state.span.end || !reason || !isKnownPrnReasonText(context, reason)) continue;
    const following = nextMarkedPredicate(context, end);
    if (following && following.span.end <= state.span.end) return true;
  }
  return false;
}

/** A complete temporal or occurrence complement retains its governor
 * both after an explicit PRN predicate and at a standalone reason lead. */
function prnBoundAt(context: HpsgClauseContext, start: number, lower: string): boolean {
  return Boolean(followingCourseDurationHeaderAt(context.tokens, start) ||
    resolveActionRelationSurface(lower) === AdviceRelation.For &&
      (maximumOccurrenceAt(context, start + 1) || clinicalDurationAt(context, start + 1, true)));
}

/** A complete PRN can precede a bare course duration. Its measure
 * is not the indication unless selected as part of a registered
 * reason. The timing grammar still decides the actual attachment. */
function durationAfterNeed(context: HpsgClauseContext, start: number,
  duration = durationNominalAt(context.tokens, start, context.limit)): boolean {
  if (!duration || duration.synsem.head.schedule?.duration === undefined) return false;
  for (const token of duration.tokens) if (context.state.consumed.has(token.index)) return false;
  // Leave an open nominal continuation available to the indication.
  // A postposed interval relation still belongs to the time phrase.
  const end = duration.span.end;
  return end === context.limit || endsPrnReasonAt(context, end, true) ||
    quantityTokenAvailable(context, end) && RELATIVE_INTERVAL_TRAILING_RELATIONS.has(normalizeTokenLower(context.tokens[end]));
}

/** A registered predicate with its own selected complement can
 * follow a complete PRN. A bare ambiguous noun cannot establish this
 * boundary, and an exact configured indication retains precedence. */
function needConsequentAt(context: HpsgClauseContext, next: number, markedTest = false): boolean {
  const head = context.tokens[next];
  if (!head || !quantityTokenAvailable(context, next)) return false;
  const match = actionMatchAt(context.tokens, next, context.options);
  if (!match?.definition.procedural || isKnownPrnReasonText(context, head.original)) return false;
  const repeat = match.definition.semanticClass === "repeat";
  const restriction = match.definition.argumentParserConfig?.medicationConditionEffect === "withhold";
  const test = markedTest && isExplicitlyUndosedTest(match.definition);
  if (!repeat && !restriction && !test && match.definition.argumentParserConfig?.directObjectCategory !== "recipient") return false;
  if (selectedPrnReasonEnd(context, [], next, true) !== undefined) return false;
  for (const action of prepareInstructionCandidates(context).actions) {
    const frame = action.frame;
    if (frame.span.start !== head.sourceStart || frame.predicate.lemma !== match.definition.code ||
        frame.polarity === AdvicePolarity.Negate || frame.modality) continue;
    const time = frame.args[frame.args.length - 1];
    if (restriction) {
      // Allow a subsequent withholding head only with a selected
      // temporal argument or an actual predicate daughter. A bare
      // ambiguous noun and configured reasons remain available.
      if (time?.role === AdviceArgumentRole.Time && time.relation === AdviceRelation.On &&
          time.span?.end === frame.span.end && frame.args.length === 1) {
        const tokens = context.tokens.filter(t => time.span!.start <= t.sourceStart && t.sourceEnd <= time.span!.end);
        const days = weekdayNominalAt({ tokens, options: context.options }, 0);
        if (days && !days.alternative && days.end === tokens.length) return true;
      }
      const after = next + match.length;
      if (!frame.args.length && after < context.limit && intrinsicConditionCandidatesAt(context, after).some(sign =>
          sign.synsem.valence.instructionCondition?.predicate && sign.span.end > after)) return true;
      continue;
    }
    if (test) {
      // The actual typed cadence at this verb's end makes this a
      // consequent, not a reason noun on an administration elsewhere.
      const body = next + match.length;
      const end = cadenceNominalEnd(context, body);
      if (frame.args.length || frame.span.end !== context.tokens[body - 1].sourceEnd || !end ||
          end !== context.limit && (end + 1 !== context.limit || !/^[;.!?]$/u.test(context.tokens[end].original))) continue;
    } else if (!repeat) {
      if (!hasNeedRecipient(frame)) continue;
    } else if (!time || !isElapsedRepeatReference(time) && !isRepeatTime(time)) {
      const argument = next + match.length;
      const amount = medicationAmountAt(context, argument);
      if (cadenceNominalEnd(context, amount?.end ?? argument) === undefined) continue;
    }
    return true;
  }
  return false;
}

/** A complete PRN can precede a timed Repeat, a recipient directive or a restriction.
 * Its selected complement licenses the boundary. Registered indications
 * and ordinary reason nouns retain their own text. */
function preposedNeedCondition(
  context: HpsgClauseContext, tokens: Token[], start: number, next: number
): HpsgSign | undefined {
  if (start === 0 || !quantityTokenAvailable(context, start - 1) ||
      !ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(context.tokens[start - 1])) &&
      EVENT_TIMING_TOKENS[normalizeTokenLower(context.tokens[start - 1])] !== EventTiming.Immediate &&
      !/^[,;.!?]$/u.test(context.tokens[start - 1].original)) return;
  if (context.tokens[next]?.original === "," && quantityTokenAvailable(context, next)) next++;
  const marker = context.tokens[start - 1];
  const markedTest = ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(marker)) || /^[,;.!?]$/u.test(marker.original);
  if (!needConsequentAt(context, next, markedTest)) return;
  const range = rangeFromTokens(tokens)!;
  const text = context.state.input.slice(range.start, range.end);
  const definition = resolveMedicationInstructionConcept(text, context.options) ??
    (tokens.length === 1 && PRN_LEADS.has(normalizeTokenLower(tokens[0])) ? getMedicationInstructionConcept("needed") : undefined);
  if (definition?.code !== "needed" || definition.role !== AdviceArgumentRole.Condition) return;
  const predicate = { ...argumentFromConceptDefinition(definition, text), span: range };
  const daughter: HpsgInstructionConditionDaughter = {
    relation: AdviceRelation.If, text, sourceStart: range.start, sourceEnd: range.end, predicate,
    clinicalCondition: { kind: "state", name: definition.code, expected: true, text }
  };
  return lexicalSign({ type: "conditional-sign", rule: "hpsg.lex.prn.need-condition", tokens,
    synsem: { head: {}, valence: { instructionCondition: daughter }, cont: {} } });
}

/** An observed count selects a period through the same denominator
 * grammar as an occurrence maximum. An episode noun selects that
 * period directly. A generic count must also fill the comparison on
 * this symptom. An independent interval or event stays outside it. */
function observedFrequencyEnd(context: HpsgClauseContext, first: Token, cursor: number): number | undefined {
  const marker = context.tokens[cursor];
  const observation = { tokens: context.tokens, options: context.options,
    limit: context.limit, state: context.state, observation: true as const };
  // A named episode noun can be governed by a maximum too. Require
  // the actual observation noun, since medication counts remain separate.
  if (MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(normalizeTokenLower(marker))) {
    const maximum = maximumConstituentAt(observation, cursor);
    if (maximum?.kind === "occurrence" && maximum.period && "periodUnit" in maximum.period &&
        (maximum.period.observation && maximum.occurrenceScope === "generic" ||
          maximum.tokens.some(token => OBSERVATION_EPISODE_WORDS.has(normalizeTokenLower(token)))))
      return cursor + maximum.tokens.length;
    return;
  }
  const leading = marker.distributivePeriod ? mapFrequencyAdverb(normalizeTokenLower(marker)) : undefined;
  let at = leading ? cursor + 1 : cursor;
  if (leading && at < context.limit) {
    const operator = doseComparatorPrefixAt(context.tokens, at, context.limit, normalizeTokenLower(context.tokens[at]));
    if (operator) {
      if (startsMaximumCountLead(context, cursor)) return;
      for (let i = at; i < operator.numericIndex; i++) if (!quantityTokenAvailable(context, i)) return;
      at = operator.numericIndex;
    }
  }
  const fused = FREQUENCY_SIMPLE_WORDS[normalizeTokenLower(context.tokens[at])];
  const value = fused ?? exactCountCardinalValue(context.tokens[at]);
  if (value === undefined || !quantityTokenAvailable(context, at)) return;
  const surface = quantityTokenAvailable(context, at + 1) ? normalizeTokenLower(context.tokens[at + 1]) : "";
  const compact = surface ? compactMaximumPeriodAt(context, at + 1, surface) : undefined;
  const unit = compact?.unitSurface ?? surface;
  const episode = OBSERVATION_EPISODE_WORDS.has(unit);
  const explicitCount = episode || FREQUENCY_TIMES_WORDS.has(unit);
  if (fused === undefined && !explicitCount) return;
  const countEnd = at + (explicitCount ? 2 : 1);
  const period = compact?.period ?? maximumDosePeriodAt(observation, countEnd);
  if (leading && period) return;
  // A count can complete a measured predicate before an independent
  // treatment interval. Only the observation's own period joins it.
  const measured = leading || period && "periodUnit" in period;
  if (!measured && !countedCadenceAt(context, at, normalizeTokenLower(context.tokens[at]))) return;
  const end = countEnd + (measured && period ? period.tokens.length : 0);
  if (episode) return end;
  const lexicon = medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(context.state.input));
  // Use the licensed cardinal in the measurement probe. The indication
  // itself retains all original tokens, including localized numerals.
  const input = context.state.input;
  const operator = leading ? input.slice(marker.sourceEnd, context.tokens[at].sourceStart) : "";
  const subject = input.slice(first.sourceStart, marker.sourceStart);
  // A marked observation window can select a registered finding
  // inside a finite state. Keep the authored predicate and count
  // intact. A standalone dosing frequency has no such window.
  if (period?.observation) {
    const state = subject.trim();
    if (isKnownPrnReasonText(context, state) ||
        isKnownPrnReasonText(context, input.slice(first.sourceStart, context.tokens[end - 1].sourceEnd))) return end;
    const finding = normalizeMedicationConditionStateText(state, lexicon, true);
    if (finding && finding !== state && isKnownPrnReasonText(context, finding)) return end;
    // A marked retrospective period also licenses the count of a
    // free-text state already selected by this indication. Keep that
    // state uncoded. An ordinary dosing cadence lacks this modifier.
    const atom = medicationConditionAtomLexeme(state, lexicon).expression;
    if (atom?.kind === "predicate" && atom.value.kind === "state") return end;
  }
  const observed = medicationConditionAtomLexeme(subject + operator + value, lexicon);
  const predicate = observed.expression;
  if (predicate?.kind === "predicate" && predicate.value.kind === "measurement" &&
      predicate.value.value === value) return end;
}

const prnOperands = new WeakMap<HpsgSign, ReturnType<typeof instructionConditionDaughter>>();
// The original conditional marker may span several words. Its closure must
// not reinterpret the first word as a different relation (e.g. Thai "at").
const nominalConditionMarkers = new WeakMap<HpsgSign, { canonical: string; end: number }>();

/** The same coordination can join two predicates or two commands.
 * Keep the shorter need only if a separate, marked measurement starts
 * at the right operand and has its own following Action. */
function independentNeedOperand(context: HpsgClauseContext, start: number) {
  if (!start) return;
  for (const whole of intrinsicConditionCandidatesAt(context, start)) {
    const guard = whole.synsem.valence.instructionCondition, p = guard?.predicate;
    if (!guard?.clinicalGuard || guard.restrictive || guard.relation === AdviceRelation.Unless ||
        !p || !("operands" in p) || p.operands.length !== 2) continue;
    const [left, right] = p.operands;
    if ("operands" in left || !left.span || left.conceptId !== "needed" && !left.coding ||
        !("measurement" in right) || !right.measurement) continue;
    const compound = guard.clinicalCondition, sign = selectedNeedOperand(left);
    if (!sign || !compound || (compound.kind !== "all" && compound.kind !== "any") ||
        compound.conditions.length !== 2 || compound.conditions[0].kind !== "state" ||
        !compound.conditions[0].expected || sign.span.start <= start) continue;
    const link = sign.span.end;
    if (link + 1 >= whole.span.end || context.tokens[link - 1].sourceEnd !== left.span.end ||
        coordinationConnectorKind(normalizeTokenLower(context.tokens[link])) === "unknown") continue;
    const next = followingInstructionPredicate(context, link + 1);
    if (next?.span.end === whole.span.end &&
        next.synsem.valence.instructionCondition?.clinicalCondition?.kind === "measurement" &&
        prepareInstructionCandidates(context).actions.some(a => a.frame.span.end === context.tokens[start - 1].sourceEnd &&
          !a.frame.polarity && !a.frame.modality &&
          a.frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity)))
      return { sign, predicate: left, clinicalCondition: compound.conditions[0] };
  }
}

/** A wider measurement name can contain a separate administration
 * between two conditional heads. Offer the original state as a need
 * only when its own measured head separates it from the next marker. */
function stateBeforeMeasurement(context: HpsgClauseContext, start: number) {
  const signs = intrinsicConditionCandidatesAt(context, start);
  if (signs.length < 2) return;
  let end = 0;
  for (const sign of signs) {
    const guard = sign.synsem.valence.instructionCondition;
    if (guard?.clinicalGuard && guard.clinicalCondition && guardHasMeasurement(guard.clinicalCondition))
      end = Math.max(end, sign.span.end);
  }
  if (!end) return;
  for (const sign of signs) {
    const g = sign.synsem.valence.instructionCondition;
    if (!g || g.clinicalGuard || g.relation !== AdviceRelation.If || g.clinicalCondition?.kind !== "state" ||
        !g.clinicalCondition.expected || g.restrictive) continue;
    const predicate = g.predicate;
    if (!predicate || "operands" in predicate || g.predicateTiming || g.needCourseCandidate) continue;
    const selected = selectedNeedOperand(predicate);
    if (!selected) continue;
    let head = sign.span.end;
    if (head < context.limit && isPunctuation(normalizeTokenLower(context.tokens[head]))) head++;
    if (head >= end) continue;
    const action = actionMatchAt(context.tokens, head, context.options);
    if (!action?.definition.acceptsAmount) continue;
    for (let i = head + action.length; i < end; i++) {
      const amount = medicationAmountAt(context, i);
      if (!amount?.unit) continue;
      for (let j = amount.end; j < end; j++) {
        if (intrinsicConditionMarkerAt(context, j)?.relation === AdviceRelation.If)
          return { sign: selected, predicate, clinicalCondition: g.clinicalCondition };
      }
      break;
    }
  }
}

/** The selected Boolean phrase already fixes grouping and qualification.
 * A PRN list has one entry per alternative, with each conjunction inside
 * its own request. Align the actual finding spans once in source order. */
function markedReasonSeries(context: HpsgClauseContext, start: number, link: number) {
  const { tokens, limit, state } = context;
  if (link + 1 >= limit || coordinationConnectorKind(normalizeTokenLower(tokens[link])) === "unknown" ||
      resolveActionRelationSurface(normalizeTokenLower(tokens[link + 1])) !== AdviceRelation.If ||
      start && coordinationConnectorKind(normalizeTokenLower(tokens[start - 1])) !== "unknown") return;
  for (const whole of intrinsicConditionCandidatesAt(context, start)) {
    const guard = whole.synsem.valence.instructionCondition, root = guard?.predicate;
    if (!guard || guard.clinicalGuard || guard.restrictive || guard.alternative || guard.predicateTiming ||
        guard.relation !== AdviceRelation.If || !guard.clinicalCondition || !root || !("operator" in root) ||
        root.operator === "not" || !root.span || whole.span.end <= link + 1) continue;
    const end = whole.span.end;
    if (start) {
      if (!indicationEnd(context, end) && !terminalIndicationModifier(context, end)) continue;
    } else {
      const head = end < limit && isPunctuation(normalizeTokenLower(tokens[end])) ? end + 1 : end;
      if (!markedAdministration(context, head)) continue;
    }
    const sign = selectedNeedOperand(root);
    if (!sign) continue;
    const alternatives = root.operator === "any" ? root.operands : [root];
    const atoms: ParsedPrnReasonAtom[] = [];
    let at = start + 1;
    for (const reason of alternatives) {
      const joint = "operator" in reason;
      if (joint && reason.operator !== "all") return;
      const members = joint ? reason.operands : [reason];
      const conjuncts: PrnReasonLookupRequest[] = [];
      let first = -1;
      for (const member of members) {
        if (!("role" in member) || member.conceptId || member.quantity || member.measurement || !member.span) return;
        while (at < end && tokens[at].sourceStart < member.span.start) at++;
        const from = at;
        if (first < 0) first = at;
        while (at < end && tokens[at].sourceEnd <= member.span.end) at++;
        if (at === from || tokens[from].sourceStart !== member.span.start || tokens[at - 1].sourceEnd !== member.span.end) return;
        // An unresolved state remains a reason only with its own exact
        // marked nominal. A command or observation is a different owner.
        if (!member.coding?.code && !isKnownPrnReasonText(context, member.text)) {
          if (resolveActionRelationSurface(normalizeTokenLower(tokens[from - 1])) !== AdviceRelation.If ||
              actionMatchAt(tokens, from, context.options, true, from)) return;
          for (let i = from + 1; i < at; i++)
            if (isExplicitPrnClauseLead(tokens, i, state.consumed)) return;
          if (from === start + 1) {
            if (at !== link) return;
          } else {
            const readings = prnAt(context, from - 1);
            if (!readings.some(reading => {
              const prn = reading.synsem.valence.prn;
              return prn?.conditional && !prn.observedFrequency && !prn.triggerPhase &&
                prn.lookupRequest?.range?.start === tokens[from].sourceStart &&
                prn.lookupRequest.range.end === tokens[at - 1].sourceEnd;
            })) return;
          }
        }
        const atom = parseLocatedPrnAtom(context, tokens.slice(from, at), undefined, { predicative: true });
        if (!atom || atom.request.isProbe) return;
        if (joint) conjuncts.push(atom.request);
        else atoms.push(atom);
      }
      if (joint) {
        if (conjuncts.length < 2) return;
        const text = state.input.slice(tokens[first].sourceStart, tokens[at - 1].sourceEnd);
        const atom = createPrnReasonRequest(context, text, tokens.slice(first, at));
        atom.conjuncts = conjuncts;
        atoms.push(atom);
      }
    }
    if (at === end && atoms.length) return { end, atoms, operand: { sign, predicate: root, clinicalCondition: guard.clinicalCondition } };
  }
}

// A complete localized indication can share its first word with a
// broader temporal guard. The complete wording is already registered.
const LOCAL_INDICATION_LABELS = localAsNeededLabels();
const LOCAL_INDICATIONS = new Set(Object.keys(LOCAL_INDICATION_LABELS).map(locale => LOCAL_INDICATION_LABELS[locale].toLowerCase()));
function localProcedureIndication(context: HpsgClauseContext, start: number): boolean {
  if (!start) return false;
  // Only the adjunct of an original unmeasured procedure can acquire
  // this local Manner. A medication guard retains its original reading.
  for (let i = start; i > 0; i--) {
    for (const original of actionValencesEndingAtSource(context, context.tokens[i - 1].sourceEnd)) {
      if (!original.definition?.procedural || original.dose || original.frame.polarity || original.frame.modality) continue;
      // A procedure may also license a measured Method elsewhere. Here the
      // original occurrence has selected just its own direct anatomical Site.
      if (original.definition.definesDose ? !unmeasuredDirectCareSite(original.frame) :
          !original.frame.args.some(arg => arg.role === AdviceArgumentRole.Site)) continue;
      if (i === start || closedCadenceNominalEnd(context, i) === start) return true;
    }
    if (isPunctuation(normalizeTokenLower(context.tokens[i - 1]))) break;
  }
  return false;
}

function createPrnLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.prn", (context, start) => {
    const lead = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!lead) {
      return [];
    }
    // A numeric measurement guard belongs to the typed condition grammar.
    // However an independently licensed symptom-onset PRN must not become a
    // guard merely because a later, separate occurrence cap contains a
    // numerical maximum ("when pain, no more than 3 doses daily").
    const contextualLead = matchContextualPrnReasonLead(context, start);
    const guardMarker = isMedicationGuardMarker(context, start);
    const next = context.tokens[start + 1], after = start + 2;
    const localEnd = next && after <= context.limit &&
      LOCAL_INDICATIONS.has(context.state.input.slice(lead.sourceStart, next.sourceEnd).toLowerCase()) &&
      !(start > 0 && AS_NEEDED_LEAD_PHRASES.has(normalizeTokenLower(context.tokens[start - 1]) + " " + normalizeTokenLower(lead))) &&
      resolveMedicationInstructionConcept(next.original, context.options)?.code === "needed" &&
      (after === context.limit || endsPrnReasonAt(context, after, true) ||
        closedCadenceNominalEnd(context, after) !== undefined) && localProcedureIndication(context, start) ? next.sourceEnd : undefined;
    const guarded = guardMarker && !localEnd && !hasSymptomOnsetPrnAt(context, start);
    const operand = guarded && (independentNeedOperand(context, start) ?? stateBeforeMeasurement(context, start));
    if (guarded && !operand) return [];
    const leadLower = contextualLead?.canonical ?? normalizeTokenLower(lead);
    let cursor = contextualLead?.next ?? start + 1;
    const tokens = contextualLead ? [...contextualLead.tokens] : [lead];
    const nextLead = context.tokens[start + 1];
    const nextLeadLower = nextLead && !context.state.consumed.has(nextLead.index)
      ? normalizeTokenLower(nextLead)
      : undefined;
    let hasConditionalReasonLead = Boolean(contextualLead) || PRN_STANDALONE_REASON_LEADS.has(leadLower);
    if (contextualLead) {
      if (
        previousTokensEndNegatedDirectivePrefix(context, start)
      ) {
        return [];
      }
    } else if (nextLeadLower && AS_NEEDED_LEAD_PHRASES.has(`${leadLower} ${nextLeadLower}`)) {
      // Surface "use if/when ..." is a PRN construction only when `use` is
      // not itself governed by a preceding negative/modal safety directive.
      // `should not use if ...` must remain a scoped safety action.
      if (previousTokensEndDirectivePrefix(context, start)) return [];
      hasConditionalReasonLead = hasConditionalReasonLead || PRN_STANDALONE_REASON_LEADS.has(nextLeadLower);
      tokens.push(nextLead);
      cursor = start + 2;
    } else if (PRN_STANDALONE_REASON_LEADS.has(leadLower)) {
      // A complete declared route owns its lead; its prefix is not an indication.
      if (routeLexicalRule().match(context, start).length) return [];
      if (resolveActionRelationSurface(leadLower) === AdviceRelation.For &&
          medicationPurposeEnd(context, start) !== undefined) return [];
      if (
        previousTokensEndNegatedDirectivePrefix(context, start)
      ) {
        return [];
      }
      const next = context.tokens[start + 1];
      const nextLower = next && !context.state.consumed.has(next.index)
        ? normalizeTokenLower(next)
        : undefined;
      if (prnBoundAt(context, start, leadLower)) return [];
      // "for a total of 7 days" measures the course; it names no indication.
      if (measuredCourseAt(context, start)) return [];
      if (!nextLower || next?.kind === LexKind.Number || next?.kind === LexKind.NumberRange ||
          prnReasonBoundary(nextLower, context) && !negatedPrnStateAt(context, start + 1)) {
        return [];
      }
      cursor = start + 1;
    } else if (!PRN_LEADS.has(leadLower)) {
      return [];
    }
    if (!hasConditionalReasonLead) {
      const condition = preposedNeedCondition(context, tokens, start, cursor);
      if (condition) return [condition];
    }
    const nominal = context.clinicalCache.prnNominalLookahead?.get(start);
    if (nominal) return nominal;
    // A registered need predicate completes the conditional PRN lead.
    // Its following reason, if present, supplies the indication. Preserve
    // independent symptom definitions and exact caller selections.
    let needReasonEnd = -1;
    let closedNeed = false;
    const leadEnd = tokens[tokens.length - 1];
    const leadNeed = tokens.length > 1 ? resolveMedicationInstructionConcept(leadEnd.original, context.options) : undefined;
    let authoredNeed = leadNeed?.code === "needed" && leadNeed.role === AdviceArgumentRole.Condition
      ? { start: leadEnd.sourceStart, end: leadEnd.sourceEnd } : undefined;
    let bareNeed: typeof authoredNeed;
    const predicate = context.tokens[cursor];
    if (hasConditionalReasonLead && cursor < context.limit && predicate && !context.state.consumed.has(predicate.index) &&
        resolveMedicationInstructionConcept(predicate.original, context.options)?.code === "needed" &&
        !isKnownPrnReasonText(context, predicate.original) &&
        (!context.options?.prnReasonSelections || !matchPrnReasonSelection(context.options.prnReasonSelections,
          createPrnReasonRequest(context, predicate.original, [predicate]).request))) {
      bareNeed = { start: predicate.sourceStart, end: predicate.sourceEnd };
      const next = cursor + 1;
      const lower = next < context.limit ? normalizeTokenLower(context.tokens[next]) : undefined;
      const reason = lower && PRN_REASON_LEAD_INS.has(lower) &&
        resolveActionRelationSurface(lower) === AdviceRelation.For && !prnBoundAt(context, next, lower);
      closedNeed = !reason && (next >= context.limit || endsPrnReasonAt(context, next, true) ||
        !!lower && countedCadenceAt(context, next, lower, true) && selectedPrnReasonEnd(context, [predicate], next, true) === undefined ||
        !!lower && separateAdministration(context, next, lower, [predicate]));
      if (!reason && !closedNeed && durationAfterNeed(context, next)) {
        needReasonEnd = selectedPrnReasonEnd(context, [predicate], next, true) ?? -1;
        closedNeed = needReasonEnd <= next;
      }
      if (reason || closedNeed) {
        authoredNeed = bareNeed;
        tokens.push(predicate);
        cursor++;
      }
    }
    // A complete PRN need not name an indication. A marked Action can
    // follow it directly, just as after an overt indication. Without
    // that marker require the selected predicate and its own complement.
    // A compound lead can include its own need predicate (when needed).
    // An open conditional lead (use when) still requires the reason.
    if (!closedNeed && cursor < context.limit && quantityTokenAvailable(context, cursor) &&
        (!hasConditionalReasonLead || tokens.length > 1 &&
          resolveMedicationInstructionConcept(tokens[tokens.length - 1].original, context.options)?.code === "needed")) {
      const next = normalizeTokenLower(context.tokens[cursor]);
      const coordinator = ACTION_COORDINATION_CONNECTORS.has(next) && PRN_REASON_COORDINATORS.has(next);
      closedNeed = ACTION_SEQUENCE_MARKERS.has(next) || coordinator
        ? (endsPrnReasonAt(context, cursor, true) || coordinator && markedAdministration(context, cursor + 1)) &&
          selectedPrnReasonEnd(context, [], cursor, true) === undefined
        : needConsequentAt(context, cursor);
      if (!closedNeed && needReasonEnd <= cursor && durationAfterNeed(context, cursor)) {
        needReasonEnd = selectedPrnReasonEnd(context, [], cursor, true) ?? -1;
        closedNeed = needReasonEnd <= cursor;
      }
      // The same purpose that follows a bare dose can also follow an
      // explicit need. Preserve an indication selected by the caller.
      if (!closedNeed && resolveActionRelationSurface(next) === AdviceRelation.For) {
        const purpose = medicationPurposeAt(context, cursor);
        if (purpose?.reasonEnd !== undefined) needReasonEnd = purpose.reasonEnd;
        else if (purpose) closedNeed = true;
      }
    }
    while (!closedNeed && cursor < context.limit) {
      const leadIn = context.tokens[cursor];
      if (!leadIn || context.state.consumed.has(leadIn.index)) {
        break;
      }
      // A separately licensed guard owns its marker before optional PRN
      // reason lead-ins are consumed; PRN and the clinical guard both remain.
      if (startsMedicationGuard(context, cursor)) break;
      const lower = normalizeTokenLower(leadIn);
      const next = context.tokens[cursor + 1];
      const multiword = next ? `${lower} ${normalizeTokenLower(next)}` : lower;
      if (PRN_REASON_MULTIWORD_LEAD_INS.has(multiword)) {
        hasConditionalReasonLead = hasConditionalReasonLead ||
          PRN_STANDALONE_REASON_LEADS.has(lower) || PRN_STANDALONE_REASON_LEADS.has(multiword);
        tokens.push(leadIn, next);
        cursor += 2;
        continue;
      }
      if (PRN_REASON_LEAD_INS.has(lower)) {
        if (prnBoundAt(context, cursor, lower)) break;
        // A consumed conditional marker owns the same predicate as a standalone lead.
        hasConditionalReasonLead = hasConditionalReasonLead || PRN_STANDALONE_REASON_LEADS.has(lower);
        tokens.push(leadIn);
        cursor += 1;
        continue;
      }
      break;
    }

    const reasonTokens: Token[] = [];
    const prefixes: Array<{ tokens: Token[]; reasonTokens: Token[]; end: number }> = [];
    let selectedReasonEnd = needReasonEnd;
    let observedFrequency: TextRange | undefined;
    let observedTokens: Set<Token> | undefined;
    let atomStart = 0;
    for (; !closedNeed && cursor < context.limit; cursor += 1) {
      const candidate = context.tokens[cursor];
      if (!candidate || context.state.consumed.has(candidate.index)) {
        break;
      }
      if (reasonTokens.length && cursor >= selectedReasonEnd &&
          (candidate.distributivePeriod || candidate.kind === LexKind.Number ||
           FREQUENCY_NUMBER_WORDS[normalizeTokenLower(candidate)] !== undefined ||
           FREQUENCY_SIMPLE_WORDS[normalizeTokenLower(candidate)] !== undefined ||
           MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(normalizeTokenLower(candidate)))) {
        const end = atomStart < reasonTokens.length
          ? observedFrequencyEnd(context, reasonTokens[atomStart], cursor) : undefined;
        if (end !== undefined) {
          selectedReasonEnd = end;
          observedFrequency ??= { start: candidate.sourceStart, end: context.tokens[end - 1].sourceEnd };
          // Each count owns its denominator. Keep actual coordinators between
          // observations free to join or separate the surrounding predicates.
          if (!observedTokens) observedTokens = new Set<Token>();
          for (let i = cursor; i < end; i++) observedTokens.add(context.tokens[i]);
        }
      }
      if (cursor >= selectedReasonEnd && reasonTokens.length &&
          separateAdministration(context, cursor, normalizeTokenLower(candidate), reasonTokens)) break;
      if (cursor >= selectedReasonEnd && atomStart < reasonTokens.length) {
        const lead = normalizeTokenLower(candidate);
        if (PRN_REASON_SITE_CONNECTORS.has(lead) && !PRN_CONDITIONAL_SITE_BOUNDARY_ANCHORS.has(lead) &&
            prnReasonBoundary(lead, context))
          selectedReasonEnd = observedSiteEnd(context, reasonTokens[atomStart], cursor) ?? -1;
      }
      if (cursor >= selectedReasonEnd && hasConditionalReasonLead && reasonTokens.length > 0 &&
          isMedicationAdministrationMethod(normalizeTokenLower(candidate), context.options)) {
        const prev = normalizeTokenLower(reasonTokens[reasonTokens.length - 1]);
        const prevRel = resolveActionRelationSurface(prev, ["temporal"]);
        if (prevRel === AdviceRelation.After || prevRel === AdviceRelation.Before ||
            SUBORDINATE_ACTION_NOMINALIZERS.has(prev)) {
          const obj = indicationDoseAt(context, cursor + 1);
          selectedReasonEnd = obj ? obj.end : cursor + 1;
        }
      }
      if (cursor >= selectedReasonEnd && endsPrnReasonAt(context, cursor, reasonTokens.length > 0, hasConditionalReasonLead)) {
        // A complete configured reason can contain a time-like word.
        // Only an exact nominal selection can override this boundary.
        const lead = normalizeTokenLower(candidate);
        if (!EVENT_TIMING_TOKENS[lead] && !CLOCK_LEAD_TOKENS.has(lead) &&
            !MEAL_RELATION_BY_TOKEN.has(lead) && !EVENT_PREPOSITIONS.has(lead) &&
            !PRN_REASON_COORDINATORS.has(lead) &&
            !weekdayRangeAt(context, cursor) && !countedCadenceAt(context, cursor, lead, !reasonTokens.length) && !WORD_FREQUENCIES[lead] && !mapFrequencyAdverb(lead) && !mapIntervalUnit(lead) &&
            !EVERY_INTERVAL_TOKENS.has(lead)) break;
        selectedReasonEnd = selectedPrnReasonEnd(context, reasonTokens, cursor, true) ??
          (atomStart ? selectedPrnReasonEnd(context, reasonTokens.slice(atomStart), cursor, true) : undefined) ?? -1;
        if (selectedReasonEnd <= cursor) {
          // After a reason coordinator an unregistered nominal can
          // start with a daypart. Keep its complete opaque wording if
          // the nominal continues and no clinical complement starts.
          const next = context.tokens[cursor + 1];
          const word = next && normalizeTokenLower(next);
          if (!atomStart || atomStart !== reasonTokens.length || !EVENT_TIMING_TOKENS[lead] ||
              !word || next.kind !== LexKind.Word || !quantityTokenAvailable(context, cursor + 1) ||
              completePrnEvent(context, cursor) || prnReasonBoundary(word, context) ||
              PRN_REASON_COORDINATORS.has(word) || RECURRING_EVENT_RESTRICTORS.has(word) ||
              resolveActionRelationSurface(word) || ACTION_SEQUENCE_MARKERS.has(word) || isScheduleLead(context, cursor + 1) ||
              actionMatchAt(context.tokens, cursor + 1, context.options)) break;
        }
      }
      // A registered indication ends at another marked action condition.
      // Exact provider wording spanning that marker has precedence.
      let predicateBoundary = false;
      if (reasonTokens.length) {
        const marker = relationHasGrammarFeature(
          resolveActionRelationSurface(normalizeTokenLower(candidate)), "conditionalTail");
        const closed = (marker || hasConditionalReasonLead && ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(candidate))) &&
          isKnownPrnReasonText(context, joinTokenText(reasonTokens)) && nextMarkedPredicate(context, cursor);
        // Two predicates can flank a sequence marker. Its connective
        // belongs to the link, so offer the prefix before the link.
        const nextPredicate = hasConditionalReasonLead &&
          !ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(reasonTokens[reasonTokens.length - 1])) &&
          (marker || ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(candidate)) && cursor + 1 < context.limit &&
            relationHasGrammarFeature(
              resolveActionRelationSurface(normalizeTokenLower(context.tokens[cursor + 1])), "conditionalTail"));
        if ((closed || nextPredicate) && selectedPrnReasonEnd(context, reasonTokens, cursor) === undefined) {
          if (closed) break;
          predicateBoundary = true;
        }
      }
      // Keep the full nominal alongside its possible prefix. The chart
      // must still bind the next predicate or Event to an actual target.
      if (reasonTokens.length && cursor >= needReasonEnd && (!observedFrequency || cursor >= selectedReasonEnd) &&
          (predicateBoundary || eventOffsetQuantityAt(context, cursor)))
        prefixes.push({ tokens: tokens.slice(), reasonTokens: reasonTokens.slice(), end: cursor });
      if (
        hasConditionalReasonLead &&
        reasonTokens.length > 0 &&
        startsDosageSiteComplement(context, cursor) &&
        cursor >= selectedReasonEnd
      ) {
        selectedReasonEnd = selectedPrnReasonEnd(context, reasonTokens, cursor) ?? -1;
        if (selectedReasonEnd <= cursor) break;
      }
      tokens.push(candidate);
      reasonTokens.push(candidate);
      if (cursor >= selectedReasonEnd &&
          PRN_REASON_COORDINATORS.has(normalizeTokenLower(candidate))) atomStart = reasonTokens.length;
    }

    const series = !operand && !prefixes.length && !observedFrequency && reasonTokens.length &&
      resolveActionRelationSurface(leadLower) === AdviceRelation.If
      ? markedReasonSeries(context, start, cursor) : undefined;
    if (series) for (; cursor < series.end; cursor++) {
      tokens.push(context.tokens[cursor]);
      reasonTokens.push(context.tokens[cursor]);
    }

    const signs = [{ tokens, reasonTokens, end: cursor }, ...prefixes].map(({ tokens, reasonTokens, end }) => {
      let selectedNeed = authoredNeed;
      const last = reasonTokens[reasonTokens.length - 1];
      // A following constituent already ended this nominal. A dangling sequence
      // marker belongs to that link, unless the provider selected it in the reason.
      if (last && (reasonTokens.length > 1 || !hasConditionalReasonLead) &&
          ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(last)) &&
          end < context.limit && !isPunctuation(normalizeTokenLower(context.tokens[end])) &&
          selectedPrnReasonEnd(context, reasonTokens.slice(0, -1), end - 1, true) === undefined) {
        reasonTokens = reasonTokens.slice(0, -1);
        tokens = tokens.slice(0, -1);
        if (bareNeed && reasonTokens.length === 1 && reasonTokens[0] === predicate) {
          selectedNeed = bareNeed;
          reasonTokens = [];
        }
      }
      const rawReasonText = reasonTokens
        .map((token) => token.original)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      const reasonText = rawReasonText.replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
      const range = rangeFromTokens(reasonTokens);
      const reasonAtoms = series?.atoms ?? parsePrnReasonAtoms(context, reasonTokens, {
        predicative: hasConditionalReasonLead, observedTokens
      });
      const primaryRequest = reasonAtoms[0]?.request;
      const canonical = normalizeSymptomKey(reasonText);
      const conditional = relationHasGrammarFeature(resolveActionRelationSurface(leadLower), "conditionalTail") &&
        !(selectedNeed && !reasonTokens.length && tokens[tokens.length - 1].sourceEnd === localEnd);
      const sourceRange = rangeFromTokens(tokens)!;
      const components: InstructionConceptComponent[] = [];
      if (!conditional) for (const atom of reasonAtoms) {
        const definition = resolveMedicationInstructionConcept(atom.text, context.options);
        const coding = definition ? medicationInstructionConceptCodings(definition)[0]
          : resolveSymptomDefinition(atom.text, context.options?.prnReasonMap, context.options?.symptomMap)?.coding;
        if (coding) components.push({ role: "qualifier", text: atom.text, coding });
      }
      return lexicalSign({
        type: "prn-sign",
        rule: "hpsg.lex.prn",
        tokens,
        synsem: {
          head: {},
          valence: {
            prn: {
              enabled: true,
              sourceRange,
              ...(selectedNeed ? { authoredNeed: selectedNeed } : {}),
              ...(observedFrequency && observedFrequency.end <= sourceRange.end ? { observedFrequency } : {}),
              ...(conditional ? { conditional: true as const } : {
                instructionArguments: [{ role: AdviceArgumentRole.Manner,
                  text: context.state.input.slice(sourceRange.start, sourceRange.end),
                  authoredPhrase: true as const, span: sourceRange,
                  ...(components?.length ? { components } : {}) }]
              }),
              reasonText: reasonText || undefined,
              lookupRequest: reasonAtoms.length === 1
                ? primaryRequest
                : reasonText
                ? {
                    originalText: reasonText,
                    text: reasonText,
                    normalized: reasonText.toLowerCase(),
                    canonical: canonical ?? "",
                    headCanonical: undefined,
                    locativeSiteCanonical: undefined,
                    locativeSiteCoding: undefined,
                    locativeSiteSpatialRelation: undefined,
                    isProbe: false,
                    inputText: context.state.input,
                    sourceText: range ? context.state.input.slice(range.start, range.end) : reasonText,
                    range
                  }
                : undefined,
              reasons: reasonAtoms.length
                ? reasonAtoms.map((atom) => ({
                  text: atom.text,
                  lookupRequest: atom.request,
                  ...(atom.nominalState ? { nominalState: true as const } : {}),
                  ...(observedTokens && atom.tokens.some(token => observedTokens.has(token))
                    ? { observed: true as const } : {}),
                  ...(atom.conjuncts ? { conjuncts: atom.conjuncts } : {})
                }))
                : undefined,
              lookupRequests: reasonAtoms.length
                ? reasonAtoms.map((atom) => atom.request)
                : undefined
            }
          },
          cont: { clauseKind: "administration" }
        },
        // A complete, declared PRN lead is a typed executable modifier even
        // without an indication. Do not rank it below an opaque free-text
        // instruction that happens to consume the same words.
        score: reasonTokens.length ? 10 + reasonTokens.length : 16
      });
    });
    if (contextualLead) {
      const marker = { canonical: contextualLead.canonical, end: contextualLead.tokens[contextualLead.tokens.length - 1].sourceEnd };
      for (const sign of signs) nominalConditionMarkers.set(sign, marker);
    }
    if (series) prnOperands.set(signs[0], series.operand);
    if (!operand) return signs;
    for (const sign of signs) {
      const need = sign.synsem.valence.prn;
      if (need?.conditional && need.sourceRange?.end === operand.predicate.span?.end &&
          (need.reasonText ? need.reasons?.length === 1 && need.reasonText === operand.predicate.text &&
            need.lookupRequest?.range?.start === operand.predicate.span?.start : operand.predicate.conceptId === "needed")) {
        prnOperands.set(sign, operand);
        return [sign];
      }
    }
    return [];
  });
}

const PRN_LEXICAL_RULE = createPrnLexicalRule();
const PRN_NOMINAL_RULE = PRN_LEXICAL_RULE;

/** Locate the end of an established indication before conditional attachment. */
export function knownPrnNominalEndBefore(
  context: HpsgClauseContext, start: number, boundary: number
): number | undefined {
  const signs = context.clinicalCache.prnNominalLookahead?.get(start) ?? PRN_NOMINAL_RULE.match(context, start);
  const complete = signs.find(sign => {
    if (sign.tokens[sign.tokens.length - 1].sourceEnd > boundary) return false;
    const requests = sign.synsem.valence.prn?.lookupRequests;
    return Boolean(requests?.length && requests.every(request =>
      isKnownPrnReasonText(context, request.text) ||
      request.canonical && request.canonical !== request.text && isKnownPrnReasonText(context, request.canonical) ||
      request.headCanonical && request.locativeSiteCoding?.code && isKnownPrnReasonText(context, request.headCanonical)));
  });
  if (!complete) return undefined;
  (context.clinicalCache.prnNominalLookahead ??= new Map()).set(start, signs);
  return complete.tokens[complete.tokens.length - 1].sourceEnd;
}

export function hasKnownPrnNominalBefore(context: HpsgClauseContext, start: number, boundary: number): boolean {
  return knownPrnNominalEndBefore(context, start, boundary) !== undefined;
}

/** Existing maximum-boundary callers use the same complete nominal proof. */
export const prnEndsBeforeMaximum = hasKnownPrnNominalBefore;

/** A complete indication owns an internal unresolved nominal before generic
 * action fallback. Conditional leads additionally need an established symptom
 * focus; an explicit PRN lead may retain authored unknown indications. */
export function prnNominalOwnsOpaqueRange(
  context: HpsgClauseContext, start: number, range: TextRange
): number | undefined {
  const signs = context.clinicalCache.prnNominalLookahead?.get(start) ?? PRN_NOMINAL_RULE.match(context, start);
  const lead = normalizeTokenLower(context.tokens[start]);
  const next = context.tokens[start + 1];
  const explicit = PRN_LEADS.has(lead) || Boolean(next &&
    AS_NEEDED_LEAD_PHRASES.has(lead + " " + normalizeTokenLower(next)));
  for (const sign of signs) {
    const requests = sign.synsem.valence.prn?.lookupRequests;
    const end = sign.tokens[sign.tokens.length - 1]?.sourceEnd;
    if (!requests?.length || end === undefined || end < range.end ||
        sign.tokens[0].sourceStart > range.start) continue;
    if (!explicit && !requests.every(request => isKnownPrnReasonText(context, request.text) ||
        request.headCanonical && isKnownPrnReasonText(context, request.headCanonical))) continue;
    (context.clinicalCache.prnNominalLookahead ??= new Map()).set(start, signs);
    return end;
  }
  return undefined;
}

/** Share final PRN admission without promoting nominal boundary evidence. */
/** A comma can introduce the same postposed indication as adjacency.
 * Resolve its lexical daughter before inferring a new phase from an interval. */
export function pendingRepeatIndication(context: HpsgClauseContext, end: number): boolean {
  if (end >= context.limit) return false;
  const token = context.tokens[end];
  if (token.kind === LexKind.Separator && token.original === ",") end++;
  return end < context.limit && (!!intrinsicConditionMarkerAt(context, end) || !!prnAt(context, end).length);
}

/** How the measured Event can finish on the same Repeat. An arbitrary
 * following modifier or other command is not a Repeat continuation. */
export function measuredRepeatEventContinuation(context: HpsgClauseContext, end: number):
  "indication" | "cadence" | "terminal" | undefined {
  if (end === context.limit) return "terminal";
  if (pendingRepeatIndication(context, end)) return "indication";
  if (closedCadenceNominalEnd(context, end) === context.limit) return "cadence";
}

export function prnAt(context: HpsgClauseContext, start: number): HpsgSign[] {
  const cached = context.clinicalCache.prnLookahead?.byStart.get(start);
  if (cached) return cached;
  const signs = PRN_LEXICAL_RULE.match(context, start);
  // Retain checked denials beside nominal evidence, but do not allocate a
  // result entry for every ordinary token visited by the lexical chart.
  if (signs.length || context.clinicalCache.prnNominalLookahead?.has(start)) {
    recordPrn(context, start, signs);
  }
  return signs;
}


/** Preserve the existing intrinsic PRN lookup as one reading of this typed
 * predicate. Only its actual administration mother may make it executable. */
function conditionalPrnDaughter(context: HpsgClauseContext, sign: HpsgSign): HpsgSign {
  const prn = sign.synsem.valence.prn, range = prn?.sourceRange;
  if (!prn?.conditional || !range || !sign.tokens.length) return sign;
  const lexicon = medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(context.state.input));
  const text = context.state.input.slice(range.start, range.end);
  const lead = medicationGuardLeadLexeme(text, true, lexicon);
  const contextual = nominalConditionMarkers.get(sign);
  const relation = lead?.marker === "unless" ? AdviceRelation.Unless
    : resolveActionRelationSurface(contextual?.canonical ?? normalizeTokenLower(sign.tokens[0]));
  if (!relation || !relationHasGrammarFeature(relation, "conditionalTail")) return sign;
  const markerEnd = contextual?.end ?? (lead?.start === 0 ? range.start + lead.end : sign.tokens[0].sourceEnd);
  const selected = prnOperands.get(sign) ?? instructionConditionDaughter(context, markerEnd, range.end, lexicon);
  if (!selected.sign || !selected.predicate || !selected.clinicalCondition) return sign;
  // A selected preceding phase closes the omitted administration of a whole
  // PRN fragment. Its amount and cadence remain with the ordinary phase owner.
  const antecedent = context.inheritedAdministration;
  if (antecedent && antecedent !== true && antecedent.dose && antecedent.method &&
      sign.span.start === 0 && (sign.span.end === context.limit ||
        sign.span.end + 1 === context.limit && isPunctuation(normalizeTokenLower(context.tokens[sign.span.end]))))
    return sign;
  const tokens = sign.tokens.filter(token => token.sourceStart < markerEnd);
  if (!tokens.length) return sign;
  const marker = lexicalSign({ type: "guard-marker-sign", rule: "hpsg.lex.prn.condition-marker", tokens,
    synsem: { head: {}, valence: {}, cont: { guard: { marker: relation === AdviceRelation.Unless ? "unless" : "if" } } } });
  const daughter: HpsgInstructionConditionDaughter = {
    relation, text, sourceStart: range.start, sourceEnd: range.end,
    predicate: selected.predicate, predicateTiming: selected.predicateTiming,
    ...(selected.needCourseCandidate ? { needCourseCandidate: selected.needCourseCandidate } : {}),
    clinicalCondition: selected.clinicalCondition, calendarDayCondition: selected.calendarDayCondition,
    clinicalGuard: selected.clinicalGuard, prnReading: prn,
    prnExpression: selected.sign.synsem.cont.guard?.instructionExpression ?? selected.sign.synsem.cont.guard?.expression
  };
  // A closed need predicate may stand between a selected action and
  // its duration. Keep the exact duration daughter as evidence. This
  // does not move a medication course or split an open indication.
  if ("conceptId" in selected.predicate && selected.predicate.conceptId === "needed" &&
      sign.span.end < context.limit) {
    const duration = durationNominalAt(context.tokens, sign.span.end, context.limit);
    if (duration && durationAfterNeed(context, sign.span.end, duration) &&
        selectedPrnReasonEnd(context, sign.tokens.filter(token => token.sourceStart >= markerEnd),
          sign.span.end, true) === undefined)
      daughter.followingCourse = duration.synsem.valence.temporal?.durations?.[0].sourceRange;
  }
  const synsem = { head: {}, valence: { instructionCondition: daughter }, cont: {} };
  const fs = combineSignFeatureStructures(marker.fs, selected.sign.fs, "medication-guard-phrase", "left", synsem);
  if (!fs) return sign;
  const result: HpsgSign = { ...sign, type: "medication-guard-phrase", synsem, fs,
    construction: { kind: "head-complement", operation: "unify", headSide: "left",
      leftType: marker.type, rightType: selected.sign.type },
    evidence: [...marker.evidence, ...selected.sign.evidence, ...sign.evidence] };
  return result;
}

/** An unquantified prefix of the same counted predicate cannot expose
 * its count as a new dose. Keep independently licensed indications. */
function partialCountedPredicate(context: HpsgClauseContext, sign: HpsgSign): boolean {
  const condition = sign.synsem.valence.instructionCondition;
  const atom = condition?.predicate, request = condition?.prnReading?.lookupRequest;
  if (!request || !atom || !("role" in atom) || !atom.conceptId || atom.quantity || !atom.span ||
      sign.span.end >= context.limit) return false;
  for (const full of intrinsicConditionCandidatesAt(context, sign.span.start)) {
    if (full.span.end <= sign.span.end) continue;
    const whole = full.synsem.valence.instructionCondition, counted = whole?.predicate;
    if (whole?.relation === condition?.relation && counted && "role" in counted && counted.quantity &&
        counted.conceptId === atom.conceptId && counted.span?.start === atom.span.start &&
        counted.span.end > atom.span.end)
      return !matchPrnReasonSelection(context.options?.prnReasonSelections, request) &&
        !isKnownPrnReasonText(context, request.text);
  }
  return false;
}

export function prnLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.prn", (context, start) => {
    const daughters: HpsgSign[] = [];
    for (const sign of prnAt(context, start)) {
      const daughter = conditionalPrnDaughter(context, sign);
      if (!partialCountedPredicate(context, daughter)) daughters.push(daughter);
    }
    return daughters;
  });
}

function indicationEnd(context: HpsgClauseContext, at: number): boolean {
  return at === context.limit || at + 1 === context.limit && isPunctuation(normalizeTokenLower(context.tokens[at]));
}

/** A following command could select the second condition itself.
 * A complete schedule modifier can close the existing administration
 * without supplying a new target. Its own lexical rule owns the timing. */
function terminalIndicationModifier(context: HpsgClauseContext, end: number): boolean {
  const maximum = maximumOccurrenceAt(context, end);
  if (maximum) return indicationEnd(context, maximum.headStart + maximum.tokens.length);
  if (DURATION_LEAD_TOKENS.has(normalizeTokenLower(context.tokens[end]))) {
    const course = clinicalDurationAt(context, end + 1, true);
    return !!course && indicationEnd(context, course.end);
  }
  const cadence = closedCadenceNominalEnd(context, end);
  return cadence !== undefined && indicationEnd(context, cadence);
}

/** The two sides of a repeated indication have the same lexical type
 * and mode. Read only already-selected source and reason facts here.
 * Terminal scope and registered reason lookup belong to the bound pair. */
export function indicationMember(sign: HpsgConditionInput & Pick<HpsgSign, "construction" | "warnings">) {
  const marked = sign.type === "head-marker-phrase";
  const type = marked ? sign.construction?.rightType : sign.type;
  if (type !== "prn-sign" && type !== "medication-guard-phrase" ||
      sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
  const edge = sign.synsem.cont.coordinationMarker;
  const all = edge?.coordination === "conjunction";
  if (marked ? !edge?.sourceRange || edge.implicit || sign.construction?.leftType !== "connector-sign" ||
      sign.tokens.length < 2 || edge.sourceRange.start !== conditionInputToken(sign.tokens, 0)!.sourceStart ||
      edge.sourceRange.end !== conditionInputToken(sign.tokens, 0)!.sourceEnd : !sign.span.start) return;
  const v = sign.synsem.valence;
  const reading = v.instructionCondition?.prnReading ?? v.prn;
  const request = reading?.lookupRequest;
  if (!reading?.reasonText || !request?.range || reading.reasons?.length !== 1 ||
      marked && !reading.conditional && !all || reading.reasons[0].conjuncts ||
      reading.triggerPhase || reading.observedFrequency || request.isProbe ||
      reading.sourceRange?.start !== conditionInputToken(sign.tokens, marked ? 1 : 0)!.sourceStart ||
      reading.sourceRange.end !== conditionInputToken(sign.tokens, sign.tokens.length - 1)!.sourceEnd ||
      request.range.end !== reading.sourceRange.end) return;
  const key = (type === "prn-sign" ? 1 : 2) + (reading.conditional ? 2 : 0);
  return { key, marked, all, request, range: request.range, source: reading.sourceRange,
    reason: reading.reasons[0], text: reading.reasonText, conditional: reading.conditional,
    instructionArguments: reading.instructionArguments };
}

/** A repeated PRN head owns a separate nominal. A conjunction requires
 * both findings, while a disjunction licenses either one. The ordinary
 * disjunction rule already handles unconditional alternatives. */
export function closesCoordinatedIndication(context: HpsgClauseContext, start: number, end: number): boolean {
  return start > 0 &&
    coordinationConnectorKind(normalizeTokenLower(context.tokens[start - 1])) === "unknown" &&
    (indicationEnd(context, end) || terminalIndicationModifier(context, end));
}

function coordinatedIndicationSpec(
  context: HpsgClauseContext,
  left: HpsgConditionInput & Pick<HpsgSign, "construction" | "warnings">,
  right: HpsgConditionInput & Pick<HpsgSign, "construction" | "warnings">
): { prn: NonNullable<HpsgSynsem["valence"]["prn"]>; operator: "all" | "any" } | undefined {
  if (left.span.end !== right.span.start || !closesCoordinatedIndication(context, left.span.start, right.span.end)) return;
  const a = indicationMember(left), b = indicationMember(right);
  if (!a || a.marked || !b?.marked || a.key !== b.key) return;
  const all = b.all, end = right.span.end;
  const terminal = indicationEnd(context, end);
  // A shared modifier closes the pair before either marker can
  // introduce a competing dose. Otherwise a bare OR needs two
  // registered indications, since either can license a dose alone.
  if ((!a.conditional || terminal && !all) &&
      (!isKnownPrnReasonText(context, a.text) || !isKnownPrnReasonText(context, b.text))) return;
  const from = a.range.start, to = b.range.end;
  const text = context.state.input.slice(from, to);
  const tokens: Token[] = [];
  for (let i = 0; i < left.tokens.length; i++) {
    const token = conditionInputToken(left.tokens, i)!;
    if (token.sourceStart >= from) tokens.push(token);
  }
  for (let i = 0; i < right.tokens.length; i++) tokens.push(conditionInputToken(right.tokens, i)!);
  const joint = createPrnReasonRequest(context, text, tokens).request;
  return {
    prn: {
      enabled: true, sourceRange: { start: a.source.start, end: to }, conditional: a.conditional, reasonText: text,
      reasons: all ? [{ text, lookupRequest: joint, conjuncts: [a.request, b.request] }] : [a.reason, b.reason],
      lookupRequest: joint, lookupRequests: all ? [joint] : [a.request, b.request],
      instructionArguments: a.instructionArguments && b.instructionArguments
        ? [...a.instructionArguments, ...b.instructionArguments] : undefined
    },
    operator: all ? "all" : "any"
  };
}

export function coordinatedIndicationSynsem(
  context: HpsgClauseContext,
  left: HpsgConditionInput & Pick<HpsgSign, "construction" | "warnings">,
  right: HpsgConditionInput & Pick<HpsgSign, "construction" | "warnings">
): HpsgSynsem | undefined {
  const spec = coordinatedIndicationSpec(context, left, right);
  return spec && indicationMotherSynsem(left, right, spec.prn, spec.operator);
}

export function coordinatedIndication(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign) {
  const spec = coordinatedIndicationSpec(context, left, right);
  return spec && indicationMother(left, right, spec.prn, spec.operator);
}
