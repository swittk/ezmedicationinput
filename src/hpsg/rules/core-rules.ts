import { hasCompoundDoseUnitHead, quantityTokenAvailable } from "../quantity-lexicon";
import lexicalClasses from "../lexical-classes.json";
import { durationNominalAt, additionalOccurrenceAt, timingLexicalRule, timeOfDayRule, isScheduleLead, cadenceNominalEnd, countAndDurationRule, eventOffsetQuantityAt } from "./timing-rules";
import {
  DEFAULT_BODY_SITE_SNOMED,
  DEFAULT_ROUTE_SYNONYMS,
  EVENT_TIMING_TOKENS,
  DEFAULT_UNIT_BY_ROUTE,
  normalizeBodySiteKey,
  ROUTE_TEXT
} from "../../maps";
import { getRouteMeaning, getDayOfWeekMeaning } from "../../lexer/meaning";
import { parseAdditionalInstructions } from "../../advice";
import { LexKind } from "../../lexer/token-types";
import { Token } from "../../parser-state";
import { resolveBodySiteLexeme } from "../../body-site-grammar";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, RouteCode, type ParseOptions } from "../../types";
import { isDiscreteUnit, normalizeUnit } from "../../unit-lexicon";
import { inferUnitFromContext } from "../../context";
import { resolveMedicationInstructionAction } from "../../instruction-action-terminology";
import { isInstructionConditionActivity } from "../../instruction-action-parser";
import { isFirstAdministrationReference, resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import { frameActionDefinition } from "../../instruction-graph";
import { getProceduralActionProgram, getProceduralFrames, sourceRangeAttachmentClass, actionEventRelationAt, localAdministrationDurationSpan } from "../procedural-context";
import {
  FREQUENCY_NUMBER_WORDS,
  FREQUENCY_TIMES_WORDS,
  mapIntervalUnit,
  weekdayComplementNominalEnd
} from "../timing-lexicon";
import {
  ACTION_COORDINATION_CONNECTORS,
  ACTION_DIRECTIVE_PREFIXES,
  NEGATIVE_ACTION_DIRECTIVE_LEADS,
  BODY_SITE_PARTITIVE_CONNECTORS,
  BODY_SITE_PARTITIVE_HEADS,
  CLOCK_LEAD_TOKENS,
  isClockListSeparator,
  EVENT_PREPOSITIONS,
  COMPOUND_DOSE_UNITS,
  CONNECTORS,
  COORDINATED_NOUN_METHOD_VERBS,
  COUNT_CONNECTOR_WORDS_DATA,
  SUPPLEMENTAL_DOSE_MODIFIERS, POST_QUANTITY_MODIFIERS,
  DOSE_COMPARATOR_PREFIXES,
  DOSE_COMPARATOR_SYMBOLS,
  doseComparatorNumberAt,
  doseRangeNumberAt,
  millionDoseNumberAt,
  compactMillionDoseNumber,
  DOSE_ADDITIVE_QUANTITY_CONNECTORS,
  DOSE_FRACTION_ARTICLES,
  DOSE_FRACTION_DENOMINATOR_WORDS,
  DOSE_FRACTION_WORDS,
  DOSE_TARGET_SLOT_HEADS,
  DOSE_NUMBER_WORDS,
  DOSE_UNIT_CONNECTORS,
  IMPLICIT_SINGLE_DOSE_UNITS,
  QUALITATIVE_DOSE_MODIFIERS,
  QUALITATIVE_DOSE_UNITS,
  FREQUENCY_ALTERNATIVE_CONNECTORS,
  LIST_SEPARATORS,
  METHOD_NOUN_LEFT_CONTEXT,
  POSITIVE_DIRECTIVE_MARKERS,
  MEDICATION_OBJECT_FILLERS,
  SUPPLEMENTAL_DOSE_DETERMINERS,
  DOSE_ORDINAL_MODIFIERS,
  PHASE_ADJUSTMENT_LEAD_SEQUENCES,
  PHASE_ADDITION_LEAD_SEQUENCES,
  MILLION_DOSE_MULTIPLIER_TOKENS,
  PERCENT_BODY_AREA_UNITS,
  RANGE_CONNECTORS,
  PRODUCT_EXTERNAL_MODIFIERS,
  PRODUCT_FORM_MODIFIERS,
  PRODUCT_METHOD_REALIZATIONS,
  PRODUCT_SOURCE_PREPOSITIONS,
  methodAuxiliaryVerbsForLocale,
  productMethodRealization,
  coordinationConnectorKind,
  ROUTE_BLOCKED_BY_FOLLOWING_PARTITIVE_HEADS,
  abbreviatedRouteDoseUnit, ROUTE_SITE_PREPOSITIONS,
  ROUTE_GOVERNORS,
  SITE_ANCHORS,
  SITE_FILLERS
} from "../lexical-classes";
import { countedSiteUnitBefore, ellipticalSideAt } from "./site-rules";
import {
  cloneMethodCoding,
  isMedicationAdministrationMethod,
  resolveMedicationAdministrationMethod,
  resolveCompoundMedicationMethod
} from "../method-lexicon";
import {
  HpsgClauseContext,
  nextDayOnsetAt,
  sourceRangeOverlapsContextDate,
  isClockLikeLower,
  isAmPmLower,
  isPunctuation,
  joinTokenText,
  lexicalRule,
  maximumDosePerPeriodAt,
  medicationAmountAt, directDoseUnitAfter, attributiveStrengthAfter, doseUnitIndexAfter,
  compoundDoseUnitAt,
  normalizeTokenLower,
  parseClockToken,
  plainClinicalNumberAt,
  rangeFromTokens,
  tokensAvailable
} from "../rule-context";
import { HpsgLexicalRule, HpsgSign, emptySynsem, lexicalSign } from "../signature";
import { clinicalQuantityLexicalRule } from "./clinical-quantity-rules";
import { productRouteHint } from "./product-route";
import { baseLanguageTag } from "../../localization";
import { inferMedicationLocale } from "../../locale-detection";

function looksLikeLocaleMethodAuxiliary(context: HpsgClauseContext, start: number, verb: string): boolean {
  const token = context.tokens.slice(start, start + 1)[0];
  if (!token) return false;
  const locale = baseLanguageTag(context.options?.locale) ?? inferMedicationLocale(token.original, "en");
  if (!methodAuxiliaryVerbsForLocale(locale).has(verb)) return false;
  const next = context.tokens[start + 1];
  if (!next) return false;
  return Boolean(resolveMedicationInstructionAction(normalizeTokenLower(next), context.options));
}

function looksLikeCoordinatedNoun(context: HpsgClauseContext, start: number, verb: string): boolean {
  if (!COORDINATED_NOUN_METHOD_VERBS.has(verb)) return false;
  const previous = context.tokens[start - 1];
  const next = context.tokens[start + 1];
  const previousLower = previous ? normalizeTokenLower(previous) : "";
  const nextLower = next ? normalizeTokenLower(next) : "";
  if (METHOD_NOUN_LEFT_CONTEXT.get(verb)?.has(previousLower)) {
    return true;
  }
  return previous?.original === "," && (
    next?.original === "," || ACTION_COORDINATION_CONNECTORS.has(nextLower)
  );
}

function methodTokenBelongsToScopedInstruction(
  context: HpsgClauseContext,
  item: Token
): boolean {
  return getProceduralFrames(context).some((frame) =>
    frame.span.start <= item.sourceStart && item.sourceEnd <= frame.span.end &&
    (frame.polarity === AdvicePolarity.Negate || frame.args.some(argument =>
      argument.role === AdviceArgumentRole.Activity && argument.relation === AdviceRelation.Without &&
      argument.span && argument.span.start <= item.sourceStart && item.sourceEnd <= argument.span.end))
  );
}

const PHASE_ADJUSTMENTS_BY_FIRST = new Map<string, Array<{
  kind: "replace" | "add"; parts: readonly string[];
}>>();
for (const inventory of [
  { kind: "replace" as const, sequences: PHASE_ADJUSTMENT_LEAD_SEQUENCES },
  { kind: "add" as const, sequences: PHASE_ADDITION_LEAD_SEQUENCES }
]) {
  for (const parts of inventory.sequences) {
    const bucket = PHASE_ADJUSTMENTS_BY_FIRST.get(parts[0]) ?? [];
    bucket.push({ kind: inventory.kind, parts });
    PHASE_ADJUSTMENTS_BY_FIRST.set(parts[0], bucket);
  }
}

/** Bounded lexical recognition shared by chart and boundary candidacy.
 * @param tokens Source tokens with the existing locale normalization.
 * @param start Candidate head index; never searches arbitrary later text.
 * @param limit Exclusive end of the current constituent.
 */
export function phaseAdjustmentAt(tokens: readonly Token[], start: number, limit = tokens.length) {
  const first = tokens[start];
  if (!first || start >= limit) return undefined;
  const candidates = PHASE_ADJUSTMENTS_BY_FIRST.get(normalizeTokenLower(first));
  if (!candidates) return undefined;
  // A transitive adjustment may select a nominal dose or a temporal target,
  // with or without an explicit restrictor. Its clock and target amount must
  // still be independent typed daughters of the registered verb/linker.
  const negated = ACTION_DIRECTIVE_PREFIXES.some(prefix =>
    prefix.polarity === AdvicePolarity.Negate && start >= prefix.parts.length &&
    prefix.parts.every((part, index) =>
      normalizeTokenLower(tokens[start - prefix.parts.length + index]) === part));
  if (negated) return undefined;
  for (const candidate of candidates) {
    if (candidate.kind !== "replace" || candidate.parts.length < 2) continue;
    // The registered verb selects its own target-amount linker. Its target
    // can be a nominal dose (the 20:00 dose) or an explicit time (at 20:00).
    // Both are typed clock arguments; neither licenses arbitrary text targets.
    const headLength = candidate.parts.length - 1;
    if (!candidate.parts.every((part, index) => index === headLength ||
        tokens[start + index] && normalizeTokenLower(tokens[start + index]) === part)) continue;
    let targetIndex = start + headLength;
    if (tokens[targetIndex] && lexicalClasses.phaseTargetRestrictors.indexOf(
      normalizeTokenLower(tokens[targetIndex])) >= 0) targetIndex++;
    const lead = tokens[targetIndex] && normalizeTokenLower(tokens[targetIndex]);
    const nominal = lead && lexicalClasses.phaseTargetDeterminers.indexOf(lead) >= 0;
    const temporal = lead && CLOCK_LEAD_TOKENS.has(lead);
    const doseSlot = lead && DOSE_TARGET_SLOT_HEADS.has(lead);
    const prefixedTarget = nominal || temporal || doseSlot;
    const targetStart = targetIndex + (prefixedTarget ? 1 : 0);
    const event = tokens[targetStart] && EVENT_TIMING_TOKENS[normalizeTokenLower(tokens[targetStart])];
    if (tokens[targetStart]?.kind !== LexKind.TimeLike && !event) continue;
    let linkerIndex = targetStart + 1;
    const noun = tokens[linkerIndex] && lexicalClasses.phaseDoseNouns.indexOf(
      normalizeTokenLower(tokens[linkerIndex])) >= 0;
    if ((nominal || !prefixedTarget) && !noun) continue;
    if (noun) linkerIndex++;
    const linker = tokens[linkerIndex] && normalizeTokenLower(tokens[linkerIndex]);
    if (!linker || lexicalClasses.phaseTargetLinkers.indexOf(linker) < 0 ||
        linker !== candidate.parts[headLength] || linkerIndex + 1 >= limit ||
        explicitDoseLexicalEnd(tokens, linkerIndex + 1, undefined, limit) === undefined) continue;
    return { kind: "replace-target" as const, end: linkerIndex + 1, targetStart };
  }
  for (const { kind, parts } of candidates) {
    if (start + parts.length >= limit) continue;
    if (parts.every((part, index) => tokens[start + index] &&
      normalizeTokenLower(tokens[start + index]) === part)) {
      // A supplemental modifier belongs to the dose NP (another half tablet),
      // not to both the ADD operator and its amount daughter. The lexical head
      // may select that modifier without consuming overlapping source spans.
      const supplemental = kind === "add" && parts.length > 1 &&
        SUPPLEMENTAL_DOSE_MODIFIERS.has(parts[parts.length - 1]);
      return { kind, end: start + parts.length - (supplemental ? 1 : 0) };
    }
  }
  return undefined;
}

/** A typed ADD/REPLACE operator composes with ordinary dose/time daughters. */
export function phaseAdjustmentLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.regimen.phaseAdjustment", (context, start) => {
    const match = phaseAdjustmentAt(context.tokens, start, context.limit);
    if (!match) return [];
    const tokens = tokensAvailable(context, start, match.end - start);
    if (!tokens) return [];
    if (match.kind === "replace-target") {
      const targetRule = context.tokens[match.targetStart].kind === LexKind.TimeLike
        ? timeOfDayRule() : timingLexicalRule();
      const target = targetRule.match(context, match.targetStart).find(item =>
        (item.synsem.head.schedule?.timeOfDay?.length ?? 0) +
        (item.synsem.head.schedule?.when?.length ?? 0) === 1);
      if (!target) return [];
      return [lexicalSign({
        type: "adjustment-sign",
        rule: "hpsg.lex.regimen.targeted-phase-adjustment",
        tokens,
        synsem: { head: { schedule: target.synsem.head.schedule }, valence: {},
          cont: { regimenAdjustment: "replace-target" } },
        score: 25 + tokens.length
      })];
    }
    if (match.kind === "add") {
      let cursor = match.end;
      if (context.tokens[cursor] && DOSE_FRACTION_ARTICLES.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
      const time = context.tokens[cursor];
      if (time) {
        const rule = time.kind === LexKind.TimeLike ? timeOfDayRule() : timingLexicalRule();
        for (const timing of rule.match(context, cursor)) {
          const noun = context.tokens[cursor + timing.tokens.length];
          if (!noun || lexicalClasses.phaseDoseNouns.indexOf(normalizeTokenLower(noun)) < 0) continue;
          const members = tokensAvailable(context, start, cursor + timing.tokens.length + 1 - start);
          if (!members) continue;
          return [lexicalSign({
            type: "adjustment-sign", rule: "hpsg.lex.regimen.ellipticDoseAddition", tokens: members,
            synsem: { head: { schedule: timing.synsem.head.schedule }, valence: {},
              cont: { regimenAdjustment: "add" } },
            score: 25 + members.length
          })];
        }
      }
    }
    return [lexicalSign({
      type: "adjustment-sign",
      rule: "hpsg.lex.regimen.phaseAdjustment",
      tokens,
      synsem: {
        head: {}, valence: {},
        cont: { regimenAdjustment: match.kind }
      },
      score: 8 + tokens.length
    })];
  });
}

