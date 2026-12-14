import { expect, it } from "vitest";
import { constraintCurrentQuery, constraintForest, type ConstraintNode, type ConstraintProofAccess } from "../src/hpsg/constraint-forest";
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
    // Count the whole read: an empty historical cut no longer scans the
    // width-sized accepted prefix just to exclude every original value.
    const visits = forest.stats.inputPrimingVisits - before;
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
    let transfers = 0;
    const query: HpsgCurrentDaughterQuery<{ amount: number }> = {
      operation: {},
      native: value => ({ amount: value.synsem.head.dose!.value! }),
      classify: value => ({ key: String(value.amount) }),
      compose: (_source, _active, left, right) => ({ key: String(Number(left.key) + Number(right.key)) }),
      transfer: (_source, _active, left, right) => { transfers++; return { amount: left.amount + right.amount }; },
      project: (_source, _active, value) => value
    };
    const observer = constraintCurrentQuery({ ...parent.producer!.plan, currentQuery: query });
    const rows = observer.rows(parent).rows;
    expect(rows).toHaveLength(width);
    const pureBefore = { ...observer.stats }, workBefore = { ...forest.stats };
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
    // These are the original actual Work outputs and their accepted proofs.
    // Classification/index maintenance is charged separately from candidates.
    expect(forest.stats.sourceReceiverCandidates - workBefore.sourceReceiverCandidates).toBe(width);
    expect(forest.stats.sourceReceiverIndexVisits - workBefore.sourceReceiverIndexVisits).toBe(width);
    expect(forest.stats.sourceValueIndexVisits - workBefore.sourceValueIndexVisits).toBeLessThanOrEqual(width);
    expect(observer.stats.sourceProofObservations - pureBefore.sourceProofObservations).toBeLessThanOrEqual(width * 3 + 2);
    expect(observer.stats.sourceProofObservationVisits - pureBefore.sourceProofObservationVisits).toBeLessThanOrEqual(width * 9 + 6);
    expect(observer.stats.native).toBe(pureBefore.native);
    expect(transfers).toBe(0);
    forest.all();
    expect(made).toHaveLength(width * 2);
    for (let i = 0; i < width; i++) expect(made[width + i]).toBe(values[i][0]);
  });
}


it("observes actual accepted proofs in each original query factory while keeping unknown and paired cuts", () => {
  const { forest, child, parent, group, made } = fixture(3);
  for (const edge of child.edges) group.include(edge);
  const children = forest.requestSources([{ node: child }], () => {});
  while (children.take()) {}
  children.close();
  const raw = forest.requestSources([{ node: parent }], () => {});
  while (raw.take()) {}
  raw.close();
  expect(made).toHaveLength(6);
  const actual = parent.live!;
  expect(actual).toHaveLength(3);
  let transfers = 0;
  function query(kind: "forward" | "reverse" | "unknown" | "empty") {
    const current: HpsgCurrentDaughterQuery<{ amount: number }> = {
      operation: {},
      native: value => kind === "unknown" && value.span.start === 0 && value.synsem.head.dose!.value === 1
        ? null : { amount: kind === "reverse" && value.span.start === 0
          ? 4 - value.synsem.head.dose!.value! : value.synsem.head.dose!.value! },
      classify: value => ({ key: String(value.amount) }),
      compose: (_source, _active, left, right) =>
        kind === "empty" && left.key === "1" && right.key === "100" ? undefined
          : { key: String(Number(left.key) + Number(right.key)) },
      transfer: (_source, _active, left, right) => { transfers++; return { amount: left.amount + right.amount }; },
      project: (_source, _active, value) => value
    };
    return constraintCurrentQuery({ ...parent.producer!.plan, currentQuery: current });
  }
  const a = query("forward"), b = query("reverse"), unknown = query("unknown"), empty = query("empty");
  const ar = a.rows(parent).rows, br = b.rows(parent).rows, ur = unknown.rows(parent).rows, er = empty.rows(parent).rows;
  const a1 = ar.find(row => row.active?.key === "1101")!;
  const b1 = br.find(row => row.active?.key === "1101")!, b3 = br.find(row => row.active?.key === "1103")!;
  const u = ur.find(row => !row.active)!;
  expect(a1.query).not.toBe(b1.query);
  expect(a1.proofObservation).not.toBe(b1.proofObservation);
  const selected: HpsgSign[][] = [[], [], [], [], []];
  const domains = [
    a.source(parent, [a1]).snapshot(),
    b.source(parent, [b1]).snapshot(),
    a.source(parent, [a1, b3]).snapshot(),
    a.source(parent, [a1, b1]).snapshot(),
    unknown.source(parent, [u]).snapshot()
  ];
  expect(domains[2].rows).toContain(a1);
  expect(domains[2].rows).toContain(b3);
  const readers = domains.map((domain, i) =>
    forest.requestSources([{ node: parent, domain }], value => selected[i].push(value)));
  expect(selected).toEqual([[actual[0].sign], [actual[2].sign], [actual[0].sign], [], [actual[0].sign]]);
  for (const reader of readers) reader.close();

  // Read only the actual Work's captured edge and daughters; no proof tree or
  // constructed Sign is copied to exercise the pure observation.
  type Proof = NonNullable<NonNullable<ConstraintNode["live"]>[number]["source"]>["left"];
  const access: ConstraintProofAccess<Proof> = {
    node: value => value.node, nativeIndex: value => value.nativeChoice,
    edge: value => value.source?.edge, left: value => value.source?.left, right: value => value.source?.right
  };
  const before = a.stats.sourceProofObservations;
  expect(a1.proofObservation.observe(actual[0], access)).toMatchObject({ key: "1101" });
  const classified = a.stats.sourceProofObservations;
  expect(classified).toBeGreaterThan(before);
  expect(a1.proofObservation.observe(actual[0], access)).toMatchObject({ key: "1101" });
  expect(a.stats.sourceProofObservations).toBe(classified);
  expect(b1.proofObservation.observe(actual[0], access)).toMatchObject({ key: "1103" });
  expect(u.proofObservation.observe(actual[0], access)).toBeNull();
  expect(er[0].proofObservation.observe(actual[0], access)).toBe(false);
  let native: Proof = actual[0];
  while (native.nativeChoice === undefined) native = native.source!.left;
  expect(native.nativeChoice).toBe(0);
  expect(a1.proofObservation.observe(native, access)).toMatchObject({ key: "1" });
  const otherAccess = { ...access };
  a1.proofObservation.observe(actual[0], otherAccess);
  expect(a.stats.sourceProofObservations).toBeGreaterThan(classified);
  a1.proofObservation.releaseProofs(access);
  const released = a.stats.sourceProofObservations;
  a1.proofObservation.observe(actual[0], access);
  expect(a.stats.sourceProofObservations).toBeGreaterThan(released);
  a1.proofObservation.releaseProofs(access);
  a1.proofObservation.releaseProofs(otherAccess);
  b1.proofObservation.releaseProofs(access);
  u.proofObservation.releaseProofs(access);
  er[0].proofObservation.releaseProofs(access);
  expect(transfers).toBe(0);
  forest.all();
  expect(made).toHaveLength(6);
});

