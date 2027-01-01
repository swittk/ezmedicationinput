import { quantityTokenAvailable } from "../quantity-lexicon";
import { monthlyOrdinalWeekdayParts, eventOffsetQuantityAt, durationNominalAt } from "./timing-rules";
import { doseLexicalRule, explicitDoseLexicalEnd, perTargetCountDoseRule } from "./core-rules";
import {
  DEFAULT_UNIT_BY_ROUTE,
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
import { AdviceArgumentRole, RouteCode, type BodySiteDefinition } from "../../types";
import { isBodySiteNominalModifier, bodySiteModifierNominalAt, bodySiteModifierHasLocativeGovernor, resolveBodySiteTokenNominal, resolveBodySiteLexeme, resolveBodySiteAnatomyDefinition, resolveBodySiteRestrictionPredicate, type ResolvedBodySitePhrase } from "../../body-site-grammar";
import { codingSystemWithSnomedDefault } from "../../snomed";
import { combineSigns } from "../unification";
import { lateralBodySiteDefinition, registeredBilateralBodySiteDefinition, registeredTargetCount, doseUnitUsesTargetScope } from "../../body-site-target";
import { resolveMedicationInstructionAction } from "../../instruction-action-terminology";
import { resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import { resolveSymptomDefinition } from "../../symptom-terminology";
import {
  BODY_SITE_LOCATIVE_LEAD_TOKENS,
  relationHasGrammarFeature,
  resolveActionRelationSurface,
  resolveActionRelationSurfaceCandidates
} from "../../relation-terminology";
import { inferRouteFromContext } from "../../context";
import { baseLanguageTag } from "../../localization";
import { withMedicationSourceI18n } from "../../locale-detection";
import { normalizeUnit } from "../../unit-lexicon";
import {
  EVERY_INTERVAL_TOKENS,
  FREQUENCY_NUMBER_WORDS,
  FREQUENCY_SIMPLE_WORDS,
  FREQUENCY_TIMES_WORDS,
  mapFrequencyAdverb,
  mapIntervalUnit
} from "../timing-lexicon";
import {
  SITE_FILLERS,
  LATERAL_MODIFIER_WORDS,
  ADVERBIAL_SIDE_WORDS,
  ADVERBIAL_SIDE_FOLLOWERS,
  ACTION_COORDINATION_CONNECTORS,
  ACTION_SEQUENCE_MARKERS,
  BODY_SITE_BARE_NOMINAL_PREFIXES,
  BODY_SITE_PARTITIVE_HEADS,
  BODY_SITE_POSTPOSITIVE_MODIFIERS,
  BODY_SITE_FEATURE_SCORE_BONUS,
  DURATION_LEAD_TOKENS,
  DURATION_ARGUMENT_LEAD_TOKENS,
  DOSE_COMPARATOR_PREFIXES,
  doseComparatorNumberAt,
  doseRangeNumberAt,
  EVENT_ARTICLE_TOKENS,
  EXTERNAL_SITE_LOCATIVE_PREFIXES,
  EYE_SITE_ABBREVIATIONS,
  INSTRUCTION_START_WORDS,
  NON_OCULAR_DOSE_UNITS,
  NON_SITE_ANCHORED_PHRASES,
  parseClockToken,
  OCULAR_ROUTE_CODES,
  PRN_LEADS,
  PRN_STANDALONE_REASON_LEADS,
  SITE_ANCHORS,
  eventTimingExpressionAt,
  ROUTE_SITE_PREPOSITIONS,
  RANGE_HEAD_CONNECTORS,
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
  isClockLikeLower,
  isPunctuation,
  isMedicationGuardMarker,
  joinTokenText,
  lexicalRule,
  normalizeTokenLower,
  rangeFromTokens,
  tokensAvailable
} from "../rule-context";
import { HpsgLexicalRule, HpsgSign, lexicalSign } from "../signature";
import { actionArgumentSpan, getProceduralFrames, sourceRangeAttachmentClass } from "../procedural-context";
import { productRouteHint } from "./product-route";
import {
  startsMaximumCountLead,
  tokenBelongsToContextualPrnReasonLead
} from "./prn-rules";

function inheritedLateralSite(context: HpsgClauseContext, token: Token) {
  if (!context.inheritedSite) return undefined;
  // An exact configured site remains selected even when its provider supplies
  // wording without an anatomical code.
  if (context.options?.siteCodeMap &&
      resolveBodySiteLexeme(joinTokenText([token]), context.options.siteCodeMap)?.definition) return undefined;
  const lower = normalizeTokenLower(token);
  const laterality = BODY_SITE_LATERALITIES.find(value =>
    value.textPrefix === lower && value.textPrefix !== "both");
  return laterality && lateralBodySiteDefinition(context.inheritedSite, laterality.code, context.options?.siteCodeMap);
}

type ScheduleLexicalContext = Pick<HpsgClauseContext, 'tokens' | 'options' | 'dateSpans'>;

/** Classify a side word that has no anatomical head of its own, as in
 * "in the right" or "2 drops right daily". A locative governor makes it a side.
 * A bare adverb ("right after") stays ambiguous and licenses no anatomy. */
export function ellipticalSideAt(
  context: ScheduleLexicalContext, index: number
): 'side' | 'ambiguous' | undefined {
  const token = context.tokens[index];
  if (!token || !LATERAL_MODIFIER_WORDS.has(normalizeTokenLower(token))) return undefined;
  let before = index - 1;
  while (before >= 0 && SITE_FILLERS.has(normalizeTokenLower(context.tokens[before]))) before--;
  const previous = context.tokens[before];
  const previousLower = previous && normalizeTokenLower(previous);
  const governed = previousLower !== undefined && SITE_ANCHORS.has(previousLower);
  const next = context.tokens[index + 1];
  const nextLower = next && normalizeTokenLower(next);
  if (nextLower !== undefined && ADVERBIAL_SIDE_FOLLOWERS.has(nextLower)) {
    if (!governed && ADVERBIAL_SIDE_WORDS.has(normalizeTokenLower(token))) return 'ambiguous';
  } else if (nextLower !== undefined) {
    const connector = ACTION_COORDINATION_CONNECTORS.has(nextLower) || ACTION_SEQUENCE_MARKERS.has(nextLower);
    // "right and left eyes" shares a following anatomical head.
    const following = context.tokens[index + 2];
    if (connector && following && LATERAL_MODIFIER_WORDS.has(normalizeTokenLower(following))) return undefined;
    if (!connector && !isPunctuation(nextLower) && !SITE_ANCHORS.has(nextLower) &&
        !scheduleStarts(context, index + 1) &&
        !PRN_LEADS.has(nextLower) && !PRN_STANDALONE_REASON_LEADS.has(nextLower) &&
        !resolveActionRelationSurfaceCandidates(nextLower).length &&
        explicitDoseLexicalEnd(context.tokens, index + 1, context.options, context.tokens.length) === undefined)
      return undefined;
  }
  // An ungoverned side only completes an amount or opens a coordinated member.
  return governed || previousLower === undefined || previous.kind === LexKind.Number ||
    isPunctuation(previousLower) || ACTION_COORDINATION_CONNECTORS.has(previousLower) ||
    ACTION_SEQUENCE_MARKERS.has(previousLower) ||
    normalizeUnit(previousLower, context.options) ? 'side' : undefined;
}

/** Shared lexical boundaries for site attachment and site coordination. */
function temporalRelationStarts(context: ScheduleLexicalContext, index: number): boolean {
  const token = context.tokens[index];
  if (!token) return false;
  return context.dateSpans.some(span =>
    span.start === token.sourceStart && span.relation !== 'event'
  );
}

function scheduleStarts(context: ScheduleLexicalContext, index: number): boolean {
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

function coordinatedRightSiteTokens(
  context: HpsgClauseContext,
  index: number
): Token[] | undefined {
  const connectorSpan = siteCoordinatorSpan(context, index);
  if (!connectorSpan) return undefined;
  const rightStart = index + connectorSpan;
  let rightTokens: Token[] | undefined;
  for (let span = 1; span <= 5 && rightStart + span <= context.limit; span += 1) {
    const tokens = tokensAvailable(context, rightStart, span);
    if (!tokens) break;
    const last = tokens[tokens.length - 1];
    if (span > 1 && (siteCoordinatorSpan(context, rightStart + span - 1) || siteBoundary(last, context))) break;
    const resolved = resolveBodySiteLexeme(joinTokenText(tokens), context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    });
    if (resolved?.coding || resolved?.definition) rightTokens = tokens;
  }
  return rightTokens;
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
  if (!rightTokens) return false;

  // A coded composite or explicitly counted bilateral site (for example
  // "left and right eyebrows") is one lexical target. A display-only alias
  // such as "groin and axilla" still licenses its two coded site daughters.
  const connectorTokens = context.tokens.slice(index, index + connectorSpan);
  const whole = resolveBodySiteLexeme(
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
    const resolved = resolveBodySiteLexeme(phrase, context.options?.siteCodeMap, {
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
      getProceduralFrames(context).some(frame => frame.span.start === next.sourceStart))
  );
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
    lower === "per-dose" ||
    (DURATION_LEAD_TOKENS.has(lower) || DURATION_ARGUMENT_LEAD_TOKENS.has(lower)) ||
    SITE_TRAILING_INSTRUCTION_WORDS.has(lower) ||
    (!allowRelativeMarker && SITE_RELATIVE_MARKERS.has(lower)) ||
    SITE_SCOPE_BOUNDARY_WORDS.has(lower) ||
    INSTRUCTION_START_WORDS.has(lower) ||
    resolveMedicationInstructionAction(lower, context.options) ||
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
    mapFrequencyAdverb(lower) ||
    mapIntervalUnit(lower)
  ) return true;
  // A registered route or dose unit owns its token unless the same surface is anatomical.
  // Resolve this ambiguity only for those candidates, using the site owner.
  if ((!(routePresent ?? Boolean(getRouteMeaning(token) || context.options?.routeMap?.[lower])) && !normalizeUnit(lower, context.options)) ||
      getPrimarySiteMeaningCandidate(token)) return false;
  const site = resolveBodySiteLexeme(lower, context.options?.siteCodeMap, {
    bodySiteContext: context.options?.context?.bodySiteContext
  });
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

/** A coded custom anatomy may omit a hint while retaining its known focus.
 * Uncoded or finer definitions never borrow a whole anatomy's route. */
function routeHintFromAnatomy(
  definition: BodySiteDefinition | undefined, canonical: string, internal = false
): RouteCode | undefined {
  const direct = (internal ? definition?.internalRouteHint : undefined) ?? definition?.routeHint;
  if (direct || !definition?.coding?.code) return direct;
  const stock = resolveBodySiteAnatomyDefinition(canonical);
  return (internal ? stock?.internalRouteHint : undefined) ?? stock?.routeHint;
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

const BETWEEN_RELATION = "between";

function shouldUseSiteRouteHint(sourceText: string, routeHint: RouteCode | undefined): routeHint is RouteCode {
  if (!routeHint || !SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR.has(routeHint)) {
    return false;
  }
  const first = normalizeBodySiteKey(sourceText).split(" ")[0];
  return !EXTERNAL_SITE_LOCATIVE_PREFIXES.has(first);
}

function hasSystemicCueBeforeSiteAbbreviation(
  context: HpsgClauseContext, start: number, governorStart: number | undefined
): boolean {
  let sawNonOcularDose = false;
  for (let index = governorStart ?? 0; index < start; index += 1) {
    const token = context.tokens[index];
    if (!token) {
      continue;
    }
    const route = getRouteMeaning(token);
    if (route) {
      if (governorStart === undefined &&
          sourceRangeAttachmentClass(context, token.sourceStart, token.sourceEnd) === "procedure") continue;
      if (OCULAR_ROUTE_CODES.has(route.code)) {
        return false;
      }
      const action = route.source === "verb"
        ? resolveMedicationInstructionAction(normalizeTokenLower(token), context.options)
        : undefined;
      // A suppressible administration-verb hint is a default, not explicit
      // route evidence. Let a typed ocular abbreviation refine generic verbs
      // such as "apply"; an explicit route or non-ocular dose still wins.
      if (action?.suppressMethodRouteHint) {
        continue;
      }
      return true;
    }
    const unit = normalizeUnit(normalizeTokenLower(token), context.options);
    if (unit && NON_OCULAR_DOSE_UNITS.has(unit) &&
        (governorStart !== undefined ||
          sourceRangeAttachmentClass(context, token.sourceStart, token.sourceEnd) !== "procedure")) {
      sawNonOcularDose = true;
    }
  }
  return sawNonOcularDose;
}

function anchorTargetsTypedNonSiteConcept(
  context: HpsgClauseContext,
  start: number
): boolean {
  const current = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
  if (!current || !resolveActionRelationSurface(normalizeTokenLower(current))) return false;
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
  // A later sequential phase that is only "od" repeats the administration daily.
  if (lower === "od" && start === 0 && context.inheritedAdministration) return true;
  return EYE_SITE_ABBREVIATIONS.has(lower) && (
    hasSystemicCueBeforeSiteAbbreviation(context, start, governorStart) ||
    contextSuggestsNonOcularSite(context)
  );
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
    // A licensed "at ~100 mL/hr" rate is not an unknown body site.
    // Reuse the preceding clinical lexical contribution; no extra scan.
    if (context.clinicalCache.quantityTokenIndices?.has(token.index)) return signs;
    // The complete licensed NEXT + day/daypart nominal owns its modifier.
    // Outside that constituent, ordinary site anchoring remains available.
    const nextDay = nextDayOnsetAt(context.tokens, start, context.limit);
    if (nextDay && tokensAvailable(context, start, nextDay.tokenEnd - start)) return signs;
    const relativeMarker = siteRelativeMarkerSign(token, lower);
    // Thai ที่ can introduce either a relative site predicate or a plain
    // administration site. Keep both daughters for the chart to select.
    if (relativeMarker && !SITE_ANCHORS.has(lower)) return [relativeMarker];
    if (relativeMarker) signs.push(relativeMarker);
    const predicate = sitePredicateSign(context, start);
    if (predicate) return [predicate];
    if (
      tokenBelongsToContextualPrnReasonLead(context, start) ||
      anchorTargetsTypedNonSiteConcept(context, start)
    ) {
      return signs;
    }
    const siteCandidate = getPrimarySiteMeaningCandidate(token);
    const previous = context.tokens[start - 1];
    const previousRoutePhrase = previous && !context.state.consumed.has(previous.index)
      ? `${normalizeTokenLower(previous)} ${normalizeTokenLower(token)}`
      : undefined;
    // The selected lexical abbreviation proves a Site even when the action
    // parser retained the same source as an otherwise untyped object.
    if (
      siteCandidate &&
      (governorStart !== undefined ||
        sourceRangeAttachmentClass(context, token.sourceStart, token.sourceEnd, true) !== "procedure") &&
      !(previousRoutePhrase && DEFAULT_ROUTE_SYNONYMS[previousRoutePhrase]) &&
      !shouldSuppressEyeSiteAbbreviation(context, start, lower, governorStart)
    ) {
      const abbreviationTokens = [token];
      for (let cursor = start + 1; cursor < context.limit; cursor++) {
        const next = context.tokens[cursor];
        if (!next || context.state.consumed.has(next.index) ||
            !BODY_SITE_POSTPOSITIVE_MODIFIERS.has(normalizeTokenLower(next)) ||
            isMedicationGuardMarker(context, cursor)) break;
        abbreviationTokens.push(next);
      }
      const abbreviationText = abbreviationTokens.length > 1
        ? `${siteCandidate.text} ${joinTokenText(abbreviationTokens.slice(1))}` : siteCandidate.text;
      const resolvedCandidate = resolveBodySiteLexeme(abbreviationText, context.options?.siteCodeMap, {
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
                i18n: resolvedCandidate?.siteI18n
                  ? { ...resolvedCandidate.definition?.i18n, ...resolvedCandidate.siteI18n }
                  : resolvedCandidate?.definition?.i18n,
                source: "abbreviation",
                coding: resolvedCandidate?.coding,
                administrationTargetCount: resolvedCandidate?.definition?.administrationTargetCount,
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
    // Registered anatomical spatial relations (under, below, around, ...)
    // are also locative heads, not stray leftovers outside site grammar.
    if (!SITE_ANCHORS.has(lower) && !SITE_SELF_DISPLAY_ANCHORS.has(lower)) {
      return signs;
    }
    // A selected temporal quantity owns its governor even when the following
    // event complement is unknown. WITHIN plus anatomy remains a site.
    if (DURATION_ARGUMENT_LEAD_TOKENS.has(lower) && eventOffsetQuantityAt(context, start)) return signs;
    // A complete bounded temporal measure closes its range governor. It is
    // not a bare spatial Site followed by an independent lower dose.
    if (RANGE_HEAD_CONNECTORS.has(lower)) {
      const duration = durationNominalAt(context.tokens, start, context.limit);
      if (duration && duration.tokens.every(member => !context.state.consumed.has(member.index))) return signs;
    }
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
    let phraseTokens: Token[] = [token];
    const displayTokens: Token[] = SITE_SELF_DISPLAY_ANCHORS.has(lower) ? [token] : [];
    const modifierNominal = context.tokens[complementStart] &&
        isBodySiteNominalModifier(normalizeTokenLower(context.tokens[complementStart]))
      ? bodySiteModifierNominalAt(context.tokens, complementStart, context.options?.siteCodeMap, {
          bodySiteContext: context.options?.context?.bodySiteContext, allowTerminalModifierInheritance: true
        }, context.limit) : undefined;
    const selectedModifierEnd = modifierNominal && context.tokens[modifierNominal.end - 1].sourceEnd;
    let temporalBoundary: { phraseLength: number; displayLength: number } | undefined;
    let retainedRouteNominal = false, betweenPartner = false;
    for (let cursor = start + 1; cursor < context.limit; cursor += 1) {
      const candidate = context.tokens[cursor];
      if (!candidate || context.state.consumed.has(candidate.index)) {
        break;
      }
      const candidateLower = normalizeTokenLower(candidate);
      const relationCandidates = resolveActionRelationSurfaceCandidates(candidateLower);
      if (!temporalBoundary && displayTokens.length &&
          relationCandidates.some(relation =>
            relationHasGrammarFeature(relation, "activityFallback"))) {
        const prefix = resolveBodySiteLexeme(joinTokenText(displayTokens), context.options?.siteCodeMap, {
          bodySiteContext: context.options?.context?.bodySiteContext
        });
        // An uncoded compound may still have a selected anatomical head.
        // Reuse that Site proof without borrowing its code for the whole phrase.
        if (prefix?.coding || prefix?.definition || prefix?.spatialRelation?.targetCoding ||
            bareSiteLexicalRule().match(context, complementStart).some(sign =>
              sign.span.end <= cursor && Boolean(sign.synsem.valence.site))) {
          temporalBoundary = { phraseLength: phraseTokens.length, displayLength: displayTokens.length };
        }
      }
      if (BODY_SITE_POSTPOSITIVE_MODIFIERS.has(candidateLower) && isMedicationGuardMarker(context, cursor)) break;
      // A per-side marker belongs to the dose after it, even when a focus
      // word ("เท่านั้น") stands between it and the pair.
      if (candidate.siteMarker?.kind === "distributive" && displayTokens.length) {
        const governed = perTargetSiteTokens(context, phraseTokens, cursor,
          resolveBodySiteTokenNominal(displayTokens, context.options?.siteCodeMap, {
            bodySiteContext: context.options?.context?.bodySiteContext, allowTerminalModifierInheritance: true
          })?.definition);
        if (governed !== phraseTokens) {
          phraseTokens = governed;
          break;
        }
      }
      if (
        temporalRelationStarts(context, cursor) ||
        coordinationLeadsToSchedule(context, cursor) ||
        startsMaximumCountLead(context, cursor)
      ) break;
      const selectedModifier = selectedModifierEnd !== undefined && candidate.sourceEnd <= selectedModifierEnd;
      // "Between the cheek and the gum" is one place bounded by two parts.
      if (lower === BETWEEN_RELATION && !betweenPartner && displayTokens.length &&
          coordinationConnectorKind(candidateLower) === "conjunction") {
        let partner = cursor + 1;
        while (partner < context.limit && context.tokens[partner] &&
          EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[partner]))) partner++;
        const noun = context.tokens[partner];
        if (partner < context.limit && noun && !context.state.consumed.has(noun.index) &&
            !SITE_ANCHORS.has(normalizeTokenLower(noun)) &&
            bareSiteLexicalRule().match(context, partner).some(sign => Boolean(sign.synsem.valence.site))) {
          betweenPartner = true;
          phraseTokens.push(candidate);
          displayTokens.push(candidate);
          continue;
        }
      }
      if (!selectedModifier && startsSiteCoordination(context, cursor, displayTokens)) break;
      if (candidate.kind === LexKind.Number) {
        break;
      }
      if (getDayOfWeekMeaning(candidate) || ACTION_SEQUENCE_MARKERS.has(candidateLower)) {
        break;
      }
      if (!selectedModifier && coordinationStartsAction(context, cursor)) break;
      const routePresent = Boolean(getRouteMeaning(candidate) || context.options?.routeMap?.[candidateLower]);
      // A selected whole anatomy keeps priority. Otherwise a complete symptom
      // already closes this locative nominal before an independent route word.
      const governedRouteNominal = routePresent && bodySiteModifierHasLocativeGovernor(context.tokens, cursor) &&
        (selectedModifier || !modifierNominal && !resolveSymptomDefinition(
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
        const next = context.tokens[cursor + 1];
        const nextLower = next && !context.state.consumed.has(next.index)
          ? normalizeTokenLower(next)
          : undefined;
        const continuedText = nextLower
          ? [...displayTokens, next].map((part) => part.original).join(" ")
          : "";
        const continuedSite = continuedText
          ? resolveBodySiteLexeme(continuedText, context.options?.siteCodeMap, {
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
        resolved: modifierNominal &&
            context.tokens[modifierNominal.start].sourceStart === displayTokens[0].sourceStart &&
            context.tokens[modifierNominal.end - 1].sourceEnd === displayTokens[displayTokens.length - 1].sourceEnd
          ? modifierNominal.site
          : resolveBodySiteTokenNominal(displayTokens, context.options?.siteCodeMap, {
              bodySiteContext: context.options?.context?.bodySiteContext,
              allowTerminalModifierInheritance: true
            }, sourceText)
      };
    };
    let { sourceText, isProbe, resolved } = resolveCollectedSite();
    // Complete registered anatomy keeps priority. Otherwise a known anatomical
    // constituent ends before an independently governed temporal Activity;
    // its unknown complement remains source owned by the instruction pathway.
    if (temporalBoundary && !resolved?.coding && !resolved?.definition &&
        !resolved?.spatialRelation?.targetCoding) {
      phraseTokens.length = temporalBoundary.phraseLength;
      displayTokens.length = temporalBoundary.displayLength;
      ({ sourceText, isProbe, resolved } = resolveCollectedSite());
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
      resolved = resolveBodySiteLexeme(sourceText, context.options?.siteCodeMap, {
        bodySiteContext: context.options?.context?.bodySiteContext
      });
    }
    const abbreviationCandidate = displayTokens.length === 1
      ? getPrimarySiteMeaningCandidate(displayTokens[0])
      : undefined;
    // A bare modifier is not an anatomical nominal. If an unknown governed
    // phrase stops before its head, retain it as authored source instead of
    // exporting the modifier alone as the medication's application site.
    // A complete registered symptom can still name an uncoded treatment site.
    if (!abbreviationCandidate && !resolved?.coding && !resolved?.definition &&
        !resolved?.spatialRelation?.targetCoding && (!modifierNominal || modifierNominal.site !== resolved) &&
        displayTokens.every(part => isBodySiteNominalModifier(normalizeTokenLower(part))) &&
        // A governed side can complete the coordinated daughter's selected anatomy.
        !(displayTokens.length === 1 && inheritedLateralSite(context, displayTokens[0])) &&
        !resolveSymptomDefinition(sourceText, context.options?.symptomMap, context.options?.prnReasonMap)) return signs;
    const inherited = !resolved?.definition && !resolved?.coding && !resolved?.siteI18n &&
      !resolved?.spatialRelation && displayTokens.length === 1
      ? inheritedLateralSite(context, displayTokens[0]) : undefined;
    const displayText = inherited?.text ?? abbreviationCandidate?.text ?? resolved?.displayText ?? sourceText;
    // A registered whole Site nominal can supply wording without inventing an
    // anatomical code. Selected body-site/provider meaning keeps precedence.
    const instructionSite = !abbreviationCandidate && !resolved?.coding && !resolved?.definition &&
      !resolved?.siteI18n && !resolved?.spatialRelation
      ? resolveMedicationInstructionConcept(displayText, context.options) : undefined;
    const instructionSiteI18n = instructionSite?.role === AdviceArgumentRole.Site ? instructionSite.i18n : undefined;
    // The governor alone does not supply anatomy when its complement is
    // a numerical range. Keep the whole phrase available to its own owner.
    if (displayTokens.length === 1 && displayTokens[0] === token && RANGE_HEAD_CONNECTORS.has(lower) &&
        !abbreviationCandidate && !inherited && !resolved?.definition && !resolved?.coding && !resolved?.siteI18n &&
        !resolved?.spatialRelation && instructionSite?.role !== AdviceArgumentRole.Site &&
        (doseRangeNumberAt(context.tokens, start, context.limit) ||
          eventTimingExpressionAt(context.tokens, start + 1))) return signs;
    // A configured label can differ from the registered anatomical lookup key.
    const canonical = inherited ? inherited.lookupKey ?? normalizeBodySiteKey(displayText)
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
    const featureScore = resolved
      ? BODY_SITE_FEATURE_SCORE_BONUS.get(resolved.features.kind) ?? 0
      : 0;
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
            site: {
              text: displayText,
              i18n: !resolved?.coding && resolved?.definition?.text === "affected area"
                ? withMedicationSourceI18n(sourceText, resolved?.definition?.i18n)
                : inherited?.i18n ?? resolved?.siteI18n ?? resolved?.definition?.i18n ?? instructionSiteI18n,
              source: "text",
              coding: inherited?.coding ?? resolved?.coding,
              spatialRelation: resolved?.spatialRelation,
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
                spatialRelation: resolved?.spatialRelation
              },
              administrationTargetCount: inherited?.administrationTargetCount ?? resolved?.definition?.administrationTargetCount,
              range
            }
          },
          cont: { clauseKind: "administration" }
        },
        siteTokenIndices: displayTokens.map((part) => part.index),
        score: 10 + displayTokens.length + featureScore
      })
    );
    return signs;
  });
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

export function bareSiteLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.site.bare", (context, start) =>
    context.clinicalCache.siteLookahead?.get(start) ?? matchBareSite(context, start));
}

