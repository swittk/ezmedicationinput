import { preserveSelectedActionOrigin } from "../src/action-origin";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame } from "../src/types";
import { selectedActionOccurrences } from "../src/hpsg/action-binding";
import { independentlyGuardedConjunct, selectedInstructionCondition } from "../src/hpsg/action-scope";
import { coversConditionTarget } from "../src/hpsg/condition-source";
import { lexicalSign, type HpsgConditionFeature } from "../src/hpsg/signature";

const predicate = { role: AdviceArgumentRole.Condition, text: "pain" };
function action(start: number, end: number): AdviceFrame {
  return { sourceText: "rinse", span: { start, end }, force: AdviceForce.Sequence,
    predicate: { lemma: "rinse", semanticClass: "cleanse" }, args: [] };
}
function scope(sourceStart: number, frames: AdviceFrame[], targetStart: number) {
  const condition: HpsgConditionFeature = {
    relation: AdviceRelation.If, text: "pain", fullText: "pain", predicate, safety: false,
    sourceStart, sourceEnd: sourceStart + 4, targetStart, targetEnd: targetStart + 5, frames
  };
  return { condition, head: {} };
}

it("projects source and recipient membership once for both outer condition orders", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) for (const pre of [false, true]) {
    const phrase = "rinse ".repeat(n) + "pain ".repeat(n);
    const all = tokenize(pre ? "if pain " + phrase : phrase + "if pain");
    const tokens = pre ? all.slice(2) : all.slice(0, -2), guard = pre ? all.slice(0, 2) : all.slice(-2);
    const sign = lexicalSign({ type: "instruction-sign", rule: "guard", tokens: guard,
      synsem: { head: {}, cont: {}, valence: { instructionCondition: {
        relation: AdviceRelation.If, text: "pain", predicate, sourceStart: guard[0].sourceStart, sourceEnd: guard[1].sourceEnd
      } } } });
    let starts = 0, sources = 0;
    const actions = tokens.slice(0, n).map(t => ({ ...action(t.sourceStart, t.sourceEnd),
      span: { get start() { starts++; return t.sourceStart; }, end: t.sourceEnd } }));
    const scopes = tokens.slice(n).map((t, i) => {
      const row = scope(t.sourceStart, [actions[i]], tokens[i].sourceStart);
      return { ...row, condition: { ...row.condition, get sourceStart() { sources++; return t.sourceStart; } } };
    });
    const edges = actions.slice(1).map((right, i) => ({ left: actions[i], right, coordination: "conjunction" as const,
      sourceRange: { start: tokens[i].sourceEnd, end: tokens[i + 1].sourceStart } }));
    const target = lexicalSign({ type: "instruction-sign", rule: "nested", tokens,
      synsem: { head: {}, cont: { scopedAdministrations: scopes },
        valence: { instructionActions: actions, instructionCoordinations: edges } } });
    starts = sources = 0;
    expect(selectedInstructionCondition(sign, target, undefined, all)?.frames).toHaveLength(n);
    expect(starts).toBeLessThanOrEqual(6 * n);
    expect(sources).toBeLessThanOrEqual(4 * n);
    if (n > 1) {
      const omitted = { ...target, synsem: { ...target.synsem,
        cont: { scopedAdministrations: scopes.slice(0, -1) } } };
      expect(selectedInstructionCondition(sign, omitted, undefined, all)).toBeUndefined();
    }
  }
});

it("keeps older independent witnesses, scope-specific exclusions and selected predecessors", () => {
  const left = action(0, 5), prior = action(22, 27);
  const right = preserveSelectedActionOrigin(prior, { ...prior });
  const scopes = [scope(15, [prior, left], 22), scope(9, [prior], 22)];
  const occurrences = selectedActionOccurrences([left, right]);
  const test = (start: number, end: number) =>
    independentlyGuardedConjunct(scopes, occurrences, { start, end }, left, right);
  expect(test(5, 10)).toBe(false);
  expect(test(5, 9)).toBe(true);
  expect(test(4, 9)).toBe(false);
  const competitor = preserveSelectedActionOrigin(prior, { ...prior });
  const ambiguous = selectedActionOccurrences([left, right, competitor]);
  expect(independentlyGuardedConjunct(scopes, ambiguous, { start: 5, end: 9 }, left, right)).toBe(false);
});

it("requires one signed range to cover the entire token", () => {
  const tokens = tokenize("rinse, repeat");
  expect(coversConditionTarget(tokens, [{ start: 6, end: 13 }, { start: 0, end: 5 }])).toBe(true);
  expect(coversConditionTarget(tokens, [{ start: 0, end: 5 }, { start: 7, end: 9 }, { start: 9, end: 13 }])).toBe(false);
});
