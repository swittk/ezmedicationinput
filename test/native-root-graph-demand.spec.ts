import { expect, it } from "vitest";
import { constraintCurrentQuery, constraintForest, type ForestDaughterRelations, type ForestOrdinaryRequest } from "../src/hpsg/constraint-forest";
import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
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
  forest.prepareBoundary(1, false);
  forest.prepareBoundary(2, false);
  expect(calls).toHaveLength(6);
  expect(calls).toContain("1/2/3");
  expect(calls).toContain("2/3/4");
  expect(calls).toContain("1/3/4");
  expect(forest.stats.nodes).toBe(6);
  forest.prepareBoundary(1, false);
  forest.prepareBoundary(2, false);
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

it.each([false, true])("keeps declared native roles complete beside a bounded receiver (constructed bound %s)", bounded => {
  const calls: string[] = [], native = [0, 1, 2, 3].map(sign);
  const source = sequence(0, calls, bounded, false);
  const forest = build(native, [source, emptyReceiver()]);
  expect(forest.completeInterfaces).toBe(true);
  expect(forest.stats.nodes).toBe(bounded ? 3 : 6);
  expect(calls).toContain("0/1/2");
  expect(calls).toContain("0/2/3");
  expect(calls).toContain("0/3/4");
  forest.selectComplete(() => {}, () => false);
  // Request the original fragment goals before the stopping certificate.
  forest.prepareBoundary(1, false);
  forest.prepareBoundary(2, false);
  forest.selectFragments(() => true);
  expect(forest.stats.nodes).toBe(6);
  expect(calls).toContain("1/2/3");
  expect(calls).toContain("2/3/4");
  expect(calls).toContain("1/3/4");
  expect(new Set(calls).size).toBe(calls.length);
  const once = calls.slice();
  forest.prepareBoundary(1, false);
  forest.prepareBoundary(2, false);
  forest.selectFragments(() => true);
  expect(calls).toEqual(once);
});

it.each([false, true])("rejects undeclared native roles beside a bounded receiver (constructed bound %s)", bounded => {
  const calls: string[] = [], native = [0, 1, 2, 3].map(sign);
  const source = sequence(0, calls, bounded, false);
  delete source.restricted!.daughterRoles;
  expect(() => build(native, [source, emptyReceiver()])).toThrow(
    /Missing native receiving-role interface from test\.source-sequence to test\.source-sequence at 0:1/);
  expect(calls).toEqual([]);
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

it.each([false, true])("keeps declared native roles complete in a local boundary request (bound %s)", bounded => {
  const calls: string[] = [], made: HpsgSign[] = [], native = Array.from({ length: 8 }, (_, i) => sign(i));
  const source = executableBoundarySource(1, calls, made, bounded);
  const classify = source.restricted!.classify;
  source.restricted!.classify = (context, value, identity, features, shared) =>
    value.span.start === 4 ? undefined : classify(context, value, identity, features, shared);
  const forest = build(native, [source, emptyReceiver()]);
  const nodes = Array.from(forest.prepareBoundary(1, false));
  expect(nodes.map(node => [node.start, node.end])).toEqual([[1, 2], [1, 3], [1, 4]]);
  expect(calls).toContain("1/2/3");
  expect(calls).toContain("1/3/4");
  expect(calls.every(call => Number(call.split("/")[0]) >= 1 && Number(call.split("/")[2]) <= 4)).toBe(true);
  expect(forest.completeInterfaces).toBe(true);
  expect(made).toEqual([]);
});

it.each([false, true])("rejects undeclared native roles in a local boundary request (bound %s)", bounded => {
  const calls: string[] = [], made: HpsgSign[] = [], native = Array.from({ length: 8 }, (_, i) => sign(i));
  const source = executableBoundarySource(1, calls, made, bounded);
  const classify = source.restricted!.classify;
  source.restricted!.classify = (context, value, identity, features, shared) =>
    value.span.start === 4 ? undefined : classify(context, value, identity, features, shared);
  delete source.restricted!.daughterRoles;
  expect(() => {
    const forest = build(native, [source, emptyReceiver()]);
    forest.prepareBoundary(1, false);
  }).toThrow(/Missing native receiving-role interface from test\.source-sequence to test\.source-sequence at 1:2/);
  expect(calls).toEqual([]);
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
  const originalChoices = oldLeaf.nativeChoices;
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
  const slot = native.length;
  native.push(added);
  forest.nativeChanged(undefined, added, slot);
  expect(forest.reopen(context, grammar, rules, native, 4, compare, orders, true)).toBe(true);
  const bodies = made.length;
  const after = Array.from(forest.prepareBoundary(1, false));
  expect(after.find(node => node.end === 4)).toBe(root);
  expect(root.edges[0]).toBe(edge);
  expect(after[0]).toBe(oldLeaf);
  expect(oldLeaf.nativeChoices![0]).toBe(native[1]);
  // The original native cell owns its appendable index; an observed cut
  // retains its prefix rather than freezing that live source array.
  expect(oldLeaf.nativeChoices).toBe(originalChoices);
  expect(oldLeaf.nativeChoices).toEqual([native[1]]);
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


it.each([false, true])("wakes a retained local boundary from a native bridge without another preparation (left %s)", neighborsOnLeft => {
  const calls: string[] = [], made: HpsgSign[] = [], native = [0, 1, 3, 4].map(sign);
  const source = executableBoundarySource(1, calls, made);
  source.restricted!.classify = (_context, value): Count | undefined =>
    value.span.start >= 1 && value.span.end <= 4 ? { key: "leaf", count: 1 } : undefined;
  if (neighborsOnLeft) {
    source.restricted!.daughterRoles = active => ({ left: active.key === "leaf" ? 1 : 0, right: 1 });
    source.restricted!.constructedRoles = (_context, producer) =>
      producer === source.restricted ? { left: 0, right: 1 } : { left: 0, right: 0 };
    source.restricted!.compose = (_context, left, right, start, split, end): Count | undefined => {
      calls.push(start + "/" + split + "/" + end);
      return left.key === "leaf" ? { key: "group", count: (left as Count).count + (right as Count).count } : undefined;
    };
  }
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] }, rules = new Set([source]);
  const orders = ordersFor(native), compare = () => 0, boundary = neighborsOnLeft ? 4 : 1;
  const forest = constraintForest(context, grammar, rules, native, 5, compare, orders, true);
  const cut = forest.prepareBoundary(boundary, neighborsOnLeft), original = Array.from(cut);
  expect(original).toHaveLength(1);
  expect(calls).toEqual([]);
  const bridge = sign(2), event = { kind: "lexical" as const, index: native.length };
  orders.set(bridge, { created: event, first: event });
  const slot = native.length;
  native.push(bridge);
  forest.nativeChanged(undefined, bridge, slot);
  expect(forest.reopen(context, grammar, rules, native, 5, compare, orders, true)).toBe(true);
  // The head is retained: no second preparation may be needed to wake it.
  expect(calls).toEqual(neighborsOnLeft ? ["2/3/4", "1/2/4"] : ["1/2/3", "1/3/4"]);
  expect(forest.stats.nodes).toBe(2);
  expect(made).toEqual([]);
  expect(Array.from(cut)).toEqual(original);
  expect(original[0].nativeChoices![0]).toBe(native[neighborsOnLeft ? 2 : 1]);
  const prepared = { ...forest.stats }, nodes = Array.from(forest.prepareBoundary(boundary, neighborsOnLeft));
  expect(nodes).toHaveLength(3);
  expect(forest.stats).toEqual(prepared);
  const root = nodes.find(node => node.start === 1 && node.end === 4)!;
  const delivered: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: root }], value => delivered.push(value));
  while (reader.take()) { /* same original frontier after the source bridge */ }
  reader.close();
  expect(delivered.map(value => value.synsem.head.dose!.value)).toEqual([9]);
  expect(made).toHaveLength(2);
});

