import { publishLexicalWithholdingDaughters } from "./condition-rules";
import { tokenBoundaryAtOrAfter } from "../../lexer/lex";
import { clinicalQuantityAt } from "./clinical-quantity-rules";
import { measuredParticipantRole } from "../../action-complements";
import { preserveSelectedActionOrigin, selectedActionOrigin } from "../../action-origin";
import { mapIntervalUnit } from "../../timing-period";
import { courseTotalAmountAt, timingAbbreviationAt } from "./timing-rules";
import { countedStrengthPresentation, presentationWithStrength } from "./product-strength";
import { parseClockAt, isClockListSeparator, clockOperandEndsAt, clockOperandStartBefore, clockRangeAt, EVERY_INTERVAL_TOKENS_DATA } from "../lexical-classes";
import { selectedRegimenEventNominal } from "../event-constituents";
import { equalStructuredValues } from "../../stable-structure";
import { mealPatternValues, mealPatternSign } from "../meal-pattern";
import { doseUnitIndexAfter, hasPrecedingMedicationAmount, quantityTokenAvailable } from "../quantity-lexicon";
import { routeEndpoints } from "../evidence-history";
import { nativeSourceMeaning } from "../source-history";
import type { NativeUnificationSource } from "../unification";
import type { HpsgSynsem } from "../signature";
import { getUniqueAdviceRelationByGrammarFeature, relationHasSemanticClass, resolveActionRelationSurface, resolveActionRelationSurfaceByGrammarFeature } from "../../relation-terminology";
import { coveringActionValences, measuredConsequentPrefix, measuredPurposeValence, licensesAdministrationSite, actionValencesEndingAtHead, selectedActionValenceAt, widerResultValence } from "../procedural-context";
import { intrinsicActionDirective, selectActionArguments, selectedActionDoseArgument, selectedDoseObjectEnd } from "../action-binding";
import type { ActionValenceSelection } from "../action-valence";
import {
  phaseTargetRestrictors as fixedLexicalPhaseTargetRestrictors,
  phaseTargetDeterminers as fixedLexicalPhaseTargetDeterminers,
  phaseDoseNouns as fixedLexicalPhaseDoseNouns,
  phaseTargetLinkers as fixedLexicalPhaseTargetLinkers,
  supplementalActionAdverbs
} from "../lexical-classes.json";
import { measuredPeriodOrdinal, pendingClockEndpoint, pendingClockRange, closedCadenceNominalEnd, coordinatedTimedDuration, unresolvedTimedMeasureEnd, timingLexicalRule, timeOfDayRule, isScheduleLead, countAndDurationRule, eventOffsetQuantityAt, eventTimingPhraseRule, closedWeekdayAdjunct, weekdayNominalPrefixAt } from "./timing-rules";
import { eventExpressionPartsAt, mealRelationFromToken, relatedEventTimingExpression } from "../event-lexicon";
import { siteLexicalRule } from "./site-rules";
import {
  DEFAULT_BODY_SITE_SNOMED,
  DEFAULT_ROUTE_SYNONYMS,
  EVENT_TIMING_TOKENS,
  DEFAULT_UNIT_BY_ROUTE,
  normalizeBodySiteKey,
  ROUTE_TEXT
} from "../../maps";
import { getRouteMeaning, getDayOfWeekMeaning } from "../../lexer/meaning";
import { registeredMedicationMaterialReference, hasAdviceArgumentFacts } from "../../advice";
import { selectNativeAdditionalInstruction } from "../instruction-wording";
import { LexKind } from "../../lexer/token-types";
import { exactSourceTokenIndex } from "../source-ranges";
import { hardConditionDelimiter } from "../condition-source";
import { isSentenceBoundaryChar } from "../../lexer/surface";
import { governedScalarTime, organRestatedAfterAmount, previousTimeOfAmount } from "../../instruction-action-parser";
import { Token } from "../../parser-state";
import { resolveBodySiteLexemeMeaning } from "../../body-site-grammar";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, RouteCode, type AdviceArgument, type AdviceFrame, type ParseOptions } from "../../types";
import { normalizeUnit } from "../../unit-lexicon";
import { clockSeparatedMeasuredTimeStart, dottedDoseUnitAt } from "../quantity-lexicon";
import { inferUnitFromContext } from "../../context";
import { getMedicationInstructionAction, resolveMedicationInstructionAction } from "../../instruction-action-terminology";
import { actionMatchAt, isInstructionConditionActivity, materialAtQuantityBoundary } from "../../instruction-action-parser";
import { isMedicationDosageFormConcept, resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import { frameActionDefinition } from "../../instruction-graph-ownership";
import {
  EVERY_INTERVAL_TOKENS,
  FREQUENCY_NUMBER_WORDS,
  FREQUENCY_TIMES_WORDS,
  weekdayComplementNominalEnd
} from "../timing-lexicon";
import {
  ACTION_COORDINATION_CONNECTORS,
  ACTION_DISCOURSE_CONNECTORS,
  ACTION_SEQUENCE_MARKERS,
  sequenceConnectorEnd,
  ACTION_DIRECTIVE_PREFIXES,
  ACTION_DIRECTIVE_SUBJECTS, ACTION_MODAL_DIRECTIVE_LEADS,
  NEGATIVE_ACTION_DIRECTIVE_LEADS,
  BODY_SITE_PARTITIVE_CONNECTORS,
  BODY_SITE_PARTITIVE_HEADS,
  CLOCK_LEAD_TOKENS,
  EVENT_PREPOSITIONS,
  COMPACT_LIST_SEPARATORS,
  INSTRUCTION_LEADING_SEPARATORS,
  HARD_SEGMENT_BOUNDARY_TOKENS,
  INSTRUCTION_NOMINAL_ARTICLES, EVENT_ARTICLE_TOKENS,
  CONNECTORS,
  COORDINATED_NOUN_METHOD_VERBS,
  COUNT_CONNECTOR_WORDS_DATA,
  POSTNUMERAL_DOSE_MODIFIERS,
  SUPPLEMENTAL_DOSE_MODIFIERS,
  DOSE_COMPARATOR_PREFIXES,
  DOSE_COMPARATOR_SYMBOLS,
  doseComparatorNumberAt,
  doseRangeNumberAt,
  clinicalDurationAt,
  millionDoseNumberAt,
  compactMillionDoseNumber,
  DOSE_ADDITIVE_QUANTITY_CONNECTORS,
  DOSE_TOTAL_NOMINAL_PREFIXES,
  DOSE_PER_TARGET_NOMINAL_PREFIXES,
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
  PHASE_ADJUSTMENT_LEAD_SEQUENCES,
  PHASE_ADDITION_LEAD_SEQUENCES,
  ADDITIONAL_DOSE_COORDINATION_SEQUENCES,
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
  ROUTE_SITE_PREPOSITIONS,
  ROUTE_GOVERNORS,
  SITE_ANCHORS,
  SITE_FILLERS
} from "../lexical-classes";
import {
  cloneMethodCoding,
  registeredMethodFeature,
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
  maximumConstituentAt,
  medicationAmountAt, directDoseUnitAfter,
  compoundDoseUnitAt, compoundDoseUnitsForHead,
  normalizeTokenLower,
  parseClockToken,
  plainClinicalNumberAt,
  rangeFromTokens,
  tokensAvailable
} from "../rule-context";
import { HpsgLexicalRule, HpsgSign, HpsgDoseFeature, emptySynsem, lexicalSign } from "../signature";
import { combineSigns } from "../unification";
import { combineSignFeatureStructures, signFeatureStructure } from "../feature-structure";
import { clinicalQuantityLexicalRule, dividedDoseCountAt } from "./clinical-quantity-rules";
import { getInstructionActionLocaleAdapter } from "../../instruction-locale-providers";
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
  const selected = selectedActionValenceAt(context, token.sourceStart, token.sourceEnd);
  // A separately selected administration head is an actual method daughter.
  // A registered compound still owns its internal auxiliary as one head.
  if (selected?.attachmentClass === "administration" && selected.frame.span.start === token.sourceStart &&
      selected.frame.span.end <= next.sourceStart) return false;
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


const ADDITIONAL_DOSE_COORDINATION_BY_FIRST = new Map<string, readonly string[][]>();
for (const parts of ADDITIONAL_DOSE_COORDINATION_SEQUENCES) {
  const previous = ADDITIONAL_DOSE_COORDINATION_BY_FIRST.get(parts[0]);
  ADDITIONAL_DOSE_COORDINATION_BY_FIRST.set(parts[0], previous ? [...previous, parts] : [parts]);
}

/** A source-bound regimen connective selects its own complete medication Amount.
 * Its lexical use is distinct from phase ADD, Site conjunction and Event offset.
 * Both the Action boundary and the ordinary connector consume this same license;
 * the chart supplies the selected left constituent and right Amount/Clock owners.
 */
export function additionalDoseCoordinationAt(
  tokens: readonly Token[], start: number, limit = tokens.length, options?: ParseOptions
) {
  const first = tokens[start], previous = tokens[start - 1];
  if (!first || !previous || start >= limit ||
      !(LIST_SEPARATORS.has(normalizeTokenLower(previous)) ||
        HARD_SEGMENT_BOUNDARY_TOKENS.has(normalizeTokenLower(previous)))) return undefined;
  const candidates = ADDITIONAL_DOSE_COORDINATION_BY_FIRST.get(normalizeTokenLower(first));
  if (!candidates) return undefined;
  for (const parts of candidates) {
    if (start + parts.length >= limit) continue;
    let complete = true;
    for (let index = 0; index < parts.length; index++) {
      if (normalizeTokenLower(tokens[start + index]) !== parts[index]) {
        complete = false;
        break;
      }
    }
    if (!complete) continue;
    const end = start + parts.length;
    const amount = medicationAmountAt({ tokens, options, limit }, end);
    if (amount?.unit) return { end, boundaryStart: start - 1, amount };
  }
  return undefined;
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
    if (tokens[targetIndex] && fixedLexicalPhaseTargetRestrictors.indexOf(
      normalizeTokenLower(tokens[targetIndex])) >= 0) targetIndex++;
    const lead = tokens[targetIndex] && normalizeTokenLower(tokens[targetIndex]);
    const nominal = lead && fixedLexicalPhaseTargetDeterminers.indexOf(lead) >= 0;
    const temporal = lead && CLOCK_LEAD_TOKENS.has(lead);
    const doseSlot = lead && DOSE_TARGET_SLOT_HEADS.has(lead);
    const prefixedTarget = nominal || temporal || doseSlot;
    const targetStart = targetIndex + (prefixedTarget ? 1 : 0);
    const event = tokens[targetStart] && EVENT_TIMING_TOKENS[normalizeTokenLower(tokens[targetStart])];
    if (tokens[targetStart]?.kind !== LexKind.TimeLike && !event) continue;
    let linkerIndex = targetStart + 1;
    const noun = tokens[linkerIndex] && fixedLexicalPhaseDoseNouns.indexOf(
      normalizeTokenLower(tokens[linkerIndex])) >= 0;
    if ((nominal || !prefixedTarget) && !noun) continue;
    if (noun) linkerIndex++;
    const linker = tokens[linkerIndex] && normalizeTokenLower(tokens[linkerIndex]);
    if (!linker || fixedLexicalPhaseTargetLinkers.indexOf(linker) < 0 ||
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
      const head = lexicalSign({
        type: "adjustment-sign",
        rule: "hpsg.lex.regimen.targeted-phase-adjustment",
        tokens,
        synsem: { head: { schedule: target.synsem.head.schedule }, valence: {},
          cont: { regimenAdjustment: "replace-target" } },
        score: 25 + tokens.length
      });
      return [head];
    }
    if (match.kind === "add") {
      let cursor = match.end;
      if (context.tokens[cursor] && DOSE_FRACTION_ARTICLES.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
      const time = context.tokens[cursor];
      if (time) {
        const rule = time.kind === LexKind.TimeLike ? timeOfDayRule() : timingLexicalRule();
        for (const timing of rule.match(context, cursor)) {
          const noun = context.tokens[cursor + timing.tokens.length];
          if (!noun || fixedLexicalPhaseDoseNouns.indexOf(normalizeTokenLower(noun)) < 0) continue;
          const members = tokensAvailable(context, start, cursor + timing.tokens.length + 1 - start);
          if (!members) continue;
          const when = timing.synsem.head.schedule?.when;
          const selected = when?.length === 1
            ? selectedRegimenEventNominal(context, cursor, cursor + timing.tokens.length, when[0])
            : undefined;
          const timeSynsem = selected ?? timing.synsem;
          return [lexicalSign({
            type: "adjustment-sign", rule: "hpsg.lex.regimen.ellipticDoseAddition", tokens: members,
            synsem: { head: { schedule: timeSynsem.head.schedule }, valence: timeSynsem.valence,
              cont: { ...timeSynsem.cont, regimenAdjustment: "add" } },
            score: 25 + members.length
          })];
        }
      }
    }
    // The lexical phase operator carries the same intrinsic head candidate
    // as its Amount daughter. Only their actual chart mother closes that
    // binding; the prechart candidate does not select the phase or its scope.
    const actionHead = actionMatchAt(context.tokens, start, context.options, false, undefined, false, false, context.limit);
    const action = actionHead?.length === tokens.length &&
      actionHead.definition.semanticClass === "regimen-adjustment"
      ? selectedActionValenceAt(context, tokens[0].sourceStart, tokens[tokens.length - 1].sourceEnd) : undefined;
    const selectedHead = action?.definition?.code === actionHead?.definition.code &&
      action?.frame.span.start === tokens[0].sourceStart && action.frame.polarity !== AdvicePolarity.Negate
      ? action.frame : undefined;
    const head = lexicalSign({
      type: "adjustment-sign",
      rule: "hpsg.lex.regimen.phaseAdjustment",
      tokens,
      synsem: {
        head: {}, valence: selectedHead ? { instructionActions: [selectedHead] } : {},
        cont: { regimenAdjustment: match.kind }
      },
      score: 8 + tokens.length
    });
    return [publishLexicalWithholdingDaughters(context, head)];
  });
}

