import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgChartContext, type HpsgChartProvisional,
  type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgActiveConstraint, type HpsgPhraseRule,
  type HpsgMotherAcceptance, type HpsgSign, type HpsgSynsem } from "../src/hpsg/signature";
import type { HpsgUtteranceMember } from "../src/hpsg/utterance-model";
import { FhirPeriodUnit } from "../src/types";
import { tokenize } from "../src/parser";

type Tokens = ReturnType<typeof tokenize>;
type Cell = HpsgActiveConstraint & { members: number };
const range = (tokens: Tokens, start: number, end: number) => ({
  start: tokens[start].sourceStart, end: tokens[end - 1].sourceEnd
});
function dose(tokens: Tokens, start: number, end: number, value: number, score: number): HpsgSign {
  return lexicalSign({ type: "dose-sign", rule: "test.receipt-dose", tokens: tokens.slice(start, end), score,
    synsem: { head: { dose: { value, unit: "tab" } },
      valence: { temporal: { doseRanges: [range(tokens, start, end)] } }, cont: {} } });
}
function schedule(tokens: Tokens, start: number, end: number): HpsgSign {
  return lexicalSign({ type: "schedule-sign", rule: "test.receipt-time", tokens: tokens.slice(start, end), score: 5,
    synsem: { head: { schedule: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
      sourceRanges: [range(tokens, start, end)] } }, valence: {}, cont: {} } });
}
const member = (tokens: Tokens, sign: HpsgSign): HpsgUtteranceMember => ({
  synsem: sign.synsem, sourceRange: range(tokens, sign.span.start, sign.span.end), phase: 0
});
function joined(tokens: Tokens, left: HpsgSign, right: HpsgSign,
  members: HpsgUtteranceMember[]): HpsgSign {
  const result = lexicalSign({ type: "utterance-phrase", rule: "test.receipt-product",
    tokens: tokens.slice(left.span.start, right.span.end), score: left.score + right.score,
    synsem: { head: {}, valence: {}, cont: { utterance: { members, links: [] } } } });
  return { ...result, evidence: [...left.evidence, ...right.evidence, ...result.evidence] };
}
function attached(tokens: Tokens, left: HpsgSign, right: HpsgSign): HpsgSign {
  const synsem: HpsgSynsem = { head: { dose: left.synsem.head.dose, schedule: right.synsem.head.schedule },
    valence: left.synsem.valence, cont: {} };
  return joined(tokens, left, right, [{ synsem,
    sourceRange: range(tokens, left.span.start, right.span.end), phase: 0 }]);
}