export function directiveMarkerLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.directiveMarker", (context, start) => {
    const available = tokensAvailable(context, start, 1);
    const marker = available?.[0];
    if (!available || !marker || !POSITIVE_DIRECTIVE_MARKERS.has(normalizeTokenLower(marker))) return [];
    const target = context.tokens[start + 1];
    if (!target || context.state.consumed.has(target.index)) return [];
    const targetLower = normalizeTokenLower(target);
    const definition = resolveMedicationInstructionAction(targetLower, context.options);
    if (!definition || definition.procedural || !definition.administrationMethod?.code) return [];
    return [lexicalSign({
      type: "connector-sign",
      rule: "hpsg.lex.directiveMarker",
      tokens: available,
      synsem: { head: {}, valence: {}, cont: { clauseKind: "administration" } },
      score: 6
    })];
  });
}

function selectedMethodDurationIndices(
  context: HpsgClauseContext, start: number, headStart: number,
  definition: NonNullable<ReturnType<typeof resolveMedicationAdministrationMethod>>
): number[] | undefined {
  const program = getProceduralActionProgram(context);
  const frame = program.frames.find(candidate =>
    candidate.span.start === headStart && candidate.predicate.lemma === definition.code);
  const range = frame && localAdministrationDurationSpan(frame, definition, program);
  if (!range) return undefined;
  let index = start;
  while (index < context.limit && context.tokens[index].sourceStart < range.start) index++;
  if (index >= context.limit || context.tokens[index].sourceStart !== range.start) return undefined;
  const indices: number[] = [];
  for (; index < context.limit; index++) {
    const token = context.tokens[index];
    if (token.sourceEnd > range.end || context.state.consumed.has(token.index)) return undefined;
    indices.push(token.index);
    if (token.sourceEnd === range.end) return indices;
  }
  return undefined;
}

export function methodLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.method", (context, start) => {
    const single = tokensAvailable(context, start, 1);
    const first = single?.[0];
    if (!single || !first) {
      return [];
    }
    if (methodTokenBelongsToScopedInstruction(context, first)) return [];
    const following = context.tokens[start + 1];
    const joined = resolveCompoundMedicationMethod(first, following, context.options);
    const tokens = joined ? tokensAvailable(context, start, 2) : single;
    if (!tokens) return [];
    const token = joined ? tokens[1] : first;
    const verb = normalizeTokenLower(token);
    if (!joined && (looksLikeLocaleMethodAuxiliary(context, start, verb) ||
        looksLikeCoordinatedNoun(context, start, verb))) {
      return [];
    }
    const methodDefinition = joined ?? resolveMedicationAdministrationMethod(verb, context.options);
    if (!methodDefinition || isInstructionConditionActivity(context.tokens, start, methodDefinition, verb)) return [];
    // A complete available product nominal owns its internal method-like word.
    // Punctuation or an already consumed daughter cannot establish that nominal.
    const productNominal = !joined && start > 0 ? tokensAvailable(context, start - 1, 2) : undefined;
    const productPrefix = productNominal && normalizeTokenLower(productNominal[0]);
    if (productPrefix && !isPunctuation(productPrefix) && productRouteHint(productPrefix + " " + verb)) return [];
    const headClass = sourceRangeAttachmentClass(context, first.sourceStart, token.sourceEnd);
    const routeOverride = methodDefinition.methodRouteOverride;
    const verbRouteHint = methodDefinition.verbRouteHint;
    const route = routeOverride
      ? { code: routeOverride, text: ROUTE_TEXT[routeOverride] }
      : methodDefinition.suppressMethodRouteHint
        ? undefined
        : verbRouteHint
          ? { code: verbRouteHint, text: ROUTE_TEXT[verbRouteHint] }
          : getRouteMeaning(token);
    // An infusion medium introduced by IN is neither a nasal route nor the
    // active medication dose. Keep its whole measured phrase with the method.
    if (methodDefinition.administrationDurationIntroducers && methodDefinition.administrationDurationIntroducers.indexOf("in") >= 0) {
      const prep = start + tokens.length + (following && MEDICATION_OBJECT_FILLERS.has(normalizeTokenLower(following)) ? 1 : 0);
      if (context.tokens[prep]?.lower === "in") {
        const medium = medicationAmountAt(context, prep + 1);
        if (medium?.unit && /^(?:ml|l)$/iu.test(medium.unit)) {
          let end = medium.end;
          const material = context.tokens[end];
          if (material && resolveMedicationInstructionConcept(material.original, context.options)?.role === "substance") end++;
          const phrase = tokensAvailable(context, start, end - start);
          if (phrase) return [lexicalSign({
            type: "method-sign", rule: "hpsg.lex.method.inCarrier", tokens: phrase,
            synsem: {
              head: { method: { verb, headClass, coding: cloneMethodCoding(methodDefinition.administrationMethod) } },
              valence: { patientInstruction: { text: context.state.input.slice(context.tokens[prep].sourceStart,
                phrase[phrase.length - 1].sourceEnd) } }, cont: { clauseKind: "administration" }
            }, score: 55
          })];
        }
      }
    }
    const sign = lexicalSign({
      type: "method-sign",
      rule: "hpsg.lex.method",
      tokens,
      synsem: {
        head: {
          method: {
            verb,
            headClass,
            supportVerb: methodDefinition.supportVerb ? true : undefined,
            coding: cloneMethodCoding(methodDefinition.administrationMethod)
          },
          route: route ? { code: route.code, text: route.text } : undefined
        },
        valence: {},
        cont: { clauseKind: "administration" }
      },
      score: 10
    });
    // This valence has already selected an action-local Duration. Give its
    // exact source coverage to the administering method while leaving the
    // dose and any interleaved recurrence to their own signs.
    if (methodDefinition.procedural && methodDefinition.argumentParser === "amount-duration" && headClass === "administration") {
      const tokenIndices = selectedMethodDurationIndices(context, start + tokens.length, first.sourceStart, methodDefinition);
      if (tokenIndices) {
        sign.consumedTokenIndices = [...sign.consumedTokenIndices, ...tokenIndices];
        sign.evidence.push({ rule: "hpsg.lex.method.elapsedArgument", lexicalCategory: "instruction", tokenIndices });
      }
    }
    return [sign];
  });
}

function routeTokenIsTemporalPrepositionBeforeTiming(
  context: HpsgClauseContext,
  start: number,
  span: number
): boolean {
  if (span !== 1) return false;
  const token = context.tokens[start];
  if (!token || !SITE_ANCHORS.has(normalizeTokenLower(token))) return false;
  const intervalValue = context.tokens[start + 1];
  const intervalUnit = context.tokens[start + 2];
  const intervalCardinal = intervalValue?.kind === LexKind.Number
    ? intervalValue.value
    : intervalValue ? FREQUENCY_NUMBER_WORDS[normalizeTokenLower(intervalValue)] : undefined;
  if (intervalCardinal !== undefined && intervalCardinal >= 0 &&
      intervalUnit && mapIntervalUnit(normalizeTokenLower(intervalUnit))) {
    return true;
  }
  let cursor = start + 1;
  while (cursor < context.limit) {
    const candidate = context.tokens[cursor];
    if (!candidate || context.state.consumed.has(candidate.index)) return false;
    const lower = normalizeTokenLower(candidate);
    if (SITE_FILLERS.has(lower)) {
      cursor += 1;
      continue;
    }
    if (EVENT_TIMING_TOKENS[lower]) return true;
    if (weekdayComplementNominalEnd(context.tokens, cursor, context.limit) === undefined) return false;
    // A registered route abbreviation immediately after its matching dose
    // can stand independently of a following weekday complement.
    const route = getRouteMeaning(token);
    const licensed = route && abbreviatedRouteDoseUnit(token.original, route.code);
    if (licensed && start >= 2) {
      const unit = normalizeUnit(normalizeTokenLower(context.tokens[start - 1]), context.options);
      if (unit === licensed &&
          explicitDoseLexicalEnd(context.tokens, start - 2, context.options, start) === start) return false;
    }
    return true;
  }
  return false;
}

