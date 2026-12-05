import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  type AdviceArgument, type AdviceFrame, type CanonicalAdditionalInstructionExpr,
  EventTiming, type TextRange
} from "../types";
import { LexKind } from "../lexer/token-types";
import { hasTimingAbbreviationMeaning, hasDayOfWeekMeaning, hasRouteMeaning, hasPrnMeaning } from "../lexer/meaning";
import { EVENT_TIMING_TOKENS, WORD_FREQUENCIES } from "../maps";
import { resolveAdviceNominalArgument, resolveCompoundAdviceNominalAt, selectAdditionalInstructionFromFrames, resolveSelectedRelationAlternativeInstruction } from "../advice";
import {
  qualifiedMealStateNominalAt, resolveEventTimingExpression, eventTimingNominalFacts, isAccompanimentClauseBoundary,
  type EventTimingExpression
} from "../event-timing-expression";
import {
  argumentFromConceptDefinition, medicationInstructionConceptSpanLimit,
  resolveMedicationInstructionConcept
} from "../instruction-concept-terminology";
import { frameActionDefinition, realizeSelectedInstructionAction } from "../instruction-graph";
import { resolveAdviceRelationSurface } from "../relation-terminology";
import type { HpsgClauseContext } from "./rule-context";
import { quantityTokenAvailable } from "./quantity-lexicon";
import { actionArgumentSpan, getProceduralFrames, sourceRangeAttachmentClass } from "./procedural-context";
import {
  EVENT_PREPOSITIONS, EVERY_INTERVAL_TOKENS_DATA, FREQUENCY_ADVERB_UNITS_DATA, EVENT_OFFSET_UNRESOLVED_CONNECTORS, ALTERNATE_EVENT_CADENCES, MEAL_TIMING_BY_RELATION, LIST_SEPARATORS, INSTRUCTION_NOMINAL_ARTICLES,
  coordinationConnectorKind, normalizeTokenLower
} from "./lexical-classes";
import {
  eventExpressionPartsAt, eventOffsetQuantityAt, isEventOffsetBoundLead, mealRelationFromToken, eventTimingForRelation, mealAnchorForDaypart, mealTimingForRelation,
  type EventOffsetQuantity
} from "./event-lexicon";
import { coordinateInstructionNominals, type SelectedInstructionNominal } from "./nominal-coordination";
import {
  lexicalSign, type HpsgLexicalRule, type HpsgPhraseRule, type HpsgSign,
  type HpsgSynsem, type HpsgType, type HpsgScheduleFeature
} from "./signature";
import { combineSignFeatureStructures } from "./feature-structure";

export type EventRelation = "before" | "after" | "with" | "without";
export interface HpsgEventNominal {
  start: number;
  end: number;
  kind: "qualified-meal" | "event" | "substance" | "opaque";
  event?: EventTimingExpression;
  /** The lexical lead is retained for the registered sleep/wake relation entries. */
  lead: string;
  argument?: AdviceArgument;
  /** Registered compounds are more specific lexical entries than their event prefix. */
  specificity: number;
}
export interface HpsgEventHead {
  start: number;
  end: number;
  relation?: EventRelation;
  quantity?: EventOffsetQuantity;
  /** EVERY contributes overt recurrence independently of a civil onset. */
  recurring?: true;
  /** An authored connector supplies no executable temporal relation. */
  unresolved?: true;
  /** A non-temporal nominal governor selected by the advice lexicon. */
  nominalRelation?: AdviceRelation;
}
export interface HpsgEventComplement extends HpsgEventHead {
  nominal: HpsgEventNominal;
  /** Relation selection can specialize a bare daypart into its corresponding meal. */
  timing?: EventTiming;
  connector: string;
}
export interface HpsgEventSelection {
  kind: "complement" | "coordination" | "relation-coordination" | "daypart-relation";
  start: number;
  end: number;
  source: TextRange;
  daughters: readonly HpsgEventComplement[];
  coordination?: "conjunction" | "disjunction";
  /** Complete non-schedule arguments selected by this phrase for its actual action governor. */
  arguments?: readonly AdviceArgument[];
}
/** Open valence is visible to the chart and can only be discharged by the event
 * phrase rules. Completed selections retain their daughters through projection. */