it("resumes a counted proposal in the same chart selection after its original receipt publishes release", () => {
  const tokens = tokenize("one or two daily"), context: HpsgChartContext = { tokens };
  // The stronger attached reading has the earlier original birth. The
  // provisional independent-member count initially admits only the list.
  const merged = dose(tokens, 0, 3, 1, 6), listed = dose(tokens, 0, 3, 2, 5);
  const incumbent = dose(tokens, 0, 4, 99, 0), time = schedule(tokens, 3, 4);
  const native = [merged, listed, incumbent, time];
  const classified = new Map<HpsgSign, number>();
  const calls = { rankProbe: 0, rank: 0, compose: 0, listed: 0, merged: 0, product: 0 };
  const events: string[] = [];
  let listedResult: HpsgSign | undefined, mergedResult: HpsgSign | undefined;
  const rule: HpsgPhraseRule<HpsgChartContext> = {
    id: "test.original-counted-receipt", admission: "exhaustive", immutableDaughters: true,
    left: "dose-sign", right: "schedule-sign",
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: {
        memberFeatures(_context, _input, retain) {
          // Chart probes eligibility before the original forest captures its
          // proof. Neither phase may fold again after this source releases.
          expect(scope.provisional).toBe(receipt);
          if (retain) { calls.rank++; retain(() => true); }
          else calls.rankProbe++;
          return 8;
        },
        memberCount: active => (active as Cell).members, featureBound: () => 8,
        scoreIncrement: 0, evidenceIncrement: 1
      },
      classify(_context, sign): Cell | undefined {
        classified.set(sign, (classified.get(sign) ?? 0) + 1);
        return sign === merged ? { key: "merged", members: 1 }
          : sign === listed ? { key: "listed", members: 1 }
          : sign === time ? { key: "time", members: 1 } : undefined;
      },
      daughterRoles: active => ({ left: active.key === "merged" || active.key === "listed" ? 1 : 0,
        right: active.key === "time" ? 1 : 0 }),
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose(_context, left, right): Cell | undefined {
        calls.compose++;
        return right.key !== "time" ? undefined : left.key === "merged" ? { key: "attached", members: 1 }
          : left.key === "listed" ? { key: "independent", members: 2 } : undefined;
      }
    },
    combine(_context, left, right, accept) {
      expect(right).toBe(time);
      let result: HpsgSign;
      if (left === listed) {
        calls.listed++;
        result = listedResult = joined(tokens, left, right, [member(tokens, left), member(tokens, right)]);
        expect(calls.compose).toBe(2);
        expect(calls.merged).toBe(0);
        expect([calls.rankProbe, calls.rank]).toEqual([1, 1]);
        expect(native.map(sign => classified.get(sign))).toEqual([1, 1, 1, 1]);
        expect(scope.provisional).toBe(receipt);
        // The actual producing operation releases its original receipt.
        // No caller reopens a forest or replaces an observation callback.
        events.push("listed");
        receipt.discard();
      } else {
        expect(left).toBe(merged);
        calls.merged++;
        expect(events).toEqual(["listed", "published"]);
        expect(scope.provisional).toBeUndefined();
        result = mergedResult = attached(tokens, left, right);
        events.push("merged");
      }
      if (accept && !accept(result.type, 0, 4, result.synsem,
          result.consumedTokenIndices.length, result.score, result.evidence.length)) return;
      return result;
    }
  };
  const receipt: HpsgChartProvisional = {
    signs: [listed, time], fixedRankProducer: rule.id,
    discard() {
      const before = scope.provisional;
      scope.provisional = undefined;
      expect(context.writeLiveProperty).toBeTypeOf("function");
      context.writeLiveProperty!(scope, "provisional", before, undefined);
      events.push("published");
    }
  };
  const scope = {
    provisional: receipt as HpsgChartProvisional | undefined,
    admits: (start: number, end: number) => start >= 0 && start < end && end <= tokens.length,
    admitsStaged: (start: number, end: number) => start >= 0 && start < end && end <= tokens.length,
    owns(root: HpsgSign, observe?: HpsgMotherAcceptance["observeLive"]) {
      if (root.synsem.cont.utterance?.members.length !== 1 ||
          root.synsem.cont.utterance.members[0].synsem.head.dose?.value !== 1) return false;
      observe?.(() => scope.provisional, scope, "provisional");
      return !scope.provisional;
    },
    // The live selection must finish before the caller needs another product
    // checkpoint; this counter detects that otherwise-hidden retry path.
    completeProduct() { calls.product++; return undefined; }
  };
  receipt.rankReceiptOwner = scope;
  const closure: HpsgLexicalClosure<HpsgChartContext> = {
    rule, apply() {}, adjacentSpans: () => true, stagedDirectiveDomains: () => scope
  };
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.counted-receipt-input", type: "sign",
      match: (_context, at) => native.filter(sign => sign.span.start === at) }], phraseRules: [rule]
  }, { bestOnly: true }, closure, true);
  expect(result.best).toBe(mergedResult);
  expect(result.best).not.toBe(listedResult);
  expect(events).toEqual(["listed", "published", "merged"]);
  expect(calls).toEqual({ rankProbe: 1, rank: 1, compose: 2, listed: 1, merged: 1, product: 0 });
  expect(native.map(sign => classified.get(sign))).toEqual([1, 1, 1, 1]);
  expect(classified.size).toBe(native.length);
});

