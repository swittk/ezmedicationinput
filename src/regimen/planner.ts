import { hasEventScheduleAnchor } from "../hpsg/schedule-recurrence";
import { intrinsicActionDirective } from "../hpsg/action-binding";
import { parseInstructionActionProgram, definitionCanRepresentPrimaryAdministration, type InstructionActionProgram } from "../instruction-action-parser";
import { equalStructuredValues } from "../stable-structure";
import { inferMedicationLocale } from "../locale-detection";
import { lexInput } from '../lexer/lex';
import { actionArgumentSpan, calendarExclusionSourceCue, matchCalendarExclusion } from '../hpsg/rules/condition-rules';
import { medicationConditionLexicalFeatures, medicationGuardLeadLexeme } from '../medication-condition';
import { parseMedicationGuards } from '../hpsg/constructions';
import { findMedicationDateListSpans } from '../date-interpretation';
import {
  annotateLexTokens,
  getDayOfWeekMeaning,
  getEventTimingMeaning,
  hasEventTimingMeaning,
  hasSiteMeaningCandidate,
  hasTimingAbbreviationMeaning
} from '../lexer/meaning';
import { LexKind, type LexToken } from '../lexer/token-types';
import { EVENT_TIMING_TOKENS } from '../maps';
import { maximumCountLeadAt, maximumDosePerPeriodAt, medicationAmountAt, parseClockToken } from '../hpsg/rule-context';
import { explicitDoseLexicalEnd, phaseAdjustmentAt } from '../hpsg/rules/core-rules';
import { unownedDoseLexicalEnd } from '../hpsg/procedural-context';
import {
  ordinalWeekStageSequence, followingCourseDurationHeaderAt, eventOffsetQuantityAt,
  treatmentRelativePeriodStartAt, recognizeCycles, maximumOccurrenceAt
} from '../hpsg/rules/timing-rules';
import { normalizeUnit } from '../unit-lexicon';
import { FREQUENCY_SIMPLE_WORDS, mapFrequencyAdverb, mapIntervalUnit } from '../hpsg/timing-lexicon';
import { ACTION_DISCOURSE_CONNECTORS, ACTION_COORDINATION_CONNECTORS, ACTION_SEQUENCE_MARKERS, CLAUSE_LEAD_WORDS,
  DOSE_ADDITIVE_QUANTITY_CONNECTORS, DOSE_FRACTION_ARTICLES, MEAL_RELATION_BY_TOKEN,
  DOSE_FRACTION_DENOMINATOR_WORDS, DOSE_FRACTION_WORDS, DOSE_NUMBER_WORDS,
  HARD_SEGMENT_BOUNDARY_TOKENS, RANGE_CONNECTORS, isClockListSeparator, sequenceConnectorEnd, parseClockAt,
  TREATMENT_PERIOD_START_LEADS, RELATIVE_INTERVAL_TRAILING_RELATIONS,
  LATERAL_MODIFIER_WORDS, SITE_ANCHORS, SITE_MULTIPLICITY_WORDS,
  coordinationConnectorKind } from '../hpsg/lexical-classes';
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, EventTiming, type ParseOptions, type CanonicalSiteExpr, type CanonicalSigClause, type AdviceFrame, type MedicationCondition } from '../types';
import type { ParserState, Token } from '../parser-state';
import { buildCustomSiteHints, parseClauseState, findUnparsedTokenGroups } from '../parser';
import type { HpsgSigSegment } from '../hpsg/segmenter';
import type { BoundaryPlan, BoundarySite, CoordinationConnectorKind, PlannerOptions, PlannerMetrics, PlanningInput, Proposal, ProbeSummary, Range, StructuralClaim } from '../hpsg/signature';
import { frameActionDefinition, isMedicationAdministrationAdvice, instructionGraphPreparationOwnsDose,
  isSupplementalHydrationInstruction } from '../instruction-graph';
import { primaryDoseAmountOwner, amountSharesMeasuredAccompaniment } from '../instruction-graph-ownership';
import { getMedicationInstructionAction, resolveMedicationInstructionAction, isMedicationWithholdingHeadCandidate,
  isRepeatedAdministrationAction, resolveMedicationInstructionActionForMethod } from '../instruction-action-terminology';
import { isFirstAdministrationReference, isMedicationDosageFormConcept } from '../instruction-concept-terminology';
import { relationHasGrammarFeature, resolveActionRelationSurface } from '../relation-terminology';
import { selectAdditionalInstructionFromFrames } from '../advice';
import { grammaticalProposals, arbitrate, hasAdministrationAdjunct, canReceivePostposedOnset, hasContinuingRelativePhase } from './grammar';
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
function recognizeStructures(context: PlanningInput): { claims: StructuralClaim[]; clockEnds?: ReadonlyMap<number, number> } {
  const { input, options, tokens } = context;
  const claims: StructuralClaim[] = [];
  let clockEnds: Map<number, number> | undefined;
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
      if (end !== undefined) (clockEnds ??= new Map()).set(index, end);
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
  return { claims, clockEnds };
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
  const whole = tokens[site.tokenIndex - 1];
  if (!whole || !(whole.kind === LexKind.Number || DOSE_NUMBER_WORDS.has(lexeme(whole)))) return false;
  let cursor = site.rightIndex;
  if (DOSE_FRACTION_ARTICLES.has(lexeme(tokens[cursor]))) cursor += 1;
  const fraction = tokens[cursor];
  if (!fraction) return false;
  if (DOSE_FRACTION_WORDS.has(lexeme(fraction))) return true;
  const numerator = fraction.kind === LexKind.Number || DOSE_NUMBER_WORDS.has(lexeme(fraction));
  return numerator && DOSE_FRACTION_DENOMINATOR_WORDS.has(lexeme(tokens[cursor + 1]));
}

