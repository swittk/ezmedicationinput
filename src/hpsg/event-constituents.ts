import { orderedRightOperands } from "./selected-operands";
import { HPSG_TYPE_SYSTEM } from "./type-system";
import { selectNativeAdditionalInstruction } from "./instruction-wording";
import type { HpsgInstructionFeature } from "./signature";
import type { CanonicalEvidence } from "../types";
import { preserveSelectedActionOrigin, selectedActionOrigin } from "../action-origin";
import { EventEvidenceIndex, EvidenceHistory, evidenceLength } from "./evidence-history";
import { containingRanges, exactSourceTokenIndex, tokenSpanForSource } from "./source-ranges";
import { compileDaughterPlan, overlapKeys, type CompiledDaughterPlan } from "./daughter-relation";
import { NativePortIndex, observedOwners, type NativeObservedPort, type NativePortClass } from "./native-relation-admission";
import { canPlanNativeUnification } from "./native-unification-context";
import type { UtteranceCurrent, UtteranceCurrentConstraint } from "./utterance";
import { closedCadenceNominalEnd, countFrequencyNominalAt, boundedAuthoredActivity, timeOfDayRule } from "./rules/timing-rules";
import { selectedCadenceTimeArgument } from "./cadence-argument";
import { closedInstructionEventSource, opaqueWorkflowArgument, selectedVerbalActivitySite } from "./action-binding";
import type { HpsgLexicalClosure } from "./chart";
import { equalStructuredValues } from "../stable-structure";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  type AdviceArgument, type AdviceFrame, type CanonicalAdditionalInstructionExpr, type CanonicalActivityTimingExpr,
  EventTiming, type TextRange
} from "../types";
import { LexKind } from "../lexer/token-types";
import { hardConditionDelimiter } from "./condition-source";
import { isSentenceBoundaryChar } from "../lexer/surface";
import { hasTimingAbbreviationMeaning, hasDayOfWeekMeaning, hasRouteMeaning, hasPrnMeaning } from "../lexer/meaning";
import { EVENT_TIMING_TOKENS, TIMING_ABBREVIATIONS, WORD_FREQUENCIES } from "../maps";
import { normalizeUnit } from "../unit-lexicon";
import { inferMedicationLocale } from "../locale-detection";
import { actionMatchAt, administrationSiteHead, nativeDeclaredMaterial } from "../instruction-action-parser";
import { resolveAdviceNominalArgument, resolveCompoundAdviceNominalAt, resolveSelectedRelationAlternativeInstruction } from "../advice";
import {
  qualifiedMealStateNominalAt, eventTimingExpressionAt, MAX_EVENT_TIMING_EXPRESSION_PARTS, resolveEventTimingExpression, eventTimingNominalFacts, isAccompanimentClauseBoundary, isExplicitPrnClauseLead,
  type EventTimingExpression
} from "../event-timing-expression";
import {
  argumentFromConceptDefinition, medicationInstructionConceptSpanLimit,
  configuredInstructionConcept, resolveMedicationInstructionConcept, medicationInstructionConceptCodings, registeredConceptSurfaceState
} from "../instruction-concept-terminology";
import { frameActionDefinition } from "../instruction-graph-ownership";
import { resolveActionRelationSurface, resolveAdviceRelationSurface, getAdviceRelationRealizations, relationHasGrammarFeature, relationHasSemanticClass } from "../relation-terminology";
import { composeLocalizedRecords } from "../localization";
import { joinLocalizedTokens, localeRealizationProfile } from "../locale-realization";
import { activityEventNominalAt, clinicalDurationAt, recordProcedureDependency, type HpsgClauseContext, type PendingActivity } from "./rule-context";
import { isMedicationAdministrationMethod } from "./method-lexicon";
import { doseNumberValue, hasPrecedingMedicationAmount, medicationAmountAt, quantityTokenAvailable } from "./quantity-lexicon";
import { afterSentenceBoundary, actionValencesEndingAtSource, framesStartingAt, actionArgumentsAt, actionArgumentSpan, coveringFrames, getProceduralFrames, preposedProcedureTime } from "./procedural-context";
import {
  RELATIONAL_MEAL_HEADS, RECURRING_EVENT_RESTRICTORS, CALENDAR_EVENT_DETERMINERS, EVENT_PREPOSITIONS, EVERY_INTERVAL_TOKENS_DATA, FREQUENCY_ADVERB_UNITS_DATA, EVENT_OFFSET_UNRESOLVED_CONNECTORS, ALTERNATE_EVENT_CADENCES, MEAL_TIMING_BY_RELATION, LIST_SEPARATORS, INSTRUCTION_NOMINAL_ARTICLES, SITE_ANCHORS,
  ACTION_DIRECTIVE_PREFIXES, ACTION_SEQUENCE_MARKERS, sequenceConnectorEnd, HARD_SEGMENT_BOUNDARY_TOKENS, ACTION_COORDINATION_CONNECTORS, ACTION_COORDINATION_CONNECTOR_I18N, coordinationConnectorKind, normalizeTokenLower, parseClockAt, isCompactDaypartListSeparator, COMPACT_DAYPART_LIST_SEPARATORS
} from "./lexical-classes";
import {
  distinctPositionOffsets, eventOffsetMinutes, eventOffsetQuantityAt, licensesTrailingEventOffset, isEventOffsetQualifiedLead, mealRelationFromToken, eventTimingForRelation, mealAnchorForDaypart, mealTimingForRelation, MEAL_ANCHOR_BY_DAYPART,
  qualifiesDaypartEvent, type EventOffsetQuantity
} from "./event-lexicon";
import { coordinateInstructionNominals, type SelectedInstructionNominal } from "./nominal-coordination";
import {
  lexicalSign, type HpsgInstructionDirective, type HpsgDaughterJoin, type HpsgLexicalRule, type HpsgNativePhraseRule, type HpsgSign, type HpsgMotherAcceptance,
  type HpsgCurrentDaughterQuery, type HpsgDaughterDeduction, type HpsgSynsem, type HpsgClockDaughter, type HpsgType, type HpsgScheduleFeature, type HpsgSiteFeature, type HpsgConditionFeature
} from "./signature";
import { combineSignFeatureStructures } from "./feature-structure";
import { directArticleSite, registeredArticleSiteSynsem } from "./rules/site-rules";
import { intrinsicActionDirective, publishSelectedActionOccurrences, selectedActionOwnsMethod } from "./action-binding";

/** Measured Clock complements carry their bound on temporal valence,
 * not in a timeOfDay schedule. Only the registered complete phrase and
 * its exact quantity-bearing, normalized daughter prove the bound. */
export function measuredClockOf(sign: HpsgSign | undefined) {
  if (!sign || !HPSG_TYPE_SYSTEM.isSubtype(sign.type, "event-complement-phrase") ||
      sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
  const clocks = sign.synsem.valence.temporal?.clocks;
  if (clocks?.length !== 1) return;
  const clock = clocks[0], arg = clock.arguments?.[0];
  if (clock.arguments?.length === 1 && clock.values.length === 1 && arg?.quantity &&
      arg.role === AdviceArgumentRole.Time && arg.normalized === clock.values[0] &&
      arg.relation === clock.relation && arg.span?.start === clock.sourceRange.start &&
      arg.span.end === clock.sourceRange.end) return clock;
}

export type EventRelation = "before" | "after" | "with" | "without";
export interface HpsgEventNominal {
  /** The Event expression itself supplies the position without a configured noun. */
  lexicalPosition?: true;
  /** The noun is a MealState, but the complete modified phrase has no registered meaning. */
  modifiedMealState?: true;
  /** The selected meal qualifies a shorter lexical Event at the same head. */
  qualifiedEventHead?: true;
  start: number;
  end: number;
  kind: "qualified-meal" | "event" | "substance" | "material" | "activity" | "opaque";
  event?: EventTimingExpression;
  /** The lexical lead is retained for the registered sleep/wake relation entries. */
  lead: string;
  argument?: AdviceArgument;
  /** A registered activity or complete phase nominal selected by the lexical daughter. */
  temporalActivity?: CanonicalActivityTimingExpr["activity"];
  /** The nominal can anchor a measure. A predicate remains a clause. */
  eventPhase?: "nominal" | "verbal";
  /** Registered compounds are more specific lexical entries than their event prefix. */
  specificity: number;
  /** Selected nominal-internal material adjuncts retain their complete daughter scope. */
  adjuncts?: readonly HpsgEventComplement[];
  /** A selected procedural location remains inside this activity nominal. */
  locations?: readonly { site: HpsgSiteFeature; source: TextRange }[];
  /** A complete selected action retains its actual constituent under the event. */
  action?: AdviceFrame;
  actionSynsem?: HpsgSynsem;
  /** An actual unheaded administration retains its selected Amount endpoint. */
  administrationRange?: TextRange;
  /** A recipient belongs to the actual administration Action or to the
   * open Activity noun awaiting its own direct Site. */
  siteValence?: "action" | "nominal";
}
// A governed ellipsis specializes a lexical Event. Keep the actual
// daughter for selection without adding a recursive semantic feature.
const lexicalEvents = new WeakMap<HpsgEventNominal, HpsgEventNominal>();

export function selectedEventNominalOrigin(nominal: HpsgEventNominal): HpsgEventNominal {
  return lexicalEvents.get(nominal) ?? nominal;
}

function inheritEllipsis(nominal: HpsgEventNominal, nominalEllipsis: EventTimingExpression["nominalEllipsis"]) {
  const copy = { ...nominal, event: { ...nominal.event!, nominalEllipsis } };
  lexicalEvents.set(copy, selectedEventNominalOrigin(nominal));
  return copy;
}

export interface HpsgEventHead {
  start: number;
  end: number;
  relation?: EventRelation;
  quantity?: EventOffsetQuantity;
  /** A calendar determiner requires an Event or meal as its complement. */
  recurring?: true | "calendar";
  /** Intrinsic counted/alternate cadence, completed by this head's actual nominal. */
  cadence?: Pick<HpsgScheduleFeature, "period" | "periodUnit" | "frequency" | "frequencyMax" | "timingCode">;
  /** An authored connector supplies no executable temporal relation. */
  unresolved?: true;
  /** A non-temporal nominal governor selected by the advice lexicon. */
  nominalRelation?: AdviceRelation;
  /** Explicit non-offset governor retained for the selected action argument. */
  argumentRelation?: AdviceRelation;
}

/** Only a neutral Event head selects a weekday as a Calendar. */
export function isCalendarGovernor(syntax: HpsgEventSyntax | undefined): boolean {
  if (syntax?.kind !== "head" || syntax.heads.length !== 1) return false;
  const head = syntax.heads[0];
  return (head.argumentRelation === AdviceRelation.On || head.argumentRelation === AdviceRelation.In) &&
    !head.relation && !head.quantity &&
    !head.cadence && !head.recurring && !head.nominalRelation && !head.unresolved;
}

export interface HpsgEventComplement extends HpsgEventHead {
  /** This daughter is authored without its own event governor. */
  bare?: true;
  nominal: HpsgEventNominal;
  /** Exact Immediate modifier daughter, distinct from an authored numeric zero. */
  immediateSource?: TextRange;
  /** Relation selection can specialize a bare daypart into its corresponding meal. */
  timing?: EventTiming;
  connector: string;
  /** Actual neutral source boundary retained by a completed local Time list. */
  positionBoundary?: true;
}
export interface HpsgEventSelection {
  kind: "complement" | "coordination" | "relation-coordination" | "daypart-relation";
  start: number;
  end: number;
  source: TextRange;
  /** The selected Activity or Event time begins an instruction, before its head. */
  initialActivity?: true;
  /** Authored text of this actual Event daughter, independent of diagnostic evidence. */
  sourceText: string;
  daughters: readonly HpsgEventComplement[];
  /** Actual unqualified Event daughter selected before an Immediate modifier. */
  immediateBase?: HpsgEventSelection;
  /** Each alternative head selects the whole conjunctive nominal daughter. */
  alternativeDaughters?: readonly (readonly HpsgEventComplement[])[];
  coordination?: "conjunction" | "disjunction";
  /** Complete non-schedule arguments selected by this phrase for its actual action governor. */
  arguments?: readonly AdviceArgument[];
  /** Exact alternatives retained until the actual governing action selects scope. */
  timing?: {
    schedule: HpsgScheduleFeature;
    arguments: readonly AdviceArgument[];
    instruction: CanonicalAdditionalInstructionExpr;
    anchors?: NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"]>;
  };
  /** The selected local row travels with this actual event daughter. */
  instruction?: HpsgInstructionFeature;
  /** Typed evidence for a local row and its complete Action at selected publication. */
  materialPublication?: { owner: AdviceFrame; complement: AdviceFrame; ownerText: string; evidence: CanonicalEvidence };
  owner?: AdviceFrame;
  condition?: HpsgConditionFeature;
  /** An unregistered temporal noun remains open until it selects a directive. */
  representation?: "schedule" | "instruction" | "condition";
  /** Selected administration identity shared with the closed temporal anchors. */
  administration?: { head: TextRange; refines?: TextRange };
  /** Selected local reference advice after the actual Amount already owns
   * its administration positions. This exact source cannot add a position. */
  positionedReference?: {
    readonly previousDose: NonNullable<HpsgSynsem["head"]["dose"]>;
    readonly previousMethod: NonNullable<HpsgSynsem["head"]["method"]>;
    readonly reference: AdviceFrame;
    readonly source: TextRange;
  };
  /** Proved regimen-governor inheritance survives later phrase composition. */
  inheritedAdministration?: true;
}
/** True/false only for a complete named position whose original nominal and
 * relation are identical across every displacement option. Distinct meals
 * traded across branches, bare contextual aliases and incomplete anchors are
 * not evidence that a named target is absent. */
export function sharedDisplacementTarget(event: HpsgEventSelection, wanted: EventTiming): boolean | undefined {
  const options = event.timing?.schedule.eventAlternatives, groups = event.alternativeDaughters;
  const anchors = event.timing?.anchors;
  if (event.representation !== "schedule" || !groups || groups.length < 2 || options?.length !== groups.length ||
      !anchors?.length || groups[0].length < 2) return;
  const first = groups[0];
  let index = 0, matched = false;
  for (let i = 0; i < groups.length; i++) {
    const daughters = groups[i], times = options[i].when;
    if (times?.length !== first.length || daughters.length !== first.length) return;
    for (let j = 0; j < daughters.length; j++) {
      const d = daughters[j], prior = first[j], anchor = anchors[index++];
      if (!d.quantity || d.quantity !== daughters[0].quantity || d.quantity.minutes !== options[i].offset ||
          !d.relation || !d.nominal.event || d.unresolved || d.relation !== prior.relation || times[j] !== options[0].when?.[j] ||
          selectedEventNominalOrigin(d.nominal) !== selectedEventNominalOrigin(prior.nominal) ||
          !anchor || anchor.event !== times[j] || anchor.relation !== d.relation ||
          anchor.nominalEvent !== d.nominal.event.timing) return;
      if (anchor.event === wanted) matched = true;
      else if (anchor.nominalEvent === wanted || anchor.nominalEllipsis?.[wanted] === anchor.nominalEvent) return;
    }
  }
  return index === anchors.length ? matched : undefined;
}

/** Original direction plus its own measured Event nominal, before any Action binds it. */
export function unownedQuantifiedDirectionalEvent(event: HpsgEventSelection | undefined): boolean {
  if (!event || event.kind !== "complement" || event.owner || event.condition || event.initialActivity ||
      event.daughters.length !== 1) return false;
  const daughter = event.daughters[0];
  return !!daughter.quantity && (daughter.relation === AdviceRelation.Before || daughter.relation === AdviceRelation.After);
}

/** Open valence is visible to the chart and can only be discharged by the event
 * phrase rules. Completed selections retain their daughters through projection. */
export type HpsgEventSyntax =
  | { kind: "nominal"; nominal: HpsgEventNominal }
  | { kind: "head"; heads: readonly HpsgEventHead[]; coordination?: "conjunction" | "disjunction" }
  | { kind: "modifier"; text: string; article: boolean }
  | { kind: "measure"; quantity: EventOffsetQuantity; start: number }
  | { kind: "measure-choice"; quantity: EventOffsetQuantity; tail: Extract<HpsgEventSyntax, { kind: "tail" }>; start: number }
  | { kind: "connector"; connector: string; coordination: "conjunction" | "disjunction" }
  | { kind: "tail"; connector: string; coordination: "conjunction" | "disjunction"; daughter: HpsgEventSyntax;
      positionOnly?: true }
  | { kind: "clock-reference"; head: HpsgEventHead; nominal: HpsgEventNominal;
      argument: AdviceArgument; components: NonNullable<AdviceArgument["components"]>;
      link?: { connector: string; range: TextRange } }
  | { kind: "positions"; modifiers: readonly HpsgSynsem[]; shared: HpsgSynsem; links: readonly TextRange[];
      /** A selected postfix cadence governs the whole local position vector. */
      cadence?: HpsgSynsem }
  | { kind: "phrase"; selection: HpsgEventSelection };

function source(context: HpsgClauseContext, start: number, end: number): string {
  return context.state.input.slice(context.tokens[start].sourceStart, context.tokens[end - 1].sourceEnd);
}
function sourceRange(context: HpsgClauseContext, start: number, end: number): TextRange {
  return { start: context.tokens[start].sourceStart, end: context.tokens[end - 1].sourceEnd };
}
function available(context: HpsgClauseContext, start: number, end: number): boolean {
  if (end > context.limit) return false;
  for (let index = start; index < end; index++)
    if (!quantityTokenAvailable(context, index)) return false;
  return true;
}
/** The lexical and modifier productions can request the very same
 * dictionary occurrence. Its argument belongs to this token interval
 * in this clause, independently of the derivation that requested it.
 * An authored Action argument is a separate owner until WITH selects it. */
const dictionaryNominals = new WeakMap<HpsgClauseContext, Map<number, AdviceArgument>>();
// Preserve the declaration on its exact lexical occurrence, not on the public argument.
const dictionaryTimings = new WeakMap<AdviceArgument, EventTiming>();
function nominalArgument(context: HpsgClauseContext, start: number, end: number): AdviceArgument | undefined {
  const position = start * (context.tokens.length + 1) + end;
  let words = dictionaryNominals.get(context);
  const prior = words?.get(position);
  if (prior) return prior;
  const text = source(context, start, end);
  let concept = resolveMedicationInstructionConcept(text, context.options);
  if (!concept) {
    // A normalized or loose lookup can identify a noun in this text,
    // but stripping an authored separator does not give the noun
    // provenance over that token. Only an exact registered source above
    // can explicitly claim it.
    for (let i = start; i < end; i++) {
      const token = context.tokens[i];
      if (token.kind === LexKind.Separator && token.sourceEnd === token.sourceStart + 1 &&
          isSentenceBoundaryChar(context.state.input, token.sourceStart)) return;
    }
    const canonical = context.tokens.slice(start, end).map(normalizeTokenLower).join(" ");
    if (canonical !== text) concept = resolveMedicationInstructionConcept(canonical, context.options);
    if (!concept) return resolveAdviceNominalArgument(canonical, text);
  }
  const argument = argumentFromConceptDefinition(concept, text);
  if (concept.role === AdviceArgumentRole.Time && concept.eventTiming !== undefined)
    dictionaryTimings.set(argument, concept.eventTiming);
  if (!words) dictionaryNominals.set(context, words = new Map());
  words.set(position, argument);
  return argument;
}
function callerSelectedNominal(context: HpsgClauseContext, start: number, end: number) {
  const options = context.options;
  if (!options?.instructionConceptMap) return;
  const text = source(context, start, end);
  const direct = configuredInstructionConcept(text, options);
  if (direct) return direct;
  let canonical = normalizeTokenLower(context.tokens[start]);
  for (let i = start + 1; i < end; i++) canonical += " " + normalizeTokenLower(context.tokens[i]);
  return canonical === text ? undefined : configuredInstructionConcept(canonical, options);
}

/** A lexical shortcut for an Event cannot assert an executable anchor the
 * configured nominal does not declare. Its original typed reading remains
 * available, including a named Time with no scheduling interpretation. */
function eventPositionSource(context: HpsgClauseContext, start: number, end: number, timing: EventTiming) {
  const declared = callerSelectedNominal(context, start, end);
  if (!declared) return "lexical";
  if (declared.role === AdviceArgumentRole.Time && declared.eventTiming === timing) return "configured";
}

export function licensesStockEvent(context: HpsgClauseContext, start: number, end: number, timing: EventTiming): boolean {
  return !!eventPositionSource(context, start, end, timing);
}

function nominalSpecificity(context: HpsgClauseContext, start: number, end: number, fallback: number): number {
  return callerSelectedNominal(context, start, end) ? 4 : fallback;
}

/** A governed registered material has one authored argument at its exact
 * source. Bind that selected argument only after the actual WITH daughter
 * licenses the relation; open lexical nominal alternatives remain untouched. */
function governedMaterialNominal(
  context: HpsgClauseContext, nominal: HpsgEventNominal
): HpsgEventNominal {
  const argument = nominal.argument;
  if (((context.options?.instructionConceptMap || context.options?.instructionActionMap) &&
       !canPlanNativeUnification(context.deps)) ||
      (nominal.kind !== "substance" && nominal.kind !== "material") ||
      !argument?.conceptId || argument.quantity || nominal.event || nominal.temporalActivity ||
      nominal.action || nominal.actionSynsem || nominal.adjuncts || nominal.locations ||
      nominal.administrationRange || nominal.siteValence ||
      argument.relation !== undefined && argument.relation !== AdviceRelation.With) return nominal;
  const range = sourceRange(context, nominal.start, nominal.end);
  if (argument.span && (argument.span.start !== range.start || argument.span.end !== range.end)) return nominal;
  let selected: AdviceArgument | undefined;
  const fields = Object.keys(argument) as (keyof AdviceArgument)[];
  for (const candidate of actionArgumentsAt(context, range.start)) {
    if (candidate.role !== argument.role || candidate.conceptId !== argument.conceptId ||
        candidate.relation !== AdviceRelation.With ||
        candidate.span?.start !== range.start || candidate.span.end !== range.end) continue;
    let equal = true;
    const candidateFields = Object.keys(candidate) as (keyof AdviceArgument)[];
    for (const field of fields) {
      if (field !== "relation" && field !== "span" &&
          (!Object.prototype.hasOwnProperty.call(candidate, field) ||
           !equalStructuredValues(argument[field], candidate[field]))) { equal = false; break; }
    }
    if (!equal) continue;
    for (const field of candidateFields) {
      if (field !== "relation" && field !== "span" &&
          !Object.prototype.hasOwnProperty.call(argument, field)) { equal = false; break; }
    }
    if (!equal) continue;
    if (selected && selected !== candidate) return nominal;
    selected = candidate;
  }
  if (!selected) return nominal;
  const specificity = nominalSpecificity(context, nominal.start, nominal.end, 3);
  return argument === selected && nominal.specificity === specificity
    ? nominal : { ...nominal, argument: selected, specificity };
}

/** WITHOUT licenses the advice lexicon's negative meal nominal, while a
 * positive event keeps its ordinary scheduling/material interpretation. This
 * headed construction retains the entire selected compound and caller entry. */
/** When a registered negative MealState and a generic Substance share a
 * surface, the meal-specific reading supplies the scalar meal port. The
 * independent Substance remains a chart reading, and an explicit caller
 * registration keeps its own selected role. */
export function alternateNegativeMealNominal(context: HpsgClauseContext, nominal: HpsgEventNominal): boolean {
  if (nominal.kind !== "substance" || callerSelectedNominal(context, nominal.start, nominal.end)) return false;
  const timing = eventTimingExpressionAt(context.tokens, nominal.start, context.state.consumed, nominal.end);
  if (!timing || nominal.start + timing.length !== nominal.end ||
      !MEAL_TIMING_BY_RELATION.get("with")?.has(timing.timing)) return false;
  const parts: string[] = [];
  for (let i = nominal.start; i < nominal.end; i++) parts.push(normalizeTokenLower(context.tokens[i]));
  return resolveAdviceNominalArgument(parts.join(" "))?.role === AdviceArgumentRole.MealState;
}

function governedEventNominal(
  context: HpsgClauseContext, nominal: HpsgEventNominal, relation: EventRelation | undefined
): HpsgEventNominal {
  if (relation === "with") return governedMaterialNominal(context, nominal);
  if (relation !== "without" || nominal.kind !== "event" ||
      nominalSpecificity(context, nominal.start, nominal.end, 2) === 4) return nominal;
  const text = source(context, nominal.start, nominal.end);
  const canonical = context.tokens.slice(nominal.start, nominal.end).map(normalizeTokenLower).join(" ");
  let argument = resolveAdviceNominalArgument(canonical, text);
  if (!argument && nominal.event && nominal.event.length > 1) {
    const first = INSTRUCTION_NOMINAL_ARTICLES.has(normalizeTokenLower(context.tokens[nominal.start]))
      ? nominal.start + 1 : nominal.start;
    const head = resolveAdviceNominalArgument(normalizeTokenLower(context.tokens[first]), text);
    if (head?.role === AdviceArgumentRole.Time) argument = { ...head, normalized: canonical };
  }
  if (!argument) return nominal;
  let i18n = argument.i18n ?? nominal.argument?.i18n;
  // This selected uncoded nominal owns its complete authored label, including
  // quantifiers such as "any". Other locale labels retain their lexical owner.
  if (argument.role === AdviceArgumentRole.MealState && !argument.coding && !argument.codings?.length)
    i18n = { ...i18n, [inferMedicationLocale(text)]: text };
  return { ...nominal, argument: { ...argument, ...(i18n ? { i18n } : {}) } };
}
const CADENCE_MODIFIER_WORDS = new Set(ALTERNATE_EVENT_CADENCES.reduce<string[]>((words, entry) =>
  words.concat(entry.parts.slice(1, -1)), []));

export function opaqueNominalWord(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens[index];
  if (!token || !quantityTokenAvailable(context, index) || token.kind !== LexKind.Word) return false;
  const lower = normalizeTokenLower(token);
  return !EVENT_TIMING_TOKENS[lower] && !normalizeUnit(lower, context.options) &&
    !WORD_FREQUENCIES[lower] && !FREQUENCY_ADVERB_UNITS_DATA.has(lower) && !EVERY_INTERVAL_TOKENS_DATA.has(lower) &&
    !resolveAdviceRelationSurface(lower) && !SITE_ANCHORS.has(lower) &&
    !hasTimingAbbreviationMeaning(token) && !hasDayOfWeekMeaning(token) &&
    !hasRouteMeaning(token) && !hasPrnMeaning(token) &&
    !CADENCE_MODIFIER_WORDS.has(lower) && coordinationConnectorKind(lower) === "unknown" &&
    !isAccompanimentClauseBoundary(context.tokens, index, context.state.consumed,
      Boolean(actionMatchAt(context.tokens, index, context.options)));
}

/** A complete recurrence selects its count and period together.
 * Already complete adjacent nominals must not consume its count alone. */
export function completeNominalCadence(context: HpsgClauseContext, start: number): boolean {
  if (context.clinicalCache.maximumRangeTokenIndices?.has(context.tokens[start].index)) return false;
  const count = countFrequencyNominalAt(context, start);
  return !!count && count.end > start + 1 && count.end <= context.limit && !count.unresolved &&
    count.eventStart === undefined && !count.schedule.when && !!count.schedule.frequency &&
    !!count.schedule.period && !!count.schedule.periodUnit;
}

/** Lexical ambiguity is admitted, not resolved here: an exact event and a
 * provider/qualified nominal can occupy the same source span in the main chart. */
export function eventNominalCandidates(context: HpsgClauseContext, start: number): HpsgEventNominal[] {
  if (!quantityTokenAvailable(context, start)) return [];
  const result: HpsgEventNominal[] = [];
  const lead = normalizeTokenLower(context.tokens[start]);
  const qualified = qualifiedMealStateNominalAt(context.tokens, start, context.options, context.state.input);
  const meal: HpsgEventNominal | undefined = qualified && available(context, start, qualified.end)
    ? { start, end: qualified.end, kind: "qualified-meal", lead,
      argument: { ...qualified.argument, text: source(context, start, qualified.end) },
      specificity: nominalSpecificity(context, start, qualified.end, 3) } : undefined;
  if (meal) result.push(meal);
  let event = eventTimingExpressionAt(context.tokens, start, context.state.consumed, context.limit);
  // A shared meal / dose noun needs a temporal governor for its meal reading.
  // Bare dose slots retain their target interpretation in instructions and guards.
  if (!event && start > 0 && RELATIONAL_MEAL_HEADS.has(lead)) {
    const prior = normalizeTokenLower(context.tokens[start - 1]);
    if (mealRelationFromToken(prior) || EVERY_INTERVAL_TOKENS_DATA.has(prior) ||
        coordinationConnectorKind(prior) !== "unknown") {
      const daypart = eventTimingExpressionAt(context.tokens, start + 1, context.state.consumed,
        Math.min(context.limit, start + MAX_EVENT_TIMING_EXPRESSION_PARTS));
      const timing = daypart && mealAnchorForDaypart(daypart.timing);
      if (timing && daypart) event = { timing, length: daypart.length + 1, nominalEllipsis: MEAL_ANCHOR_BY_DAYPART };
    }
  }
  let localTime = false;
  if (event && available(context, start, start + event.length)) {
    const argument = nominalArgument(context, start, start + event.length);
    localTime = event.timing === EventTiming.Immediate && preposedProcedureTime(context, start, argument?.conceptId);
    if (!localTime && meal && start + event.length < meal.end) meal.qualifiedEventHead = true;
    if (!localTime) {
      // A qualified MealState competes with an exact lexical event at
      // the same span. It does not redefine that event as a named Time.
      const position = meal?.end === start + event.length && meal.argument?.role === AdviceArgumentRole.MealState
        ? "lexical" : eventPositionSource(context, start, start + event.length, event.timing);
      if (position)
        result.push({ start, end: start + event.length, kind: "event", event, lead, argument,
          lexicalPosition: position === "lexical" ? true : undefined, specificity: 2 });
    }
  }
  // The action's lexical material daughter may contain registered quantity
  // and temperature modifiers. A complete governed unknown object also keeps
  // its exact source extent; a recognized prefix must not replace the whole.
  for (const argument of actionArgumentsAt(context, context.tokens[start].sourceStart)) {
    const substance = argument.role === AdviceArgumentRole.Substance;
    const material = argument.role === AdviceArgumentRole.Material;
    const governedObject = argument.role === AdviceArgumentRole.Object &&
      (argument.relation === AdviceRelation.With || argument.relation === AdviceRelation.Without);
    const governedActivity = argument.role === AdviceArgumentRole.Activity &&
      (argument.relation === AdviceRelation.Without || argument.relation === AdviceRelation.With ||
        argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After);
    if ((!substance && !material && !governedObject && !governedActivity) ||
        argument.span?.start !== context.tokens[start].sourceStart) continue;
    const last = exactSourceTokenIndex(context.tokens, "ends", argument.span.end);
    if (last < start || !available(context, start, last + 1)) continue;
    // The preliminary action frame retains unknown Activity text as provenance;
    // that extent is not a closed nominal daughter. Registered Activity lexemes
    // and the open nominal grammar below construct its actual constituents.
    // An independent typed limit supplies a right edge for this selected
    // nominal; it is not a word of the Activity. Unproven frame extents do
    // not become lexical constituents.
    if (governedActivity && !argument.conceptId && !argument.coding?.code && !argument.codings?.length &&
        nominalSpecificity(context, start, last + 1, 0) !== 4 &&
        !boundedAuthoredActivity(context, argument.relation, start, last + 1)) continue;
    // An untyped provisional complement cannot end with an
    // unsatisfied coordinator. Preserve complete registered nominals.
    if (!argument.conceptId && !argument.coding?.code && !argument.codings?.length &&
        coordinationConnectorKind(normalizeTokenLower(context.tokens[last])) !== "unknown" &&
        nominalSpecificity(context, start, last + 1, 0) !== 4) continue;
    result.push({ start, end: last + 1, kind: substance ? "substance" : material ? "material"
        : governedActivity && argument.relation !== AdviceRelation.Without ? "activity" : "opaque", lead,
      argument, specificity: nominalSpecificity(context, start, last + 1, 3) });
  }
  // The registered noun is an open lexical daughter. Its temporal governor
  // and local administration must select it before it contributes a schedule.
  const registeredActivity = activityEventNominalAt(context, start);
  let workflowNominal: HpsgEventNominal | undefined;
  let workflowNominalIndex = 0;
  let phaseEnd = start;
  if (registeredActivity && available(context, start, registeredActivity.end)) {
    const { activity, phase } = registeredActivity;
    // A directly qualified phase is the whole Event. Its Clock is
    // inside the reference and cannot schedule the medication by itself.
    const relation = phase && start > 0
      ? mealRelationFromToken(normalizeTokenLower(context.tokens[start - 1])) : undefined;
    let end = registeredActivity.end;
    if (relation === "before" || relation === "after") {
      // The ordinary clock grammar owns list separators, complete numeric
      // times and competing dose tokens. Never detach one list member.
      const clock = end < context.limit && timeOfDayRule().match(context, end)[0];
      if (clock && clock.synsem.head.schedule?.timeOfDay?.length &&
          available(context, end, clock.span.end)) end = clock.span.end;
      const next = context.tokens[end];
      if (end === context.limit || end > registeredActivity.end || next?.kind === LexKind.Punctuation ||
          next?.kind === LexKind.Separator || next && coordinationConnectorKind(normalizeTokenLower(next)) !== "unknown")
        phaseEnd = end;
    }
    const text = source(context, start, end);
    // The entire phase supplies its own text. A code for the underlying
    // activity alone would identify a different anchor.
    const temporalActivity = activity && !phase
      ? { text: activity.display, i18n: activity.i18n, coding: activity.coding }
      : { text };
    const existing = result.filter(nominal => nominal.kind === "activity" && nominal.end === end);
    if (existing.length) for (const nominal of existing) {
      nominal.temporalActivity = temporalActivity;
      if (phase) nominal.eventPhase = phase;
    }
    else {
      // Keep the registered noun's complete concept identity on its selected argument.
      const argument = activity && !phase
        ? nominalArgument(context, registeredActivity.start, end) : undefined;
      const nominal: HpsgEventNominal = { start, end, kind: "activity", lead, temporalActivity,
        ...(phase ? { eventPhase: phase } : {}),
        argument: argument ? { ...argument, text } : { role: AdviceArgumentRole.Activity, text,
          ...(activity && !phase ? { normalized: activity.display,
            i18n: activity.i18n, coding: activity.coding } : {}) },
        specificity: nominalSpecificity(context, start, end, 3) };
      if (activity || phase) result.push(nominal);
      else {
        // A workflow word is a nominal fallback, not another procedural body.
        // Defer its admission to the existing Action lookup below, preserving
        // both lexical query order and the position of a genuine noun reading.
        workflowNominal = nominal;
        workflowNominalIndex = result.length;
      }
    }
  }
  const nominalStart = INSTRUCTION_NOMINAL_ARTICLES.has(lead) ? start + 1 : start;
  if (context.tokens[nominalStart]) {
    const limit = Math.min(context.limit, nominalStart +
      medicationInstructionConceptSpanLimit(normalizeTokenLower(context.tokens[nominalStart]), context.options));
    for (let end = nominalStart + 1; end <= limit; end++) {
      if (!available(context, start, end)) break;
      const argument = nominalArgument(context, start, end) ??
        (nominalStart !== start ? nominalArgument(context, nominalStart, end) : undefined);
      // The same typed material valence is available through a head's
      // selected argument or through its open dictionary daughter.
      if (argument && (argument.role === AdviceArgumentRole.Substance || nativeDeclaredMaterial(argument)))
        result.push({ start, end, kind: argument.role === AdviceArgumentRole.Substance ? "substance" : "material",
          argument, lead, specificity: nominalSpecificity(context, nominalStart, end, 1) });
      // Registered Time nominals need not have an executable EventTiming code.
      // Their actual Before/After governor and Action select scope in the chart.
      else if (argument?.role === AdviceArgumentRole.Time && !(localTime && end === start + 1)) {
        const timing = dictionaryTimings.get(argument);
        let known = false;
        for (const nominal of result) {
          if (nominal.end === end && nominal.argument?.role === AdviceArgumentRole.Time &&
              (timing === undefined || nominal.event?.timing === timing)) { known = true; break; }
        }
        if (!known) result.push({ start, end, kind: "event", argument, lead,
          ...(timing === undefined ? {} : { event: { timing, length: end - start } }),
          specificity: nominalSpecificity(context, nominalStart, end, 1) });
      }
      else if (argument && (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
          !result.some(nominal => nominal.end === end && nominal.argument?.role === argument.role &&
            nominal.argument.conceptId === argument.conceptId))
        result.push({ start, end, kind: "opaque", argument, lead, specificity: nominalSpecificity(context, nominalStart, end, 1) });
    }
  }
  // A procedural Activity is the selected Action constituent, including its
  // own nominal and material arguments. The headed Event construction below
  // derives that reading from its SYNSEM. A second argument-free lexical
  // Activity would bypass the Action's valence and coordinator licensing.
  const activity = actionMatchAt(context.tokens, start, context.options, true);
  if (workflowNominal && !activity?.definition.procedural)
    result.splice(workflowNominalIndex, 0, workflowNominal);
  // A temporal governor licenses an open opaque nominal daughter. The
  // measured head must still select it in the chart before it has meaning.
  const priorRelation = start > 0
    ? resolveAdviceRelationSurface(normalizeTokenLower(context.tokens[start - 1])) : undefined;
  const directSite = registeredActivity && !activity?.definition.administrationMethod &&
    (priorRelation === AdviceRelation.Before || priorRelation === AdviceRelation.After) &&
    result.some(value => value.kind === "activity" && value.end === registeredActivity.end) &&
    directArticleSite(context, registeredActivity.end);
  if (directSite) for (const nominal of result) {
    if (nominal.kind === "activity" && nominal.end === registeredActivity!.end) nominal.siteValence = "nominal";
  }
  if (priorRelation === AdviceRelation.Before || priorRelation === AdviceRelation.After ||
      (context.clinicalCache.accompanimentEventLexemes ??= context.tokens.some(token => {
      const relation = resolveAdviceRelationSurface(normalizeTokenLower(token));
      return relation === AdviceRelation.Without || relation === AdviceRelation.With;
    })) ||
      boundedEventLexicon(context)) {
    // Inside a temporal complement a Route adjective can modify a noun
    // ("oral surgery"). Require its noun and keep the standalone Route.
    const adjective = INSTRUCTION_NOMINAL_ARTICLES.has(lead) ? start + 1 : start;
    const modified = (priorRelation === AdviceRelation.Before || priorRelation === AdviceRelation.After) &&
      quantityTokenAvailable(context, adjective) && hasRouteMeaning(context.tokens[adjective]) &&
      opaqueNominalWord(context, adjective + 1);
    const directedTime = priorRelation === AdviceRelation.Before || priorRelation === AdviceRelation.After;
    let namedTimes: Set<number> | undefined;
    if (directedTime) for (const nominal of result)
      if (nominal.kind === "event" && nominal.event) (namedTimes ??= new Set()).add(nominal.end);
    // A complete recurrence ("three times daily") selects its own count and
    // period; an open nominal cannot begin on it and absorb the count.
    const opensOnCadence = completeNominalCadence(context, start);
    for (let end = start; end < context.limit && !opensOnCadence; end++) {
      if (modified && end === adjective) continue;
      if (!opaqueNominalWord(context, end)) break;
      if (directSite && end >= registeredActivity!.end) break;
      const nominated = end + 1 < phaseEnd || result.some(nominal => nominal.end === end + 1);
      // A complete independent cadence cannot donate its count to an
      // opaque nominal, including when that nominal starts a conjunct.
      // Registered nouns already keep their distinct original readings.
      if ((end === start || !nominated && (priorRelation === AdviceRelation.With ||
          priorRelation === AdviceRelation.Without || namedTimes?.has(end))) &&
          completeNominalCadence(context, end)) break;
      if (nominated) continue;
      result.push({ start, end: end + 1, kind: "opaque", lead, specificity: 0 });
    }
  }
  if (activity?.definition.administrationMethod && !activity.definition.procedural) {
    const headEnd = start + activity.length;
    for (const nominal of result)
      if (nominal.kind === "activity" && nominal.end === headEnd) nominal.siteValence = "action";
  }
  return result;
}

function eventLexeme(context: HpsgClauseContext, start: number, end: number,
  type: HpsgType, syntax: HpsgEventSyntax, score = 1): HpsgSign {
  return lexicalSign({ type, rule: "hpsg.lex.event." + syntax.kind,
    tokens: context.tokens.slice(start, end),
    synsem: { head: {}, valence: {}, cont: { eventSyntax: syntax } }, score });
}

function boundedEventLexicon(context: HpsgClauseContext): boolean {
  if (context.clinicalCache.boundedEventLexemes !== undefined)
    return context.clinicalCache.boundedEventLexemes;
  for (let index = 0; index < context.limit; index++) {
    const token = context.tokens[index];
    if (!isEventOffsetQualifiedLead(context, index, normalizeTokenLower(token))) continue;
    const quantity = eventOffsetQuantityAt(context, index);
    const head = quantity && context.tokens[quantity.next];
    if (!head || !quantityTokenAvailable(context, quantity!.next)) continue;
    const lower = normalizeTokenLower(head);
    // A qualified duration enables Event nominals only with an Event head.
    // An independent course or procedure duration does not select this lexicon.
    if (mealRelationFromToken(lower) || EVENT_PREPOSITIONS.has(lower) ||
        EVENT_OFFSET_UNRESOLVED_CONNECTORS.has(lower))
      return context.clinicalCache.boundedEventLexemes = true;
  }
  return context.clinicalCache.boundedEventLexemes = false;
}

/** A custom vocabulary enables the Event lexicon only through an actual
 * admitted surface. Native and canonical text are both tested. The matched
 * noun retains all of its original phrase productions and scope options. */
function hasRegisteredConceptSource(context: HpsgClauseContext): boolean {
  if (!context.options?.instructionConceptMap) return false;
  if (!canPlanNativeUnification(context.deps)) return true;
  for (let start = 0; start < context.limit; start++) {
    let canonical = "";
    for (let end = start; end < context.limit; end++) {
      const token = context.tokens[end];
      if (token.kind === LexKind.Separator || !quantityTokenAvailable(context, end)) break;
      canonical += (end === start ? "" : " ") + normalizeTokenLower(token);
      const raw = context.state.input.slice(context.tokens[start].sourceStart, token.sourceEnd);
      const a = registeredConceptSurfaceState(raw, context.options);
      const b = raw === canonical ? a : registeredConceptSurfaceState(canonical, context.options);
      if (a === 2 || b === 2) return true;
      if (!a && !b) break;
    }
  }
  return false;
}

export function eventConstituentLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return { id: "hpsg.lex.event.constituents", type: "word-sign", match(context, start) {
    const enabled = context.clinicalCache.eventLexiconEnabled ??=
      (boundedEventLexicon(context) || context.tokens.some((token, index) => {
        const lower = normalizeTokenLower(token), relation = resolveAdviceRelationSurface(lower);
        return Boolean(EVENT_TIMING_TOKENS[lower] || mealRelationFromToken(lower) ||
          relation === AdviceRelation.Without || relation === AdviceRelation.With || relation === AdviceRelation.On ||
          relation === AdviceRelation.In && !!context.tokens[index + 1] && hasDayOfWeekMeaning(context.tokens[index + 1]) ||
          relationHasGrammarFeature(relation, "activityFallback") ||
          resolveCompoundAdviceNominalAt(context.tokens, index)?.argument.relation);
      }) || hasRegisteredConceptSource(context));
    if (!quantityTokenAvailable(context, start)) return [];
    const token = context.tokens[start], lower = normalizeTokenLower(token);
    const article = INSTRUCTION_NOMINAL_ARTICLES.has(lower);
    // A nominal article also selects an anatomical noun without an Event head.
    // Keep that lexical valence without enabling other Event candidates.
    if (!enabled) return article ? [eventLexeme(context, start, start + 1, "event-modifier-sign",
      { kind: "modifier", text: token.original, article: true })] : [];
    const words = context.clinicalCache.eventDaughters?.words;
    const current = words?.[start];
    if (current) return current;
    const nominals = eventNominalCandidates(context, start);
    const signs = nominals.map(nominal =>
      eventLexeme(context, start, nominal.end, "event-nominal-sign", { kind: "nominal", nominal },
        nominal.specificity + nominal.end - start));
    for (const nominal of nominals) if (nominal.argument?.role === AdviceArgumentRole.MealState &&
        nominal.argument.relation) {
      const selected = selection(context, start, nominal.end, [{
        start, end: nominal.end, nominalRelation: nominal.argument.relation, nominal, connector: ""
      }], "complement");
      signs.push(lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.event.implicit-nominal",
        tokens: context.tokens.slice(start, nominal.end), synsem: selectionSynsem(context, selected),
        score: nominal.specificity + nominal.end - start }));
    }
    if (article || opaqueNominalWord(context, start))
      signs.push(eventLexeme(context, start, start + 1, "event-modifier-sign",
        { kind: "modifier", text: token.original, article }));
    const adviceRelation = resolveAdviceRelationSurface(lower);
    const relation = mealRelationFromToken(lower) ??
      (adviceRelation === AdviceRelation.Without || negatesMeal(context, start) ? "without" : undefined);
    if (relation || EVENT_PREPOSITIONS.has(lower) || relationHasGrammarFeature(adviceRelation, "activityFallback") ||
        adviceRelation === AdviceRelation.In && !!context.tokens[start + 1] && hasDayOfWeekMeaning(context.tokens[start + 1]))
      signs.push(eventLexeme(context, start, start + 1, "event-head-sign",
        { kind: "head", heads: [{ start, end: start + 1, ...(relation ? { relation } : { argumentRelation: resolveActionRelationSurface(lower) ?? adviceRelation }),
          ...(EVERY_INTERVAL_TOKENS_DATA.has(lower)
            ? { recurring: CALENDAR_EVENT_DETERMINERS.has(lower) ? "calendar" as const : true as const } : {}) }] }));
    // A restrictive determiner can select a recurring Event head. Keep the
    // entire determiner in its Time range. Bare Only, Only if and Only once
    // still require their own complements.
    if (RECURRING_EVENT_RESTRICTORS.has(lower) && quantityTokenAvailable(context, start + 1)) {
      const next = normalizeTokenLower(context.tokens[start + 1]);
      if (EVENT_PREPOSITIONS.has(next) && EVERY_INTERVAL_TOKENS_DATA.has(next))
        signs.push(eventLexeme(context, start, start + 2, "event-head-sign",
          { kind: "head", heads: [{ start, end: start + 2, recurring: "calendar" }] }));
    }
    if (adviceRelation === AdviceRelation.On)
      signs.push(eventLexeme(context, start, start + 1, "event-head-sign",
        { kind: "head", heads: [{ start, end: start + 1, nominalRelation: AdviceRelation.On }] }));
    if (EVENT_OFFSET_UNRESOLVED_CONNECTORS.has(lower) && boundedEventLexicon(context))
      signs.push(eventLexeme(context, start, start + 1, "event-head-sign",
        { kind: "head", heads: [{ start, end: start + 1, unresolved: true }] }));
    const coordination = coordinationConnectorKind(lower);
    if (coordination !== "unknown" || LIST_SEPARATORS.has(lower) ||
        isCompactDaypartListSeparator(token, context.tokens[start - 1], context.tokens[start + 1]))
      signs.push(eventLexeme(context, start, start + 1, "event-coordinator-sign",
        { kind: "connector", connector: lower,
          coordination: coordination === "disjunction" ? "disjunction" : "conjunction" }));
    const quantity = eventOffsetQuantityAt(context, start);
    // The complete interval selected by a recurrence head cannot
    // simultaneously measure an Event offset. A separate offset has
    // its own measure, outside the interval's exact nominal span.
    const cadence = quantity && start > 0 && EVERY_INTERVAL_TOKENS_DATA.has(normalizeTokenLower(context.tokens[start - 1])) &&
      closedCadenceNominalEnd(context, start - 1) === quantity.next;
    if (quantity && !cadence) signs.push(eventLexeme(context, start, quantity.next, "event-measure-sign",
      { kind: "measure", quantity, start }));
    if (words) words[start] = signs;
    return signs;
  } };
}

