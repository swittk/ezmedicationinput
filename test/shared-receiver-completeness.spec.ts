import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

type Mode = "missing" | "unknown" | "excluded" | "accepted";

function native(start: number, end: number, amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  const consumedTokenIndices: number[] = [];
  for (let i = start; i < end; i++) consumedTokenIndices.push(i);
  return {
    type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score: end - start,
    evidence: [], consumedTokenIndices
  };
}

function fixture(mode: Mode, limit = 3) {
  const leaves = [native(0, 1, 1), native(0, 1, 10), native(1, 2, 2), native(2, 3, 4)];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let index = 0; index < leaves.length; index++) {
    const event = { kind: "lexical" as const, index };
    orders.set(leaves[index], { created: event, first: event });
  }
  const produced: HpsgSign[] = [], received: HpsgSign[] = [];
  const projections: { producer: object; key: string; start: number; end: number }[] = [];
  const source: HpsgPhraseRule<object> = {
    id: "test.shared-source",
    admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: () => ({ left: 1, right: 1 }),
      classify: (_context, sign) => sign.span.end <= 2 ? { key: "source-leaf" } : undefined,
      compose: (_context, _left, _right, start, split, end) =>
        start === 0 && split === 1 && end === 2 ? { key: "source-pair" } : undefined,
      project: () => undefined
    },
    combine(_context, left, right) {
      const value = native(left.span.start, right.span.end,
        left.synsem.head.dose!.value! + right.synsem.head.dose!.value!);
      produced.push(value);
      return value;
    }
  };
  const receiver: HpsgPhraseRule<object> = {
    id: "test.shared-receiver",
    admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: () => ({ left: 1, right: 1 }),
      classify: (_context, sign) => sign.span.start === 2 ? { key: "receiver-leaf" } : undefined,
      compose: (_context, left, right, start, split, end) =>
        left.key === "foreign-pair" && right.key === "receiver-leaf" && start === 0 && split === 2 && end === 3
          ? { key: "receiver-root" } : undefined
    },
    combine(_context, left, right) {
      received.push(left);
      return native(left.span.start, right.span.end,
        left.synsem.head.dose!.value! + right.synsem.head.dose!.value!);
    }
  };
  if (mode !== "missing") receiver.restricted!.project = (_context, producer, active, start, end) => {
    projections.push({ producer, key: active.key, start, end });
    if (mode === "unknown") return null;
    if (mode === "excluded") return undefined;
    return producer === source.restricted && active.key === "source-pair" ? { key: "foreign-pair" } : undefined;
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [source, receiver] },
    new Set([source, receiver]), leaves, limit, () => 0, orders, true);
  return { forest, source, produced, received, projections };
}

it.each(["missing", "unknown", "excluded"] as const)(
  "keeps %s receiver knowledge distinct without realizing foreign payloads", mode => {
    const { forest, source, produced, received, projections } = fixture(mode);
    expect(forest.completeInterfaces).toBe(mode === "excluded");
    expect(produced).toHaveLength(0);
    expect(received).toHaveLength(0);
    expect(projections).toEqual(mode === "missing" ? [] : [
      { producer: source.restricted, key: "source-pair", start: 0, end: 2 }
    ]);
  });

it("transports both distinct actual payloads through one accepted foreign interface", () => {
  const { forest, source, produced, received, projections } = fixture("accepted");
  expect(forest.completeInterfaces).toBe(true);
  expect(produced).toHaveLength(0);
  expect(projections).toEqual([
    { producer: source.restricted, key: "source-pair", start: 0, end: 2 }
  ]);
  const roots: HpsgSign[] = [];
  forest.selectComplete(sign => roots.push(sign), () => false);
  expect(roots.map(sign => sign.synsem.head.dose!.value!).sort((a, b) => a - b)).toEqual([7, 16]);
  expect(received).toHaveLength(2);
  for (const sign of received) expect(produced).toContain(sign);
  expect(new Set(received).size).toBe(2);
});

