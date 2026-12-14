import { expect, it } from "vitest";
import { constraintForest, type ConstraintWorkObservation } from "../src/hpsg/constraint-forest";
import { DaughterDemand } from "../src/hpsg/daughter-demand";
import { emptySynsem, type HpsgMotherAcceptance, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

function leaf(start: number, end: number, amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return { type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score: end - start, evidence: [],
    consumedTokenIndices: Array.from({ length: end - start }, (_, index) => start + index) };
}

it("renews the same refused Work when its exact live packing winner retires", () => {
  const gate = {}, witness = {};
  const first = leaf(0, 1, 1), firstTail = leaf(1, 3, 2);
  const sibling = leaf(0, 2, 10), siblingTail = leaf(2, 3, 20);
  const signs = [first, firstTail, sibling, siblingTail];
  const demand = new DaughterDemand<{ sign: HpsgSign }, string>({
    lexical: [undefined, gate, undefined, undefined], project() { return undefined; }
  });
  demand.support(gate, witness);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  signs.forEach((sign, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(sign, { created: event, first: event });
  });

  // This pure test production has no exterior readers. Its complete mutable
  // admission is the real packing winner, through the same keyed publication
  // protocol supplied by the issuing chart.
  const signals = new Map<object, Map<unknown, Set<() => void>>>();
  const observedWorks: object[] = [];
  const admission = Object.assign(() => true, {
    observe(_rule: HpsgPhraseRule<object>, work: object, changed: () => void): ConstraintWorkObservation {
      observedWorks.push(work);
      let current = true;
      const detach: (() => void)[] = [];
      const close = () => { for (const remove of detach.splice(0)) remove(); };
      return {
        current: () => current,
        accepted: () => current,
        close,
        run(compute, accept) {
          close(); current = true;
          const prior = accept.observeLive;
          const observeLive: NonNullable<HpsgMotherAcceptance["observeLive"]> = (read, target, key) => {
            if (!target) throw new Error("Packing witness must use its actual keyed owner");
            const value = read();
            let row = signals.get(target);
            if (!row) signals.set(target, row = new Map());
            let listeners = row.get(key);
            if (!listeners) row.set(key, listeners = new Set());
            const notify = () => {
              if (!Object.is(value, read())) { current = false; changed(); }
            };
            listeners.add(notify);
            detach.push(() => listeners!.delete(notify));
          };
          Object.assign(accept, { observeLive });
          try { return compute(); }
          finally { Object.assign(accept, { observeLive: prior }); }
        }
      };
    },
    writeLiveProperty(target: object, key: unknown, _before: unknown, _after: unknown) {
      for (const notify of signals.get(target)?.get(key) ?? []) notify();
    }
  });
  const rule: HpsgPhraseRule<object> = {
    id: "test.actual-packing-refusal", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      classify(_context, sign) { return { key: sign.span.start === 0 ? "head" : "tail" }; },
      daughterRoles: active => active.key === "head" ? { left: 1, right: 0 } :
        active.key === "tail" ? { left: 0, right: 1 } : { left: 0, right: 0 },
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose(_context, left, right) {
        return left.key === "head" && right.key === "tail" ? { key: "pair" } : undefined;
      }
    },
    combine(_context, left, right, accept) {
      const result = leaf(left.span.start, right.span.end, 3);
      return accept && !accept(result.type, result.span.start, result.span.end, result.synsem,
        result.consumedTokenIndices.length, result.score, 0, undefined, result, result)
        ? undefined : result;
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    signs, 3, () => 0, orders, true, undefined, demand.defer(signs), undefined, undefined,
    undefined, admission);
  const root = [...forest.prepareBoundary(0, false)].find(node =>
    node.start === 0 && node.end === 3 && !node.nativeChoices)!;
  expect(root.edges).toHaveLength(2);
  const delivered: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: root }], sign => delivered.push(sign));
  while (reader.take()) {}
  expect(delivered).toHaveLength(1);
  expect(forest.stats.duplicateRefusals).toBe(1);
  const original = root.live!.find(value => value.live)!;
  expect(original.source).toBe(observedWorks[0]);
  expect(original.source!.left.sign).toBe(first);
  const refused = observedWorks[1];
  expect(refused).toBeDefined();

  demand.withdraw(gate, witness);
  expect(original.live).toBe(false);
  while (reader.take()) {}
  const live = root.live!.filter(value => value.live);
  expect(live).toHaveLength(1);
  expect(live[0].source).toBe(refused);
  expect(live[0].source!.left.sign).toBe(sibling);
  expect(live[0].source!.right.sign).toBe(siblingTail);
  expect(live[0].sign?.synsem.head.dose?.value).toBe(3);
  expect(delivered).toHaveLength(2);
  expect(delivered[1]).toBe(live[0].sign);
  reader.close();
});
