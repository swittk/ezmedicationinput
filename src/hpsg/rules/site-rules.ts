import { argumentPresentation, type PresentationArgument } from "../argument-presentation";
import { mapIntervalUnit } from "../../timing-period";
import { adjacentMedicationAmountStart, quantityTokenAvailable } from "../quantity-lexicon";
import { getBodySiteAdministrationTargetCount } from "../../body-site-target";
import { hasIndependentEventTime, compactCadenceAt, semanticActivityWindowAt, monthlyOrdinalWeekdayParts, eventOffsetQuantityAt, startsQualifiedEventOffset } from "./timing-rules";
import { doseLexicalRule, explicitDoseLexicalEnd } from "./core-rules";
import {
  DEFAULT_BODY_SITE_SNOMED,
  BODY_SITE_LATERALITIES,
  DEFAULT_ROUTE_SYNONYMS,
  EVENT_TIMING_TOKENS,
  TIMING_ABBREVIATIONS,
  WORD_FREQUENCIES,
  normalizeBodySiteKey
} from "../../maps";
import { getDayOfWeekMeaning, getPrimarySiteMeaningCandidate, getRouteMeaning, hasDayOfWeekMeaning, hasEventTimingMeaning, hasTimingAbbreviationMeaning } from "../../lexer/meaning";
import { LexKind } from "../../lexer/token-types";
import { Token } from "../../parser-state";
import { AdviceArgumentRole, RouteCode, type AdviceArgument, type BodySiteDefinition, type TextRange } from "../../types";
import { siteAbbreviationEnd, suffixedSiteAt, isBodySiteNominalModifier, bodySiteModifierNominalAt, bodySiteModifierHasLocativeGovernor, resolveBodySiteLexemeMeaning, resolveBodySiteAnatomyDefinition, routeHintFromAnatomy, resolveBodySiteRestrictionPredicate, lookupBodySiteDefinition, registeredBodySitePrefixes, type ResolvedBodySitePhrase } from "../../body-site-grammar";
import { lateralBodySiteDefinition, registeredBilateralBodySiteDefinition, unilateralBodySiteComplement } from "../../body-site-target";
import { SNOMED_CT_BILATERAL_QUALIFIER_CODE } from "../../snomed";
import { resolveMedicationInstructionAction } from "../../instruction-action-terminology";
import { conditionalDirectiveBoundaryAt } from "../constructions";
import { directiveSurfaceLicensed } from "../../instruction-action-parser";
import { configuredInstructionConcept, resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import { exactSourceTokenIndex } from "../source-ranges";
import { resolveSymptomDefinition } from "../../symptom-terminology";
import {
  BODY_SITE_LOCATIVE_LEAD_TOKENS,
  relationHasGrammarFeature,
  relationHasSemanticClass,
  resolveActionRelationSurface,
  resolveActionRelationSurfaceCandidates
} from "../../relation-terminology";
import { inferRouteFromContext } from "../../context";
import { baseLanguageTag } from "../../localization";
import { withMedicationSourceI18n } from "../../locale-detection";
import { normalizeUnit } from "../../unit-lexicon";
import { ALTERNATE_INTERVAL_LEADS } from "../lexical-classes";
import {
  EVERY_INTERVAL_TOKENS,
  governedWeekdayComplementEnd,
  FREQUENCY_NUMBER_WORDS,
  FREQUENCY_SIMPLE_WORDS,
  FREQUENCY_TIMES_WORDS,
  mapFrequencyAdverb,
} from "../timing-lexicon";
import {
  ACTION_COORDINATION_CONNECTORS,
  ACTION_SEQUENCE_MARKERS,
  BODY_SITE_BARE_NOMINAL_PREFIXES,
  BODY_SITE_PARTITIVE_HEADS,
  BODY_SITE_POSTPOSITIVE_MODIFIERS,
  BODY_SITE_FEATURE_SCORE_BONUS,
  CLOCK_LEAD_TOKENS,
  DURATION_LEAD_TOKENS,
  DURATION_ARGUMENT_LEAD_TOKENS,
  DOSE_COMPARATOR_PREFIXES,
  doseComparatorNumberAt,
  EVENT_ARTICLE_TOKENS,
  INSTRUCTION_NOMINAL_ARTICLES,
  EXTERNAL_SITE_LOCATIVE_PREFIXES,
  EYE_SITE_ABBREVIATIONS,
  INSTRUCTION_START_WORDS,
  NON_OCULAR_DOSE_UNITS,
  NON_SITE_ANCHORED_PHRASES,
  parseClockToken,
  OCULAR_ROUTE_CODES,
  PRN_LEADS,
  PRN_STANDALONE_REASON_LEADS,
  isPerDoseMarker,
  SITE_ANCHORS,
  ROUTE_SITE_PREPOSITIONS,
  SITE_DISPLAY_FILLERS,
  SITE_MULTIPLICITY_WORDS,
  SITE_RELATIVE_MARKERS,
  SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR,
  SITE_SELF_DISPLAY_ANCHORS,
  SITE_TRAILING_INSTRUCTION_WORDS,
  coordinationConnectorKind
} from "../lexical-classes";
import {
  HpsgClauseContext,
  nextDayOnsetAt,
  sourceRangeOverlapsContextDate,
  isAmPmLower,
  clockFieldToken,
  registeredSiteSpan,
  isClockLikeLower,
  isPunctuation,
  isMedicationGuardMarker,
  joinTokenText,
  lexicalRule,
  normalizeTokenLower,
  rangeFromTokens,
  tokensAvailable
} from "../rule-context";
import { HpsgLexicalRule, HpsgSign, type HpsgSynsem, type HpsgSiteFeature, lexicalSign } from "../signature";
import { actionArgumentSpan, coveringFrames, framesStartingAt, selectedActionValenceAt } from "../procedural-context";
import { BODY_SITE_SOURCE_LEAD_PREFIXES } from "../../body-site-context-terminology";
import { productRouteHint } from "./product-route";
import {
  startsMaximumCountLead,
  hasSymptomOnsetPrnAt,
  tokenBelongsToContextualPrnReasonLead
} from "./prn-rules";

function inheritedLateralSite(context: HpsgClauseContext, token: Token) {
  if (!context.inheritedSite) return undefined;
  // An exact configured site remains selected even when its provider supplies
  // wording without an anatomical code.
  if (context.options?.siteCodeMap &&
      resolveBodySiteLexemeMeaning(joinTokenText([token]), context.options.siteCodeMap)?.definition) return undefined;
  const lower = normalizeTokenLower(token);
  const laterality = BODY_SITE_LATERALITIES.find(value =>
    value.textPrefix === lower && value.textPrefix !== "both");
  return laterality && lateralBodySiteDefinition(context.inheritedSite, laterality.code, context.options?.siteCodeMap);
}

/** A side alone is an open anatomical complement, not a completed Site. */
function lateralSiteComplementSign(
  context: HpsgClauseContext, tokens: Token[], nominal: Token,
  suffix?: typeof BODY_SITE_LATERALITIES[number]
): HpsgSign | undefined {
  const lower = normalizeTokenLower(nominal);
  const laterality = suffix ?? unilateralBodySiteComplement(lower);
  if (!laterality) return undefined;
  const range = { start: nominal.sourceStart, end: tokens[tokens.length - 1].sourceEnd };
  const sourceText = context.state.input.slice(range.start, range.end);
  const governor = tokens[0] === nominal ? undefined
    : resolveActionRelationSurface(normalizeTokenLower(tokens[0]));
  return lexicalSign({
    type: "site-sign", rule: "hpsg.lex.site.lateral-complement", tokens,
    synsem: { head: {}, valence: { site: {
      lateralComplement: laterality.code, lateralComplementRequired: true, text: sourceText, source: "text", range,
      locativeGovernor: relationHasSemanticClass(governor, "locative") ? governor : undefined,
      lookupRequest: { originalText: sourceText, text: sourceText, normalized: suffix ? sourceText : lower,
        canonical: suffix ? sourceText : lower, isProbe: false, inputText: context.state.input, sourceText, range }
    } }, cont: { clauseKind: "administration" } },
    siteTokenIndices: suffix ? tokens.map(token => token.index) : [nominal.index], score: tokens[0] === nominal ? 9 : 11
  });
}

/** Shared lexical boundaries for site attachment and site coordination. */
function temporalRelationStarts(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens[index];
  if (!token) return false;
  return context.dateSpans.some(span =>
    span.start === token.sourceStart && span.relation !== 'event'
  );
}

function scheduleStarts(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens[index];
  if (!token) return false;
  const lower = normalizeTokenLower(token);
  return Boolean(
    temporalRelationStarts(context, index) ||
    WORD_FREQUENCIES[lower] ||
    FREQUENCY_SIMPLE_WORDS[lower] !== undefined ||
    FREQUENCY_NUMBER_WORDS[lower] !== undefined ||
    FREQUENCY_TIMES_WORDS.has(lower) ||
    EVERY_INTERVAL_TOKENS.has(lower) ||
    ALTERNATE_INTERVAL_LEADS.has(lower) ||
    mapFrequencyAdverb(lower) ||
    mapIntervalUnit(lower) ||
    hasTimingAbbreviationMeaning(token) ||
    hasEventTimingMeaning(token) ||
    hasDayOfWeekMeaning(token) ||
    isClockLikeLower(lower)
  );
}

function coordinationLeadsToSchedule(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens[index];
  if (!token || !ACTION_COORDINATION_CONNECTORS.has(normalizeTokenLower(token))) return false;
  return scheduleStarts(context, index + 1);
}

const SITE_SCOPE_BOUNDARY_WORDS = new Set(["during", "depending", "according", "not", "as"]);

function siteCoordinatorSpan(context: HpsgClauseContext, index: number): number {
  const token = context.tokens[index];
  if (!token) return 0;
  if (token.original === ",") {
    const next = context.tokens[index + 1];
    return next && coordinationConnectorKind(normalizeTokenLower(next)) !== "unknown" ? 2 : 1;
  }
  return coordinationConnectorKind(normalizeTokenLower(token)) === "unknown" ? 0 : 1;
}

export function coordinatedRightSiteTokens(
  context: HpsgClauseContext,
  index: number
): Token[] | undefined {
  const connectorSpan = siteCoordinatorSpan(context, index);
  if (!connectorSpan) return undefined;
  const rightStart = index + connectorSpan;
  const first = context.tokens[rightStart];
  if (!first || context.state.consumed.has(first.index)) return;
  // Consult the actual lexical Site daughters, including registered custom
  // multiword nominals. A repeated locative still selects the same typed noun.
  const governor = normalizeTokenLower(first);
  let noun = SITE_ANCHORS.has(governor) ? rightStart + 1 : rightStart;
  let end = noun;
  while (noun < context.limit) {
    if (bareSiteHasSign(context, noun)) for (const sign of context.clinicalCache.siteLookahead!.get(noun)!) {
      const site = sign.synsem.valence.site;
      if (site && !site.lateralComplementRequired && site.range && sign.span.end > end) end = sign.span.end;
    }
    if (!EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[noun]))) break;
    noun++;
  }
  return end > noun ? context.tokens.slice(rightStart, end) : undefined;
}