export type HpsgEventSyntax =
  | { kind: "nominal"; nominal: HpsgEventNominal }
  | { kind: "head"; heads: readonly HpsgEventHead[]; coordination?: "disjunction" }
  | { kind: "modifier"; text: string; article: boolean }
  | { kind: "measure"; quantity: EventOffsetQuantity }
  | { kind: "connector"; connector: string; coordination: "conjunction" | "disjunction" }
  | { kind: "tail"; connector: string; coordination: "conjunction" | "disjunction"; daughter: HpsgEventSyntax }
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
function nominalArgument(context: HpsgClauseContext, start: number, end: number): AdviceArgument | undefined {
  const text = source(context, start, end);
  const canonical = context.tokens.slice(start, end).map(normalizeTokenLower).join(" ");
  const selected = resolveMedicationInstructionConcept(text, context.options) ??
    resolveMedicationInstructionConcept(canonical, context.options);
  return selected ? argumentFromConceptDefinition(selected, text)
    : resolveAdviceNominalArgument(canonical, text);
}
function nominalSpecificity(context: HpsgClauseContext, start: number, end: number, fallback: number): number {
  if (!context.options?.instructionConceptMap) return fallback;
  const text = source(context, start, end), canonical = context.tokens.slice(start, end).map(normalizeTokenLower).join(" ");
  for (const surface of [text, canonical]) {
    const selected = resolveMedicationInstructionConcept(surface, context.options);
    if (selected && selected !== resolveMedicationInstructionConcept(surface)) return 4;
  }
  return fallback;
}
const CADENCE_MODIFIER_WORDS = new Set(ALTERNATE_EVENT_CADENCES.reduce<string[]>((words, entry) =>
  words.concat(entry.parts.slice(1, -1)), []));

function opaqueNominalWord(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens[index];
  if (!token || !quantityTokenAvailable(context, index) || token.kind !== LexKind.Word) return false;
  const lower = normalizeTokenLower(token);
  return !EVENT_TIMING_TOKENS[lower] && !WORD_FREQUENCIES[lower] && !FREQUENCY_ADVERB_UNITS_DATA.has(lower) &&
    !resolveAdviceRelationSurface(lower) &&
    !hasTimingAbbreviationMeaning(token) && !hasDayOfWeekMeaning(token) &&
    !hasRouteMeaning(token) && !hasPrnMeaning(token) &&
    !CADENCE_MODIFIER_WORDS.has(lower) && coordinationConnectorKind(lower) === "unknown" &&
    !isAccompanimentClauseBoundary(context.tokens, index, context.state.consumed);
}

/** Lexical ambiguity is admitted, not resolved here: an exact event and a
 * provider/qualified nominal can occupy the same source span in the main chart. */