function routeTokenIsSitePrepositionBeforeResolvableSite(
  context: HpsgClauseContext,
  start: number,
  span: number
): boolean {
  if (span !== 1) return false;
  const token = context.tokens[start];
  if (!token || !SITE_ANCHORS.has(normalizeTokenLower(token))) return false;
  // A determiner needs a nominal complement: "in the other eye" is a
  // preposition even when the nominal is not a coded site.
  const complement = start + 1 < context.limit ? normalizeTokenLower(context.tokens[start + 1]) : "";
  // A capitalized "IN" inside lowercase text remains the authored route code.
  const codedRoute = token.original === "IN" && context.tokens[start + 1]?.original !== complement.toUpperCase();
  if (!codedRoute && /^(?:the|your|a|an|other|unaffected)$/u.test(complement)) return true;
  // "in the right" governs a side; it is never the intranasal abbreviation.
  let side = start + 1;
  while (side < context.limit && SITE_FILLERS.has(normalizeTokenLower(context.tokens[side]))) side++;
  if (side < context.limit && ellipticalSideAt(context, side) === 'side') return true;
  const maxEnd = Math.min(context.limit, start + 7);
  for (let end = start + 2; end <= maxEnd; end += 1) {
    const following = context.tokens.slice(start + 1, end);
    if (!following.length || following.some((candidate) => context.state.consumed.has(candidate.index))) {
      continue;
    }
    const siteText = following
      .filter((candidate) => !SITE_FILLERS.has(normalizeTokenLower(candidate)))
      .map((candidate) => candidate.original)
      .join(" ")
      .trim();
    if (!siteText) continue;
    const resolved = resolveBodySiteLexeme(siteText, context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    });
    if (resolved?.coding || resolved?.definition) return true;
  }
  return false;
}

/** An exact end lets an adjacent constituent request this same route owner. */
// A route may cross punctuation or be governed by another lexical item.
// Index the stock dictionary by first word. Custom routes and body-site
// prepositions keep their full lookup and registered-provider order.
const ROUTE_INITIALS = new Set<string>();
for (const key of Object.keys(DEFAULT_ROUTE_SYNONYMS)) {
  const initial = key.split(" ", 1)[0];
  ROUTE_INITIALS.add(initial);
  if (initial.endsWith(".")) ROUTE_INITIALS.add(initial.slice(0, -1));
}

function possibleRoutePrefix(phrase: string): boolean {
  const word = /\s/.test(phrase) ? phrase.trim().split(/\s+/, 1)[0] : phrase;
  if (!word || ROUTE_INITIALS.has(word) || ROUTE_GOVERNORS.has(word)) return true;
  // Hyphenated input may be resolved against a space-delimited alias.
  return word.includes("-");
}

export function routeLexicalRule(exactEnd?: number): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.route", (context, start) => {
    const cached = context.clinicalCache.routeLookahead?.get(start);
    if (cached) return exactEnd === undefined ? cached
      : cached.filter(sign => sign.tokens.length === exactEnd - start);
    const signs: HpsgSign[] = [];
    const maxEnd = Math.min(start + 24, context.limit);
    const limit = exactEnd ?? maxEnd;
    if (limit > maxEnd || limit <= start) return signs;
    const { tokens, state, options } = context;
    const customRoutes = options?.routeMap;
    const first = tokens[start];
    if (!first) return signs;
    const openVocabulary = customRoutes || ROUTE_SITE_PREPOSITIONS.has(normalizeTokenLower(first));
    let phrase = "";
    let canExtend = true;
    for (let index = start; index < limit && canExtend; index++) {
      const token = tokens[index];
      if (!token || state.consumed.has(token.index)) break;
      const part = normalizeTokenLower(token);
      if (!isPunctuation(part)) {
        if (!phrase && !openVocabulary && index + 1 < limit) canExtend = possibleRoutePrefix(part);
        phrase += phrase ? " " + part : part;
      }
      const end = index + 1;
      if ((exactEnd !== undefined && end !== exactEnd) || !phrase) continue;
      const span = end - start;
      if (span === 1 && isMedicationAdministrationMethod(phrase, context.options)) continue;
      if (
        routeTokenIsPartitiveSiteHead(context, start, span) ||
        routeTokenIsSitePrepositionBeforeResolvableSite(context, start, span) ||
        routeTokenIsTemporalPrepositionBeforeTiming(context, start, span)
      ) {
        continue;
      }
      const normalized = phrase.replace(/\s+/g, " ").trim();
      const customCode = customRoutes && registeredRouteAlias(normalized, customRoutes);
      const route = customCode
        ? { code: customCode, text: ROUTE_TEXT[customCode] }
        : (span === 1 ? getRouteMeaning(first) : undefined) ??
          registeredRouteAlias(normalized, DEFAULT_ROUTE_SYNONYMS) ??
          routeFromSitePrepositionPhrase(context, start, end);
      if (!route) {
        continue;
      }
      const sign = lexicalSign({
        type: "route-sign",
        rule: "hpsg.lex.route",
        tokens: tokens.slice(start, end),
        synsem: {
          head: {
            route: {
              code: route.code,
              text: route.text
            }
          },
          valence: {},
          cont: { clauseKind: "administration" }
        },
        score: 8 + span
      });
      if (customRoutes) {
        sign.evidence[0].routeLexeme = route.code;
        if (customCode) sign.evidence[0].configuredRoute = true;
      }
      signs.push(sign);
    }
    // Preserve longest-first order for chart seeding and adjacent callers.
    if (signs.length > 1) signs.reverse();
    if (exactEnd === undefined) (context.clinicalCache.routeLookahead ??= new Map()).set(start, signs);
    return signs;
  });
}

/** A licensed compound can replace two adjacent lexical mentions of the same route. */
export function configuredRouteCoveringSplit(
  routes: ReadonlyMap<number, readonly HpsgSign[]>, left: HpsgSign, right: HpsgSign
): HpsgSign | undefined {
  const route = left.synsem.head.route;
  const other = right.synsem.head.route;
  const boundary = right.span.start;
  if (!route || route.code !== other?.code || route.attachmentClass !== other.attachmentClass ||
      left.span.end !== boundary) return undefined;
  // Scope-sensitive alternatives must keep their own licensing and scores.
  if (left.synsem.nonlocal?.scopeRequirements?.length || right.synsem.nonlocal?.scopeRequirements?.length)
    return undefined;
  for (const prefix of left.evidence) {
    const prefixTokens = prefix.tokenIndices;
    if (prefix.routeLexeme !== route.code || prefixTokens[prefixTokens.length - 1] !== boundary - 1) continue;
    const candidates = routes.get(prefixTokens[0]);
    if (!candidates) continue;
    for (const suffix of right.evidence) {
      if (suffix.routeLexeme !== route.code || suffix.tokenIndices[0] !== boundary) continue;
      const end = suffix.tokenIndices[suffix.tokenIndices.length - 1] + 1;
      const compound = candidates.find(sign => sign.span.end === end && sign.evidence[0].configuredRoute &&
        sign.synsem.head.route?.attachmentClass === route.attachmentClass &&
        !sign.synsem.nonlocal?.scopeRequirements?.length);
      if (compound) return compound;
    }
  }
  return undefined;
}

function routeTokenIsPartitiveSiteHead(
  context: HpsgClauseContext,
  start: number,
  span: number
): boolean {
  if (span !== 1) {
    return false;
  }
  const head = context.tokens[start];
  const connector = context.tokens[start + 1];
  const target = context.tokens[start + 2];
  if (!head || !connector || !target) {
    return false;
  }
  const headLower = normalizeTokenLower(head);
  if (
    !ROUTE_BLOCKED_BY_FOLLOWING_PARTITIVE_HEADS.has(headLower) ||
    !BODY_SITE_PARTITIVE_HEADS.has(headLower) ||
    !BODY_SITE_PARTITIVE_CONNECTORS.has(normalizeTokenLower(connector)) ||
    context.state.consumed.has(connector.index) ||
    context.state.consumed.has(target.index)
  ) {
    return false;
  }
  const maxEnd = Math.min(context.limit, start + 6);
  for (let end = start + 3; end <= maxEnd; end += 1) {
    const tokens = context.tokens.slice(start, end);
    if (tokens.some((token) => context.state.consumed.has(token.index))) {
      return false;
    }
    const resolved = resolveBodySiteLexeme(joinTokenText(tokens), context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    });
    if (resolved?.features.kind === "partitive") {
      return true;
    }
  }
  return false;
}

function routeFromSitePrepositionPhrase(
  context: HpsgClauseContext,
  start: number,
  end: number
): { code: RouteCode; text?: string } | undefined {
  if (end <= start + 1 || !ROUTE_SITE_PREPOSITIONS.has(normalizeTokenLower(context.tokens[start]))) {
    return undefined;
  }
  const siteText = context.tokens.slice(start + 1, end).map((token) => token.original).join(" ");
  const resolved = resolveBodySiteLexeme(siteText, context.options?.siteCodeMap, {
    bodySiteContext: context.options?.context?.bodySiteContext
  });
  const routeHint = resolved?.definition?.routeHint ??
    DEFAULT_BODY_SITE_SNOMED[resolved?.canonical ?? ""]?.routeHint;
  return routeHint ? { code: routeHint, text: ROUTE_TEXT[routeHint] } : undefined;
}

function registeredRouteAlias<T>(phrase: string, entries: Readonly<Record<string, T>>): T | undefined {
  while (phrase) {
    const direct = entries[phrase] || entries[`${phrase}.`];
    if (direct) return direct;
    if (phrase.includes("-")) {
      const spaced = phrase.replace(/-/g, " ");
      const alias = entries[spaced] || entries[`${spaced}.`];
      if (alias) return alias;
    }
    const boundary = phrase.indexOf(" ");
    if (boundary <= 0 || !ROUTE_GOVERNORS.has(phrase.slice(0, boundary))) break;
    phrase = phrase.slice(boundary + 1);
  }
  return undefined;
}

/** An intervening route can separate an action from its time. The
 * chart still selects its value using the same registered aliases. */
export function actionRouteEnd(tokens: readonly Token[], start: number, options?: ParseOptions): number | undefined {
  const first = tokens[start];
  if (!first) return undefined;
  const customRoutes = options?.routeMap;
  if (!customRoutes && !possibleRoutePrefix(normalizeTokenLower(first))) return undefined;
  const end = Math.min(tokens.length, start + 24);
  let phrase = "", selected: number | undefined;
  for (let index = start; index < end; index++) {
    const part = normalizeTokenLower(tokens[index]);
    if (isPunctuation(part)) break;
    phrase += phrase ? " " + part : part;
    const normalized = phrase.replace(/\s+/g, " ").trim();
    if ((customRoutes && registeredRouteAlias(normalized, customRoutes)) ||
        registeredRouteAlias(normalized, DEFAULT_ROUTE_SYNONYMS)) selected = index + 1;
  }
  return selected;
}