function selectedNominalFrame(context: HpsgClauseContext, daughter: HpsgEventComplement): AdviceFrame | undefined {
  const first = context.tokens[daughter.nominal.start].sourceStart;
  const last = context.tokens[daughter.nominal.end - 1].sourceEnd;
  for (const frame of coveringFrames(context, first, last)) {
    for (const argument of frame.args) {
      if (argument.role !== daughter.nominal.argument?.role) continue;
      const span = actionArgumentSpan(context.state.input, frame, argument);
      if (span && first <= span.start && span.end === last &&
          (!daughter.relation || (argument.relation ?? frame.relation) === daughter.relation)) return frame;
    }
  }
  return undefined;
}
function selectedTiming(daughter: HpsgEventComplement): EventTiming | undefined {
  const { nominal, relation } = daughter;
  if (daughter.timing) return daughter.timing;
  if (daughter.cadence && nominal.event &&
      (nominal.event.timing === EventTiming.Meal || nominal.event.timing === EventTiming["Before Meal"] ||
        nominal.event.timing === EventTiming["After Meal"])) return undefined;
  if (!nominal.event || relation === "without" || daughter.unresolved || daughter.nominalRelation ||
      daughter.quantity && !relation) return undefined;
  return relation ? eventTimingForRelation(nominal.event, nominal.lead, relation)?.timing : nominal.event.timing;
}
/** A comma can attach a broad daypart to its specific Event. The complete
 * selected daughter tree remains available; only the qualified temporal head
 * contributes an occurrence. Explicit coordination and measured/counted
 * daughters keep their independent temporal meanings. */
function eventOccurrenceHeads(selection: HpsgEventSelection): readonly HpsgEventComplement[] {
  const daughters = selection.daughters;
  if (selection.kind !== "coordination" || selection.coordination !== "conjunction" ||
      selection.alternativeDaughters || daughters.length < 2) return daughters;
  let heads: HpsgEventComplement[] | undefined;
  for (let index = 1; index < daughters.length; index++) {
    const daughter = daughters[index], previous = heads ? heads[heads.length - 1] : daughters[index - 1];
    const comparable = daughter.connector === "," && !previous.quantity && !daughter.quantity &&
      !previous.cadence && !daughter.cadence;
    const a = comparable ? selectedTiming(previous) : undefined;
    const b = comparable ? selectedTiming(daughter) : undefined;
    if (a && b && qualifiesDaypartEvent(a, b)) {
      if (!heads) heads = daughters.slice(0, index);
      heads[heads.length - 1] = daughter;
    } else if (a && b && qualifiesDaypartEvent(b, a)) {
      if (!heads) heads = daughters.slice(0, index);
    } else if (heads) heads.push(daughter);
  }
  return heads ?? daughters;
}

function offsetSchedule(quantity: EventOffsetQuantity | undefined, when: EventTiming[]): HpsgScheduleFeature | undefined {
  if (!quantity) return { when };
  const { minutes, bound } = quantity;
  if (minutes === undefined) return undefined;
  return bound === "minimum" ? { when, offsetMin: minutes }
    : bound === "maximum" ? { when, offsetMax: minutes } : { when, offset: minutes };
}
function registeredRelationInstruction(context: HpsgClauseContext, selection: HpsgEventSelection) {
  if (selection.kind !== "relation-coordination" ||
      selection.daughters.some(daughter => daughter.quantity || !daughter.relation || daughter.relation === "without")) return undefined;
  const right = selection.daughters[selection.daughters.length - 1];
  const frame = getProceduralFrames(context).find(candidate =>
    candidate.span.start <= selection.source.start && selection.source.end <= candidate.span.end);
  const action = frame && frameActionDefinition(frame, context.options);
  const argument = right.nominal.argument;
  const instruction = argument && right.nominal.event && (!frame || action)
    ? resolveSelectedRelationAlternativeInstruction({
        relations: selection.daughters.map(daughter => daughter.relation as AdviceRelation),
        argument, event: right.nominal.event.timing,
        predicateSemanticClass: action?.semanticClass ?? frame?.predicate.semanticClass ?? "administration",
        polarity: frame?.polarity ?? AdvicePolarity.Affirm, modality: frame?.modality
      }, action) : undefined;
  return instruction?.frames.length === 0 ? { ...instruction, attachment: "administration" as const } : undefined;
}
/** A completed registered Activity keeps its actual local Time daughters. */
function selectedActivityTimeArguments(
  context: HpsgClauseContext, nominal: HpsgEventNominal
): readonly AdviceArgument[] | undefined {
  const action = nominal.actionSynsem?.valence.instructionActions?.[0];
  return !nominal.action && nominal.argument?.span && action?.args.length &&
    action.args.every(argument => argument.role === AdviceArgumentRole.Time) &&
    nominal.argument.span.end < sourceRange(context, nominal.start, nominal.end).end
    ? action.args : undefined;
}
/** The original Event selects a single Without Activity when all its
 * daughters are subordinate and at least one has an actual Action. */
export function selectsWithoutActivity(daughters: readonly HpsgEventComplement[]): boolean {
  return daughters.every(daughter => daughter.relation === AdviceRelation.Without &&
    (daughter.nominal.kind === "activity" || daughter.nominal.kind === "opaque")) &&
    daughters.some(daughter => daughter.nominal.action);
}

function selectedEventArguments(context: HpsgClauseContext, selection: HpsgEventSelection): AdviceArgument[] | undefined {
  const daughters = selection.daughters;
  const single = daughters.length === 1 ? daughters[0] : undefined;
  const quantity = single?.quantity;
  // A selected action keeps the whole WITHOUT activity inside one nominal
  // when its outer command is negative or any coordinated daughter is opaque.
  if (selectsWithoutActivity(daughters)) return [{
    role: AdviceArgumentRole.Activity, text: source(context, daughters[0].nominal.start, selection.end),
    ...(single?.nominal.argument?.i18n ? { i18n: single.nominal.argument.i18n } : {}),
    normalized: single?.nominal.action && !single.nominal.action.args.length &&
      single.nominal.action.span.end === context.tokens[single.nominal.end - 1].sourceEnd
      ? single.nominal.argument?.normalized ?? single.nominal.action.predicate.lemma
      : source(context, daughters[0].nominal.start, selection.end),
    relation: AdviceRelation.Without, span: sourceRange(context, daughters[0].nominal.start, selection.end)
  }];
  if (single?.nominal.temporalActivity && single.nominal.eventPhase !== "verbal" && single.nominal.argument && quantity?.minutes !== undefined &&
      !single.immediateSource && (single.relation === "before" || single.relation === "after")) {
    // The actual measure daughter and registered nominal retain their separate
    // argument identities when the governing action selects local timing.
    const measureStart = quantity.next <= single.nominal.start ? single.start : single.nominal.end;
    const measureEnd = quantity.next;
    const localTimes = selectedActivityTimeArguments(context, single.nominal);
    return [{ role: AdviceArgumentRole.Duration, text: source(context, measureStart, measureEnd),
      quantity: { value: quantity.value, unit: quantity.unit,
        ...(quantity.comparator ? { comparator: quantity.comparator } : {}) },
      normalized: `${quantity.value} ${quantity.unit}`,
      // An upper bound constrains the interval. Before/After still selects
      // the anchor and cannot replace the bound on its measure.
      relation: quantity.bound === "maximum" ? AdviceRelation.Within : single.relation as AdviceRelation,
      span: sourceRange(context, measureStart, measureEnd) },
      { ...single.nominal.argument, relation: single.relation as AdviceRelation,
        span: localTimes ? single.nominal.argument.span : sourceRange(context, single.nominal.start, single.nominal.end) },
      ...(localTimes ?? [])];
  }
  if (daughters.some(daughter => daughter.unresolved || daughter.cadence && !selectedTiming(daughter) || daughter.quantity ||
      (daughter.nominal.kind === "qualified-meal" && !daughter.nominal.argument ||
        daughter.nominal.kind === "activity" && (!daughter.nominal.argument ||
          daughter.nominal.adjuncts?.length) ||
        daughter.nominal.kind === "opaque" && daughter.nominal.adjuncts?.length) &&
      (daughter.relation === "before" || daughter.relation === "after"))) return [{
    role: AdviceArgumentRole.Time, text: selection.sourceText,
    authoredPhrase: true, span: selection.source
  }];
  if (daughters.some(daughter => !daughter.nominal.argument)) {
    const first = daughters[0];
    if ((first.relation !== "with" && first.relation !== "without") ||
        !daughters.every(daughter => daughter.relation === first.relation)) return undefined;
    const role = first.nominal.argument?.role ?? AdviceArgumentRole.Object;
    // The explicit negative nominal construction licenses an authored object.
    // An unknown daughter prevents a code or normalized concept for the whole.
    return [{ role, text: source(context, first.nominal.start, selection.end),
      relation: first.relation as AdviceRelation, span: sourceRange(context, first.nominal.start, selection.end) }];
  }
  if (daughters.length === 1) {
    const daughter = daughters[0], nominal = daughter.nominal;
    // These are the same completed Action's selected Time arguments.
    const localTimes = selectedActivityTimeArguments(context, nominal);
    if (localTimes)
      return [{ ...nominal.argument!, relation: daughter.relation as AdviceRelation | undefined },
        ...localTimes];
    const argument = daughter.nominal.argument!;
    const relation = daughter.relation as AdviceRelation | undefined ?? daughter.nominalRelation ?? daughter.argumentRelation ?? argument.relation;
    // A clinician can name a position without declaring an executable clock.
    // Its actual governor and registered nominal remain one local authored
    // Time; the unifier can retain it without inventing a schedule.
    if (nominal.kind === "event" && !nominal.event && argument.role === AdviceArgumentRole.Time &&
        argument.conceptId && (relation || daughter.recurring) && !daughter.quantity &&
        callerSelectedNominal(context, nominal.start, nominal.end)) {
      return [{ ...argument, relation, text: selection.sourceText, span: selection.source, authoredPhrase: true }];
    }
    const span = sourceRange(context, daughter.nominal.start, daughter.nominal.end);
    if (argument.relation === relation &&
        argument.span?.start === span.start && argument.span.end === span.end) return [argument];
    return [{ ...argument, relation, span }];
  }
  const first = daughters[0];
  if (!daughters.every(daughter => daughter.relation === first.relation)) {
    if (selection.coordination === "disjunction") {
      const nominal = first.nominal;
      if (selection.kind === "relation-coordination" && daughters.every(daughter =>
          daughter.relation && daughter.nominal.start === nominal.start && daughter.nominal.end === nominal.end &&
          daughter.nominal.argument?.role === nominal.argument!.role)) {
        return [{ ...nominal.argument!, relation: undefined, sourceRelationCoding: undefined,
          relationAlternatives: daughters.map(daughter => daughter.relation as AdviceRelation),
          span: sourceRange(context, nominal.start, nominal.end) }];
      }
      // Unlike a shared nominal, independently authored alternatives cannot be
      // flattened into simultaneous action arguments. Keep the complete phrase.
      return [{ role: AdviceArgumentRole.Time, text: selection.sourceText,
        authoredPhrase: true, span: selection.source }];
    }
    const materialRelations = daughters.every(daughter => daughter.relation === "with" || daughter.relation === "without");
    const activityRelations = daughters.every(daughter => daughter.nominal.argument?.role === AdviceArgumentRole.Activity &&
      (daughter.relation === "before" || daughter.relation === "after"));
    if (!materialRelations && !activityRelations) return undefined;
    return daughters.map(daughter => ({ ...daughter.nominal.argument!,
      relation: daughter.relation as AdviceRelation,
      span: sourceRange(context, daughter.nominal.start, daughter.nominal.end) }));
  }
  // A registered material can include a connective in its own name.
  // Its quantity is already present on the selected first nominal. The
  // lexical measurement identifies the start of the complete noun only.
  const measured = first.nominal.argument?.quantity;
  if (measured?.unit && first.relation === "with" &&
      daughters.every((d, i) => (d.nominal.kind === "material" || d.nominal.kind === "substance") &&
        (!i || d.bare && !d.nominal.argument?.quantity))) {
    const prefix = medicationAmountAt(context, first.nominal.start);
    if (prefix?.unit === measured.unit && prefix.end < first.nominal.end &&
        callerSelectedNominal(context, prefix.end, selection.end)) {
      const noun = nominalArgument(context, prefix.end, selection.end);
      if (noun?.role === AdviceArgumentRole.Material || noun?.role === AdviceArgumentRole.Substance)
        return [{ ...noun, text: source(context, first.nominal.start, selection.end),
          quantity: measured, relation: AdviceRelation.With, span: sourceRange(context, first.nominal.start, selection.end) }];
    }
  }
  // A measurement inside a conjoined accompaniment belongs to its
  // own material, never to a normalized label for the whole list.
  // Keep the actual operands on that governor. A choice cannot be
  // projected as two independently required ingredients.
  if (selection.coordination === "conjunction" && first.relation === "with" &&
      daughters.some(d => d.nominal.argument?.quantity) &&
      daughters.every((d, i) => (d.nominal.kind === "material" || d.nominal.kind === "substance") &&
        // A bare stock noun can also be a separate imperative. Only
        // independently grounded complements fill additional With slots.
        (!i || !d.bare || d.nominal.argument?.quantity || d.nominal.specificity === 4)))
    return daughters.map(d => {
      const arg = d.nominal.argument!, span = sourceRange(context, d.nominal.start, d.nominal.end);
      return arg.relation === AdviceRelation.With && arg.span?.start === span.start && arg.span.end === span.end
        ? arg : { ...arg, relation: AdviceRelation.With, span };
    });
  const selected: SelectedInstructionNominal[] = daughters.map(daughter => ({
    argument: daughter.nominal.argument!, connector: daughter.connector
  }));
  const argument = coordinateInstructionNominals(
    source(context, first.nominal.start, daughters[daughters.length - 1].end), selected, true);
  if (!argument) return undefined;
  if (argument.role === AdviceArgumentRole.Time && argument.components && selection.coordination)
    return [{ ...argument, text: selection.sourceText, span: selection.source, authoredPhrase: true }];
  return [{ ...argument, relation: first.relation as AdviceRelation | undefined,
    span: sourceRange(context, first.nominal.start, selection.end) }];
}

