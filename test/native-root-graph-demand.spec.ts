import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { emptySynsem, type HpsgActiveConstraint, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

interface Count extends HpsgActiveConstraint { count: number }
function sign(start: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: start + 1 };
  return {
    type: "word-sign", span: { start, end: start + 1 }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score: 1, evidence: [],
    consumedTokenIndices: [start]
  };
}
function ordersFor(native: HpsgSign[]) {
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  native.forEach((value, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(value, { created: event, first: event });
  });
  return orders;
}
function sequence(first: number, calls: string[], bounded = true, ranked = true): HpsgPhraseRule<object> {
  const rule: HpsgPhraseRule<object> = {
    id: "test.source-sequence", admission: "exhaustive",
    restricted: {
      nativeConstraintEdges: () => true,
      classify: (_context, value): Count | undefined =>
        value.span.start >= first ? { key: "leaf", count: 1 } : undefined,
      daughterRoles: active => ({ left: 1, right: active.key === "leaf" ? 1 : 0 }),
      constructedRoles: bounded ? (_context, producer) =>
        producer === rule.restricted ? { left: 1, right: 0 } : { left: 0, right: 0 } : undefined,
      project: () => undefined,
      ranking: ranked ? { memberFeatures: () => 1, memberCount: active => (active as Count).count,
        scoreIncrement: 0, evidenceIncrement: 0 } : undefined,
      compose(_context, left, right, start, split, end): Count | undefined {
        calls.push(start + "/" + split + "/" + end);
        if (right.key !== "leaf") return;
        return { key: "group", count: (left as Count).count + (right as Count).count };
      }
    },
    combine: () => undefined
  };
  return rule;
}
function emptyReceiver(): HpsgPhraseRule<object> {
  return {
    id: "test.empty-receiver", admission: "exhaustive",
    restricted: {
      nativeConstraintEdges: () => true, classify: () => undefined, compose: () => undefined,
      daughterRoles: () => ({ left: 0, right: 0 }),
      constructedRoles: () => ({ left: 0, right: 0 }), project: () => undefined
    }, combine: () => undefined
  };
}
function build(native: HpsgSign[], rules: HpsgPhraseRule<object>[]) {
  return constraintForest({}, { lexicalRules: [], phraseRules: rules }, new Set(rules),
    native, native.length, (_type, _synsem, _tokens, score, _proofs, prior) => score - prior.score,
    ordersFor(native), true);
}

it.each([2, 4, 8])("requests only complete-prefix incidences for %i independent native leaves", width => {
  const calls: string[] = [], native = Array.from({ length: width }, (_, i) => sign(i));
  const forest = build(native, [sequence(0, calls), emptyReceiver()]);
  expect(calls).toEqual(Array.from({ length: width - 1 }, (_, i) => "0/" + (i + 1) + "/" + (i + 2)));
  expect(forest.stats.filteringPairs).toBe(width - 1);
  expect(forest.stats.roleMatches).toBe(2 * width - 3);
  expect(forest.stats.nodes).toBe(width - 1);
  expect(forest.completeInterfaces).toBe(true);
});

it("keeps unknown constructed roles open instead of inferring them from native roles", () => {
  const calls: string[] = [], native = [0, 1, 2, 3].map(sign);
  const forest = build(native, [sequence(0, calls, false), emptyReceiver()]);
  expect(calls).toHaveLength(6);
  expect(forest.stats.nodes).toBe(6);
  expect(calls).toContain("1/2/3");
  expect(calls).toContain("1/3/4");
});

it("propagates the receiving goal to the foreign source's actual nonzero start", () => {
  const calls: string[] = [], received: string[] = [], native = [0, 1, 2, 3].map(sign);
  const source = sequence(1, calls);
  const receiver: HpsgPhraseRule<object> = {
    id: "test.foreign-right", admission: "exhaustive",
    restricted: {
      nativeConstraintEdges: () => true,
      classify: (_context, value) => value === native[0] ? { key: "head" } : undefined,
      daughterRoles: active => ({ left: active.key === "head" ? 1 : 0, right: active.key === "tail" ? 1 : 0 }),
      constructedRoles: (_context, producer) => ({ left: 0, right: producer === source.restricted ? 1 : 0 }),
      project: (_context, producer, active) =>
        producer === source.restricted && active.key === "group" ? { key: "tail" } : undefined,
      compose(_context, left, right, start, split, end) {
        received.push(start + "/" + split + "/" + end);
        return left.key === "head" && right.key === "tail" ? { key: "complete" } : undefined;
      }
    }, combine: () => undefined
  };
  const forest = build(native, [source, receiver]);
  expect(calls).toEqual(["1/2/3", "1/3/4"]);
  expect(received).toEqual(["0/1/4"]);
  expect(forest.stats.nodes).toBe(3);
  expect(forest.completeInterfaces).toBe(true);
});

