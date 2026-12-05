import { isAdviceConditionCue } from "./advice-locale-adapter";
import { EVENT_TIMING_TOKENS } from "./maps";
import { INSTRUCTION_NOMINAL_ARTICLES, FIXED_EVENT_PHRASES, EVENT_ARTICLE_TOKENS,
  ACTION_DIRECTIVE_PREFIXES, AS_NEEDED_LEAD_PHRASES, CONDITIONAL_INSTRUCTION_EXCLUSIVE_LEADS,
  MAXIMUM_COUNT_LEAD_FIRST_TOKENS, PRN_LEADS, PRN_STANDALONE_REASON_LEADS, DOSE_FRACTION_ARTICLES, LIST_SEPARATORS,
  DOSE_TARGET_SLOT_HEADS, DOSE_TARGET_NOMINAL_MODIFIERS, DOSE_TARGET_QUANTIFIERS,
  MEAL_TIMING_BY_RELATION, coordinationConnectorKind, normalizeTokenLower, sequenceConnectorEnd } from "./hpsg/lexical-classes";
import { LexKind, type LexToken } from "./lexer/token-types";
import { relationHasGrammarFeature, relationHasSemanticClass, resolveAdviceRelationSurface } from "./relation-terminology";
import { medicationInstructionActionSpanLimit, resolveMedicationInstructionAction } from "./instruction-action-terminology";
import { resolveCompoundAdviceNominalAt, resolveCompoundAdviceNominalEndingAt } from "./advice";
import { AdviceArgumentRole, AdviceRelation, EventTiming, type ParseOptions } from "./types";
import { medicationInstructionConceptSpanLimit, resolveMedicationInstructionConcept } from "./instruction-concept-terminology";

export interface EventTimingExpression {
  timing: EventTiming;
  length: number;
}

export const MAX_EVENT_TIMING_EXPRESSION_PARTS = 1 + Math.max(
  1,
  ...Array.from(FIXED_EVENT_PHRASES.keys()).map((phrase) => phrase.split(/\s+/u).length)
);

/** Resolve the most specific canonical event expression at `start`. */
export function resolveEventTimingExpression(
  parts: readonly string[],
  start = 0,
  endExclusive = parts.length
): EventTimingExpression | undefined {
  const articleLength = INSTRUCTION_NOMINAL_ARTICLES.has(parts[start] ?? "") ? 1 : 0;
  const nominalStart = start + articleLength;
  const available = Math.max(0, Math.min(endExclusive, parts.length) - nominalStart);
  if (!available) return undefined;
  const longest = Math.min(MAX_EVENT_TIMING_EXPRESSION_PARTS - 1, available);
  for (let length = longest; length >= 2; length -= 1) {
    const timing = FIXED_EVENT_PHRASES.get(parts.slice(nominalStart, nominalStart + length).join(" "));
    if (timing) return { timing, length: length + articleLength };
  }
  const direct = EVENT_TIMING_TOKENS[parts[nominalStart] ?? ""];
  return direct ? { timing: direct, length: 1 + articleLength } : undefined;
}


export interface MedicationDoseSlotEventSelection {
  timing?: EventTiming;
  restrictive?: boolean;
  relation?: AdviceRelation;
}

/** A dose head owns its complete registered event modifiers. Return the
 * selected nominal end so an adjacent calendar daughter can keep its own role.
 * Withholding valence can also select the whole-medication noun without an event. */