export function fillerLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.filler.medicationObject", (context, start) => {
    const token = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!token) return [];
    const lower = normalizeTokenLower(token);
    const next = context.tokens[start + 1];
    const externalProductModifier = PRODUCT_EXTERNAL_MODIFIERS.has(lower) && next &&
      Boolean(productRouteHint(normalizeTokenLower(next)));
    // A restrictor that closes a complete direction ("at night only", "for 5
    // days only"), or opens its duration, adds no other fact to it.
    const nextLower = next && normalizeTokenLower(next);
    const closingRestrictor = lower === "only" && start > 0 && (!nextLower || start + 1 >= context.limit ||
      isPunctuation(nextLower) || Boolean(durationNominalAt(context.tokens, start + 1, context.limit)));
    // "your medication" names no more than "the medication".
    const possessed = lower === "your" && nextLower !== undefined && MEDICATION_OBJECT_FILLERS.has(nextLower);
    if (!MEDICATION_OBJECT_FILLERS.has(lower) && !externalProductModifier && !closingRestrictor && !possessed) {
      return [];
    }
    return [
      lexicalSign({
        type: "connector-sign",
        rule: "hpsg.lex.filler.medicationObject",
        tokens: [token],
        synsem: emptySynsem(),
        score: 0
      })
    ];
  });
}

export function productLexicalRule(cacheLookahead = false): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.product", (context, start) => {
    const cached = context.clinicalCache.productLookahead?.get(start);
    if (cached) return cached;
    const signs: HpsgSign[] = [];
    // Nullable complements at an instruction boundary are not lexical signs.
    // Matchers must be total when a preceding determiner consumed the last
    // token; never dereference a hypothetical product beyond the chart limit.
    if (start < 0 || start >= context.limit || !context.tokens[start]) return signs;
    const maxSpan = Math.min(4, context.limit - start);
    // Only a product-like leading word needs nominal-compound arbitration.
    // The exact registered constituent (e.g. an administration-site noun)
    // owns its words before a shorter product reading can infer a route.
    const leadingProduct = productRouteHint(normalizeTokenLower(context.tokens[start]));
    for (let span = maxSpan; span >= 1; span -= 1) {
      const tokens = tokensAvailable(context, start, span);
      if (!tokens) {
        continue;
      }
      const parts: string[] = [];
      for (const token of tokens) {
        const part = normalizeTokenLower(token);
        if (!isPunctuation(part)) parts.push(part);
      }
      const phrase = parts.join(" ");
      if (!phrase) continue;
      let productStart = 0;
      while (productStart + 1 < parts.length && PRODUCT_FORM_MODIFIERS.has(parts[productStart])) productStart++;
      const productPhrase = productStart ? parts.slice(productStart).join(" ") : phrase;
      const route = productRouteHint(productPhrase);
      if (!route) {
        if (leadingProduct && span > 1 &&
            resolveMedicationInstructionConcept(phrase, context.options)) break;
        continue;
      }
      const previous = context.tokens[start - 1];
      const previousVerb = previous && normalizeTokenLower(previous);
      const methodDefinition = previousVerb && PRODUCT_METHOD_REALIZATIONS[previousVerb]?.[productPhrase] &&
        parts.length === tokens.length &&
        !context.state.consumed.has(previous.index) &&
        !methodTokenBelongsToScopedInstruction(context, previous)
        ? resolveMedicationAdministrationMethod(previousVerb, context.options) : undefined;
      const method = methodDefinition && previousVerb
        ? productMethodRealization(previousVerb, productPhrase) : undefined;
      signs.push(
        lexicalSign({
          type: "phrase-sign",
          rule: "hpsg.lex.product",
          // A registered compound method owns both daughters. The head is
          // no longer available as a separate instruction in this sign.
          lexicalCategory: method ? "method" : undefined,
          tokens: method ? [previous, ...tokens] : tokens,
          synsem: {
            head: {
              route: { code: route, text: ROUTE_TEXT[route], productFormKey: productPhrase },
              method: method && previousVerb
                ? {
                  verb: previousVerb,
                  headClass: "administration",
                  text: method.text,
                  textElement: method.textElement,
                  coding: cloneMethodCoding(methodDefinition?.administrationMethod)
                }
                : undefined
            },
            // A source-device/product PP is not merely a route hint. Keep
            // its source-backed qualifier in the existing patient direction
            // feature so strict FHIR and human realization cannot erase it.
            valence: previous && PRODUCT_SOURCE_PREPOSITIONS.has(normalizeTokenLower(previous))
              ? { patientInstruction: { text: joinTokenText([previous, ...tokens]) } }
              : {},
            cont: { clauseKind: "administration" }
          },
          score: 9 + span + (method ? 14 : 0)
        })
      );
    }
    if (cacheLookahead) (context.clinicalCache.productLookahead ??= new Map()).set(start, signs);
    return signs;
  });
}

type UnitMatch = {
  unit: string;
  tokens: Token[];
};

function matchCompoundDoseUnit(
  context: HpsgClauseContext,
  start: number,
  lower: string
): UnitMatch | undefined {
  const explicit = compoundDoseUnitAt(context, start);
  if (explicit) return { unit: explicit.unit, tokens: context.tokens.slice(start, explicit.end) };
  const MAX_SITE_CONTEXT_TOKENS = 3;
  const hasSiteMeaning = (lowerValue: string | undefined): boolean => Boolean(
    lowerValue &&
    (
      DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(lowerValue)] ||
      resolveBodySiteLexeme(lowerValue, context.options?.siteCodeMap, {
        bodySiteContext: context.options?.context?.bodySiteContext
      })
    )
  );
  const collectForwardSitePhrases = (phraseStart: number): string[] => {
    const parts: string[] = [];
    const phrases: string[] = [];
    for (
      let index = phraseStart;
      index < context.limit && parts.length < MAX_SITE_CONTEXT_TOKENS;
      index += 1
    ) {
      const token = context.tokens[index];
      if (!token || context.state.consumed.has(token.index)) {
        break;
      }
      const lowerValue = normalizeTokenLower(token);
      if (!lowerValue || isPunctuation(lowerValue)) {
        break;
      }
      parts.push(lowerValue);
      phrases.push(parts.join(" "));
    }
    return phrases;
  };
  const matchesSiteContext = (): boolean => {
    const next = context.tokens[start + 1];
    const nextLower = next && !context.state.consumed.has(next.index)
      ? normalizeTokenLower(next)
      : undefined;
    if (
      nextLower &&
      (ROUTE_SITE_PREPOSITIONS.has(nextLower) || SITE_ANCHORS.has(nextLower))
    ) {
      const followingSitePhrases = collectForwardSitePhrases(start + 2);
      if (followingSitePhrases.some((phrase) => hasSiteMeaning(phrase))) {
        return true;
      }
    }

    const previous = context.tokens[start - 1];
    const previousLower = previous && !context.state.consumed.has(previous.index)
      ? normalizeTokenLower(previous)
      : undefined;
    const trailingNumberBeforeUnit = Boolean(
      previousLower && /^[0-9]+(?:\.[0-9]+)?$/.test(previousLower)
    );
    const siteEnd = start - (trailingNumberBeforeUnit ? 2 : 1);
    for (let phraseLength = 1; phraseLength <= MAX_SITE_CONTEXT_TOKENS; phraseLength += 1) {
      const phraseStart = siteEnd - phraseLength + 1;
      if (phraseStart < 0) {
        break;
      }
      const precedingAnchor = context.tokens[phraseStart - 1];
      const precedingAnchorLower = precedingAnchor && !context.state.consumed.has(precedingAnchor.index)
        ? normalizeTokenLower(precedingAnchor)
        : undefined;
      if (
        !precedingAnchorLower ||
        (!ROUTE_SITE_PREPOSITIONS.has(precedingAnchorLower) && !SITE_ANCHORS.has(precedingAnchorLower))
      ) {
        continue;
      }
      const phrase = collectForwardSitePhrases(phraseStart)[phraseLength - 1];
      if (hasSiteMeaning(phrase)) {
        return true;
      }
    }
    return false;
  };
  const matchesProductContext = (): boolean => {
    let cursor = start + 1;
    while (cursor < context.limit) {
      const candidate = context.tokens[cursor];
      if (!candidate || context.state.consumed.has(candidate.index)) return false;
      const candidateLower = normalizeTokenLower(candidate);
      if (DOSE_UNIT_CONNECTORS.has(candidateLower)) {
        cursor += 1;
        continue;
      }
      return Boolean(productRouteHint(candidateLower));
    }
    return false;
  };
  for (const compound of COMPOUND_DOSE_UNITS) {
    if (compound.head !== lower) {
      continue;
    }
    if (
      (compound.requiresSiteContext && matchesSiteContext()) ||
      (compound.requiresProductContext && matchesProductContext())
    ) {
      const head = context.tokens[start];
      return head ? { unit: compound.unit, tokens: [head] } : undefined;
    }
  }
  return undefined;
}

function unitAfter(context: HpsgClauseContext, start: number): UnitMatch | undefined {
  const token = context.tokens[start];
  if (!token || context.state.consumed.has(token.index)) {
    return undefined;
  }
  const lower = normalizeTokenLower(token);
  if (DOSE_UNIT_CONNECTORS.has(lower)) {
    const nested = unitAfter(context, start + 1);
    return nested ? { unit: nested.unit, tokens: [token, ...nested.tokens] } : undefined;
  }
  const compound = hasCompoundDoseUnitHead(lower)
    ? matchCompoundDoseUnit(context, start, lower) : undefined;
  if (compound) {
    return compound;
  }
  const direct = normalizeUnit(lower, context.options);
  if (direct) {
    return { unit: direct, tokens: [token] };
  }
  return undefined;
}

function doseNumeratorValue(token: Token, lower: string): number | undefined {
  if (token.kind === LexKind.Number && token.value !== undefined) {
    return token.value;
  }
  return DOSE_NUMBER_WORDS.get(lower);
}

interface SupplementalDosePrefix {
  quantityStart: number;
  unitStart?: number;
}

/** Maximal source prefix for a supplemental scalar dose NP. */
function supplementalDosePrefixAt(
  tokens: readonly Token[],
  start: number,
  limit: number
): SupplementalDosePrefix | undefined {
  const first = tokens[start];
  if (!first || start < 0 || start >= limit) return undefined;
  const afterQuantity = tokens[start + 1];
  if (!DOSE_FRACTION_ARTICLES.has(normalizeTokenLower(first)) &&
      doseNumeratorValue(first, normalizeTokenLower(first)) !== undefined &&
      start + 1 < limit && afterQuantity &&
      POST_QUANTITY_MODIFIERS.has(normalizeTokenLower(afterQuantity))) {
    return { quantityStart: start, unitStart: start + 2 };
  }
  let modifierIndex = start;
  if (DOSE_FRACTION_ARTICLES.has(normalizeTokenLower(first))) modifierIndex += 1;
  const modifier = tokens[modifierIndex];
  if (!modifier || modifierIndex >= limit ||
      !SUPPLEMENTAL_DOSE_MODIFIERS.has(normalizeTokenLower(modifier))) return undefined;
  // `an extra ...` is one maximal daughter; do not also license a shorter
  // daughter beginning at `extra`, which would strand its article.
  if (modifierIndex === start) {
    const previous = tokens[start - 1];
    if (previous && DOSE_FRACTION_ARTICLES.has(normalizeTokenLower(previous))) return undefined;
  }
  return { quantityStart: modifierIndex + 1 };
}

function quantityHasSupplementalPrefix(tokens: readonly Token[], start: number): boolean {
  const modifier = tokens[start - 1];
  return Boolean(modifier && SUPPLEMENTAL_DOSE_MODIFIERS.has(normalizeTokenLower(modifier)));
}

/** "An extra tablet", "another puff" or "a second dose": one counted unit.
 * The ordinal says which one it is; it is never a fraction or a duration. */
