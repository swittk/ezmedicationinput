import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { lexicalSign, type HpsgSign, type HpsgCurrentDaughterQuery } from "../src/hpsg/signature";
import { constraintCurrentQuery, type ConstraintNode, type ConstraintEdge, type ConstraintProducer } from "../src/hpsg/constraint-forest";
import { nativeDerivationReader, type NativeDerivation } from "../src/hpsg/agenda-derivations";
import type { AgendaOrder } from "../src/hpsg/agenda-order";
import type { CompiledDaughterPlan } from "../src/hpsg/daughter-relation";

interface Current { sign?: HpsgSign; left?: Current; right?: Current }
const descriptor = {};
// Only the registered source identity is needed by this pure relation.
// Actual native construction/order is exercised by lexicalSign and the
// production's existing nativeDerivationReader below.
const producer = { plan: { constraint: { production: descriptor } } } as unknown as ConstraintProducer;
function fixture() {
  const tokens = tokenize(Array(40).fill("dose").join(" "));
  const orders = new WeakMap<HpsgSign, AgendaOrder>();
  let identity = 0, admission = 0;
  function leaf(start: number, values: number[]): ConstraintNode {
    const choices = values.map(value => {
      const sign = lexicalSign({ type: "dose-sign", rule: "query-input", score: value,
        tokens: [tokens[start]], synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} } });
      orders.set(sign, { kind: "lexical", index: admission++ });
      return sign;
    });
    return { id: identity++, start, end: start + 1, active: { key: "source" },
      nativeChoices: Object.freeze(choices), edges: [], producer };
  }
  function join(left: ConstraintNode, right: ConstraintNode): ConstraintNode {
    const node: ConstraintNode = { id: identity++, start: left.start, end: right.end,
      active: { key: "source" }, edges: [], producer };
    node.edges.push({ left, right, mother: node, active: node.active });
    return node;
  }
  function proofs(node: ConstraintNode) {
    const read = nativeDerivationReader<ConstraintNode, ConstraintEdge>({
      leaf: value => value.nativeChoices?.map(sign => orders.get(sign)!),
      daughters: value => value.edges, ruleIndex: () => 0
    })([node]);
    const result: NativeDerivation<ConstraintNode, ConstraintEdge>[] = [];
    for (let proof = read.take(); proof; proof = read.take()) result.push(proof);
    return result;
  }
  return { leaf, join, proofs };
}
function view(parity = false, changed?: Parameters<typeof constraintCurrentQuery>[1]) {
  let transfers = 0;
  const query: HpsgCurrentDaughterQuery<Current> = {
    operation: view,
    native: sign => ({ sign }),
    classify: current => ({ key: parity ? String(Number(current.sign!.synsem.head.dose!.value) % 2) : "0" }),
    compose(source, _active, left, right) {
      expect(source).toBe(descriptor);
      return { key: String(Number(left.key) ^ Number(right.key)) };
    },
    transfer(source, _active, left, right) {
      expect(source).toBe(descriptor); transfers++;
      return { left, right };
    },
    project: (_source, _active, current) => current
  };
  const relation = constraintCurrentQuery({ currentQuery: query } as unknown as CompiledDaughterPlan, changed);
  return { relation, query, transfers: () => transfers };
}

it.each([1, 2, 4, 8, 16, 32])("keeps %i choices per side closed while composing one query tuple", width => {
  const f = fixture(), a = f.leaf(0, Array.from({ length: width }, (_, i) => i));
  const b = f.leaf(1, Array.from({ length: width }, (_, i) => i + 100));
  const parent = f.join(a, b), q = view();
  const domain = q.relation.rows(parent);
  expect(domain.unresolved).toBe(false);
  expect(domain.rows).toHaveLength(1);
  expect(q.relation.stats.pairs).toBe(1);
  expect(q.relation.stats.native).toBe(width * 2);
  expect(q.transfers()).toBe(0);
  const proofs = f.proofs(parent);
  expect(proofs).toHaveLength(width * width);
  for (const proof of proofs) {
    const current = q.relation.selected(domain.rows[0], proof) as Current;
    expect(current.left!.sign).toBe(a.nativeChoices![proof.left!.leafChoice!]);
    expect(current.right!.sign).toBe(b.nativeChoices![proof.right!.leafChoice!]);
    expect(proof.edge).toBe(parent.edges[0]);
  }
  expect(q.transfers()).toBe(width * width);
});

