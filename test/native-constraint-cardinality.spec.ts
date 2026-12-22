import { originalRankReceipt } from "./helpers/original-rank-receipt";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { AdviceRelation } from "../src/types";
import { compareAgendaOrder, type SignAgendaOrder } from "../src/hpsg/agenda-order";
import { constraintForest, type ForestDeductions } from "../src/hpsg/constraint-forest";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { lexicalSign, type HpsgSign } from "../src/hpsg/signature";
import { utterancePhraseRule } from "../src/hpsg/utterance";

// Every position has a simple dose and an alternative consuming the next
// position. A tiling can own either just its doses or the intervening text.
function family(n: number, extent: "doses" | "whole" | "external", reverse = false, fractional = false) {
  const source = Array(n).fill("dose").join(" then ");
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({ sourceText: (a: number, b: number) => source.slice(a, b) } as HpsgClauseContext["deps"])
  };
  const rule = utterancePhraseRule();
  const native: HpsgSign[] = [];
  const increment = rule.restricted!.ranking!.scoreIncrement;
  const score = (width: number) => fractional ? width * 0.125 + 0.1 : width + (width - 1) * increment;
  for (let i = 0; i < tokens.length; i++) {
    const sourceRange = { start: tokens[i].sourceStart, end: tokens[i].sourceEnd };
    if (i % 2) {
      native.push(lexicalSign({ type: "connector-sign", rule: "sequence", tokens: [tokens[i]], score: score(1),
        synsem: { head: {}, valence: {}, cont: { instructionRelationMarkers: [{ kind: AdviceRelation.Then, sourceRange }] } } }));
      continue;
    }
    for (const width of [1, 3]) {
      if (i + width > tokens.length) continue;
      const part = tokens.slice(i, i + width);
      const doseRanges = extent === "external" ? [{ start: 0, end: source.length }] :
        part.filter(t => !(t.index % 2)).map(t => ({ start: t.sourceStart, end: t.sourceEnd }));
      const amount = lexicalSign({ type: "dose-sign", rule: "amount", tokens: part, score: score(width),
        synsem: { head: { dose: { value: width, unit: "tab" } }, valence: { prn: { enabled: true } }, cont: {} } });
      // A discontinuous or external source is an input to the forest.
      // The bare lexical constructor itself always owns the full interval.
      const synsem = { ...amount.synsem, valence: { ...amount.synsem.valence, temporal: { doseRanges } } };
      native.push(extent === "whole" ? amount : { ...amount, synsem, fs: signFeatureStructure(amount.type, synsem) });
    }
  }
  if (reverse) native.reverse();
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (const [index, sign] of native.entries()) {
    const created = { kind: "lexical" as const, index };
    orders.set(sign, { created, first: created });
  }
  expect(rule.restricted!.ranking!.memberFeatures(context, native)).toBe(12);
  const deductions: ForestDeductions<HpsgClauseContext> = new Map();
  return function query(count?: number) {
    const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] },
      new Set([rule]), native, tokens.length, (_, __, ___, value, evidence, other) =>
        value - other.score || other.evidence.length - evidence, orders, true, undefined, undefined, undefined,
      count === undefined ? undefined : originalRankReceipt(rule, native, { features: Infinity, ownedSource: Infinity,
        memberCount: (start, end) => count && !start && end === tokens.length ? count : undefined }), deductions);
    function read() {
      const complete: HpsgSign[] = [];
      forest.selectComplete(sign => complete.push(sign), () => false);
      for (let i = 1; i < complete.length; i++)
        expect(compareAgendaOrder(orders.get(complete[i - 1])!.created, orders.get(complete[i])!.created)).toBeLessThanOrEqual(0);
      forest.all();
      const entry = (s: HpsgSign) => ({ span: s.span, score: s.score, evidence: s.evidence, order: orders.get(s),
        synsem: s.synsem, consumed: s.consumedTokenIndices });
      return { complete: complete.map(entry), rows: forest.output.map(entry) };
    }
    return { stats: forest.stats, read };
  };
}

it("keeps one structural transition per visible pair, including source width and pending owner", () => {
  for (const extent of ["doses", "external", "whole"] as const) {
    const stats = family(16, extent)().stats;
    const counted = family(16, extent)(0).stats;
    if (extent === "whole") expect(stats.filteringPairs).toBe(counted.filteringPairs);
    else {
      expect(stats.filteringPairs).toBeLessThanOrEqual(1037);
      expect(stats.filteringPairs * 4).toBeLessThan(counted.filteringPairs);
    }
  }
});

it("preserves original complete and fragment delivery when an observer enters and leaves", () => {
  for (const reverse of [false, true]) for (const fractional of [false, true]) {
    const query = family(6, "doses", reverse, fractional);
    const packed = query().read();
    expect(packed.complete.length).toBeGreaterThan(1);
    // Zero installs a reader which never constrains any span. A count
    // at the goal alone must distinguish interior counts all the way down.
    expect(query(0).read()).toEqual(packed);
    const exact = query(6).read().complete;
    const shorter = query(5).read().complete;
    expect(exact.length).toBeGreaterThan(0);
    expect(shorter.length).toBeGreaterThan(0);
    for (const row of exact) expect(row.synsem.cont.utterance?.members).toHaveLength(6);
    for (const row of shorter) expect(row.synsem.cont.utterance?.members).toHaveLength(5);
    expect(query().read()).toEqual(packed);
  }
});
