import { isExplicitPrnClauseLead } from "../event-timing-expression";
import { alternativeDoseClock, timedMedicationActivityAt, parseInstructionActionProgram, definitionCanRepresentPrimaryAdministration, type InstructionActionProgram } from "../instruction-action-parser";
import { equalStructuredValues } from "../stable-structure";
import { inferMedicationLocale } from "../locale-detection";
import { lexInput } from '../lexer/lex';
import { actionArgumentSpan, calendarExclusionSourceCue, matchCalendarExclusion } from '../hpsg/rules/condition-rules';
import { medicationConditionLexicalFeatures, medicationGuardLeadLexeme } from '../medication-condition';
import { parseMedicationGuards } from '../hpsg/constructions';
import { hasEventScheduleAnchor } from '../hpsg/projection';
import { findMedicationDateListSpans } from '../date-interpretation';
import {
  annotateLexTokens,
  getDayOfWeekMeaning,
  hasEventTimingMeaning,
  hasSiteMeaningCandidate,
  hasTimingAbbreviationMeaning
} from '../lexer/meaning';
import { LexKind, type LexToken } from '../lexer/token-types';
import { BODY_SITE_LATERALITIES, EVENT_TIMING_TOKENS, normalizeBodySiteKey } from '../maps';
import { resolveBodySiteAnatomyDefinition } from '../body-site-grammar';
import { lateralBodySiteDefinition, uncodedLateralSiteHead } from '../body-site-target';
import { maximumCountLeadAt, maximumDosePerPeriodAt, medicationAmountAt, plainClinicalNumberAt, parseClockToken } from '../hpsg/rule-context';
import { contextualDoseLexicalEnd, explicitDoseLexicalEnd, phaseAdjustmentAt } from '../hpsg/rules/core-rules';
import { ellipticalSideAt } from '../hpsg/rules/site-rules';
import { unownedDoseLexicalEnd, isPreparedMedicationUse } from '../hpsg/procedural-context';
import {
  ordinalWeekStageSequence, followingCourseDurationHeaderAt, eventOffsetQuantityAt,
  treatmentRelativePeriodStartAt, recognizeCycles, maximumOccurrenceAt
} from '../hpsg/rules/timing-rules';
import { normalizeUnit } from '../unit-lexicon';
import { FREQUENCY_SIMPLE_WORDS, mapFrequencyAdverb, mapIntervalUnit } from '../hpsg/timing-lexicon';
import { ACTION_DISCOURSE_CONNECTORS, ACTION_COORDINATION_CONNECTORS, ACTION_SEQUENCE_MARKERS, CLAUSE_LEAD_WORDS,
  DOSE_ADDITIVE_QUANTITY_CONNECTORS, MEAL_RELATION_BY_TOKEN, DOSE_FRACTION_WORDS, DOSE_NUMBER_WORDS,
  HARD_SEGMENT_BOUNDARY_TOKENS, RANGE_CONNECTORS, isClockListSeparator, sequenceConnectorEnd, parseClockAt,
  TREATMENT_PERIOD_START_LEADS, RELATIVE_INTERVAL_TRAILING_RELATIONS,
  LATERAL_MODIFIER_WORDS, SITE_ANCHORS, SITE_MULTIPLICITY_WORDS,
  INSTRUCTION_NOMINAL_ARTICLES, EVERY_INTERVAL_TOKENS_DATA, PRN_STANDALONE_REASON_LEADS,
  coordinationConnectorKind } from '../hpsg/lexical-classes';
import { AdviceArgumentRole, AdviceRelation, AdviceForce, AdvicePolarity, EventTiming, type ParseOptions, type CanonicalSiteExpr, type AdviceFrame, type MedicationCondition } from '../types';
import type { ParserState, Token } from '../parser-state';
import { buildCustomSiteHints, parseClauseState, findUnparsedTokenGroups } from '../parser';
import type { HpsgSigSegment } from '../hpsg/segmenter';
import type { BoundaryPlan, BoundarySite, CoordinationConnectorKind, PlannerOptions, PlannerMetrics, PlanningInput, Proposal, ProbeSummary, Range, StructuralClaim } from '../hpsg/signature';
import { frameActionDefinition, isMedicationAdministrationAdvice, instructionGraphPreparationOwnsDose,
  isSupplementalHydrationInstruction } from '../instruction-graph';
import { primaryDoseAmountOwner, amountSharesMeasuredAccompaniment } from '../instruction-graph-ownership';
import { getMedicationInstructionAction, resolveMedicationInstructionAction, isMedicationWithholdingHeadCandidate,
  isRepeatedAdministrationAction, resolveMedicationInstructionActionForMethod, actionPhraseSpan } from '../instruction-action-terminology';
import { isFirstAdministrationReference, startingDosePhraseAt } from '../instruction-concept-terminology';
import { relationHasGrammarFeature, resolveActionRelationSurface } from '../relation-terminology';
import { parseAdditionalInstructions } from '../advice';
import { grammaticalProposals, hasFrontedPrnDose, arbitrate, hasAdministrationAdjunct, canReceivePostposedOnset, hasContinuingRelativePhase } from './grammar';
import type { RejectedConstruction } from './grammar';

/** Use the existing locale normalizer; grammar never maintains Thai connector spellings. */
function lexeme(token: Token | undefined): string {
  return token ? (token.canonical ?? token.lower).replace(/^[.,;:]+|[.,;:]+$/g, '') : '';
}

/** Recognize typed clock atoms, including a numeral followed by a shared meridiem token. */
function clockEnd(tokens: Token[], index: number, options?: ParseOptions): number | undefined {
  const parsed = parseClockAt(tokens, index);
  return parsed && !medicationAmountAt({ tokens, options }, index)
    ? index + parsed.tokens.length : undefined;
}

function listConnector(token: Token | undefined): boolean {
  return Boolean(token && (token.original === ',' || ACTION_COORDINATION_CONNECTORS.has(lexeme(token))));
}

/** Claims prevent only external segmentation; all internal tokens still reach clause HPSG. */
function recognizeStructures(context: PlanningInput): { claims: StructuralClaim[]; clockEnds?: ReadonlyMap<number, number>; clockStarts?: ReadonlyMap<number, number> } {
  const { input, options, tokens } = context;
  const claims: StructuralClaim[] = [];
  let clockEnds: Map<number, number> | undefined, clockStarts: Map<number, number> | undefined;
  const add = (kind: StructuralClaim['kind'], start: number, end: number, producer: string, resolved = true) => {
    if (end > start) claims.push({ id: `${kind}:${start}:${end}`, kind, start, end, producer, resolved, policy: 'no-external-split' });
  };
  for (const span of context.dateSpans ?? findMedicationDateListSpans(input, options)) {
    // A structural proposal is not authority to swallow a typed dose. Numeric date
    // regexes can overrun `until 30/9 and 1/2 tab`; let the quantity/unit constituent
    // bound the proposal before it becomes an ownership claim. No separator-language exception.
    let end = span.end;
    for (let i = 0; i + 1 < tokens.length; i++) {
      const t = tokens[i];
      if (t.sourceStart <= span.start || t.sourceStart >= end) continue;
      if ((t.kind !== LexKind.Number && t.kind !== LexKind.NumberRange) || !normalizeUnit(lexeme(tokens[i + 1]), options)) continue;
      const previous = tokens[i - 1];
      end = previous && listConnector(previous) ? previous.sourceStart : t.sourceStart;
      break;
    }
    add('calendar-date-list', span.start, end, 'findMedicationDateListSpans', !span.unresolved);
  }
  for (const cycle of recognizeCycles(input, options, tokens)) add('cycle-schedule', cycle.start, cycle.end, 'hpsg.lex.schedule.finiteCycle', !cycle.error);
  // List constructions compose typed atoms and canonical coordinators, not medication phrases.
  for (const kind of ['clock-list', 'weekday-list'] as const) {
    const atomEnd = (index: number): number | undefined => {
      if (kind === 'weekday-list') return getDayOfWeekMeaning(tokens[index])?.length ? index + 1 : undefined;
      const end = clockEnd(tokens, index, options);
      // Keep each selected clock extent for boundary discovery and arbitration.
      if (end !== undefined) {
        (clockEnds ??= new Map()).set(index, end);
        if (!clockStarts?.has(end)) (clockStarts ??= new Map()).set(end, tokens[index].sourceStart);
      }
      return end;
    };
    for (let start = 0; start < tokens.length; start++) {
      let end = atomEnd(start);
      if (end === undefined) continue;
      let members = 1;
      while (listConnector(tokens[end]) || kind === 'clock-list' && isClockListSeparator(lexeme(tokens[end]))) {
        let next = end + 1;
        const connector = tokens[end]?.original === ',' && ACTION_COORDINATION_CONNECTORS.has(lexeme(tokens[next]))
          ? next++ : end;
        // Disjunctive clocks belong to the regimen choice owner, not an
        // indivisible conjunctive clock-list claim.
        if (kind === 'clock-list' && coordinationConnectorKind(lexeme(tokens[connector])) === 'disjunction') break;
        const after = atomEnd(next);
        if (after === undefined) break;
        members++; end = after;
      }
      if (members > 1) {
        add(kind, tokens[start].sourceStart, tokens[end - 1].sourceEnd, `structure.${kind}.coordination`);
        start = end - 1;
      }
    }
  }
  const quantityContext = { tokens, options };
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const amount = medicationAmountAt(quantityContext, index);
    if (amount) {
      add('numeric-quantity', token.sourceStart, tokens[amount.end - 1].sourceEnd, 'hpsg.medicationAmount');
      index = amount.end - 1;
    } else if (token.kind === LexKind.NumberRange ||
        token.kind === LexKind.Number && (token.sourceText ?? token.original).includes('/')) {
      add('numeric-quantity', token.sourceStart, token.sourceEnd, 'lexInput.numeric-span');
    }
  }
  const parens: number[] = [];
  for (let i = 0; i < input.length; i++) {
    if (input[i] === '(') parens.push(i);
    else if (input[i] === ')' && parens.length) {
      const start = parens.pop()!;
      if (!parens.length) add('parenthesized', start, i + 1, 'structure.balanced-parentheses');
    }
  }
  // Match the existing unmatched-parenthesis scope without swallowing text before the opener.
  if (parens.length) add('parenthesized', parens[0], input.length, 'structure.open-parenthesis', false);
  claims.sort((a, b) => a.start - b.start || b.end - a.end || a.id.localeCompare(b.id));
  return { claims, clockEnds, clockStarts };
}

/** Immutable interval index with prefix maxima: queries work for overlapping and nested claims. */
class OwnershipIndex {
  private readonly maxEnd: number[] = [];
  constructor(readonly claims: StructuralClaim[]) {
    let max = -1;
    for (const claim of claims) { max = Math.max(max, claim.end); this.maxEnd.push(max); }
  }
  owner(offset: number): StructuralClaim | undefined {
    let lo = 0, hi = this.claims.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (this.claims[mid].start < offset) lo = mid + 1; else hi = mid; }
    let best: StructuralClaim | undefined;
    for (let i = lo - 1; i >= 0 && this.maxEnd[i] > offset; i--) {
      const claim = this.claims[i];
      if (claim.end > offset && (!best || claim.end - claim.start > best.end - best.start)) best = claim;
    }
    return best;
  }
}


function connectorKind(token: Token | undefined): 'coordination' | 'sequence' | undefined {
  const text = lexeme(token);
  return ACTION_SEQUENCE_MARKERS.has(text) ? 'sequence' : ACTION_COORDINATION_CONNECTORS.has(text) ? 'coordination' : undefined;
}
/** Consume an already registered two-word coordinator as one source seam. */
function coordinationAt(tokens: Token[], start: number): { end: number; kind: CoordinationConnectorKind } {
  const first = lexeme(tokens[start]), following = lexeme(tokens[start + 1]);
  const paired = following ? coordinationConnectorKind(`${first} ${following}`) : 'unknown';
  return paired !== 'unknown' ? { end: start + 2, kind: paired }
    : { end: start + 1, kind: coordinationConnectorKind(first) };
}
function semanticConnectorKind(site: BoundarySite): CoordinationConnectorKind {
  return site.kind === 'alternative'
    ? 'disjunction'
    : site.kind === 'coordination' ? site.connectorKind ?? coordinationConnectorKind(site.surface) : 'unknown';
}
function isHard(token: Token): boolean {
  return HARD_SEGMENT_BOUNDARY_TOKENS.has(token.original.trim().toLowerCase()) || token.original === '\n' || token.original === '\r';
}
/** Cheap gate for the rare additive quantity construction. The selected HPSG
 * dose sign remains the authority that may claim the connector. */
function possibleAdditiveDoseSeam(tokens: Token[], site: BoundarySite): boolean {
  if (site.kind !== 'coordination' ||
      !DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(lexeme(tokens[site.tokenIndex]))) return false;
  return plainClinicalNumberAt({ tokens }, site.tokenIndex - 1)?.mixed === true;
}

function dayListEnd(tokens: Token[], start: number, options: ParseOptions | undefined): number | undefined {
  const numeric = (token: Token | undefined) =>
    token?.kind === LexKind.Number || token?.kind === LexKind.NumberRange;
  if (!/^days?$/u.test(tokens[start]?.lower ?? "") || numeric(tokens[start - 1]) || !numeric(tokens[start + 1]))
    return undefined;
  let end = start + 2;
  while (/^(?:,|and|&)$/u.test(tokens[end]?.lower ?? "") && numeric(tokens[end + 1]) &&
      !(tokens[end + 2] && normalizeUnit(lexeme(tokens[end + 2]), options))) end += 2;
  return end > start + 2 ? end : undefined;
}

