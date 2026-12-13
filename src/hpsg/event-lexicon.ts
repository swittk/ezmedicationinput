import { EventTiming, FhirPeriodUnit } from "../types";
import type { Token } from "../parser-state";
import { LexKind } from "../lexer/token-types";
import { resolveEventTimingExpression, MAX_EVENT_TIMING_EXPRESSION_PARTS, type EventTimingExpression } from "../event-timing-expression";
import { quantityTokenAvailable, type QuantityLexicalContext } from "./quantity-lexicon";
import { clinicalDurationAt } from "./rule-context";
import { FREQUENCY_NUMBER_WORDS, mapIntervalUnit } from "./timing-lexicon";
import { DOSE_TARGET_EVENT_MEMBERS, MEAL_TIMING_BY_RELATION, MEAL_RELATION_BY_TOKEN, SLEEP_EVENT_ALIASES, WAKE_EVENT_ALIASES,
  normalizeTokenLower, EVENT_OFFSET_MINIMUM_LEAD_SEQUENCES, EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES,
  EVENT_OFFSET_FRACTIONS, EVENT_OFFSET_ARTICLES, DOSE_COMPARATOR_PREFIXES, DOSE_COMPARATOR_SYMBOLS,
  doseComparatorNumberAt, doseComparatorPrefixAt, RANGE_HEAD_CONNECTORS } from "./lexical-classes";

/** Bounded lexical event/measure daughters. Scope and coordination are selected
 * by event constructions; this module does not choose an administration owner. */

const BASE_MEAL_EVENTS = new Set<EventTiming>([EventTiming.Breakfast, EventTiming.Lunch, EventTiming.Dinner]);
export const MEAL_ANCHOR_BY_DAYPART: Partial<Record<EventTiming, EventTiming>> = {};
for (const [daypart, members] of DOSE_TARGET_EVENT_MEMBERS) {
  const meal = members.find(member => BASE_MEAL_EVENTS.has(member));
  if (!meal) continue;
  for (const member of members)
    if (member === daypart || member.startsWith(daypart + ".")) MEAL_ANCHOR_BY_DAYPART[member] = meal;
}
export function mealAnchorForDaypart(timing: EventTiming): EventTiming | undefined {
  return timing === EventTiming.Night ? EventTiming.Dinner : MEAL_ANCHOR_BY_DAYPART[timing];
}

export function mealTimingForRelation(
  relation: "before" | "after" | "with",
  meal: EventTiming
): EventTiming | undefined {
  return MEAL_TIMING_BY_RELATION.get(relation)?.get(meal);
}

/** The same relation-selected event owns bare, immediate, and quantified
 * timing constituents. Sleep and wake keep their established lexical aliases. */
export function relatedEventTimingExpression(parts: readonly string[], relation: "before" | "after" | "with") {
  return eventTimingForRelation(resolveEventTimingExpression(parts), parts[0], relation);
}

export function eventTimingForRelation(
  resolved: EventTimingExpression | undefined,
  lead: string | undefined,
  relation: "before" | "after" | "with"
): EventTimingExpression | undefined {
  const timing = resolved && mealTimingForRelation(relation, resolved.timing);
  if (timing) return { timing, length: resolved!.length };
  if (relation === "before" && SLEEP_EVENT_ALIASES.has(lead ?? ""))
    return { timing: EventTiming["Before Sleep"], length: 1 };
  if (relation === "after" && WAKE_EVENT_ALIASES.has(lead ?? ""))
    return { timing: EventTiming.Wake, length: 1 };
  return undefined;
}

export function mealRelationFromToken(lower: string): "before" | "after" | "with" | undefined {
  return MEAL_RELATION_BY_TOKEN.get(lower);
}

export function eventExpressionPartsAt(
  context: QuantityLexicalContext,
  start: number
): { parts: string[]; members: Token[] } {
  const parts: string[] = [];
  const members: Token[] = [];
  for (let offset = 0; offset < MAX_EVENT_TIMING_EXPRESSION_PARTS; offset += 1) {
    const member = context.tokens[start + offset];
    if (!member || !quantityTokenAvailable(context, start + offset)) break;
    members.push(member);
    parts.push(normalizeTokenLower(member));
  }
  return { parts, members };
}

