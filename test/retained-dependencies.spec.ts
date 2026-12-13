import { expect, it } from "vitest";
import { RetainedDemand, RetainedDependencies } from "../src/hpsg/retained-dependencies";

it("releases an original posting only when every distinct obligation has support", () => {
  const order: number[] = [];
  const index = new RetainedDependencies<number>(
    handle => order.push(handle.payload), handle => order.push(-handle.payload)
  );
  const a = {}, b = {}, first = {}, second = {};
  index.support(b, first);
  const one = index.retain(1, [a, b, a]);
  const two = index.retain(2, [a]);
  const three = index.retain(3, []);
  index.support(a, first);
  const scheduled = one.version;
  index.support(a, first);
  index.support(a, second);
  index.withdraw(a, {});
  index.withdraw(a, first);
  expect(order).toEqual([3, 1, 2]);
  index.withdraw(b, first);
  expect(one.live).toBe(false);
  expect(two.live && three.live).toBe(true);
  index.support(b, second);
  expect(one.version).toBeGreaterThan(scheduled);
  index.retire(two);
  index.retire(two);
  index.withdraw(a, second);
  index.support(a, first);
  expect(order).toEqual([3, 1, 2, -1, 1, -2, -1, 1]);
  expect(two.live).toBe(false);
});

it("keeps earlier witnesses distinct from new occurrences at the same position", () => {
  const a = { start: 2, end: 5 }, b = { ...a };
  const rows: [number, number][] = [];
  const index = new RetainedDependencies<number>(h => rows.push([h.payload, h.version]), () => {});
  index.support(a, a);
  const original = index.retain(1, [a]);
  index.retain(2, [b]);
  index.withdraw(a, a);
  index.support(b, b);
  index.support(a, a);
  expect(rows).toEqual([[1, 1], [2, 1], [1, 3]]);
  expect(original.live).toBe(true);
});

it("can retire a pending cohort and signal a long dependency chain during notification", () => {
  const keys = Array.from({ length: 8001 }, () => ({}));
  const released: number[] = [], invalidated: number[] = [];
  let unused: RetainedDemand<number>;
  const index = new RetainedDependencies<number>(h => {
    if (!h.payload) index.retire(unused);
    released.push(h.payload);
    index.support(keys[h.payload + 1], h);
  }, h => {
    invalidated.push(h.payload);
    index.withdraw(keys[h.payload + 1], h);
  });
  for (let i = 0; i < keys.length - 1; i++) index.retain(i, [keys[i]]);
  unused = index.retain(-1, [keys[0]]);
  index.support(keys[0], keys[0]);
  index.withdraw(keys[0], keys[0]);
  expect(released).toEqual(Array.from({ length: 8000 }, (_, i) => i));
  expect(invalidated).toEqual(released);
  expect(unused.live).toBe(false);
});

it("matches the active witnesses through overlapping support, expiry and retirement", () => {
  const keys = Array.from({ length: 13 }, () => ({}));
  const witnesses = keys.map(() => new Set<object>());
  const seen = new Set<number>();
  const index = new RetainedDependencies<number>(h => seen.add(h.payload), h => seen.delete(h.payload));
  const rows = Array.from({ length: 41 }, (_, i) => {
    const ids = [i % 13, (i * i + 3) % 13, (i * 7 + 1) % 13];
    return { ids, handle: index.retain(i, ids.map(j => keys[j])), retired: false };
  });
  let seed = 833;
  function next() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  }
  for (let i = 0; i < 1000; i++) {
    const j = next() % keys.length, witness = keys[next() % 3];
    if ((next() >>> 8) % 2 === 0) {
      witnesses[j].add(witness);
      index.support(keys[j], witness);
    } else {
      witnesses[j].delete(witness);
      index.withdraw(keys[j], witness);
    }
    if (i % 67 === 0) {
      const row = rows[next() % rows.length];
      row.retired = true;
      index.retire(row.handle);
    }
    for (const row of rows) {
      const expected = !row.retired && row.ids.every(k => witnesses[k].size);
      if (row.handle.live !== expected || seen.has(row.handle.payload) !== expected)
        throw new Error(`incorrect dependency at event ${i}, posting ${row.handle.payload}`);
    }
  }
});
