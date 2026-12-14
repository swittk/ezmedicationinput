import { expect, it } from "vitest";
import { nativeDerivationReader } from "../src/hpsg/agenda-derivations";
import { phraseAgendaOrder, ownerChain, compareAgendaOrder, visitBeforeBirth, pairAgendaOrder, RELEASE_PHASE, type AgendaOrder } from "../src/hpsg/agenda-order";

it("puts newly enabled partners after the completed agenda and before their own successors", () => {
  const early: AgendaOrder = { kind: "lexical", index: 0 };
  const last: AgendaOrder = { kind: "lexical", index: 1 };
  const before = pairAgendaOrder(early, last, 0);
  const event = (serial: number, partner: AgendaOrder): AgendaOrder => ({
    kind: "phrase", owner: before, phase: RELEASE_PHASE, partner, rule: 0, serial,
  });
  // The fixed signs can be requested in the reverse of their lexical order.
  const a = event(0, last), b = event(1, early);
  const left = pairAgendaOrder(before, a, 0);
  const right = pairAgendaOrder(b, before, 0);
  expect(compareAgendaOrder(before, a)).toBeLessThan(0);
  expect(compareAgendaOrder(a, b)).toBeLessThan(0);
  expect(compareAgendaOrder(b, left)).toBeLessThan(0);
  expect(compareAgendaOrder(left, right)).toBeLessThan(0);
  // An ordinary adjacent result remains visible on its owner's other side.
  const ordinary = pairAgendaOrder(early, before, 0);
  if (ordinary.kind !== "phrase") throw new Error("missing adjacent result");
  expect(ordinary.owner).toBe(early);
});

it("compares shared immutable histories without rewalking their products", () => {
  function shared(depth: number, index = 0) {
    let order: AgendaOrder = { kind: "lexical", index };
    for (let i = 0; i < depth; i++) order = pairAgendaOrder(order, order, i % 3);
    return order;
  }
  const a = shared(128), b = shared(128), c = shared(128, 1);
  expect(compareAgendaOrder(a, b)).toBe(0);
  expect(compareAgendaOrder(a, c)).toBeLessThan(0);
  expect(compareAgendaOrder(c, b)).toBeGreaterThan(0);
  for (let i = 0; i < 32; i++) expect(compareAgendaOrder(a, b)).toBe(0);
});

it("compares long independently rebuilt owner chains without recursive calls", () => {
  function chain(depth: number) {
    let order: AgendaOrder = { kind: "lexical", index: 0 };
    const partner: AgendaOrder = { kind: "lexical", index: 1 };
    for (let i = 0; i < depth; i++)
      order = { kind: "phrase", owner: order, phase: RELEASE_PHASE, partner, rule: 1, serial: i };
    return order;
  }
  expect(compareAgendaOrder(chain(20000), chain(20000))).toBe(0);
});

it("matches the original ordering of independent finite event graphs", () => {
  function original(a: AgendaOrder, b: AgendaOrder): number {
    if (a === b) return 0;
    if (a.kind === "lexical") return b.kind === "lexical" ? a.index - b.index : -1;
    if (b.kind === "lexical") return 1;
    const owner = original(a.owner, b.owner);
    if (owner) return owner;
    if (a.phase !== b.phase) return a.phase - b.phase;
    if (a.phase !== 2 && a.phase !== 4) return a.serial - b.serial;
    return original(a.partner, b.partner) || a.rule - b.rule;
  }
  const events: AgendaOrder[] = [];
  let seed = 73526;
  const next = (n: number) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let i = 0; i < 23; i++) events.push({ kind: "lexical", index: i % 8 });
  for (let i = 0; i < 256; i++) {
    const owner = events[next(events.length)], partner = events[next(events.length)];
    events.push({ kind: "phrase", owner, partner, phase: 2 + next(5), rule: next(5), serial: next(7) });
    events.push({ ...events[events.length - 1] });
  }
  for (const a of events) for (const b of events) {
    expect(compareAgendaOrder(a, b)).toBe(original(a, b));
    expect(visitBeforeBirth(a, b)).toBe(b.kind !== "lexical" &&
      (original(a, b.owner) < 0 || original(a, b.owner) === 0 && b.phase === RELEASE_PHASE));
  }
});

