import { expect, it } from "vitest";
import { constraintCurrentQuery, constraintForest, type ConstraintNode, type ForestDaughterRelations }
  from "../src/hpsg/constraint-forest";
import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { emptySynsem, type HpsgCurrentDaughterQuery, type HpsgPhraseRule, type HpsgSign }
  from "../src/hpsg/signature";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

function native(start: number, end: number, amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  const consumedTokenIndices: number[] = [];
  for (let at = start; at < end; at++) consumedTokenIndices.push(at);
  return { type: "word-sign", span: { start, end }, synsem,
    fs: signFeatureStructure("word-sign", synsem), tokens: [], evidence: [],
    score: end - start, consumedTokenIndices };
}
function amount(sign: HpsgSign | undefined): number {
  if (!sign) throw new TypeError("The original sign-producing fixture has no selected Sign");
  return sign.synsem.head.dose!.value!;
}

function fixture(width: number, observed = false, ordinary = false, rightWidth = 1) {
  const input: HpsgSign[] = [], orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  const orderReads = { count: 0 };
  let ordinal = 0;
  function born(sign: HpsgSign) {
    const order = { kind: "lexical" as const, index: ordinal++ };
    orders.set(sign, { get created() { orderReads.count++; return order; }, first: order });
    return sign;
  }
  for (let i = 0; i < width; i++) input.push(born(native(0, 1, i + 1)));
  for (let i = 0; i < rightWidth; i++) input.push(born(native(1, 2, 100 * (i + 1))));
  const head = ordinary ? born(native(2, 3, 1000)) : undefined;
  if (head) input.push(head);
  const state = { classify: 0, compose: 0, bodies: 0 };
  const query: HpsgCurrentDaughterQuery<{ amount: number }> = {
    operation: {},
    native: value => ({ amount: amount(value) }),
    classify: () => ({ key: "same-current" }),
    compose: () => ({ key: "same-current" }),
    transfer: (_producer, _active, left, right) => ({ amount: left.amount + right.amount }),
    project: (_producer, active) => active
  };
  const source: HpsgPhraseRule<object> = {
    id: "test.live-native-incidence", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    currentQuery: observed ? () => query : undefined,
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      classify(_context, sign) {
        state.classify++;
        return sign.span.start === 0 && sign.span.end === 1 ? { key: "left" }
          : sign.span.start === 1 && sign.span.end === 2 ? { key: "right" } : undefined;
      },
      daughterRoles: active => active.key === "left" ? { left: 1, right: 0 }
        : active.key === "right" ? { left: 0, right: 1 } : { left: 0, right: 0 },
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose(_context, left, right) {
        state.compose++;
        return left.key === "left" && right.key === "right" ? { key: "pair" } : undefined;
      }
    },
    combine(_context, left, right) {
      state.bodies++;
      return native(left.span.start, right.span.end, amount(left) + amount(right));
    }
  };
  const receiver: HpsgPhraseRule<object> = {
    id: "test.live-native-observer", admission: "exhaustive",
    currentQuery: () => query, combine: () => undefined
  };
  const context = {}, grammar = { lexicalRules: [], phraseRules: ordinary ? [source, receiver] : [source] };
  const relations: ForestDaughterRelations<object> = new Map();
  for (const rule of grammar.phraseRules) relations.set(rule, compileDaughterPlan(rule, context));
  const forest = constraintForest(context, grammar, new Set([source]), input, ordinary ? 3 : 2,
    () => 0, orders, true, undefined, undefined, relations);
  let root: ConstraintNode | undefined;
  for (const node of forest.prepareBoundary(0, false)) {
    if (node.producer?.plan.production === source && node.end === 2 && !node.nativeChoices) root = node;
  }
  if (!root) throw new TypeError("Missing actual original static source");
  expect(root.edges).toHaveLength(1);
  const edge = root.edges[0], left = edge.left;
  function append(value: number) {
    const sign = born(native(0, 1, value));
    input.push(sign);
    forest.nativeChanged(undefined, sign);
    return sign;
  }
  function replace(previous: HpsgSign, value: number) {
    const index = input.indexOf(previous);
    if (index < 0) throw new TypeError("Replacement lost its original chart input");
    const sign = born(native(previous.span.start, previous.span.end, value));
    input[index] = sign;
    forest.nativeChanged(previous, sign);
    return sign;
  }
  return { forest, root, left, edge, query, source, receiver, relations, head, state, input, orders, orderReads, append, replace };
}