/** Lexical seams are candidates, never decisions. Owned structures can veto every seam kind. */
function candidateSites(input: string, tokens: Token[], options: ParseOptions | undefined, clockEnds: ReadonlyMap<number, number> | undefined): BoundarySite[] {
  const sites: BoundarySite[] = [];
  const maximumContext = { tokens, options };
  let previousClockEnd: number | undefined;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    // "Days 1, 8 and 15" is one list of treatment days, not separate doses.
    const dayList = dayListEnd(tokens, i, options);
    if (dayList !== undefined) { i = dayList - 1; continue; }
    // The existing maximum constituent owns its qualifier, amount and period.
    // Its internal numerals cannot introduce independent administrations.
    const maximumHead = maximumCountLeadAt(maximumContext, i);
    const maximum = maximumHead && (maximumDosePerPeriodAt(maximumContext, i, maximumHead) ??
      maximumOccurrenceAt(maximumContext, i, maximumHead));
    if (maximum) { i = maximum.headStart + maximum.tokens.length - 1; continue; }
    // A registered clock suffix is internal to its clock daughter. Its
    // punctuation cannot hide the next amount or absorb its coordinator.
    const clock = clockEnds?.get(i);
    if (clock !== undefined) { previousClockEnd = clock; i = clock - 1; continue; }
    // A typed phase-adjustment predicate supplies a candidate boundary;
    // its complete dosage daughter is still checked by the boundary grammar.
    // This includes ADD, replacements and resumed treatment, not only THEN.
    if (i > 0 && phaseAdjustmentAt(tokens, i)) {
      // A source-licensed treatment-relative header immediately preceding
      // the adjustment already created the next phase boundary. Splitting
      // again would strand that header on the previous administration
      // and silently discard the new phase's onset.
      let ownedByFrontedOnset = false;
      for (let headerStart = Math.max(0, i - 6); headerStart < i; headerStart++) {
        const header = treatmentRelativePeriodStartAt(tokens, headerStart);
        if (header?.tokenEnd === i && header.offsetDays > 0 &&
            sites.some(site => site.kind === 'sequence' && site.rightIndex === headerStart)) {
          ownedByFrontedOnset = true;
          break;
        }
      }
      if (ownedByFrontedOnset) continue;
      let begin = i;
      while (begin > 0 && i - begin < 3) {
        const previous = tokens[begin - 1];
        if ([';', ',', '.'].indexOf(previous.original) < 0 &&
            !ACTION_SEQUENCE_MARKERS.has(lexeme(previous)) &&
            !ACTION_DISCOURSE_CONNECTORS.has(lexeme(previous)) &&
            coordinationConnectorKind(lexeme(previous)) !== 'conjunction') break;
        begin--;
      }
      const boundaryStart = tokens[begin].sourceStart;
      while (sites.length && sites[sites.length - 1].start >= boundaryStart) sites.pop();
      sites.push({ start: boundaryStart, end: token.sourceStart,
        tokenIndex: i, lastTokenIndex: i - 1, rightIndex: i,
        kind: 'sequence', surface: input.slice(boundaryStart, token.sourceStart) });
      continue;
    }
    // A terminal clock or Event can abut the next Method. Leave every
    // token of the clock (including its suffix) with the left daughter.
    if (i > 0 && (previousClockEnd === i || hasEventTimingMeaning(tokens[i - 1])) &&
        !connectorKind(token) && definitionCanRepresentPrimaryAdministration(
          resolveMedicationInstructionAction(lexeme(token), options))) {
      sites.push({ start: token.sourceStart, end: token.sourceStart, tokenIndex: i, lastTokenIndex: i - 1,
        rightIndex: i, kind: 'punctuation', surface: '' });
      continue;
    }
    const precedingSeparator = token.original === ',' || token.original === ';' ||
      token.original === '.' ? 1 : 0;
    const head = i + precedingSeparator;
    // A complete "from/in week 2" schedule daughter begins a new treatment
    // phase even without THEN. Keep the whole source period on the right for
    // the HPSG chart to retain its explicit treatment-relative onset. An
    // isolated preposition or numeric duration does not license a seam.
    const sourcePhaseOnset = TREATMENT_PERIOD_START_LEADS.has(lexeme(tokens[head]))
      ? treatmentRelativePeriodStartAt(tokens, head) : undefined;
    const previousIsSeparator = i > 0 && (
      tokens[i - 1].original === ';' || tokens[i - 1].original === '.' ||
      tokens[i - 1].original === ','
    );
    if (i > 0 && sourcePhaseOnset && sourcePhaseOnset.offsetDays > 0 &&
        (precedingSeparator || !previousIsSeparator)) {
      sites.push({
        start: token.sourceStart,
        end: precedingSeparator ? token.sourceEnd : token.sourceStart,
        tokenIndex: i, lastTokenIndex: precedingSeparator ? i : i - 1,
        rightIndex: head, kind: 'sequence',
        surface: precedingSeparator ? input.slice(token.sourceStart, token.sourceEnd) : ''
      });
      continue;
    }
    const conjunctionBeforeHead = connectorKind(tokens[head]) === 'coordination' ? 1 : 0;
    const sequenceEnd = sequenceConnectorEnd(tokens, head + conjunctionBeforeHead);
    if (sequenceEnd !== undefined) {
      sites.push({ start: token.sourceStart, end: tokens[sequenceEnd - 1].sourceEnd,
        tokenIndex: i, lastTokenIndex: sequenceEnd - 1, rightIndex: sequenceEnd,
        kind: 'sequence', surface: input.slice(token.sourceStart, tokens[sequenceEnd - 1].sourceEnd) });
      i = sequenceEnd - 1;
      continue;
    }
    let kind = connectorKind(token);
    const followingConnector = connectorKind(tokens[i + 1]);
    // Punctuation and its explicit connector form one source relation.
    // The selected connector owns conjunction, disjunction or sequence;
    // a preliminary punctuation split must not discard that meaning.
    if (followingConnector && (token.original === ',' ||
        token.original === ';' || token.original === '.')) {
      const coordination = followingConnector === 'coordination' ? coordinationAt(tokens, i + 1) : undefined;
      const rightIndex = coordination?.end ?? i + 2;
      const end = tokens[rightIndex - 1].sourceEnd;
      sites.push({ start: token.sourceStart, end, tokenIndex: i, lastTokenIndex: rightIndex - 1, rightIndex,
        kind: followingConnector, connectorKind: coordination?.kind, surface: input.slice(token.sourceStart, end) });
      i = rightIndex - 1; continue;
    }
    const punctuation = token.original === '.' || token.original === ';' || token.original === '!' || token.original === '?';
    // Lexical fractions already own their slash. Remaining separators are
    // candidates; the shared quantity constituent below owns true denominators.
    const slash = token.original === '/';
    const adjacent = i > 0 && explicitDoseLexicalEnd(tokens, i, options) !== undefined;
    const previous = tokens[i - 1];
    // A clock followed by a new complete amount keeps the original connector
    // outside both daughters. Whole quantity-range claims still veto this seam.
    if (adjacent && previousClockEnd === i - 1 && RANGE_CONNECTORS.has(lexeme(previous))) {
      sites.push({ start: previous.sourceStart, end: previous.sourceEnd,
        tokenIndex: i - 1, lastTokenIndex: i - 1, rightIndex: i,
        kind: 'adjacent-dose', surface: previous.original });
      continue;
    }
    const boundaryKind = kind ?? (token.original === ',' ? 'comma' : isHard(token) ? 'hard' : slash ? 'slash' :
      punctuation ? 'punctuation' : adjacent ? 'adjacent-dose' : undefined);
    if (!boundaryKind) continue;
    const coordination = boundaryKind === 'coordination' ? coordinationAt(tokens, i) : undefined;
    const rightIndex = coordination?.end ?? (boundaryKind === 'adjacent-dose' ? i : i + 1);
    const lastTokenIndex = boundaryKind === 'coordination' ? rightIndex - 1 : i;
    const end = boundaryKind === 'adjacent-dose' ? token.sourceStart : tokens[lastTokenIndex].sourceEnd;
    sites.push({ start: token.sourceStart, end, tokenIndex: i, lastTokenIndex,
      rightIndex, kind: boundaryKind, connectorKind: coordination?.kind, surface: input.slice(token.sourceStart, end) });
    i = lastTokenIndex;
  }
  return sites;
}

/**
 * Consecutive ordinal-week headers license treatment-phase seams. A lone
 * `week N` remains ordinary text: the construction requires a source-initial
 * Week 1 daughter followed by monotonically consecutive labelled daughters.
 */
function withOrdinalWeekStageBoundaries(
  input: string,
  tokens: Token[],
  sites: readonly BoundarySite[],
  headers: ReturnType<typeof ordinalWeekStageSequence>
): BoundarySite[] {
  if (!headers.length) return [...sites];
  const boundaries: BoundarySite[] = [];
  const replacedSiteIndices = new Set<number>();
  for (let index = 1; index < headers.length; index += 1) {
    const header = headers[index];
    const previousToken = tokens[header.tokenStart - 1];
    const precedingPunctuation = previousToken &&
      (previousToken.original === '.' || previousToken.original === ';') &&
      /^\s*$/u.test(input.slice(previousToken.sourceEnd, header.start))
      ? previousToken
      : undefined;
    const boundaryStart = precedingPunctuation?.sourceStart ?? header.start;
    sites.forEach((site, siteIndex) => {
      if (site.start >= boundaryStart && site.end <= header.start) {
        replacedSiteIndices.add(siteIndex);
      }
    });
    boundaries.push({
      start: boundaryStart,
      end: header.start,
      tokenIndex: header.tokenStart,
      lastTokenIndex: Math.max(0, header.tokenStart - 1),
      rightIndex: header.tokenStart,
      kind: 'sequence',
      surface: input.slice(boundaryStart, header.start)
    });
  }
  return sites.filter((_site, index) => !replacedSiteIndices.has(index))
    .concat(boundaries)
    .sort((left, right) =>
      left.start - right.start || left.end - right.end || left.tokenIndex - right.tokenIndex
    );
}

function medicationGuardsWithMultipleDoseCandidates(
  sites: readonly BoundarySite[],
  guardsForInput: () => ReturnType<typeof parseMedicationGuards>
) {
  let doseCandidates = 0;
  for (const site of sites) {
    if (site.kind !== 'adjacent-dose') continue;
    doseCandidates += 1;
    if (doseCandidates > 1) return guardsForInput();
  }
  return undefined;
}

/** Convert the condition grammar's source-backed branch marker into a single
 * boundary candidate without interpreting its payload. */
function withAlternativeBoundary(
  input: string,
  tokens: readonly Token[],
  sites: readonly BoundarySite[],
  alternative: Range,
  condition: MedicationCondition,
  dayConstant: boolean
): BoundarySite[] {
  const tokenIndex = tokens.findIndex(token => token.sourceEnd > alternative.start);
  const rightIndex = tokens.findIndex(token => token.sourceStart >= alternative.end);
  if (tokenIndex < 0 || rightIndex < 0) return [...sites];
  const next = sites.filter(site =>
    site.end <= alternative.start || site.start >= alternative.end
  );
  next.push({
    ...alternative,
    tokenIndex,
    lastTokenIndex: Math.max(tokenIndex, rightIndex - 1),
    rightIndex,
    kind: 'alternative',
    complementCondition: condition.kind === 'not' ? condition.condition : { kind: 'not', condition },
    ...(dayConstant ? { complementDayConstant: true } : {}),
    surface: input.slice(alternative.start, alternative.end)
  });
  return next.sort((left, right) =>
    left.start - right.start || left.end - right.end || left.tokenIndex - right.tokenIndex
  );
}

/** Cheap lexical gate for the ordinary non-site connector path. This does not
 * decide site meaning: it only determines whether the production clause chart
 * can plausibly contribute a typed site-coordination constituent. */
function hasSiteCoordinationCue(
  tokens: Token[], start: number, end: number, customSiteHints?: Set<string>
): boolean {
  return tokens.some(token => token.sourceStart >= start && token.sourceEnd <= end &&
    hasSiteCoordinationLead(token, customSiteHints));
}

function hasSiteCoordinationLead(token: Token, customSiteHints?: Set<string>): boolean {
  const word = lexeme(token);
  return hasSiteMeaningCandidate(token) || !!customSiteHints?.has(word) ||
    SITE_ANCHORS.has(word) || LATERAL_MODIFIER_WORDS.has(word) || SITE_MULTIPLICITY_WORDS.has(word);
}

function inheritedSiteKey(site: CanonicalSiteExpr): string {
  return site.coding?.code ? ":site:" + site.coding.code : ":site-text:" + site.text;
}

/** Per-input cache: no global results, no mutation of parser state, no cross-option reuse. */
class EvidenceContext {
  private readonly cache = new Map<string, ProbeSummary>();
  /** Reuse completed HPSG probes when their entire input is the final segment.
   * The caller may take a state only once, after boundary planning finishes. */
  private readonly parsedStates = new Map<string, ParserState>();
  private inheritedAdministrationRanges?: Set<string>;
  private inheritedSiteRanges?: Map<string, CanonicalSiteExpr>;
  private readonly actionCache = new Map<string, InstructionActionProgram>();
  private allActions?: InstructionActionProgram;
  constructor(readonly input: string, private readonly rawTokens: LexToken[],
    readonly tokens: Token[], readonly options: ParseOptions | undefined,
    readonly metrics: PlannerMetrics, readonly cacheEnabled: boolean,
    private readonly customSiteHints?: Set<string>) {}

  probe(start: number, end: number, inheritedAdministration?: true, inheritedSite?: CanonicalSiteExpr): ProbeSummary {
    while (start < end && /\s/u.test(this.input[start])) start++;
    while (end > start && /[\s,;]/u.test(this.input[end - 1])) end--;
    if (this.isSequentialOnceDaily(start, end)) inheritedAdministration = true;
    const sourceKey = `${start}:${end}`;
    const key = sourceKey + (inheritedAdministration ? ":administration" : "") +
      (inheritedSite ? inheritedSiteKey(inheritedSite) : "");
    const cached = this.cacheEnabled ? this.cache.get(key) : undefined;
    if (cached) { this.metrics.probeCacheHits++; return cached; }
    const probeSource = this.input.slice(start, end);
    const state = parseClauseState(
      probeSource, this.options, this.customSiteHints, this.zeroBasedActionProgram(sourceKey, start, probeSource),
      this.fullSourceTokens(start, end), inheritedAdministration, inheritedSite
    );
    if (this.cacheEnabled) this.parsedStates.set(key, state);
    this.metrics.clauseProbes++; this.metrics.probedTokens += state.tokens.length;
    const c = state.primaryClause, s = c.schedule;
    const directTarget = c.site?.text?.trim().toLowerCase().replace(/\s+/gu, ' ') ||
      (c.site?.coding?.code ? 'code:' + c.site.coding.code : undefined);
    const leftoverGroups = findUnparsedTokenGroups(state);
    // The HPSG probe runs before the calendar-bound resolver. Valid date
    // ranges can appear as leftover lexical tokens at this point, even
    // though the finished dosage has real boundsPeriod fields. They count
    // as complete ONLY when the shared calendar parser owns every token.
    const bounds = leftoverGroups.length && /[\/-]/u.test(probeSource)
      ? findMedicationDateListSpans(probeSource, this.options).filter(span =>
          !span.unresolved && span.relation !== 'event')
      : [];
    const complete = leftoverGroups.every(group => group.tokens.every(token =>
      bounds.some(span => token.sourceStart >= span.start && token.sourceEnd <= span.end)));
    const targets = c.administrationTargetGroup?.targets.map(target =>
      target.coding?.code
        ? `code:${target.coding.code}`
        : target.text?.trim().toLowerCase().replace(/\s+/gu, ' ')
    ).filter((value): value is string => Boolean(value)) ??
      (directTarget ? [directTarget] : []);
    // Boundary ownership follows the selected production analysis, not every
    // competing chart hypothesis. The composed sign already retains its typed
    // site coordination, so no extra chart-wide scan is needed per probe.
    const coordination = c.administrationTargetGroup;
    const siteCoordinations: ProbeSummary['siteCoordinations'] = coordination?.range ? [{
      type: 'site-coordination-phrase',
      coordination: coordination.coordination,
      start: coordination.range.start + start,
      end: coordination.range.end + start
    }] : [];
    const summary: ProbeSummary = {
      start, end, clause: c,
      complete,
      hasHead: Boolean(c.method?.coding?.code || c.method?.text || c.dose?.value !== undefined || c.dose?.range ||
        c.clinicalQuantity || c.site?.coding?.code || c.site?.text || c.patientInstruction || c.additionalInstructions?.length),
      // A dimensional rate is an administration quantity, not a scalar dose.
      hasDose: Boolean(c.dose || c.clinicalQuantity),
      method: Boolean(c.method?.coding?.code || c.method?.text),
      methodVerb: state.methodVerb,
      productFormKey: state.productFormKey,
      hasSchedule: Boolean(s && (s.frequency !== undefined || s.frequencyMax !== undefined || s.period !== undefined ||
        s.periodMax !== undefined || s.duration !== undefined || s.durationMax !== undefined || s.boundsStart !== undefined ||
        s.boundsEnd !== undefined || s.count !== undefined || s.countMax !== undefined || s.timingCode || s.dayOfWeek?.length ||
        hasEventScheduleAnchor(s) || s.calendarEvents?.length || s.activityTiming?.length || s.timingReference !== undefined ||
        s.administrationOffsetMinutes !== undefined) || state.relativeAdministrationInterval),
      hasRecurringCadence: Boolean(s && (s.timingCode || s.frequency !== undefined || s.period !== undefined || s.dayOfWeek?.length)),
      hasDates: Boolean(s?.calendarEvents?.length), hasClocks: Boolean(s?.timeOfDay?.length),
      clocks: [...(s?.timeOfDay ?? [])].sort(),
      hasOffset: Boolean(s && (s.offset !== undefined || s.offsetMin !== undefined || s.offsetMax !== undefined ||
        s.administrationOffsetMinutes !== undefined ||
        s.activityTiming?.some(t => t.offset !== undefined || t.offsetMin !== undefined || t.offsetMax !== undefined))),
      prn: c.prn?.enabled === true,
      targets,
      hasTargets: targets.length > 0,
      siteCoordinations,
      // Conditions are typed action/clinical-adjunct relations, never
      // inferred from HPSG lexical production names.
      conditionStarts: [
        ...(c.instructionGraph?.relations ?? []).filter(relation =>
          (relation.kind === 'if' || relation.kind === 'unless') &&
          relation.span !== undefined
        ).map(relation => relation.span!.start + start),
        ...(c.clinicalAdjuncts?.condition
          ? (c.clinicalAdjuncts.localRanges ?? []).map(range => range.start + start)
          : [])
      ]
    };
    if (state.relativeAdministrationInterval) summary.relativeAdministrationInterval = state.relativeAdministrationInterval;
    if (this.cacheEnabled) this.cache.set(key, summary);
    return summary;
  }