it("keeps original source observer order across callback detach and re-attachment", () => {
  const { forest, child, parent, group, made } = fixture(1);
  group.include(child.edges[0]);
  function domain() {
    const query: HpsgCurrentDaughterQuery<object> = {
      operation: {}, native: () => ({}), classify: () => ({ key: "same" }),
      compose: () => ({ key: "same" }), transfer: () => null,
      project: (_source, _active, value) => value
    };
    const observer = constraintCurrentQuery({ ...parent.producer!.plan, currentQuery: query });
    return observer.source(parent, [observer.rows(parent).rows[0]]).snapshot();
  }
  const b = { node: parent, domain: domain() }, c = { node: parent, domain: domain() }, d = { node: parent, domain: domain() };
  const seen: { name: string; value: HpsgSign }[] = [];
  const added: ReturnType<typeof forest.requestSources>[] = [];
  let prior: ReturnType<typeof forest.requestSources>;
  const first = forest.requestSources([{ node: parent }], value => {
    seen.push({ name: "first", value });
    expect(prior.detach(b)).toBe(0);
    added.push(forest.requestSources([b], value => seen.push({ name: "reattached", value })));
    added.push(forest.requestSources([d], value => seen.push({ name: "appended", value })));
  });
  prior = forest.requestSources([b], value => seen.push({ name: "removed", value }));
  const middle = forest.requestSources([c], value => seen.push({ name: "middle", value }));
  const before = forest.stats.sourceReceiverCandidates;
  while (first.take()) {}
  expect(seen.map(value => value.name)).toEqual(["first", "reattached", "appended", "middle"]);
  expect(new Set(seen.map(value => value.value)).size).toBe(1);
  // The two newly attached observers prime immediately, then retain their
  // appended outer-publication positions. Existing seen suppresses repeats.
  expect(forest.stats.sourceReceiverCandidates - before).toBe(6);
  for (const reader of [first, prior, middle, ...added]) reader.close();
  forest.all();
  expect(made).toHaveLength(2);
});


for (const deeper of [false, true]) for (const width of [2, 8, 32]) {
  it("delivers " + width + " independent live sources only to their original consumers (shared edge " + deeper + ")", () => {
    const { forest, child, parent, upper, group, made } = fixture(width, deeper);
    const target = deeper ? upper! : parent;
    for (const edge of child.edges) group.include(edge);
    const query: HpsgCurrentDaughterQuery<{ amount: number }> = {
      operation: {},
      native: value => ({ amount: value.synsem.head.dose!.value! }),
      classify: value => ({ key: String(value.amount) }),
      compose: (_source, _active, left, right) => ({ key: String(Number(left.key) + Number(right.key)) }),
      transfer: (_source, _active, left, right) => ({ amount: left.amount + right.amount }),
      project: (_source, _active, value) => value
    };
    const observer = constraintCurrentQuery({ ...target.producer!.plan, currentQuery: query });
    const rows = observer.rows(target).rows;
    expect(rows).toHaveLength(width);
    const received: HpsgSign[][] = [];
    const requests: ReturnType<typeof forest.requestSources>[] = [];
    for (let i = 0; i < width; i++) {
      const values: HpsgSign[] = [];
      received.push(values);
      const domain = observer.source(target, [rows[i]]).snapshot();
      requests.push(forest.requestSources([{ node: target, domain }], value => values.push(value)));
    }
    expect(made).toHaveLength(0);
    const before = forest.stats.inputIncidenceVisits;
    while (requests[0].take()) {}
    const visits = forest.stats.inputIncidenceVisits - before;
    expect(made).toHaveLength(width * (deeper ? 3 : 2));
    for (let i = 0; i < width; i++) {
      expect(received[i]).toHaveLength(1);
      expect(received[i][0].synsem.head.dose!.value).toBe(Number(rows[i].active!.key));
      expect(made).toContain(received[i][0]);
      requests[i].close();
    }
    // Increasing independent source clauses must not broadcast every
    // published child across all unrelated requested parent scopes.
    expect(visits).toBeLessThanOrEqual(width * (deeper ? 3 : 2));
    // Classification and candidate scanning must also stay proportional to
    // the original values; routing alone cannot hide an old-prefix replay.
    const layers = deeper ? 3 : 2;
    expect(forest.stats.sourceInputChangedVisits).toBeLessThanOrEqual(width * layers);
    expect(forest.stats.sourceObservationReads).toBeLessThanOrEqual(width * layers * 2);
    expect(forest.stats.sourceValueIndexVisits).toBeLessThanOrEqual(width * layers);
    const originals = made.slice();
    forest.all();
    expect(made).toEqual(originals);
  });
}

it("advances one native observer through previously built original values", () => {
  const width = 8, { forest, child, parent, group, source, made } = fixture(width);
  const handle = source.source(parent), cuts = [];
  for (let i = 0; i < width; i++) {
    group.include(child.edges[i]);
    cuts.push(handle.snapshot());
  }
  const built: HpsgSign[] = [];
  const builder = forest.requestSources([{ node: parent }], value => built.push(value));
  while (builder.take()) { /* actual values exist before this observer opens its old cut */ }
  builder.close();
  expect(built).toHaveLength(width);
  const beforeAttempts = forest.stats.sourceReceiverAttempts;
  const beforeCandidates = forest.stats.sourceReceiverCandidates;
  const values: HpsgSign[] = [], oldValues: HpsgSign[] = [];
  let current = { node: parent, domain: cuts[0] };
  const reader = forest.requestSources([{ node: child }, current], value => values.push(value));
  const old = forest.requestSources([current], value => oldValues.push(value));
  expect(values).toHaveLength(width + 1);
  expect(oldValues).toHaveLength(1);
  for (let i = 1; i < cuts.length; i++) {
    const next = { node: parent, domain: cuts[i] };
    reader.advance([{ previous: current, request: next }]);
    current = next;
    expect(values).toHaveLength(width + i + 1);
    expect(oldValues).toHaveLength(1);
  }
  expect(values.filter(value => value.span.end === 3)).toEqual(built);
  expect(forest.stats.sourceReceiverAttempts - beforeAttempts).toBe(2 * width + 1);
  // Initial child/current/independent-old observations may each inspect one
  // original posting. Later cuts must not rescan that same historical edge.
  expect(forest.stats.sourceReceiverCandidates - beforeCandidates).toBeLessThanOrEqual(3 * width);
  expect(reader.detach(current)).toBe(1); // the original child attachment survives
  reader.close(); old.close();
  expect(made).toHaveLength(2 * width);
});

