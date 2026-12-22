import { originalRankReceipt } from "./helpers/original-rank-receipt";
import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { compareAgendaOrder, pairAgendaOrder, type AgendaOrder, type SignAgendaOrder } from "../src/hpsg/agenda-order";

type ReadMode = "complete" | "fragments";
type Construction = { left: HpsgSign; right: HpsgSign; mother: HpsgSign };

function native(start: number, end: number, amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  const consumedTokenIndices: number[] = [];
  for (let index = start; index < end; index++) consumedTokenIndices.push(index);
  return {
    type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score: end - start,
    evidence: [], consumedTokenIndices
  };
}

function quantity(sign: HpsgSign): number { return sign.synsem.head.dose!.value!; }

function fixture(size: number) {
  const left: HpsgSign[] = [], right: HpsgSign[] = [];
  for (let index = 0; index < size; index++) {
    left.push(native(0, 1, (index + 1) * 100));
    right.push(native(1, 2, index + 1));
  }
  const tail = native(2, 3, 10000);
  const leaves = left.concat(right, [tail]);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  const originalOrders = new WeakMap<HpsgSign, AgendaOrder>();
  for (let index = 0; index < leaves.length; index++) {
    const event = { kind: "lexical" as const, index };
    orders.set(leaves[index], { created: event, first: event });
    originalOrders.set(leaves[index], event);
  }

  const decisions = new Map<string, number>();
  const positive = new Set<string>(), negative = new Set<string>();
  function decide(producer: string, a: string, b: string, start: number, split: number, end: number, key?: string) {
    const tuple = JSON.stringify([producer, start, split, end, a, b]);
    decisions.set(tuple, (decisions.get(tuple) ?? 0) + 1);
    (key ? positive : negative).add(tuple);
    return key ? { key } : undefined;
  }
  const produced: Construction[] = [], received: Construction[] = [];
  const sourceByMother = new WeakMap<HpsgSign, Construction>();
  const source: HpsgPhraseRule<object> = {
    id: "test.native-choice-source", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: () => ({ left: 1, right: 1 }),
      classify: (_context, sign) => ({ key: sign.span.start === 2 ? "blocked-tail" : "source-leaf" }),
      compose: (_context, a, b, start, split, end) =>
        decide("source", a.key, b.key, start, split, end,
          start === 0 && split === 1 && end === 2 ? "source-pair" : undefined),
      project: () => undefined
    },
    combine(_context, a, b) {
      const mother = native(a.span.start, b.span.end, quantity(a) + quantity(b));
      const record = { left: a, right: b, mother };
      produced.push(record);
      sourceByMother.set(mother, record);
      return mother;
    }
  };
  const receiver: HpsgPhraseRule<object> = {
    id: "test.native-choice-receiver", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: () => ({ left: 1, right: 1 }),
      classify: (_context, sign) => sign.span.start === 2 ? { key: "receiver-leaf" } : undefined,
      compose: (_context, a, b, start, split, end) =>
        decide("receiver", a.key, b.key, start, split, end,
          a.key === "foreign-pair" && b.key === "receiver-leaf" && start === 0 && split === 2 && end === 3
            ? "receiver-root" : undefined),
      project: (_context, producer, active) =>
        producer === source.restricted && active.key === "source-pair" ? { key: "foreign-pair" } : undefined
    },
    combine(_context, a, b) {
      const mother = native(a.span.start, b.span.end, quantity(a) + quantity(b));
      received.push({ left: a, right: b, mother });
      return mother;
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [source, receiver] },
    new Set([source, receiver]), leaves, 3, () => 0, orders, true);
  return { forest, left, right, tail, leaves, orders, originalOrders, decisions, positive, negative,
    produced, received, sourceByMother };
}

