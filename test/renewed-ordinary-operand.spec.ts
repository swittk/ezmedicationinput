import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it.each(["interval", "outside", "signed"])(
  "keeps an earlier left partner when the right proof is replaced under %s demand", mode => {
    const tokens = tokenize("one two three");
    type Context = { tokens: typeof tokens };
    type Rule = HpsgPhraseRule<Context>;
    const make = (type: HpsgSign["type"], start: number, end: number, value: number, score = 1) =>
      lexicalSign({ type, tokens: tokens.slice(start, end), rule: "test.seed", score,
        synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
    const left = make("connector-sign", 0, 1, 1);
    const first = make("site-sign", 1, 3, 2), better = make("site-sign", 1, 3, 2, 5);
    const start = make("method-sign", 1, 2, 3), end = make("dose-sign", 2, 3, 4);
    const result = make("clause-sign", 0, 3, 5, 10);
    // The connector sees the lexical proof first. Only after both
    // visits does the composed proof take over that same binding.
    const rows = [[left], [first, start], [end]];
    const a = {}, b = {}, gate = {};
    const seen: HpsgSign[] = [];
    const read: Rule = {
      id: "read", admission: "join", left: left.type, right: first.type,
      daughterPorts: () => ({ left: () => a, right: () => b }),
      daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
      outside: () => mode === "outside" ? () => false : undefined,
      combine(_context, _left, right) { seen.push(right); return result; }
    };
    const replace: Rule = {
      id: "replace", admission: "exhaustive", left: start.type, right: end.type, combine: () => better
    };
    const closure: HpsgLexicalClosure<Context> = { rule: read, apply() {}, resolve: () => undefined };
    if (mode === "interval") closure.directiveDomains = () => ({
      admits: (i, j) => j - i < tokens.length, owns: () => false
    });
    if (mode === "signed") closure.daughterFactors = () => ({
      dependencies: [gate], project: sign => sign === left ? { left: gate } : undefined,
      unmet(_root, visit) { visit(gate); }
    });
    const parsed = parseHpsgChart({ tokens }, {
      lexicalRules: [{ id: "seed", type: "sign", match: (_, i) => rows[i] }],
      phraseRules: [read, replace]
    }, { bestOnly: true }, closure, true);
    expect(parsed.best).toBe(result);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBe(better);
  }
);