/** An authored prefix and its original administration head form one
 * Method owner. A marked phrase with an unrelated earlier head cannot
 * nominate this Action's Amount. The observation survives chart copies. */
export function selectedDirectiveMethod(sign: HpsgSign): boolean {
  const { head, valence } = sign.synsem;
  const method = head.method, action = valence.instructionActions?.[0];
  const directive = valence.instructionDirectives?.[0], range = method?.sourceRange;
  return sign.type === "head-marker-phrase" && sign.construction?.kind === "head-marker" &&
    sign.construction.leftType === "connector-sign" && method?.headClass === "administration" &&
    !!range && !!action && valence.instructionActions?.length === 1 &&
    action.polarity !== AdvicePolarity.Negate && !!directive && valence.instructionDirectives?.length === 1 &&
    selectedActionOrigin(directive.frame) === selectedActionOrigin(action) &&
    range.start === directive.head.start && range.end === directive.head.end &&
    action.span.start === sign.tokens[0]?.sourceStart && action.span.start < range.start &&
    range.end === sign.tokens[sign.tokens.length - 1]?.sourceEnd;
}

export function directiveMarkerLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.directiveMarker", (context, start) => {
    const first = context.tokens[start];
    if (!first) return [];
    const subject = ACTION_DIRECTIVE_SUBJECTS.has(normalizeTokenLower(first));
    const markerIndex = subject ? start + 1 : start;
    const marker = context.tokens[markerIndex];
    const surface = marker ? normalizeTokenLower(marker) : "";
    const positive = POSITIVE_DIRECTIVE_MARKERS.has(surface);
    const modalLead = ACTION_MODAL_DIRECTIVE_LEADS.has(surface);
    if (!positive && !subject && !modalLead) return [];
    const next = context.tokens[positive || modalLead ? markerIndex + 1 : markerIndex];
    if (!next || context.state.consumed.has(next.index)) return [];
    const action = selectedActionValenceAt(context, first.sourceStart, next.sourceEnd);
    const directive = action && intrinsicActionDirective(action.frame);
    if (!action || action.frame.span.start !== first.sourceStart || !directive) return [];
    // The original affirmative modal and its actual measured Action can
    // license the same Method as a subject-prefixed directive. An undosed
    // bare modal keeps its independent advice reading.
    const modal = !positive && modalLead && directive.explicit && action.frame.modality &&
      action.frame.polarity !== AdvicePolarity.Negate &&
      (subject || selectedActionDoseArgument(action.frame));
    if (!subject && !positive && !modal) return [];
    const targetIndex = modal ? tokenBoundaryAtOrAfter(context.tokens, "sourceStart", directive.head.start, markerIndex + 1) :
      positive ? markerIndex + 1 : markerIndex;
    const available = tokensAvailable(context, start, targetIndex - start);
    const target = context.tokens[targetIndex];
    if (!available || !target || context.state.consumed.has(target.index) ||
        directive.head.start !== target.sourceStart || action.definition?.procedural ||
        !action.definition?.administrationMethod?.code ||
        !positive && directive.activityForm === "nonfinite") return [];
    // The registered subject/prefix and actual method select the same intrinsic
    // action. An empty marker would discard its modality or leave its subject
    // outside the administration while selecting the shorter bare-verb reading.
    const prefix = lexicalSign({
      type: "connector-sign", rule: "hpsg.lex.directiveMarker", tokens: available,
      synsem: { head: {}, valence: { instructionDirectives: [directive] },
        cont: { clauseKind: "administration" } }, score: 6
    });
    const signs: HpsgSign[] = [];
    for (const method of methodLexicalRule(action).match(context, targetIndex)) {
      const head = method.synsem.head.method?.sourceRange;
      if (!head || head.start !== directive.head.start || head.end !== directive.head.end) continue;
      const selected = combineSigns(prefix, method, context.deps, "hpsg.cx.directive-method");
      if (selected) signs.push(publishLexicalWithholdingDaughters(context, selected));
    }
    return signs;
  });
}

/** A translated relation supplies a grammatical meaning. Its translation
 * cannot supply the spelling of a Route abbreviation. Keep complete aliases
 * and configured terminology independent of this stock lexical reading. */
function stockRouteAlias(phrase: string, head: Token) {
  const alias = registeredRouteAlias(phrase, DEFAULT_ROUTE_SYNONYMS);
  if (!alias || !head.annotations?.connectorRoles?.length || !head.canonical ||
      head.canonical === head.lower || alias !== DEFAULT_ROUTE_SYNONYMS[normalizeTokenLower(head)]) return alias;
  return DEFAULT_ROUTE_SYNONYMS[head.lower.replace(/[.{}]/g, "")];
}

/** A configured compound owns its complete spelling. Keep a Route
 * explicitly spelled in its prefix, but do not inherit a stock verb hint
 * from a different Action that happens to end at the same token. */
function compoundMethodRoute(tokens: readonly Token[], options: ParseOptions) {
  let phrase = "";
  let route: { code: RouteCode; text?: string } | undefined;
  for (let i = 0; i + 1 < tokens.length; i++) {
    const part = normalizeTokenLower(tokens[i]);
    if (isPunctuation(part)) continue;
    phrase += phrase ? " " + part : part;
    const configured = options.routeMap && registeredRouteAlias(phrase, options.routeMap);
    const lexical = configured ? { code: configured, text: ROUTE_TEXT[configured] }
      : stockRouteAlias(phrase, tokens[i]);
    if (!lexical) continue;
    if (route && route.code !== lexical.code) return undefined;
    route = lexical;
  }
  return route;
}

export function methodLexicalRule(directive?: ActionValenceSelection): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.method", (context, start) => {
    const single = tokensAvailable(context, start, 1);
    const first = single?.[0];
    if (!single || !first) {
      return [];
    }
    const following = context.tokens[start + 1];
    const joined = resolveCompoundMedicationMethod(first, following, context.options);
    // The registered lexical head owns its complete source. A custom multiword
    // method must not be reconstructed from a route prefix and a stock suffix.
    const actionHead = actionMatchAt(context.tokens, start, context.options, true, undefined, false, false, context.limit);
    const completeHead = actionHead?.definition.administrationMethod?.code ? actionHead : undefined;
    // A registered compound action owns its internal verb even when it has no
    // medication-method coding. Its procedural construction remains the head.
    if (actionHead && actionHead.length > 1 && !completeHead) return [];
    const tokens = completeHead ? tokensAvailable(context, start, completeHead.length)
      : joined ? tokensAvailable(context, start, 2) : single;
    if (!tokens) return [];
    const token = tokens[tokens.length - 1];
    const verb = completeHead && completeHead.length > 1 && !joined
      ? tokens.map(normalizeTokenLower).join(" ") : normalizeTokenLower(token);
    if (!joined && (completeHead?.length ?? 1) === 1 && (looksLikeLocaleMethodAuxiliary(context, start, verb) ||
        !actionHead && looksLikeCoordinatedNoun(context, start, verb))) {
      return [];
    }
    const methodDefinition = completeHead?.definition ?? joined ?? resolveMedicationAdministrationMethod(verb, context.options);
    if (!methodDefinition || isInstructionConditionActivity(context.tokens, start, methodDefinition, verb)) return [];
    // A complete available product nominal owns its internal method-like word.
    // Punctuation or an already consumed daughter cannot establish that nominal.
    const productNominal = !joined && start > 0 ? tokensAvailable(context, start - 1, 2) : undefined;
    const productPrefix = productNominal && normalizeTokenLower(productNominal[0]);
    if (productPrefix && !isPunctuation(productPrefix) && productRouteHint(productPrefix + " " + verb)) return [];
    const initialValence = directive ?? selectedActionValenceAt(context, first.sourceStart, token.sourceEnd);
    const valences = [initialValence];
    if (!directive && initialValence?.dose) {
      const wider = widerResultValence(context, initialValence.frame);
      if (wider) valences.push(wider);
      const purpose = measuredPurposeValence(context, initialValence.frame);
      if (purpose && purpose !== wider) valences.push(purpose);
    }
    // A short known nominal may retain an unresolved coordinated tail. It is
    // one lexical reading, not authority to hide a complete reading of this
    // same intrinsic head whose actual Amount daughter has its own binding.
    // Keep the original first slot and exact frames; composition still rejects
    // an Amount from a competing reading instead of equating their origins.
    // A competing terminal Method Manner likewise requires its own
    // Method reading. Only its exact completed argument is licensed.
    const initial = !directive && initialValence ? intrinsicActionDirective(initialValence.frame) : undefined;
    if (initial?.pendingCalendar) context.clinicalCache.hasPendingCalendar = true;
    // A Time that can select the next directive has not yet
    // chosen it. Supply the same Method for its longer local reading.
    if (initial?.unresolvedCoordinationTail || initial?.terminalMethodManner || initial?.pendingCalendar) {
      for (const candidate of actionValencesEndingAtHead(context, token.sourceEnd)) {
        if (candidate === initialValence) continue;
        const facts = intrinsicActionDirective(candidate.frame);
        if (!facts || facts.unresolvedCoordinationTail ||
            !initial.unresolvedCoordinationTail && !(initial.pendingCalendar &&
              candidate.frame.span.end >= initial.pendingCalendar.end) && (!initial.terminalMethodManner ||
              candidate.frame.args.indexOf(initial.terminalMethodManner) < 0) ||
            facts.head.start !== first.sourceStart || facts.head.end !== token.sourceEnd ||
            // A shared source head does not establish the same registered sense.
            candidate.definition?.code !== (actionHead?.definition.code ?? methodDefinition.code)) continue;
        valences.push(candidate);
      }
    }
    const signs: HpsgSign[] = [];
    for (const actionValence of valences) {
      // Dose capability leaves a procedure provisional. Its actual selected
      // Amount binding can promote the method when the daughters compose.
      const indicated = methodDefinition.procedural && methodDefinition.primaryAdministrationHead && actionValence &&
        intrinsicActionDirective(actionValence.frame)?.indicatedSite;
      const headClass = actionValence?.frame.polarity === AdvicePolarity.Negate ||
        methodDefinition.adviceClauseHead || indicated && actionValence?.frame.args[0] === indicated ||
        methodDefinition.procedural && !methodDefinition.primaryAdministrationHead &&
          (!actionValence || !licensesAdministrationSite(actionValence.frame, actionValence.definition))
        ? "procedure" : "administration";
      const selectedAction = actionValence?.definition?.code === (actionHead?.definition.code ?? methodDefinition.code)
        ? actionValence.frame : undefined;
      const referenceArgument = selectedAction && !selectedAction.args.some(argument =>
        argument.role === AdviceArgumentRole.Site || argument.role === AdviceArgumentRole.Amount ||
        argument.quantity && !(argument.relation === AdviceRelation.With &&
          (argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material)))
        ? selectedAction.args.find(argument => !argument.relation &&
            (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
            (argument.conceptId === "product" || argument.conceptId === "medication-dose" ||
              isMedicationDosageFormConcept(argument.conceptId) ||
              selectedAction.predicate.semanticClass === "ingest" && Boolean(registeredMedicationMaterialReference(argument)))) : undefined;
      const referenceUnit = referenceArgument && isMedicationDosageFormConcept(referenceArgument.conceptId)
        ? normalizeUnit(referenceArgument.normalized ?? referenceArgument.text, context.options) : undefined;
      const doseReference = selectedAction && referenceArgument &&
        (!isMedicationDosageFormConcept(referenceArgument.conceptId) || referenceUnit)
        ? { frame: selectedAction, argument: referenceArgument, unit: referenceUnit } : undefined;
      const routeOverride = methodDefinition.methodRouteOverride;
      const verbRouteHint = methodDefinition.verbRouteHint;
      const route = routeOverride
        ? { code: routeOverride, text: ROUTE_TEXT[routeOverride] }
        : methodDefinition.suppressMethodRouteHint
          ? undefined
          : verbRouteHint
            ? { code: verbRouteHint, text: ROUTE_TEXT[verbRouteHint] }
            : completeHead && completeHead.length > 1 && context.options?.instructionActionMap &&
                completeHead.definition !== getMedicationInstructionAction(completeHead.definition.code)
              ? compoundMethodRoute(tokens, context.options) : getRouteMeaning(token);
      // A restated organ belongs to this head and leaves no Site of its own.
      const organ = headClass === "administration" &&
        organRestatedAfterAmount(context.tokens, start + tokens.length, context.limit, context.options)
        ? context.tokens[start + tokens.length] : undefined;
      const sign = lexicalSign({
        type: "method-sign",
        rule: "hpsg.lex.method",
        tokens: organ ? [...tokens, organ] : tokens,
        synsem: {
          head: {
            method: registeredMethodFeature(methodDefinition, verb, headClass, doseReference,
              completeHead && completeHead.length > 1 ? completeHead.length : undefined),
            route: route ? { code: route.code, text: route.text } : undefined
          },
          valence: selectedAction ? {
            instructionActions: [selectedAction],
            ...(methodDefinition.supportVerb && selectedAction.args.length && selectedAction.args.every(argument =>
              (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
              !argument.conceptId && !argument.coding?.code) ? { instructionSupports: [{
              frame: selectedAction, sourceRange: rangeFromTokens(tokens)!
            }] } : {})
          } : {},
          cont: { clauseKind: "administration" }
        },
        score: 10
      });
      signs.push(sign);
      // A positive method can select its already bound direct nominal without
      // acquiring the negative-only warning-list alternative. Keep Time and
      // measured Amount as their own daughters; only this actual head and its
      // adjacent complete nominal form the positive complement construction.
      const nominalSign = directActionNominalSign(context, sign, actionValence, selectedAction);
      if (nominalSign) signs.push(nominalSign);
      const port = selectedAction && materialAtQuantityBoundary(selectedAction);
      if (port && selectedAction && actionValence && headClass === "administration" &&
          port.argument.span?.start === context.tokens[sign.span.end]?.sourceStart) {
        const right = tokenBoundaryAtOrAfter(context.tokens, "sourceStart", port.quantityStart, sign.span.end);
        const rates = context.tokens[right]?.sourceStart === port.quantityStart ? clinicalQuantityAt(context, right) : [];
        for (const rate of rates) {
          const quantity = rate.synsem.head.dose?.clinicalQuantity;
          if (!quantity || quantity.representation === "dose" || quantity.status !== "resolved" || rate.span.start !== right ||
              rate.tokens[rate.tokens.length - 1].sourceEnd > selectedAction.span.end) continue;
          const argument = port.argument;
          const runtime = quantity.administrationDuration;
          const duration = runtime && selectedAction.args.find(arg => arg.role === AdviceArgumentRole.Duration &&
            !arg.relation && !arg.sourceId && !arg.sourceExtensions?.length && arg.span &&
            arg.span.start >= rate.tokens[0].sourceStart && arg.span.end <= rate.tokens[rate.tokens.length - 1].sourceEnd &&
            arg.quantity?.value === runtime.value && arg.quantity.unit === runtime.unit &&
            arg.quantity.comparator === runtime.comparator && !arg.quantity.range && !arg.quantity.id &&
            !arg.quantity.fieldMetadata && !arg.quantity.comparatorElement && !arg.quantity.comparatorExtensions?.length);
          const base = duration ? selectActionArguments(selectedAction, [duration]) : selectedAction;
          const frame = preserveSelectedActionOrigin(base, { ...base, args: [argument, ...base.args] });
          const selected = { ...sign, synsem: { ...sign.synsem,
            valence: { ...sign.synsem.valence, instructionActions: [frame] } } };
          const bound = directActionNominalSign(context, selected, { ...actionValence, frame,
            complements: [{ argument, span: argument.span, attachmentClass: "administration" }] }, frame, argument);
          const measured = bound && combineSigns(bound, rate, context.deps, "hpsg.cx.selected-material-rate");
          if (measured) signs.push(measured);
        }
      }
      // Resultative applications can select a Site without carrying
      // the intervening direct reference on the procedure reading.
      // Only the registered nominal can fill the Method complement.
      // The alternate head stays open until a measured preparation
      // selects the very same reference as its consuming argument.
      if (!nominalSign && actionValence && selectedAction && methodDefinition.applicationVerb &&
          actionValence.definition?.argumentParser === "result" &&
          headClass === "administration" && !selectedAction.polarity && !selectedAction.modality &&
          !actionValence.dose && selectedAction.args.some(a => a.role === AdviceArgumentRole.Site && a.relation)) {
        const token = context.tokens[sign.span.end];
        if (token && selectedAction.args.every(a => a.span && a.span.start >= token.sourceEnd &&
            a.role !== AdviceArgumentRole.Object && a.role !== AdviceArgumentRole.Theme && !a.quantity)) {
          const span = { start: token.sourceStart, end: token.sourceEnd };
          const text = context.state.input.slice(span.start, span.end);
          const argument: AdviceArgument = { role: AdviceArgumentRole.Object, text, normalized: text, span };
          if (registeredMedicationMaterialReference(argument) && !resolveMedicationInstructionConcept(text, context.options)) {
            const frame = preserveSelectedActionOrigin(selectedAction, { ...selectedAction,
              args: [argument, ...selectedAction.args] });
            const source = sign.synsem;
            const selected = { ...sign, synsem: { ...source,
              head: { ...source.head, method: { ...source.head.method!, requiresPreparation: true as const } },
              valence: { ...source.valence, instructionActions: [frame] } } };
            const bound = directActionNominalSign(context, selected, { ...actionValence, frame,
              complements: [{ argument, span, attachmentClass: "administration" }, ...actionValence.complements] }, frame);
            if (bound) signs.push(bound);
          }
        }
      }
      // A direct registered medication reference can end before the
      // determiner of a following Event. Keep the wider opaque reading.
      if (nominalSign && actionValence && selectedAction?.predicate.semanticClass === "ingest" &&
          headClass === "administration" && !selectedAction.polarity && !selectedAction.modality &&
          nominalSign.span.end >= sign.span.end + 2) {
        const head = context.tokens[sign.span.end], next = context.tokens[sign.span.end + 1];
        const last = context.tokens[nominalSign.span.end - 1];
        if (!EVERY_INTERVAL_TOKENS_DATA.has(normalizeTokenLower(next)) ||
            next !== last && !EVERY_INTERVAL_TOKENS_DATA.has(normalizeTokenLower(last))) continue;
        const object = selectedAction.args.find(arg => arg.role === AdviceArgumentRole.Object &&
          arg.span?.start === head.sourceStart && arg.span.end === last.sourceEnd &&
          !arg.authoredPhrase && !arg.sourceId && !arg.sourceExtensions?.length && !hasAdviceArgumentFacts(arg));
        if (!object) continue;
        const span = { start: head.sourceStart, end: head.sourceEnd };
        const text = context.state.input.slice(span.start, span.end);
        const argument = { ...object, text, normalized: text, span };
        if (!registeredMedicationMaterialReference(argument)) continue;
        const frame = preserveSelectedActionOrigin(selectActionArguments(selectedAction, [object]),
          { ...selectedAction, args: selectedAction.args.map(arg => arg === object ? argument : arg) });
        const short = directActionNominalSign(context, { ...sign, synsem: { ...sign.synsem,
          valence: { ...sign.synsem.valence, instructionActions: [frame] } } },
          { ...actionValence, frame, complements: [{ argument, span, attachmentClass: "procedure" }] }, frame);
        // This narrower argument is licensed by the preparation construction.
        // Keep it open while its own Event and sequence marker attach.
        if (short?.synsem.head.method) signs.push({ ...short, synsem: { ...short.synsem,
          head: { ...short.synsem.head, method: { ...short.synsem.head.method, requiresPreparation: true } } } });
      }
    }
    for (let i = 0; i < signs.length; i++)
      signs[i] = publishLexicalWithholdingDaughters(context, signs[i]);
    return signs;
  });
}