it("reopens deferred native incidences once for later fragments in the same carrier", () => {
  const calls: string[] = [], native = [0, 1, 2, 3].map(sign);
  const forest = build(native, [sequence(0, calls), emptyReceiver()]);
  expect(calls).toHaveLength(3);
  forest.selectFragments(() => true);
  expect(calls).toHaveLength(6);
  expect(calls).toContain("1/2/3");
  expect(calls).toContain("2/3/4");
  expect(calls).toContain("1/3/4");
  expect(forest.stats.nodes).toBe(6);
  forest.selectFragments(() => true);
  expect(calls).toHaveLength(6);
});

it.each([2, 4, 8])("uses the same prefix graph for an unranked single producer with %i leaves", width => {
  const calls: string[] = [], native = Array.from({ length: width }, (_, i) => sign(i));
  const forest = build(native, [sequence(0, calls, true, false)]);
  expect(calls).toEqual(Array.from({ length: width - 1 }, (_, i) => "0/" + (i + 1) + "/" + (i + 2)));
  expect(forest.stats.filteringPairs).toBe(width - 1);
  expect(forest.stats.roleMatches).toBe(2 * width - 3);
  expect(forest.stats.nodes).toBe(width - 1);
  expect(forest.completeInterfaces).toBe(true);
});

it.each([false, true])("keeps absent native roles conservative beside a bounded receiver (constructed bound %s)", bounded => {
  const calls: string[] = [], native = [0, 1, 2, 3].map(sign);
  const source = sequence(0, calls, bounded, false);
  delete source.restricted!.daughterRoles;
  const forest = build(native, [source, emptyReceiver()]);
  expect(forest.completeInterfaces).toBe(true);
  expect(forest.stats.nodes).toBe(bounded ? 3 : 6);
  expect(calls).toContain("0/1/2");
  expect(calls).toContain("0/2/3");
  expect(calls).toContain("0/3/4");
  forest.selectComplete(() => {}, () => false);
  forest.selectFragments(() => true);
  expect(forest.stats.nodes).toBe(6);
  expect(calls).toContain("1/2/3");
  expect(calls).toContain("2/3/4");
  expect(calls).toContain("1/3/4");
  expect(new Set(calls).size).toBe(calls.length);
  const once = calls.slice();
  forest.selectFragments(() => true);
  expect(calls).toEqual(once);
});


function executableBoundarySource(first: number, calls: string[], made: HpsgSign[], bounded = true) {
  const source = sequence(first, calls, bounded, false);
  source.combine = (_context, left, right) => {
    const synsem = emptySynsem();
    synsem.head.dose = { value: (left.synsem.head.dose?.value ?? 0) + (right.synsem.head.dose?.value ?? 0) };
    const value: HpsgSign = {
      type: "phrase-sign", span: { start: left.span.start, end: right.span.end }, tokens: [], synsem,
      fs: signFeatureStructure("phrase-sign", synsem), score: left.score + right.score, evidence: [],
      consumedTokenIndices: [...left.consumedTokenIndices, ...right.consumedTokenIndices]
    };
    made.push(value);
    return value;
  };
  return source;
}