export function medicationDoseSlotNominalEnd(
  words: readonly string[], options?: ParseOptions, requireEvent = true, selectedEvent?: MedicationDoseSlotEventSelection
): number | undefined {
  let head = false, event = false, pendingMember = false;
  let singleEvent: EventTiming | undefined, simple = true, restrictive = false;
  let singleRelation: AdviceRelation | undefined;
  let completeEnd: number | undefined;
  for (let index = 0; index < words.length;) {
    const word = words[index];
    const concept = resolveMedicationInstructionConcept(word, options);
    if (DOSE_TARGET_SLOT_HEADS.has(word) || concept?.code === "medication-dose" ||
        !requireEvent && concept?.code === "product") {
      head = true;
      index++;
    } else if (DOSE_TARGET_NOMINAL_MODIFIERS.has(word) || DOSE_TARGET_QUANTIFIERS.has(word) ||
        concept?.code === "product") {
      if (selectedEvent) {
        if (DOSE_TARGET_QUANTIFIERS.has(word)) simple = false;
        else if (DOSE_TARGET_NOMINAL_MODIFIERS.has(word) && !INSTRUCTION_NOMINAL_ARTICLES.has(word)) {
          // This registered non-article modifier restricts one complete dose
          // nominal. Multiple modifiers do not gain a partial label.
          if (restrictive) simple = false;
          restrictive = true;
        }
      }
      index++;
    } else {
      // A selected food/material noun keeps its role even when its surface is
      // also an event cue; it is not a modifier of an implicit medication dose.
      if (concept && concept.role !== AdviceArgumentRole.Time) break;
      const relation = resolveAdviceRelationSurface(word);
      const eventStart = relationHasGrammarFeature(relation, "timeComplement") ? index + 1 : index;
      const selected = resolveEventTimingExpression(words, eventStart);
      if (selected) {
        if (selectedEvent) {
          if (singleEvent) simple = false;
          singleEvent = selected.timing;
          singleRelation = eventStart > index ? relation : undefined;
        }
        event = true;
        pendingMember = false;
        index = eventStart + selected.length;
      } else if (event && !pendingMember &&
          (coordinationConnectorKind(word) !== "unknown" || LIST_SEPARATORS.has(word))) {
        pendingMember = true;
        index++;
      } else break;
    }
    if (head && (!requireEvent || event) && !pendingMember) completeEnd = index;
  }
  if (selectedEvent) {
    selectedEvent.timing = simple && completeEnd === words.length ? singleEvent : undefined;
    selectedEvent.restrictive = selectedEvent.timing && restrictive ? true : undefined;
    selectedEvent.relation = selectedEvent.timing ? singleRelation : undefined;
  }
  return completeEnd;
}

/** Complete source coverage prevents an unrelated food or opaque noun from
 * borrowing a contained event as proof of a medication target. */
export function isMedicationDoseSlotNominal(words: readonly string[], options?: ParseOptions): boolean {
  return words.length > 0 && medicationDoseSlotNominalEnd(words, options) === words.length;
}

export function eventTimingExpressionAt(tokens: readonly LexToken[], start: number, consumed?: ReadonlySet<number>): EventTimingExpression | undefined {
  const parts: string[] = [];
  for (let offset = 0; offset < MAX_EVENT_TIMING_EXPRESSION_PARTS; offset++) {
    const token = tokens[start + offset];
    if (!token || consumed?.has(token.index)) break;
    parts.push(normalizeTokenLower(token));
  }
  return resolveEventTimingExpression(parts);
}

/** The complete registered nominal has the same owner at a relation lead and
 * at a contained event token. Caller meanings retain their exact precedence. */
export function qualifiedMealStateNominalEnd(
  tokens: readonly LexToken[], start: number, options?: ParseOptions, input?: string
): number | undefined {
  if (!tokens[start]) return undefined;
  const nominalStart = INSTRUCTION_NOMINAL_ARTICLES.has(normalizeTokenLower(tokens[start])) ? start + 1 : start;
  const nominal = resolveCompoundAdviceNominalAt(tokens, nominalStart);
  if (options?.instructionConceptMap && tokens[nominalStart]) {
    for (const first of nominalStart === start ? [start] : [start, nominalStart]) {
      const limit = Math.min(tokens.length, first +
        medicationInstructionConceptSpanLimit(normalizeTokenLower(tokens[first]), options));
      for (let end = limit; end > first; end--) {
        const canonical = tokens.slice(first, end).map(normalizeTokenLower).join(" ");
        const source = input?.slice(tokens[first].sourceStart, tokens[end - 1].sourceEnd);
        const selected = source && resolveMedicationInstructionConcept(source, options) ||
          resolveMedicationInstructionConcept(canonical, options);
        if (selected && (!nominal || end >= nominal.end))
          return selected.role === AdviceArgumentRole.MealState ? end : undefined;
      }
    }
  }
  return nominal?.argument.role === AdviceArgumentRole.MealState ? nominal.end : undefined;
}

/** A complete registered meal-state constituent can occupy either list side. */
function compoundMealStateCovers(
  tokens: readonly LexToken[], start: number, index: number, consumed?: ReadonlySet<number>,
  options?: ParseOptions, input?: string
): boolean {
  const end = qualifiedMealStateNominalEnd(tokens, start, options, input);
  if (end === undefined || end <= index) return false;
  for (let cursor = start; cursor < end; cursor++) {
    if (consumed?.has(tokens[cursor].index)) return false;
  }
  return true;
}