/** A provider marker must end on an actual token boundary in this clause. */
function siteMarkerEnd(context: HpsgClauseContext, start: number, sourceEnd: number): number | undefined {
  let next = start;
  while (next < context.limit && context.tokens[next].sourceEnd <= sourceEnd) next++;
  if (next !== start && context.tokens[next - 1].sourceEnd === sourceEnd) return next;
}

/** The route's own counted unit for a per-side count ("รูจมูกข้างละ 1 ครั้ง").
 * A focus word and the side markers can stand between anatomy and count. An
 * unpaired organ needs the per-side marker to reach its paired openings. */
export function countedSiteUnitBefore(context: HpsgClauseContext, start: number): string | undefined {
  for (let index = start - 1; index >= 0 && index >= start - 7; index--) {
    let next = index + 1, distributive = false;
    while (next < start) {
      const token = context.tokens[next], marker = token.siteMarker;
      const end = marker ? siteMarkerEnd(context, next, marker.sourceEnd)
        : BODY_SITE_POSTPOSITIVE_MODIFIERS.has(normalizeTokenLower(token)) ? next + 1 : undefined;
      if (end === undefined) break;
      distributive ||= marker?.kind === "distributive";
      next = end;
    }
    if (next !== start) continue;
    const definition = resolveBodySiteLexeme(context.tokens[index].original, context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    })?.definition;
    if (definition?.perTargetText || definition?.perTargetI18n || definition?.pairedOpeningCode &&
        (distributive || context.tokens[start + 1]?.original === "ครั้ง" && start + 2 === context.limit))
      return definition.routeHint ? DEFAULT_UNIT_BY_ROUTE[definition.routeHint] : undefined;
  }
  return undefined;
}