it("intersects different query views on the same original daughter assignment", () => {
  const f = fixture(), a = f.leaf(0, [0, 1]), b = f.leaf(1, [0, 1]);
  const pair = f.join(a, b), first = view(true);
  const same = first.relation.rows(pair).keys.get("0")!;
  const last = f.leaf(2, [2]), parent = f.join(pair, last);
  parent.edges[0].leftQuery = same;
  const second = view(), row = second.relation.rows(parent).rows[0];
  let accepted = 0;
  for (const proof of f.proofs(parent)) {
    const exactSame = proof.left!.left!.leafChoice === proof.left!.right!.leafChoice;
    expect(second.relation.accepts(row, proof)).toBe(exactSame);
    const value = second.relation.selected(row, proof);
    expect(value !== undefined).toBe(exactSame);
    if (value) accepted++;
  }
  expect(accepted).toBe(2);
});

it("adds closed source arms without repeating parent query equations", () => {
  const f = fixture(), first = f.leaf(0, [2]), second = f.leaf(1, [4]);
  const pair = f.join(first, second), last = f.leaf(2, [6]), parent = f.join(pair, last);
  const changes: { node: ConstraintNode; kind: string }[] = [];
  const q = view(true, (node, _row, kind) => changes.push({ node, kind }));
  const original = q.relation.rows(parent).rows[0];
  const before = q.relation.stats.pairs; changes.length = 0;
  const alternative = f.join(f.leaf(0, [8]), f.leaf(1, [10])).edges[0];
  alternative.mother = pair;
  pair.edges.push(alternative);
  q.relation.sourceEdge(pair);
  expect(q.relation.stats.pairs).toBe(before);
  expect(changes.filter(value => value.node === pair)).toEqual([{ node: pair, kind: "support" }]);
  const proofs = f.proofs(parent);
  expect(proofs).toHaveLength(2);
  for (const proof of proofs) expect(q.relation.accepts(original, proof)).toBe(true);
  const different = f.join(f.leaf(0, [3]), f.leaf(1, [12])).edges[0];
  different.mother = pair; pair.edges.push(different);
  q.relation.sourceEdge(pair);
  expect(q.relation.stats.pairs).toBe(before + 2);
  expect(q.relation.rows(parent).rows).toHaveLength(2);
});

it("propagates an unknown late source arm instead of silently excluding it", () => {
  const f = fixture(), pair = f.join(f.leaf(0, [0]), f.leaf(1, [0]));
  const parent = f.join(pair, f.leaf(2, [0]));
  const q = view();
  const original = q.query.compose;
  q.query.compose = (source, active, left, right, start, split, end) =>
    active.key === "unknown" ? null : original(source, active, left, right, start, split, end);
  expect(q.relation.rows(parent).unresolved).toBe(false);
  const arm = f.join(f.leaf(0, [0]), f.leaf(1, [0])).edges[0];
  arm.active = { key: "unknown" }; arm.mother = pair; pair.edges.push(arm);
  q.relation.sourceEdge(pair);
  expect(q.relation.rows(parent).unresolved).toBe(true);
});


it.each([1, 2, 4, 8, 16, 32])("reads a selected %i-component dependency cone once", count => {
  const f = fixture(), q = view();
  let source = f.leaf(0, [0]);
  for (let i = 1; i < count; i++) source = f.join(source, f.leaf(i, [0]));
  const row = q.relation.rows(source).rows[0], proof = f.proofs(source)[0];
  const value = q.relation.selected(row, proof);
  expect(q.relation.stats.pairs).toBe(count - 1);
  expect(q.relation.stats.witnesses).toBe(count * 2 - 1);
  expect(q.relation.stats.transfers).toBe(count - 1);
  expect(q.relation.selected(row, proof)).toBe(value);
  expect(q.relation.stats.transfers).toBe(count - 1);
});


