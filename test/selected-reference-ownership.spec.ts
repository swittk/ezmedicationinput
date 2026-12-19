import { preserveSelectedActionOrigin } from "../src/action-origin";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceArgumentRole as Role, AdviceForce, AdviceRelation, type AdviceArgument, type AdviceFrame } from "../src/types";
import { lexicalSign, type HpsgInstructionAmount, type HpsgInstructionReference, type HpsgSynsem } from "../src/hpsg/signature";
import { registerIntrinsicActionDirective, selectedAmountActionsCompatible,
  selectedMannerActionsCompatible } from "../src/hpsg/action-binding";
import { conditionTargetIsAdministration, mergeInstructionAmounts, mergeInstructionReferences,
  referencedAdministrationDaughter } from "../src/hpsg/action-scope";

function rows(count: number) {
  let refs = 0, heads = 0, bindings = 0, visits = 0;
  const tokens = tokenize("take ".repeat(count));
  const amounts: HpsgInstructionAmount[] = [], references: HpsgInstructionReference[] = [], actions: AdviceFrame[] = [];
  for (const token of tokens) {
    const span = { start: token.sourceStart, end: token.sourceEnd };
    const argument = { role: Role.Time, text: "then", conceptId: "after-first-administration", span };
    const quantity = { role: Role.Amount, text: "one", quantity: { value: 1, unit: "tab" }, span };
    const frame: AdviceFrame = { span, sourceText: "take", force: AdviceForce.Sequence,
      predicate: { lemma: "take", semanticClass: "administration" }, args: [quantity, argument] };
    registerIntrinsicActionDirective(frame, { head: { start: span.start, get end() { heads++; return span.end; } } });
    const binding = { frame, argument: quantity };
    amounts.push({ dose: { value: 1, unit: "tab", get actionBinding() { bindings++; return binding; } },
      method: { verb: "take", actionOwner: frame } });
    references.push({ get frame() { refs++; return frame; }, argument, sourceRange: span });
    actions.push(frame);
  }
  const selected = actions.slice();
  for (let i = 0; i < actions.length; i++)
    Object.defineProperty(selected, i, { get() { visits++; return actions[i]; } });
  const counts = () => ({ refs, heads, bindings, visits });
  const reset = () => { refs = heads = bindings = visits = 0; };
  return { actions, selected, amounts, references, tokens, counts, reset };
}
const empty: HpsgSynsem = { head: {}, cont: {}, valence: {} };

it("keeps one pass over lexical references, head slots and measured carriers", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const { actions, selected, amounts, references, tokens, counts, reset } = rows(2 * n);
    const sign = lexicalSign({ type: "instruction-sign", rule: "actions", tokens,
      synsem: { head: {}, cont: {}, valence: { instructionActions: actions, instructionReferences: references } } });
    expect(sign.synsem.valence.instructionReferences).toBe(references);
    expect(counts().refs).toBeLessThanOrEqual(4 * n);
    const left = { ...empty, valence: { instructionAmounts: amounts.slice(0, n), instructionReferences: references.slice(0, n) } };
    const right = { ...empty, valence: { instructionAmounts: amounts.slice(n), instructionReferences: references.slice(n) } };
    reset();
    expect(mergeInstructionReferences(left.valence.instructionReferences, right.valence.instructionReferences)).toHaveLength(2 * n);
    const merged = mergeInstructionAmounts(left, right, true)!;
    expect(merged).toHaveLength(2 * n);
    expect(selectedAmountActionsCompatible(merged, actions)).toBe(true);
    expect(conditionTargetIsAdministration(right, actions.slice(0, n))).toBe(false);
    expect(counts().refs).toBeLessThanOrEqual(4 * n);
    expect(counts().heads).toBeLessThanOrEqual(6 * n);
    expect(counts().bindings).toBeLessThanOrEqual(6 * n);
    reset();
    expect(referencedAdministrationDaughter(empty, right, merged, selected)).toBe(n === 1 ? amounts[0] : undefined);
    expect(counts().visits).toBeLessThanOrEqual(4 * n);
    expect(counts().bindings).toBeLessThanOrEqual(4 * n);
  }
});

it("preserves exact lexical pairs but merges their shared origin and selected argument only once", () => {
  const { actions, tokens, references, amounts } = rows(2);
  const frame = preserveSelectedActionOrigin(actions[0], { ...actions[0] });
  const sign = lexicalSign({ type: "instruction-sign", rule: "refinement", tokens,
    synsem: { head: {}, cont: {}, valence: { instructions: [{
      attachment: "independent", frames: [actions[0], frame, actions[0]]
    }] } } });
  expect(sign.synsem.valence.instructionActions).toEqual([actions[0], frame]);
  expect(sign.synsem.valence.instructionReferences).toHaveLength(2);
  const clone = { ...references[0], argument: { ...references[0].argument } };
  const union = mergeInstructionReferences([references[0]], [...sign.synsem.valence.instructionReferences!, clone]);
  expect(union).toEqual([references[0], clone]);
  const binding = { ...amounts[0].dose.actionBinding!, frame, administration: actions[1] };
  const dose = { ...amounts[0].dose, actionBinding: binding };
  const prior = { ...empty, valence: { instructionAmounts: [amounts[0]] } };
  expect(mergeInstructionAmounts(prior, { ...empty, head: { dose } })![0].dose).toBe(dose);
});

it("uses the first contained Activity in declaration order and retains prior ambiguity", () => {
  const { actions, amounts } = rows(4);
  const source = { start: 0, end: 19 };
  const activity: AdviceArgument = { role: Role.Activity, text: "after dose", relation: AdviceRelation.After,
    conceptId: "medication-administration", span: source };
  const event: HpsgSynsem = { ...empty, cont: { eventSelections: [{
    kind: "complement", start: 0, end: 4, source, sourceText: activity.text, daughters: [], arguments: [activity]
  }] } };
  actions[3].args.push({ ...activity, span: { start: 1, end: 20 } });
  actions[1].args.push({ ...activity, span: { start: 6, end: 15 } });
  expect(referencedAdministrationDaughter(empty, event, amounts, actions.slice().reverse())).toBe(amounts[0]);
  actions[3].args.push({ ...activity, span: source });
  expect(referencedAdministrationDaughter(empty, event, amounts, actions.slice().reverse())).toBeUndefined();
  expect(referencedAdministrationDaughter(empty, event, amounts, actions)).toBe(amounts[0]);
  expect(referencedAdministrationDaughter(empty, event, amounts.concat(amounts[0]), actions)).toBeUndefined();
});

it("retains conflicting terminal owners and the selected versus free Manner distinction", () => {
  const { actions, amounts } = rows(2);
  const argument = { role: Role.Manner, text: "slowly" };
  actions[0].args.push(argument);
  const manner = { frame: actions[0], argument, instruction: {} };
  registerIntrinsicActionDirective(actions[1], { head: actions[0].span, terminalMethodManner: { ...argument } });
  expect(selectedAmountActionsCompatible([amounts[0]], actions)).toBe(false);
  expect(selectedMannerActionsCompatible([manner], actions)).toBe(false);
  expect(selectedMannerActionsCompatible([{ ...manner, argument: { ...argument } }], actions)).toBe(true);
  expect(selectedAmountActionsCompatible([amounts[0]], [actions[0], actions[0]])).toBe(true);
});
