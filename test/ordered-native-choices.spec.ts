import { expect, it } from "vitest";
import { nativeDerivationReader, type NativeDerivation, type NativeDerivationDomain, type NativeDerivationArm, type NativeDerivationEdge } from "../src/hpsg/agenda-derivations";
import { compareAgendaOrder, pairAgendaOrder, type AgendaOrder } from "../src/hpsg/agenda-order";

interface Node { orders?: readonly AgendaOrder[]; edges: Edge[]; scope: object }
interface Edge extends NativeDerivationEdge<Node> { ordinal: number }
const atom = (index: number): AgendaOrder => ({ kind:"lexical", index });
const leaf = (orders: readonly AgendaOrder[]): Node => ({ orders, edges: [], scope: {} });
const join = (left: Node, right: Node, ordinal: number): Node => ({ edges: [{ left, right, ordinal }], scope: {} });
const source = {
  leaf: (node: Node) => node.orders,
  daughters: (node: Node) => node.edges,
  ruleIndex: (edge: Edge) => edge.ordinal,
  observationScope: (node: Node) => node.scope,
};
function collect(cursor: { take(): NativeDerivation<Node, Edge> | undefined }) {
  const result: NativeDerivation<Node, Edge>[] = [];
  for (let value = cursor.take(); value; value = cursor.take()) result.push(value);
  return result;
}
it("selects actual source indexes in agenda order without erasing tied choices", () => {
  const first = atom(1), tied = atom(1), later = atom(5);
  const a = leaf([later, first, tied]), b = leaf([atom(8)]);
  const target = join(a, b, 3);
  const same = nativeDerivationReader(source);
  const selected = collect(same([target]));
  expect(selected.map(value => value.left?.leafChoice)).toEqual([1,2,0]);
  for (const value of selected) {
    expect(value.edge).toBe(target.edges[0]);
    expect(value.left?.order).toBe(a.orders![value.left!.leafChoice!]);
    expect(compareAgendaOrder(value.order, pairAgendaOrder(value.left!.order,b.orders![0],3))).toBe(0);
  }
  const again = collect(same([target]));
  expect(again.every((value,index) => value === selected[index])).toBe(true);
});

it("applies separate consumer observations even to an all-lexical grouped source", () => {
  const a = leaf([atom(1), atom(1)]), b = leaf([atom(3)]);
  const folded = join(a, b, 4), both = join(a, b, 6);
  const shared = {}, keys = [{},{}];
  const run = nativeDerivationReader({
    ...source,
    observe(proof, mother) {
      return () => mother === folded ? shared : keys[proof.leafChoice!];
    }
  });
  const selected = collect(run([folded, both]));
  expect(selected.filter(value => value.node === folded).map(value => value.left?.leafChoice)).toEqual([0]);
  expect(selected.filter(value => value.node === both).map(value => value.left?.leafChoice)).toEqual([0,1]);
});

it("a new reader binds the replacement native choice snapshot", () => {
  const a = leaf([atom(0), atom(2)]);
  const before = nativeDerivationReader(source)([a]);
  expect(before.take()?.leafChoice).toBe(0);
  a.orders = [atom(3), atom(1), atom(5)];
  expect(collect(before).map(value => value.order)).toEqual([atom(2)]);
  const current = collect(nativeDerivationReader(source)([a]));
  expect(current.map(value => value.leafChoice)).toEqual([1,0,2]);
});

type Domain = NativeDerivationDomain<Node, Edge>;
function choices(node: Node, ...indices: number[]): Domain {
  return { node, leafChoices: () => ({ values: indices, length: indices.length }), daughters: () => [] };
}
function support(node: Node, arms: ReadonlyMap<Edge, readonly NativeDerivationArm<Node,Edge>[]>): Domain {
  return { node, leafChoices: () => ({ values: [], length: 0 }), daughters: edge => arms.get(edge) ?? [] };
}

