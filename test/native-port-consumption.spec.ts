import { expect, it } from "vitest";
import { LexKind } from "../src/lexer/token-types";
import { parseHpsgChart } from "../src/hpsg/chart";
import { constraintForest } from "../src/hpsg/constraint-forest";
import { emptySynsem, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { signFeatureStructure } from "../src/hpsg/feature-structure";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

const tokens = Array.from({ length: 5 }, (_, index) => ({
  index, original: "1", lower: "1", value: 1, kind: LexKind.Number, surfaceIndices: [index],
  sourceStart: 2 * index, sourceEnd: 2 * index + 1
}));

function sign(start: number, end: number, amount: number): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.dose = { value: amount };
  const type = end - start === 1 ? "word-sign" : "clause-sign";
  const words = tokens.slice(start, end);
  return { type, span: { start, end }, tokens: words, synsem, fs: signFeatureStructure(type, synsem),
    score: end - start, evidence: [], consumedTokenIndices: words.map(t => t.index) };
}

const readings = (start: number) => Array.from({ length: 8 }, (_, i) => sign(start, start + 1, i + 1));
const value = (s: HpsgSign) => s.synsem.head.dose!.value!;

// The final rule can observe either parity or no local value. Distinct
// readings still compete independently in their original chart slots.
for (const route of ["ordinary", "selected", "inverse"]) {
  it("visits only observable pairs before rank and deduction on the " + route + " chart", () => {
    for (const mode of ["fold", "decline", "parity"]) {
      const start = route === "inverse" ? 1 : 0, target = 1 - start;
      const project = (s: HpsgSign) => mode === "parity" ? value(s) % 2 : 0;
      const left = [{}, {}], right = [{}, {}];
      const keys = new Set<object>(), visits: number[] = [], builds: number[] = [];
      const rule: HpsgPhraseRule<object> = {
        ...(route === "ordinary" ? { admission: "join" as const } : {
          admission: "selected" as const, selectedDaughters: () => [{ start: target, end: target + 1 }]
        }),
        id: "test.port-observations", immutableDaughters: true, left: "word-sign", right: "word-sign",
        daughterKeys: [{ left: s => s.span.start === start, right: s => s.span.start === target }],
        daughterPorts: () => ({ left: s => left[project(s)], right: s => right[project(s)] }),
        daughterRelation: () => ({ left: s => s.span.start, right: s => s.span.start,
          admits: (x, y) => x === start && y === target }),
        dominated(_, l, r) { visits.push(10 * project(l) + project(r)); return false; },
        combine(_, l, r, accept, key) {
          if (key) keys.add(key);
          builds.push(10 * project(l) + project(r));
          if (mode === "decline" || project(l) !== project(r)) return;
          const m = sign(0, 2, 100 + project(l));
          if (accept!(m.type, 0, 2, m.synsem, 2, m.score, 0)) return m;
        }
      };
      const result = parseHpsgChart({ tokens: tokens.slice(0, mode === "fold" ? 2 : 3) }, {
        lexicalRules: [{ id: "test.readings", type: "word-sign", match: (_, i) => i < 2 ? readings(i) : [] }],
        phraseRules: [rule]
      }, { bestOnly: true }, undefined, true);
      const expected = mode !== "parity" ? [0] : route === "selected" ? [11, 1, 10, 0] : [11, 10, 1, 0];
      expect(visits).toEqual(expected);
      expect(builds).toEqual(expected);
      expect(keys.size).toBe(expected.length);
      expect(value(result.best!)).toBe(mode === "fold" ? 100 : mode === "parity" ? 101 : 1);
    }
  });
}

it("publishes both constructed operands once per observable state before the fragment queue", () => {
  const leaves = readings(0).concat(sign(1, 2, 0), readings(2), sign(3, 4, 0));
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  leaves.forEach((s, index) => {
    const event = { kind: "lexical" as const, index };
    orders.set(s, { first: event, created: event });
  });
  const parity = (s: HpsgSign) => value(s) % 2;
  const left = [{}, {}], right = [{}, {}], keys = new Set<object>();
  const visits: number[] = [];
  const rule: HpsgPhraseRule<object> = {
    admission: "join", id: "test.staged-observations",
    daughterRelation: () => ({ left: s => s.span.end, right: s => s.span.start, admits: (x, y) => x === y }),
    daughterPorts: () => ({
      left: s => s.span.end === 2 && !s.span.start ? left[parity(s)] : s,
      right: s => s.span.start === 2 && s.span.end === 4 ? right[parity(s)] : s
    }),
    restricted: {
      stableDaughters: () => true, nativeConstraintEdges: () => true,
      ranking: { memberFeatures: () => 1, memberCount: () => 1, scoreIncrement: 0, evidenceIncrement: 0 },
      classify: (_, s) => ({ key: String(s.span.start) }),
      compose(_, _l, _r, start, split, end) {
        if (start % 2 === 0 && end === start + 2) return { key: "part" };
        if (start === 0 && split === 2 && end === 4) return { key: "root" };
      }
    },
    combine(_, l, r, _accept, key) {
      if (key) keys.add(key);
      if (l.span.end !== 2) return sign(l.span.start, r.span.end, value(l));
      visits.push(10 * parity(l) + parity(r));
      if (parity(l) === parity(r)) return sign(0, 4, 100 + parity(l));
    }
  };
  const forest = constraintForest({}, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
    leaves, 5, () => 0, orders, true, undefined, undefined, undefined, undefined, new Map());
  forest.selectComplete(() => {}, () => false);
  forest.selectFragments(() => false, () => {});
  // Left readings entered the agenda first. Its earliest state sees both right states first.
  expect(visits).toEqual([11, 10, 1, 0]);
  expect(forest.stats.queuedConstructions).toBe(16 + 4);
  expect(forest.stats.constructivePairs).toBe(16 + 4);
  expect(keys.size).toBe(16 + 4);
  expect(forest.output.filter(s => s.span.end - s.span.start === 4).map(value)).toEqual([101, 100]);
});
