import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { parseHpsgChart } from "../src/hpsg/chart";
import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
import { lexicalSign, type HpsgActiveConstraint, type HpsgGrammar, type HpsgNativePhraseRule,
  type HpsgRestrictedProduction, type HpsgSign } from "../src/hpsg/signature";

it("installs two unrelated constructions through phraseRules alone and retains each original output owner", () => {
  const context = { tokens: tokenize("one two three") };
  type Rule = HpsgNativePhraseRule<typeof context>;
  const values = [1, 2, 4], op = {};
  const sign = (start: number, end: number, value: number, rule: string, type: HpsgSign["type"]) =>
    lexicalSign({ type, rule, tokens: context.tokens.slice(start, end), score: 5,
      synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
  const ownerA = { key: "A" }, ownerB = { key: "B" }, wrong = { key: "A" };
  const output: HpsgRestrictedProduction<typeof context> = {
    classify: () => undefined, compose: () => undefined, project: () => undefined
  };
  const family = (id: string, l: number, r: number, out: number, owner: HpsgActiveConstraint): Rule => ({
    id, admission: "join",
    daughterPorts: () => ({ left: s => s, right: s => s }),
    daughterKeys: [{ left: s => s.synsem.head.dose?.value === l, right: s => s.synsem.head.dose?.value === r }],
    daughterRelation: () => ({ left: s => s.span.end, right: s => s.span.start, admits: (a, b) => a === b }),
    restricted: { classify: () => undefined, compose: () => owner,
      resultPort: { production: output, currentOperation: op,
        state: (_c, receipt) => receipt === owner ? owner : undefined,
        current: (_c, receipt) => receipt === owner ? owner : undefined } },
    combine(_c, left, right) { return sign(left.span.start, right.span.end, out, id, "clause-sign"); }
  });
  const first = family("test.received-one-two", 1, 2, 3, ownerA);
  const second = family("test.received-three-four", 3, 4, 7, ownerB);
  const grammar: HpsgGrammar<typeof context> = { lexicalRules: [{ id: "numbers", type: "dose-sign",
    match: (_context, i) => i < values.length ? [sign(i, i + 1, values[i], "numbers", "dose-sign")] : [] }],
    phraseRules: [first] };
  const results = () => parseHpsgChart(context, grammar).signs.filter(s => s.span.start === 0 && s.span.end === 3)
    .map(s => s.synsem.head.dose?.value);
  expect(results()).not.toContain(7);
  grammar.phraseRules.push(second);
  expect(results()).toContain(7);
  const observer: Rule = { ...first, id: "test.observe-published-owner", restricted: output,
    currentQuery: () => ({ operation: op, native: () => null, classify: value => value as HpsgActiveConstraint,
      transfer: () => undefined, compose: () => undefined, project: (_p, active) => active }) };
  const plan = compileDaughterPlan(observer, context);
  for (const [source, proper] of [[first, ownerA], [second, ownerB]] as const) {
    expect(plan.constraint!.project!(source.restricted!, proper, 0, 3)).toBe(proper);
    const requested = compileDaughterPlan(source, context).constraint!.publishedCurrent!;
    expect(requested(op, proper)).toBe(proper);
    expect(requested({}, proper)).toBeUndefined();
    // Same key and span from a different installation is not this output.
    expect(plan.constraint!.project!(source.restricted!, wrong, 0, 3)).toBeUndefined();
    expect(requested(op, wrong)).toBeUndefined();
  }
});