it.each([8, 32, 192])("seeks jointly allowed original supports, not the native product at width %i", count => {
  const a = leaf(Array.from({ length: count }, (_, index) => atom(index)));
  const b = leaf(Array.from({ length: count }, (_, index) => atom(index + count)));
  const target = join(a, b, 4), edge = target.edges[0];
  const left = choices(a, count - 1), right = choices(b, count - 1);
  const admitted = support(target, new Map([[edge, [{ left, right }]]]));
  const opened: Array<[Node, number]> = [];
  const read = nativeDerivationReader<Node, Edge>({
    ...source,
    leaf() { throw Error("scanned the whole lexical source"); },
    daughters: node => node.edges,
    nativeOrder(node, index) {
      opened.push([node, index]);
      return node.orders?.[index];
    },
    edgePosition() { return 0; }
  });
  const first = read([target], [admitted]);
  expect(first.peek()?.node).toBe(target);
  const proofs = collect(first);
  expect(opened).toEqual([[a, count - 1], [b, count - 1]]);
  expect(proofs).toHaveLength(1);
  expect(proofs[0].edge).toBe(edge);
  expect(proofs[0].left?.node).toBe(a);
  expect(proofs[0].right?.node).toBe(b);
  expect(proofs[0].left?.leafChoice).toBe(count - 1);
  expect(proofs[0].right?.leafChoice).toBe(count - 1);
  expect(proofs[0].order).toBe(pairAgendaOrder(a.orders![count - 1], b.orders![count - 1], 4));
  expect(read([target], [admitted]).take()).toBe(proofs[0]);
  expect(opened).toHaveLength(2);
});

it("retains source-edge and tie order through nested correlated restrictions", () => {
  const a = leaf([atom(0), atom(0), atom(0)]), b = leaf([atom(1), atom(1), atom(1)]);
  const side = leaf([atom(5), atom(5)]);
  const child = join(a, b, 1), [e0] = child.edges;
  const e1 = { left: a, right: b, ordinal: 1 };
  child.edges.push(e1);
  const root = join(child, side, 9), [r0] = root.edges;
  const low = support(child, new Map([
    [e1, [{ left: choices(a, 0), right: choices(b, 1) }]],
    [e0, [{ left: choices(a, 1), right: choices(b, 0) }]],
  ]));
  const high = support(child, new Map([
    [e0, [{ left: choices(a, 0, 2), right: choices(b, 2) }, { left: choices(a, 1), right: choices(b, 1) }]],
  ]));
  const joint = support(root, new Map([[r0, [
    { left: high, right: choices(side, 1) },
    { left: low, right: choices(side, 0) }
  ]]]));
  const orders = nativeDerivationReader<Node, Edge>({
    ...source, nativeOrder: (node, index) => node.orders?.[index],
    edgePosition: (node, edge) => node.edges.indexOf(edge)
  });
  function key(proof: NativeDerivation<Node, Edge>) {
    return [child.edges.indexOf(proof.left!.edge!), proof.left!.left!.leafChoice,
      proof.left!.right!.leafChoice, proof.right!.leafChoice].join(":");
  }
  const allow = new Set(["0:0:2:1","0:1:0:0","0:1:1:1","0:2:2:1","1:0:1:0"]);
  const standard = collect(orders([root])).filter(proof => allow.has(key(proof)));
  const selected = collect(orders([root], [joint]));
  expect(selected.map(key)).toEqual(standard.map(key));
  expect(selected).toHaveLength(5);
  for (let i = 0; i < selected.length; i++) {
    expect(selected[i].node).toBe(root);
    expect(selected[i].edge).toBe(r0);
    expect(selected[i].left?.edge).toBe(standard[i].left?.edge);
    expect(compareAgendaOrder(selected[i].order, standard[i].order)).toBe(0);
  }
  // The same original node can have a new exact support snapshot while
  // an existing reader remains bound to its earlier requested support.
  const revised = support(root, new Map([[r0,[{ left: low, right: choices(side, 1) }]]]));
  expect(collect(orders([root], [revised])).map(key)).toEqual(["0:1:0:1","1:0:1:1"]);
  expect(collect(orders([root], [joint])).map(key)).toEqual(standard.map(key));
});

it.each([4, 8, 16, 32])("reads original support linearly across %i mutually correlated constituents", count => {
  function make(start: number, end: number): [Domain, Domain] {
    if (start + 1 === end) {
      const node = leaf([atom(start * 2 + 1), atom(start * 2)]);
      return [choices(node, 0), choices(node, 1)];
    }
    const mid = (start + end) >>> 1, a = make(start, mid), b = make(mid, end);
    const node = join(a[0].node, b[0].node, 3), [edge] = node.edges;
    return [support(node, new Map([[edge, [{ left: a[0], right: b[0] }]]])),
      support(node, new Map([[edge, [{ left: a[1], right: b[1] }]]]))];
  }
  const [a, b] = make(0, count), root = a.node, edge = root.edges[0];
  const domain = support(root, new Map([[edge, [
    ...a.daughters(edge), ...b.daughters(edge),
  ]]]));
  const touched: number[] = [];
  const orders = nativeDerivationReader<Node, Edge>({
    ...source,
    leaf() { throw Error("scanned the unrestricted input"); },
    nativeOrder(node, index) {
      touched.push(index);
      return node.orders?.[index];
    }
  });
  const proofs = collect(orders([root], [domain]));
  expect(proofs).toHaveLength(2);
  expect(touched).toHaveLength(2 * count);
  const actual = proofs.map(proof => {
    const pending = [proof], leaves: number[] = [];
    while (pending.length) {
      const current = pending.pop()!;
      if (current.edge) pending.push(current.right!, current.left!);
      else leaves.push(current.leafChoice!);
    }
    return leaves;
  });
  expect(actual).toEqual([new Array(count).fill(1), new Array(count).fill(0)]);
});