it("excludes a disjoint unknown branch before propagating an unsupported query", () => {
  const f = fixture(), a = f.leaf(0, [0, 1]), b = f.leaf(1, [2]), parent = f.join(a, b);
  const exact = view(true);
  parent.edges[0].leftQuery = exact.relation.rows(a).keys.get("0")!;
  const q = view(), native = q.query.native;
  q.query.native = sign => Number(sign.synsem.head.dose!.value) === 1 ? null : native(sign);
  const result = q.relation.rows(parent);
  expect(result.unresolved).toBe(false);
  expect(result.rows).toHaveLength(1);
  expect(a.nativeChoices).toHaveLength(2);
  for (const proof of f.proofs(parent))
    expect(q.relation.accepts(result.rows[0], proof)).toBe(proof.left!.leafChoice === 0);
});

it("reopens an empty cross-query intersection on its actual new joint support", () => {
  const f = fixture(), zero = f.leaf(1, [0]);
  const source = f.join(f.leaf(0, [0]), zero);
  const other = f.join(f.leaf(0, [3]), zero).edges[0];
  other.mother = source; source.edges.push(other);
  const first = view(true), required = first.relation.rows(source).keys.get("0")!;
  const parent = f.join(source, f.leaf(2, [0]));
  parent.edges[0].leftQuery = required;
  const second = view();
  second.query.classify = current => ({ key: String((Number(current.sign!.synsem.head.dose!.value) >> 1) & 1) });
  expect(second.relation.rows(parent).rows.map(row => row.active?.key)).toEqual(["0"]);
  const added = f.join(f.leaf(0, [2]), zero).edges[0];
  added.mother = source; source.edges.push(added);
  first.relation.sourceEdge(source);
  second.relation.sourceEdge(source);
  const domain = second.relation.rows(parent);
  expect(domain.rows.map(row => row.active?.key).sort()).toEqual(["0", "1"]);
  const newRow = domain.keys.get("1")!;
  const proofs = f.proofs(parent);
  const selected = proofs.filter(proof => second.relation.accepts(newRow, proof));
  expect(selected).toHaveLength(1);
  expect(selected[0].left!.edge).toBe(added);
  expect(second.relation.selected(newRow, selected[0])).toBeDefined();
});


it("exposes paired child domains rather than independent masks", () => {
  const f = fixture(), a = f.leaf(0, [0, 1]), b = f.leaf(1, [0, 1]), parent = f.join(a, b);
  const q = view(true), row = q.relation.rows(parent).keys.get("0")!;
  const domain = q.relation.domain([row]);
  expect(domain.node).toBe(parent);
  const pairs = domain.daughters(parent.edges[0]);
  expect(pairs.map(pair => [pair.left.leafChoices(), pair.right.leafChoices()])).toEqual([
    [[0], [0]], [[1], [1]]
  ]);
  for (const pair of pairs) {
    expect(pair.left.node).toBe(a);
    expect(pair.right.node).toBe(b);
  }
});

it("revises only affected domain snapshots while an open old snapshot stays exact", () => {
  const f = fixture(), a = f.leaf(0, [2]), b = f.leaf(1, [4]);
  const source = f.join(a, b), tail = f.leaf(2, [6]), parent = f.join(source, tail);
  const q = view(), row = q.relation.rows(parent).rows[0];
  const old = q.relation.domain([row]), oldPair = old.daughters(parent.edges[0])[0];
  expect(q.relation.domain([row])).toBe(old);
  const added = f.join(f.leaf(0, [8]), b).edges[0];
  added.mother = source; source.edges.push(added);
  q.relation.sourceEdge(source);
  const next = q.relation.domain([row]), nextPair = next.daughters(parent.edges[0])[0];
  expect(next).not.toBe(old);
  expect(nextPair.left).not.toBe(oldPair.left);
  expect(nextPair.right).toBe(oldPair.right);
  expect(oldPair.left.daughters(added)).toHaveLength(0);
  expect(nextPair.left.daughters(added)).toHaveLength(1);
  expect(nextPair.left.daughters(source.edges[0])[0].right).toBe(oldPair.left.daughters(source.edges[0])[0].right);
  expect(q.relation.stats.pairs).toBe(2);
});
