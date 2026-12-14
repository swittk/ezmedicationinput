import { expect, it } from "vitest";
import { compileDaughterPlan, DaughterRelationIndex, overlapKeys, retireDaughter } from "../src/hpsg/daughter-relation";
import { NativePortIndex, nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import type { HpsgSign } from "../src/hpsg/signature";
import { featureNode } from "../src/hpsg/type-system";
import { LexKind } from "../src/lexer/token-types";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";

type Proof = { name: string; sign: HpsgSign; live: boolean };
const words = [0, 1, 2].map(index => ({
  index, original: "1", lower: "1", value: 1, kind: LexKind.Number, surfaceIndices: [index],
  sourceStart: 2 * index, sourceEnd: 2 * index + 1
}));

function proof(name: string, score = 1, split = false, at = 1): Proof {
  const amount = featureNode("amount");
  const synsem = featureNode("synsem", { HEAD: amount, ARG: split ? featureNode("amount") : amount });
  return { name, live: true, sign: {
    type: "dose-sign", span: { start: at, end: at + 1 }, tokens: [words[at]],
    synsem: { head: { dose: { value: 1 } }, valence: {}, cont: {} },
    fs: featureNode("dose-sign", { SYNSEM: synsem }), consumedTokenIndices: [at],
    evidence: [{ rule: "test.amount", tokenIndices: [at] }], score
  } };
}

// Compatibility sees only the split. Future consumers can still observe the
// rank, local variable sharing, lexical owner and side-specific evidence.
function plan(ports = nativeDaughterPorts()) {
  return compileDaughterPlan({
    id: "test.adjacent", admission: "join", daughterPorts: () => ports,
    daughterRelation: () => ({
      left: s => s.span.end, right: s => s.span.start,
      keys(term, _left, emit) { emit(term); },
      admits: (a, b) => a === b
    }),
    combine: () => undefined
  }, undefined);
}

it("requires an explicit pair of observations on every relational declaration", () => {
  const join = {
    id: "test.missing-ports", admission: "join" as const,
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    combine: () => undefined
  };
  const error = "Incomplete daughter admission for test.missing-ports";
  // @ts-expect-error A compatibility relation does not declare its observable state.
  expect(() => compileDaughterPlan(join, undefined)).toThrow(error);
  const selected = { ...join, admission: "selected" as const, selectedDaughters: () => [] };
  // @ts-expect-error A nomination does not replace the two state projections.
  expect(() => compileDaughterPlan(selected, undefined)).toThrow(error);
  // @ts-expect-error A partial projection cannot discharge the other operand.
  expect(() => compileDaughterPlan({ ...join, daughterPorts: () => ({ left: () => join }) }, undefined)).toThrow(error);
  expect(compileDaughterPlan({ ...join, admission: "exhaustive" }, undefined).ports).toBeUndefined();
});

it("distinguishes a missing primary term from a sparse refinement and a zero term", () => {
  const a = proof("left"), b = proof("right");
  const term = () => 0;
  const absent = () => undefined;
  function index(left: () => number, right: () => number) {
    return new DaughterRelationIndex<Proof>(compileDaughterPlan({
      id: "test.primary", admission: "join", daughterPorts: () => nativeDaughterPorts(),
      daughterRelation: () => [
        { left, right, admits: (l, r) => l === r },
        { left: absent, right: term, admits: () => false }
      ],
      combine: () => undefined
    }, undefined));
  }
  expect(index(term, term).admits(a.sign, b.sign)).toBe(true);
  // @ts-expect-error A primary join must be total, even on a singleton.
  expect(() => index(absent, term).select(a.sign, false, [b], () => {})).toThrow("Missing primary daughter term");
  // @ts-expect-error Missing observations on either primary input are invalid.
  expect(() => index(term, absent).admits(a.sign, b.sign)).toThrow("Missing primary daughter term");
});

function selected(index: DaughterRelationIndex<Proof>, row: Proof[], onLeft = false) {
  const result: string[] = [];
  index.select(proof("fixed", 1, false, onLeft ? 2 : 0).sign, onLeft, row,
    group => result.push(...group.map(entry => entry.name)));
  return result;
}

function retire(entry: Proof) {
  entry.live = false;
  retireDaughter(entry);
}

it("keeps rank and reentrancy distinct within one compatible tuple on either side", () => {
  const index = new DaughterRelationIndex<Proof>(plan());
  const a = proof("a"), b = proof("alias"), rank = proof("rank", 2), split = proof("split", 1, true);
  const row = [a, b, rank, proof("wrong split", 1, false, 0), split, a, b];
  for (const side of [false, true]) {
    expect(selected(index, row, side)).toEqual(["a", "rank", "split"]);
    expect(index.port(a.sign, side)).toBe(index.port(b.sign, side));
  }
});

it("bounds earlier demand by its original witnesses and retains each proof once", () => {
  const index = new DaughterRelationIndex<Proof>(plan());
  const a = proof("a"), b = proof("b"), c = proof("c");
  const state = index.factor(a, false);
  const through = state.witnesses.length;
  for (const item of [b, a, c, b]) expect(index.factor(item, false)).toBe(state);
  expect(state.witnesses.map(item => item.name)).toEqual(["a", "b", "c"]);
  expect(state.current(through)).toBe(a);
  retire(a);
  expect(state.current(through)).toBeUndefined();
  expect(state.current()).toBe(b);
  retire(b);
  expect(state.current(2)).toBeUndefined();
  expect(state.current()).toBe(c);
});

it("promotes the next live proof in actual row order and retires a last representative", () => {
  const index = new DaughterRelationIndex<Proof>(plan());
  const a = proof("first"), b = proof("other", 2), c = proof("second"), d = proof("third");
  const row = [a, b, c], otherRow = [d, a];
  expect(selected(index, row)).toEqual(["first", "other"]);
  expect(selected(index, otherRow)).toEqual(["third"]);
  row.push(d, c);
  retire(a);
  expect(selected(index, row)).toEqual(["other", "second"]);
  retire(c);
  expect(selected(index, row)).toEqual(["other", "third"]);
  retire(d);
  expect(selected(index, row)).toEqual(["other"]);
  expect(selected(index, otherRow)).toEqual([]);
  retire(b);
  row.push(proof("replacement", 2));
  expect(selected(index, row)).toEqual(["replacement"]);
});

it("drops a retired singleton even while its sign is retained by an earlier reader", () => {
  const index = new DaughterRelationIndex<Proof>(plan());
  const only = proof("only"), row = [only];
  expect(selected(index, row)).toEqual(["only"]);
  retire(only);
  expect(selected(index, row)).toEqual([]);
});

it("shares ordered deductions across readers of one plan and observes the declared evidence side", () => {
  const ports = nativeDaughterPorts((s, left) => left ? undefined : s.evidence);
  const shared = plan(ports);
  const first = new DaughterRelationIndex<Proof>(shared), second = new DaughterRelationIndex<Proof>(shared);
  const a = proof("a").sign, b = proof("b").sign;
  const alternate = { ...a, evidence: [{ rule: "test.other", tokenIndices: [1] }] };
  const key = first.deduction(a, b);
  expect(second.deduction(alternate, proof("replacement").sign)).toBe(key);
  expect(first.deduction(a, alternate)).not.toBe(key);
  expect(first.deduction({ ...a, score: 2 }, b)).not.toBe(key);
  expect(new DaughterRelationIndex<Proof>(plan(ports)).deduction(a, b)).not.toBe(key);
});

it("retains the actual selected frame and amount even when their values agree", () => {
  const argument = { role: AdviceArgumentRole.Amount, text: "1", span: { start: 5, end: 6 } };
  const other = { ...argument };
  const frame: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "take" },
    args: [argument, other], span: { start: 0, end: 6 }, sourceText: "Take 1" };
  const ports = nativeDaughterPorts();
  const observed = (owner: AdviceFrame, amount: typeof argument) => {
    const sign = proof("governed").sign;
    sign.synsem.head.dose = { value: 1, actionBinding: { frame: owner, argument: amount } };
    return ports.left(sign);
  };
  const initial = observed(frame, argument);
  expect(observed(frame, argument)).toBe(initial);
  expect(observed({ ...frame }, argument)).not.toBe(initial);
  expect(observed(frame, other)).not.toBe(initial);
});

