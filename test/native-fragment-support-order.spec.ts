import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { type SignAgendaOrder } from "../src/hpsg/agenda-order";

function sign(start: number, end: number, amount: number, score: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return {
    type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score, evidence: [],
    consumedTokenIndices: Array.from({ length: end - start }, (_, i) => start + i)
  };
}

it.each([false, true])("merges actual native support into fragment visits (many on left %s)", manyLeft => {
  const leads = manyLeft ? 0 : 1;
  const leaves = [sign(1 - leads, 2 - leads, 0, 1)];
  for (let n = 192; n > 0; n--) leaves.push(sign(leads, leads + 1, n, 1));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let index = 0; index < leaves.length; index++) {
    const event = { kind: "lexical" as const, index };
    orders.set(leaves[index], { created: event, first: event });
  }
  const amounts: number[] = [];
  let composed = 0, compiled = 0;
  const parity = (value: HpsgSign) => value.synsem.head.dose!.value! % 2;
  const rule: HpsgPhraseRule<object> = {
    id: "test.fragment-binding-order",
    daughterPorts: () => ({ left: s => s, right: s => s }),
    admission: "join",
    daughterRelation() {
      compiled++;
      return { left: parity, right: parity, admits: (a, b) => a === b };
    },
    restricted: {
      nativeConstraintEdges: () => true,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "leaf" }),
      compose() { composed++; return { key: "sum" }; }
    },
    combine(_, a, b) {
      const amount = a.synsem.head.dose!.value! + b.synsem.head.dose!.value!;
      amounts.push(amount);
      return sign(0, 2, amount, 2);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 3, () => 0, orders, true);
  forest.selectFragments(() => amounts.length > 0);
  expect(amounts).toEqual([192]);
  expect(forest.stats.fragmentKeys).toBe(3);
  expect(forest.stats.releasedLeaves).toBe(2);
  expect(forest.stats.queuedConstructions).toBe(1);
  forest.all();
  expect(compiled).toBe(1);
  expect(composed).toBe(96);
  expect(amounts).toEqual(Array.from({ length: 96 }, (_, i) => 192 - i * 2));
});