for (const mode of ["complete", "fragments"] as const) {
  it.each([1, 2, 4, 8])("shares interface decisions while retaining all paired outputs from %i native choices per axis through " + mode, size => {
    const value = fixture(size);
    const { forest, left, right, tail, leaves, orders, originalOrders, decisions, positive, negative,
      produced, received, sourceByMother } = value;
    expect(forest.completeInterfaces).toBe(true);
    expect(produced).toHaveLength(0);
    const roots: HpsgSign[] = [];
    if (mode === "complete") forest.selectComplete(sign => roots.push(sign), () => false);
    else {
      forest.all();
      for (const sign of forest.output) if (sign.span.start === 0 && sign.span.end === 3) roots.push(sign);
    }

    const expected: number[] = [];
    for (const a of left) for (const b of right) expected.push(quantity(a) + quantity(b) + quantity(tail));
    expected.sort((a, b) => a - b);
    expect(roots.map(quantity).sort((a, b) => a - b)).toEqual(expected);
    expect(roots).toHaveLength(size * size);

    const seenPairs = new Set<string>(), receivedSources = new Set<HpsgSign>();
    const receiverMothers = new Set<HpsgSign>();
    for (const record of received) {
      expect(record.right).toBe(tail);
      const proof = sourceByMother.get(record.left);
      expect(proof).toBeDefined();
      const a = left.indexOf(proof!.left), b = right.indexOf(proof!.right);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(b).toBeGreaterThanOrEqual(0);
      seenPairs.add(a + "/" + b);
      receivedSources.add(record.left);
      receiverMothers.add(record.mother);
      const actual = orders.get(record.left);
      expect(actual).toBeDefined();
      const expectedOrder = pairAgendaOrder(orders.get(proof!.left)!.created, orders.get(proof!.right)!.created, 0);
      expect(compareAgendaOrder(actual!.created, expectedOrder)).toBe(0);
    }
    expect(seenPairs.size).toBe(size * size);
    expect(receivedSources.size).toBe(size * size);
    for (const sign of roots) {
      expect(receiverMothers.has(sign)).toBe(true);
      const record = received.find(candidate => candidate.mother === sign)!;
      const expectedOrder = pairAgendaOrder(orders.get(record.left)!.created, orders.get(tail)!.created, 1);
      expect(compareAgendaOrder(orders.get(sign)!.created, expectedOrder)).toBe(0);
    }
    for (const sign of leaves)
      expect(compareAgendaOrder(orders.get(sign)!.created, originalOrders.get(sign)!)).toBe(0);

    // Both successful and refused projected tuples are constant decisions.
    // All size² distinct native results above remain required output work.
    expect(positive.size).toBeGreaterThan(0);
    expect(negative.size).toBeGreaterThan(0);
    for (const [tuple, calls] of decisions) expect(calls, tuple).toBe(1);

    const reporter = (globalThis as unknown as {
      __wholeNativeChoiceWork?: (record: {
        size: number; mode: ReadMode; outputs: number; uniqueSourceSupports: number;
        pureDecisions: number; positiveDecisions: number; negativeDecisions: number;
        sourceConstructiveCalls: number; receiverConstructiveCalls: number;
        filteringPairs: number; constructivePairs: number; nodes: number; edges: number;
      }) => void
    }).__wholeNativeChoiceWork;
    reporter?.({ size, mode, outputs: roots.length, uniqueSourceSupports: seenPairs.size,
      pureDecisions: decisions.size, positiveDecisions: positive.size, negativeDecisions: negative.size,
      sourceConstructiveCalls: produced.length, receiverConstructiveCalls: received.length,
      filteringPairs: forest.stats.filteringPairs, constructivePairs: forest.stats.constructivePairs,
      nodes: forest.stats.nodes, edges: forest.stats.edges });
  });
}

