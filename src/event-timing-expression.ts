import { isAdviceConditionCue } from "./advice-locale-adapter";
import { INSTRUCTION_NOMINAL_ARTICLES, EVENT_ARTICLE_TOKENS,
  ACTION_DIRECTIVE_PREFIXES, AS_NEEDED_LEAD_PHRASES, CONDITIONAL_INSTRUCTION_EXCLUSIVE_LEADS,
  MAXIMUM_COUNT_LEAD_FIRST_TOKENS, PRN_LEADS, PRN_STANDALONE_REASON_LEADS, SYMPTOM_ONSET_PREFIX_PATTERNS, DOSE_FRACTION_ARTICLES, LIST_SEPARATORS,
  DOSE_TARGET_SLOT_HEADS, DOSE_TARGET_NOMINAL_MODIFIERS, DOSE_TARGET_QUANTIFIERS,
  MEAL_TIMING_BY_RELATION, eventTimingForRelation, resolveEventTimingExpression, coordinationConnectorKind, normalizeTokenLower, sequenceConnectorEnd } from "./hpsg/lexical-classes";
import { LexKind, type LexToken } from "./lexer/token-types";
import { relationHasGrammarFeature, relationHasSemanticClass, resolveAdviceRelationSurface } from "./relation-terminology";
import { medicationInstructionActionSpanLimit, resolveMedicationInstructionAction } from "./instruction-action-terminology";
import { resolveCompoundAdviceNominalAt } from "./advice";
import { AdviceArgumentRole, AdviceRelation, EventTiming, type ParseOptions } from "./types";
import { argumentFromConceptDefinition, medicationInstructionConceptSpanLimit, resolveMedicationInstructionConcept } from "./instruction-concept-terminology";

export { MAX_EVENT_TIMING_EXPRESSION_PARTS, resolveEventTimingExpression, eventTimingExpressionAt } from "./hpsg/lexical-classes";
export type { EventTimingExpression } from "./hpsg/lexical-classes";

const EVENT_RELATION_NOMINALS = new Map<EventTiming, {
  relation: "before" | "after"; nominalEvent: EventTiming
}>();
for (const relation of ["before", "after"] as const)
  for (const [nominalEvent, event] of MEAL_TIMING_BY_RELATION.get(relation) ?? [])
    EVENT_RELATION_NOMINALS.set(event, { relation, nominalEvent });

/** Decompose a selected coded lexical entry through its declared meal table. */
export function eventTimingNominalFacts(event: EventTiming): {
  bare?: true; relation?: "before" | "after"; nominalEvent: EventTiming
} {
  // An Immediate point is complete and has no elided temporal governor.
  return EVENT_RELATION_NOMINALS.get(event) ??
    (event === EventTiming.Immediate ? { nominalEvent: event } : { bare: true, nominalEvent: event });
}

export interface MedicationDoseSlotEventSelection {
  timing?: EventTiming;
  restrictive?: boolean;
  relation?: AdviceRelation;
  governed?: EventTiming;
}

/** A dose head owns its complete registered event modifiers. Return the
 * selected nominal end so an adjacent calendar daughter can keep its own role.
 * Withholding valence can also select the whole-medication noun without an event. */
export function medicationDoseSlotNominalEnd(
  words: readonly string[], options?: ParseOptions, requireEvent = true, selectedEvent?: MedicationDoseSlotEventSelection
): number | undefined {
  let head = false, event = false, pendingMember = false;
  let singleEvent: EventTiming | undefined, simple = true, restrictive = false;
  let singleRelation: AdviceRelation | undefined, governed: EventTiming | undefined;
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
          // A dose exception selects the same relative event as the
          // corresponding scheduled position, including sleep and waking.
          if (singleRelation === AdviceRelation.Before || singleRelation === AdviceRelation.After ||
              singleRelation === AdviceRelation.With)
            governed = eventTimingForRelation(selected, words[eventStart], singleRelation)?.timing;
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
    selectedEvent.governed = selectedEvent.relation ? governed : undefined;
  }
  return completeEnd;
}

/** Complete source coverage prevents an unrelated food or opaque noun from
 * borrowing a contained event as proof of a medication target. */
export function isMedicationDoseSlotNominal(words: readonly string[], options?: ParseOptions): boolean {
  return words.length > 0 && medicationDoseSlotNominalEnd(words, options) === words.length;
}

/** The complete registered nominal has the same owner at a relation lead and
 * at a contained event token. Caller meanings retain their exact precedence. */
export function qualifiedMealStateNominalAt(
  tokens: readonly LexToken[], start: number, options?: ParseOptions, input?: string
): { end: number; argument: import("./types").AdviceArgument } | undefined {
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
          return selected.role === AdviceArgumentRole.MealState
            ? { end, argument: argumentFromConceptDefinition(selected, source || canonical) } : undefined;
      }
    }
  }
  return nominal?.argument.role === AdviceArgumentRole.MealState ? nominal : undefined;
}

/** Span-only consumers use the same selected lexical daughter. */
export function qualifiedMealStateNominalEnd(
  tokens: readonly LexToken[], start: number, options?: ParseOptions, input?: string
): number | undefined {
  return qualifiedMealStateNominalAt(tokens, start, options, input)?.end;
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
  if (next && next.kind === LexKind.Word && !consumed?.has(next.index) &&
      AS_NEEDED_LEAD_PHRASES.has(word + " " + normalizeTokenLower(next))) return true;
  for (const pattern of SYMPTOM_ONSET_PREFIX_PATTERNS) {
    if (pattern[0] !== word || index + pattern.length > tokens.length) continue;
    let matched = true;
    for (let i = 1; i < pattern.length; i++) {
      const part = tokens[index + i];
      if (!part || part.kind !== LexKind.Word || consumed?.has(part.index) || normalizeTokenLower(part) !== pattern[i]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

/** Registered independent clauses end an accompaniment nominal. Reuse this
 * boundary in the nominal reader and the free-advice body owner. */
export function isAccompanimentClauseBoundary(
  tokens: readonly LexToken[], index: number, consumed?: ReadonlySet<number>,
  selectedActionHead?: boolean
): boolean {
  const token = tokens[index];
  if (!token || token.kind !== LexKind.Word || consumed?.has(token.index)) return false;
  const word = normalizeTokenLower(token);
  if (isExplicitPrnClauseLead(tokens, index, consumed) || PRN_STANDALONE_REASON_LEADS.has(word) ||
      MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(word) ||
      CONDITIONAL_INSTRUCTION_EXCLUSIVE_LEADS.has(word) || isAdviceConditionCue(word) ||
      sequenceConnectorEnd(tokens, index) !== undefined ||
      ACTION_DIRECTIVE_PREFIXES.some(prefix => prefix.parts[0] === word)) return true;
  // Native chart callers supply the contextual lexical head decision. A word
  // such as warm inside a partitive material nominal is not an imperative.
  if (selectedActionHead !== undefined) return selectedActionHead;
  if (resolveMedicationInstructionAction(word)) return true;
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
