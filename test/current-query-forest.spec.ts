import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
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

function fixture(width: number, sourceOnLeft: boolean, sharedReceiver = false, packedSourceI = false) {
  const start = sourceOnLeft ? 0 : 1;
  const leaves: HpsgSign[] = [], sourceValues: HpsgSign[] = [], receiverInputs: HpsgSign[] = [];
  for (let i = 0; i < width; i++) leaves.push(sign(start, start + 1, 2 * i + (i === width - 1 ? 1 : 0)));
  leaves.push(sign(start + 1, start + 2, 0));
  leaves.push(sourceOnLeft ? sign(2, 3, 100) : sign(0, 1, 100));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let i = 0; i < leaves.length; i++) {
    const order = { kind: "lexical" as const, index: i };
    orders.set(leaves[i], { created: order, first: order });
  }
  const source: HpsgPhraseRule<object> = {
    id: "test.query-source", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true, daughterRoles: () => ({ left: 1, right: 1 }),
      classify: (_context, value) => value.span.start >= start && value.span.end <= start + 2
        ? { key: packedSourceI ? String(value.synsem.head.dose!.value) : "native" } : undefined,
      compose: (_context, left, right, a, split, end) =>
        a === start && split === start + 1 && end === start + 2
          ? packedSourceI ? { key: "source:" + (Number(left.key) + Number(right.key)), countFreeKey: "source" }
            : { key: "source" } : undefined,
      project: () => undefined
    },
    combine(_context, left, right) {
      const value = sign(left.span.start, right.span.end,
        left.synsem.head.dose!.value! + right.synsem.head.dose!.value!);
      sourceValues.push(value);
      return value;
    }
  };
  let queryPairs = 0;
  const query: HpsgCurrentDaughterQuery<{ amount: number }> = {
    operation: {},
    native: value => ({ amount: value.synsem.head.dose!.value! }),
    classify: value => ({ key: packedSourceI ? "same-current" : String(value.amount % 2) }),
    compose(producer, _active, left, right) {
      if (producer !== source.restricted) return null;
      queryPairs++;
      return { key: packedSourceI ? "same-current" : String((Number(left.key) + Number(right.key)) % 2) };
    },
    transfer(producer, _active, left, right) {
      return producer === source.restricted ? { amount: left.amount + right.amount } : null;
    },
    project(producer, active, current) {
      const admitted = packedSourceI ? active.key === "source:" + (2 * width - 1) : current.key === "1";
      return producer === source.restricted && admitted ? { key: "observed" } : undefined;
    }
  };
  const receiver: HpsgPhraseRule<object> = {
    id: "test.query-receiver", admission: "join", immutableDaughters: true,
    currentQuery: () => query,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: value => value, right: value => value }),
    restricted: {
      nativeConstraintEdges: () => true, daughterRoles: () => ({ left: 1, right: 1 }),
      classify: (_context, value) => sourceOnLeft ? value.span.start === 2 ? { key: "tail" } : undefined
        : value.span.end === 1 ? { key: "tail" } : undefined,
      constructedRoles: (_context, producer) => producer === source.restricted
        ? { left: sourceOnLeft ? 1 : 0, right: sourceOnLeft ? 0 : 1 } : { left: 0, right: 0 },
      project: (_context, producer) => producer === source.restricted ? null : undefined,
      compose: (_context, left, right, a, _split, end) => a === 0 && end === 3 &&
        (sourceOnLeft ? left.key === "observed" && right.key === "tail"
          : left.key === "tail" && right.key === "observed") ? { key: "complete" } : undefined
    },
    combine(_context, left, right) {
      receiverInputs.push(sourceOnLeft ? left : right);
      return sign(0, 3, left.synsem.head.dose!.value! + right.synsem.head.dose!.value!);
    }
  };
  const otherInputs: HpsgSign[] = [];
  const rules = [source, receiver];
  if (sharedReceiver) {
    const overlap: HpsgCurrentDaughterQuery<{ amount: number }> = {
      ...query,
      operation: {},
      classify: value => ({key: String(value.amount)}),
      compose(producer, _active, left, right) {
        return producer === source.restricted ? {key: String(Number(left.key) + Number(right.key))} : null;
      },
      project(producer, _active, current) {
        return producer === source.restricted && (current.key === "2" || current.key === String(2 * width - 1))
          ? {key: "observed"} : undefined;
      }
    };
    rules.push({
      ...receiver,
      id: "test.query-overlap-receiver",
      currentQuery: () => overlap,
      combine(_context, left, right) {
        otherInputs.push(sourceOnLeft ? left : right);
        return sign(0, 3, 100 + left.synsem.head.dose!.value! + right.synsem.head.dose!.value!);
      }
    });
  }
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: rules },
    new Set(rules), leaves, 3, () => 0, orders, true);
  return { forest, sourceValues, receiverInputs, otherInputs, queryPairs: () => queryPairs };
}

