import { expect, it } from "vitest";
import { nativeDerivationReader } from "../src/hpsg/agenda-derivations";
import { compareAgendaOrder, pairAgendaOrder, type AgendaOrder } from "../src/hpsg/agenda-order";

interface Node { order?: AgendaOrder; edges?: Edge[] }
interface Edge { left: Node; right: Node; ordinal: number; payload: string }
const atom = (index: number): Node => ({ order: { kind: "lexical", index } });
const source = {
  leaf: (node: Node) => node.order,
  daughters: (node: Node) => node.edges ?? [],
  ruleIndex: (edge: Edge) => edge.ordinal
};

it("replays original producer ordinals and payload when multiple productions share daughter nodes", () => {
  const left = atom(0), right = atom(1), tail = atom(2);
  const later: Edge = { left, right, ordinal: 8, payload: "later" };
  const first: Edge = { left, right, ordinal: 0, payload: "first" };
  const tie: Edge = { left, right, ordinal: 0, payload: "same producer, distinct support" };
  const shared: Node = { edges: [later, first, tie] };
  const onward: Edge = { left: shared, right: tail, ordinal: 3, payload: "receiver" };
  const read = nativeDerivationReader(source);
  const nested = read([{ edges: [onward] }]);
  for (const edge of [first, tie, later]) {
    const chosen = nested.take()!;
    expect(chosen.edge).toBe(onward);
    expect(chosen.left?.edge).toBe(edge);
    expect(compareAgendaOrder(chosen.left!.order, pairAgendaOrder(left.order!, right.order!, edge.ordinal))).toBe(0);
    expect(compareAgendaOrder(chosen.order, pairAgendaOrder(chosen.left!.order, tail.order!, onward.ordinal))).toBe(0);
  }
  expect(nested.take()).toBeUndefined();
});

it("lets the existing right premise select a distinct producer with the same daughter pair", () => {
  const left = atom(0), right = atom(1), seen: Edge[] = [];
  const excluded = { left, right, ordinal: 0, payload: "excluded" };
  const accepted = { left, right, ordinal: 2, payload: "accepted" };
  const read = nativeDerivationReader({
    ...source,
    rightPremise(_mother, _left, _right, edge) {
      seen.push(edge);
      return () => edge === accepted;
    }
  });
  const result = read([{ edges: [excluded, accepted] }]);
  expect(result.take()?.edge).toBe(accepted);
  expect(result.take()).toBeUndefined();
  expect(seen).toEqual([excluded, accepted]);
});