it("visits only declared source-edge keys across sparse requests, without changing exact tie order", () => {
  const a = leaf([atom(0)]), b = leaf([atom(1)]);
  const root: Node = { scope: {}, edges: [] };
  const ordinal = new Map<Edge, number>();
  for (let i = 0; i < 192; i++) {
    const edge = { left: a, right: b, ordinal: 0 };
    root.edges.push(edge);
    ordinal.set(edge, i);
  }
  const left = choices(a, 0), right = choices(b, 0);
  const selected: Edge[] = [];
  let requests = 0, unscopedReads = 0, actualReads = 0;
  const counted = new Proxy(root.edges, {
    get(edges, key) {
      if (typeof key === "string" && /^\d+$/.test(key)) actualReads++;
      return Reflect.get(edges, key);
    }
  });
  const read = nativeDerivationReader<Node, Edge>({
    ...source,
    daughters(node) {
      if (node !== root) unscopedReads++;
      return node === root ? counted : node.edges;
    },
    nativeOrder: (node, index) => node.orders?.[index],
    edgePosition: (_node, edge) => ordinal.get(edge) ?? -1
  });
  function domain(indexed: boolean, ...edges: Edge[]): Domain {
    const picked = new Map(edges.map(edge => [edge, [{ left, right }]]));
    return {
      node: root, leafChoices: () => ({ values: [], length: 0 }),
      originalEdges: indexed ? () => picked.keys() : undefined,
      daughters(edge) {
        requests++;
        if (indexed && !picked.has(edge)) throw Error("visited an unrelated original edge");
        return picked.get(edge) ?? [];
      }
    };
  }
  for (let i = 128; i < 192; i++) {
    const edge = root.edges[i];
    expect(collect(read([root], [domain(false, edge)]))[0].edge).toBe(edge);
  }
  expect(requests).toBe(192 * 64);
  expect(actualReads).toBe(192 * 64);
  requests = 0; actualReads = 0;
  for (let i = 128; i < 192; i++) {
    const edge = root.edges[i];
    selected.push(collect(read([root], [domain(true, edge)]))[0].edge!);
  }
  expect(selected).toEqual(root.edges.slice(128));
  expect(requests).toBe(64);
  expect(actualReads).toBe(64);
  expect(unscopedReads).toBe(0);
  const ties = collect(read([root], [domain(true, root.edges[191], root.edges[14], root.edges[78])]));
  expect(ties.map(value => value.edge)).toEqual([root.edges[14], root.edges[78], root.edges[191]]);
  expect(requests).toBe(67);
  expect(actualReads).toBe(67);
  const foreign = { ...root.edges[14] };
  expect(() => read([root], [domain(true, foreign)]).take()).toThrow(TypeError);
});

it("enforces intrinsic paired edge restrictions even when the requested root is unrestricted", () => {
  const a = leaf([atom(1), atom(1), atom(1)]), b = leaf([atom(2), atom(2), atom(2)]);
  const root = join(a, b, 0), [first] = root.edges;
  const second: Edge = { left: a, right: b, ordinal: 0 };
  const empty: Edge = { left: a, right: b, ordinal: 0 };
  root.edges.push(second, empty);
  const restricted = new Map<Edge, readonly Partial<NativeDerivationArm<Node, Edge>>[]>([
    [first, [
      { left: choices(a, 2), right: choices(b, 0) },
      { left: choices(a, 0), right: choices(b, 2) }
    ]],
    [second, [{ left: choices(a, 2), right: choices(b, 2) }]],
    [empty, []]
  ]);
  const opened: Array<[Node, number]> = [];
  const read = nativeDerivationReader<Node, Edge>({
    ...source,
    leaf(node) { if (node.orders) throw Error("expanded unrestricted leaf"); return undefined; },
    originalEdgeDomains: edge => restricted.get(edge),
    nativeOrder(node, index) {
      opened.push([node, index]);
      return node.orders?.[index];
    }
  });
  const actual = collect(read([root]));
  expect(actual.map(proof => [proof.left?.leafChoice, proof.right?.leafChoice]))
    .toEqual([[0, 2], [2, 0], [2, 2]]);
  expect(actual.map(proof => proof.edge)).toEqual([first, first, second]);
  expect(opened.every(([, index]) => index === 0 || index === 2)).toBe(true);
  expect(actual.every(proof => proof.node === root && compareAgendaOrder(proof.order, actual[0].order) === 0)).toBe(true);
});