/** The existing positive direct-nominal construction is shared by Method
 * and procedural heads. It retains the actual selected Action and argument. */
export function directActionNominalSign(
  context: HpsgClauseContext, sign: HpsgSign, actionValence: ActionValenceSelection | undefined,
  selectedAction: AdviceFrame | undefined, rateMaterial?: AdviceArgument, procedureAmount?: AdviceArgument
): HpsgSign | undefined {
  const amountSpan = actionValence?.dose?.actionBinding?.argument.span;
  const nominal = selectedAction && selectedAction.polarity !== AdvicePolarity.Negate
    ? actionValence?.complements.find(complement => {
      const argument = complement.argument;
      return !argument.relation && complement.span && (argument === procedureAmount || !argument.quantity &&
        (measuredParticipantRole(argument.role) ||
          argument.role === AdviceArgumentRole.Container ||
          // A simple Site reference is the head’s own nominal, not a new anatomical target.
          argument.role === AdviceArgumentRole.Site && argument.administrationSiteReference && !argument.components?.length ||
          selectedAction.predicate.semanticClass === "course" && argument.role === AdviceArgumentRole.Activity &&
            argument.conceptId === "medication-administration")) &&
        // The independently licensed Amount remains available to its head.
        (!amountSpan || amountSpan.end <= complement.span.start || complement.span.end <= amountSpan.start) &&
        complement.span.start === context.tokens[sign.span.end]?.sourceStart;
    }) : undefined;
  if (!selectedAction || !nominal?.span) return undefined;
  const members: Token[] = [];
  for (let index = sign.span.end; index < context.limit; index++) {
    const member = context.tokens[index];
    if (!member || nominal.span.end < member.sourceEnd || context.state.consumed.has(member.index)) break;
    members.push(member);
  }
  if (!members.length || members[members.length - 1].sourceEnd !== nominal.span.end) return undefined;
  const method = sign.synsem.head.method;
  const incorporated = actionValence?.definition?.argumentParserConfig?.incorporatedMaterialAlias;
  const material = incorporated && sign.tokens.length === 1 && sign.tokens[0].lower === incorporated &&
    method?.procedureHead && !amountSpan &&
    nominal.argument.role === AdviceArgumentRole.Object && !nominal.argument.coding &&
    selectedAction.args.every(argument => argument === nominal.argument ||
      argument.span && argument.span.start >= nominal.span!.end)
    ? { ...nominal.argument, role: AdviceArgumentRole.Substance, relation: AdviceRelation.With } : undefined;
  const noun = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.action.directNominal",
    lexicalCategory: "instruction", tokens: members,
    synsem: { head: {}, valence: { nominalArgument: material ?? nominal.argument }, cont: {} }, score: members.length });
  // Preserve the Method's existing reference/Site scope; a procedural head
  // without a Method remains exactly that same actual head.
  const next = context.tokens[noun.span.end];
  const measured = method?.headClass === "administration" && next && amountSpan?.start === next.sourceStart &&
    actionValence?.dose?.attachmentClass === "administration" &&
    actionValence.dose.actionBinding?.frame === selectedAction &&
    selectedDoseObjectEnd(selectedAction, actionValence.dose.actionBinding.argument) === nominal.span.end;
  let synsem: HpsgSynsem = !method || method.doseReference || measured || nominal.argument === rateMaterial || !material && selectedAction.args.some(argument =>
    argument.role === AdviceArgumentRole.Site) ? sign.synsem : { ...sign.synsem,
    head: { ...sign.synsem.head, method: { ...method, headClass: "procedure" },
      route: sign.synsem.head.route ? { ...sign.synsem.head.route, attachmentClass: "procedure" } : undefined } };
  if (material) {
    // An incorporated governor and its actual adjacent nominal form a
    // complete procedure. Later locative and temporal slots still require
    // daughters; a lexical frame envelope cannot discharge those slots.
    const span = { start: selectedAction.span.start, end: nominal.span.end };
    const base = selectActionArguments(selectedAction, selectedAction.args);
    const frame = preserveSelectedActionOrigin(base, { ...base, args: [material],
      relation: AdviceRelation.With, span, sourceText: context.state.input.slice(span.start, span.end) });
    synsem = { ...synsem, valence: { ...synsem.valence, instructionActions: [frame],
      instructionDirectives: synsem.valence.instructionDirectives?.map(directive =>
        directive.frame === selectedAction ? { ...directive, frame } : directive) } };
  }
  const fs = combineSignFeatureStructures(sign.fs, noun.fs, "head-complement-phrase", "left", synsem);
  return fs ? { ...sign, type: "head-complement-phrase", synsem, fs, selectedNominalDaughter: material ?? nominal.argument,
    tokens: [...sign.tokens, ...noun.tokens], span: { start: sign.span.start, end: noun.span.end },
    consumedTokenIndices: [...sign.consumedTokenIndices, ...noun.consumedTokenIndices],
    evidence: [...sign.evidence, ...noun.evidence], score: sign.score + noun.score,
    construction: { kind: "head-complement", operation: "unify", headSide: "left",
      leftType: sign.type, rightType: noun.type } } : undefined;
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
    return Boolean(EVENT_TIMING_TOKENS[lower] ||
      weekdayComplementNominalEnd(context.tokens, cursor, context.limit) !== undefined);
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
    const resolved = resolveBodySiteLexemeMeaning(siteText, context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    }, true);
    if (resolved?.coding || resolved?.definition) return true;
  }
  return false;
}

/** An exact end lets an adjacent constituent request this same route owner. */
/** Compile the actual alias prefixes once. The ordinary alias matcher owns
 * governor and hyphen interpretation for both prediction and recognition. */
function routeAliasPrefixes(entries: object): Readonly<Record<string, true>> {
  const prefixes: Record<string, true> = Object.create(null);
  for (const governor of ROUTE_GOVERNORS) prefixes[governor] = true;
  for (const alias in entries) {
    prefixes[alias] = true;
    for (let end = alias.indexOf(" "); end >= 0; end = alias.indexOf(" ", end + 1))
      prefixes[alias.slice(0, end)] = true;
  }
  return prefixes;
}
const DEFAULT_ROUTE_PREFIXES = routeAliasPrefixes(DEFAULT_ROUTE_SYNONYMS);

