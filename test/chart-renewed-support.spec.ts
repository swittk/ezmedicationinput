import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it.each(["interval", "outside", "signed", "unrelated"])(
  "preserves a later proof across withdrawal with %s demand", mode => {
    for (const turnBeforeWithdrawal of [false, true]) {
      const tokens = tokenize("one two three four");
      type Context = { tokens: typeof tokens };
      type Rule = HpsgPhraseRule<Context>;
      const make = (type: HpsgSign["type"], start: number, end: number, value: number, score = 1) =>
        lexicalSign({ type, tokens: tokens.slice(start, end), rule: "test.seed", score,
          synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
      const first = make("site-sign", 0, 3, 1), later = make("site-sign", 0, 3, 2);
      const preferred = make("site-sign", 0, 3, 1, 5), right = make("connector-sign", 3, 4, 3);
      const x = make("method-sign", 0, 1, 4), y = make("event-modifier-sign", 0, 2, 5);
      const u = make("dose-sign", 1, 2, 6), v = make("instruction-sign", 2, 3, 7);
      const head = make("event-head-sign", 0, 2, 8);
      // The first request precedes both derived signs. The right partner
      // sees the later proof in the queue while the first is still live.
      // Swapping the two lexical seeds changes whether the later proof
      // has taken its own turn when the selected head withdraws the first.
      const rows = [turnBeforeWithdrawal ? [first, y, x] : [first, x, y], [u], [v], [right]];
      const derive = (a: HpsgSign, b: HpsgSign, result: HpsgSign): Rule => ({
        admission: "exhaustive", id: "derive-" + a.type, left: a.type, right: b.type,
        combine: (_, l, r) => l === a && r === b ? result : undefined
      });
      const low = {}, high = {}, partner = {}, gate = {};
      const relation = () => ({ left: () => 1, right: () => 1, admits: () => true });
      const upgrade: Rule = {
        admission: "selected", id: "replace", left: head.type, right: v.type,
        daughterPorts: () => ({ left: () => low, right: () => partner }), daughterRelation: relation,
        selectedDaughters: () => [v.span], combine: () => preferred
      };
      const visits: HpsgSign[] = [];
      const reader: Rule = {
        admission: "join", id: "consume", left: first.type, right: right.type,
        daughterPorts: () => ({ left: s => s.score > 1 ? high : low, right: () => partner }),
        daughterRelation: relation, outside: () => mode === "outside" ? () => false : undefined,
        combine(_, left) { visits.push(left); return undefined; }
      };
      const closure: HpsgLexicalClosure<Context> = { rule: reader, apply() {}, resolve: () => undefined };
      if (mode === "interval") closure.directiveDomains = () => ({
        admits: (start, end) => end - start < tokens.length, owns: () => false
      });
      if (mode === "signed" || mode === "unrelated") closure.daughterFactors = () => ({
        dependencies: [gate],
        project: s => mode === "signed" && s.type === first.type ? { left: gate } : undefined,
        unmet(_root, visit) { if (mode === "signed") visit(gate); }
      });
      parseHpsgChart({ tokens }, {
        lexicalRules: [{ id: "seed", type: "sign", match: (_, index) => rows[index] }],
        phraseRules: [reader, derive(x, u, head), derive(y, v, later), upgrade]
      }, { bestOnly: true }, closure, true);
      expect(visits).toHaveLength(2);
      expect(visits).toContain(preferred);
      expect(visits).toContain(mode === "unrelated" ? first : later);
    }
  }
);
