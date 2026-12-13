import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it.each(["owner", "partner"])("retains the best deferred root when a selected %s changes proof", role => {
  for (const laterFirst of [false, true]) {
    const tokens = tokenize("one two three four");
    type Context = { tokens: typeof tokens };
    type Rule = HpsgPhraseRule<Context>;
    const make = (type: HpsgSign["type"], start: number, end: number, name: string, score = 1) =>
      lexicalSign({ type, rule: "test.seed", tokens: tokens.slice(start, end), score,
        synsem: { head: {}, valence: { site: { text: name, source: "text" } }, cont: {} } });
    const fixed = make("connector-sign", 0, 1, "fixed");
    const first = make("site-sign", 1, 4, "a"), later = make("site-sign", 1, 4, "b");
    const replacement = make("site-sign", 1, 4, "a", 5);
    const x = make("method-sign", 1, 2, "x"), y = make("event-modifier-sign", 1, 3, "y");
    const u = make("dose-sign", 2, 3, "u"), v = make("instruction-sign", 3, 4, "v");
    const head = make("event-head-sign", 1, 3, "head");
    const best = make("clause-sign", 0, 4, "best", 12), other = make("clause-sign", 0, 4, "other", 6);
    // The first binding is nominated before the second proof is queued.
    // Only the latter can still produce the highest ranked root once
    // the selected upgrade has displaced the first lexical sign.
    const rows = [[fixed], laterFirst ? [first, y, x] : [first, x, y], [u], [v]];
    const derive = (a: HpsgSign, b: HpsgSign, result: HpsgSign): Rule => ({
      admission: "exhaustive", id: "form-" + a.type, left: a.type, right: b.type,
      combine: () => result
    });
    const low = {}, high = {}, partner = {};
    const relation = () => ({ left: () => 1, right: () => 1, admits: () => true });
    const upgrade: Rule = {
      admission: "selected", id: "upgrade", left: head.type, right: v.type,
      daughterPorts: () => ({ left: () => low, right: () => partner }),
      selectedDaughters: () => [v.span], daughterRelation: relation, combine: () => replacement
    };
    const owner = role === "owner";
    const term = (s: HpsgSign) => s.score === 5 ? high : low;
    const visits: HpsgSign[] = [];
    const read: Rule = {
      admission: "selected", id: "read", left: owner ? first.type : fixed.type,
      right: owner ? fixed.type : first.type, selectedDaughters: () => [owner ? fixed.span : first.span],
      daughterRelation: relation,
      daughterPorts: () => owner ? { left: term, right: () => partner } : { left: () => partner, right: term },
      combine(_, left, right, accept) {
        const source = owner ? left : right;
        const result = source.score === 5 ? other : best;
        if (!accept!(result.type, 0, 4, result.synsem, 4, result.score, result.evidence.length)) return;
        visits.push(source);
        return result;
      }
    };
    const closure: HpsgLexicalClosure<Context> = {
      rule: read, apply() {}, resolve: () => undefined,
      directiveDomains: () => ({ admits: () => true, admitsMother: () => false, owns: () => false })
    };
    const selected = parseHpsgChart({ tokens }, {
      lexicalRules: [{ id: "seed", type: "sign", match: (_, i) => rows[i] }],
      phraseRules: [read, derive(x, u, head), derive(y, v, later), upgrade]
    }, { bestOnly: true }, closure, true);
    expect(selected.best).toBe(best);
    expect(visits).toHaveLength(2);
    expect(visits).toContain(later);
    expect(visits).toContain(replacement);
  }
});