for (const width of [2, 4, 8]) {
  it("delivers only a same-cell suffix to retained static incidents at width " + width, () => {
    const f = fixture(width);
    expect(f.edge.leftSource).toBeUndefined();
    expect(f.edge.rightSource).toBeUndefined();
    const observation = constraintCurrentQuery({ ...f.root.producer!.plan, currentQuery: f.query });
    const handle = observation.source(f.root), oldCut = handle.snapshot();
    const oldValues: HpsgSign[] = [], currentValues: HpsgSign[] = [];
    const old = f.forest.requestSources([{ node: f.root, domain: oldCut }], value => oldValues.push(value));
    const current = f.forest.requestSources([{ node: f.root }], value => currentValues.push(value));
    while (current.take()) {}
    expect(currentValues.map(amount)).toEqual(Array.from({ length: width }, (_, i) => 101 + i));
    expect(oldValues).toEqual(currentValues);
    const originalValues = currentValues.slice();
    const originalNative = Array.from(oldCut.daughters(f.edge))[0].left.leafChoices();
    const before = { ...f.forest.stats }, pure = { ...f.state };
    expect.soft(pure.bodies, "initial original-pair constructions before append").toBe(width);
    for (let i = 0; i < width; i++) f.append(width + i + 1);
    // The original open reader consumes actual source events. Reopen,
    // a new request, and a topology reconstruction cannot rescue this path.
    while (current.take()) {}
    expect(currentValues.map(amount)).toEqual(Array.from({ length: 2 * width }, (_, i) => 101 + i));
    expect(oldValues).toEqual(originalValues);
    for (let i = 0; i < width; i++) expect(currentValues[i]).toBe(originalValues[i]);
    expect(f.root.edges).toEqual([f.edge]);
    expect(f.edge.left).toBe(f.left);
    expect.soft(f.state.bodies - pure.bodies, "actual native append construction delta").toBe(width);
    expect(f.state).toEqual({ classify: pure.classify + width, compose: pure.compose, bodies: 2 * width });
    expect(f.forest.stats.nodes - before.nodes).toBe(0);
    expect(f.forest.stats.edges - before.edges).toBe(0);
    expect(f.forest.stats.filteringPairs - before.filteringPairs).toBe(0);
    expect(f.forest.stats.inputPrimingVisits - before.inputPrimingVisits).toBe(width);
    expect(f.forest.stats.indexedNativeChoices - before.indexedNativeChoices).toBe(width);
    expect(f.forest.stats.sourceReceiverAttempts - before.sourceReceiverAttempts).toBe(width);
    // This independently retained source observer now learns the same
    // original native delta. Its historical cut still has the old extent.
    observation.sourceEdge(f.left);
    const nextCut = handle.snapshot();
    const currentNative = Array.from(nextCut.daughters(f.edge))[0].left.leafChoices();
    expect(currentNative.values).toBe(originalNative.values);
    expect(originalNative.length).toBe(width);
    expect(currentNative.length).toBe(2 * width);
    expect(Array.from(oldCut.daughters(f.edge))[0].left.leafChoices().length).toBe(width);
    old.close(); current.close();
  });
}

it("advances a native source reader from its captured cut without rereading its peer's old prefix", () => {
  const f = fixture(4, true);
  const handle = f.left.producer!.currentSources!(f.left)[0];
  const oldCut = handle.snapshot(), prior = { node: f.left, domain: oldCut };
  const fixed: HpsgSign[] = [], advancing: HpsgSign[] = [], whole: HpsgSign[] = [];
  const old = f.forest.requestSources([prior], value => fixed.push(value));
  const reader = f.forest.requestSources([prior], value => advancing.push(value));
  const current = f.forest.requestSources([{ node: f.left }], value => whole.push(value));
  expect(fixed.map(amount)).toEqual([1, 2, 3, 4]);
  expect(advancing).toEqual(fixed);
  expect(whole).toEqual(fixed);
  const attempts = f.forest.stats.sourceReceiverAttempts;
  const appended = f.append(5);
  current.peek();
  expect(whole).toEqual([...fixed, appended]);
  expect(advancing).toEqual(fixed);
  expect(f.forest.stats.sourceReceiverAttempts - attempts).toBe(1);
  const next = handle.snapshot();
  expect(next).not.toBe(oldCut);
  expect(next.leafChoices().values).toBe(oldCut.leafChoices().values);
  expect(oldCut.leafChoices().length).toBe(4);
  expect(next.leafChoices().length).toBe(5);
  const beforeAdvance = f.forest.stats.sourceReceiverAttempts;
  reader.advance([{ previous: prior, request: { node: f.left, domain: next } }]);
  expect(advancing).toEqual([...fixed, appended]);
  expect(fixed.map(amount)).toEqual([1, 2, 3, 4]);
  expect(f.forest.stats.sourceReceiverAttempts - beforeAdvance).toBe(1);
  old.close(); reader.close(); current.close();
});