function instructionForSelectedNominal(
  text: string, frame: AdviceFrame, event?: HpsgEventSelection
): CanonicalAdditionalInstructionExpr {
  // Only the completed local frame supplies the uncoded wording.
  const selected = selectNativeAdditionalInstruction(text, [frame], text);
  // Whole-action terminology keeps the actual authored frame. An uncoded
  // nominal row owns only its completed Event arguments and source.
  const local = !selected.coding && event?.arguments?.length
    ? preserveSelectedActionOrigin(frame, { ...frame, args: event.arguments.slice(),
        relation: event.arguments.find(argument => argument.relation)?.relation,
        span: event.source, sourceText: text })
    : frame;
  const row: HpsgInstructionFeature = { ...selected,
    ...(selected.coding ? {} : { text, wordingIntent: "selected-action-or-source" }),
    ...(local !== frame ? { frames: [local] } : {}), attachment: "administration" };
  return row;
}

function nominalInstruction(context: HpsgClauseContext, selection: HpsgEventSelection): CanonicalAdditionalInstructionExpr {
  const text = selection.sourceText;
  const registered = registeredRelationInstruction(context, selection);
  if (registered) return registered;
  const daughters = selection.daughters;
  if (opaqueWorkflowArgument(selection)) return { text, attachment: "administration" };
  if (selection.arguments?.length === 1 && selection.arguments[0].authoredPhrase) {
    const frame: AdviceFrame = {
      force: AdviceForce.Instruction, predicate: { lemma: "take", semanticClass: "administration" },
      args: [...(selection.arguments ?? [])], span: selection.source, sourceText: text, sequenceIndex: 0
    };
    return { text, attachment: "administration", frames: [frame] };
  }
  const first = daughters[0];
  const activity = selection.arguments?.length === 1 && selection.arguments[0].role === AdviceArgumentRole.Activity
    ? selection.arguments[0] : undefined;
  if (activity && daughters.length === 1 && !first.quantity && !first.nominal.action &&
      !first.nominal.temporalActivity && activity.relation === first.relation &&
      boundedAuthoredActivity(context, activity.relation, first.nominal.start, first.nominal.end) &&
      (first.relation === "before" || first.relation === "after")) {
    const labels = getAdviceRelationRealizations(first.relation as AdviceRelation);
    const i18n: Record<string, string> = {};
    for (const language in labels)
      i18n[language] = joinLocalizedTokens(language, [labels[language], activity.i18n?.[language] ?? activity.text]);
    return { text, attachment: "administration", i18n };
  }
  if (activity && daughters.length > 1 && (first.relation === "before" || first.relation === "after") &&
      daughters.every(daughter => daughter.nominal.kind === "activity" && daughter.relation === first.relation)) {
    const i18n = composeLocalizedRecords([getAdviceRelationRealizations(first.relation as AdviceRelation), activity.i18n],
      ([relation, nominal], locale) => joinLocalizedTokens(locale, [relation, nominal]));
    return { text, attachment: "administration", ...(i18n ? { i18n } : {}) };
  }
  if (daughters.length === 1 && first.nominal.argument &&
      (first.nominal.kind === "qualified-meal" || first.relation === "without")) {
    const frame = selectedNominalFrame(context, first);
    if (frame) return instructionForSelectedNominal(text, frame, first.nominal.kind === "qualified-meal" ? selection : undefined);
  }
  const sameMaterialRelation = (first.relation === "with" || first.relation === "without") &&
    daughters.every(daughter => daughter.relation === first.relation &&
      daughter.nominal.argument?.role === AdviceArgumentRole.Substance);
  if (sameMaterialRelation || (first.relation === "without" || first.relation === "with") &&
      daughters.every(daughter => daughter.relation === "with" || daughter.relation === "without") ||
      daughters.length === 1 && first.nominal.argument && first.nominal.kind === "qualified-meal") {
    if (selection.arguments?.length) {
      const frame: AdviceFrame = {
        force: AdviceForce.Instruction, predicate: { lemma: "take", semanticClass: "administration" },
        args: selection.arguments.map(argument => ({ ...argument,
          relation: argument.relationAlternatives?.length ? undefined : argument.relation ?? first.relation as AdviceRelation })),
        relation: first.relation as AdviceRelation | undefined ?? first.nominalRelation ?? first.nominal.argument?.relation,
        span: selection.source, sourceText: text, sequenceIndex: 0
      };
      return instructionForSelectedNominal(text, frame);
    }
  }
  return { text, attachment: "administration" };
}

/** A closed registered Activity retains its temporal meaning independently
 * of which actual action will select it as an adjunct. */
function selectedActivityTiming(selection: HpsgEventSelection): CanonicalActivityTimingExpr | undefined {
  if (selection.daughters.length !== 1) return undefined;
  const daughter = selection.daughters[0], noun = daughter.nominal;
  let activity = noun.temporalActivity;
  const relation = daughter.relation, quantity = daughter.quantity;
  if (daughter.unresolved || quantity && quantity.minutes === undefined ||
      noun.adjuncts?.length || noun.locations?.length || relation !== "before" && relation !== "after") return undefined;
  const nested = noun.actionSynsem, actions = nested?.valence.instructionActions;
  // An elapsed offset can select a verbal Activity only once that same
  // nonfinite daughter has closed its native Object/Theme valence.
  if (quantity && noun.eventPhase === "verbal" || actions?.some(action => action.args.length)) {
    const action = actions?.[0], directive = nested?.valence.instructionDirectives?.[0];
    const argument = noun.argument, span = argument?.span;
    if (actions?.length !== 1 || !action || nested?.valence.instructionDirectives?.length !== 1 ||
        argument?.role !== AdviceArgumentRole.Activity || !span || noun.kind !== "activity" ||
        !directive || directive.activityForm !== "nonfinite" ||
        selectedActionOrigin(directive.frame) !== selectedActionOrigin(action) || action.polarity || action.modality ||
        nested.head.dose || nested.head.schedule || nested.cont.condition || nested.cont.guard ||
        action.span.start !== span.start || action.span.end !== span.end) return undefined;
    for (const object of action.args)
      if ((object.role !== AdviceArgumentRole.Object && object.role !== AdviceArgumentRole.Theme) ||
          object.quantity || object.relation || !object.span || object.span.start < directive.head.end ||
          object.span.end > span.end) return undefined;
    if (!activity) activity = { text: argument.text };
  }
  if (!activity) return undefined;
  return { relation, activity, ...(quantity ? quantity.bound === "minimum"
    ? { offsetMin: quantity.minutes } : quantity.bound === "maximum"
      ? { offsetMax: quantity.minutes } : { offset: quantity.minutes } : {}) };
}

function localTimingArguments(context: HpsgClauseContext, selection: HpsgEventSelection,
  daughters: readonly HpsgEventComplement[] = selection.daughters): AdviceArgument[] {
  const first = daughters[0];
  if (daughters.some(daughter => daughter.quantity) ||
      selection.coordination === "disjunction" &&
      !daughters.every(daughter => daughter.relation === first.relation)) {
    return [{ role: AdviceArgumentRole.Time, text: selection.sourceText,
      authoredPhrase: true, span: selection.source }];
  }
  if (selection.coordination === "disjunction") return [{
    role: AdviceArgumentRole.Time, text: source(context, first.nominal.start, selection.end),
    relation: first.relation as AdviceRelation | undefined,
    span: sourceRange(context, first.nominal.start, selection.end)
  }];
  return daughters.map(daughter => ({
    ...(daughter.nominal.argument?.role === AdviceArgumentRole.Time ? daughter.nominal.argument : {}),
    role: AdviceArgumentRole.Time, text: source(context, daughter.nominal.start, daughter.nominal.end),
    // The selected native Event owns the timing code. The lexical
    // Time's text, translation and coding still belong to its argument.
    normalized: daughter.timing ? eventTimingNominalFacts(daughter.timing).nominalEvent ?? daughter.timing
      : daughter.nominal.event?.timing ?? (daughter.nominal.argument?.role === AdviceArgumentRole.Time
        ? daughter.nominal.argument.normalized : undefined),
    relation: daughter.relation as AdviceRelation | undefined ?? daughter.argumentRelation ?? daughter.nominal.argument?.relation,
    span: sourceRange(context, daughter.nominal.start, daughter.nominal.end)
  }));
}

function eventInstruction(context: HpsgClauseContext, selection: HpsgEventSelection,
  arguments_: readonly AdviceArgument[] | undefined,
  registered?: CanonicalAdditionalInstructionExpr): CanonicalAdditionalInstructionExpr {
  const instruction = registered ?? nominalInstruction(context, { ...selection, arguments: arguments_ });
  return { ...instruction, evidence: [{
    rule: "hpsg.cx.event." + selection.kind, lexicalCategory: "instruction",
    spans: [{ ...selection.source, text: selection.sourceText }]
  }] };
}

interface EventSelectionProposal {
  synsem: HpsgSynsem;
  material?: AdviceArgument;
}
type ActivityPredicatePort = "opaque" | "temporal" | { readonly subsequent: AdviceFrame };
// A projection may copy the Event while retaining its original source and
// daughters. Equal coordinates, or a different nominal at the same span,
// cannot reconstruct this ownership receipt.
const predicatePorts = new WeakMap<TextRange, WeakMap<readonly HpsgEventComplement[], ActivityPredicatePort>>();
export function registeredActivityPredicatePort(event: HpsgEventSelection): ActivityPredicatePort | undefined {
  return predicatePorts.get(event.source)?.get(event.daughters);
}
function registerActivityPredicatePort(event: HpsgEventSelection, port: ActivityPredicatePort) {
  let operands = predicatePorts.get(event.source);
  if (!operands) predicatePorts.set(event.source, operands = new WeakMap());
  operands.set(event.daughters, port);
}
/** Without punctuation, an independently instructed care action can follow
 * an Activity that names the immediately preceding medication Method. Bind
 * the original directive, not any later action sharing a word or position. */
function repeatedMethodCare(context: HpsgClauseContext, event: HpsgEventSelection, nominal: HpsgEventNominal): AdviceFrame | undefined {
  const targetStart = context.tokens[event.end]?.sourceStart, first = context.tokens[nominal.start]?.sourceStart;
  if (targetStart === undefined || first === undefined || !nominal.temporalActivity?.coding?.code) return;
  const reference = actionValencesEndingAtSource(context, event.source.end).find(v =>
    v.frame.span.start === first && v.definition?.administrationMethod && !v.frame.args.length &&
    !v.frame.polarity && !v.frame.modality);
  if (!reference) return;
  let target: AdviceFrame | undefined;
  for (const f of framesStartingAt(context, targetStart)) {
    const directive = intrinsicActionDirective(f);
    if (!directive?.explicit || directive.head.start <= f.span.start || !frameActionDefinition(f, context.options)?.procedural ||
        f.args.some(a => !!a.quantity)) continue;
    if (target) return;
    target = f;
  }
  if (!target) return;
  // Walk only the gap up to the immediately preceding original head.
  // An intervening independent Action prevents a later repeated word
  // from borrowing its earlier namesake's authority.
  for (let at = event.start - 1; at >= 0; at--) {
    let found = false;
    for (const f of framesStartingAt(context, context.tokens[at].sourceStart)) {
      if (f.span.end > event.source.start) continue;
      if (f.polarity || f.modality || !f.args.length ||
          frameActionDefinition(f, context.options) !== reference.definition ||
          coveringFrames(context, f.span.start, f.span.end).some(wider => wider.span.start < f.span.start &&
            (wider.polarity || wider.modality))) return;
      found = true;
    }
    if (found) return target;
  }
}
function selectionProposal(context: HpsgClauseContext, selection: HpsgEventSelection,
  distinctOffsets = false): EventSelectionProposal {
  const part = selection.kind === "complement" && selection.daughters.length === 1 ? selection.daughters[0] : undefined;
  if (part && !part.quantity && (part.relation === "before" || part.relation === "after")) {
    if (selection.representation === "condition") {
      if (selection.start === 0) registerActivityPredicatePort(selection, "opaque");
    } else if (part.nominal.temporalActivity && (!selection.start || afterSentenceBoundary(context, selection.start))) {
      registerActivityPredicatePort(selection, "temporal");
    } else if (part.nominal.temporalActivity) {
      const target = repeatedMethodCare(context, selection, part.nominal);
      if (target) registerActivityPredicatePort(selection, { subsequent: selectedActionOrigin(target) });
    }
  }
  if (selection.representation === "condition")
    return { synsem: { head: {}, valence: {}, cont: { eventSyntax: { kind: "phrase", selection } } } };
  const cont: HpsgSynsem["cont"] = { clauseKind: "administration",
    eventSyntax: { kind: "phrase", selection }, eventSelections: [selection] };
  const activity = selectedActivityTiming(selection);
  const occurrenceHeads = eventOccurrenceHeads(selection);
  const branches = selection.alternativeDaughters
    ? selection.alternativeDaughters.map(daughters => {
        const timings = daughters.map(selectedTiming);
        return timings.every((timing): timing is EventTiming => Boolean(timing))
          ? offsetSchedule(daughters[0].quantity, timings) : undefined;
      })
    : occurrenceHeads.map(daughter => {
        const timing = selectedTiming(daughter);
        return timing && offsetSchedule(daughter.quantity, [timing]);
      });
  const registered = registeredRelationInstruction(context, selection);
  const exactTiming = branches.every((branch): branch is HpsgScheduleFeature => Boolean(branch));
  if (!registered && (activity || exactTiming)) {
    let schedule: HpsgScheduleFeature;
    if (activity) schedule = { activityTiming: [activity] };
    else if (selection.coordination === "disjunction" && branches.length > 1)
      schedule = { eventAlternatives: branches as HpsgScheduleFeature[] };
    else {
      const first = branches[0] as HpsgScheduleFeature;
      // The shared Time of an instruction or an explicitly conflicting
      // count preserves both signed measures on the event daughters. A
      // scalar offset could represent only a single common displacement.
      const when: EventTiming[] = [];
      for (const branch of branches as HpsgScheduleFeature[]) for (const event of branch.when ?? []) when.push(event);
      schedule = { ...(distinctOffsets ? {} : first), when };
    }
    if (selection.daughters.some(daughter => daughter.recurring)) {
      const cadence = selection.daughters.find(daughter => daughter.cadence)?.cadence;
      if (cadence) Object.assign(schedule, cadence);
      else { schedule.period = 1; schedule.periodUnit = FhirPeriodUnit.Day; }
    }
    if (selection.kind === "daypart-relation") {
      schedule.frequency = selection.daughters.length; schedule.period = 1; schedule.periodUnit = FhirPeriodUnit.Day;
      schedule.timingCode = ["", "QD", "BID", "TID", "QID"][selection.daughters.length] || undefined;
    }
    schedule.sourceRanges = [selection.source];
    const anchors = activity ? undefined : occurrenceHeads.map(daughter => {
      const event = selectedTiming(daughter)!, facts = eventTimingNominalFacts(event);
      return { event, sourceRange: sourceRange(context, daughter.start, daughter.end),
        phraseRange: selection.source,
        ...(daughter.relation && daughter.relation !== "without"
          ? { relation: daughter.relation, nominalEvent: facts.nominalEvent }
          : daughter.bare ? facts : { ...facts, bare: undefined }),
        ...(daughter.nominal.event?.nominalEllipsis
          ? { nominalEllipsis: daughter.nominal.event.nominalEllipsis } : {}) };
    });
    const arguments_ = activity ? selectedEventArguments(context, selection) ?? [] : localTimingArguments(context, selection, occurrenceHeads);
    selection.timing = { schedule, arguments: arguments_, instruction: eventInstruction(context, selection, arguments_), anchors };
    if (activity && context.inheritedAdministration) selection.inheritedAdministration = true;
    const needsAdministration = Boolean(activity) && !selection.inheritedAdministration;
    selection.representation = needsAdministration ? "instruction" : "schedule";
    if (needsAdministration) {
      selection.arguments = arguments_;
      selection.instruction = selection.timing.instruction;
    }
    return { synsem: { head: { schedule: needsAdministration ? { ...schedule, attachmentClass: "procedure" } : schedule }, valence: {
      ...(needsAdministration ? { instructions: [selection.timing.instruction] } : {}), temporal: {
      ...(selection.daughters.some(daughter => daughter.recurring) ? { recurrenceRanges: [selection.source] } : {}),
      ...(anchors ? { eventAnchors: anchors } : {})
    } }, cont } };
  }
  selection.representation = "instruction";
  if (!registered) selection.arguments = selectedEventArguments(context, selection);
  // A known WITHOUT Action remains an actual complement until its enclosing
  // head selects it. Only that head can determine the governed polarity.
  if (!registered && selection.daughters.every(daughter => daughter.relation === "without" &&
      daughter.nominal.action && daughter.nominal.actionSynsem))
    return { synsem: { head: {}, valence: {}, cont } };
  selection.instruction = eventInstruction(context, selection, selection.arguments, registered);
  const material = selection.arguments?.length === 1 ? selection.arguments[0] : undefined;
  const occurrence = !registered && material && material.relation === AdviceRelation.With &&
    (material.role === AdviceArgumentRole.Material || material.role === AdviceArgumentRole.Substance) &&
    selection.kind === "complement" && selection.daughters.length === 1 &&
    selection.daughters[0].nominal.argument === material ? material : undefined;
  return { synsem: { head: {}, valence: { instructions: [selection.instruction] }, cont }, material: occurrence };
}
function currentSelection(context: HpsgClauseContext, proposal: EventSelectionProposal): HpsgSynsem {
  const { synsem, material } = proposal, inventory = context.clinicalCache.eventDaughters;
  // Each actual demand still reads and publishes the current material occurrence.
  if (inventory && material && canPlanNativeUnification(context.deps)) {
    const selection = synsem.cont.eventSelections![0];
    const occurrences = inventory.materials ??= new Map();
    const prior = occurrences.get(material);
    if (prior?.context === context && equalStructuredValues(prior.selection, selection))
      return { head: {}, valence: { instructions: [prior.selection.instruction!] }, cont: {
        ...synsem.cont, eventSyntax: { kind: "phrase", selection: prior.selection }, eventSelections: [prior.selection]
      } };
    occurrences.set(material, { context, selection });
  }
  const selection = synsem.cont.eventSelections?.[0];
  if (selection && canPlanNativeUnification(context.deps)) {
    const closed = closedInstructionEventSource(context.deps, selection);
    if (closed !== selection) return {
      ...synsem, valence: closed.instruction ? { ...synsem.valence, instructions: [closed.instruction] } : synsem.valence,
      cont: { ...synsem.cont, eventSyntax: { kind: "phrase", selection: closed }, eventSelections: [closed] }
    };
  }
  return synsem;
}
function selectionSynsem(context: HpsgClauseContext, selection: HpsgEventSelection,
  distinctOffsets = false): HpsgSynsem {
  return currentSelection(context, selectionProposal(context, selection, distinctOffsets));
}

type EventResult = HpsgEventSyntax |
  { kind: "offset-groups"; groups: HpsgEventSelection[]; shared: HpsgEventSelection; links: readonly TextRange[] } |
  { kind: "meal-qualifier"; nominal: HpsgEventNominal } |
  { kind: "measured-clock"; clock: HpsgClockDaughter };
interface EventConclusion {
  type: HpsgType;
  syntax: EventResult;
  activity?: { prior: HpsgSynsem; bind(current: HpsgSynsem): HpsgSynsem };
  headSide: "left" | "right";
}
type EventFact = EventConclusion | "article" | "calendar";

/** Only independently headed, executable Time can own one position.
 * A bare noun, unresolved range, shared recurrence or Activity is not a peer. */
function localPositionDaughter(daughter: HpsgEventComplement): boolean {
  return !!daughter.nominal.event && !daughter.unresolved &&
    !daughter.quantity?.ranged && !daughter.quantity?.bound && !daughter.quantity?.comparator &&
    !daughter.cadence && !daughter.recurring && (daughter.relation === "before" || daughter.relation === "after" ||
      !daughter.relation && !daughter.quantity && (daughter.argumentRelation === AdviceRelation.On ||
        daughter.nominalRelation === AdviceRelation.On));
}

function localPositionSelection(value: HpsgEventSyntax | undefined): HpsgEventSelection | undefined {
  if (!value) return;
  if (value.kind === "positions") {
    if (value.cadence || !value.shared.cont.eventSyntax) return;
    value = value.shared.cont.eventSyntax;
  }
  if (value.kind !== "phrase" || value.selection.representation !== "schedule" ||
      value.selection.coordination === "disjunction" || value.selection.alternativeDaughters) return;
  for (const daughter of value.selection.daughters) if (daughter.bare || !localPositionDaughter(daughter)) return;
  return value.selection;
}

/** An existing neutral clause connector can mark local independently headed
 * Time. A sentence stop requires a closed position series with one measured owner. */
export function localPositionBoundary(sign: HpsgSign): boolean {
  const token = sign.tokens[0], { cont } = sign.synsem, markers = cont.instructionRelationMarkers;
  return sign.type === "connector-sign" && !sign.construction && sign.tokens.length === 1 && !sign.warnings?.length &&
    token.kind === LexKind.Separator && hardConditionDelimiter(token) &&
    (!isSentenceBoundaryChar(token.original, 0) || !!sign.positionSeriesOwner) &&
    !cont.coordinationMarker && markers?.length === 1 && markers[0].implicit === true &&
    relationHasSemanticClass(markers[0].kind, "sequence");
}

function localPositionPair(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign,
  before: HpsgEventSelection, after: HpsgEventSelection, marker?: string): EventFact | undefined {
  if (before.start !== left.span.start || before.end !== left.span.end || after.end !== right.span.end ||
      (marker ? after.start <= before.end : after.start !== before.end)) return;
  const following = marker ? [{ ...after.daughters[0], connector: marker, positionBoundary: true as const },
    ...after.daughters.slice(1)] : after.daughters;
  return eventMother(context, left, "event-coordination-phrase", { kind: "phrase",
    selection: selection(context, before.start, after.end, [...before.daughters, ...following], "coordination", "conjunction") });
}

function eventMother(context: HpsgClauseContext, left: HpsgSign, type: HpsgType, syntax: EventResult,
  headSide: "left" | "right" = "left"): EventConclusion | undefined {
  // A material accompaniment has no temporal offset slot. Its nominal
  // may still own a quantity, and a separate Duration can govern the course.
  if (syntax.kind === "phrase") for (const daughter of syntax.selection.daughters) {
    // The calendar determiner selects an Event, including a qualified
    // meal. It cannot turn an Activity or its Action reading into a day.
    if (daughter.recurring === "calendar" && !daughter.nominal.event && daughter.nominal.kind !== "qualified-meal")
      return undefined;
    if (daughter.quantity && daughter.relation === "with" &&
        (daughter.nominal.kind === "substance" || daughter.nominal.kind === "material") &&
        !daughter.nominal.event && !daughter.nominal.temporalActivity) return undefined;
  }
  // Activity schedule alternatives are separate regimen daughters. The
  // event-offset choice construction represents exact EventTiming anchors;
  // it cannot collapse an Activity/calendar choice into one instruction row.
  if (syntax.kind === "phrase" && syntax.selection.kind === "coordination" &&
      syntax.selection.coordination === "disjunction" &&
      // A completed WITHOUT list is one governed Activity, not an executable
      // alternative schedule. Its actual Action daughters retain that scope.
      !syntax.selection.daughters.every(daughter => daughter.relation === "without" &&
        completedActivityAction(daughter.nominal)) &&
      syntax.selection.daughters.some(daughter => daughter.nominal.temporalActivity) &&
      !syntax.selection.daughters.every((daughter, index, daughters) =>
        daughter.nominal.kind === "activity" && daughter.relation === daughters[0].relation &&
        (!index || daughter.bare && !LIST_SEPARATORS.has(daughter.connector)))) return undefined;
  if (syntax.kind === "phrase" && syntax.selection.coordination === "conjunction") {
    const daughters = syntax.selection.daughters;
    // Different overt timing measures require the existing regimen conjunction
    // construction. One recurrence cannot assign its first offset to both.
    if (distinctPositionOffsets(daughters) && daughters.every(daughter => selectedTiming(daughter))) {
      // A single nominal can discharge both overt directional heads.
      // Retain each measured adjunct until the Amount selects the pair.
      const heads = left.synsem.cont.eventSyntax;
      if (!daughters.every(daughter => localPositionDaughter(daughter))) return;
      // Independently headed Events contribute an ordered position each.
      // Coordinated directional heads can still share one original nominal;
      // in that reading the head itself supplies the link's left endpoint.
      const positions = syntax.selection.kind === "relation-coordination" && heads?.kind === "head" &&
          heads.coordination === "conjunction" ? heads.heads
        : syntax.selection.kind === "coordination" && daughters.every((d, i) =>
            !d.bare && (!i || !d.connector || d.positionBoundary || LIST_SEPARATORS.has(d.connector) ||
              coordinationConnectorKind(d.connector) === "conjunction")) ? daughters : undefined;
      if (!positions || positions.length < 2) return;
      const groups: HpsgEventSelection[] = [], links: TextRange[] = [];
      let found = 0;
      for (let i = 0; i < positions.length; i++) {
        const head = positions[i], begin = found;
        const previous = i ? positions[i - 1] : undefined;
        if (previous) {
          if (previous.end > head.start) return;
          const boundary = context.tokens[head.start].sourceStart;
          links.push(previous.end === head.start ? { start: boundary, end: boundary }
            : sourceRange(context, previous.end, head.start));
        }
        while (found < daughters.length && daughters[found].start === head.start) found++;
        if (found === begin) return;
        const group = daughters.slice(begin, found), single = group.length === 1;
        groups.push(selection(context, head.start, group[group.length - 1].end,
          group, single ? "complement" : "coordination", single ? undefined : "conjunction"));
      }
      if (found !== daughters.length) return;
      syntax = { kind: "offset-groups", groups, shared: syntax.selection, links };
    }
  }
  return { type, syntax, headSide };
}

// Keep immutable selections on the actual supported offer; resolve live material ownership on every attempt.
function eventProposal(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign, fact: EventConclusion,
  select: (selection: HpsgEventSelection, distinctOffsets?: boolean) => EventSelectionProposal) {
  const { type, headSide } = fact;
  const groups = fact.syntax.kind === "offset-groups" ? {
    modifiers: fact.syntax.groups.map(group => select(group)),
    shared: select(fact.syntax.shared, true)
  } : undefined;
  const phrase = fact.syntax.kind === "phrase" ? select(fact.syntax.selection) : undefined;
  return () => {
    const syntax = fact.syntax.kind === "offset-groups" ? {
      kind: "positions" as const,
      modifiers: groups!.modifiers.map(group => currentSelection(context, group)),
      shared: currentSelection(context, groups!.shared), links: fact.syntax.links
    } : fact.syntax;
    let synsem: HpsgSynsem = syntax.kind === "measured-clock" ? {
      ...right.synsem,
      // A displaced limit contributes its selected clock valence, never
      // the unshifted clock as a free administration point or shared cadence.
      head: {},
      valence: { ...right.synsem.valence, temporal: { ...right.synsem.valence.temporal, clocks: [syntax.clock] } }
    } : syntax.kind === "meal-qualifier" ? {
      head: left.synsem.head, cont: { ...left.synsem.cont, eventSyntax: undefined },
      valence: { ...left.synsem.valence, instructions: [{ attachment: "administration",
        text: source(context, syntax.nominal.start, syntax.nominal.end) }] }
    } : syntax.kind === "phrase" ? currentSelection(context, phrase!)
      : { head: {}, valence: {}, cont: { eventSyntax: syntax } };
    const requirements = [...(left.synsem.nonlocal?.scopeRequirements ?? []),
      ...(right.synsem.nonlocal?.scopeRequirements ?? [])];
    if (requirements.length) synsem = { ...synsem, nonlocal: { scopeRequirements: [...new Set(requirements)] } };
    const construction: HpsgSign["construction"] = {
      kind: syntax.kind === "meal-qualifier" ? "head-adjunct"
        : type === "event-coordination-phrase" ? "coordination" : "head-complement",
      operation: "unify", headSide, leftType: left.type, rightType: right.type
    };
    return { syntax, synsem, construction };
  };
}
type EventProposal = ReturnType<typeof eventProposal>;

// Current admission, FS, rank and evidence still use the supporting daughters.
function realizeEvent(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign,
  fact: EventConclusion, proposal: EventProposal, acceptMother?: HpsgMotherAcceptance): HpsgSign | undefined {
  const { type, headSide } = fact, { syntax, synsem, construction } = proposal();
  if (acceptMother && !acceptMother(type, left.span.start, right.span.end, synsem,
      left.tokens.length + right.tokens.length, left.score + right.score + 8,
      evidenceLength(left) + evidenceLength(right) + 1, undefined, undefined, { construction })) return undefined;
  const fs = combineSignFeatureStructures(left.fs, right.fs, type, headSide, synsem);
  if (!fs) return undefined;
  const tokens = left.tokens.concat(right.tokens), consumedTokenIndices = tokens.map(token => token.index);
  const history = new EvidenceHistory(left, right, [{
    rule: "hpsg.cx.event." + syntax.kind, tokenIndices: consumedTokenIndices,
    ...(syntax.kind === "phrase" && synsem.cont.eventSyntax?.kind === "phrase" &&
        opaqueWorkflowArgument(synsem.cont.eventSyntax.selection)
      ? { lexicalCategory: "instruction" as const } : {}),
    ...(synsem.head.schedule ? { scheduleFields: Object.keys(synsem.head.schedule).filter(key =>
        key !== "sourceRanges" && key !== "attachmentClass") as NonNullable<HpsgSign["evidence"][number]["scheduleFields"]> } : {})
  }]);
  return history.attach({ type, synsem, fs, tokens, span: { start: left.span.start, end: right.span.end },
    construction, consumedTokenIndices, get evidence() { return history.read(); }, score: left.score + right.score + 8 });
}
/** A pending Activity retains its completed selected Action without making it
 * executable. The actual WITHOUT governor licenses that Action as its body. */