it("compares aliases across typed slots and keeps each open obligation separate from absence", () => {
  const ports = new NativePortIndex();
  const slot = () => featureNode("target");
  const pair = (a: ReturnType<typeof slot>, b: ReturnType<typeof slot>) =>
    ports.intern([{ kind: "typed", feature: a }, { kind: "typed", feature: b }]);
  const a = slot(), b = slot();
  expect(pair(a, a)).toBe(pair(b, b));
  expect(pair(a, b)).not.toBe(pair(a, a));
  const obligation = {};
  const open = ports.intern([{ kind: "open", obligation }]);
  expect(open).toBe(ports.intern([{ kind: "open", obligation }]));
  expect(open).not.toBe(ports.intern([{ kind: "open", obligation: {} }]));
  expect(open).not.toBe(ports.intern([{ kind: "absent" }]));
});

it("keeps the first reading addressable when one source gains meanings and graph variants", () => {
  const ports = new NativePortIndex();
  function reading(value: number, split = false) {
    const sign = proof("source", 1, split).sign;
    return [
      { kind: "value", value: sign.span },
      { kind: "synsem", synsem: { ...sign.synsem, head: { dose: { value } } } },
      { kind: "typed", feature: sign.fs.features.SYNSEM }
    ] as const;
  }
  const first = ports.intern(reading(1));
  expect(ports.lookup(reading(2))).toBeUndefined();
  expect(ports.lookup(reading(1))).toBe(first);
  const second = ports.intern(reading(2));
  const a = ports.intern(reading(1, true)), b = ports.intern(reading(2, true));
  expect(new Set([first, second, a, b]).size).toBe(4);
  expect(ports.lookup(reading(1, true))).toBe(a);
  expect(ports.lookup(reading(2, true))).toBe(b);
  expect(ports.intern(reading(1))).toBe(first);
  expect(ports.lookup(reading(2))).toBe(second);
  expect(ports.lookup(reading(3))).toBeUndefined();
});

