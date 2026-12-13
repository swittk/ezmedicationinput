import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { tokenize } from "../src/parser";
import { lexicalSign, type HpsgSign, type HpsgNativePhraseRule } from "../src/hpsg/signature";
import { nativeDaughterPorts } from "../src/hpsg/native-relation-admission";

it.each([true, false])("preserves a selected interior schedule through packing (owner alternatives %s)", owners => {
  const tokens = tokenize("one two three four five six"), context = { tokens };
  const ports = nativeDaughterPorts();
  const synsem = { head: {}, valence: {}, cont: {} };
  function owner(hole: number[], score = 1) {
    return lexicalSign({ type: "instruction-sign", rule: "instruction", score, synsem,
      tokens: tokens.filter(t => hole.indexOf(t.index) < 0),
      selectedScheduleDaughters: [{ role: "administration-schedule", span: { start: 1, end: 5 },
        sourceRange: { start: tokens[1].sourceStart, end: tokens[4].sourceEnd }, tokenIndices: hole }] });
  }
  function time(indices: number[], score = 1) {
    return lexicalSign({ type: "schedule-sign", rule: "timing", score,
      synsem: { head: { schedule: { frequency: 2 } }, valence: {}, cont: {} },
      tokens: indices.map(i => tokens[i]) });
  }
  // Both holes have the same outer boundaries and token count.
  // The middle index determines whether the schedule fills the slot.
  const needed = [1, 2, 4], alternative = [1, 3, 4];
  const right = time(needed), left = owner(needed);
  const good = owners ? left : right;
  const wrong = owners ? owner(alternative) : time(alternative);
  const stronger = owners ? owner(alternative, 3) : time(alternative, 3);
  const project = owners ? ports.left : ports.right;
  expect(project(good)).not.toBe(project(wrong));
  const rule: HpsgNativePhraseRule<typeof context> = {
    id: "test.selected-schedule", admission: "selected", left: "instruction-sign", right: "schedule-sign",
    daughterPorts: () => ports,
    selectedDaughters: (_, sign) => sign.selectedScheduleDaughters!.map(slot => slot.span),
    daughterRelation: () => ({
      left: sign => sign.selectedScheduleDaughters![0].tokenIndices,
      right: sign => sign.consumedTokenIndices,
      admits: (a, b) => {
        const slot = a as number[], actual = b as number[];
        return slot.length === actual.length && slot.every((item, i) => item === actual[i]);
      }
    }),
    combine(_, a, b) {
      expect(a.selectedScheduleDaughters![0].tokenIndices).toEqual(b.consumedTokenIndices);
      return lexicalSign({ type: "clause-sign", rule: "filled", score: 10, tokens,
        synsem: { head: { schedule: { frequency: 2 } }, valence: {}, cont: {} } });
    }
  };
  function evaluate(choices: HpsgSign[]) {
    const result = parseHpsgChart(context, {
      lexicalRules: [{ id: "coverage", type: "word-sign", match(_, index) {
        if (index === 0) return owners ? choices : [left];
        if (index === 1) return owners ? [right] : choices;
        return [];
      } }],
      phraseRules: [rule]
    }, { bestOnly: true, limit: tokens.length }, undefined, true);
    return result.best?.consumedTokenIndices.length === tokens.length;
  }
  expect(evaluate([good])).toBe(true);
  expect(evaluate([wrong])).toBe(false);
  expect(evaluate([good, wrong])).toBe(true);
  expect([[wrong, good], [good, stronger], [stronger, good]].map(evaluate)).toEqual([true, true, true]);
});
