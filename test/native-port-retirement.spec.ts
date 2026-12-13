import { expect, it } from "vitest";
import { compileDaughterPlan, DaughterRelationIndex, retireDaughter } from "../src/hpsg/daughter-relation";
import type { HpsgSign } from "../src/hpsg/signature";
import { featureNode } from "../src/hpsg/type-system";

function leaf(key: number, at: number): HpsgSign {
  return {
    type: "dose-sign", span: { start: at, end: at + 1 }, tokens: [], score: 1, evidence: [],
    fs: featureNode("dose-sign"), consumedTokenIndices: [at],
    synsem: { head: { dose: { value: key } }, valence: {}, cont: {} }
  };
}

interface Entry { sign: HpsgSign; live: boolean }

function posting(onLeft: boolean) {
  const classes = new Map<number, object>();
  const counts = { unrelatedReads: 0, unrelatedTests: 0, tests: 0 };
  const key = (sign: HpsgSign) => sign.synsem.head.dose!.value!;
  function port(sign: HpsgSign) {
    const id = key(sign);
    let value = classes.get(id);
    if (!value) classes.set(id, value = {});
    return value;
  }
  const index = new DaughterRelationIndex<Entry>(compileDaughterPlan({
    id: "test.observed-retirement", admission: "join",
    daughterPorts: () => ({ left: port, right: port }),
    daughterRelation: () => ({
      left: key, right: key,
      keys(term, _left, emit) { emit(term); },
      admits(a, b) {
        counts.tests++;
        const other = onLeft ? a : b;
        if (other !== 0 && other !== 1) counts.unrelatedTests++;
        return a === b;
      }
    }),
    combine: () => undefined
  }, {}));
  const row: Entry[] = [];
  function append(id: number) {
    const sign = leaf(id, onLeft ? 0 : 1);
    const entry = {
      get sign() {
        if (id > 1) counts.unrelatedReads++;
        return sign;
      },
      live: true
    };
    row.push(entry);
    return entry;
  }
  function read(id: number) {
    const hits: Entry[] = [];
    index.select(leaf(id, onLeft ? 1 : 0), onLeft, row, group => {
      for (const entry of group) hits.push(entry);
    });
    return hits;
  }
  return { append, read, counts };
}

function singleton(hits: Entry[], expected: Entry) {
  expect(hits).toHaveLength(1);
  expect(hits[0]).toBe(expected);
}

function retire(value: Entry) {
  value.live = false;
  retireDaughter(value);
}

it.each([false, true])("keeps unaffected postings indexed across withdrawals (partners on left %s)", onLeft => {
  for (const n of [2, 4, 8, 16, 32]) {
    const { append, read, counts } = posting(onLeft);
    let prior = append(0);
    const target = append(1);
    for (let i = 2; i < n; i++) append(i);
    singleton(read(1), target);
    counts.unrelatedReads = counts.unrelatedTests = counts.tests = 0;
    for (let i = 0; i < n; i++) {
      const next = append(0);
      retire(prior);
      singleton(read(1), target);
      prior = next;
    }
    // Detect both reclassification and a hidden full scan behind cached tests.
    expect(counts.unrelatedTests).toBe(0);
    expect(counts.unrelatedReads).toBe(0);
    expect(counts.tests).toBeLessThanOrEqual(n);
    singleton(read(0), prior);
    retire(prior);
    expect(read(0)).toEqual([]);
    const fresh = append(0);
    singleton(read(0), fresh);
    singleton(read(1), target);
  }
});

it.each([false, true])("renews only the affected projection with its live witness (partners on left %s)", onLeft => {
  const { append, read } = posting(onLeft);
  const first = append(0), other = append(1), later = append(0);
  singleton(read(0), first);
  singleton(read(1), other);
  retire(first);
  singleton(read(0), later);
  retire(other);
  expect(read(1)).toEqual([]);
  const replacement = append(1);
  singleton(read(1), replacement);
  singleton(read(0), later);
});