it.each([2, 4, 8])("prepares only the source interval after an ordinary head with %i leaves", width => {
  const calls: string[] = [], made: HpsgSign[] = [];
  const native = Array.from({ length: width + 1 }, (_, i) => sign(i));
  const source = executableBoundarySource(1, calls, made);
  const forest = build(native, [source]);
  expect(calls).toEqual([]);
  expect(forest.stats.nodes).toBe(0);
  const cut = forest.prepareBoundary(1, false), nodes = Array.from(cut);
  expect(calls).toEqual(Array.from({ length: width - 1 }, (_, i) => "1/" + (i + 2) + "/" + (i + 3)));
  expect(nodes.map(node => [node.start, node.end])).toEqual(
    Array.from({ length: width }, (_, i) => [1, i + 2]));
  expect(nodes[0].nativeChoices![0]).toBe(native[1]);
  expect(nodes.every(node => node.producer!.plan.constraint!.production === source.restricted)).toBe(true);
  expect(made).toEqual([]);
  expect(forest.output).toEqual([]);
  const work = { ...forest.stats }, edges = nodes.map(node => node.edges.slice());
  const again = Array.from(forest.prepareBoundary(1, false));
  expect(again).toEqual(nodes);
  again.forEach((node, i) => {
    expect(node).toBe(nodes[i]);
    node.edges.forEach((edge, j) => expect(edge).toBe(edges[i][j]));
  });
  expect(forest.stats).toEqual(work);
  const delivered: HpsgSign[] = [], root = nodes[nodes.length - 1];
  const reader = forest.requestSources([{ node: root }], value => delivered.push(value));
  expect(made).toEqual([]);
  while (reader.take()) { /* existing original Work frontier */ }
  reader.close();
  expect(delivered).toHaveLength(1);
  expect(delivered[0]).toBe(made[made.length - 1]);
  expect(delivered[0].span).toEqual({ start: 1, end: width + 1 });
  expect(made).toHaveLength(width - 1);
  expect(Array.from(cut)).toEqual(nodes);
});

it.each([2, 4, 8])("prepares the original left source before an ordinary tail with %i leaves", width => {
  const calls: string[] = [], made: HpsgSign[] = [];
  const native = Array.from({ length: width + 1 }, (_, i) => sign(i));
  const source = executableBoundarySource(0, calls, made);
  source.restricted!.classify = (_context, value): Count | undefined =>
    value.span.end <= width ? { key: "leaf", count: 1 } : undefined;
  source.restricted!.daughterRoles = active => ({ left: active.key === "leaf" ? 1 : 0, right: 1 });
  source.restricted!.constructedRoles = (_context, producer) =>
    producer === source.restricted ? { left: 0, right: 1 } : { left: 0, right: 0 };
  source.restricted!.compose = (_context, left, right, start, split, end): Count | undefined => {
    calls.push(start + "/" + split + "/" + end);
    if (left.key !== "leaf") return;
    return { key: "group", count: (left as Count).count + (right as Count).count };
  };
  const forest = build(native, [source]);
  expect(calls).toEqual([]);
  const nodes = Array.from(forest.prepareBoundary(width, true));
  expect(calls).toEqual(Array.from({ length: width - 1 }, (_, i) =>
    (width - i - 2) + "/" + (width - i - 1) + "/" + width));
  expect(nodes.map(node => [node.start, node.end])).toEqual(
    Array.from({ length: width }, (_, i) => [width - i - 1, width]));
  expect(nodes[0].nativeChoices![0]).toBe(native[width - 1]);
  expect(made).toEqual([]);
  const delivered: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: nodes[nodes.length - 1] }], value => delivered.push(value));
  expect(made).toEqual([]);
  while (reader.take()) { /* existing original Work frontier */ }
  reader.close();
  expect(delivered).toHaveLength(1);
  expect(delivered[0]).toBe(made[made.length - 1]);
  expect(delivered[0].span).toEqual({ start: 0, end: width });
  expect(made).toHaveLength(width - 1);
});

it("keeps disconnected native source regions closed until their own boundary request", () => {
  const calls: string[] = [], made: HpsgSign[] = [], native = Array.from({ length: 8 }, (_, i) => sign(i));
  const source = executableBoundarySource(1, calls, made);
  const classify = source.restricted!.classify;
  source.restricted!.classify = (context, value, identity, features, shared) =>
    value.span.start === 4 ? undefined : classify(context, value, identity, features, shared);
  const forest = build(native, [source]);
  const first = forest.prepareBoundary(1, false), firstNodes = Array.from(first);
  expect(calls).toEqual(["1/2/3", "1/3/4"]);
  expect(made).toEqual([]);
  const firstDelivered: HpsgSign[] = [];
  const firstReader = forest.requestSources([{ node: firstNodes[2] }], value => firstDelivered.push(value));
  while (firstReader.take()) { /* existing original Work frontier */ }
  firstReader.close();
  expect(made).toHaveLength(2);
  expect(firstDelivered[0]).toBe(made[1]);
  const later = Array.from(forest.prepareBoundary(5, false));
  expect(calls).toEqual(["1/2/3", "1/3/4", "5/6/7", "5/7/8"]);
  expect(made).toHaveLength(2);
  expect(Array.from(first)).toEqual(firstNodes);
  const secondDelivered: HpsgSign[] = [];
  const secondReader = forest.requestSources([{ node: later[2] }], value => secondDelivered.push(value));
  while (secondReader.take()) { /* same frontier after earlier invocation work */ }
  secondReader.close();
  expect(secondDelivered).toHaveLength(1);
  expect(secondDelivered[0]).toBe(made[3]);
  expect(secondDelivered[0].span).toEqual({ start: 5, end: 8 });
  const priorNodes = forest.stats.nodes;
  forest.all();
  expect(forest.stats.nodes).toBe(priorNodes + 2);
  expect(calls).toContain("2/3/4");
  expect(calls).toContain("6/7/8");
  expect(new Set(calls).size).toBe(calls.length);
});

