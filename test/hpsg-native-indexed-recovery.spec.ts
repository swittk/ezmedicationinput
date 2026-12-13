import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { emptySynsem, lexicalSign, type HpsgPhraseRule } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";
function run(count: number, mode: "none" | "unrelated" | "demanded") {
  const tokens = tokenize("head body gap ".repeat(count));
  type Context = {tokens: typeof tokens};
  const created: number[] = [], selected: number[] = [];
  const rule: HpsgPhraseRule<Context> = {
    id: "pair", left: "method-sign", right: "event-modifier-sign",
    outside: () => () => false,
    combine(_ctx, left, right) {
      created.push(left.span.start);
      return lexicalSign({ type: "dose-sign", tokens: [left.tokens[0], right.tokens[0]], rule: "pair",
        synsem: { ...emptySynsem(), head: { dose: {value: 2, unit: "tab"} } } });
    }
  };
  const request: HpsgPhraseRule<Context> = {
    id: "exact", left: "method-sign", right: "dose-sign",
    selectedDaughters(_ctx, left) {
      const start = mode === "demanded" ? (count - 1) * 3 - left.span.start : left.span.start;
      return [{start, end: start + (mode === "demanded" ? 2 : 3)}];
    },
    combine(_ctx, left, right) {
      if (right.type === "dose-sign") selected.push(left.span.start);
      return undefined;
    }
  };
  const result = parseHpsgChart({tokens},{
    lexicalRules: [{ id: "leaves", type: "sign", match(context, index) {
      return index % 3 === 2 ? [] : [lexicalSign({type: index % 3 === 0 ? "method-sign" : "event-modifier-sign",
        tokens: [context.tokens[index]], rule: "leaf", synsem: emptySynsem()})];
    }}],
    phraseRules: mode === "none" ? [rule] : [rule, request]
  }, {bestOnly: true}, {rule, apply() {}, resolve: () => false}, true);
  return {created, selected, best: result.best?.synsem};
}

it("releases each held interval once and honors exact live daughter demand", () => {
  for (const n of [1, 2, 4, 8, 16, 32, 64]) {
    const chronological = Array.from({length: n}, (_, i) => i * 3);
    const ordinary = run(n, "none");
    const unrelated = run(n, "unrelated");
    const demanded = run(n, "demanded");
    expect(ordinary.created).toEqual(chronological);
    expect(unrelated.created).toEqual(chronological);
    expect(unrelated.selected).toEqual([]);
    expect(demanded.created).toEqual(chronological.slice().reverse());
    expect(demanded.selected).toEqual(chronological);
    expect(demanded.best?.head.dose).toEqual({ value: 2, unit: "tab" });
  }
});