export function impliedSingleDoseAt(
  tokens: readonly Token[], start: number, options: ParseOptions | undefined, limit: number
): { unit: string; end: number } | undefined {
  const first = tokens[start];
  if (!first || start >= limit) return undefined;
  const lead = normalizeTokenLower(first);
  const modifier = tokens[start + 1] && normalizeTokenLower(tokens[start + 1]);
  const unitStart = SUPPLEMENTAL_DOSE_DETERMINERS.has(lead) ? start + 1
    : DOSE_FRACTION_ARTICLES.has(lead) && modifier &&
      (SUPPLEMENTAL_DOSE_MODIFIERS.has(modifier) || DOSE_ORDINAL_MODIFIERS.has(modifier)) ? start + 2 : undefined;
  // "A third OF a tablet" is a fraction: only a unit right after the modifier is counted.
  if (unitStart === undefined || unitStart >= limit || tokens[unitStart].kind === LexKind.Number ||
      DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(tokens[unitStart]))) return undefined;
  const unit = directDoseUnitAfter({ tokens, options, limit }, unitStart);
  if (!unit || !isDiscreteUnit(unit.unit) && unit.unit !== "dose" && unit.unit !== "drop") return undefined;
  return unit;
}

function supplementalDoseAfter(
  context: HpsgClauseContext,
  start: number
): HpsgSign | undefined {
  const prefix = supplementalDosePrefixAt(context.tokens, start, context.limit);
  if (!prefix) return undefined;
  const quantityToken = context.tokens[prefix.quantityStart];
  if (!quantityToken || context.state.consumed.has(quantityToken.index)) return undefined;
  const quantityLower = normalizeTokenLower(quantityToken);
  if (isClockDoseContext(context, prefix.quantityStart, quantityLower) ||
      numericTokenIsProcedureLocalQuantity(context, quantityToken) ||
      sourceRangeOverlapsContextDate(context, quantityToken.sourceStart, quantityToken.sourceEnd)) {
    return undefined;
  }

  let value = DOSE_FRACTION_WORDS.get(quantityLower);
  let unitStart = prefix.unitStart ?? prefix.quantityStart + 1;
  if (value === undefined) {
    const numerator = doseNumeratorValue(quantityToken, quantityLower);
    if (numerator === undefined) return undefined;
    const denominatorToken = context.tokens[unitStart];
    const denominator = denominatorToken && !context.state.consumed.has(denominatorToken.index)
      ? DOSE_FRACTION_DENOMINATOR_WORDS.get(normalizeTokenLower(denominatorToken))
      : undefined;
    value = denominator === undefined ? numerator : numerator * denominator;
    if (denominator !== undefined) unitStart += 1;
  }
  const unit = unitAfter(context, unitStart);
  if (!unit) return undefined;
  const end = unitStart + unit.tokens.length;
  const tokens = tokensAvailable(context, start, end - start);
  if (!tokens) return undefined;
  return lexicalSign({
    type: "dose-sign",
    rule: "hpsg.lex.dose.supplementalQuantity",
    tokens,
    synsem: {
      head: { dose: { value, unit: unit.unit } },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    score: 14 + tokens.length
  });
}

function explicitScalarDoseLexicalEnd(
  tokens: readonly Token[],
  start: number,
  options: ParseOptions | undefined,
  limit: number
): number | undefined {
  const token = tokens[start];
  if (!token || start < 0 || start >= limit) return undefined;
  const lower = normalizeTokenLower(token).replace(/^[.,;:]+|[.,;:]+$/gu, "");
  const amount = medicationAmountAt({ tokens, options, limit }, start);
  if (amount?.range) return amount.end;
  const fraction = DOSE_FRACTION_WORDS.has(lower);
  const numeratorValue = doseNumeratorValue(token, lower);
  const numerator = numeratorValue !== undefined;
  if (!fraction && !numerator && token.kind !== LexKind.NumberRange) {
    const qualified = doseComparatorNumberAt(tokens, start, limit, lower);
    if (!qualified) {
      const lexicalWord = token.canonical ?? token.lower;
      const millionValue = compactMillionDoseNumber(lexicalWord.startsWith(".")
        ? lexicalWord.replace(/\.+$/gu, "") : lower);
      return millionValue !== undefined
        ? directDoseUnitAfter({ tokens, options, limit }, start + 1)?.end : undefined;
    }
    if (qualified.rawUnit) return normalizeUnit(qualified.rawUnit, options) ? qualified.numericIndex + 1 : undefined;
    const context = { tokens, options, limit };
    const unit = doseUnitIndexAfter(context, qualified.numericIndex + 1);
    if (unit === undefined) return undefined;
    return directDoseUnitAfter(context, tokens[unit].productStrength === "attributive" ? unit + 1 : unit)?.end;
  }

  for (let wholeIndex = Math.max(0, start - 4); wholeIndex + 1 < start; wholeIndex += 1) {
    const whole = tokens[wholeIndex];
    const connector = tokens[wholeIndex + 1];
    const wholeValue = doseNumeratorValue(whole, normalizeTokenLower(whole));
    if (wholeValue === undefined || !Number.isInteger(wholeValue) || wholeValue <= 0 ||
        !DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(normalizeTokenLower(connector))) continue;
    let withinAdditiveFraction = true;
    for (let index = wholeIndex + 2; index < start; index += 1) {
      const candidate = tokens[index];
      const candidateLower = normalizeTokenLower(candidate);
      if (!DOSE_FRACTION_ARTICLES.has(candidateLower) &&
          !DOSE_FRACTION_WORDS.has(candidateLower) &&
          !DOSE_FRACTION_DENOMINATOR_WORDS.has(candidateLower) &&
          doseNumeratorValue(candidate, candidateLower) === undefined) {
        withinAdditiveFraction = false;
        break;
      }
    }
    if (withinAdditiveFraction) return undefined;
  }
  const previous = tokens[start - 1];
  const previousLower = previous
    ? normalizeTokenLower(previous).replace(/^[.,;:]+|[.,;:]+$/gu, "")
    : "";
  if (DOSE_FRACTION_ARTICLES.has(lower) && DOSE_FRACTION_WORDS.has(previousLower)) {
    return undefined;
  }

  let cursor = start + 1;
  if (tokens[cursor] && cursor < limit &&
      POST_QUANTITY_MODIFIERS.has(normalizeTokenLower(tokens[cursor]))) cursor++;
  const additiveConnector = tokens[cursor];
  if (numeratorValue !== undefined && Number.isInteger(numeratorValue) && numeratorValue > 0 &&
      additiveConnector && DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(
        normalizeTokenLower(additiveConnector)
      )) {
    cursor += 1;
    if (cursor < limit && DOSE_FRACTION_ARTICLES.has(normalizeTokenLower(tokens[cursor]))) {
      cursor += 1;
    }
    const additiveFraction = tokens[cursor];
    const additiveLower = additiveFraction ? normalizeTokenLower(additiveFraction) : "";
    const fractionalValue = additiveFraction?.kind === LexKind.Number ? additiveFraction.value : undefined;
    // A numeric proper fraction already owns its denominator.
    if (DOSE_FRACTION_WORDS.has(additiveLower) ||
        fractionalValue !== undefined && fractionalValue > 0 && fractionalValue < 1) {
      cursor += 1;
    } else {
      const denominator = tokens[cursor + 1];
      if (!additiveFraction || doseNumeratorValue(additiveFraction, additiveLower) === undefined ||
          !denominator || !DOSE_FRACTION_DENOMINATOR_WORDS.has(normalizeTokenLower(denominator))) {
        return undefined;
      }
      cursor += 2;
    }
  } else if (numerator && cursor < limit) {
    const denominator = tokens[cursor];
    const denominatorLower = denominator
      ? normalizeTokenLower(denominator).replace(/^[.,;:]+|[.,;:]+$/gu, "")
      : "";
    if (DOSE_FRACTION_DENOMINATOR_WORDS.has(denominatorLower)) cursor += 1;
  }
  // A spelled multiplier belongs to the same numeric daughter as the dose
  // rule, including mixed fractions and their optional partitive/article.
  const next = cursor < limit ? normalizeTokenLower(tokens[cursor]) : "";
  if (MILLION_DOSE_MULTIPLIER_TOKENS.has(next) || DOSE_UNIT_CONNECTORS.has(next)) {
    const number = plainClinicalNumberAt({ tokens, options, limit }, start,
      numeratorValue ?? DOSE_FRACTION_WORDS.get(lower));
    if (number && number.numericIndex >= cursor &&
        MILLION_DOSE_MULTIPLIER_TOKENS.has(normalizeTokenLower(tokens[number.numericIndex])))
      cursor = number.numericIndex + 1;
  }
  if (fraction || numeratorValue !== undefined && numeratorValue > 0 && numeratorValue < 1)
    cursor = doseUnitIndexAfter({ tokens, options, limit }, cursor) ?? cursor;
  const strengthEnd = attributiveStrengthAfter({ tokens, options, limit }, cursor);
  if (strengthEnd < limit && tokens[strengthEnd].productStrength === "attributive") cursor = strengthEnd + 1;
  // "... and two at night": a spelled count at an event is a dose head, like a digit.
  return directDoseUnitAfter({ tokens, options, limit }, cursor)?.end ??
    (numerator && token.kind !== LexKind.Number && countsAtEvent({ tokens: tokens as Token[], limit }, start) ? start + 1 : undefined);
}

/**
 * Return the end of a bounded, explicit scalar-dose head for regimen boundary
 * candidacy. This uses the same HPSG quantity lexemes as `doseLexicalRule`;
 * it does not assign a dose or authorize a split. The boundary grammar still
 * has to parse complete typed daughters before accepting the candidate.
 *
 * Keeping the optional fraction article inside this constituent is important:
 * in `half a tablet`, `a` is a determiner of the unit, not a second one-tablet
 * dose head.
 */
export function explicitDoseLexicalEnd(
  tokens: readonly Token[],
  start: number,
  options?: ParseOptions,
  limit = tokens.length
): number | undefined {
  const implied = impliedSingleDoseAt(tokens, start, options, limit);
  if (implied) return implied.end;
  const prefix = supplementalDosePrefixAt(tokens, start, limit);
  if (prefix) return explicitScalarDoseLexicalEnd(tokens, prefix.quantityStart, options, limit);
  if (quantityHasSupplementalPrefix(tokens, start)) return undefined;
  return explicitScalarDoseLexicalEnd(tokens, start, options, limit);
}

/** A written unit or the existing medication context can complete a numeric
 * dose daughter. This is boundary admission; the dose rule still owns its value. */
export function contextualDoseLexicalEnd(
  tokens: Token[], start: number, options?: ParseOptions, limit = tokens.length
): number | undefined {
  const explicit = explicitDoseLexicalEnd(tokens, start, options, limit);
  if (explicit !== undefined || !inferUnitFromContext(options?.context ?? undefined)) return explicit;
  const number = plainClinicalNumberAt({ tokens, options, limit }, start);
  return number ? number.numericIndex + 1 : undefined;
}

function percentBodyAreaDoseAfter(
  context: HpsgClauseContext,
  start: number,
  lower: string
): HpsgSign[] | undefined {
  const percentMatch = lower.match(/^([0-9]+(?:\.[0-9]+)?)%$/);
  if (!percentMatch) {
    return undefined;
  }
  const unitToken = context.tokens[start + 1];
  if (!unitToken || context.state.consumed.has(unitToken.index)) {
    return undefined;
  }
  const unit = PERCENT_BODY_AREA_UNITS.get(normalizeTokenLower(unitToken));
  if (!unit) {
    return undefined;
  }
  const token = context.tokens[start];
  if (!token) {
    return undefined;
  }
  return [
    lexicalSign({
      type: "dose-sign",
      rule: "hpsg.lex.dose.percentBodyArea",
      tokens: [token, unitToken],
      synsem: {
        head: {
          dose: {
            value: parseFloat(percentMatch[1]),
            unit
          }
        },
        valence: {},
        cont: { clauseKind: "administration" }
      },
      score: 10
    })
  ];
}

function numericTokenIsProcedureLocalQuantity(
  context: HpsgClauseContext,
  token: Token
): boolean {
  for (const frame of getProceduralFrames(context)) {
    if (token.sourceStart < frame.span.start || token.sourceEnd > frame.span.end) continue;
    const definition = frameActionDefinition(frame, context.options);
    for (const arg of frame.args) {
      if (!arg.span || token.sourceStart < arg.span.start || token.sourceEnd > arg.span.end) continue;
      // A source-spanned quantity on a complement is owned by that daughter,
      // even when the action head may independently define a medication dose.
      if (arg.quantity && arg.role !== AdviceArgumentRole.Amount) return true;
      if (arg.role === AdviceArgumentRole.Duration) return true;
      if (arg.role === AdviceArgumentRole.Amount && (!definition?.definesDose ||
          frame.args.some(isFirstAdministrationReference))) return true;
    }
  }
  return false;
}

export function perTargetCountDoseRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.dose.perTargetCount", (context, start) => {
    const valueToken = context.tokens[start];
    const countToken = context.tokens[start + 1];
    if (
      !valueToken || valueToken.kind !== LexKind.Number || valueToken.value === undefined ||
      !countToken || context.state.consumed.has(valueToken.index) || context.state.consumed.has(countToken.index) ||
      normalizeTokenLower(countToken) !== "times"
    ) return [];
    const unit = countedSiteUnitBefore(context, start);
    if (!unit) return [];
    return [lexicalSign({
      type: "dose-sign",
      rule: "hpsg.lex.dose.perTargetCount",
      tokens: [valueToken, countToken],
      synsem: {
        head: { dose: { value: valueToken.value, unit } },
        valence: {},
        cont: { clauseKind: "administration" }
      },
      score: 30
    })];
  });
}