it("advances a retained local child goal when native endpoints were already reachable", () => {
  const calls: string[] = [], received: string[] = [], made: HpsgSign[] = [], native = [0, 1, 2, 3, 4].map(sign);
  const added = sign(1);
  added.span = { start: 1, end: 3 };
  added.consumedTokenIndices = [1, 2];
  added.score = 2;
  added.synsem.head.dose = { value: 20 };
  added.fs = signFeatureStructure(added.type, added.synsem);
  const source = executableBoundarySource(2, calls, made);
  const receiver = executableBoundarySource(1, received, made);
  receiver.id = "test.retained-local-new-child";
  receiver.restricted!.classify = (_context, value) =>
    value === native[1] || value === added ? { key: "head" } : undefined;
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
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source, receiver] };
  const rules = new Set([source, receiver]), orders = ordersFor(native), compare = () => 0;
  const forest = constraintForest(context, grammar, rules, native, 5, compare, orders, true);
  const cut = forest.prepareBoundary(1, false), nodes = Array.from(cut), root = nodes.find(node => node.end === 5)!;
  const original = root.edges[0];
  expect(calls).toEqual(["2/3/4", "2/4/5"]);
  const event = { kind: "lexical" as const, index: native.length };
  orders.set(added, { created: event, first: event });
  const slot = native.length;
  native.push(added);
  forest.nativeChanged(undefined, added, slot);
  expect(forest.reopen(context, grammar, rules, native, 5, compare, orders, true)).toBe(true);
  expect(calls).toEqual(["2/3/4", "2/4/5", "3/4/5"]);
  expect(root.edges).toHaveLength(2);
  expect(root.edges[0]).toBe(original);
  expect(forest.stats.nodes).toBe(1);
  expect(made).toEqual([]);
  expect(Array.from(cut)).toEqual(nodes);
  const delivered: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: root }], value => delivered.push(value));
  while (reader.take()) { /* both exact original child incidences */ }
  reader.close();
  expect(delivered.map(value => value.synsem.head.dose!.value).sort((a, b) => a! - b!)).toEqual([14, 29]);
});

it.each([8, 16])("shares actual native endpoint scans across compact overlapping requests with %i leaves", width => {
  const calls: string[] = [], made: HpsgSign[] = [];
  const native = Array.from({ length: width + 1 }, (_, i) => sign(i));
  const source = executableBoundarySource(1, calls, made);
  source.restricted!.constructedRoles = () => ({ left: 1, right: 1 });
  const forest = build(native, [source]);
  const cut = forest.prepareBoundary(1, false), original = Array.from(cut);
  expect(forest.stats.boundaryNativeVisits).toBe(width);
  for (let boundary = 2; boundary <= width; boundary++) forest.prepareBoundary(boundary, false);
  expect(forest.stats.boundaryNativeVisits).toBe(width);
  for (let boundary = width + 1; boundary >= 1; boundary--) forest.prepareBoundary(boundary, true);
  expect(forest.stats.boundaryNativeVisits).toBe(2 * width);
  expect(forest.stats.boundaryGoalExpansions).toBe(0);
  expect(Array.from(cut)).toEqual(original);
  expect(made).toEqual([]);
  const root = original.find(node => node.end === width + 1)!;
  const delivered: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: root }], value => delivered.push(value));
  while (reader.take()) { /* existing native Work after shared pure reach */ }
  reader.close();
  expect(delivered.map(value => value.synsem.head.dose!.value)).toEqual([width * (width + 3) / 2]);
  expect(made).toHaveLength(width - 1);
});

it.each([false, true])("wakes compact retained extents from a native bridge before preparation (left %s)", neighborsOnLeft => {
  const calls: string[] = [], made: HpsgSign[] = [], native = [0, 1, 3, 4].map(sign);
  const source = executableBoundarySource(1, calls, made);
  source.restricted!.classify = (_context, value): Count | undefined =>
    value.span.start >= 1 && value.span.end <= 4 ? { key: "leaf", count: 1 } : undefined;
  source.restricted!.constructedRoles = () => ({ left: 1, right: 1 });
  if (neighborsOnLeft) {
    source.restricted!.daughterRoles = active => ({ left: active.key === "leaf" ? 1 : 0, right: 1 });
    source.restricted!.compose = (_context, left, right, start, split, end): Count | undefined => {
      calls.push(start + "/" + split + "/" + end);
      return left.key === "leaf" ? { key: "group", count: (left as Count).count + (right as Count).count } : undefined;
    };
  }
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] }, rules = new Set([source]);
  const orders = ordersFor(native), compare = () => 0, boundary = neighborsOnLeft ? 4 : 1;
  const forest = constraintForest(context, grammar, rules, native, 5, compare, orders, true);
  const cut = forest.prepareBoundary(boundary, neighborsOnLeft), original = Array.from(cut);
  expect(original).toHaveLength(1);
  const bridge = sign(2), event = { kind: "lexical" as const, index: native.length };
  orders.set(bridge, { created: event, first: event });
  const slot = native.length;
  native.push(bridge);
  forest.nativeChanged(undefined, bridge, slot);
  expect(forest.reopen(context, grammar, rules, native, 5, compare, orders, true)).toBe(true);
  expect(calls).toContain(neighborsOnLeft ? "1/2/4" : "1/3/4");
  expect(forest.stats.nodes).toBe(3);
  expect(forest.stats.boundaryNativeVisits).toBe(2);
  expect(forest.stats.boundaryGoalExpansions).toBe(0);
  expect(made).toEqual([]);
  expect(Array.from(cut)).toEqual(original);
  expect(original[0].nativeChoices![0]).toBe(native[neighborsOnLeft ? 2 : 1]);
  const prepared = { ...forest.stats }, nodes = Array.from(forest.prepareBoundary(boundary, neighborsOnLeft));
  expect(forest.stats).toEqual(prepared);
  const root = nodes.find(node => node.start === 1 && node.end === 4)!;
  const delivered: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: root }], value => delivered.push(value));
  while (reader.take()) { /* original native support after extent propagation */ }
  reader.close();
  expect(delivered.map(value => value.synsem.head.dose!.value)).toEqual([9]);
  expect(made).toHaveLength(2);
});

