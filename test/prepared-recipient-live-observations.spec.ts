import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { sole } from "../src/hpsg/procedure-sequence-domains";
import { tokenize } from "../src/parser";

it("renews a signed grant from the original sole selector on a captured raw chart row", () => {
  const tokens = tokenize("one two three four");
  type Context = { tokens: typeof tokens };
  type Rule = HpsgPhraseRule<Context>;
  const make = (type: HpsgSign["type"], start: number, end: number, score: number, value = start + 1) =>
    lexicalSign({ type, tokens: tokens.slice(start, end), rule: "test.original-source", score,
      synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
  const initialLeft = make("site-sign", 0, 2, 1), initialRight = make("connector-sign", 2, 4, 1);
  const left = make(initialLeft.type, 0, 2, 2), right = make(initialRight.type, 2, 4, 2);
  const rows = [[initialLeft, make("dose-sign", 0, 1, 1)], [make("method-sign", 1, 2, 1)],
    [initialRight, make("event-modifier-sign", 2, 3, 1)], [make("instruction-sign", 3, 4, 1)]];
  const replace = (at: number, result: HpsgSign): Rule => ({
    id: "test.replace-original-" + at, admission: "exhaustive", left: rows[at][1].type, right: rows[at + 1][0].type,
    combine: () => result
  });
  const marker = make("clause-sign", 0, 4, 10, 19), success = make("clause-sign", 0, 4, 100, 99);
  const a = {}, b = {}, p = {}, q = {};
  let starts!: readonly (readonly { sign?: HpsgSign }[] | undefined)[];
  const reads: (HpsgSign | undefined)[] = [];
  const read: Rule = {
    id: "test.original-selector-reader", admission: "join", left: left.type, right: right.type,
    daughterPorts: () => ({ left: () => a, right: () => b }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_context, l, r, accept) {
      expect(l).toBe(left); expect(r).toBe(right);
      expect(accept?.observeLive).toBeTypeOf("function");
      const selected = sole(starts[0], value => value === marker, accept?.observeLive);
      reads.push(selected);
      return selected ? success : undefined;
    }
  };
  const write: Rule = {
    id: "test.original-selector-publisher", admission: "join", left: left.type, right: right.type,
    daughterPorts: () => ({ left: () => a, right: () => b }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_context, l, r) { expect(l).toBe(left); expect(r).toBe(right); return marker; }
  };
  const closure: HpsgLexicalClosure<Context> = {
    rule: read, apply() {}, resolve: () => undefined,
    lexicalRoot(_context, inventory) { starts = inventory; return undefined; },
    daughterFactors() {
      return {
        dependencies: [p, q],
        project: value => value.type === left.type ? { left: p } : value.type === right.type ? { right: q } : undefined,
        unmet(_root, visit) { visit(p); visit(q); }
      };
    }
  };
  const result = parseHpsgChart({ tokens }, {
    lexicalRules: [{ id: "test.original-inputs", type: "sign",
      match: (_context, at) => rows[at] }],
    phraseRules: [read, write, replace(0, left), replace(2, right)]
  }, { bestOnly: true }, closure, true);
  expect(reads[0]).toBeUndefined();
  expect(reads).toContain(marker);
  expect(result.best).toBe(success);
  expect(starts[0]!.some(entry => entry.sign === marker)).toBe(true);
});
