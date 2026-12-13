import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

function selected(mode: "eager" | "qualified" | "reopen") {
  const tokens = tokenize("left right");
  type Context = { tokens: typeof tokens };
  const make = (start: number, end: number, dose: number, rule: string, score = 1) =>
    lexicalSign({ type: "dose-sign", tokens: tokens.slice(start, end), score, rule,
      synsem: { head: { dose: { value: dose, unit: "tab" } }, valence: {}, cont: {} } });
  const a = make(0, 1, 1, "first"), b = make(1, 2, 2, "second");
  const low = make(0, 2, 3, "ordinary", 1), high = make(0, 2, 4, "owned", 4);
  const offered: string[] = [], materialized: string[] = [];
  const join = (value: typeof low): HpsgPhraseRule<Context> => ({
    admission: "exhaustive" as const,
    id: value.evidence[0].rule,
    combine(_context, left, right, accept) {
      if (left !== a || right !== b) return;
      offered.push(value.evidence[0].rule);
      if (accept && !accept(value.type, 0, 2, value.synsem, 2, value.score, value.evidence.length)) return;
      materialized.push(value.evidence[0].rule);
      return value;
    }
  });
  const rule = join(low);
  const lexicalClosure: HpsgLexicalClosure<Context> = {
    rule,
    apply() {},
    resolve: () => false,
    directiveDomains: () => mode === "eager" ? undefined : ({
      admits: () => true,
      admitsMother: (_type, start, end, synsem) => start !== 0 || end !== 2 || synsem.head.dose?.value !== 3,
      owns: sign => sign === high
    })
  };
  const result = parseHpsgChart({ tokens }, {
    lexicalRules: [{ id: "word", type: "dose-sign", match: (_, start) => [start ? b : a] }],
    phraseRules: mode === "qualified" ? [rule, join(high)] : [rule]
  }, { bestOnly: true }, lexicalClosure, true);
  return { offered, materialized, best: result.best?.evidence[0].rule };
}

it("an owned root defers the incompatible signed mother before it is materialized", () => {
  expect(selected("qualified")).toEqual({
    offered: ["ordinary", "owned"], materialized: ["owned"], best: "owned"
  });
});

it("reopens excluded native work when no root establishes ownership", () => {
  expect(selected("reopen")).toEqual({
    offered: ["ordinary", "ordinary"], materialized: ["ordinary"], best: selected("eager").best
  });
});