function comparativeDoseAt(
  context: HpsgClauseContext, start: number, lower: string
): HpsgSign | undefined {
  const qualified = doseComparatorNumberAt(context.tokens, start, context.limit, lower);
  if (!qualified) return undefined;
  // An explicit cumulative period belongs to the maximum. A bare daily
  // cadence can still modify an administered comparative dose.
  if (maximumDosePerPeriodAt(context, start)) return undefined;
  const { comparator, value, numericIndex, rawUnit } = qualified;
  const compactUnit = rawUnit ? normalizeUnit(rawUnit, context.options) : undefined;
  if (rawUnit && !compactUnit) return undefined;
  // A selected product strength modifies the presentation after the count.
  // The preceding comparator still governs that count, never the strength.
  const strengthIndex = compactUnit ? undefined : doseUnitIndexAfter(context, numericIndex + 1);
  const modifier = strengthIndex !== undefined && context.tokens[strengthIndex]?.productStrength === "attributive"
    ? context.tokens[strengthIndex] : undefined;
  const unitStart = modifier && strengthIndex !== undefined ? strengthIndex + 1 : numericIndex + 1;
  const unit = compactUnit ? undefined : unitAfter(context, unitStart);
  if (modifier && !unit) return undefined;
  if (!compactUnit && !unit && isClockDoseContext(context, numericIndex,
      normalizeTokenLower(context.tokens[numericIndex]), true)) return undefined;
  // A scheduled later phase may omit its repeated unit. A bare temporal
  // noun ("approximately one week") or unknown object is not a dose: the
  // ordinary typed timing or route lead must license the omitted dose unit.
  if (!compactUnit && !unit) {
    const next = context.tokens[numericIndex + 1];
    if (!next || mapIntervalUnit(normalizeTokenLower(next)) ||
        isAmPmLower(normalizeTokenLower(next))) return undefined;
    // Either typed timing or an explicit route licenses an omitted dose unit.
    // The ordinary route matcher owns multi-word and institution vocabulary;
    // an opaque suffix after a recognized route cannot erase the qualifier.
    const weekday = context.tokens[numericIndex + 2];
    const weekdayLead = EVENT_PREPOSITIONS.has(normalizeTokenLower(next)) &&
      numericIndex + 2 < context.limit && weekday && !context.state.consumed.has(weekday.index) &&
      getDayOfWeekMeaning(weekday);
    const nextDay = !weekdayLead && nextDayOnsetAt(context.tokens, numericIndex + 1, context.limit);
    const nextDayLead = nextDay && tokensAvailable(context, numericIndex + 1, nextDay.tokenEnd - numericIndex - 1);
    if (!weekdayLead && !nextDayLead && !isScheduleLead(context, numericIndex + 1) &&
        !timingLexicalRule().match(context, numericIndex + 1).some(sign => sign.synsem.head.schedule?.timingReference === "previous") &&
        !(normalizeTokenLower(next) === AdviceRelation.After &&
          countAndDurationRule().match(context, numericIndex + 1).some(sign =>
            sign.synsem.head.schedule?.administrationOffsetMinutes !== undefined)) &&
        !routeLexicalRule().match(context, numericIndex + 1).length) return undefined;
  }
  if (value === undefined || !Number.isFinite(value)) return undefined;
  const tokens = tokensAvailable(context, start, unitStart - start);
  if (!tokens) return undefined;
  const attached = unit ? [...tokens, ...unit.tokens] : tokens;
  return lexicalSign({
    type: "dose-sign",
    rule: "hpsg.lex.dose.comparativeQuantity",
    tokens: attached,
    synsem: {
      head: { dose: { value, unit: compactUnit ?? unit?.unit, comparator } },
      valence: modifier ? { patientInstruction: { text: modifier.original } } : {},
      cont: { clauseKind: "administration" }
    },
    score: 19 + attached.length
  });
}

/** "Days 1, 8 and 15" or "days 2-5" number the treatment days. A count before
 * the word ("3 days") makes it a length instead, and a written unit a dose. */
function isTreatmentDayNumber(context: HpsgClauseContext, start: number): boolean {
  const numeric = (token: Token | undefined) =>
    token?.kind === LexKind.Number || token?.kind === LexKind.NumberRange;
  if (!numeric(context.tokens[start])) return false;
  if (context.tokens[start - 1]?.original === "ที่" &&
      /^(?:วัน|ครั้ง)$/u.test(context.tokens[start - 2]?.original ?? "")) return true;
  let cursor = start - 1;
  while (numeric(context.tokens[cursor]) || /^(?:,|and|&|to|-)$/u.test(context.tokens[cursor]?.lower ?? "")) cursor--;
  if (!/^days?$/u.test(context.tokens[cursor]?.lower ?? "") || numeric(context.tokens[cursor - 1])) return false;
  const next = context.tokens[start + 1];
  return !next || !normalizeUnit(normalizeTokenLower(next), context.options);
}