  /** Only the selected ellipsis may pass its contextual probe to the consumer. */
  admitInheritedAdministration(probe: Range): void {
    (this.inheritedAdministrationRanges ?? (this.inheritedAdministrationRanges = new Set())).add(probe.start + ":" + probe.end);
  }

  admitInheritedSite(probe: Range, site: CanonicalSiteExpr): void {
    (this.inheritedSiteRanges ?? (this.inheritedSiteRanges = new Map())).set(probe.start + ":" + probe.end, site);
  }

  private alternativeDosages?: Map<number, Range>;

  admitAlternativeDosage(at: number, donor: Range) {
    (this.alternativeDosages ??= new Map()).set(at, donor);
  }

  takeParsedState(start: number, end: number, text: string): ParserState | undefined {
    const donor = this.alternativeDosages?.get(start);
    if (donor) {
      const frames = this.actions(donor.start, donor.end);
      if (frames.length === 1) {
        const parts = lexInput(text, this.options);
        const program = alternativeDoseClock(text, parts, this.options, frames[0]);
        if (program) return parseClauseState(text, this.options, this.customSiteHints, program, parts);
      }
    }
    const sourceKey = start + ":" + end;
    const inheritedAdministration = this.inheritedAdministrationRanges?.has(sourceKey) ||
      this.isSequentialOnceDaily(start, end) ? true : undefined;
    let inheritedSite = this.inheritedSiteRanges?.get(sourceKey);
    if (!inheritedSite && this.inheritedSiteRanges) {
      // A selected daughter probe may end before terminal punctuation that the
      // final source segment retains. Only that unchanged boundary can reuse its
      // anatomical context; never extend it across another authored constituent.
      let contextEnd = end;
      while (contextEnd > start && /[\s.,;:!?]/u.test(this.input[contextEnd - 1])) {
        contextEnd--;
        inheritedSite = this.inheritedSiteRanges.get(start + ":" + contextEnd);
        if (inheritedSite) break;
      }
    }
    const key = sourceKey + (inheritedAdministration ? ":administration" : "") +
      (inheritedSite ? inheritedSiteKey(inheritedSite) : "");
    const state = this.parsedStates.get(key);
    if (state && state.input === text) {
      this.parsedStates.delete(key);
      return state;
    }
    const program = this.zeroBasedActionProgram(sourceKey, start, text);
    const rawTokens = text === this.input ? this.fullSourceTokens(start, end) : undefined;
    if (inheritedSite || inheritedAdministration || rawTokens || (program && text.length === end && this.input.startsWith(text))) {
      if (program) this.actionCache.delete(sourceKey);
      return parseClauseState(text, this.options, this.customSiteHints, program, rawTokens, inheritedAdministration, inheritedSite);
    }
    return undefined;
  }

  /** "…, then od [for a week]" tapers to once daily; it does not move to the right eye. */
  private isSequentialOnceDaily(start: number, end: number): boolean {
    return /\bthen\s*$/iu.test(this.input.slice(0, start)) &&
      /^od(?=\s*(?:$|[.,;]|for\b|then\b))/iu.test(this.input.slice(start, end));
  }

  private fullSourceTokens(start: number, end: number): LexToken[] | undefined {
    // Slicing can change both source offsets and lexical segmentation.
    return this.cacheEnabled && start === 0 && end === this.input.length ? this.rawTokens : undefined;
  }

  private zeroBasedActionProgram(key: string, start: number, text: string): InstructionActionProgram | undefined {
    // Planner frames are absolute. Clause frames are local, and the clause
    // grammar can choose a locale when the caller supplies none.
    if (start !== 0 || !this.options?.locale) return undefined;
    const program = this.actionCache.get(key);
    return program && text === text.trim() ? program : undefined;
  }

  actions(start: number, end: number): AdviceFrame[] {
    return this.actionProgram(start, end).frames;
  }

  actionProgram(start: number, end: number): InstructionActionProgram {
    const key = `${start}:${end}`;
    const cached = this.cacheEnabled ? this.actionCache.get(key) : undefined;
    if (cached) return cached;
    this.metrics.actionScans++;
    const source = this.input.slice(start, end);
    const trimmed = source.trim();
    const leadingWhitespace = /^\s*/u.exec(source)?.[0].length ?? 0;
    const value = parseInstructionActionProgram(trimmed, start + leadingWhitespace, this.options,
      trimmed === source ? this.fullSourceTokens(start, end) : undefined);
    if (this.cacheEnabled) this.actionCache.set(key, value);
    return value;
  }

  /** A procedural relation is established by action frames and terminology, not connector spelling. */
  proceduralBridge(range: Range, sharedNegativeOnly = false): boolean {
    if (!this.allActions) this.allActions = this.actionProgram(0, this.input.length);
    if (this.allActions.opaqueSpans?.some(span => span.start < range.start && range.end < span.end)) return true;
    const opaqueLeft = !sharedNegativeOnly && this.allActions.opaqueSpans?.find(span =>
      span.end <= range.end + 1 && Math.max(0, range.start - span.end) <= 2);
    let precedingAmount = false;
    let left: AdviceFrame | undefined, right: AdviceFrame | undefined;
    for (const action of this.allActions.frames) {
      // Full-input prepared-use ownership survives a connector between its
      // selected Time daughters; a sliced event cannot invent an extra offset.
      if (action.span.start < range.start && range.end < action.span.end &&
          action.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span && arg.span.end <= range.start) &&
          action.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span && arg.span.start >= range.end) &&
          isPreparedMedicationUse(this, action, this.allActions)) return true;
      if (opaqueLeft && action.span.end <= opaqueLeft.start && action.polarity !== AdvicePolarity.Negate &&
          definitionCanRepresentPrimaryAdministration(frameActionDefinition(action, this.options)) &&
          action.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity))
        precedingAmount = true;
      if (action.span.start < range.start && action.span.end <= range.end + 1) {
        if (!left || action.span.end > left.span.end) left = action;
      } else if (action.span.start >= range.end && (!right || action.span.start < right.span.start)) right = action;
    }
    if (opaqueLeft && !precedingAmount) {
      for (let index = 0; index < this.tokens.length && this.tokens[index].sourceStart < opaqueLeft.start; index += 1) {
        const doseEnd = unownedDoseLexicalEnd(this, this.allActions.frames, index);
        if (doseEnd !== undefined && this.tokens[doseEnd - 1].sourceEnd <= opaqueLeft.start &&
            !this.allActions.opaqueSpans?.some(span => span.start <= this.tokens[index].sourceStart &&
              this.tokens[index].sourceStart < span.end)) {
          precedingAmount = true;
          break;
        }
      }
    }
    // The selected opaque instruction has the same local display scope as a
    // procedural left daughter. It cannot turn a subsequent independently
    // quantified administration into advice about an earlier dose.
    if (opaqueLeft && right && Math.max(0, right.span.start - range.end) <= 2 &&
        (!precedingAmount || !right.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity)))
      return true;
    if (opaqueLeft && !precedingAmount) {
      const doseStart = this.tokens.findIndex(token => token.sourceStart >= range.end);
      if (doseStart >= 0 && this.tokens[doseStart].sourceStart - range.end <= 2 &&
          unownedDoseLexicalEnd(this, this.allActions.frames, doseStart) !== undefined) return true;
    }
    if (!left || Math.max(0, range.start - left.span.end) > 2) return false;
    const procedural = !sharedNegativeOnly && frameActionDefinition(left, this.options)?.procedural;
    if (right && Math.max(0, right.span.start - range.end) <= 2) return Boolean(procedural ||
      left.polarity === AdvicePolarity.Negate && right.polarity === AdvicePolarity.Negate &&
        right.polaritySource === "shared");
    if (sharedNegativeOnly || !procedural) return false;
    const doseStart = this.tokens.findIndex(token => token.sourceStart >= range.end);
    return doseStart >= 0 && this.tokens[doseStart].sourceStart - range.end <= 2 &&
      unownedDoseLexicalEnd(this, this.allActions.frames, doseStart) !== undefined;
  }

  instructionContinuation(index: number, end: number): boolean {
    const lead = this.tokens[index], first = this.tokens[index + 1];
    if (!lead || !first || !CLAUSE_LEAD_WORDS.has(lexeme(lead))) return false;
    // A complete medication amount owns this head before any advice-frame work.
    if (medicationAmountAt({ tokens: this.tokens, options: this.options }, index + 1)) return false;
    const start = first.sourceStart;
    if (parseAdditionalInstructions(this.input.slice(start, end).replace(/\s+/g, ' ').trim(), { start, end }, {
      defaultPredicate: lexeme(lead), defaultForce: AdviceForce.Instruction, allowFreeTextFallback: false
    }).some(i => i.coding?.code || i.frames.length)) return true;
    return this.actions(lead.sourceStart, end).some(frame => frame.span.start === lead.sourceStart &&
      isMedicationAdministrationAdvice(frame, this.options));
  }
}


/** A repeated administration after a single immediate dose can inherit
 * that dose across a connective or a sentence break. Both boundaries
 * require the same selected action and a complete recurring complement. */
function recurringRepeat(
  evidence: EvidenceContext, left: ProbeSummary, right: ProbeSummary,
  head: Token, recipient: Token, end: number, repeat: boolean
): Proposal | undefined {
  const action = right.clause.instructionGraph?.actions[0];
  const amount = action?.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity);
  const validHead = repeat
    ? action?.predicate.semanticClass === "repeat" && action.polarity !== AdvicePolarity.Negate &&
      action.args.every(arg => arg.role === AdviceArgumentRole.Amount || arg.role === AdviceArgumentRole.Site ||
        arg.role === AdviceArgumentRole.Theme && arg.conceptId === "product" && !arg.quantity && !arg.relation ||
        amount && (arg.role === AdviceArgumentRole.Substance && arg.relation === AdviceRelation.With ||
          (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Activity) &&
            arg.relation && !arg.quantity))
    : left.methodVerb && left.methodVerb === right.methodVerb;
  if (validHead && left.complete && left.hasDose && !left.prn && !left.hasRecurringCadence &&
      left.clause.schedule?.when?.length === 1 && left.clause.schedule.when[0] === EventTiming.Immediate &&
      right.hasRecurringCadence) {
    const continuation = evidence.probe(recipient.sourceStart, end);
    if (continuation.complete && continuation.hasRecurringCadence &&
        (continuation.hasDose || repeat && !amount) &&
        (continuation.clause.site || !action?.args.some(arg => arg.role === AdviceArgumentRole.Site))) {
      return { action: "split", rule: "regimen.recurring-repeat", priority: 910, repeatHeadEnd: head.sourceEnd,
        relation: "sequence", semanticLicense: "dose-continuation",
        evidence: [{ feature: "right.repeat-cadence", value: true, range: { start: head.sourceStart, end: head.sourceEnd } }] };
    }
  }
}

const contexts = new WeakMap<BoundaryPlan, EvidenceContext>();

/** Reuse an exact completed HPSG probe or its already selected lexical evidence.
 * The production consumer applies carry-forward after taking the state. */
export function takeBoundaryParsedState(
  plan: BoundaryPlan, start: number, end: number, text: string
) {
  return contexts.get(plan)?.takeParsedState(start, end, text);
}

/** Production boundary grammar: lexical candidates are arbitrated using typed
 * constituent ownership before final clause parsing.
 * @param input Original clinician instruction.
 * @param options Terminology and interpretation context.
 * @param experiment Optional diagnostic switches used by the comparison harness.
 */
