import { expect, it } from "vitest";
import { compareAgendaOrder, pairAgendaOrder, RELEASE_PHASE, type AgendaOrder } from "../src/hpsg/agenda-order";
import { NativeDemandLedger, NativePostingOrder } from "../src/hpsg/native-demand";

it("retrieves exactly newly licensed keys and keeps interleaved native order", () => {
  const ledger = new NativeDemandLedger<string, string, string>();
  const rows = ["b1", "b2"];
  ledger.factor("b", "b", rows, rows.length, true);
  ledger.event("a", "a1");
  ledger.event("b", "b3");
  ledger.factor("c", "c", ["c1", "c2"], 2, false);
  ledger.event("a", "a2");
  rows.push("not-in-the-original-cohort");
  const observed: string[] = [];
  const event = (value: string) => observed.push(value);
  const group = (_key: string, group: { rows: string[]; through: number }) =>
    observed.push(...group.rows.slice(0, group.through));
  ledger.request(["a", "b", "a"], event, group);
  expect(observed).toEqual(["b1", "b2", "a1", "b3", "a2"]);
  ledger.request(["c"], event, group);
  expect(observed).toEqual(["b1", "b2", "a1", "b3", "a2", "c1", "c2"]);
});

it("keeps the selected prefix and direction separate when a posting grows", () => {
  const ledger = new NativeDemandLedger<number, never, number>();
  const rows = [1, 2];
  ledger.factor(0, 5, rows, rows.length, true);
  ledger.factor(0, 6, rows, rows.length, true);
  rows.push(3);
  ledger.factor(0, 7, rows, rows.length, true);
  ledger.factor(0, 8, rows, rows.length, false);
  const seen: number[][] = [];
  ledger.request([0, 0], () => { throw new Error(); }, (_key, group) => {
    seen.push([Number(group.onLeft), group.through, ...group.fixed]);
  });
  expect(seen).toEqual([[1, 2, 5, 6], [1, 3, 7], [0, 3, 8]]);
});

it.each([true, false])("reads exact posting pairs across releases, switches and ties (left %s)", onLeft => {
  let state = 3523;
  function pick(size: number) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(size * state / 4294967296);
  }
  const orders: AgendaOrder[] = [];
  for (let i = 0; i < 12; i++) orders.push({ kind: "lexical", index: i });
  for (let i = 0; i < 48; i++) {
    const a = orders[pick(orders.length)], b = orders[pick(orders.length)];
    orders.push(i % 4 === 0 ? { kind: "phrase", owner: a, partner: b, phase: RELEASE_PHASE,
      rule: 0, serial: i } : pairAgendaOrder(a, b, pick(4)));
  }
  interface Item { id: number; order: AgendaOrder }
  const postings = new NativePostingOrder<Item>(i => i.order);
  for (let run = 0; run < 80; run++) {
    const sample = () => Array.from({ length: pick(14) + 1 }, (_, id) => ({ id, order: orders[pick(orders.length)] }));
    const fixed = sample(), rows = sample(), through = 1 + pick(rows.length);
    const expected: string[] = [];
    for (const f of fixed) for (const r of rows.slice(0, through)) {
      expected.push(onLeft ? r.id + "/" + f.id : f.id + "/" + r.id);
    }
    const actual: string[] = [];
    postings.pairs({ fixed, rows, through, onLeft }, 3, cursor => {
      let last: AgendaOrder | undefined;
      for (let pair = cursor.take(); pair; pair = cursor.take()) {
        const current = pairAgendaOrder(pair.left.order, pair.right.order, 3);
        if (last && compareAgendaOrder(current, last) < 0) throw new Error("Pair order changed");
        actual.push(pair.left.id + "/" + pair.right.id);
        last = current;
      }
    });
    expect(actual.sort()).toEqual(expected.sort());
  }
});