function completedActivityAction(nominal: HpsgEventNominal): AdviceFrame | undefined {
  const actions = nominal.actionSynsem?.valence.instructionActions;
  return nominal.action ?? (actions?.length === 1 ? actions[0] : undefined);
}
function selection(context: HpsgClauseContext, start: number, end: number,
  daughters: readonly HpsgEventComplement[], kind: HpsgEventSelection["kind"],
  coordination?: HpsgEventSelection["coordination"]): HpsgEventSelection {
  let selected = daughters;
  for (let index = 0; index < daughters.length; index++) {
    const daughter = daughters[index];
    if (daughter.relation !== "without" || daughter.nominal.action) continue;
    const action = completedActivityAction(daughter.nominal);
    if (!action) continue;
    if (selected === daughters) selected = daughters.slice();
    (selected as HpsgEventComplement[])[index] = {
      ...daughter, nominal: { ...daughter.nominal, action }
    };
  }
  const initialActivity = selected.length === 1 &&
    (selected[0].nominal.kind === "activity" || selected[0].nominal.event) &&
    (selected[0].relation === "before" || selected[0].relation === "after") &&
    (!start || /^[;.!?]$/u.test(context.tokens[start - 1].original)) &&
    end < context.limit && normalizeTokenLower(context.tokens[end]) === ",";
  return { kind, start, end, daughters: selected, source: sourceRange(context, start, end),
    sourceText: source(context, start, end), ...(initialActivity ? { initialActivity: true as const } : {}),
    ...(coordination ? { coordination } : {}) };
}
/** Refinement preserves the actual daughter incidence of each authored alternative. */
function refineSelection(context: HpsgClauseContext, start: number, end: number,
  prior: HpsgEventSelection, daughters: readonly HpsgEventComplement[]): HpsgEventSelection {
  const next = selection(context, start, end, daughters, prior.kind, prior.coordination);
  if (prior.alternativeDaughters) {
    const replacements = new Map<HpsgEventComplement, HpsgEventComplement>();
    for (let index = 0; index < prior.daughters.length; index++)
      replacements.set(prior.daughters[index], next.daughters[index]);
    next.alternativeDaughters = prior.alternativeDaughters.map(group =>
      group.map(daughter => replacements.get(daughter)!));
  }
  return next;
}
/** An actual regimen Time slot selects a complete registered Event nominal.
 * This closes only that lexical operand; it does not admit a free bare Event. */
export function selectedRegimenEventNominal(
  context: HpsgClauseContext, start: number, end: number, timing: EventTiming
): HpsgSynsem | undefined {
  const nominal = eventNominalCandidates(context, start).find(value =>
    value.end === end && value.event?.timing === timing);
  if (!nominal) return undefined;
  return selectionSynsem(context, selection(context, start, end,
    [{ start, end, nominal, connector: "", ...eventTimingNominalFacts(timing).bare ? { bare: true as const } : {} }],
    "complement"));
}
function adjacentFixedMeal(context: HpsgClauseContext, start: number, cut: number) {
  if (cut <= start || cut >= context.limit ||
      context.tokens[cut - 1].sourceEnd !== context.tokens[cut].sourceStart) return;
  const event = eventTimingExpressionAt(context.tokens, start, context.state.consumed, context.limit);
  if (!event?.nominalEllipsis || start + event.length !== cut + 1) return;
  const tail = resolveEventTimingExpression([normalizeTokenLower(context.tokens[cut])]);
  if (tail && event.nominalEllipsis[tail.timing] === event.timing) return { event, tail };
}

/** A compact fixed meal nominal has one temporal argument. Its noun
 * cannot separately discharge WITH as a Substance while its adjacent
 * daypart supplies a second Time. Keep independent materials, selected
 * procedural arguments and caller-defined nominals available. */
function splitsFixedMeal(context: HpsgClauseContext, nominal: HpsgEventNominal): boolean {
  return nominal.kind === "substance" && !!nominal.argument?.conceptId && !nominal.argument.quantity &&
    !nominal.argument.relation && !nominal.adjuncts && !nominal.locations && !nominal.action &&
    !!adjacentFixedMeal(context, nominal.start, nominal.end) &&
    !callerSelectedNominal(context, nominal.start, nominal.end);
}

/** A genuinely contiguous registered compound can have ordinary lexical
 * subparts. Its separate external provider meanings are not subparts. */
export function fixedMealOperand(context: HpsgClauseContext, nominal: HpsgEventNominal) {
  const { start, end } = nominal, cut = end - 1;
  if (nominal.kind !== "event" || !nominal.event || start >= cut) return;
  const compound = adjacentFixedMeal(context, start, cut);
  if (!compound || compound.event.timing !== nominal.event.timing || !compound.event.nominalEllipsis ||
      callerSelectedNominal(context, start, end) || callerSelectedNominal(context, start, cut) ||
      callerSelectedNominal(context, cut, end)) return;
  const base = eventTimingExpressionAt(context.tokens, start, context.state.consumed, cut);
  if (base && start + base.length === cut) return { cut, head: base.timing, tail: compound.tail.timing };
}

function acceptsNominal(head: HpsgEventHead, nominal: HpsgEventNominal): boolean {
  if (nominal.siteValence === "nominal") return false;
  // A registered action may fill a temporal activity argument. WITHOUT keeps
  // its action-head valence and cannot turn that verb into an opaque noun.
  if (nominal.kind === "activity") return head.unresolved && Boolean(head.quantity) ||
    head.relation === "before" || head.relation === "after" ||
    // An overt non-offset governor can select a complete registered Activity
    // as an Action argument without creating a medication schedule.
    relationHasGrammarFeature(head.argumentRelation, "activityFallback") &&
      nominal.argument?.role === AdviceArgumentRole.Activity && Boolean(nominal.temporalActivity) ||
    head.relation === "without" && Boolean(completedActivityAction(nominal)) ||
    head.relation === "with" && nominal.argument?.role === AdviceArgumentRole.Activity &&
      nominal.argument.relation === AdviceRelation.With;
  if (head.cadence) return nominal.kind === "qualified-meal" || Boolean(nominal.event && nominal.event.timing !== EventTiming.Immediate);
  if (head.unresolved) return Boolean(head.quantity || head.recurring && nominal.kind === "qualified-meal" || head.recurring && nominal.event &&
    (nominal.event.timing === EventTiming.Meal || nominal.event.timing === EventTiming["Before Meal"] ||
      nominal.event.timing === EventTiming["After Meal"]));
  if (head.nominalRelation) return nominal.argument?.role === AdviceArgumentRole.MealState;
  if (head.relation === "without") return nominal.kind !== "event" ||
    Boolean(nominal.event && MEAL_TIMING_BY_RELATION.get("with")?.has(nominal.event.timing));
  if (nominal.kind === "opaque") return head.relation === "with" ||
    Boolean((head.quantity || nominal.adjuncts?.length) &&
      (head.relation === "before" || head.relation === "after"));
  if (nominal.kind === "substance" || nominal.kind === "material") return head.relation === "with" ||
    Boolean(head.argumentRelation && nominal.argument?.relation === head.argumentRelation);
  if (nominal.event && head.relation)
    // A registered Time remains a complete directional complement even when
    // that relation has no executable EventTiming alias.
    return Boolean(eventTimingForRelation(nominal.event, nominal.lead, head.relation)) ||
      (head.relation === "before" || head.relation === "after") &&
        nominal.argument?.role === AdviceArgumentRole.Time;
  return true;
}
/** The native head's necessary nominal valence: only a still-open opaque
 * predicate can be selected without the ordinary governed noun features. */
export function eventNominalValence(context: HpsgClauseContext, heads: readonly HpsgEventHead[], nominal: HpsgEventNominal): "condition" | "complement" | undefined {
  const head = heads[0];
  if (heads.length === 1 && (head.relation === "before" || head.relation === "after") &&
    !head.quantity && !head.recurring && !head.cadence && !head.unresolved &&
    nominal.kind === "opaque" && !nominal.argument && !nominal.adjuncts?.length &&
    !nominal.action && !nominal.actionSynsem && !nominal.locations?.length &&
    !nominal.siteValence && !nominal.administrationRange) {
    // An entire registered sequencer supplies no opaque Activity noun.
    // Longer and independently recognized complements keep their valence.
    if (sequenceConnectorEnd(context.tokens, head.start) === nominal.end) return;
    return "condition";
  }
  for (const governor of heads) if (!acceptsNominal(governor, nominal)) return;
  return "complement";
}

function asComplements(value: HpsgEventSyntax): readonly HpsgEventComplement[] | undefined {
  if (value.kind === "phrase") return value.selection.daughters;
  if (value.kind === "nominal") return [{
    start: value.nominal.start, end: value.nominal.end, nominal: value.nominal, connector: "",
    ...(!value.nominal.event || eventTimingNominalFacts(value.nominal.event.timing).bare ? { bare: true as const } : {})
  }];
  return undefined;
}

/** A bare nominal can supply a left boundary only if it can be
 * selected without a preceding governor. Internal Site, product and
 * material complements still project the nominal. A coordinated tail
 * must accept its first daughter under the same native head equation.
 * A timed nominal also has the independent daypart and offset rules. */
export function needsLeftEventGovernor(value: HpsgEventSyntax | undefined): boolean {
  return value?.kind === "nominal" && !value.nominal.event &&
    !acceptsNominal(asComplements(value)![0], value.nominal);
}

// Only the original noun/product equation certifies this compound.
const completedActivityProducts = new WeakSet<AdviceArgument>();

export function selectedActivityProductNominal(nominal: HpsgEventNominal): boolean {
  return nominal.kind === "activity" && !!nominal.argument && completedActivityProducts.has(nominal.argument);
}

/** The actual noun and complement daughters retain one complete Activity.
 * Their codes describe constituents, never an invented code for the whole. */
function completedActivityNominal(context: HpsgClauseContext, nominal: HpsgEventNominal,
  end: number, complement: AdviceArgument): HpsgEventNominal {
  const head = nominal.argument;
  const components: NonNullable<AdviceArgument["components"]> = head?.components?.slice() ?? [{
    role: "head", text: head?.text ?? source(context, nominal.start, nominal.end),
    ...(head?.coding ? { coding: head.coding } : {})
  }];
  components.push({ role: "qualifier", text: complement.text,
    ...(complement.coding ? { coding: complement.coding } : {}) });
  return { ...nominal, end, temporalActivity: undefined,
    argument: { role: AdviceArgumentRole.Activity, text: source(context, nominal.start, end),
      span: sourceRange(context, nominal.start, end), components } };
}

function appendClockComponents(context: HpsgClauseContext, right: HpsgSign, clock: HpsgClockDaughter,
  initial: boolean, components: NonNullable<AdviceArgument["components"]>): boolean {
  if (!clock.arguments?.length || clock.arguments.length !== clock.values.length) return false;
  let cursor = 0;
  let end = clock.sourceRange.start;
  for (let index = 0; index < clock.arguments.length; index++) {
    const arg = clock.arguments[index];
    if (arg.role !== AdviceArgumentRole.Time || !arg.span || arg.normalized !== clock.values[index] ||
        arg.span.start < end || arg.span.end > clock.sourceRange.end ||
        arg.relation !== AdviceRelation.On && (initial || arg.relation !== undefined)) return false;
    // A Clock daughter can itself own a conjunctive list. The selected
    // lexical proof must cover the actual linker between adjacent times.
    if (index) {
      while (cursor < right.tokens.length && right.tokens[cursor].sourceEnd <= end) cursor++;
      const token = right.tokens[cursor];
      if (!token || token.sourceStart < end || right.tokens[cursor + 1]?.sourceStart !== arg.span.start ||
          !eventPlan(context).evidence(right).conjunctions?.has(token.index)) return false;
      components.push({ role: "qualifier", text: normalizeTokenLower(token) });
    }
    components.push({ role: "head", text: clock.values[index] });
    end = arg.span.end;
  }
  return end === clock.sourceRange.end;
}

// Event ports and clinical closure both ask for the first occurrence
// of an exact argument object. Equal values on other frames do not bind.
const argumentPositions = new WeakMap<AdviceArgument[], Map<AdviceArgument, number>>();
function argumentPosition(action: AdviceFrame, argument: AdviceArgument): number {
  const args = action.args;
  let positions = argumentPositions.get(args);
  if (!positions) {
    argumentPositions.set(args, positions = new Map());
    for (let i = 0; i < args.length; i++) if (!positions.has(args[i])) positions.set(args[i], i);
  }
  return positions.get(argument) ?? -1;
}

/** A quantified reference may own a single alternative Time argument.
 * Both Clock daughters and the explicit linker must close that exact
 * argument before the Action can serve as an Event nominal. */
function selectedClockAlternative(context: HpsgClauseContext, right: HpsgSign, action: AdviceFrame):
  { argument: AdviceArgument; components?: NonNullable<AdviceArgument["components"]> } | undefined {
  const { head, valence, cont } = right.synsem;
  const marker = cont.coordinationMarker, link = marker?.sourceRange;
  const binding = head.dose?.actionBinding, clocks = valence.temporal?.clocks;
  if (!link || marker?.coordination !== "disjunction" || marker.implicit ||
      binding?.frame !== action || argumentPosition(action, binding.argument) < 0 ||
      clocks?.length !== 2) return undefined;
  const [first, second] = clocks;
  if (first.sourceRange.end > link.start || link.end > second.sourceRange.start) return undefined;
  let connector: string | undefined;
  for (const token of right.tokens) {
    if (token.sourceStart < first.sourceRange.end || token.sourceEnd > second.sourceRange.start) continue;
    if (token.sourceStart < link.start || token.sourceEnd > link.end) return undefined;
    if (token.sourceStart === link.start && token.sourceEnd === link.end)
      connector = normalizeTokenLower(token);
  }
  const components: NonNullable<AdviceArgument["components"]> = [];
  for (const clock of clocks) {
    if (clock.owner !== action || clock.selectedScope !== "administration") return undefined;
    if (clock === second && connector) components.push({ role: "qualifier", text: connector });
    if (!appendClockComponents(context, right, clock, clock === first, components)) return undefined;
  }
  const start = first.arguments![0].span!.start, end = second.sourceRange.end;
  const argument = action.args.find(arg => arg.role === AdviceArgumentRole.Time && arg.relation === AdviceRelation.On &&
      arg.span?.start === start && arg.span.end >= end);
  if (!argument) return undefined;
  return { argument, components: connector ? components : undefined };
}

function clockListArgument(argument: AdviceArgument, components: NonNullable<AdviceArgument["components"]>): AdviceArgument {
  if (!argument.components && !argument.i18n && !argument.coding && !argument.codings && !argument.conceptId) {
    const links = components.filter(value => value.role === "qualifier")
      .map(value => ACTION_COORDINATION_CONNECTOR_I18N[value.text]);
    const i18n = composeLocalizedRecords(links, (words, locale) => {
      let next = 0;
      return components.map(value => value.role === "head" ? value.text : words[next++])
        .join(localeRealizationProfile(locale).quantitySeparator);
    });
    if (i18n) return { ...argument, normalized: argument.text.toLowerCase(), components, i18n };
  }
  return argument;
}

/** A quantified Activity's own Time can remain open after a complete clock.
 * Only a selected disjunctive linker followed by another bare lexical Clock
 * extends that argument. Neither daughter is a regimen branch. */
function eventMarker(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign,
  kind: "article" | "calendar", observe?: HpsgMotherAcceptance["observeLive"]): HpsgSign | undefined {
  const type = "head-marker-phrase", tokens = left.tokens.concat(right.tokens);
  let synsem: HpsgSynsem, dependent = false;
  if (kind === "article") {
    const registered = registeredArticleSiteSynsem(context, tokens);
    const nominalSite = registered?.valence.site ?? right.synsem.valence.site!;
    if (!registered) {
      const cache = context.clinicalCache;
      observe?.(() => cache.leftDependentFragments, cache, "leftDependentFragments");
      const fragments = cache.leftDependentFragments;
      if (fragments) observe?.(() => fragments.has(right), fragments, right);
      dependent = fragments?.has(right) === true;
    }
    synsem = { ...right.synsem,
      ...(registered ? { head: { ...right.synsem.head, route: registered.head.route } } : {}),
      valence: { ...right.synsem.valence, site: { ...nominalSite,
        nominalRange: { start: tokens[0].sourceStart, end: tokens[tokens.length - 1].sourceEnd }
      } }
    };
  } else {
    const calendar = right.synsem, calendarConstraints = calendar.valence.temporal!.constraints!;
    // The governed Calendar owns the actual On daughter, while its weekday
    // value retains the original nominal source. Later Time completion reads
    // this selected phrase extent rather than only the noun's extent.
    const first = context.tokens[right.span.start].sourceStart;
    // The complete Calendar vector owns every selected weekday. A trailing
    // relation marker remains its own daughter outside that Time extent.
    const calendarEnd = Math.max(...calendarConstraints.map(value => value.sourceRange.end));
    synsem = { ...calendar, valence: { ...calendar.valence,
      temporal: { ...calendar.valence.temporal, constraints: calendarConstraints.map(value =>
        value.sourceRange.start === first ? { ...value, sourceRange: {
          start: context.tokens[left.span.start].sourceStart,
          end: calendarEnd
        } } : value) } } };
  }
  const fs = combineSignFeatureStructures(left.fs, right.fs, type, "right", synsem);
  if (!fs) return;
  const consumedTokenIndices = Array.from(new Set([...left.consumedTokenIndices, ...right.consumedTokenIndices]));
  const history = new EvidenceHistory(left, right, [{
    rule: kind === "article" ? "hpsg.cx.site.nominal-article" : "hpsg.cx.calendar.governor",
    tokenIndices: consumedTokenIndices
  }]);
  // Inherit the actual right-hand features without spreading its
  // evidence getter. The marker changes only the grammatical shell.
  const mother = history.attach({ type, fs, tokens, synsem,
    ...(right.ownedScheduleDaughterStart !== undefined ? { ownedScheduleDaughterStart: right.ownedScheduleDaughterStart } : {}),
    ...(right.selectedScheduleDaughters ? { selectedScheduleDaughters: right.selectedScheduleDaughters } : {}),
    ...(right.choiceClockStops ? { choiceClockStops: right.choiceClockStops } : {}),
    ...(right.prohibitedAlternative ? { prohibitedAlternative: right.prohibitedAlternative } : {}),
    ...(right.siteTokenIndices ? { siteTokenIndices: right.siteTokenIndices } : {}),
    ...(right.warnings ? { warnings: right.warnings } : {}),
    span: { start: left.span.start, end: right.span.end },
    construction: { kind: "head-marker", operation: "unify", headSide: "right",
      leftType: left.type, rightType: right.type },
    consumedTokenIndices, get evidence() { return history.read(); }, score: left.score + right.score + 1 });
  if (dependent) recordProcedureDependency(context, "leftDependentFragments", mother);
  return mother;
}

function extendReferenceTime(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign,
  open: Extract<HpsgEventSyntax, { kind: "clock-reference" }>): EventFact | undefined {
  const { nominal, argument, link } = open;
  const inner = nominal.actionSynsem!, action = nominal.action!, temporal = inner.valence.temporal!;
  if (!link) {
    const connector = right.synsem.cont.eventSyntax;
    if (connector?.kind !== "connector" || connector.coordination !== "disjunction") return undefined;
    // Ordinary binary markers already select both clocks in the Action.
    // Event-only links and subsequent coordinators require their own slot.
    if (temporal.clocks!.length === 1 && ACTION_COORDINATION_CONNECTORS.has(connector.connector)) return undefined;
    return eventMother(context, left, "event-coordination-tail", {
      ...open, link: { connector: connector.connector, range: sourceRange(context, right.span.start, right.span.end) }
    });
  }
  const clocks = right.synsem.valence.temporal?.clocks;
  if (right.type !== "schedule-sign" || right.construction || clocks?.length !== 1) return undefined;
  const clock = clocks[0], range = sourceRange(context, right.span.start, right.span.end);
  const prior = inner.head.schedule, selected = right.synsem.head.schedule;
  if (!prior?.timeOfDay || !prior.sourceRanges || selected?.timeOfDay !== clock.values ||
      selected.sourceRanges?.length !== 1 || selected.sourceRanges[0].start !== range.start ||
      selected.sourceRanges[0].end !== range.end) return undefined;
  const components = open.components.slice();
  components.push({ role: "qualifier", text: link.connector });
  if (clock.owner || clock.selectedScope || clock.relation || range.end > argument.span!.end ||
      clock.sourceRange.start !== range.start || clock.sourceRange.end !== range.end ||
      clock.arguments?.[0]?.span?.start !== range.start ||
      !appendClockComponents(context, right, clock, false, components)) return undefined;
  const marker = inner.cont.coordinationMarker;
  const coordinationRanges = temporal.coordinationRanges?.slice() ?? [];
  if (marker?.sourceRange) coordinationRanges.push({ ...marker.sourceRange, coordination: marker.coordination });
  coordinationRanges.push({ ...link.range, coordination: "disjunction" });
  // Keep the inner head's clock inventory and its selected ranges complete.
  // The Event owns this head. Its alternatives never schedule the outer dose.
  const bound: HpsgSynsem = { ...inner, cont: { ...inner.cont, coordinationMarker: undefined },
    head: { ...inner.head, schedule: { ...prior,
      timeOfDay: Array.from(new Set([...prior.timeOfDay, ...selected.timeOfDay])),
      sourceRanges: [...prior.sourceRanges, ...selected.sourceRanges] } },
    valence: { ...inner.valence, temporal: { ...temporal, coordinationRanges, clocks: [
      ...temporal.clocks!, { ...clock, owner: action, selectedScope: "administration" }
    ] } } };
  if (range.end < argument.span!.end)
    return eventMother(context, left, "event-nominal-phrase", {
      ...open, nominal: { ...nominal, end: right.span.end, actionSynsem: bound }, components, link: undefined
    });
  const time = clockListArgument(argument, components);
  const completed = time === argument ? action : preserveSelectedActionOrigin(action, {
    ...action, args: action.args.map(value => value === argument ? time : value)
  });
  const text = source(context, nominal.start, right.span.end);
  const concept = resolveMedicationInstructionConcept(text, context.options);
  const span = sourceRange(context, nominal.start, right.span.end);
  const daughter: HpsgEventNominal = {
    ...nominal, end: right.span.end, action: completed,
    actionSynsem: publishSelectedActionOccurrences(bound, bound.head.method, [completed]),
    argument: concept?.role === AdviceArgumentRole.Activity
      ? { ...argumentFromConceptDefinition(concept, text), span } : { role: AdviceArgumentRole.Activity, text, span }
  };
  return eventMother(context, left, "event-complement-phrase", { kind: "phrase",
    selection: selection(context, left.span.start, right.span.end,
      [{ ...open.head, end: right.span.end, nominal: daughter, connector: "" }], "complement") });
}

// An authored token must be wholly inside one selected range. In
// particular, adjacent ranges cannot jointly license a crossing token.
function eventCoverage(ranges: TextRange[]) {
  if (ranges.length === 1) {
    const range = ranges[0];
    return (start: number, end: number) => range.start <= start && end <= range.end;
  }
  return containingRanges(ranges);
}

function coordinatedActivityCoverage(right: HpsgSign, actions: readonly AdviceFrame[],
  links: NonNullable<HpsgSynsem["valence"]["instructionCoordinations"]>): boolean {
  const ranges = actions.map(action => action.span);
  for (const link of links) if (!link.implicit) ranges.push(link.sourceRange);
  const covers = eventCoverage(ranges);
  return right.tokens.every(token => covers(token.sourceStart, token.sourceEnd));
}

/** Strict intersection with previously retained Time arguments. A
 * query asks for the maximum end among starts strictly before its end.
 * Each node stores one occupied start and splits the remaining starts
 * at the midpoint of its source interval. Only the split containing the
 * query boundary needs descent, even for arbitrarily ordered insertions. */
class TimeSpans {
  private left?: TimeSpans;
  private right?: TimeSpans;
  private maxEnd: number;
  private end: number;
  private readonly start: number;

  constructor(span: TextRange, private readonly lo: number, private readonly hi: number) {
    this.start = span.start;
    this.maxEnd = this.end = span.end;
  }

  add(span: TextRange): void {
    this.maxEnd = Math.max(this.maxEnd, span.end);
    if (this.start === span.start) {
      this.end = Math.max(this.end, span.end);
      return;
    }
    const mid = Math.floor((this.lo + this.hi) / 2);
    if (span.start < mid) {
      if (this.left) this.left.add(span);
      else this.left = new TimeSpans(span, this.lo, mid);
    } else if (this.right) this.right.add(span);
    else this.right = new TimeSpans(span, mid, this.hi);
  }

  intersects(span: TextRange): boolean {
    if (this.maxEnd <= span.start || this.lo >= span.end) return false;
    return this.hi <= span.end || this.start < span.end && this.end > span.start ||
      !!this.left?.intersects(span) || !!this.right?.intersects(span);
  }
}

// The normalized value and the relation belong to the same lexical
// argument. Only an unmarked clock may also match an explicit On.
function clockArgumentKeys(args: readonly AdviceArgument[]) {
  const keys = new Map<string, Set<string | undefined>>();
  for (const value of args) {
    if (value.role !== AdviceArgumentRole.Time || !value.span) continue;
    const key = value.span.start + ":" + value.span.end + ":" + (value.relation ?? "");
    let values = keys.get(key);
    if (!values) keys.set(key, values = new Set());
    values.add(value.normalized);
  }
  return (argument: AdviceArgument) => {
    if (argument.role !== AdviceArgumentRole.Time || !argument.span) return false;
    const prefix = argument.span.start + ":" + argument.span.end + ":";
    return keys.get(prefix + (argument.relation ?? ""))?.has(argument.normalized) ||
      argument.relation === undefined && !!keys.get(prefix + AdviceRelation.On)?.has(argument.normalized);
  };
}