// These adjacent representable child scores become exactly equal after the
// actual parent adds one. The lower child therefore wins on evidence length.
it.each([false, true])("retains the shorter proof when parent addition rounds different native scores to a tie (reverse %s)", reverse => {
  const lower = native(0, 1, 1), higher = native(0, 1, 2), tail = native(1, 2, 100);
  lower.score = 0.09999999999999999;
  higher.score = 0.1;
  higher.evidence = [{ rule: "test.native-choice-extra-proof", tokenIndices: [0] }];
  tail.score = 1;
  expect(lower.score).toBeLessThan(higher.score);
  expect(lower.score + tail.score).toBe(higher.score + tail.score);
  const leaves = reverse ? [tail, higher, lower] : [lower, higher, tail];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let index = 0; index < leaves.length; index++) {
    const event = { kind: "lexical" as const, index };
    orders.set(leaves[index], { created: event, first: event });
  }
  const constructions: Construction[] = [];
  const rule: HpsgPhraseRule<object> = {
    id: "test.native-choice-rounded-rank", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true,
      stableDaughters: () => true,
      daughterRoles: () => ({ left: 1, right: 1 }),
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: () => ({ key: "native" }),
      compose: (_context, _a, _b, start, split, end) =>
        start === 0 && split === 1 && end === 2 ? { key: "root" } : undefined,
      project: () => undefined
    },
    combine(_context, a, b, accept) {
      const mother = native(a.span.start, b.span.end, quantity(a) + quantity(b));
      mother.score = a.score + b.score;
      mother.evidence = a.evidence.concat(b.evidence);
      if (accept && !accept(mother.type, mother.span.start, mother.span.end, mother.synsem,
        mother.consumedTokenIndices.length, mother.score, mother.evidence.length)) return;
      constructions.push({ left: a, right: b, mother });
      return mother;
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 2, (_type, _synsem, _tokens, score, proofs, prior) =>
      score - prior.score || prior.evidence.length - proofs,
    orders, true, undefined, undefined, undefined,
    originalRankReceipt(rule, leaves, { features: 2, ownedSource: 2, scope: { bodyEnd: 1, complete: 2, witnesses: [higher] } }), new Map());
  let selected: HpsgSign | undefined;
  const dominates = (sign: HpsgSign, bound: { score: number; evidence: number }) =>
    sign.score > bound.score || sign.score === bound.score && sign.evidence.length <= bound.evidence;
  forest.selectComplete(sign => {
    if (!selected || sign.score > selected.score ||
      sign.score === selected.score && sign.evidence.length < selected.evidence.length) selected = sign;
  }, upper => !!selected && dominates(selected, upper), undefined, dominates);
  expect(selected).toBeDefined();
  expect(quantity(selected!)).toBe(101);
  expect(selected!.score).toBe(1.1);
  expect(selected!.evidence).toEqual([]);
  const proof = constructions.find(record => record.mother === selected);
  expect(proof).toBeDefined();
  expect(proof!.left).toBe(lower);
  expect(proof!.right).toBe(tail);
  expect(compareAgendaOrder(orders.get(selected!)!.created,
    pairAgendaOrder(orders.get(lower)!.created, orders.get(tail)!.created, 0))).toBe(0);

  // Completing the diagnostic consumer resumes both real native payloads,
  // including the higher-score child which loses only at the parent.
  forest.all();
  const complete = forest.output.filter(sign => sign.span.start === 0 && sign.span.end === 2);
  expect(complete.map(quantity).sort((a, b) => a - b)).toEqual([101, 102]);
  for (const sign of complete) {
    const record = constructions.find(candidate => candidate.mother === sign);
    expect(record).toBeDefined();
    expect(record!.right).toBe(tail);
    expect(record!.left === lower || record!.left === higher).toBe(true);
  }
});

it.each([false, true])("primes a shared original input once per direction (many on left %s)", manyOnLeft => {
  const width = 192, incidenceCount = 16;
  const left: HpsgSign[] = [], right: HpsgSign[] = [];
  for (let i = 1; i <= (manyOnLeft ? width : incidenceCount); i++) left.push(native(0, 1, i));
  for (let i = 1; i <= (manyOnLeft ? incidenceCount : width); i++) right.push(native(1, 2, i));
  const leaves = manyOnLeft ? left.concat(right) : right.concat(left);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let i = 0; i < leaves.length; i++) {
    const order = { kind: "lexical" as const, index: i };
    orders.set(leaves[i], { created: order, first: order });
  }
  const constructed: Construction[] = [];
  const rule: HpsgPhraseRule<object> = {
    id: "test.native-directional-priming", admission: "join",
    daughterRelation: () => ({
      left: quantity, right: quantity,
      admits: (a,b) => a === b,
      keys(value, _left, emit) { emit(value); }
    }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: () => ({ left: 1, right: 1 }),
      classify: (_context, sign) => ({
        key: sign.span.start === (manyOnLeft ? 0 : 1) ? "shared" : "counterpart:" + quantity(sign)
      }),
      compose: (_context, _left, _right, start, split, end) => start === 0 && split === 1 && end === 2
        ? { key: "selected" } : undefined
    },
    combine(_context, a, b) {
      const mother = native(0, 2, quantity(a) + quantity(b));
      constructed.push({ left: a, right: b, mother });
      return mother;
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 2, () => 0, orders, true);
  forest.all();
  expect(forest.stats.edges).toBe(incidenceCount);
  expect(forest.stats.indexedNativeChoices).toBe(width + incidenceCount);
  expect(constructed).toHaveLength(incidenceCount);
  for (let i = 0; i < constructed.length; i++) {
    expect(constructed[i].left).toBe(left[i]);
    expect(constructed[i].right).toBe(right[i]);
    expect(constructed[i].mother.synsem.head.dose?.value).toBe(2 * (i + 1));
    expect(compareAgendaOrder(orders.get(constructed[i].mother)!.created,
      pairAgendaOrder(orders.get(left[i])!.created, orders.get(right[i])!.created, 0))).toBe(0);
  }
  expect(forest.stats.inputPrimingVisits).toBe(width + incidenceCount);
  expect(forest.stats.inputCohortSeedVisits).toBe(incidenceCount);
});
