import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, type AdviceArgument, type AdviceFrame,
  type CanonicalAdditionalInstructionExpr, type EventTiming
} from "../types";
import { EVENT_TIMING_TOKENS } from "../maps";
import { resolveAdviceNominalArgument, resolveSelectedRelationAlternativeInstruction } from "../advice";
import { qualifiedMealStateNominalAt, resolveEventTimingExpression, type EventTimingExpression } from "../event-timing-expression";
import { argumentFromConceptDefinition, medicationInstructionConceptSpanLimit,
  resolveMedicationInstructionConcept } from "../instruction-concept-terminology";
import { frameActionDefinition, realizeInstructionAction } from "../instruction-graph";
import { resolveAdviceRelationSurface } from "../relation-terminology";
import type { HpsgClauseContext } from "./rule-context";
import { quantityTokenAvailable } from "./quantity-lexicon";
import { actionArgumentSpan, getProceduralFrames } from "./procedural-context";
import { EVENT_PREPOSITIONS, MEAL_RELATION_BY_TOKEN, coordinationConnectorKind,
  normalizeTokenLower } from "./lexical-classes";
import { eventExpressionPartsAt, eventOffsetQuantityAt, mealRelationFromToken,
  relatedEventTimingExpression, type EventOffsetQuantity } from "./event-lexicon";
import { coordinateInstructionNominals, type SelectedInstructionNominal } from "./nominal-coordination";

type EventRelation = "before" | "after" | "with";

/** A lexical nominal keeps its event and accompaniment candidates until a
 * governing construction selects one. A qualified MealState has no exact clock. */
export interface HpsgEventNominal {
  start: number;
  end: number;
  kind: "qualified-meal" | "event" | "substance";
  event?: EventTimingExpression;
  argument?: AdviceArgument;
}
export interface HpsgEventComplement {
  start: number;
  end: number;
  nominal: HpsgEventNominal;
  relation?: EventRelation;
  accompaniment: boolean;
  connector: string;
}
export interface HpsgEventConstituent {
  type: "event-complement-phrase" | "event-coordination-phrase" | "event-relation-coordination-phrase";
  start: number;
  end: number;
  /** The selected daughters, rather than backward surface recognition, own every token. */
  daughters: readonly HpsgEventComplement[];
  frame?: AdviceFrame;
  alternative?: true;
  measuredAlternative?: { left: EventTiming; right: EventTiming; quantity: EventOffsetQuantity };
  registeredInstruction?: CanonicalAdditionalInstructionExpr;
}

function source(context: HpsgClauseContext, start: number, end: number): string {
  return context.state.input.slice(context.tokens[start].sourceStart, context.tokens[end - 1].sourceEnd);
}
function available(context: HpsgClauseContext, start: number, end: number): boolean {
  if (end > context.limit) return false;
  for (let index = start; index < end; index++)
    if (!quantityTokenAvailable(context, index)) return false;
  return true;
}

/** Exact terminology is a lexical producer, not a semantic rescue after parsing. */
function nominalArgument(context: HpsgClauseContext, start: number, end: number): AdviceArgument | undefined {
  const text = source(context, start, end);
  const canonical = context.tokens.slice(start, end).map(normalizeTokenLower).join(" ");
  const selected = resolveMedicationInstructionConcept(text, context.options) ??
    resolveMedicationInstructionConcept(canonical, context.options);
  return selected ? argumentFromConceptDefinition(selected, text)
    : resolveAdviceNominalArgument(canonical, text);
}

function eventNominalAt(
  context: HpsgClauseContext, start: number, accompaniment: boolean
): HpsgEventNominal | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const qualified = qualifiedMealStateNominalAt(context.tokens, start, context.options, context.state.input);
  if (qualified && available(context, start, qualified.end))
    return { start, end: qualified.end, kind: "qualified-meal", argument: qualified.argument };
  const event = resolveEventTimingExpression(eventExpressionPartsAt(context, start).parts);
  if (event && available(context, start, start + event.length)) {
    const end = start + event.length;
    return { start, end, kind: "event", event,
      ...(accompaniment ? { argument: nominalArgument(context, start, end) } : {}) };
  }
  if (!accompaniment) return undefined;
  const limit = Math.min(context.limit, start +
    medicationInstructionConceptSpanLimit(normalizeTokenLower(context.tokens[start]), context.options));
  for (let end = limit; end > start; end--) {
    if (!available(context, start, end)) continue;
    const argument = nominalArgument(context, start, end);
    if (!argument) continue;
    return argument.role === AdviceArgumentRole.Substance
      ? { start, end, kind: "substance", argument } : undefined;
  }
  return undefined;
}

/** HEAD-COMPLEMENT: a relation selects a complete nominal; only WITH licenses
 * an omitted substance governor in the following coordinated daughter. */
