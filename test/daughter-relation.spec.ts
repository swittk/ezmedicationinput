import { expect, it } from "vitest";
import { DaughterRelationIndex, overlapKeys } from "../src/hpsg/daughter-relation";
import type { HpsgDaughterRelation, HpsgSign } from "../src/hpsg/signature";

function sign(at: number) {
  return { span: { start: at, end: at + 1 } } as HpsgSign;
}

it("indexes an alternating source binding once per boundary in either direction", () => {
  for (const left of [true, false]) for (const n of [1, 2, 4, 8, 16, 32, 64]) {
    const origins = Array.from({ length: n }, () => ({}));
    const entries = origins.map((_, i) => ({ sign: sign(i) }));
    const project = (s: HpsgSign) => origins[s.span.start];
    let comparisons = 0;
    const index = new DaughterRelationIndex<typeof entries[number]>({
      left: project, right: project,
      keys(key, _side, emit) { emit(key); },
      admits(a, b) { comparisons++; return a === b; }
    });
    for (let i = 0; i < n; i++) {
      const seen: typeof entries = [];
      index.select(sign(i), left, entries, row => seen.push(...row));
      expect(seen).toEqual([entries[i]]);
    }
    expect(comparisons).toBeLessThanOrEqual(2 * n - 1);
  }
});

it("keeps wildcard, overlapping and appended groups in their original order without duplicates", () => {
  const terms = [2, 8, 1, 3, 0, 9, 4, 1, 5, 8, 2] as const;
  const values = terms.map((_, i) => ({ sign: sign(i) }));
  const project = (s: HpsgSign) => terms[s.span.start] === 8 ? undefined : terms[s.span.start];
  const relation: HpsgDaughterRelation = {
    left: project, right: project, admits: (a, b) => !!((a as number) & (b as number))
  };
  for (const left of [true, false]) {
    const plain = new DaughterRelationIndex<typeof values[number]>(relation);
    const indexed = new DaughterRelationIndex<typeof values[number]>({ ...relation, keys: overlapKeys });
    const entries = values.slice(0, 4);
    const visits = (index: typeof plain, s: HpsgSign) => {
      const groups: number[][] = [];
      index.select(s, left, entries, rows => groups.push(rows.map(v => v.sign.span.start)));
      return groups;
    };
    for (let i = 4; i <= values.length; i++) {
      for (const j of [0, 3, 3, 7, 5, 6, 1, 4, 3]) {
        expect(visits(indexed, values[j].sign)).toEqual(visits(plain, values[j].sign));
      }
      if (i < values.length) entries.push(values[i]);
    }
  }
});

it("keeps asymmetric transfer and exact second-axis checks for live posting updates", () => {
  const side = (s: HpsgSign) => s.span.start;
  const transfer: HpsgDaughterRelation = {
    left: side, right: side,
    keys(term, left, emit) {
      emit(term);
      if (term === (left ? 2 : 1)) emit(100);
    },
    admits: (a, b) => a === b || a === 2 && b === 1
  };
  const next: HpsgDaughterRelation = {
    left: side, right: side, admits: (a, b) => a !== b
  };
  for (const left of [true, false]) {
    const entries = [0, 1, 2, 3, 1, 2].map(i => ({ sign: sign(i) }));
    const index = new DaughterRelationIndex<typeof entries[number]>([transfer, next]);
    for (const i of [0, 2, 1, 3, 2, 1]) {
      const seen: number[] = [];
      index.select(sign(i), left, entries, row => {
        for (const entry of row) seen.push(entry.sign.span.start);
      });
      expect(seen).toEqual(left ? i === 1 ? [2, 2] : [] : i === 2 ? [1, 1] : []);
    }
  }
});

it("uses a selective binding even after a broad or unobserved conjunct", () => {
  for (const left of [true, false]) for (const n of [2, 4, 8, 16, 32, 64]) {
    const entries = Array.from({ length: n }, (_, i) => ({ sign: sign(i) }));
    const value = (s: HpsgSign) => s.span.start;
    const local = (s: HpsgSign) => value(s) % 3 ? value(s) : undefined;
    let checks = 0;
    const index = new DaughterRelationIndex<typeof entries[number]>([{
      left: local, right: local, admits(a, b) { checks++; return a !== b; }
    }, {
      left: value, right: s => value(s) ^ 1, keys(term, _, emit) { emit(term); },
      admits(a, b) { checks++; return a === b; }
    }]);
    for (let i = 0; i < n; i++) {
      const hits: number[] = [];
      index.select(sign(i), left, entries, group => {
        for (const entry of group) hits.push(value(entry.sign));
      });
      expect(hits).toEqual([i ^ 1]);
    }
    expect(checks).toBeLessThanOrEqual(4 * n);
  }
});
