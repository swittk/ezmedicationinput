import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgChartContext, type HpsgChartProvisional, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { lexicalSign, type HpsgMotherAcceptance, type HpsgPhraseRule, type HpsgSign,
  type HpsgSynsem } from "../src/hpsg/signature";
import { FhirPeriodUnit } from "../src/types";
import { tokenize } from "../src/parser";

it("invalidates a refused native scope witness through its original chart source publication", () => {
  const tokens = tokenize("one tablet every day");
  const context: HpsgChartContext = { tokens };
  const range = (start: number, end: number) => ({
    start: tokens[start].sourceStart, end: tokens[end - 1].sourceEnd
  });
  const body = lexicalSign({ type: "dose-sign", rule: "test.scope-body", tokens: tokens.slice(0, 2), score: 4,
    synsem: { head: { dose: { value: 1, unit: "tab" } }, valence: {}, cont: {} } });
  const modifier = lexicalSign({ type: "schedule-sign", rule: "test.scope-modifier", tokens: tokens.slice(2), score: 6,
    synsem: { head: { schedule: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
      sourceRanges: [range(2, 4)] } }, valence: {}, cont: {} } });
  function scoped(left: HpsgSign, right: HpsgSign): HpsgSign {
    const member: HpsgSynsem = {
      head: { dose: left.synsem.head.dose, schedule: right.synsem.head.schedule },
      valence: {}, cont: {}
    };
    return lexicalSign({ type: "utterance-phrase", rule: "test.actual-scoped-product", tokens,
      score: left.score + right.score,
      synsem: { head: {}, valence: {}, cont: { utterance: {
        members: [{ synsem: member, sourceRange: range(0, 4), phase: 0 }], links: []
      } } } });
  }
  // A rank receipt supplies a possible closed meaning. Its source does not
  // own that witness until the actual scope production has completed.
  const witness = scoped(body, modifier), ownership = { owned: false };
  const ownsCalls: { sign: HpsgSign; owned: boolean; observed: boolean }[] = [];
  const publicationReads: boolean[] = [];
  let publishing = false, produced: HpsgSign | undefined;
  let compositions = 0, constructions = 0;
  const classifications = new Map<HpsgSign, number>();

  const rule: HpsgPhraseRule<HpsgChartContext> = {
    id: "test.retained-native-scope", admission: "exhaustive", immutableDaughters: true,
    left: "dose-sign", right: "schedule-sign",
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: {
        memberFeatures(_context, _native, retain) { retain?.(() => true); return 1; },
        memberCount: () => 1,
        // This finite one-dose/one-schedule grammar has a conservative
        // feature bound; the original rank receipt supplies the exact cap.
        featureBound: () => 16, scoreIncrement: 0, evidenceIncrement: 0
      },
      classify(_context, sign) {
        classifications.set(sign, (classifications.get(sign) ?? 0) + 1);
        return sign === body ? { key: "body" } : sign === modifier ? { key: "scope" } : undefined;
      },
      daughterRoles: active => ({ left: active.key === "body" ? 1 : 0, right: active.key === "scope" ? 1 : 0 }),
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose(_context, left, right) {
        compositions++;
        return left.key === "body" && right.key === "scope" ? { key: "closed" } : undefined;
      }
    },
    combine(_context, left, right, accept) {
      expect(left).toBe(body);
      expect(right).toBe(modifier);
      constructions++;
      const next = scoped(left, right);
      // The refused scoped witness has already read this real source through
      // the chart observer before any producing operation can publish it.
      expect(ownsCalls).toContainEqual({ sign: witness, owned: false, observed: true });
      const callsBeforePublication = ownsCalls.length;
      const before = ownership.owned;
      ownership.owned = true;
      publishing = true;
      try {
        expect(context.writeLiveProperty).toBeTypeOf("function");
        context.writeLiveProperty!(ownership, "owned", before, true);
      } finally { publishing = false; }
      // The publication runs the retained getter, without calling owns again
      // or replacing the observer with a test callback.
      expect(ownsCalls).toHaveLength(callsBeforePublication);
      expect(publicationReads).toContain(true);
      if (accept && !accept(next.type, 0, 4, next.synsem,
          next.consumedTokenIndices.length, next.score, next.evidence.length)) return;
      produced = next;
      return next;
    }
  };
  const receipt: HpsgChartProvisional = {
    signs: [body], fixedRankProducer: rule.id, rankBasis: [witness],
    scopeBodyStart: 0, scopeEnd: 4, scopeWitnesses: [modifier], boundsOnly: true,
    discard() { throw new Error("This control must retain its original scope receipt"); }
  };
  const admits = (start: number, end: number) => end <= 2 || start >= 2 || start === 0 && end === 4;
  const scope = {
    provisional: receipt, admits, admitsStaged: admits,
    owns(sign: HpsgSign, observe?: HpsgMotherAcceptance["observeLive"]) {
      if (sign.span.start !== 0 || sign.span.end !== 4 ||
          sign.synsem.cont.utterance?.members.length !== 1) return false;
      const member = sign.synsem.cont.utterance.members[0].synsem;
      if (member.head.dose?.value !== 1 || member.head.schedule?.periodUnit !== FhirPeriodUnit.Day) return false;
      const read = () => {
        if (publishing) publicationReads.push(ownership.owned);
        return ownership.owned;
      };
      observe?.(read, ownership, "owned");
      ownsCalls.push({ sign, owned: ownership.owned, observed: !!observe });
      return ownership.owned;
    }
  };
  receipt.rankReceiptOwner = scope;
  const closure: HpsgLexicalClosure<HpsgChartContext> = {
    rule, apply() {}, adjacentSpans: () => true, stagedDirectiveDomains: () => scope
  };
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.scope-sources", type: "sign",
      match: (_context, at) => at === 0 ? [body] : at === 2 ? [modifier] : [] }],
    phraseRules: [rule]
  }, { bestOnly: true }, closure, true);

  expect(produced).toBeDefined();
  expect(result.best).toBe(produced);
  expect(result.best).not.toBe(witness);
  expect(scope.owns(result.best!)).toBe(true);
  expect(publicationReads.length).toBeGreaterThan(0);
  expect([classifications.get(body), classifications.get(modifier)]).toEqual([1, 1]);
  expect(classifications.size).toBe(2);
  expect([compositions, constructions]).toEqual([1, 1]);
});
