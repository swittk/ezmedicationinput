import { expect, it } from "vitest";
import { daughterRoleMask } from "../src/hpsg/daughter-relation";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

type Mode = "missing" | "unknown" | "excluded" | "accepted";
type Bounds = "declared" | "unknown" | "excluded";
function native(start: number, end: number, amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return { type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score: end - start,
    evidence: [], consumedTokenIndices: Array.from({ length: end - start }, (_, i) => start + i) };
}
function fixture(mode: Mode, reverse = false, matched = false, bounds: Bounds = "declared", limit = 3, extension?: number) {
  const offset = reverse ? 1 : 0, terminal = native(reverse ? 0 : 2, reverse ? 1 : 3, 4);
  const leaves = [native(offset, offset + 1, 1), native(offset, offset + 1, 10),
    native(offset + 1, offset + 2, 2), terminal];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  leaves.forEach((sign, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(sign, { created: event, first: event });
  });
  const produced: HpsgSign[] = [], received: HpsgSign[] = [];
  const projections: { producer: object; key: string; start: number; end: number }[] = [];
  const source: HpsgPhraseRule<object> = {
    id: "test.role-source", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: () => ({ left: 1, right: 1 }),
      classify: (_context, sign) => sign !== terminal ? { key: "source-leaf" } : undefined,
      compose: (_context, _left, _right, start, split, end) =>
        start === offset && split === offset + 1 && end === offset + 2 ? { key: "source-pair" } : undefined,
      project: () => undefined
    },
    combine(_context, left, right) {
      const value = native(left.span.start, right.span.end,
        left.synsem.head.dose!.value! + right.synsem.head.dose!.value!);
      produced.push(value);
      return value;
    }
  };
  const original = { left: 4096 | 8192, right: 16384 | 1024 | 4 };
  const selected = (active: { key: string }) => active.key === "foreign-pair";
  const leftPort = daughterRoleMask(original.left, [!reverse && extension || 0, selected]);
  const rightPort = daughterRoleMask(original.right, [reverse && extension || 0, selected]);
  const terminalRole = matched ? extension ?? (reverse ? 16384 : 4096) : 32;
  const receiver: HpsgPhraseRule<object> = {
    id: "test.role-receiver", admission: "join",
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true,
      daughterRoles: active => active.key === "receiver-leaf"
        ? { left: reverse ? terminalRole : 88, right: reverse ? 88 : terminalRole }
        : active.key === "foreign-pair" ? { left: leftPort.read(active), right: rightPort.read(active) } : { left: 0, right: 0 },
      constructedRoles: bounds === "unknown" ? undefined : (_context, producer) =>
        bounds !== "excluded" && producer === source.restricted
          ? { left: leftPort.possible, right: rightPort.possible } : { left: 0, right: 0 },
      classify: (_context, sign) => sign === terminal ? { key: "receiver-leaf" } : undefined,
      compose: (_context, left, right, start, split, end) =>
        (reverse ? left.key === "receiver-leaf" && right.key === "foreign-pair"
          : left.key === "foreign-pair" && right.key === "receiver-leaf") &&
          start === 0 && split === (reverse ? 1 : 2) && end === 3 ? { key: "receiver-root" } : undefined
    },
    combine(_context, left, right) {
      received.push(reverse ? right : left);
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
  return { forest, source, produced, received, projections, offset };
}
for (const reverse of [false, true]) {
  it("admits custom receiving features on both same-span alternatives without a second index declaration (reverse " + reverse + ")", () => {
    const extension = reverse ? 512 : 1048576;
    const original = fixture("accepted", reverse, true);
    const augmented = fixture("accepted", reverse, true, "declared", 3, extension);
    for (const result of [original, augmented]) {
      const roots: number[] = [];
      result.forest.selectComplete(sign => roots.push(sign.synsem.head.dose!.value!), () => false);
      expect(roots.sort((a, b) => a - b)).toEqual([7, 16]);
      expect(new Set(result.received).size).toBe(2);
      for (const sign of result.received) expect(result.produced).toContain(sign);
    }
    expect(augmented.forest.stats.constructivePairs).toBe(original.forest.stats.constructivePairs);
  });
  it("keeps an unmatched source without requesting its unknown receiver (reverse " + reverse + ")", () => {
    const { forest, produced, received } = fixture("unknown", reverse);
    expect(forest.completeInterfaces).toBe(true);
    forest.all();
    expect(produced.map(sign => sign.synsem.head.dose!.value!).sort((a, b) => a - b)).toEqual([3, 12]);
    expect(forest.output).toEqual(produced);
    expect(received).toEqual([]);
    expect(forest.completeInterfaces).toBe(true);
  });
  it("rejects an unknown receiver on a matched demanded incidence (reverse " + reverse + ")", () => {
    const { forest, produced, received, offset } = fixture("unknown", reverse, true);
    expect(() => forest.selectComplete(() => {}, () => false)).toThrow(
      "Unresolved grammar interface test.role-source -> test.role-receiver at " + offset + ":" + (offset + 2));
    expect(produced).toEqual([]);
    expect(received).toEqual([]);
  });
  it("transports both actual payloads through a matched declared receiver (reverse " + reverse + ")", () => {
    const { forest, source, produced, received, projections, offset } = fixture("accepted", reverse, true);
    const roots: HpsgSign[] = [];
    forest.selectComplete(sign => roots.push(sign), () => false);
    expect(roots.map(sign => sign.synsem.head.dose!.value!).sort((a, b) => a - b)).toEqual([7, 16]);
    expect(projections).toEqual([{ producer: source.restricted, key: "source-pair", start: offset, end: offset + 2 }]);
    expect(received).toHaveLength(2);
    for (const sign of received) expect(produced).toContain(sign);
    expect(new Set(received).size).toBe(2);
  });
  it("opens the same declared incidence on later fragment demand (reverse " + reverse + ")", () => {
    const { forest, produced, received, offset } = fixture("unknown", reverse, true, "declared", 4);
    expect(forest.completeInterfaces).toBe(true);
    expect(() => forest.selectFragments()).toThrow(
      "Unresolved grammar interface test.role-source -> test.role-receiver at " + offset + ":" + (offset + 2));
    expect(produced).toEqual([]);
    expect(received).toEqual([]);
  });
}
it("keeps an absent necessary-role bound unknown", () => {
  // An absent required role cannot certify an exclusion. The invalid
  // declared receiver is rejected before it can publish a complete root.
  expect(() => fixture("unknown", false, false, "unknown")).toThrow(
    "Missing native receiving-role interface from test.role-source to test.role-receiver at 0:2");
});
it("keeps an absent actual projection unknown on a matched pair", () => {
  const { forest } = fixture("missing", false, true);
  expect(() => forest.selectComplete(() => {}, () => false)).toThrow(TypeError);
});
it("accepts a proved local exclusion only after a matching pair requests it", () => {
  const { forest, projections, produced, received } = fixture("excluded", false, true);
  expect(forest.completeInterfaces).toBe(true);
  expect(projections).toHaveLength(1);
  forest.all();
  expect(produced.map(sign => sign.synsem.head.dose!.value!).sort((a, b) => a - b)).toEqual([3, 12]);
  expect(received).toEqual([]);
});
it("uses a declared zero bound without requesting a foreign projection", () => {
  const { forest, projections, produced, received } = fixture("unknown", false, true, "excluded");
  expect(forest.completeInterfaces).toBe(true);
  forest.all();
  expect(projections).toEqual([]);
  expect(produced.map(sign => sign.synsem.head.dose!.value!).sort((a, b) => a - b)).toEqual([3, 12]);
  expect(received).toEqual([]);
});
