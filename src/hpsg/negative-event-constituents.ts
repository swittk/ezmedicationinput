import { EVENT_TIMING_TOKENS } from "../maps";
import { AdviceRelation, type ParseOptions } from "../types";
import { LexKind, type LexToken } from "../lexer/token-types";
import { resolveAdviceRelationSurface } from "../relation-terminology";
import {
  eventTimingExpressionAt, qualifiedMealStateNominalAt, isAccompanimentClauseBoundary
} from "../event-timing-expression";
import { MEAL_TIMING_BY_RELATION, LIST_SEPARATORS, coordinationConnectorKind,
  normalizeTokenLower } from "./lexical-classes";
import type { HpsgClauseContext } from "./rule-context";

interface NegativeNominalDaughter {
  start: number;
  end: number;
  kind: "event" | "meal-state" | "opaque";
}
export interface HpsgNegativeEventConstituent {
  type: "negative-accompaniment-phrase";
  relation: AdviceRelation.Without;
  start: number;
  end: number;
  daughters: readonly NegativeNominalDaughter[];
  separators: readonly number[];
}
interface EventLexicalInput {
  tokens: readonly LexToken[];
  consumed?: ReadonlySet<number>;
  options?: ParseOptions;
  input?: string;
}

function available(context: EventLexicalInput, index: number): boolean {
  const token = context.tokens[index];
  return Boolean(token && !context.consumed?.has(token.index));
}
function nominalAvailable(context: EventLexicalInput, start: number, end: number): boolean {
  for (let index = start; index < end; index++) if (!available(context, index)) return false;
  return true;
}
function opaqueNominalWord(context: EventLexicalInput, index: number): boolean {
  const token = context.tokens[index];
  if (!available(context, index) || token.kind !== LexKind.Word) return false;
  const lower = normalizeTokenLower(token);
  return !EVENT_TIMING_TOKENS[lower] && !resolveAdviceRelationSurface(lower) &&
    coordinationConnectorKind(lower) === "unknown" &&
    !isAccompanimentClauseBoundary(context.tokens, index, context.consumed);
}

/** WITHOUT selects an event/qualified nominal, or preserves an opaque noun.
 * Known clinical clocks outside meal accompaniment remain independent. */
function negativeNominalAt(context: EventLexicalInput, start: number): NegativeNominalDaughter | undefined {
  if (!available(context, start)) return undefined;
  const qualified = qualifiedMealStateNominalAt(context.tokens, start, context.options, context.input);
  if (qualified && nominalAvailable(context, start, qualified.end))
    return { start, end: qualified.end, kind: "meal-state" };
  const event = eventTimingExpressionAt(context.tokens, start, context.consumed);
  if (event && MEAL_TIMING_BY_RELATION.get("with")?.has(event.timing) &&
      nominalAvailable(context, start, start + event.length))
    return { start, end: start + event.length, kind: "event" };
  if (!opaqueNominalWord(context, start)) return undefined;
  let end = start + 1;
  while (opaqueNominalWord(context, end)) end++;
  return { start, end, kind: "opaque" };
}

/** The negative head and each complete daughter compose in source order.
 * Consumption or a clause boundary ends the construction; it cannot regain
 * scope by recursively searching behind an unrelated token. */
function negativeAccompanimentAt(
  context: EventLexicalInput, start: number
): HpsgNegativeEventConstituent | undefined {
  const first = negativeNominalAt(context, start + 1);
  if (!first) return undefined;
  const daughters = [first], separators: number[] = [];
  let end = first.end;
  while (available(context, end)) {
    const token = context.tokens[end], lower = normalizeTokenLower(token);
    if (coordinationConnectorKind(lower) === "unknown" && !LIST_SEPARATORS.has(lower)) break;
    let next = end + 1;
    if (token.original.trim() === "," && available(context, next) &&
        coordinationConnectorKind(normalizeTokenLower(context.tokens[next])) !== "unknown") next++;
    const daughter = negativeNominalAt(context, next);
    if (!daughter) break;
    if (token.original.trim() === ",") separators.push(end);
    daughters.push(daughter);
    end = daughter.end;
  }
  return { type: "negative-accompaniment-phrase", relation: AdviceRelation.Without,
    start, end, daughters, separators };
}

export function selectNegatedEventConstituents(
  tokens: readonly LexToken[], consumed?: ReadonlySet<number>, options?: ParseOptions, input?: string
): Map<number, HpsgNegativeEventConstituent> {
  const context = { tokens, consumed, options, input };
  const selected = new Map<number, HpsgNegativeEventConstituent>();
  for (let start = 0; start < tokens.length; start++) {
    if (!available(context, start) ||
        resolveAdviceRelationSurface(normalizeTokenLower(tokens[start])) !== AdviceRelation.Without) continue;
    const constituent = negativeAccompanimentAt(context, start);
    if (!constituent) continue;
    for (const daughter of constituent.daughters)
      for (let index = daughter.start; index < daughter.end; index++) selected.set(index, constituent);
    for (const index of constituent.separators) selected.set(index, constituent);
    start = constituent.end - 1;
  }
  return selected;
}

function selectedNegativeEvents(context: HpsgClauseContext) {
  return context.clinicalCache.negativeEventConstituents ??=
    selectNegatedEventConstituents(context.tokens, context.state.consumed, context.options, context.state.input);
}

export function negativeEventComplementAt(context: HpsgClauseContext, index: number): boolean {
  return selectedNegativeEvents(context).has(index);
}
export function negativeEventListSeparatorAt(context: HpsgClauseContext, index: number): boolean {
  return context.tokens[index]?.original.trim() === "," && selectedNegativeEvents(context).has(index);
}

/** Standalone lexical probes use the same constructor as the clause cache. */
export function isNegatedEventComplement(
  tokens: readonly LexToken[], index: number, consumed?: ReadonlySet<number>, options?: ParseOptions, input?: string
): boolean {
  return selectNegatedEventConstituents(tokens, consumed, options, input).has(index);
}
export function isNegatedEventListSeparator(
  tokens: readonly LexToken[], index: number, consumed?: ReadonlySet<number>, options?: ParseOptions, input?: string
): boolean {
  return tokens[index]?.original.trim() === "," &&
    selectNegatedEventConstituents(tokens, consumed, options, input).has(index);
}