function eventOffsetLeadLength(
  context: QuantityLexicalContext,
  start: number,
  sequences: readonly (readonly string[])[]
): number {
  for (const sequence of sequences) {
    let matches = true;
    for (let offset = 0; offset < sequence.length; offset += 1) {
      const token = context.tokens[start + offset];
      if (
        !token ||
        !quantityTokenAvailable(context, start + offset) ||
        normalizeTokenLower(token) !== sequence[offset]
      ) {
        matches = false;
        break;
      }
    }
    if (matches) return sequence.length;
  }
  return 0;
}

const EVENT_OFFSET_COMPARATORS = new Set([">=", "<=", ">", "<", "~"]);
const EVENT_OFFSET_QUALIFIED_LEADS = new Set([
  ...EVENT_OFFSET_MINIMUM_LEAD_SEQUENCES.map((sequence) => sequence[0]),
  ...EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES.map((sequence) => sequence[0]),
  ...Array.from(DOSE_COMPARATOR_PREFIXES, ([lead, meanings]) =>
    meanings.some(meaning => EVENT_OFFSET_COMPARATORS.has(meaning.comparator)) ? lead : undefined),
  ...Object.keys(DOSE_COMPARATOR_SYMBOLS).filter(lead =>
    EVENT_OFFSET_COMPARATORS.has(DOSE_COMPARATOR_SYMBOLS[lead]))
].filter((value): value is string => Boolean(value)));

/** Keep comparison and approximation prefixes under the same duration owner. */
export function isEventOffsetQualifiedLead(context: QuantityLexicalContext, start: number, lower: string): boolean {
  if (EVENT_OFFSET_QUALIFIED_LEADS.has(lower)) return true;
  if (!DOSE_COMPARATOR_SYMBOLS[lower[0]]) return false;
  const comparison = doseComparatorNumberAt(context.tokens, start,
    context.limit ?? context.tokens.length, lower, false);
  return comparison !== undefined && EVENT_OFFSET_COMPARATORS.has(comparison.comparator);
}

export function eventOffsetMinutes(value: number, unit: FhirPeriodUnit): number | undefined {
  const minutes = unit === FhirPeriodUnit.Minute
    ? value
    : unit === FhirPeriodUnit.Hour
      ? value * 60
      : unit === FhirPeriodUnit.Day
        ? value * 24 * 60
        : unit === FhirPeriodUnit.Second
          ? value / 60
          : undefined;
  if (minutes === undefined || !Number.isFinite(minutes) || minutes < 0) return undefined;
  const seconds = minutes * 60;
  const roundedSeconds = Math.round(seconds);
  if (Math.abs(seconds - roundedSeconds) > 1e-9) return undefined;
  return roundedSeconds / 60;
}

export type EventOffsetQuantity = {
  value: number;
  unit: FhirPeriodUnit;
  bound: "minimum" | "maximum" | undefined;
  next: number;
  comparator?: NonNullable<ReturnType<typeof clinicalDurationAt>>["comparator"];
  ranged?: boolean;
  minutes?: number;
};

/** An unmarked whole number of days after an event measures the
 * course. A bound or a fractional day can still qualify the event. */
export function licensesTrailingEventOffset(quantity: EventOffsetQuantity): boolean {
  return !!quantity.bound || quantity.unit !== FhirPeriodUnit.Day ||
    !Number.isInteger(quantity.value) || quantity.value < 1;
}