export function doseLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.dose", (context, start) => {
    const tokens = tokensAvailable(context, start, 1);
    const token = tokens?.[0];
    if (!tokens || !token) {
      return [];
    }
    if (context.clinicalCache.quantityTokenIndices?.has(token.index) ||
        context.clinicalCache.unlicensedRateTokenIndices?.has(token.index)) return [];
    // An explicit total governs the whole following quantity, including ranges.
    if (token.lower === "total" && context.tokens[start + 1]?.lower === "of" ||
        token.original === "รวม" && context.tokens[start + 1]?.original === "ครั้งละ") {
      const prefix = tokensAvailable(context, start, 2);
      const amount = context.tokens[start + 2];
      // A divided regimen total is owned by the period-quantity construction.
      if (prefix && amount?.kind === LexKind.Number && !context.clinicalCache.quantityTokenIndices?.has(amount.index) &&
          !context.tokens.slice(start + 3, context.limit).some(t => t.lower === "divided"))
        return doseLexicalRule().match(context, start + 2).filter(sign => sign.synsem.head.dose?.unit).map(sign => {
          const dose = sign.synsem.head.dose;
          return lexicalSign({
            type: "dose-sign", rule: "hpsg.lex.dose.total", tokens: [...prefix, ...sign.tokens],
            synsem: { ...sign.synsem, head: { dose: { ...dose, allocation: "total" } } },
            score: sign.score + 10
          });
        });
    }
    const supplementalDose = supplementalDoseAfter(context, start);
    if (supplementalDose) return additionalOccurrenceAt(context, start) !== undefined ? [] : [supplementalDose];
    if (quantityHasSupplementalPrefix(context.tokens, start)) return [];
    const lower = normalizeTokenLower(token);
    if (isTreatmentDayNumber(context, start)) return [];
    if (isClockDoseContext(context, start, lower)) {
      return [];
    }
    if (numericTokenIsProcedureLocalQuantity(context, token)) {
      return [];
    }
    if (sourceRangeOverlapsContextDate(
      context,
      token.sourceStart,
      token.sourceEnd
    )) {
      return [];
    }
    // Avoid even constructing a comparator lexical candidate unless the
    // first token can license one. Ordinary numeric dose signs stay cheap.
    if (DOSE_COMPARATOR_PREFIXES.has(lower) || lower === "max" || lower === "maximum" ||
        DOSE_COMPARATOR_SYMBOLS[lower] || /^[~≈<>≥≤]/u.test(lower)) {
      const comparativeDose = comparativeDoseAt(context, start, lower);
      if (comparativeDose) return [comparativeDose];
    }
    // A qualitative presentation cannot be converted into a fabricated
    // measured length. Preserve its typed product amount as source-backed
    // nonnumeric administration advice and let ordinary site/time signs
    // compose beside it. Measured "1 cm ribbon" still uses dose-sign.
    const following = context.tokens[start + 1];
    const followingLower = following && !context.state.consumed.has(following.index)
      ? normalizeTokenLower(following) : undefined;
    const followingUnit = followingLower
      ? normalizeUnit(followingLower, context.options) ??
        (QUALITATIVE_DOSE_UNITS.has(followingLower) ? followingLower : undefined)
      : undefined;
    if (QUALITATIVE_DOSE_MODIFIERS.has(lower) && following &&
        followingUnit && QUALITATIVE_DOSE_UNITS.has(followingUnit)) {
      const phrase = joinTokenText([token, following]);
      const source = rangeFromTokens([token, following]);
      // The existing structural advice matcher already licenses certain
      // qualitative amount styles (e.g. topical thin-film application).
      // Preserve that SNOMED-coded meaning rather than demoting it to
      // uncoded free text. Unrecognized shapes remain editable directions:
      // a thin ribbon is NOT an invented one-centimetre ribbon.
      const coded = source
        ? parseAdditionalInstructions(phrase, source, {
            defaultPredicate: "apply", allowFreeTextFallback: false
          }).find((instruction) => Boolean(instruction.coding?.code))
        : undefined;
      return [lexicalSign({
        type: "instruction-sign",
        rule: "hpsg.lex.dose.qualitativePresentation",
        tokens: [token, following],
        synsem: {
          head: {},
          valence: coded
            ? { instructions: [coded] }
            : { patientInstruction: { text: phrase } },
          cont: { clauseKind: "administration" }
        },
        score: 11
      })];
    }
    // "May take a second tablet" and "do not take another dose" keep that noun
    // in their own instruction; neither one directs an administration here.
    const implied = getProceduralFrames(context).some(frame =>
      (frame.modality !== undefined || frame.polarity === AdvicePolarity.Negate) &&
      frame.span.start <= token.sourceStart && token.sourceEnd <= frame.span.end) ? undefined
      : impliedSingleDoseAt(context.tokens, start, context.options, context.limit);
    const impliedTokens = implied && tokensAvailable(context, start, implied.end - start);
    if (implied && impliedTokens) return [lexicalSign({
      type: "dose-sign", rule: "hpsg.lex.dose.supplementalQuantity", tokens: impliedTokens,
      synsem: { head: { dose: { value: 1, unit: implied.unit } }, valence: {}, cont: { clauseKind: "administration" } },
      score: 14 + impliedTokens.length
    })];
    const percentBodyAreaDose = percentBodyAreaDoseAfter(context, start, lower);
    if (percentBodyAreaDose) {
      return percentBodyAreaDose;
    }
    const amount = medicationAmountAt(context, start);
    if (amount?.range && amount.unit && !amount.strengthQualified) {
      const rangeTokens = context.tokens.slice(start, amount.end);
      const signs = [lexicalSign({
        type: "dose-sign", rule: "hpsg.lex.dose.completeRange",
        tokens: rangeTokens,
        synsem: { head: { dose: { range: amount.range, unit: amount.unit } },
          valence: {}, cont: { clauseKind: "administration" } },
        score: 12
      })];
      const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
      for (const member of rangeTokens) owned.add(member.index);
      (context.clinicalCache.quantityLookahead ??= new Map()).set(start, signs);
      return signs;
    }
    const numerator = doseNumeratorValue(token, lower);
    const denominatorToken = context.tokens[start + 1];
    const denominatorLower = denominatorToken && !context.state.consumed.has(denominatorToken.index)
      ? normalizeTokenLower(denominatorToken)
      : undefined;
    const denominator = denominatorLower
      ? DOSE_FRACTION_DENOMINATOR_WORDS.get(denominatorLower)
      : undefined;
    const rangedNumber = doseRangeNumberAt(context.tokens, start, context.limit);
    // A product strength modifies the presentation, leaving the entire
    // number (including an additive fraction) as the prescribed quantity.
    const wordFraction = numerator === undefined ? DOSE_FRACTION_WORDS.get(lower) : undefined;
    const count = !rangedNumber && (wordFraction !== undefined || numerator !== undefined &&
      (denominator !== undefined || followingLower && DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(followingLower)))
      ? plainClinicalNumberAt(context, start, numerator ?? wordFraction) : undefined;
    const value = count?.value ?? numerator;
    const numberEnd = (rangedNumber?.numericIndex ?? count?.numericIndex ?? start) + 1;
    // The partitive and determiner introduce the same counted presentation
    // even when an attributive product strength precedes its unit.
    const countEnd = !rangedNumber && value === undefined ? numberEnd : attributiveStrengthAfter(context, numberEnd);
    const strength = context.tokens[countEnd];
    if ((rangedNumber || value !== undefined) && strength?.productStrength === "attributive" &&
        tokensAvailable(context, start, countEnd + 1 - start)) {
      const presentation = unitAfter(context, countEnd + 1);
      // A proper fraction may be a dose by itself, but is not a second
      // complete dose if this same terminal number continues a whole.
      if (presentation && value !== undefined && value > 0 && value < 1) {
        const connector = start - (start > 0 && DOSE_FRACTION_ARTICLES.has(
          normalizeTokenLower(context.tokens[start - 1])) ? 2 : 1);
        if (connector > 0 && DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(normalizeTokenLower(context.tokens[connector]))) {
          const whole = plainClinicalNumberAt(context, connector - 1);
          if (whole?.mixed && whole.numericIndex === numberEnd - 1) return [];
        }
        // Articles inside the licensed count have no independent numeral reading.
        const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
        for (let i = start + 1; i < countEnd; ++i) owned.add(context.tokens[i].index);
      }
      if (presentation) return [lexicalSign({
        type: "dose-sign", rule: "hpsg.lex.dose.strengthQualifiedForm",
        tokens: [...context.tokens.slice(start, countEnd), strength, ...presentation.tokens],
        synsem: {
          head: { dose: rangedNumber ? { range: rangedNumber.range, unit: presentation.unit }
            : { value, unit: presentation.unit } },
          valence: { patientInstruction: { text: strength.original } },
          cont: { clauseKind: "administration" }
        },
        score: 10
      })];
    }
    if (numerator !== undefined && denominatorToken && denominator !== undefined) {
      const fraction = numerator * denominator;
      const scaled = millionDoseNumberAt(context.tokens, start + 1, context.limit, fraction);
      const numericEnd = scaled ? scaled.numericIndex + 1 : start + 2;
      const unit = unitAfter(context, numericEnd);
      const numberTokens = scaled ? context.tokens.slice(start, numericEnd) : [token, denominatorToken];
      return [
        lexicalSign({
          type: "dose-sign",
          rule: "hpsg.lex.dose.wordFractionNumerator",
          tokens: unit ? [...numberTokens, ...unit.tokens] : numberTokens,
          synsem: {
            head: {
              dose: {
                value: scaled?.value ?? fraction,
                unit: unit?.unit
              }
            },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: scaled && unit ? 19 + numberTokens.length + unit.tokens.length : unit ? 10 : 5
        })
      ];
    }
    if (rangedNumber && tokensAvailable(context, start, rangedNumber.numericIndex + 1 - start)) {
      const unit = unitAfter(context, rangedNumber.numericIndex + 1);
      const following = context.tokens[rangedNumber.numericIndex + 1];
      // A known time unit owns the range even when its following activity is
      // opaque. It cannot supply an omitted-unit medication amount.
      if (!unit && following && mapIntervalUnit(normalizeTokenLower(following))) return [];
      const separated = context.tokens[start].kind !== LexKind.NumberRange;
      // A separated range needs its medication unit to distinguish it from
      // another numeric constituent; compact ranges already own their bounds.
      if (!separated || unit) {
        const numbers = context.tokens.slice(start, rangedNumber.numericIndex + 1);
        const rangeTokens = unit ? [...numbers, ...unit.tokens] : numbers;
        const signs = [lexicalSign({
          type: "dose-sign",
          rule: separated ? "hpsg.lex.dose.separatedRange" : "hpsg.lex.dose.range",
          tokens: rangeTokens,
          synsem: {
            head: { dose: { range: rangedNumber.range, unit: unit?.unit } },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: separated ? 12 : 8
        })];
        if (unit) {
          const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
          for (const member of rangeTokens) owned.add(member.index);
          // Later lexical consumers reuse the admitted sign after its complete
          // range has claimed the numeric tokens, as dimensional doses do.
          (context.clinicalCache.quantityLookahead ??= new Map()).set(start, signs);
        }
        return signs;
      }
    }

    // Ordinary spelled million and comparator-qualified million share
    // one numeric multiplier; do not issue a fictitious 1-unit dose when
    // the actual known amount is 1,000,000 units.
    const millionNumerator = numerator ?? wordFraction;
    if (millionNumerator !== undefined && Number.isFinite(millionNumerator)) {
      const millions = millionDoseNumberAt(context.tokens, start, context.limit, millionNumerator);
      if (millions &&
          tokensAvailable(context, start, millions.numericIndex + 1 - start)) {
        const unit = unitAfter(context, millions.numericIndex + 1);
        if (unit) return [lexicalSign({
          type: "dose-sign", rule: "hpsg.lex.dose.million",
          tokens: [...context.tokens.slice(start, millions.numericIndex + 1), ...unit.tokens],
          synsem: { head: { dose: { value: millions.value, unit: unit.unit } },
            valence: {}, cont: { clauseKind: "administration" } },
          score: 19 + millions.numericIndex - start + unit.tokens.length
        })];
      }
    }
    const lexicalWord = token.canonical ?? token.lower;
    const millionValue = compactMillionDoseNumber(lexicalWord.startsWith(".")
      ? lexicalWord.replace(/\.+$/gu, "") : lower);
    if (millionValue !== undefined) {
      const unit = unitAfter(context, start + 1);
      return [
        lexicalSign({
          type: "dose-sign",
          rule: "hpsg.lex.dose.million",
          tokens: unit ? [...tokens, ...unit.tokens] : tokens,
          synsem: {
            head: {
              dose: {
                value: millionValue,
                unit: unit?.unit
              }
            },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: unit ? 10 : 6
        })
      ];
    }
    if (wordFraction !== undefined) {
      const unit = unitAfter(context, start + 1);
      return [
        lexicalSign({
          type: "dose-sign",
          rule: "hpsg.lex.dose.wordFraction",
          tokens: unit ? [...tokens, ...unit.tokens] : tokens,
          synsem: {
            head: {
              dose: {
                value: wordFraction,
                unit: unit?.unit
              }
            },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: unit ? 9 : 4
        })
      ];
    }
    if (numerator !== undefined) {
      const modifier = context.tokens[start + 1];
      const modifierLower = modifier && !context.state.consumed.has(modifier.index)
        ? normalizeTokenLower(modifier) : undefined;
      const modifiedUnit = modifierLower && (
        DEFAULT_ROUTE_SYNONYMS[modifierLower] || getRouteMeaning(modifier!)
      ) ? unitAfter(context, start + 2) : undefined;
      const qualifiedProduct = modifier && modifiedUnit &&
        productRouteHint(joinTokenText([modifier, ...modifiedUnit.tokens]));
      if (modifiedUnit && (qualifiedProduct || !unitAfter(context, start + 1))) {
        // A declared compound unit keeps its full span unless a registered
        // qualified product supplies a separate nominal daughter. The numeral
        // selects its unit; the route stays composable for digits and words.
        return [lexicalSign({
          type: "dose-sign", rule: "hpsg.lex.dose.numberBeforeRouteQualifiedForm",
          tokens: [token],
          synsem: {
            head: { dose: { value: numerator, unit: modifiedUnit.unit } },
            valence: {}, cont: { clauseKind: "administration" }
          },
          score: 10
        })];
      }
    }
    if (numerator !== undefined && token.kind !== LexKind.Number) {
      const unit = unitAfter(context, start + 1);
      if (!unit && countsAtEvent(context, start)) return [lexicalSign({
        type: "dose-sign", rule: "hpsg.lex.dose.cardinalAtEvent",
        tokens: [token], synsem: { head: { dose: { value: numerator } },
          valence: {}, cont: { clauseKind: "administration" } }, score: 4
      })];
      if (!unit) {
        const modifier = context.tokens[start + 1];
        const modifierLower = modifier && !context.state.consumed.has(modifier.index)
          ? normalizeTokenLower(modifier) : undefined;
        const previous = context.tokens[start - 1];
        if (previous &&
            isMedicationAdministrationMethod(normalizeTokenLower(previous), context.options) &&
            modifierLower && SITE_ANCHORS.has(modifierLower)) {
          // A counted ellipsis ("put one in the other eye") supplies a REAL
          // cardinal, but no new unit. The ordinary typed antecedent/carry
          // supplies the unit when one exists; no tablet/drop is fabricated.
          for (let length = 1; length <= 4 && start + 2 + length <= context.limit; length++) {
            const siteTokens = tokensAvailable(context, start + 2, length);
            if (!siteTokens) break;
            // "The other eye" names a registered site relative to the last one.
            const named = joinTokenText(siteTokens).replace(/^(?:the\s+)?(?:other|unaffected)\s+/iu, "");
            const site = resolveBodySiteLexeme(named, context.options?.siteCodeMap, {
              bodySiteContext: context.options?.context?.bodySiteContext
            });
            if (!site?.coding && !site?.definition) continue;
            return [lexicalSign({
              type: "dose-sign", rule: "hpsg.lex.dose.cardinalSiteEllipsis",
              tokens: [token], synsem: { head: { dose: { value: numerator } },
                valence: {}, cont: { clauseKind: "administration" } }, score: 12
            })];
          }
        }
      }
      if (unit) {
        return [
          lexicalSign({
            type: "dose-sign",
            rule: "hpsg.lex.dose.numberWord",
            tokens: [token, ...unit.tokens],
            synsem: {
              head: { dose: { value: numerator, unit: unit.unit } },
              valence: {},
              cont: { clauseKind: "administration" }
            },
            score: 10
          })
        ];
      }
    }
    const implicitUnit = unitAfter(context, start);
    if (implicitUnit && IMPLICIT_SINGLE_DOSE_UNITS.has(implicitUnit.unit)) {
      return [
        lexicalSign({
          type: "dose-sign",
          rule: "hpsg.lex.dose.implicitSingleUnit",
          tokens: implicitUnit.tokens,
          synsem: {
            head: {
              dose: {
                value: 1,
                unit: implicitUnit.unit
              }
            },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: 9
        })
      ];
    }
    if (token.kind !== LexKind.Number || token.value === undefined) {
      const timesMatch = lower.match(/^([0-9]+(?:\.[0-9]+)?)[x*]$/);
      if (!timesMatch) {
        return [];
      }
      return [
        lexicalSign({
          type: "dose-sign",
          rule: "hpsg.lex.dose.times",
          tokens,
          synsem: {
            head: { dose: { value: parseFloat(timesMatch[1]) } },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: 5
        })
      ];
    }
    const nextToken = context.tokens[start + 1];
    const nextLower = nextToken && !context.state.consumed.has(nextToken.index)
      ? normalizeTokenLower(nextToken)
      : undefined;
    const rangeHigh = context.tokens[start + 2];
    const rangeTimes = context.tokens[start + 3];
    if (
      nextLower && (RANGE_CONNECTORS.has(nextLower) || FREQUENCY_ALTERNATIVE_CONNECTORS.has(nextLower)) &&
      rangeHigh?.kind === LexKind.Number && rangeHigh.value !== undefined &&
      rangeTimes && FREQUENCY_TIMES_WORDS.has(normalizeTokenLower(rangeTimes))
    ) {
      return [];
    }
    if (nextLower && MILLION_DOSE_MULTIPLIER_TOKENS.has(nextLower)) {
      const unit = unitAfter(context, start + 2);
      return [
        lexicalSign({
          type: "dose-sign",
          rule: "hpsg.lex.dose.numericMillion",
          tokens: unit ? [token, nextToken, ...unit.tokens] : [token, nextToken],
          synsem: {
            head: {
              dose: {
                value: token.value * 1_000_000,
                unit: unit?.unit
              }
            },
            valence: {},
            cont: { clauseKind: "administration" }
          },
          score: unit ? 10 : 6
        })
      ];
    }
    const unit = unitAfter(context, start + 1);
    // An introduced clock remains a clock after OR or an Oxford comma,
    // even when the prepared amount belongs to an earlier action.
    if (!unit && nextLower && isAmPmLower(nextLower) &&
        governedMeridiemClock(context, start)) return [];
    // A complete mixed duration owns its whole number; it cannot also be an
    // omitted-unit dose beside a smaller offset starting at the fraction.
    if (!unit && nextLower && DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(nextLower) &&
        eventOffsetQuantityAt(context, start)) return [];
    // Before a complete cadence, the numeral and its supplemental
    // modifier form one omitted-unit amount. A following count noun
    // or measured duration still requires its own full constituent.
    const supplemental = !unit && nextLower && POST_QUANTITY_MODIFIERS.has(nextLower) &&
      start + 2 < context.limit && cadenceNominalEnd(context, start + 2) !== undefined;
    return [
      lexicalSign({
        type: "dose-sign",
        rule: "hpsg.lex.dose.numeric",
        tokens: unit ? [...tokens, ...unit.tokens] : supplemental ? [...tokens, nextToken] : tokens,
        synsem: {
          head: {
            dose: {
              value: token.value,
              unit: unit?.unit
            }
          },
          valence: {},
          cont: { clauseKind: "administration" }
        },
        score: unit ? 8 : 3
      })
    ];
  });
}

/** "Two at night": a cardinal before a daily event counts the dose, with the
 * unit carried from the clause it abbreviates. No unit is invented. */
function countsAtEvent(context: Parameters<typeof quantityTokenAvailable>[0], start: number): boolean {
  let cursor = start + 1;
  const word = () => quantityTokenAvailable(context, cursor)
    ? normalizeTokenLower(context.tokens[cursor]) : "";
  if (!/^(?:at|in)$/u.test(word())) return false;
  cursor++;
  if (word() === "the") cursor++;
  return EVENT_TIMING_TOKENS[word()] !== undefined || /^(?:night|noon|morning|evening|bedtime|afternoon)$/u.test(word());
}

/** Only a complete clock list can carry its governor across a connector.
 * Ungoverned AM/PM shorthand remains available to the ordinary dose rule. */
function governedMeridiemClock(context: HpsgClauseContext, start: number): boolean {
  const { tokens, clinicalCache } = context;
  let end = start + 2;
  while (end > 0) {
    const last = tokens[end - 1];
    if (!quantityTokenAvailable(context, end - 1)) return false;
    const hasMeridiem = isAmPmLower(normalizeTokenLower(last));
    const first = end - (hasMeridiem ? 2 : 1);
    if (first < 0 || !quantityTokenAvailable(context, first) ||
        clinicalCache.quantityTokenIndices?.has(tokens[first].index) ||
        clinicalCache.unlicensedRateTokenIndices?.has(tokens[first].index) ||
        (first !== start && hasMeridiem && unitAfter(context, first + 1))) return false;
    const clock = parseClockToken(tokens[first], hasMeridiem ? last : undefined);
    if (!clock || first + clock.tokens.length !== end) return false;
    if (first === 0) return context.inheritedAdministration === true;
    if (!quantityTokenAvailable(context, first - 1)) return false;
    const lead = normalizeTokenLower(tokens[first - 1]);
    if (CLOCK_LEAD_TOKENS.has(lead)) return true;
    const coordination = coordinationConnectorKind(lead);
    if (coordination === "unknown" && !isClockListSeparator(lead)) return false;
    end = first - 1;
    if (coordination !== "unknown" && tokens[end - 1]?.original === ",") {
      if (!quantityTokenAvailable(context, end - 1)) return false;
      end--;
    }
  }
  return false;
}

function isClockDoseContext(
  context: HpsgClauseContext, start: number, lower: string, comparative = false
): boolean {
  // Qualified and plain numeric candidates share the same clock ownership;
  // an explicitly authored amount unit retains its quantity interpretation.
  const lead = context.tokens[start - 1], meridiem = context.tokens[start + 1];
  const leadLower = lead ? normalizeTokenLower(lead) : "";
  const comparator = comparative || lead &&
    (DOSE_COMPARATOR_PREFIXES.has(leadLower) || DOSE_COMPARATOR_SYMBOLS[leadLower]);
  if (comparator && (isClockLikeLower(lower) ||
      meridiem && isAmPmLower(normalizeTokenLower(meridiem))) &&
      !unitAfter(context, start + 1) && parseClockToken(context.tokens[start], meridiem)) return true;
  if (!isClockLikeLower(lower)) return false;
  if (CLOCK_LEAD_TOKENS.has(leadLower)) {
    return true;
  }
  const separator = context.tokens[start + 1];
  const nextClock = context.tokens[start + 2];
  const separatorLower = separator ? normalizeTokenLower(separator) : "";
  const nextClockLower = nextClock ? normalizeTokenLower(nextClock) : "";
  return LIST_SEPARATORS.has(separatorLower) && isClockLikeLower(nextClockLower);
}

// Reuse the same typed lexical quantity construction as the production chart.
// A unit-bearing volume-over-time phrase is a single clinical quantity sign:
// treating "over" as a generic gap connector competes with that sign and
// destroys its rateRatio. When no such sign owns it, "over" can introduce
// an ordinary HPSG temporal/locative phrase without losing source coverage.
let typedClinicalQuantity: HpsgLexicalRule<HpsgClauseContext> | undefined;

function overBelongsToTypedClinicalQuantity(context: HpsgClauseContext, position: number): boolean {
  const token = context.tokens[position];
  if (!token) return false;
  const quantityRule = typedClinicalQuantity ??= clinicalQuantityLexicalRule();
  for (let start = Math.max(0, position - 7); start < position; start += 1) {
    if (quantityRule.match(context, start).some(sign =>
      sign.synsem.head.dose?.clinicalQuantity?.status === "resolved" &&
      sign.consumedTokenIndices.indexOf(token.index) >= 0
    )) return true;
  }
  return false;
}

export function connectorLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.connector", (context, start) => {
    const token = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!token) {
      return [];
    }
    const lower = normalizeTokenLower(token);
    // A complete registered negative prefix owns its head, including when its
    // unknown predicate is retained as opaque advice rather than a typed action.
    if (NEGATIVE_ACTION_DIRECTIVE_LEADS.has(lower) && ACTION_DIRECTIVE_PREFIXES.some(prefix =>
      prefix.polarity === AdvicePolarity.Negate && prefix.parts.length > 1 && prefix.parts[0] === lower &&
      prefix.parts.every((part, offset) => {
        const member = context.tokens[start + offset];
        return start + offset < context.limit && member && !context.state.consumed.has(member.index) &&
          normalizeTokenLower(member) === part;
      }))) return [];
    if (lower === "over" && overBelongsToTypedClinicalQuantity(context, start)) return [];
    if ((lower === AdviceRelation.In || CONNECTORS.has(lower) && eventOffsetQuantityAt(context, start)?.bound) &&
        isScheduleLead(context, start)) return [];
    const eventRelation = actionEventRelationAt(context, start);
    if (!CONNECTORS.has(lower) && !isPunctuation(lower) && !eventRelation) {
      return [];
    }
    const following = token.original === ","
      ? (quantityTokenAvailable(context, start + 1) ? context.tokens[start + 1] : undefined)
      : undefined;
    const followingCoordination = following
      ? coordinationConnectorKind(normalizeTokenLower(following))
      : "unknown";
    const tokens = following && followingCoordination !== "unknown"
      ? [token, following]
      : [token];
    const coordination = followingCoordination !== "unknown"
      ? followingCoordination
      : token.original === ","
        ? "conjunction"
        : coordinationConnectorKind(lower);
    return [
      lexicalSign({
        type: "connector-sign",
        rule: "hpsg.lex.connector",
        tokens,
        synsem: coordination === "unknown"
          ? emptySynsem()
          : {
            head: {},
            valence: {},
            cont: { coordinationMarker: { coordination } },
            nonlocal: {}
          },
        score: 0
      })
    ];
  });
}