it("keeps an ordinary current reader attached when a static original edge gains native choices", () => {
  const f = fixture(2, false, true), received: HpsgSign[] = [];
  const request = { rule: f.receiver, plan: f.relations.get(f.receiver)!,
    current: f.head!, neighborsOnLeft: true, boundary: 2, live: () => true };
  const reader = f.forest.ordinary([request], (actual, sign) => {
    expect(actual).toBe(request);
    received.push(sign);
  });
  while (reader.take()) {}
  expect(received.map(amount)).toEqual([101, 102]);
  const first = received.slice(), compose = f.state.compose;
  f.append(3);
  while (reader.take()) {}
  expect(received.map(amount)).toEqual([101, 102, 103]);
  expect(received[0]).toBe(first[0]); expect(received[1]).toBe(first[1]);
  expect(f.state.bodies).toBe(3);
  expect(f.state.compose).toBe(compose);
  expect(f.root.edges).toEqual([f.edge]);
  expect(f.edge.leftSource).toBeUndefined();
  expect(f.edge.rightSource).toBeUndefined();
  reader.close();
});


it("retires accepted Work through the replaced native epoch while retaining its sibling", () => {
  const f = fixture(2), values: HpsgSign[] = [];
  const current = f.forest.requestSources([{ node: f.root }], value => values.push(value));
  while (current.take()) {}
  expect(values.map(amount)).toEqual([101, 102]);
  const replacedSign = f.left.nativeChoices![0];
  const priorNative = f.left.nativeValues![0], siblingNative = f.left.nativeValues![1];
  const prior = f.root.live!.find(value => value.sign === values[0])!;
  const sibling = f.root.live!.find(value => value.sign === values[1])!;
  expect(priorNative.live).toBe(true);
  expect(prior.live).toBe(true);
  expect(siblingNative.live).toBe(true);
  expect(sibling.live).toBe(true);

  const replacement = f.replace(replacedSign, 5);
  expect(f.input).not.toContain(replacedSign);
  expect(f.input[0]).toBe(replacement);
  const previousBirth = f.orders.get(replacedSign)!.created;
  const nextBirth = f.orders.get(replacement)!.created;
  expect(previousBirth.kind).toBe("lexical");
  expect(nextBirth.kind).toBe("lexical");
  if (previousBirth.kind !== "lexical" || nextBirth.kind !== "lexical")
    throw new TypeError("Native fixture lost its actual lexical event");
  expect(nextBirth.index).toBeGreaterThan(previousBirth.index);
  while (current.take()) {}

  expect(priorNative.live).toBe(false);
  expect(prior.live).toBe(false);
  expect(f.left.nativeValues![1]).toBe(siblingNative);
  expect(siblingNative.live).toBe(true);
  expect(sibling.live).toBe(true);
  expect(sibling.sign).toBe(values[1]);
  expect(values.map(amount)).toEqual([101, 102, 105]);
  expect(f.state.bodies).toBe(3);
  expect(f.root.edges).toEqual([f.edge]);

  const live: HpsgSign[] = [];
  const latest = f.forest.requestSources([{ node: f.root }], value => live.push(value));
  while (latest.take()) {}
  expect(live.map(amount)).toEqual([102, 105]);
  expect(live[0]).toBe(sibling.sign);
  expect(live[1]).toBe(values[2]);
  expect(live).not.toContain(prior.sign);
  expect(f.state.bodies).toBe(3);
  current.close(); latest.close();
});


