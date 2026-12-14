import { expect, it } from "vitest";
import { compareAgendaOrder, pairAgendaOrder, RELEASE_PHASE, type AgendaOrder } from "../src/hpsg/agenda-order";
import { nativeDerivationReader } from "../src/hpsg/agenda-derivations";

interface Packed {
  order?: AgendaOrder;
  id?: number;
  pairs?: { left: Packed; right: Packed }[];
}
const daughters = (node: Packed) => node.pairs ?? [];
const leaf = (node: Packed) => node.order;
const atom = (index: number): Packed => ({ order: { kind: "lexical", index } });
const join = (left: Packed, right: Packed): Packed => ({ pairs: [{ left, right }] });

// Small explicit inputs for the exhaustive order oracle. The derivations
// themselves must come from the same reader used by the native forest.
function pairStream(left: Packed[], right: Packed[], rule: number) {
  const pairs: { left: Packed; right: Packed }[] = [];
  for (const l of left) for (const r of right) pairs.push({ left: l, right: r });
  return nativeDerivationReader<Packed>({ leaf, daughters, ruleIndex: () => rule })([{ pairs }]);
}

it("streams every native daughter pair in FIFO order despite owner switches and ties", () => {
  let state = 123456789;
  const next = (max: number) => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * max);
  };
  const inventory: AgendaOrder[] = [];
  for (let i = 0; i < 20; i++) inventory.push({ kind: "lexical", index: i });
  for (let i = 0; i < 140; i++) {
    inventory.push(pairAgendaOrder(inventory[next(inventory.length)], inventory[next(inventory.length)], next(5)));
  }
  for (let run = 0; run < 200; run++) {
    const sample = () => {
      const entries: { id: number; order: AgendaOrder }[] = [];
      const size = next(18) + 1;
      for (let i = 0; i < size; i++) entries.push({ id: i, order: inventory[next(inventory.length)] });
      return entries.sort((a, b) => compareAgendaOrder(a.order, b.order));
    };
    const left = sample(), right = sample(), rule = next(5), expected: AgendaOrder[] = [];
    for (const l of left) for (const r of right) expected.push(pairAgendaOrder(l.order, r.order, rule));
    expected.sort(compareAgendaOrder);
    const stream = pairStream(left, right, rule);
    const seen = new Set<string>();
    for (const order of expected) {
      const actual = stream.take()!;
      expect(compareAgendaOrder(actual.order, order)).toBe(0);
      seen.add(actual.left!.node.id + ":" + actual.right!.node.id);
    }
    expect(seen.size).toBe(expected.length);
    expect(stream.peek()).toBeUndefined();
  }
});

it("shares native subtrees across consumers without sharing cursor position", () => {
  interface Node { index?: number; pairs: Array<{ left: Node; right: Node }> }
  const first: Node = { index: 0, pairs: [] }, second: Node = { index: 1, pairs: [] };
  const third: Node = { index: 2, pairs: [] };
  const parent: Node = { pairs: [{ left: first, right: third }, { left: second, right: third }] };
  const demand = nativeDerivationReader<Node>({
    leaf: node => node.index === undefined ? undefined : { kind: "lexical", index: node.index },
    daughters: node => node.pairs,
    ruleIndex: () => 0
  });
  const a = demand([parent]), b = demand([parent]);
  const earliest = a.take(), later = a.take();
  expect(earliest).toBeDefined();
  expect(later).toBeDefined();
  expect(a.peek()).toBeUndefined();
  expect(b.take()).toBe(earliest);
  expect(b.take()).toBe(later);
  expect(b.peek()).toBeUndefined();
});

it.each([true, false])("orders a released partner after its owner's last visit (on left %s)", onLeft => {
  const first: AgendaOrder = { kind: "lexical", index: 0 };
  const last: AgendaOrder = { kind: "lexical", index: 1 };
  const released: AgendaOrder = { kind: "phrase", owner: last, phase: RELEASE_PHASE,
    partner: first, serial: 0, rule: 0 };
  // The staged phrase is after both lexical visits but before release.
  // It can meet the released sign on its own visit. Neither lexical sign can.
  const staged = pairAgendaOrder(first, last, 0);
  for (const orders of [[last, staged], [first, last, staged]]) {
    const waiting = orders.map(order => ({ order })), ready = [{ order: released }];
    const left = onLeft ? ready : waiting, right = onLeft ? waiting : ready;
    const stream = pairStream(left, right, 0);
    for (const expected of [staged, ...orders.slice(0, -1)]) {
      const row = stream.take()!;
      expect((onLeft ? row.right : row.left)!.order).toBe(expected);
    }
    expect(stream.peek()).toBeUndefined();
  }
});

it("seeks the first live partner across a packed family of earlier visits", () => {
  // Each fork contributes two choices. All 2^32 combinations finish
  // before the right input is born. Only the final edge can visit it.
  let touches = 0;
  const watched = (index: number): Packed => ({ order: { kind: "lexical", get index() {
    if (++touches > 50000) throw Error("expanded the earlier visits");
    return index;
  } } });
  let level: Packed[] = [];
  for (let i = 0; i < 32; i++) {
    const right = watched(4 * i + 2);
    level.push({ pairs: [{ left: watched(4 * i), right }, { left: watched(4 * i + 1), right }] });
  }
  while (level.length > 1) {
    const parents: Packed[] = [];
    for (let i = 0; i < level.length; i += 2) parents.push(join(level[i], level[i + 1]));
    level = parents;
  }
  const build = (depth: number, index: number): AgendaOrder => depth === 0
    ? { kind: "lexical", index }
    : pairAgendaOrder(build(depth - 1, index), build(depth - 1, index + 2 ** (depth - 1)), 0);
  const live = { left: { order: build(5, 1000) }, right: { order: build(5, 1032) } };
  const partner = pairAgendaOrder(build(6, 500), { kind: "lexical", index: 2000 }, 0);
  level[0].pairs!.push(live);
  const root = join(level[0], { order: partner });
  const stream = nativeDerivationReader<Packed>({ leaf, daughters, ruleIndex: () => 0 })([root]);
  const first = stream.peek()!;
  expect(stream.take()).toBe(first);
  expect(first.left!.left!.node).toBe(live.left);
  expect(compareAgendaOrder(first.order, pairAgendaOrder(build(6, 1000), partner, 0))).toBe(0);
});