/** Lexical seams are candidates, never decisions. Owned structures can veto every seam kind. */
function candidateSites(input: string, tokens: Token[], options: ParseOptions | undefined, clockEnds: ReadonlyMap<number, number> | undefined): BoundarySite[] {
  const sites: BoundarySite[] = [];
  const maximumContext = { tokens, options };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    // The existing maximum constituent owns its qualifier, amount and period.
    // Its internal numerals cannot introduce independent administrations.
    const maximumHead = maximumCountLeadAt(maximumContext, i);
    const maximum = maximumHead && (maximumDosePerPeriodAt(maximumContext, i, maximumHead) ??
      maximumOccurrenceAt(maximumContext, i, maximumHead));
    if (maximum) { i = maximum.headStart + maximum.tokens.length - 1; continue; }
    // A registered clock suffix is internal to its clock daughter. Its
    // punctuation cannot hide the next amount or absorb its coordinator.
    const clock = clockEnds?.get(i);
    if (clock !== undefined) { i = clock - 1; continue; }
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
    if (adjacent && previous?.original.length === 1 && RANGE_CONNECTORS.has(lexeme(previous)) &&
        (clockEnds?.get(i - 2) === i - 1 || clockEnds?.get(i - 3) === i - 1)) {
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
  sites: readonly BoundarySite[]
): BoundarySite[] {
  const headers = ordinalWeekStageSequence(tokens);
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
  return tokens.some(token => token.sourceStart >= start && token.sourceEnd <= end && (
    hasSiteMeaningCandidate(token) ||
    customSiteHints?.has(lexeme(token)) ||
    SITE_ANCHORS.has(lexeme(token)) ||
    LATERAL_MODIFIER_WORDS.has(lexeme(token)) ||
    SITE_MULTIPLICITY_WORDS.has(lexeme(token))
  ));
}

/** Per-input cache: no global results, no mutation of parser state, no cross-option reuse. */
class EvidenceContext {
  private readonly cache = new Map<string, ProbeSummary>();
  /** Reuse completed HPSG probes when their entire input is the final segment.
   * The caller may take a state only once, after boundary planning finishes. */
  private readonly parsedStates = new Map<string, ParserState>();
  private inheritedAdministrationRanges?: Map<string, true | Readonly<CanonicalSigClause>>;
  private inheritedSiteRanges?: Map<string, CanonicalSiteExpr>;
  private readonly actionCache = new Map<string, InstructionActionProgram>();
  private allActions?: InstructionActionProgram;
  constructor(readonly input: string, private readonly rawTokens: LexToken[],
    readonly tokens: Token[], readonly options: ParseOptions | undefined,
    readonly metrics: PlannerMetrics, readonly cacheEnabled: boolean,
    private readonly customSiteHints?: Set<string>) {}

  probe(start: number, end: number, inheritedAdministration?: true | Readonly<CanonicalSigClause>, inheritedSite?: CanonicalSiteExpr): ProbeSummary {
    while (start < end && /\s/u.test(this.input[start])) start++;
    while (end > start && /[\s,;]/u.test(this.input[end - 1])) end--;
    const sourceKey = `${start}:${end}`;
    const key = inheritedSite ? sourceKey + ":site:" + inheritedSite.coding?.code
      : inheritedAdministration ? sourceKey + ":administration" +
        (inheritedAdministration === true ? "" : ":" + inheritedAdministration.dose?.unit) : sourceKey;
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
      selectedEventConstituents: state.selectedEventConstituents,
      selectedConditions: state.selectedInstructionConditions,
      conditionStarts: [
        ...(state.selectedInstructionConditions ?? []).map(condition => condition.sourceStart + start),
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
    if (state.temporalValence) summary.temporalValence = state.temporalValence;
    if (this.cacheEnabled) this.cache.set(key, summary);
    return summary;
  }

  /** Only the selected ellipsis may pass its contextual probe to the consumer. */
  admitInheritedAdministration(probe: Range, antecedent: true | Readonly<CanonicalSigClause> = true): void {
    (this.inheritedAdministrationRanges ?? (this.inheritedAdministrationRanges = new Map()))
      .set(probe.start + ":" + probe.end, antecedent);
  }

  admitInheritedSite(probe: Range, site: CanonicalSiteExpr): void {
    (this.inheritedSiteRanges ?? (this.inheritedSiteRanges = new Map())).set(probe.start + ":" + probe.end, site);
  }

  takeParsedState(start: number, end: number, text: string): ParserState | undefined {
    const sourceKey = start + ":" + end;
    let inheritedAdministration = this.inheritedAdministrationRanges?.get(sourceKey);
    let inheritedSite = this.inheritedSiteRanges?.get(sourceKey);
    if (!inheritedSite && this.inheritedSiteRanges || !inheritedAdministration && this.inheritedAdministrationRanges) {
      // A selected daughter probe may end before terminal punctuation that the
      // final source segment retains. Only that unchanged boundary can reuse its
      // admitted context; never extend it across another authored constituent.
      let contextEnd = end;
      while (contextEnd > start && /[\s.,;:!?]/u.test(this.input[contextEnd - 1])) {
        const contextKey = start + ":" + --contextEnd;
        inheritedSite ??= this.inheritedSiteRanges?.get(contextKey);
        inheritedAdministration ??= this.inheritedAdministrationRanges?.get(contextKey);
        if ((!this.inheritedSiteRanges || inheritedSite) &&
            (!this.inheritedAdministrationRanges || inheritedAdministration)) break;
      }
    }
    const key = inheritedSite ? sourceKey + ":site:" + inheritedSite.coding?.code
      : inheritedAdministration ? sourceKey + ":administration" +
        (inheritedAdministration === true ? "" : ":" + inheritedAdministration.dose?.unit) : sourceKey;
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
    let left: AdviceFrame | undefined, right: AdviceFrame | undefined, negative: AdviceFrame | undefined;
    for (const action of this.allActions.frames) {
      if (opaqueLeft && action.span.end <= opaqueLeft.start && action.polarity !== AdvicePolarity.Negate &&
          definitionCanRepresentPrimaryAdministration(frameActionDefinition(action, this.options)) &&
          action.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity))
        precedingAmount = true;
      if (action.span.start < range.start && action.span.end <= range.end + 1) {
        if (!left || action.span.end > left.span.end) left = action;
        if (action.polarity === AdvicePolarity.Negate &&
            (!negative || negative.span.start < action.span.start)) negative = action;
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
    if (right && Math.max(0, right.span.start - range.end) <= 2) {
      if (procedural || left.polarity === AdvicePolarity.Negate && right.polarity === AdvicePolarity.Negate &&
          right.polaritySource === "shared") return true;
      if (sharedNegativeOnly && negative && right.args.some(argument =>
          argument.role === AdviceArgumentRole.Amount && argument.quantity)) {
        // Intrinsic action candidates do not carry another head's polarity.
        // The actual selected mother must own both endpoint occurrences before
        // its measured warning daughter can prevent a medication-choice split.
        // A Without complement needs its actual governing action in the
        // selected mother; probing the complement alone loses that scope.
        const governor = intrinsicActionDirective(negative)?.complementRelation === AdviceRelation.Without
          ? this.allActions.frames.find(frame => frame.span.end === negative.span.start) : undefined;
        const selected = this.probe(governor?.span.start ?? negative.span.start, right.span.end);
        const actions = selected.clause.instructionGraph?.actions ?? [];
        const owns = (source: AdviceFrame) => actions.find(action =>
          action.predicate.lemma === source.predicate.lemma &&
          selected.start + action.span.start === source.span.start &&
          selected.start + action.span.end === source.span.end);
        const selectedLeft = owns(left), selectedRight = owns(right);
        return (!governor || Boolean(owns(governor))) && selectedLeft?.polarity === AdvicePolarity.Negate &&
          selectedRight?.polarity === AdvicePolarity.Negate && selectedRight?.polaritySource === "shared";
      }
      return false;
    }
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
    const program = this.allActions ??= this.actionProgram(0, this.input.length);
    const frames = program.frames.filter(frame => lead.sourceStart <= frame.span.start && frame.span.end <= end);
    const selected = selectAdditionalInstructionFromFrames(this.input.slice(start, end), frames);
    const reference = selected.frames.find(frame => frame.span.start === lead.sourceStart &&
      frame.polarity !== AdvicePolarity.Negate && frame.args.some(argument =>
        (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
        isMedicationDosageFormConcept(argument.conceptId)));
    if (reference) {
      const right = this.probe(lead.sourceStart, end);
      const method = resolveMedicationInstructionActionForMethod(right.clause.method, this.options);
      // A selected reference with its own clock and cadence is another
      // administration; the ordinary comma-head boundary owns that decision.
      if (right.hasClocks && right.hasRecurringCadence && method &&
          frameActionDefinition(reference, this.options)?.code === method.code &&
          reference.args.some(argument => argument.role === AdviceArgumentRole.Time &&
            argument.normalized !== undefined && right.clocks.indexOf(argument.normalized) >= 0)) return false;
    }
    return Boolean(selected.coding?.code || selected.frames.length);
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
  const { claims, clockEnds } = recognizeStructures({ input, options, tokens, dateSpans });
  let sites = withOrdinalWeekStageBoundaries(
    input,
    tokens,
    candidateSites(input, tokens, options, clockEnds)
  );
  const ordinalWeekStageByToken = new Map(
    ordinalWeekStageSequence(tokens).slice(1).map(header => [header.tokenStart, header] as const)
  );
  // The conditional grammar owns both alternative scope and a fronted
  // administration after a sentence boundary. Reuse the existing boundary scan.
  const guardLexicon = medicationConditionLexicalFeatures(options?.locale ?? inferMedicationLocale(input));
  const hasGuardBoundaryCandidate = sites.some(site => {
    if (site.kind === 'coordination') return true;
    if (site.kind === 'comma') {
      const alternative = guardLexicon.boundaries.alternative.exec(input.slice(site.start));
      // Lexical admission only: the cached whole HPSG target below must still
      // select this alternative before it can own the surrounding commas.
      if (alternative?.index === 0) return true;
    }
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
      // The actual first branch ends at this lexical alternative marker.
      // A later positive branch cannot replace the withholding target proof.
      const branchEnd = alternative.start;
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
  // A selected event phrase owns its internal coordination. Lexical candidates
  // only bound the cached chart probe; the selected temporal valence supplies
  // the exact phrase extent for nominal lists and measured alternatives alike.
  const eventListSites = sites.filter(site => {
    if (site.kind !== 'coordination' && site.kind !== 'comma') return false;
    const left = tokens[site.tokenIndex - 1];
    const right = tokens[site.rightIndex];
    return Boolean(left && right &&
      (hasEventTimingMeaning(left) || MEAL_RELATION_BY_TOKEN.has(lexeme(left))) &&
      (hasEventTimingMeaning(right) || MEAL_RELATION_BY_TOKEN.has(lexeme(right)) ||
        eventOffsetQuantityAt({ tokens, options }, site.rightIndex)));
  });
  const strongBoundary = (site: BoundarySite) =>
    site.kind === 'sequence' || site.kind === 'alternative' || site.kind === 'punctuation' ||
    site.kind === 'hard' || site.kind === 'slash';
  for (const site of eventListSites) {
    let windowStart = 0;
    let windowEnd = input.length;
    for (const boundary of sites) {
      // A following lexical Amount starts another possible daughter. Keep it
      // outside this event-list probe; the normal boundary construction still
      // decides whether that amount is an independent administration.
      if (boundary.kind === 'adjacent-dose' && boundary.start >= site.end) {
        if (boundary.start < windowEnd) windowEnd = boundary.start;
        continue;
      }
      // A sequence marker can join a preparation to its consuming head.
      // The containing clause selects that dependency before its event list
      // can be assigned an owner; punctuation still bounds this one probe.
      if (!strongBoundary(boundary) || boundary.kind === 'sequence') continue;
      if (boundary.end <= site.start && boundary.end > windowStart) windowStart = boundary.end;
      if (boundary.start >= site.end && boundary.start < windowEnd) windowEnd = boundary.start;
    }
    const summary = evidence.probe(windowStart, windowEnd);
    const anchors = summary.temporalValence?.eventAnchors;
    const ownsSeam = (range: Range | undefined) => Boolean(range &&
      summary.start + range.start <= site.start && summary.start + range.end >= site.end);
    // A shared nominal can close this daughter inside a wider event choice.
    // Retain that selected extent before considering its enclosing phrase.
    const ownedSpan = anchors?.find(anchor => ownsSeam(anchor.sourceRange))?.sourceRange ??
      (site.kind === 'comma' || semanticConnectorKind(site) === 'conjunction'
        ? anchors?.find(anchor => ownsSeam(anchor.phraseRange))?.phraseRange : undefined);
    if (!ownedSpan) continue;
    const start = summary.start + ownedSpan.start;
    const end = summary.start + ownedSpan.end;
    // A proposed shared prefix cannot hide the right daughter's own selected
    // postfix measure or Immediate nominal. Lexical candidates only admit
    // the bounded probe; its complete selected event extent decides ownership.
    const followingIndex = tokens.findIndex(token => token.sourceStart >= end);
    const selectedLocalFollowing = followingIndex >= 0 && anchors?.some(anchor =>
      anchor.selectedScope === "procedure" &&
      summary.start + anchor.sourceRange.start === tokens[followingIndex].sourceStart);
    if (!selectedLocalFollowing && followingIndex >= 0 && tokens[followingIndex].sourceStart < windowEnd &&
        (eventOffsetQuantityAt({ tokens, options }, followingIndex) ||
          getEventTimingMeaning(tokens[followingIndex]) === EventTiming.Immediate)) {
      const right = evidence.probe(tokens[site.rightIndex].sourceStart, windowEnd);
      if (right.temporalValence?.eventAnchors?.some(anchor => {
        const range = anchor.phraseRange ?? anchor.sourceRange;
        return right.start + range.start < end && right.start + range.end > end;
      })) continue;
    }
    if (claims.some(claim => claim.kind === 'event-timing-list' &&
        claim.start === start && claim.end === end)) continue;
    claims.push({
      id: `event-timing-list:${start}:${end}`,
      kind: 'event-timing-list',
      start,
      end,
      producer: 'hpsg.selected-event-phrase',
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
            // The intrinsic Time only admits a bounded selected-clause probe.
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
      const selectedWithholdingTime = !owner.args.some(argument =>
        argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Amount ||
        argument.role === AdviceArgumentRole.Duration);
      if (selectedWithholdingTime) {
        const selected = evidence.probe(owner.span.start, ownerEnd);
        // Only the actual selected head and its complete Time daughter own
        // this seam. A lexical frame cannot assign the standing dose a choice.
        if (!selected.clause.instructionGraph?.actions.some(action =>
            selected.start + action.span.start === owner.span.start &&
            isMedicationWithholdingHeadCandidate(frameActionDefinition(action, options), action.polarity === AdvicePolarity.Negate) &&
            action.args.some(argument => argument.role === AdviceArgumentRole.Time && argument.span &&
              selected.start + argument.span.start <= site.start && selected.start + argument.span.end >= site.end))) continue;
      }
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
        producer: selectedWithholdingTime ? 'hpsg.selected-withholding-time' : 'typed.action.valence',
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
    const windowEnd = clauseBoundarySites[index + 1]?.start ?? input.length;
    if (!hasSiteCoordinationCue(tokens, windowStart, windowEnd, customSiteHints)) continue;
    metrics.siteCoordinationProbes++;
    const summary = evidence.probe(windowStart, windowEnd);
    const coordination = summary.siteCoordinations.find(candidate =>
      candidate.start < site.start && candidate.end > site.end
    );
    if (!coordination || coordination.start >= site.start || coordination.end <= site.end) continue;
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
  claims.sort((a, b) => a.start - b.start || b.end - a.end || a.id.localeCompare(b.id));
  const owners = new OwnershipIndex(experiment.ownership === false ? [] : claims);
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
    const lead = medicationGuardLeadLexeme(source, true, guardLexicon);
    return Boolean(lead && /^[\s,]*$/u.test(source.slice(0, lead.start)));
  };
  const hasFrontedCondition = (full: ProbeSummary, comma: number): boolean => {
    const clinical = full.clause.clinicalAdjuncts;
    return full.conditionStarts.some(offset => full.start <= offset && offset < comma) ||
      Boolean(clinical?.condition && !clinical.conditionTarget &&
        clinical.localRanges?.some(range => full.start + range.end <= comma));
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
    const guardLead = !prefix.prn && !prefix.hasSchedule && hasFrontedGuardLead(rightStart, end);
    // An open guard may retain an opaque nominal fallback. Only the complete
    // selected condition below can establish its administration scope.
    if (prefix.hasDose || prefix.hasHead && !guardLead) return end;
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

  /** A juxtaposed independent administration is first visible at its numeric
   * dose candidate, but a leading site or weekday-complement adjunct belongs to
   * that right daughter. Find
   * the nearest bounded typed seam for which both daughters are already
   * complete dosed schedules with distinct targets or an explicit weekday
   * complement. Ordinary
   * one-dose inputs never enter this path. */
  const adjacentAdministrationHead = (
    candidate: BoundarySite,
    hasPriorDose: boolean
  ): { site: BoundarySite; left: ProbeSummary; right: ProbeSummary; end: number } | undefined => {
    if (candidate.kind !== 'adjacent-dose' || !hasPriorDose) return undefined;
    const end = probeEnd(candidate.rightIndex);
    for (let distance = 1; distance <= 4; distance += 1) {
      const tokenIndex = candidate.tokenIndex - distance;
      const head = tokens[tokenIndex];
      if (!head || head.sourceStart <= start || /[.,;:!?]/u.test(head.original) ||
          connectorKind(head)) break;
      const seam = head.sourceStart;
      if (owners.owner(seam)) continue;
      const left = evidence.probe(start, seam);
      if (!left.complete || !left.hasDose || !left.hasSchedule ||
          (!left.hasTargets && !left.clause.schedule?.dayOfWeek?.length)) continue;
      const right = evidence.probe(seam, end);
      if (!right.complete || !right.hasDose || !right.hasSchedule) continue;
      const targetsDiffer = left.hasTargets && right.hasTargets &&
        (left.targets.length !== right.targets.length ||
          left.targets.some(target => right.targets.indexOf(target) < 0));
      const weekdayComplement = left.clause.schedule?.dayOfWeek?.length &&
        right.clause.schedule?.timingReference === 'previous-weekday-complement';
      if (!targetsDiffer && !weekdayComplement) continue;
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
  let doseScanStart = start;
  let doseScanIndex = 0;
  for (const candidateSite of sites) {
    if (doseScanStart !== start) {
      doseScanStart = start;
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
    const adjacentHead = candidateSite.start >= start && !withholdingBranches?.has(candidateSite.start)
      ? adjacentAdministrationHead(candidateSite, hadPriorDoseCandidate)
      : undefined;
    if (candidateSite.kind === 'adjacent-dose') seenDoseCandidate = true;
    const site = adjacentHead?.site ?? candidateSite;
    if (site.start < start) continue;
    metrics.candidates++;
    const proposals: Proposal[] = [];
    let inheritedActivityProbe: ProbeSummary | undefined;
    let inheritedDoseProbe: { probe: ProbeSummary; antecedent: Readonly<CanonicalSigClause> } | false | undefined;
    let inheritedSiteProbe: { probe: ProbeSummary; site: CanonicalSiteExpr } | undefined;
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
    if (!owner && (site.kind === 'sequence' || site.kind === 'adjacent-dose') &&
        hasFrontedGuardLead(start, site.start)) {
      const full = evidence.probe(start, probeEnd(site.rightIndex, true));
      const selected = full.selectedConditions?.some(condition =>
        condition.sourceEnd <= condition.targetStart &&
        full.start + condition.sourceStart <= site.start && site.end <= full.start + condition.targetEnd);
      if (selected) proposals.push(keep('regimen.selected-condition-daughters', 850,
        'whole.closed-condition-and-target', true));
    }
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
      // an explicit dose or a selected guarded timing. Keep procedures local.
      const rightStart = tokens[site.rightIndex]?.sourceStart ?? input.length;
      if ((site.surface === ';' || site.surface === '.') && rightStart < input.length) {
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
        // A separately dosed administration must have both dose and timing
        // evidence. Pure procedure/precaution continuations may mention
        // quantities ("re-prime with 2 sprays") without a repeat schedule;
        // probing their entire HPSG clauses adds cost but cannot introduce a
        // new dosage stage. Use typed lexical evidence first.
        const rightHasTiming = tokens.some((token, index) =>
          index >= site.rightIndex && token.sourceStart < rightEnd &&
          (hasEventTimingMeaning(token) ||
            hasTimingAbbreviationMeaning(token) ||
            token.kind === LexKind.TimeLike ||
            mapFrequencyAdverb(lexeme(token)) !== undefined ||
            FREQUENCY_SIMPLE_WORDS[lexeme(token)] !== undefined ||
            RELATIVE_INTERVAL_TRAILING_RELATIONS.has(lexeme(token)) ||
            resolveActionRelationSurface(lexeme(token)) !== undefined)
        );
        const adjustment = phaseAdjustmentAt(tokens, site.rightIndex);
        const conditionalAdministration = frontedGuards?.find(guard =>
          guard.start >= rightStart && guard.end <= rightEnd);
        const selectedGuardedAdministration = conditionalAdministration?.administrationStart !== undefined &&
          conditionalAdministration.administrationStart < rightEnd;
        if ((rightHasTiming || adjustment || conditionalAdministration) &&
            (selectedGuardedAdministration || hasUnit(site.rightIndex, rightEnd))) {
          const right = evidence.probe(rightStart, rightEnd);
          const rightAdjunct = hasAdministrationAdjunct(right.clause);
          if (right.complete && (right.hasHead || rightAdjunct) &&
              (right.hasDose || selectedGuardedAdministration && right.method && right.hasSchedule &&
                right.clause.clinicalAdjuncts?.condition) &&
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
            // A bare infusion rate and its divided total are complementary
            // arguments of one administration. Only the complete selected
            // clause can license that reading across sentence punctuation.
            const leftQuantity = left.clause.clinicalQuantity;
            const rightQuantity = right.clause.clinicalQuantity;
            const joinedQuantity = !left.clause.dose && !left.hasSchedule && !right.method &&
              leftQuantity?.representation === "rate-quantity" && rightQuantity?.dailyTotal &&
              rightQuantity.dividedDoseCount !== undefined ? evidence.probe(start, rightEnd) : undefined;
            const combinedQuantity = joinedQuantity?.clause.clinicalQuantity;
            const selectedRateAndTotal = joinedQuantity?.complete && combinedQuantity &&
              combinedQuantity.representation === "rate-quantity" &&
              combinedQuantity.dividedDoseCount === rightQuantity?.dividedDoseCount &&
              equalStructuredValues(combinedQuantity.numerator, leftQuantity?.numerator) &&
              equalStructuredValues(combinedQuantity.denominators, leftQuantity?.denominators) &&
              equalStructuredValues(joinedQuantity.clause.dose, right.clause.dose);
            if (selectedRateAndTotal) proposals.push(keep("regimen.divided-total-and-rate", 740,
              "whole.selected-rate-and-divided-total", true));
            // The isolated right probe cannot see which dose governs its
            // measured hydration. Keep an explicitly medication-relative
            // fluid instruction with the preceding proved administration.
            const rightActions = right.clause.instructionGraph?.actions;
            const hydration = rightActions?.length === 1 ? rightActions[0] : undefined;
            if (establishedLeft && !selectedRateAndTotal &&
                !(hydration && isSupplementalHydrationInstruction(hydration, true) &&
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
                  { feature: right.hasDose ? 'right.complete-dosed-administration' : 'right.guarded-timed-administration', value: true }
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
      const priorTiming = tokens.some(t => t.sourceStart >= start && t.sourceEnd <= site.start &&
        (hasEventTimingMeaning(t) || hasTimingAbbreviationMeaning(t) || t.kind === LexKind.TimeLike ||
          t.kind === LexKind.Number && parseClockToken(t)));
      const canProbe = site.kind !== 'adjacent-dose' || Boolean(adjacentHead) ||
        hadPriorDoseCandidate && priorTiming;
      // Retain the selected negative action group before probing a daughter
      // without its inherited polarity as an independent medication choice.
      const procedural = (site.kind === 'comma' || site.kind === 'coordination') &&
        evidence.proceduralBridge(site, site.kind === 'coordination');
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
        if (site.kind === 'sequence' || site.kind === 'comma' || site.kind === 'coordination')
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
        let leftValue: ProbeSummary | undefined = adjacentHead?.left;
        let rightValue: ProbeSummary | undefined = adjacentHead?.right;
        let actionValue: AdviceFrame[] | undefined;
        const rightActions = () => actionValue ?? (actionValue = evidence.actions(rightStart, end));
        const sourceOnset = site.kind === 'sequence' && !site.surface &&
          TREATMENT_PERIOD_START_LEADS.has(lexeme(tokens[site.rightIndex]))
          ? treatmentRelativePeriodStartAt(tokens, site.rightIndex) : undefined;
        if (sourceOnset) {
          const left = leftValue ?? (leftValue = evidence.probe(start, site.start));
          const right = rightValue ?? (rightValue = evidence.probe(rightStart, end));
          // A postposed onset completes the same dose, retaining any local
          // runtime or delay. An independent head or established recurrence/
          // bound keeps its phase construction; punctuation stays explicit.
          if (canReceivePostposedOnset(left) && !right.hasDose && !right.method) {
            proposals.push(keep('regimen.onset-adjunct-of-unscheduled-dose', 950,
              'right.schedule-modifies-left-dose', true));
          }
        }
        // A measured procedural companion without its own selected method may
        // supply the standalone dose fallback. An actual left administration
        // keeps its independent dose; the ordinary phase construction owns it.
        if (site.kind === 'sequence' || site.kind === 'coordination' &&
            semanticConnectorKind(site) === 'conjunction') {
          const left = leftValue ?? (leftValue = evidence.probe(start, site.start));
          const graph = left.clause.instructionGraph;
          const owner = graph && !left.method && canReceivePostposedOnset(left)
            ? primaryDoseAmountOwner(graph, left.clause, options) : undefined;
          if (owner && amountSharesMeasuredAccompaniment(owner.action, owner.argument) &&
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
          const prefix = leftValue ?? (leftValue = evidence.probe(start, site.start));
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
          leftDateSpan: claims.some(c => c.kind === 'calendar-date-list' && c.start >= start && c.end <= site.start),
          rightDateSpan: claims.some(c => c.kind === 'calendar-date-list' && c.start >= rightStart && c.end <= end),
          leftTargetCue: targetCue(start, site.start),
          rightTargetCue: targetCue(rightStart, end),
          get left() { return leftValue ?? (leftValue = evidence.probe(start, site.start)); },
          get right() {
            const right = rightValue ?? (rightValue = evidence.probe(rightStart, end));
            if (site.kind === 'sequence' && inheritedDoseProbe === undefined &&
                !right.hasDose && !right.prn && !right.method && !right.hasSchedule &&
                hasFrontedGuardLead(rightStart, end)) {
              inheritedDoseProbe = false;
              const left = leftValue ?? (leftValue = evidence.probe(start, site.start));
              if (left.complete && left.hasDose && left.method) {
                const contextual = evidence.probe(rightStart, end, left.clause);
                if (contextual.complete && contextual.prn && !contextual.hasDose) {
                  inheritedDoseProbe = { probe: contextual, antecedent: left.clause };
                  return rightValue = contextual;
                }
              }
            }
            if (site.kind === 'sequence' && inheritedDoseProbe === undefined &&
                right.complete && right.hasSchedule && !right.hasDose && !right.method) {
              inheritedDoseProbe = false;
              const left = leftValue ?? (leftValue = evidence.probe(start, site.start));
              if (left.complete && left.method && left.clause.dose?.unit) {
                const contextual = evidence.probe(rightStart, end, left.clause);
                if (contextual.complete && contextual.hasDose && !contextual.method) {
                  inheritedDoseProbe = { probe: contextual, antecedent: left.clause };
                  return rightValue = contextual;
                }
              }
            }
            const selectedSite = right.clause.site;
            const mayInheritSite = !selectedSite?.coding && !selectedSite?.i18n && right.hasDose && !right.method &&
              site.kind === 'coordination' && semanticConnectorKind(site) === 'conjunction';
            let lateralTarget = mayInheritSite && LATERAL_MODIFIER_WORDS.has(lexeme(tokens[site.rightIndex]));
            if (mayInheritSite && !lateralTarget && selectedSite?.range) {
              const range = selectedSite.range;
              for (let cursor = site.rightIndex; cursor < tokens.length; cursor++) {
                const token = tokens[cursor];
                if (token.sourceStart > right.start + range.start) break;
                if (token.sourceStart === right.start + range.start &&
                    token.sourceEnd === right.start + range.end) {
                  lateralTarget = LATERAL_MODIFIER_WORDS.has(lexeme(token));
                  break;
                }
              }
            }
            if (lateralTarget) {
              const left = leftValue ?? (leftValue = evidence.probe(start, site.start));
              const anatomy = left.clause.site;
              if (left.complete && left.hasDose && anatomy?.coding?.code) {
                const contextual = evidence.probe(rightStart, end, undefined, anatomy);
                if (contextual.complete && contextual.hasDose && contextual.clause.site?.coding?.code) {
                  inheritedSiteProbe = { probe: contextual, site: anatomy };
                  return rightValue = contextual;
                }
              }
            }
            if ((right.complete && right.hasSchedule) || right.hasDose || right.method ||
                site.kind !== 'coordination' || semanticConnectorKind(site) !== 'disjunction') return right;
            const left = leftValue ?? (leftValue = evidence.probe(start, site.start));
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
      }

      if (site.kind === 'comma' && !procedural) {
        const right = tokens[site.rightIndex];
        const following = tokens[site.rightIndex + 1];
        if (clockEnds?.get(site.rightIndex) !== undefined) {
          proposals.push(keep('structure.clock-continuation', 500, 'right.type', 'clock'));
        } else if (right?.kind === LexKind.Number || right?.kind === LexKind.NumberRange) {
          // A typed route alone modifies the following quantity; it is not an
          // independent administration before this comma. The prefix probe is
          // shared with the grammatical proposals above.
          const prefix = evidence.probe(start, site.start);
          const guardLead = inheritedAdministration && !prefix.hasDose &&
            !prefix.prn && !prefix.hasSchedule && hasFrontedGuardLead(start, site.start);
          const inheritedFronted = inheritedAdministration && !prefix.hasDose &&
            (!prefix.hasHead || guardLead) && (prefix.hasSchedule || prefix.prn || guardLead);
          // A fronted Activity can qualify its first explicit dose. Its prefix
          // alone is not an administration; require the whole HPSG constituent.
          const activityCandidate = !prefix.hasDose && !prefix.method && !prefix.hasTargets &&
            Boolean(prefix.selectedEventConstituents?.some(event =>
              event.daughters.some(daughter => daughter.nominal.kind === "activity"))) &&
            explicitDoseLexicalEnd(tokens, site.rightIndex, options) !== undefined;
          const fronted = inheritedFronted || activityCandidate ? evidence.probe(start, end) : undefined;
          const ownsFrontedActivity = activityCandidate && fronted?.selectedEventConstituents?.some(event =>
            event.representation === "schedule" && event.timing?.schedule.activityTiming?.length &&
            event.source.start < site.start - start && event.source.end <= site.start - start);
          const guarded = prefix.prn || Boolean(guardLead && fronted && hasFrontedCondition(fronted, site.start));
          if (fronted?.complete && (inheritedFronted || ownsFrontedActivity) && (!guardLead || guarded) &&
              (fronted.hasDose || guarded && fronted.hasOffset && Boolean(fronted.clause.schedule?.when?.length))) {
            proposals.push(keep('regimen.fronted-adjunct', 850, 'whole.completeWithFrontedAdjunct', true));
          } else if (prefix.complete && prefix.clause.route && !prefix.hasHead && !prefix.hasSchedule && !prefix.prn) {
            proposals.push(keep('structure.route-complement', 500, 'left.typed-route-only', true));
          } else {
            // An infusion's volume and rate can be comma-separated arguments
            // of one administration. The existing complete HPSG probe owns
            // that interpretation and is reused for the resulting segment.
            const suffix = (prefix.method || prefix.clause.route) && (prefix.clause.dose?.value !== undefined || prefix.clause.dose?.range)
              ? evidence.probe(right.sourceStart, end) : undefined;
            const full = suffix && !suffix.clause.dose && !suffix.method && !suffix.prn
              ? evidence.probe(start, end) : undefined;
            if (full?.complete && full.clause.clinicalQuantity?.representation === "rate-quantity" &&
                full.clause.dose?.value === prefix.clause.dose?.value &&
                full.clause.dose?.range?.low === prefix.clause.dose?.range?.low &&
                full.clause.dose?.range?.high === prefix.clause.dose?.range?.high &&
                full.clause.dose?.unit === prefix.clause.dose?.unit) {
              proposals.push(keep('regimen.comma-dose-rate', 500, 'whole.typed-dose-and-rate', true));
            } else proposals.push({ action: 'split', rule: 'regimen.comma-numeric-head', priority: 300, relation: 'independent',
              evidence: [{ feature: 'right.lexicalType', value: right.kind }] });
          }
        } else if (LATERAL_MODIFIER_WORDS.has(lexeme(right)) && following?.kind !== LexKind.Number) {
          proposals.push(keep('structure.site-continuation', 500, 'right.type', 'lateral-modifier'));
        } else if (right && CLAUSE_LEAD_WORDS.has(lexeme(right))) {
          const broadEnd = probeEnd(site.rightIndex, true);
          if (evidence.instructionContinuation(site.rightIndex, broadEnd)) {
            proposals.push(keep('regimen.instruction-continuation', 500, 'right.type', 'instruction'));
          } else {
            const prefix = evidence.probe(start, site.start);
            const fronted = !prefix.hasHead && (prefix.prn || prefix.hasSchedule ||
              hasFrontedGuardLead(start, site.start) ||
              prefix.clause.schedule?.treatmentStartOffsetDays !== undefined || prefix.clause.schedule?.phaseStartReference);
            // A fronted adjunct belongs to its complete administration, even
            // when a later phase makes the broad one-clause probe incomplete.
            const bounded = fronted ? evidence.probe(start, probeEnd(site.rightIndex)) : undefined;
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
            if (full.complete && full.hasHead &&
                (fronted || full.conditionStarts.some(offset => offset < site.start))) {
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
      const hasPredecessor = segment(
        site.start,
        decision.selected.inheritFollowingDuration === true
      );
      selectedSiteContext = undefined;
      selectedActivityContext = undefined;
      if (hasPredecessor) {
        if (inheritedSiteProbe && (decision.selected.semanticLicense === 'dose-continuation' ||
            decision.selected.semanticLicense === 'target-transition')) {
          selectedSiteContext = inheritedSiteProbe;
        }
        if (inheritedActivityProbe && decision.selected.semanticLicense === 'event-timing-ellipsis') {
          selectedActivityContext = inheritedActivityProbe;
        }
        if (inheritedDoseProbe && decision.selected.semanticLicense === 'dose-continuation') {
          evidence.admitInheritedAdministration(inheritedDoseProbe.probe, inheritedDoseProbe.antecedent);
        }
        plan.relations.push({ from: plan.segments.length - 1, to: plan.segments.length,
          kind: decision.selected.relation ?? 'independent', rule: decision.selected.rule,
          semanticLicense: decision.selected.semanticLicense,
          // A comma acquires conjunction meaning only after its typed
          // construction licenses a coordinated administration relation.
          connectorKind: site.kind === 'comma' && decision.selected.relation === 'coordination'
            ? 'conjunction' : semanticConnectorKind(site),
          ...(site.complementCondition ? { complementCondition: site.complementCondition } : {}),
          ...(site.complementDayConstant ? { complementDayConstant: true } : {}),
          range: { start: site.start, end: site.end } });
      }
      start = site.end;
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