it("retains each immutable owner path independently from partner histories", () => {
  const origin: AgendaOrder = { kind: "lexical", index: 7 };
  const partner: AgendaOrder = { kind: "lexical", index: 0 };
  let last: AgendaOrder = origin;
  const previous = ownerChain(last);
  expect(previous).toEqual({ depth: 0, origin });
  for (let depth = 1; depth <= 2048; depth++) {
    const current: AgendaOrder = { kind: "phrase", owner: last, partner, phase: 2, rule: 4, serial: 0 };
    const path = ownerChain(current);
    expect(path.depth).toBe(depth);
    expect(path.origin).toBe(origin);
    expect(ownerChain(current)).toBe(path);
    expect(compareAgendaOrder(last, current)).toBeLessThan(0);
    last = current;
  }
  expect(ownerChain(origin)).toBe(previous);
});

it("shares an immutable pair event by both daughters and production", () => {
  const left: AgendaOrder = { kind: "lexical", index: 1 };
  const right: AgendaOrder = { kind: "lexical", index: 2 };
  const first = pairAgendaOrder(left, right, 7);
  expect(pairAgendaOrder(left, right, 7)).toBe(first);
  expect(pairAgendaOrder(left, right, 8)).not.toBe(first);
  expect(pairAgendaOrder(right, left, 7)).not.toBe(first);
  const alias = { ...right };
  const rebuilt = pairAgendaOrder(left, alias, 7);
  expect(rebuilt).not.toBe(first);
  expect(compareAgendaOrder(rebuilt, first)).toBe(0);
});

it("keeps birth summaries out of visible fields and copied events", () => {
  const origin: AgendaOrder = { kind: "lexical", index: 3 };
  const first = phraseAgendaOrder(origin, 2, origin, 0, 0);
  const second = phraseAgendaOrder(first, 2, origin, 0, 0);
  expect(ownerChain(first)).toEqual({ depth: 1, origin });
  expect(ownerChain(second)).toEqual({ depth: 2, origin });
  expect(Object.keys(first)).toEqual(["kind", "owner", "phase", "partner", "rule", "serial"]);
  expect(JSON.stringify(first)).toBe(JSON.stringify({
    kind: "phrase", owner: origin, phase: 2, partner: origin, rule: 0, serial: 0,
  }));
  if (second.kind !== "phrase") throw new Error("missing phrase");
  const copy: AgendaOrder = { ...second, owner: origin };
  expect(ownerChain(copy)).toEqual({ depth: 1, origin });
  expect(compareAgendaOrder(copy, first)).toBe(0);
  expect(ownerChain(second).depth).toBe(2);
});

it("preserves serial priority for separately constructed release events", () => {
  const origin: AgendaOrder = { kind: "lexical", index: 2 };
  const a = phraseAgendaOrder(origin, RELEASE_PHASE, origin, 0, 3);
  const b = phraseAgendaOrder(origin, RELEASE_PHASE, origin, 8, 4);
  expect(a).not.toBe(b);
  expect(compareAgendaOrder(a, b)).toBe(-1);
  expect(ownerChain(a).depth).toBe(1);
});

it("indexes a shared leaf owner history once across distinct proof nodes", () => {
  for (const width of [1, 128]) {
    const origin: AgendaOrder = { kind: "lexical", index: 4 };
    let order: AgendaOrder = origin;
    let reads = 0;
    for (let depth = 0; depth < 64; depth++) {
      const previous: AgendaOrder = order;
      order = {
        kind: "phrase", get owner(): AgendaOrder { reads++; return previous; },
        phase: RELEASE_PHASE, partner: origin, rule: 0, serial: 0,
      };
    }
    const nodes: { order: AgendaOrder }[] = [];
    for (let i = 0; i < width; i++) nodes.push({ order });
    const reader = nativeDerivationReader<{ order: AgendaOrder }>({
      leaf: node => node.order, daughters: () => [], ruleIndex: () => 0
    })(nodes);
    let count = 0;
    for (let value = reader.take(); value; value = reader.take()) {
      expect(value.order).toBe(order);
      count++;
    }
    expect(count).toBe(width);
    expect(reads).toBe(64);
  }
});