it("retains both actual foreign payloads when a fragment consumer requests the shared graph", () => {
  const { forest, produced, received } = fixture("accepted");
  forest.all();
  const roots = forest.output.filter(sign => sign.span.start === 0 && sign.span.end === 3);
  expect(roots.map(sign => sign.synsem.head.dose!.value!).sort((a, b) => a - b)).toEqual([7, 16]);
  expect(received).toHaveLength(2);
  for (const sign of received) expect(produced).toContain(sign);
  expect(new Set(received).size).toBe(2);
});


it.each(["missing", "unknown"] as const)("rejects an unresolved %s interface before complete or lazy output", mode => {
  const { forest, produced, received } = fixture(mode);
  expect(() => forest.selectComplete(() => {}, () => false)).toThrow(
    "Unresolved grammar interface test.shared-source -> test.shared-receiver at 0:2");
  expect(() => forest.output).toThrow(TypeError);
  expect(produced).toHaveLength(0);
  expect(received).toHaveLength(0);
});

it.each(["missing", "unknown"] as const)("rejects an unresolved %s interface discovered by partial demand", mode => {
  const { forest, produced, received } = fixture(mode, 4);
  expect(forest.completeInterfaces).toBe(true);
  expect(() => forest.selectFragments()).toThrow(
    "Unresolved grammar interface test.shared-source -> test.shared-receiver at 0:2");
  expect(forest.completeInterfaces).toBe(false);
  expect(produced).toHaveLength(0);
  expect(received).toHaveLength(0);
});

it.each([false, true])("does not open a query when its counterpart statically excludes the incidence (reverse %s)", reverse => {
  const leaves = [native(0, 1, 1), native(1, 2, 2), native(2, 3, 4), native(3, 4, 8)];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let index = 0; index < leaves.length; index++) {
    const created = { kind: "lexical" as const, index };
    orders.set(leaves[index], { created, first: created });
  }
  function source(offset: number): HpsgPhraseRule<object> {
    return {
      id: "test.excluded-source-" + offset, admission: "join",
      daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
      daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
      restricted: {
        nativeConstraintEdges: () => true,
        daughterRoles: () => ({ left: 1, right: 1 }),
        classify: (_context, sign) => sign.span.start >= offset && sign.span.end <= offset + 2
          ? { key: "source-leaf" } : undefined,
        compose: (_context, _left, _right, start, split, end) =>
          start === offset && split === offset + 1 && end === offset + 2 ? { key: "source-pair" } : undefined,
        project: () => undefined
      },
      combine: (_context, left, right) => native(left.span.start, right.span.end,
        left.synsem.head.dose!.value! + right.synsem.head.dose!.value!)
    };
  }
  const left = source(0), right = source(2), excluded = reverse ? left : right;
  let nativeQueries = 0, pureQueries = 0, nativeReceivers = 0;
  const receiver: HpsgPhraseRule<object> = {
    id: "test.excluded-query-receiver", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: () => ({ left: 1, right: 1 }),
      constructedRoles: () => ({ left: 1, right: 1 }),
      classify: () => undefined,
      compose: () => ({ key: "receiver-root" }),
      project: (_context, producer) => producer === excluded.restricted ? undefined : null
    },
    currentQuery: () => ({
      operation: receiver,
      native: () => { nativeQueries++; return {}; },
      classify: () => ({ key: "current" }),
      compose: () => { pureQueries++; return { key: "current" }; },
      transfer: () => ({}),
      project: () => ({ key: "foreign-pair" })
    }),
    combine(_context, a, b) {
      nativeReceivers++;
      return native(a.span.start, b.span.end, 0);
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [left, right, receiver] },
    new Set([left, right, receiver]), leaves, 4, () => 0, orders, true);
  expect(forest.completeInterfaces).toBe(true);
  expect(nativeReceivers).toBe(0);
  expect(nativeQueries).toBe(0);
  expect(pureQueries).toBe(0);
});