function eventComplementAt(
  context: HpsgClauseContext, start: number, inheritAccompaniment = false, connector = ""
): HpsgEventComplement | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const lower = normalizeTokenLower(context.tokens[start]);
  const relation = mealRelationFromToken(lower);
  const governed = Boolean(relation || EVENT_PREPOSITIONS.has(lower) ||
    resolveAdviceRelationSurface(lower) === AdviceRelation.Without);
  const nominalStart = governed ? start + 1 : start;
  const accompaniment = relation === "with" || inheritAccompaniment && !governed;
  const nominal = eventNominalAt(context, nominalStart, accompaniment);
  if (!nominal) return undefined;
  // BEFORE/AFTER do not license an arbitrary substance as an executable event.
  if (nominal.event && relation &&
      !relatedEventTimingExpression(eventExpressionPartsAt(context, nominalStart).parts, relation)) return undefined;
  return { start, end: nominal.end, nominal, relation, accompaniment, connector };
}

function selectedMealFrame(context: HpsgClauseContext, daughter: HpsgEventComplement): AdviceFrame | undefined {
  if (daughter.nominal.kind !== "qualified-meal") return undefined;
  const first = context.tokens[daughter.nominal.start].sourceStart;
  const last = context.tokens[daughter.nominal.end - 1].sourceEnd;
  for (const frame of getProceduralFrames(context)) {
    if (frame.span.start > first || frame.span.end < last) continue;
    for (const argument of frame.args) {
      if (argument.role !== AdviceArgumentRole.MealState) continue;
      const span = actionArgumentSpan(context.state.input, frame, argument);
      if (span && first <= span.start && span.end === last &&
          (!daughter.relation || (argument.relation ?? frame.relation) === daughter.relation)) return frame;
    }
  }
  return undefined;
}

function accompanimentInstruction(
  context: HpsgClauseContext, daughters: readonly HpsgEventComplement[]
): CanonicalAdditionalInstructionExpr | undefined {
  if (!daughters.every(daughter => daughter.accompaniment && daughter.nominal.argument?.role === AdviceArgumentRole.Substance))
    return undefined;
  const first = daughters[0], last = daughters[daughters.length - 1];
  const text = source(context, first.nominal.start, last.end);
  const selected: SelectedInstructionNominal[] = daughters.map(daughter => ({
    argument: daughter.nominal.argument!, connector: daughter.connector
  }));
  const argument = coordinateInstructionNominals(text, selected);
  if (!argument) return undefined;
  const span = { start: context.tokens[first.start].sourceStart, end: context.tokens[last.end - 1].sourceEnd };
  const authored = context.state.input.slice(span.start, span.end);
  const frame: AdviceFrame = {
    force: AdviceForce.Instruction, predicate: { lemma: "take", semanticClass: "administration" },
    args: [{ ...argument, relation: AdviceRelation.With,
      span: { start: context.tokens[first.nominal.start].sourceStart, end: span.end } }],
    relation: AdviceRelation.With, span, sourceText: authored, sequenceIndex: 0
  };
  return { attachment: "administration", text: realizeInstructionAction(frame, "en") || authored, frames: [frame],
    evidence: [{ rule: "hpsg.cx.event.accompaniment-coordination", lexicalCategory: "instruction",
      spans: [{ ...span, text: authored }] }] };
}

/** COORDINATION: all daughters are selected forward. If any daughter lacks an
 * exact event, the whole alternative remains authored rather than executing a
 * detached known member. Pure event choices stay with the regimen construction. */
function coordinateEventComplements(
  context: HpsgClauseContext, first: HpsgEventComplement
): HpsgEventConstituent | undefined {
  const daughters = [first];
  let end = first.end, qualified = first.nominal.kind !== "event";
  while (end < context.limit && quantityTokenAvailable(context, end) &&
      coordinationConnectorKind(normalizeTokenLower(context.tokens[end])) === "disjunction") {
    const right = eventComplementAt(context, end + 1, first.accompaniment,
      normalizeTokenLower(context.tokens[end]));
    if (!right) break;
    daughters.push(right);
    qualified ||= right.nominal.kind !== "event";
    end = right.end;
  }
  if (!qualified) return undefined;
  // A bare material requires its WITH governor; a bare qualified nominal is
  // useful here only as an explicitly coordinated daughter.
  if (daughters.length === 1 && (first.nominal.kind === "substance" ||
      first.start === first.nominal.start)) return undefined;
  const alternative = daughters.length > 1;
  const frame = alternative ? undefined : selectedMealFrame(context, first);
  const instruction = alternative ? accompanimentInstruction(context, daughters) : undefined;
  return { type: alternative ? "event-coordination-phrase" : "event-complement-phrase",
    start: first.start, end, daughters, ...(frame ? { frame } : {}),
    ...(alternative ? { alternative: true as const } : {}),
    ...(instruction ? { registeredInstruction: instruction } : {}) };
}

/** Shared-complement relation coordination: BEFORE or AFTER the same nominal.
 * The nominal is selected once, including provider compounds. Measured branches
 * keep distinct offsets; an unmeasured instruction remains one authored choice. */
