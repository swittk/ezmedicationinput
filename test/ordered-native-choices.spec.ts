import { expect, it } from "vitest";
import { nativeDerivationReader, type NativeDerivation, type NativeDerivationEdge } from "../src/hpsg/agenda-derivations";
import { compareAgendaOrder, pairAgendaOrder, type AgendaOrder } from "../src/hpsg/agenda-order";

interface Node { orders?: readonly AgendaOrder[]; edges: Edge[]; scope: object }
interface Edge extends NativeDerivationEdge<Node> { ordinal: number }
const atom = (index: number): AgendaOrder => ({ kind:"lexical", index });
const leaf = (orders: readonly AgendaOrder[]): Node => ({ orders, edges: [], scope: {} });
const join = (left: Node, right: Node, ordinal: number): Node => ({ edges: [{ left, right, ordinal }], scope: {} });
const source = {
  leaf: (node: Node) => node.orders,
  daughters: (node: Node) => node.edges,
  ruleIndex: (edge: Edge) => edge.ordinal,
  observationScope: (node: Node) => node.scope,
};
function collect(cursor: { take(): NativeDerivation<Node, Edge> | undefined }) {
  const result: NativeDerivation<Node, Edge>[] = [];
  for (let value = cursor.take(); value; value = cursor.take()) result.push(value);
  return result;
}
it("selects actual source indexes in agenda order without erasing tied choices", () => {
  const first = atom(1), tied = atom(1), later = atom(5);
  const a = leaf([later, first, tied]), b = leaf([atom(8)]);
  const target = join(a, b, 3);
  const same = nativeDerivationReader(source);
  const selected = collect(same([target]));
  expect(selected.map(value => value.left?.leafChoice)).toEqual([1,2,0]);
  for (const value of selected) {
    expect(value.edge).toBe(target.edges[0]);
    expect(value.left?.order).toBe(a.orders![value.left!.leafChoice!]);
    expect(compareAgendaOrder(value.order, pairAgendaOrder(value.left!.order,b.orders![0],3))).toBe(0);
  }
  const again = collect(same([target]));
  expect(again.every((value,index) => value === selected[index])).toBe(true);
});

it("applies separate consumer observations even to an all-lexical grouped source", () => {
  const a = leaf([atom(1), atom(1)]), b = leaf([atom(3)]);
  const folded = join(a, b, 4), both = join(a, b, 6);
  const shared = {}, keys = [{},{}];
  const run = nativeDerivationReader({
    ...source,
    observe(proof, mother) {
      return () => mother === folded ? shared : keys[proof.leafChoice!];
    }
  });
  const selected = collect(run([folded, both]));
  expect(selected.filter(value => value.node === folded).map(value => value.left?.leafChoice)).toEqual([0]);
  expect(selected.filter(value => value.node === both).map(value => value.left?.leafChoice)).toEqual([0,1]);
});

it("a new reader binds the replacement native choice snapshot", () => {
  const a = leaf([atom(0), atom(2)]);
  const before = nativeDerivationReader(source)([a]);
  expect(before.take()?.leafChoice).toBe(0);
  a.orders = [atom(3), atom(1), atom(5)];
  expect(collect(before).map(value => value.order)).toEqual([atom(2)]);
  const current = collect(nativeDerivationReader(source)([a]));
  expect(current.map(value => value.leafChoice)).toEqual([1,0,2]);
});