function siteAnchorPosition(next: Token | undefined): "closed" | "open" {
  if (!next || next.kind === LexKind.Separator && INSTRUCTION_LEADING_SEPARATORS.has(next.original)) return "closed";
  const lower = normalizeTokenLower(next);
  return EVERY_INTERVAL_TOKENS.has(lower) || timingAbbreviationAt(next, lower) ? "closed" : "open";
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
    const intrinsicRoute = first && (!first.annotations?.connectorRoles?.length ||
      !first.canonical || first.canonical === first.lower) ? getRouteMeaning(first) : undefined;
    let head = first;
    const siteRoute = first && ROUTE_SITE_PREPOSITIONS.has(normalizeTokenLower(first));
    const customPrefixes = customRoutes
      ? context.clinicalCache.customRoutePrefixes ??= routeAliasPrefixes(customRoutes) : undefined;
    let phrase = "";
    for (let index = start; index < limit; index++) {
      const token = tokens[index];
      if (!token || state.consumed.has(token.index)) break;
      const part = normalizeTokenLower(token);
      // A sentence separator cannot extend a Route merely by adding
      // no lookup text. An attached mark may finish an actual alias.
      // Commas retain their independent list and rate readings.
      const boundary = token.kind === LexKind.Separator && INSTRUCTION_LEADING_SEPARATORS.has(token.original) &&
        !LIST_SEPARATORS.has(token.original);
      if (boundary) {
        if (!phrase || tokens[index - 1].sourceEnd !== token.sourceStart) break;
        phrase += token.original;
      } else if (!isPunctuation(part)) {
        phrase += phrase ? " " + part : part;
        head = token;
      }
      const end = index + 1;
      if (!phrase) continue;
      const span = end - start;
      const normalized = phrase.replace(/\s+/g, " ").trim();
      if (!siteRoute && !(span === 1 && intrinsicRoute) &&
          !registeredRouteAlias(normalized, DEFAULT_ROUTE_PREFIXES) &&
          !(customPrefixes && registeredRouteAlias(normalized, customPrefixes))) break;
      if (exactEnd !== undefined && end !== exactEnd) continue;
      if (span === 1 && isMedicationAdministrationMethod(phrase, options)) continue;
      if (
        routeTokenIsPartitiveSiteHead(context, start, span) ||
        routeTokenIsSitePrepositionBeforeResolvableSite(context, start, span) ||
        routeTokenIsTemporalPrepositionBeforeTiming(context, start, span)
      ) {
        continue;
      }
      const customCode = customRoutes && registeredRouteAlias(normalized, customRoutes);
      const route = customCode
        ? { code: customCode, text: ROUTE_TEXT[customCode] }
        : (span === 1 ? intrinsicRoute : undefined) ??
          stockRouteAlias(normalized, head) ??
          (boundary ? undefined : routeFromSitePrepositionPhrase(context, start, end));
      if (!route) {
        continue;
      }
      // A stock route abbreviation cannot claim just the leading token
      // of a selected Dose division argument. A caller-declared Route
      // remains an independent registered reading.
      if (span === 1 && !customCode && dividedDoseCountAt(context, start)) continue;
      // A configured Action spelling can contain a stock Route cue.
      // Require its complete head to be available before excluding a
      // shorter stock reading. Keep independent configured Routes.
      if (options?.instructionActionMap) {
        const action = actionMatchAt(tokens, start, options);
        if (action && action.length >= span && action.definition !== getMedicationInstructionAction(action.definition.code) &&
            (action.length === 1 || !customCode && tokensAvailable(context, start, action.length))) continue;
      }
      const sign = lexicalSign({
        type: "route-sign",
        rule: "hpsg.lex.route",
        tokens: tokens.slice(start, end),
        synsem: {
          head: {
            route: {
              code: route.code,
              text: route.text,
              ...(span === 1 && !customCode && SITE_ANCHORS.has(normalized)
                ? { ambiguousAnchor: siteAnchorPosition(tokens[end]) } : {})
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
    if (exactEnd === undefined) {
      (context.clinicalCache.routeLookahead ??= new Map()).set(start, signs);
      // Readings are prefixes of the same token sequence, longest first.
      // Only an observed complete route can own internal positions.
      const span = signs[0]?.span;
      if (span && span.end > span.start + 1) {
        const interior = context.clinicalCache.routeInterior ??= new Set<number>();
        for (let i = span.start + 1; i < span.end; i++) interior.add(i);
      }
    }
    return signs;
  });
}

// The lexical rule publishes a complete longest-first bucket per start.
// Preserve the first eligible witness at each end and attachment class.
type Attachment = NonNullable<HpsgSynsem["head"]["route"]>["attachmentClass"];
const compounds = new WeakMap<readonly HpsgSign[], Map<Attachment, Map<number, HpsgSign>>>();

function compoundEnds(candidates: readonly HpsgSign[], attachment: Attachment) {
  let classes = compounds.get(candidates);
  if (!classes) {
    compounds.set(candidates, classes = new Map());
    for (const sign of candidates) {
      if (!sign.evidence[0].configuredRoute || sign.synsem.nonlocal?.scopeRequirements?.length) continue;
      const key = sign.synsem.head.route?.attachmentClass;
      let ends = classes.get(key);
      if (!ends) classes.set(key, ends = new Map());
      const last = sign.span.end - 1;
      if (!ends.has(last)) ends.set(last, sign);
    }
  }
  return classes.get(attachment);
}

/** A licensed compound can replace two adjacent lexical mentions of the same route. */
export function configuredRouteCoveringSplit(
  routes: ReadonlyMap<number, readonly HpsgSign[]>,
  left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource, scope: object = routes
): HpsgSign | undefined {
  const first = nativeSourceMeaning(left), second = nativeSourceMeaning(right);
  const route = ("procedure" in first ? first.procedure.head : first.head)?.route;
  const other = ("procedure" in second ? second.procedure.head : second.head)?.route;
  const boundary = right.span.start;
  if (!route || route.code !== other?.code || route.attachmentClass !== other.attachmentClass ||
      left.span.end !== boundary) return undefined;
  // Scope-sensitive alternatives must keep their own licensing and scores.
  if ("valence" in first && first.nonlocal?.scopeRequirements?.length ||
      "valence" in second && second.nonlocal?.scopeRequirements?.length) return undefined;
  // Each prefix selects one lexical bucket. Within it, prefer the
  // earliest suffix proof, then the original lexical order on ties.
  const prefixes = routeEndpoints(scope, left, true);
  if (!prefixes.size) return undefined;
  const suffixes = routeEndpoints(scope, right, false);
  if (!suffixes.size) return undefined;
  for (const start of prefixes.keys()) {
    const candidates = routes.get(start);
    if (!candidates) continue;
    const ends = compoundEnds(candidates, route.attachmentClass);
    if (!ends) continue;
    if (suffixes.size < ends.size) {
      for (const last of suffixes.keys()) {
        const match = ends.get(last);
        if (match) return match;
      }
      continue;
    }
    let best: HpsgSign | undefined, earliest = Infinity;
    for (const [last, sign] of ends) {
      const rank = suffixes.get(last);
      if (rank === undefined || rank >= earliest) continue;
      if (rank === 0) return sign;
      best = sign;
      earliest = rank;
    }
    if (best) return best;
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
    const resolved = resolveBodySiteLexemeMeaning(joinTokenText(tokens), context.options?.siteCodeMap, {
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
  const resolved = resolveBodySiteLexemeMeaning(siteText, context.options?.siteCodeMap, {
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

/** The selected dose can stop at an independently spelled Route.
 * A route inferred from anatomy does not supply a lexical boundary. */
export function explicitRouteEnd(
  context: HpsgClauseContext, start: number, compound: boolean, required?: RouteCode
): number | undefined {
  const token = context.tokens[start];
  if (!token) return undefined;
  const lead = normalizeTokenLower(token);
  const custom = context.options?.routeMap;
  if (!custom && !DEFAULT_ROUTE_PREFIXES[lead] && !getRouteMeaning(token)) return undefined;
  // A relation needs a second word of an actual route alias. Do not
  // consult Site providers early for an ordinary material preposition.
  if (compound) {
    if (start + 1 >= context.limit) return undefined;
    const phrase = lead + " " + normalizeTokenLower(context.tokens[start + 1]);
    if (!registeredRouteAlias(phrase, DEFAULT_ROUTE_PREFIXES) &&
        !(custom && registeredRouteAlias(phrase,
          context.clinicalCache.customRoutePrefixes ??= routeAliasPrefixes(custom)))) return undefined;
  }
  for (const sign of routeLexicalRule().match(context, start)) {
    if (compound && sign.tokens.length === 1 || required && sign.synsem.head.route?.code !== required) continue;
    if (!ROUTE_SITE_PREPOSITIONS.has(lead) || sign.evidence[0].configuredRoute ||
        registeredRouteAlias(sign.tokens.map(normalizeTokenLower).join(" "), DEFAULT_ROUTE_SYNONYMS))
      return sign.span.end;
  }
  return undefined;
}

/** An action needs a route boundary. The chart selects its extent and value. */
export function hasGovernedRouteAt(tokens: readonly Token[], start: number, options?: ParseOptions): boolean {
  const first = tokens[start];
  if (!first) return false;
  let phrase = normalizeTokenLower(first);
  if (!ROUTE_GOVERNORS.has(phrase)) return false;
  const end = Math.min(tokens.length, start + 24);
  const customRoutes = options?.routeMap;
  for (let index = start + 1; index < end; index++) {
    const part = normalizeTokenLower(tokens[index]);
    if (isPunctuation(part)) return false;
    phrase += " " + part;
    const normalized = phrase.replace(/\s+/g, " ").trim();
    if ((customRoutes && registeredRouteAlias(normalized, customRoutes)) ||
        stockRouteAlias(normalized, tokens[index])) return true;
  }
  return false;
}

function medicationObjectFiller(tokens: Token[]): HpsgSign {
  return lexicalSign({
    type: "connector-sign",
    rule: "hpsg.lex.filler.medicationObject",
    tokens, synsem: emptySynsem(), score: 0
  });
}

/** The article selects a registered medication noun. Only the measured
 * nominal construction requests this complete dependent, never a free article. */
export function determinedMedicationFiller(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const tokens = tokensAvailable(context, start, 2);
  return tokens && EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(tokens[0])) &&
    MEDICATION_OBJECT_FILLERS.has(normalizeTokenLower(tokens[1]))
    ? medicationObjectFiller(tokens) : undefined;
}

export function fillerLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.filler.medicationObject", (context, start) => {
    const token = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!token) return [];
    const lower = normalizeTokenLower(token);
    const next = context.tokens[start + 1];
    const externalProductModifier = PRODUCT_EXTERNAL_MODIFIERS.has(lower) && next &&
      Boolean(productRouteHint(normalizeTokenLower(next)));
    if (!MEDICATION_OBJECT_FILLERS.has(lower) && !externalProductModifier) {
      return [];
    }
    return [medicationObjectFiller([token])];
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
      if (!tokens || isPunctuation(normalizeTokenLower(tokens[0])) ||
          isPunctuation(normalizeTokenLower(tokens[tokens.length - 1]))) {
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
      // A replacement nominal keeps its qualifier on the Object.
      // Only the product head supplies the Route, so it cannot discharge
      // the whole coextensive argument when the method combines with it.
      let productHead: Token | undefined;
      const modifier = INSTRUCTION_NOMINAL_ARTICLES.has(parts[0]) ? 1 : 0;
      if (!productStart && start > 0 && parts.length === tokens.length && parts.length === modifier + 2 &&
          !DOSE_NUMBER_WORDS.has(parts[modifier]) && tokens[modifier].kind === LexKind.Word) {
        const product = productRouteHint(parts[modifier + 1]);
        if (product === RouteCode["Topical route"] || product === RouteCode["Transdermal route"]) {
          const prior = context.tokens[start - 1];
          const action = selectedActionValenceAt(context, prior.sourceStart, prior.sourceEnd);
          const object = action?.frame.args[0];
          if (action?.definition?.applicationVerb && action.frame.polarity !== AdvicePolarity.Negate &&
              object?.role === AdviceArgumentRole.Object && !object.relation &&
              (!hasAdviceArgumentFacts(object) || object.components?.some(component => component.role === "head")) &&
              object.span?.start === tokens[0].sourceStart && object.span.end === tokens[modifier + 1].sourceEnd &&
              getInstructionActionLocaleAdapter(inferMedicationLocale(object.text)).hasContrastiveNominal?.(object.text)) {
            productStart = modifier + 1;
            productHead = tokens[productStart];
          }
        }
      }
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
        !context.state.consumed.has(previous.index)
        ? resolveMedicationAdministrationMethod(previousVerb, context.options) : undefined;
      const method = methodDefinition && previousVerb
        ? productMethodRealization(previousVerb, productPhrase) : undefined;
      const support = method ? selectedActionValenceAt(context, previous.sourceStart, previous.sourceEnd) : undefined;
      const selectedAction = support?.frame.span.start === previous?.sourceStart &&
        support?.definition?.code === methodDefinition?.code ? support?.frame : undefined;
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
              route: { code: route, text: ROUTE_TEXT[route], productFormKey: productPhrase,
                sourceRange: productHead && { start: productHead.sourceStart, end: productHead.sourceEnd } },
              method: method && previousVerb
                ? {
                  verb: previousVerb,
                  sourceRange: { start: previous.sourceStart, end: tokens[tokens.length - 1].sourceEnd },
                  headClass: "administration",
                  productFormKey: productPhrase,
                  ...(selectedAction ? { actionOwner: selectedAction } : {}),
                  lexicalHeadLength: tokens.length + 1,
                  text: method.text,
                  textElement: method.textElement,
                  coding: cloneMethodCoding(methodDefinition?.administrationMethod)
                }
                : undefined
            },
            // A source-device/product PP is not merely a route hint. Keep
            // its source-backed qualifier in the existing patient direction
            // feature so strict FHIR and human realization cannot erase it.
            valence: {
              ...(selectedAction ? { instructionActions: [selectedAction] } : {}),
              ...(previous && PRODUCT_SOURCE_PREPOSITIONS.has(normalizeTokenLower(previous))
                ? { patientInstruction: { text: joinTokenText([previous, ...tokens]) } } : {})
            },
            cont: { clauseKind: "administration" }
          },
          score: 9 + span + (method ? 14 : 0)
        })
      );
    }
    for (let i = 0; i < signs.length; i++)
      signs[i] = publishLexicalWithholdingDaughters(context, signs[i]);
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
  const candidates = compoundDoseUnitsForHead(lower);
  if (!candidates) return undefined;
  const MAX_SITE_CONTEXT_TOKENS = 3;
  const hasSiteMeaning = (lowerValue: string | undefined): boolean => Boolean(
    lowerValue &&
    (
      DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(lowerValue)] ||
      resolveBodySiteLexemeMeaning(lowerValue, context.options?.siteCodeMap, {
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
  for (const compound of candidates) {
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
    const noun = doseUnitIndexAfter(context, start);
    if (noun === undefined) return undefined;
    const nested = unitAfter(context, noun);
    return nested ? { unit: nested.unit, tokens: context.tokens.slice(start, noun + nested.tokens.length) } : undefined;
  }
  const compound = matchCompoundDoseUnit(context, start, lower);
  if (compound) {
    return compound;
  }
  const direct = normalizeUnit(lower, context.options);
  if (direct) {
    const dot = (quantityTokenAvailable(context, start + 1) ? context.tokens[start + 1] : undefined);
    return { unit: direct, tokens: dot && dottedDoseUnitAt(context.tokens, start) ? [token, dot] : [token] };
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
      POSTNUMERAL_DOSE_MODIFIERS.has(normalizeTokenLower(afterQuantity))) {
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
    return directDoseUnitAfter({ tokens, options, limit }, qualified.numericIndex + 1)?.end;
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
      POSTNUMERAL_DOSE_MODIFIERS.has(normalizeTokenLower(tokens[cursor]))) cursor++;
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
  return directDoseUnitAfter({ tokens, options, limit }, cursor)?.end;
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


export function perTargetCountDoseRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.dose.perTargetCount", (context, start) => {
    const valueToken = context.tokens[start];
    const countToken = context.tokens[start + 1];
    if (
      !valueToken || valueToken.kind !== LexKind.Number || valueToken.value === undefined ||
      !countToken || context.state.consumed.has(valueToken.index) || context.state.consumed.has(countToken.index) ||
      normalizeTokenLower(countToken) !== "times"
    ) return [];
    const siteToken = context.tokens[start - 1];
    if (!siteToken) return [];
    const site = resolveBodySiteLexemeMeaning(siteToken.original, context.options?.siteCodeMap, {
      bodySiteContext: context.options?.context?.bodySiteContext
    }, true);
    const definition = site?.definition;
    if (!definition?.perTargetText && !definition?.perTargetI18n) return [];
    const unit = definition.routeHint ? DEFAULT_UNIT_BY_ROUTE[definition.routeHint] : undefined;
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
  const maximum = maximumConstituentAt(context, start);
  if (maximum?.kind === "quantity" || maximum?.period) return undefined;
  const { comparator, value, numericIndex, rawUnit } = qualified;
  const compactUnit = rawUnit ? normalizeUnit(rawUnit, context.options) : undefined;
  if (rawUnit && !compactUnit) return undefined;
  const unit = compactUnit ? undefined : unitAfter(context, numericIndex + 1);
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
  const tokens = tokensAvailable(context, start, numericIndex + 1 - start);
  if (!tokens) return undefined;
  const attached = unit ? [...tokens, ...unit.tokens] : tokens;
  // A medication occurrence noun can also be a comparative Dose. Keep
  // that reading for a selecting head, and record only the exact overlap
  // with the existing maximum. Other normalized units remain independent.
  const occurrenceMaximum = maximum?.kind === "occurrence" && maximum.occurrenceScope === "medication" &&
    maximum.headStart === start && maximum.count === value && maximum.tokens.length === attached.length &&
    unit?.unit === "dose";
  return lexicalSign({
    type: "dose-sign",
    rule: "hpsg.lex.dose.comparativeQuantity",
    tokens: attached,
    synsem: {
      head: { dose: { value, unit: compactUnit ?? unit?.unit, comparator,
        ...(occurrenceMaximum ? { occurrenceMaximum: true as const } : {}) } },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    score: 19 + attached.length
  });
}

/** Bind an admitted nominal daughter to the exact selected action argument.
 * Quantitative constructions with their own partition/rate semantics retain
 * their existing representation instead of being replaced by a scalar. */
export function selectedDoseArgumentBinding(
  context: HpsgClauseContext, dose: HpsgDoseFeature | undefined, sourceStart: number, sourceEnd: number,
  sourceTokenStart?: number, selectedHead?: ActionValenceSelection
): HpsgDoseFeature | undefined {
  const quantity = dose?.clinicalQuantity;
  if (!dose || dose.actionBinding || dose.attachmentClass === "procedure" ||
      quantity && (quantity.representation !== "dose" || quantity.status !== "resolved" ||
        quantity.dailyTotal || !dose.unit || dose.value === undefined && !dose.range) ||
      dose.divisionCount !== undefined) return dose;
  let action = selectedHead ?? selectedActionValenceAt(context, sourceStart, sourceEnd);
  // A measured Object or preparation Amount ends at its unit. The numeric
  // daughter may also consume that unit's registered abbreviation period.
  if ((action?.definition?.argumentParserConfig?.medicationConditionEffect ||
       action?.dose?.actionBinding?.preparation && action.frame.span.end > sourceEnd &&
       action.dose.actionBinding.argument.span?.end === sourceEnd - 1) && dose.unit &&
      sourceTokenStart !== undefined && context.state.input[sourceEnd - 1] === ".") {
    const end = medicationAmountAt(context, sourceTokenStart)?.end;
    // Preserve an exact argument, including a unit period it already
    // owns. Shorten only for a daughter that actually ends at the unit.
    if (end && context.tokens[end]?.sourceEnd === sourceEnd && dottedDoseUnitAt(context.tokens, end - 1) === dose.unit &&
        action.complements.some(candidate => candidate.span?.start === sourceStart &&
          candidate.span.end === context.tokens[end - 1].sourceEnd))
      sourceEnd = context.tokens[end - 1].sourceEnd;
  }
  let unfilledHead = false;
  // The numeric grammar can supply a unitless Amount even when the lexical
  // action reader ended at the following cadence. Its adjacent lexical head
  // supplies an open argument; the chart must still select that same head.
  if (!action && !dose.unit && sourceTokenStart !== undefined && sourceTokenStart > 0) {
    const previous = context.tokens[sourceTokenStart - 1];
    const candidate = previous && selectedActionValenceAt(context, previous.sourceStart, previous.sourceEnd);
    if (candidate && candidate.frame.span.end === previous.sourceEnd && !candidate.frame.args.length) {
      action = candidate;
      unfilledHead = true;
    }
  }
  const complement = action?.complements.find(candidate =>
    candidate.argument.role === AdviceArgumentRole.Amount &&
    candidate.argument.quantity && candidate.span?.start === sourceStart && candidate.span.end === sourceEnd);
  if (!action) {
    // A selected preceding phase licenses only the omitted form. This numeric
    // daughter still owns its authored value; the ordinary Amount/cadence
    // mother must select it rather than reinterpret a completed frequency.
    const antecedent = context.inheritedAdministration;
    const unit = antecedent && antecedent !== true ? antecedent.dose?.unit : undefined;
    return unit && !dose.unit && (dose.value !== undefined || dose.range)
      ? { ...dose, unit } : dose;
  }
  const binding = action.dose?.actionBinding;
  if (quantity) {
    // A resolved measurement can discharge the already selected Amount.
    // A lexical carrier with an opaque complement does not certify its
    // extent: the chart retains the independent quantity and must still
    // establish the boundaries of that complement.
    if (!complement || !binding || binding.argument !== complement.argument || binding.preparation) return dose;
    // A numeric leaf closes a directly selected Amount, not an intervening
    // Route, Site or other constituent. Keep separate daughters available
    // until the chart has consumed those features on the original head.
    const prior = sourceTokenStart === undefined ? undefined : context.tokens[sourceTokenStart - 1];
    const head = intrinsicActionDirective(action.frame)?.head;
    if (!prior || !head || prior.sourceEnd !== head.end) return dose;

    for (const argument of action.frame.args) {
      if ((argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
          !hasAdviceArgumentFacts({ ...argument, relation: undefined })) return dose;
    }
    const measured = complement.argument.quantity!;
    if (measured.unit !== dose.unit || measured.value !== dose.value || measured.comparator !== dose.comparator ||
        !equalStructuredValues(measured.range, dose.range)) return dose;
    return { ...dose, actionBinding: binding };
  }
  // A preparation's exact measured Theme already carries its lexical Dose
  // license. Its numeric daughter cannot also become an unrelated Amount.
  const preparedTheme = binding?.preparation === "theme" && binding.argument.role === AdviceArgumentRole.Theme &&
    binding.argument.span?.start === sourceStart && binding.argument.span.end === sourceEnd &&
    dose.value === action.dose?.value && dose.unit === action.dose?.unit &&
    dose.comparator === action.dose?.comparator && equalStructuredValues(dose.range, action.dose?.range);
  if (preparedTheme) return { ...dose, attachmentClass: action.dose!.attachmentClass, actionBinding: binding };
  if (complement && binding?.argument === complement.argument) {
    if (!dose.unit && previousTimeOfAmount(binding.argument)) context.clinicalCache.scalarTimeReference = true;
    // The numeric realization of a dependent administration inherits its
    // local license. A preparation's Amount instead remains available to
    // the prepared-use binder, which selects its consuming administration.
    if (!binding.preparation && action.dose?.attachmentClass === "procedure")
      return { ...dose, attachmentClass: action.dose.attachmentClass, actionBinding: binding };
    return { ...dose, actionBinding: binding };
  }
  // A withholding head can select a measured Object instead of an Amount.
  // That occurrence still needs its own head. An adjacent schedule fragment
  // cannot borrow the measure as a new positive prescription.
  if (!binding && action.attachmentClass === "procedure" && dose.unit &&
      action.definition?.argumentParserConfig?.medicationConditionEffect &&
      action.frame.polarity !== AdvicePolarity.Negate) {
    for (const target of action.complements) {
      if (target.argument.role === AdviceArgumentRole.Object && !target.argument.relation &&
          target.span?.start === sourceStart && target.span.end === sourceEnd)
        return { ...dose, attachmentClass: "procedure",
          actionBinding: { frame: action.frame, argument: target.argument } };
    }
  }
  // This actual Amount belongs to a procedure without an administration
  // dose license. Retain its selected quantity locally instead of admitting
  // the independent numeric reading as a medication dose.
  if (complement && !binding && action.attachmentClass === "procedure")
    return { ...dose, attachmentClass: "procedure",
      actionBinding: { frame: action.frame, argument: complement.argument } };
  // A declared dose head or caller's exact primary method can accept this
  // actual quantity without a unit. Defaults remain the separate unit owner;
  // no registered material or independently owned noun is replaced.
  if ((!action.definition?.primaryAdministrationHead && !action.definition?.definesDose) ||
      !action.definition.administrationMethod || action.attachmentClass !== "administration" ||
      dose.value === undefined && !dose.range) return dose;
  const nominal = action.complements.find(candidate => candidate.span?.start === sourceStart &&
    candidate.span.end === sourceEnd &&
    (candidate.argument.role === AdviceArgumentRole.Object || candidate.argument.role === AdviceArgumentRole.Theme) &&
    !candidate.argument.conceptId && !candidate.argument.coding && !candidate.argument.codings?.length &&
    !candidate.argument.components?.length && !candidate.argument.relation);
  if (!nominal && !unfilledHead) return dose;
  const argument: AdviceArgument = {
    ...(nominal?.argument ?? { text: context.state.input.slice(sourceStart, sourceEnd),
      span: { start: sourceStart, end: sourceEnd } }),
    role: AdviceArgumentRole.Amount, normalized: dose.unit ?? nominal?.argument.normalized,
    quantity: { value: dose.value, range: dose.range, unit: dose.unit,
      ...(dose.comparator ? { comparator: dose.comparator } : {}) }
  };
  return { ...dose, actionBinding: { frame: action.frame, argument } };
}

/** This optional compound is a lexical Amount/Time construction in the main chart. */
export function mealPatternLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return { id: "hpsg.lex.dose.meal-pattern", type: "utterance-phrase", match(context, start) {
    if (!context.options?.enableMealDashSyntax) return [];
    const tokens = tokensAvailable(context, start, 1), token = tokens?.[0];
    if (!token || sourceRangeOverlapsContextDate(context, token.sourceStart, token.sourceEnd)) return [];
    const values = mealPatternValues(token.original);
    if (!values) return [];
    const unit = unitAfter(context, start + 1);
    const sign = mealPatternSign(context, unit ? [token, ...unit.tokens] : [token], values, unit?.unit);
    return sign ? [sign] : [];
  } };
}

function matchDoseNominalPrefix(
  context: HpsgClauseContext,
  start: number,
  nominalPrefixes: readonly (readonly string[])[],
  distributive: boolean
): HpsgSign[] | undefined {
  for (const prefix of nominalPrefixes) {
    if (!prefix.every((part, index) => context.tokens[start + index] &&
        normalizeTokenLower(context.tokens[start + index]) === part)) continue;
    const prefixTokens = tokensAvailable(context, start, prefix.length);
    if (!prefixTokens) return [];
    const marker = lexicalSign({ type: "connector-sign",
      rule: distributive ? "hpsg.lex.dose.perTargetNominal" : "hpsg.lex.dose.totalNominal",
      tokens: prefixTokens, synsem: emptySynsem(), score: prefix.length });
    const signs: HpsgSign[] = [];
    for (const amount of doseLexicalRule().match(context, start + prefix.length)) {
      if (!amount.synsem.head.dose || marker.span.end !== amount.span.start) continue;
      const range = rangeFromTokens(amount.tokens);
      if (!range) continue;
      const selectedDose = selectedDoseArgumentBinding(context, amount.synsem.head.dose, range.start, range.end, amount.span.start);
      const dose = distributive && selectedDose
        ? { ...selectedDose, allocation: "per-target" as const } : selectedDose;
      const synsem = { ...amount.synsem, head: { ...amount.synsem.head, dose } };
      const daughter = { ...amount, synsem, fs: signFeatureStructure(amount.type, synsem) };
      const nominal = combineSigns(marker, daughter, context.deps,
        distributive ? "hpsg.cx.dose.per-target-nominal" : "hpsg.cx.dose.total-nominal");
      if (nominal) signs.push(nominal);
    }
    return signs;
  }
  return undefined;
}

function matchDoseQualitative(
  context: HpsgClauseContext,
  token: Token,
  following: Token
): HpsgSign[] {
  const phrase = joinTokenText([token, following]);
  const source = rangeFromTokens([token, following]);
  // The existing structural advice matcher already licenses certain
  // qualitative amount styles (e.g. topical thin-film application).
  // Preserve that SNOMED-coded meaning rather than demoting it to
  // uncoded free text. Unrecognized shapes remain editable directions:
  // a thin ribbon is NOT an invented one-centimetre ribbon.
  const selected = source && selectedActionValenceAt(context, source.start, source.end);
  // The selected Manner already owns its complete source, including any
  // determiner. Its lexical daughter supplies the direction. An overlapping
  // bare modifier + unit would duplicate it as an unrelated patient fragment.
  if (source && selected?.attachmentClass === "administration" && selected.definition?.applicationVerb &&
      selected.frame.polarity !== AdvicePolarity.Negate && !selected.frame.modality &&
      selected.complements.some(value => value.argument.role === AdviceArgumentRole.Manner &&
        value.argument.conceptId && value.argument.coding?.code && value.span &&
        value.span.start <= source.start && value.span.end === source.end)) return [];
  const argument = selected?.complements.find(complement =>
    complement.span?.start === source?.start && complement.span?.end === source?.end)?.argument;
  const matched = selectNativeAdditionalInstruction(phrase, selected && argument
    ? [{ ...selected.frame, args: [argument], sourceText: phrase, span: source! }] : []);
  const coded = matched.coding?.code ? { ...matched, attachment: "administration" as const } : undefined;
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

function matchDoseRangeOrWordForm(
  context: HpsgClauseContext,
  start: number,
  tokens: Token[],
  token: Token,
  lower: string,
  numerator: number | undefined,
  wordFraction: number | undefined,
  amount: ReturnType<typeof medicationAmountAt>,
  denominatorToken: Token | undefined,
  denominator: number | undefined,
  rangedNumber: ReturnType<typeof doseRangeNumberAt>,
  millionValue: number | undefined
): HpsgSign[] | undefined {
  if (amount?.range && amount.unit) {
    const terminalDot = tokensAvailable(context, amount.end, 1)?.[0];
    const rangeEnd = terminalDot && dottedDoseUnitAt(context.tokens, amount.end - 1) ? amount.end + 1 : amount.end;
    const rangeTokens = context.tokens.slice(start, rangeEnd);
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
  if (numerator !== undefined && denominatorToken && denominator !== undefined) {
    const fraction = numerator * denominator;
    const scaled = millionDoseNumberAt(context.tokens, start + 1, context.limit, fraction);
    const numericEnd = scaled ? scaled.numericIndex + 1 : start + 2;
    const unit = unitAfter(context, numericEnd);
    if (!unit && quantityTokenAvailable(context, numericEnd) &&
        DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(context.tokens[numericEnd]))) return [];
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
    const separated = rangedNumber.numericIndex !== start;
    const counted = !unit && countedStrengthPresentation(context, start, rangedNumber.range,
      rangedNumber.numericIndex + 1);
    if (counted && separated) return [counted];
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
      if (counted) signs.push(counted);
      return signs;
    }
  }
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
    // An article or partitive opens the nominal complement of the
    // fraction. The bare fraction cannot stand for a medication while
    // that complement is unresolved. A registered unit still closes it.
    if (!unit && denominatorToken && quantityTokenAvailable(context, start + 1) &&
        DOSE_UNIT_CONNECTORS.has(normalizeTokenLower(denominatorToken))) return [];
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
    if (!unit) {
      const modifier = context.tokens[start + 1];
      const modifierLower = modifier && !context.state.consumed.has(modifier.index)
        ? normalizeTokenLower(modifier) : undefined;
      const previous = context.tokens[start - 1];
      // A coordinated cardinal can select a distinct Time without
      // repeating the medication unit. The left amount licenses a
      // candidate only. Its actual unit is inherited at composition.
      if (previous && modifierLower && !INSTRUCTION_NOMINAL_ARTICLES.has(lower) &&
          quantityTokenAvailable(context, start - 1)) {
        const link = normalizeTokenLower(previous);
        if ((coordinationConnectorKind(link) === "conjunction" || LIST_SEPARATORS.has(link)) &&
            hasPrecedingMedicationAmount(context, start - 1)) {
          // A frequency cue or an elapsed interval alone cannot finish
          // this dependency. Require a Clock or an actual Event reading.
          const time = start + 1;
          const clock = CLOCK_LEAD_TOKENS.has(modifierLower) ? time + 1 : time;
          if (EVENT_TIMING_TOKENS[modifierLower] ||
              parseClockAt(context.tokens, clock, context.limit, context.state.consumed) ||
              eventTimingPhraseRule().match(context, time).some(sign => sign.synsem.head.schedule?.when?.length))
            return [lexicalSign({
              type: "dose-sign", rule: "hpsg.lex.dose.cardinalTimeEllipsis",
              tokens, synsem: { head: { dose: { value: numerator } },
                valence: {}, cont: { clauseKind: "administration" } }, score: 3
            })];
        }
      }
      if (previous &&
          isMedicationAdministrationMethod(normalizeTokenLower(previous), context.options) &&
          modifierLower && SITE_ANCHORS.has(modifierLower)) {
        // A counted ellipsis ("put one in the other eye") supplies a REAL
        // cardinal, but no new unit. The ordinary typed antecedent/carry
        // supplies the unit when one exists; no tablet/drop is fabricated.
        for (let length = 1; length <= 4 && start + 2 + length <= context.limit; length++) {
          const siteTokens = tokensAvailable(context, start + 2, length);
          if (!siteTokens) break;
          const site = resolveBodySiteLexemeMeaning(joinTokenText(siteTokens), context.options?.siteCodeMap, {
            bodySiteContext: context.options?.context?.bodySiteContext
          }, true);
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
  return undefined;
}

export function doseLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  const match: HpsgLexicalRule<HpsgClauseContext>["match"] = (context, start) => {
    const tokens = tokensAvailable(context, start, 1);
    const token = tokens?.[0];
    if (!tokens || !token) {
      return [];
    }
    if (context.clinicalCache.quantityTokenIndices?.has(token.index) ||
        context.clinicalCache.unlicensedRateTokenIndices?.has(token.index)) return [];
    if (token.kind === LexKind.Number && measuredPeriodOrdinal(context, start)) return [];
    if (coordinatedTimedDuration(context, start)) return [];
    const unresolvedEnd = unresolvedTimedMeasureEnd(context, start);
    if (token.invalidFraction || unresolvedEnd !== undefined) {
      const nominal = unresolvedEnd === undefined ? tokens : context.tokens.slice(start, unresolvedEnd);
      const text = context.state.input.slice(token.sourceStart, nominal[nominal.length - 1].sourceEnd);
      return [lexicalSign({
        type: "dose-sign", lexicalCategory: "dose", tokens: nominal,
        rule: token.invalidFraction ? "hpsg.lex.dose.invalidFraction" : "hpsg.lex.dose.unregisteredUnit",
        synsem: { head: { dose: { unresolvedAmount: token.invalidFraction ? "invalid-fraction" : "unknown-unit" } },
          valence: { instructions: [{ text, attachment: "administration" }] },
          cont: { clauseKind: "administration" } }
      })];
    }
    const distributivePrefixes = DOSE_PER_TARGET_NOMINAL_PREFIXES.get(normalizeTokenLower(token));
    const nominalPrefixes = distributivePrefixes ?? DOSE_TOTAL_NOMINAL_PREFIXES.get(normalizeTokenLower(token));
    if (nominalPrefixes) {
      const matched = matchDoseNominalPrefix(context, start, nominalPrefixes, Boolean(distributivePrefixes));
      if (matched) return matched;
    }
    const supplementalDose = supplementalDoseAfter(context, start);
    if (supplementalDose) return [supplementalDose];
    if (quantityHasSupplementalPrefix(context.tokens, start)) return [];
    const lower = normalizeTokenLower(token);
    if (isClockDoseContext(context, start, lower)) {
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
    if (DOSE_COMPARATOR_PREFIXES.has(lower) ||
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
      return matchDoseQualitative(context, token, following);
    }
    const percentBodyAreaDose = percentBodyAreaDoseAfter(context, start, lower);
    if (percentBodyAreaDose) {
      return percentBodyAreaDose;
    }
    const amount = medicationAmountAt(context, start);
    // The article owns a numeric proper fraction exactly as it owns a spelled
    // one: "a 1/2 tablet". The next numeral's own amount supplies the unit.
    const fractionToken = DOSE_FRACTION_ARTICLES.has(lower) ? context.tokens[start + 1] : undefined;
    if (fractionToken?.kind === LexKind.Number && fractionToken.value !== undefined &&
        fractionToken.value > 0 && fractionToken.value < 1) {
      const fraction = medicationAmountAt(context, start + 1);
      // This sign selects one scalar. An authored range retains both endpoints.
      const members = fraction?.unit && !fraction.range
        ? tokensAvailable(context, start, fraction.end - start) : undefined;
      if (members) return [lexicalSign({
        type: "dose-sign", rule: "hpsg.lex.dose.articleFraction", tokens: members,
        synsem: { head: { dose: { value: fractionToken.value, unit: fraction!.unit } },
          valence: {}, cont: { clauseKind: "administration" } },
        score: 10 + members.length
      })];
    }
    const numerator = doseNumeratorValue(token, lower);
    // A closed interval already selects this cardinal with its time
    // unit. It cannot independently supply a unitless medication Amount.
    if (!amount && start > 0 && (numerator !== undefined || token.kind === LexKind.NumberRange) &&
        EVERY_INTERVAL_TOKENS.has(normalizeTokenLower(context.tokens[start - 1])) &&
        (closedCadenceNominalEnd(context, start - 1) ?? start) > start + 1) return [];
    const denominatorToken = context.tokens[start + 1];
    const denominatorLower = denominatorToken && !context.state.consumed.has(denominatorToken.index)
      ? normalizeTokenLower(denominatorToken)
      : undefined;
    const denominator = denominatorLower
      ? DOSE_FRACTION_DENOMINATOR_WORDS.get(denominatorLower)
      : undefined;
    const rangedNumber = doseRangeNumberAt(context.tokens, start, context.limit);
    const wordFraction = numerator === undefined ? DOSE_FRACTION_WORDS.get(lower) : undefined;
    // A fraction selects one counted presentation. Its partitive and
    // determiner can precede the product strength that modifies the unit.
    if (!rangedNumber && (wordFraction !== undefined || numerator !== undefined &&
        (denominator !== undefined || numerator > 0 && numerator < 1 && denominatorLower && DOSE_UNIT_CONNECTORS.has(denominatorLower) ||
          denominatorLower && DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(denominatorLower)))) {
      const count = plainClinicalNumberAt(context, start, numerator ?? wordFraction);
      if (count) {
        const end = count.numericIndex + 1;
        const first = count.mixed ? end : doseUnitIndexAfter(context, end) ?? end;
        const product = countedStrengthPresentation(context, start, count.value, first);
        if (product) {
          // A determiner of the same form cannot supply a second dose.
          const owned = context.clinicalCache.quantityTokenIndices ??= new Set<number>();
          for (let i = start + 1; i < first; ++i) owned.add(context.tokens[i].index);
          return [product];
        }
      }
    }
    // A complete signed Duration owns its numeral. An omitted-Unit
    // Amount cannot consume only the number in that lexical daughter.
    // Registered medication units and ambiguous dayparts still have
    // their own dose readings.
    if (!amount && (numerator !== undefined || wordFraction !== undefined) && start > 0) {
      const elapsed = clinicalDurationAt(context, start, true);
      if (elapsed && elapsed.end > start + 1 && !EVENT_TIMING_TOKENS[elapsed.unitSurface!]) return [];
    }
    const lexicalWord = token.canonical ?? token.lower;
    const millionValue = compactMillionDoseNumber(lexicalWord.startsWith(".")
      ? lexicalWord.replace(/\.+$/gu, "") : lower);
    const hasSpecialModifier = numerator !== undefined && Boolean(
      denominatorLower && (
        MILLION_DOSE_MULTIPLIER_TOKENS.has(denominatorLower) ||
        DEFAULT_ROUTE_SYNONYMS[denominatorLower] ||
        denominatorToken && getRouteMeaning(denominatorToken)
      )
    );
    if (amount?.range && amount.unit ||
        numerator !== undefined && denominatorToken && denominator !== undefined ||
        rangedNumber ||
        millionValue !== undefined ||
        wordFraction !== undefined ||
        hasSpecialModifier ||
        numerator !== undefined && token.kind !== LexKind.Number) {
      const special = matchDoseRangeOrWordForm(
        context, start, tokens, token, lower, numerator, wordFraction,
        amount, denominatorToken, denominator, rangedNumber, millionValue
      );
      if (special) return special;
    }
    if (numerator !== undefined && token.kind !== LexKind.Number) {
      const counted = countedStrengthPresentation(context, start, numerator);
      if (counted) return [counted];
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
    // A complete mixed duration owns its whole number; it cannot also be an
    // omitted-unit dose beside a smaller offset starting at the fraction.
    if (!unit && nextLower && DOSE_ADDITIVE_QUANTITY_CONNECTORS.has(nextLower) &&
        eventOffsetQuantityAt(context, start)) return [];
    return [
      lexicalSign({
        type: "dose-sign",
        rule: "hpsg.lex.dose.numeric",
        tokens: unit ? [...tokens, ...unit.tokens] : tokens,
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
  };
  return lexicalRule("hpsg.lex.dose", (context, start) => {
    if (courseTotalAmountAt(context, start)) return [];
    const signs = match(context, start);
    let alternatives: HpsgSign[] | undefined;
    for (const sign of signs) {
      const dose = sign.synsem.head.dose;
      if (sign.type === "dose-sign" && dose?.value && !dose.unit && !dose.actionBinding &&
          sign.span.end === start + 1 && context.tokens[start].kind === LexKind.Number) {
        const counted = countedStrengthPresentation(context, start, dose.value);
        if (counted) (alternatives ??= signs.slice()).push(counted);
      }
      if (sign.type === "dose-sign" && dose?.unit) {
        const product = presentationWithStrength(context, sign);
        if (product) {
          (alternatives ??= signs.slice()).push(product);
          // The parenthesized strength selects this complete product
          // unit. Its own period cannot introduce another dose.
          if (context.tokens[sign.span.end].parenthesis) continue;
        }
      }
      if (sign.type !== "dose-sign" || !dose?.unit || dose.actionBinding ||
          sign.tokens[sign.tokens.length - 1]?.original !== "." ||
          dottedDoseUnitAt(context.tokens, sign.span.end - 2) !== dose.unit) continue;
      // A Route selected immediately after a complete dotted Amount
      // continues that Method. The unit period cannot also separate
      // this same Method from its Route.
      const end = sign.tokens[sign.tokens.length - 1].sourceEnd;
      const bound = selectedDoseArgumentBinding(context, dose, sign.tokens[0].sourceStart, end, start)?.actionBinding;
      if (bound && !bound.preparation && bound.argument.span?.end === end &&
          explicitRouteEnd(context, sign.span.end, false) !== undefined) continue;
      // A registered unit can end before its following period. Preserve both
      // intrinsic readings; the actual Time or independent clause daughter
      // determines whether the period belongs to the abbreviation or the link.
      (alternatives ??= signs.slice()).push(lexicalSign({
        type: sign.type, rule: "hpsg.lex.dose.unit-before-period",
        tokens: sign.tokens.slice(0, -1), score: sign.score, warnings: sign.warnings,
        synsem: { ...sign.synsem, head: { ...sign.synsem.head }, valence: { ...sign.synsem.valence } }
      }));
    }
    const lookahead = context.clinicalCache.quantityLookahead;
    if (alternatives && lookahead?.get(start) === signs) lookahead.set(start, alternatives);
    return alternatives ?? signs;
  });
}

function isClockDoseContext(
  context: HpsgClauseContext, start: number, lower: string, comparative = false
): boolean {
  // Qualified and plain numeric candidates share the same clock ownership;
  // an explicitly authored amount unit retains its quantity interpretation.
  const lead = context.tokens[start - 1], meridiem = context.tokens[start + 1];
  const leadLower = lead ? normalizeTokenLower(lead) : "";
  if (context.tokens[start]?.kind === LexKind.Number &&
      (pendingClockRange(context, start) || pendingClockEndpoint(context, start))) return true;
  // After an actual coordinated Clock, the same ambiguous scalar/daypart
  // that cannot license an elliptical Amount on the Action cannot acquire
  // one through the standalone numeric production either.
  if (start > 1 && context.tokens[start]?.kind === LexKind.Number && isClockListSeparator(leadLower) &&
      !unitAfter(context, start + 1) && clockOperandEndsAt(context.tokens, start - 1, context.state.consumed) &&
      governedScalarTime(context.tokens, start, context.limit, context.state.input, context.options) === "possible-clock") return true;
  const comparator = comparative || lead &&
    (DOSE_COMPARATOR_PREFIXES.has(leadLower) || DOSE_COMPARATOR_SYMBOLS[leadLower]);
  if (comparator && (isClockLikeLower(lower) ||
      meridiem && isAmPmLower(normalizeTokenLower(meridiem))) &&
      !unitAfter(context, start + 1) && parseClockToken(context.tokens[start], meridiem)) return true;
  // A complete relative Clock, or either complete operand of an
  // absolute interval, owns its hour. An explicit dose unit remains
  // independent. A relative governor has its own clock construction.
  if (meridiem && (meridiem.clockSuffixLength || isAmPmLower(normalizeTokenLower(meridiem)))) {
    const { tokens, limit, state } = context;
    const point = parseClockAt(tokens, start, limit, state.consumed);
    if (point) {
      // A complete Clock owns its numeral even without a leading "at".
      // An explicitly registered medication unit keeps its own reading.
      if (point.tokens.length > 1 && !unitAfter(context, start + 1)) {
        let available = true;
        for (const part of point.tokens) {
          if (context.clinicalCache.quantityTokenIndices?.has(part.index) ||
              context.clinicalCache.unlicensedRateTokenIndices?.has(part.index) || state.consumed.has(part.index)) {
            available = false;
            break;
          }
        }
        if (available) return true;
      }
      const relation = lead && resolveActionRelationSurface(leadLower);
      if (relation === AdviceRelation.Before || relation === AdviceRelation.After)
        return !unitAfter(context, start + 1);
      const interval = clockRangeAt(tokens, start, limit, state.consumed, point);
      if (interval && interval.right.tokens.every(part =>
          !context.clinicalCache.quantityTokenIndices?.has(part.index) &&
          !context.clinicalCache.unlicensedRateTokenIndices?.has(part.index) &&
          !state.consumed.has(part.index)) && !unitAfter(context, start + 1)) return true;
      if (lead && RANGE_CONNECTORS.has(leadLower) && !state.consumed.has(lead.index)) {
        const left = clockOperandStartBefore(tokens, start - 1, state.consumed);
        if (left !== undefined) {
          const governor = left && resolveActionRelationSurface(normalizeTokenLower(tokens[left - 1]));
          if (governor !== AdviceRelation.Before && governor !== AdviceRelation.After &&
              !unitAfter(context, start + 1)) return true;
        }
      }
    }
  }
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

// Index only declared multi-token connector forms. This is lexical schema data;
// no source occurrence or previously computed semantic result is retained.
const COORDINATION_PHRASES_BY_FIRST = new Map<string, Array<{
  parts: string[]; coordination: "conjunction" | "disjunction";
}>>();
for (const surface of ACTION_COORDINATION_CONNECTORS) {
  const parts = surface.split(/\s+/u);
  if (parts.length < 2) continue;
  const coordination = coordinationConnectorKind(surface);
  if (coordination === "unknown") continue;
  const entries = COORDINATION_PHRASES_BY_FIRST.get(parts[0]);
  const entry = { parts, coordination };
  if (entries) entries.push(entry);
  else COORDINATION_PHRASES_BY_FIRST.set(parts[0], [entry]);
}

/** A completed Clock and a new measured administration can flank a
 * range connector. The hour alone does not supply a medication unit.
 * An independently headed Amount keeps its own Method. */
export function measuredClockSeparator(context: HpsgClauseContext, index: number): boolean {
  const { tokens, limit } = context;
  if (index <= 0 || index + 1 >= limit) return false;
  const connector = normalizeTokenLower(tokens[index]);
  if (!RANGE_CONNECTORS.has(connector)) return false;
  if (CONNECTORS.has(connector)) return clockSeparatedMeasuredTimeStart(context, index) !== undefined;
  if (!clockOperandEndsAt(tokens, index, context.state.consumed)) return false;
  if (medicationAmountAt(context, index + 1)?.unit ||
      unresolvedTimedMeasureEnd(context, index + 1) !== undefined) return true;
  const head = actionMatchAt(tokens, index + 1, context.options, true, undefined, false, false, limit);
  return !!head && !!head.definition.administrationMethod?.code &&
    !!medicationAmountAt(context, index + 1 + head.length)?.unit;
}

const actionSupplementAdverbs = new Set(supplementalActionAdverbs);
const additiveCalendarMarkers = new WeakSet<HpsgSign>();
export function declaredAdditiveCalendarMarker(sign: HpsgSign): boolean {
  return additiveCalendarMarkers.has(sign);
}

/** An additive adjunct can qualify a separately headed prescription,
 * not a Time list, Amount arithmetic, or a signed procedural conjunct.
 * The Day nomination belongs to the same original measured operand. */
function selectedAdditiveCalendarAction(context: HpsgClauseContext, start: number): boolean {
  const { tokens, limit } = context;
  const boundary = (token: Token) => hardConditionDelimiter(token) &&
    (token.original === ";" || isSentenceBoundaryChar(context.state.input, token.sourceStart)) ||
    HARD_SEGMENT_BOUNDARY_TOKENS.has(normalizeTokenLower(token));
  const prior = tokens[start - 1];
  const priorDay = prior && LIST_SEPARATORS.has(normalizeTokenLower(prior)) ? tokens[start - 2] : prior;
  const dayEnd = priorDay === prior ? start : start - 1;
  let from = start + 1, localCalendar = false;
  const dayLead = tokens[from] && resolveActionRelationSurface(normalizeTokenLower(tokens[from]));
  const day = weekdayNominalPrefixAt(context, from + Number(dayLead === AdviceRelation.On));
  const leadsAction = !prior || boundary(prior) || coordinationConnectorKind(normalizeTokenLower(prior)) !== "unknown";
  if (leadsAction && day && !day.alternative && !day.pendingMember) {
    from = day.end;
    localCalendar = true;
  }
  if (!localCalendar && priorDay && getDayOfWeekMeaning(priorDay)?.length) {
    const prelude = tokens[dayEnd - 2] && resolveActionRelationSurface(normalizeTokenLower(tokens[dayEnd - 2]));
    const at = prelude === AdviceRelation.On ? dayEnd - 2 : dayEnd - 1;
    const edge = tokens[at - 1];
    if (!edge || boundary(edge))
      localCalendar = closedWeekdayAdjunct(context, at, dayEnd);
  }
  if (from >= limit) return false;
  const head = tokens[from];
  const action = selectedActionValenceAt(context, head.sourceStart, head.sourceEnd);
  const frame = action?.frame;
  const lexical = frame && intrinsicActionDirective(frame);
  if (!action?.dose?.unit || action.dose.unresolvedAmount || action.dose.defaulted ||
      !action.dose.actionBinding || action.dose.actionBinding.preparation || action.attachmentClass !== "administration" ||
      !frame || frame.polarity || frame.modality || lexical?.head.start !== head.sourceStart || frame.span.start < head.sourceStart) return false;
  if (localCalendar) return true;
  return leadsAction && frame.args.some(arg => {
    if (arg.role !== AdviceArgumentRole.Time || !arg.span) return false;
    const at = exactSourceTokenIndex(tokens, "starts", arg.span.start);
    const end = exactSourceTokenIndex(tokens, "ends", arg.span.end);
    return at >= 0 && end >= at && closedWeekdayAdjunct(context, at, end + 1);
  });
}

export function connectorLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  const eventPhraseRule = eventTimingPhraseRule();
  const siteRule = siteLexicalRule();
  return lexicalRule("hpsg.lex.connector", (context, start) => {
    const token = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
    if (!token) {
      return [];
    }
    const lower = normalizeTokenLower(token);
    // Registered articles retain nominal valence in the Event lexical rule.
    // An empty connector would let them mark an independent action program.
    if (INSTRUCTION_NOMINAL_ARTICLES.has(lower)) return [];
    // A complete registered negative prefix owns its head, including when its
    // unknown predicate is retained as opaque advice rather than a typed action.
    if (NEGATIVE_ACTION_DIRECTIVE_LEADS.has(lower) && ACTION_DIRECTIVE_PREFIXES.some(prefix =>
      prefix.polarity === AdvicePolarity.Negate && prefix.parts.length > 1 && prefix.parts[0] === lower &&
      prefix.parts.every((part, offset) => {
        const member = context.tokens[start + offset];
        return start + offset < context.limit && member && !context.state.consumed.has(member.index) &&
          normalizeTokenLower(member) === part;
      }))) return [];
    // A complete positive directive with a recognized preposed modifier owns
    // its prefix. An empty connector would discard that actual polarity and
    // let a shorter bare head inherit a preceding prohibition.
    if (POSITIVE_DIRECTIVE_MARKERS.has(lower)) {
      const action = selectedActionValenceAt(context, token.sourceStart, token.sourceEnd);
      const directive = action && intrinsicActionDirective(action.frame);
      if (action?.frame.span.start === token.sourceStart && directive?.explicit &&
          action.frame.polarity !== AdvicePolarity.Negate && directive.head.start > token.sourceEnd &&
          action.frame.args.some(argument =>
            (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Manner) &&
            !argument.relation && argument.span && token.sourceEnd <= argument.span.start &&
            argument.span.end <= directive.head.start)) return [];
    }
    // A declared clock lead is a governor, not an empty gap connector.
    // Its complete Clock/Event/locative construction owns the source token;
    // standalone bare clocks retain their independent lexical candidates.
    if (CLOCK_LEAD_TOKENS.has(lower)) return [];
    if (lower === "over" && overBelongsToTypedClinicalQuantity(context, start)) return [];
    if ((lower === AdviceRelation.In || CONNECTORS.has(lower) && eventOffsetQuantityAt(context, start)?.bound) &&
        isScheduleLead(context, start)) return [];
    // A complete typed Time constituent owns IN together with its Event.
    // Empty connector admission would also attach the bare Event, losing the
    // governor's source and multiplying equivalent morning/evening readings.
    if (lower === AdviceRelation.In && eventPhraseRule.match(context, start)
      .some(sign => Boolean(sign.synsem.head.schedule?.when?.length))) return [];
    const lexicalRelation = resolveActionRelationSurface(lower);
    // A registered Activity or meal/sleep Event closes BEFORE/AFTER through
    // the actual Event governor. A free relation marker would also attach to
    // the bare nominal as an independent command or bare meal schedule.
    if (lexicalRelation === AdviceRelation.Before || lexicalRelation === AdviceRelation.After) {
      // The quick check requires the same lexical relation head constructed by
      // eventConstituentLexicalRule. Other relation aliases retain the actual
      // phrase check and ordinary connector fallback.
      if (mealRelationFromToken(lower) === lexicalRelation &&
          quantityTokenAvailable(context, start + 1) &&
          !actionMatchAt(context.tokens, start + 1, context.options) &&
          relatedEventTimingExpression(eventExpressionPartsAt(context, start + 1).parts, lexicalRelation)) return [];
      if (eventPhraseRule.match(context, start).some(sign =>
            sign.synsem.cont.eventSelections?.some(selection => selection.daughters.length &&
              selection.daughters.every(daughter => daughter.relation === lexicalRelation &&
                daughter.nominal.kind === "activity" && daughter.nominal.temporalActivity &&
                daughter.nominal.argument?.role === AdviceArgumentRole.Activity)))) return [];
    }
    // A complete coded Site owns its locative governor. Keep the ordinary
    // connector fallback when the Site grammar has no such actual daughter.
    if (CONNECTORS.has(lower) && lexicalRelation && relationHasSemanticClass(lexicalRelation, "locative") &&
        siteRule.match(context, start).some(sign =>
          sign.synsem.valence.site?.locativeGovernor === lexicalRelation &&
          Boolean(sign.synsem.valence.site.coding?.code))) return [];
    const eventRelation = lexicalRelation && relationHasSemanticClass(lexicalRelation, "temporal")
      ? lexicalRelation : undefined;
    const compactList = COMPACT_LIST_SEPARATORS.has(lower);
    // A separator inside a compact list of written clocks belongs to that one
    // Time constituent. It never coordinates two utterance members.
    if (compactList && start > 0) {
      const left = clockOperandStartBefore(context.tokens, start, context.state.consumed);
      const right = parseClockAt(context.tokens, start + 1, context.limit, context.state.consumed);
      const written = (clock: ReturnType<typeof parseClockAt>) => !!clock &&
        (clock.explicitMeridiem || clock.tokens[0].original.includes(":"));
      if (left !== undefined && written(right) &&
          written(parseClockAt(context.tokens, left, start, context.state.consumed))) return [];
    }
    const measuredBoundary = measuredClockSeparator(context, start);
    // A contextual range word between two selected Amounts supplies the
    // ordinary implicit sibling coordination, not an overt sequencing word.
    const implicitMeasuredSibling = measuredBoundary && CONNECTORS.has(lower);
    const boundaryPunctuation = INSTRUCTION_LEADING_SEPARATORS.has(token.original) ||
      HARD_SEGMENT_BOUNDARY_TOKENS.has(lower) || measuredBoundary;
    // The actual canonical tokens, including provider-produced aliases, must
    // cover the entire declared connector. Keep the existing shorter reading.
    const phraseStart = token.original === "," ? start + 1 : start;
    const phraseFirst = quantityTokenAvailable(context, phraseStart)
      ? normalizeTokenLower(context.tokens[phraseStart]) : undefined;
    const phraseEntries = phraseFirst && COORDINATION_PHRASES_BY_FIRST.get(phraseFirst);
    const phrases: Array<{ tokens: Token[]; coordination: "conjunction" | "disjunction" }> = [];
    if (phraseEntries) for (const entry of phraseEntries) {
      const members = tokensAvailable(context, phraseStart, entry.parts.length);
      if (!members || members.some((member, offset) => normalizeTokenLower(member) !== entry.parts[offset])) continue;
      phrases.push({ tokens: phraseStart === start ? members : [token, ...members],
        coordination: entry.coordination });
    }
    const additive = actionSupplementAdverbs.has(lower) && selectedAdditiveCalendarAction(context, start);
    const ordinary = additive || CONNECTORS.has(lower) || ACTION_COORDINATION_CONNECTORS.has(lower) ||
      isPunctuation(lower) || eventRelation || compactList || boundaryPunctuation;
    // A registered sequencer can head the connector after punctuation
    // and an overt conjunction. The complete daughter owns the relation.
    // Neither punctuation nor a conjunction alone supplies sequence.
    const first = boundaryPunctuation ? start + 1 : start;
    const conjunct = first < context.limit &&
      coordinationConnectorKind(normalizeTokenLower(context.tokens[first])) === "conjunction";
    const head = conjunct ? first + 1 : first;
    const sequenceEnd = head < context.limit && (conjunct ||
        !ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(context.tokens[head])))
      ? sequenceConnectorEnd(context.tokens, head) : undefined;
    const sequenceTokens = sequenceEnd !== undefined && sequenceEnd <= context.limit
      ? tokensAvailable(context, start, sequenceEnd - start) : undefined;
    if (!ordinary && !phrases.length && !sequenceTokens) return [];
    const following = boundaryPunctuation
      ? (quantityTokenAvailable(context, start + 1) ? context.tokens[start + 1] : undefined)
      : undefined;
    const additionalDose = following
      ? additionalDoseCoordinationAt(context.tokens, start + 1, context.limit, context.options) : undefined;
    const followingCoordination = additionalDose ? "conjunction" : token.original === "," && following
      ? coordinationConnectorKind(normalizeTokenLower(following))
      : "unknown";
    // A comma and discourse contrast before a procedure with its own object form
    // one boundary. The Action still selects its own object and scope.
    const contrast = following && ACTION_DISCOURSE_CONNECTORS.has(normalizeTokenLower(following)) &&
      (phaseAdjustmentAt(context.tokens, start + 2, context.limit) ||
        token.original === "," && start + 2 < context.limit &&
        selectedActionValenceAt(context, context.tokens[start + 2].sourceStart)?.frame.args.some(
          argument => argument.role === AdviceArgumentRole.Object && argument.conceptId));
    const followingSequence = following && ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(following));
    const tokens = additionalDose
      ? tokensAvailable(context, start, additionalDose.end - start)
      : following && (followingCoordination !== "unknown" || followingSequence || contrast)
        ? [token, following]
        : [token];
    if (!tokens) return [];
    const coordination = followingSequence ? "unknown" : followingCoordination !== "unknown"
      ? followingCoordination
      : token.original === "," || compactList || implicitMeasuredSibling
        ? "conjunction"
        : coordinationConnectorKind(lower);
    const declared = resolveActionRelationSurfaceByGrammarFeature(lower, "detectInActionGap");
    const sequence = followingSequence || ACTION_SEQUENCE_MARKERS.has(lower) ||
      declared && relationHasSemanticClass(declared, "sequence");
    const punctuation = tokens.length === 1 && boundaryPunctuation;
    const consequent = !eventRelation && !sequence && !punctuation && tokens.length === 1 &&
      coordination === "unknown" && CONNECTORS.has(lower) && measuredConsequentPrefix(context, start);
    const relation = eventRelation ?? (sequence || punctuation || consequent
      ? getUniqueAdviceRelationByGrammarFeature("defaultSequenceRelation") : undefined);
    // The conjunction between a selected Duration's endpoints belongs
    // to the nominal. Retain every independent connector reading when
    // the lexical owners disagree or the marker also supplies a relation.
    if (ordinary && coordination === "conjunction" && !relation && !phrases.length &&
        !sequenceTokens && tokens.length === 1 && !boundaryPunctuation) {
      const owners = coveringActionValences(context, token.sourceStart, token.sourceEnd);
      if (owners.length && owners.every(({ localDuration: duration }) => duration?.quantity?.range &&
          duration.span && duration.span.start < token.sourceStart && token.sourceEnd < duration.span.end)) return [];
    }
    const synsem = emptySynsem();
    if (coordination !== "unknown") synsem.cont.coordinationMarker = { coordination,
      sourceRange: { start: token.sourceStart, end: tokens[tokens.length - 1].sourceEnd },
      ...((token.original === "," || implicitMeasuredSibling) && followingCoordination === "unknown"
        ? { implicit: true as const } : {}) };
    if (relation) synsem.cont.instructionRelationMarkers = [{ kind: relation,
      sourceRange: { start: token.sourceStart, end: tokens[tokens.length - 1].sourceEnd },
      ...(punctuation && !sequence ? { implicit: true as const } : {}) }];
    // Keep the independent connector. Its licensed affirmative reading
    // is available only to the matching Action in a head-marker phrase.
    if (ordinary && tokens.length === 1 && start > 0 && start + 1 < context.limit && CONNECTORS.has(lower) &&
        ACTION_COORDINATION_CONNECTORS.has(normalizeTokenLower(context.tokens[start - 1])) &&
        ACTION_DIRECTIVE_PREFIXES.some(prefix => prefix.parts.length === 1 && prefix.parts[0] === lower &&
          !prefix.polarity && !prefix.requiresCoordination)) {
      const next = context.tokens[start + 1];
      const action = selectedActionValenceAt(context, token.sourceStart, next.sourceEnd);
      const directive = action && intrinsicActionDirective(action.frame);
      if (action?.frame.span.start === token.sourceStart && directive?.explicit &&
          action.frame.polarity !== AdvicePolarity.Negate && directive.head.start === next.sourceStart)
        synsem.cont.affirmativeDirective = directive;
    }
    const signs = ordinary ? [lexicalSign({
      type: "connector-sign",
      rule: "hpsg.lex.connector",
      tokens,
      synsem,
      score: 0
    })] : [];
    if (additive && signs.length) additiveCalendarMarkers.add(signs[0]);
    const sequenceRelation = sequenceTokens && getUniqueAdviceRelationByGrammarFeature("defaultSequenceRelation");
    if (sequence || sequenceRelation) context.clinicalCache.explicitPhaseSequence = true;
    if (start && (ordinary && sequence && relation === AdviceRelation.Then || sequenceRelation === AdviceRelation.Then))
      (context.clinicalCache.beforeOvertSequence ??= new Set()).add(context.tokens[start - 1].sourceEnd);
    if (ordinary && coordination === "conjunction" && !synsem.cont.coordinationMarker?.implicit)
      context.clinicalCache.explicitConjunction = true;
    if (sequenceTokens && sequenceRelation) {
      const selected = emptySynsem();
      selected.cont.instructionRelationMarkers = [{
        kind: sequenceRelation,
        sourceRange: { start: token.sourceStart, end: sequenceTokens[sequenceTokens.length - 1].sourceEnd }
      }];
      signs.push(lexicalSign({ type: "connector-sign", rule: "hpsg.lex.connector",
        tokens: sequenceTokens, synsem: selected, score: 0 }));
    }
    for (const phrase of phrases) {
      if (phrase.coordination === "conjunction") context.clinicalCache.explicitConjunction = true;
      const selected = emptySynsem();
      selected.cont.coordinationMarker = { coordination: phrase.coordination,
        sourceRange: { start: token.sourceStart, end: phrase.tokens[phrase.tokens.length - 1].sourceEnd } };
      signs.push(lexicalSign({ type: "connector-sign", rule: "hpsg.lex.connector",
        tokens: phrase.tokens, synsem: selected, score: 0 }));
    }
    return signs;
  });
}