it("retains compact local grants through complete prefix growth with a new already-reached native operand", () => {
  const calls: string[] = [], made: HpsgSign[] = [], native = [0, 1, 2, 4, 5].map(sign);
  const prefix = sign(0), alternative = sign(1);
  alternative.synsem.head.dose = { value: 20 };
  alternative.fs = signFeatureStructure(alternative.type, alternative.synsem);
  const source = executableBoundarySource(0, calls, made);
  source.restricted!.classify = (_context, value): Count | undefined =>
    value === native[0] || value === native[4] ? undefined
      : { key: value === alternative ? "alternate" : "leaf", count: 1 };
  source.restricted!.daughterRoles = active => ({ left: 1, right: active.key === "group" ? 0 : 1 });
  source.restricted!.constructedRoles = () => ({ left: 1, right: 1 });
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] }, rules = new Set([source]);
  const orders = ordersFor(native), compare = () => 0;
  const forest = constraintForest(context, grammar, rules, native, 6, compare, orders, true);
  const cut = forest.prepareBoundary(1, false), nodes = Array.from(cut), root = nodes.find(node => node.end === 3)!;
  const original = root.edges[0];
  expect(root.edges).toHaveLength(1);
  const firstNew = native.length;
  native.push(prefix, alternative);
  [prefix, alternative].forEach((value, index) => {
    const event = { kind: "lexical" as const, index: firstNew + index };
    orders.set(value, { created: event, first: event });
    forest.nativeChanged(undefined, value, firstNew + index);
  });
  expect(forest.reopen(context, grammar, rules, native, 6, compare, orders, true)).toBe(true);
  expect(forest.stats.topologyReuses).toBe(1);
  expect(root.edges).toHaveLength(2);
  expect(root.edges[0]).toBe(original);
  expect(Array.from(cut)).toEqual(nodes);
  expect(forest.stats.boundaryNativeVisits).toBe(1);
  expect(forest.stats.boundaryGoalExpansions).toBe(0);
  expect(made).toEqual([]);
  const delivered: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: root }], value => delivered.push(value));
  while (reader.take()) { /* preserved grant admits both original native alternatives */ }
  reader.close();
  expect(delivered.map(value => value.synsem.head.dose!.value).sort((a, b) => a! - b!)).toEqual([5, 23]);
});

it("shares compact descendant reach without inventing native reach across a skipped endpoint", () => {
  const calls: string[] = [], made: HpsgSign[] = [], native = [0, 2, 3, 5, 6].map(sign);
  const long = sign(1);
  long.span = { start: 1, end: 3 };
  long.consumedTokenIndices = [1, 2];
  long.synsem.head.dose = { value: 20 };
  long.fs = signFeatureStructure(long.type, long.synsem);
  native.push(long);
  const source = executableBoundarySource(1, calls, made);
  source.restricted!.classify = (_context, value): Count | undefined =>
    value.span.start >= 1 && value.span.end <= 6 ? { key: "leaf", count: 1 } : undefined;
  source.restricted!.constructedRoles = () => ({ left: 1, right: 1 });
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [source] }, new Set([source]),
    native, 7, () => 0, ordersFor(native), true);
  const cut = forest.prepareBoundary(1, false), first = Array.from(cut);
  expect(forest.stats.boundaryNativeVisits).toBe(2);
  expect(calls).toEqual(["1/3/4"]);
  const second = Array.from(forest.prepareBoundary(2, false));
  expect(forest.stats.boundaryNativeVisits).toBe(3);
  expect(calls).toEqual(["1/3/4", "2/3/4"]);
  expect(second.some(node => node.start === 2 && node.end === 4)).toBe(true);
  expect(Array.from(cut)).toEqual(first);
  expect(forest.stats.boundaryGoalExpansions).toBe(0);
  expect(made).toEqual([]);
  forest.prepareBoundary(5, false);
  expect(forest.stats.boundaryNativeVisits).toBe(4);
  expect(calls).toEqual(["1/3/4", "2/3/4"]);
  const root = first.find(node => node.end === 4)!;
  const delivered: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: root }], value => delivered.push(value));
  while (reader.take()) { /* original long native sign and original tail */ }
  reader.close();
  expect(delivered.map(value => value.synsem.head.dose!.value)).toEqual([24]);
});

function ordinarySourceFixture(width: number) {
  const calls: string[] = [], made: HpsgSign[] = [], native = Array.from({ length: width }, (_, i) => sign(i));
  const source = executableBoundarySource(1, calls, made);
  const receiver: HpsgPhraseRule<object> = {
    id: "test.ordinary-source-consumer", admission: "exhaustive", combine: () => undefined,
    currentQuery: () => ({
      operation: receiver.combine, native: () => ({}), classify: () => ({ key: "all" }),
      compose(producer) {
        expect(producer).toBe(source.restricted);
        return { key: "all" };
      },
      transfer: () => null,
      // Unknown projection retains the original source and native admission.
      project: () => null
    })
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source, receiver] }, rules = new Set([source]);
  const relations: ForestDaughterRelations<object> = new Map();
  for (const rule of grammar.phraseRules) relations.set(rule, compileDaughterPlan(rule, context));
  const orders = ordersFor(native), compare = () => 0, state = { allowed: true, admissions: 0 };
  const admission = () => { state.admissions++; return state.allowed; };
  const forest = constraintForest(context, grammar, rules, native, width, compare, orders,
    true, undefined, undefined, relations, undefined, new Map(), admission);
  function request(at: number, live = () => true): ForestOrdinaryRequest<object> {
    return { rule: receiver, plan: relations.get(receiver)!, current: native[at],
      neighborsOnLeft: false, boundary: native[at].span.end, live };
  }
  return { forest, request, made, state, reopen: () => forest.reopen(context, grammar, rules,
    native, width, compare, orders, true, undefined, undefined, relations, undefined, admission) };
}

it("appends a new ordinary head without revisiting the original receiving request", () => {
  const f = ordinarySourceFixture(4);
  let firstReads = 0;
  const first = f.request(0, () => { firstReads++; return true; });
  const requests = [first], seen = new Map<ForestOrdinaryRequest<object>, HpsgSign[]>();
  const reader = f.forest.ordinary(requests, (request, value) => {
    let values = seen.get(request);
    if (!values) seen.set(request, values = []);
    values.push(value);
  });
  while (reader.take()) { /* original source Work */ }
  expect(seen.get(first)!.map(value => value.synsem.head.dose!.value)).toEqual([5, 9]);
  const original = seen.get(first)!.slice();
  firstReads = 0;
  const second = f.request(1);
  requests.push(second);
  while (reader.take()) { /* only the newly registered head and its original source */ }
  expect(seen.get(second)?.map(value => value.synsem.head.dose!.value)).toEqual([7]);
  expect(seen.get(first)).toEqual(original);
  expect(firstReads).toBe(0);
  expect(f.forest.stats.ordinaryRequests).toBe(2);
  for (const values of seen.values()) for (const value of values) expect(f.made).toContain(value);
  reader.close();
});

it("reacquires actual native admission after Work reset while retaining the ordinary request", () => {
  const f = ordinarySourceFixture(3), seen: HpsgSign[] = [];
  f.state.allowed = false;
  const request = f.request(0);
  const reader = f.forest.ordinary([request], (actual, value) => {
    expect(actual).toBe(request); seen.push(value);
  });
  while (reader.take()) { /* original cut exists but native admission declines it */ }
  expect(f.forest.stats.ordinarySourceCuts).toBeGreaterThan(0);
  expect(f.state.admissions).toBeGreaterThan(0);
  expect(seen).toEqual([]);
  expect(f.made).toEqual([]);
  const checks = f.state.admissions;
  f.state.allowed = true;
  expect(f.reopen()).toBe(true);
  while (reader.take()) { /* the same immutable cut needs this new native admission */ }
  expect(seen.map(value => value.synsem.head.dose!.value)).toEqual([5]);
  expect(seen[0]).toBe(f.made[0]);
  expect(f.state.admissions).toBeGreaterThan(checks);
  expect(f.forest.stats.ordinaryRequests).toBe(0);
  expect(f.forest.stats.ordinarySourceReplays).toBe(0);
  f.state.allowed = false;
  expect(f.reopen()).toBe(true);
  while (reader.take()) { /* renewed denial must still be observed */ }
  expect(seen).toHaveLength(1);
  reader.close();
});

