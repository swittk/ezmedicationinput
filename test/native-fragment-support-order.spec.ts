import { expect, it } from "vitest";
import { constraintForest, fragmentNativeOrderIndex, fragmentSupportBounds, type ConstraintNode, type ConstraintProducer } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { compareAgendaOrder, pairAgendaOrder, phraseAgendaOrder, type AgendaOrder, type SignAgendaOrder } from "../src/hpsg/agenda-order";

function sign(start: number, end: number, amount: number, score: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return {
    type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score, evidence: [],
    consumedTokenIndices: Array.from({ length: end - start }, (_, i) => start + i)
  };
}

it.each([[false, false], [true, false], [false, true], [true, true]])(
  "merges actual native support into fragment visits (many on left %s, only last eligible %s)", (manyLeft, late) => {
  const leads = manyLeft ? 0 : 1;
  const leaves = [sign(1 - leads, 2 - leads, late ? 1 : 0, 1)];
  for (let n = 192; n > 0; n--) leaves.push(sign(leads, leads + 1, n, 1));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let index = 0; index < leaves.length; index++) {
    const event = { kind: "lexical" as const, index };
    orders.set(leaves[index], { created: event, first: event });
  }
  const amounts: number[] = [];
  let composed = 0, compiled = 0;
  const value = (item: HpsgSign) => item.synsem.head.dose!.value!;
  const parity = (item: HpsgSign) => value(item) % 2;
  const rule: HpsgPhraseRule<object> = {
    id: "test.fragment-binding-order",
    daughterPorts: () => ({ left: s => s, right: s => s }),
    admission: "join",
    daughterRelation() {
      compiled++;
      return late ? { left: value, right: value, keys: (term, _left, emit) => emit(term),
        admits: (a, b) => a === b } : { left: parity, right: parity, admits: (a, b) => a === b };
    },
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: () => ({ left: 1, right: 1 }),
      constructedRoles: (_context, producer) => producer === rule.restricted
        ? { left: 1, right: 1 } : { left: 0, right: 0 },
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
  expect(amounts).toEqual([late ? 2 : 192]);
  if (!late) expect(forest.stats.fragmentKeys).toBe(3);
  expect(forest.stats.releasedLeaves).toBe(2);
  expect(forest.stats.queuedConstructions).toBe(1);
  forest.all();
  expect(compiled).toBe(1);
  if (late) {
    expect(amounts).toEqual([2]);
    expect(forest.stats.releasedLeaves).toBe(2);
  } else {
    // All actual pairs share this one declared interface tuple.
    expect(composed).toBe(1);
    expect(amounts).toEqual(Array.from({ length: 96 }, (_, i) => 192 - i * 2));
  }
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
    const graph = fragmentSupportBounds(roots, fragmentNativeOrderIndex(value => orders.get(value)), earliest, widths);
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

it("seeks the first feasible event of native choice bags with original phrase births", () => {
  const orders = new WeakMap<HpsgSign, AgendaOrder>();
  const a = { kind: "lexical" as const, index: 0 };
  const b = { kind: "lexical" as const, index: 1 };
  const c = { kind: "lexical" as const, index: 2 };
  const late = phraseAgendaOrder(c, 2, b, 1, 0);
  const mid = phraseAgendaOrder(a, 4, c, 0, 0);
  function group(id: number, start: number, choices: AgendaOrder[]): ConstraintNode {
    const nativeChoices = choices.map((order, i) => {
      const value = sign(start, start + 1, i + 1, 1);
      orders.set(value, order);
      return value;
    });
    return { id, start, end: start + 1, active: { key: "bag" }, nativeChoices, edges: [] };
  }
  for (const leftOrders of [[late, a, mid], [late, c], [late, mid], [a]]) {
    for (const rightOrders of [[late,b], [mid,c,b], [a,late], [late]]) {
      const left = group(10, 0, leftOrders), right = group(30, 1, rightOrders);
      const mother: ConstraintNode = { id: 60, start: 0, end: 2, active: { key: "root" },
        producer: { rule: 7 } as ConstraintProducer, edges: [] };
      mother.edges.push({ left, right, mother });
      const earliest: AgendaOrder[] = [], width: number[] = [];
      const support = fragmentSupportBounds([mother], fragmentNativeOrderIndex(value => orders.get(value)), earliest, width);
      const candidates: AgendaOrder[] = [];
      for (const x of leftOrders) for (const y of rightOrders) candidates.push(pairAgendaOrder(x, y, 7));
      const literal = candidates.sort(compareAgendaOrder)[0];
      expect(compareAgendaOrder(earliest[mother.id], literal)).toBe(0);
      expect(earliest[left.id]).toBe(earliest[mother.id]);
      expect(earliest[right.id]).toBe(earliest[mother.id]);
      expect(support).toEqual([left, right, mother]);
      expect(width[left.id]).toBe(2);
      expect(width[right.id]).toBe(2);
    }
  }
});

it("indexes each original native input once across successive fragment bands", () => {
  const orders = new WeakMap<HpsgSign, AgendaOrder>();
  let reads = 0;
  const orderIndex = fragmentNativeOrderIndex(value => { reads++; return orders.get(value); });
  function choices(id: number, start: number, length: number): ConstraintNode {
    const nativeChoices: HpsgSign[] = [];
    for (let index = 0; index < length; index++) {
      const value = sign(start, start + 1, index, 1);
      orders.set(value, { kind: "lexical", index: id + length - index });
      nativeChoices.push(value);
    }
    return { id, start, end: start + 1, active: { key: "bag" }, nativeChoices: Object.freeze(nativeChoices), edges: [] };
  }
  const left = choices(1, 0, 192);
  const right = choices(2, 1, 192);
  for (let rule = 0; rule < 16; rule++) {
    const root: ConstraintNode = { id: rule + 3, start: 0, end: 2,
      active: { key: "root" }, producer: { rule } as ConstraintProducer, edges: [] };
    root.edges.push({ left, right, mother: root });
    const earliest: AgendaOrder[] = [];
    expect(fragmentSupportBounds([root], orderIndex, earliest, [])).toEqual([left, right, root]);
    const originalLeft = orders.get(left.nativeChoices![191])!;
    const originalRight = orders.get(right.nativeChoices![191])!;
    expect(compareAgendaOrder(earliest[root.id], pairAgendaOrder(originalLeft, originalRight, rule))).toBe(0);
  }
  expect(reads).toBe(384);
  const replacement = choices(1, 0, 1);
  const root: ConstraintNode = { id: 3, start: 0, end: 2,
    active: { key: "root" }, producer: { rule: 0 } as ConstraintProducer, edges: [] };
  root.edges.push({ left: replacement, right, mother: root });
  fragmentSupportBounds([root], orderIndex, [], []);
  expect(reads).toBe(385);

  // The same original bag grows; each cut still owns the extent it captured,
  // including when a later admission has an earlier original agenda order.
  const appended: HpsgSign[] = [];
  const bag: ConstraintNode = { id: 400, start: 0, end: 1, active: { key: "bag" },
    nativeChoices: appended, edges: [] };
  const born = (index: number): AgendaOrder => {
    const value = sign(0, 1, index, 1), order: AgendaOrder = { kind: "lexical", index };
    orders.set(value, order); appended.push(value);
    return order;
  };
  const second = born(2), fourth = born(4);
  const before = orderIndex(bag);
  expect(before.count).toBe(2);
  expect(before.first).toBe(second);
  expect(before.seek(second, true)?.order).toBe(fourth);
  const first = born(1), middle = orderIndex(bag);
  expect(middle.count).toBe(3);
  expect(middle.first).toBe(first);
  expect(before.first).toBe(second);
  expect(before.seek()?.order).toBe(second);
  expect(middle.seek(second)).toBe(before.seek());
  const third = born(3), current = orderIndex(bag);
  expect(current.count).toBe(4);
  expect(current.seek(second, true)?.order).toBe(third);
  for (let i = 0; i < 16; i++) {
    expect(before.seek(second, true)?.order).toBe(fourth);
    expect(middle.seek(second, true)?.order).toBe(fourth);
    expect(current.seek(second, true)?.order).toBe(third);
    expect(orderIndex(bag)).toBe(current);
  }
  expect(reads).toBe(389);
});
