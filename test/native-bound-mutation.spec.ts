import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { DaughterDemand } from "../src/hpsg/daughter-demand";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

function measured(start: number, end: number, amount: number, score: number, proofs: number) {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  const evidence = Array.from({ length: proofs }, () => ({ rule: "test.native-bound", tokenIndices: [] }));
  let closed = false;
  const reads = { score: 0, evidence: 0 };
  const sign: HpsgSign = { type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem),
    get score() {
      if (closed) throw new Error("Reread an already folded original native score");
      reads.score++;
      return score;
    },
    get evidence() {
      if (closed) throw new Error("Reread already folded original native evidence");
      reads.evidence++;
      return evidence;
    },
    consumedTokenIndices: Array.from({ length: end - start }, (_, index) => start + index) };
  return { sign, reads, seal() { closed = true; } };
}

function fixture(width: number) {
  const original = Array.from({ length: width }, (_, index) =>
    measured(0, 1, index + 1, index ? 11 : 10, index ? 10 - index : 1));
  const tail = measured(1, 2, 100, 3, 2);
  const signs = [...original.map(value => value.sign), tail.sign];
  const gate = {}, witness = {};
  const demand = new DaughterDemand<{ sign: HpsgSign }, string>({
    lexical: [gate, undefined, undefined], project() { return undefined; }
  });
  demand.support(gate, witness);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  let ordinal = 0;
  function born(sign: HpsgSign) {
    const event = { kind: "lexical" as const, index: ordinal++ };
    orders.set(sign, { created: event, first: event });
  }
  signs.forEach(born);
  const calls = { memberFeatures: 0 };
  const rule: HpsgPhraseRule<object> = {
    id: "test.original-native-bound", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: {
        memberFeatures(_context, _input, retain) {
          calls.memberFeatures++;
          retain?.(() => true);
          return 1;
        },
        memberCount: active => active.key === "pair" ? 2 : 1,
        scoreIncrement: 2, evidenceIncrement: 1
      },
      classify: (_context, sign) => ({ key: sign.span.start === 0 ? "head" : "tail" }),
      daughterRoles: active => active.key === "head" ? { left: 1, right: 0 }
        : active.key === "tail" ? { left: 0, right: 1 } : { left: 0, right: 0 },
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose: (_context, left, right) => left.key === "head" && right.key === "tail"
        ? { key: "pair" } : undefined
    },
    combine() { throw new Error("A dominating bound must stop before constructive Work"); }
  };
  const grammar = { lexicalRules: [], phraseRules: [rule] };
  const forest = constraintForest({}, grammar, new Set([rule]), signs, 2, () => 0,
    orders, true, undefined, demand.defer(signs));
  const root = [...forest.prepareBoundary(0, false)].find(node =>
    node.start === 0 && node.end === 2 && !node.nativeChoices)!;
  expect(root).toBeDefined();
  expect(root.edges).toHaveLength(1);
  const left = root.edges[0].left;
  const reader = forest.requestSources([{ node: root }], () => {
    throw new Error("No constructive result should be requested by a bound observation");
  });
  function observe() {
    let upper: { score: number; evidence: number } | undefined;
    forest.selectComplete(() => {
      throw new Error("No result should escape the dominating bound");
    }, value => {
      upper = { score: value.score, evidence: value.evidence };
      return true;
    });
    expect(upper).toBeDefined();
    return upper!;
  }
  expect(observe()).toEqual({ score: 16, evidence: 14 - width });
  expect(left.bound).toEqual({ score: 11, evidence: 11 - width, minimumEvidence: 1, integral: true });
  expect(root.bound).toEqual({ score: 16, evidence: 14 - width, minimumEvidence: 4, integral: true });
  for (const value of [...original, tail]) value.seal();

  function append(score: number, proofs: number) {
    const value = measured(0, 1, 1000 + ordinal, score, proofs);
    born(value.sign);
    signs.push(value.sign);
    demand.publishNative(undefined, value.sign, signs.length - 1);
    forest.nativeChanged(undefined, value.sign);
    return value;
  }
  return { forest, reader, root, left, original, gate, witness, demand, calls, append, observe };
}