it("keeps distinct tied alternatives and tests the right premise before pairing", () => {
  const a = atom(1), b = atom(1), end = atom(2);
  const choices: Packed = { pairs: [{ left: a, right: end }, { left: b, right: end }] };
  const root = join(atom(0), choices);
  const read = nativeDerivationReader<Packed>({
    leaf, daughters, rightPremise: node => node === root ? proof => proof.left?.node === b : undefined,
    ruleIndex: () => 0
  });
  const parent = read([root]);
  expect(parent.take()!.right!.left!.node).toBe(b);
  expect(parent.peek()).toBeUndefined();
  const other = read([choices]);
  expect(other.take()!.left!.node).toBe(a);
  expect(other.take()!.left!.node).toBe(b);
  expect(other.peek()).toBeUndefined();
});

it("only realizes requested proofs in an exponentially tied family", () => {
  let node = atom(0), touches = 0;
  for (let i = 0; i < 7; i++) node = { pairs: [{ left: node, right: node }, { left: node, right: node }] };
  const read = nativeDerivationReader<Packed>({
    leaf, daughters, rightPremise: () => () => {
      if (++touches > 256) throw Error("expanded the tied product");
      return true;
    },
    ruleIndex: () => 1
  });
  const stream = read([node]);
  const a = stream.take()!, b = stream.take()!;
  expect(a).not.toBe(b);
  expect(compareAgendaOrder(a.order, b.order)).toBe(0);
  const other = read([node]);
  expect(other.take()).toBe(a);
  expect(other.take()).toBe(b);
});

it("shares an exhausted right premise across left partners without affecting another consumer", () => {
  const end = atom(30), choices = Array.from({ length: 24 }, (_, i) => atom(i + 1));
  const right: Packed = { pairs: choices.map(left => ({ left, right: end })) };
  const roots = Array.from({ length: 16 }, () => join(atom(0), right));
  const other = join(atom(0), right);
  let checked = 0;
  const reject = () => { checked++; return false; };
  const read = nativeDerivationReader<Packed>({
    leaf, daughters, rightPremise: node => node === other ? proof => proof.left?.node === choices[8] :
      roots.indexOf(node) >= 0 ? reject : undefined,
    ruleIndex: () => 0
  });
  expect(read(roots).peek()).toBeUndefined();
  expect(checked).toBe(choices.length);
  const accepted = read([other]);
  expect(accepted.take()!.right!.left!.node).toBe(choices[8]);
  expect(accepted.peek()).toBeUndefined();
  expect(read([right]).take()).toBeDefined();
});

it.each([false, true])("discards a failed subtree before joining independent operands (left %s)", failedLeft => {
  const empty = atom(0), end = atom(64);
  const failed: Packed = { pairs: Array.from({ length: 32 }, (_, i) => ({ left: atom(i + 1), right: end })) };
  let other = join(empty, end);
  for (let i = 0; i < 7; i++) other = { pairs: [{ left: other, right: other }, { left: other, right: other }] };
  const roots = Array.from({ length: 16 }, () => failedLeft ? join(failed, other) : join(other, failed));
  let misses = 0, peers = 0;
  const read = nativeDerivationReader<Packed>({
    leaf, daughters, observe(proof) {
      if (proof.node === failed) { misses++; return undefined; }
      peers++;
      return () => proof.node;
    },
    ruleIndex: () => 0
  });
  expect(read(roots).take()).toBeUndefined();
  expect(misses).toBe(32);
  expect(peers).toBeLessThanOrEqual(8);
  // The owner of an unconstrained root can still ask for its proofs.
  expect(read([failed]).take()!.node).toBe(failed);
});

it("keeps distinct observations on either side and projects a premise before packing", () => {
  const keys = [{}, {}, {}];
  const end = atom(20);
  const branch = (): Packed => ({ pairs: Array.from({ length: 24 }, (_, i) => ({
    left: { ...atom(i >> 1), id: i }, right: end
  })) });
  const a = branch(), b = branch(), first = join(a, b), other = join(a, b);
  const read = nativeDerivationReader<Packed>({
    leaf, daughters,
    observe: proof => left => keys[proof.left!.node.id! % (left ? 2 : 3)],
    rightPremise: node => node === other ? proof => proof.left!.node.id! >= 12 : undefined,
    ruleIndex: () => 0
  });
  for (const target of [first, other, first]) {
    const cursor = read([target]);
    const pairs: number[] = [];
    for (let p = cursor.take(); p; p = cursor.take()) {
      const l = p.left!.left!.node.id!, r = p.right!.left!.node.id!;
      expect(r).toBeGreaterThanOrEqual(target === other ? 12 : 0);
      pairs.push(l % 2 * 3 + r % 3);
    }
    expect(pairs.sort()).toEqual([0, 1, 2, 3, 4, 5]);
  }
});
