import { expect, it } from "vitest";
import { LiveInventoryQueries, type LiveInventoryQuery } from "../src/hpsg/live-inventory-query";

interface Sign { readonly positive: boolean }
interface Entry { sign?: Sign }
const positive: Sign = { positive: true }, other: Sign = { positive: false };

function originalEntry(initial: Sign | undefined) {
  let sign = initial, sealed = false, reads = 0;
  const entry: Entry = {};
  Object.defineProperty(entry, "sign", {
    enumerable: true,
    get() {
      if (sealed) throw new Error("Re-read an original Sign");
      reads++;
      return sign;
    },
    set(next: Sign | undefined) { sign = next; }
  });
  return { entry, reads: () => reads, seal() { sealed = true; } };
}

function originalRow(initial: readonly Entry[]) {
  const row: Entry[] = [], reads: number[] = [];
  let sealed = false;
  function append(entry: Entry) {
    const at = row.length;
    Object.defineProperty(row, at, {
      enumerable: true,
      get() {
        if (sealed) throw new Error("Re-read an original row slot");
        reads.push(at);
        return entry;
      }
    });
  }
  for (const entry of initial) append(entry);
  return { row, reads, append, seal() { sealed = true; } };
}

function originalIndex() {
  const index: (Entry[] | undefined)[] = [];
  let sealed = false, reads = 0;
  function put(at: number, row: Entry[]) {
    Object.defineProperty(index, at, {
      configurable: true, enumerable: true,
      get() {
        if (sealed) throw new Error("Re-read an original boundary row");
        reads++;
        return row;
      }
    });
  }
  return { index, put, reads: () => reads, seal() { sealed = true; } };
}

it("folds the original row once and publishes only actual appended entries", () => {
  const entries = [originalEntry(other), originalEntry(other), originalEntry(other), originalEntry(other)];
  const row = originalRow(entries.map(value => value.entry)), source = originalIndex();
  source.put(2, row.row);
  const changes: [boolean, boolean][] = [];
  const inventory = new LiveInventoryQueries<Sign, Entry>((_query, before, after) => changes.push([before, after]));
  let calls = 0;
  const predicate = (sign: Sign) => { calls++; return sign.positive; };
  const query = inventory.query(source.index, 2, predicate);
  expect(query.value).toBe(false);
  expect(changes).toEqual([]);
  expect(row.reads).toEqual([0, 1, 2, 3]);
  expect(source.reads()).toBe(1);
  for (const entry of entries) { expect(entry.reads()).toBe(1); entry.seal(); }
  row.seal();
  source.seal();
  expect(inventory.query(source.index, 2, predicate)).toBe(query);

  const appendedOther = originalEntry(other);
  row.append(appendedOther.entry);
  inventory.publishRow(source.index, 2, appendedOther.entry);
  expect(query.value).toBe(false);
  expect(changes).toEqual([]);
  const first = originalEntry(positive);
  row.append(first.entry);
  inventory.publishRow(source.index, 2, first.entry);
  expect(query.value).toBe(true);
  expect(changes).toEqual([[false, true]]);
  const second = originalEntry(positive);
  row.append(second.entry);
  inventory.publishRow(source.index, 2, second.entry);
  second.seal();
  inventory.publishRow(source.index, 2, second.entry);
  expect(second.reads()).toBe(1);
  expect(changes).toEqual([[false, true]]);
  for (let i = 0; i < 100; i++) expect(query.value).toBe(true);
  expect(calls).toBe(7);
  expect(row.reads).toEqual([0, 1, 2, 3]);
  expect(source.reads()).toBe(1);
});

