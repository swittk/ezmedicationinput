import { quantityTokenAvailable, hasPrecedingMedicationAmount } from "../quantity-lexicon";
import {
  EVENT_TIMING_TOKENS,
  TIMING_ABBREVIATIONS,
  WORD_FREQUENCIES,
  normalizeBodySiteKey
} from "../../maps";
import { resolveBodySiteLexeme, type ResolvedBodySitePhrase } from "../../body-site-grammar";
import { conditionNegationPrefixLength, medicationConditionAtomLexeme, medicationConditionLexicalFeatures } from "../../medication-condition";
import {
  normalizeSymptomKey,
  isUncodedSymptom,
  absentFindingDefinition, isPatientStatePhrase,
  resolveSymptomDefinition,
  matchPrnReasonSelection,
  buildCombinedPrnReasonCanonical
} from "../../symptom-terminology";
import { LexKind } from "../../lexer/token-types";
import { medicationInstructionActionIsSafetyScopeTarget, resolveMedicationInstructionAction } from "../../instruction-action-terminology";
import { frameActionDefinition } from "../../instruction-graph-ownership";
import { getProceduralFrames, conditionalAdviceOwnerAt } from "../procedural-context";
import { Token } from "../../parser-state";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, PrnReasonLookupRequest, type TextRange } from "../../types";
import { normalizeUnit } from "../../unit-lexicon";
import {
  EVERY_INTERVAL_TOKENS,
  FREQUENCY_NUMBER_WORDS,
  mapFrequencyAdverb,
  mapIntervalUnit
} from "../timing-lexicon";
import {
  ACTION_DIRECTIVE_PREFIXES,
  DOSE_TARGET_DAYPART_CLOCK_RANGES,
  AS_NEEDED_LEAD_PHRASES,
  DURATION_LEAD_TOKENS,
  DURATION_ARGUMENT_LEAD_TOKENS,
  EVENT_PREPOSITIONS,
  MEAL_RELATION_BY_TOKEN,
  INSTRUCTION_START_WORDS,
  MAXIMUM_COUNT_LEAD_TOKENS,
  PRN_BREAKING_COORDINATORS,
  PRN_COMPACT_REASON_SEPARATORS,
  PRN_CONTEXTUAL_REASON_LEADS,
  PRN_CONDITIONAL_SITE_BOUNDARY_ANCHORS,
  PRN_DEFAULT_SITE_CONNECTOR,
  PRN_GENERIC_LOCATED_HEADS,
  PRN_LEADS,
  PRN_PREDICATE_REASON_NORMALIZATIONS,
  PRN_REASON_COORDINATORS,
  PRN_REASON_LEAD_INS,
  PRN_REASON_MULTIWORD_LEAD_INS,
  PRN_REASON_SITE_CONNECTORS,
  PRN_STANDALONE_REASON_LEADS,
  SITE_DISPLAY_FILLERS,
  SYMPTOM_ADJUSTMENT_CONNECTORS,
  SYMPTOM_ADJUSTMENT_LEADS,
  SYMPTOM_ADJUSTMENT_PATIENT_INSTRUCTION_LEADS,
  SYMPTOM_ONSET_PREFIX_PATTERNS,
  SYMPTOM_ONSET_SUFFIX_PATTERNS,
  coordinationConnectorKind
} from "../lexical-classes";
import { isMedicationAdministrationMethod } from "../method-lexicon";
import { eventTimingExpressionAt, isMedicationDoseSlotNominal } from "../../event-timing-expression";
import { timedMedicationActivityAt } from "../../instruction-action-parser";
import { ACTION_SEQUENCE_MARKERS } from "../../relation-terminology";
import {
  HpsgClauseContext,
  maximumCountLeadAt,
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
import { HpsgLexicalRule, HpsgSign, lexicalSign } from "../signature";
import { durationNominalAt, eventTimingPhraseRule, isScheduleLead, followingCourseDurationHeaderAt } from "./timing-rules";
import { productRouteHint } from "./product-route";
import { routeLexicalRule } from "./core-rules";

/** In a purpose, an event can modify a dose noun as well as an Activity.
 * Require the entire registered event and its dose head. A daypart alone
 * cannot license this reading. */
function medicationPurposeNominalAt(context: HpsgClauseContext, start: number) {
  const activity = timedMedicationActivityAt(context, start);
  if (activity) return activity;
  const event = eventTimingExpressionAt(context.tokens, start, context.state.consumed);
  const slot = event && tokensAvailable(context, start, event.length + 1);
  if (!slot || !isMedicationDoseSlotNominal(slot.map(normalizeTokenLower), context.options)) return;
  const end = start + slot.length;
  return { headEnd: end, end };
}

/** A medication Activity can carry a time inside a purpose nominal.
 * Keep the actual dose and independent schedule outside that nominal. */
export function timedPurposeEnd(context: HpsgClauseContext, start: number): number | undefined {
  const noun = medicationPurposeNominalAt(context, start + 1);
  if (!noun || !tokensAvailable(context, start, noun.headEnd - start) ||
      startsDoseComplement(context, noun.headEnd)) return;
  const reason = context.tokens.slice(start + 1, noun.headEnd);
  if (isKnownPrnReasonText(context, joinTokenText(reason)) ||
      selectedPrnReasonEnd(context, [], start + 1, noun.headEnd) !== undefined) return;
  return noun.end !== noun.headEnd && startsMedicationGuard(context, noun.headEnd) ? noun.headEnd : noun.end;
}

/** An overt need followed by a temporal-looking qualification has a
 * typed owner. Only a complete nominal can distinguish it from a new
 * administration with its own amount. */
export function qualifiedNeedAt(context: HpsgClauseContext, start: number): boolean {
  if (!quantityTokenAvailable(context, start)) return false;
  const first = normalizeTokenLower(context.tokens[start]);
  let cursor = start + 1;
  if (!PRN_LEADS.has(first)) {
    if (!quantityTokenAvailable(context, cursor)) return false;
    const next = normalizeTokenLower(context.tokens[cursor]);
    if (PRN_STANDALONE_REASON_LEADS.has(next) || !AS_NEEDED_LEAD_PHRASES.has(first + " " + next)) return false;
    cursor++;
  }
  if (!quantityTokenAvailable(context, cursor) || normalizeTokenLower(context.tokens[cursor]) !== AdviceRelation.For ||
      !hasPrecedingMedicationAmount(context, start)) return false;
  const nominal = medicationPurposeNominalAt(context, cursor + 1);
  if (nominal) return !startsDoseComplement(context, nominal.headEnd);
  // The indication may contain a postposed event. Its admitted PRN sign
  // then owns the whole complement, including the apparent schedule tail.
  const options = context.options;
  if ((options?.prnReasonMap || options?.symptomMap || options?.prnReasonSelections) &&
      prnAt(context, start).some(sign => {
        const request = sign.synsem.valence.prn?.lookupRequest;
        return !!request && (isKnownPrnReasonText(context, request.text) ||
          !!matchPrnReasonSelection(options.prnReasonSelections, request));
      })) return true;
  return !!durationNominalAt(context.tokens, cursor, context.limit) ||
    cursor + 2 < context.limit && !!EVENT_TIMING_TOKENS[normalizeTokenLower(context.tokens[cursor + 1])] &&
      quantityTokenAvailable(context, cursor + 2) &&
      !PRN_REASON_COORDINATORS.has(normalizeTokenLower(context.tokens[cursor + 2])) &&
      !endsPrnReasonAt(context, cursor + 2, true);
}

const SPAN_QUALIFIER = /^(?:a|an|the|of|at|least|most|about|up|to|total|last|past|remaining|rest|whole|entire|full|minimum|maximum|around|approximately)$/u;

function qualifiedTimeSpanAt(context: HpsgClauseContext, start: number): boolean {
  let cursor = start;
  let whole = false;
  const word = () => quantityTokenAvailable(context, cursor)
    ? normalizeTokenLower(context.tokens[cursor]) : "";
  while (SPAN_QUALIFIER.test(word())) whole = /^(?:whole|entire|full)$/u.test(context.tokens[cursor++].lower) || whole;
  if (cursor === start) return false;
  const kind = context.tokens[cursor]?.kind;
  const counted = kind === LexKind.Number || kind === LexKind.NumberRange ||
    FREQUENCY_NUMBER_WORDS[word()] !== undefined;
  if (counted) cursor++;
  return (counted || whole) && Boolean(mapIntervalUnit(word()));
}

function startsDoseComplement(context: HpsgClauseContext, start: number): boolean {
  const amount = context.tokens[start];
  const unit = context.tokens[start + 1];
  if (!amount || amount.kind !== LexKind.Number || !unit || context.state.consumed.has(unit.index)) {
    return false;
  }
  return Boolean(normalizeUnit(normalizeTokenLower(unit), context.options));
}

export function startsMaximumCountLead(context: HpsgClauseContext, start: number): boolean {
  return maximumCountLeadAt(context, start)?.headStart === start;
}

function prnReasonBoundary(lower: string, context: HpsgClauseContext): boolean {
  return (
    /^x[0-9]+(?:\.[0-9]+)?$/.test(lower) ||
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
  locatedHead?: {
    text: string;
    canonical?: string;
  };
}

interface PrnReasonParseOptions {
  predicative?: boolean;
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
  // "มีอาการ" opens a fuller complaint ("มีอาการปวด..."); alone it locates nothing.
  return Boolean(canonical && !isUncodedSymptom(canonical) && (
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

  const resolvedSite = resolveBodySiteLexeme(first.original, context.options?.siteCodeMap, {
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
      isResolvedBodySite(resolveBodySiteLexeme(sourceText, context.options?.siteCodeMap, {
        bodySiteContext: context.options?.context?.bodySiteContext
      }))
    ) {
      return true;
    }
  }
  return false;
}

/** The ordinary reason boundary is shared with bounded selected-extent lookup. */
function endsPrnReasonAt(context: HpsgClauseContext, cursor: number, hasReason: boolean, bareLead = false): boolean {
  const lower = normalizeTokenLower(context.tokens[cursor]);
  if (startsMedicationGuard(context, cursor)) return true;
  // An independently selected conditional advice keeps its own antecedent.
  if (hasReason && conditionalAdviceOwnerAt(context, cursor)) return true;
  if (hasReason && (ACTION_SEQUENCE_MARKERS.has(lower) ||
      PRN_REASON_COORDINATORS.has(lower) && coordinationConnectorKind(lower) === "conjunction")) {
    const next = context.tokens[cursor + 1];
    if (next && cursor + 1 < context.limit && !context.state.consumed.has(next.index) &&
        getProceduralFrames(context).some(frame => frame.span.start === next.sourceStart &&
          frameActionDefinition(frame, context.options)?.procedural)) return true;
  }
  if (PRN_REASON_COORDINATORS.has(lower) && PRN_BREAKING_COORDINATORS.has(lower) &&
      !canContinuePrnReasonAfterSeparator(context, cursor)) return true;
  return !PRN_REASON_COORDINATORS.has(lower) &&
    (startsMaximumCountLead(context, cursor) || prnReasonBoundary(lower, context) ||
      startsDoseComplement(context, cursor) || (hasReason || bareLead) && isScheduleLead(context, cursor)) &&
    !isKnownPrnReasonText(context, lower);
}

/** Only a complete registered/selected indication can own this otherwise
 * available administration-site complement. A selected symptom head alone
 * does not choose its attachment. */
function selectedPrnReasonEnd(
  context: HpsgClauseContext, reasonTokens: Token[], start: number, nominalEnd?: number, exact = false
): number | undefined {
  const options = context.options;
  const selections = options?.prnReasonSelections;
  if (!options?.prnReasonMap && !options?.symptomMap &&
      (!selections || Array.isArray(selections) && !selections.length)) return undefined;
  const selectionList = selections && (Array.isArray(selections) ? selections : [selections]);
  const parts = reasonTokens.slice();
  for (let cursor = start; cursor < context.limit; cursor++) {
    const token = context.tokens[cursor];
    if (!token || context.state.consumed.has(token.index) ||
        (nominalEnd === undefined ? endsPrnReasonAt(context, cursor, true) : cursor >= nominalEnd)) break;
    parts.push(token);
    // A selected event is one nominal extent. Shorter registered heads
    // cannot decide whether the indication owns the complete event.
    if (exact && cursor + 1 !== nominalEnd) continue;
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

function splitPrnReasonParts(tokens: Token[]): Token[][] {
  const parts: Token[][] = [];
  let current: Token[] = [];
  const flush = () => {
    if (current.length) {
      parts.push(current);
      current = [];
    }
  };
  for (const token of tokens) {
    const lower = normalizeTokenLower(token);
    if (PRN_REASON_COORDINATORS.has(lower)) {
      flush();
      continue;
    }
    current.push(token);
  }
  flush();
  return parts;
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
    ? resolveBodySiteLexeme(siteText, context.options?.siteCodeMap, {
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
  const directText = joinTokenText(tokens);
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
      return atom;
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
      resolveBodySiteLexeme(siteText, context.options?.siteCodeMap, {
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
    const site = resolveBodySiteLexeme(siteText, context.options?.siteCodeMap, {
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
    isResolvedBodySite(resolveBodySiteLexeme(cleanDirectText, context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    }))
  ) {
    const normalizedHead = normalizePredicativeReasonHead(context, previousLocatedHead.text, options);
    const text = `${normalizedHead} ${PRN_DEFAULT_SITE_CONNECTOR} ${cleanDirectText}`;
    return createPrnReasonRequest(context, text, tokens, normalizedHead, cleanDirectText);
  }

  return createPrnReasonRequest(context, cleanDirectText, tokens);
}

/** "PRN nausea vomiting" leaves out the "or". Every word must belong to a
 * registered reason, so an unknown phrase is never cut up. */
function adjoiningReasons(context: HpsgClauseContext, tokens: Token[]): Token[][] | undefined {
  if (tokens.length < 2 || tokens.length > 8 || isKnownPrnReasonText(context, joinTokenText(tokens))) return undefined;
  // An "itching rash" is one complaint.
  if (/^(?:itching|burning|bleeding|weeping)$/iu.test(tokens[0].original) ||
      tokens.some(token => !/^[a-z-]+$/iu.test(token.original))) return undefined;
  for (let length = tokens.length - 1; length > 0; length--) {
    const first = tokens.slice(0, length), rest = tokens.slice(length);
    if (!isKnownPrnReasonText(context, joinTokenText(first))) continue;
    const others = isKnownPrnReasonText(context, joinTokenText(rest)) ? [rest] : adjoiningReasons(context, rest);
    if (others) return [first, ...others];
  }
  return undefined;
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

  const atoms: ParsedPrnReasonAtom[] = [];
  let previousLocatedHead: ParsedPrnReasonAtom["locatedHead"];
  for (const part of splitPrnReasonParts(reasonTokens).reduce<Token[][]>((parts, item) =>
    parts.concat(adjoiningReasons(context, item) ?? [item]), [])) {
    const atom = parseLocatedPrnAtom(context, part, previousLocatedHead, options);
    if (!atom) {
      continue;
    }
    atoms.push(atom);
    if (atom.locatedHead) {
      previousLocatedHead = atom.locatedHead;
    }
  }
  return atoms;
}

function conditionalLeadBelongsToSafetyActionBefore(
  context: HpsgClauseContext,
  start: number
): boolean {
  const lead = context.tokens[start];
  if (!lead) return false;
  // A full typed safety/cessation action may contain its own object BEFORE
  // the "if/when" complement. Use the existing action frames to assign the
  // conditional to the nearest governing action, not an unrelated drug dose.
  const preceding = getProceduralFrames(context)
    .filter(frame => frame.span.end <= lead.sourceStart)
    .sort((left, right) => right.span.end - left.span.end)[0];
  if (preceding && medicationInstructionActionIsSafetyScopeTarget(
    preceding.predicate.lemma, context.options
  ) && !context.state.input.slice(preceding.span.end, lead.sourceStart).trim()) {
    return true;
  }
  const action = context.tokens[start - 1];
  if (!action) return false;
  const actionLower = normalizeTokenLower(action);
  const definition = resolveMedicationInstructionAction(actionLower, context.options);
  if (!isMedicationAdministrationMethod(actionLower, context.options) && !definition) {
    return false;
  }
  // A condition immediately licensed by an explicitly registered safety or
  // cessation predicate belongs to THAT action, not to the medication dose.
  // The graph already owns its temporal condition; creating an extra PRN sign
  // would incorrectly turn a course-stopping instruction into "take PRN".
  if (medicationInstructionActionIsSafetyScopeTarget(actionLower, context.options)) return true;
  const actionIndex = start - 1;
  return ACTION_DIRECTIVE_PREFIXES.some((prefix) => {
    if (prefix.polarity !== AdvicePolarity.Negate) return false;
    const prefixStart = actionIndex - prefix.parts.length;
    if (prefixStart < 0) return false;
    return prefix.parts.every((part, offset) => {
      const token = context.tokens[prefixStart + offset];
      return Boolean(token && normalizeTokenLower(token) === part);
    });
  });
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

    return [
      lexicalSign({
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
              reasons: atoms.map((atom) => ({ text: atom.text, lookupRequest: atom.request })),
              lookupRequests: atoms.map((atom) => atom.request)
            },
            patientInstruction: SYMPTOM_ADJUSTMENT_PATIENT_INSTRUCTION_LEADS.has(normalizeTokenLower(lead))
              ? { text }
              : undefined
          },
          cont: { clauseKind: "administration" }
        },
        score: 24 + body.length + (canonical ? 4 : 0)
      })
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
  if (lead && previous) {
    const prefixLength = conditionNegationPrefixLength(
      context.state.input.slice(previous.sourceStart, lead.sourceEnd),
      medicationConditionLexicalFeatures(context.options?.locale));
    if (prefixLength !== undefined) {
      const negationEnd = previous.sourceStart + prefixLength;
      if (negationEnd <= lead.sourceStart && !context.state.input.slice(negationEnd, lead.sourceStart).trim())
        return true;
    }
  }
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

function onsetPatternMatches(context: HpsgClauseContext, start: number, parts: readonly string[]): Token[] | undefined {
  const tokens = tokensAvailable(context, start, parts.length);
  if (!tokens) return undefined;
  return tokens.every((token, offset) => normalizeTokenLower(token) === parts[offset]) ? tokens : undefined;
}

function knownSymptomSpan(
  context: HpsgClauseContext,
  start: number,
  endLimit: number
): { tokens: Token[]; text: string } | undefined {
  for (let end = Math.min(endLimit, start + 6); end > start; end -= 1) {
    const tokens = context.tokens.slice(start, end);
    if (!tokens.length || tokens.some((token) => context.state.consumed.has(token.index))) continue;
    const range = rangeFromTokens(tokens);
    if (!range) continue;
    const text = context.state.input.slice(range.start, range.end).replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (resolveSymptomDefinition(text, context.options?.prnReasonMap, context.options?.symptomMap)) {
      return { tokens, text };
    }
  }
  return undefined;
}

const SYMPTOM_ONSET_FIRST_TOKENS = new Set(
  SYMPTOM_ONSET_PREFIX_PATTERNS.map((parts) => parts[0]).filter(Boolean)
);

function symptomOnsetMatch(
  context: HpsgClauseContext,
  start: number
): { tokens: Token[]; reasonTokens: Token[]; reasonText: string } | undefined {
  const first = context.tokens[start];
  if (!first || context.state.consumed.has(first.index)) return undefined;
  const firstKey = first.canonical ?? first.lower;
  if (!SYMPTOM_ONSET_FIRST_TOKENS.has(firstKey) || previousTokensEndNegatedDirectivePrefix(context, start)) return undefined;
  for (const prefix of SYMPTOM_ONSET_PREFIX_PATTERNS) {
    const lead = onsetPatternMatches(context, start, prefix);
    if (!lead) continue;
    const reasonStart = start + prefix.length;
    const reason = knownSymptomSpan(context, reasonStart, context.limit);
    if (reason) return { tokens: [...lead, ...reason.tokens], reasonTokens: reason.tokens, reasonText: reason.text };
  }
  for (const pattern of SYMPTOM_ONSET_SUFFIX_PATTERNS) {
    const lead = onsetPatternMatches(context, start, pattern.lead);
    if (!lead) continue;
    const reasonStart = start + pattern.lead.length;
    for (let suffixStart = reasonStart + 1; suffixStart < Math.min(context.limit, reasonStart + 7); suffixStart += 1) {
      const suffix = onsetPatternMatches(context, suffixStart, pattern.suffix);
      if (!suffix) continue;
      const reason = knownSymptomSpan(context, reasonStart, suffixStart);
      if (reason && reason.tokens.length === suffixStart - reasonStart) {
        return { tokens: [...lead, ...reason.tokens, ...suffix], reasonTokens: reason.tokens, reasonText: reason.text };
      }
    }
  }
  return undefined;
}

export function hasSymptomOnsetPrnAt(context: HpsgClauseContext, start: number): boolean {
  return Boolean(symptomOnsetMatch(context, start));
}

export function symptomOnsetPrnRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.prn.symptomOnset", (context, start) => {
    const match = symptomOnsetMatch(context, start);
    if (!match || conditionalAdviceOwnerAt(context, start)) return [];
    const atoms = parsePrnReasonAtoms(context, match.reasonTokens, { predicative: true });
    const primary = atoms[0];
    if (!primary) return [];
    return [lexicalSign({
      type: "prn-sign",
      rule: "hpsg.lex.prn.symptomOnset",
      tokens: match.tokens,
      synsem: {
        head: {},
        valence: {
          prn: {
            enabled: true,
            reasonText: primary.text || match.reasonText,
            triggerPhase: "onset",
            lookupRequest: primary.request,
            reasons: [{
              text: primary.text || match.reasonText,
              triggerPhase: "onset",
              lookupRequest: primary.request
            }],
            lookupRequests: [primary.request]
          }
        },
        cont: { clauseKind: "administration" }
      },
      score: 48 + match.tokens.length
    })];
  });
}

/** "PRN", "as needed" or "when needed", before any indication. */
function startsNeedModifier(context: HpsgClauseContext, start: number): boolean {
  if (!quantityTokenAvailable(context, start)) return false;
  const lead = normalizeTokenLower(context.tokens[start]);
  if (PRN_LEADS.has(lead)) return true;
  const next = quantityTokenAvailable(context, start + 1) ? normalizeTokenLower(context.tokens[start + 1]) : "";
  return !PRN_STANDALONE_REASON_LEADS.has(next) && AS_NEEDED_LEAD_PHRASES.has(lead + " " + next);
}

/** Tokens of a registered absent finding and the time it was awaited:
 * "no relief in 2 hours", "ไม่ถ่ายอุจจาระ 2 วัน". */
function absentFindingAt(context: HpsgClauseContext, start: number): Token[] | undefined {
  let found: Token[] | undefined;
  for (let length = 1; length <= 7; length++) {
    const tokens = tokensAvailable(context, start, length);
    if (!tokens) break;
    const range = rangeFromTokens(tokens)!;
    const phrase = context.state.input.slice(range.start, range.end), next = context.tokens[start + length];
    if (absentFindingDefinition(phrase) || isPatientStatePhrase(phrase) && (start + length >= context.limit ||
        /^[,;.]$/u.test(next.original) || prnReasonBoundary(normalizeTokenLower(next), context))) found = tokens;
  }
  return found;
}

function createPrnLexicalRule(requireConditionalOwner = true): HpsgLexicalRule<HpsgClauseContext> {
  const rule = lexicalRule("hpsg.lex.prn", (context, start) => {
    const lead = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!lead) {
      return [];
    }
    // A numeric measurement guard belongs to the typed condition grammar.
    // However an independently licensed symptom-onset PRN must not become a
    // guard merely because a later, separate occurrence cap contains a
    // numerical maximum ("when pain, no more than 3 doses daily").
    const contextualLead = matchContextualPrnReasonLead(context, start);
    // "Only as needed" and "only for pain" state the same permission.
    if (normalizeTokenLower(lead) === "only" && (startsNeedModifier(context, start + 1) ||
        quantityTokenAvailable(context, start + 1) &&
          normalizeTokenLower(context.tokens[start + 1]) === AdviceRelation.For))
      return rule.match(context, start + 1).map(sign => ({ ...sign, tokens: [lead, ...sign.tokens],
        span: { ...sign.span, start: lead.index }, consumedTokenIndices: [lead.index, ...sign.consumedTokenIndices] }));
    if (isMedicationGuardMarker(context, start) &&
        !hasSymptomOnsetPrnAt(context, start)) return [];
    const leadLower = contextualLead?.canonical ?? normalizeTokenLower(lead);
    let cursor = contextualLead?.next ?? start + 1;
    const tokens = contextualLead ? [...contextualLead.tokens] : [lead];
    const nextLead = context.tokens[start + 1];
    const nextLeadLower = nextLead && !context.state.consumed.has(nextLead.index)
      ? normalizeTokenLower(nextLead)
      : undefined;
    let modifierEnd: number | undefined;
    let hasConditionalReasonLead = Boolean(contextualLead) || PRN_STANDALONE_REASON_LEADS.has(leadLower);
    if (contextualLead) {
      if (
        previousTokensEndNegatedDirectivePrefix(context, start) ||
        requireConditionalOwner && conditionalAdviceOwnerAt(context, start)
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
      if (!PRN_STANDALONE_REASON_LEADS.has(nextLeadLower)) modifierEnd = cursor;
    } else if (PRN_STANDALONE_REASON_LEADS.has(leadLower)) {
      // A complete declared route owns its lead; its prefix is not an indication.
      if (routeLexicalRule().match(context, start).length) return [];
      if (leadLower === AdviceRelation.For && hasPrecedingMedicationAmount(context, start) &&
          timedPurposeEnd(context, start) !== undefined) return [];
      if (
        previousTokensEndNegatedDirectivePrefix(context, start) ||
        conditionalLeadBelongsToSafetyActionBefore(context, start) ||
        requireConditionalOwner && conditionalAdviceOwnerAt(context, start)
      ) {
        return [];
      }
      const next = context.tokens[start + 1];
      const nextLower = next && !context.state.consumed.has(next.index)
        ? normalizeTokenLower(next)
        : undefined;
      // A selected procedural duration or purpose stays with that action.
      const reasonOwnedByInstruction = leadLower === AdviceRelation.For &&
        getProceduralFrames(context).some(frame =>
          frame.span.start < lead.sourceStart && frame.args.some(arg =>
            arg.span && arg.span.start <= lead.sourceStart && arg.span.end > lead.sourceEnd &&
            (arg.role === AdviceArgumentRole.Duration ||
              arg.role === AdviceArgumentRole.Free && arg.relation === AdviceRelation.For)
          )
        );
      if (reasonOwnedByInstruction) return [];
      // A complete following-course duration owns its modifier and quantity;
      // the prefix is not an incomplete PRN reason ("for next").
      if (followingCourseDurationHeaderAt(context.tokens, start)) return [];
      // A spelled duration ("for five days") is not a PRN reason.
      // The timing construction owns both the cardinal and its time unit.
      const durationUnitToken = context.tokens[start + 2];
      if (leadLower === "for" &&
          (next?.kind === LexKind.Number || next?.kind === LexKind.NumberRange ||
            FREQUENCY_NUMBER_WORDS[nextLower ?? ""] !== undefined) &&
          durationUnitToken &&
          mapIntervalUnit(normalizeTokenLower(durationUnitToken))) return [];
      // Nor is a qualified span ("for at least 5 days", "for the whole week"):
      // leave it unread rather than inventing an as-needed reason.
      if (leadLower === "for" && qualifiedTimeSpanAt(context, start + 1)) return [];
      if (!nextLower || next?.kind === LexKind.Number || next?.kind === LexKind.NumberRange ||
          prnReasonBoundary(nextLower, context) && !absentFindingAt(context, start + 1)) {
        return [];
      }
      cursor = start + 1;
    } else if (PRN_LEADS.has(leadLower)) {
      modifierEnd = cursor;
    } else {
      return [];
    }
    // Nominal lookahead may share its parsed reason only after this branch's
    // original lexical and conditional-owner gates have admitted the lead.
    if (requireConditionalOwner) {
      const nominal = context.clinicalCache.prnNominalLookahead?.get(start);
      if (nominal) return nominal;
    }
    // A complete need modifier can stand before a separate purpose
    // without making the product's clock a fixed administration time.
    let closedNeed = false;
    let selectedReasonEnd = -1;
    if (cursor === modifierEnd && quantityTokenAvailable(context, cursor) &&
        normalizeTokenLower(context.tokens[cursor]) === AdviceRelation.For &&
        hasPrecedingMedicationAmount(context, cursor)) {
      const nominal = medicationPurposeNominalAt(context, cursor + 1);
      if (durationNominalAt(context.tokens, cursor, context.limit)) closedNeed = true;
      else if (nominal && !startsDoseComplement(context, nominal.headEnd)) {
        selectedReasonEnd = selectedPrnReasonEnd(context, [], cursor + 1, nominal.headEnd) ?? -1;
        closedNeed = selectedReasonEnd < 0 && !isKnownPrnReasonText(context,
          joinTokenText(context.tokens.slice(cursor + 1, nominal.headEnd)));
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
      // "PRN only for fever": the restrictor precedes the indication's own lead-in.
      if (lower === "only" && next && !context.state.consumed.has(next.index) &&
          PRN_REASON_LEAD_INS.has(normalizeTokenLower(next))) {
        tokens.push(leadIn);
        cursor += 1;
        continue;
      }
      if (PRN_REASON_LEAD_INS.has(lower)) {
        // A consumed conditional marker owns the same predicate as a standalone lead.
        hasConditionalReasonLead = hasConditionalReasonLead || PRN_STANDALONE_REASON_LEADS.has(lower);
        tokens.push(leadIn);
        cursor += 1;
        continue;
      }
      break;
    }

    const reasonTokens: Token[] = [];
    const absent = closedNeed ? undefined : absentFindingAt(context, cursor);
    if (absent) {
      tokens.push(...absent);
      reasonTokens.push(...absent);
      cursor += absent.length;
      closedNeed = true;
    }
    for (; !closedNeed && cursor < context.limit; cursor += 1) {
      const candidate = context.tokens[cursor];
      if (!candidate || context.state.consumed.has(candidate.index)) {
        break;
      }
      // Keep a preposition with its complete administration event. Only
      // a selected indication spanning that event can take precedence.
      if (reasonTokens.length && cursor >= selectedReasonEnd &&
          (EVENT_PREPOSITIONS.has(normalizeTokenLower(candidate)) ||
            MEAL_RELATION_BY_TOKEN.has(normalizeTokenLower(candidate)))) {
        const event = eventTimingPhraseRule().match(context, cursor).find(sign =>
          (sign.synsem.head.schedule?.when?.length || sign.synsem.head.schedule?.eventAlternatives?.length) &&
          sign.synsem.head.schedule.attachmentClass !== "procedure");
        if (event) {
          const end = cursor + event.tokens.length;
          if (selectedPrnReasonEnd(context, reasonTokens, cursor, end, true) === end) selectedReasonEnd = end;
          else {
            // A registered indication may continue past the event phrase.
            const longer = selectedPrnReasonEnd(context, reasonTokens, cursor, context.limit) ?? -1;
            if (longer <= end) break;
            selectedReasonEnd = longer;
          }
        }
      }
      // A complete PRN modifier can precede its cadence without an
      // indication. An explicit reason introducer still selects its noun.
      if (cursor >= selectedReasonEnd && endsPrnReasonAt(context, cursor, reasonTokens.length > 0, cursor === modifierEnd)) {
        // A bare reason may start with a schedule word. Only the complete
        // selected nominal can take that word away from a real cadence.
        if (cursor !== modifierEnd || reasonTokens.length || !isScheduleLead(context, cursor) ||
            endsPrnReasonAt(context, cursor, false)) break;
        selectedReasonEnd = selectedPrnReasonEnd(context, [candidate], cursor + 1) ?? -1;
        if (selectedReasonEnd <= cursor) {
          // The ordinary PRN noun can be uncoded. A daypart alone is
          // still a clock, as is a daypart followed by another schedule.
          const position = EVENT_TIMING_TOKENS[normalizeTokenLower(candidate)];
          const next = context.tokens[cursor + 1];
          if (!position || !quantityTokenAvailable(context, cursor + 1) ||
              endsPrnReasonAt(context, cursor + 1, true) ||
              !canStartPrnReasonAtom(context, cursor + 1) &&
              !(DOSE_TARGET_DAYPART_CLOCK_RANGES.has(position) && next.kind === LexKind.Word &&
                !PRN_REASON_COORDINATORS.has(normalizeTokenLower(next)))) break;
        }
      }
      // "PRN only" and "for pain only": a closing restrictor is not an indication.
      if (normalizeTokenLower(candidate) === "only" &&
          (!reasonTokens.length || isKnownPrnReasonText(context, joinTokenText(reasonTokens))) &&
          (cursor + 1 >= context.limit || isPunctuation(normalizeTokenLower(context.tokens[cursor + 1])))) {
        tokens.push(candidate);
        break;
      }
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
    }

    const rawReasonText = reasonTokens
      .map((token) => token.original)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    const reasonText = rawReasonText.replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
    // A second measured guard may have no consequent. It cannot give
    // an earlier dose a new, implicit PRN indication.
    if (hasConditionalReasonLead && !modifierEnd && reasonTokens.length &&
        medicationConditionLexicalFeatures(context.options?.locale).tokenCue.test(lead.original)) {
      const atom = medicationConditionAtomLexeme(reasonText, medicationConditionLexicalFeatures(context.options?.locale)).expression;
      if (atom?.kind === "predicate" && atom.value.kind === "measurement") return [];
    }
    const range = rangeFromTokens(reasonTokens);
    const reasonAtoms = parsePrnReasonAtoms(context, reasonTokens, {
      predicative: hasConditionalReasonLead
    });
    const primaryRequest = reasonAtoms[0]?.request;
    const canonical = normalizeSymptomKey(reasonText);
    return [
      lexicalSign({
        type: "prn-sign",
        rule: "hpsg.lex.prn",
        tokens,
        synsem: {
          head: {},
          valence: {
            prn: {
              enabled: true,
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
                  lookupRequest: atom.request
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
      })
    ];
  });
  return rule;
}

const PRN_LEXICAL_RULE = createPrnLexicalRule();
const PRN_NOMINAL_RULE = createPrnLexicalRule(false);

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
  if (!complete) {
    const onset = symptomOnsetMatch(context, start);
    const end = onset?.tokens[onset.tokens.length - 1].sourceEnd;
    return end !== undefined && end <= boundary ? end : undefined;
  }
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
export function prnAt(context: HpsgClauseContext, start: number): HpsgSign[] {
  const cached = context.clinicalCache.prnLookahead?.get(start);
  if (cached) return cached;
  const signs = PRN_LEXICAL_RULE.match(context, start);
  // Retain checked denials beside nominal evidence, but do not allocate a
  // result entry for every ordinary token visited by the lexical chart.
  if (signs.length || context.clinicalCache.prnNominalLookahead?.has(start)) {
    (context.clinicalCache.prnLookahead ??= new Map()).set(start, signs);
  }
  return signs;
}

export function prnLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.prn", prnAt);
}