/** A coordinator belongs to a site phrase only when it links two typed site atoms. */
function startsSiteCoordination(
  context: HpsgClauseContext,
  index: number,
  leftTokens: Token[]
): boolean {
  if (!leftTokens.length) return false;
  const connectorSpan = siteCoordinatorSpan(context, index);
  if (!connectorSpan) return false;
  const rightTokens = coordinatedRightSiteTokens(context, index);
  if (!rightTokens) {
    // A separately measured lateral daughter ends this nominal even if it
    // cannot inherit a head. Only the native join may resolve that valence.
    const first = index + connectorSpan;
    const token = context.tokens[first], side = token && unilateralBodySiteComplement(normalizeTokenLower(token));
    if (!side || !explicitDoseLexicalEnd(context.tokens, first + 1, context.options, context.limit)) return false;
    const left = resolveBodySiteLexemeMeaning(joinTokenText(leftTokens), context.options?.siteCodeMap,
      { bodySiteContext: context.options?.context?.bodySiteContext });
    return !!left?.definition;
  }

  // A coded composite or explicitly counted bilateral site (for example
  // "left and right eyebrows") is one lexical target. A display-only alias
  // such as "groin and axilla" still licenses its two coded site daughters.
  const connectorTokens = context.tokens.slice(index, index + connectorSpan);
  const whole = resolveBodySiteLexemeMeaning(
    joinTokenText([...leftTokens, ...connectorTokens, ...rightTokens]),
    context.options?.siteCodeMap,
    { bodySiteContext: context.options?.context?.bodySiteContext }
  );
  return !whole?.coding && !whole?.definition?.administrationTargetCount;
}

function anchoredModifierLeadsToResolvableSite(
  context: HpsgClauseContext,
  start: number
): boolean {
  const maxEnd = Math.min(context.limit, start + 5);
  const attributive = isBodySiteNominalModifier(normalizeTokenLower(context.tokens[start]));
  for (let index = start + 1; index < maxEnd; index += 1) {
    const candidate = context.tokens[index];
    if (!candidate || context.state.consumed.has(candidate.index) || isPunctuation(normalizeTokenLower(candidate))) break;
    const phrase = attributive ? candidate.original : joinTokenText(context.tokens.slice(start, index + 1));
    const resolved = resolveBodySiteLexemeMeaning(phrase, context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    });
    if (resolved?.coding || resolved?.definition || resolved?.spatialRelation?.targetCoding) return true;
  }
  return false;
}

function relationIntroducesNonSiteComplement(
  context: HpsgClauseContext,
  index: number,
  relations: ReturnType<typeof resolveActionRelationSurfaceCandidates>
): boolean {
  const token = context.tokens[index];
  if (!token || !relations.length) return false;
  // A licensed clock complement owns its relation before site collection.
  if (relations.some(relation => relationHasGrammarFeature(relation, "timeComplement"))) {
    const clock = parseClockToken(context.tokens[index + 1], context.tokens[index + 2]);
    if (clock && tokensAvailable(context, index + 1, clock.tokens.length)) return true;
  }
  for (let cursor = index + 1; cursor < Math.min(context.limit, index + 4); cursor += 1) {
    const candidate = context.tokens[cursor];
    if (!candidate || context.state.consumed.has(candidate.index) || isPunctuation(normalizeTokenLower(candidate))) {
      break;
    }
    if (EVENT_TIMING_TOKENS[normalizeTokenLower(candidate)]) return true;
  }
  return false;
}

function coordinationStartsAction(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens[index];
  if (!token || !ACTION_COORDINATION_CONNECTORS.has(normalizeTokenLower(token))) return false;
  const next = context.tokens[index + 1];
  return Boolean(
    next &&
    !context.state.consumed.has(next.index) &&
    (resolveMedicationInstructionAction(normalizeTokenLower(next), context.options) ||
      // Reuse the typed procedural action inventory for multiword heads
      // ("and let dissolve", "and lie down"), rather than treating their
      // auxiliary words as part of the anatomical site.
      framesStartingAt(context, next.sourceStart).length)
  );
}

function actionStartsAtSiteBoundary(token: Token, lower: string, context: HpsgClauseContext): boolean {
  const action = resolveMedicationInstructionAction(lower, context.options);
  if (!action) return false;
  if (!action.directiveOnlyAliases || action.directiveOnlyAliases.indexOf(lower) < 0) return true;
  const position = context.tokens[token.index] === token ? token.index : context.tokens.indexOf(token);
  return position >= 0 && directiveSurfaceLicensed(context.tokens, position, at => conditionalDirectiveBoundaryAt(context, at));
}

function siteBoundary(token: Token, context: HpsgClauseContext, allowRelativeMarker = false, routePresent?: boolean): boolean {
  const lower = normalizeTokenLower(token);
  if (SITE_MULTIPLICITY_WORDS.has(lower)) {
    return false;
  }
  if (
    isPunctuation(lower) ||
    BODY_SITE_POSTPOSITIVE_MODIFIERS.has(lower) && isMedicationGuardMarker(context, token.index) ||
    PRN_LEADS.has(lower) ||
    PRN_STANDALONE_REASON_LEADS.has(lower) ||
    // The selected per-dose marker introduces the amount, outside the site.
    isPerDoseMarker(lower) ||
    (DURATION_LEAD_TOKENS.has(lower) || DURATION_ARGUMENT_LEAD_TOKENS.has(lower)) ||
    SITE_TRAILING_INSTRUCTION_WORDS.has(lower) ||
    // A lexical surface can license a relative marker even when its
    // normalized form names a different locative relation.
    (!allowRelativeMarker && (SITE_RELATIVE_MARKERS.has(token.lower) || SITE_RELATIVE_MARKERS.has(lower))) ||
    SITE_SCOPE_BOUNDARY_WORDS.has(lower) ||
    INSTRUCTION_START_WORDS.has(lower) ||
    actionStartsAtSiteBoundary(token, lower, context) ||
    productRouteHint(lower) ||
    TIMING_ABBREVIATIONS[lower] ||
    WORD_FREQUENCIES[lower] ||
    FREQUENCY_SIMPLE_WORDS[lower] !== undefined ||
    FREQUENCY_NUMBER_WORDS[lower] !== undefined ||
    FREQUENCY_TIMES_WORDS.has(lower) ||
    EVENT_TIMING_TOKENS[lower] ||
    isClockLikeLower(lower) ||
    isAmPmLower(lower) ||
    EVERY_INTERVAL_TOKENS.has(lower) ||
    ALTERNATE_INTERVAL_LEADS.has(lower) ||
    mapFrequencyAdverb(lower) ||
    mapIntervalUnit(lower)
  ) return true;
  // A registered route or dose unit owns its token unless the same surface is anatomical.
  // Resolve this ambiguity only for those candidates, using the site owner.
  if ((!(routePresent ?? Boolean(getRouteMeaning(token) || context.options?.routeMap?.[lower])) && !normalizeUnit(lower, context.options)) ||
      getPrimarySiteMeaningCandidate(token)) return false;
  const site = resolveBodySiteLexemeMeaning(lower, context.options?.siteCodeMap, {
    bodySiteContext: context.options?.context?.bodySiteContext
  }, true);
  if (site?.coding || site?.definition) return false;
  if (!BODY_SITE_PARTITIVE_HEADS.has(lower) && !BODY_SITE_LOCATIVE_LEAD_TOKENS.has(lower)) return true;
  // A complete registered site phrase can also own an ambiguous route head.
  return !anchoredModifierLeadsToResolvableSite(context, token.index);
}

function trimBraceRange(
  input: string,
  range: { start: number; end: number } | undefined
): { start: number; end: number } | undefined {
  if (!range) {
    return undefined;
  }
  let start = range.start;
  let end = range.end;
  while (start < end && /[\s{}]/.test(input[start] ?? "")) {
    start += 1;
  }
  while (end > start && /[\s{}]/.test(input[end - 1] ?? "")) {
    end -= 1;
  }
  return { start, end };
}

/** Only the selected definition's actual per-target form distributes an
 * amount. An anatomical code or paired target count alone does not. */
function distributiveSite(definition: BodySiteDefinition | undefined, source: string): true | undefined {
  if (!definition || !definition.perTargetText && !definition.perTargetI18n && !definition.perTargetAliases) return undefined;
  const key = normalizeBodySiteKey(source);
  if (definition.perTargetText && normalizeBodySiteKey(definition.perTargetText) === key) return true;
  if (definition.perTargetI18n) for (const locale in definition.perTargetI18n)
    if (normalizeBodySiteKey(definition.perTargetI18n[locale]) === key) return true;
  if (definition.perTargetAliases) for (const alias of definition.perTargetAliases)
    if (normalizeBodySiteKey(alias) === key) return true;
  return undefined;
}

/**
 * A typed internal locative can inherit the route of its anatomical target:
 * for example, a product placed INSIDE an ocular site uses the ocular route.
 * External locatives do not inherit that route, and a product-only default
 * must not erase the more specific licensed internal-site interpretation.
 */