it("updates replacement and withdrawal contributions without re-reading the last positive witnesses", () => {
  const first = originalEntry(positive), second = originalEntry(positive), third = originalEntry(other);
  const row = originalRow([first.entry, second.entry, third.entry]), source = originalIndex();
  source.put(1, row.row);
  const changes: [boolean, boolean][] = [];
  const inventory = new LiveInventoryQueries<Sign, Entry>((_query, before, after) => changes.push([before, after]));
  const predicate = (sign: Sign) => sign.positive;
  const query = inventory.query(source.index, 1, predicate);
  expect(query.value).toBe(true);
  first.seal(); second.seal(); third.seal(); row.seal(); source.seal();

  first.entry.sign = other;
  inventory.publishSign(first.entry, other);
  expect(query.value).toBe(true);
  expect(changes).toEqual([]);
  second.entry.sign = undefined;
  inventory.publishSign(second.entry, undefined);
  expect(query.value).toBe(false);
  third.entry.sign = positive;
  inventory.publishSign(third.entry, positive);
  expect(query.value).toBe(true);
  inventory.publishSign(third.entry, positive);
  third.entry.sign = undefined;
  inventory.publishSign(third.entry, undefined);
  inventory.publishSign(third.entry, undefined);
  expect(query.value).toBe(false);
  expect(changes).toEqual([[true, false], [false, true], [true, false]]);
  expect(inventory.query(source.index, 1, predicate)).toBe(query);
  expect([first.reads(), second.reads(), third.reads()]).toEqual([1, 1, 1]);
  expect(row.reads).toEqual([0, 1, 2]);
  expect(source.reads()).toBe(1);
});

it("keys queries by original index, boundary, and predicate and updates only exact entry memberships", () => {
  const shared = originalEntry(positive), separate = originalEntry(positive);
  const rowA = originalRow([shared.entry]), rowB = originalRow([shared.entry]), rowOther = originalRow([separate.entry]);
  const a = originalIndex(), b = originalIndex();
  a.put(1, rowA.row); a.put(2, rowOther.row); b.put(1, rowB.row);
  const changes: [LiveInventoryQuery, boolean, boolean][] = [], snapshots: boolean[][] = [];
  let watched: LiveInventoryQuery[] = [], positiveCalls = 0, otherCalls = 0;
  const inventory = new LiveInventoryQueries<Sign, Entry>((query, before, after) => {
    changes.push([query, before, after]);
    snapshots.push(watched.map(value => value.value));
  });
  const isPositive = (sign: Sign) => { positiveCalls++; return sign.positive; };
  const isOther = (sign: Sign) => { otherCalls++; return !sign.positive; };
  const qA = inventory.query(a.index, 1, isPositive), qOther = inventory.query(a.index, 1, isOther);
  const qB = inventory.query(b.index, 1, isPositive), qBoundary = inventory.query(a.index, 2, isPositive);
  const qMissing = inventory.query(a.index, 3, isPositive);
  watched = [qA, qOther, qB, qBoundary, qMissing];
  expect(inventory.query(a.index, 1, isPositive)).toBe(qA);
  expect(new Set(watched).size).toBe(5);
  expect(watched.map(value => value.value)).toEqual([true, false, true, true, false]);
  shared.seal(); separate.seal(); rowA.seal(); rowB.seal(); rowOther.seal(); a.seal(); b.seal();
  positiveCalls = 0; otherCalls = 0;

  shared.entry.sign = other;
  inventory.publishSign(shared.entry, other);
  expect(changes).toEqual([[qA, true, false], [qOther, false, true], [qB, true, false]]);
  expect(snapshots).toEqual([
    [false, true, false, true, false],
    [false, true, false, true, false],
    [false, true, false, true, false]
  ]);
  expect(positiveCalls).toBe(2);
  expect(otherCalls).toBe(1);

  const appended = originalEntry(positive), newRow = originalRow([]);
  a.put(3, newRow.row);
  newRow.append(appended.entry);
  newRow.seal();
  inventory.publishRow(a.index, 3, appended.entry);
  expect(qMissing.value).toBe(true);
  expect(changes[3]).toEqual([qMissing, false, true]);
  expect(changes.length).toBe(4);
  expect(appended.reads()).toBe(1);
  expect(newRow.reads).toEqual([]);
  for (let i = 0; i < 100; i++) expect(watched.map(value => value.value)).toEqual([false, true, false, true, true]);
  expect(positiveCalls).toBe(3);
  expect(otherCalls).toBe(1);
  expect(shared.reads()).toBe(3);
  expect(separate.reads()).toBe(1);
  expect(rowA.reads).toEqual([0, 0]);
  expect(rowB.reads).toEqual([0]);
  expect(rowOther.reads).toEqual([0]);
});
