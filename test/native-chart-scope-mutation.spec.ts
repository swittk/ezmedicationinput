import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgChartContext, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgMotherAcceptance, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it("wakes the original staged pair after its chart scope publishes a wider product domain", () => {
  const tokens = tokenize("left phrase right phrase");
  const context: HpsgChartContext = { tokens };
  const make = (start: number, end: number, value: number, score: number, rule: string) => lexicalSign({
    type: "dose-sign", tokens: tokens.slice(start, end), score, rule,
    synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} }
  });
  const left = make(0, 2, 1, 4, "left"), right = make(2, 4, 2, 6, "right");
  // A closed native alternative makes the first chart checkpoint rank the
  // restricted forest instead of skipping directly to the local product.
  const incumbent = make(0, 4, 99, 1, "weak-native-root");
  const winner = make(0, 4, 3, 10, "joined-root");
  const native = [left, incumbent, right];
  const classifications = new Map<HpsgSign, number>();
  const admission = { separated: true };
  const events: string[] = [];
  let observedForestRefusals = 0, productCalls = 0, bodies = 0, compositions = 0;

  const rule: HpsgPhraseRule<HpsgChartContext> = {
    id: "test.original-chart-scope", admission: "exhaustive", immutableDaughters: true,
    left: "dose-sign", right: "dose-sign",
    restricted: {
      nativeConstraintEdges: () => true,
      stableDaughters: () => true,
      ranking: {
        memberFeatures(_context, _source, retain) { retain?.(() => true); return 1; },
        memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0
      },
      classify(_context, sign) {
        classifications.set(sign, (classifications.get(sign) ?? 0) + 1);
        return sign === left ? { key: "left" } : sign === right ? { key: "right" } : undefined;
      },
      daughterRoles: term => ({ left: term.key === "left" ? 1 : 0, right: term.key === "right" ? 1 : 0 }),
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose(_context, a, b) {
        compositions++;
        expect(admission.separated).toBe(false);
        expect(events).toContain("published");
        return a.key === "left" && b.key === "right" ? { key: "root" } : undefined;
      }
    },
    combine(_context, a, b, accept) {
      expect(a).toBe(left);
      expect(b).toBe(right);
      expect(admission.separated).toBe(false);
      if (accept && !accept(winner.type, 0, tokens.length, winner.synsem,
          winner.consumedTokenIndices.length, winner.score, winner.evidence.length)) return;
      bodies++;
      events.push("constructed");
      return winner;
    }
  };
  const admits = (start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]) => {
    if (end - start <= 2) return true;
    // This is the original scope field, read through the real chart-supplied
    // observer. Neither the observer nor currentPair is replaced by the test.
    observe?.(() => admission.separated, admission, "separated");
    if (admission.separated && observe && classifications.size === native.length)
      observedForestRefusals++;
    return !admission.separated;
  };
  const scope = {
    admits, admitsStaged: admits, owns: (root: HpsgSign) => root === winner,
    completeProduct() {
      productCalls++;
      // The actual forest has already classified every original source and
      // refused the complete pair. No construction can precede publication.
      expect(native.map(sign => classifications.get(sign))).toEqual([1, 1, 1]);
      expect(observedForestRefusals).toBeGreaterThan(0);
      expect([compositions, bodies]).toEqual([0, 0]);
      const before = admission.separated;
      admission.separated = false;
      events.push("published");
      expect(context.writeLiveProperty).toBeTypeOf("function");
      context.writeLiveProperty!(admission, "separated", before, false);
      // This local product has no owned closed alternative; the original
      // staged pair must finish under the domain that was just opened.
      return undefined;
    }
  };
  const closure: HpsgLexicalClosure<HpsgChartContext> = {
    rule, apply() {}, adjacentSpans: () => true,
    stagedDirectiveDomains: () => scope
  };
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.scope-lexicon", type: "dose-sign",
      match: (_context, at) => native.filter(sign => sign.span.start === at) }],
    phraseRules: [rule]
  }, { bestOnly: true }, closure, true);

  expect(result.best).toBe(winner);
  expect(result.best?.score).toBe(10);
  expect(productCalls).toBe(1);
  expect([compositions, bodies]).toEqual([1, 1]);
  expect(events).toEqual(["published", "constructed"]);
  expect(native.map(sign => classifications.get(sign))).toEqual([1, 1, 1]);
  expect(classifications.size).toBe(native.length);
  expect(scope.admitsStaged).toBe(admits);
});
