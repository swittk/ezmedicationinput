import { EventTiming } from "../types";
import type { Token } from "../parser-state";
import { lexicalSign, type HpsgSign, type HpsgSynsem } from "./signature";
import type { HpsgClauseContext } from "./rule-context";
import { combineSignFeatureStructures } from "./feature-structure";
import { combineSigns, unifySynsem } from "./unification";
import { mealTimingForRelation } from "./event-lexicon";
import { memberSigns, type HpsgMealPattern, type HpsgUtterance, type HpsgUtteranceMember } from "./utterance-model";

const MEAL_SLOTS = [EventTiming.Breakfast, EventTiming.Lunch, EventTiming.Dinner, EventTiming["Before Sleep"]] as const;

/** Ordinary numeric recognition of the enabled three/four-position compound. */
export function mealPatternValues(source: string): number[] | undefined {
  if (!/^[0-9]+(?:\.[0-9]+)?(?:-[0-9]+(?:\.[0-9]+)?){2,3}$/u.test(source)) return undefined;
  const values = source.split("-").map(Number);
  return values.every(value => Number.isFinite(value) && value >= 0) ? values : undefined;
}

/** Retain actual selected daughters while the construction resolves their scope. */
function patternMother(
  left: HpsgSign, right: HpsgSign, synsem: HpsgSynsem, rule: string, headSide: "left" | "right" = "left"
): HpsgSign | undefined {
  const type = synsem.cont.utterance ? "utterance-phrase" : "head-adjunct-phrase";
  const fs = combineSignFeatureStructures(left.fs, right.fs, type, synsem.cont.utterance ? undefined : headSide, synsem);
  if (!fs) return undefined;
  const tokens = [...new Set([...left.tokens, ...right.tokens])].sort((a, b) => a.index - b.index);
  return { type, synsem, fs, tokens,
    span: { start: Math.min(left.span.start, right.span.start), end: Math.max(left.span.end, right.span.end) },
    construction: { kind: synsem.cont.utterance ? "utterance" : "head-adjunct",
      operation: synsem.cont.utterance ? "compose-utterance" : "unify",
      ...(synsem.cont.utterance ? {} : { headSide }), leftType: left.type, rightType: right.type },
    consumedTokenIndices: [...new Set([...left.consumedTokenIndices, ...right.consumedTokenIndices])],
    evidence: [...left.evidence, ...right.evidence, { rule, tokenIndices: tokens.map(token => token.index) }],
    score: left.score + right.score + 1 };
}

export function mealPatternSign(
  context: HpsgClauseContext, tokens: Token[], values: number[], unit?: string
): HpsgSign | undefined {
  const token = tokens[0], sourceRange = { start: token.sourceStart, end: token.sourceEnd };
  let offset = token.sourceStart;
  const parts = token.original.split("-");
  const slots = values.map((value, index) => {
    const range = { start: offset, end: offset + parts[index].length };
    offset = range.end + 1;
    return { value, event: MEAL_SLOTS[index], sourceRange: range };
  });
  const pattern: HpsgMealPattern = { sourceRange, slots };
  const groups = new Map<number, typeof slots>();
  for (const slot of slots) if (slot.value > 0) {
    const group = groups.get(slot.value);
    if (group) group.push(slot); else groups.set(slot.value, [slot]);
  }
  const members: HpsgUtteranceMember[] = [], signs: HpsgSign[] = [];
  for (const [value, positions] of groups) {
    const amount = lexicalSign({ type: "dose-sign", rule: "hpsg.lex.meal-pattern.amount", tokens,
      synsem: { head: { dose: { value, unit } }, valence: {}, cont: { clauseKind: "administration" } },
      score: unit ? 10 : 5 });
    const schedule = lexicalSign({ type: "schedule-sign", rule: "hpsg.lex.meal-pattern.schedule", tokens: [token],
      synsem: { head: { schedule: { when: positions.map(position => position.event) } }, valence: {}, cont: {} },
      scheduleFields: ["when"], score: positions.length });
    const sign = combineSigns(amount, schedule, context.deps, "hpsg.cx.meal-pattern.amount-schedule");
    if (!sign) return undefined;
    const member: HpsgUtteranceMember = { synsem: sign.synsem,
      sourceRange: { start: token.sourceStart, end: tokens[tokens.length - 1].sourceEnd }, phase: 0 };
    memberSigns.set(member, sign); members.push(member); signs.push(sign);
  }
  if (!signs.length) return undefined;
  const positions = [...groups.values()];
  const utterance: HpsgUtterance = { mealPattern: pattern, members,
    links: members.slice(1).map((_, index) => ({ from: index, to: index + 1, kind: "coordination", implicit: true,
      sourceRange: { start: positions[index][0].sourceRange.end, end: positions[index + 1][0].sourceRange.start } })) };
  const synsem: HpsgSynsem = { head: members.length === 1 ? members[0].synsem.head : {},
    valence: members.length === 1 ? members[0].synsem.valence : {},
    cont: { ...(members.length === 1 ? members[0].synsem.cont : {}), utterance } };
  let result = signs[0];
  for (const sign of signs.slice(1)) {
    const mother = patternMother(result, sign, synsem, "hpsg.cx.meal-pattern.coordination");
    if (!mother) return undefined;
    result = mother;
  }
  if (signs.length === 1) {
    const left = result.fs.features.LEFT_DTR, right = result.fs.features.RIGHT_DTR;
    if (left?.kind !== "node" || right?.kind !== "node") return undefined;
    const fs = combineSignFeatureStructures(left, right, "utterance-phrase", undefined, synsem);
    if (!fs) return undefined;
    result = { ...result, type: "utterance-phrase", synsem, fs,
      construction: { kind: "utterance", operation: "compose-utterance", leftType: "dose-sign", rightType: "schedule-sign" } };
  }
  return result;
}