for (const sourceOnLeft of [false, true]) for (const width of [1, 2, 8, 32]) {
  it("restricts the original source before realization, width " + width + ", source on left " + sourceOnLeft, () => {
    const { forest, sourceValues, receiverInputs, queryPairs } = fixture(width, sourceOnLeft);
    const roots: HpsgSign[] = [];
    forest.selectComplete(value => roots.push(value), () => false);
    expect(roots.map(value => value.synsem.head.dose!.value)).toEqual([2 * (width - 1) + 101]);
    expect(receiverInputs).toHaveLength(1);
    expect(receiverInputs[0]).toBe(sourceValues.find(value => value.synsem.head.dose!.value === 2 * (width - 1) + 1));
    expect(queryPairs()).toBe(width === 1 ? 1 : 2);
    const sourceConstructionsBeforeDrain = sourceValues.length;
    forest.all();
    const expected: number[] = [];
    for (let i = 0; i < width; i++) expected.push(2 * i + (i === width - 1 ? 1 : 0));
    expect(sourceValues.map(value => value.synsem.head.dose!.value!).sort((a, b) => a - b)).toEqual(expected);
    expect(receiverInputs).toHaveLength(1);
    expect(sourceConstructionsBeforeDrain).toBe(1);
  });
}

it("shares one original source proof across overlapping current requests, then drains other alternatives once", () => {
  const {forest, sourceValues, receiverInputs, otherInputs} = fixture(8, true, true);
  const roots: HpsgSign[] = [];
  forest.selectComplete(result => roots.push(result), () => false);
  const value = (s: HpsgSign) => s.synsem.head.dose!.value!;
  const before = sourceValues.map(value).sort((a,b) => a-b);
  expect(roots.map(value).sort((a,b) => a-b)).toEqual([115,202,215]);
  expect(otherInputs.map(value).sort((a,b) => a-b)).toEqual([2,15]);
  expect(receiverInputs).toHaveLength(1);
  expect(receiverInputs[0]).toBe(otherInputs.find(sign => value(sign) === 15));
  forest.all();
  expect(sourceValues.map(value).sort((a,b) => a-b)).toEqual([0,2,4,6,8,10,12,15]);
  expect(otherInputs).toHaveLength(2);
  expect(receiverInputs).toHaveLength(1);
  expect(before).toEqual([2,15]);
});


for (const sourceOnLeft of [false, true]) {
  it("preserves exact producing I inside one packed current source, source on left " + sourceOnLeft, () => {
    const { forest, sourceValues, receiverInputs } = fixture(3, sourceOnLeft, false, true);
    const roots: HpsgSign[] = [];
    forest.selectComplete(value => roots.push(value), () => false);
    // All source alternatives share one current-I row and one packed cell.
    // Only the original edge whose exact producing I licenses this receiver
    // may be constructed for this request.
    expect(roots.map(value => value.synsem.head.dose!.value)).toEqual([105]);
    expect(sourceValues.map(value => value.synsem.head.dose!.value)).toEqual([5]);
    expect(receiverInputs).toHaveLength(1);
    expect(receiverInputs[0]).toBe(sourceValues[0]);
    forest.all();
    expect(sourceValues.map(value => value.synsem.head.dose!.value!).sort((a, b) => a - b)).toEqual([0, 2, 5]);
    expect(receiverInputs).toHaveLength(1);
  });
}