it.each([false, true])("keeps optional native roles conservative in a local boundary request (bound %s)", bounded => {
  const calls: string[] = [], made: HpsgSign[] = [], native = Array.from({ length: 8 }, (_, i) => sign(i));
  const source = executableBoundarySource(1, calls, made, bounded);
  const classify = source.restricted!.classify;
  source.restricted!.classify = (context, value, identity, features, shared) =>
    value.span.start === 4 ? undefined : classify(context, value, identity, features, shared);
  delete source.restricted!.daughterRoles;
  const forest = build(native, [source, emptyReceiver()]);
  const nodes = Array.from(forest.prepareBoundary(1, false));
  expect(nodes.map(node => [node.start, node.end])).toEqual([[1, 2], [1, 3], [1, 4]]);
  expect(calls).toContain("1/2/3");
  expect(calls).toContain("1/3/4");
  expect(calls.every(call => Number(call.split("/")[0]) >= 1 && Number(call.split("/")[2]) <= 4)).toBe(true);
  expect(forest.completeInterfaces).toBe(true);
  expect(made).toEqual([]);
});

it("propagates a local ordinary boundary goal through the original foreign source", () => {
  const calls: string[] = [], received: string[] = [], made: HpsgSign[] = [], native = [0, 1, 2, 3, 4].map(sign);
  const source = executableBoundarySource(2, calls, made);
  const receiver = executableBoundarySource(1, received, made);
  receiver.id = "test.local-foreign-source";
  receiver.restricted!.classify = (_context, value) => value === native[1] ? { key: "head" } : undefined;
  receiver.restricted!.daughterRoles = active =>
    ({ left: active.key === "head" ? 1 : 0, right: active.key === "tail" ? 1 : 0 });
  receiver.restricted!.constructedRoles = (_context, producer) =>
    ({ left: 0, right: producer === source.restricted ? 1 : 0 });
  receiver.restricted!.project = (_context, producer, active) =>
    producer === source.restricted && active.key === "group" ? { key: "tail" } : undefined;
  receiver.restricted!.compose = (_context, left, right, start, split, end) => {
    received.push(start + "/" + split + "/" + end);
    return left.key === "head" && right.key === "tail" ? { key: "complete" } : undefined;
  };
  const forest = build(native, [source, receiver]);
  expect(calls).toEqual([]);
  const nodes = Array.from(forest.prepareBoundary(1, false));
  expect(calls).toEqual(["2/3/4", "2/4/5"]);
  expect(received).toEqual(["1/2/4", "1/2/5"]);
  const root = nodes.find(node => node.end === 5)!;
  expect(root.producer!.plan.constraint!.production).toBe(receiver.restricted);
  const foreign = root.edges[0].right;
  expect(foreign.producer!.plan.constraint!.production).toBe(source.restricted);
  expect(Array.from(forest.prepareBoundary(2, false)).find(node => node.end === 5)).toBe(foreign);
  expect(made).toEqual([]);
  const delivered: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: root }], value => delivered.push(value));
  while (reader.take()) { /* original mixed-producer queue */ }
  reader.close();
  expect(delivered).toHaveLength(1);
  expect(delivered[0]).toBe(made[made.length - 1]);
  expect(delivered[0].span).toEqual({ start: 1, end: 5 });
  expect(made).toHaveLength(3);
});

it("rejects a boundary outside the original source interval", () => {
  const forest = build([0, 1, 2].map(sign), [sequence(1, [])]);
  for (const boundary of [-1, 4, 1.5, NaN]) expect(() => forest.prepareBoundary(boundary, false)).toThrow(RangeError);
  expect(Array.from(forest.prepareBoundary(3, false))).toEqual([]);
  expect(Array.from(forest.prepareBoundary(0, true))).toEqual([]);
});