function routeHintForSite(
  resolved: ResolvedBodySitePhrase | undefined, customSiteMap?: Record<string, BodySiteDefinition>
): RouteCode | undefined {
  const definition = resolved?.definition ?? DEFAULT_BODY_SITE_SNOMED[resolved?.canonical ?? ""];
  const direct = routeHintFromAnatomy(definition, resolved?.resolutionCanonical ?? resolved?.canonical ?? "");
  if (direct) return direct;
  const features = resolved?.features;
  if (features?.kind !== "locative" || features.relation !== "inside") return undefined;
  const selected = resolveBodySiteAnatomyDefinition(features.target.canonical, customSiteMap);
  if (selected) return routeHintFromAnatomy(selected, features.target.canonical, true);
  const target = features.target.kind === "nominal"
    ? features.target.canonical
    : features.target.whole.canonical;
  // A locative nominal carries its grammatical determiner separately from
  // anatomy. Resolve the anatomical head using the existing lexical article
  // class, not the entire source phrase ("the left lower eyelid").
  const words = target.split(" ");
  const nounStart = BODY_SITE_BARE_NOMINAL_PREFIXES.has(words[0]) ? 1 : 0;
  const canonical = words.slice(nounStart).join(" ");
  const anatomy = resolveBodySiteAnatomyDefinition(canonical, customSiteMap);
  return routeHintFromAnatomy(anatomy, canonical, true);
}

function shouldUseSiteRouteHint(sourceText: string, routeHint: RouteCode | undefined): routeHint is RouteCode {
  if (!routeHint || !SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR.has(routeHint)) {
    return false;
  }
  const first = normalizeBodySiteKey(sourceText).split(" ")[0];
  return !EXTERNAL_SITE_LOCATIVE_PREFIXES.has(first);
}


function anchorTargetsTypedNonSiteConcept(
  context: HpsgClauseContext,
  start: number
): boolean {
  const current = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
  if (!current || !resolveActionRelationSurface(normalizeTokenLower(current))) return false;
  // A closed anatomical daughter owns this complement. A later Action cannot
  // reclassify that Site through the non-site lexical lookahead below.
  if (bareSiteHasSign(context, start + 1)) return false;
  for (let cursor = start + 1; cursor < Math.min(context.limit, start + 4); cursor += 1) {
    const candidate = context.tokens[cursor];
    if (!candidate || context.state.consumed.has(candidate.index)) break;
    const lower = normalizeTokenLower(candidate);
    if (isPunctuation(lower)) break;
    if (cursor > start + 1 && SITE_TRAILING_INSTRUCTION_WORDS.has(lower)) break;
    if (
      isBodySiteNominalModifier(lower) &&
      anchoredModifierLeadsToResolvableSite(context, cursor)
    ) {
      continue;
    }
    const concept = resolveMedicationInstructionConcept(lower, context.options);
    if (!concept) continue;
    return concept.role !== AdviceArgumentRole.Site && concept.role !== AdviceArgumentRole.Destination;
  }
  return false;
}

function contextSuggestsNonOcularSite(context: HpsgClauseContext): boolean {
  const dosageForm = context.options?.context?.dosageForm?.trim().toLowerCase().replace(/\s+/g, " ");
  const route = inferRouteFromContext(context.options?.context ?? undefined) ??
    (dosageForm ? productRouteHint(dosageForm) : undefined);
  return Boolean(route && !OCULAR_ROUTE_CODES.has(route));
}

function shouldSuppressEyeSiteAbbreviation(
  context: HpsgClauseContext,
  start: number,
  lower: string,
  governorStart: number | undefined
): boolean {
  return EYE_SITE_ABBREVIATIONS.has(lower) && contextSuggestsNonOcularSite(context);
}

function siteRelativeMarkerSign(
  token: Token,
  lower: string
): HpsgSign | undefined {
  // Relation normalization must preserve ambiguity until the selecting
  // construction is known. Thai `ที่` is commonly normalized to locative
  // AT, but in a site-relative daughter its original surface licenses WHERE.
  const marker = SITE_RELATIVE_MARKERS.get(token.lower) ?? SITE_RELATIVE_MARKERS.get(lower);
  if (!marker) return undefined;
  return lexicalSign({
    type: "site-relative-marker-sign",
    rule: "hpsg.lex.site.relative-marker",
    tokens: [token],
    synsem: {
      head: {},
      valence: {},
      cont: {
        siteRelativeMarker: {
          relation: marker.relation,
          range: { start: token.sourceStart, end: token.sourceEnd }
        }
      }
    }
  });
}

function sitePredicateEndsBefore(
  context: HpsgClauseContext,
  index: number,
  predicateStart: number
): boolean {
  const token = context.tokens[index];
  if (!token) return true;
  const lower = normalizeTokenLower(token);
  if (
    isPunctuation(lower) ||
    temporalRelationStarts(context, index) ||
    coordinationLeadsToSchedule(context, index) ||
    startsMaximumCountLead(context, index) ||
    coordinationStartsAction(context, index) ||
    Boolean(coordinatedRightSiteTokens(context, index)) ||
    ACTION_SEQUENCE_MARKERS.has(lower) ||
    (index > predicateStart && siteBoundary(token, context))
  ) return true;

  if (!SITE_ANCHORS.has(lower)) return false;
  for (let cursor = index + 1; cursor < Math.min(context.limit, index + 4); cursor += 1) {
    const next = context.tokens[cursor];
    if (!next || context.state.consumed.has(next.index)) return false;
    const nextLower = normalizeTokenLower(next);
    if (SITE_DISPLAY_FILLERS.has(nextLower)) continue;
    return Boolean(
      isClockLikeLower(nextLower) ||
      getDayOfWeekMeaning(next) ||
      sourceRangeOverlapsContextDate(context, next.sourceStart, next.sourceEnd) ||
      EVENT_TIMING_TOKENS[nextLower] ||
      TIMING_ABBREVIATIONS[nextLower] ||
      WORD_FREQUENCIES[nextLower] ||
      FREQUENCY_SIMPLE_WORDS[nextLower] !== undefined
    );
  }
  return false;
}

function sitePredicateSign(
  context: HpsgClauseContext,
  start: number
): HpsgSign | undefined {
  const previous = context.tokens[start - 1];
  if (!previous || !(
    SITE_RELATIVE_MARKERS.has(previous.lower) ||
    SITE_RELATIVE_MARKERS.has(normalizeTokenLower(previous))
  )) {
    return undefined;
  }
  const predicateTokens: Token[] = [];
  for (let cursor = start; cursor < context.limit; cursor += 1) {
    const token = context.tokens[cursor];
    if (!token || context.state.consumed.has(token.index)) break;
    if (sitePredicateEndsBefore(context, cursor, start)) break;
    predicateTokens.push(token);
  }
  if (!predicateTokens.length) return undefined;

  const text = joinTokenText(predicateTokens);
  const range = rangeFromTokens(predicateTokens);
  if (!range) return undefined;

  return lexicalSign({
    type: "site-predicate-sign",
    rule: "hpsg.lex.site.restriction-predicate",
    tokens: predicateTokens,
    synsem: {
      head: {},
      valence: {},
      cont: {
        sitePredicate: resolveBodySiteRestrictionPredicate(text, range)
      }
    }
  });
}

/** Opaque-source admission defers to the same relative-site daughters as the chart. */
export function siteRelativeHasSign(context: HpsgClauseContext, start: number): boolean {
  const token = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
  return Boolean(token && (siteRelativeMarkerSign(token, normalizeTokenLower(token)) ||
    sitePredicateSign(context, start)));
}

const NON_SITE_ANCHORED_PARTS = Array.from(
  NON_SITE_ANCHORED_PHRASES, (surface) => surface.split(" ")
);

/** A reference head can request the very same anchored Site signs before
 * the chart reaches their position. The regular lexical pass still checks
 * availability and independently established quantity ownership. */
/** A registered, text-selected anatomical site can be a complete
 * recipient even when its entry carries no code. Keep the original
 * nominal and its source range. A pending lookup or a destination
 * cannot establish an independent boundary. */
export function timedSiteNominal(site: NonNullable<HpsgSynsem["valence"]["site"]>): string | undefined {
  const request = site.lookupRequest, span = site.range;
  if (site.source !== "text" || !span || !site.routeHint || !site.text || site.destination ||
      site.spatialRelation || site.restrictions?.length || site.lateralComplementRequired ||
      !request || request.isProbe || request.nominalModifiers?.length ||
      request.range?.start !== span.start || request.range.end !== span.end ||
      normalizeBodySiteKey(request.text) !== request.canonical) return;
  const entry = DEFAULT_BODY_SITE_SNOMED[request.canonical];
  if (entry?.text === site.text && entry.routeHint === site.routeHint &&
      (site.coding?.code || !entry.coding && !site.coding)) return entry.text;
}

/** A nominal can establish an independent recipient only on its actual
 * anatomical reading. Use the same typed daughter before and after packing. */
export function independentSite(site: NonNullable<HpsgSynsem["valence"]["site"]>): boolean {
  return !!(site.range && (site.coding?.code || timedSiteNominal(site)) && !site.coordination &&
    !site.lateralComplement && !site.locationOnly && site.attachmentClass !== "procedure");
}
export function selectedAnchoredSites(context: HpsgClauseContext, start: number): HpsgSign[] {
  const cache = context.clinicalCache.anchoredSiteLookahead ??= new Map();
  let signs = cache.get(start);
  if (!signs) {
    signs = siteLexicalRule().match(context, start);
    cache.set(start, signs);
  }
  return signs;
}

/** An explicit selected argument governor owns its site constituent. Without
 * one, procedure-owned anatomy cannot become the medication site. */