it("reacquires old-support values built while its native observer was detached", () => {
  const width = 4, { forest, child, parent, group, source, made } = fixture(width);
  for (const edge of child.edges) group.include(edge);
  const request = { node: parent, domain: source.source(parent).snapshot() };
  const values: HpsgSign[] = [];
  const reader = forest.requestSources([request], value => values.push(value));
  while (!values.length && reader.take()) { /* stop at the first actual original parent */ }
  expect(values).toHaveLength(1);
  expect(reader.detach(request)).toBe(0);
  const all: HpsgSign[] = [];
  const peer = forest.requestSources([request], value => all.push(value));
  while (peer.take()) { /* previously licensed original proofs finish during the gap */ }
  expect(all).toHaveLength(width);
  expect(values).toHaveLength(1);
  // Naming an old cut is insufficient: it is no longer actually attached.
  reader.advance([{ previous: request, request }]);
  expect(values).toEqual(all);
  expect(new Set(values).size).toBe(width);
  expect(made).toHaveLength(2 * width);
  reader.close(); peer.close();
});


it("stops priming a detached source while its native sibling remains attached", () => {
  const width = 4, { forest, child, parent, group, source, made } = fixture(width);
  for (const edge of child.edges) group.include(edge);
  const builder = forest.requestSources([{ node: parent }], () => {});
  while (builder.take()) { /* build original values before this new input observation */ }
  builder.close();
  const request = { node: parent, domain: source.source(parent).snapshot() };
  const values: HpsgSign[] = [];
  let reader: ReturnType<typeof forest.requestSources> | undefined;
  reader = forest.requestSources([{ node: child }], value => {
    values.push(value);
    if (value.span.end === 3) expect(reader!.detach(request)).toBe(1);
  });
  expect(values).toHaveLength(width);
  const before = forest.stats.sourceReceiverAttempts;
  const candidates = forest.stats.sourceReceiverCandidates;
  reader.advance([{ request }]);
  expect(values.filter(value => value.span.end === 3)).toEqual([made[width]]);
  expect(forest.stats.sourceReceiverAttempts - before).toBe(1);
  expect(forest.stats.sourceReceiverCandidates - candidates).toBe(1);
  expect(reader.detach({ node: child })).toBe(0);
  reader.close();
});


it("subscribes every unrestricted original parent sharing a constructed input row", () => {
  const native = [sign(0, 1, 1), sign(1, 2, 10), sign(2, 3, 100), sign(2, 4, 1000)];
  const made: HpsgSign[] = [], orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let i = 0; i < native.length; i++) {
    const order = { kind: "lexical" as const, index: i };
    orders.set(native[i], { created: order, first: order });
  }
  const rule: HpsgPhraseRule<object> = {
    id: "test.unrestricted-original-parents", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true,
      classify: (_context, value) => ({ key: String(value.synsem.head.dose!.value) }),
      daughterRoles: active => active.key === "1" ? { left: 1, right: 0 }
        : active.key === "10" ? { left: 0, right: 1 }
        : active.key === "child" ? { left: 2, right: 0 }
        : active.key === "100" || active.key === "1000" ? { left: 0, right: 2 }
        : { left: 0, right: 0 },
      compose: (_context, left, right) => left.key === "1" && right.key === "10" ? { key: "child" }
        : left.key === "child" && (right.key === "100" || right.key === "1000")
          ? { key: "parent" } : undefined
    },
    combine(_context, left, right) {
      const value = sign(left.span.start, right.span.end,
        left.synsem.head.dose!.value! + right.synsem.head.dose!.value!);
      made.push(value);
      return value;
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    native, 4, () => 0, orders, true);
  const parents: ConstraintNode[] = [];
  for (const node of forest.prepareBoundary(0, false))
    if (node.producer?.plan.production === rule && !node.nativeChoices && node.end > 2) parents.push(node);
  expect(parents).toHaveLength(2);
  expect(parents[0].edges[0].left).toBe(parents[1].edges[0].left);
  const requests = [];
  for (const node of parents) requests.push({ node });
  const values: HpsgSign[] = [];
  const reader = forest.requestSources(requests, value => values.push(value));
  while (reader.take()) {}
  expect(values).toHaveLength(2);
  for (const value of values) {
    expect(value.synsem.head.dose!.value).toBe(value.span.end === 3 ? 111 : 1011);
    expect(made).toContain(value);
  }
  expect(made).toHaveLength(3);
  reader.close();
});


it("releases future-supported inputs in original live order after a batched cut advance", () => {
  const width = 4, { forest, child, parent, group, source, made } = fixture(width);
  const handle = source.source(parent), cuts = [];
  for (const index of [2, 0, 3, 1]) {
    group.include(child.edges[index]);
    cuts.push(handle.snapshot());
  }
  const built: HpsgSign[] = [];
  const builder = forest.requestSources([{ node: parent }], value => built.push(value));
  while (builder.take()) {}
  builder.close();
  expect(built).toHaveLength(width);
  const first = { node: parent, domain: cuts[0] };
  const values: HpsgSign[] = [];
  const reader = forest.requestSources([first], value => values.push(value));
  expect(values).toHaveLength(1);
  expect(values[0].synsem.head.dose!.value).toBe(1103);
  const expected = [values[0]];
  for (const value of built) if (value !== values[0]) expected.push(value);
  reader.advance([{ previous: first, request: { node: parent, domain: cuts[3] } }]);
  expect(values).toEqual(expected);
  for (let i = 0; i < values.length; i++) expect(values[i]).toBe(expected[i]);
  expect(made).toHaveLength(2 * width);
  reader.close();
});

for (const kind of ["missing", "unknown", "different query"] as const) {
  it("retains first licensing through an earlier " + kind + " clause while pruning other query classes", () => {
    const { forest, child, parent, group, made } = fixture(2);
    for (const edge of child.edges) group.include(edge);
    const children = forest.requestSources([{ node: child }], () => {});
    while (children.take()) {}
    children.close();
    expect(made).toHaveLength(2);
    const query: HpsgCurrentDaughterQuery<{ amount: number }> = {
      operation: {},
      native: value => ({ amount: value.synsem.head.dose!.value! }),
      classify: value => ({ key: String(value.amount) }),
      compose: (_source, _active, left, right) => ({ key: String(Number(left.key) + Number(right.key)) }),
      transfer: (_source, _active, left, right) => ({ amount: left.amount + right.amount }),
      project: (_source, _active, value) => value
    };
    const priorQuery: HpsgCurrentDaughterQuery<{ amount: number }> = {
      ...query, operation: {},
      native: value => kind === "unknown" ? null : query.native(value),
      classify: () => kind === "unknown" ? null : { key: "prior" },
      compose: () => kind === "unknown" ? null : { key: "prior" }
    };
    const priorObserver = constraintCurrentQuery({ ...parent.producer!.plan, currentQuery: priorQuery });
    const priorRows = priorObserver.rows(parent).rows;
    expect(priorRows).toHaveLength(1);
    if (kind === "unknown") expect(priorRows[0].active).toBeUndefined();
    else expect(priorRows[0].active!.key).toBe("prior");
    const earlier: HpsgSign[] = [];
    const prior = forest.requestSources([kind === "missing" ? { node: parent } :
      { node: parent, domain: priorObserver.source(parent, priorRows).snapshot() }],
      value => earlier.push(value));
    expect(prior.peek()).toBeDefined();
    expect(made).toHaveLength(2);
    const queued = forest.stats.queuedConstructions;
    const observer = constraintCurrentQuery({ ...parent.producer!.plan, currentQuery: query });
    const rows = observer.rows(parent).rows;
    expect(rows).toHaveLength(2);
    const values: HpsgSign[][] = [], requests: ReturnType<typeof forest.requestSources>[] = [];
    for (const row of rows) {
      const received: HpsgSign[] = [];
      values.push(received);
      const request = forest.requestSources(
        [{ node: parent, domain: observer.source(parent, [row]).snapshot() }],
        value => received.push(value));
      requests.push(request);
      expect(request.peek()).toBeDefined();
      expect(forest.stats.queuedConstructions).toBe(queued);
    }
    while (prior.take()) {}
    expect(earlier).toHaveLength(2);
    expect(made).toHaveLength(4);
    for (let i = 0; i < requests.length; i++) {
      while (requests[i].take()) {}
      expect(values[i]).toHaveLength(1);
      expect(values[i][0].synsem.head.dose!.value).toBe(Number(rows[i].active!.key));
      expect(earlier).toContain(values[i][0]);
      requests[i].close();
    }
    prior.close();
    forest.all();
    expect(made).toHaveLength(4);
    expect(made.slice(2)).toEqual(earlier);
  });
}

