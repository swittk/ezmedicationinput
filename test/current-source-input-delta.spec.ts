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

function fixture(width: number, deeper = false) {
  const native: HpsgSign[] = [], made: HpsgSign[] = [];
  for (let i = 0; i < width; i++) native.push(sign(0, 1, i + 1));
  native.push(sign(1, 2, 100), sign(2, 3, 1000));
  if (deeper) native.push(sign(3, 4, 10000));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let i = 0; i < native.length; i++) {
    const order = { kind: "lexical" as const, index: i };
    orders.set(native[i], { created: order, first: order });
  }
  const rule: HpsgPhraseRule<object> = {
    id: "test.original-source-input", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: active => active.key.startsWith("left:") ? { left: 1, right: 0 }
        : active.key === "separator" ? { left: 0, right: 1 }
        : active.key.startsWith("body:") ? { left: 2, right: 0 }
        : active.key === "tail" ? { left: 0, right: 2 }
        : deeper && active.key === "complete" ? { left: 4, right: 0 }
        : active.key === "last" ? { left: 0, right: 4 } : { left: 0, right: 0 },
      classify: (_context, value) => ({ key: value.span.start === 0
        ? "left:" + value.synsem.head.dose!.value : value.span.start === 1 ? "separator"
          : value.span.start === 2 ? "tail" : "last" }),
      compose: (_context, left, _right, start, split, end) => start === 0 && split === 1 && end === 2
        ? { key: "body:" + left.key, countFreeKey: "body" }
        : start === 0 && split === 2 && end === 3 ? { key: "complete", countFreeKey: "complete" }
        : start === 0 && split === 3 && end === 4 ? { key: "upper", countFreeKey: "upper" } : undefined
    },
    combine(_context, left, right) {
      const result = sign(left.span.start, right.span.end,
        left.synsem.head.dose!.value! + right.synsem.head.dose!.value!);
      made.push(result);
      return result;
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    native, deeper ? 4 : 3, () => 0, orders, true);
  let child: ConstraintNode | undefined, parent: ConstraintNode | undefined, upper: ConstraintNode | undefined;
  for (const node of forest.prepareBoundary(0, false)) {
    if (node.producer?.plan.production !== rule || node.nativeChoices) continue;
    if (node.end === 2) { expect(child).toBeUndefined(); child = node; }
    if (node.end === 3) { expect(parent).toBeUndefined(); parent = node; }
    if (node.end === 4) { expect(upper).toBeUndefined(); upper = node; }
  }
  if (!child || !parent) throw new TypeError("Missing original source nodes");
  expect(child.edges).toHaveLength(width);
  expect(parent.edges).toHaveLength(1);
  const query: HpsgCurrentDaughterQuery<{ amount: number }> = {
    operation: {},
    native: value => ({ amount: value.synsem.head.dose!.value! }),
    classify: () => ({ key: "same-current" }),
    compose: () => ({ key: "same-current" }),
    transfer: (_producer, _active, left, right) => ({ amount: left.amount + right.amount }),
    project: (_producer, active) => active
  };
  // Attach the declared original source handle before activating any Work.
  // The nodes, edge, native inputs and constructed results are the actual
  // registered grammar's objects; no replacement graph is introduced.
  const source = constraintCurrentQuery({ ...child.producer!.plan, currentQuery: query });
  const group = source.group(source.source(child), "growing-original-input");
  parent.edges[0].leftSource = group;
  return { forest, child, parent, upper, group, source, made };
}

it("holds a later-supported arrival outside the old cut until that same source clause grows", () => {
  const { forest, child, parent, upper, group, source, made } = fixture(2, true);
  expect(upper).toBeDefined();
  group.include(child.edges[0]);
  const raw = forest.requestSources([{ node: parent }], () => {});
  while (raw.take()) {}
  expect(made).toHaveLength(2);
  const handle = source.source(upper!), first = handle.snapshot();
  const oldValues: HpsgSign[] = [];
  const old = forest.requestSources([{ node: upper!, domain: first }], value => oldValues.push(value));
  while (old.take()) {}
  expect(oldValues).toHaveLength(1);
  group.include(child.edges[1]);
  while (raw.take()) {}
  expect(made).toHaveLength(5);
  expect(oldValues).toHaveLength(1);
  const currentValues: HpsgSign[] = [];
  const current = forest.requestSources([{ node: upper!, domain: handle.snapshot() }], value => currentValues.push(value));
  while (current.take()) {}
  expect(made).toHaveLength(6);
  expect(currentValues).toHaveLength(2);
  expect(currentValues[0]).toBe(oldValues[0]);
  expect(currentValues[1]).toBe(made[5]);
  expect(currentValues[1].synsem.head.dose!.value).toBe(11102);
  expect(oldValues).toHaveLength(1);
  for (const request of [raw, old, current]) request.close();
  forest.all();
  expect(made).toHaveLength(6);
});