function coordinateEventRelations(
  context: HpsgClauseContext, start: number
): HpsgEventConstituent | undefined {
  const relation = mealRelationFromToken(normalizeTokenLower(context.tokens[start]));
  if (!relation || !quantityTokenAvailable(context, start + 1) ||
      coordinationConnectorKind(normalizeTokenLower(context.tokens[start + 1])) !== "disjunction") return undefined;
  const quantity = eventOffsetQuantityAt(context, start + 2);
  const rightStart = quantity?.next ?? start + 2;
  const rightRelation = context.tokens[rightStart] &&
    mealRelationFromToken(normalizeTokenLower(context.tokens[rightStart]));
  if (!rightRelation) return undefined;
  const right = eventComplementAt(context, rightStart);
  if (!right || !available(context, start, right.end)) return undefined;
  const left: HpsgEventComplement = { start, end: right.end, nominal: right.nominal,
    relation, accompaniment: relation === "with", connector: "" };
  let measuredAlternative: HpsgEventConstituent["measuredAlternative"];
  if (quantity && right.nominal.event) {
    const parts = eventExpressionPartsAt(context, right.nominal.start).parts;
    const leftEvent = relatedEventTimingExpression(parts, relation)?.timing;
    const rightEvent = relatedEventTimingExpression(parts, rightRelation)?.timing;
    if (leftEvent && rightEvent && (rightRelation === "before" || rightRelation === "after"))
      measuredAlternative = { left: leftEvent, right: rightEvent, quantity };
  }
  let registeredInstruction: CanonicalAdditionalInstructionExpr | undefined;
  if (!quantity) {
    const span = { start: context.tokens[start].sourceStart, end: context.tokens[right.end - 1].sourceEnd };
    const frame = getProceduralFrames(context).find(candidate =>
      candidate.span.start <= span.start && span.end <= candidate.span.end);
    const action = frame && frameActionDefinition(frame, context.options);
    const argument = right.nominal.argument ?? nominalArgument(context, right.nominal.start, right.nominal.end);
    const registered = argument && right.nominal.event && (!frame || action)
      ? resolveSelectedRelationAlternativeInstruction({
          relations: [relation as AdviceRelation, rightRelation as AdviceRelation],
          argument, event: right.nominal.event.timing,
          predicateSemanticClass: action?.semanticClass ?? frame?.predicate.semanticClass ?? "administration",
          polarity: frame?.polarity ?? AdvicePolarity.Affirm, modality: frame?.modality
        }, action) : undefined;
    if (registered?.frames.length === 0)
      registeredInstruction = { ...registered, attachment: "administration",
        evidence: [{ rule: "hpsg.cx.event.relation-coordination", lexicalCategory: "instruction",
          spans: [{ ...span, text: context.state.input.slice(span.start, span.end) }] }] };
  }
  return { type: "event-relation-coordination-phrase", start, end: right.end,
    daughters: [left, { ...right, connector: normalizeTokenLower(context.tokens[start + 1]) }],
    alternative: true, ...(measuredAlternative ? { measuredAlternative } : {}),
    ...(registeredInstruction ? { registeredInstruction } : {}) };
}

function isEventHead(context: HpsgClauseContext, start: number): boolean {
  const token = context.tokens[start];
  if (!token) return false;
  const lower = normalizeTokenLower(token);
  return Boolean(EVENT_TIMING_TOKENS[lower] || MEAL_RELATION_BY_TOKEN.has(lower) ||
    EVENT_PREPOSITIONS.has(lower) || resolveAdviceRelationSurface(lower) === AdviceRelation.Without);
}

/** One forward constituent pass per immutable clause context. The selected
 * phrase owns every daughter token; consumers only query this index. */
function selectEventConstituents(context: HpsgClauseContext): Map<number, HpsgEventConstituent> {
  const owners = new Map<number, HpsgEventConstituent>();
  for (let start = 0; start < context.limit; start++) {
    if (!quantityTokenAvailable(context, start) || !isEventHead(context, start)) continue;
    let constituent = coordinateEventRelations(context, start);
    if (!constituent) {
      const first = eventComplementAt(context, start);
      if (first) constituent = coordinateEventComplements(context, first);
    }
    if (!constituent) continue;
    for (let index = constituent.start; index < constituent.end; index++) owners.set(index, constituent);
    start = constituent.end - 1;
  }
  return owners;
}

/** Query selected ownership; no backward lookback, recursive recognition,
 * action-program scan or surface rematching occurs at a daughter token. */
export function authoredEventConstituentAt(
  context: HpsgClauseContext, index: number
): HpsgEventConstituent | undefined {
  if (!quantityTokenAvailable(context, index)) return undefined;
  let owners = context.clinicalCache.eventConstituents;
  if (!owners) {
    if (!isEventHead(context, index)) return undefined;
    owners = context.clinicalCache.eventConstituents = selectEventConstituents(context);
  }
  return owners.get(index);
}