function combineEventLeftWithClinicalRight(
  context: HpsgClauseContext,
  left: HpsgSign,
  right: HpsgSign,
  l: HpsgEventSyntax,
  supply: number): EventFact | undefined {
    // An overt final coordinator closes an adjacent list of actual bare
    // Activities under the already selected WITHOUT nominal. Its Action
    // daughters remain non-executable; finite commands keep their own scope.
    const actions = right.synsem.valence.instructionActions;
    const links = right.synsem.valence.instructionCoordinations;
    if (l.kind === "phrase" && l.selection.daughters.length &&
        l.selection.daughters.every(daughter => daughter.relation === "without" && !daughter.quantity &&
          (daughter.nominal.kind === "opaque" || daughter.nominal.kind === "activity")) &&
        actions && actions.length > 1 && links?.length === actions.length - 1 &&
        !right.synsem.cont.utterance && !right.synsem.cont.coordinationMarker &&
        !right.synsem.valence.instructionCondition && !right.synsem.valence.opaqueInstruction &&
        !right.synsem.cont.condition && !right.synsem.cont.scopedAdministrations?.length) {
      const final = links[links.length - 1], daughters: HpsgEventComplement[] = [];
      const rows = right.synsem.valence.instructionDirectives;
      const directives = new Map<AdviceFrame, HpsgInstructionDirective>();
      let next = 0, complete = !final.implicit && !!rows?.length;
      for (let index = 0; complete && rows && index < actions.length; index++) {
        const action = actions[index];
        // Preserve the first directive for this exact frame. Consume
        // only the prefix needed before a failed activity closes the list.
        while (!directives.has(action) && next < rows.length) {
          const directive = rows[next++];
          if (!directives.has(directive.frame)) directives.set(directive.frame, directive);
        }
        const directive = directives.get(action);
        const link = index ? links[index - 1] : undefined;
        const start = exactSourceTokenIndex(context.tokens, "starts", action.span.start);
        const last = exactSourceTokenIndex(context.tokens, "ends", action.span.end);
        if (!directive?.activityForm || directive.explicit || directive.dependent || action.args.length ||
            action.polarity === AdvicePolarity.Negate || action.span.start !== directive.head.start ||
            action.span.end !== directive.head.end || start < right.span.start || last < start ||
            last >= right.span.end || link && (link.left !== actions[index - 1] || link.right !== action ||
              !link.implicit && link.coordination !== final.coordination ||
              link.sourceRange.start < actions[index - 1].span.end || link.sourceRange.end > action.span.start)) {
          complete = false; break;
        }
        daughters.push({ start, end: last + 1, relation: "without", bare: true,
          connector: link && !link.implicit
            ? context.state.input.slice(link.sourceRange.start, link.sourceRange.end) : "",
          nominal: { start, end: last + 1, kind: "activity",
            lead: normalizeTokenLower(context.tokens[start]), specificity: 1, action,
            argument: { role: AdviceArgumentRole.Activity, text: action.sourceText ?? source(context, start, last + 1),
              span: action.span } } });
      }
      if (complete && new Set(right.consumedTokenIndices).size === right.span.end - right.span.start &&
          coordinatedActivityCoverage(right, actions, links))
        return eventMother(context, left, "event-coordination-phrase", { kind: "phrase",
          selection: selection(context, left.span.start, right.span.end,
            [...l.selection.daughters, ...daughters], "coordination", final.coordination) });
    }
    // A selected procedural location completes its activity nominal. Anatomical
    // administration sites retain their independent site valence.
    const site = right.synsem.valence.site;
    if (site?.range &&
        site.range.end === context.tokens[right.span.end - 1].sourceEnd &&
        !right.synsem.valence.instructions?.length && !right.synsem.valence.patientInstruction &&
        !right.synsem.valence.instructionActions?.length &&
        !right.synsem.head.method && !right.synsem.head.dose && !right.synsem.head.schedule) {
      // The actual article selects this complete anatomical nominal. Its Site
      // range and meaning remain the noun daughter unless the whole nominal has
      // its own exact provider entry; the mother owns the actual article.
      if (l.kind === "modifier" && l.article &&
          site.range.start === context.tokens[right.span.start].sourceStart) {
        return "article";
      }
      const withoutBody = l.kind === "phrase" &&
        l.selection.daughters.every(daughter => daughter.relation === "without");
      const selectedDaughter = l.kind === "phrase" &&
        (l.selection.daughters.length === 1 || withoutBody)
          ? l.selection.daughters[l.selection.daughters.length - 1] : undefined;
      const selectedNominal = l.kind === "nominal" ? l.nominal : selectedDaughter?.nominal;
      // An unbound direct nominal or unknown location can be the Activity's
      // complement without a separate action head. Explicit route and action
      // ownership keep an independently selected administration target outside.
      const localSite = !site.attachmentClass && !site.actionOwner && !site.administrationOwner &&
        !right.synsem.head.route && site.source === "text" &&
        ((site.nominalRange ?? site.range).start === context.tokens[right.span.start].sourceStart ||
          // A registered head still licenses its selected modifiers without
          // a code. Its governed nominal is not an unknown local location.
          !site.coding && !site.routeHint && !site.treatmentLocus &&
          !(site.locativeGovernor && site.lookupRequest?.nominalModifiers?.length) &&
          !site.spatialRelation?.targetCoding && site.administrationTargetCount === undefined &&
          !administrationSiteHead(context.tokens[right.span.start], context.options));
      // A larger nominal span records words, not a new attachment port.
      // Once a procedural Activity has selected its own complements a
      // separately introduced Site must be licensed by that original Action.
      const completed = selectedNominal?.actionSynsem?.valence.instructionActions?.[0];
      const selectedSite = !completed?.args.length || !site.nominalRange || completed.args.some(arg =>
        arg.role === AdviceArgumentRole.Site && arg.span && arg.span.end === site.range!.end &&
        (arg.span.start === site.range!.start || arg.span.start === site.nominalRange!.start));
      if (selectedSite && !site.actionOwner && (site.attachmentClass === "procedure" || localSite) && selectedNominal &&
          selectedNominal.siteValence !== "action" &&
          (selectedNominal.kind === "activity" ||
            selectedNominal.kind === "opaque" && (selectedNominal.adjuncts?.length || withoutBody))) {
        const nominal: HpsgEventNominal = { ...completedActivityNominal(context, selectedNominal, right.span.end, {
          role: AdviceArgumentRole.Site, text: site.text ?? source(context, right.span.start, right.span.end),
          coding: site.coding, span: site.range
        }), siteValence: undefined, locations: [...(selectedNominal.locations ?? []), { site, source: site.range }] };
        if (l.kind === "nominal")
          return eventMother(context, left, "event-nominal-phrase", { kind: "nominal", nominal });
        if (l.kind === "phrase")
          return eventMother(context, left, "event-complement-phrase", { kind: "phrase",
            selection: selection(context, left.span.start, right.span.end,
              l.selection.daughters.map(daughter => daughter === selectedDaughter
                ? { ...daughter, end: right.span.end, nominal } : daughter),
              l.selection.kind, l.selection.coordination) });
      }
    }
    // A selected unheaded Amount is an administration endpoint, not an opaque
    // Activity name. Retain that actual constituent; do not invent an Action.
    if (l.kind === "head" && l.heads.length === 1 &&
        (l.heads[0].relation === "before" || l.heads[0].relation === "after") &&
        !l.heads[0].quantity && !l.heads[0].recurring && !l.heads[0].cadence &&
        right.synsem.head.dose && !right.synsem.head.dose.actionBinding &&
        right.synsem.head.dose.attachmentClass !== "procedure" && !right.synsem.head.method &&
        !right.synsem.valence.instructionActions?.length && !right.synsem.valence.instructionDirectives?.length &&
        !right.synsem.valence.instructionCondition && !right.synsem.valence.opaqueInstruction &&
        !right.synsem.valence.prn && !right.synsem.cont.clinicalAdjunct &&
        !right.synsem.cont.guard && !right.synsem.cont.condition && !right.synsem.cont.coordinationMarker &&
        !right.synsem.cont.utterance && !right.synsem.cont.scopedAdministrations?.length &&
        !right.synsem.cont.instructionRelationMarkers?.length &&
        new Set(right.consumedTokenIndices).size === right.span.end - right.span.start) {
      const inner = right.synsem, temporal = inner.valence.temporal;
      const amount = temporal?.doseRanges?.length === 1 ? temporal.doseRanges[0] : undefined;
      const range = sourceRange(context, right.span.start, right.span.end);
      // A complete registered Clock owns its numeric and meridiem/unit daughters.
      // Their unitless numeric prefix cannot also close an administration endpoint.
      const clock = !inner.head.dose!.unit &&
        parseClockAt(context.tokens, right.span.start, right.span.end, context.state.consumed);
      if (clock && clock.tokens.length === right.tokens.length &&
          clock.tokens.every((token, index) => token === right.tokens[index])) return undefined;
      const ranges = [...(temporal?.doseRanges ?? []), ...(temporal?.recurrenceRanges ?? []),
        ...(temporal?.clocks?.map(clock => clock.sourceRange) ?? []),
        ...(inner.head.schedule?.sourceRanges ?? []),
        ...(inner.head.route?.sourceRanges ?? (inner.head.route?.sourceRange ? [inner.head.route.sourceRange] : [])),
        ...(inner.valence.site?.range ? [inner.valence.site.range] : [])];
      const siteTokens = eventPlan(context).evidence(right).sites;
      const covers = eventCoverage(ranges);
      if (amount?.start === range.start &&
          (inner.head.dose!.value !== undefined || inner.head.dose!.range || inner.head.dose!.clinicalQuantity) &&
          right.tokens.every(token => siteTokens?.has(token.index) ||
            covers(token.sourceStart, token.sourceEnd))) {
        const nominal: HpsgEventNominal = { start: right.span.start, end: right.span.end,
          kind: "activity", lead: normalizeTokenLower(context.tokens[right.span.start]), specificity: 1,
          argument: { role: AdviceArgumentRole.Activity, text: source(context, right.span.start, right.span.end), span: range },
          actionSynsem: inner, administrationRange: amount };
        return eventMother(context, left, "event-complement-phrase", { kind: "phrase",
          selection: selection(context, left.span.start, right.span.end,
            [{ ...l.heads[0], end: right.span.end, nominal, connector: "" }], "complement") });
      }
    }
    // BEFORE/AFTER can select an already completed action constituent. Its
    // method, Amount, Site and Time remain inside that actual event daughter;
    // only the governing event phrase participates in the outer administration.
    if ((l.kind === "head" || l.kind === "connector") &&
        (clinicalEventSlots(l) & supply & (EventSlot.Action | EventSlot.Activity | EventSlot.Conjunct)) &&
        new Set(right.consumedTokenIndices).size === right.span.end - right.span.start) {
      const action = right.synsem.valence.instructionActions![0];
      const range = sourceRange(context, right.span.start, right.span.end);
      const temporal = right.synsem.valence.temporal;
      const recurrences = temporal?.recurrenceRanges, clocks = temporal?.clocks;
      const origin = selectedActionOrigin(action);
      const binding = right.synsem.head.dose?.actionBinding;
      const method = right.synsem.head.method, selectedSite = right.synsem.valence.site;
      // Only the Action's own selected Amount or recipient licenses an
      // executable administration. Bare Activities close at their actual
      // arguments; a separately selected recurrence is still open outside.
      const measured = binding &&
        selectedActionOrigin(binding.administration ?? binding.frame) === origin;
      const targeted = method?.headClass === "administration" && !method.procedureHead &&
        selectedActionOwnsMethod(action, method) && selectedSite?.actionOwner &&
        selectedActionOrigin(selectedSite.actionOwner) === origin;
      // A bare Activity has no medication Amount or recipient to constrain.
      // A separately selected maximum belongs outside this Event.
      const schedule = right.synsem.head.schedule;
      if (schedule && !measured && !targeted && l.kind === "head" &&
          (l.heads[0].relation === "before" || l.heads[0].relation === "after") &&
          (schedule.maxDosePerPeriod?.length || schedule.maxDosePerAdministration?.length ||
           schedule.occurrenceCap || schedule.countMax !== undefined)) return undefined;
      const coordination = right.synsem.cont.coordinationMarker, coordinationRange = coordination?.sourceRange;
      // A complete list of this Action's actual Clock daughters closes its
      // internal conjunction before the governing Event takes the nominal.
      const alternativeTime = coordination?.coordination === "disjunction" && l.kind === "head" &&
        (l.heads[0].relation === "before" || l.heads[0].relation === "after") &&
        selectedClockAlternative(context, right, action);
      let matchesTime: ReturnType<typeof clockArgumentKeys> | undefined;
      const clockCoordination = !!alternativeTime || coordinationRange && coordination?.coordination === "conjunction" && !coordination.implicit &&
        (measured || targeted) && clocks?.length && clocks.every(clock =>
          clock.owner === action && clock.selectedScope === "administration" &&
          range.start <= clock.sourceRange.start && clock.sourceRange.end <= range.end &&
          clock.arguments?.length && clock.arguments.every(matchesTime ??= clockArgumentKeys(action.args))) &&
        clocks.some(clock => clock.sourceRange.end <= coordinationRange.start) &&
        clocks.some(clock => coordinationRange.end <= clock.sourceRange.start);
      // An executable Action can already include separate cadence/clock
      // daughters beyond its lexical frame. Their actual source ranges close
      // that administration; a trailing coordinator or new head cannot do so.
      // A quantity inside the procedure's governed material measures that
      // argument. It does not independently license a recurrence outside the
      // completed Action to become part of a BEFORE/AFTER Activity nominal.
      // Keep the measured Action and any actual selected Clock daughters.
      const material = binding?.nominal;
      const materialMeasure = measured && binding && method?.procedureHead &&
        l.kind === "head" && (l.heads[0].relation === "before" || l.heads[0].relation === "after") &&
        material?.relation && (material.role === AdviceArgumentRole.Material ||
          material.role === AdviceArgumentRole.Substance || material.role === AdviceArgumentRole.Container) &&
        material.span && binding.argument.span &&
        material.span.start <= binding.argument.span.start && binding.argument.span.end <= material.span.end &&
        argumentPosition(action, binding.argument) >= 0 &&
        (argumentPosition(action, material) >= 0 ||
          // Event binding retains its selected nominal daughter while publishing
          // the current Action arguments. Follow that actual constructor link.
          right.synsem.cont.eventSelections?.some(event => event.owner === action &&
            event.daughters.some(daughter => daughter.nominal?.argument === material) &&
            event.arguments?.length && event.arguments.every(argument => argumentPosition(action, argument) >= 0)));
      const selectedEnd = !materialMeasure && recurrences?.some(source => source.end === range.end) ||
        clocks?.some(clock => clock.sourceRange.end === range.end);
      let timingCoverage: ReturnType<typeof eventCoverage> | undefined;
      const completeEnd = action.span.end === range.end || action.span.end < range.end && (measured || targeted) && selectedEnd &&
        right.tokens.every(token => token.sourceEnd <= action.span.end ||
          token.kind === LexKind.Separator || token.kind === LexKind.Punctuation ||
          (timingCoverage ??= eventCoverage([...(recurrences ?? []), ...(clocks?.map(clock => clock.sourceRange) ?? [])]))
            (token.sourceStart, token.sourceEnd));
      const actionHead = intrinsicActionDirective(action)?.head ?? right.synsem.head.method?.sourceRange;
      const selectedSiteTokens = selectedSite?.range && eventPlan(context).evidence(right).selected;
      const selectedRanges = [
        ...action.args.map(argument => argument.span).filter((span): span is TextRange => Boolean(span)),
        ...(selectedSite?.range ? [selectedSite.range] : []),
        ...(right.synsem.head.route?.sourceRanges ??
          (right.synsem.head.route?.sourceRange ? [right.synsem.head.route.sourceRange] : [])),
        ...(right.synsem.head.schedule?.sourceRanges ?? []),
        ...(recurrences ?? []), ...(clocks?.map(clock => clock.sourceRange) ?? []),
        // Typed temporal composition has already discharged these actual
        // conjunction daughters. They still close the Action's source after
        // its pending coordination marker has been consumed.
        ...(temporal?.coordinationRanges ?? []),
        ...(right.synsem.cont.eventSelections?.map(event => event.source) ?? [])
      ];
      // A frame envelope is provenance, not proof that an argument owns every
      // token inside it. The selected lexical head and clinical daughters close
      // the Action; their adjacent registered governors retain grammar only.
      // Punctuation needs the same actual argument/coordination ownership. An
      // independent instruction daughter cannot close a nominal by filling a
      // gap between the head and provisional lexical arguments.
      let covers: ReturnType<typeof eventCoverage> | undefined;
      let relations: Map<number | undefined, Set<AdviceRelation>> | undefined;
      function governed(start: number | undefined, token: HpsgSign["tokens"][number]) {
        if (!relations) {
          relations = new Map();
          for (const argument of action.args) {
            const relation = argument.relation ?? action.relation;
            if (!relation) continue;
            const at = argument.span?.start;
            let values = relations.get(at);
            if (!values) relations.set(at, values = new Set());
            values.add(relation);
          }
        }
        const values = relations.get(start);
        if (!values) return false;
        const relation = resolveActionRelationSurface(normalizeTokenLower(token));
        return !!relation && values.has(relation);
      }
      const completeSource = actionHead && right.tokens.every((token, index) =>
        action.span.start <= token.sourceStart && token.sourceEnd <= actionHead.end ||
        clockCoordination && coordinationRange && coordinationRange.start <= token.sourceStart &&
          token.sourceEnd <= coordinationRange.end ||
        selectedSiteTokens?.has(token.index) ||
        (covers ??= eventCoverage(selectedRanges))(token.sourceStart, token.sourceEnd) ||
        governed(right.tokens[index + 1]?.sourceStart, token));
      const activity = !!(supply & EventSlot.Activity);
      const without = l.kind === "head" && l.heads[0].relation === "without";
      // A bare Activity's selected external Event cannot prove that this
      // nominal already owns the following regimen tail. Its lexical head
      // remains complete; measured or locally qualified Actions keep their
      // actual argument licenses and the independent Event stays available.
      const externalActivityEvent = activity && !measured && !targeted && !origin.args.length &&
        origin.span.end < range.end && right.synsem.cont.eventSelections?.some(event =>
          event.owner === action && origin.span.end <= event.source.start && event.source.end === range.end &&
          event.arguments?.length && event.arguments.every(argument => argumentPosition(action, argument) >= 0));
      if (l.kind === "head" && !without && measured && activity && binding?.frame === action &&
          action.span.end > range.end && completeSource && clocks?.length &&
          clocks[clocks.length - 1].sourceRange.end === range.end &&
          (!coordination && clocks.length === 1 || alternativeTime)) {
        const clock = clocks[0], first = clock.arguments?.[0]?.span;
        const argument = alternativeTime ? alternativeTime.argument : action.args.find(arg =>
          arg.role === AdviceArgumentRole.Time && arg.relation === AdviceRelation.On &&
          first && arg.span?.start === first.start);
        const components = alternativeTime ? alternativeTime.components : [];
        if (argument?.span?.end === action.span.end && components && clock.owner === action &&
            clock.selectedScope === "administration" && argumentPosition(action, binding.argument) >= 0 &&
            action.args.every(arg => arg === argument || arg.span && arg.span.end <= range.end) &&
            (alternativeTime || appendClockComponents(context, right, clock, true, components)))
          return eventMother(context, left, "event-nominal-phrase", {
            kind: "clock-reference", head: l.heads[0], argument, components, nominal: {
              start: right.span.start, end: right.span.end, kind: "activity", specificity: 1,
              lead: normalizeTokenLower(context.tokens[right.span.start]), action, actionSynsem: right.synsem
            }
          });
      }
      if (alternativeTime && alternativeTime.argument.span!.end > range.end) return undefined;
      if ((!coordination || clockCoordination) && !(externalActivityEvent && (without || l.kind === "connector")) &&
          completeEnd && completeSource) {
        const text = source(context, right.span.start, right.span.end);
        let args = action.args;
        let allTimes: TimeSpans | undefined;
        let namedTimes: Map<string, TimeSpans> | undefined;
        function includeTime(value: AdviceArgument) {
          const span = value.span;
          if (value.role !== AdviceArgumentRole.Time || !span || span.start >= range.end) return;
          if (allTimes) allTimes.add(span);
          else allTimes = new TimeSpans(span, 0, range.end);
          if (value.normalized) {
            const prior = namedTimes?.get(value.normalized);
            if (prior) prior.add(span);
            else (namedTimes ??= new Map()).set(value.normalized, new TimeSpans(span, 0, range.end));
          }
        }
        let indexed = false;
        const retainTime = (selected: AdviceArgument): void => {
          const span = selected.span!;
          if (span.start < range.start || span.end > range.end) return;
          if (!indexed) {
            for (const prior of args) includeTime(prior);
            indexed = true;
          }
          const prior = selected.normalized ? namedTimes?.get(selected.normalized) : allTimes;
          if (prior?.intersects(span)) return;
          if (args === action.args) args = args.slice();
          args.push(selected);
          includeTime(selected);
        };
        for (const recurrence of recurrences ?? []) retainTime(selectedCadenceTimeArgument(
          right.synsem, recurrence, args, context.state.input.slice(recurrence.start, recurrence.end)));
        // A disjunction already has its single lexical argument. Copying
        // each Clock as well would assert two additional independent times.
        if (!alternativeTime) for (const clock of clocks ?? []) for (const argument of clock.arguments ?? [])
          retainTime(argument);
        if (args !== action.args) args.sort((left, right) =>
          (left.span?.start ?? action.span.start) - (right.span?.start ?? action.span.start));
        if (alternativeTime && alternativeTime.components) {
          // A single Time retains the ordered heads and all selected linkers.
          // Never partially translate a list or override supplied wording.
          const argument = alternativeTime.argument, components = alternativeTime.components;
          const time = clockListArgument(argument, components);
          if (time !== argument) args = args.map(value => value === argument ? time : value);
        }
        const completed = args === action.args ? action : preserveSelectedActionOrigin(action,
          { ...action, args, span: range, sourceText: text });
        // Publish the completed Time through the same Dose and both Clock owners.
        const bind = (current: HpsgSynsem) => {
          const published = completed === action ? current : alternativeTime
            ? publishSelectedActionOccurrences(current, current.head.method, [completed])
            : { ...current, valence: { ...current.valence, instructionActions: [completed] } };
          return clockCoordination
            ? { ...published, cont: { ...published.cont, coordinationMarker: undefined } } : published;
        };
        const actionSynsem = bind(right.synsem);
        const directive = intrinsicActionDirective(completed), lexicalHead = directive?.head;
        const activityDefinition = directive?.activityForm
          ? frameActionDefinition(completed, context.options) : undefined;
        const declared = activityDefinition?.argumentParserConfig?.implicitMatchedConcept;
        // The complete selected Action can also be an exact registered Activity
        // nominal. Retain that declared concept alongside its actual inner valence.
        const registered = resolveMedicationInstructionConcept(text, context.options);
        const registeredActivity = registered?.role === AdviceArgumentRole.Activity ? registered : undefined;
        // A measured Activity can own its single selected Duration. The
        // complete Action above already accounts for every source token.
        const duration = !registeredActivity && lexicalHead && args.length === 1 &&
          args[0].role === AdviceArgumentRole.Duration && args[0].quantity && args[0].span &&
          lexicalHead.end <= args[0].span.start && args[0].span.end === range.end &&
          !completed.modality && completed.polarity !== AdvicePolarity.Negate ? args[0] : undefined;
        const headConcept = !registeredActivity && lexicalHead && lexicalHead.start === range.start &&
          (duration || args.every(argument => argument.role === AdviceArgumentRole.Time))
          // A Duration needs the actual lexical noun's measured valence,
          // never the implicit object of a homographic imperative.
          ? resolveMedicationInstructionConcept(!duration && declared != null ? declared :
            context.state.input.slice(lexicalHead.start, lexicalHead.end), context.options) : undefined;
        const concept = registeredActivity ?? (!duration || headConcept?.measuredActivity ? headConcept : undefined);
        // A bare support verb can also be an Activity noun. Under a
        // temporal head its unmeasured noun cannot absorb a calendar
        // Course as verbal advice. A measured Activity or an independently
        // targeted Action retains its own Duration.
        if (duration && !concept && method?.supportVerb && !measured && !targeted &&
            headConcept?.role === AdviceArgumentRole.Activity && duration.relation === AdviceRelation.For &&
            l.kind === "head" && l.heads.length === 1) {
          const governor = l.heads[0], unit = duration.quantity?.unit;
          if ((governor.relation === "before" || governor.relation === "after") &&
              !governor.quantity && !governor.cadence && !governor.recurring && !governor.unresolved &&
              !governor.nominalRelation && !governor.argumentRelation &&
              (unit === FhirPeriodUnit.Day || unit === FhirPeriodUnit.Week ||
               unit === FhirPeriodUnit.Month || unit === FhirPeriodUnit.Year)) return undefined;
        }
        const conceptRange = registeredActivity ? range : lexicalHead;
        // A bare selected Activity alias still owns its lexical identity.
        // A qualified Action cannot be realized from the head alone.
        const bare = !concept && activity && !args.length && lexicalHead?.start === range.start &&
          lexicalHead.end === range.end && !completed.modality && completed.polarity !== AdvicePolarity.Negate;
        const argument: AdviceArgument = concept?.role === AdviceArgumentRole.Activity && conceptRange
          ? { ...argumentFromConceptDefinition(concept,
              context.state.input.slice(conceptRange.start, conceptRange.end)), span: duration ? range : conceptRange,
              ...(duration ? { quantity: duration.quantity } : {}) }
          : bare ? { role: AdviceArgumentRole.Activity, text, span: range, normalized: completed.predicate.lemma,
            i18n: { ...completed.predicate.i18n, ...activityDefinition?.activityI18n,
              [inferMedicationLocale(text, "en")]: text } }
          : { role: AdviceArgumentRole.Activity, text, span: range };
        // A registered head retains its identity with complete selected Time
        // daughters. Those arguments remain advice, not a bare Activity schedule.
        let localTimes: ReturnType<typeof eventCoverage> | undefined;
        const completeLocalTimes = lexicalHead && args.length &&
          args.every(argument => argument.role === AdviceArgumentRole.Time) &&
          right.tokens.every(token => token.sourceEnd <= lexicalHead.end ||
            (localTimes ??= eventCoverage(args.map(arg => arg.span).filter((span): span is TextRange => !!span)))
              (token.sourceStart, token.sourceEnd));
        const temporalActivity = concept?.role === AdviceArgumentRole.Activity &&
          (registeredActivity || lexicalHead?.end === range.end && !args.length || completeLocalTimes)
          ? { text: concept.display, i18n: concept.i18n,
              coding: concept.coding ?? concept.externalCodings?.[0] ?? medicationInstructionConceptCodings(concept)[0] }
          : undefined;
        // A support Action with no remaining dependency selects its
        // complete temporal noun. The registered whole must realize any
        // selected product as well as the support head itself.
        if (registeredActivity && temporalActivity && !measured && !targeted &&
            l.kind === "head" && l.heads.length === 1) {
          const other = !args.length && method?.supportVerb
            ? context.clinicalCache.supportActivities?.get(right)?.synsem.cont.eventSyntax : undefined;
          let equivalent = other?.kind === "nominal" ? other.nominal : undefined;
          const theme = args.length === 1 && completed === action ? args[0] : undefined;
          const route = right.synsem.head.route;
          if (!equivalent && theme?.role === AdviceArgumentRole.Theme && theme.conceptId && theme.span &&
              !theme.quantity && !theme.relation && !action.polarity && !action.modality &&
              (directive?.activityForm === "nonfinite" || method?.supportVerb && method.doseReference?.argument === theme) &&
              lexicalHead && lexicalHead.end <= theme.span.start && theme.span.end === range.end &&
              (!route || !route.sourceRanges && !route.productFormKey && route.sourceRange?.start === lexicalHead.start &&
                route.sourceRange.end === lexicalHead.end) && !right.synsem.head.schedule && !right.synsem.valence.site &&
              !right.synsem.valence.prn && !right.synsem.valence.instructionCondition && !right.synsem.valence.instructionConditionAntecedents?.length) {
            // Read the coextensive registered lexical daughter itself. The
            // enclosing Action's polarity cannot decide whether it exists.
            for (const word of context.clinicalCache.eventDaughters?.words[right.span.start] ?? []) {
              const source = word.synsem.cont.eventSyntax;
              if (word.span.end !== right.span.end || source?.kind !== "nominal" ||
                  source.nominal.kind !== "activity" || source.nominal.actionSynsem ||
                  !source.nominal.temporalActivity || eventNominalValence(context, l.heads, source.nominal) !== "complement") continue;
              if (equivalent) { equivalent = undefined; break; }
              equivalent = source.nominal;
            }
          }
          const governor = l.heads[0];
          if (equivalent && (governor.relation === "before" || governor.relation === "after") &&
              !governor.quantity && !governor.cadence && !governor.recurring && !governor.unresolved &&
              !governor.nominalRelation && !governor.argumentRelation && !equivalent.argument?.span &&
              equalStructuredValues(equivalent.argument, { ...argument, span: undefined }) &&
              equalStructuredValues(equivalent.temporalActivity, temporalActivity)) return undefined;
        }
        const nominal: HpsgEventNominal = { start: right.span.start, end: right.span.end,
          kind: "activity", lead: normalizeTokenLower(context.tokens[right.span.start]),
          argument, ...(temporalActivity ? { temporalActivity } : {}),
          ...(measured || targeted ? { action: completed } : {}), actionSynsem, specificity: 1 };
        const fact = l.kind === "connector" ? eventMother(context, left, "event-coordination-tail", {
          kind: "tail", connector: l.connector, coordination: l.coordination,
          daughter: { kind: "nominal", nominal }
        }) : eventMother(context, left, "event-complement-phrase", { kind: "phrase",
          selection: selection(context, left.span.start, right.span.end,
            [{ ...l.heads[0], end: right.span.end, nominal, connector: "" }], "complement") });
        if (fact && actionSynsem !== right.synsem) fact.activity = { prior: actionSynsem, bind };
        return fact;
      }
    }
    // A neutral temporal governor selects the actual weekday Calendar. Keep
    // the Calendar SYNSEM; the complete daughter then fills an Action's Time.
    const calendar = right.synsem, calendarConstraints = calendar.valence.temporal?.constraints;
    if (isCalendarGovernor(l) &&
        calendarConstraints?.length && calendarConstraints.every(value =>
          !value.owner && value.value.dayOfWeek?.length) &&
        !calendar.head.method && !calendar.head.dose && !calendar.head.route &&
        !calendar.valence.site && !calendar.valence.prn &&
        !calendar.valence.instructions?.length && !calendar.valence.instructionActions?.length &&
        !calendar.valence.instructionCondition && !calendar.cont.condition &&
        !calendar.cont.coordinationMarker && !calendar.cont.utterance &&
        !calendar.nonlocal?.scopeRequirements?.length &&
        new Set(right.consumedTokenIndices).size === right.span.end - right.span.start) {
      return "calendar";
    }
    return undefined;
}

function daypartNominal(daughter: HpsgEventComplement): boolean {
  return !daughter.relation && !!daughter.nominal.event && !!mealAnchorForDaypart(daughter.nominal.event.timing);
}

function sharedMealRelation(daughter: HpsgEventComplement) {
  if (daughter.nominal.event?.timing === EventTiming.Meal && daughter.relation && daughter.relation !== "without")
    return daughter.relation;
}

function recurringDaypart(daughter: HpsgEventComplement): boolean {
  return !!daughter.recurring && daypartNominal(daughter) && !daughter.quantity;
}

/** A generic With meal can also be a substance accompanying a timed
 * administration. Its adjacent named Time already supplies the occurrence.
 * Keep the recurring daypart construction and explicit lists independent. */
export function timedAccompaniment(meal: HpsgEventSelection, other: HpsgEventSelection): boolean {
  if (meal.kind !== "complement" || meal.daughters.length !== 1 || other.representation !== "schedule" ||
      meal.end !== other.start && other.end !== meal.start || !other.timing?.schedule.when?.length ||
      meal.owner && other.owner && selectedActionOrigin(meal.owner) !== selectedActionOrigin(other.owner) ||
      other.end === meal.start && other.daughters.length === 1 && recurringDaypart(other.daughters[0])) return false;
  const part = meal.daughters[0];
  return part.relation === "with" && !part.quantity && !part.recurring && !part.cadence &&
    part.nominal.argument?.role === AdviceArgumentRole.Substance && !part.nominal.argument.quantity &&
    !part.nominal.action && !part.nominal.administrationRange &&
    other.daughters.every(d => d.nominal.kind === "event" && d.nominal.event &&
      d.nominal.event.timing !== EventTiming.Meal && !d.quantity && !d.nominal.action);
}

export function recurringMealDaypart(event: HpsgEventSelection): boolean {
  return event.kind === "complement" && event.representation === "schedule" &&
    event.daughters.length === 1 && !event.coordination && recurringDaypart(event.daughters[0]);
}

export function mealAtDaypart(meal: HpsgEventSelection, start: number): boolean {
  if (meal.kind !== "complement" || meal.representation !== "schedule" ||
      meal.daughters.length !== 1 || start !== meal.start || meal.coordination) return false;
  const relation = meal.daughters[0];
  return !relation.quantity && !relation.recurring && !relation.cadence && !!sharedMealRelation(relation);
}

/** Two adjacent selections on one measured conjunct must not
 * publish separate doses for a daypart and its own meal relation. */
export function sharedDaypartMeal(events: readonly HpsgEventSelection[]): boolean {
  if (events.length !== 2) return false;
  return recurringMealDaypart(events[0]) && mealAtDaypart(events[1], events[0].end);
}