for (const pending of [false, true]) {
  it("retains first licensing when an earlier source clause grows over " + (pending ? "pending" : "executed") + " work", () => {
    const { forest, child, parent, group, source, made } = fixture(2);
    const children = forest.requestSources([{ node: child }], () => {});
    while (children.take()) {}
    children.close();
    expect(made).toHaveLength(2);
    group.include(child.edges[0]);
    const row = source.rows(parent).rows[0];
    const observed = source.source(parent, [row]);
    const first = observed.snapshot();
    const earlier: HpsgSign[] = [];
    const narrow = forest.requestSources([{ node: parent, domain: first }], value => earlier.push(value));
    while (narrow.take()) {}
    expect(earlier).toHaveLength(1);
    const later: HpsgSign[] = [];
    const raw = forest.requestSources([{ node: parent }], value => later.push(value));
    while (raw.take()) {}
    expect(later).toEqual(earlier);
    group.include(child.edges[1]);
    if (pending) expect(raw.peek()).toBeDefined();
    else while (raw.take()) {}
    const queued = forest.stats.queuedConstructions;
    const latest: HpsgSign[] = [];
    const growing = forest.requestSources([{ node: parent, domain: observed.snapshot() }], value => latest.push(value));
    expect(forest.stats.queuedConstructions).toBe(queued);
    while (growing.take()) {}
    expect(earlier).toHaveLength(1);
    expect(later).toHaveLength(2);
    expect(latest).toHaveLength(2);
    expect(latest[0]).toBe(earlier[0]);
    expect(latest[1]).toBe(later[1]);
    expect(made).toHaveLength(4);
    for (const request of [narrow, raw, growing]) request.close();
    forest.all();
    expect(made).toHaveLength(4);
  });
}

it("detaches only one exact source observation while original Work and other consumers continue", () => {
  const { forest, child, parent, group, source, made } = fixture(3);
  const children = forest.requestSources([{ node: child }], () => {});
  while (children.take()) {}
  children.close();
  group.include(child.edges[0]);
  group.include(child.edges[1]);
  const handle = source.source(parent), oldCut = handle.snapshot();
  const oldRequest = { node: parent, domain: oldCut };
  const exact: HpsgSign[] = [], superseded: HpsgSign[] = [], replacement: HpsgSign[] = [];
  const independent = forest.requestSources([oldRequest], value => exact.push(value));
  const batch = forest.requestSources([oldRequest, oldRequest, { node: child }], value => superseded.push(value));
  expect(superseded).toEqual(made);
  expect(batch.take()).toBe(true);
  expect(exact).toHaveLength(1);
  const first = exact[0];
  expect(superseded).toHaveLength(4);
  group.include(child.edges[2]);
  const currentRequest = { node: parent, domain: handle.snapshot() };
  const current = forest.requestSources([currentRequest], value => replacement.push(value));
  expect(batch.detach(currentRequest)).toBe(2);
  expect(batch.detach(oldRequest)).toBe(1);
  expect(batch.detach(oldRequest)).toBe(1);
  while (current.take()) {}
  expect(superseded).toHaveLength(4);
  expect(exact).toHaveLength(2);
  expect(replacement).toHaveLength(3);
  expect(exact[0]).toBe(first);
  for (let i = 0; i < 2; i++) expect(exact[i]).toBe(replacement[i]);
  for (let i = 0; i < 3; i++) expect(replacement[i]).toBe(made[3 + i]);
  expect(batch.detach({ node: child })).toBe(0);
  batch.close();
  expect(batch.detach(oldRequest)).toBe(0);
  expect(batch.take()).toBe(false);
  independent.close(); current.close();
  forest.all();
  expect(made).toHaveLength(6);
});

for (const width of [1, 2, 4, 8, 16, 32]) {
  it("advances old live inputs through " + width + " original source changes", () => {
    const { forest, child, parent, group, made } = fixture(width);
    const sourceRequest = forest.requestSources([{ node: child }], () => {});
    while (sourceRequest.take()) {}
    sourceRequest.close();
    expect(made).toHaveLength(width);
    const originalChildren = made.slice();
    const before = forest.stats.inputPrimingVisits;
    const indexedBefore = forest.stats.inputSourceIndexVisits;
    const received: HpsgSign[] = [];
    const request = forest.requestSources([{ node: parent }], value => received.push(value));
    while (request.take()) {}
    expect(received).toHaveLength(0);
    const firstCut = group.snapshot();
    for (let i = 0; i < width; i++) {
      group.include(child.edges[i]);
      while (request.take()) {}
      expect(received).toHaveLength(i + 1);
      expect(received[i]).toBe(made[width + i]);
      expect(received[i].synsem.head.dose!.value).toBe(i + 1101);
    }
    request.close();
    const old: HpsgSign[] = [];
    const oldRequest = forest.requestSources([{ node: child, domain: firstCut }], value => old.push(value));
    while (oldRequest.take()) {}
    oldRequest.close();
    expect(old).toHaveLength(0);
    for (let i = 0; i < width; i++) expect(made[i]).toBe(originalChildren[i]);
    const visits = forest.stats.inputPrimingVisits - before - width;
    const indexed = forest.stats.inputSourceIndexVisits - indexedBefore;
    const overlap = forest.stats.requestOverlapChecks;
    forest.all();
    expect(made).toHaveLength(width * 2);
    for (let i = 0; i < width; i++) expect(made[width + i]).toBe(received[i]);
    expect(indexed).toBe(width);
    expect({ visits, overlap }).toEqual({ visits: width + 1, overlap: 0 });
  });
}