export function planBoundaries(input: string, options?: ParseOptions, experiment: PlannerOptions = {}): BoundaryPlan {
  const rawTokens = lexInput(input, options);
  const tokens = annotateLexTokens(rawTokens);
  const metrics = { lexicalPasses: 1, dateScans: 1, actionScans: 0, clauseProbes: 0,
    siteCoordinationProbes: 0, probeCacheHits: 0,
    probedTokens: 0, candidates: 0, claimedCandidates: 0 };
  const dateSpans = findMedicationDateListSpans(input, options);
  const { claims, clockEnds, clockStarts } = recognizeStructures({ input, options, tokens, dateSpans });
  const boundarySites = candidateSites(input, tokens, options, clockEnds);
  const ordinalWeekStages = ordinalWeekStageSequence(tokens);
  let sites = withOrdinalWeekStageBoundaries(input, tokens, boundarySites, ordinalWeekStages);
  const ordinalWeekStageByToken = new Map(
    ordinalWeekStages.slice(1).map(header => [header.tokenStart, header] as const)
  );
  // The conditional grammar owns both alternative scope and a fronted
  // administration after a sentence boundary. Reuse the existing boundary scan.
  const guardLexicon = medicationConditionLexicalFeatures(options?.locale ?? inferMedicationLocale(input));
  const hasGuardBoundaryCandidate = sites.some(site => {
    if (site.kind === 'coordination') return true;
    if (site.kind !== 'punctuation' || site.surface !== ';' && site.surface !== '.') return false;
    const tail = input.slice(tokens[site.rightIndex]?.sourceStart ?? input.length);
    return guardLexicon.boundaries.frontedLead.test(tail) ||
      medicationGuardLeadLexeme(tail, false, guardLexicon)?.start === 0;
  });
  let guards: ReturnType<typeof parseMedicationGuards> | undefined;
  const guardsForInput = () => guards ??= parseMedicationGuards(input, tokens, options);
  const clinicalGuards = hasGuardBoundaryCandidate
    ? guardsForInput()
    : medicationGuardsWithMultipleDoseCandidates(sites, guardsForInput);
  const customSiteHints = buildCustomSiteHints(options?.siteCodeMap);
  const evidence = new EvidenceContext(
    input, rawTokens, tokens, options, metrics, experiment.cache !== false, customSiteHints
  );
  let withholdingBranches: Map<number, NonNullable<typeof clinicalGuards>[number]> | undefined;
  let withholdingAlternatives: Range[] | undefined;
  if (clinicalGuards) for (const guard of clinicalGuards) {
    if (!guard.alternative) continue;
    const alternative = guard.alternative;
    const actions = evidence.actions(0, input.length);
    const frame = guard.administrationStart !== undefined
      ? actions.find(action => action.span.start <= guard.administrationStart! && guard.administrationStart! < action.span.end)
      : actions.find(action => action.span.end <= guard.start &&
        /^\s*,?\s*$/u.test(input.slice(action.span.end, guard.start)));
    const definition = frame && frameActionDefinition(frame, options);
    let withholding = false;
    if (frame && isMedicationWithholdingHeadCandidate(definition, frame.polarity === AdvicePolarity.Negate)) {
      const branchStart = guard.administrationStart !== undefined ? guard.start : frame.span.start;
      const branchEnd = sites.find(site => site.start >= alternative.end &&
        (site.kind === 'hard' || site.kind === 'punctuation' && /^[.;!?]$/u.test(site.surface)))?.start ?? input.length;
      // The selected HPSG target owns this distinction: a physical HOLD object
      // cannot become a clinical dose selector merely because its action can.
      const selected = evidence.probe(branchStart, branchEnd);
      const adjunct = selected.clause.clinicalAdjuncts;
      withholding = Boolean(adjunct?.conditionTarget && adjunct.localRanges?.some(range =>
        range.start <= guard.start - branchStart && guard.start - branchStart < range.end));
      if (withholding) {
        (withholdingAlternatives ??= []).push(alternative);
        const fallback = actions.find(action => action.span.start >= alternative.end);
        const action = fallback && frameActionDefinition(fallback, options);
        if (guard.alternativeDoseStart !== undefined ||
            fallback && fallback.polarity !== AdvicePolarity.Negate &&
            (action?.primaryAdministrationHead || action?.definesDose && action.administrationMethod) &&
            !isMedicationAdministrationAdvice(fallback, options)) {
          (withholdingBranches ??= new Map()).set(branchStart, guard);
          if (branchStart > 0 && !sites.some(site => tokens[site.rightIndex]?.sourceStart === branchStart)) {
            const tokenIndex = tokens.findIndex(token => token.sourceStart === branchStart);
            if (tokenIndex >= 0) sites.push({ start: branchStart, end: branchStart,
              tokenIndex, lastTokenIndex: tokenIndex, rightIndex: tokenIndex, kind: 'adjacent-dose', surface: '' });
          }
        }
      }
    }
    if (!withholding) sites = withAlternativeBoundary(input, tokens, sites, alternative, guard.condition,
      Boolean(guard.sign.synsem.cont.clinicalAdjunct?.calendarDayCondition &&
        equalStructuredValues(guard.sign.synsem.cont.clinicalAdjunct.calendarDayCondition, guard.condition)));
  }
  if (withholdingBranches) sites.sort((left, right) => left.start - right.start || left.end - right.end);
  if (withholdingAlternatives) for (const range of withholdingAlternatives) claims.push({
    id: `withholding-alternative:${range.start}:${range.end}`, kind: 'fronted-conditional-clause', ...range,
    producer: 'hpsg.conditional-attachment', resolved: true, policy: 'no-external-split'
  });
  // A selected relation-scoped event list owns its internal commas and
  // conjunctions. Probe only seams whose immediate daughters are already
  // annotated event terms, then retain the exact HPSG evidence span.
  const eventListSites = sites.filter(site => {
    if (site.kind !== 'coordination' && site.kind !== 'comma') return false;
    const left = tokens[site.tokenIndex - 1];
    const right = tokens[site.rightIndex];
    return Boolean(left && right && hasEventTimingMeaning(left) && hasEventTimingMeaning(right));
  });
  const strongBoundary = (site: BoundarySite) =>
    site.kind === 'sequence' || site.kind === 'alternative' || site.kind === 'punctuation' ||
    site.kind === 'hard' || site.kind === 'slash';
  for (const site of eventListSites) {
    let windowStart = 0;
    let windowEnd = input.length;
    for (const boundary of sites) {
      if (!strongBoundary(boundary)) continue;
      if (boundary.end <= site.start && boundary.end > windowStart) windowStart = boundary.end;
      if (boundary.start >= site.end && boundary.start < windowEnd) windowEnd = boundary.start;
    }
    const summary = evidence.probe(windowStart, windowEnd);
    const scheduleEvidence = [
      ...(summary.clause.schedule?.evidence ?? []),
      ...summary.clause.evidence
    ];
    let ownedSpan: Range | undefined;
    for (const item of scheduleEvidence) {
      if ((item.scheduleFields?.indexOf('when') ?? -1) < 0) continue;
      ownedSpan = item.spans.find(span =>
        summary.start + span.start <= site.start && summary.start + span.end >= site.end
      );
      if (ownedSpan) break;
    }
    if (!ownedSpan) continue;
    const start = summary.start + ownedSpan.start;
    const end = summary.start + ownedSpan.end;
    if (claims.some(claim => claim.kind === 'event-timing-list' &&
        claim.start === start && claim.end === end)) continue;
    claims.push({
      id: `event-timing-list:${start}:${end}`,
      kind: 'event-timing-list',
      start,
      end,
      producer: 'hpsg.schedule.coordinated-event-list',
      resolved: true,
      policy: 'no-external-split'
    });
  }
  // A complete registered procedure or prohibited action owns its nominal
  // arguments. A numeric object inside "repeat 1 tablet after 2 hours" is
  // not an independent medication-order boundary, even when that object has
  // an explicit unit and the procedure has a typed temporal complement.
  // Ordinary dose continuations ("take 2 now, then 1 after 12 hours") have
  // no such procedural head and remain eligible for the existing split.
  {
    let frames: AdviceFrame[] | undefined;
    for (const site of sites) {
      if (site.kind !== 'adjacent-dose' && site.kind !== 'coordination') continue;
      if (!frames) {
        const program = evidence.actionProgram(0, input.length);
        frames = program.frames;
        // Each selected relative-clock expression is a single procedural
        // Time. Preserve only its own limits, leaving the owning Action,
        // any separate measured dose and the outer connectors independent.
        if (program.relativeClocks) for (const clock of program.relativeClocks.values()) {
          if (clock.times.length < 2) continue;
          claims.push({
            id: 'procedural-clock-limits:' + clock.start + ':' + clock.end,
            kind: 'procedural-argument',
            start: clock.start, end: clock.end,
            producer: 'typed.action.relative-clock',
            resolved: true, policy: 'no-external-split'
          });
        }
        // Reuse the selected reference across boundary planning and clause
        // analysis. Its qualified dose stays within the temporal relation.
        if (program.interleavedCadences) for (const [frame, cadence] of program.interleavedCadences) {
          const reference = cadence.measuredReference;
          if (!reference?.timing) continue;
          claims.push({
            id: 'measured-temporal-reference:' + frame.span.start + ':' + reference.end,
            kind: 'procedural-argument',
            start: frame.span.start, end: reference.end,
            producer: 'typed.action.measured-temporal-reference',
            resolved: true, policy: 'no-external-split'
          });
        }
      }
      // A clock or amount inside the same prohibited object's coordinated
      // nominal remains its qualifier, not a new positive dosage.
      const owner = frames.find(frame => {
        const definition = frameActionDefinition(frame, options);
        return (frame.polarity === AdvicePolarity.Negate ||
          definition?.procedural === true && definition.definesDose !== true) &&
          frame.span.start < site.start && site.start < frame.span.end &&
          // An action frame may have an opaque tail past an explicit
          // punctuation boundary. Its valence must never claim a completely
          // independent dosage across that boundary.
          !sites.some(boundary => (boundary.kind === 'hard' ||
              boundary.kind === 'punctuation' ||
              boundary.kind === 'sequence' && phaseAdjustmentAt(tokens, boundary.rightIndex)) &&
            boundary.start >= frame.span.start && boundary.end <= site.start) &&
          frame.args.some(arg => {
            if (arg.role === 'object' || arg.role === 'amount' || arg.role === 'duration') return true;
            // A selected withholding Time nominal owns its internal clock
            // choice. It cannot split the standing medication into alternatives.
            if (arg.role !== AdviceArgumentRole.Time ||
                !isMedicationWithholdingHeadCandidate(definition, frame.polarity === AdvicePolarity.Negate)) return false;
            const span = actionArgumentSpan(input, frame, arg);
            return span !== undefined && span.start <= site.start && span.end >= site.end;
          });
      });
      if (!owner) continue;
      // A procedural action graph may span a later independent order in its
      // source text; a hard delimiter is a regimen boundary, not part of
      // the procedural object's valence. Never let a broad action frame
      // claim the following independent dosage.
      const hardBoundary = sites.find(candidate =>
        candidate.start > owner.span.start && candidate.start < owner.span.end &&
        (candidate.kind === 'hard' ||
          candidate.kind === 'punctuation' && candidate.surface === ';' ||
          candidate.kind === 'sequence' && phaseAdjustmentAt(tokens, candidate.rightIndex))
      );
      const ownerEnd = Math.min(owner.span.end, hardBoundary?.start ?? owner.span.end);
      if (site.start >= ownerEnd || claims.some(claim =>
        claim.kind === 'procedural-argument' &&
        claim.start === owner.span.start && claim.end === ownerEnd
      )) continue;
      if (site.kind === 'coordination' &&
          clockEnds?.get(site.rightIndex) === undefined) {
        const selectedNominal = owner.args.some(argument => {
          if (argument.role === 'amount' || argument.role === 'duration') return false;
          const span = actionArgumentSpan(input, owner, argument);
          return span && span.start <= site.start && span.end >= site.end;
        });
        if (!selectedNominal) {
          const right = evidence.probe(tokens[site.rightIndex]?.sourceStart ?? ownerEnd, ownerEnd);
          if (!right.hasDose || right.method) continue;
        }
      }
      claims.push({
        id: 'typed-procedural-complement:' + owner.span.start + ':' + ownerEnd,
        kind: 'procedural-argument',
        start: owner.span.start, end: ownerEnd,
        producer: 'typed.action.valence',
        resolved: true, policy: 'no-external-split'
      });
    }
  }
  // An additive whole-plus-fraction dose is one typed dose daughter even though
  // its ordinary conjunction also looks like a regimen seam. Probe only after
  // the bounded lexical shape is present, and grant ownership only when the
  // selected dose evidence itself spans that seam.
  for (const site of sites) {
    if (!possibleAdditiveDoseSeam(tokens, site)) continue;
    let windowStart = tokens[site.tokenIndex - 1].sourceStart;
    // Preserve a governing administration head in this same bounded probe.
    // Removing it can make a later carrier quantity displace the active dose
    // before its typed evidence is checked for ownership of the connector.
    for (let cursor = site.tokenIndex - 2, first = Math.max(0, cursor - 7); cursor >= first; cursor--) {
      const token = tokens[cursor], lower = lexeme(token);
      if (isHard(token) || connectorKind(token) || token.kind === LexKind.Number ||
          DOSE_NUMBER_WORDS.has(lower) || DOSE_FRACTION_WORDS.has(lower)) break;
      const action = resolveMedicationInstructionAction(lower, options);
      if (!action) continue;
      if (action.definesDose) windowStart = token.sourceStart;
      break;
    }
    const followingBoundary = sites.find(candidate =>
      candidate.start > site.end && candidate.kind !== 'adjacent-dose' &&
      candidate.kind !== 'coordination'
    );
    const windowEnd = followingBoundary?.start ?? input.length;
    const probe = evidence.probe(windowStart, windowEnd);
    let doseSpan: Range | undefined;
    for (const item of probe.clause.evidence) {
      if (item.lexicalCategory !== 'dose') continue;
      doseSpan = item.spans.find(span =>
        windowStart + span.start <= site.start &&
        windowStart + span.end >= site.end
      );
      if (doseSpan) break;
    }
    if (!doseSpan) continue;
    claims.push({
      id: `numeric-quantity:${windowStart + doseSpan.start}:${windowStart + doseSpan.end}`,
      kind: 'numeric-quantity',
      start: windowStart + doseSpan.start,
      end: windowStart + doseSpan.end,
      producer: 'hpsg.lexical-category.dose',
      resolved: true,
      policy: 'no-external-split'
    });
  }
  // The same typed guard constituent used by the HPSG clinical-adjunct
  // lexical rule owns its internal Boolean connectives AND measurements.
  // Neither AND/OR nor a quantified observation inside that constituent is
  // an independent medication boundary.
  // Skip the recognizer entirely for ordinary inputs with no such boundary.
  if (clinicalGuards) for (const guard of clinicalGuards) {
    if (sites.some(site => guard.start < site.start && site.end < guard.end)) claims.push({
      id: `clinical-condition:${guard.start}:${guard.end}`,
      kind: 'clinical-condition',
      start: guard.start, end: guard.end,
      producer: 'lexical.conditional-attachment',
      resolved: true, policy: 'no-external-split'
    });
  }
  // A selected HPSG relative-event sign owns its internal coordination.
  // The same proof covers both immediate and measured shared offsets; an
  // independently stated right-hand offset remains a separate regimen.
  // Ordinary SIGs without an event seam perform no extra chart work.
  for (const site of sites) {
    if (site.kind !== 'coordination' ||
        coordinationConnectorKind(lexeme(tokens[site.tokenIndex])) !== 'conjunction' ||
        !hasEventTimingMeaning(tokens[site.tokenIndex - 1])) continue;
    let rightEndIndex = site.rightIndex;
    if (EVENT_TIMING_TOKENS[lexeme(tokens[rightEndIndex])] === EventTiming.Immediate) rightEndIndex++;
    if (MEAL_RELATION_BY_TOKEN.has(lexeme(tokens[rightEndIndex]))) rightEndIndex++;
    if (!hasEventTimingMeaning(tokens[rightEndIndex])) continue;
    const rightEnd = tokens[rightEndIndex]?.sourceEnd;
    if (rightEnd === undefined ||
        eventOffsetQuantityAt({ tokens, options }, rightEndIndex + 1)) continue;
    let offsetStart: number | undefined;
    for (let index = site.tokenIndex - 2; index >= 0; index -= 1) {
      if (EVENT_TIMING_TOKENS[lexeme(tokens[index])] === EventTiming.Immediate) {
        offsetStart = tokens[index].sourceStart;
        break;
      }
      const quantity = eventOffsetQuantityAt({ tokens, options }, index);
      if (quantity && MEAL_RELATION_BY_TOKEN.has(lexeme(tokens[quantity.next]))) {
        offsetStart = tokens[index].sourceStart;
        break;
      }
      if (tokens[index].original === ';' || tokens[index].original === '.') break;
    }
    if (offsetStart === undefined) continue;
    const probe = evidence.probe(offsetStart, rightEnd);
    const schedule = probe.clause.schedule;
    const ownership = probe.complete && (schedule?.when?.length ?? 0) >= 2 &&
      (schedule?.offset !== undefined || schedule?.offsetMin !== undefined || schedule?.offsetMax !== undefined)
      ? probe.clause.evidence.find(item =>
        item.scheduleFields?.some(field => field === 'offset' || field === 'offsetMin' || field === 'offsetMax') &&
        item.scheduleFields.indexOf('when') >= 0 &&
        item.spans.some(span => offsetStart! + span.start <= site.start && offsetStart! + span.end >= site.end))
      : undefined;
    if (!ownership) continue;
    claims.push({
      id: `event-timing-list:${offsetStart}:${rightEnd}`,
      kind: 'event-timing-list', start: offsetStart, end: rightEnd,
      producer: ownership.rule,
      resolved: true, policy: 'no-external-split'
    });
  }
  // Procedural argument structures are already composed into typed action
  // frames. A comma inside one such action (e.g. "before food, drink, ...")
  // is a nominal/list boundary, NOT permission to create another medication.
  // Only inspect cases actually containing an ambiguous comma, and reuse the
  // existing per-input action scan/cache. This preserves full-source spans.
  if (sites.some(site => site.kind === 'comma')) {
    const actionFrames = evidence.actions(0, input.length);
    for (const site of sites) {
      if (site.kind !== 'comma' ||
          explicitDoseLexicalEnd(tokens, site.rightIndex, options) !== undefined) continue;
      const internal = actionFrames.some(frame => {
        const action = frameActionDefinition(frame, options);
        // An administration frame may retain an opaque text argument while
        // HPSG licenses several complete schedule daughters within it. That
        // text is not a nominal-list constituent and cannot veto their seams.
        if (!action?.procedural || action.primaryAdministrationHead ||
            frame.span.start >= site.start || site.end >= frame.span.end) return false;
        return frame.args.some(arg =>
          arg.role !== 'amount' && arg.role !== 'duration' && arg.span &&
          arg.span.start <= site.start && arg.span.end >= site.end
        );
      });
      if (!internal) continue;
      // Ownership is local to the licensed internal comma, NOT the frame's
      // entire lexical span. A frame with an overbroad tail argument must
      // never swallow an earlier independently licensed medication OR seam.
      claims.push({
        id: 'procedural-argument:' + site.start + ':' + site.end,
        kind: 'procedural-argument',
        start: Math.max(0, site.start - 1),
        end: site.end + 1,
        producer: 'typed.action.valence',
        resolved: true,
        policy: 'no-external-split'
      });
    }
  }
  // Site ownership comes from the selected production clause sign. Probe the
  // natural clause window around a plausible site connector, then retain that
  // exact cached ParserState for boundary evidence and final clause parsing.
  // Adjacent-dose seams are not clause boundaries and therefore do not narrow
  // these windows.
  const clauseBoundarySites = sites.filter(site => site.kind !== 'adjacent-dose');
  const administrationConnectors = new Set<number>();
  for (let index = 0; index < clauseBoundarySites.length; index += 1) {
    const site = clauseBoundarySites[index];
    if (site.kind !== 'coordination' && site.kind !== 'comma') continue;
    if (administrationConnectors.has(site.start)) continue;
    if (clinicalGuards?.some(guard => guard.start < site.start && site.end < guard.end)) continue;
    const windowStart = clauseBoundarySites[index - 1]?.end ?? 0;
    let windowEnd = clauseBoundarySites[index + 1]?.start ?? input.length;
    if (!hasSiteCoordinationCue(tokens, windowStart, windowEnd, customSiteHints)) continue;
    metrics.siteCoordinationProbes++;
    let summary = evidence.probe(windowStart, windowEnd);
    let coordination = summary.siteCoordinations.find(candidate =>
      candidate.start < site.start && candidate.end > site.end
    );
    if (!coordination || coordination.start >= site.start || coordination.end <= site.end) continue;
    // "Face, neck, and arms" is one list. A later member has no governor of its
    // own, so it is only recognized together with the members before it.
    for (let next = index + 1; coordination.end === windowEnd && next < clauseBoundarySites.length; next++) {
      let last = clauseBoundarySites[next];
      if (last.kind !== 'coordination' && last.kind !== 'comma') break;
      // A serial comma and its "and" are one connector.
      const joined = clauseBoundarySites[next + 1];
      if (last.kind === 'comma' && joined?.kind === 'coordination' && !input.slice(last.end, joined.start).trim()) {
        last = joined;
        next++;
      }
      const listEnd = clauseBoundarySites[next + 1]?.start ?? input.length;
      const extended = evidence.probe(windowStart, listEnd);
      const list = extended.siteCoordinations.find(candidate =>
        candidate.start === coordination!.start && candidate.end > last.end);
      if (!list) break;
      summary = extended; coordination = list; windowEnd = listEnd;
      administrationConnectors.add(clauseBoundarySites[next].start);
    }
    // Two complete site-specific doses own their own targets. A Site list
    // composed across them would apply the last amount to both recipients.
    if (summary.hasDose && coordination.end < windowEnd && coordination.start > windowStart) {
      // A lone amount following the whole list is shared. Only open the
      // two daughter charts when the prefix can supply its own dose.
      let prefix = clauseBoundarySites[index - 1]?.rightIndex ?? 0;
      while (prefix < site.tokenIndex && tokens[prefix].sourceStart < coordination.start &&
          contextualDoseLexicalEnd(tokens, prefix, options, site.tokenIndex) === undefined) prefix++;
      if (prefix < site.tokenIndex && tokens[prefix].sourceStart < coordination.start) {
        const right = evidence.probe(site.end, windowEnd);
        if (right.complete && right.hasDose && right.hasTargets) {
          const left = evidence.probe(windowStart, site.start);
          if (left.complete && left.hasDose && left.hasTargets) continue;
        }
      }
    }
    const key = `${coordination.start}:${coordination.end}`;
    if (claims.some(claim => claim.kind === 'target-list' &&
        claim.start === coordination.start && claim.end === coordination.end)) continue;
    claims.push({
      id: `target-list:${key}`,
      kind: 'target-list',
      start: coordination.start,
      end: coordination.end,
      producer: coordination.type,
      resolved: true,
      policy: 'no-external-split'
    });
    // A complete administration ending at the next connector establishes that
    // seam at clause level. Do not build an overlapping production chart just
    // to ask whether that same connector is also internal to a SITE-NP.
    if (summary.hasHead && summary.hasSchedule) {
      const following = clauseBoundarySites[index + 1];
      if (following) administrationConnectors.add(following.start);
    }
  }
  // Existing lexical recognizers can claim an indivisible calendar exclusion
  // or fronted conditional scope BEFORE HPSG boundary arbitration. Unlike the
  // former candidate-adapter rewrite, this never merges already-decided
  // segments or discards their relation provenance.
  const calendarCue = calendarExclusionSourceCue(input, options?.locale);
  if (calendarCue) {
    const exclusion = matchCalendarExclusion(input, options, undefined, undefined, calendarCue.start, calendarCue);
    if (exclusion) claims.push({
      id: `clinical-calendar-exclusion:${exclusion.start}:${exclusion.end}`,
      kind: 'calendar-exclusion',
      start: exclusion.start, end: exclusion.end,
      producer: 'lexical.calendar-exclusion',
      resolved: true, policy: 'no-external-split'
    });
  }
  let frontedConditionalHeaders: Map<number, number> | undefined;
  const frontedGuards = clinicalGuards ?? (guardLexicon.boundaries.frontedLead.test(input) ||
    medicationGuardLeadLexeme(input, false, guardLexicon)?.start === 0 ? guardsForInput() : undefined);
  if (frontedGuards) for (const frontedGuard of frontedGuards) {
    if (frontedGuard.end >= input.length) continue;
    let clauseStart = 0;
    for (const boundary of sites) {
      if (boundary.end <= frontedGuard.start &&
          (boundary.kind === 'hard' || boundary.kind === 'punctuation' &&
            (boundary.surface === ';' || boundary.surface === '.') ||
            (boundary.kind === 'coordination' || boundary.kind === 'sequence') && frontedGuard.administrationStart !== undefined &&
              !input.slice(boundary.end, frontedGuard.start).trim())) clauseStart = boundary.end;
    }
    // A fronted conditional belongs to the following administration even if
    // an unrelated standing dosage precedes this sentence/semicolon.
    if (!input.slice(clauseStart, frontedGuard.start).trim()) {
      const comma = tokens.find(token => token.original === ',' &&
        token.sourceStart >= frontedGuard.end &&
        /^\s*$/u.test(input.slice(frontedGuard.end, token.sourceStart)));
      if (comma) {
        const closing = frontedGuard.otherwise &&
          input.slice(comma.sourceEnd, frontedGuard.otherwise.start).indexOf(';') < 0
          ? frontedGuard.otherwise.end : comma.sourceEnd;
        claims.push({
          id: `fronted-conditional-clause:${frontedGuard.start}:${closing}`,
          kind: 'fronted-conditional-clause',
          start: frontedGuard.start, end: closing,
          producer: 'lexical.conditional-attachment', resolved: true, policy: 'no-external-split'
        });
        (frontedConditionalHeaders ??= new Map()).set(frontedGuard.start, comma.index + 1);
      }
    }
  }
  // "Initially, take 2 tablets": the comma ends an adverb, not a direction.
  const opening = tokens[0] && startingDosePhraseAt(input, tokens[0].sourceStart);
  const comma = opening && tokens.find(token => token.sourceStart >= opening.end);
  if (comma?.original === ",") claims.push({ id: `starting-dose:${tokens[0].sourceStart}:${comma.sourceEnd}`,
    kind: 'fronted-conditional-clause', start: tokens[0].sourceStart, end: comma.sourceEnd,
    producer: 'lexical.starting-dose', resolved: true, policy: 'no-external-split' });
  claims.sort((a, b) => a.start - b.start || b.end - a.end || a.id.localeCompare(b.id));
  const owners = new OwnershipIndex(experiment.ownership === false ? [] : claims);
  // A fronted Time belongs to the following predicate. Only offer a
  // zero-width boundary when an earlier head can own that Time. The
  // internal connectors of a selected clock list do not break its span.
  if (sites.some(site => site.kind === 'punctuation' && !site.surface)) {
    let first = 0;
    sites = sites.filter(site => {
      if (site.kind === 'adjacent-dose' || owners.owner(site.start)) return true;
      const previous = first;
      first = site.rightIndex;
      if (site.kind !== 'punctuation' || site.surface) return true;
      for (let i = site.tokenIndex - 1; i >= previous; i--) {
        // In "for evening use" the event modifies the activity noun.
        // Leave the next measured dose to the adjacent-dose construction.
        if (resolveActionRelationSurface(lexeme(tokens[i])) === AdviceRelation.For &&
            timedMedicationActivityAt({ tokens, options }, i + 1)?.start === site.tokenIndex) return false;
        if (definitionCanRepresentPrimaryAdministration(
          resolveMedicationInstructionAction(lexeme(tokens[i]), options))) return true;
      }
      return false;
    });
  }
  const plan: BoundaryPlan = { experimental: true, segments: [], claims, decisions: [], relations: [], metrics };
  contexts.set(plan, evidence);
  let start = 0, inheritedAdministration = false;
  let selectedSiteContext: { probe: ProbeSummary; site: CanonicalSiteExpr } | undefined;
  let selectedActivityContext: Range | undefined;

  const segment = (end: number, inheritTrailingDurationFromNext = false): boolean => {
    let a = start, b = end;
    while (a < b && /\s/u.test(input[a])) a++;
    while (b > a && /\s/u.test(input[b - 1])) b--;
    if (b <= a) return false;
    // Selected daughters keep their context through retained adjuncts. Admit
    // only the final segment range, never a prefix lookup in another segment.
    if (selectedSiteContext?.probe.start === a && selectedSiteContext.probe.end <= b)
      evidence.admitInheritedSite({ start: a, end: b }, selectedSiteContext.site);
    if (selectedActivityContext?.start === a && selectedActivityContext.end <= b)
      evidence.admitInheritedAdministration({ start: a, end: b });
    const edge = plan.relations[plan.relations.length - 1];
    if (edge?.to === plan.segments.length && !edge.complementCondition &&
        edge.rule === 'regimen.disjunctive-dosage-choice')
      evidence.admitAlternativeDosage(a, plan.segments[edge.from]);
    plan.segments.push({ text: input.slice(a, b), start: a, end: b,
      inheritTrailingDurationFromNext: inheritTrailingDurationFromNext || undefined });
    return true;
  };
  const possibleQuantityDenominator = (site: BoundarySite) => site.kind === 'slash' &&
    (tokens[site.rightIndex]?.kind === LexKind.Number || Boolean(mapIntervalUnit(lexeme(tokens[site.rightIndex])))) &&
    Boolean(normalizeUnit(lexeme(tokens[site.tokenIndex - 1]), options));
  const probeBoundary = (rightIndex: number, broad = false): BoundarySite | undefined => {
    const rightStart = tokens[rightIndex]?.sourceStart ?? input.length;
    for (const site of sites) {
      // Keep a possible unit denominator inside the bounded chart probe.
      // The selected quantity constituent still decides whether its slash is owned.
      if (site.start <= rightStart || site.kind === 'adjacent-dose' || possibleQuantityDenominator(site)) continue;
      if (broad && (site.kind === 'coordination' || site.kind === 'sequence' || site.kind === 'punctuation')) continue;
      if (!owners.owner(site.start)) return site;
    }
    return undefined;
  };
  const probeEnd = (rightIndex: number, broad = false) =>
    probeBoundary(rightIndex, broad)?.start ?? input.length;
  // The registered marker admits a bounded chart probe; the selected typed
  // condition and its source ranges still have to prove the fronted scope.
  const hasFrontedGuardLead = (from: number, to: number): boolean => {
    const source = input.slice(from, to);
    const lead = medicationGuardLeadLexeme(source, false, guardLexicon);
    return Boolean(lead && /^[\s,]*$/u.test(source.slice(0, lead.start)));
  };
  const hasFrontedCondition = (full: ProbeSummary, comma: number): boolean => {
    const clinical = full.clause.clinicalAdjuncts;
    return Boolean(clinical?.condition && !clinical.conditionTarget &&
      clinical.localRanges?.some(range => full.start + range.end <= comma));
  };
  const precedingClockStart = (boundary: BoundarySite): number | undefined => {
    return clockStarts?.get(boundary.tokenIndex);
  };
  // A fronted onset and its selected dose/adjustment are one right daughter.
  // Reuse this bounded chart proof for explicit sequence and punctuation seams.
  const frontedAdministrationEnd = (
    rightStart: number, end: number, nextBoundary: BoundarySite | undefined, requireContinuation: boolean,
    allowEventTimingEllipsis = false
  ): number => {
    if (!nextBoundary) return end;
    const adjustmentBoundary = nextBoundary.kind === 'sequence' &&
      phaseAdjustmentAt(tokens, nextBoundary.rightIndex);
    if (nextBoundary.kind !== 'comma' && !adjustmentBoundary) return end;
    const prefix = evidence.probe(rightStart, end);
    if (prefix.hasHead || prefix.hasDose) {
      if (nextBoundary.kind === 'comma' && (!requireContinuation || allowEventTimingEllipsis) &&
          precedingClockStart(nextBoundary) !== undefined) {
        const administration = evidence.probe(rightStart, probeEnd(nextBoundary.rightIndex));
        if (administration.complete && administration.hasDose &&
            administration.clause.instructionGraph?.actions.some(action => action.args.some(arg =>
              arg.role === AdviceArgumentRole.Time && arg.span && administration.start + arg.span.end === prefix.end &&
              (arg.clockAlternatives?.length || arg.relation === AdviceRelation.Before ||
                arg.relation === AdviceRelation.After)))) return administration.end;
      }
      return end;
    }
    const guardLead = allowEventTimingEllipsis && !prefix.prn && !prefix.hasSchedule &&
      hasFrontedGuardLead(rightStart, end);
    if (!(prefix.prn || prefix.hasSchedule || guardLead ||
        prefix.clause.schedule?.treatmentStartOffsetDays !== undefined || prefix.clause.schedule?.phaseStartReference)) return end;
    // Only a selected relative onset governs a following adjustment. A complete
    // event/course daughter before THEN keeps its own bound and cannot borrow
    // the adjustment's dose merely to license the preceding coordination.
    if (adjustmentBoundary && !prefix.relativeAdministrationInterval &&
        prefix.clause.schedule?.treatmentStartOffsetDays === undefined &&
        !prefix.clause.schedule?.phaseStartReference) return end;
    const administrationEnd = probeEnd(nextBoundary.rightIndex);
    const full = evidence.probe(rightStart, administrationEnd);
    // A fronted PRN or typed condition can qualify an omitted event dose
    // without changing one into the other.
    const guarded = prefix.prn || guardLead && hasFrontedCondition(full, end);
    const timedEllipsis = allowEventTimingEllipsis && guarded && !full.hasDose && !full.method &&
      full.hasOffset && Boolean(full.clause.schedule?.when?.length);
    return full.complete && (full.hasDose || timedEllipsis) &&
      (!(requireContinuation || adjustmentBoundary) || guarded || full.clause.regimenAdjustment ||
        hasContinuingRelativePhase(full.clause, full.relativeAdministrationInterval)) ? administrationEnd : end;
  };
  const hasUnit = (a: number, b: number) => tokens.some((t, i) => i >= a && t.sourceStart < b && Boolean(normalizeUnit(lexeme(t), options)));
  const keep = (rule: string, priority: number, feature: string, value: string | boolean): Proposal =>
    ({ action: 'keep', rule, priority, evidence: [{ feature, value }] });

  const quantifiedAdministrationHead = (index: number): boolean => {
    const token = tokens[index];
    if (!token || !medicationAmountAt({ tokens, options }, index + 1)) return false;
    const action = resolveMedicationInstructionAction(lexeme(token), options);
    return Boolean(action?.primaryAdministrationHead || action?.definesDose && action.administrationMethod);
  };

  /** A juxtaposed independent administration is first visible at its numeric
   * dose candidate. Keep a leading indication, site or weekday complement
   * with the dose it qualifies. Only two complete administrations can split. */
  const adjacentAdministrationHead = (
    candidate: BoundarySite,
    hasPriorDose: boolean
  ): { site: BoundarySite; left: ProbeSummary; right: ProbeSummary; end: number } | undefined => {
    if (candidate.kind !== 'adjacent-dose' || !hasPriorDose) return undefined;
    const end = probeEnd(candidate.rightIndex);
    // A site and its distributive marker can occupy several lexical
    // positions. A preceding measured amount closes the search interval.
    for (let tokenIndex = candidate.tokenIndex - 1; tokenIndex >= 0; tokenIndex--) {
      if (explicitDoseLexicalEnd(tokens, tokenIndex, options) !== undefined) break;
      const head = tokens[tokenIndex];
      if (!head || head.sourceStart <= start || /[.,;:!?]/u.test(head.original) ||
          connectorKind(head)) break;
      const seam = head.sourceStart;
      if (owners.owner(seam)) continue;
      const word = lexeme(head);
      // Nominate possible constituent starts before parsing another prefix.
      // The ordinary complete left/right probes still decide the ownership.
      if (!actionPhraseSpan(word, options, tokens, tokenIndex, candidate.rightIndex, false) &&
          !hasSiteCoordinationLead(head, customSiteHints) &&
          !resolveBodySiteAnatomyDefinition(normalizeBodySiteKey(word), options?.siteCodeMap) &&
          !getDayOfWeekMeaning(head)?.length &&
          !INSTRUCTION_NOMINAL_ARTICLES.has(word) && !EVERY_INTERVAL_TOKENS_DATA.has(word) &&
          !PRN_STANDALONE_REASON_LEADS.has(word) && !isExplicitPrnClauseLead(tokens, tokenIndex) &&
          !hasFrontedGuardLead(seam, end)) continue;
      const left = evidence.probe(start, seam);
      if (!left.complete || !left.hasDose) continue;
      const indicated = hasFrontedPrnDose(left);
      const scheduled = left.hasSchedule && (left.hasTargets || left.clause.schedule?.dayOfWeek?.length);
      // A postposed need still belongs to the preceding dose. Allow a
      // second selected Method to introduce its own scheduled site dose.
      const prescribed = left.prn && left.method &&
        definitionCanRepresentPrimaryAdministration(resolveMedicationInstructionAction(lexeme(head), options));
      if (!scheduled && !indicated && !prescribed) continue;
      const right = evidence.probe(seam, end);
      if (!right.complete || !right.hasDose) continue;
      const separateSiteDose = prescribed && right.method && right.hasTargets && right.hasSchedule &&
        left.clause.dose?.unit && right.clause.dose?.unit && left.clause.dose.unit !== right.clause.dose.unit;
      const targetsDiffer = left.hasTargets && right.hasTargets &&
        (left.targets.length !== right.targets.length ||
          left.targets.some(target => right.targets.indexOf(target) < 0));
      const weekdayComplement = left.clause.schedule?.dayOfWeek?.length &&
        right.clause.schedule?.timingReference === 'previous-weekday-complement';
      if (!separateSiteDose && !(indicated && hasFrontedPrnDose(right)) &&
          !(scheduled && right.hasSchedule && (targetsDiffer || weekdayComplement))) continue;
      return {
        site: {
          ...candidate,
          start: seam,
          end: seam,
          tokenIndex,
          lastTokenIndex: tokenIndex,
          rightIndex: tokenIndex,
          surface: ''
        },
        left,
        right,
        end
      };
    }
    return undefined;
  };

  let seenDoseCandidate = false;
  let purposeStart = 0;
  let doseScanStart = start;
  let doseScanIndex = 0;
  for (const candidateSite of sites) {
    if (doseScanStart !== start) {
      doseScanStart = start;
      while (purposeStart < tokens.length && tokens[purposeStart].sourceStart < start) purposeStart++;
      seenDoseCandidate = false;
      while (doseScanIndex < tokens.length && tokens[doseScanIndex].sourceStart < start) doseScanIndex++;
    }
    while (doseScanIndex < candidateSite.tokenIndex) {
      if (tokens[doseScanIndex].sourceStart >= start &&
          explicitDoseLexicalEnd(tokens, doseScanIndex, options) !== undefined) {
        seenDoseCandidate = true;
      }
      doseScanIndex++;
    }
    const hadPriorDoseCandidate = seenDoseCandidate;
    // A complete product-purpose nominal can close an administration
    // immediately before a separately measured site dose. Its noun is
    // also a possible imperative, so require both selected daughters.
    let purpose: (typeof tokens)[number] | undefined;
    if (candidateSite.kind === 'adjacent-dose' && hadPriorDoseCandidate) {
      for (let index = purposeStart; index < candidateSite.rightIndex; index++) {
        const token = tokens[index];
        if (token.sourceEnd >= candidateSite.start) break;
        if (resolveActionRelationSurface(lexeme(token)) !== AdviceRelation.For) continue;
        const nominal = timedMedicationActivityAt({ tokens, options, limit: candidateSite.rightIndex }, index + 1);
        if (nominal?.product && nominal.end === candidateSite.rightIndex) {
          purpose = token;
          break;
        }
      }
    }
    const adjacentHead = !purpose && candidateSite.start >= start && !withholdingBranches?.has(candidateSite.start)
      ? adjacentAdministrationHead(candidateSite, hadPriorDoseCandidate)
      : undefined;
    if (candidateSite.kind === 'adjacent-dose') seenDoseCandidate = true;
    const site = adjacentHead?.site ?? candidateSite;
    if (site.start < start) continue;
    metrics.candidates++;
    const proposals: Proposal[] = [];
    let inheritedActivityProbe: ProbeSummary | undefined;
    let inheritedSiteProbe: { probe: ProbeSummary; site: CanonicalSiteExpr } | undefined;
    const selectedLeftActivity = selectedActivityContext && selectedActivityContext.end <= site.start
      ? true : undefined;
    const selectedLeftSite = selectedSiteContext && selectedSiteContext.probe.start >= start &&
      !input.slice(start, selectedSiteContext.probe.start).trim() ? selectedSiteContext.site : undefined;
    // A branch with cached daughters replaces this default reading.
    let readSideProbes = () => {
      const end = probeBoundary(site.rightIndex)?.start ?? input.length;
      const rightStart = tokens[site.rightIndex]?.sourceStart ?? input.length;
      return { end, rightStart,
        left: () => evidence.probe(start, site.start, selectedLeftActivity, selectedLeftSite),
        right: () => evidence.probe(rightStart, end) };
    };
    // One elliptical-side reading serves every connector: the daughter
    // names only "right"/"left" and borrows the selected left anatomy.
    let checkedSide = false;
    const sidedDaughter = (): ProbeSummary | undefined => {
      if (checkedSide) return inheritedSiteProbe?.probe;
      checkedSide = true;
      const { end, rightStart, left: probeLeft, right: probeRight } = readSideProbes();
      let sideIndex = -1;
      for (let cursor = site.rightIndex; cursor < tokens.length && tokens[cursor].sourceStart < end; cursor++) {
        if (!LATERAL_MODIFIER_WORDS.has(lexeme(tokens[cursor])) ||
            ellipticalSideAt({ tokens, options, dateSpans: [] }, cursor) !== 'side') continue;
        sideIndex = cursor;
        break;
      }
      if (sideIndex < 0) return undefined;
      const right = probeRight();
      const selectedSite = right.clause.site;
      if (selectedSite?.coding || selectedSite?.i18n || right.method || !(right.hasDose || right.hasSchedule)) return undefined;
      const left = probeLeft();
      const anatomy = left.clause.site;
      if (!left.complete || !(left.hasDose || left.hasSchedule) || !anatomy) return undefined;
      const uncodedHead = !anatomy.coding ? uncodedLateralSiteHead(anatomy, options?.siteCodeMap) : undefined;
      if (!anatomy.coding?.code && !uncodedHead) return undefined;
      const contextual = evidence.probe(rightStart, end, undefined, anatomy);
      const target = contextual.clause.site;
      // A configured daughter can supply a local name or coding. Compare it
      // with the actual expansion of this side, not a second stock lookup.
      const side = BODY_SITE_LATERALITIES.find(entry => entry.textPrefix === lexeme(tokens[sideIndex]));
      const expanded = side && lateralBodySiteDefinition(anatomy, side.code, options?.siteCodeMap);
      if (!contextual.complete || !(contextual.hasDose || contextual.hasSchedule) || !target ||
          !(expanded && target.text === expanded.text && target.text !== anatomy.text &&
            target.coding?.code === expanded.coding?.code && target.coding?.system === expanded.coding?.system) &&
          !(!uncodedHead && target.coding?.code && target.coding.code !== anatomy.coding?.code)) return undefined;
      inheritedSiteProbe = { probe: contextual, site: anatomy };
      return contextual;
    };
    const rejected: RejectedConstruction[] | undefined = experiment.trace ? [] : undefined;
    const ordinalWeekStage = site.kind === 'sequence'
      ? ordinalWeekStageByToken.get(site.rightIndex)
      : undefined;
    if (ordinalWeekStage) {
      proposals.push({
        action: 'split',
        rule: 'regimen.ordinal-week-stage',
        priority: 920,
        relation: 'sequence',
        evidence: [
          { feature: 'right.stage.ordinal', value: ordinalWeekStage.ordinal,
            range: { start: ordinalWeekStage.start, end: ordinalWeekStage.end } },
          { feature: 'right.stage.openEnded', value: ordinalWeekStage.openEnded }
        ]
      });
    }
    const owner = owners.owner(site.start);
    const withholdingBranch = withholdingBranches?.get(tokens[site.rightIndex]?.sourceStart ?? site.start);
    if (withholdingBranch && (site.kind === 'punctuation' || site.kind === 'adjacent-dose')) {
      const left = evidence.probe(start, site.start);
      if (left.hasDose && (left.method || left.hasTargets) ||
          left.hasSchedule && (left.method || left.hasDose || inheritedAdministration)) {
        proposals.push({ action: 'split', rule: 'regimen.independent-withholding-branch',
          priority: 730, relation: 'independent', semanticLicense: 'withholding-target', evidence: [
            { feature: 'right.selected-withholding-consequent', value: true }
          ] });
      }
    } else if (owner) {
      metrics.claimedCandidates++;
      proposals.push({ action: 'keep', rule: 'structure.no-external-split', priority: 1000, evidence: [
        { feature: 'owner.id', value: owner.id, range: { start: owner.start, end: owner.end } },
        { feature: 'owner.producer', value: owner.producer }, { feature: 'owner.resolved', value: owner.resolved }
      ] });
    } else if (site.kind === 'punctuation') {
      // A sentence/semicolon mark is an independent instruction boundary ONLY when the
      // succeeding constituent is a complete independent administration:
      // a dose, guarded timing or a separately scheduled primary action.
      const rightStart = tokens[site.rightIndex]?.sourceStart ?? input.length;
      if ((site.surface === ';' || site.surface === '.' || !site.surface) && rightStart < input.length) {
        const followingCourse = followingCourseDurationHeaderAt(tokens, site.rightIndex);
        // The comma after a fronted duration is internal to that adjunct;
        // probe the administration after it, not just the isolated header.
        const leadingGuard = frontedGuards?.find(guard => guard.start === rightStart);
        const frontedAdministration = leadingGuard?.administrationStart === undefined ? undefined
          : tokens.find(token => token.sourceStart === leadingGuard.administrationStart);
        const conditionalHeadEnd = frontedAdministration?.index ?? frontedConditionalHeaders?.get(rightStart);
        const rightIndex = conditionalHeadEnd ?? followingCourse?.tokenEnd ?? site.rightIndex;
        const nextBoundary = probeBoundary(rightIndex);
        const rightEnd = frontedAdministrationEnd(rightStart, nextBoundary?.start ?? input.length, nextBoundary, true);
        const head = tokens[site.rightIndex];
        const recipient = tokens[site.rightIndex + 1];
        if (recipient && recipient.sourceStart < rightEnd &&
            resolveMedicationInstructionAction(lexeme(head), options)?.semanticClass === "repeat") {
          const left = evidence.probe(start, site.start,
            selectedActivityContext && selectedActivityContext.end <= site.start ? true : undefined);
          const right = evidence.probe(rightStart, rightEnd);
          const proposal = recurringRepeat(evidence, left, right, head, recipient, rightEnd, true);
          if (proposal) proposals.push(proposal);
        }
        // An explicit administration with its own measured dose can also
        // stand alone without a schedule. A procedure mentioning a quantity
        // (e.g. re-priming with two sprays) does not establish that head.
        const rightHasTiming = tokens.some((token, index) =>
          index >= site.rightIndex && token.sourceStart < rightEnd &&
          (hasEventTimingMeaning(token) ||
            hasTimingAbbreviationMeaning(token) ||
            token.kind === LexKind.TimeLike ||
            clockEnds?.get(index) !== undefined ||
            mapFrequencyAdverb(lexeme(token)) !== undefined ||
            FREQUENCY_SIMPLE_WORDS[lexeme(token)] !== undefined ||
            RELATIVE_INTERVAL_TRAILING_RELATIONS.has(lexeme(token)) ||
            resolveActionRelationSurface(lexeme(token)) !== undefined)
        );
        // A daughter naming only a side has no head of its own, yet its dose
        // is a separate administration of the borrowed anatomy.
        readSideProbes = () => ({ end: rightEnd, rightStart,
          left: () => evidence.probe(start, site.start, selectedLeftActivity, selectedLeftSite),
          right: () => evidence.probe(rightStart, rightEnd) });
        if (sidedDaughter()?.hasDose)
          proposals.push({ action: 'split', rule: 'regimen.punctuated-side', priority: 250, relation: 'independent',
            evidence: [{ feature: 'right.ellipticalSide', value: true }] });
        const adjustment = phaseAdjustmentAt(tokens, site.rightIndex);
        const conditionalAdministration = frontedGuards?.find(guard =>
          guard.start >= rightStart && guard.end <= rightEnd);
        const selectedGuardedAdministration = conditionalAdministration?.administrationStart !== undefined &&
          conditionalAdministration.administrationStart < rightEnd;
        const independentHead = !rightHasTiming && quantifiedAdministrationHead(rightIndex);
        // A separately timed primary procedure can omit the quantity.
        // Its own selected Method must agree with the lexical head.
        const timedHead = rightHasTiming && resolveMedicationInstructionAction(lexeme(head), options);
        const possibleProcedure = timedHead && definitionCanRepresentPrimaryAdministration(timedHead);
        if ((rightHasTiming || adjustment || conditionalAdministration || independentHead) &&
            (selectedGuardedAdministration || possibleProcedure || hasUnit(site.rightIndex, rightEnd))) {
          const right = evidence.probe(rightStart, rightEnd);
          const rightAdjunct = hasAdministrationAdjunct(right.clause);
          const scheduledProcedure = possibleProcedure && !right.hasDose && right.method &&
            (!timedHead.supportVerb || right.hasTargets) &&
            (right.hasClocks || right.hasRecurringCadence ||
              right.hasTargets && right.clause.schedule?.when?.length) &&
            (right.methodVerb ? resolveMedicationInstructionAction(right.methodVerb, options)
              : resolveMedicationInstructionActionForMethod(right.clause.method, options)) === timedHead;
          if (right.complete && (right.hasHead || rightAdjunct) &&
              (right.hasDose || scheduledProcedure || selectedGuardedAdministration && right.method && right.hasSchedule && right.clause.clinicalAdjuncts?.condition) &&
              (right.hasSchedule || right.clause.clinicalAdjuncts?.condition || rightAdjunct || right.method)) {
            // Preparation is not a preceding medication administration:
            // "Shake bottle. Take 5 mL BID" remains one dosed instruction.
            // Reuse the bounded typed clause probe only after a complete RHS
            // is established; ordinary one-dose input never incurs this work.
            // An already selected Activity ellipsis remains an administration
            // until this boundary, so it can close before a new explicit head.
            const left = evidence.probe(start, site.start,
              selectedActivityContext && selectedActivityContext.end <= site.start
                ? true : undefined);
            const establishedLeft =
              left.hasDose && (left.method || left.hasTargets) ||
              left.hasSchedule && (left.method || left.hasDose || inheritedAdministration);
            // The isolated right probe cannot see which dose governs its
            // measured hydration. Keep an explicitly medication-relative
            // fluid instruction with the preceding proved administration.
            const rightActions = right.clause.instructionGraph?.actions;
            const hydration = rightActions?.length === 1 ? rightActions[0] : undefined;
            // A repeated Method can refine the original administration
            // ("Take one tablet daily. Take at 08:00.").
            const sameMethod = scheduledProcedure && left.method && (left.methodVerb
              ? resolveMedicationInstructionAction(left.methodVerb, options)
              : resolveMedicationInstructionActionForMethod(left.clause.method, options)) === timedHead;
            if (establishedLeft && !sameMethod && !(hydration && isSupplementalHydrationInstruction(hydration, true) &&
                hydration.args.some(argument => argument.role === AdviceArgumentRole.Activity &&
                  argument.conceptId === 'medication-administration' &&
                  relationHasGrammarFeature(argument.relation ?? hydration.relation, 'activityFallback')))) {
              const phaseChange = followingCourse || right.clause.regimenAdjustment ||
                hasContinuingRelativePhase(right.clause, right.relativeAdministrationInterval);
              proposals.push({ action: 'split', rule: phaseChange
                  ? 'regimen.fronted-course-continuation' : 'regimen.separate-administration',
                priority: 720, relation: phaseChange ? 'sequence' : (rightAdjunct || right.clause.schedule?.timingReference) && !right.method ? 'coordination' : 'independent',
                semanticLicense: phaseChange || (rightAdjunct || right.clause.schedule?.timingReference) && !right.method ? 'dose-continuation' : undefined,
                evidence: [
                  { feature: 'left.established-administration', value: true },
                  { feature: right.hasDose ? 'right.complete-dosed-administration' :
                    scheduledProcedure ? 'right.scheduled-procedure' : 'right.guarded-timed-administration', value: true }
                ] });
            }
          }
        }
      }
      proposals.push(keep('boundary.punctuation-is-not-a-regimen', 0, 'punctuation', site.surface));
    } else if (site.kind === 'hard' || site.kind === 'slash') {
      const right = tokens[site.rightIndex];
      let denominatorOwner: 'maximum' | 'clinical-quantity' | undefined;
      if (possibleQuantityDenominator(site)) {
        // A spaced denominator belongs to its selected typed quantity sign.
        // Reuse the cached evidence for this ambiguous unit/slash/number shape;
        // an unrelated slash still separates independent regimens.
        const end = probeEnd(site.rightIndex);
        const probe = evidence.probe(start, end);
        const hasTimeDenominator = probe.clause.clinicalQuantity?.denominators.some(term => term.dimension === 'time');
        for (const item of probe.clause.evidence) {
          const maximum = (item.scheduleFields?.indexOf('maxDosePerPeriod') ?? -1) >= 0 ||
            (item.scheduleFields?.indexOf('maxDosePerAdministration') ?? -1) >= 0 ||
            item.rule === 'hpsg.lex.instruction.maximumPerDaypart';
          const clinicalQuantity = item.lexicalCategory === 'dose' && (hasTimeDenominator ||
            (item.scheduleFields?.indexOf('frequency') ?? -1) >= 0 &&
            (item.scheduleFields?.indexOf('period') ?? -1) >= 0 &&
            (item.scheduleFields?.indexOf('periodUnit') ?? -1) >= 0);
          if ((maximum || clinicalQuantity) && item.spans.some(span =>
              probe.start + span.start <= site.start && probe.start + span.end >= site.end)) {
            denominatorOwner = maximum ? 'maximum' : 'clinical-quantity';
            break;
          }
        }
      }
      if (denominatorOwner) proposals.push(keep(
        denominatorOwner === 'maximum' ? 'structure.maximum-dose-period' : 'structure.clinical-quantity-period', 900,
        denominatorOwner === 'maximum' ? 'maximum-constituent.owns-slash' : 'clinical-quantity.owns-slash', true));
      else if (site.kind === 'hard' || right && (right.kind === LexKind.Number ||
          CLAUSE_LEAD_WORDS.has(lexeme(right)) || explicitDoseLexicalEnd(tokens, site.rightIndex, options) !== undefined)) {
        proposals.push({ action: 'split', rule: 'boundary.explicit-delimiter', priority: 200, relation: 'independent',
          evidence: [{ feature: 'delimiter', value: site.surface }] });
      }
    } else {
      const nextBoundary = adjacentHead ? undefined : probeBoundary(site.rightIndex);
      let end = adjacentHead?.end ?? nextBoundary?.start ?? input.length;
      const rightStart = tokens[site.rightIndex]?.sourceStart ?? input.length;
      const priorTiming = tokens.some((t, index) => {
        if (t.sourceStart < start || t.sourceEnd > site.start) return false;
        if (hasEventTimingMeaning(t) || hasTimingAbbreviationMeaning(t) || t.kind === LexKind.TimeLike) return true;
        const end = clockEnds?.get(index);
        return end !== undefined && tokens[end - 1].sourceEnd <= site.start;
      });
      const canProbe = site.kind !== 'adjacent-dose' || Boolean(adjacentHead) ||
        hadPriorDoseCandidate && priorTiming || !!purpose;
      // Retain the selected negative action group before probing a daughter
      // without its inherited polarity as an independent medication choice.
      let procedural = (site.kind === 'comma' || site.kind === 'coordination') &&
        evidence.proceduralBridge(site, site.kind === 'coordination');
      // A Time immediately before a separate measured Method can start
      // the right administration. Require that administration to own the
      // fronted clock and that the left dose or procedure is complete.
      if (site.kind === 'comma') {
        const relation = resolveActionRelationSurface(lexeme(tokens[site.rightIndex]));
        if (relation === AdviceRelation.Before || relation === AdviceRelation.After) {
          const afterClock = clockEnds?.get(site.rightIndex + 1);
          const head = afterClock === undefined ? undefined :
            tokens[afterClock]?.original === ',' ? afterClock + 1 : afterClock;
          if (afterClock !== undefined && head !== undefined && quantifiedAdministrationHead(head)) {
            const right = evidence.probe(rightStart, probeEnd(head));
            if (right.complete && right.method && right.hasDose &&
                right.clause.instructionGraph?.actions.some(action => action.args.some(arg =>
                  arg.role === AdviceArgumentRole.Time && arg.relation === relation &&
                  arg.span && right.start + arg.span.end === tokens[afterClock - 1].sourceEnd))) {
              const left = evidence.probe(start, site.start);
              if (left.complete && left.method && (left.hasDose || left.hasSchedule && left.hasTargets)) {
                procedural = false;
                proposals.push({ action: 'split', rule: 'regimen.separate-administration',
                  priority: 720, relation: 'independent',
                  evidence: [{ feature: 'right.fronted-clock-on-measured-dose', value: true }] });
              }
            }
          }
        }
      }
      if (procedural && site.kind === 'comma' && quantifiedAdministrationHead(site.rightIndex)) {
        // A preparation followed by its own selected use is complete. Its
        // procedural bridge cannot attach another independently dosed head.
        const prefix = evidence.probe(start, site.start);
        if (prefix.complete && prefix.method && instructionGraphPreparationOwnsDose(prefix.clause, options))
          procedural = false;
      }
      if (procedural) proposals.push(keep('regimen.procedural-coordination', 900, 'actionFrames.bridge', true));

      if (!procedural && canProbe && rightStart < end) {
        // A synthetic onset seam cannot hide the schedule belonging to a
        // coordinated or sequential dose. Extend only when cached typed daughters
        // show an unscheduled amount followed by a schedule with no independent head.
        if ((site.kind === 'coordination' || site.kind === 'sequence') && nextBoundary?.kind === 'sequence' &&
            !nextBoundary.surface &&
            TREATMENT_PERIOD_START_LEADS.has(lexeme(tokens[nextBoundary.rightIndex])) &&
            treatmentRelativePeriodStartAt(tokens, nextBoundary.rightIndex)) {
          const prefix = evidence.probe(rightStart, end);
          if (canReceivePostposedOnset(prefix)) {
            const onsetEnd = probeEnd(nextBoundary.rightIndex);
            const onset = evidence.probe(nextBoundary.start, onsetEnd);
            if ((onset.hasSchedule || onset.clause.schedule?.treatmentStartOffsetDays !== undefined ||
                onset.clause.schedule?.phaseStartReference) && !onset.hasDose && !onset.method) end = onsetEnd;
          }
        }
        if ((site.kind === 'sequence' || site.kind === 'comma' || site.kind === 'coordination') &&
            !(site.kind === 'coordination' && nextBoundary?.kind === 'comma' &&
              precedingClockStart(site) !== undefined && !evidence.probe(start, site.start).method))
          end = frontedAdministrationEnd(rightStart, end, nextBoundary, site.kind !== 'sequence',
            site.kind === 'coordination' && semanticConnectorKind(site) === 'conjunction');
        // A prepared dose and its following administration form one right
        // daughter. The ordinary short probe stops at their internal connector;
        // extend by that one constituent only when selected HPSG ownership
        // confirms that the preparation still owns the administered amount.
        if (site.kind === 'sequence' && nextBoundary?.surface &&
            (nextBoundary.kind === 'sequence' || nextBoundary.kind === 'coordination' &&
              semanticConnectorKind(nextBoundary) === 'conjunction')) {
          const prefix = evidence.probe(rightStart, end);
          if (prefix.hasDose && !prefix.hasSchedule && !prefix.method &&
              prefix.clause.instructionGraph?.primaryOwnership?.dose) {
            const administrationEnd = probeEnd(nextBoundary.rightIndex);
            const full = evidence.probe(rightStart, administrationEnd);
            if (full.complete && full.method && instructionGraphPreparationOwnsDose(full.clause, options)) {
              // An untimed prepared successor still has its own dose and head
              // after a complete administration; its cadence stays unspecified.
              const left = full.hasSchedule ? undefined : evidence.probe(start, site.start);
              if (full.hasSchedule || left?.complete && left.method) end = administrationEnd;
            }
          }
        }
        const rightUnit = hasUnit(site.rightIndex, end);
        const targetCue = (from: number, to: number) => {
          const ownedTarget = claims.some(claim => claim.kind === 'target-list' &&
            claim.start < to && claim.end > from);
          if (ownedTarget) return true;
          const inRange = tokens.filter(token => token.sourceStart >= from && token.sourceEnd <= to);
          if (inRange.some(token => SITE_ANCHORS.has(lexeme(token)))) return true;
          const firstMeaningful = inRange.find(token => !/[.,;:!?]/u.test(token.original));
          const firstLexeme = lexeme(firstMeaningful);
          return LATERAL_MODIFIER_WORDS.has(firstLexeme) || SITE_MULTIPLICITY_WORDS.has(firstLexeme);
        };
        // Lazy typed evidence lets each construction reject on cheap facts before running HPSG.
        // No negative vocabulary guess can suppress a licensed grammatical construction.
        let leftValue: ProbeSummary | undefined = selectedLeftActivity || selectedLeftSite ? undefined : adjacentHead?.left;
        let rightValue: ProbeSummary | undefined = adjacentHead?.right;
        readSideProbes = () => ({ end, rightStart,
          left: () => leftValue ??= evidence.probe(start, site.start, selectedLeftActivity, selectedLeftSite),
          right: () => rightValue ??= evidence.probe(rightStart, end) });
        let actionValue: AdviceFrame[] | undefined;
        const rightActions = () => actionValue ?? (actionValue = evidence.actions(rightStart, end));
        // Following a single immediate administration, a Repeat or a
        // repeated administration head can select a recurring daughter.
        // A single elapsed delay remains part of its procedural action.
        if (priorTiming && (site.kind === "comma" || site.kind === "sequence" ||
            site.kind === "coordination" && semanticConnectorKind(site) === "conjunction")) {
          const head = tokens[site.rightIndex];
          const definition = resolveMedicationInstructionAction(lexeme(head), options);
          const repeat = definition?.semanticClass === "repeat";
          const recipient = tokens[site.rightIndex + 1];
          const repeatedHead = !rightUnit && site.kind === "sequence" && recipient?.kind === LexKind.Number &&
            definitionCanRepresentPrimaryAdministration(definition);
          if ((repeat || repeatedHead) && recipient && recipient.sourceStart < end) {
            const left = leftValue ??= evidence.probe(start, site.start, selectedLeftActivity, selectedLeftSite);
            const right = rightValue ??= evidence.probe(rightStart, end);
            const proposal = recurringRepeat(evidence, left, right, head, recipient, end, repeat);
            if (proposal) proposals.push(proposal);
          }
        }
        const sourceOnset = site.kind === 'sequence' && !site.surface &&
          TREATMENT_PERIOD_START_LEADS.has(lexeme(tokens[site.rightIndex]))
          ? treatmentRelativePeriodStartAt(tokens, site.rightIndex) : undefined;
        if (sourceOnset) {
          const left = leftValue ?? (leftValue = evidence.probe(start, site.start, selectedLeftActivity, selectedLeftSite));
          const right = rightValue ?? (rightValue = evidence.probe(rightStart, end));
          // A postposed onset completes the same dose, retaining any local
          // runtime or delay. An independent head or established recurrence/
          // bound keeps its phase construction; punctuation stays explicit.
          if (canReceivePostposedOnset(left) && !right.hasDose && !right.method) {
            proposals.push(keep('regimen.onset-adjunct-of-unscheduled-dose', 950,
              'right.schedule-modifies-left-dose', true));
          }
        }
        // A measured procedural companion may supply the standalone dose
        // fallback. Across a local action sequence, keep the selected whole
        // clause when its actual administration is the later daughter.
        if (site.kind === 'sequence' || site.kind === 'coordination' &&
            semanticConnectorKind(site) === 'conjunction') {
          const left = leftValue ?? (leftValue = evidence.probe(start, site.start, selectedLeftActivity, selectedLeftSite));
          const graph = left.clause.instructionGraph;
          const owner = graph && canReceivePostposedOnset(left)
            ? primaryDoseAmountOwner(graph, left.clause, options) : undefined;
          // A measured amount may be a standalone dose until an explicit
          // administration supplies its own amount. Let the whole sign
          // decide only for an untimed measurement with no independent use.
          const unscheduledPreparation = owner && !left.method && !left.hasSchedule && !left.prn &&
            (owner.action.predicate.semanticClass === "measure" || owner.action.predicate.semanticClass === "transfer") &&
            !owner.action.args.some(argument => argument.role === AdviceArgumentRole.Time);
          if (owner && (unscheduledPreparation || amountSharesMeasuredAccompaniment(owner.action, owner.argument)) &&
              evidence.proceduralBridge(site)) {
            const right = rightValue ?? (rightValue = evidence.probe(rightStart, end));
            if (right.hasDose) {
              const full = evidence.probe(start, end);
              const primary = full.clause.instructionGraph?.primaryAdministrationSpan;
              if (full.complete && full.hasDose && primary && full.start + primary.start >= rightStart) {
                proposals.push(keep('regimen.procedural-preparation', 900,
                  'whole.selected-administration-after-procedure', true));
              }
            }
          }
        }
        if (site.kind === 'sequence' && phaseAdjustmentAt(tokens, site.rightIndex)) {
          const prefix = leftValue ?? (leftValue = evidence.probe(start, site.start, selectedLeftActivity, selectedLeftSite));
          if (!prefix.hasHead && !prefix.hasDose &&
              (prefix.relativeAdministrationInterval || prefix.clause.schedule?.administrationOffsetMinutes !== undefined)) {
            const right = rightValue ?? (rightValue = evidence.probe(rightStart, end));
            if (right.clause.regimenAdjustment) {
              const full = evidence.probe(start, end);
              if (full.complete && full.hasDose && full.clause.regimenAdjustment)
                proposals.push(keep('regimen.fronted-adjustment-interval', 850, 'whole.selected-phase-adjustment', true));
            }
          }
        }
        proposals.push(...grammaticalProposals({
          site,
          connectorKind: semanticConnectorKind(site),
          inheritedAdministration, explicitRightUnit: rightUnit,
          get rightOpensNumber() {
            const kind = tokens[site.rightIndex]?.kind;
            return kind === LexKind.Number || kind === LexKind.NumberRange ||
              DOSE_NUMBER_WORDS.has(lexeme(tokens[site.rightIndex])) &&
              explicitDoseLexicalEnd(tokens, site.rightIndex, options) !== undefined;
          },
          get rightOpensClock() {
            return parseClockToken(tokens[site.rightIndex], tokens[site.rightIndex + 1])?.tokens.length === 2;
          },
          productPurpose: purpose ? { start: purpose.sourceStart, end: tokens[site.rightIndex - 1].sourceEnd } : undefined,
          leftDateSpan: claims.some(c => c.kind === 'calendar-date-list' && c.start >= start && c.end <= site.start),
          rightDateSpan: claims.some(c => c.kind === 'calendar-date-list' && c.start >= rightStart && c.end <= end),
          leftTargetCue: targetCue(start, site.start),
          rightTargetCue: targetCue(rightStart, end),
          get left() { return leftValue ?? (leftValue = evidence.probe(start, site.start, selectedLeftActivity, selectedLeftSite)); },
          get right() {
            // A split clock loses its original governor when the right daughter
            // is probed alone. Pass that context only from a selected left clock
            // at this disjunction. A complete measured amount keeps its unit.
            // Reuse the Activity ellipsis handoff to the selected segment.
            if (!rightValue && !rightUnit && site.kind === 'coordination' &&
                semanticConnectorKind(site) === 'disjunction' &&
                tokens[site.rightIndex]?.kind === LexKind.Number && clockEnds?.has(site.rightIndex)) {
              const left = leftValue ?? (leftValue = evidence.probe(start, site.start, selectedLeftActivity, selectedLeftSite));
              if (left.complete && (left.hasDose || inheritedAdministration) && left.hasClocks &&
                  left.clause.schedule?.evidence?.some(item => (item.scheduleFields?.indexOf('timeOfDay') ?? -1) >= 0 &&
                    item.spans.some(span => left.start + span.end === left.end))) {
                const contextual = evidence.probe(rightStart, end, true);
                if (contextual.complete && contextual.hasClocks && !contextual.hasDose && !contextual.method) {
                  inheritedActivityProbe = contextual;
                  return rightValue = contextual;
                }
              }
            }
            const right = rightValue ?? (rightValue = evidence.probe(rightStart, end));
            if (site.kind === 'comma' || site.kind === 'coordination' && semanticConnectorKind(site) === 'conjunction') {
              const contextual = sidedDaughter();
              if (contextual) return rightValue = contextual;
            }
            if ((right.complete && right.hasSchedule) || right.hasDose || right.method ||
                site.kind !== 'coordination' || semanticConnectorKind(site) !== 'disjunction') return right;
            const left = leftValue ?? (leftValue = evidence.probe(start, site.start, selectedLeftActivity, selectedLeftSite));
            if (!left.complete || !left.hasDose || !left.hasSchedule) return right;
            // The whole selected administration must already own this Activity.
            // Its elliptical daughter gains a governor, never a synthetic dose
            // or action. Standalone undosed Activity fragments keep their guard.
            const whole = evidence.probe(start, end);
            const activities = whole.clause.schedule?.activityTiming;
            if (!whole.complete || !activities?.length) return right;
            const contextual = evidence.probe(rightStart, end, true);
            const localActivities = contextual.clause.schedule?.activityTiming;
            if (contextual.complete && !contextual.hasDose && !contextual.method &&
                localActivities?.length && localActivities.every(activity =>
                  activities.some(selected => equalStructuredValues(selected, activity)))) {
              inheritedActivityProbe = contextual;
              return rightValue = contextual;
            }
            return right;
          },
          get rightRepeatsAdministration() {
            const right = rightValue ??= evidence.probe(rightStart, end);
            const action = right.methodVerb
              ? resolveMedicationInstructionAction(right.methodVerb, options)
              : resolveMedicationInstructionActionForMethod(right.clause.method, options);
            return isRepeatedAdministrationAction(action);
          },
          get rightHasProcedure() {
            // A registered administration head (inhale, nebulize, take, etc.)
            // is an ACTION too, but is NOT a nondose procedure. Marking any
            // action as procedural suppressed legitimate independently dosed
            // "inhale 2 puffs OR nebulize 2.5 mg" alternatives.
            return rightActions().some((frame) => {
              const definition = frameActionDefinition(frame, options);
              if (definition?.procedural !== true || definition.definesDose === true) return false;
              const right = rightValue ??= evidence.probe(rightStart, end);
              const primary = right.clause.instructionGraph?.primaryAdministrationSpan;
              if (!right.method || !right.hasSchedule || !primary) return true;
              // Selected conditional advice following the administration does
              // not turn that scheduled daughter into a procedural instruction.
              const frameStart = frame.span.start - right.start;
              const frameEnd = frame.span.end - right.start;
              return !right.clause.instructionScopes?.some(scope =>
                (scope.kind === 'if' || scope.kind === 'unless') &&
                scope.span.start >= primary.end && scope.target.start >= primary.end &&
                scope.target.start <= frameStart && scope.target.end >= frameEnd);
            });
          },
          get rightAfterFirstAdministration() { return rightActions().some(a =>
            a.args.some(isFirstAdministrationReference)); }
        }, rejected));
        // A complete offset choice owns its internal OR even after earlier
        // clocks or meals have already supplied a viable left schedule.
        if (proposals.some(p => p.rule === 'regimen.disjunctive-event-timing') &&
            MEAL_RELATION_BY_TOKEN.has(lexeme(tokens[site.tokenIndex - 1]))) {
          const whole = evidence.probe(start, end);
          if (whole.complete && whole.clause.schedule?.evidence?.some(item =>
              item.scheduleFields && item.scheduleFields.indexOf('eventAlternatives') >= 0 &&
              item.spans.some(span => whole.start + span.start < site.start && whole.start + span.end > site.end)))
            proposals.push(keep('regimen.measured-event-choice', 896, 'whole.measured-event-choice', true));
        }
      }

      if (site.kind === 'comma' && !procedural) {
        const right = tokens[site.rightIndex];
        const following = tokens[site.rightIndex + 1];
        const clockStart = precedingClockStart(site);
        if (clockEnds?.get(site.rightIndex) !== undefined) {
          proposals.push(keep('structure.clock-continuation', 500, 'right.type', 'clock'));
        } else if (right?.kind === LexKind.Number || right?.kind === LexKind.NumberRange) {
          // A typed route alone modifies the following quantity; it is not an
          // independent administration before this comma. The prefix probe is
          // shared with the grammatical proposals above.
          const prefix = evidence.probe(start, site.start);
          const guardLead = inheritedAdministration && !prefix.hasHead && !prefix.hasDose &&
            !prefix.prn && !prefix.hasSchedule && hasFrontedGuardLead(start, site.start);
          const inheritedFronted = inheritedAdministration && !prefix.hasHead && !prefix.hasDose &&
            (prefix.hasSchedule || prefix.prn || guardLead);
          // A fronted Activity can qualify its first explicit dose. Its prefix
          // alone is not an administration; require the whole HPSG constituent.
          const activityCandidate = !prefix.hasDose && !prefix.method && !prefix.hasTargets &&
            Boolean(prefix.clause.schedule?.activityTiming?.length || prefix.clause.patientInstruction) &&
            explicitDoseLexicalEnd(tokens, site.rightIndex, options) !== undefined;
          const fronted = inheritedFronted || activityCandidate ? evidence.probe(start, end) : undefined;
          const ownsFrontedActivity = activityCandidate && fronted?.clause.schedule?.activityTiming?.length &&
            fronted.clause.schedule.evidence?.some(item => item.scheduleFields && item.scheduleFields.indexOf('activityTiming') >= 0 &&
              item.spans.some(span => span.start < site.start - start && span.end <= site.start - start));
          const guarded = prefix.prn || Boolean(guardLead && fronted && hasFrontedCondition(fronted, site.start));
          if (fronted?.complete && (inheritedFronted || ownsFrontedActivity) && (!guardLead || guarded) &&
              (fronted.hasDose || guarded && fronted.hasOffset && Boolean(fronted.clause.schedule?.when?.length))) {
            proposals.push(keep('regimen.fronted-adjunct', 850, 'whole.completeWithFrontedAdjunct', true));
          } else if (prefix.complete && prefix.clause.route && !prefix.hasHead && !prefix.hasSchedule && !prefix.prn) {
            proposals.push(keep('structure.route-complement', 500, 'left.typed-route-only', true));
          } else {
            // A dose can be followed by its rate or a relative event complement.
            // Keep the relative event's internal coordination in the existing
            // bounded probe; the complete whole must retain the same dose.
            const relative = eventOffsetQuantityAt({ tokens, options }, site.rightIndex);
            const complementEnd = relative && MEAL_RELATION_BY_TOKEN.has(lexeme(tokens[relative.next]))
              ? Math.max(end, probeEnd(site.rightIndex, true)) : end;
            const suffix = (prefix.method || prefix.clause.route) && (prefix.clause.dose?.value !== undefined || prefix.clause.dose?.range)
              ? evidence.probe(right.sourceStart, complementEnd) : undefined;
            const full = suffix && !suffix.clause.dose && !suffix.method && !suffix.prn
              ? evidence.probe(start, complementEnd) : undefined;
            const sameDose = full?.complete &&
              full.clause.dose?.value === prefix.clause.dose?.value &&
              full.clause.dose?.range?.low === prefix.clause.dose?.range?.low &&
              full.clause.dose?.range?.high === prefix.clause.dose?.range?.high &&
              full.clause.dose?.unit === prefix.clause.dose?.unit;
            const rate = sameDose && full.clause.clinicalQuantity?.representation === "rate-quantity";
            const event = sameDose && suffix?.complete &&
              hasEventScheduleAnchor(suffix.clause.schedule) && hasEventScheduleAnchor(full.clause.schedule);
            if (rate || event) {
              proposals.push(keep(rate ? 'regimen.comma-dose-rate' : 'regimen.comma-event-complement',
                500, rate ? 'whole.typed-dose-and-rate' : 'whole.typed-dose-and-event', true));
            } else proposals.push({ action: 'split', rule: 'regimen.comma-numeric-head', priority: 300, relation: 'independent',
              evidence: [{ feature: 'right.lexicalType', value: right.kind }] });
          }
        } else if (LATERAL_MODIFIER_WORDS.has(lexeme(right)) && following?.kind !== LexKind.Number) {
          proposals.push(keep('structure.site-continuation', 500, 'right.type', 'lateral-modifier'));
        } else if (right && (CLAUSE_LEAD_WORDS.has(lexeme(right)) || clockStart !== undefined && quantifiedAdministrationHead(site.rightIndex))) {
          const broadEnd = probeEnd(site.rightIndex, true);
          if (evidence.instructionContinuation(site.rightIndex, broadEnd)) {
            proposals.push(keep('regimen.instruction-continuation', 500, 'right.type', 'instruction'));
          } else {
            const prefix = evidence.probe(start, site.start);
            const fronted = !prefix.hasHead && (prefix.prn || prefix.hasSchedule ||
              prefix.clause.schedule?.treatmentStartOffsetDays !== undefined || prefix.clause.schedule?.phaseStartReference);
            // A fronted adjunct belongs to its complete administration, even
            // when a later phase makes the broad one-clause probe incomplete.
            const bareClock = clockStart === prefix.start;
            const endsWithClock = clockStart !== undefined;
            const bounded = fronted || endsWithClock ? evidence.probe(start, probeEnd(site.rightIndex)) : undefined;
            let full = bounded?.complete && bounded.hasHead ? bounded : evidence.probe(start, broadEnd);
            if (fronted && !full.complete) {
              // A registered procedural alternative can leave the broad chart
              // incomplete. Its already complete administration still owns
              // this fronted comma; the later advice keeps its ordinary scope.
              const alternative = guardLexicon.boundaries.alternative.exec(input.slice(right.sourceStart, broadEnd));
              if (alternative) {
                const administration = evidence.probe(start, right.sourceStart + alternative.index);
                if (administration.complete && administration.hasDose) full = administration;
              }
            }
            // An isolated registered phrase can be advice-only. Its complete
            // administration must own that exact prefix as an activity or choice.
            const schedule = full.clause.schedule;
            const doseAfterPrefix = full.method && full.hasDose && prefix.complete && !prefix.method && !prefix.hasDose;
            const frontedActivity = doseAfterPrefix && schedule?.activityTiming?.length &&
              schedule.evidence?.some(item => item.scheduleFields && item.scheduleFields.indexOf('activityTiming') >= 0 &&
                item.spans.some(span => full.start + span.start === prefix.start && full.start + span.end === prefix.end));
            const frontedChoice = doseAfterPrefix && (schedule?.eventAlternatives?.length ?? 0) > 1 &&
              prefix.clause.additionalInstructions?.length === 1 &&
              prefix.clause.additionalInstructions[0].frames?.length === 0 &&
              schedule?.evidence?.some(item => item.scheduleFields && item.scheduleFields.indexOf('eventAlternatives') >= 0 &&
                item.spans.some(span => full.start + span.start === prefix.start && full.start + span.end === prefix.end));
            const relativeClock = endsWithClock && full.hasDose && full.clause.instructionGraph?.actions.some(action =>
              action.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span &&
                (arg.clockAlternatives?.length || arg.relation === AdviceRelation.Before ||
                  arg.relation === AdviceRelation.After) && full.start + arg.span.end === prefix.end));
            if (full.complete && full.hasHead &&
                (fronted || relativeClock || bareClock && full.hasClocks && full.hasDose ||
                  frontedActivity || frontedChoice || full.conditionStarts.some(offset => offset < site.start))) {
              proposals.push(keep('regimen.fronted-adjunct', 850, 'whole.completeWithFrontedAdjunct', true));
            } else proposals.push({ action: 'split', rule: 'regimen.comma-administration-head', priority: 250, relation: 'independent',
              evidence: [{ feature: 'right.headLexeme', value: lexeme(right) }] });
          }
        }
      }
    }
    const decision = arbitrate(site, proposals);
    if (experiment.trace) { decision.rejectedRules = rejected; plan.decisions.push(decision); }
    if (decision.selected.action === 'split') {
      const connectorEnd = decision.selected.repeatHeadEnd ?? site.end;
      const hasPredecessor = segment(
        site.start,
        decision.selected.inheritFollowingDuration === true
      );
      selectedSiteContext = undefined;
      selectedActivityContext = undefined;
      if (hasPredecessor) {
        // Comma, period and sequence members borrow anatomy the same way.
        if (!inheritedSiteProbe && semanticConnectorKind(site) !== 'disjunction') sidedDaughter();
        if (inheritedSiteProbe) selectedSiteContext = inheritedSiteProbe;
        if (inheritedActivityProbe && decision.selected.semanticLicense === 'event-timing-ellipsis') {
          selectedActivityContext = inheritedActivityProbe;
        }
        plan.relations.push({ from: plan.segments.length - 1, to: plan.segments.length,
          kind: decision.selected.relation ?? 'independent', rule: decision.selected.rule,
          semanticLicense: decision.selected.semanticLicense,
          // A comma acquires conjunction meaning only after its typed
          // construction licenses a coordinated administration relation.
          connectorKind: site.kind === 'comma' && decision.selected.relation === 'coordination'
            ? 'conjunction' : semanticConnectorKind(site),
          ...(decision.selected.repeatHeadEnd !== undefined ? { repeatsAdministration: true as const } : {}),
          ...(site.complementCondition ? { complementCondition: site.complementCondition } : {}),
          ...(site.complementDayConstant ? { complementDayConstant: true } : {}),
          range: { start: site.start, end: connectorEnd } });
      }
      start = connectorEnd;
      inheritedAdministration = hasPredecessor && decision.selected.relation !== 'independent';
    }
  }
  segment(input.length);
  plan.relations = plan.relations.filter(relation =>
    relation.from >= 0 && relation.from < plan.segments.length &&
    relation.to >= 0 && relation.to < plan.segments.length
  );
  return plan;
}

/** Return the segment view of the production boundary plan. */
export function parseSigSegments(input: string, options?: ParseOptions): HpsgSigSegment[] {
  return planBoundaries(input, options).segments;
}

/** The public parse pipelines use the production planner directly. */
export { planBoundaries as createBoundaryPlan };