function combineEventNonHeadNominal(
  context: HpsgClauseContext,
  left: HpsgSign,
  right: HpsgSign,
  l: HpsgEventSyntax,
  r: HpsgEventSyntax): EventFact | undefined {
    // A registered Activity noun selects a complete registered product nominal.
    // The noun daughter owns internal anatomy/route words before the temporal
    // governor closes the Activity; they are not outer medication complements.
    if (l.kind === "nominal" && l.nominal.kind === "activity" &&
        l.nominal.argument?.role === AdviceArgumentRole.Activity &&
        r.kind === "nominal" && r.nominal.argument &&
        (r.nominal.argument.role === AdviceArgumentRole.Object || r.nominal.argument.role === AdviceArgumentRole.Theme)) {
      const nominal = completedActivityNominal(context, l.nominal, right.span.end, r.nominal.argument);
      completedActivityProducts.add(nominal.argument!);
      return eventMother(context, left, "event-nominal-phrase", { kind: "nominal", nominal });
    }
    // A selected activity keeps its own material complement. The temporal
    // governor selects this complete daughter, so its internal WITH cannot
    // become a medication accompaniment or preserve a shorter event schedule.
    if (l.kind === "nominal" && r.kind === "phrase" && (l.nominal.kind === "activity" ||
        l.nominal.kind === "opaque" && !l.nominal.argument &&
          !nominalArgument(context, l.nominal.start, l.nominal.end)) &&
        r.selection.daughters.every(daughter => daughter.relation === "with" && !daughter.quantity &&
          (daughter.nominal.argument?.role === AdviceArgumentRole.Substance ||
            daughter.nominal.argument?.role === AdviceArgumentRole.Material || daughter.nominal.kind === "opaque"))) {
      const nominal: HpsgEventNominal = { ...l.nominal, end: right.span.end, temporalActivity: undefined,
        adjuncts: [...(l.nominal.adjuncts ?? []), ...r.selection.daughters] };
      return eventMother(context, left, "event-nominal-phrase", { kind: "nominal", nominal });
    }
    // Successive negative-meal and positive-material adjuncts share one
    // selected action while retaining each argument's own explicit relation.
    if (l.kind === "phrase" && r.kind === "phrase" && r.selection.representation === "instruction" &&
        l.selection.daughters.every(daughter => daughter.relation === "without" && !daughter.quantity &&
          Boolean(daughter.nominal.argument) && daughter.nominal.argument?.role !== AdviceArgumentRole.Activity) &&
        r.selection.daughters.every(daughter => daughter.relation === "with" && !daughter.quantity &&
          (daughter.nominal.argument?.role === AdviceArgumentRole.Substance ||
            daughter.nominal.argument?.role === AdviceArgumentRole.Material))) {
      return eventMother(context, left, "event-coordination-phrase", { kind: "phrase",
        selection: selection(context, left.span.start, right.span.end,
          [...l.selection.daughters, ...r.selection.daughters], "coordination", "conjunction") });
    }
    if (l.kind === "modifier" && r.kind === "nominal" && modifiableNominal(r.nominal)) {
      // A complete registered nominal owns its modifiers and locale labels.
      // Articles retain the selected noun's event; unknown qualifiers stay opaque.
      const complete = l.article ? undefined : nominalArgument(context, left.span.start, right.span.end);
      const kind = complete?.role === AdviceArgumentRole.Substance ? "substance"
        : complete?.role === AdviceArgumentRole.Material ? "material"
        : complete?.role === AdviceArgumentRole.MealState ? "qualified-meal" : undefined;
      const nominal: HpsgEventNominal = kind && complete
        ? { start: left.span.start, end: right.span.end, lead: normalizeTokenLower(left.tokens[0]),
          // A registered Substance has the same lexical interpretation when
          // reached as a whole alias or through its modifier and noun daughters.
          // Keep that lexical specificity so exact packing shares the derivations.
          kind, argument: complete, specificity: nominalSpecificity(context, left.span.start, right.span.end,
            kind === "substance" ? 1 : 2) }
        : l.article
        ? { ...r.nominal, start: left.span.start,
          ...(r.nominal.argument ? { argument: { ...r.nominal.argument, text: source(context, left.span.start, right.span.end) } } : {}),
          ...(r.nominal.event ? { event: { ...r.nominal.event, length: right.span.end - left.span.start } } : {}) }
        : { start: left.span.start, end: right.span.end, lead: normalizeTokenLower(left.tokens[0]),
          kind: r.nominal.kind === "substance" || r.nominal.kind === "material"
            ? r.nominal.kind : "qualified-meal", specificity: 2,
          ...(r.nominal.modifiedMealState || r.nominal.argument?.role === AdviceArgumentRole.MealState
            ? { modifiedMealState: true as const } : {}) };
      return eventMother(context, left, "event-nominal-phrase", { kind: "nominal", nominal }, "right");
    }
    if (l.kind === "connector" && (r.kind === "nominal" || r.kind === "phrase" || r.kind === "head" ||
        l.coordination === "disjunction" && (r.kind === "measure-choice" ||
          r.kind === "measure" && r.quantity.minutes !== undefined && licensesTrailingEventOffset(r.quantity))))
      return eventMother(context, left, "event-coordination-tail", {
        kind: "tail", connector: l.connector, coordination: l.coordination, daughter: r
      });
    // A comma followed by an overt coordinator is one list marker.
    if (l.kind === "connector" && r.kind === "connector" &&
        LIST_SEPARATORS.has(l.connector))
      return eventMother(context, left, "event-coordination-tail", r, "right");
    if (l.kind === "head" && r.kind === "head" &&
        l.heads.every(head => Boolean(head.relation)) &&
        r.heads.every(head => head.recurring && !head.relation && !head.quantity)) {
      const recurring: HpsgEventHead["recurring"] = r.heads.some(head => head.recurring === "calendar") ? "calendar" : true;
      const heads = l.heads.map(head => ({ ...head, end: right.span.end, recurring }));
      return eventMother(context, left, "event-head-phrase", { ...l, heads });
    }
    if (l.kind === "measure" && r.kind === "head") {
      const heads = r.heads.map((head, index) => index === 0
        ? { ...head, start: left.span.start, quantity: l.quantity } : head);
      return eventMother(context, left, "event-head-phrase", { ...r, heads }, "right");
    }
    // The actual final directional head can govern two complete measures.
    // Each selected quantity remains its own alternative under that head.
    if (l.kind === "measure" && r.kind === "tail" && r.coordination === "disjunction" &&
        r.daughter.kind === "head" && r.daughter.heads.length === 1) {
      const shared = r.daughter.heads[0];
      if (shared.quantity && (shared.relation === "before" || shared.relation === "after"))
        return eventMother(context, left, "event-head-phrase", {
          kind: "head", coordination: "disjunction", heads: [
            { ...shared, start: left.span.start, end: left.span.end, quantity: l.quantity }, shared
          ]
        }, "right");
    }
    if (l.kind === "head" && r.kind === "tail" && r.daughter.kind === "head")
      return eventMother(context, left, "event-head-phrase", {
        kind: "head", heads: [...l.heads, ...r.daughter.heads], coordination: r.coordination
      });
    const headEllipsis = r.kind === "phrase" ? r.selection.daughters[0]?.nominal.event?.nominalEllipsis : undefined;
    const ellipsedTiming = (daughter: HpsgEventComplement, index: number) =>
      index > 0 && daughter.nominal.event && headEllipsis ? headEllipsis[daughter.nominal.event.timing] : undefined;
    if (l.kind === "head" && (l.coordination === "disjunction" && l.heads.length > 1 ||
        l.coordination === "conjunction" && l.heads.length === 2 && l.heads.every(h => h.quantity)) &&
        r.kind === "phrase" && r.selection.kind === "coordination" &&
        r.selection.coordination === "conjunction" &&
        r.selection.daughters.every((daughter, index) => {
          if (!daughter.bare || daughter.relation || daughter.quantity ||
              !(daughter.nominal.event || daughter.nominal.kind === "qualified-meal")) return false;
          const ellipsis = ellipsedTiming(daughter, index);
          return l.heads.every(head => ellipsis && head.relation && head.relation !== "without"
            ? Boolean(mealTimingForRelation(head.relation, ellipsis))
            : acceptsNominal(head, daughter.nominal));
        })) {
      // The selected nominal list belongs to each directional head.
      // Only a disjunction introduces alternative administrations.
      const groups = l.heads.map(head => r.selection.daughters.map((daughter, index) => {
        const ellipsis = ellipsedTiming(daughter, index);
        const nominal = ellipsis && head.relation && head.relation !== "without"
          ? inheritEllipsis(daughter.nominal, headEllipsis)
          : daughter.nominal;
        return {
          ...head, end: daughter.end, nominal: governedEventNominal(context, nominal, head.relation),
          ...(ellipsis && head.relation && head.relation !== "without"
            ? { timing: mealTimingForRelation(head.relation, ellipsis) } : {}),
          connector: daughter.connector
        };
      }));
      const daughters: HpsgEventComplement[] = [];
      for (const group of groups) daughters.push(...group);
      const selected = selection(context, left.span.start, right.span.end, daughters,
        "relation-coordination", l.coordination);
      if (l.coordination === "disjunction") selected.alternativeDaughters = groups;
      return eventMother(context, left, "event-coordination-phrase", { kind: "phrase", selection: selected });
    }
    // A neutral temporal governor selects an already headed Event phrase.
    // Its own Before/After daughters keep their relations and source identity.
    if (l.kind === "head" && l.heads.length === 1 &&
        l.heads[0].argumentRelation === AdviceRelation.On && !l.heads[0].relation &&
        !l.heads[0].quantity && !l.heads[0].cadence && !l.heads[0].recurring &&
        !l.heads[0].nominalRelation && !l.heads[0].unresolved &&
        r.kind === "phrase" && r.selection.representation === "schedule" &&
        r.selection.start === right.span.start && r.selection.end === right.span.end &&
        r.selection.daughters.every(daughter => daughter.nominal.event && !daughter.unresolved)) {
      return eventMother(context, left, "event-complement-phrase", { kind: "phrase",
        selection: { ...r.selection, start: left.span.start,
          source: sourceRange(context, left.span.start, right.span.end) } }, "right");
    }
    // A bounded measure beside an event nominal with no licensed directional
    // head remains one complete authored Time; its known suffix cannot donate
    // an executable event independently.
    if (l.kind === "measure" && r.kind === "nominal" && l.quantity.bound &&
        (r.nominal.event || r.nominal.kind === "qualified-meal")) {
      return eventMother(context, left, "event-complement-phrase", { kind: "phrase",
        selection: selection(context, left.span.start, right.span.end, [{
          start: left.span.start, end: right.span.end, quantity: l.quantity,
          unresolved: true, nominal: r.nominal, connector: ""
        }], "complement") });
    }
    if (l.kind === "measure" && r.kind === "phrase") {
      if (r.selection.daughters[0].quantity) return undefined;
      const daughters = r.selection.daughters.map((daughter, index) =>
        !daughter.quantity && (index === 0 || daughter.relation === "before" || daughter.relation === "after")
          ? { ...daughter, ...(index === 0 ? { start: left.span.start } : {}), quantity: l.quantity } : daughter);
      const selected = refineSelection(context, left.span.start, right.span.end, r.selection, daughters);
      return eventMother(context, left, "event-complement-phrase",
        { kind: "phrase", selection: selected }, "right");
    }
    const offsets = r.kind === "measure-choice" ? r : l.kind === "measure-choice" ? l : undefined;
    const operand = l.kind === "phrase" ? l : r.kind === "phrase" ? r : undefined;
    if (offsets && operand && openEventDisplacement(operand.selection)) {
      const event = operand.selection, nouns = event.daughters;
      if (event.representation !== "schedule" || event.alternativeDaughters ||
          !nouns.every((d, i) => d.nominal.event && d.relation === nouns[0].relation && (!i || d.bare))) return;
      const daughters: HpsgEventComplement[] = [], groups: HpsgEventComplement[][] = [];
      // Each selected offset has one complete schedule under AND.
      // Under OR each actual nominal supplies a distinct result branch.
      let next: HpsgEventSyntax = offsets, connector = "";
      while (next.kind === "measure-choice" || next.kind === "measure") {
        const group: HpsgEventComplement[] = [];
        for (let i = 0; i < nouns.length; i++) {
          const d = nouns[i], quantity = next.quantity;
          const item = { ...d, quantity, connector: i ? d.connector : connector,
            start: offsets === l && !i ? next.start : d.start,
            end: offsets === r && i === nouns.length - 1 ? quantity.next : d.end };
          daughters.push(item);
          if (event.coordination === "disjunction") groups.push([item]);
          else group.push(item);
        }
        if (group.length) groups.push(group);
        if (next.kind === "measure") break;
        connector = next.tail.connector;
        next = next.tail.daughter;
      }
      const selected = selection(context, left.span.start, right.span.end, daughters, "relation-coordination", "disjunction");
      selected.alternativeDaughters = groups;
      return eventMother(context, left, "event-coordination-phrase",
        { kind: "phrase", selection: selected }, offsets === l ? "right" : "left");
    }
    if (l.kind === "phrase" && r.kind === "measure" &&
        openEventDisplacement(l.selection) && licensesTrailingEventOffset(r.quantity)) {
      const daughters = l.selection.daughters.map((daughter, index) => ({ ...daughter,
        ...(index === l.selection.daughters.length - 1 ? { end: right.span.end } : {}), quantity: r.quantity }));
      return eventMother(context, left, "event-complement-phrase", { kind: "phrase",
        selection: refineSelection(context, left.span.start, right.span.end, l.selection, daughters) });
    }
    // A selected immediate nominal modifies the event, rather than introducing
    // a second stat occurrence alongside its meal anchor.
    const immediate = r.kind === "nominal" && r.nominal.event?.timing === EventTiming.Immediate ? r
      : l.kind === "nominal" && l.nominal.event?.timing === EventTiming.Immediate ? l : undefined;
    const immediatePhrase = l.kind === "phrase" ? l : r.kind === "phrase" ? r : undefined;
    if (immediate && immediatePhrase && openEventDisplacement(immediatePhrase.selection)) {
      const quantity: EventOffsetQuantity = { value: 0, unit: FhirPeriodUnit.Minute,
        bound: undefined, minutes: 0, next: right.span.end };
      const qualified = refineSelection(context, left.span.start, right.span.end, immediatePhrase.selection,
        immediatePhrase.selection.daughters.map((daughter, index) =>
          immediate === r && index < immediatePhrase.selection.daughters.length - 1 ? daughter : {
            ...daughter, quantity,
            immediateSource: sourceRange(context, immediate.nominal.start, immediate.nominal.end),
            ...(immediate === r ? { end: right.span.end } : {})
          }));
      // Scope may later be selected by the actual prepared consumer. Retain
      // the real child, rather than reconstructing an unqualified alternative.
      qualified.immediateBase = immediatePhrase.selection;
      return eventMother(context, left, "event-complement-phrase", {
        kind: "phrase", selection: qualified });
    }
    // A modified meal nominal without a complete lexical reading is
    // opaque. The preceding meal still supplies its own timing, while
    // the whole nominal remains uncoded on this administration.
    if (l.kind === "phrase" && l.selection.kind === "complement" &&
        l.selection.representation === "schedule" && r.kind === "nominal" && r.nominal.modifiedMealState) {
      const d = l.selection.daughters[0];
      if (d.nominal.event && (d.relation === "before" || d.relation === "after") &&
          MEAL_TIMING_BY_RELATION.get("with")?.has(d.nominal.event.timing)) {
        return eventMother(context, left, "clause-sign",
          { kind: "meal-qualifier", nominal: r.nominal });
      }
    }
    // Clinical meal shorthand coordinates adjacent nominal daughters under
    // one overt relation: PC breakfast lunch dinner. A non-meal event closes
    // that valence and retains its own timing (for example HS).
    if (l.kind === "phrase" && r.kind === "nominal" && r.nominal.event) {
      const governing = l.selection.daughters[l.selection.daughters.length - 1];
      const relation = governing.relation;
      if (l.selection.daughters.length === 1 && relation && relation !== "without" &&
          governing.nominal.event?.timing === EventTiming.Meal) {
        const meal = mealAnchorForDaypart(r.nominal.event.timing);
        if (meal) return eventMother(context, left, "event-complement-phrase", { kind: "phrase",
          selection: selection(context, left.span.start, right.span.end, [{
            ...governing, end: right.span.end, timing: mealTimingForRelation(relation, meal)
          }], "daypart-relation", "conjunction") });
      }
      const nominalEllipsis = governing.nominal.event?.nominalEllipsis;
      const inheritedNominal = nominalEllipsis?.[r.nominal.event.timing];
      if (relation && relation !== "without" && governing.nominal.event &&
          (MEAL_TIMING_BY_RELATION.get("with")?.has(governing.nominal.event.timing) || inheritedNominal) &&
          mealTimingForRelation(relation, inheritedNominal ?? r.nominal.event.timing) ||
          !relation && governing.recurring && inheritedNominal) {
        const nominal = inheritedNominal ? inheritEllipsis(r.nominal, nominalEllipsis) : r.nominal;
        return eventMother(context, left, "event-coordination-phrase", { kind: "phrase",
          selection: selection(context, left.span.start, right.span.end,
            [...l.selection.daughters, { start: r.nominal.start, end: r.nominal.end,
              nominal, relation, quantity: governing.quantity, connector: "",
              ...(inheritedNominal ? { timing: relation ? mealTimingForRelation(relation, inheritedNominal) : inheritedNominal,
                recurring: governing.recurring } : {}) }],
            "coordination", "conjunction") });
      }
    }
    const dayparts = asComplements(l);
    if (dayparts?.length && dayparts.every(daypartNominal)) {
      if (r.kind === "nominal" && r.nominal.event && mealAnchorForDaypart(r.nominal.event.timing))
        return eventMother(context, left, "event-coordination-phrase", { kind: "phrase",
          selection: selection(context, left.span.start, right.span.end,
            [...dayparts, { start: r.nominal.start, end: r.nominal.end, nominal: r.nominal, connector: "" }],
            "coordination", "conjunction") });
      if (r.kind === "phrase" && r.selection.daughters.length === 1) {
        const relation = sharedMealRelation(r.selection.daughters[0]);
        if (relation)
          return eventMother(context, left, "event-complement-phrase", { kind: "phrase",
            selection: selection(context, left.span.start, right.span.end, dayparts.map(daughter => ({
              ...daughter, relation, end: right.span.end,
              timing: mealTimingForRelation(relation, mealAnchorForDaypart(daughter.nominal.event!.timing)!)
            })), "daypart-relation", "conjunction") }, "right");
      }
    }
    return undefined;
}

/** A bare, nonfinite Activity inherits the selected non-executable
 * nominal governor. Observe the same local daughter equation without
 * rebuilding the already verified prefix's Event/Instruction payload. */
export function witnessedLocalEventTail(governor: HpsgEventComplement,
  tail: HpsgEventSyntax): boolean {
  if (tail.kind !== "tail" || tail.daughter.kind !== "nominal" ||
      COMPACT_DAYPART_LIST_SEPARATORS.has(tail.connector) ||
      governor.recurring || governor.quantity || governor.unresolved ||
      selectedTiming(governor)) return false;
  const next = tail.daughter.nominal, relation = governor.relation;
  const action = completedActivityAction(next);
  if (next.kind !== "activity" || next.temporalActivity || next.event ||
      next.argument?.role !== AdviceArgumentRole.Activity || next.argument.quantity ||
      next.adjuncts?.length || next.locations?.length || !action || intrinsicActionDirective(action)?.activityForm !== "nonfinite") return false;
  if (coordinationConnectorKind(tail.connector) === "unknown" && relation !== "without") return false;
  const inherits = relation === "without" ||
    (relation === "before" || relation === "after") && governor.nominal.kind === "activity" &&
      governor.nominal.argument?.role === AdviceArgumentRole.Activity;
  return inherits && acceptsNominal({ ...governor, relation }, next);
}

function combineEventTail(
  context: HpsgClauseContext,
  left: HpsgSign,
  right: HpsgSign,
  l: HpsgEventSyntax,
  r: Extract<HpsgEventSyntax, { kind: "tail" }>): EventFact | undefined {
    // Keep the displacement list as actual Measure and Coordinator
    // daughters until a single directional Event selects its scope.
    if (l.kind === "measure" && r.coordination === "disjunction" &&
        (r.daughter.kind === "measure" || r.daughter.kind === "measure-choice") &&
        l.quantity.minutes !== undefined && licensesTrailingEventOffset(l.quantity))
      return eventMother(context, left, "event-coordination-phrase",
        { kind: "measure-choice", quantity: l.quantity, tail: r, start: left.span.start });
    // A closed choice of temporal heads retains its shared nominal scope.
    // A separately headed Event forms an outer utterance choice; unpacking the
    // closed head choice here would erase its nested branch ownership.
    if (r.coordination === "disjunction" && l.kind === "phrase" &&
        l.selection.kind === "relation-coordination" && l.selection.coordination === "disjunction" &&
        l.selection.representation === "schedule" && r.daughter.kind === "phrase" &&
        r.daughter.selection.representation === "schedule") return undefined;
    const first = asComplements(l), following = asComplements(r.daughter);
    if (!first || !following) return undefined;
    // A coordinated cardinal with its own recurring Event cannot
    // project a count backwards across another selected medication Time.
    // Retain the local counted phrase and the alternative unitless Amount.
    const next = following[0];
    if (r.coordination === "conjunction" && first.length === 1 && following.length === 1 &&
        next.cadence?.frequency !== undefined && next.cadence.frequencyMax === undefined &&
        next.recurring && !first[0].cadence && selectedTiming(first[0]) && selectedTiming(next) &&
        next.nominal.start === next.start + 2 &&
        EVERY_INTERVAL_TOKENS_DATA.has(normalizeTokenLower(context.tokens[next.start + 1])) &&
        !INSTRUCTION_NOMINAL_ARTICLES.has(normalizeTokenLower(context.tokens[next.start])) &&
        doseNumberValue(context.tokens[next.start]) === next.cadence.frequency &&
        hasPrecedingMedicationAmount(context, left.span.start)) return undefined;
    // A Time nominal without an Event anchor is instruction content.
    // A separately governed scheduled Event keeps its own anchor under AND.
    // Combining the two as a single Event list would erase the local Time.
    if (r.coordination === "conjunction" && first.length === 1 && following.length === 1 &&
        first[0].nominal.kind === "event" && first[0].nominal.argument?.role === AdviceArgumentRole.Time &&
        !first[0].nominal.event && (first[0].bare || first[0].argumentRelation === AdviceRelation.On) &&
        r.daughter.kind === "phrase" && r.daughter.selection.representation === "schedule" &&
        following[0].argumentRelation === AdviceRelation.On && selectedTiming(following[0])) return undefined;
    // Compact punctuation is licensed by selected daypart/meal daughters only.
    if (COMPACT_DAYPART_LIST_SEPARATORS.has(r.connector) &&
        ![...first, ...following].every(daughter => daughter.nominal.event &&
          (mealAnchorForDaypart(daughter.nominal.event.timing) ||
           MEAL_TIMING_BY_RELATION.get("with")?.has(daughter.nominal.event.timing)))) return undefined;
    const governing = first[first.length - 1], inherited = governing.relation;
    // A bare relational noun also names a dose slot. Only a selected
    // meal can supply its missing governor across a coordinator.
    if (next.bare && RELATIONAL_MEAL_HEADS.has(next.nominal.lead) &&
        (!(inherited || governing.recurring) || !governing.nominal.event ||
          !MEAL_TIMING_BY_RELATION.get("with")?.has(governing.nominal.event.timing))) return undefined;
    // The shared governor selects an Object only up to the boundary
    // of its actual recurrence daughter. A full registered name remains
    // eligible unless its registered prefix retains an otherwise lost count.
    if ((inherited === "with" || inherited === "without") && following.length === 1 &&
        next.bare && !next.relation && next.nominal.start === next.start && next.nominal.end === next.end &&
        context.clinicalCache.accompanimentCounts?.has(next.nominal)) return undefined;
    // Bare selected Activity nouns coordinate under the same overt temporal
    // head; a separately headed Activity retains its independent construction.
    const sharedActivity = coordinationConnectorKind(r.connector) !== "unknown" &&
      (inherited === "before" || inherited === "after") &&
      first.every(daughter => daughter.nominal.kind === "activity" &&
        daughter.nominal.argument?.role === AdviceArgumentRole.Activity && daughter.relation === inherited) &&
      following.every(daughter => daughter.bare && !daughter.relation && daughter.nominal.kind === "activity" &&
        daughter.nominal.argument?.role === AdviceArgumentRole.Activity);
    // A bare verbal Activity with its own selected Site is not an
    // ellipsis of the preceding temporal governor. The nominal itself
    // supplies the lexical head and the completed Site argument.
    if (sharedActivity && following.some(({ nominal }) =>
        selectedVerbalActivitySite(nominal, nominal.locations?.[0]?.site))) return undefined;
    // One overt temporal head selects the complete coordinated nominal list,
    // including registered meals whose qualified meaning is not executable.
    const sharedTemporalNominal = coordinationConnectorKind(r.connector) !== "unknown" &&
      (!inherited || inherited === "before" || inherited === "after" || inherited === "with") &&
      first.every(daughter => daughter.relation === inherited && (inherited || daughter.bare) &&
        (daughter.nominal.event || daughter.nominal.kind === "qualified-meal")) &&
      following.every(daughter => daughter.bare && !daughter.relation &&
        (daughter.nominal.event || daughter.nominal.kind === "qualified-meal"));
    const daughters = [...first, ...following.map((daughter, index) => {
      const mealEllipsis = !daughter.relation && daughter.bare &&
        daughter.nominal.event && (inherited || governing.recurring) && inherited !== "without" &&
        governing.nominal.event?.nominalEllipsis
        ? governing.nominal.event.nominalEllipsis[daughter.nominal.event.timing] : undefined;
      // Known Events inherit only a licensed relation or declared meal ellipsis.
      // Qualified meal nouns retain the shared head without inventing a timing.
      const relation = !daughter.relation && daughter.bare && inherited &&
        (inherited === "with" && !(sharedTemporalNominal && governing.nominal.event && daughter.nominal.event) ||
          inherited === "without" || sharedActivity ||
          sharedTemporalNominal && daughter.nominal.kind === "qualified-meal" ||
          mealEllipsis || daughter.nominal.event &&
          eventTimingForRelation(daughter.nominal.event, daughter.nominal.lead, inherited))
        ? inherited : daughter.relation;
      return { ...daughter, nominal: governedEventNominal(context, daughter.nominal, relation),
        ...(relation ? { relation } : {}),
        ...(mealEllipsis && relation !== "without"
          ? { timing: relation ? mealTimingForRelation(relation, mealEllipsis) : mealEllipsis,
              recurring: governing.recurring, nominal: inheritEllipsis(daughter.nominal, governing.nominal.event!.nominalEllipsis) } : {}),
        ...(!daughter.quantity && governing.quantity &&
          ((relation === "before" || relation === "after") && (inherited === "before" || inherited === "after") ||
            daughter.bare && relation === inherited) ? { quantity: governing.quantity } : {}),
        connector: index ? daughter.connector : r.connector };
    })];
    // WITHOUT selects its coordinated nominal arguments, never an
    // independently headed Time. Only a licensed meal noun can inherit
    // WITHOUT. A separate Time must retain its own schedule.
    if (inherited === "without" && first.every(daughter => daughter.relation === "without") &&
        daughters.some(daughter => daughter.relation !== "without" && selectedTiming(daughter) &&
          coordinationConnectorKind(daughter.connector) !== "disjunction")) return undefined;
    // Qualified/opaque AND daughters with their own governors are independent
    // clauses; only an actual alternative or a licensed material/negative list
    // forms one non-executable event constituent.
    // A shared WITH head retains its individual complement valence: registered
    // substances/materials and unresolved nominal daughters stay in that list.
    const governedActivities = daughters.every(daughter =>
      daughter.nominal.argument?.role === AdviceArgumentRole.Activity &&
      (daughter.relation === "before" || daughter.relation === "after"));
    if (r.coordination === "conjunction" && !sharedActivity && !sharedTemporalNominal && !governedActivities &&
        !daughters.every(daughter => daughter.nominal.kind === "event") &&
        !daughters.every(daughter => daughter.relation === "without") &&
        !daughters.every(daughter => daughter.relation === "with" &&
          (daughter.nominal.argument?.role === AdviceArgumentRole.Substance ||
            daughter.nominal.argument?.role === AdviceArgumentRole.Material ||
            daughter.nominal.kind === "opaque"))) return undefined;
    if (daughters.some(daughter => !daughter.timing && !acceptsNominal(daughter, daughter.nominal))) return undefined;
    const selected = selection(context, left.span.start, right.span.end, daughters,
      "coordination", r.coordination);
    return eventMother(context, left, "event-coordination-phrase", { kind: "phrase", selection: selected });
}

/** The lexical candidate by itself is insufficient. Verify that its
 * exact local Action has an admitted Event under the selected relation. */
export function admittedActivity(step: PendingActivity, observe?: HpsgMotherAcceptance["observeLive"]): boolean {
  const boundary = step.boundary;
  observe?.(() => boundary.length, boundary, "length");
  for (const entry of boundary) {
    observe?.(() => entry.sign, entry, "sign");
    const sign = entry.sign;
    if (sign?.type !== "event-complement-phrase" || sign.span.end !== step.candidate.span.end) continue;
    const selected = sign.synsem.cont.eventSelections;
    if (selected?.length !== 1 || selected[0].daughters.length !== 1) continue;
    const part = selected[0].daughters[0];
    if (part.relation === step.relation && part.start === step.start && part.end === step.candidate.span.end &&
        part.nominal.kind === "activity" && part.nominal.actionSynsem === step.candidate.synsem) return true;
  }
  return false;
}

/** A complete Activity can discharge the unresolved Time nominal at its
 * own governor. Check the entire material daughter, including qualifiers,
 * relation, source and coding. A different adjunct is a different reading. */
function activityOwnsOpaqueNominal(context: HpsgClauseContext, head: HpsgSign,
  right: HpsgSign, nominal: HpsgEventNominal, observe?: HpsgMotherAcceptance["observeLive"]): boolean {
  const cache = context.clinicalCache;
  observe?.(() => cache.activityComplements, cache, "activityComplements");
  const complements = cache.activityComplements;
  if (complements) observe?.(() => complements.get(head), complements, head);
  let selected = complements?.get(head);
  if (!selected) {
    observe?.(() => cache.pendingActivities, cache, "pendingActivities");
    const activities = cache.pendingActivities;
    if (activities) observe?.(() => activities.get(head), activities, head);
    const pending = activities?.get(head);
    if (!pending || !admittedActivity(pending, observe)) return false;
    selected = pending.candidate;
  }
  if (!selected || selected.span.start !== nominal.start || selected.span.end !== nominal.end ||
      nominal.argument || nominal.action || nominal.actionSynsem || nominal.temporalActivity || nominal.event ||
      nominal.eventPhase || nominal.locations?.length || nominal.administrationRange || nominal.siteValence ||
      right.synsem.nonlocal?.scopeRequirements?.length || right.warnings?.length ||
      nominal.adjuncts?.length !== 1 || nominal.adjuncts[0].nominal.kind !== "substance") return false;
  const actions = selected.synsem.valence.instructionActions, events = selected.synsem.cont.eventSelections;
  if (actions?.length !== 1 || events?.length !== 1) return false;
  const action = actions[0], event = events[0], directive = intrinsicActionDirective(action);
  const start = nominal.adjuncts[0].start;
  return !!directive && start > nominal.start && directive.head.start === right.tokens[0].sourceStart &&
    directive.head.end === context.tokens[start - 1].sourceEnd &&
    event.owner === action && action.args.length === 1 && event.arguments?.length === 1 &&
    event.arguments[0] === action.args[0] && equalStructuredValues(event.daughters, nominal.adjuncts);
}

