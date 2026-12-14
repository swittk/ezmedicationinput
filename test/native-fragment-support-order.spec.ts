import { expect, it } from "vitest";
import { constraintForest, fragmentSupportBounds, type ConstraintNode, type ConstraintProducer } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { compareAgendaOrder, pairAgendaOrder, type AgendaOrder, type SignAgendaOrder } from "../src/hpsg/agenda-order";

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

it("bounds a requested fragment through foreign producers without visiting unrelated cells", () => {
  const orders = new WeakMap<HpsgSign, AgendaOrder>();
  function leaf(id: number, start: number, index: number): ConstraintNode {
    const value = sign(start, start + 1, 1, 1);
    orders.set(value, { kind: "lexical", index });
    return { id, start, end: start + 1, active: { key: "leaf" }, leaf: value, edges: [] };
  }
  function joined(id: number, left: ConstraintNode, right: ConstraintNode, rule: number): ConstraintNode {
    const mother: ConstraintNode = { id, start: left.start, end: right.end, active: { key: "joined" },
      producer: { rule } as ConstraintProducer, edges: [] };
    mother.edges.push({ left, right, mother });
    return mother;
  }
  const a = leaf(11, 0, 0), b = leaf(27, 1, 1), tail = leaf(39, 2, 2);
  const foreign = joined(61, a, b, 19);
  const receiving = joined(82, foreign, tail, 2);
  const other = leaf(94, 3, 3);
  const otherDependency = joined(183, tail, other, 7);
  const extended = joined(207, receiving, other, 5);
  const never = leaf(300, 4, 4);
  for (const roots of [[extended, otherDependency], [otherDependency, extended]]) {
    const earliest: AgendaOrder[] = [], widths: number[] = [];
    const graph = fragmentSupportBounds(roots, value => orders.get(value), earliest, widths);
    expect(new Set(graph)).toEqual(new Set([a, b, tail, foreign, receiving, other, extended, otherDependency]));
    expect(graph).toHaveLength(8);
    expect(widths[never.id]).toBeUndefined();
    const birth = pairAgendaOrder(orders.get(a.leaf!)!, orders.get(b.leaf!)!, 19);
    expect(compareAgendaOrder(earliest[foreign.id], birth)).toBe(0);
    expect(earliest[receiving.id]).toMatchObject({ kind: "phrase", phase: 0, serial: -1 });
    expect(earliest[receiving.id]).toBe(earliest[extended.id]);
    expect([widths[a.id], widths[foreign.id], widths[receiving.id], widths[tail.id], widths[otherDependency.id]])
      .toEqual([4, 4, 4, 4, 2]);
  }
});