export function siteLexicalRule(governorStart?: number): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.site", (context, start) => {
    const token = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!token) {
      return [];
    }
    const signs: HpsgSign[] = [];
    const lower = normalizeTokenLower(token);
    if (token.original === "," && start > 0 && governorStart === undefined && start + 1 < context.limit &&
        quantityTokenAvailable(context, start + 1) && SITE_ANCHORS.has(normalizeTokenLower(context.tokens[start + 1]))) {
      // A comma can separate the Amount from an anchored Site ("Apply 1 patch, to the left arm daily").
      const next = context.tokens[start + 1];
      return matchAnchoredSite(context, start + 1, next, normalizeTokenLower(next), [])
        .filter(sign => sign.synsem.valence.site?.range && !sign.synsem.valence.site.lateralComplementRequired)
        .map(sign => lexicalSign({ type: "site-sign", rule: "hpsg.lex.site.anchored", tokens: [token, ...sign.tokens],
          synsem: sign.synsem, siteTokenIndices: sign.siteTokenIndices, score: sign.score }));
    }
    // A licensed "at ~100 mL/hr" rate is not an unknown body site.
    // Reuse the preceding clinical lexical contribution; no extra scan.
    if (context.clinicalCache.quantityTokenIndices?.has(token.index)) return signs;
    const requested = governorStart === undefined && context.clinicalCache.anchoredSiteLookahead?.get(start);
    if (requested) return requested;
    // The complete licensed NEXT + day/daypart nominal owns its modifier.
    // Outside that constituent, ordinary site anchoring remains available.
    const nextDay = nextDayOnsetAt(context.tokens, start, context.limit);
    if (nextDay && tokensAvailable(context, start, nextDay.tokenEnd - start)) return signs;
    const relativeMarker = siteRelativeMarkerSign(token, lower);
    // Thai ที่ can introduce either a relative site predicate or a plain
    // administration site. Keep both daughters for the chart to select.
    if (relativeMarker && !SITE_ANCHORS.has(lower) && !getPrimarySiteMeaningCandidate(token)) return [relativeMarker];
    if (relativeMarker) signs.push(relativeMarker);
    const predicate = sitePredicateSign(context, start);
    if (predicate) return [predicate];
    if (
      tokenBelongsToContextualPrnReasonLead(context, start) ||
      hasSymptomOnsetPrnAt(context, start) ||
      anchorTargetsTypedNonSiteConcept(context, start)
    ) {
      return signs;
    }
    const siteCandidate = getPrimarySiteMeaningCandidate(token);
    if (siteCandidate) {
      matchSiteAbbreviation(context, start, token, lower, governorStart, siteCandidate, signs);
    }
    // Registered anatomical spatial relations (under, below, around, ...)
    // are also locative heads, not stray leftovers outside site grammar.
    if (!SITE_ANCHORS.has(lower) && !SITE_SELF_DISPLAY_ANCHORS.has(lower)) {
      return signs;
    }
    return matchAnchoredSite(context, start, token, lower, signs);
  });
}
function matchSiteAbbreviation(
  context: HpsgClauseContext,
  start: number,
  token: Token,
  lower: string,
  governorStart: number | undefined,
  siteCandidate: NonNullable<ReturnType<typeof getPrimarySiteMeaningCandidate>>,
  signs: HpsgSign[]
): void {
  const previous = context.tokens[start - 1];
  const previousRoutePhrase = previous && !context.state.consumed.has(previous.index)
    ? `${normalizeTokenLower(previous)} ${normalizeTokenLower(token)}`
    : undefined;
  // The selected lexical abbreviation proves a Site even when the action
  // parser retained the same source as an otherwise untyped object.
  if (
    !(previousRoutePhrase && DEFAULT_ROUTE_SYNONYMS[previousRoutePhrase]) &&
    !shouldSuppressEyeSiteAbbreviation(context, start, lower, governorStart)
  ) {
    const end = siteAbbreviationEnd(context.tokens, start, context.limit, cursor =>
      !context.state.consumed.has(context.tokens[cursor].index) && !isMedicationGuardMarker(context, cursor));
    const abbreviationTokens = context.tokens.slice(start, end);
    const abbreviationText = abbreviationTokens.length > 1
      ? `${siteCandidate.text} ${joinTokenText(abbreviationTokens.slice(1))}` : siteCandidate.text;
    const resolvedCandidate = resolveBodySiteLexemeMeaning(abbreviationText, context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    });
    signs.push(
      lexicalSign({
        type: "site-sign",
        rule: "hpsg.lex.site.abbreviation",
        tokens: abbreviationTokens,
        synsem: {
          head: { route: siteCandidate.route ? { code: siteCandidate.route } : undefined },
          valence: {
            site: {
              text: resolvedCandidate?.displayText ?? abbreviationText,
              nominalWording: resolvedCandidate?.nominalWording
                ? { ...resolvedCandidate.nominalWording, includeHeadLabels: true } : undefined,
              i18n: resolvedCandidate?.definition?.i18n,
              source: "abbreviation",
              coding: resolvedCandidate?.coding,
              routeHint: routeHintForSite(resolvedCandidate, context.options?.siteCodeMap) ?? siteCandidate.route,
              treatmentLocus: resolvedCandidate?.definition?.treatmentLocus ? true : undefined,
              administrationTargetCount: resolvedCandidate?.definition?.administrationTargetCount ??
                getBodySiteAdministrationTargetCount({ text: resolvedCandidate?.displayText ?? abbreviationText,
                  coding: resolvedCandidate?.coding?.code ? { ...resolvedCandidate.coding, code: resolvedCandidate.coding.code } : undefined }),
              range: rangeFromTokens(abbreviationTokens)
            }
          },
          cont: { clauseKind: "administration" }
        },
        siteTokenIndices: abbreviationTokens.map(part => part.index),
        score: 7 + abbreviationTokens.length
      })
    );
  }
}

/** A Site need not be in the anatomy registry. Its own selected
 * argument and a closed temporal Activity can establish the same
 * boundary. Neither daughter can claim an open continuation. */
function activityFollowingSite(context: HpsgClauseContext, start: number, cursor: number) {
  const { tokens, limit } = context;
  const end = tokens[cursor - 1].sourceEnd;
  const action = selectedActionValenceAt(context, tokens[start].sourceStart, end);
  if (!action?.complements.some(value => value.argument.role === AdviceArgumentRole.Site &&
      value.span?.start === tokens[start + 1].sourceStart && value.span.end === end)) return;
  const window = semanticActivityWindowAt(context, cursor, true);
  if (!window?.activity) return;
  const after = cursor + window.tokens.length;
  if (after === limit || after < limit &&
      (isPunctuation(normalizeTokenLower(tokens[after])) || scheduleStarts(context, after))) return after;
}

function matchAnchoredSite(
  context: HpsgClauseContext,
  start: number,
  token: Token,
  lower: string,
  signs: HpsgSign[]
): HpsgSign[] {
  collectAnchoredSite(context, start, token, lower, signs);
  const map = context.options?.siteCodeMap;
  if ((!map && !context.options?.instructionConceptMap) || SITE_SELF_DISPLAY_ANCHORS.has(lower)) return signs;
  let nominal = start + 1;
  while (nominal < context.limit && !context.state.consumed.has(context.tokens[nominal].index) &&
      EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[nominal]))) nominal++;
  // An instruction concept can name a whole Site whose suffix also
  // opens a PRN. Use the Action's already selected nominal extent.
  if (context.options?.instructionConceptMap && nominal < context.limit) {
    const first = context.tokens[start + 1].sourceStart;
    const action = selectedActionValenceAt(context, first);
    const slot = action?.complements.find(value => value.argument.role === AdviceArgumentRole.Site &&
      value.span?.start === first && value.argument.coding?.code);
    const end = slot?.span && exactSourceTokenIndex(context.tokens, "ends", slot.span.end) + 1;
    if (slot && end && end > nominal && !signs.some(sign => sign.span.end === end && sign.synsem.valence.site) &&
        tokensAvailable(context, start, end - start)) {
      const source = context.state.input.slice(context.tokens[nominal].sourceStart, context.tokens[end - 1].sourceEnd);
      const whole = configuredInstructionConcept(slot.argument.text, context.options);
      const term = whole ?? configuredInstructionConcept(source, context.options);
      if (term?.role === AdviceArgumentRole.Site && term.code === slot.argument.coding?.code)
        collectAnchoredSite(context, start, token, lower, signs, { start: whole ? start + 1 : nominal, end });
    }
  }
  if (!map) return signs;
  const exact = (from: number) => registeredBodySitePrefixes(context.tokens, from, context.limit,
    context.state.input, map, token => !context.state.consumed.has(token.index) && !/^[.;!?]$/u.test(token.lower),
    end => {
      for (const sign of signs) if (sign.span.end === end && sign.synsem.valence.site?.coding) return;
      collectAnchoredSite(context, start, token, lower, signs, { start: from, end });
    });
  exact(start + 1);
  if (nominal !== start + 1) exact(nominal);
  return signs;
}