it("keeps one empty primary interface before observing any closed payload on either side", () => {
  for (const width of [1, 2, 4, 8, 16, 32]) {
    const full = nativeDaughterPorts(undefined, true);
    const reads = [0, 0], secondary = [0, 0];
    const term = (s: HpsgSign) => s.synsem.head.dose?.value === 0 ? 0 : 1;
    const declared = compileDaughterPlan({
      id: "test.empty-primary", admission: "join",
      daughterPorts: () => ({
        left(s) { reads[0]++; return full.left(s); },
        right(s) { reads[1]++; return full.right(s); },
        meaning: full.meaning
      }),
      daughterRelation: () => [
        { left: term, right: term, keys: overlapKeys,
          admits: (a, b) => !!((a as number) & (b as number)) },
        { left() { secondary[0]++; return 1; }, right() { secondary[1]++; return 1; },
          admits: () => true }
      ],
      combine: () => undefined
    }, undefined);
    const index = new DaughterRelationIndex<Proof>(declared);
    const lefts: Proof[] = [], rights: Proof[] = [];
    for (let i = 0; i < width; i++) {
      for (const row of [lefts, rights]) {
        const item = proof("closed " + i, i + 1);
        item.sign = { ...item.sign, warnings: ["closed " + i],
          synsem: { ...item.sign.synsem, head: { dose: { value: 0 } } } };
        row.push(item);
      }
    }
    expect(index.operands(lefts, true)).toHaveLength(1);
    expect(index.operands(rights, false)).toHaveLength(1);
    expect(index.factor(lefts[0], true, lefts).empty).toBe(true);
    expect(index.factor(rights[0], false, rights).empty).toBe(true);
    expect(reads).toEqual([0, 0]);
    expect(secondary).toEqual([0, 0]);
    const failed = index.deduction(lefts[0].sign, rights[0].sign);
    expect(failed.meaning).toBeDefined();
    for (let i = 0; i < width; i++)
      expect(index.deduction(lefts[i].sign, rights[width - 1 - i].sign)).toBe(failed);
    let partners = 0;
    const fixed = proof("actual nonempty partner").sign;
    index.select(fixed, false, rights, group => { partners += group.length; });
    index.select(fixed, true, lefts, group => { partners += group.length; });
    expect(partners).toBe(0);
    expect(index.admits(lefts[0].sign, fixed)).toBe(false);
    if (width > 1) {
      retire(lefts[0]);
      expect(index.operands(lefts, true)[0]).toBe(lefts[1]);
      retire(rights[0]);
      expect(index.operands(rights, false)[0]).toBe(rights[1]);
      expect(index.factor(lefts[1], true, lefts).empty).toBe(true);
      expect(index.factor(rights[1], false, rights).empty).toBe(true);
    }
    const observed: Proof[] = [];
    for (let i = 0; i < width; i++) {
      const item = proof("observed " + i);
      item.sign = { ...item.sign, warnings: ["observed " + i] };
      observed.push(item);
    }
    expect(index.operands(observed, true)).toHaveLength(width);
    expect(index.operands(observed, false)).toHaveLength(width);
    for (const item of observed) {
      expect(index.factor(item, true, observed).empty).toBe(false);
      expect(index.factor(item, false, observed).empty).toBe(false);
    }
    expect(reads).toEqual([width, width]);
    expect(index.admits(observed[0].sign, observed[0].sign)).toBe(true);
    expect(index.deduction(observed[0].sign, observed[0].sign)).not.toBe(failed);
    for (const item of observed) {
      expect(index.deduction(lefts[0].sign, item.sign)).toBe(failed);
      expect(index.deduction(item.sign, rights[0].sign)).toBe(failed);
      expect(declared.deductions.get(index.port(lefts[0].sign, true), index.port(item.sign, false))).toBe(failed);
      expect(declared.deductions.get(index.port(item.sign, true), index.port(rights[0].sign, false))).toBe(failed);
    }
  }
});

