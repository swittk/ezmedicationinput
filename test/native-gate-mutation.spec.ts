import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { DaughterDemand } from "../src/hpsg/daughter-demand";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

function native(amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return { type: "word-sign", span: { start: 0, end: 1 }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score: 1, evidence: [],
    consumedTokenIndices: [0] };
}

it("renews a gated native epoch at its original index before an active source read", () => {
  const gate = {}, witness = {}, first = native(1), signs = [first];
  const demand = new DaughterDemand<{ sign: HpsgSign }, string>({
    lexical: [gate, undefined], project() { return undefined; }
  });
  demand.support(gate, witness);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  let ordinal = 0, classifications = 0;
  function born(sign: HpsgSign) {
    const event = { kind: "lexical" as const, index: ordinal++ };
    orders.set(sign, { created: event, first: event });
  }
  born(first);
  const rule: HpsgPhraseRule<object> = {
    id: "test.original-native-gate", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      daughterRoles: () => ({ left: 1, right: 1 }),
      constructedRoles: () => ({ left: 1, right: 1 }),
      classify() { classifications++; return { key: "native" }; },
      compose: () => undefined
    },
    combine() { throw new Error("No binary incidence was requested"); }
  };
  const grammar = { lexicalRules: [], phraseRules: [rule] };
  const forest = constraintForest({}, grammar, new Set([rule]), signs, 1, () => 0,
    orders, false, undefined, demand.defer(signs));
  const node = [...forest.prepareBoundary(1, true)].find(row => row.nativeChoices?.includes(first))!;
  expect(node).toBeDefined();
  const delivered: HpsgSign[] = [];
  const reader = forest.requestSources([{ node }], sign => delivered.push(sign));
  expect(delivered).toEqual([first]);
  const initial = node.nativeValues![0];
  expect(initial.live).toBe(true);
  expect(classifications).toBe(1);

  demand.withdraw(gate, witness);
  expect(initial.live).toBe(false);
  const appended = native(2);
  born(appended);
  signs.push(appended);
  forest.nativeChanged(undefined, appended);
  forest.bindNativeSource(demand.defer(signs));
  reader.peek();
  expect(node.nativeChoices).toEqual([first]);
  expect(classifications).toBe(1);
  expect(delivered).toEqual([first]);

  demand.support(gate, witness);
  reader.peek();
  expect(node.nativeChoices).toEqual([first, appended]);
  expect(node.nativeValues![0]).not.toBe(initial);
  expect(node.nativeValues![0].live).toBe(true);
  expect(initial.live).toBe(false);
  expect(delivered).toEqual([first, appended]);
  expect(classifications).toBe(2);
  expect(forest.stats.appendedNativeChoices).toBe(1);

  const reopened = node.nativeValues![0], peer = node.nativeValues![1];
  demand.withdraw(gate, witness);
  demand.support(gate, witness);
  // Two actual admissions in one pending batch still retire both old epochs.
  demand.withdraw(gate, witness);
  demand.support(gate, witness);
  expect(reopened.live).toBe(false);
  expect(peer.live).toBe(false);
  reader.peek();
  expect(node.nativeChoices).toEqual([first, appended]);
  expect(node.nativeValues![0]).not.toBe(reopened);
  expect(node.nativeValues![1]).not.toBe(peer);
  expect(node.nativeValues!.every(value => value.live)).toBe(true);
  expect(classifications).toBe(2);
  expect(forest.stats.appendedNativeChoices).toBe(1);
  expect(delivered).toEqual([first, appended]);
  reader.close();
});