function collectAnchoredSite(
  context: HpsgClauseContext,
  start: number,
  token: Token,
  lower: string,
  signs: HpsgSign[],
  declared?: { start: number; end: number }
): HpsgSign[] {
    // A selected temporal quantity owns its governor even when the following
    // event complement is unknown. WITHIN plus anatomy remains a site.
    if (DURATION_ARGUMENT_LEAD_TOKENS.has(lower) && eventOffsetQuantityAt(context, start)) return signs;
    // A recognized quantity owns an overlapping word such as AROUND.
    // Anatomical complements still use the ordinary locative rule below.
    if (DOSE_COMPARATOR_PREFIXES.has(lower)) {
      const amount = doseComparatorNumberAt(context.tokens, start, context.limit, lower);
      const unitToken = amount && context.tokens[amount.numericIndex + 1];
      const unit = amount?.rawUnit ?? (unitToken && !context.state.consumed.has(unitToken.index)
        ? normalizeTokenLower(unitToken) : undefined);
      if (amount && unit && normalizeUnit(unit, context.options) &&
          tokensAvailable(context, start, amount.numericIndex + 1 - start)) return signs;
    }
    const firstAfterAnchor = context.tokens[start + 1];
    if (monthlyOrdinalWeekdayParts(context, start + 1)) return signs;
    const secondAfterAnchor = context.tokens[start + 2];
    const firstAfterAnchorLower = firstAfterAnchor && !context.state.consumed.has(firstAfterAnchor.index)
      ? normalizeTokenLower(firstAfterAnchor)
      : undefined;
    const secondAfterAnchorLower = secondAfterAnchor && !context.state.consumed.has(secondAfterAnchor.index)
      ? normalizeTokenLower(secondAfterAnchor)
      : undefined;
    // Nominal complements permit the same optional determiner as event NPs.
    // Classify the complete complement before choosing an uncoded site head.
    let complementStart = start + 1;
    while (context.tokens[complementStart] &&
      !context.state.consumed.has(context.tokens[complementStart].index) &&
      EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[complementStart]))) {
      complementStart += 1;
    }
    if (firstAfterAnchorLower && NON_SITE_ANCHORED_PARTS.some((phrase) =>
      phrase.every((word, index) => {
        const candidate = context.tokens[complementStart + index];
        return candidate && !context.state.consumed.has(candidate.index) &&
          normalizeTokenLower(candidate) === word;
      })
    )) return signs;
    if (
      firstAfterAnchor &&
      sourceRangeOverlapsContextDate(
        context,
        firstAfterAnchor.sourceStart,
        firstAfterAnchor.sourceEnd
      )
    ) {
      return signs;
    }
    if (
      firstAfterAnchorLower &&
      (
        parseClockToken(firstAfterAnchor, secondAfterAnchor) ||
        (
          SITE_ANCHORS.has(firstAfterAnchorLower) &&
          Boolean(secondAfterAnchorLower &&
            parseClockToken(secondAfterAnchor, context.tokens[start + 3]))
        )
      )
    ) {
      return signs;
    }
    const phraseTokens: Token[] = declared ? context.tokens.slice(start, declared.end) : [token];
    const displayTokens: Token[] = declared ? context.tokens.slice(declared.start, declared.end)
      : SITE_SELF_DISPLAY_ANCHORS.has(lower) ? [token] : [];
    const modifierNominal = context.tokens[complementStart] &&
        isBodySiteNominalModifier(normalizeTokenLower(context.tokens[complementStart]))
      ? bodySiteModifierNominalAt(context.tokens, complementStart, context.options?.siteCodeMap, {
          bodySiteContext: context.options?.context?.bodySiteContext, allowTerminalModifierInheritance: true
        }, context.limit) : undefined;
    const selectedModifierEnd = modifierNominal && context.tokens[modifierNominal.end - 1].sourceEnd;
    let temporalBoundary: { phraseLength: number; displayLength: number } | undefined;
    let retainedRouteNominal = false;
    for (let cursor = start + 1; !declared && cursor < context.limit; cursor += 1) {
      const candidate = context.tokens[cursor];
      if (!candidate || context.state.consumed.has(candidate.index)) {
        break;
      }
      const candidateLower = normalizeTokenLower(candidate);
      const relationCandidates = resolveActionRelationSurfaceCandidates(candidateLower);
      // A distributive governor may belong to the Site or to the next Event.
      // An exact registered whole remains a Site on its original source.
      if (displayTokens.length && SITE_MULTIPLICITY_WORDS.has(candidateLower) &&
          hasIndependentEventTime(context, cursor, stop => !registeredSiteSpan(context, displayTokens[0], stop) &&
            (displayTokens[0] === firstAfterAnchor || !registeredSiteSpan(context, firstAfterAnchor, stop)))) break;
      if (!temporalBoundary && displayTokens.length &&
          (relationCandidates.some(relation =>
            relationHasGrammarFeature(relation, "activityFallback")) ||
           startsQualifiedEventOffset(context, cursor, candidateLower) ||
           candidateLower[0] >= "0" && candidateLower[0] <= "9" && compactCadenceAt(context, cursor))) {
        const prefix = resolveBodySiteLexemeMeaning(joinTokenText(displayTokens), context.options?.siteCodeMap, {
          bodySiteContext: context.options?.context?.bodySiteContext
        });
        // An uncoded compound may still have a selected anatomical head.
        // Reuse that Site proof without borrowing its code for the whole phrase.
        const anatomical = prefix?.coding || prefix?.definition || prefix?.spatialRelation?.targetCoding ||
          bareSiteLexicalRule().match(context, complementStart).some(sign =>
            sign.span.end <= cursor && Boolean(sign.synsem.valence.site));
        const after = !anatomical && activityFollowingSite(context, start, cursor);
        if (after) {
          // A registered whole can include a determiner and words that
          // independently license an Activity. Keep its complete extent.
          const article = firstAfterAnchor !== displayTokens[0] && registeredSiteSpan(context, firstAfterAnchor, after);
          if (article || registeredSiteSpan(context, displayTokens[0], after)) {
            if (article) {
              displayTokens.length = 0;
              for (let i = 1; i < phraseTokens.length; i++) displayTokens.push(phraseTokens[i]);
            }
            for (; cursor < after; cursor++) {
              phraseTokens.push(context.tokens[cursor]);
              displayTokens.push(context.tokens[cursor]);
            }
            break;
          }
        }
        if (anatomical || after) {
          temporalBoundary = { phraseLength: phraseTokens.length, displayLength: displayTokens.length };
        }
      }
      if (BODY_SITE_POSTPOSITIVE_MODIFIERS.has(candidateLower) && isMedicationGuardMarker(context, cursor)) break;
      if (
        temporalRelationStarts(context, cursor) ||
        coordinationLeadsToSchedule(context, cursor) ||
        startsMaximumCountLead(context, cursor)
      ) break;
      const selectedModifier = selectedModifierEnd !== undefined && candidate.sourceEnd <= selectedModifierEnd;
      if (!selectedModifier && startsSiteCoordination(context, cursor, displayTokens)) break;
      if (candidate.kind === LexKind.Number) {
        break;
      }
      if (getDayOfWeekMeaning(candidate) || ACTION_SEQUENCE_MARKERS.has(candidateLower)) {
        break;
      }
      if (!selectedModifier && coordinationStartsAction(context, cursor)) break;
      const routePresent = Boolean(getRouteMeaning(candidate) || context.options?.routeMap?.[candidateLower]);
      // The complete selected anatomy keeps priority. A complete symptom
      // closes this nominal before the independent route word.
      const governedRouteNominal = routePresent && bodySiteModifierHasLocativeGovernor(context.tokens, cursor) &&
        (selectedModifier || !resolveSymptomDefinition(
          joinTokenText(displayTokens), context.options?.symptomMap, context.options?.prnReasonMap));
      retainedRouteNominal ||= governedRouteNominal;
      const siteModifierCanBridgeBoundary = selectedModifier || governedRouteNominal || (
        SITE_SELF_DISPLAY_ANCHORS.has(candidateLower) ||
        EXTERNAL_SITE_LOCATIVE_PREFIXES.has(candidateLower) ||
        isBodySiteNominalModifier(candidateLower)
      ) && anchoredModifierLeadsToResolvableSite(context, cursor);
      if (
        (siteBoundary(candidate, context, false, routePresent) || relationIntroducesNonSiteComplement(context, cursor, relationCandidates)) &&
        (isPunctuation(candidateLower) || !siteModifierCanBridgeBoundary) &&
        !(selectedModifier && candidateLower === ",")
      ) {
        // A configured complete Site may end in a word that otherwise
        // starts a style daughter. Only an exact nominal owns this span.
        if (context.options?.siteCodeMap && displayTokens.length && SITE_TRAILING_INSTRUCTION_WORDS.has(candidateLower)) {
          const whole = context.state.input.slice(displayTokens[0].sourceStart, candidate.sourceEnd);
          if (lookupBodySiteDefinition(context.options.siteCodeMap, normalizeBodySiteKey(whole))) {
            phraseTokens.push(candidate);
            displayTokens.push(candidate);
            continue;
          }
        }
        const next = context.tokens[cursor + 1];
        const nextLower = next && !context.state.consumed.has(next.index)
          ? normalizeTokenLower(next)
          : undefined;
        const continuedText = nextLower
          ? [...displayTokens, next].map((part) => part.original).join(" ")
          : "";
        const continuedSite = continuedText
          ? resolveBodySiteLexemeMeaning(continuedText, context.options?.siteCodeMap, {
              bodySiteContext: context.options?.context?.bodySiteContext
            })
          : undefined;
        if (
          !isPunctuation(candidateLower) ||
          !nextLower ||
          !continuedSite ||
          (!continuedSite.coding && !continuedSite.definition)
        ) {
          break;
        }
        phraseTokens.push(candidate);
        cursor += 1;
        phraseTokens.push(next);
        displayTokens.push(next);
        continue;
      }
      phraseTokens.push(candidate);
      if (
        !SITE_DISPLAY_FILLERS.has(candidateLower) ||
        SITE_MULTIPLICITY_WORDS.has(candidateLower) || selectedModifier &&
          (candidateLower === "," || coordinationConnectorKind(candidateLower) === "conjunction")
      ) {
        displayTokens.push(candidate);
      }
    }
    if (!displayTokens.length) {
      return signs;
    }
    const resolveCollectedSite = () => {
      const rawSourceText = joinTokenText(displayTokens);
      const sourceText = rawSourceText.replace(/[{}]/g, "").replace(/[.,;:!?]+$/g, "")
        .replace(/\s+/g, " ").trim();
      return {
        isProbe: rawSourceText.includes("{") || rawSourceText.includes("}"),
        sourceText,
        resolved: resolveBodySiteLexemeMeaning(sourceText, context.options?.siteCodeMap, {
          bodySiteContext: context.options?.context?.bodySiteContext,
          allowTerminalModifierInheritance: true,
          nominalTokens: displayTokens
        })
      };
    };
    let { sourceText, isProbe, resolved } = resolveCollectedSite();
    // Complete registered anatomy keeps priority. A lexical Site or
    // selected Site argument can end before a separate temporal Activity.
    if (temporalBoundary && !resolved?.coding && !resolved?.definition &&
        !resolved?.spatialRelation?.targetCoding) {
      phraseTokens.length = temporalBoundary.phraseLength;
      displayTokens.length = temporalBoundary.displayLength;
      ({ sourceText, isProbe, resolved } = resolveCollectedSite());
    }
    // A loose nominal cannot close with an unfilled coordinator. Leave that
    // daughter available to its following Site or administration; a registered
    // complete anatomy retains its own lexical source.
    while (!resolved?.coding && !resolved?.definition && !resolved?.spatialRelation?.targetCoding &&
        coordinationConnectorKind(normalizeTokenLower(phraseTokens[phraseTokens.length - 1])) !== "unknown") {
      const coordinator = phraseTokens.pop();
      if (displayTokens[displayTokens.length - 1] === coordinator) displayTokens.pop();
      if (!displayTokens.length) return signs;
      ({ sourceText, isProbe, resolved } = resolveCollectedSite());
    }
    // An uncoded anatomical reading cannot turn a complete registered
    // non-site nominal into a body part just because it follows a locative.
    // Genuine independently registered anatomy retains its reading above.
    if (firstAfterAnchor && !resolved?.coding && !resolved?.definition && !resolved?.spatialRelation?.targetCoding) {
      const whole = context.state.input.slice(firstAfterAnchor.sourceStart, phraseTokens[phraseTokens.length - 1].sourceEnd);
      const term = resolveMedicationInstructionConcept(whole, context.options);
      if (term && term.role !== AdviceArgumentRole.Site && term.role !== AdviceArgumentRole.Destination) return signs;
    }
    if (NON_SITE_ANCHORED_PHRASES.has(normalizeBodySiteKey(sourceText))) {
      return signs;
    }
    if (retainedRouteNominal && !resolved?.coding && !resolved?.definition &&
        !resolved?.spatialRelation?.targetCoding) {
      // The unknown complete nominal retains its authored internal articles;
      // a contained known anatomy never supplies a code for this finer site.
      sourceText = context.state.input.slice(displayTokens[0].sourceStart,
        displayTokens[displayTokens.length - 1].sourceEnd);
      resolved = resolveBodySiteLexemeMeaning(sourceText, context.options?.siteCodeMap, {
        bodySiteContext: context.options?.context?.bodySiteContext
      });
    }
    // The anchored and bare forms share the same complete abbreviation
    // and postpositive modifiers. An exact registered whole remains local.
    const abbreviatedHead = getPrimarySiteMeaningCandidate(displayTokens[0]);
    const postmodified = abbreviatedHead && displayTokens.length > 1 &&
      !resolved?.coding && !resolved?.definition && !resolved?.spatialRelation &&
      displayTokens.every((part, index) => !index || BODY_SITE_POSTPOSITIVE_MODIFIERS.has(normalizeTokenLower(part)));
    if (postmodified) {
      const expanded = abbreviatedHead.text + " " + joinTokenText(displayTokens.slice(1));
      resolved = resolveBodySiteLexemeMeaning(expanded, context.options?.siteCodeMap, {
        bodySiteContext: context.options?.context?.bodySiteContext
      }) ?? resolved;
    }
    const abbreviationCandidate = displayTokens.length === 1 ? abbreviatedHead : undefined;
    // A bare modifier is not an anatomical nominal. A complete registered
    // symptom can itself fill this explicitly governed site slot, retaining
    // its authored text without borrowing the symptom's code for anatomy.
    if (!abbreviationCandidate && !resolved?.coding && !resolved?.definition &&
        !resolved?.spatialRelation?.targetCoding &&
        displayTokens.every(part => isBodySiteNominalModifier(normalizeTokenLower(part))) &&
        !resolveSymptomDefinition(sourceText, context.options?.symptomMap, context.options?.prnReasonMap)) return signs;
    const inherited = !resolved?.definition && !resolved?.coding && !resolved?.nominalWording && !resolved?.siteI18n &&
      !resolved?.spatialRelation && displayTokens.length === 1
      ? inheritedLateralSite(context, displayTokens[0]) : undefined;
    const displayText = inherited?.text ?? abbreviationCandidate?.text ?? resolved?.displayText ?? sourceText;
    // A registered whole Site nominal can supply wording without inventing an
    // anatomical code. Selected body-site/provider meaning keeps precedence.
    const instructionSite = !abbreviationCandidate && !resolved?.coding && !resolved?.definition &&
      !resolved?.nominalWording && !resolved?.siteI18n && !resolved?.spatialRelation
      ? resolveMedicationInstructionConcept(displayText, context.options) : undefined;
    const instructionSiteI18n = instructionSite?.role === AdviceArgumentRole.Site ? instructionSite.i18n : undefined;
    // A clock-shaped token and its suffix under a temporal governor
    // cannot supply an unknown anatomical site when its fields are
    // invalid. A registered nominal retains its competing reading.
    if (CLOCK_LEAD_TOKENS.has(lower) && clockFieldToken(displayTokens[0]) &&
        displayTokens.length === 1 + (displayTokens[1]?.clockSuffixLength ?? 0) &&
        !inherited && !abbreviationCandidate && !resolved?.coding && !resolved?.definition &&
        !resolved?.nominalWording && !resolved?.siteI18n && !resolved?.spatialRelation && instructionSite?.role !== AdviceArgumentRole.Site)
      return signs;
    // An opaque prefix of a registered remaining-day nominal is not a
    // complete body part. Preserve all genuinely selected anatomical readings.
    if (!declared && !inherited && !abbreviationCandidate && !resolved?.coding && !resolved?.definition &&
        !resolved?.nominalWording && !resolved?.siteI18n && !resolved?.spatialRelation &&
        instructionSite?.role !== AdviceArgumentRole.Site) {
      const end = governedWeekdayComplementEnd(context.tokens, start, context.limit);
      if (end && phraseTokens[phraseTokens.length - 1].sourceEnd < context.tokens[end - 1].sourceEnd &&
          tokensAvailable(context, start, end - start)) return signs;
    }
    // The governed unknown nominal remains a complete authored Site. Its
    // registered side can also select an anatomy from an actual conjunction.
    const lateral = !inherited && !abbreviationCandidate && !resolved?.coding && !resolved?.definition &&
        !resolved?.nominalWording && !resolved?.siteI18n && !resolved?.spatialRelation &&
        instructionSite?.role !== AdviceArgumentRole.Site && displayTokens.length === 1
      ? unilateralBodySiteComplement(normalizeTokenLower(displayTokens[0]))
      : undefined;
    const canonical = inherited ? normalizeBodySiteKey(displayText)
      : resolved?.resolutionCanonical ?? normalizeBodySiteKey(displayText);
    const rawRange = rangeFromTokens(displayTokens);
    let range = rawRange;
    if (isProbe && rawRange) {
      let start = rawRange.start;
      let end = rawRange.end;
      while (start < end && /[\s{]/.test(context.state.input[start] ?? "")) {
        start += 1;
      }
      while (end > start && /[\s}]/.test(context.state.input[end - 1] ?? "")) {
        end -= 1;
      }
      range = { start, end };
    }
    const routeHint = inherited?.routeHint ?? routeHintForSite(resolved, context.options?.siteCodeMap);
    const spatialRelation = resolved?.features.kind === "locative" && resolved.spatialRelation && range
      ? { ...resolved.spatialRelation, sourceText: context.state.input.slice(range.start, range.end) }
      : resolved?.spatialRelation;
    const governor = resolveActionRelationSurface(lower);
    const featureScore = resolved
      ? BODY_SITE_FEATURE_SCORE_BONUS.get(resolved.features.kind) ?? 0
      : 0;
    const site: HpsgSiteFeature = {
      text: displayText,
      locativeGovernor: relationHasSemanticClass(governor, "locative") ? governor : undefined,
      nominalWording: inherited ? undefined : resolved?.nominalWording,
      i18n: !resolved?.coding && resolved?.definition?.text === "affected area"
        ? withMedicationSourceI18n(sourceText, resolved?.definition?.i18n)
        : inherited?.i18n ?? resolved?.siteI18n ?? resolved?.definition?.i18n ?? instructionSiteI18n,
      source: "text",
      coding: inherited?.coding ?? resolved?.coding,
      routeHint,
      treatmentLocus: resolved?.definition?.treatmentLocus ? true : undefined,
      distributive: inherited ? undefined : distributiveSite(resolved?.definition, sourceText),
      locationOnly: !inherited && resolved?.features.kind === "locative" ? true : undefined,
      spatialRelation,
      lookupRequest: {
        nominalModifiers: resolved?.nominalModifiers,
        originalText: sourceText,
        text: sourceText,
        normalized: sourceText.toLowerCase(),
        canonical,
        isProbe,
        inputText: context.state.input,
        sourceText: range ? context.state.input.slice(range.start, range.end) : sourceText,
        range,
        spatialRelation
      },
      administrationTargetCount: inherited?.administrationTargetCount ??
        resolved?.definition?.administrationTargetCount ??
        (inherited || resolved?.definition || resolved?.coding
          ? getBodySiteAdministrationTargetCount({ text: displayText, coding: inherited?.coding?.code
            ? { ...inherited.coding, code: inherited.coding.code } : resolved?.coding?.code
              ? { ...resolved.coding, code: resolved.coding.code } : undefined })
          : undefined),
      range
    };
    // A registered nominal lead belongs to the full anatomical constituent,
    // although the lookup and code refer to its nucleus. A true locative
    // governor is not part of this nominal. Reuse the article-Site receipt.
    if (range && displayTokens[0] === phraseTokens[1] && range.end === phraseTokens[phraseTokens.length - 1].sourceEnd &&
        BODY_SITE_SOURCE_LEAD_PREFIXES.indexOf(lower) !== -1) site.nominalRange = { start: token.sourceStart, end: range.end };
    if (lateral) site.lateralComplement = lateral.code;
    if (context.project && site.locativeGovernor && range &&
        (context.options?.siteCodeResolvers || context.options?.siteCodeSuggestionResolvers))
      (context.state.locativeDaughters ??= []).push(site);
    signs.push(
      lexicalSign({
        type: "site-sign",
        rule: inherited ? "hpsg.lex.site.lateral-ellipsis" : "hpsg.lex.site.anchor",
        tokens: phraseTokens,
        synsem: {
          head: {
            route: abbreviationCandidate?.route
              ? { code: abbreviationCandidate.route }
              : shouldUseSiteRouteHint(sourceText, routeHint)
              ? { code: routeHint }
              : undefined
          },
          valence: {
            site
          },
          cont: { clauseKind: "administration" }
        },
        siteTokenIndices: displayTokens.map((part) => part.index),
        score: 10 + displayTokens.length + featureScore
      })
    );
    return signs;
}