export function eventNominalCandidates(context: HpsgClauseContext, start: number): HpsgEventNominal[] {
  if (!quantityTokenAvailable(context, start)) return [];
  const result: HpsgEventNominal[] = [];
  const lead = normalizeTokenLower(context.tokens[start]);
  const qualified = qualifiedMealStateNominalAt(context.tokens, start, context.options, context.state.input);
  if (qualified && available(context, start, qualified.end))
    result.push({ start, end: qualified.end, kind: "qualified-meal", lead,
      argument: { ...qualified.argument, text: source(context, start, qualified.end) },
      specificity: nominalSpecificity(context, start, qualified.end, 3) });
  const event = resolveEventTimingExpression(eventExpressionPartsAt(context, start).parts);
  if (event && available(context, start, start + event.length))
    result.push({ start, end: start + event.length, kind: "event", event, lead,
      argument: nominalArgument(context, start, start + event.length), specificity: 2 });
  const nominalStart = INSTRUCTION_NOMINAL_ARTICLES.has(lead) ? start + 1 : start;
  if (context.tokens[nominalStart]) {
    const limit = Math.min(context.limit, nominalStart +
      medicationInstructionConceptSpanLimit(normalizeTokenLower(context.tokens[nominalStart]), context.options));
    for (let end = nominalStart + 1; end <= limit; end++) {
      if (!available(context, start, end)) break;
      const argument = nominalArgument(context, start, end) ??
        (nominalStart !== start ? nominalArgument(context, nominalStart, end) : undefined);
      if (argument?.role === AdviceArgumentRole.Substance)
        result.push({ start, end, kind: "substance", argument, lead, specificity: nominalSpecificity(context, nominalStart, end, 1) });
    }
  }
  // Opaque nouns are admitted only when this clause contains a negative head.
  // This is a grammar-inventory gate; it chooses no span or semantic owner.
  if ((context.clinicalCache.accompanimentEventLexemes ??= context.tokens.some(token => {
      const relation = resolveAdviceRelationSurface(normalizeTokenLower(token));
      return relation === AdviceRelation.Without || relation === AdviceRelation.With;
    })) ||
      boundedEventLexicon(context)) {
    for (let end = start; end < context.limit && opaqueNominalWord(context, end); end++)
      result.push({ start, end: end + 1, kind: "opaque", lead, specificity: 0 });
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
  return context.clinicalCache.boundedEventLexemes ??= context.tokens.some((token, index) =>
    isEventOffsetBoundLead(context, index, normalizeTokenLower(token)));
}

export function eventConstituentLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return { id: "hpsg.lex.event.constituents", type: "word-sign", match(context, start) {
    const enabled = context.clinicalCache.eventLexiconEnabled ??=
      Boolean(context.options?.instructionConceptMap) || boundedEventLexicon(context) || context.tokens.some((token, index) => {
        const lower = normalizeTokenLower(token), relation = resolveAdviceRelationSurface(lower);
        return Boolean(EVENT_TIMING_TOKENS[lower] || mealRelationFromToken(lower) ||
          relation === AdviceRelation.Without || relation === AdviceRelation.With || relation === AdviceRelation.On ||
          resolveCompoundAdviceNominalAt(context.tokens, index)?.argument.relation);
      });
    if (!enabled || !quantityTokenAvailable(context, start)) return [];
    const token = context.tokens[start], lower = normalizeTokenLower(token);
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
    const article = INSTRUCTION_NOMINAL_ARTICLES.has(lower);
    if (article || opaqueNominalWord(context, start))
      signs.push(eventLexeme(context, start, start + 1, "event-modifier-sign",
        { kind: "modifier", text: token.original, article }));
    const relation = mealRelationFromToken(lower) ??
      (resolveAdviceRelationSurface(lower) === AdviceRelation.Without ? "without" : undefined);
    if (relation || EVENT_PREPOSITIONS.has(lower))
      signs.push(eventLexeme(context, start, start + 1, "event-head-sign",
        { kind: "head", heads: [{ start, end: start + 1, ...(relation ? { relation } : {}),
          ...(EVERY_INTERVAL_TOKENS_DATA.has(lower) ? { recurring: true as const } : {}) }] }));
    if (resolveAdviceRelationSurface(lower) === AdviceRelation.On)
      signs.push(eventLexeme(context, start, start + 1, "event-head-sign",
        { kind: "head", heads: [{ start, end: start + 1, nominalRelation: AdviceRelation.On }] }));
    if (EVENT_OFFSET_UNRESOLVED_CONNECTORS.has(lower) && boundedEventLexicon(context))
      signs.push(eventLexeme(context, start, start + 1, "event-head-sign",
        { kind: "head", heads: [{ start, end: start + 1, unresolved: true }] }));
    const coordination = coordinationConnectorKind(lower);
    if (coordination !== "unknown" || LIST_SEPARATORS.has(lower))
      signs.push(eventLexeme(context, start, start + 1, "event-coordinator-sign",
        { kind: "connector", connector: lower,
          coordination: coordination === "disjunction" ? "disjunction" : "conjunction" }));
    const quantity = eventOffsetQuantityAt(context, start);
    if (quantity) signs.push(eventLexeme(context, start, quantity.next, "event-measure-sign",
      { kind: "measure", quantity }));
    return signs;
  } };
}

