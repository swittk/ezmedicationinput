import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it.each(["left", "right", "both"])("issues one current pair when %s support opens after both proofs change", arm => {
  const tokens = tokenize("one two three four");
  type Context = { tokens: typeof tokens };
  type Rule = HpsgPhraseRule<Context>;
  const make = (type: HpsgSign["type"], start: number, end: number, score = 1) =>
    lexicalSign({ type, tokens: tokens.slice(start, end), rule: "test.seed", score,
      synsem: { head: { dose: { value: start + 1 } }, valence: {}, cont: {} } });
  const left = make("site-sign", 0, 2), right = make("connector-sign", 2, 4);
  const first = make(left.type, 0, 2, 2), second = make(right.type, 2, 4, 2);
  const rows = [[left, make("dose-sign", 0, 1)], [make("method-sign", 1, 2)],
    [right, make("event-modifier-sign", 2, 3)], [make("instruction-sign", 3, 4)]];
  const replace = (i: number, result: HpsgSign): Rule => ({
    id: "replace-" + i, admission: "exhaustive", left: rows[i][1].type, right: rows[i + 1][0].type,
    combine: () => result
  });
  const a = {}, b = {}, p = {}, q = {};
  const seen: HpsgSign[][] = [];
  const read: Rule = {
    id: "reader", admission: "join", left: left.type, right: right.type,
    daughterPorts: () => ({ left: () => a, right: () => b }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_, l, r) { seen.push([l, r]); return undefined; }
  };
  // Both subscriptions represent the same current daughters. Even an
  // unsuccessful construction must see exactly one activation.
  const closure: HpsgLexicalClosure<Context> = {
    rule: read, apply() {}, resolve: () => undefined,
    daughterFactors: () => ({
      dependencies: [p, q],
      project: sign => arm !== "right" && sign.type === left.type ? { left: p } :
        arm !== "left" && sign.type === right.type ? { right: q } : undefined,
      unmet(_root, visit) { visit(p); visit(q); }
    })
  };
  parseHpsgChart({ tokens }, {
    lexicalRules: [{ id: "seed", type: "sign", match: (_, i) => rows[i] }],
    phraseRules: [read, replace(0, first), replace(2, second)]
  }, { bestOnly: true }, closure, true);
  expect(seen).toHaveLength(1);
  expect(seen[0][0]).toBe(first);
  expect(seen[0][1]).toBe(second);
});