it("wakes an original ordinary boundary when local source reach grows without global reach", () => {
  const calls: string[] = [], made: HpsgSign[] = [], native = [0, 1, 3, 4].map(sign);
  const source = executableBoundarySource(1, calls, made);
  source.restricted!.classify = (_context, value): Count | undefined =>
    value.span.start >= 1 && value.span.end <= 4 ? { key: "leaf", count: 1 } : undefined;
  const receiver: HpsgPhraseRule<object> = {
    id: "test.retained-local-boundary", admission: "exhaustive", combine: () => undefined,
    currentQuery: () => ({
      operation: receiver.combine, native: () => ({}), classify: () => ({ key: "all" }),
      compose: () => ({ key: "all" }), transfer: () => null, project: () => null
    })
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source, receiver] }, rules = new Set([source]);
  const relations: ForestDaughterRelations<object> = new Map();
  for (const rule of grammar.phraseRules) relations.set(rule, compileDaughterPlan(rule, context));
  const orders = ordersFor(native), compare = () => 0;
  const forest = constraintForest(context, grammar, rules, native, 5, compare, orders,
    true, undefined, undefined, relations);
  const seen: HpsgSign[] = [];
  const request = { rule: receiver, plan: relations.get(receiver)!, current: native[0],
    neighborsOnLeft: false, boundary: 1, live: () => true };
  const reader = forest.ordinary([request], (_actual, value) => seen.push(value));
  while (reader.take()) { /* disconnected original sources */ }
  expect(seen).toEqual([]);
  const bridge = sign(2), birth = { kind: "lexical" as const, index: native.length };
  orders.set(bridge, { created: birth, first: birth });
  const slot = native.length;
  native.push(bridge);
  forest.nativeChanged(undefined, bridge, slot);
  expect(forest.reopen(context, grammar, rules, native, 5, compare, orders,
    true, undefined, undefined, relations)).toBe(true);
  while (reader.take()) { /* old boundary receives only real source changes */ }
  const automatic = seen.slice();
  // A later explicit request distinguishes absent source wakeup from a
  // malformed source grammar or a native construction/admission failure.
  forest.prepareBoundary(1, false);
  while (reader.take()) { /* diagnostic request for the exact same boundary */ }
  expect(seen.map(value => value.synsem.head.dose!.value)).toEqual([5, 9]);
  expect(automatic.map(value => value.synsem.head.dose!.value)).toEqual([5, 9]);
  for (const value of seen) expect(made).toContain(value);
  reader.close();
});

it.each([false, true])("continues an ordinary source with its batch sibling and old observer (post-output %s)", postOutput => {
  const width = 8, made: HpsgSign[] = [];
  function amount(start: number, value: number) {
    const result = sign(start);
    result.synsem.head.dose = { value };
    result.fs = signFeatureStructure(result.type, result.synsem);
    return result;
  }
  const native = [amount(0, 0)];
  for (let i = 0; i < width; i++) native.push(amount(1, i + 1));
  native.push(amount(2, 100), amount(3, 1000));
  const source: HpsgPhraseRule<object> = {
    id: "test.ordinary-original-observer-lifetime", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true,
      classify: (_context, value) => value.span.start === 0 ? undefined : ({
        key: value.span.start === 1 ? "left:" + value.synsem.head.dose!.value
          : value.span.start === 2 ? "separator" : "tail"
      }),
      daughterRoles: active => active.key.startsWith("left:") ? { left: 1, right: 0 }
        : active.key === "separator" ? { left: 0, right: 1 }
        : active.key.startsWith("body:") ? { left: 2, right: 0 }
        : active.key === "tail" ? { left: 0, right: 2 } : { left: 0, right: 0 },
      compose: (_context, left, _right, start, split, end) =>
        start === 1 && split === 2 && end === 3
          ? { key: "body:" + left.key, countFreeKey: "body" }
          : start === 1 && split === 3 && end === 4
            ? { key: "complete", countFreeKey: "complete" } : undefined
    },
    combine(_context, left, right) {
      const synsem = emptySynsem();
      synsem.head.dose = { value: left.synsem.head.dose!.value! + right.synsem.head.dose!.value! };
      const consumedTokenIndices: number[] = [];
      for (let i = left.span.start; i < right.span.end; i++) consumedTokenIndices.push(i);
      const result: HpsgSign = { type: "phrase-sign",
        span: { start: left.span.start, end: right.span.end }, synsem,
        fs: signFeatureStructure("phrase-sign", synsem), tokens: [], evidence: [],
        score: consumedTokenIndices.length, consumedTokenIndices };
      made.push(result);
      return result;
    }
  };
  const receiver: HpsgPhraseRule<object> = {
    id: "test.ordinary-observer-head", admission: "exhaustive", combine: () => undefined,
    currentQuery: () => ({
      operation: receiver.combine,
      native: () => ({}), classify: () => ({ key: "same-current" }),
      compose: () => ({ key: "same-current" }), transfer: () => null,
      project: (_producer, active) => active
    })
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source, receiver] };
  const relations: ForestDaughterRelations<object> = new Map();
  for (const rule of grammar.phraseRules) relations.set(rule, compileDaughterPlan(rule, context));
  const forest = constraintForest(context, grammar, new Set([source]), native, 4,
    () => 0, ordersFor(native), true, undefined, undefined, relations);
  const nodes = Array.from(forest.prepareBoundary(1, false));
  const child = nodes.find(node => node.start === 1 && node.end === 3 && node.producer)!;
  const parent = nodes.find(node => node.start === 1 && node.end === 4 && node.producer)!;
  expect(child.edges).toHaveLength(width);
  expect(parent.edges).toHaveLength(1);
  // This is the original receiving plan and actual producing edge. Its
  // source handle opens original support before any native Work executes.
  const query = constraintCurrentQuery(relations.get(receiver)!);
  const group = query.group(query.source(child), "ordinary-observed-input");
  parent.edges[0].leftSource = group;
  group.include(child.edges[0]);
  const beforeAttempts = forest.stats.sourceReceiverAttempts;
  const request: ForestOrdinaryRequest<object> = {
    rule: receiver, plan: relations.get(receiver)!, current: native[0],
    neighborsOnLeft: false, boundary: 1, live: () => true
  };
  const received: HpsgSign[] = [], oldReceived: HpsgSign[] = [];
  const ordinary = forest.ordinary([request], (_request, value) => received.push(value));
  if (postOutput) while (ordinary.take()) { /* first real native output precedes the next cut */ }
  const oldCut = query.source(parent).snapshot();
  const old = forest.requestSources([{ node: parent, domain: oldCut }], value => oldReceived.push(value));
  for (let i = 1; i < width; i++) {
    group.include(child.edges[i]);
    ordinary.peek();
    if (postOutput) while (ordinary.take()) { /* each new cut follows the previous native outputs */ }
  }
  if (!postOutput) expect(made).toEqual([]);
  while (ordinary.take()) { /* original child and parent Work, including the static batch sibling */ }
  expect(received).toHaveLength(2 * width);
  expect(new Set(received).size).toBe(received.length);
  expect(received.filter(value => value.span.end === 3)).toHaveLength(width);
  expect(received.filter(value => value.span.end === 4)).toHaveLength(width);
  expect(oldReceived).toHaveLength(1);
  expect(received).toContain(oldReceived[0]);
  expect(oldReceived[0].synsem.head.dose!.value).toBe(1101);
  // Count actual native receiver attempts, including the independent old
  // observer. Identity suppression after repeated callbacks cannot pass.
  expect(forest.stats.sourceReceiverAttempts - beforeAttempts).toBe(2 * width + 1);
  ordinary.close(); old.close();
  forest.all();
  expect(made).toHaveLength(2 * width);
  for (const value of received) expect(made).toContain(value);
});