function pairedIncidenceFixture(width: number, commonOnLeft: boolean, commonProofs = 2) {
  const native: HpsgSign[] = [], made: HpsgSign[] = [];
  if (commonOnLeft) {
    for (let i = 0; i < commonProofs; i++) native.push(sign(0, 1, i + 1));
    native.push(sign(1, 2, 100));
    for (let i = 0; i < width; i++) native.push(sign(2, 3, (i + 1) * 1000));
  } else {
    for (let i = 0; i < width; i++) native.push(sign(0, 1, (i + 1) * 1000));
    native.push(sign(1, 2, 100));
    for (let i = 0; i < commonProofs; i++) native.push(sign(2, 3, i + 1));
  }
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let i = 0; i < native.length; i++) {
    const order = { kind: "lexical" as const, index: i };
    orders.set(native[i], { created: order, first: order });
  }
  const commonStart = commonOnLeft ? 0 : 1, childSplit = commonOnLeft ? 1 : 2;
  const rule: HpsgPhraseRule<object> = {
    id: "test.paired-original-source", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true,
      classify: (_context, value) => ({ key: value.span.start === 1 ? "separator"
        : value.span.start === (commonOnLeft ? 0 : 2)
          ? "choice:" + value.synsem.head.dose!.value : "variable" }),
      daughterRoles: active => active.key.startsWith("choice:")
        ? commonOnLeft ? { left: 1, right: 0 } : { left: 0, right: 1 }
        : active.key === "separator"
          ? commonOnLeft ? { left: 0, right: 1 } : { left: 1, right: 0 }
          : active.key.startsWith("child:")
            ? commonOnLeft ? { left: 2, right: 0 } : { left: 0, right: 2 }
            : active.key === "variable"
              ? commonOnLeft ? { left: 0, right: 2 } : { left: 2, right: 0 }
              : { left: 0, right: 0 },
      compose: (_context, left, right, start, split, end) =>
        start === commonStart && split === childSplit && end === commonStart + 2
          ? { key: "child:" + (commonOnLeft ? left.key : right.key), countFreeKey: "child" }
          : start === 0 && split === (commonOnLeft ? 2 : 1) && end === 3
            ? { key: "parent" } : undefined
    },
    combine(_context, left, right) {
      const value = sign(left.span.start, right.span.end,
        left.synsem.head.dose!.value! + right.synsem.head.dose!.value!);
      made.push(value);
      return value;
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    native, 3, () => 0, orders, true);
  let parentNode: ConstraintNode | undefined;
  for (const node of forest.prepareBoundary(0, false)) {
    if (node.producer?.plan.production !== rule || node.nativeChoices) continue;
    if (node.start === 0 && node.end === 3) parentNode = node;
  }
  if (!parentNode) throw new TypeError("Missing original paired parent source");
  const parent = parentNode;
  expect(parent.edges).toHaveLength(1);
  // The reversed constructed daughter starts at one, outside boundary zero.
  // Its original parent edge retains that exact source node in both orders.
  const edge = parent.edges[0], common = commonOnLeft ? edge.left : edge.right;
  const variable = commonOnLeft ? edge.right : edge.left;
  expect(common.producer?.plan.production).toBe(rule);
  expect(common.start).toBe(commonStart);
  expect(common.end).toBe(commonStart + 2);
  expect(common.edges).toHaveLength(commonProofs);
  expect(variable.nativeChoices).toHaveLength(width);
  const sourceQuery: HpsgCurrentDaughterQuery<{ amount: number }> = {
    operation: {},
    native: value => ({ amount: value.synsem.head.dose!.value! }),
    classify: value => ({ key: String(value.amount) }),
    compose: (_producer, _active, left, right) => ({ key: String(Number(left.key) + Number(right.key)) }),
    transfer: (_producer, _active, left, right) => ({ amount: left.amount + right.amount }),
    project: (_producer, active) => active
  };
  const source = constraintCurrentQuery({ ...common.producer!.plan, currentQuery: sourceQuery });
  const group = source.group(source.source(common), "paired-original-input");
  if (commonOnLeft) edge.leftSource = group;
  else edge.rightSource = group;
  function scope(commonValue: number, variableValue: number) {
    const query: HpsgCurrentDaughterQuery<{ amount: number }> = {
      ...sourceQuery, operation: {},
      compose: (_producer, active, left, right, start, split, end) => {
        if (start === commonStart && split === childSplit && end === commonStart + 2)
          return active?.key === "child:choice:" + commonValue ? { key: "common" } : undefined;
        if (start === 0 && split === (commonOnLeft ? 2 : 1) && end === 3)
          return (commonOnLeft ? right.key : left.key) === String(variableValue * 1000)
            ? { key: "same-current" } : undefined;
        return undefined;
      }
    };
    const observer = constraintCurrentQuery({ ...parent.producer!.plan, currentQuery: query });
    const rows = observer.rows(parent).rows;
    expect(rows).toHaveLength(1);
    return { node: parent, domain: observer.source(parent, rows).snapshot() };
  }
  return { forest, common, parent, edge, group, made, scope };
}