function selectedNominalFrame(context: HpsgClauseContext, daughter: HpsgEventComplement): AdviceFrame | undefined {
  const first = context.tokens[daughter.nominal.start].sourceStart;
  const last = context.tokens[daughter.nominal.end - 1].sourceEnd;
  for (const frame of getProceduralFrames(context)) {
    if (frame.span.start > first || frame.span.end < last) continue;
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
  if (!nominal.event || relation === "without" || daughter.unresolved || daughter.nominalRelation ||
      daughter.quantity && !relation) return undefined;
  return relation ? eventTimingForRelation(nominal.event, nominal.lead, relation)?.timing : nominal.event.timing;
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
function selectedEventArguments(context: HpsgClauseContext, selection: HpsgEventSelection): AdviceArgument[] | undefined {
  const daughters = selection.daughters;
  if (daughters.some(daughter => daughter.quantity)) return [{
    role: AdviceArgumentRole.Time, text: source(context, selection.start, selection.end),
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
    const daughter = daughters[0];
    return [{ ...daughter.nominal.argument!, relation: daughter.relation as AdviceRelation | undefined ??
      daughter.nominalRelation ?? daughter.nominal.argument!.relation,
      span: sourceRange(context, daughter.nominal.start, daughter.nominal.end) }];
  }
  const first = daughters[0];
  if (!daughters.every(daughter => daughter.relation === first.relation)) return undefined;
  const selected: SelectedInstructionNominal[] = daughters.map(daughter => ({
    argument: daughter.nominal.argument!, connector: daughter.connector
  }));
  const argument = coordinateInstructionNominals(
    source(context, first.nominal.start, daughters[daughters.length - 1].end), selected);
  if (!argument) return undefined;
  return [{ ...argument, relation: first.relation as AdviceRelation | undefined,
    span: sourceRange(context, first.nominal.start, selection.end) }];
}

function instructionForSelectedNominal(text: string, frame: AdviceFrame): CanonicalAdditionalInstructionExpr {
  const selected = selectAdditionalInstructionFromFrames(text, [frame]);
  return { ...selected, text: selected.coding ? selected.text : realizeSelectedInstructionAction(frame, "en") || text,
    attachment: "administration" };
}

function nominalInstruction(context: HpsgClauseContext, selection: HpsgEventSelection): CanonicalAdditionalInstructionExpr {
  const text = source(context, selection.start, selection.end);
  const registered = registeredRelationInstruction(context, selection);
  if (registered) return registered;
  const daughters = selection.daughters;
  if (daughters.some(daughter => daughter.quantity)) {
    const frame: AdviceFrame = {
      force: AdviceForce.Instruction, predicate: { lemma: "take", semanticClass: "administration" },
      args: [...(selection.arguments ?? [])], span: selection.source, sourceText: text, sequenceIndex: 0
    };
    return { text, attachment: "administration", frames: [frame] };
  }
  const first = daughters[0];
  if (daughters.length === 1 && first.nominal.argument &&
      (first.nominal.kind === "qualified-meal" || first.relation === "without")) {
    const frame = selectedNominalFrame(context, first);
    if (frame) return instructionForSelectedNominal(text, frame);
  }
  const sameMaterialRelation = (first.relation === "with" || first.relation === "without") &&
    daughters.every(daughter => daughter.relation === first.relation &&
      daughter.nominal.argument?.role === AdviceArgumentRole.Substance);
  if (sameMaterialRelation || (first.relation === "without" || first.relation === "with") &&
      daughters.every(daughter => daughter.relation === first.relation) ||
      daughters.length === 1 && first.nominal.argument && first.nominal.kind === "qualified-meal") {
    if (selection.arguments?.length) {
      const frame: AdviceFrame = {
        force: AdviceForce.Instruction, predicate: { lemma: "take", semanticClass: "administration" },
        args: selection.arguments.map(argument => ({ ...argument,
          relation: argument.relation ?? first.relation as AdviceRelation })),
        relation: first.relation as AdviceRelation | undefined ?? first.nominalRelation ?? first.nominal.argument?.relation,
        span: selection.source, sourceText: text, sequenceIndex: 0
      };
      return instructionForSelectedNominal(text, frame);
    }
  }
  return { text, attachment: "administration" };
}

function selectionSynsem(context: HpsgClauseContext, selection: HpsgEventSelection): HpsgSynsem {
  const cont: HpsgSynsem["cont"] = { clauseKind: "administration",
    eventSyntax: { kind: "phrase", selection }, eventSelections: [selection] };
  const branches = selection.daughters.map(daughter => {
    const timing = selectedTiming(daughter);
    return timing && offsetSchedule(daughter.quantity, [timing]);
  });
  const registered = registeredRelationInstruction(context, selection);
  if (!registered && branches.every((branch): branch is HpsgScheduleFeature => Boolean(branch))) {
    let schedule: HpsgScheduleFeature;
    if (selection.coordination === "disjunction" && branches.length > 1)
      schedule = { eventAlternatives: branches };
    else {
      const first = branches[0];
      schedule = { ...first, when: branches.reduce<EventTiming[]>((events, branch) => events.concat(branch.when ?? []), []) };
    }
    if (selection.daughters.some(daughter => daughter.recurring)) {
      schedule.period = 1; schedule.periodUnit = FhirPeriodUnit.Day;
    }
    if (selection.kind === "daypart-relation") {
      schedule.frequency = selection.daughters.length; schedule.period = 1; schedule.periodUnit = FhirPeriodUnit.Day;
      schedule.timingCode = ["", "QD", "BID", "TID", "QID"][selection.daughters.length] || undefined;
    }
    schedule.sourceRanges = [selection.source];
    schedule.attachmentClass = sourceRangeAttachmentClass(context, selection.source.start, selection.source.end);
    return { head: { schedule }, valence: { temporal: {
      ...(selection.daughters.some(daughter => daughter.recurring)
        ? { recurrenceRanges: [selection.source] } : {}),
      eventAnchors: selection.daughters.map(daughter => {
        const event = selectedTiming(daughter)!, facts = eventTimingNominalFacts(event);
        return { event, sourceRange: sourceRange(context, daughter.start, daughter.end),
          phraseRange: selection.source,
          ...(daughter.relation && daughter.relation !== "without"
            ? { relation: daughter.relation, nominalEvent: facts.nominalEvent } : facts),
          ...(daughter.nominal.event?.nominalEllipsis
            ? { nominalEllipsis: daughter.nominal.event.nominalEllipsis } : {}) };
      })
    } }, cont };
  }
  if (!registered) selection.arguments = selectedEventArguments(context, selection);
  const instruction: CanonicalAdditionalInstructionExpr = registered ?? nominalInstruction(context, selection);
  instruction.evidence = [{ rule: "hpsg.cx.event." + selection.kind, lexicalCategory: "instruction",
    spans: [{ ...selection.source, text: source(context, selection.start, selection.end) }] }];
  return { head: {}, valence: { instructions: [instruction] }, cont };
}

function eventMother(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign,
  type: HpsgType, syntax: HpsgEventSyntax, headSide: "left" | "right" = "left"): HpsgSign | undefined {
  const synsem: HpsgSynsem = syntax.kind === "phrase" ? selectionSynsem(context, syntax.selection)
    : { head: {}, valence: {}, cont: { eventSyntax: syntax } };
  const requirements = [...(left.synsem.nonlocal?.scopeRequirements ?? []),
    ...(right.synsem.nonlocal?.scopeRequirements ?? [])];
  if (requirements.length) synsem.nonlocal = { scopeRequirements: [...new Set(requirements)] };
  const fs = combineSignFeatureStructures(left.fs, right.fs, type, headSide, synsem);
  if (!fs) return undefined;
  const tokens = left.tokens.concat(right.tokens), consumedTokenIndices = tokens.map(token => token.index);
  return { type, synsem, fs, tokens, span: { start: left.span.start, end: right.span.end },
    construction: { kind: type === "event-coordination-phrase" ? "coordination" : "head-complement",
      operation: "unify", headSide, leftType: left.type, rightType: right.type },
    consumedTokenIndices, evidence: [...left.evidence, ...right.evidence, {
      rule: "hpsg.cx.event." + syntax.kind, tokenIndices: consumedTokenIndices,
      ...(synsem.head.schedule ? { scheduleFields: Object.keys(synsem.head.schedule).filter(key =>
          key !== "sourceRanges" && key !== "attachmentClass") as NonNullable<HpsgSign["evidence"][number]["scheduleFields"]> } : {})
    }], score: left.score + right.score + 8 };
}
function selection(context: HpsgClauseContext, start: number, end: number,
  daughters: readonly HpsgEventComplement[], kind: HpsgEventSelection["kind"],
  coordination?: HpsgEventSelection["coordination"]): HpsgEventSelection {
  return { kind, start, end, daughters, source: sourceRange(context, start, end),
    ...(coordination ? { coordination } : {}) };
}
function acceptsNominal(head: HpsgEventHead, nominal: HpsgEventNominal): boolean {
  if (head.unresolved) return Boolean(head.quantity);
  if (head.nominalRelation) return nominal.argument?.role === AdviceArgumentRole.MealState;
  if (head.relation === "without") return nominal.kind !== "event" ||
    Boolean(nominal.event && MEAL_TIMING_BY_RELATION.get("with")?.has(nominal.event.timing));
  if (nominal.kind === "opaque") return head.relation === "with";
  if (nominal.kind === "substance") return head.relation === "with";
  if (nominal.event && head.relation)
    return Boolean(eventTimingForRelation(nominal.event, nominal.lead, head.relation));
  return true;
}
function asComplements(value: HpsgEventSyntax): readonly HpsgEventComplement[] | undefined {
  if (value.kind === "phrase") return value.selection.daughters;
  if (value.kind === "nominal") return [{
    start: value.nominal.start, end: value.nominal.end, nominal: value.nominal, connector: ""
  }];
  return undefined;
}

/** All alternatives live in the main chart. Head/complement, coordinator/tail,
 * and shared-relation constructions produce actual typed daughter graphs. */
export const EVENT_CONSTITUENT_PHRASE_RULE: HpsgPhraseRule<HpsgClauseContext> = {
  id: "hpsg.cx.event.constituents",
  combine(context, left, right) {
    const l = left.synsem.cont.eventSyntax, r = right.synsem.cont.eventSyntax;
    if (!l || !r) return undefined;
    if (l.kind === "modifier" && r.kind === "nominal" &&
        (r.nominal.kind === "qualified-meal" || r.nominal.kind === "substance" ||
          r.nominal.event && MEAL_TIMING_BY_RELATION.get("with")?.has(r.nominal.event.timing))) {
      const nominal: HpsgEventNominal = l.article
        ? { ...r.nominal, start: left.span.start,
          ...(r.nominal.argument ? { argument: { ...r.nominal.argument, text: source(context, left.span.start, right.span.end) } } : {}),
          ...(r.nominal.event ? { event: { ...r.nominal.event, length: right.span.end - left.span.start } } : {}) }
        : { start: left.span.start, end: right.span.end, lead: normalizeTokenLower(left.tokens[0]),
          kind: r.nominal.kind === "substance" ? "substance" : "qualified-meal", specificity: 2 };
      return eventMother(context, left, right, "event-nominal-phrase", { kind: "nominal", nominal }, "right");
    }
    if (l.kind === "connector" && (r.kind === "nominal" || r.kind === "phrase" || r.kind === "head"))
      return eventMother(context, left, right, "event-coordination-tail", {
        kind: "tail", connector: l.connector, coordination: l.coordination, daughter: r
      });
    // A comma followed by an overt coordinator is one list marker.
    if (l.kind === "connector" && r.kind === "connector" &&
        LIST_SEPARATORS.has(l.connector))
      return eventMother(context, left, right, "event-coordination-tail", r, "right");
    if (l.kind === "measure" && r.kind === "head") {
      const heads = r.heads.map((head, index) => index === 0
        ? { ...head, start: left.span.start, quantity: l.quantity } : head);
      return eventMother(context, left, right, "event-head-phrase", { ...r, heads }, "right");
    }
    if (l.kind === "head" && r.kind === "tail" && r.daughter.kind === "head" &&
        r.coordination === "disjunction")
      return eventMother(context, left, right, "event-head-phrase", {
        kind: "head", heads: [...l.heads, ...r.daughter.heads], coordination: "disjunction"
      });
    if (l.kind === "head" && r.kind === "nominal") {
      if (!l.heads.every(head => acceptsNominal(head, r.nominal))) return undefined;
      const daughters = l.heads.map((head, index) => ({
        ...head, end: r.nominal.end, nominal: r.nominal, connector: index ? "or" : ""
      }));
      const selected = selection(context, left.span.start, right.span.end, daughters,
        l.heads.length > 1 ? "relation-coordination" : "complement", l.coordination);
      return eventMother(context, left, right, l.heads.length > 1
        ? "event-coordination-phrase" : "event-complement-phrase", { kind: "phrase", selection: selected });
    }
    // A bounded measure beside an event nominal with no licensed directional
    // head remains one complete authored Time; its known suffix cannot donate
    // an executable event independently.
    if (l.kind === "measure" && r.kind === "nominal" && l.quantity.bound) {
      return eventMother(context, left, right, "event-complement-phrase", { kind: "phrase",
        selection: selection(context, left.span.start, right.span.end, [{
          start: left.span.start, end: right.span.end, quantity: l.quantity,
          unresolved: true, nominal: r.nominal, connector: ""
        }], "complement") });
    }
    if (l.kind === "measure" && r.kind === "phrase") {
      const daughters = r.selection.daughters.map((daughter, index) =>
        index === 0 || r.selection.kind === "coordination" && !daughter.quantity
          ? { ...daughter, ...(index === 0 ? { start: left.span.start } : {}), quantity: l.quantity } : daughter);
      return eventMother(context, left, right, "event-complement-phrase", { kind: "phrase",
        selection: selection(context, left.span.start, right.span.end, daughters,
          r.selection.kind, r.selection.coordination) }, "right");
    }
    if (l.kind === "phrase" && r.kind === "measure" &&
        !l.selection.daughters.some(daughter => daughter.quantity) &&
        l.selection.daughters.every(daughter => daughter.relation === "before" || daughter.relation === "after") &&
        (r.quantity.bound || r.quantity.unit !== FhirPeriodUnit.Day ||
          !Number.isInteger(r.quantity.value) || r.quantity.value < 1)) {
      const daughters = l.selection.daughters.map(daughter => ({ ...daughter, quantity: r.quantity }));
      return eventMother(context, left, right, "event-complement-phrase", { kind: "phrase",
        selection: selection(context, left.span.start, right.span.end, daughters,
          l.selection.kind, l.selection.coordination) });
    }
    // A selected immediate nominal modifies the event, rather than introducing
    // a second stat occurrence alongside its meal anchor.
    const immediate = r.kind === "nominal" && r.nominal.event?.timing === EventTiming.Immediate ? r
      : l.kind === "nominal" && l.nominal.event?.timing === EventTiming.Immediate ? l : undefined;
    const immediatePhrase = l.kind === "phrase" ? l : r.kind === "phrase" ? r : undefined;
    if (immediate && immediatePhrase &&
        immediatePhrase.selection.daughters.every(daughter => daughter.relation === "before" || daughter.relation === "after")) {
      const quantity: EventOffsetQuantity = { value: 0, unit: FhirPeriodUnit.Minute,
        bound: undefined, minutes: 0, next: right.span.end };
      return eventMother(context, left, right, "event-complement-phrase", { kind: "phrase",
        selection: selection(context, left.span.start, right.span.end,
          immediatePhrase.selection.daughters.map(daughter => ({ ...daughter, quantity })),
          immediatePhrase.selection.kind, immediatePhrase.selection.coordination) });
    }
    // Clinical meal shorthand coordinates adjacent nominal daughters under
    // one overt relation: PC breakfast lunch dinner. A non-meal event closes
    // that valence and retains its own timing (for example HS).
    if (l.kind === "phrase" && r.kind === "nominal" && r.nominal.event) {
      const governing = l.selection.daughters[l.selection.daughters.length - 1];
      const relation = governing.relation;
      if (relation && relation !== "without" && governing.nominal.event &&
          MEAL_TIMING_BY_RELATION.get("with")?.has(governing.nominal.event.timing) &&
          mealTimingForRelation(relation, r.nominal.event.timing)) {
        return eventMother(context, left, right, "event-coordination-phrase", { kind: "phrase",
          selection: selection(context, left.span.start, right.span.end,
            [...l.selection.daughters, { start: r.nominal.start, end: r.nominal.end,
              nominal: r.nominal, relation, quantity: governing.quantity, connector: "" }],
            "coordination", "conjunction") });
      }
    }
    const dayparts = asComplements(l);
    if (dayparts?.length && dayparts.every(daughter => !daughter.relation &&
        daughter.nominal.event && mealAnchorForDaypart(daughter.nominal.event.timing))) {
      if (r.kind === "nominal" && r.nominal.event && mealAnchorForDaypart(r.nominal.event.timing))
        return eventMother(context, left, right, "event-coordination-phrase", { kind: "phrase",
          selection: selection(context, left.span.start, right.span.end,
            [...dayparts, { start: r.nominal.start, end: r.nominal.end, nominal: r.nominal, connector: "" }],
            "coordination", "conjunction") });
      if (r.kind === "phrase" && r.selection.daughters.length === 1) {
        const shared = r.selection.daughters[0], relation = shared.relation;
        if (shared.nominal.event?.timing === EventTiming.Meal && relation && relation !== "without")
          return eventMother(context, left, right, "event-complement-phrase", { kind: "phrase",
            selection: selection(context, left.span.start, right.span.end, dayparts.map(daughter => ({
              ...daughter, relation, end: right.span.end,
              timing: mealTimingForRelation(relation, mealAnchorForDaypart(daughter.nominal.event!.timing)!)
            })), "daypart-relation", "conjunction") }, "right");
      }
    }
    if (r.kind !== "tail") return undefined;
    const first = asComplements(l), following = asComplements(r.daughter);
    if (!first || !following) return undefined;
    const governing = first[first.length - 1], inherited = governing.relation;
    const daughters = [...first, ...following.map((daughter, index) => {
      const mealEllipsis = !daughter.relation && r.daughter.kind === "nominal" &&
        daughter.nominal.event && inherited && inherited !== "without" &&
        governing.nominal.event?.nominalEllipsis
        ? governing.nominal.event.nominalEllipsis[daughter.nominal.event.timing] : undefined;
      const relation = !daughter.relation && r.daughter.kind === "nominal" && inherited &&
        (inherited === "with" || inherited === "without" || mealEllipsis || daughter.nominal.event &&
          eventTimingForRelation(daughter.nominal.event, daughter.nominal.lead, inherited))
        ? inherited : daughter.relation;
      return { ...daughter, ...(relation ? { relation } : {}),
        ...(mealEllipsis && relation && relation !== "without"
          ? { timing: mealTimingForRelation(relation, mealEllipsis), nominal: { ...daughter.nominal,
              event: { ...daughter.nominal.event!, nominalEllipsis: governing.nominal.event!.nominalEllipsis } } } : {}),
        ...(!daughter.quantity && governing.quantity ? { quantity: governing.quantity } : {}),
        connector: index ? daughter.connector : r.connector };
    })];
    // Qualified/opaque AND daughters with their own governors are independent
    // clauses; only an actual alternative or a licensed material/negative list
    // forms one non-executable event constituent.
    if (r.coordination === "conjunction" && !daughters.every(daughter => daughter.nominal.kind === "event") &&
        !daughters.every(daughter => daughter.relation === "without") &&
        !daughters.every(daughter => daughter.relation === "with" &&
          daughter.nominal.argument?.role === AdviceArgumentRole.Substance)) return undefined;
    if (daughters.some(daughter => !daughter.timing && !acceptsNominal(daughter, daughter.nominal))) return undefined;
    const selected = selection(context, left.span.start, right.span.end, daughters,
      "coordination", r.coordination);
    return eventMother(context, left, right, "event-coordination-phrase", { kind: "phrase", selection: selected });
  }
};


/** A bounded lexical lookahead may request all one-head/complement derivations.
 * It uses the same phrase rule and returns every candidate; it does not select
 * an owner or install an opaque range before the main chart resolves ambiguity. */
export function eventComplementCandidatesAt(context: HpsgClauseContext, start: number): HpsgSign[] {
  if (!quantityTokenAvailable(context, start)) return [];
  const lower = normalizeTokenLower(context.tokens[start]);
  if (!mealRelationFromToken(lower)) return [];
  const lexical = eventConstituentLexicalRule();
  const heads = lexical.match(context, start).filter(sign => sign.synsem.cont.eventSyntax?.kind === "head");
  const candidates: HpsgSign[] = [];
  for (const head of heads) for (const nominal of lexical.match(context, head.span.end)) {
    if (nominal.synsem.cont.eventSyntax?.kind !== "nominal") continue;
    const phrase = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
    if (phrase) candidates.push(phrase);
  }
  return candidates;
}