it("closes the original ordinary source before synchronous priming continues", () => {
  const f = ordinarySourceFixture(4);
  const first = f.request(0), second = f.request(1);
  const built: HpsgSign[] = [];
  const builder = f.forest.ordinary([first, second], (_request, value) => built.push(value));
  while (builder.take()) { /* build the registered original sources */ }
  builder.close();
  expect(built).toHaveLength(3);

  // This existing ordinary consumer receives a new original head after its
  // registration. Its first original source value closes that same consumer.
  const requests: ForestOrdinaryRequest<object>[] = [];
  const values: HpsgSign[] = [];
  const reader = f.forest.ordinary(requests, (_request, value) => {
    values.push(value);
    reader.close();
  });
  requests.push(first, second);
  const before = f.forest.stats.sourceReceiverAttempts;
  expect(reader.peek()).toBeUndefined();
  expect(values).toEqual([built[0]]);
  expect(values[0]).toBe(built[0]);
  expect(f.forest.stats.sourceReceiverAttempts - before).toBe(1);
  expect(reader.take()).toBe(false);
  expect(f.forest.stats.sourceReceiverAttempts - before).toBe(1);
});


for (const width of [2, 4, 8, 16]) {
  it("keeps actual source endpoint goals local under an empty receiver's broad hints at width " + width, () => {
    const native = Array.from({ length: width }, (_, i) => sign(i)), calls: string[] = [];
    const source = sequence(0, calls, true, false), receiver = emptyReceiver();
    // This necessary upper bound does not override the original receiver's
    // actual project() exclusion of every constructed source.
    receiver.restricted!.constructedRoles = () => ({ left: 1, right: 1 });
    const forest = build(native, [source, receiver]);
    expect(calls).toEqual(Array.from({ length: width - 1 }, (_, i) => "0/" + (i + 1) + "/" + (i + 2)));
    expect(forest.stats.nodes).toBe(width - 1);
    expect(forest.stats.filteringPairs).toBe(width - 1);
    expect(forest.completeInterfaces).toBe(true);
  });
}

it("shares original source endpoint postings in both directions without inventing a skipped start", () => {
  const calls: string[] = [], long = sign(1);
  long.span = { start: 1, end: 3 };
  long.consumedTokenIndices = [1, 2];
  const native = [long, sign(2), sign(3), sign(5)];
  const source = sequence(1, calls, true, false);
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [source] }, new Set([source]),
    native, 7, () => 0, ordersFor(native), true);
  const firstCut = forest.prepareBoundary(1, false), first = Array.from(firstCut);
  expect(calls).toEqual(["1/3/4"]);
  expect(forest.stats.boundaryNativeVisits).toBe(2);
  expect(first.some(node => node.start === 1 && node.end === 4 && !node.nativeChoices)).toBe(true);
  expect(first.some(node => node.start === 2)).toBe(false);
  const reverse = Array.from(forest.prepareBoundary(4, true));
  expect(calls).toEqual(["1/3/4", "2/3/4"]);
  expect(reverse.filter(node => !node.nativeChoices).map(node => node.start)).toEqual([1, 2]);
  expect(forest.stats.boundaryNativeVisits).toBe(5);
  expect(Array.from(firstCut)).toEqual(first);
  const second = Array.from(forest.prepareBoundary(2, false));
  expect(second.some(node => node.end === 4 && !node.nativeChoices)).toBe(true);
  expect(forest.stats.boundaryNativeVisits).toBe(6);
  forest.prepareBoundary(5, false);
  expect(forest.stats.boundaryNativeVisits).toBe(7);
  expect(calls).toEqual(["1/3/4", "2/3/4"]);
});

it("does not demand a full original source endpoint root's inherited current interface as its own daughter", () => {
  const calls: string[] = [], native = [sign(0), sign(1)];
  let bodies = 0;
  const rule = sequence(0, calls, false, false);
  rule.currentQuery = () => ({
    operation: {}, native: () => ({}), classify: () => ({ key: "current" }),
    compose: () => ({ key: "current" }), transfer: () => ({}),
    project: (_producer, active) => active
  });
  rule.combine = () => { bodies++; return undefined; };
  const forest = build(native, [rule]);
  const nodes = Array.from(forest.prepareBoundary(0, false));
  expect(calls).toEqual(["0/1/2"]);
  expect(nodes.some(node => node.start === 0 && node.end === 2 && !node.nativeChoices)).toBe(true);
  expect(bodies).toBe(0);
  expect(forest.completeInterfaces).toBe(true);
});

it("stops an ordinary observer when its original head retires before source execution", () => {
  const f = ordinarySourceFixture(4);
  let live = true;
  const request = f.request(0, () => live), values: HpsgSign[] = [];
  const requests = [request];
  const reader = f.forest.ordinary(requests, (_request, value) => values.push(value));
  expect(reader.peek()).toBeDefined();
  expect(f.made).toEqual([]);
  live = false;
  expect(reader.take()).toBe(false);
  expect(values).toEqual([]);
  expect(f.made).toEqual([]);
  requests.push(f.request(1));
  while (reader.take()) { /* a new original head retains the same outer observer */ }
  expect(values.map(value => value.synsem.head.dose!.value)).toEqual([7]);
  expect(f.made).toContain(values[0]);
  reader.close();
});

it("retires only its dead ordinary head while an original sibling source continues", () => {
  const f = ordinarySourceFixture(4);
  let live = true;
  const first = f.request(0, () => live), second = f.request(1);
  const built = new Map<ForestOrdinaryRequest<object>, HpsgSign[]>();
  const builder = f.forest.ordinary([first, second], (request, value) => {
    let values = built.get(request);
    if (!values) built.set(request, values = []);
    values.push(value);
  });
  while (builder.take()) { /* original grammar and actual producing Work */ }
  builder.close();
  expect(built.get(first)).toHaveLength(2);
  expect(built.get(second)).toHaveLength(1);
  const requests: ForestOrdinaryRequest<object>[] = [];
  const retired: HpsgSign[] = [], sibling: HpsgSign[] = [];
  const reader = f.forest.ordinary(requests, (request, value) => {
    if (request === first) { retired.push(value); live = false; }
    else { expect(request).toBe(second); sibling.push(value); }
  });
  requests.push(first, second);
  const before = f.forest.stats.sourceReceiverAttempts;
  expect(reader.peek()).toBeUndefined();
  expect(retired).toEqual([built.get(first)![0]]);
  expect(retired[0]).toBe(built.get(first)![0]);
  expect(sibling).toEqual(built.get(second));
  expect(sibling[0]).toBe(built.get(second)![0]);
  expect(f.forest.stats.sourceReceiverAttempts - before).toBe(2);
  reader.close();
});


