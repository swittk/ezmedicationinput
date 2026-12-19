import { selectedActionOrigin } from "../src/action-origin";
import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { tokenize } from "../src/parser";
import { lexicalSign, type HpsgSign, type HpsgNativePhraseRule } from "../src/hpsg/signature";
import { hasOpenActionDose } from "../src/hpsg/action-binding";
import { nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";

it.each([true, false])("ranks a dose only within the nominated Action (selected %s)", selected => {
  const text = selected ? "Take just 1" : "Take 1";
  const tokens = tokenize(text), end = tokens.length, start = end - 1;
  const arg = { role: AdviceArgumentRole.Amount, text: "1", span: { start: text.length - 1, end: text.length } };
  const owner: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "take" },
    args: [arg], span: { start: 0, end: text.length }, sourceText: text };
  // Same value, text span and actual amount argument. Only the selected
  // frame differs. A locally higher score cannot change the governor.
  const other = { ...owner };
  const method = lexicalSign({ type: "method-sign", rule: "owner", tokens: tokens.slice(0, 1), score: 1,
    synsem: { head: { method: { verb: "take", actionOwner: owner, sourceRange: { start: 0, end: 4 } } },
      valence: { instructionActions: [owner] }, cont: {} } });
  function amount(frame: AdviceFrame, score: number) {
    return lexicalSign({ type: "dose-sign", rule: "amount", tokens: tokens.slice(start), score,
      synsem: { head: { dose: { value: 1, actionBinding: { frame, argument: arg } } }, valence: {}, cont: {} } });
  }
  const good = amount(owner, 1), wrong = amount(other, 1), stronger = amount(other, 2);
  const preferred = amount(owner, 3);
  const context = { tokens };
  const ports = nativeDaughterPorts();
  expect(selectedActionOrigin(other)).not.toBe(selectedActionOrigin(owner));
  expect(ports.right(good)).not.toBe(ports.right(wrong));
  const rule: HpsgNativePhraseRule<typeof context> = {
    id: "test.nominated-owner", left: "method-sign", right: "dose-sign",
    ...(selected ? { admission: "selected" as const, selectedDaughters: () => [{ start, end }] }
      : { admission: "join" as const }),
    daughterPorts: () => ports,
    daughterRelation: () => ({
      left: s => selectedActionOrigin(s.synsem.valence.instructionActions![0]),
      right(s) {
        const binding = s.synsem.head.dose?.actionBinding;
        return binding && binding.argument.span && hasOpenActionDose(s.synsem)
          ? selectedActionOrigin(binding.administration ?? binding.frame) : 0;
      },
      keys(term, _, emit) { if (term) emit(term); },
      admits: (action, governor) => action === governor
    }),
    combine(_ctx, head, dose) {
      expect(dose.synsem.head.dose!.actionBinding!.frame).toBe(head.synsem.valence.instructionActions![0]);
      return lexicalSign({ type: "clause-sign", rule: "filled", tokens, score: 10 + dose.score,
        synsem: { head: { dose: { value: 1 } }, valence: {}, cont: {} } });
    }
  };
  function evaluate(choices: HpsgSign[]) {
    const result = parseHpsgChart(context, {
      lexicalRules: [{ id: "owners", type: "word-sign", match: (_, index) =>
        index === 0 ? [method] : index === start ? choices : [] }], phraseRules: [rule]
    }, { bestOnly: true, limit: end }, undefined, true);
    return result.best?.span.start === 0 && result.best.span.end === end ? result.best.score : undefined;
  }
  expect(evaluate([good])).toBe(11);
  expect(evaluate([wrong])).toBeUndefined();
  expect(evaluate([good, wrong])).toBe(11);
  expect(evaluate([good, preferred])).toBe(13);
  expect(evaluate([preferred, good])).toBe(13);
  expect([[wrong, good], [good, stronger], [stronger, good]].map(evaluate)).toEqual([11, 11, 11]);
});