/** A nominal may fill a site slot after a locative or an admitted dose.
 * Use the quantity owner's typed sign, including its local-argument exclusions. */
function modifierNominalHasSiteGovernor(context: HpsgClauseContext, start: number): boolean {
  let before = start - 1;
  while (before >= 0 && EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[before]))) before--;
  if (before >= 0 && !context.state.consumed.has(context.tokens[before].index) &&
      (SITE_ANCHORS.has(normalizeTokenLower(context.tokens[before])) ||
        ROUTE_SITE_PREPOSITIONS.has(normalizeTokenLower(context.tokens[before])))) return true;
  for (let cursor = before; cursor >= 0; cursor--) {
    const surface = normalizeTokenLower(context.tokens[cursor]);
    if (/^[,;.!?:]$/u.test(context.tokens[cursor].original) || ACTION_SEQUENCE_MARKERS.has(surface) ||
        coordinationConnectorKind(surface) !== "unknown") break;
    if (explicitDoseLexicalEnd(context.tokens, cursor, context.options, before + 1) !== before + 1) continue;
    const ownsDose = (sign: HpsgSign) => Boolean(sign.synsem.head.dose && sign.span.end === before + 1);
    if (context.clinicalCache.quantityLookahead?.get(cursor)?.some(ownsDose) ||
        doseLexicalRule().match(context, cursor).some(ownsDose)) return true;
  }
  return false;
}

