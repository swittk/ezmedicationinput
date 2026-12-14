import { expect, it } from "vitest";
import { constraintCurrentQuery, type ConstraintNode, type ConstraintEdge, type ConstraintProducer,
  type ConstraintQueryDomain } from "../src/hpsg/constraint-forest";
import { nativeDerivationReader, type NativeDerivation } from "../src/hpsg/agenda-derivations";
import { emptySynsem, type HpsgSign, type HpsgCurrentDaughterQuery } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import type { AgendaOrder } from "../src/hpsg/agenda-order";
import type { CompiledDaughterPlan } from "../src/hpsg/daughter-relation";

type Proof = NativeDerivation<ConstraintNode, ConstraintEdge>;
const access = {
  node: (proof: Proof) => proof.node,
  nativeIndex: (proof: Proof) => proof.leafChoice,
  edge: (proof: Proof) => proof.edge,
  left: (proof: Proof) => proof.left,
  right: (proof: Proof) => proof.right
};
function selected(domain: ConstraintQueryDomain): number[] {
  const cut = domain.leafChoices();
  return cut.values.slice(0, cut.length);
}
function fixture() {
  const descriptor = {}, orders = new WeakMap<HpsgSign, AgendaOrder>();
  const producer = { plan: { constraint: { production: descriptor } } } as unknown as ConstraintProducer;
  let birth = 0;
  function sign(start: number, value: number) {
    const synsem = emptySynsem();
    synsem.head.dose = { value };
    const sign: HpsgSign = { type: "word-sign", span: { start, end: start + 1 }, synsem,
      fs: signFeatureStructure("word-sign", synsem), tokens: [], consumedTokenIndices: [start], score: value, evidence: [] };
    orders.set(sign, { kind: "lexical", index: birth++ });
    return sign;
  }
  const values = [sign(0, 1)], tailValues = [sign(1, 1)];
  const left: ConstraintNode = { id: 0, start: 0, end: 1, active: { key: "same-interface" },
    nativeChoices: values, edges: [], producer };
  const right: ConstraintNode = { id: 1, start: 1, end: 2, active: { key: "same-interface" },
    nativeChoices: tailValues, edges: [], producer };
  const parent: ConstraintNode = { id: 2, start: 0, end: 2, active: { key: "parent" }, edges: [], producer };
  const edge: ConstraintEdge = { left, right, mother: parent, active: parent.active, position: 0 };
  parent.edges.push(edge);
  const query: HpsgCurrentDaughterQuery = {
    operation: descriptor, native: value => value,
    classify: () => ({ key: "same-query" }), compose: () => ({ key: "same-query" }),
    transfer: () => null, project: (_source, _active, current) => current
  };
  const relation = constraintCurrentQuery({ currentQuery: query } as unknown as CompiledDaughterPlan);
  const read = nativeDerivationReader<ConstraintNode, ConstraintEdge>({
    leaf: node => node.nativeChoices?.map(value => orders.get(value)!),
    nativeOrder: (node, index) => node.nativeChoices && orders.get(node.nativeChoices[index]),
    daughters: node => node.edges, ruleIndex: () => 0, edgePosition: (_node, current) => current.position!
  });
  function proof(node: ConstraintNode, index: number, value = node.nativeChoices![index]): Proof {
    return { node, leafChoice: index, order: orders.get(value)! };
  }
  return { relation, values, left, right, parent, edge, sign, proof, read };
}

it.each([2, 4, 8])("advances one native cell through %i choices while preserving old cuts and its original parent edge", width => {
  const f = fixture(), rows = f.relation.rows(f.parent), row = rows.rows[0];
  const source = f.relation.source(f.parent, [row]), first = source.snapshot();
  const firstPair = Array.from(first.daughters(f.edge))[0];
  const saved = f.read([f.parent], [first]), original = saved.peek();
  const originalPairCount = f.relation.stats.pairs;
  const initialVisits = f.relation.stats.domainNativeVisits;
  const initialEdges = f.relation.stats.domainEdgeVisits;
  let prior = first, wakes = 0;
  source.onChange(() => { wakes++; });
  for (let index = 1; index < width; index++) {
    const value = f.sign(0, index + 1);
    const nativeProof = f.proof(f.left, index, value);
    const support = firstPair.left.proofSupport(nativeProof, access);
    expect(support.revision).toBeUndefined();
    let proofWakes = 0;
    support.onChange(() => { proofWakes++; });
    f.values.push(value);
    f.relation.sourceEdge(f.left);
    const next = source.snapshot(), pair = Array.from(next.daughters(f.edge))[0];
    expect(next).not.toBe(prior);
    expect(next.scope).toBe(first.scope);
    expect(pair.left.scope).toBe(firstPair.left.scope);
    expect(pair.right).toBe(firstPair.right);
    expect(pair.left.leafChoices().values).toBe(firstPair.left.leafChoices().values);
    expect(selected(pair.left)).toEqual(Array.from({ length: index + 1 }, (_, i) => i));
    expect(selected(firstPair.left)).toEqual([0]);
    expect(proofWakes).toBe(1);
    expect(support.revision).toBe(pair.left.revision);
    expect(support.revision).toBeGreaterThan(firstPair.left.revision);
    const delta = Array.from(next.changesSince(prior));
    expect(delta).toHaveLength(1);
    expect(delta[0].edge).toBe(f.edge);
    expect(delta[0].previous?.left).toBe(Array.from(prior.daughters(f.edge))[0].left);
    expect(f.relation.rows(f.parent).rows).toEqual([row]);
    prior = next;
  }
  expect(wakes).toBe(width - 1);
  expect(f.relation.stats.native).toBe(width + 1);
  expect(f.relation.stats.pairs).toBe(originalPairCount);
  expect(f.relation.stats.domainNativeVisits - initialVisits).toBe(width - 1);
  expect(f.relation.stats.domainEdgeVisits - initialEdges).toBe(width - 1);
  expect(saved.take()).toBe(original);
  expect(saved.take()).toBeUndefined();
  const current = f.read([f.parent], [prior]);
  const observed: number[] = [];
  for (let proof = current.take(); proof; proof = current.take()) observed.push(proof.left!.leafChoice!);
  expect(observed).toEqual(Array.from({ length: width }, (_, i) => i));
  expect(f.read([f.parent], [first]).take()).toBe(original);
  expect(f.parent.edges).toEqual([f.edge]);
});

it("advances a plain native source and its exact missing proof without creating semantic query rows", () => {
  const f = fixture(), source = f.relation.source(f.left), first = source.snapshot();
  const value = f.sign(0, 2), future = f.proof(f.left, 1, value);
  const missing = first.proofSupport(future, access);
  expect(missing.revision).toBeUndefined();
  let wakes = 0;
  missing.onChange(() => { wakes++; });
  f.values.push(value);
  f.relation.sourceEdge(f.left);
  const next = source.snapshot();
  expect(next.scope).toBe(first.scope);
  expect(next.revision).toBeGreaterThan(first.revision);
  expect(selected(first)).toEqual([0]);
  expect(selected(next)).toEqual([0, 1]);
  expect(next.leafChoices().values).toBe(first.leafChoices().values);
  expect(missing.revision).toBe(next.revision);
  expect(wakes).toBe(1);
  expect(Array.from(next.changesSince(first))).toEqual([]);
  expect(f.relation.stats.native).toBe(0);
  expect(f.relation.stats.rows).toBe(0);
  expect(f.relation.stats.domainNativeVisits).toBe(2);
});