function callerMealStateStartBound(tokens: readonly LexToken[], end: number, options: ParseOptions): number {
  const last = tokens[end - 1];
  if (!last) return end;
  return Math.max(0, end - medicationInstructionConceptSpanLimit(normalizeTokenLower(last), options, "end"));
}

/** Declared PRN leads are independent clauses. A bare FOR reason lead is
 * ambiguous inside an unknown nominal and needs its ordinary PRN owner. */
export function isExplicitPrnClauseLead(
  tokens: readonly LexToken[], index: number, consumed?: ReadonlySet<number>
): boolean {
  const token = tokens[index];
  if (!token || token.kind !== LexKind.Word || consumed?.has(token.index)) return false;
  const word = normalizeTokenLower(token);
  if (PRN_LEADS.has(word) ||
      PRN_STANDALONE_REASON_LEADS.has(word) &&
        !relationHasSemanticClass(resolveAdviceRelationSurface(word), "purpose")) return true;
  // The registered PRN construction composes these two-token lead phrases.
  const next = tokens[index + 1];
  return Boolean(next && next.kind === LexKind.Word && !consumed?.has(next.index) &&
    AS_NEEDED_LEAD_PHRASES.has(word + " " + normalizeTokenLower(next)));
}

/** Registered independent clauses end an accompaniment nominal. Reuse this
 * boundary in the nominal reader and the free-advice body owner. */
export function isAccompanimentClauseBoundary(
  tokens: readonly LexToken[], index: number, consumed?: ReadonlySet<number>
): boolean {
  const token = tokens[index];
  if (!token || token.kind !== LexKind.Word || consumed?.has(token.index)) return false;
  const word = normalizeTokenLower(token);
  if (isExplicitPrnClauseLead(tokens, index, consumed) || PRN_STANDALONE_REASON_LEADS.has(word) ||
      MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(word) ||
      CONDITIONAL_INSTRUCTION_EXCLUSIVE_LEADS.has(word) || isAdviceConditionCue(word) ||
      sequenceConnectorEnd(tokens, index) !== undefined ||
      resolveMedicationInstructionAction(word) ||
      ACTION_DIRECTIVE_PREFIXES.some(prefix => prefix.parts[0] === word)) return true;
  // Complete registered multiword actions are lexical boundaries.
  // Bound the vocabulary lookup; never parse the trailing clause.
  const end = Math.min(tokens.length, index + medicationInstructionActionSpanLimit(word));
  let surface = word;
  for (let next = index + 1; next < end; next++) {
    const part = tokens[next];
    if (part.kind !== LexKind.Word || consumed?.has(part.index)) break;
    surface += " " + normalizeTokenLower(part);
    if (resolveMedicationInstructionAction(surface)) return true;
  }
  return false;
}

/** Opaque accompaniment nouns stop at the same registered lexical boundaries
 * in either direction, including the leading part of a directive. */
function isOpaqueAccompanimentWord(
  tokens: readonly LexToken[], index: number, consumed?: ReadonlySet<number>
): boolean {
  const token = tokens[index];
  if (!token || token.kind !== LexKind.Word || consumed?.has(token.index)) return false;
  const word = normalizeTokenLower(token);
  return !EVENT_TIMING_TOKENS[word] && !resolveAdviceRelationSurface(word) &&
    coordinationConnectorKind(word) === "unknown" &&
    !isAccompanimentClauseBoundary(tokens, index, consumed);
}

/** A negative accompaniment owns its event noun as advice, not a positive
 * administration anchor. The chart and instruction boundary reader share this
 * constituent ownership so list punctuation cannot split off an event daughter. */
