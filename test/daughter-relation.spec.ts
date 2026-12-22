import { expect, it } from "vitest";
import { AdviceRelation } from "../src/types";
import { tokenize } from "../src/parser";
import { constructionDaughterJoin } from "../src/hpsg/constructions";
import { DaughterRelationIndex, overlapKeys } from "../src/hpsg/daughter-relation";
import { orderedRightOperands } from "../src/hpsg/selected-operands";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import { emptySynsem, type HpsgDaughterRelation, type HpsgSign } from "../src/hpsg/signature";

function sign(at: number): HpsgSign {
  const synsem = emptySynsem();
  return { type: "word-sign", span: { start: at, end: at + 1 }, synsem,
    fs: signFeatureStructure("word-sign", synsem), tokens: [], evidence: [], score: 0,
    consumedTokenIndices: [at] };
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

it("filters repeated exact values before enumerating unrelated origin bindings", () => {
  for (const left of [true, false]) for (const n of [8, 16, 32, 64, 128]) {
    const value = (s: HpsgSign) => s.span.start;
    const state = (s: HpsgSign) => value(s) === 2 ? undefined : value(s) === 3 ? 1 : 0;
    const entries = Array.from({ length: n }, (_, i) => ({ sign: sign(i) }));
    let checks = 0;
    const index = new DaughterRelationIndex<typeof entries[number]>([{
      left: value, right: value,
      keys(k, _left, emit) { emit(0); emit(k); },
      admits(a, b) { checks++; return a !== b; }
    }, {
      left: state, right: state,
      admits(a, b) { checks++; return Number(a) < Number(b); }
    }]);
    for (let i = 0; i < n; i++) {
      if (i === n / 2) entries.push({ sign: sign(2) });
      const hits: number[] = [];
      index.select(sign(n + i), left, entries, rows => {
        for (const row of rows) hits.push(value(row.sign));
      });
      expect(hits).toEqual([2, ...(i >= n / 2 ? [2] : []), ...(left ? [] : [3])]);
    }
    expect(checks).toBeLessThanOrEqual(8 * n);
  }
});

it("reuses only the shared projection and observes the first later value in a previously empty column", () => {
  const split = 128;
  const side = (s: HpsgSign) => s.span.start;
  const scope = (s: HpsgSign) => side(s) < split ? undefined : (side(s) - split) % split;
  const history = (s: HpsgSign) => side(s) < split ? side(s) : undefined;
  for (const left of [true, false]) {
    let checks = 0;
    const code = (s: HpsgSign) => Number(side(s) >= split);
    const same = (a: object | number, b: object | number) => a === b;
    const index = new DaughterRelationIndex<{ sign: HpsgSign }>([
      { left: history, right: history, admits: same },
      { left: scope, right: scope, admits: same },
      { left: code, right: code, keys(_value, _left, emit) { emit(0); },
        admits(a, b) { checks++; return a === b; } }
    ]);
    const entries = Array.from({ length: split }, (_, i) => ({ sign: sign(i) }));
    function hits(i: number) {
      const result: number[] = [];
      index.select(sign(split + i), left, entries, rows => {
        for (const row of rows) result.push(side(row.sign));
      });
      return result;
    }
    for (let i = 0; i < split; i++) expect(hits(i)).toEqual([]);
    expect(checks).toBeLessThanOrEqual(2 * split);
    entries.push({ sign: sign(split + 8) });
    expect(hits(8)).toEqual([split + 8]);
    expect(hits(1)).toEqual([]);
    entries.push({ sign: sign(split + 1) });
    expect(hits(1)).toEqual([split + 1]);
    expect(hits(8)).toEqual([split + 8]);
    // After the first two real observations, changing the scope
    // cannot reopen every unrelated history in the old row.
    const before = checks;
    for (let i = 0; i < split; i++)
      expect(hits(i)).toEqual(i === 1 || i === 8 ? [split + i] : []);
    expect(checks - before).toBeLessThanOrEqual(3 * split);
    entries.push({ sign: sign(2 * split + 8) });
    expect(hits(8)).toEqual([split + 8, 2 * split + 8]);
    expect(hits(1)).toEqual([split + 1]);
  }
});

it("does not reopen rejected wildcard rows when only an explicit origin changes", () => {
  for (const left of [false, true]) for (const n of [1, 2, 4, 8, 16, 32, 64]) {
    const rows = Array.from({ length: 3 * n }, (_, i) => ({ sign: sign(i) }));
    const origin = (s: HpsgSign) => s.span.start < n ? undefined : s.span.start - n;
    const prior = (s: HpsgSign) => s.span.start < n ? s.span.start : undefined;
    const role = (s: HpsgSign) => Number(s.span.start < n);
    let checks = 0;
    const admits = (a: object | number, b: object | number) => { checks++; return a === b; };
    const index = new DaughterRelationIndex<typeof rows[number]>([
      { left: origin, right: origin, keys(key, _, emit) { emit(key); }, admits },
      { left: prior, right: prior, admits },
      { left: role, right: role, admits }
    ]);
    for (let i = n; i < 2 * n; i++) {
      const found: number[] = [];
      index.select(sign(i), left, rows, group => {
        for (const entry of group) found.push(entry.sign.span.start);
      });
      expect(found).toEqual([i]);
    }
    expect(checks).toBeLessThanOrEqual(6 * n);
  }
});

it("matches only jointly bound equations while keeping later origin-specific supports", () => {
  for (const left of [false, true]) for (const keyed of [false, true])
    for (const n of [1, 2, 4, 8, 16, 32, 64]) {
      const limit = 3 * n;
      const entries = Array.from({ length: limit }, (_, i) => ({ sign: sign(i) }));
      const first = (s: HpsgSign) => s.span.start % 2;
      const second = (s: HpsgSign) => s.span.start < limit ? first(s) : 1 - first(s);
      const origin = (s: HpsgSign) => s.span.start < limit ? s.span.start : undefined;
      let checks = 0;
      const index = new DaughterRelationIndex<typeof entries[number]>(
        [first, second, origin].map((project): HpsgDaughterRelation => ({
          left: project, right: project,
          keys: keyed ? (term, _, emit) => emit(term) : undefined,
          admits(a, b) { checks++; return a === b; }
        }))
      );
      function read(at: number) {
        const hits: number[] = [];
        index.select(sign(at), left, entries, rows => {
          for (const row of rows) hits.push(row.sign.span.start);
        });
        return hits;
      }
      for (let i = 0; i < n; i++) expect(read(limit + i)).toEqual([]);
      expect(checks).toBeLessThanOrEqual(3 * n);
      expect(read(1)).toEqual([1]);
      entries.push({ sign: sign(1) }, { sign: sign(limit) });
      expect(read(limit)).toEqual([limit]);
      expect(read(limit + 1)).toEqual([]);
      expect(read(1)).toEqual([1, 1]);
    }
});

it("rejects incompatible joint values before crossing unrelated bound source coordinates", () => {
  for (const left of [true, false]) for (const keyed of [true, false])
    for (const n of [1, 2, 4, 8, 16, 32, 64, 128]) {
      const limit = 3 * n, stride = Math.ceil(Math.sqrt(limit));
      const entries = Array.from({ length: limit }, (_, i) => ({ sign: sign(i) }));
      const id = (s: HpsgSign) => s.span.start;
      const day = (s: HpsgSign) => id(s) % 2;
      const clock = (s: HpsgSign) => id(s) < limit ? day(s) : 1 - day(s);
      const row = (s: HpsgSign) => id(s) < limit ? Math.floor(id(s) / stride) : id(s);
      const offset = (s: HpsgSign) => id(s) < limit ? id(s) % stride : id(s);
      let checks = 0;
      const source = (project: typeof id): HpsgDaughterRelation => ({
        left: project, right: project, keys: keyed ? (k, _, emit) => { emit(0); emit(k); } : undefined,
        admits(a, b) { checks++; return a !== b; }
      });
      const same = (project: typeof id): HpsgDaughterRelation => ({
        left: project, right: project, keys: keyed ? (k, _, emit) => emit(k) : undefined,
        admits(a, b) { checks++; return a === b; }
      });
      const index = new DaughterRelationIndex<typeof entries[number]>([source(row), source(offset), same(day), same(clock)]);
      function read(at: number) {
        const hits: number[] = [];
        index.select(sign(at), left, entries, rows => {
          for (const entry of rows) hits.push(id(entry.sign));
        });
        return hits;
      }
      for (let i = 0; i < n; i++) expect(read(limit + i)).toEqual([]);
      expect(checks).toBeLessThanOrEqual(16 * n);
      // A previously absent combination appears. Its own source still
      // rejects it, while a distinct source can now select both supports.
      entries.push({ sign: sign(limit) }, { sign: sign(limit + 1) }, { sign: sign(limit) });
      expect(read(limit)).toEqual([]);
      expect(read(limit + 2)).toEqual([limit, limit]);
      expect(read(limit + 3)).toEqual([limit + 1]);
      expect(read(limit + 1)).toEqual([]);
    }
});

it("retains independent failed equations when no one column excludes the product", () => {
  const n = 128, code = (s: HpsgSign) => s.span.start;
  const first = (s: HpsgSign) => code(s) < n ? code(s) % 2 : 0;
  const second = (s: HpsgSign) => code(s) < n && code(s) > 2 ? 1 - code(s) % 2 : 0;
  for (const left of [false, true]) {
    let checks = 0;
    const same = (a: object | number, b: object | number) => { checks++; return a === b; };
    const index = new DaughterRelationIndex<{ sign: HpsgSign }>([
      { left: code, right: code, keys(k, _, emit) { emit(0); emit(k); },
        admits(a, b) { checks++; return a !== b; } },
      { left: first, right: first, admits: same },
      { left: second, right: second, admits: same }
    ]);
    const entries = Array.from({ length: n }, (_, i) => ({ sign: sign(i) }));
    function select(at: number) {
      const hits: number[] = [];
      index.select(sign(at), left, entries, rows => {
        for (const row of rows) hits.push(code(row.sign));
      });
      return hits;
    }
    for (let i = 0; i < n; i++) expect(select(i + n)).toEqual([0, 2]);
    expect(checks).toBeLessThan(10 * n);
    // Reopen both rejection sets, including the newly appended group.
    entries.push({ sign: sign(n + 1) });
    expect(select(1)).toEqual(Array.from({ length: n / 2 - 1 }, (_, i) => 2 * i + 3));
    expect(select(2)).toEqual([0, n + 1]);
    expect(select(n + 1)).toEqual([0, 2]);
    expect(select(4)).toEqual(Array.from({ length: n / 2 - 3 }, (_, i) => 2 * i + 6));
  }
});

it("retains distinct and repeated direct daughters in source order across role bindings", () => {
  const right = orderedRightOperands({
    id: "test.local-ordered-roles",
    admission: "join",
    daughterPorts: () => ({ left: s => s, right: s => s }),
    daughterKeys: [{ right: item => item.span.start !== 6 }],
    daughterRelation: () => ({
      left: item => item.span.start,
      right: item => item.span.start,
      keys: overlapKeys,
      admits: (a, b) => !!(Number(a) & Number(b))
    }),
    combine: () => undefined
  }, undefined, "ordinal");
  const a = sign(1), b = sign(2), c = sign(1), d = sign(4);
  const entries = [{ sign: a }, {}, { sign: b }, { sign: d }, { sign: c }, { sign: a }, { sign: sign(6) }];
  const hits = right(sign(3), entries);
  expect(hits.map(row => row.ordinal)).toEqual([0, 2, 4, 5]);
  expect(hits[0].sign).toBe(a);
  expect(hits[1].sign).toBe(b);
  expect(hits[2].sign).toBe(c);
  expect(hits[3].sign).toBe(a);
  expect(right(sign(4), entries).map(row => row.ordinal)).toEqual([3]);
  expect(right(sign(7), entries).map(row => row.ordinal)).toEqual([0, 2, 3, 4, 5]);
  expect(right(sign(1), [{ sign: b }])).toEqual([]);
  expect(right(sign(3), [{ sign: sign(6) }])).toEqual([]);
});

it("binds only the matching overt indication without closing an ordinary schema", () => {
  const inputText = "Take 1 tablet if pain and if fever";
  const tokens = tokenize(inputText);
  const member = (marked: boolean, conditional: boolean, implicit = false): HpsgSign => {
    const start = marked ? 5 : 3, end = marked ? 8 : 5;
    const token = tokens[end - 1], text = token.original;
    const range = { start: token.sourceStart, end: token.sourceEnd };
    const request = { inputText, text, originalText: text, normalized: text, canonical: text, isProbe: false, range };
    const sourceStart = tokens[end - 2].sourceStart, sourceEnd = token.sourceEnd;
    const prn = { enabled: true, conditional: conditional ? true : undefined, reasonText: text,
      sourceRange: { start: sourceStart, end: sourceEnd }, lookupRequest: request, reasons: [{ text }] } as const;
    const type = conditional ? "medication-guard-phrase" : "prn-sign";
    const reading = { ...prn, reasons: [...prn.reasons] };
    const valence = conditional ? { instructionCondition: {
      relation: AdviceRelation.If, sourceStart, sourceEnd, text, prnReading: reading
    } } : { prn: reading };
    return { ...sign(start), type: marked ? "head-marker-phrase" : type,
      span: { start, end }, tokens: tokens.slice(start, end),
      construction: marked ? { kind: "head-marker", leftType: "connector-sign", rightType: type } : undefined,
      synsem: { head: {}, valence, cont: marked ? { coordinationMarker: {
        coordination: "conjunction", implicit: implicit ? true : undefined,
        sourceRange: { start: tokens[start].sourceStart, end: tokens[start].sourceEnd }
      } } : {} } };
  };
  const adjacent = constructionDaughterJoin("adjacent"), gap = constructionDaughterJoin("fragment");
  const a = member(false, true), b = member(true, true);
  const left = adjacent.left(a);
  expect(adjacent.admits(left, adjacent.right(b))).toBe(true);
  expect(adjacent.admits(left, adjacent.right(member(true, true, true)))).toBe(false);
  expect(adjacent.admits(left, adjacent.right(member(true, false)))).toBe(false);
  expect(gap.admits(gap.left(a), gap.right(b))).toBe(false);
  for (const join of [adjacent, gap])
    expect(join.admits(join.left(member(false, false)), join.right(member(true, false, true)))).toBe(true);
});

it("selects an old original prefix after a wider query without copying its groups", () => {
  for (const left of [true, false]) {
    const entries = Array.from({length: 65}, (_, i) => ({sign: sign(i)}));
    const project = (s: HpsgSign) => s.span.start % 3;
    const index = new DaughterRelationIndex<typeof entries[number]>({
      left: project, right: project,
      keys(term, _side, emit) { emit(term); },
      admits(a, b) { return a === b; }
    });
    const fixed = sign(70);
    for (const end of [2, 4, 8, 16, 32, 65, 20, 2, 0, 64]) {
      const hits: number[] = [];
      index.select(fixed, left, entries, (group, through) => {
        for (let i = 0; i < through; i++) hits.push(group[i].sign.span.start);
      }, end);
      expect(hits).toEqual(Array.from({length: end}, (_, i) => i).filter(i => i % 3 === 1));
    }
  }
});