/** Construct the same Site fact for a lexical nominal and its actual nominal daughters. */
function bareSiteNominalSynsem(
  context: HpsgClauseContext, resolved: ResolvedBodySitePhrase,
  originalText: string, sourceText: string, range: TextRange | undefined,
  isProbe: boolean, completeNominal?: AdviceArgument
): HpsgSynsem {
  const presentation = (completeNominal as PresentationArgument | undefined)?.[argumentPresentation];
  const nominalWording = presentation?.kind === "nominal-site" ? presentation.wording
    : completeNominal?.i18n ? undefined : resolved.nominalWording;
  const displayText = completeNominal?.text ?? resolved.displayText ?? sourceText;
  const routeHint = routeHintForSite(resolved, context.options?.siteCodeMap);
  const spatialRelation = resolved.features.kind === "locative" && resolved.spatialRelation && range
    ? { ...resolved.spatialRelation, sourceText: context.state.input.slice(range.start, range.end) }
    : resolved.spatialRelation;
  return {
    head: {
      route: shouldUseSiteRouteHint(sourceText, routeHint)
        ? { code: routeHint }
        : undefined
    },
    valence: {
      site: {
        text: displayText,
        nominalWording,
        i18n: completeNominal?.i18n ?? (!resolved.coding && resolved.definition?.text === "affected area"
          ? withMedicationSourceI18n(sourceText, resolved.definition?.i18n)
          : resolved.siteI18n ?? resolved.definition?.i18n),
        source: "text",
        coding: completeNominal?.coding ?? resolved.coding,
        routeHint,
        treatmentLocus: resolved.definition?.treatmentLocus ? true : undefined,
        distributive: distributiveSite(resolved.definition, sourceText),
        locationOnly: !completeNominal && resolved.features.kind === "locative" ? true : undefined,
        spatialRelation,
        lookupRequest: {
          nominalModifiers: resolved.nominalModifiers,
          originalText,
          text: sourceText,
          normalized: sourceText.toLowerCase(),
          canonical: resolved.resolutionCanonical ?? normalizeBodySiteKey(displayText),
          isProbe,
          inputText: context.state.input,
          sourceText,
          range,
          spatialRelation
        },
        administrationTargetCount: completeNominal?.administrationTargetCount ??
          resolved.definition?.administrationTargetCount ?? getBodySiteAdministrationTargetCount({ text: displayText, coding: resolved.coding?.code
            ? { ...resolved.coding, code: resolved.coding.code } : undefined }),
        range
      }
    },
    cont: { clauseKind: "administration" }
  };
}

/** An exact provider entry completes this selected article-bearing nominal.
 * Without a whole entry the construction retains its actual noun Site unchanged. */
export function registeredArticleSiteSynsem(
  context: HpsgClauseContext, tokens: Token[]
): HpsgSynsem | undefined {
  const siteCodeMap = context.options?.siteCodeMap;
  if (!siteCodeMap) return undefined;
  const originalText = joinTokenText(tokens), rawRange = rangeFromTokens(tokens);
  const range = trimBraceRange(context.state.input, rawRange) ?? rawRange;
  const sourceText = (range ? context.state.input.slice(range.start, range.end) : originalText)
    .replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
  const definition = lookupBodySiteDefinition(siteCodeMap, normalizeBodySiteKey(sourceText));
  if (!definition) return undefined;
  const resolved = resolveBodySiteLexemeMeaning(sourceText, siteCodeMap, {
    bodySiteContext: context.options?.context?.bodySiteContext, nominalTokens: tokens
  });
  if (resolved?.definition !== definition || resolved.lookupCanonical !== resolved.resolutionCanonical) return undefined;
  return bareSiteNominalSynsem(context, resolved, originalText, sourceText, range,
    originalText.includes("{") || originalText.includes("}"));
}

/** Instruction fallback defers to the same typed site sign used by the chart.
 * This bounded lexical lookahead does not enter chart selection or reparse actions. */
export function siteModifierHasSign(context: HpsgClauseContext, start: number): boolean {
  const token = context.tokens[start];
  return Boolean(token && isBodySiteNominalModifier(normalizeTokenLower(token)) && bareSiteHasSign(context, start));
}

/** Share the actual selected nominal owner with adjacent opaque-source admission. */
export function bareSiteHasSign(context: HpsgClauseContext, start: number): boolean {
  const matches = context.clinicalCache.siteLookahead ??= new Map<number, HpsgSign[]>();
  let signs = matches.get(start);
  if (!signs) {
    signs = matchBareSite(context, start);
    matches.set(start, signs);
  }
  if (signs.some(sign => Boolean(sign.synsem.valence.site))) return true;
  // The containing nominal owns its registered article even though the bare
  // site's source span deliberately starts at the anatomy. Keep an exact
  // configured article-bearing sign first, and reuse that same cached sign.
  const token = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
  return Boolean(token && EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(token)) &&
    bareSiteHasSign(context, start + 1));
}

/** A registered Activity followed by an article and its direct anatomical
 * noun selects this lexical Site. Reuse the actual bare-site alternatives,
 * including their route and action restrictions. */
export function directArticleSite(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  if (start + 1 >= context.limit || !INSTRUCTION_NOMINAL_ARTICLES.has(normalizeTokenLower(context.tokens[start])) ||
      !bareSiteHasSign(context, start + 1)) return undefined;
  return context.clinicalCache.siteLookahead?.get(start + 1)?.find(sign => {
    const site = sign.synsem.valence.site;
    return site?.source === "text" && site.range?.start === context.tokens[start + 1].sourceStart &&
      site.range.end === context.tokens[sign.span.end - 1].sourceEnd && !sign.synsem.head.route &&
      !site.attachmentClass && !site.actionOwner && !site.administrationOwner;
  });
}

const pairedSide = BODY_SITE_LATERALITIES.find(value => value.code === SNOMED_CT_BILATERAL_QUALIFIER_CODE);
const pairedSuffixes = pairedSide ? Object.keys(pairedSide.localeSuffixes).reduce<string[]>((all, key) =>
  all.concat(pairedSide.localeSuffixes[key as keyof typeof pairedSide.localeSuffixes]), []) : [];

export function bareSiteLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.site.bare", (context, start) =>
    context.clinicalCache.siteLookahead?.get(start) ?? matchBareSite(context, start));
}