function endpointGoalFixture(step: number, unused = false, missing = false) {
  const native = Array.from({ length: 4 }, (_, i) => {
    const value = sign(i * step);
    value.span = { start: i * step, end: (i + 1) * step };
    value.consumedTokenIndices = Array.from({ length: step }, (_, j) => i * step + j);
    return value;
  });
  const calls: string[] = [], made: HpsgSign[] = [];
  const body = (_context: object, left: HpsgSign, right: HpsgSign) => {
    const value = sign(left.span.start);
    value.span = { start: left.span.start, end: right.span.end };
    value.consumedTokenIndices = [...left.consumedTokenIndices, ...right.consumedTokenIndices];
    value.synsem.head.dose = { value: left.synsem.head.dose!.value! + right.synsem.head.dose!.value! };
    value.fs = signFeatureStructure(value.type, value.synsem);
    made.push(value);
    return value;
  };
  function source(name: string, first: number): HpsgPhraseRule<object> {
    const rule: HpsgPhraseRule<object> = {
      id: "test.native.goal." + name, admission: "join", immutableDaughters: true,
      daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
      daughterPorts: () => ({ left: value => value, right: value => value }),
      restricted: {
        nativeConstraintEdges: () => true,
        classify: (_context, value) => value.span.start === first * step && value.span.end === (first + 1) * step
          ? { key: "first" } : value.span.start === (first + 1) * step && value.span.end === (first + 2) * step
            ? { key: "last" } : undefined,
        daughterRoles: active => ({ left: active.key === "first" ? 1 : 0, right: active.key === "last" ? 1 : 0 }),
        constructedRoles: () => ({ left: 0, right: 0 }),
        project: () => undefined,
        compose(_context, left, right, start, split, end) {
          if (left.key !== "first" || right.key !== "last") return;
          calls.push(name + "@" + start + "/" + split + "/" + end);
          return { key: name + "-result" };
        }
      },
      combine: body
    };
    return rule;
  }
  const left = source("left", 0), right = source("right", 2);
  const parent: HpsgPhraseRule<object> = {
    id: "test.native.goal.parent", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true, classify: () => undefined,
      daughterRoles: active => ({ left: active.key === "left-result" ? 1 : 0,
        right: active.key === "right-result" ? 1 : 0 }),
      constructedRoles: (_context, producer) => producer === left.restricted
        ? missing ? undefined : { left: 1, right: 0 }
        : { left: 0, right: producer === right.restricted ? 1 : 0 },
      project: (_context, producer, active) => producer === left.restricted
        ? missing ? null : active : producer === right.restricted ? active : undefined,
      compose(_context, a, b, start, split, end) {
        if (a.key !== "left-result" || b.key !== "right-result") return;
        calls.push("parent@" + start + "/" + split + "/" + end);
        return { key: "root" };
      }
    },
    combine: body
  };
  const rules = [left, right, parent];
  if (unused) rules.push({
    id: "test.native.goal.unused", admission: "exhaustive",
    restricted: {
      nativeConstraintEdges: () => true, classify: () => undefined, compose: () => undefined,
      constructedRoles: () => ({ left: 0, right: 0 }), project: () => undefined
    },
    combine: body
  });
  return {
    calls, made,
    build: () => constraintForest({}, { lexicalRules: [], phraseRules: rules }, new Set(rules),
      native, 4 * step, () => 0, ordersFor(native), true)
  };
}

it("joins two constructed children through original source endpoints before any native body", () => {
  const fixture = endpointGoalFixture(1), forest = fixture.build();
  expect(fixture.calls).toEqual(["left@0/1/2", "right@2/3/4", "parent@0/2/4"]);
  expect(fixture.made).toEqual([]);
  expect(forest.completeInterfaces).toBe(true);
});

it("keeps original source endpoint goal work independent of empty integer split positions", () => {
  const near = endpointGoalFixture(1), wide = endpointGoalFixture(256);
  const a = near.build(), b = wide.build();
  expect(wide.calls).toEqual(["left@0/256/512", "right@512/768/1024", "parent@0/512/1024"]);
  for (const key of ["graphGoalActivations", "graphGoalSourceVisits", "graphGoalRoleProbes",
    "graphPrefixPredictions", "graphGoalDependencyVisits"] as const)
    expect(b.stats[key], key).toBe(a.stats[key]);
  expect(near.made).toEqual([]);
  expect(wide.made).toEqual([]);
});

it("does not demand native input roles from an unused family at original source endpoints", () => {
  const fixture = endpointGoalFixture(1, true), forest = fixture.build();
  expect(fixture.calls).toEqual(["left@0/1/2", "right@2/3/4", "parent@0/2/4"]);
  expect(fixture.made).toEqual([]);
  expect(forest.completeInterfaces).toBe(true);
});

it("identifies both original producers when an original source endpoint goal needs an undeclared role", () => {
  const fixture = endpointGoalFixture(1, false, true);
  expect(fixture.build).toThrow(/Missing native receiving-role interface from test\.native\.goal\.left to test\.native\.goal\.parent at 0:2/);
  expect(fixture.made).toEqual([]);
});


it("uses actual same-producer roles for original source endpoint goals without an aggregate family hint", () => {
  const native = [sign(0), sign(1), sign(2)], calls: string[] = [];
  let bodies = 0;
  const rule: HpsgPhraseRule<object> = {
    id: "test.native.self-roles", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true,
      classify: (_context, value) => ({ key: value.span.start === 0 ? "left" :
        value.span.start === 1 ? "separator" : "tail" }),
      daughterRoles: active => active.key === "left" ? { left: 1, right: 0 }
        : active.key === "separator" ? { left: 0, right: 1 }
        : active.key === "body" ? { left: 2, right: 0 }
        : active.key === "tail" ? { left: 0, right: 2 } : { left: 0, right: 0 },
      compose(_context, left, right, start, split, end) {
        if (left.key === "left" && right.key === "separator") {
          calls.push("body@" + start + "/" + split + "/" + end);
          return { key: "body" };
        }
        if (left.key === "body" && right.key === "tail") {
          calls.push("root@" + start + "/" + split + "/" + end);
          return { key: "complete" };
        }
      }
    },
    combine: () => { bodies++; return undefined; }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    native, 3, () => 0, ordersFor(native), true);
  expect(calls).toEqual(["body@0/1/2", "root@0/2/3"]);
  expect(bodies).toBe(0);
  expect(forest.completeInterfaces).toBe(true);
});