it("retains the unfiltered side of an original edge, including below an ordinary root", () => {
  const a = leaf([atom(0), atom(1), atom(2)]), b = leaf([atom(5), atom(6)]);
  const child = join(a, b, 0), [intrinsicEdge] = child.edges;
  const tail = leaf([atom(9)]);
  const root = join(child, tail, 3);
  const visits: Array<[Node, number]> = [];
  const read = nativeDerivationReader<Node, Edge>({
    ...source,
    originalEdgeDomains: edge => edge === intrinsicEdge ? [{ left: choices(a, 2) }] : undefined,
    nativeOrder(node, index) {
      visits.push([node, index]);
      return node.orders?.[index];
    }
  });
  const proofs = collect(read([root]));
  expect(proofs.map(proof => [proof.left?.left?.leafChoice, proof.left?.right?.leafChoice])).toEqual([[2, 0], [2, 1]]);
  expect(visits).toEqual([[a, 2]]);
  expect(proofs.every(proof => proof.edge === root.edges[0] && proof.left?.edge === intrinsicEdge)).toBe(true);
});

it("retains native choice identity across distinct overlapping immutable domains", () => {
  const left = leaf(Array.from({length: 64}, (_, index) => atom(index)));
  const right = leaf([atom(100), atom(100)]);
  const target = join(left, right, 7), edge = target.edges[0];
  const reads = new Map<Node, number>();
  const reader = nativeDerivationReader<Node, Edge>({
    ...source,
    leaf() { throw Error("scanned the whole native source"); },
    nativeOrder(node, index) {
      reads.set(node, (reads.get(node) ?? 0) + 1);
      return node.orders?.[index];
    },
    edgePosition: () => 0
  });
  let sharedLeft: NativeDerivation<Node, Edge> | undefined;
  let sharedRight: NativeDerivation<Node, Edge> | undefined;
  let allSame = true;
  for (let i = 1; i < 64; i++) {
    const leftDomain = choices(left, i, 0), rightDomain = choices(right, i % 2, 1 - i % 2);
    const domain = support(target, new Map([[edge, [{left: leftDomain, right: rightDomain}]]]));
    const proofs = collect(reader([target], [domain]));
    expect(proofs.map(p => [p.left!.leafChoice, p.right!.leafChoice])).toEqual([[0,0],[0,1],[i,0],[i,1]]);
    expect(proofs.every(p => p.edge === edge && p.left!.node === left && p.right!.node === right)).toBe(true);
    sharedLeft ??= proofs[0].left;
    sharedRight ??= proofs[0].right;
    allSame = allSame && proofs[0].left === sharedLeft && proofs[0].right === sharedRight;
  }
  expect([reads.get(left), reads.get(right)]).toEqual([64, 2]);
  expect(allSame).toBe(true);
  // New reader (source revision) must not keep the old payload reference.
  const revised = nativeDerivationReader(source);
  left.orders = [atom(77)];
  expect(revised([left]).take()?.order).toBe(left.orders[0]);
});

it("keeps old cuts exact when one canonical query scope gains original support", () => {
  const a = leaf([atom(1), atom(1)]), b = leaf([atom(3), atom(3)]);
  const root = join(a, b, 7), [edge] = root.edges;
  const scope = {}, leftScope = {}, right = choices(b, 1);
  const leftBefore: Domain = {...choices(a, 0), scope: leftScope};
  const leftAfter: Domain = {...choices(a, 0, 1), scope: leftScope};
  let reads = 0;
  const cut = (left: Domain): Domain => ({
    node: root, scope, leafChoices: () => ({ values: [], length: 0 }),
    *daughters(candidate) {
      reads++;
      if (candidate === edge) yield {left, right};
    }
  });
  const before = cut(leftBefore), after = cut(leftAfter);
  const read = nativeDerivationReader<Node, Edge>({
    ...source, nativeOrder: (node, index) => node.orders?.[index],
  });
  const saved = read([root], [before]), first = saved.peek();
  const updated = collect(read([root], [after]));
  expect(updated.map(p => [p.left!.leafChoice, p.right!.leafChoice])).toEqual([[0,1],[1,1]]);
  expect(collect(saved)).toEqual([first]);
  expect(collect(read([root], [before]))[0]).toBe(first);
  expect(updated[0].left).toBe(first?.left);
  expect(updated[0].right).toBe(first?.right);
  expect(reads).toBe(2);
});