for (const width of [1, 2, 4, 8, 16, 32]) {
  it("partitions actual parent observations across " + width + " distinct source scopes", () => {
    const { forest, child, parent, group, made } = fixture(width);
    for (const edge of child.edges) group.include(edge);
    const children = forest.requestSources([{ node: child }], () => {});
    while (children.take()) {}
    children.close();
    expect(made).toHaveLength(width);
    const query: HpsgCurrentDaughterQuery<{ amount: number }> = {
      operation: {},
      native: value => ({ amount: value.synsem.head.dose!.value! }),
      classify: value => ({ key: String(value.amount) }),
      compose: (_source, _active, left, right) => ({ key: String(Number(left.key) + Number(right.key)) }),
      transfer: (_source, _active, left, right) => ({ amount: left.amount + right.amount }),
      project: (_source, _active, value) => value
    };
    const observer = constraintCurrentQuery({ ...parent.producer!.plan, currentQuery: query });
    const rows = observer.rows(parent).rows;
    expect(rows).toHaveLength(width);
    const pureBefore = { ...observer.stats };
    const values: HpsgSign[][] = [];
    const requests: ReturnType<typeof forest.requestSources>[] = [];
    for (let i = 0; i < width; i++) {
      const received: HpsgSign[] = [];
      values.push(received);
      const domain = observer.source(parent, [rows[i]]).snapshot();
      const request = forest.requestSources([{ node: parent, domain }], value => received.push(value));
      requests.push(request);
      while (request.take()) {}
      expect(received).toHaveLength(1);
      expect(received[0]).toBe(made[width + i]);
      expect(received[0].synsem.head.dose!.value).toBe(Number(rows[i].active!.key));
    }
    for (let i = 0; i < width; i++) {
      expect(values[i]).toHaveLength(1);
      requests[i].close();
    }
    expect(observer.stats.domainEdgeVisits - pureBefore.domainEdgeVisits).toBe(width * 2);
    expect(observer.stats.sourceAnchorProbes - pureBefore.sourceAnchorProbes).toBeLessThanOrEqual(width * 6);
    forest.all();
    expect(made).toHaveLength(width * 2);
    for (let i = 0; i < width; i++) expect(made[width + i]).toBe(values[i][0]);
  });
}


for (const width of [2, 8, 32]) {
  it("delivers " + width + " independent live sources only to their original consumers", () => {
    const { forest, child, parent, group, made } = fixture(width);
    for (const edge of child.edges) group.include(edge);
    const query: HpsgCurrentDaughterQuery<{ amount: number }> = {
      operation: {},
      native: value => ({ amount: value.synsem.head.dose!.value! }),
      classify: value => ({ key: String(value.amount) }),
      compose: (_source, _active, left, right) => ({ key: String(Number(left.key) + Number(right.key)) }),
      transfer: (_source, _active, left, right) => ({ amount: left.amount + right.amount }),
      project: (_source, _active, value) => value
    };
    const observer = constraintCurrentQuery({ ...parent.producer!.plan, currentQuery: query });
    const rows = observer.rows(parent).rows;
    expect(rows).toHaveLength(width);
    const received: HpsgSign[][] = [];
    const requests: ReturnType<typeof forest.requestSources>[] = [];
    for (let i = 0; i < width; i++) {
      const values: HpsgSign[] = [];
      received.push(values);
      const domain = observer.source(parent, [rows[i]]).snapshot();
      requests.push(forest.requestSources([{ node: parent, domain }], value => values.push(value)));
    }
    expect(made).toHaveLength(0);
    const before = forest.stats.inputIncidenceVisits;
    while (requests[0].take()) {}
    const visits = forest.stats.inputIncidenceVisits - before;
    expect(made).toHaveLength(width * 2);
    for (let i = 0; i < width; i++) {
      expect(received[i]).toHaveLength(1);
      expect(received[i][0].synsem.head.dose!.value).toBe(Number(rows[i].active!.key));
      expect(made).toContain(received[i][0]);
      requests[i].close();
    }
    // Increasing independent source clauses must not broadcast every
    // published child across all unrelated requested parent scopes.
    expect(visits).toBeLessThanOrEqual(width * 2);
    const originals = made.slice();
    forest.all();
    expect(made).toEqual(originals);
  });
}