it.each([false, true])("wakes the original source endpoint cursor from an actual late bridge (left %s)", neighborsOnLeft => {
  const calls: string[] = [], native = [0, 1, 3, 4].map(sign);
  let bodies = 0;
  const source = sequence(1, calls, true, false);
  source.combine = () => { bodies++; return undefined; };
  source.restricted!.classify = (_context, value): Count | undefined =>
    value.span.start >= 1 && value.span.end <= 4 ? { key: "leaf", count: 1 } : undefined;
  if (neighborsOnLeft) {
    source.restricted!.daughterRoles = active => ({ left: active.key === "leaf" ? 1 : 0, right: 1 });
    source.restricted!.constructedRoles = (_context, producer) =>
      producer === source.restricted ? { left: 0, right: 1 } : { left: 0, right: 0 };
    source.restricted!.compose = (_context, left, right, start, split, end): Count | undefined => {
      calls.push(start + "/" + split + "/" + end);
      return left.key === "leaf" ? { key: "group", count: (left as Count).count + (right as Count).count } : undefined;
    };
  }
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] }, rules = new Set([source]);
  const orders = ordersFor(native), compare = () => 0, boundary = neighborsOnLeft ? 4 : 1;
  const forest = constraintForest(context, grammar, rules, native, 5, compare, orders, true);
  const cut = forest.prepareBoundary(boundary, neighborsOnLeft), original = Array.from(cut);
  expect(original).toHaveLength(1);
  expect(calls).toEqual([]);
  const bridge = sign(2), slot = native.length, event = { kind: "lexical" as const, index: slot };
  orders.set(bridge, { created: event, first: event });
  native.push(bridge);
  forest.nativeChanged(undefined, bridge, slot);
  expect(forest.reopen(context, grammar, rules, native, 5, compare, orders, true)).toBe(true);
  expect(calls).toEqual(neighborsOnLeft ? ["2/3/4", "1/2/4"] : ["1/2/3", "1/3/4"]);
  expect(forest.stats.nodes).toBe(2);
  expect(forest.stats.boundaryNativeVisits).toBe(2);
  expect(bodies).toBe(0);
  expect(Array.from(cut)).toEqual(original);
  expect(original[0].nativeChoices![0]).toBe(native[neighborsOnLeft ? 2 : 1]);
  const prepared = { ...forest.stats }, nodes = Array.from(forest.prepareBoundary(boundary, neighborsOnLeft));
  expect(nodes).toHaveLength(3);
  expect(forest.stats).toEqual(prepared);
});

it("advances an original source endpoint child from an actual late nonunit source", () => {
  const calls: string[] = [], received: string[] = [], native = [0, 1, 2, 3, 4].map(sign);
  const added = sign(1);
  added.span = { start: 1, end: 3 };
  added.consumedTokenIndices = [1, 2];
  const source = sequence(2, calls, true, false), receiver = sequence(1, received, true, false);
  let bodies = 0;
  source.combine = receiver.combine = () => { bodies++; return undefined; };
  receiver.id = "test.actual-original-endpoint-child";
  receiver.restricted!.classify = (_context, value) =>
    value === native[1] || value === added ? { key: "head" } : undefined;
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
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source, receiver] };
  const rules = new Set([source, receiver]), orders = ordersFor(native), compare = () => 0;
  const forest = constraintForest(context, grammar, rules, native, 5, compare, orders, true);
  const cut = forest.prepareBoundary(1, false), nodes = Array.from(cut), root = nodes.find(node => node.end === 5)!;
  const original = root.edges[0];
  expect(calls).toEqual(["2/3/4", "2/4/5"]);
  const slot = native.length, event = { kind: "lexical" as const, index: slot };
  orders.set(added, { created: event, first: event });
  native.push(added);
  forest.nativeChanged(undefined, added, slot);
  expect(forest.reopen(context, grammar, rules, native, 5, compare, orders, true)).toBe(true);
  expect(calls).toEqual(["2/3/4", "2/4/5", "3/4/5"]);
  expect(root.edges).toHaveLength(2);
  expect(root.edges[0]).toBe(original);
  expect(forest.stats.nodes).toBe(1);
  expect(bodies).toBe(0);
  expect(Array.from(cut)).toEqual(nodes);
});


for (const width of [2, 4, 8, 16]) {
  it("consults an actual closed witness before native fragment demand at width " + width, () => {
    const witness = sign(0);
    witness.span = { start: 0, end: width + 1 };
    witness.consumedTokenIndices = Array.from({ length: width + 1 }, (_, i) => i);
    const native = [witness, ...Array.from({ length: width }, (_, i) => sign(i + 1))];
    const calls: string[] = [], made: HpsgSign[] = [], source = executableBoundarySource(1, calls, made);
    const forest = constraintForest({}, { lexicalRules: [], phraseRules: [source] }, new Set([source]),
      native, width + 2, () => 0, ordersFor(native), true);
    const bounds: number[] = [];
    const stop = (upper: number) => {
      bounds.push(upper);
      return witness.consumedTokenIndices.length > upper;
    };
    forest.selectFragments(stop);
    expect(bounds).toEqual([width]);
    expect(calls).toEqual([]);
    expect(made).toEqual([]);
    expect(forest.stats.fragmentGoalActivations).toBe(0);
    expect(forest.stats.boundaryNativeVisits).toBe(0);
    const inputs = forest.stats.fragmentGoalInputVisits;
    forest.selectFragments(stop);
    expect(forest.stats.fragmentGoalInputVisits).toBe(inputs);
    expect(calls).toEqual([]);
  });
}

it.each([4, 8])("opens only the competing original start for native fragment demand at width %i", width => {
  const native = [...Array.from({ length: width }, (_, i) => sign(i + 1)), sign(width + 2)];
  const calls: string[] = [], made: HpsgSign[] = [], source = executableBoundarySource(1, calls, made);
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [source] }, new Set([source]),
    native, width + 4, () => 0, ordersFor(native), true);
  let selectedWidth = 0;
  forest.selectFragments(upper => selectedWidth > upper, (slots, at) => {
    selectedWidth = Math.max(selectedWidth, slots[at].consumedTokenIndices.length);
  });
  expect(selectedWidth).toBe(width);
  expect(calls).toEqual(Array.from({ length: width - 1 }, (_, i) => "1/" + (i + 2) + "/" + (i + 3)));
  expect(made).toHaveLength(width - 1);
  expect(forest.stats.fragmentGoalActivations).toBe(1);
  expect(forest.stats.boundaryNativeVisits).toBe(width);
  const root = forest.output.find(value => value.span.start === 1 && value.span.end === width + 1)!;
  expect(root.synsem.head.dose!.value).toBe(width * (width + 3) / 2);
});

it("retains explicit full enumeration after stopped native fragment demand", () => {
  const native = [1, 2, 3, 4].map(sign), calls: string[] = [], made: HpsgSign[] = [];
  const source = executableBoundarySource(1, calls, made);
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [source] }, new Set([source]),
    native, 6, () => 0, ordersFor(native), true);
  forest.selectFragments(() => true);
  expect(calls).toEqual([]);
  expect(made).toEqual([]);
  forest.all();
  expect(calls).toHaveLength(6);
  expect(new Set(calls).size).toBe(6);
  expect(made).toHaveLength(6);
  const original = forest.output.slice();
  forest.all();
  expect(calls).toHaveLength(6);
  expect(made).toHaveLength(6);
  expect(forest.output).toEqual(original);
});

it("advances native fragment demand over an actual bridge without rebuilding the component prefix", () => {
  const witness = sign(0);
  witness.span = { start: 0, end: 3 };
  witness.consumedTokenIndices = [0, 1, 2];
  const native = [witness, ...[1, 2, 4, 5].map(sign)], calls: string[] = [], made: HpsgSign[] = [];
  const source = executableBoundarySource(1, calls, made);
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] }, rules = new Set([source]);
  const orders = ordersFor(native), compare = () => 0;
  const forest = constraintForest(context, grammar, rules, native, 7, compare, orders, true);
  let selectedWidth = witness.consumedTokenIndices.length;
  const stop = (upper: number) => selectedWidth > upper;
  const publish = (slots: HpsgSign[], at: number) => {
    selectedWidth = Math.max(selectedWidth, slots[at].consumedTokenIndices.length);
  };
  forest.selectFragments(stop, publish);
  expect(calls).toEqual([]);
  expect(made).toEqual([]);
  const bridge = sign(3), slot = native.length, event = { kind: "lexical" as const, index: slot };
  orders.set(bridge, { created: event, first: event });
  native.push(bridge);
  forest.nativeChanged(undefined, bridge, slot);
  expect(forest.reopen(context, grammar, rules, native, 7, compare, orders, true)).toBe(true);
  forest.selectFragments(stop, publish);
  expect(selectedWidth).toBe(5);
  expect(calls).toEqual(["1/2/3", "1/3/4", "1/4/5", "1/5/6"]);
  expect(forest.stats.fragmentGoalActivations).toBe(1);
  expect(forest.stats.fragmentComponentInputVisits).toBe(1);
  expect(forest.stats.fragmentGoalInputVisits).toBe(1);
  expect(forest.stats.skippedFragmentKeys).toBeGreaterThanOrEqual(0);
  expect(made).toHaveLength(4);
});