function mealRelation(when: readonly EventTiming[] | undefined): HpsgMealPattern["relation"] {
  if (when?.length !== 1) return undefined;
  return when[0] === EventTiming["Before Meal"] ? "before"
    : when[0] === EventTiming["After Meal"] ? "after" : when[0] === EventTiming.Meal ? "with" : undefined;
}

/** An authored generic Meal relation restricts these actual lexical slots. */
function refinedMealSynsem(
  original: HpsgSign, adjunct: HpsgSign, pattern: HpsgMealPattern,
  relation: NonNullable<HpsgMealPattern["relation"]>, context: HpsgClauseContext, headSide: "left" | "right"
): HpsgSynsem | undefined {
  const positions = pattern.slots.filter(slot => slot.value > 0 && slot.value === original.synsem.head.dose?.value);
  const when = positions.map(slot => slot.event === EventTiming["Before Sleep"]
    ? slot.event : mealTimingForRelation(relation, slot.event)!);
  if (!when.length || when.some(value => !value)) return undefined;
  const originalTemporal = original.synsem.valence.temporal;
  const head: HpsgSynsem = { ...original.synsem, head: { ...original.synsem.head,
    schedule: { ...original.synsem.head.schedule, when: undefined } },
    valence: originalTemporal?.eventAnchors?.length ? { ...original.synsem.valence, temporal: { ...originalTemporal,
      eventAnchors: originalTemporal.eventAnchors.map(anchor => {
        const index = positions.findIndex(slot => slot.event === anchor.event);
        return index < 0 ? anchor : { ...anchor, event: when[index], nominalEvent: positions[index].event,
          ...(positions[index].event === EventTiming["Before Sleep"] ? {} : { relation }) };
      }) } } : original.synsem.valence };
  const source = adjunct.synsem, temporal = source.valence.temporal, broad = source.head.schedule!.when![0];
  const anchors: NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"]> = [];
  for (const anchor of temporal?.eventAnchors ?? []) {
    if (anchor.event !== broad) anchors.push(anchor);
    else for (let index = 0; index < positions.length; index++) anchors.push({ ...anchor,
      event: when[index], nominalEvent: positions[index].event,
      relation: positions[index].event === EventTiming["Before Sleep"] ? undefined : relation });
  }
  const events = source.cont.eventSelections?.map(event => (event.timing?.schedule.when?.indexOf(broad) ?? -1) >= 0
    ? { ...event, timing: { ...event.timing!, schedule: { ...event.timing!.schedule, when } } } : event);
  const syntax = source.cont.eventSyntax;
  const modifier: HpsgSynsem = { ...source, head: { ...source.head, schedule: { ...source.head.schedule, when } },
    valence: anchors.length ? { ...source.valence, temporal: { ...temporal, eventAnchors: anchors } } : source.valence,
    cont: events ? { ...source.cont, eventSelections: events,
      ...(syntax?.kind === "phrase" ? { eventSyntax: { ...syntax,
        selection: events.find(event => event.source === syntax.selection.source) ?? syntax.selection } } : {}) } : source.cont };
  return headSide === "left" ? unifySynsem(head, modifier, context.deps) : unifySynsem(modifier, head, context.deps);
}

export function extendMealPattern(
  value: HpsgUtterance, adjunct: HpsgSign, headSide: "left" | "right", context: HpsgClauseContext
): HpsgUtterance | undefined {
  const pattern = value.mealPattern!;
  const relation = mealRelation(adjunct.synsem.head.schedule?.when);
  if (relation && pattern.relation && relation !== pattern.relation) return undefined;
  const members: HpsgUtteranceMember[] = [];
  for (const member of value.members) {
    const original = memberSigns.get(member)!;
    const left = headSide === "left" ? original : adjunct, right = headSide === "left" ? adjunct : original;
    const synsem = relation && refinedMealSynsem(original, adjunct, pattern, relation, context, headSide);
    const selected = relation ? synsem && patternMother(left, right, synsem, "hpsg.cx.meal-pattern.meal-relation", headSide)
      : combineSigns(left, right, context.deps, "hpsg.cx.meal-pattern.shared-adjunct");
    if (!selected) return undefined;
    const retained: HpsgUtteranceMember = { ...member, synsem: selected.synsem, sourceRange: {
      start: Math.min(member.sourceRange.start, adjunct.tokens[0].sourceStart),
      end: Math.max(member.sourceRange.end, adjunct.tokens[adjunct.tokens.length - 1].sourceEnd) } };
    memberSigns.set(retained, selected); members.push(retained);
  }
  return { ...value, members, mealPattern: relation ? { ...pattern, relation } : pattern };
}
