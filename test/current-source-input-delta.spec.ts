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

it("activates independent original supports without comparing compatible source clauses", () => {
  for (const unknown of [false, true]) {
    const workRows: { width: number; work: number; counts: Record<string, number> }[] = [];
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
      workRows.push({ width, work, counts });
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