it("activates independent original supports without comparing compatible source clauses", () => {
  type WorkRow = {
    width: number; work: number; counts: ReturnType<typeof countsOf>;
    newScopes: number; scopeCount: number; leftProofs: number; rightProofs: number;
    offeredPairs: number; proofLimit: number; historyEntries: number;
  };
  function expectBoundedGrowth(rows: readonly WorkRow[], context: object, fixedRightProofs: boolean) {
    const measured = rows.map(row => {
      const { counts } = row, proofs = counts.requestActivationProofs;
      const scopeDepth = Math.ceil(Math.log2(Math.max(1, row.scopeCount)));
      const leftDepth = Math.ceil(Math.log2(Math.max(1, row.leftProofs)));
      const rightDepth = Math.ceil(Math.log2(Math.max(1, row.rightProofs)));
      const historyDepth = Math.ceil(Math.log2(row.historyEntries));
      const activation = counts.requestActivationReads + counts.requestActivationWrites + proofs +
        counts.requestActivationHistoryChecks + counts.requestActivationHeapChecks;
      const query = counts.requestOwnershipChecks + counts.requestOwnershipProbes;
      // These singleton arms never split an existing support cohort. A counted
      // point-update path costs at most 50 operations per level; a singleton
      // ownership overlay, including padding and pruned siblings, at most 71.
      // Charge 128 per actual membership and index level for those paths plus
      // fixed posting/flush work. This is a bound for these fixtures, not for
      // arbitrary support profiles or inherited-binding cohort splits.
      const activationBudget = proofs * (128 * (1 + scopeDepth + rightDepth) + historyDepth);
      // The CF wrapper costs at most nine operations; the native owner costs
      // three plus two finite-root lookups of seven each. Each consumed bit
      // costs two operations and at most one lazy floor adds three more.
      const queryBudget = row.offeredPairs * (26 + 5 * (leftDepth + rightDepth));
      return { ...row, scopeDepth, leftDepth, rightDepth, historyDepth, activation, query,
        activationBudget, queryBudget };
    });
    const detail = JSON.stringify({ ...context, workRows: measured });
    for (const row of measured) {
      // Keep the budget tied to genuine directional memberships, so repeated
      // prior-clause activations cannot enlarge their own work allowance.
      expect(row.counts.requestActivationProofs, detail).toBeGreaterThanOrEqual(2 * row.newScopes);
      expect(row.counts.requestActivationProofs, detail).toBeLessThanOrEqual(row.proofLimit);
      expect(row.counts.requestActivationHistoryChecks, detail).toBeLessThanOrEqual(
        row.counts.requestActivationProofs * row.historyDepth);
      expect(row.activation, detail).toBeLessThanOrEqual(row.activationBudget);
      expect(row.query, detail).toBeGreaterThan(0);
      expect(row.query, detail).toBeLessThanOrEqual(row.queryBudget);
    }
    if (fixedRightProofs) {
      const [small, middle, large] = measured;
      // A fixed right-proof index has fixed query depth. Retain the strict
      // marginal-linear gate, allowing its constant first-request intercept.
      expect((large.query - middle.query) * (middle.width - small.width), detail)
        .toBeLessThanOrEqual((middle.query - small.query) * (large.width - middle.width));
    }
  }
  for (const unknown of [false, true]) {
    const workRows: WorkRow[] = [];
    for (const width of [4, 16, 32]) {
      const { forest, child, parent, group, made } = fixture(width);
      for (const edge of child.edges) group.include(edge);
      const children = forest.requestSources([{ node: child }], () => {});
      while (children.take()) {}
      children.close();
      expect(made).toHaveLength(width);
      const originals = made.slice();
      const domains: ReturnType<typeof group.snapshot>[] = [];
      for (let i = 0; i < width; i++) {
        const wanted = "body:left:" + (i + 1);
        const query: HpsgCurrentDaughterQuery<object> = {
          operation: {},
          native: () => ({}),
          classify: () => ({ key: "same-current" }),
          compose: (_producer, active, _left, _right, start, split, end) => {
            // Every scope has the same current key, but selects a different
            // genuine child proof through its exact original producing I.
            if (start === 0 && split === 1 && end === 2 && active?.key !== wanted)
              return undefined;
            // Unknown current I still retains that singleton typed support.
            if (unknown && start === 0 && split === 2 && end === 3) return null;
            return { key: "same-current" };
          },
          transfer: () => ({}),
          project: (_producer, active) => active
        };
        const observer = constraintCurrentQuery({ ...parent.producer!.plan, currentQuery: query });
        const rows = observer.rows(parent).rows;
        expect(rows).toHaveLength(1);
        if (unknown) expect(rows[0].active).toBeUndefined();
        else expect(rows[0].active!.key).toBe("same-current");
        domains.push(observer.source(parent, rows).snapshot());
      }
      function incidenceCounts() {
        const stats = forest.stats;
        return {
          requestActivationReads: stats.requestActivationReads,
          requestActivationWrites: stats.requestActivationWrites,
          requestActivationProofs: stats.requestActivationProofs,
          requestActivationHistoryChecks: stats.requestActivationHistoryChecks,
          requestActivationHeapChecks: stats.requestActivationHeapChecks,
          requestOwnershipChecks: stats.requestOwnershipChecks,
          requestOwnershipProbes: stats.requestOwnershipProbes
        };
      }
      // Query construction is separate; measure every incidence read, write,
      // proof, heap inspection and opposite-posting probe for these requests.
      const before = { queued: forest.stats.queuedConstructions, arms: forest.stats.requestArms,
        overlaps: forest.stats.requestOverlapChecks, counts: incidenceCounts() };
      const results: HpsgSign[] = [];
      for (let i = 0; i < width; i++) {
        const received: HpsgSign[] = [];
        const request = forest.requestSources(
          [{ node: parent, domain: domains[i] }], value => received.push(value));
        while (request.take()) {}
        request.close();
        expect(received).toHaveLength(1);
        expect(made).toHaveLength(width + i + 1);
        expect(received[0]).toBe(made[width + i]);
        expect(received[0].synsem.head.dose!.value).toBe(i + 1101);
        results.push(received[0]);
      }
      expect(forest.stats.queuedConstructions - before.queued).toBe(width);
      expect(forest.stats.requestArms - before.arms).toBe(width);
      expect(forest.stats.requestOverlapChecks - before.overlaps).toBe(0);
      const counts = incidenceCounts();
      let work = 0;
      for (const key of Object.keys(counts) as (keyof typeof counts)[]) {
        counts[key] -= before.counts[key];
        work += counts[key];
      }
      expect(work).toBeGreaterThan(0);
      workRows.push({ width, work, counts, newScopes: width, scopeCount: width,
        leftProofs: width, rightProofs: 1, offeredPairs: width, proofLimit: 2 * width, historyEntries: 1 });
      forest.all();
      expect(made).toHaveLength(width * 2);
      for (let i = 0; i < width; i++) {
        expect(made[i]).toBe(originals[i]);
        expect(made[width + i]).toBe(results[i]);
      }
    }
    const [small, middle, large] = workRows;
    // Compare marginal work per added independent support. This preserves
    // a fixed intercept, including the first heap insertion's absent compare.
    expect((large.work - middle.work) * (middle.width - small.width),
      JSON.stringify({ unknown, workRows })).toBeLessThanOrEqual(
        (middle.work - small.work) * (large.width - middle.width));
    expectBoundedGrowth(workRows, { unknown }, true);
  }

  function countsOf(stats: ReturnType<typeof constraintForest>["stats"]) {
    return {
      requestActivationReads: stats.requestActivationReads,
      requestActivationWrites: stats.requestActivationWrites,
      requestActivationProofs: stats.requestActivationProofs,
      requestActivationHistoryChecks: stats.requestActivationHistoryChecks,
      requestActivationHeapChecks: stats.requestActivationHeapChecks,
      requestOwnershipChecks: stats.requestOwnershipChecks,
      requestOwnershipProbes: stats.requestOwnershipProbes
    };
  }
  // The old raw clause owns X first. Register exact L/R scopes before its
  // queued source update expands to L, retaining the same symbolic opposite
  // side and original paired-support history in both orientations.
  for (const commonOnLeft of [false, true]) {
    const workRows: WorkRow[] = [];
    for (const width of [4, 16, 32]) {
      const { forest, common, parent, edge, group, made, scope } = pairedIncidenceFixture(width, commonOnLeft);
      group.include(common.edges[0]);
      const inputs = parent.producer!.inputs(edge)!;
      const firstCut = commonOnLeft ? inputs.left : inputs.right;
      expect(commonOnLeft ? inputs.right : inputs.left).toBeUndefined();
      expect(firstCut).toBeDefined();
      expect(Array.from(firstCut!.originalEdges())).toEqual([common.edges[0]]);
      const children = forest.requestSources([{ node: common }], () => {});
      while (children.take()) {}
      children.close();
      expect(made).toHaveLength(2);
      const early: HpsgSign[] = [];
      const older = forest.requestSources([{ node: parent }], value => early.push(value));
      while (older.take()) {}
      older.close();
      expect(early).toHaveLength(width);
      const earlyAmounts = new Set<number>();
      for (const value of early) earlyAmounts.add(value.synsem.head.dose!.value!);
      for (let i = 0; i < width; i++) expect(earlyAmounts.has((i + 1) * 1000 + 101)).toBe(true);
      const originals = made.slice();

      group.include(common.edges[1]);
      const requests: ReturnType<typeof scope>[] = [];
      for (let i = 0; i < width; i++) requests.push(scope(2, i + 1));
      const before = { queued: forest.stats.queuedConstructions, arms: forest.stats.requestArms,
        overlaps: forest.stats.requestOverlapChecks, counts: countsOf(forest.stats) };
      const values: HpsgSign[] = [];
      const reader = forest.requestSources(requests, value => values.push(value));
      while (reader.take()) {}
      reader.close();
      expect(values).toHaveLength(width);
      expect(made).toHaveLength(2 + 2 * width);
      const amounts = new Set<number>();
      for (const value of values) {
        amounts.add(value.synsem.head.dose!.value!);
        expect(made).toContain(value);
      }
      for (let i = 0; i < width; i++) expect(amounts.has((i + 1) * 1000 + 102)).toBe(true);
      expect(early).toHaveLength(width);
      expect(Array.from(firstCut!.originalEdges())).toEqual([common.edges[0]]);
      expect(forest.stats.queuedConstructions - before.queued).toBe(width);
      expect(forest.stats.requestArms - before.arms).toBe(width);
      expect(forest.stats.requestOverlapChecks - before.overlaps).toBe(0);
      const counts = countsOf(forest.stats);
      let work = 0;
      for (const key of Object.keys(counts) as (keyof typeof counts)[]) {
        counts[key] -= before.counts[key];
        work += counts[key];
      }
      expect(work).toBeGreaterThan(0);
      // One singleton pair per new scope, plus at most width new pairs in
      // the earlier raw clause when its common input grows from X to L.
      workRows.push({ width, work, counts, newScopes: width, scopeCount: width + 1,
        leftProofs: commonOnLeft ? 2 : width, rightProofs: commonOnLeft ? width : 2, offeredPairs: 2 * width,
        proofLimit: 2 * width + 1, historyEntries: 2 });
      forest.all();
      expect(made).toHaveLength(2 + 2 * width);
      for (let i = 0; i < originals.length; i++) expect(made[i]).toBe(originals[i]);
      for (const value of values) expect(made).toContain(value);
    }
    expectBoundedGrowth(workRows, { commonOnLeft }, !commonOnLeft);
  }

  // Four original inputs support three requested pairs. L/R demand must
  // not repeatedly inspect old L/Y and X/R source memberships.
  const sharedRows: WorkRow[] = [];
  for (const width of [4, 16, 32]) {
    const { forest, common, group, made, scope } = pairedIncidenceFixture(2, true);
    for (const edge of common.edges) group.include(edge);
    const children = forest.requestSources([{ node: common }], () => {});
    while (children.take()) {}
    children.close();
    expect(made).toHaveLength(2);
    const repeats = 3 * width - 1, requests: ReturnType<typeof scope>[] = [];
    for (let i = 0; i < repeats; i++) requests.push(scope(2, 1));
    for (let i = 0; i < repeats; i++) requests.push(scope(1, 2));
    for (let i = 0; i < width; i++) requests.push(scope(2, 2));
    const before = { queued: forest.stats.queuedConstructions, arms: forest.stats.requestArms,
      overlaps: forest.stats.requestOverlapChecks, counts: countsOf(forest.stats) };
    const readers: ReturnType<typeof forest.requestSources>[] = [], values: HpsgSign[] = [];
    // Preserve actual scope registration order before consuming the frontier.
    for (const request of requests)
      readers.push(forest.requestSources([request], value => values.push(value)));
    while (readers[0].take()) {}
    for (const reader of readers) reader.close();
    expect(values).toHaveLength(2 * repeats + width);
    expect(made).toHaveLength(5);
    const multiplicities = new Map<number, number>(), originals = new Set<HpsgSign>();
    for (const value of values) {
      const amount = value.synsem.head.dose!.value!;
      multiplicities.set(amount, (multiplicities.get(amount) ?? 0) + 1);
      originals.add(value);
      expect(made).toContain(value);
    }
    expect(originals.size).toBe(3);
    expect(multiplicities.get(1102)).toBe(repeats);
    expect(multiplicities.get(2101)).toBe(repeats);
    expect(multiplicities.get(2102)).toBe(width);
    expect(forest.stats.queuedConstructions - before.queued).toBe(3);
    expect(forest.stats.requestArms - before.arms).toBe(requests.length);
    expect(forest.stats.requestOverlapChecks - before.overlaps).toBe(0);
    const counts = countsOf(forest.stats);
    let work = 0;
    for (const key of Object.keys(counts) as (keyof typeof counts)[]) {
      counts[key] -= before.counts[key];
      work += counts[key];
    }
    expect(work).toBeGreaterThan(0);
    sharedRows.push({ width, work, counts, newScopes: requests.length, scopeCount: requests.length,
      leftProofs: 2, rightProofs: 2, offeredPairs: requests.length, proofLimit: 2 * requests.length, historyEntries: 1 });
    forest.all();
    expect(made).toHaveLength(6);
    for (const value of originals) expect(made).toContain(value);
    expect(made.some(value => value.synsem.head.dose!.value === 1101)).toBe(true);
  }
  expectBoundedGrowth(sharedRows, { fixture: "four original proofs" }, true);

  // Serial source growth must not charge an unconsumed parent Cartesian product.
  type LateRightRow = {
    leftWidth: number; rightGrowth: number; work: number; activation: number; query: number;
    before: ReturnType<typeof countsOf>; after: ReturnType<typeof countsOf>;
    counts: ReturnType<typeof countsOf>; setup: ReturnType<typeof countsOf>;
    inputIncidenceVisits: { before: number; after: number; delta: number };
  };
  function subtractCounts(after: ReturnType<typeof countsOf>, before: ReturnType<typeof countsOf>) {
    const result = { ...after };
    for (const key of Object.keys(result) as (keyof typeof result)[]) result[key] -= before[key];
    return result;
  }
  for (const sharedFirst of [true, false]) {
    const lateRightRows: LateRightRow[] = [];
    for (const [leftWidth, rightGrowth] of [
      [4, 4], [16, 4], [32, 4], [4, 16], [4, 32], [16, 16], [32, 32]
    ]) {
      const { forest, common: right, parent, edge, group, made, scope } =
        pairedIncidenceFixture(leftWidth, false, rightGrowth + 1);
      const leftQuery: HpsgCurrentDaughterQuery<{ amount: number }> = {
        operation: {},
        native: value => ({ amount: value.synsem.head.dose!.value! }),
        classify: value => ({ key: String(value.amount) }),
        compose: (_producer, _active, a, b) => ({ key: String(Number(a.key) + Number(b.key)) }),
        transfer: (_producer, _active, a, b) => ({ amount: a.amount + b.amount }),
        project: (_producer, active) => active
      };
      const leftObserver = constraintCurrentQuery({ ...right.producer!.plan, currentQuery: leftQuery });
      const leftSource = leftObserver.source(edge.left);
      // Both original source handles are attached before the first Work.
      edge.leftSource = leftSource;
      expect(edge.left.nativeChoices).toHaveLength(leftWidth);
      expect(leftSource.snapshot().leafChoices().length).toBe(leftWidth);
      expect(group.include(right.edges[0])).toBe(true);
      const oldRight = group.snapshot(), oldRevision = oldRight.revision;
      expect(Array.from(oldRight.originalEdges())).toEqual([right.edges[0]]);
      const children = forest.requestSources([{ node: right }], () => {});
      while (children.take()) {}
      children.close();
      expect(made).toHaveLength(rightGrowth + 1);
      const originalChildren = made.slice(), originalLeft = edge.left.nativeChoices!.slice();
      for (const child of originalChildren) {
        expect(child.span.start).toBe(1);
        expect(child.span.end).toBe(3);
      }
      const requests: ReturnType<typeof scope>[] = [];
      for (let i = 0; i < leftWidth; i++) requests.push(scope(1, i + 1));
      const privateRightCuts = requests.map(request => {
        const pairs = Array.from(request.domain.daughters(edge));
        expect(pairs).toHaveLength(1);
        expect(Array.from(pairs[0].right.originalEdges())).toEqual([right.edges[0]]);
        return pairs[0].right;
      });
      const privateValues: HpsgSign[][] = requests.map(() => []), rawValues: HpsgSign[] = [];
      const privateReaders: ReturnType<typeof forest.requestSources>[] = [];
      let raw: ReturnType<typeof forest.requestSources> | undefined;
      const initial = { counts: countsOf(forest.stats), arms: forest.stats.requestArms,
        queued: forest.stats.queuedConstructions };
      function openRaw() {
        raw = forest.requestSources([{ node: parent }], value => rawValues.push(value));
        raw.peek();
      }
      if (sharedFirst) openRaw();
      for (let i = 0; i < requests.length; i++) {
        const reader = forest.requestSources([requests[i]], value => privateValues[i].push(value));
        reader.peek();
        privateReaders.push(reader);
      }
      if (!sharedFirst) openRaw();
      raw!.peek();
      const before = countsOf(forest.stats), setup = subtractCounts(before, initial.counts);
      const setupDetail = JSON.stringify({ sharedFirst, leftWidth, rightGrowth, initial, before, setup });
      // C has N+1 memberships; each exact Di=(Li,R0) contributes two.
      // C-first owns even its unopened pairs. Di-first retains N distinct owners.
      expect(setup.requestActivationProofs, setupDetail).toBe(3 * leftWidth + 1);
      expect(forest.stats.requestArms - initial.arms, setupDetail).toBe(leftWidth + 1);
      expect(forest.stats.queuedConstructions - initial.queued, setupDetail).toBe(sharedFirst ? 1 : leftWidth);
      expect(made, setupDetail).toHaveLength(rightGrowth + 1);
      expect(rawValues, setupDetail).toHaveLength(0);
      for (const values of privateValues) expect(values, setupDetail).toHaveLength(0);
      const beforeArms = forest.stats.requestArms, beforeQueued = forest.stats.queuedConstructions;
      const inputIncidenceBefore = forest.stats.inputIncidenceVisits;
      for (let i = 0; i < rightGrowth; i++) {
        expect(group.include(right.edges[i + 1])).toBe(true);
        raw!.peek();
        const current = group.snapshot(), counts = countsOf(forest.stats);
        const detail = JSON.stringify({ sharedFirst, leftWidth, rightGrowth, step: i + 1, before, counts });
        expect(current.scope, detail).toBe(oldRight.scope);
        expect(current.revision, detail).toBeGreaterThan(oldRevision);
        expect(Array.from(current.originalEdges()), detail).toEqual(right.edges.slice(0, i + 2));
        expect(Array.from(oldRight.originalEdges()), detail).toEqual([right.edges[0]]);
        // One actual C/right membership, no new clause, one pending parent Work.
        expect(counts.requestActivationProofs - before.requestActivationProofs, detail).toBe(i + 1);
        expect(forest.stats.requestArms - beforeArms, detail).toBe(0);
        expect(forest.stats.queuedConstructions - beforeQueued, detail).toBe(i + 1);
        expect(made, detail).toHaveLength(rightGrowth + 1);
        expect(rawValues, detail).toHaveLength(0);
      }
      const after = countsOf(forest.stats), counts = subtractCounts(after, before);
      const inputIncidenceVisits = { before: inputIncidenceBefore,
        after: forest.stats.inputIncidenceVisits,
        delta: forest.stats.inputIncidenceVisits - inputIncidenceBefore };
      const activation = counts.requestActivationReads + counts.requestActivationWrites +
        counts.requestActivationProofs + counts.requestActivationHistoryChecks + counts.requestActivationHeapChecks;
      const query = counts.requestOwnershipChecks + counts.requestOwnershipProbes;
      const work = activation + query;
      const detail = JSON.stringify({ sharedFirst, leftWidth, rightGrowth, before, after, counts, inputIncidenceVisits });
      expect(work, detail).toBeGreaterThan(0);
      expect(counts.requestActivationProofs, detail).toBe(rightGrowth);
      expect(forest.stats.requestOverlapChecks, detail).toBe(0);
      expect(oldRight.revision, detail).toBe(oldRevision);
      for (const cut of privateRightCuts)
        expect(Array.from(cut.originalEdges()), detail).toEqual([right.edges[0]]);
      for (const values of privateValues) expect(values, detail).toHaveLength(0);
      for (let i = 0; i < originalChildren.length; i++) expect(made[i], detail).toBe(originalChildren[i]);
      for (let i = 0; i < originalLeft.length; i++) expect(edge.left.nativeChoices![i], detail).toBe(originalLeft[i]);
      lateRightRows.push({ leftWidth, rightGrowth, work, activation, query, before, after, counts, setup,
        inputIncidenceVisits });
      raw!.close();
      for (const reader of privateReaders) reader.close();
    }
    const detail = JSON.stringify({ sharedFirst, lateRightRows });
    const row = (leftWidth: number, rightGrowth: number) =>
      lateRightRows.find(value => value.leftWidth === leftWidth && value.rightGrowth === rightGrowth)!;
    const base = row(4, 4), middle = row(16, 4), large = row(32, 4);
    for (const larger of [middle, large]) {
      expect(larger.activation, detail).toBeLessThanOrEqual(base.activation);
      expect(larger.query, detail).toBeLessThanOrEqual(base.query);
      expect(larger.work, detail).toBeLessThanOrEqual(base.work);
      expect(larger.inputIncidenceVisits.delta, detail).toBeLessThanOrEqual(base.inputIncidenceVisits.delta);
    }
    for (const width of [16, 32]) {
      const leftAxis = row(width, 4), rightAxis = row(4, width), diagonal = row(width, width);
      // Independent left preparation and right index/history costs cancel.
      // An N*K group revisit remains positive and must fail this comparison.
      // Keep construction separate and also check the sum of all seven counters.
      expect(diagonal.activation, detail)
        .toBeLessThanOrEqual(leftAxis.activation + rightAxis.activation - base.activation);
      expect(diagonal.work, detail).toBeLessThanOrEqual(leftAxis.work + rightAxis.work - base.work);
      // Driver visits remain visible even when unchanged helper flushes are skipped.
      expect(diagonal.inputIncidenceVisits.delta, detail).toBeLessThanOrEqual(
        leftAxis.inputIncidenceVisits.delta + rightAxis.inputIncidenceVisits.delta - base.inputIncidenceVisits.delta);
    }
  }
});