function ordinaryEventDaughter(sign: HpsgSign): boolean {
  const event = sign.synsem.cont.eventSyntax;
  return !!event && event.kind !== "clock-reference" &&
    !(event.kind === "phrase" && event.selection.representation === "condition");
}

/** An Event governor and its complement must share a construction.
 * Each bit names a slot the right daughter can supply. Preserve every
 * role on ambiguous signs, including clinical readings without Event
 * syntax. Exact lexical selection stays with the original production. */
const enum EventSlot {
  Head = 1, Nominal = 2, Phrase = 4, Connector = 8, HeadList = 16,
  ComplementList = 32, Displacement = 64, Clock = 128,
  Site = 256, Amount = 512, Constraint = 1024, Action = 2048, Actions = 4096,
  Activity = 8192, Conjunct = 16384, Product = 32768, Daypart = 65536,
  Modifiable = 131072, Time = 262144, Bounded = 524288, MeasureList = 1048576, Positions = 2097152, PositionCadence = 4194304, PositionPeer = 8388608
}

/** These are the same clinical obligations for an indexed and a
 * directly invoked production. A bare site retains its own selection. */
function clinicalEventSlots(value: HpsgEventSyntax): number {
  let slots = EventSlot.Site;
  if (value.kind === "head" && value.heads.length === 1) {
    const h = value.heads[0];
    const directed = h.relation === "before" || h.relation === "after";
    if (directed && !h.quantity && !h.recurring && !h.cadence) slots |= EventSlot.Amount;
    if (isCalendarGovernor(value)) slots |= EventSlot.Constraint;
    if (directed) slots |= EventSlot.Action;
    if (h.relation === "without") slots |= EventSlot.Activity;
  } else if (value.kind === "connector")
    slots |= value.coordination === "conjunction" ? EventSlot.Conjunct : EventSlot.Activity;
  else if (value.kind === "phrase" && value.selection.daughters.every(d => d.relation === "without"))
    slots |= EventSlot.Actions;
  return slots;
}

/** A single constituent can fill more than one governor. BEFORE and
 * AFTER select affirmative heads. WITHOUT and lists require an Activity
 * reading of that same Action origin, with the overt arguments intact. */
function eventActionSlots(sign: HpsgSign, action: AdviceFrame, start: number): number {
  const { head, valence, cont } = sign.synsem;
  if (action.span.start !== start || cont.utterance?.pending || valence.instructionCondition ||
      valence.opaqueInstruction || cont.condition || cont.scopedAdministrations?.length) return 0;
  const origin = selectedActionOrigin(action), site = valence.site;
  const ownsSite = !action.args.some(arg => arg.role === AdviceArgumentRole.Site) &&
    !(site?.coding || site?.spatialRelation?.targetCoding || site?.coordination || site?.routeHint ||
      site?.range && head.route?.sourceRange && head.route.sourceRange.start <= site.range.start &&
      site.range.end <= head.route.sourceRange.end) ||
    site?.actionOwner && selectedActionOrigin(site.actionOwner) === origin;
  if (!ownsSite) return 0;
  let roles = action.polarity === AdvicePolarity.Negate ? 0 : EventSlot.Action;
  const directive = valence.instructionDirectives?.find(value => selectedActionOrigin(value.frame) === origin);
  if (directive?.activityForm === "nonfinite") return roles | EventSlot.Activity | EventSlot.Conjunct;
  if (directive?.activityForm !== "dual-use") return roles;
  roles |= EventSlot.Activity;
  // A dual-use head with its own independent complement cannot be
  // absorbed as a bare conjunct of the preceding Activity.
  if (directive.implicitComplement) return roles;
  for (const arg of action.args) {
    if ((arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme ||
        arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Site ||
        arg.role === AdviceArgumentRole.Container) && arg.conceptId !== "product" &&
        arg.conceptId !== "medication-dose" && arg.conceptId !== "medication-administration") return roles;
  }
  return roles | EventSlot.Conjunct;
}

function clinicalEventSupply(sign: HpsgSign, context?: HpsgClauseContext): number {
  const { head, valence } = sign.synsem;
  const count = valence.instructionActions?.length;
  let slots = !count ? 0 : count > 1 ? EventSlot.Actions :
    context ? eventActionSlots(sign, valence.instructionActions![0], context.tokens[sign.span.start].sourceStart)
      : EventSlot.Action;
  if (valence.site?.range && !head.method && !head.dose && !head.schedule) slots |= EventSlot.Site;
  if (valence.temporal?.constraints?.length) slots |= EventSlot.Constraint;
  const ranges = valence.temporal?.doseRanges;
  if (head.dose && !head.method && ranges?.length === 1 &&
      (!context || ranges[0].start === context.tokens[sign.span.start].sourceStart)) slots |= EventSlot.Amount;
  return slots;
}

function implicitEventDaughter(sign: HpsgSign): boolean {
  return !sign.synsem.cont.eventSyntax && !!clinicalEventSupply(sign);
}

/** The nominal head determines which continuations remain open.
 * A daypart can join another daypart. An Activity takes an internal
 * product or material. A bare unknown is never an independent product
 * head. A coordinated tail retains its own selection equations. */
function nominalContinuation(nominal: HpsgEventNominal): number {
  let roles = EventSlot.ComplementList;
  if (nominal.kind === "activity") {
    if (nominal.argument?.role === AdviceArgumentRole.Activity) roles |= EventSlot.Product;
    roles |= EventSlot.Phrase;
  } else if (nominal.kind === "opaque" && !nominal.argument) roles |= EventSlot.Phrase;
  if (nominal.event) {
    if (nominal.event.timing === EventTiming.Immediate) roles |= EventSlot.Phrase;
    if (mealAnchorForDaypart(nominal.event.timing)) roles |= EventSlot.Daypart | EventSlot.Phrase;
  }
  return roles;
}

function modifiableNominal(nominal: HpsgEventNominal): boolean {
  return nominal.kind === "qualified-meal" || nominal.kind === "substance" || nominal.kind === "material" ||
    !!nominal.event && !!MEAL_TIMING_BY_RELATION.get("with")?.has(nominal.event.timing);
}

type EventRows = readonly (readonly { sign?: HpsgSign }[] | undefined)[];
function localEventMeasure(starts: EventRows, at: number): HpsgSign | undefined {
  let measure: HpsgSign | undefined;
  for (const { sign } of starts[at] ?? []) {
    const syntax = sign?.synsem.cont.eventSyntax;
    if (!sign || syntax?.kind !== "measure") continue;
    if (measure || !licensesTrailingEventOffset(syntax.quantity) ||
        syntax.quantity.minutes === undefined && eventOffsetMinutes(syntax.quantity.value, syntax.quantity.unit) === undefined) return;
    measure = sign;
  }
  if (!measure) return;
  for (const { sign } of starts[at] ?? [])
    if (sign?.synsem.head.schedule && sign.span.end > measure.span.end) return;
  return measure;
}

/** The early inventory exposes the signed Measure and open Event as
 * separate daughters. Give an exact local reader their registered closed
 * constituency without manufacturing a schedule or selecting a recipient. */
export function selectedLeadingEventDisplacement(context: HpsgClauseContext, starts: EventRows,
  at: number, limit: number): HpsgSign | undefined {
  const measure = localEventMeasure(starts, at), syntax = measure?.synsem.cont.eventSyntax;
  if (!measure || syntax?.kind !== "measure") return;
  const plan = orderedRightOperands(EVENT_CONSTITUENT_PHRASE_RULE, context, "port");
  let selected: HpsgSign | undefined;
  for (const { sign: tail } of plan(measure, starts[measure.span.end])) {
    const ev = tail.synsem.cont.eventSelections;
    if (tail.span.end > limit || ev?.length !== 1 || ev[0].representation !== "schedule" ||
        ev[0].owner || ev[0].daughters.length !== 1 || !openEventDisplacement(ev[0])) continue;
    const result = plan.combine(measure, tail);
    const value = result?.synsem.cont.eventSelections;
    if (!result || result.type !== "event-complement-phrase" || result.warnings?.length ||
        result.synsem.nonlocal?.scopeRequirements?.length || value?.length !== 1 ||
        value[0].representation !== "schedule" || value[0].owner || value[0].daughters.length !== 1 ||
        value[0].daughters[0].unresolved || !value[0].daughters[0].nominal.event ||
        !equalStructuredValues(value[0].daughters[0].quantity, syntax.quantity)) continue;
    if (selected && (selected.span.end !== result.span.end || !equalStructuredValues(selected.synsem, result.synsem))) return;
    if (!selected || result.score > selected.score) selected = result;
  }
  return selected;
}

/** A following directional head owns its adjacent displacement.
 * Deduce the list once from right to left, with each lexical coordinator. */
export function eventMeasureArgument(context: HpsgClauseContext, starts: EventRows, at: number, event?: HpsgEventSelection): HpsgSign | undefined {
  if (event && (event.representation !== "schedule" || !openEventDisplacement(event))) return;
  let measure = localEventMeasure(starts, at);
  let pairs: HpsgSign[] | undefined;
  while (measure) {
    const row = starts[measure.span.end];
    const link = row?.find(d => d.sign?.type === "event-coordinator-sign")?.sign;
    const syntax = link?.synsem.cont.eventSyntax;
    if (!link || syntax?.kind !== "connector" ||
        !starts[link.span.end]?.some(d => d.sign?.synsem.cont.eventSyntax?.kind === "measure")) break;
    if (syntax.coordination !== "disjunction" || row?.length !== 2 ||
        !row.some(d => d.sign?.type === "connector-sign" && d.sign.span.end === link.span.end &&
          d.sign.synsem.cont.coordinationMarker?.coordination === "disjunction")) return;
    (pairs ??= []).push(measure, link);
    measure = localEventMeasure(starts, link.span.end);
  }
  if (!measure || !event && !pairs) return;
  const directed = starts[measure.span.end]?.some(d => {
    const syntax = d.sign?.synsem.cont.eventSyntax;
    return syntax?.kind === "head" && syntax.heads.some(h => h.relation === "before" || h.relation === "after");
  });
  if (event ? directed : !directed) return;
  if (pairs) {
    const plan = eventPlan(context);
    for (let i = pairs.length - 1; i > 0 && measure; i -= 2) {
      const tail = plan.combine(pairs[i], measure);
      measure = tail && plan.combine(pairs[i - 1], tail);
    }
  }
  return measure;
}

export function openEventDisplacement(selection: HpsgEventSelection): boolean {
  for (const daughter of selection.daughters) {
    if (daughter.quantity || daughter.relation !== "before" && daughter.relation !== "after") return false;
  }
  return true;
}

function nominalSupply(nominal: HpsgEventNominal): number {
  let slots = EventSlot.Nominal;
  if (nominal.argument?.role === AdviceArgumentRole.Object || nominal.argument?.role === AdviceArgumentRole.Theme)
    slots |= EventSlot.Product;
  if (modifiableNominal(nominal)) slots |= EventSlot.Modifiable;
  if (nominal.event && mealAnchorForDaypart(nominal.event.timing)) slots |= EventSlot.Daypart;
  if (nominal.event || nominal.modifiedMealState) slots |= EventSlot.Time;
  if (nominal.event || nominal.kind === "qualified-meal") slots |= EventSlot.Bounded;
  return slots;
}

export function positionedCadence(sign: HpsgSign): boolean {
  const { head, valence, cont, nonlocal } = sign.synsem, schedule = head.schedule;
  return sign.type === "schedule-sign" && !cont.eventSyntax && !!valence.temporal?.independentFrequency &&
    !!schedule && schedule.frequency !== undefined && !schedule.when?.length && !schedule.timeOfDay?.length &&
    schedule.duration === undefined && !schedule.dayOfWeek?.length && !schedule.calendarEvents?.length &&
    !head.method && !head.dose && !valence.instructionActions?.length && !valence.prn && !cont.condition &&
    !nonlocal?.scopeRequirements?.length;
}

function eventDemand(sign: HpsgSign): number {
  const value = sign.synsem.cont.eventSyntax;
  if (!value) return localPositionBoundary(sign) ? EventSlot.PositionPeer : 0;
  if (value.kind === "clock-reference") return value.link ? EventSlot.Clock : EventSlot.Connector;
  const clinical = clinicalEventSlots(value);
  switch (value.kind) {
    case "modifier": return clinical | EventSlot.Modifiable;
    case "head": return clinical | EventSlot.Head | EventSlot.Nominal | EventSlot.Phrase | EventSlot.HeadList;
    case "measure-choice": return EventSlot.Phrase;
    case "measure": return clinical | EventSlot.Head | EventSlot.HeadList | EventSlot.Phrase |
      (value.quantity.minutes !== undefined && licensesTrailingEventOffset(value.quantity) ? EventSlot.MeasureList : 0) |
      (value.quantity.bound ? EventSlot.Bounded : 0) |
      (licensesTrailingEventOffset(value.quantity) ? EventSlot.Clock : 0);
    case "connector": return clinical | EventSlot.Nominal | EventSlot.Phrase | EventSlot.Head |
      (value.coordination === "disjunction" ? EventSlot.Displacement : EventSlot.Positions) |
      (LIST_SEPARATORS.has(value.connector) ? EventSlot.Connector : 0);
    case "phrase": return clinical | EventSlot.Time | EventSlot.Phrase | EventSlot.ComplementList |
      (localPositionSelection(value) ? EventSlot.PositionPeer : 0) |
      (openEventDisplacement(value.selection) ? EventSlot.Displacement : 0);
    case "nominal": return clinical | nominalContinuation(value.nominal);
    case "positions": return value.cadence ? 0 : EventSlot.ComplementList | EventSlot.PositionCadence | EventSlot.PositionPeer;
    case "tail": return clinical;
  }
}

/** Project the bound once for the signed measure. Whole unmarked
 * days belong to Course and cannot supply a trailing displacement. */
function eventSupply(context: HpsgClauseContext, sign: HpsgSign): number {
  const value = sign.synsem.cont.eventSyntax;
  // An open reference can select a lexical Clock even if that sign
  // also carries Event syntax. Keep both roles for the same daughter.
  const clock = sign.type === "schedule-sign" && !sign.construction &&
    sign.synsem.valence.temporal?.clocks?.length === 1 ? EventSlot.Clock : 0;
  return clock | (value ? syntacticEventSupply(value) : clinicalEventSupply(sign, context) |
    (positionedCadence(sign) ? EventSlot.PositionCadence : 0));
}

function syntacticEventSupply(value: HpsgEventSyntax): number {
  switch (value.kind) {
    case "head": return EventSlot.Head;
    case "nominal": return nominalSupply(value.nominal);
    case "phrase": return EventSlot.Phrase | (localPositionSelection(value) ? EventSlot.PositionPeer : 0);
    case "positions": return value.cadence ? 0 : EventSlot.Positions | EventSlot.PositionPeer;
    case "connector": return EventSlot.Connector;
    case "tail": return value.positionOnly ? EventSlot.PositionPeer : value.daughter.kind === "head" ? EventSlot.HeadList :
      value.daughter.kind === "measure" || value.daughter.kind === "measure-choice" ? EventSlot.MeasureList : EventSlot.ComplementList;
    case "measure-choice": return EventSlot.Displacement;
    case "measure": return licensesTrailingEventOffset(value.quantity) ? EventSlot.Displacement : 0;
    default: return 0;
  }
}

// The chart, lexical closure and nominated callers use the same
// constituent equations. Rank and open obligations distinguish offers,
// while the immutable Event equation uses only the observed daughters.
function eventPlan(context: HpsgClauseContext): EventPlan {
  const cache = context.clinicalCache;
  const plans = cache.eventPlans ??= new WeakMap();
  const prior = plans.get(context);
  if (prior && prior.inventory === cache.eventDaughters) return prior;
  const plan = eventEquations(context);
  plans.set(context, plan);
  return plan;
}

export type EventPlan = ReturnType<typeof eventEquations>;

function eventEquations(context: HpsgClauseContext) {
  const cache = context.clinicalCache;
  let nominees: typeof cache.activityNominees;
  let candidates: WeakSet<HpsgSynsem> | undefined;
  function candidate(s: HpsgSynsem) {
    if (cache.activityNominees !== nominees) {
      nominees = cache.activityNominees;
      candidates = undefined;
      if (nominees) for (const value of nominees.values()) {
        if (value?.candidate) (candidates ??= new WeakSet()).add(value.candidate.synsem);
      }
    }
    return candidates?.has(s);
  }
  // The registered port and the corresponding Event equations read
  // the same three immutable membership sets in this inventory.
  let observations: WeakMap<HpsgSign, ReturnType<EventEvidenceIndex["read"]>> | undefined;
  let index: EventEvidenceIndex | undefined;
  function evidence(sign: HpsgSign) {
    let value = observations?.get(sign);
    if (!value) {
      value = (index ??= new EventEvidenceIndex(context.tokens)).read(sign);
      (observations ??= new WeakMap()).set(sign, value);
    }
    return value;
  }

  function side(left: boolean) {
    const values = new NativePortIndex(), offers = new NativePortIndex();
    const fixed = new WeakMap<HpsgSign, object>();
    const bases = new WeakMap<HpsgSign, NativePortClass>();
    const roles = new WeakMap<HpsgSign, number>();
    const absent = offers.intern([{ kind: "absent" }]);
    function slots(sign: HpsgSign) {
      let value = roles.get(sign);
      if (value === undefined) {
        value = left ? eventDemand(sign) : eventSupply(context, sign);
        roles.set(sign, value);
      }
      return value;
    }
    let states: NativePortIndex | undefined;
    let syntaxValues: NativePortIndex | undefined;
    let syntaxes: WeakMap<HpsgEventSyntax, NativePortClass> | undefined;
    let clinicalSyntaxes: WeakMap<HpsgEventSyntax, NativePortClass> | undefined;
    type Body = Extract<HpsgEventSyntax, { kind: "nominal" | "head" | "phrase" }>;
    let bodies: WeakMap<object, Partial<Record<Body["kind"], NativePortClass>>> | undefined;
    function bodyMeaning(syntax: Body): NativePortClass {
      const body = syntax.kind === "nominal" ? syntax.nominal
        : syntax.kind === "head" ? syntax.heads : syntax.selection.daughters;
      const knownBodies = bodies ??= new WeakMap();
      let known = knownBodies.get(body);
      const prior = known?.[syntax.kind];
      if (prior) return prior;
      const ports: NativeObservedPort[] = [{ kind: "value", value: syntax.kind }];
      const positions = new Map<object, number>(), shape: number[] = [];
      eventSlots(syntax, slot => {
        if (!positions.has(slot)) positions.set(slot, positions.size);
        shape.push(positions.get(slot)!);
      }, ports, true);
      ports.push({ kind: "value", value: shape });
      const result = (syntaxValues ??= new NativePortIndex()).intern(ports);
      if (!known) knownBodies.set(body, known = {});
      known[syntax.kind] = result;
      return result;
    }
    function syntaxMeaning(syntax: HpsgEventSyntax, aliases: boolean): NativePortClass {
      const known = aliases ? syntaxes ??= new WeakMap() : clinicalSyntaxes ??= new WeakMap();
      const prior = known.get(syntax);
      if (prior) return prior;
      const ports: NativeObservedPort[] = [{ kind: "value", value: syntax }];
      if (aliases && (syntax.kind === "nominal" || syntax.kind === "head" || syntax.kind === "phrase")) {
        ports.push({ kind: "nominal", origin: bodyMeaning(syntax) });
        if (syntax.kind === "phrase" && syntax.selection.owner)
          ports.push({ kind: "nominal", origin: syntax.selection.owner });
      } else if (aliases) {
        const positions = new Map<object, number>(), shape: number[] = [];
        eventSlots(syntax, slot => {
          if (!positions.has(slot)) positions.set(slot, positions.size);
          shape.push(positions.get(slot)!);
        }, ports);
        ports.push({ kind: "value", value: shape });
      } else eventOwners(syntax, ports);
      const result = (syntaxValues ??= new NativePortIndex()).intern(ports);
      known.set(syntax, result);
      return result;
    }
    function meaning(sign: HpsgSign): object {
      const s = sign.synsem, syntax = s.cont.eventSyntax;
      let key = fixed.get(sign);
      if (!key) {
        const { start, end } = sign.span;
        const ports: NativeObservedPort[] = [{ kind: "value", value: [start, end, sign.tokens.length] }];
        if (!left && (!syntax || sign.type === "schedule-sign" && !sign.construction &&
            s.valence.temporal?.clocks?.length === 1)) {
          eventClinicalInput(sign, slots(sign), ports);
          const { sites, selected, conjunctions } = evidence(sign);
          if (syntax) ports.push({ kind: "nominal", origin: syntaxMeaning(syntax, false) });
          ports.push({ kind: "value", value: [
            new Set(sign.consumedTokenIndices).size === end - start, sites?.id, selected?.id, conjunctions?.id] });
        } else if (syntax) {
          ports.push({ kind: "nominal", origin: syntaxMeaning(syntax, true) });
        } else if (left && localPositionBoundary(sign)) {
          ports.push({ kind: "value", value: s.cont.instructionRelationMarkers });
        }
        // The left constituent reads its leading token only. Right tokens
        // may have independent lexical support, including a clock linker.
        const length = left ? Math.min(1, sign.tokens.length) : sign.tokens.length;
        for (let i = 0; i < length; i++) {
          const token = sign.tokens[i];
          if (token !== context.tokens[start + i])
            ports.push({ kind: "value", value: i }, { kind: "nominal", origin: token });
        }
        fixed.set(sign, key = values.intern(ports));
      }
      // A later lexical subscription can add a support or counted noun.
      // Only that operand changes, and the old fact remains immutable.
      if (!left) {
        if (!syntax) {
          const support = cache.supportActivities?.get(sign);
          if (support) return (states ??= new NativePortIndex()).intern([
            { kind: "nominal", origin: key }, { kind: "nominal", origin: support }]);
        } else if (syntax.kind === "tail" && cache.accompanimentCounts) {
          const parts = asComplements(syntax.daughter);
          if (parts?.length === 1 && cache.accompanimentCounts.has(parts[0].nominal))
            return (states ??= new NativePortIndex()).intern([{ kind: "nominal", origin: key }]);
        }
      }
      return key;
    }
    function offer(sign: HpsgSign) {
      const s = sign.synsem, syntax = s.cont.eventSyntax;
      const supplied = slots(sign);
      if (!supplied) return absent;
      let base = bases.get(sign);
      if (!base) {
        const ports: NativeObservedPort[] = [{ kind: "value", value: [sign.type, sign.fs.type,
          !!sign.fs.features.SYNSEM, supplied, sign.score, evidenceLength(sign), sign.warnings,
          !!sign.construction] }];
        if (left) {
          for (let i = 1; i < sign.tokens.length; i++) {
            const token = sign.tokens[i];
            if (token !== context.tokens[sign.span.start + i])
              ports.push({ kind: "value", value: i }, { kind: "nominal", origin: token });
          }
          if (syntax?.kind === "phrase" && syntax.selection.kind === "complement" &&
              syntax.selection.representation === "schedule") {
            ports.push({ kind: "synsem", synsem: s });
            observedOwners(s, ports);
          }
        } else if (!syntax || supplied & EventSlot.Clock) {
          ports.push({ kind: "synsem", synsem: s });
          observedOwners(s, ports);
          ports.push({ kind: "value", value: [sign.ownedScheduleDaughterStart,
            sign.selectedScheduleDaughters, sign.choiceClockStops, sign.siteTokenIndices, sign.consumedTokenIndices] });
          if (sign.prohibitedAlternative) ports.push({ kind: "nominal", origin: sign.prohibitedAlternative });
        }
        for (const obligation of s.nonlocal?.scopeRequirements ?? [])
          ports.push({ kind: "open", obligation });
        bases.set(sign, base = offers.intern(ports));
      }
      const state = meaning(sign);
      const ports: NativeObservedPort[] = [base.open ? { kind: "open", obligation: base } : { kind: "nominal", origin: base },
        { kind: "nominal", origin: state }];
      if (left) {
        if (cache.activityNominees?.get(sign.span.start)?.head === sign)
          ports.push({ kind: "nominal", origin: sign });
      } else if (!syntax || supplied & EventSlot.Clock) {
        if (candidate(s)) ports.push({ kind: "nominal", origin: s });
        ports.push({ kind: "value", value: !!cache.leftDependentFragments?.has(sign) });
      }
      const result = offers.intern(ports);
      semantics.set(result, state);
      return result;
    }

    return { meaning, offer };
  }

  const semantics = new WeakMap<object, object>();
  let lhs: ReturnType<typeof side> | undefined, rhs: ReturnType<typeof side> | undefined;
  const leftSide = () => lhs ??= side(true), rightSide = () => rhs ??= side(false);
  const pairs = new WeakMap<object, WeakMap<object, SupportedEvent | "article" | "calendar" | false>>();
  function deduce(left: HpsgSign, right: HpsgSign): EventFact | false {
    const l = leftSide().meaning(left), r = rightSide().meaning(right);
    let row = pairs.get(l);
    if (!row) pairs.set(l, row = new WeakMap());
    let fact = row.get(r);
    if (fact === undefined) {
      const value = deduceEvent(context, left, right);
      fact = value && typeof value !== "string"
        ? { ...value, left: left.synsem.cont.eventSyntax, right: right.synsem } : value ?? false;
      row.set(r, fact);
    }
    return typeof fact === "object" ? supportedEvent(fact, left, right) : fact;
  }
  // The Event equation owns an immutable selected meaning, not one
  // mutation of that meaning per proof offer. Material publication still
  // reads currentSelection for every actual demand.
  let ordinarySelections: WeakMap<HpsgEventSelection, EventSelectionProposal> | undefined;
  let distinctSelections: WeakMap<HpsgEventSelection, EventSelectionProposal> | undefined;
  function select(source: HpsgEventSelection, distinctOffsets = false): EventSelectionProposal {
    const cache = distinctOffsets
      ? distinctSelections ??= new WeakMap() : ordinarySelections ??= new WeakMap();
    const prior = cache.get(source);
    if (prior) return prior;
    const proposal = selectionProposal(context, { ...source }, distinctOffsets);
    cache.set(source, proposal);
    return proposal;
  }
  let proposals: WeakMap<HpsgDaughterDeduction, {
    left: HpsgSign; right: HpsgSign; value: EventProposal
  }> | undefined;
  function proposal(left: HpsgSign, right: HpsgSign, fact: EventConclusion, deduction?: HpsgDaughterDeduction): EventProposal {
    if (!deduction) return eventProposal(context, left, right, fact, select);
    const offers = proposals ??= new WeakMap();
    let current = offers.get(deduction);
    if (!current || current.left !== left || current.right !== right) {
      current = { left, right, value: eventProposal(context, left, right, fact, select) };
      offers.set(deduction, current);
    }
    return current.value;
  }
  // Nominated lexical daughters use the registered producer through the
  // same compiled contract. Its lifetime follows this lexical inventory.
  let invocation: CompiledDaughterPlan | undefined;
  function combine(left: HpsgSign, right: HpsgSign, accept?: HpsgMotherAcceptance): HpsgSign | undefined {
    return (invocation ??= compileDaughterPlan(EVENT_CONSTITUENT_PHRASE_RULE, context)).combine(left, right, accept, "ordinal");
  }
  return { inventory: cache.eventDaughters, deduce, evidence, combine, proposal,
    left: (s: HpsgSign) => leftSide().offer(s), right: (s: HpsgSign) => rightSide().offer(s),
    meaning: (port: object) => semantics.get(port) ?? port };
}

// Selected nominal, cadence and measure identity is observed by signed
// members. It is a support edge, not a reason to repeat the equation.
// Enumerate the same typed positions on equivalent inputs and substitute
// only inherited operands, leaving the new grammatical records intact.
function eventSlots(value: HpsgEventSyntax, add: (origin: object) => void,
  ports?: NativeObservedPort[], bodyOnly = false) {
  const expanded = new Set<object>();
  function nominal(n: HpsgEventNominal) {
    add(n);
    if (expanded.has(n)) return;
    expanded.add(n);
    if (n.event) add(selectedEventNominalOrigin(n));
    if (n.actionSynsem) add(n.actionSynsem);
    if (ports) eventNominalOwners(n, ports);
    for (const d of n.adjuncts ?? []) complement(d);
  }
  function head(h: HpsgEventHead) {
    if (h.quantity) add(h.quantity);
    if (h.cadence) add(h.cadence);
  }
  function complement(d: HpsgEventComplement) {
    head(d);
    nominal(d.nominal);
  }
  function syntax(current: HpsgEventSyntax) {
    const body = bodyOnly && current === value;
    if (!body) add(current);
    if (expanded.has(current)) return;
    expanded.add(current);
    switch (current.kind) {
      case "nominal": nominal(current.nominal); break;
      case "head": for (const h of current.heads) head(h); break;
      case "measure": add(current.quantity); break;
      case "measure-choice": add(current.quantity); syntax(current.tail); break;
      case "tail": syntax(current.daughter); break;
      case "positions": {
        const selection = current.shared.cont.eventSyntax;
        if (selection) syntax(selection);
        break;
      }
      case "clock-reference":
        head(current.head);
        nominal(current.nominal);
        if (ports) ports.push({ kind: "nominal", origin: current.argument });
        break;
      case "phrase":
        if (!body) {
          add(current.selection);
          if (ports && current.selection.owner) ports.push({ kind: "nominal", origin: current.selection.owner });
        }
        for (const d of current.selection.daughters) complement(d);
        break;
    }
  }
  syntax(value);
}

type SupportedEvent = EventConclusion & {
  left?: HpsgEventSyntax;
  right: HpsgSynsem;
};

