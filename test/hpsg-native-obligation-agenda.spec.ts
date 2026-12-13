import { expect, it } from "vitest";
import { ObligationAgenda, ObligationBucket, ObligationCoverage, type ObligationLink } from "../src/hpsg/obligation-agenda";

it("updates a pending key without another live version and removes arbitrary retired keys", () => {
  const queue = new ObligationAgenda<string, number>((left, right) => left < right);
  queue.set("a", 4); queue.set("b", 2); queue.set("c", 3); queue.set("d", 1);
  queue.set("d", 7); queue.delete("a");
  expect(queue.first()).toBe(2);
  queue.set("c", 0);
  expect(queue.first()).toBe(0);
  queue.delete("c"); queue.delete("a");
  expect(queue.first()).toBe(2);
  queue.delete("b");
  expect(queue.first()).toBe(7);
  queue.clear();
  expect(queue.first()).toBeUndefined();
});

it("retains insertion order when an exact request removes a later interval first", () => {
  type Item = ObligationLink<Item> & { id: number };
  const items: Item[] = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  const queue = new ObligationBucket<Item>();
  for (const item of items) queue.add(item);
  queue.delete(items[2]); queue.delete(items[0]); queue.delete(items[3]);
  queue.add(items[0]);
  expect(queue.first).toBe(items[1]);
  expect(queue.first?.next).toBe(items[0]);
  queue.delete(items[1]);
  expect(queue.first).toBe(items[0]);
});

it("matches the exact containment oracle as request owners and excluded intervals change", () => {
  const index = new ObligationCoverage<number>(33);
  const requested = new Map<number, [number, number]>();
  const excluded = new Map<number, number>();
  let seed = 417;
  const next = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 7) % n;
  for (let step = 0; step < 1200; step++) {
    const key = next(23), start = next(33), end = start + 1 + next(33 - start);
    if (step % 7 === 0) {
      excluded.set(start, end);
      index.exclude(start, end);
    } else {
      const old = requested.get(key);
      if (old) { index.request(old[0], key); requested.delete(key); }
      if (step % 5 !== 0) { requested.set(key, [start, end]); index.request(start, key, end); }
    }
    let expected = false;
    for (const [lo, hi] of requested.values())
      for (const [from, to] of excluded) if (lo <= from && to <= hi) expected = true;
    expect(index.blocked()).toBe(expected);
  }
});

it("rejects boundary crossings while retaining the earliest complete contained deduction", () => {
  const index = new ObligationCoverage<string>(8);
  index.request(3, "a", 6);
  index.exclude(2, 4);
  index.exclude(4, 8);
  expect(index.blocked()).toBe(false);
  index.exclude(4, 6);
  expect(index.blocked()).toBe(true);
  index.request(3, "a");
  expect(index.blocked()).toBe(false);
  index.request(4, "b", 6);
  expect(index.blocked()).toBe(true);
});
