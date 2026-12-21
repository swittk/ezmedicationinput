import { expect, it, vi } from "vitest";
import { nativeCombinationStrategies } from "../src/hpsg/native-combination-registry";
import { tokenize } from "../src/parser";
import { lexicalSign, type HpsgSign, type HpsgCurrentDaughterQuery } from "../src/hpsg/signature";
import { constraintCurrentQuery, type ConstraintNode, type ConstraintEdge, type ConstraintProducer, type ConstraintQueryChange } from "../src/hpsg/constraint-forest";
import { nativeDerivationReader, type NativeDerivation } from "../src/hpsg/agenda-derivations";
import type { AgendaOrder } from "../src/hpsg/agenda-order";
import type { CompiledDaughterPlan } from "../src/hpsg/daughter-relation";

type OriginalProof = NativeDerivation<ConstraintNode, ConstraintEdge>;
function selectedChoices(domain: { leafChoices(): { values: readonly number[]; length: number } }): number[] {
  const cut = domain.leafChoices();
  return cut.values.slice(0, cut.length);
}

const originalProofAccess = {
  node: (proof: OriginalProof) => proof.node,
  nativeIndex: (proof: OriginalProof) => proof.leafChoice ?? (proof.node.leaf ? 0 : undefined),
  edge: (proof: OriginalProof) => proof.edge,
  left: (proof: OriginalProof) => proof.left,
  right: (proof: OriginalProof) => proof.right
};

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
  return { leaf, join, proofs, orders };
}
function view(parity = false, changed?: Parameters<typeof constraintCurrentQuery>[1], operation: object = view,
  sourceChanged?: Parameters<typeof constraintCurrentQuery>[2]) {
  let transfers = 0;
  const query: HpsgCurrentDaughterQuery<Current> = {
    operation,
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
  const relation = constraintCurrentQuery({ currentQuery: query } as unknown as CompiledDaughterPlan, changed, sourceChanged);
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
    !active || active.key === "unknown" ? null : original(source, active, left, right, start, split, end);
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

it("starts the first correlated cut only when the same edge has every row", () => {
  const f = fixture(), even = view(true).relation, high = view();
  high.query.classify = value => ({ key: String(Number(value.sign!.synsem.head.dose!.value) >> 1) });
  const zero = f.leaf(1, [0]), end = f.leaf(2, [0]);
  const child = f.join(f.leaf(0, [0]), zero), parent = f.join(child, end);
  const other = f.join(f.join(f.leaf(0, [3]), zero), end).edges[0];
  other.mother = parent; parent.edges.push(other);
  const rows = [even.rows(parent).keys.get("0")!, high.relation.rows(parent).keys.get("1")!];
  const delta = vi.spyOn(nativeCombinationStrategies.correlatedArmDelta, "run");
  try {
    expect(even.intersects(rows)).toBe(false);
    const empty = even.domain(rows);
    expect(delta).not.toHaveBeenCalled();
    const added = f.join(f.leaf(0, [2]), zero).edges[0];
    added.mother = child; child.edges.push(added);
    even.sourceEdge(child); high.relation.sourceEdge(child);
    expect(even.intersects(rows)).toBe(true);
    const current = even.domain(rows);
    expect(Array.from(current.originalEdges())).toEqual([parent.edges[0]]);
    expect(Array.from(empty.originalEdges())).toEqual([]);
    expect(Array.from(current.daughters(parent.edges[0]))).toHaveLength(1);
  } finally { delta.mockRestore(); }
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
  // One unchanged outer edge depends on the same initially empty inner
  // conjunction. New support must wake that edge without rescanning its peers.
  const wrapped = f.join(source, f.leaf(2, [0]));
  const requiredWrapped = first.relation.rows(wrapped).keys.get("0")!;
  const outer = f.join(wrapped, f.leaf(3, [0]));
  outer.edges[0].leftQuery = requiredWrapped;
  expect(second.relation.rows(outer).rows.map(row => row.active?.key)).toEqual(["0"]);
  const failedVisits = second.relation.stats.jointEdgeVisits;
  for (let i = 1; i <= 32; i++) {
    const disjoint = f.join(f.leaf(0, [4 * i + (i % 2 ? 0 : 3)]), zero).edges[0];
    disjoint.mother = source; source.edges.push(disjoint);
    first.relation.sourceEdge(source); second.relation.sourceEdge(source);
    expect(second.relation.rows(parent).rows.map(row => row.active?.key)).toEqual(["0"]);
    expect(second.relation.rows(outer).rows.map(row => row.active?.key)).toEqual(["0"]);
    if ((i & (i - 1)) === 0)
      expect(second.relation.stats.jointEdgeVisits - failedVisits).toBeLessThanOrEqual(2 * i + 4);
  }
  expect(second.relation.stats.jointEdgeVisits - failedVisits).toBeLessThanOrEqual(68);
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
  const outerRows = second.relation.rows(outer);
  expect(outerRows.rows.map(row => row.active?.key).sort()).toEqual(["0", "1"]);
  const outerSelected = f.proofs(outer).filter(proof => second.relation.accepts(outerRows.keys.get("1")!, proof));
  expect(outerSelected).toHaveLength(1);
  expect(outerSelected[0].left!.left!.edge).toBe(added);
});


it("exposes paired child domains rather than independent masks", () => {
  const f = fixture(), a = f.leaf(0, [0, 1]), b = f.leaf(1, [0, 1]), parent = f.join(a, b);
  const q = view(true), row = q.relation.rows(parent).keys.get("0")!;
  const domain = q.relation.domain([row]);
  expect(domain.node).toBe(parent);
  const pairs = Array.from(domain.daughters(parent.edges[0]));
  expect(pairs.map(pair => [selectedChoices(pair.left), selectedChoices(pair.right)])).toEqual([
    [[0], [0]], [[1], [1]]
  ]);
  for (const pair of pairs) {
    expect(pair.left.node).toBe(a);
    expect(pair.right.node).toBe(b);
  }
});

it("shares repeated source requirements while keeping the two original matched pairs", () => {
  const f = fixture(), pair = f.join(f.leaf(0, [0, 1]), f.leaf(1, [0, 1]));
  const origin = view(true), receiver = view(false, undefined, {});
  const rows = origin.relation.rows(pair).keys, same = rows.get("0")!, other = rows.get("1")!;
  const source = origin.relation.source(pair, [same]);
  for (const seed of [undefined, same, other]) {
    const parent = f.join(pair, f.leaf(2, [0])), edge = parent.edges[0];
    edge.leftSource = source;
    edge.leftQuery = seed;
    const observed = receiver.relation.rows(parent).rows;
    if (seed === other) {
      expect(observed).toHaveLength(0);
      continue;
    }
    expect(observed).toHaveLength(1);
    const domain = receiver.relation.domain(observed);
    const pairs: number[][][] = [];
    for (const arm of domain.daughters(edge)) for (const match of arm.left.daughters(pair.edges[0]))
      pairs.push([selectedChoices(match.left), selectedChoices(match.right)]);
    expect(pairs).toEqual([[[0], [0]], [[1], [1]]]);
  }
});

it("revises only affected domain snapshots while an open old snapshot stays exact", () => {
  const f = fixture(), a = f.leaf(0, [2]), b = f.leaf(1, [4]);
  const source = f.join(a, b), tail = f.leaf(2, [6]), parent = f.join(source, tail);
  const q = view(), row = q.relation.rows(parent).rows[0];
  const old = q.relation.domain([row]), oldPair = Array.from(old.daughters(parent.edges[0]))[0];
  expect(q.relation.domain([row])).toBe(old);
  const added = f.join(f.leaf(0, [8]), b).edges[0];
  added.mother = source; source.edges.push(added);
  q.relation.sourceEdge(source);
  const next = q.relation.domain([row]), nextPair = Array.from(next.daughters(parent.edges[0]))[0];
  expect(next).not.toBe(old);
  expect(next.scope).toBe(old.scope);
  expect(nextPair.left.scope).toBe(oldPair.left.scope);
  expect(nextPair.left.scope).not.toBe(nextPair.right.scope);
  expect(nextPair.left).not.toBe(oldPair.left);
  expect(nextPair.right).toBe(oldPair.right);
  expect(Array.from(oldPair.left.daughters(added))).toHaveLength(0);
  expect(Array.from(nextPair.left.daughters(added))).toHaveLength(1);
  expect(Array.from(nextPair.left.daughters(source.edges[0]))[0].right).toBe(Array.from(oldPair.left.daughters(source.edges[0]))[0].right);
  expect(q.relation.stats.pairs).toBe(2);
  const priorPairs = q.relation.stats.domainPairs, priorEdges = q.relation.stats.domainEdgeVisits;
  for (let i = 0; i < 32; i++) {
    const edge = f.join(f.leaf(0, [20 + i]), b).edges[0];
    edge.mother = source; source.edges.push(edge);
    q.relation.sourceEdge(source);
    const current = q.relation.domain([row]);
    expect(Array.from(current.daughters(parent.edges[0]))[0].right).toBe(oldPair.right);
    expect(Array.from(oldPair.left.daughters(edge))).toHaveLength(0);
    expect(current.scope).toBe(old.scope);
    if (((i + 1) & i) === 0) {
      expect(q.relation.stats.domainPairs - priorPairs).toBeLessThanOrEqual(2 * (i + 1));
      expect(q.relation.stats.domainEdgeVisits - priorEdges).toBeLessThanOrEqual(2 * (i + 1));
    }
  }
  expect(q.relation.stats.domainPairs - priorPairs).toBeLessThanOrEqual(64);
  expect(q.relation.stats.domainEdgeVisits - priorEdges).toBeLessThanOrEqual(64);
  expect(Array.from(oldPair.left.originalEdges())).toEqual([source.edges[0]]);
  expect(q.relation.stats.pairs).toBe(2);
});

it("adds distinct query arms to one original edge without replaying its pair prefix", () => {
  const f = fixture();
  const b = f.leaf(1, [99]), tail = f.leaf(2, [100]);
  const growing = f.join(f.leaf(0, [0]), b), parent = f.join(growing, tail);
  const edge = parent.edges[0];
  edge.active = { key: "collapse" };
  const query: HpsgCurrentDaughterQuery<Current> = {
    operation: {},
    native: sign => ({sign}),
    classify: current => ({key: String(current.sign!.synsem.head.dose!.value)}),
    compose: (_source, active, left) => active ? {key: active.key === "collapse" ? "result" : left.key} : null,
    transfer: (_source, _active, left, right) => ({left, right}),
    project: (_source, _active, current) => current
  };
  const q = constraintCurrentQuery({currentQuery: query} as unknown as CompiledDaughterPlan);
  const row = q.rows(parent).keys.get("result")!;
  const first = q.domain([row]), original = Array.from(first.daughters(edge))[0], before = q.stats.domainArmVisits;
  const initial = Array.from(first.changesSince());
  expect(initial).toEqual([{ edge, current: original }]);
  let previous = first, deltaWork = 0, prefixWork = 0;
  const deltaGrowth: number[] = [], prefixGrowth: number[] = [];
  const native = nativeDerivationReader<ConstraintNode, ConstraintEdge>({
    leaf: node => node.nativeChoices?.map(sign => f.orders.get(sign)!),
    nativeOrder: (node, index) => {
      const sign = node.nativeChoices?.[index] ?? node.leaf;
      return sign && f.orders.get(sign);
    },
    daughters: node => node.edges,
    edgePosition: (node, original) => node.edges.indexOf(original),
    ruleIndex: () => 0
  });
  const oldCursor = native([parent], [first]);
  const exactFirst = oldCursor.peek();
  let final = first;
  const observed: number[] = [];
  for (let i = 1; i <= 32; i++) {
    const next = f.join(f.leaf(0, [i]), b).edges[0];
    next.mother = growing; growing.edges.push(next); q.sourceEdge(growing);
    const outputBefore = q.stats.domainOutputPairs;
    const latest = final = q.domain([row]), iterator = latest.daughters(edge);
    expect(q.stats.domainOutputPairs).toBe(outputBefore);
    const arms = Array.from(iterator);
    expect(q.stats.domainOutputPairs - outputBefore).toBe(i + 1);
    expect(latest.scope).toBe(first.scope);
    expect(arms.length).toBe(i + 1);
    expect(arms[0]).toBe(original);
    expect(Array.from(first.daughters(edge))).toEqual([original]);
    expect(Array.from(arms[i].left.daughters(next))).toHaveLength(1);
    const deltaBefore = q.stats.domainDeltaVisits;
    const changes = Array.from(latest.changesSince(previous));
    deltaWork += q.stats.domainDeltaVisits - deltaBefore;
    prefixWork += arms.length;
    expect(changes).toHaveLength(1);
    expect(changes[0].edge).toBe(edge);
    expect(changes[0].previous).toBeUndefined();
    expect(changes[0].current).toBe(arms[i]);
    expect(latest.revision).toBeGreaterThan(previous.revision);
    expect(Array.from(previous.changesSince(latest))).toHaveLength(0);
    previous = latest;
    if ((i & (i - 1)) === 0) {
      observed.push(q.stats.domainArmVisits - before);
      deltaGrowth.push(deltaWork); prefixGrowth.push(prefixWork);
    }
  }
  expect(observed).toEqual([2,4,8,16,32,64]);
  expect(deltaGrowth).toEqual([1,2,4,8,16,32]);
  expect(prefixGrowth).toEqual([2,5,14,44,152,560]);
  expect(Array.from(previous.changesSince(first))).toHaveLength(32);
  expect(Array.from(previous.changesSince())).toHaveLength(33);
  expect(Array.from(first.changesSince())).toEqual(initial);
  expect(Array.from(previous.changesSince(previous))).toHaveLength(0);
  const actual = native([parent], [final]), seen = new Set<ConstraintEdge>();
  for (let result = actual.take(); result; result = actual.take()) {
    expect(result.edge).toBe(edge);
    expect(result.right?.node).toBe(tail);
    expect(result.left?.edge).toBeDefined();
    seen.add(result.left!.edge!);
  }
  expect(seen.size).toBe(33);
  expect(Array.from(seen)).toEqual(expect.arrayContaining(growing.edges));
  expect(oldCursor.take()).toBe(exactFirst);
  expect(exactFirst?.left?.edge).toBe(growing.edges[0]);
  expect(oldCursor.take()).toBeUndefined();
});

it("keeps plain original support without evaluating a current semantic query", () => {
  const f = fixture(), a = f.leaf(0, [0, 1]), b = f.leaf(1, [2, 3]), parent = f.join(a, b);
  const q = view();
  q.query.native = () => { throw new Error("Plain support must not evaluate native current"); };
  const plain = q.relation.sourceDomain(parent, "plain"), required = q.relation.sourceDomain(parent, "required");
  expect(Array.from(plain.originalEdges())).toEqual([parent.edges[0]]);
  const pair = Array.from(plain.daughters(parent.edges[0]))[0];
  expect(selectedChoices(pair.left)).toEqual([0, 1]);
  expect(selectedChoices(pair.right)).toEqual([0, 1]);
  expect(Array.from(required.originalEdges())).toHaveLength(0);
  expect(q.relation.stats.native).toBe(0);
  expect(q.relation.stats.pairs).toBe(0);
  expect(q.relation.stats.rows).toBe(0);
});

it("preserves plain support when the required current view is empty", () => {
  const f = fixture(), a = f.leaf(0, [0, 1]), b = f.leaf(1, [0]);
  const parent = f.join(a, b), plainEdge = parent.edges[0];
  const binder = view(true), unrelated = view(true, undefined, {});
  const marked = f.join(a, b).edges[0];
  marked.leftQuery = binder.relation.rows(a).keys.get("0")!;
  marked.mother = parent; parent.edges.push(marked);
  const foreign = f.join(a, b).edges[0];
  foreign.leftQuery = unrelated.relation.rows(a).keys.get("1")!;
  foreign.mother = parent; parent.edges.push(foreign);
  const q = view(true);
  q.query.compose = () => undefined;
  expect(q.relation.rows(parent).rows).toHaveLength(0);
  const plain = q.relation.sourceDomain(parent, "plain"), required = q.relation.sourceDomain(parent, "required");
  expect(Array.from(plain.originalEdges())).toEqual([plainEdge, foreign]);
  expect(Array.from(required.originalEdges())).toEqual([marked]);
  expect(selectedChoices(Array.from(plain.daughters(foreign))[0].left)).toEqual([1]);
  expect(selectedChoices(Array.from(required.daughters(marked))[0].left)).toEqual([0]);
  expect(Array.from(plain.daughters(marked))).toHaveLength(0);
  expect(Array.from(required.daughters(plainEdge))).toHaveLength(0);
});

it("projects proven singleton arms once and admits only newly matched pairs on growth", () => {
  const f = fixture(), q = view(true).relation;
  const a = f.join(f.leaf(0, [0]), f.leaf(1, [0])), b = f.join(f.leaf(2, [0]), f.leaf(3, [0]));
  const parent = f.join(a, b), edge = parent.edges[0];
  const equal = q.rows(parent).keys.get("0")!;
  expect(q.intersects([equal], "plain")).toBe(true);
  const delta = vi.spyOn(nativeCombinationStrategies.correlatedArmDelta, "run");
  const project = () => q.domain([equal], "plain");
  let initial: ReturnType<typeof project>;
  try {
    initial = project();
    expect(delta).not.toHaveBeenCalled();
  } finally { delta.mockRestore(); }
  function addOdd(node: ConstraintNode) {
    const extra = f.join(f.leaf(node.start, [1]), f.leaf(node.start + 1, [0])).edges[0];
    extra.mother = node; node.edges.push(extra);
    q.sourceEdge(node);
  }
  function pairs(domain: ReturnType<typeof project>) {
    return Array.from(domain.daughters(edge), arm => [
      Array.from(arm.left.originalEdges(), original => a.edges.indexOf(original)),
      Array.from(arm.right.originalEdges(), original => b.edges.indexOf(original))
    ]);
  }
  addOdd(a);
  expect(pairs(project())).toEqual([[[0], [0]]]);
  addOdd(b);
  expect(pairs(project())).toEqual([[[0], [0]], [[1], [1]]]);
  expect(pairs(initial)).toEqual([[[0], [0]]]);
});

it("partitions obligations over both original daughters without independent masks", () => {
  const f = fixture(), binder = view(true), q = view(true);
  function mixed(start: number) {
    const a = f.leaf(start, [0]), b = f.leaf(start + 1, [0]), node = f.join(a, b);
    const marked = f.join(a, b).edges[0];
    marked.leftQuery = binder.relation.rows(a).rows[0]; marked.mother = node; node.edges.push(marked);
    return node;
  }
  const left = mixed(0), right = mixed(2), parent = f.join(left, right), edge = parent.edges[0];
  const plain = Array.from(q.relation.sourceDomain(parent, "plain").daughters(edge));
  expect(plain).toHaveLength(1);
  expect(Array.from(plain[0].left.originalEdges())).toEqual([left.edges[0]]);
  expect(Array.from(plain[0].right.originalEdges())).toEqual([right.edges[0]]);
  const required = Array.from(q.relation.sourceDomain(parent, "required").daughters(edge));
  expect(required).toHaveLength(2);
  expect(Array.from(required[0].left.originalEdges())).toEqual([left.edges[1]]);
  expect(Array.from(required[0].right.originalEdges())).toEqual(right.edges);
  expect(Array.from(required[1].left.originalEdges())).toEqual([left.edges[0]]);
  expect(Array.from(required[1].right.originalEdges())).toEqual([right.edges[1]]);
  const row = q.relation.rows(parent).rows[0];
  const scoped = Array.from(q.relation.domain([row], "required").daughters(edge));
  expect(scoped).toHaveLength(2);
  expect(Array.from(scoped[0].left.originalEdges())).toEqual([left.edges[1]]);
  expect(Array.from(scoped[0].right.originalEdges())).toEqual(right.edges);
  expect(Array.from(scoped[1].left.originalEdges())).toEqual([left.edges[0]]);
  expect(Array.from(scoped[1].right.originalEdges())).toEqual([right.edges[1]]);
  expect(q.relation.domain([row], "plain").scope).not.toBe(q.relation.domain([row], "required").scope);
});

it("advances required source support through an unchanged parent with immutable old cuts", () => {
  const f = fixture(), binder = view(true), q = view(true);
  const a = f.leaf(0, [0]), b = f.leaf(1, [0]), source = f.join(a, b);
  const parent = f.join(source, f.leaf(2, [0])), edge = parent.edges[0];
  const oldPlain = q.relation.sourceDomain(parent, "plain");
  const oldRequired = q.relation.sourceDomain(parent, "required");
  expect(Array.from(oldRequired.originalEdges())).toHaveLength(0);
  const before = q.relation.stats.domainPairs;
  let previous = oldRequired;
  let previousPair: ConstraintQueryChange["current"] | undefined;
  for (let i = 1; i <= 32; i++) {
    const child = f.leaf(0, [2 * i]), added = f.join(child, b).edges[0];
    added.leftQuery = binder.relation.rows(child).rows[0];
    added.mother = source; source.edges.push(added);
    q.relation.sourceEdge(source);
    const required = q.relation.sourceDomain(parent, "required");
    expect(required.scope).toBe(oldRequired.scope);
    const pairs = Array.from(required.daughters(edge));
    expect(pairs).toHaveLength(1);
    const changes = Array.from(required.changesSince(previous));
    expect(changes).toHaveLength(1);
    expect(changes[0].edge).toBe(edge);
    expect(changes[0].previous).toBe(previousPair);
    expect(changes[0].current).toBe(pairs[0]);
    previous = required; previousPair = pairs[0];
    expect(Array.from(pairs[0].left.originalEdges())).toHaveLength(i);
    expect(Array.from(oldRequired.originalEdges())).toHaveLength(0);
    if ((i & (i - 1)) === 0)
      expect(q.relation.stats.domainPairs - before).toBeLessThanOrEqual(2 * i);
  }
  const changes = Array.from(previous.changesSince(oldRequired));
  expect(changes).toHaveLength(32);
  for (let i = 1; i < changes.length; i++) expect(changes[i].previous).toBe(changes[i - 1].current);
  expect(Array.from(previous.changesSince())).toEqual([{ edge, current: previousPair }]);
  expect(Array.from(oldRequired.changesSince(previous))).toHaveLength(0);
  expect(Array.from(oldRequired.originalEdges())).toHaveLength(0);
  expect(q.relation.sourceDomain(parent, "plain")).toBe(oldPlain);
  expect(q.relation.stats.native).toBe(0);
  expect(q.relation.stats.pairs).toBe(0);
  expect(q.relation.stats.rows).toBe(0);
});

it("retains a selected plain source group and reopens an existing proof on inclusion", () => {
  const f = fixture(), q = view(true), binder = view(true);
  const a = f.leaf(0, [0]), b = f.leaf(1, [0]), child = f.join(a, b);
  const required = f.join(a, b).edges[0];
  required.leftQuery = binder.relation.rows(a).rows[0]; required.mother = child; child.edges.push(required);
  const late = f.join(f.leaf(0, [2]), b).edges[0];
  late.mother = child; child.edges.push(late);
  const base = q.relation.source(child, [], "plain");
  expect(q.relation.source(child, [], "plain")).toBe(base);
  const group = q.relation.group(base, "plain-I");
  expect(q.relation.group(base, "plain-I")).toBe(group);
  expect(group.include(child.edges[0])).toBe(true);
  expect(group.include(child.edges[0])).toBe(false);
  const parent = f.join(child, f.leaf(2, [0])), edge = parent.edges[0];
  edge.leftSource = group;
  const row = q.relation.rows(parent).rows[0];
  const old = q.relation.domain([row]), oldChild = Array.from(old.daughters(edge))[0].left;
  expect(Array.from(oldChild.originalEdges())).toEqual([child.edges[0]]);
  expect(q.relation.intersects([row], "required")).toBe(false);
  expect(Array.from(q.relation.sourceDomain(parent, "required").originalEdges())).toHaveLength(0);
  const proofs = f.proofs(parent), original = proofs.find(proof => proof.left!.edge === child.edges[0])!;
  const later = proofs.find(proof => proof.left!.edge === late)!;
  const prohibited = proofs.find(proof => proof.left!.edge === required)!;
  expect(q.relation.accepts(row, original)).toBe(true);
  expect(q.relation.accepts(row, later)).toBe(false);
  expect(q.relation.accepts(row, prohibited)).toBe(false);
  const before = q.relation.stats.pairs;
  expect(group.include(late)).toBe(true);
  const next = q.relation.domain([row]), nextChild = Array.from(next.daughters(edge))[0].left;
  expect(next.scope).toBe(old.scope);
  expect(Array.from(nextChild.originalEdges())).toEqual([child.edges[0], late]);
  expect(Array.from(oldChild.originalEdges())).toEqual([child.edges[0]]);
  expect(q.relation.accepts(row, later)).toBe(true);
  expect(q.relation.accepts(row, prohibited)).toBe(false);
  expect(q.relation.stats.pairs).toBe(before);
});

it("applies originating source restrictions before unknown in a different current operation", () => {
  const f = fixture(), operationA = {}, operationB = {};
  const origin = view(true, undefined, operationA), receiver = view(true, undefined, operationB);
  const first = f.leaf(0, [0]), last = f.leaf(1, [0]), child = f.join(first, last);
  const other = f.leaf(0, [1]), marked = f.join(other, last).edges[0];
  marked.leftQuery = origin.relation.rows(other).rows[0]; marked.mother = child; child.edges.push(marked);
  const group = origin.relation.group(origin.relation.source(child, [], "plain"), "ordinary-I");
  group.include(child.edges[0]);
  const parent = f.join(child, f.leaf(2, [0])); parent.edges[0].leftSource = group;
  const native = receiver.query.native;
  receiver.query.native = sign => Number(sign.synsem.head.dose!.value) === 1 ? null : native(sign);
  const rows = receiver.relation.rows(parent);
  expect(rows.unresolved).toBe(false);
  expect(rows.rows.map(row => row.active?.key)).toEqual(["0"]);
  const domain = receiver.relation.domain([rows.rows[0]]);
  expect(Array.from(Array.from(domain.daughters(parent.edges[0]))[0].left.originalEdges())).toEqual([child.edges[0]]);
  expect(Array.from(receiver.relation.sourceDomain(parent, "required").originalEdges())).toHaveLength(0);
});

it("wakes source readiness once when required support appears under the same semantic row", () => {
  const f = fixture(), binder = view(true), q = view(true);
  const a = f.leaf(0, [0]), b = f.leaf(1, [0]), child = f.join(a, b);
  const parent = f.join(child, f.leaf(2, [0])), rows = q.relation.rows(parent), row = rows.rows[0];
  const source = q.relation.source(parent, [row], "required"), old = source.snapshot();
  let ready = 0;
  const admit = () => {
    ready++;
    expect(Array.from(source.snapshot().originalEdges())).toEqual([parent.edges[0]]);
  };
  expect(source.whenNonempty(admit)).toBe(false);
  expect(source.whenNonempty(admit)).toBe(false);
  expect(q.relation.source(parent, [row], "plain").whenNonempty(admit)).toBe(true);
  expect(ready).toBe(0);
  const plain = f.join(f.leaf(0, [2]), b).edges[0];
  plain.mother = child; child.edges.push(plain); q.relation.sourceEdge(child);
  expect(ready).toBe(0);
  const before = q.relation.stats.pairs;
  const required = f.join(f.leaf(0, [4]), b).edges[0];
  required.leftQuery = binder.relation.rows(required.left).rows[0];
  required.mother = child; child.edges.push(required); q.relation.sourceEdge(child);
  expect(ready).toBe(1);
  expect(rows.rows).toEqual([row]);
  expect(q.relation.stats.pairs).toBe(before);
  expect(Array.from(old.originalEdges())).toHaveLength(0);
  expect(source.whenNonempty(admit)).toBe(true);
  q.relation.sourceEdge(child);
  expect(ready).toBe(1);
  expect(q.relation.stats.witnesses).toBe(0);
  expect(q.relation.stats.transfers).toBe(0);
});

it("publishes group-only source growth to an existing foreign query frontier", () => {
  const f = fixture(), receiver = view(true, undefined, {});
  const published: ConstraintNode[] = [];
  const origin = view(true, undefined, {}, node => {
    published.push(node); receiver.relation.sourceEdge(node);
  });
  const child = f.join(f.leaf(0, [0]), f.leaf(1, [0]));
  const group = origin.relation.group(origin.relation.source(child, [], "plain"), "selected-I");
  const parent = f.join(child, f.leaf(2, [0])); parent.edges[0].leftSource = group;
  const rows = receiver.relation.rows(parent), source = receiver.relation.source(parent), old = source.snapshot();
  let ready = 0;
  expect(source.whenNonempty(() => ready++)).toBe(false);
  expect(rows.rows).toHaveLength(0);
  expect(group.include(child.edges[0])).toBe(true);
  expect(published).toEqual([child]);
  expect(rows.rows.map(row => row.active?.key)).toEqual(["0"]);
  expect(ready).toBe(1);
  expect(Array.from(old.originalEdges())).toHaveLength(0);
  expect(group.include(child.edges[0])).toBe(false);
  expect(published).toEqual([child]);
  expect(ready).toBe(1);
  expect(receiver.relation.stats.witnesses).toBe(0);
  expect(receiver.transfers()).toBe(0);
});

it("invalidates only requested original source scopes and coalesces until their next cut", () => {
  const f = fixture(), q = view();
  const right = f.leaf(1, [0]), child = f.join(f.leaf(0, [0]), right);
  for (let i = 1; i <= 3; i++) {
    const edge = f.join(f.leaf(0, [2 * i]), right).edges[0];
    edge.mother = child; child.edges.push(edge);
  }
  const base = q.relation.source(child, [], "plain");
  const selected = q.relation.group(base, "selected"), other = q.relation.group(base, "other");
  selected.include(child.edges[0]); other.include(child.edges[0]);
  const parent = f.join(child, f.leaf(2, [0])), untouched = f.join(child, f.leaf(2, [0]));
  parent.edges[0].leftSource = selected; untouched.edges[0].leftSource = other;
  const source = q.relation.source(parent), unrelated = q.relation.source(untouched);
  const old = source.snapshot(), prior = unrelated.snapshot();
  let queued = 0, crossed = 0;
  const stop = source.onChange(() => queued++), stopOther = unrelated.onChange(() => crossed++);
  selected.include(child.edges[1]); selected.include(child.edges[2]);
  expect(queued).toBe(1);
  expect(crossed).toBe(0);
  const next = source.snapshot();
  expect(next.scope).toBe(old.scope);
  const currentChild = Array.from(next.daughters(parent.edges[0]))[0].left;
  const oldChild = Array.from(old.daughters(parent.edges[0]))[0].left;
  expect(Array.from(currentChild.originalEdges())).toEqual(child.edges.slice(0, 3));
  expect(Array.from(oldChild.originalEdges())).toEqual([child.edges[0]]);
  expect(unrelated.snapshot()).toBe(prior);
  selected.include(child.edges[3]);
  expect(queued).toBe(2);
  source.snapshot();
  stop(); stopOther();
  const late = f.join(f.leaf(0, [8]), right).edges[0];
  late.mother = child; child.edges.push(late); selected.include(late);
  expect(queued).toBe(2);
  expect(crossed).toBe(0);
  expect(q.relation.stats.native).toBe(0);
  expect(q.relation.stats.pairs).toBe(0);
});

it("does not invalidate queried source groups for an excluded original edge", () => {
  const f = fixture(), q = view(true);
  const right = f.leaf(1, [0]), child = f.join(f.leaf(0, [0]), right);
  const row = q.relation.rows(child).rows[0];
  const base = q.relation.source(child, [row], "plain");
  const selected = q.relation.group(base, "selected"), other = q.relation.group(base, "other");
  selected.include(child.edges[0]); other.include(child.edges[0]);
  const selectedCut = selected.snapshot(), otherCut = other.snapshot();
  let selectedChanges = 0, otherChanges = 0;
  selected.onChange(() => selectedChanges++); other.onChange(() => otherChanges++);
  const edge = f.join(f.leaf(0, [2]), right).edges[0];
  edge.mother = child; child.edges.push(edge);
  q.relation.sourceEdge(child);
  expect(q.relation.rows(child).rows).toEqual([row]);
  expect(selectedChanges).toBe(0);
  expect(otherChanges).toBe(0);
  expect(selected.snapshot()).toBe(selectedCut);
  expect(other.snapshot()).toBe(otherCut);
  selected.include(edge);
  expect(selectedChanges).toBe(1);
  expect(otherChanges).toBe(0);
  expect(Array.from(selected.snapshot().originalEdges())).toEqual(child.edges);
  expect(Array.from(selectedCut.originalEdges())).toEqual([child.edges[0]]);
  expect(other.snapshot()).toBe(otherCut);
});

it("projects the exact original source I and never defaults a constructed row to its packed cell", () => {
  const f = fixture(), q = view();
  const left = f.leaf(0, [0]), parent = f.join(left, f.leaf(1, [0]));
  parent.active = { key: "packed-cell" };
  const remaining = { left: parent.edges[0].left.active, right: parent.edges[0].right.active };
  const edge = { ...parent.edges[0], active: { key: "original-edge" }, projectionInputs: remaining };
  parent.edges[0] = edge;
  q.query.project = (source, active, current, start, end, premises) => {
    expect(source).toBe(descriptor);
    expect(premises).toBe(active === edge.active ? remaining : undefined);
    return { key: active.key + ":" + current.key + ":" + start + ":" + end };
  };
  const row = q.relation.rows(parent).rows[0];
  expect(q.relation.project(row, edge)).toEqual({ key: "original-edge:0:0:2" });
  expect(q.relation.project(row)).toBeNull();
  expect(q.relation.project(row, undefined)).toBeNull();
  const native = q.relation.rows(left).rows[0];
  expect(q.relation.project(native)).toEqual({ key: "source:0:0:1" });
});

it("records native source proof support at revision zero", () => {
  const f = fixture(), q = view(true), node = f.leaf(0, [0, 1]);
  const row = q.relation.rows(node).keys.get("0")!;
  const cut = q.relation.domain([row]);
  const proofs = f.proofs(node);
  expect(cut.revision).toBe(0);
  expect(cut.proofSupport(proofs[0], originalProofAccess).revision).toBe(0);
  expect(cut.proofSupport(proofs[1], originalProofAccess).revision).toBeUndefined();
});

it("finds the original support cut for a proof first read after later source growth", () => {
  const f = fixture(), q = view(), right = f.leaf(1, [0]);
  const child = f.join(f.leaf(0, [0]), right);
  const other = f.join(f.leaf(0, [1]), right).edges[0];
  other.mother = child; child.edges.push(other);
  const group = q.relation.group(q.relation.source(child), "late-proof");
  group.include(child.edges[0]);
  const parent = f.join(child, f.leaf(2, [0]));
  parent.edges[0].leftSource = group;
  const source = q.relation.source(parent), first = source.snapshot();
  group.include(other);
  const second = source.snapshot();
  const proofs = f.proofs(parent);
  expect(first.proofSupport(proofs[0], originalProofAccess).revision).toBe(first.revision);
  expect(first.proofSupport(proofs[1], originalProofAccess).revision).toBe(second.revision);
  expect(second.revision).toBeGreaterThan(first.revision);
  expect(first.proofSupport(proofs[0], originalProofAccess)).toBe(second.proofSupport(proofs[0], originalProofAccess));
});

it("requires both proof children in the same original paired support version", () => {
  const f = fixture(), q = view(true);
  const parent = f.join(f.leaf(0, [0, 1]), f.leaf(1, [0, 1]));
  const row = q.relation.rows(parent).keys.get("0")!;
  const cut = q.relation.domain([row]);
  let supported = 0;
  for (const proof of f.proofs(parent)) {
    const revision = cut.proofSupport(proof, originalProofAccess).revision;
    const equal = proof.left!.leafChoice === proof.right!.leafChoice;
    expect(revision !== undefined && revision <= cut.revision).toBe(equal);
    if (revision !== undefined) supported++;
  }
  // The first supported diagonal precedes the other entry's first
  // publication. Both mismatches and the second diagonal still need it.
  expect(q.relation.stats.sourceProofPairs).toBe(7);
  expect(supported).toBe(2);
});

for (const width of [1, 2, 4, 8, 16, 32]) {
  it("wakes only the exact missing proof across " + width + " source additions", () => {
    const f = fixture(), q = view(), right = f.leaf(1, [0]);
    const child = f.join(f.leaf(0, [0]), right);
    for (let i = 1; i < width; i++) {
      const edge = f.join(f.leaf(0, [i]), right).edges[0];
      edge.mother = child; child.edges.push(edge);
    }
    const group = q.relation.group(q.relation.source(child), "proof-wake");
    group.include(child.edges[0]);
    const parent = f.join(child, f.leaf(2, [0]));
    parent.edges[0].leftSource = group;
    const source = q.relation.source(parent), first = source.snapshot();
    const proofs = f.proofs(parent), wakes: number[] = [];
    const support = proofs.map((proof, index) => {
      const value = first.proofSupport(proof, originalProofAccess);
      expect(value.revision).toBe(index === 0 ? first.revision : undefined);
      value.onChange(() => wakes.push(index));
      return value;
    });
    const pairs = q.relation.stats.sourceProofPairs;
    for (let i = 1; i < width; i++) {
      group.include(child.edges[i]);
      const cut = source.snapshot();
      expect(wakes).toEqual(Array.from({ length: i }, (_, j) => j + 1));
      expect(support[i].revision).toBe(cut.revision);
      expect(support[0].revision).toBe(first.revision);
    }
    expect(q.relation.stats.sourceProofPairs - pairs).toBeLessThanOrEqual(2 * width);
    for (let i = 0; i < width; i++) {
      expect(support[i].revision).toBe(i + 1);
      expect(first.proofSupport(proofs[i], originalProofAccess)).toBe(support[i]);
    }
  });
}

it("rearms a proof still missing the opposite child after its first wake", () => {
  const f = fixture(), q = view();
  function side(start: number) {
    const tail = f.leaf(start + 1, [0]), node = f.join(f.leaf(start, [0]), tail);
    const later = f.join(f.leaf(start, [1]), tail).edges[0];
    later.mother = node; node.edges.push(later);
    const group = q.relation.group(q.relation.source(node), "proof-wake");
    group.include(node.edges[0]);
    return { node, group, later };
  }
  const left = side(0), right = side(2), parent = f.join(left.node, right.node);
  parent.edges[0].leftSource = left.group;
  parent.edges[0].rightSource = right.group;
  const source = q.relation.source(parent), first = source.snapshot();
  const proof = f.proofs(parent).find(p => p.left!.edge === left.later && p.right!.edge === right.later)!;
  const support = first.proofSupport(proof, originalProofAccess);
  let wakes = 0;
  const changed = () => wakes++;
  expect(support.revision).toBeUndefined();
  support.onChange(changed);
  left.group.include(left.later);
  const partial = source.snapshot();
  expect(wakes).toBe(1);
  expect(support.revision).toBeUndefined();
  support.onChange(changed);
  right.group.include(right.later);
  const complete = source.snapshot();
  expect(wakes).toBe(2);
  expect(support.revision).toBe(complete.revision);
  expect(complete.revision).toBeGreaterThan(partial.revision);
});

it("releases missing-proof listeners when their original Work epoch ends", () => {
  const f = fixture(), q = view(), child = f.join(f.leaf(0, [0]), f.leaf(1, [0]));
  const group = q.relation.group(q.relation.source(child), "released-proof");
  const parent = f.join(child, f.leaf(2, [0]));
  parent.edges[0].leftSource = group;
  const source = q.relation.source(parent), before = source.snapshot();
  const proof = f.proofs(parent)[0], old = before.proofSupport(proof, originalProofAccess);
  let notifications = 0;
  expect(old.revision).toBeUndefined();
  old.onChange(() => notifications++);
  before.releaseProofs(originalProofAccess);
  group.include(child.edges[0]);
  const after = source.snapshot();
  expect(notifications).toBe(0);
  expect(() => old.revision).toThrow("released proof epoch");
  const current = after.proofSupport(proof, originalProofAccess);
  expect(current === old).toBe(false);
  expect(current.revision).toBe(after.revision);
});

for (const width of [1, 2, 4, 8, 16, 32]) {
  it("indexes " + width + " original native choices once for proof support", () => {
    const f = fixture(), q = view();
    const node = f.leaf(0, Array.from({ length: width }, (_, index) => index));
    const cut = q.relation.source(node).snapshot(), proofs = f.proofs(node);
    for (const proof of proofs) expect(cut.proofSupport(proof, originalProofAccess).revision).toBe(0);
    for (let i = proofs.length - 1; i >= 0; i--)
      expect(cut.proofSupport(proofs[i], originalProofAccess).revision).toBe(0);
    expect(q.relation.stats.sourceProofNativeChoices).toBe(width);
  });
}


it("uses a sufficient current relation on the original edge with no primary interface", () => {
  const f = fixture(), left = f.leaf(0, [2, 4]), right = f.leaf(1, [6, 8]);
  const parent = f.join(left, right), edge = parent.edges[0], q = view();
  parent.active = { key: "packed-cell" };
  edge.active = undefined;
  const compose = q.query.compose, transfer = q.query.transfer;
  q.query.compose = (producer, active, left, right, start, split, end) => {
    expect(active).toBeUndefined();
    return compose(producer, active, left, right, start, split, end);
  };
  q.query.transfer = (producer, active, left, right, start, split, end) => {
    expect(active).toBeUndefined();
    return transfer(producer, active, left, right, start, split, end);
  };
  const domain = q.relation.rows(parent);
  expect(domain.unresolved).toBe(false);
  expect(domain.rows).toHaveLength(1);
  expect(q.relation.stats.pairs).toBe(1);
  expect(q.transfers()).toBe(0);
  const proofs = f.proofs(parent);
  expect(proofs).toHaveLength(4);
  for (const proof of proofs) {
    const current = q.relation.selected(domain.rows[0], proof) as Current;
    expect(current.left!.sign).toBe(left.nativeChoices![proof.left!.leafChoice!]);
    expect(current.right!.sign).toBe(right.nativeChoices![proof.right!.leafChoice!]);
    expect(proof.edge).toBe(edge);
  }
  expect(q.transfers()).toBe(4);
  expect(edge.active).toBeUndefined();
});

it("keeps a query requiring the absent primary interface unknown", () => {
  const f = fixture(), parent = f.join(f.leaf(0, [2]), f.leaf(1, [4])), q = view();
  parent.active = { key: "packed-cell" };
  parent.edges[0].active = undefined;
  const compose = q.query.compose;
  q.query.compose = (source, active, left, right, start, split, end) =>
    active ? compose(source, active, left, right, start, split, end) : null;
  const domain = q.relation.rows(parent);
  expect(domain.unresolved).toBe(true);
  expect(domain.rows).toHaveLength(1);
  expect(q.relation.selected(domain.rows[0], f.proofs(parent)[0])).toBeNull();
  expect(q.transfers()).toBe(0);
});

it("keeps the original split, missing interface and exact failed equation distinct", () => {
  const f = fixture(), q = view();
  const a = f.leaf(0, [0]), b = f.leaf(1, [0]), c = f.leaf(2, [0]);
  const left = f.join(a, b), right = f.join(b, c);
  const calls: [number, string | undefined][] = [];
  q.query.compose = (_producer, active, _left, _right, start, split, end) => {
    if (end - start < 3) return { key: "0" };
    calls.push([split, active?.key]);
    if (!active) return null;
    return active.key ? { key: String(split) } : undefined;
  };
  const parent = f.join(a, right);
  parent.edges.push({ left, right: c, mother: parent, active: parent.active });
  for (const active of [undefined, { key: "" }, { key: "" }])
    parent.edges.push({ left: a, right, mother: parent, active });
  const rows = q.relation.rows(parent);
  expect(rows.rows.map(row => row.active?.key)).toEqual(["1", "2", undefined]);
  expect(calls).toEqual([[1, "source"], [2, "source"], [1, undefined], [1, ""]]);
});
