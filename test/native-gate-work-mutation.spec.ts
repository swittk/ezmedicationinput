import { expect, it } from "vitest";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { DaughterDemand } from "../src/hpsg/daughter-demand";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { compareAgendaOrder, type SignAgendaOrder } from "../src/hpsg/agenda-order";

function native(start: number, end: number, amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  return { type: "word-sign", span: { start, end }, tokens: [], synsem,
    fs: signFeatureStructure("word-sign", synsem), score: end - start, evidence: [],
    consumedTokenIndices: Array.from({ length: end - start }, (_, index) => start + index) };
}
function amount(sign: HpsgSign | undefined): number {
  if (!sign) throw new TypeError("The original sign-producing fixture has no selected Sign");
  return sign.synsem.head.dose!.value!;
}

it("reactivates an earlier gated native proof after later accepted Work on the same reader", () => {
  // A real lexical boundary gate withdraws the first segmentation. The
  // alternative segmentation has different cuts and retains its proof.
  const gate = {}, witness = {};
  const first = native(0, 1, 1), firstTail = native(1, 3, 2);
  const sibling = native(0, 2, 10), siblingTail = native(2, 3, 20);
  const signs = [first, firstTail, sibling, siblingTail];
  const demand = new DaughterDemand<{ sign: HpsgSign }, string>({
    lexical: [undefined, gate, undefined, undefined],
    project() { return undefined; }
  });
  demand.support(gate, witness);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  signs.forEach((sign, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(sign, { created: event, first: event });
  });
  const calls = { classify: 0, compose: 0, bodies: 0 };
  const rule: HpsgPhraseRule<object> = {
    id: "test.gated-native-work", admission: "join", immutableDaughters: true,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      classify(_context, sign) {
        calls.classify++;
        return { key: sign.span.start === 0 ? "head" : "tail" };
      },
      daughterRoles: active => active.key === "head" ? { left: 1, right: 0 }
        : active.key === "tail" ? { left: 0, right: 1 } : { left: 0, right: 0 },
      constructedRoles: () => ({ left: 0, right: 0 }),
      compose(_context, left, right) {
        calls.compose++;
        return left.key === "head" && right.key === "tail" ? { key: "pair" } : undefined;
      }
    },
    combine(_context, left, right) {
      calls.bodies++;
      return native(left.span.start, right.span.end, amount(left) + amount(right));
    }
  };
  const grammar = { lexicalRules: [], phraseRules: [rule] };
  const forest = constraintForest({}, grammar, new Set([rule]), signs, 3, () => 0,
    orders, true, undefined, demand.defer(signs));
  const root = [...forest.prepareBoundary(0, false)].find(node =>
    node.start === 0 && node.end === 3 && !node.nativeChoices)!;
  expect(root).toBeDefined();
  expect(root.edges).toHaveLength(2);
  const originalEdges = root.edges.slice();
  const delivered: HpsgSign[] = [];
  const reader = forest.requestSources([{ node: root }], sign => delivered.push(sign));
  while (reader.take()) {}
  expect(delivered.map(amount)).toEqual([3, 30]);
  expect(calls.bodies).toBe(2);
  const original = root.live!.find(value => amount(value.sign) === 3)!;
  const unaffected = root.live!.find(value => amount(value.sign) === 30)!;
  expect(compareAgendaOrder(original.source!.order, unaffected.source!.order)).toBeLessThan(0);
  const left = original.source!.left, right = original.source!.right;
  const leftChoices = left.node.nativeChoices!, rightChoices = right.node.nativeChoices!;
  const pure = { classify: calls.classify, compose: calls.compose };
  expect([left.nativeChoice, right.nativeChoice]).toEqual([0, 0]);

  demand.withdraw(gate, witness);
  // Retirement follows the exact accepted Work dependency immediately,
  // before a reader consumes any queued admission notification.
  expect(left.live).toBe(false);
  expect(right.live).toBe(false);
  expect(original.live).toBe(false);
  expect(unaffected.live).toBe(true);
  expect(reader.take()).toBe(false);

  demand.support(gate, witness);
  // This is the same original reader after the later lexical event. A
  // selection-wide reopen or request re-registration cannot repair it.
  while (reader.take()) {}
  const current = root.live!.filter(value => value.live);
  expect(current.map(value => amount(value.sign)).sort((a, b) => a - b)).toEqual([3, 30]);
  const renewed = current.find(value => amount(value.sign) === 3)!;
  expect(renewed).not.toBe(original);
  expect(renewed.source).not.toBe(original.source);
  expect(renewed.source!.left).not.toBe(left);
  expect(renewed.source!.right).not.toBe(right);
  expect(renewed.source!.left.nativeChoice).toBe(0);
  expect(renewed.source!.right.nativeChoice).toBe(0);
  expect(original.live).toBe(false);
  expect(left.live).toBe(false);
  expect(right.live).toBe(false);
  expect(current.find(value => amount(value.sign) === 30)).toBe(unaffected);
  expect(unaffected.sign).toBe(delivered[1]);
  expect(root.edges).toEqual(originalEdges);
  expect(left.node.nativeChoices).toBe(leftChoices);
  expect(right.node.nativeChoices).toBe(rightChoices);
  expect(leftChoices).toEqual([first]);
  expect(rightChoices).toEqual([firstTail]);
  expect({ classify: calls.classify, compose: calls.compose }).toEqual(pure);
  expect(calls.bodies).toBe(3);
  expect(forest.stats.appendedNativeChoices).toBe(0);
  reader.close();
});