it("wakes the original outside-scope pair when its chart product releases the signed body receipt", () => {
  const tokens = tokenize("earlier dose one daily"), context: HpsgChartContext = { tokens };
  const prefix = dose(tokens, 0, 2, 9, 4), incumbent = dose(tokens, 0, 4, 99, 0);
  const body = dose(tokens, 2, 3, 1, 6), time = schedule(tokens, 3, 4);
  const witness = attached(tokens, body, time), native = [prefix, incumbent, body, time];
  const classified = new Map<HpsgSign, number>();
  const calls = { rankProbe: 0, rank: 0, compose: 0, scoped: 0, full: 0, product: 0 };
  let scopedResult: HpsgSign | undefined, fullResult: HpsgSign | undefined;
  const rule: HpsgPhraseRule<HpsgChartContext> = {
    id: "test.original-signed-body-receipt", admission: "exhaustive", immutableDaughters: true,
    left: "sign", right: "sign",
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: {
        memberFeatures(_context, _input, retain) {
          expect(scope.provisional).toBe(receipt);
          if (retain) { calls.rank++; retain(() => true); }
          else calls.rankProbe++;
          return 8;
        },
        memberCount: active => (active as Cell).members, featureBound: () => 8,
        scoreIncrement: 0, evidenceIncrement: 1
      },
      classify(_context, sign): Cell | undefined {
        classified.set(sign, (classified.get(sign) ?? 0) + 1);
        return sign === prefix ? { key: "prefix", members: 1 }
          : sign === body ? { key: "body", members: 1 }
          : sign === time ? { key: "time", members: 0 } : undefined;
      },
      daughterRoles: active => ({ left: active.key === "body" ? 1 : active.key === "prefix" ? 2 : 0,
        right: active.key === "time" ? 1 : active.key === "scoped" ? 2 : 0 }),
      // This producer can construct a scoped right operand. The exact
      // current cell role is supplied separately by daughterRoles above.
      constructedRoles: () => ({ left: 0, right: 2 }),
      compose(_context, left, right): Cell | undefined {
        calls.compose++;
        return left.key === "body" && right.key === "time" ? { key: "scoped", members: 1 }
          : left.key === "prefix" && right.key === "scoped" ? { key: "full", members: 2 } : undefined;
      }
    },
    combine(_context, left, right, accept) {
      expect(scope.provisional).toBeUndefined();
      let result: HpsgSign;
      if (left === body) {
        expect(right).toBe(time);
        calls.scoped++;
        result = scopedResult = attached(tokens, left, right);
      } else {
        expect(left).toBe(prefix);
        expect(right).toBe(scopedResult);
        calls.full++;
        result = fullResult = joined(tokens, left, right,
          [member(tokens, prefix), ...right.synsem.cont.utterance!.members]);
      }
      if (accept && !accept(result.type, result.span.start, result.span.end, result.synsem,
          result.consumedTokenIndices.length, result.score, result.evidence.length)) return;
      return result;
    }
  };
  const receipt: HpsgChartProvisional = {
    signs: [body], fixedRankProducer: rule.id, rankBasis: [witness], scopeBodyStart: 2,
    scopeEnd: 4, scopeWitnesses: [time], boundsOnly: true,
    discard() {
      const before = scope.provisional;
      scope.provisional = undefined;
      expect(context.writeLiveProperty).toBeTypeOf("function");
      context.writeLiveProperty!(scope, "provisional", before, undefined);
    }
  };
  const scope = {
    provisional: receipt as HpsgChartProvisional | undefined,
    admits: (start: number, end: number) => start >= 0 && start < end && end <= tokens.length,
    admitsStaged: (start: number, end: number) => start >= 0 && start < end && end <= tokens.length,
    owns: (root: HpsgSign) => root.span.start === 0 && root.span.end === 4 &&
      root.synsem.cont.utterance?.members.length === 2,
    completeProduct() {
      calls.product++;
      expect(native.map(sign => classified.get(sign))).toEqual([1, 1, 1, 1]);
      expect(calls.compose).toBe(1);
      expect([calls.scoped, calls.full]).toEqual([0, 0]);
      expect([calls.rankProbe, calls.rank]).toEqual([1, 1]);
      expect(scope.provisional).toBe(receipt);
      receipt.discard();
      return undefined;
    }
  };
  receipt.rankReceiptOwner = scope;
  const closure: HpsgLexicalClosure<HpsgChartContext> = {
    rule, apply() {}, adjacentSpans: () => true, stagedDirectiveDomains: () => scope
  };
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.body-receipt-input", type: "sign",
      match: (_context, at) => native.filter(sign => sign.span.start === at) }], phraseRules: [rule]
  }, { bestOnly: true }, closure, true);
  expect(result.best).toBe(fullResult);
  expect(scopedResult).not.toBe(witness);
  expect(calls).toEqual({ rankProbe: 1, rank: 1, compose: 2, scoped: 1, full: 1, product: 1 });
  expect(native.map(sign => classified.get(sign))).toEqual([1, 1, 1, 1]);
  expect(classified.size).toBe(native.length);
});