function matchBareSite(context: HpsgClauseContext, start: number): HpsgSign[] {
  const opening = context.tokens[start];
  if (opening?.original === "," && start > 0 && quantityTokenAvailable(context, start)) {
    // A comma can separate the Site from the measured Amount it follows
    // ("Apply 1 patch, left arm daily"). The Site daughter then owns it.
    // After a coordinator this comma is not an Amount-to-Site separator.
    // Looking up the right Site of that coordinator would re-enter this sign.
    if (siteCoordinatorSpan(context, start - 1)) return [];
    const inner = closedBareSite(context, start + 1);
    return inner.filter(sign => sign.synsem.valence.site?.range && !sign.synsem.valence.site.lateralComplementRequired)
      .map(sign => lexicalSign({ type: "site-sign", rule: "hpsg.lex.site.bare", tokens: [opening, ...sign.tokens],
        synsem: sign.synsem, siteTokenIndices: sign.siteTokenIndices, score: sign.score }));
  }
  const sites = closedBareSite(context, start);
  const first = context.tokens[start], map = context.options?.siteCodeMap;
  if (map && first && quantityTokenAvailable(context, start)) {
    registeredBodySitePrefixes(context.tokens, start, context.limit, context.state.input, map,
      token => !context.state.consumed.has(token.index) && !/^[.;!?]$/u.test(token.lower),
      end => {
        for (const existing of sites) if (existing.span.end === end) return;
        const tokens = context.tokens.slice(start, end);
        const synsem = registeredArticleSiteSynsem(context, tokens);
        if (synsem) sites.push(lexicalSign({ type: "site-sign", rule: "hpsg.lex.site.bare", tokens,
          synsem, siteTokenIndices: tokens.map(token => token.index), score: 8 + tokens.length }));
      });
  }
  if (first?.siteSuffixLength && sites.every(site => site.synsem.valence.site?.lateralComplementRequired)) {
    // A unit can also be a Method. Use the measured daughter ending
    // here, without looking past its adjacent organ and per-dose marker.
    for (let amount = start - 1; amount > 0 && start - amount <= 3; amount--) {
      if (explicitDoseLexicalEnd(context.tokens, amount, context.options, start) !== start) continue;
      const organ = amount - (isPerDoseMarker(normalizeTokenLower(context.tokens[amount - 1])) ? 2 : 1);
      const site = suffixedSiteAt(context.tokens, organ, start, context.limit, map);
      const tokens = site && tokensAvailable(context, start, site.length);
      if (site && tokens) return [lateralEllipsisSign(context, tokens, site.definition, site.name)];
      break;
    }
    // The side can also follow the organ before its Amount
    // ("หยอดตา ข้างขวา 2 หยด"): the organ then ends right where it starts.
    if (start > 0) {
      const site = suffixedSiteAt(context.tokens, start - 1, start, context.limit, map);
      const tokens = site && tokensAvailable(context, start, site.length);
      if (site && tokens) return [lateralEllipsisSign(context, tokens, site.definition, site.name)];
    }
  }
  if (sites.length || !first || !start || !pairedSide) return sites;
  // The lexical lookahead used by generic advice must see the same open
  // complement. Only the selected measured site can discharge it.
  for (const suffix of pairedSuffixes) {
    if (!context.state.input.startsWith(suffix, first.sourceStart)) continue;
    const amount = adjacentMedicationAmountStart(context, start);
    if (!amount) return sites;
    const head = context.tokens[amount - 1];
    const anatomy = resolveBodySiteAnatomyDefinition(normalizeBodySiteKey(normalizeTokenLower(head)), context.options?.siteCodeMap);
    if (!registeredBilateralBodySiteDefinition(anatomy?.coding)) return sites;
    const end = first.sourceStart + suffix.length;
    let next = start;
    while (next < context.limit && context.tokens[next].sourceEnd <= end) next++;
    if (next === start || context.tokens[next - 1].sourceEnd !== end) continue;
    const tokens = tokensAvailable(context, start, next - start);
    const marker = tokens && lateralSiteComplementSign(context, tokens, first, pairedSide);
    if (marker) {
      context.clinicalCache.postposedMeasuredSite = true;
      return [marker];
    }
  }
  return sites;
}

function lateralEllipsisSign(context: HpsgClauseContext, tokens: Token[], definition: BodySiteDefinition, name?: string) {
  const sourceText = joinTokenText(tokens), range = rangeFromTokens(tokens);
  return lexicalSign({
    type: "site-sign", rule: "hpsg.lex.site.lateral-ellipsis", tokens,
    synsem: {
      head: { route: definition.routeHint ? { code: definition.routeHint } : undefined },
      valence: { site: {
        text: definition.text ?? name, i18n: definition.i18n, coding: definition.coding,
        treatmentLocus: definition.treatmentLocus ? true : undefined,
        routeHint: definition.routeHint, administrationTargetCount: definition.administrationTargetCount ??
          getBodySiteAdministrationTargetCount(definition),
        source: "text", range,
        lookupRequest: {
          originalText: sourceText, text: sourceText, normalized: sourceText.toLowerCase(),
          canonical: normalizeBodySiteKey(definition.text ?? name ?? sourceText), isProbe: false,
          inputText: context.state.input,
          sourceText: range ? context.state.input.slice(range.start, range.end) : sourceText,
          range
        }
      } },
      cont: { clauseKind: "administration" }
    },
    siteTokenIndices: tokens.map(token => token.index), score: 9
  });
}

function closedBareSite(context: HpsgClauseContext, start: number): HpsgSign[] {
    const signs: HpsgSign[] = [];
    const first = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!first) {
      return [];
    }
    const firstLower = normalizeTokenLower(first);
    if (start === 0 && context.inheritedSite &&
        explicitDoseLexicalEnd(context.tokens, start + 1, context.options, context.limit) !== undefined) {
      const definition = inheritedLateralSite(context, first);
      if (definition) return [lateralEllipsisSign(context, [first], definition)];
    }
    if (BODY_SITE_LATERALITIES.some(value => value.textPrefix === firstLower) &&
        explicitDoseLexicalEnd(context.tokens, start + 1, context.options, context.limit) !== undefined &&
        !lookupBodySiteDefinition(context.options?.siteCodeMap, firstLower)) {
      const complement = lateralSiteComplementSign(context, [first], first);
      if (complement) return [complement];
    }
    const firstIsBoundary = siteBoundary(first, context, true);
    const modifierNominal = isBodySiteNominalModifier(firstLower)
      ? bodySiteModifierNominalAt(context.tokens, start, context.options?.siteCodeMap, {
          bodySiteContext: context.options?.context?.bodySiteContext, allowTerminalModifierInheritance: true
        }, context.limit) : undefined;
    let selectedSiteEnd: number | undefined;
    // The selected Site argument owns its span before lexical fallback. A
    // complete bare nominal additionally needs this site's typed governor.
    if (isBodySiteNominalModifier(firstLower)) {
      for (const frame of coveringFrames(context, first.sourceStart, first.sourceEnd)) {
        if (frame.span.start >= first.sourceStart) continue;
        for (const argument of frame.args) {
          if (argument.role !== AdviceArgumentRole.Site) continue;
          const span = actionArgumentSpan(context.state.input, frame, argument);
          if (span && span.start <= first.sourceStart && first.sourceEnd <= span.end) {
            selectedSiteEnd = span.end;
            break;
          }
        }
        if (selectedSiteEnd !== undefined) break;
      }
      if (selectedSiteEnd === undefined && modifierNominal &&
          modifierNominalHasSiteGovernor(context, modifierNominal.start)) {
        selectedSiteEnd = context.tokens[modifierNominal.end - 1].sourceEnd;
      }
    }
    if (
      (SITE_ANCHORS.has(firstLower) || SITE_SELF_DISPLAY_ANCHORS.has(firstLower)) ||
      isPunctuation(firstLower) ||
      firstIsBoundary && selectedSiteEnd === undefined
    ) {
      return [];
    }
    let maxSpan = Math.min(5, context.limit - start);
    if (selectedSiteEnd !== undefined) {
      let words = 0;
      for (let end = start; end < context.limit && context.tokens[end].sourceEnd <= selectedSiteEnd; end++) {
        const lower = normalizeTokenLower(context.tokens[end]);
        if (lower !== "," && coordinationConnectorKind(lower) !== "conjunction") words++;
        if (words > 5) break;
        maxSpan = Math.max(maxSpan, end - start + 1);
      }
    }
    // The first inaccessible token or lexical boundary excludes every
    // longer nominal. Compute that prefix once before longest-first lookup.
    let width = 0;
    for (; width < maxSpan; width++) {
      const token = context.tokens[start + width];
      if (!token || context.state.consumed.has(token.index)) break;
      const lower = width ? normalizeTokenLower(token) : firstLower;
      if (!lower || (width ? siteBoundary(token, context, true) : firstIsBoundary) && !(
        selectedSiteEnd !== undefined && token.sourceEnd <= selectedSiteEnd &&
        (isBodySiteNominalModifier(lower) || lower === "," ||
          coordinationConnectorKind(lower) === "conjunction")
      )) break;
    }
    let declaredSite: AdviceArgument | null | undefined;
    let declaredSiteHead: ResolvedBodySitePhrase | undefined;
    for (let span = width; span >= 1; span -= 1) {
      const tokens = context.tokens.slice(start, start + span);
      const originalText = joinTokenText(tokens);
      const isProbe = originalText.includes("{") || originalText.includes("}");
      const rawRange = rangeFromTokens(tokens);
      const trimmedRange = trimBraceRange(context.state.input, rawRange);
      const sourceText = (
        trimmedRange
          ? context.state.input.slice(trimmedRange.start, trimmedRange.end)
          : originalText
      ).replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
      let resolved = modifierNominal?.start === start && modifierNominal.end === start + span
        ? modifierNominal.site
        : resolveBodySiteLexemeMeaning(sourceText, context.options?.siteCodeMap, {
            bodySiteContext: context.options?.context?.bodySiteContext,
            allowTerminalModifierInheritance: selectedSiteEnd !== undefined,
            nominalTokens: tokens
          }, true);
      let completeNominal: AdviceArgument | undefined;
      if (!resolved?.coding && !resolved?.definition) {
        // The intrinsic Site valence may already contain a registered determiner
        // and anatomical head. Declare that complete nominal without assigning
        // its candidate action any scope; the selected mother still binds it.
        if (declaredSite === undefined) {
          const action = selectedActionValenceAt(context, first.sourceStart);
          declaredSite = action?.complements.find(value =>
            value.argument.role === AdviceArgumentRole.Site &&
            value.span?.start === first.sourceStart)?.argument ?? null;
          declaredSiteHead = declaredSite?.normalized
            ? resolveBodySiteLexemeMeaning(declaredSite.normalized, context.options?.siteCodeMap, {
                bodySiteContext: context.options?.context?.bodySiteContext,
                allowTerminalModifierInheritance: true
              }) : undefined;
        }
        if (declaredSite && declaredSite.span?.end === rawRange?.end && declaredSite.coding?.code &&
            declaredSiteHead?.coding?.code === declaredSite.coding.code &&
            declaredSiteHead.coding.system === declaredSite.coding.system) {
          resolved = declaredSiteHead;
          completeNominal = declaredSite;
        } else continue;
      }
      // A grammatical article belongs to the containing phrase, not the bare
      // anatomical span. Exact configured article-bearing phrases still own it.
      if (EVENT_ARTICLE_TOKENS.has(firstLower) &&
          resolved.lookupCanonical !== resolved.resolutionCanonical) continue;
      const featureScore = BODY_SITE_FEATURE_SCORE_BONUS.get(resolved.features.kind) ?? 0;
      signs.push(
        lexicalSign({
          type: "site-sign",
          rule: "hpsg.lex.site.bare",
          tokens,
          synsem: bareSiteNominalSynsem(context, resolved, originalText, sourceText, trimmedRange ?? rawRange, isProbe, completeNominal),
          siteTokenIndices: tokens.map((token) => token.index),
          score: 8 + span + featureScore
        })
      );
      break;
    }
    return signs;
}
