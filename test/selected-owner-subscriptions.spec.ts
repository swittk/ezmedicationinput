import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it("keeps selected owner keys indexed when unrelated mothers replace earlier readings", () => {
  const tokens = tokenize("left right");
  type Context = { tokens: typeof tokens };
  const make = (type: HpsgSign["type"], start: number, end: number, value: number, score = 1) =>
    lexicalSign({ type, tokens: tokens.slice(start, end), rule: "test.seed", score,
      synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const keys = Array.from({ length: n }, () => ({}));
    const index = (s: HpsgSign) => s.synsem.head.dose!.value! - 1;
    const term = (s: HpsgSign) => keys[index(s)];
    const owners = keys.map((_, i) => make("site-sign", 0, 1, i + 1));
    const partners = keys.map((_, i) => make("connector-sign", 1, 2, i + 1));
    // Each successful match displaces a lexical reading of the whole
    // interval. Neither the remaining owners nor their keys change.
    const prior = keys.map((_, i) => make("dose-sign", 0, 2, i + 1));
    const better = keys.map((_, i) => make("dose-sign", 0, 2, i + 1, 3));
    const rows = [owners.concat(prior), partners];
    const matches: number[] = [];
    let comparisons = 0;
    const rule: HpsgPhraseRule<Context> = {
      id: "selected", admission: "selected", left: "site-sign", right: "connector-sign",
      selectedDaughters: () => [{ start: 1, end: 2 }],
      daughterPorts: () => ({ left: term, right: term }),
      daughterRelation: () => ({
        left: term, right: term,
        keys(key, _, emit) { emit(key); },
        admits(a, b) { comparisons++; return a === b; }
      }),
      combine(_, left, right) {
        expect(index(left)).toBe(index(right));
        matches.push(index(left));
        return better[index(left)];
      }
    };
    const { signs } = parseHpsgChart({ tokens }, {
      lexicalRules: [{ id: "seed", type: "sign", match: (_, i) => rows[i] }],
      phraseRules: [rule]
    }, {}, undefined, true);
    expect(matches).toEqual(keys.map((_, i) => i));
    const live = new Set(signs);
    expect(better.every(s => live.has(s))).toBe(true);
    expect(prior.some(s => live.has(s))).toBe(false);
    expect(comparisons).toBeLessThanOrEqual(3 * n);
  }
});