export function isNegatedEventComplement(
  tokens: readonly LexToken[], index: number, consumed?: ReadonlySet<number>, options?: ParseOptions, input?: string
): boolean {
  const endingCompound = resolveCompoundAdviceNominalEndingAt(tokens, index + 1);
  let firstPossible = Math.max(0, Math.min(index - MAX_EVENT_TIMING_EXPRESSION_PARTS + 1,
    endingCompound?.argument.role === AdviceArgumentRole.MealState ? endingCompound.start : index));
  if (options?.instructionConceptMap && EVENT_TIMING_TOKENS[normalizeTokenLower(tokens[index])]) {
    firstPossible = Math.min(firstPossible, callerMealStateStartBound(tokens, index + 1, options));
  }
  for (let start = index; start >= firstPossible; start--) {
    let relationIndex = start - 1;
    let relation = tokens[relationIndex];
    if (!relation) continue;
    let lower = normalizeTokenLower(relation);
    if (EVENT_ARTICLE_TOKENS.has(lower) || DOSE_FRACTION_ARTICLES.has(lower) ||
        INSTRUCTION_NOMINAL_ARTICLES.has(lower)) {
      relation = tokens[--relationIndex];
      if (!relation) continue;
      lower = normalizeTokenLower(relation);
    }
    if (resolveAdviceRelationSurface(lower) === AdviceRelation.Without) {
      if (start === index) return true;
      // The declared event nominal remains one daughter under WITHOUT;
      // its final generic noun cannot independently schedule an administration.
      const event = eventTimingExpressionAt(tokens, start, consumed);
      if (event && start + event.length > index ||
          compoundMealStateCovers(tokens, start, index, consumed, options, input)) return true;
    } else if (coordinationConnectorKind(lower) !== "unknown" || LIST_SEPARATORS.has(lower)) {
      const event = eventTimingExpressionAt(tokens, start, consumed);
      const opaqueNominal = start === index && !event && isOpaqueAccompanimentWord(tokens, start, consumed);
      if (!(event && start + event.length > index && MEAL_TIMING_BY_RELATION.get("with")?.has(event.timing)) &&
          !compoundMealStateCovers(tokens, start, index, consumed, options, input) && !opaqueNominal) continue;
      // Only a licensed accompaniment nominal inherits the relation;
      // independent timing such as Immediate remains a separate adjunct.
      // Each complete event daughter inherits the selected negative relation.
      // Requiring an adjacent complete predecessor keeps unrelated clauses out.
      let end = relationIndex;
      const separator = tokens[end - 1];
      if (coordinationConnectorKind(lower) !== "unknown" && separator?.kind === LexKind.Separator &&
          LIST_SEPARATORS.has(normalizeTokenLower(separator))) end--;
      // An opaque accompaniment may contain modifiers (for example black
      // coffee). Follow only its adjacent nominal run, stopping at the same
      // registered relation, action and sequence boundaries as other readers.
      let opaqueStart = end;
      while (opaqueStart > 0 && isOpaqueAccompanimentWord(tokens, opaqueStart - 1, consumed)) opaqueStart--;
      if (opaqueStart < end && isNegatedEventComplement(tokens, opaqueStart, consumed, options, input)) return true;
      const nominal = resolveCompoundAdviceNominalEndingAt(tokens, end);
      let nominalStart = nominal?.argument.role === AdviceArgumentRole.MealState ? nominal.start : undefined;
      if (options?.instructionConceptMap) {
        const first = Math.min(nominalStart ?? end, callerMealStateStartBound(tokens, end, options));
        nominalStart = undefined;
        for (let candidate = first; candidate < end; candidate++) {
          if (qualifiedMealStateNominalEnd(tokens, candidate, options, input) !== end) continue;
          nominalStart = candidate;
          break;
        }
      }
      if (nominalStart !== undefined) {
        let available = true;
        for (let cursor = nominalStart; cursor < end; cursor++) {
          if (consumed?.has(tokens[cursor].index)) { available = false; break; }
        }
        if (available && isNegatedEventComplement(tokens, nominalStart, consumed, options, input)) return true;
      }
      for (let previous = Math.max(0, end - MAX_EVENT_TIMING_EXPRESSION_PARTS); previous < end; previous++) {
        const prior = eventTimingExpressionAt(tokens, previous, consumed);
        if (prior && previous + prior.length === end &&
            isNegatedEventComplement(tokens, previous, consumed, options, input)) return true;
      }
    }
    // Ordinary non-event tokens keep the existing immediate relation lookup.
    if (start === index && !EVENT_TIMING_TOKENS[normalizeTokenLower(tokens[index])]) return false;
  }
  return false;
}


/** Punctuation inside the same negative event list is a nominal boundary,
 * not a new instruction. Every extraction path uses this selected scope. */
export function isNegatedEventListSeparator(
  tokens: readonly LexToken[], index: number, consumed?: ReadonlySet<number>, options?: ParseOptions, input?: string
): boolean {
  if (tokens[index]?.original.trim() !== ",") return false;
  let next = index + 1;
  if (tokens[next] && coordinationConnectorKind(normalizeTokenLower(tokens[next])) !== "unknown") next++;
  return Boolean(tokens[next]) && isNegatedEventComplement(tokens, next, consumed, options, input);
}