it("keeps an empty ordinary source reader inert across original-graph reopening", () => {
  const calls: string[] = [], made: HpsgSign[] = [], native = [0, 1, 2].map(sign);
  const source = executableBoundarySource(1, calls, made);
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] }, rules = new Set([source]);
  const orders = ordersFor(native), compare = () => 0;
  const forest = constraintForest(context, grammar, rules, native, 3, compare, orders, true);
  const original = Array.from(forest.prepareBoundary(1, false)).find(node => node.end === 3)!;
  const emptyDelivered: HpsgSign[] = [];
  const empty = forest.requestSources([], value => emptyDelivered.push(value));
  expect(empty.peek()).toBeUndefined();
  expect(empty.take()).toBe(false);
  expect(made).toEqual([]);
  expect(forest.reopen(context, grammar, rules, native, 3, compare, orders, true)).toBe(true);
  const reopened = Array.from(forest.prepareBoundary(1, false)).find(node => node.end === 3)!;
  expect(reopened).toBe(original);
  const delivered: HpsgSign[] = [];
  const real = forest.requestSources([{ node: reopened }], value => delivered.push(value));
  expect(real.peek()).toBeDefined();
  expect(empty.peek()).toBeUndefined();
  expect(empty.take()).toBe(false);
  expect(emptyDelivered).toEqual([]);
  expect(made).toEqual([]);
  while (real.take()) { /* only the real invocation's reader advances */ }
  real.close(); empty.close();
  expect(delivered).toHaveLength(1);
  expect(delivered[0]).toBe(made[0]);
  expect(empty.take()).toBe(false);
});


it("extends an already prepared ordinary boundary with a new active original source", () => {
  const calls: string[] = [], made: HpsgSign[] = [], native = [0, 1, 2, 3].map(sign);
  const source = executableBoundarySource(1, calls, made);
  source.restricted!.classify = (_context, value): Count | undefined =>
    value.span.start < 1 ? undefined : { key: value.synsem.head.dose?.value === 20 ? "new-leaf" : "leaf", count: 1 };
  source.restricted!.daughterRoles = active => ({ left: 1, right: active.key.endsWith("leaf") ? 1 : 0 });
  source.restricted!.compose = (_context, left, right, start, split, end): Count | undefined => {
    calls.push(start + "/" + split + "/" + end);
    return right.key.endsWith("leaf")
      ? { key: "group", count: (left as Count).count + (right as Count).count } : undefined;
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] }, rules = new Set([source]);
  const orders = ordersFor(native), compare = () => 0;
  const forest = constraintForest(context, grammar, rules, native, 4, compare, orders, true);
  const cut = forest.prepareBoundary(1, false), before = Array.from(cut);
  const root = before.find(node => node.end === 4)!, edge = root.edges[0], oldLeaf = before[0];
  const first: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: root }], value => first.push(value));
  while (reader.take()) { /* original partial source */ }
  reader.close();
  expect(first.map(value => value.synsem.head.dose!.value)).toEqual([9]);
  const added = sign(1);
  added.synsem.head.dose = { value: 20 };
  added.fs = signFeatureStructure(added.type, added.synsem);
  const birth = { kind: "lexical" as const, index: native.length };
  orders.set(added, { created: birth, first: birth });
  const input = native.concat(added);
  expect(forest.reopen(context, grammar, rules, input, 4, compare, orders, true)).toBe(true);
  const bodies = made.length;
  const after = Array.from(forest.prepareBoundary(1, false));
  expect(after.find(node => node.end === 4)).toBe(root);
  expect(root.edges[0]).toBe(edge);
  expect(after[0]).toBe(oldLeaf);
  expect(oldLeaf.nativeChoices![0]).toBe(native[1]);
  expect(Object.isFrozen(oldLeaf.nativeChoices)).toBe(true);
  expect(after).toHaveLength(before.length + 1);
  expect(after[after.length - 1].nativeChoices![0]).toBe(added);
  expect(Array.from(cut)).toEqual(before);
  expect(made).toHaveLength(bodies);
  const delivered: HpsgSign[] = [];
  const current = forest.requestSources([{ node: root }], value => delivered.push(value));
  while (current.take()) { /* same original graph and current invocation */ }
  current.close();
  expect(delivered.map(value => value.synsem.head.dose!.value).sort((a, b) => a! - b!)).toEqual([9, 27]);
  expect(forest.stats.appendedNativeChoices).toBe(1);
  expect(forest.stats.appendedNativeNodes).toBe(1);
});