/** The end of the amount a per-side marker distributes. */
function perSideDoseEnd(context: HpsgClauseContext, start: number): number | undefined {
  return explicitDoseLexicalEnd(context.tokens, start, context.options, context.limit) ??
    perTargetCountDoseRule().match(context, start)[0]?.span.end;
}

/** A distributive following a paired body site licenses a quantity
 * per target. The anatomy and its terminology request end before the
 * marker. An unpaired site or an absent dose cannot discharge it. */
function perTargetSiteTokens(context: HpsgClauseContext, tokens: Token[], start: number, definition?: BodySiteDefinition): Token[] {
  if ((registeredTargetCount(definition) ?? 1) < 2 ||
      !(definition?.perTargetText || definition?.perTargetI18n)) return tokens;
  if (start >= context.limit) return tokens;
  const marker = context.tokens[start].siteMarker;
  if (marker?.kind !== "distributive") return tokens;
  const next = siteMarkerEnd(context, start, marker.sourceEnd);
  if (next === undefined || next >= context.limit ||
      perSideDoseEnd(context, next) === undefined) return tokens;
  const suffix = tokensAvailable(context, start, next - start);
  return suffix ? tokens.concat(suffix) : tokens;
}

/** A registered paired nominal can enclose an overt dose. The side
 * marker must complete this anatomy across exactly that quantity; it
 * cannot nominate an absent site, or relabel a unilateral selection. */
