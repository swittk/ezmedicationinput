import { expect, it } from "vitest";
import { NativeDemandLedger } from "../src/hpsg/native-demand";

it("retrieves exactly newly licensed keys and keeps interleaved native order", () => {
  const ledger = new NativeDemandLedger<string, string, readonly string[]>();
  const rows = ["b1", "b2"];
  const factor = { rows, through: rows.length };
  ledger.factor("b", factor.rows.slice(0, factor.through));
  ledger.event("a", "a1");
  ledger.event("b", "b3");
  ledger.factor("c", ["c1", "c2"]);
  ledger.event("a", "a2");
  rows.push("not-in-the-original-cohort");
  const observed: string[] = [];
  const event = (value: string) => observed.push(value);
  const group = (_key: string, values: readonly string[]) => observed.push(...values);
  ledger.drain(["a", "b", "a"], event, group);
  expect(observed).toEqual(["b1", "b2", "a1", "b3", "a2"]);
  ledger.drain(undefined, event, group);
  expect(observed).toEqual(["b1", "b2", "a1", "b3", "a2", "c1", "c2"]);
});
