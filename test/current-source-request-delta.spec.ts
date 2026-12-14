import { expect, it } from "vitest";
import { constraintCurrentQuery, constraintForest, type ConstraintNode } from "../src/hpsg/constraint-forest";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { emptySynsem, type HpsgCurrentDaughterQuery, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

function sign(start: number, end: number, amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  const consumedTokenIndices: number[] = [];
  for (let i = start; i < end; i++) consumedTokenIndices.push(i);
  return { type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), consumedTokenIndices,
    evidence: [], score: end - start };
}

function fixture(width: number) {
  const native: HpsgSign[] = [], made: HpsgSign[] = [];
  for (let i = 0; i < width; i++) native.push(sign(0, 1, i + 1));
  native.push(sign(1, 2, 100));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let i = 0; i < native.length; i++) {
    const order = { kind: "lexical" as const, index: i };
    orders.set(native[i], { created: order, first: order });
  }
  const query: HpsgCurrentDaughterQuery<{ amount: number }> = {
    operation: {},
    native: value => ({ amount: value.synsem.head.dose!.value! }),
    classify: value => ({ key: String(value.amount) }),
    compose: (_producer, _active, left, right) => ({ key: String(Number(left.key) + Number(right.key)) }),
    transfer: (_producer, _active, left, right) => ({ amount: left.amount + right.amount }),
    project: (_producer, active) => active
  };
  const rule: HpsgPhraseRule<object> = {
    id: "test.original-source-cut", admission: "join", immutableDaughters: true,
    currentQuery: () => query,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: active => active.key.startsWith("left:") ? { left: 1, right: 0 }
        : active.key === "right" ? { left: 0, right: 1 } : { left: 0, right: 0 },
      classify: (_context, value) => ({ key: value.span.start === 0
        ? "left:" + value.synsem.head.dose!.value : "right" }),
      compose: (_context, left, _right, start, split, end) => start === 0 && split === 1 && end === 2
        ? { key: "source:" + left.key, countFreeKey: "source" } : undefined
    },
    combine(_context, left, right) {
      const result = sign(0, 2, left.synsem.head.dose!.value! + right.synsem.head.dose!.value!);
      made.push(result);
      return result;
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    native, 2, () => 0, orders, true);
  let root: ConstraintNode | undefined;
  for (const node of forest.prepareBoundary(0, false)) {
    if (node.start === 0 && node.end === 2 && node.producer?.plan.production === rule && !node.nativeChoices) {
      expect(root).toBeUndefined();
      root = node;
    }
  }
  if (!root) throw new TypeError("Missing original source root");
  expect(root.edges).toHaveLength(width);
  expect(made).toHaveLength(0);
  const source = constraintCurrentQuery(root.producer!.plan);
  const group = source.group(source.source(root), "requested-original-edges");
  return { forest, root, group, made };
}

for (const width of [1, 2, 4, 8, 16, 32]) {
  it("activates only changed original source pairs across " + width + " captured cuts", () => {
    const { forest, root, group, made } = fixture(width);
    for (let i = 0; i < width; i++) {
      group.include(root.edges[i]);
      const received: HpsgSign[] = [];
      const request = forest.requestSources([{ node: root, domain: group.snapshot() }], value => received.push(value));
      expect(made).toHaveLength(i);
      while (request.take()) {}
      expect(made).toHaveLength(i + 1);
      expect(received).toHaveLength(i + 1);
      for (let j = 0; j < received.length; j++) expect(received[j]).toBe(made[j]);
      request.close();
    }
    const visits = forest.stats.requestEdgeVisits, arms = forest.stats.requestArms;
    const before = made.slice();
    forest.all();
    expect(made).toHaveLength(width);
    expect(forest.output).toHaveLength(width);
    for (let i = 0; i < width; i++) {
      expect(forest.output[i]).toBe(before[i]);
      expect(before[i].synsem.head.dose!.value).toBe(i + 101);
    }
    expect(visits).toBe(width);
    expect(arms).toBe(width);
  });
}

it("keeps an older requested cut exact after newer support was activated", () => {
  const { forest, root, group, made } = fixture(4);
  group.include(root.edges[0]);
  const first = group.snapshot();
  group.include(root.edges[1]);
  const second = group.snapshot();
  group.include(root.edges[2]);
  group.snapshot();
  group.include(root.edges[3]);
  const fourth = group.snapshot();
  for (const domain of [second, fourth]) {
    const request = forest.requestSources([{ node: root, domain }], () => {});
    while (request.take()) {}
    request.close();
  }
  const visits = forest.stats.requestEdgeVisits;
  const received: HpsgSign[] = [];
  const old = forest.requestSources([{ node: root, domain: first }], value => received.push(value));
  while (old.take()) {}
  expect(received).toHaveLength(1);
  expect(received[0]).toBe(made[0]);
  expect(made.map(value => value.synsem.head.dose!.value)).toEqual([101, 102, 103, 104]);
  old.close();
  forest.all();
  expect(made).toHaveLength(4);
  expect(visits).toBe(4);
  expect(forest.stats.requestEdgeVisits - root.edges.length).toBe(visits);
});