it("shares proven equality across distinct immutable order histories", () => {
  const observed: { width: number; first: number; repeated: number }[] = [];
  for (const width of [16, 32, 64]) {
    const root: AgendaOrder = { kind: "lexical", index: 0 };
    let reads = 0;
    function history(seed: number): AgendaOrder {
      let previous: AgendaOrder[] = [];
      for (let i = 0; i < width; i++) previous.push(root);
      const next = () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return Math.floor(seed / 4294967296 * width);
      };
      for (let depth = 0; depth < 24; depth++) {
        const current: AgendaOrder[] = [];
        for (let i = 0; i < width; i++) {
          const owner: AgendaOrder = previous[next()], partner: AgendaOrder = previous[next()];
          current.push({
            kind: "phrase", get owner(): AgendaOrder { reads++; return owner; },
            get partner(): AgendaOrder { reads++; return partner; }, phase: 2, rule: 0, serial: 0,
          });
        }
        previous = current;
      }
      return previous[0];
    }
    const a = history(83422), b = history(97251);
    expect(compareAgendaOrder(a, b)).toBe(0);
    const first = reads;
    reads = 0;
    expect(compareAgendaOrder(b, a)).toBe(0);
    observed.push({ width, first, repeated: reads });
  }
  for (const value of observed) expect(value.repeated).toBeLessThanOrEqual(4);
  for (let i = 1; i < observed.length; i++)
    expect(observed[i].first).toBeLessThanOrEqual(observed[i - 1].first * 2.2);
});

it("keeps distinct productions ordered after transitive history equality", () => {
  function history() {
    let value: AgendaOrder = { kind: "lexical", index: 3 };
    for (let i = 0; i < 128; i++)
      value = { kind: "phrase", owner: value, partner: value, phase: 2, rule: i % 3, serial: 0 };
    return value;
  }
  const a = history(), b = history(), c = history();
  expect(compareAgendaOrder(a, b)).toBe(0);
  expect(compareAgendaOrder(b, c)).toBe(0);
  expect(compareAgendaOrder(c, a)).toBe(0);
  if (c.kind !== "phrase") throw new Error("missing phrase");
  const later = { ...c, rule: c.rule + 1 };
  expect(compareAgendaOrder(later, a)).toBeGreaterThan(0);
  expect(compareAgendaOrder(a, later)).toBeLessThan(0);
  expect(compareAgendaOrder(c, later)).toBeLessThan(0);
});


it("uses each producer ordinal and retains distinct consumer observations of one child", () => {
  interface Node {
    order?: AgendaOrder;
    rule: number;
    scope: object;
    edges: Edge[];
  }
  interface Edge { left: Node; right: Node; ordinal: number }
  function leaf(index: number): Node {
    return { order: { kind: "lexical", index }, rule: -1, scope: {}, edges: [] };
  }
  const a = leaf(0), b = leaf(1), alternative = leaf(1), c = leaf(2);
  const child: Node = { rule: 3, scope: {}, edges: [
    { left: a, right: b, ordinal: 3 }, { left: a, right: alternative, ordinal: 3 }
  ] };
  const folded: Node = { rule: 7, scope: {}, edges: [{ left: child, right: c, ordinal: 7 }] };
  const distinct: Node = { rule: 11, scope: {}, edges: [{ left: child, right: c, ordinal: 11 }] };
  const shared = {};
  const read = nativeDerivationReader<Node, Edge>({
    leaf: node => node.order,
    daughters: node => node.edges,
    ruleIndex: edge => edge.ordinal,
    observationScope: mother => mother.scope,
    observe: (proof, mother) => () => mother === folded ? shared : proof.right?.node ?? proof.node,
  })([folded, distinct]);
  const found = [];
  for (let proof = read.take(); proof; proof = read.take()) found.push(proof);
  expect(found.filter(proof => proof.node === folded)).toHaveLength(1);
  const separate = found.filter(proof => proof.node === distinct);
  expect(separate).toHaveLength(2);
  expect(new Set(separate.map(proof => proof.left!.right!.node))).toEqual(new Set([b, alternative]));
  for (const proof of found) {
    const childOrder = pairAgendaOrder(a.order!, b.order!, 3);
    expect(compareAgendaOrder(proof.left!.order, childOrder)).toBe(0);
    expect(proof.edge).toBe(proof.node.edges[0]);
    expect(proof.left!.edge?.right).toBe(proof.left!.right!.node);
    expect(compareAgendaOrder(proof.order, pairAgendaOrder(childOrder, c.order!, proof.node.rule))).toBe(0);
  }
});