it("retains licensed values when a callback advances its currently reading source", () => {
  const width = 4, { forest, child, parent, group, source, made } = fixture(width);
  const handle = source.source(parent), cuts = [];
  for (const edge of child.edges) {
    group.include(edge);
    cuts.push(handle.snapshot());
  }
  const built: HpsgSign[] = [];
  const builder = forest.requestSources([{ node: parent }], value => built.push(value));
  while (builder.take()) {}
  builder.close();
  expect(built).toHaveLength(width);
  const first = { node: parent, domain: cuts[0] };
  const middle = { node: parent, domain: cuts[2] };
  const last = { node: parent, domain: cuts[3] };
  const values: HpsgSign[] = [];
  let advancing = false;
  const reader = forest.requestSources([first], value => {
    values.push(value);
    if (advancing) {
      advancing = false;
      reader.advance([{ previous: middle, request: last }]);
    }
  });
  expect(values).toEqual([built[0]]);
  advancing = true;
  reader.advance([{ previous: first, request: middle }]);
  reader.peek();
  expect(values).toEqual(built);
  for (let i = 0; i < width; i++) expect(values[i]).toBe(built[i]);
  expect(made).toHaveLength(2 * width);
  reader.close();
});

it("keeps original query factories ordered on one live producing edge", () => {
  const { forest, child, upper, group, made } = fixture(3, true);
  for (const edge of child.edges) group.include(edge);
  const target = upper!;
  function query(kind: "forward" | "reverse" | "unknown") {
    const current: HpsgCurrentDaughterQuery<{ amount: number }> = {
      operation: {},
      native: value => kind === "unknown" && value.span.start === 0 && value.synsem.head.dose!.value === 1
        ? null : { amount: kind === "reverse" && value.span.start === 0
          ? 4 - value.synsem.head.dose!.value! : value.synsem.head.dose!.value! },
      classify: value => ({ key: String(value.amount) }),
      compose: (_source, _active, left, right) => ({ key: String(Number(left.key) + Number(right.key)) }),
      transfer: (_source, _active, left, right) => ({ amount: left.amount + right.amount }),
      project: (_source, _active, value) => value
    };
    return constraintCurrentQuery({ ...target.producer!.plan, currentQuery: current });
  }
  const a = query("forward"), b = query("reverse"), unknown = query("unknown");
  const ar = a.rows(target).rows, br = b.rows(target).rows, ur = unknown.rows(target).rows;
  const a1 = ar.find(row => row.active?.key === "11101")!;
  const a2 = ar.find(row => row.active?.key === "11102")!;
  const a3 = ar.find(row => row.active?.key === "11103")!;
  const b1 = br.find(row => row.active?.key === "11101")!;
  const b3 = br.find(row => row.active?.key === "11103")!;
  const u = ur.find(row => !row.active)!;
  expect(a1.proofObservation).not.toBe(b1.proofObservation);
  expect(u.active).toBeUndefined();
  const domains = [
    a.source(target, [a1]).snapshot(), b.source(target, [b1]).snapshot(),
    unknown.source(target, [u]).snapshot(), a.source(target, [a2]).snapshot(),
    a.source(target, [a1, b3]).snapshot(), a.source(target, [a1, b1]).snapshot(),
    a.source(target, [a3]).snapshot()
  ];
  const selected: HpsgSign[][] = [], deliveries: { observer: number; value: HpsgSign }[] = [];
  const readers: ReturnType<typeof forest.requestSources>[] = [];
  for (let i = 0; i < domains.length; i++) {
    const values: HpsgSign[] = [];
    selected.push(values);
    readers.push(forest.requestSources([{ node: target, domain: domains[i] }], value => {
      values.push(value); deliveries.push({ observer: i, value });
    }));
  }
  expect(made).toHaveLength(0);
  while (readers[0].take()) {}
  expect(made).toHaveLength(9);
  const actual = target.live!;
  expect(actual).toHaveLength(3);
  expect(selected).toEqual([
    [actual[0].sign], [actual[2].sign], [actual[0].sign], [actual[1].sign],
    [actual[0].sign], [], [actual[2].sign]
  ]);
  expect(deliveries).toEqual([
    { observer: 0, value: actual[0].sign }, { observer: 2, value: actual[0].sign },
    { observer: 4, value: actual[0].sign }, { observer: 3, value: actual[1].sign },
    { observer: 1, value: actual[2].sign }, { observer: 6, value: actual[2].sign }
  ]);
  for (const reader of readers) reader.close();
  forest.all();
  expect(made).toHaveLength(9);
});