// Every row is the actual expected complete-support aggregate after one
// arrival. Lower fractional scores force evidence from all original choices;
// later integer arrivals cannot restore the lost exact-addition proof.
const arrivals = [
  { score: 12, proofs: 8, upper: { score: 12, evidence: 8, minimumEvidence: 1, integral: true } },
  { score: 10.5, proofs: 2, upper: { score: 12, evidence: 1, minimumEvidence: 1, integral: false } },
  { score: 12, proofs: 6, upper: { score: 12, evidence: 1, minimumEvidence: 1, integral: false } },
  { score: 13, proofs: 9, upper: { score: 13, evidence: 1, minimumEvidence: 1, integral: false } },
  { score: 8, proofs: 0, upper: { score: 13, evidence: 0, minimumEvidence: 0, integral: false } },
  { score: 14, proofs: 7, upper: { score: 14, evidence: 0, minimumEvidence: 0, integral: false } },
  { score: 14, proofs: 3, upper: { score: 14, evidence: 0, minimumEvidence: 0, integral: false } },
  { score: 15, proofs: 4, upper: { score: 15, evidence: 0, minimumEvidence: 0, integral: false } }
];

for (const width of [2, 4, 8]) {
  it("extends the original native bound without rereading its prefix at width " + width, () => {
    const f = fixture(width), aggregate = f.left.bound, edge = f.root.edges[0];
    let scoreReads = 0, evidenceReads = 0;
    for (const arrival of arrivals.slice(0, width)) {
      const previousParent = f.root.bound;
      const value = f.append(arrival.score, arrival.proofs);
      f.reader.peek();
      expect(f.left.bound).toBe(aggregate);
      expect(f.left.bound).toEqual(arrival.upper);
      // The original root rank notification has already folded its changed
      // child aggregate, without rereading any native prefix.
      expect(f.root.bound).toEqual({
        score: arrival.upper.score + 5, evidence: arrival.upper.evidence + 3,
        minimumEvidence: arrival.upper.minimumEvidence + 3, integral: arrival.upper.integral
      });
      expect(value.reads).toEqual({ score: 1, evidence: 1 });
      value.seal();
      expect(f.observe()).toEqual({
        score: arrival.upper.score + 5, evidence: arrival.upper.evidence + 3
      });
      expect(f.root.bound).not.toBe(previousParent);
      expect(f.root.bound).toEqual({
        score: arrival.upper.score + 5, evidence: arrival.upper.evidence + 3,
        minimumEvidence: arrival.upper.minimumEvidence + 3, integral: arrival.upper.integral
      });
      expect(value.reads).toEqual({ score: 1, evidence: 1 });
      scoreReads += value.reads.score;
      evidenceReads += value.reads.evidence;
      expect(f.root.edges).toEqual([edge]);
    }
    expect({ scoreReads, evidenceReads }).toEqual({ scoreReads: width, evidenceReads: width });
    expect(f.left.nativeChoices).toHaveLength(2 * width);
    expect(f.forest.stats.appendedNativeChoices).toBe(width);
    expect(f.calls.memberFeatures).toBe(1);
    f.reader.close();
  });
}

it("retains complete-support bounds across original gate withdrawal and reactivation", () => {
  const f = fixture(2), original = f.left.bound, parent = f.root.bound;
  const prior = f.left.nativeValues![0];
  expect(f.calls.memberFeatures).toBe(1);
  f.demand.withdraw(f.gate, f.witness);
  expect(prior.live).toBe(false);
  expect(f.left.bound).toBe(original);
  expect(f.root.bound).toBe(parent);
  f.reader.peek();
  expect(f.left.bound).toBe(original);
  expect(f.root.bound).toBe(parent);
  f.demand.support(f.gate, f.witness);
  f.reader.peek();
  expect(f.left.nativeValues![0]).not.toBe(prior);
  expect(prior.live).toBe(false);
  expect(f.left.bound).toBe(original);
  expect(f.root.bound).toBe(parent);
  expect(f.observe()).toEqual({ score: 16, evidence: 12 });
  expect(f.forest.stats.appendedNativeChoices).toBe(0);
  expect(f.calls.memberFeatures).toBe(1);
  f.reader.close();
});