function supportedEvent(fact: SupportedEvent, left: HpsgSign, right: HpsgSign): EventConclusion {
  const l = left.synsem.cont.eventSyntax, r = right.synsem.cont.eventSyntax;
  if (l === fact.left && (r ? r === fact.right.cont.eventSyntax : right.synsem === fact.right)) return fact;
  const bindings = new Map<object, object>();
  function bind(old: HpsgEventSyntax, actual: HpsgEventSyntax) {
    if (old === actual) return;
    const inputs: object[] = [];
    eventSlots(old, input => inputs.push(input));
    let i = 0;
    eventSlots(actual, input => bindings.set(inputs[i++], input));
  }
  if (fact.left && l) bind(fact.left, l);
  if (r) bind(fact.right.cont.eventSyntax!, r);
  else {
    bindings.set(fact.right, right.synsem);
    if (fact.activity) bindings.set(fact.activity.prior, fact.activity.bind(right.synsem));
    const prior = fact.right.valence.site;
    if (prior && right.synsem.valence.site) bindings.set(prior, right.synsem.valence.site);
  }
  function current<T extends object>(v: T): T {
    return (bindings.get(v) as T | undefined) ?? v;
  }
  function nominal(n: HpsgEventNominal): HpsgEventNominal {
    if (bindings.has(n)) return current(n);
    const actionSynsem = n.actionSynsem && current(n.actionSynsem);
    const origin = lexicalEvents.get(n);
    if (n.actionSynsem === actionSynsem && !n.adjuncts && !n.locations && (!origin || current(origin) === origin)) return n;
    const copy = { ...n };
    if (actionSynsem) copy.actionSynsem = actionSynsem;
    if (n.adjuncts) copy.adjuncts = n.adjuncts.map(complement);
    if (n.locations) copy.locations = n.locations.map(l => ({ ...l, site: current(l.site) }));
    if (origin) lexicalEvents.set(copy, selectedEventNominalOrigin(current(origin)));
    return copy;
  }
  function head<T extends HpsgEventHead>(h: T): T {
    return { ...h, ...(h.quantity ? { quantity: current(h.quantity) } : {}),
      ...(h.cadence ? { cadence: current(h.cadence) } : {}) };
  }
  function complement(d: HpsgEventComplement): HpsgEventComplement {
    const prior = bindings.get(d) as HpsgEventComplement | undefined;
    if (prior) return prior;
    const next = { ...head(d), nominal: nominal(d.nominal) };
    bindings.set(d, next);
    return next;
  }
  function selection(selected: HpsgEventSelection) {
    const next = { ...selected, daughters: selected.daughters.map(complement) };
    if (selected.immediateBase) next.immediateBase = current(selected.immediateBase);
    if (selected.alternativeDaughters)
      next.alternativeDaughters = selected.alternativeDaughters.map(group => group.map(complement));
    return next;
  }
  function result(value: EventResult): EventResult {
    if (bindings.has(value)) return current(value);
    switch (value.kind) {
      case "nominal": case "meal-qualifier": return { ...value, nominal: nominal(value.nominal) };
      case "clock-reference": return { ...value, head: head(value.head), nominal: nominal(value.nominal) };
      case "head": return { ...value, heads: value.heads.map(head) };
      case "measure-choice": return { ...value, quantity: current(value.quantity), tail: current(value.tail) };
      case "tail": return { ...value, daughter: result(value.daughter) as HpsgEventSyntax };
      case "phrase": return { kind: "phrase", selection: selection(value.selection) };
      case "offset-groups": return { ...value, groups: value.groups.map(selection), shared: selection(value.shared) };
      case "positions": return { ...(l?.kind === "positions" ? l : value), cadence: value.cadence && current(value.cadence) };
      default: return value;
    }
  }
  return { ...fact, syntax: result(fact.syntax) };
}

// Pure clinical input of the Event rule. Calendar and Article return
// a marker instruction, so their inherited records do not enter this
// equation. An Action contributes its actual binding names and the
// ranges, links and sources read while closing that Activity.
function eventClinicalInput(sign: HpsgSign, slots: number, ports: NativeObservedPort[]) {
  const { head: h, valence: v, cont: c, nonlocal } = sign.synsem;
  const t = v.temporal, clocks = t?.clocks;
  const actions = v.instructionActions, one = actions?.length === 1 ? actions[0] : undefined;
  const dose = h.dose?.actionBinding, site = v.site;
  function owner(origin?: object) {
    if (origin) ports.push({ kind: "nominal", origin });
  }
  const clock = sign.type === "schedule-sign" && !sign.construction && clocks?.length === 1;
  ports.push({ kind: "value", value: [slots, sign.type, !!sign.construction, !!clock,
    !!h.method, !!h.dose, !!h.route, !!h.schedule, !!site, !!v.prn, !!v.instructions?.length,
    !!v.patientInstruction, !!actions?.length, !!v.instructionCondition, !!v.opaqueInstruction,
    !!c.condition, !!c.utterance, !!c.utterance?.pending, !!c.scopedAdministrations?.length,
    !!c.coordinationMarker, !!nonlocal?.scopeRequirements?.length,
    t?.constraints?.every(value => !value.owner && !!value.value.dayOfWeek?.length)] });
  if (slots & EventSlot.PositionCadence) ports.push({ kind: "synsem", synsem: sign.synsem });
  if (slots & EventSlot.Site) {
    ports.push({ kind: "value", value: site });
    owner(site?.actionOwner);
    owner(site?.administrationOwner);
  }
  if (slots & EventSlot.Actions) {
    for (const action of actions!) owner(action);
    for (const link of v.instructionCoordinations ?? []) { owner(link.left); owner(link.right); }
    ports.push({ kind: "value", value: v.instructionCoordinations });
  }
  if (actions?.length) {
    for (const directive of v.instructionDirectives ?? []) owner(directive.frame);
    ports.push({ kind: "value", value: v.instructionDirectives });
  }
  if (slots & EventSlot.Amount || one) {
    ports.push({ kind: "value", value: [h.dose, h.route?.sourceRanges, h.route?.sourceRange,
      h.schedule, site?.range, t?.recurrenceRanges, t?.coordinationRanges, t?.independentCadence, t?.doseRanges,
      !!v.instructionDirectives?.length, !!c.clinicalAdjunct, !!c.guard, !!c.instructionRelationMarkers?.length] });
  }
  if (clock || one || slots & EventSlot.Amount) {
    ports.push({ kind: "value", value: [clocks, h.schedule?.timeOfDay === clocks?.[0]?.values,
      clock && h.schedule?.sourceRanges] });
    for (const slot of clocks ?? []) {
      owner(slot.owner);
      for (const argument of slot.arguments ?? []) owner(argument);
    }
  }
  if (one) {
    owner(one);
    owner(dose?.frame);
    owner(dose?.argument);
    owner(dose?.administration);
    owner(site?.actionOwner);
    owner(h.method?.actionOwner);
    ports.push({ kind: "value", value: [h.method, h.route, site, c.coordinationMarker,
      dose?.nominal ? argumentPosition(one, dose.nominal) : -1,
      c.eventSelections?.map(e => [e.source, e.owner === one,
        e.arguments?.map(a => argumentPosition(one, a)), e.daughters.map(d =>
          [d.nominal.argument ? argumentPosition(one, d.nominal.argument) : -1, d.nominal.argument === dose?.nominal])])] });
  }
}

function eventNominalOwners(nominal: HpsgEventNominal, ports: NativeObservedPort[]) {
  if (nominal.action) ports.push({ kind: "nominal", origin: nominal.action });
  if (nominal.argument) ports.push({ kind: "nominal", origin: nominal.argument });
  if (nominal.actionSynsem) observedOwners(nominal.actionSynsem, ports);
}

function eventOwners(value: HpsgEventSyntax, ports: NativeObservedPort[]) {
  function nominal(n: HpsgEventNominal) {
    eventNominalOwners(n, ports);
    for (const d of n.adjuncts ?? []) nominal(d.nominal);
  }
  if (value.kind === "nominal" || value.kind === "clock-reference") nominal(value.nominal);
  if (value.kind === "clock-reference") ports.push({ kind: "nominal", origin: value.argument });
  if (value.kind === "phrase") {
    if (value.selection.owner) ports.push({ kind: "nominal", origin: value.selection.owner });
    for (const d of value.selection.daughters) nominal(d.nominal);
  }
  if (value.kind === "tail") eventOwners(value.daughter, ports);
  if (value.kind === "positions") {
    const selection = value.shared.cont.eventSyntax;
    if (selection) eventOwners(selection, ports);
  }
}

function deduceEvent(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign): EventFact | undefined {
  let l = left.synsem.cont.eventSyntax, r = right.synsem.cont.eventSyntax;
  // The original conjunction may extend a completed heterogeneous position
  // list. Its exact daughters remain in the shared native selection.
  if (l?.kind === "positions" && !l.cadence && !r && positionedCadence(right))
    return eventMother(context, left, "event-coordination-phrase", { ...l, cadence: right.synsem });
  if (!l && localPositionBoundary(left) && r && localPositionSelection(r))
    return eventMother(context, left, "event-coordination-tail", {
      kind: "tail", connector: left.tokens[0].original, coordination: "conjunction", daughter: r, positionOnly: true
    }, "right");
  if (l && r) {
    const before = localPositionSelection(l);
    if (r.kind === "tail" && r.positionOnly) {
      const after = localPositionSelection(r.daughter);
      return before && after && localPositionPair(context, left, right, before, after, r.connector);
    }
    const after = before && localPositionSelection(r);
    if (before && after) {
      const joined = localPositionPair(context, left, right, before, after);
      if (joined) return joined;
    }
  }
  if (l?.kind === "positions" && r?.kind === "tail" && r.coordination === "conjunction")
    l = l.shared.cont.eventSyntax;
  if (l?.kind === "connector" && l.coordination === "conjunction" && r?.kind === "positions" && !r.cadence)
    r = r.shared.cont.eventSyntax;
  if (!l) return undefined;
  if (l.kind === "clock-reference") return extendReferenceTime(context, left, right, l);
  if (r?.kind === "clock-reference") return undefined;
  // Only the condition construction may discharge this open valence.
  if (l.kind === "phrase" && l.selection.representation === "condition" ||
      r?.kind === "phrase" && r.selection.representation === "condition") return undefined;
  if (!r) {
    // A displacement selects an independently governed lexical Clock.
    // Complete that one daughter before the normal coordination and Action
    // ownership rules consume it. A range cannot supply a scalar offset.
    if (l.kind === "measure" && right.type === "schedule-sign" && !right.construction) {
      const clocks = right.synsem.valence.temporal?.clocks;
      const clock = clocks?.length === 1 && clocks[0];
      if (!clock || clock.owner || clock.selectedScope || clock.arguments?.length !== 1 ||
          clock.values.length !== 1 || !licensesTrailingEventOffset(l.quantity) ||
          clock.relation !== AdviceRelation.Before && clock.relation !== AdviceRelation.After) return undefined;
      const span = sourceRange(context, left.span.start, right.span.end);
      if (l.quantity.ranged) {
        // A range is authored wording, never a scalar displacement.
        const prior = context.tokens[left.span.start - 1];
        if (!prior || !getProceduralFrames(context).some(action =>
            action.span.end === prior.sourceEnd && action.args.length === 1 &&
            action.args[0].role === AdviceArgumentRole.Object)) return;
        const argument: AdviceArgument = { role: AdviceArgumentRole.Time, relation: clock.relation,
          normalized: clock.values[0], span, text: source(context, left.span.start, right.span.end), authoredPhrase: true };
        return eventMother(context, left, "event-complement-phrase",
          { kind: "measured-clock", clock: { ...clock, sourceRange: span, arguments: [argument] } }, "right");
      }
      const { value, unit, bound } = l.quantity;
      const comparator = l.quantity.comparator ?? (bound === "minimum" ? ">=" : bound === "maximum" ? "<=" : undefined);
      // A typed point and a scalar displacement have a complete normal
      // form. Preserve any authored qualifier on the point itself.
      const point = clock.arguments[0];
      const argument: AdviceArgument = { ...point, span,
        ...(point.normalized === clock.values[0] && !comparator ? {} : { authoredPhrase: true as const }),
        text: source(context, left.span.start, right.span.end),
        quantity: { value, unit, ...(comparator ? { comparator } : {}) } };
      return eventMother(context, left, "event-complement-phrase",
        { kind: "measured-clock", clock: { ...clock, sourceRange: span, arguments: [argument] } }, "right");
    }
    const supply = clinicalEventSupply(right, context);
    if (!(clinicalEventSlots(l) & supply)) return undefined;
    return combineEventLeftWithClinicalRight(context, left, right, l, supply);
  }
  if (l.kind === "head" && r.kind === "nominal") {
    const head = l.heads[0];
    const valence = eventNominalValence(context, l.heads, r.nominal);
    if (!valence) return;
    if (l.heads.length === 1 && head.relation === "with" && splitsFixedMeal(context, r.nominal)) return undefined;
    // A registered headed nominal (for example AFTER + the first dose)
    // already has a lexical owner. Its separate material adjunct must not
    // make that known Time eligible for the unresolved activity construction.
    if ((r.nominal.kind === "opaque" || r.nominal.kind === "activity") && r.nominal.adjuncts?.length &&
        l.heads.some(head => nominalArgument(context, head.end - 1, r.nominal.adjuncts![0].start)?.role === AdviceArgumentRole.Time))
      return undefined;
    const daughters = l.heads.map((head, index) => ({
      ...head, end: r.nominal.end, nominal: l.coordination === "disjunction" && l.heads.length > 1
        ? r.nominal : governedEventNominal(context, r.nominal, head.relation),
      connector: index ? (l.coordination === "conjunction" ? "and" : "or") : ""
    }));
    const selected = selection(context, left.span.start, right.span.end, daughters,
      l.heads.length > 1 ? "relation-coordination" : "complement", l.coordination);
    if (valence === "condition") selected.representation = "condition";
    return eventMother(context, left, l.heads.length > 1
      ? "event-coordination-phrase" : "event-complement-phrase", { kind: "phrase", selection: selected });
  }
  if (r.kind === "tail" && r.daughter.kind !== "head") {
    return combineEventTail(context, left, right, l, r);
  }
  if (l.kind === "modifier" && r.kind !== "nominal") return undefined;
  if (l.kind === "nominal" && r.kind !== "nominal" && r.kind !== "phrase") return undefined;
  if (l.kind === "phrase" && r.kind === "measure" &&
      !licensesTrailingEventOffset(r.quantity)) {
    return undefined;
  }
  return combineEventNonHeadNominal(context, left, right, l, r);
}

export function eventDaughterRelation(context: HpsgClauseContext): HpsgDaughterJoin {
  return {
    keys: overlapKeys,
    left: eventDemand,
    right: sign => eventSupply(context, sign),
    admits: (left, right) => !!((left as number) & (right as number))
  };
}

/** All alternatives live in the main chart. Head/complement, coordinator/tail,
 * and shared-relation constructions produce actual typed daughter graphs. */
export const EVENT_CONSTITUENT_PHRASE_RULE: HpsgNativePhraseRule<HpsgClauseContext> = {
  id: "hpsg.cx.event.constituents",
  daughterPorts: eventPlan,
  admission: "join",
  daughterRelation: eventDaughterRelation,
  daughterKeys: [
    { left: ordinaryEventDaughter, right: ordinaryEventDaughter },
    { left: localPositionBoundary, right: sign => !!localPositionSelection(sign.synsem.cont.eventSyntax) },
    { left: ordinaryEventDaughter, right: implicitEventDaughter },
    { left: sign => !!(eventDemand(sign) & EventSlot.PositionCadence), right: positionedCadence },
    { left: sign => sign.synsem.cont.eventSyntax?.kind === "measure",
      right: sign => sign.type === "schedule-sign" && !sign.construction &&
        !!sign.synsem.valence.temporal?.clocks?.[0].relation },
    { left: sign => {
        const value = sign.synsem.cont.eventSyntax;
        return value?.kind === "clock-reference" && !value.link;
      },
      right: sign => {
        const value = sign.synsem.cont.eventSyntax;
        return value?.kind === "connector" && value.coordination === "disjunction";
      } },
    { left: sign => {
        const value = sign.synsem.cont.eventSyntax;
        return value?.kind === "clock-reference" && !!value.link;
      },
      right: sign => sign.type === "schedule-sign" && !sign.construction &&
        sign.synsem.valence.temporal?.clocks?.length === 1 }
  ],
  combine(context, left, right, acceptMother, deduction) {
    const l = left.synsem.cont.eventSyntax;
    if (!l && !localPositionBoundary(left)) return;
    const r = right.synsem.cont.eventSyntax;
    // This veto reads the current winner, never a permanent failure.
    if (l?.kind === "head" && r?.kind === "nominal" && r.nominal.kind === "opaque" &&
        r.nominal.adjuncts?.length && activityOwnsOpaqueNominal(context, left, right, r.nominal, acceptMother?.observeLive)) return;
    const plan = eventPlan(context), fact = plan.deduce(left, right);
    if (!fact) return;
    return typeof fact === "string" ? eventMarker(context, left, right, fact, acceptMother?.observeLive)
      : realizeEvent(context, left, right, fact, plan.proposal(left, right, fact, deduction), acceptMother);
  }
};


/** Bind the ordinary Event receiver to the existing current relation.
 * A certified independent group has no eligible Event supply. The proved
 * pending-member stage has no selected output synsem at all. Other current
 * producing stages stay unknown until their native equations are represented. */
export function eventConstituentPhraseRule(
  current: (context: HpsgClauseContext) => HpsgCurrentDaughterQuery<UtteranceCurrent>,
  adjacent?: () => object
): HpsgNativePhraseRule<HpsgClauseContext> {
  return {
    ...EVENT_CONSTITUENT_PHRASE_RULE,
    daughterRelation(context) {
      const join = eventDaughterRelation(context);
      // The original procedure-sequence publisher emits selected Events
      // and links but never eventSyntax. That is exactly the zero left
      // Event demand, not an exclusion from another position or provider.
      join.constructedTerm = (producer, active, left) => left && producer === adjacent?.() &&
        "kind" in active && active.kind === "procedure-sequence" ? 0 : undefined;
      return join;
    },
    currentQuery(context): HpsgCurrentDaughterQuery<UtteranceCurrent> {
      const query = current(context);
      return {
        ...query,
        operation: deduceEvent,
        project(producer, active, input, start, end) {
          const state = input as UtteranceCurrentConstraint;
          if (state.stage !== "independent-source" && state.stage !== "pending-member") return null;
          // The existing relation checks the original producer, exact source
          // interface, and actual current stage. Its positive source proof is
          // an exclusion for this receiving Event equation, not for another
          // producer or an arbitrary pending native constituent.
          return query.project(producer, active, input, start, end) ? undefined : null;
        }
      };
    }
  };
}

/** Settle an actual lexical ambiguity before its Event is used by the
 * procedure grammar. All ordinary later lexical and phrasal alternatives
 * still enter the chart. The phrases and their witnesses come from the
 * registered construction on the same live native daughter objects. */
export const lexicalSubstanceClosure: HpsgLexicalClosure<HpsgClauseContext> = {
  rule: EVENT_CONSTITUENT_PHRASE_RULE,
  apply(modifiers, lexicalEnd, starting, ending, offer, context) {
    if (!modifiers.length) return;
    type Entry = typeof modifiers[number];
    type Endpoint = { material: boolean; origins?: Set<Entry[]>; ordered?: Entry[] };
    type Row = { noun: Entry; end: Endpoint }[];
    const rows = new Map<number, Map<number, Row>>();
    function eligible(start: number, split: number): Row {
      const adjacent = starting(split), whole = starting(start), preceding = ending(start);
      if (!adjacent || !whole || !preceding) return [];
      // Whole lexical nominals and phrases are existential witnesses.
      // Index their endpoints before pairing any modifier with a noun.
      const ends = new Map<number, Endpoint>();
      for (const entry of whole) {
        if (entry.agendaIndex >= lexicalEnd) break;
        const sign = entry.sign, syntax = sign?.synsem.cont.eventSyntax;
        if (!sign || syntax?.kind !== "nominal") continue;
        const material = syntax.nominal.kind === "material" &&
          syntax.nominal.argument?.role === AdviceArgumentRole.Material && canPlanNativeUnification(context.deps);
        if (!material && syntax.nominal.kind !== "substance") continue;
        const prior = ends.get(sign.span.end);
        if (!prior) ends.set(sign.span.end, { material });
        else if (material) prior.material = true;
      }
      if (!ends.size) return [];
      const nouns: Entry[] = [];
      for (const entry of adjacent) {
        if (entry.agendaIndex >= lexicalEnd) break;
        const noun = entry.sign, syntax = noun?.synsem.cont.eventSyntax;
        if (!noun || syntax?.kind !== "nominal") continue;
        const end = ends.get(noun.span.end);
        if (end && (syntax.nominal.kind === "substance" ||
            end.material && syntax.nominal.kind === "material")) nouns.push(entry);
      }
      if (!nouns.length) return [];
      const heads: Entry[] = [];
      for (const entry of preceding) {
        if (entry.agendaIndex >= lexicalEnd) break;
        if (entry.sign?.synsem.cont.eventSyntax?.kind === "head") heads.push(entry);
      }
      if (!heads.length) return [];
      // A whole phrase licenses its governor's origin. Link the row
      // once, even if several lexical proofs support that same span.
      const origins = new Map<number, Entry[]>();
      for (const entry of offer.representatives(heads, true)) {
        const origin = entry.sign!.span.start;
        let group = origins.get(origin);
        if (!group) {
          origins.set(origin, group = []);
          for (const phrase of starting(origin) ?? []) {
            if (phrase.agendaIndex >= lexicalEnd) break;
            const sign = phrase.sign;
            if (sign?.synsem.cont.eventSyntax?.kind !== "phrase") continue;
            const end = ends.get(sign.span.end);
            if (end) (end.origins ??= new Set()).add(group);
          }
        }
        group.push(entry);
      }
      const row: Row = [];
      for (const noun of offer.representatives(nouns, false)) {
        const end = ends.get(noun.sign!.span.end)!;
        if (end.origins) row.push({ noun, end });
      }
      return row;
    }
    for (const { sign: modifier } of modifiers) {
      if (!modifier) continue;
      const { start, end } = modifier.span;
      let bySplit = rows.get(start);
      if (!bySplit) rows.set(start, bySplit = new Map());
      let row = bySplit.get(end);
      if (!row) bySplit.set(end, row = eligible(start, end));
      for (const { noun, end: target } of row) {
        if (!noun.sign) continue;
        const nominal = offer(modifier, noun.sign);
        if (nominal?.synsem.cont.eventSyntax?.kind !== "nominal") continue;
        // Only an admitted nominal demands these live heads. Preserve
        // lexical order when more than one governor length is licensed.
        if (!target.ordered) {
          const ordered: Entry[] = [];
          for (const group of target.origins!) for (const head of group) ordered.push(head);
          if (target.origins!.size > 1) ordered.sort((a, b) => a.agendaIndex - b.agendaIndex);
          target.ordered = ordered;
        }
        for (const { sign: head } of target.ordered) if (head) offer(head, nominal);
      }
    }
  }
};

/** The same lexical head and nominal can be requested by several
 * constructions. The signed complement includes its resolved arguments
 * and wording, which belong to these exact daughters in this clause. */
export function lexicalEventComplement(context: HpsgClauseContext, head: HpsgSign, noun: HpsgSign) {
  const inventory = context.clinicalCache.eventDaughters;
  const row = inventory?.complements?.get(head);
  function current(phrase: HpsgSign): boolean {
    const reads = inventory?.observations?.get(phrase);
    if (reads) for (const [read, before] of reads) if (!Object.is(read(), before)) return false;
    return true;
  }
  if (row?.context === context) {
    if (row.noun === noun && current(row.phrase)) return row.phrase;
    const alternative = row.alternatives?.get(noun);
    if (alternative && current(alternative)) return alternative;
  }
  // Retain the producer's actual live reads with its lexical result.
  // Reuse a signed complement only while those observations still hold.
  let reads: Map<() => unknown, unknown> | undefined;
  const accept: HpsgMotherAcceptance = Object.assign(() => true, {
    observeLive(read: () => unknown) { (reads ??= new Map()).set(read, read()); }
  });
  const phrase = eventPlan(context).combine(head, noun, accept);
  if (!phrase || !inventory || row && row.context !== context) return phrase;
  const event = phrase.synsem.cont.eventSelections?.[0];
  if (event?.kind !== "complement" || event.daughters.length !== 1) return phrase;
  if (reads) (inventory.observations ??= new WeakMap()).set(phrase, reads);
  if (row?.noun === noun) row.phrase = phrase;
  else if (row) (row.alternatives ??= new Map()).set(noun, phrase);
  else (inventory.complements ??= new Map()).set(head, { context, noun, phrase });
  return phrase;
}

/** A bounded lexical lookahead may request all one-head/complement derivations.
 * It uses the same phrase rule and returns every candidate; it does not select
 * an owner or install an opaque range before the main chart resolves ambiguity. */
const precedingMealAmountEnds = new WeakMap<HpsgClauseContext["clinicalCache"], number[]>();

/** A bare Method word can introduce the very object being prohibited.
 * Index completed medication Amounts, not possible Method readings, and
 * do not carry an Amount across the next Method or scope separator. */
function hasMealAmountBefore(context: HpsgClauseContext, before: number): boolean {
  let ends = precedingMealAmountEnds.get(context.clinicalCache);
  if (!ends) {
    precedingMealAmountEnds.set(context.clinicalCache, ends = []);
    let end = Infinity;
    for (let i = 0; i < context.tokens.length; i++) {
      const lower = normalizeTokenLower(context.tokens[i]);
      if (HARD_SEGMENT_BOUNDARY_TOKENS.has(lower) || isSentenceBoundaryChar(lower, 0) || lower === ";" ||
          ACTION_SEQUENCE_MARKERS.has(lower) || coordinationConnectorKind(lower) === "disjunction" ||
          isMedicationAdministrationMethod(lower, context.options)) end = Infinity;
      else if (end === Infinity) end = medicationAmountAt(context, i)?.end ?? Infinity;
      ends.push(end);
    }
  }
  return ends[before - 1] <= before;
}

/** A negative determiner directly before a meal word is a local "without" head.
 * It is one more alternative, so an authored interval keeps its own reading. */
const mealActivityDeterminers = new Set<string>();
for (const prefix of ACTION_DIRECTIVE_PREFIXES)
  if (prefix.polarity === AdvicePolarity.Negate && prefix.complement === "activity" &&
      prefix.parts.length === 1 && !prefix.modality) mealActivityDeterminers.add(prefix.parts[0]);

function negatesMeal(context: HpsgClauseContext, start: number): boolean {
  if (!quantityTokenAvailable(context, start + 1) ||
      !mealActivityDeterminers.has(normalizeTokenLower(context.tokens[start])) ||
      EVENT_TIMING_TOKENS[normalizeTokenLower(context.tokens[start + 1])] !== EventTiming.Meal ||
      !hasMealAmountBefore(context, start)) return false;
  // The meal word has to end its phrase: "no food restrictions" or "needed" name
  // something else, and "after 8 pm" or "for 2 hours" limit eating instead.
  const next = context.tokens[start + 2];
  if (!next || /^[.;,]$/u.test(next.original)) return true;
  const word = normalizeTokenLower(next);
  if (TIMING_ABBREVIATIONS[word] || WORD_FREQUENCIES[word] || isExplicitPrnClauseLead(context.tokens, start + 2)) return true;
  const relation = resolveAdviceRelationSurface(word);
  return relation !== AdviceRelation.For && !relationHasSemanticClass(relation, "temporal") &&
    (EVENT_PREPOSITIONS.has(word) || !!EVENT_TIMING_TOKENS[word]);
}

/** A receiving argument can select an exact nominal extent or a grammatical
 * nominal kind. The existing rule still decides if its head and noun combine. */
export function eventComplementCandidatesAt(
  context: HpsgClauseContext, start: number, selectedDurationEnd?: number,
  selectedNominal?: number | HpsgEventNominal["kind"]
): HpsgSign[] {
  if (!quantityTokenAvailable(context, start)) return [];
  const lower = normalizeTokenLower(context.tokens[start]);
  const prepositionalTime = !mealRelationFromToken(lower) && selectedNominal === undefined;
  const measured = selectedDurationEnd !== undefined && (selectedNominal !== undefined || isEventOffsetQualifiedLead(context, start, lower));
  if (prepositionalTime && !EVENT_PREPOSITIONS.has(lower) && !measured) return [];
  const lexical = eventConstituentLexicalRule();
  const initial = lexical.match(context, start);
  const heads = initial.filter(sign => sign.synsem.cont.eventSyntax?.kind === "head");
  // A selected nominal supplies its own type constraint on the measured
  // relation. Without that selection only the original unresolved head opens.
  if (measured) for (const measure of initial) {
    if (measure.synsem.cont.eventSyntax?.kind !== "measure" ||
        context.tokens[measure.span.end - 1].sourceEnd !== selectedDurationEnd) continue;
    for (const connector of lexical.match(context, measure.span.end)) {
      const syntax = connector.synsem.cont.eventSyntax;
      if (syntax?.kind !== "head" || syntax.heads.length !== 1 || selectedNominal === undefined && !syntax.heads[0].unresolved) continue;
      const head = eventPlan(context).combine(measure, connector);
      if (head) heads.push(head);
    }
  }
  const candidates: HpsgSign[] = [];
  for (const head of heads) for (const nominal of lexical.match(context, head.span.end)) {
    if (typeof selectedNominal === "number" && nominal.span.end !== selectedNominal) continue;
    const syntax = nominal.synsem.cont.eventSyntax;
    const selectedHead = head.synsem.cont.eventSyntax;
    const unresolved = selectedHead?.kind === "head" &&
      selectedHead.heads.every(value => value.unresolved && value.quantity);
    if (syntax?.kind !== "nominal" || typeof selectedNominal === "string" && syntax.nominal.kind !== selectedNominal ||
        prepositionalTime && !unresolved && !syntax.nominal.event) continue;
    const phrase = lexicalEventComplement(context, head, nominal);
    if (!phrase) continue;
    candidates.push(phrase);
  }
  return candidates;
}

export function crossesDeclaredProcedureMaterial(context: HpsgClauseContext, starts: readonly (readonly { sign?: HpsgSign }[] | undefined)[],
  source: HpsgSign, marker: HpsgSign): boolean {
  if (!context.options?.instructionConceptMap || source.synsem.valence.instructionActions?.length !== 1) return false;
  for (const arg of source.synsem.valence.instructionActions[0].args) {
    if (!arg.span || arg.role !== AdviceArgumentRole.Material && arg.role !== AdviceArgumentRole.Substance) continue;
    const span = tokenSpanForSource(context, arg.span);
    if (!span) continue;
    // The complete registered nominal can begin inside a measured
    // Material's range. Its own original extent still owns the opener.
    for (let at = span.start; at < span.end; at++) {
      for (const { sign } of starts[at] ?? []) {
        const lexical = sign?.synsem.cont.eventSyntax;
        if (!sign || sign.span.end < marker.span.end || lexical?.kind !== "nominal") continue;
        const selected = lexical.nominal.argument;
        if ((selected?.role === AdviceArgumentRole.Material || selected?.role === AdviceArgumentRole.Substance) &&
            selected.conceptId && callerSelectedNominal(context, sign.span.start, sign.span.end)?.code === selected.conceptId)
          return true;
      }
    }
  }
  return false;
}