function postposedBilateralSite(context: HpsgClauseContext, head: HpsgSign): HpsgSign | undefined {
  const site = head.synsem.valence.site;
  if (!site?.coding?.code || !site.range || !site.lookupRequest ||
      site.spatialRelation || site.administrationTargetCount) return;
  // An unpaired organ can declare the paired openings a counted dose enters.
  const organ = resolveBodySiteLexeme(site.lookupRequest.text ?? site.text ?? "", context.options?.siteCodeMap)?.definition;
  const openingCode = organ?.coding?.code === site.coding.code ? organ.pairedOpeningCode : undefined;
  const pair = registeredBilateralBodySiteDefinition({ system: openingCode ? "http://snomed.info/sct" : site.coding.system,
    code: openingCode ?? site.coding.code });
  if (!pair?.coding || pair.administrationTargetCount !== 2) return;
  // The openings of an unpaired organ may also be named before the dose.
  let start = head.span.end;
  while (openingCode && start < context.limit && context.tokens[start].siteMarker) {
    const next = siteMarkerEnd(context, start, context.tokens[start].siteMarker!.sourceEnd);
    if (next === undefined) return;
    start = next;
  }
  const leading = tokensAvailable(context, head.span.end, start - head.span.end);
  if (!leading || start >= context.limit) return;
  const end = perSideDoseEnd(context, start);
  if (end === undefined) return;
  let tokens: Token[] = [], suffix = "";
  if (!leading.length) {
    if (end >= context.limit) return;
    const marker = context.tokens[end].siteMarker;
    if (marker?.kind !== "bilateral") return;
    const next = siteMarkerEnd(context, end, marker.sourceEnd);
    const trailing = next === undefined ? undefined : tokensAvailable(context, end, next - end);
    if (!trailing) return;
    tokens = trailing;
    suffix = marker.nominalSuffix;
  }
  const nominal = context.state.input.slice(site.range.start, site.range.end) + suffix;
  const target = resolveBodySiteLexeme(openingCode ? pair.text ?? "" : nominal, context.options?.siteCodeMap);
  if (!target?.coding || target.coding.code !== pair.coding.code ||
      registeredTargetCount(target.definition, target.coding) !== pair.administrationTargetCount ||
      codingSystemWithSnomedDefault(target.coding) !== codingSystemWithSnomedDefault(pair.coding)) return;
  const exact = (sign: HpsgSign) => sign.span.end === end && sign.synsem.head.dose?.unit;
  let amounts = context.clinicalCache.quantityLookahead?.get(start)?.filter(exact);
  if (!amounts?.length) amounts = doseLexicalRule().match(context, start).filter(exact);
  if (!amounts.length) amounts = perTargetCountDoseRule().match(context, start).filter(exact);
  if (amounts.length !== 1) return;
  // A measured total on the organ does not enter two openings.
  if (openingCode && !doseUnitUsesTargetScope(amounts[0].synsem.head.dose?.unit)) return;
  const siteRange = leading.length ? { start: site.range.start, end: leading[leading.length - 1].sourceEnd } : site.range;
  const lookupText = leading.length ? context.state.input.slice(siteRange.start, siteRange.end) : nominal;
  const selected = lexicalSign({ type: "site-sign", rule: "hpsg.lex.site.bare",
    tokens: [...head.tokens, ...leading],
    siteTokenIndices: [...(head.siteTokenIndices ?? []), ...leading.map(token => token.index)],
    score: head.score + leading.length,
    synsem: { ...head.synsem, valence: { site: {
      ...(leading.length ? { administrationTargetCount: pair.administrationTargetCount } : {}),
      text: target.displayText, coding: target.coding, i18n: target.siteI18n ?? target.definition?.i18n,
      source: "text", range: siteRange,
      lookupRequest: { ...site.lookupRequest,
        ...(leading.length ? { originalText: lookupText, sourceText: lookupText, range: siteRange } : {}),
        text: lookupText, normalized: lookupText.toLowerCase(),
        canonical: target.resolutionCanonical ?? target.canonical }
    } } } });
  const measured = combineSigns(selected, amounts[0], context.deps, "hpsg.phrase.unify-adjacent");
  if (leading.length) return measured;
  const qualifier = lexicalSign({ type: "site-sign", rule: "hpsg.lex.site.postposed-laterality",
    tokens, siteTokenIndices: tokens.map(token => token.index),
    synsem: { head: {}, valence: { site: { administrationTargetCount: pair.administrationTargetCount } },
      cont: { clauseKind: "administration" } } });
  return measured && combineSigns(measured, qualifier, context.deps, "hpsg.phrase.unify-adjacent");
}