it.each([false, true])("consumes an actual native publication before retained fragment stopping (requested %s)", requested => {
  const witness = sign(0);
  witness.span = { start: 0, end: 3 };
  witness.consumedTokenIndices = [0, 1, 2];
  const native = [witness, ...[1, 2, 4, 5].map(sign)], calls: string[] = [], made: HpsgSign[] = [];
  const source = executableBoundarySource(1, calls, made);
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] }, rules = new Set([source]);
  const orders = ordersFor(native), compare = () => 0;
  const forest = constraintForest(context, grammar, rules, native, 7, compare, orders, true);
  if (requested) forest.prepareBoundary(1, false);
  let selected = witness;
  const stop = (upper: number) => selected.consumedTokenIndices.length > upper;
  const publish = (slots: HpsgSign[], at: number) => {
    if (slots[at].consumedTokenIndices.length > selected.consumedTokenIndices.length) selected = slots[at];
  };
  forest.selectFragments(stop, publish);
  expect(selected).toBe(witness);
  expect(calls).toEqual(requested ? ["1/2/3"] : []);
  expect(made).toEqual([]);
  const before = { ...forest.stats };
  const bridge = sign(3), slot = native.length, event = { kind: "lexical" as const, index: slot };
  orders.set(bridge, { created: event, first: event });
  native.push(bridge);
  forest.nativeChanged(undefined, bridge, slot);
  // The next query itself consumes the original publication. No reopen or
  // second boundary preparation may reconstruct or rescue the retained goal.
  forest.selectFragments(stop, publish);
  expect(selected.consumedTokenIndices).toEqual([1, 2, 3, 4, 5]);
  expect(selected.synsem.head.dose!.value).toBe(20);
  expect(calls).toEqual(["1/2/3", "1/3/4", "1/4/5", "1/5/6"]);
  expect(made).toHaveLength(4);
  expect(selected).toBe(made[3]);
  expect(forest.stats.topologyReuses).toBe(0);
  expect(forest.stats.fragmentComponentInputVisits - before.fragmentComponentInputVisits).toBe(1);
  expect(forest.stats.fragmentGoalInputVisits - before.fragmentGoalInputVisits).toBe(1);
  expect(forest.stats.fragmentGoalActivations - before.fragmentGoalActivations).toBe(requested ? 0 : 1);
  const finished = { ...forest.stats }, output = forest.output.slice();
  forest.selectFragments(stop, publish);
  expect(calls).toHaveLength(4);
  expect(made).toHaveLength(4);
  expect(forest.output).toEqual(output);
  for (const field of ["nodes", "edges", "filteringPairs", "boundaryNativeVisits",
    "fragmentComponentInputVisits", "fragmentGoalInputVisits", "fragmentGoalActivations"] as const) {
    expect(forest.stats[field], field).toBe(finished[field]);
  }
});


it("executes a late same-cell native choice after the original fragment reader is exhausted", () => {
  const native = [0, 1, 2, 3].map(sign), calls: string[] = [], made: HpsgSign[] = [];
  const source = executableBoundarySource(1, calls, made);
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] }, rules = new Set([source]);
  const orders = ordersFor(native), compare = () => 0;
  const forest = constraintForest(context, grammar, rules, native, 5, compare, orders, true);
  forest.selectFragments(() => false);
  expect(calls).toEqual(["1/2/3", "1/3/4", "2/3/4"]);
  expect(made.map(value => value.synsem.head.dose!.value)).toEqual([5, 9, 7]);
  const original = made.slice(), graph = { nodes: forest.stats.nodes, edges: forest.stats.edges };
  const added = sign(1), slot = native.length, event = { kind: "lexical" as const, index: slot };
  added.synsem.head.dose = { value: 20 };
  added.fs = signFeatureStructure(added.type, added.synsem);
  orders.set(added, { created: event, first: event });
  native.push(added);
  forest.nativeChanged(undefined, added, slot);
  forest.selectFragments(() => false);
  expect(made.map(value => value.synsem.head.dose!.value)).toEqual([5, 9, 7, 23, 27]);
  for (let i = 0; i < original.length; i++) expect(made[i]).toBe(original[i]);
  expect(forest.output).toEqual(made);
  expect(calls).toHaveLength(3);
  expect(forest.stats.nodes).toBe(graph.nodes);
  expect(forest.stats.edges).toBe(graph.edges);
  expect(forest.stats.appendedNativeChoices).toBe(1);
  expect(forest.stats.appendedNativeNodes).toBe(0);
  expect(forest.stats.topologyReuses).toBe(0);
  forest.selectFragments(() => false);
  expect(made).toHaveLength(5);
  expect(forest.output).toEqual(made);
});


it("keeps dominated source goals closed while a late native choice resumes fragment Work", () => {
  const native = [0, 1, 2, 3].map(sign), calls: string[] = [], made: HpsgSign[] = [];
  const source = executableBoundarySource(1, calls, made);
  const context = {}, grammar = { lexicalRules: [], phraseRules: [source] }, rules = new Set([source]);
  const orders = ordersFor(native), compare = () => 0;
  const forest = constraintForest(context, grammar, rules, native, 5, compare, orders, true);
  let width = 1;
  const stop = (upper: number) => width > upper;
  const publish = (slots: HpsgSign[], at: number) => {
    if (slots[at]) width = Math.max(width, slots[at].consumedTokenIndices.length);
  };
  forest.selectFragments(stop, publish);
  expect(width).toBe(3);
  expect(calls).toEqual(["1/2/3", "1/3/4"]);
  expect(made.map(value => value.synsem.head.dose!.value)).toEqual([5, 9]);
  const original = made.slice(), before = { ...forest.stats };
  const added = sign(1), slot = native.length, event = { kind: "lexical" as const, index: slot };
  added.synsem.head.dose = { value: 20 };
  added.fs = signFeatureStructure(added.type, added.synsem);
  orders.set(added, { created: event, first: event });
  native.push(added);
  forest.nativeChanged(undefined, added, slot);
  forest.selectFragments(stop, publish);
  expect(made.map(value => value.synsem.head.dose!.value)).toEqual([5, 9, 23, 27]);
  expect(forest.output).toEqual(made);
  for (let i = 0; i < original.length; i++) expect(made[i]).toBe(original[i]);
  expect(calls).toEqual(["1/2/3", "1/3/4"]);
  expect(forest.stats.nodes).toBe(before.nodes);
  expect(forest.stats.edges).toBe(before.edges);
  expect(forest.stats.fragmentGoalActivations).toBe(before.fragmentGoalActivations);
  expect(forest.stats.appendedNativeChoices).toBe(1);
  expect(forest.stats.appendedNativeNodes).toBe(0);
});