it("retains full observed states when zero is an emitted primary key", () => {
  const full = nativeDaughterPorts();
  const index = new DaughterRelationIndex<Proof>(compileDaughterPlan({
    id: "test.emitted-zero", admission: "join", daughterPorts: () => full,
    daughterRelation: () => ({
      left: () => 0, right: () => 0,
      keys(term, _left, emit) { emit(term); },
      admits: (a, b) => a === b
    }),
    combine: () => undefined
  }, undefined));
  const a = proof("a"), b = proof("distinct rank", 2);
  expect(index.operands([a, b], true)).toHaveLength(2);
  expect(index.operands([a, b], false)).toHaveLength(2);
  expect(index.admits(a.sign, b.sign)).toBe(true);
});

it("does not promote a port witness beyond the licensed original prefix", () => {
  for (const onLeft of [false, true]) {
    const index = new DaughterRelationIndex<Proof>(plan());
    const a = proof("old"), b = proof("later alias");
    const rank = proof("older independent rank", 2);
    const wrong = proof("wrong split", 1, false, onLeft ? 2 : 0);
    const row = [wrong, a, rank, b, wrong];
    const fixed = proof("fixed", 1, false, onLeft ? 2 : 0);
    function read(end: number) {
      const result: string[] = [];
      index.select(fixed.sign, onLeft, row, (group, count) => {
        for (let i = 0; i < count; i++) result.push(group[i].name);
      }, end);
      return result;
    }
    expect(read(row.length)).toEqual(["old", "older independent rank"]);
    expect(read(2)).toEqual(["old"]);
    retire(a);
    expect(read(2)).toEqual([]);
    expect(read(3)).toEqual(["older independent rank"]);
    expect(read(4)).toEqual(["older independent rank", "later alias"]);
  }
});