function matchBareSite(context: HpsgClauseContext, start: number): HpsgSign[] {
    const signs: HpsgSign[] = [];
    const first = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!first) {
      return [];
    }
    const firstLower = normalizeTokenLower(first);
    // A direct object of chewing denotes chewing gum. A locative
    // such as "on the gum" retains the anatomical meaning.
    if (firstLower === "gum" && context.tokens[start - 1]?.lower === "chew") return [];
    if (context.inheritedSite && ellipticalSideAt(context, start) === 'side') {
      const definition = inheritedLateralSite(context, first);
      if (definition) {
        const sourceText = joinTokenText([first]), range = rangeFromTokens([first]);
        return [lexicalSign({
          type: "site-sign", rule: "hpsg.lex.site.lateral-ellipsis", tokens: [first],
          synsem: {
            head: { route: definition.routeHint ? { code: definition.routeHint } : undefined },
            valence: { site: {
              text: definition.text, i18n: definition.i18n, coding: definition.coding,
              administrationTargetCount: definition.administrationTargetCount,
              source: "text", range,
              lookupRequest: {
                originalText: sourceText, text: sourceText, normalized: sourceText.toLowerCase(),
                canonical: definition.lookupKey ?? normalizeBodySiteKey(definition.text ?? sourceText), isProbe: false,
                inputText: context.state.input,
                sourceText: range ? context.state.input.slice(range.start, range.end) : sourceText,
                range
              }
            } },
            cont: { clauseKind: "administration" }
          },
          siteTokenIndices: [first.index], score: 9
        })];
      }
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
      for (const frame of getProceduralFrames(context)) {
        if (frame.span.start >= first.sourceStart || first.sourceEnd > frame.span.end) continue;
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
    for (let span = maxSpan; span >= 1; span -= 1) {
      const tokens = tokensAvailable(context, start, span);
      if (!tokens) {
        continue;
      }
      if (tokens.some(token => {
        const lower = normalizeTokenLower(token);
        return !lower || siteBoundary(token, context, true) && !(
          selectedSiteEnd !== undefined && token.sourceEnd <= selectedSiteEnd &&
          (isBodySiteNominalModifier(lower) || lower === "," ||
            coordinationConnectorKind(lower) === "conjunction")
        );
      })) continue;
      const originalText = joinTokenText(tokens);
      const isProbe = originalText.includes("{") || originalText.includes("}");
      const rawRange = rangeFromTokens(tokens);
      let trimmedRange = trimBraceRange(context.state.input, rawRange);
      let sourceText = (
        trimmedRange
          ? context.state.input.slice(trimmedRange.start, trimmedRange.end)
          : originalText
      ).replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
      const resolved = modifierNominal?.start === start && modifierNominal.end === start + span
        ? modifierNominal.site
        : resolveBodySiteTokenNominal(tokens, context.options?.siteCodeMap, {
            bodySiteContext: context.options?.context?.bodySiteContext,
            allowTerminalModifierInheritance: selectedSiteEnd !== undefined
          }, sourceText);
      if (!resolved?.coding && !resolved?.definition) {
        continue;
      }
      // "ข้างละ" after an already paired nominal marks the dose, so the
      // anatomy's own wording ends before it.
      const scope = resolved.definition?.pairedDoseScopeI18n?.th;
      if (scope && trimmedRange && sourceText.endsWith(" " + scope)) {
        const head = sourceText.slice(0, -scope.length).trim();
        if ((registeredTargetCount(resolveBodySiteLexeme(head, context.options?.siteCodeMap)?.definition) ?? 1) >= 2) {
          sourceText = head;
          trimmedRange = { start: trimmedRange.start, end: trimmedRange.start + head.length };
        }
      }
      // A grammatical article belongs to the containing phrase, not the bare
      // anatomical span. Exact configured article-bearing phrases still own it.
      if (EVENT_ARTICLE_TOKENS.has(firstLower) &&
          resolved.lookupCanonical !== resolved.resolutionCanonical) continue;
      const displayText = resolved.displayText ?? sourceText;
      const routeHint = routeHintForSite(resolved, context.options?.siteCodeMap);
      const featureScore = BODY_SITE_FEATURE_SCORE_BONUS.get(resolved.features.kind) ?? 0;
      const extent = perTargetSiteTokens(context, tokens, start + span, resolved.definition);
      signs.push(
        lexicalSign({
          type: "site-sign",
          rule: extent === tokens ? "hpsg.lex.site.bare" : "hpsg.lex.site.distributive",
          tokens: extent,
          synsem: {
            head: {
              route: shouldUseSiteRouteHint(sourceText, routeHint)
                ? { code: routeHint }
                : undefined
            },
            valence: {
              site: {
                text: displayText,
                i18n: !resolved.coding && resolved.definition?.text === "affected area"
                  ? withMedicationSourceI18n(sourceText, resolved.definition?.i18n)
                  : resolved.siteI18n ?? resolved.definition?.i18n,
                source: "text",
                coding: resolved.coding,
                spatialRelation: resolved.spatialRelation,
                lookupRequest: {
                  nominalModifiers: resolved.nominalModifiers,
                  originalText,
                  text: sourceText,
                  normalized: sourceText.toLowerCase(),
                  canonical: resolved.resolutionCanonical ?? normalizeBodySiteKey(displayText),
                  isProbe,
                  inputText: context.state.input,
                  sourceText,
                  range: trimmedRange ?? rawRange,
                  spatialRelation: resolved.spatialRelation
                },
                administrationTargetCount: resolved.definition?.administrationTargetCount,
                range: trimmedRange ?? rawRange
              }
            },
            cont: { clauseKind: "administration" }
          },
          siteTokenIndices: tokens.map((token) => token.index),
          score: 8 + span + featureScore
        })
      );
      const paired = postposedBilateralSite(context, signs[0]);
      if (paired) return [paired];
      break;
    }
    return signs;
}