export function eventOffsetQuantityAt(
  context: QuantityLexicalContext,
  start: number
): EventOffsetQuantity | undefined {
  const first = context.tokens[start];
  if (!first || !quantityTokenAvailable(context, start)) return undefined;
  const firstLower = normalizeTokenLower(first);
  const canStartWithValue =
    (first.kind === LexKind.Number && first.value !== undefined) || first.kind === LexKind.NumberRange ||
    FREQUENCY_NUMBER_WORDS[firstLower] !== undefined || EVENT_OFFSET_FRACTIONS.has(firstLower) ||
    RANGE_HEAD_CONNECTORS.has(firstLower);
  if (!canStartWithValue && !isEventOffsetQualifiedLead(context, start, firstLower)) return undefined;
  // The shared duration owns the complete qualifier. Inclusive scalar bounds
  // retain their existing execution; strict bounds, approximation and ranges
  // remain authored adjuncts without a fabricated exact minute offset.
  const qualified = !canStartWithValue ? clinicalDurationAt(context, start, true) : undefined;
  if (qualified?.comparator && EVENT_OFFSET_COMPARATORS.has(qualified.comparator)) {
    for (let index = start + 1; index < qualified.end; index++)
      if (!quantityTokenAvailable(context, index)) return undefined;
    if (qualified.comparator !== ">=" && qualified.comparator !== "<=") return {
      value: qualified.value, unit: qualified.unit, comparator: qualified.comparator,
      bound: undefined, next: qualified.end
    };
    const minutes = eventOffsetMinutes(qualified.value, qualified.unit);
    if (minutes === undefined) return undefined;
    return { value: qualified.value, unit: qualified.unit, minutes,
      bound: qualified.comparator === ">=" ? "minimum" : "maximum", next: qualified.end };
  }

  const minimumLead = eventOffsetLeadLength(context, start, EVENT_OFFSET_MINIMUM_LEAD_SEQUENCES);
  const maximumLead = minimumLead
    ? 0
    : eventOffsetLeadLength(context, start, EVENT_OFFSET_MAXIMUM_LEAD_SEQUENCES);
  const comparison = !canStartWithValue
    ? doseComparatorPrefixAt(context.tokens, start, context.limit ?? context.tokens.length, firstLower) : undefined;
  const cursor = comparison?.numericIndex ?? start + (minimumLead || maximumLead);
  for (let index = start + 1; index < cursor; index++)
    if (!quantityTokenAvailable(context, index)) return undefined;
  const valueToken = context.tokens[cursor];
  if (!valueToken || !quantityTokenAvailable(context, cursor)) return undefined;
  // The existing complete duration range owns its source. A bound on a range
  // does not establish an exact offset or an inferred minimum window.
  const ranged = clinicalDurationAt(context, cursor, true);
  if (ranged?.range) return {
    value: ranged.value, unit: ranged.unit, ranged: true,
    comparator: comparison?.comparator,
    bound: comparison?.comparator === ">=" || minimumLead ? "minimum"
      : comparison?.comparator === "<=" || maximumLead ? "maximum" : undefined, next: ranged.end
  };
  // Complete mixed quantities keep the existing offset unit vocabulary.
  // Procedure-only seconds must not take ownership of an adjacent meal event.
  if (ranged && !ranged.comparator && mapIntervalUnit(ranged.unitSurface)) {
    const minutes = eventOffsetMinutes(ranged.value, ranged.unit);
    if (minutes === undefined) return undefined;
    return { value: ranged.value, unit: ranged.unit, minutes,
      bound: minimumLead ? "minimum" : maximumLead ? "maximum" : undefined, next: ranged.end };
  }
  const value = valueToken.kind === LexKind.Number && valueToken.value !== undefined
    ? valueToken.value
    : FREQUENCY_NUMBER_WORDS[normalizeTokenLower(valueToken)] ??
      EVENT_OFFSET_FRACTIONS.get(normalizeTokenLower(valueToken));
  if (value === undefined) return undefined;

  let unitIndex = cursor + 1;
  const article = context.tokens[unitIndex];
  if (article && EVENT_OFFSET_ARTICLES.has(normalizeTokenLower(article))) unitIndex += 1;
  const unitToken = context.tokens[unitIndex];
  if (!unitToken || !quantityTokenAvailable(context, unitIndex)) return undefined;
  const unit = mapIntervalUnit(normalizeTokenLower(unitToken));
  if (!unit) return undefined;
  const minutes = eventOffsetMinutes(value, unit);
  if (minutes === undefined) return undefined;
  return {
    value, unit, minutes,
    bound: minimumLead ? "minimum" : maximumLead ? "maximum" : undefined,
    next: unitIndex + 1
  };
}