it("retains only live native products when the same pending reader loses a source rectangle", () => {
  const work: { width: number; reads: number }[] = [];
  for (const width of [8, 16, 32]) {
    const f = fixture(width, false, false, width), values: HpsgSign[] = [];
    const current = f.forest.requestSources([{ node: f.root }], value => values.push(value));
    expect(current.take()).toBe(true);
    expect(values.map(amount)).toEqual([101]);
    expect(f.state.bodies).toBe(1);
    const originalEdge = f.edge, originalLeft = f.left, originalRight = f.edge.right;
    const retired = f.left.nativeValues!.slice(0, width - 1);
    const survivor = f.left.nativeValues![width - 1];
    const previous = f.input.slice(0, width - 1);
    f.input.splice(0, width - 1);
    for (const sign of previous) f.forest.nativeChanged(sign, undefined);
    for (const value of retired) expect(value.live).toBe(false);
    expect(survivor.live).toBe(true);
    const before = { ...f.forest.stats }, orderReads = f.orderReads.count;
    while (current.take()) {}
    expect(values.map(amount)).toEqual([101, ...Array.from({ length: width }, (_, i) => 100 * (i + 1) + width)]);
    expect(f.state.bodies).toBe(1 + width);
    expect(f.root.edges).toEqual([originalEdge]);
    expect(f.edge.left).toBe(originalLeft);
    expect(f.edge.right).toBe(originalRight);
    expect(f.left.nativeValues![width - 1]).toBe(survivor);
    expect(f.root.live!.filter(value => value.live).map(value => amount(value.sign)))
      .toEqual(Array.from({ length: width }, (_, i) => 100 * (i + 1) + width));
    work.push({ width, reads: f.orderReads.count - orderReads });
    expect(f.forest.stats.queuedConstructions - before.queuedConstructions).toBe(width);
    current.close();
  }
  // N publications and N surviving products must not enumerate the withdrawn
  // N-by-N rectangle. Count original order reads, including rejected pairs.
  for (let i = 1; i < work.length; i++)
    expect.soft(work[i].reads, JSON.stringify(work)).toBeLessThanOrEqual(3 * work[i - 1].reads);
});


it("retires a retained selected ownership region without enlarging the old source cut", () => {
  const work: { width: number; reads: number }[] = [];
  for (const width of [8, 16, 32]) {
    const f = fixture(1, false, false, width);
    const source = constraintCurrentQuery({ ...f.root.producer!.plan, currentQuery: f.query });
    const handle = source.source(f.root), cut = handle.snapshot();
    const originalNative = Array.from(cut.daughters(f.edge))[0].left.leafChoices();
    const oldValues: HpsgSign[] = [], currentValues: HpsgSign[] = [];
    const old = f.forest.requestSources([{ node: f.root, domain: cut }], value => oldValues.push(value));
    const current = f.forest.requestSources([{ node: f.root }], value => currentValues.push(value));
    while (current.take()) {}
    const initial = currentValues.slice();
    expect(initial.map(amount)).toEqual(Array.from({ length: width }, (_, i) => 100 * (i + 1) + 1));
    expect(oldValues).toEqual(initial);
    const appended: HpsgSign[] = [];
    for (let i = 0; i < width; i++) appended.push(f.append(i + 2));
    expect(current.take()).toBe(true);
    expect(currentValues.map(amount)).toEqual([...initial.map(amount), 102]);
    expect(f.state.bodies).toBe(width + 1);
    const survivor = f.left.nativeValues![width], orderReads = f.orderReads.count;
    for (let i = 0; i < width - 1; i++) {
      f.input.splice(f.input.indexOf(appended[i]), 1);
      f.forest.nativeChanged(appended[i], undefined);
      expect(f.left.nativeValues![i + 1].live).toBe(false);
    }
    expect(survivor.live).toBe(true);
    while (current.take()) {}
    work.push({ width, reads: f.orderReads.count - orderReads });
    const surviving = Array.from({ length: width }, (_, i) => 100 * (i + 1) + width + 1);
    expect(currentValues.map(amount)).toEqual([...initial.map(amount), 102, ...surviving]);
    expect(oldValues).toEqual(initial);
    for (let i = 0; i < width; i++) expect(currentValues[i]).toBe(initial[i]);
    expect(f.state.bodies).toBe(2 * width + 1);
    expect(f.root.edges).toEqual([f.edge]);
    expect(f.edge.left).toBe(f.left);
    expect(f.left.nativeValues![width]).toBe(survivor);
    const retainedNative = Array.from(cut.daughters(f.edge))[0].left.leafChoices();
    expect(retainedNative.length).toBe(1);
    expect(retainedNative.values).toBe(originalNative.values);
    expect(originalNative.length).toBe(1);
    expect(f.root.live!.filter(value => value.live).map(value => amount(value.sign)))
      .toEqual([...initial.map(amount), ...surviving]);
    old.close(); current.close();
  }
  for (let i = 1; i < work.length; i++)
    expect.soft(work[i].reads, JSON.stringify(work)).toBeLessThanOrEqual(3 * work[i - 1].reads);
});
