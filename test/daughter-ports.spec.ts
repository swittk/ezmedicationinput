import { expect, it } from "vitest";
import { compileDaughterPlan, DaughterRelationIndex, overlapKeys, retireDaughter } from "../src/hpsg/daughter-relation";
import { NativePortIndex, nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import { JoinedCoverage, JoinedVector, phaseArray } from "../src/hpsg/source-history";
import { hashStructuredValue } from "../src/stable-structure";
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

function numericSource(values: readonly number[]): JoinedVector<number> {
  let source = new JoinedVector<number>([], []);
  for (const value of values) source = new JoinedVector(source, [value]);
  return source;
}

function numericExtra(source: readonly number[] | JoinedVector<number>) {
  return [source, false, false, false, false] as const;
}

function numericPort(value: unknown) {
  return [{ kind: "value", value }] as const;
}

it("interns numeric source value tuples with ordinary arrays in either insertion order", () => {
  for (const denseFirst of [false, true]) {
    for (const values of [[], [0], [4, 2, 4], [-0, 0], [Infinity, -Infinity],
      [0.5, -2.25, Number.MAX_SAFE_INTEGER]]) {
      const index = new NativePortIndex(), source = numericSource(values), dense = values.slice();
      const original = numericPort(numericExtra(dense)), retained = numericPort(numericExtra(source));
      const first = index.intern(denseFirst ? original : retained);
      expect(index.intern(denseFirst ? retained : original)).toBe(first);
      expect(index.lookup(numericPort(numericExtra(dense)))).toBe(first);
      expect(index.lookup(numericPort(numericExtra(source)))).toBe(first);
      expect(source.values).toBeUndefined();
    }
  }
});

it("preserves numeric source value order, multiplicity, container boundaries, and nominal owners", () => {
  const index = new NativePortIndex(), owner = {};
  const source = numericSource([1, 2, 1]);
  const observe = (value: unknown, origin = owner) =>
    index.intern([{ kind: "nominal", origin }, ...numericPort(value)]);
  const first = observe(numericExtra(source));
  expect(observe(numericExtra([1, 2, 1]))).toBe(first);
  for (const values of [[1, 1, 2], [2, 1, 1], [1, 2], [1, 2, 1, 1]]) {
    expect(observe(numericExtra(numericSource(values)))).not.toBe(first);
  }
  expect(observe(numericExtra([1, 2, 1]), {})).not.toBe(first);
  expect(observe(source)).not.toBe(first);
  expect(observe([source])).not.toBe(first);
  expect(observe([[1], [2], [1], false, false, false, false])).not.toBe(first);
  expect(observe([source, false, false, true, false])).not.toBe(first);
  const shared = { label: "same", absent: undefined };
  const structured = observe([shared, shared, numericExtra(source)]);
  expect(observe([{ label: "same" }, { label: "same" }, numericExtra([1, 2, 1])])).toBe(structured);
  expect(source.values).toBeUndefined();
});

it("keeps the original numeric source value NaN and signed-zero equality rules", () => {
  const index = new NativePortIndex();
  const source = numericSource([NaN]), dense = [NaN];
  const own = index.intern(numericPort(numericExtra(source)));
  expect(index.intern(numericPort(numericExtra(source)))).toBe(own);
  expect(index.intern(numericPort(numericExtra(numericSource([NaN]))))).not.toBe(own);
  const ordinary = index.intern(numericPort(numericExtra(dense)));
  expect(ordinary).not.toBe(own);
  expect(index.intern(numericPort(numericExtra(dense)))).toBe(ordinary);
  expect(index.intern(numericPort(numericExtra([NaN])))).not.toBe(ordinary);
  const sharedPrefix = [NaN];
  const a = new JoinedVector(sharedPrefix, [1]), b = new JoinedVector(sharedPrefix, [1]);
  expect(index.intern(numericPort(numericExtra(a)))).not.toBe(index.intern(numericPort(numericExtra(b))));
  expect(index.intern(numericPort(numericExtra(numericSource([-0, 0])))))
    .toBe(index.intern(numericPort(numericExtra([0, -0]))));
  expect(source.values).toBeUndefined();
  expect(a.values).toBeUndefined();
  expect(b.values).toBeUndefined();
});

it("checks exact numeric source values after a real structured-hash collision", () => {
  const a = [2, 10], b = [1, 20];
  expect(hashStructuredValue(a)).toBe(1079850976);
  expect(hashStructuredValue(b)).toBe(hashStructuredValue(a));
  expect(hashStructuredValue(numericExtra(a))).toBe(hashStructuredValue(numericExtra(b)));
  for (const sourceFirst of [false, true]) {
    const index = new NativePortIndex();
    const sourceA = numericSource(a), sourceB = numericSource(b);
    const first = index.intern(numericPort(numericExtra(sourceFirst ? sourceA : a)));
    const second = index.intern(numericPort(numericExtra(sourceFirst ? b : sourceB)));
    expect(second).not.toBe(first);
    expect(index.lookup(numericPort(numericExtra(sourceA)))).toBe(first);
    expect(index.lookup(numericPort(numericExtra(a)))).toBe(first);
    expect(index.lookup(numericPort(numericExtra(sourceB)))).toBe(second);
    expect(index.lookup(numericPort(numericExtra(b)))).toBe(second);
    expect(sourceA.values).toBeUndefined();
    expect(sourceB.values).toBeUndefined();
  }
});

it("retains numeric source value prefix observations after first reading a long root", () => {
  const index = new NativePortIndex();
  const left = [new JoinedVector<number>([], [])], right = [new JoinedVector<number>([], [])];
  const values: number[] = [];
  for (let i = 0; i < 64; i++) {
    values.push(i % 11);
    left.push(new JoinedVector(left[left.length - 1], [i % 11]));
    right.push(new JoinedVector(right[right.length - 1], [i % 11]));
  }
  const root = index.intern(numericPort(numericExtra(left[64])));
  expect(index.intern(numericPort(numericExtra(right[64])))).toBe(root);
  for (let i = 64; i >= 0; i--) {
    const state = index.intern(numericPort(numericExtra(left[i])));
    expect(index.intern(numericPort(numericExtra(right[i])))).toBe(state);
    expect(index.intern(numericPort(numericExtra(values.slice(0, i))))).toBe(state);
    expect(left[i].values).toBeUndefined();
    expect(right[i].values).toBeUndefined();
  }
});

it("aligns different numeric source value rope shapes and reuses their exact retained pair", () => {
  const index = new NativePortIndex();
  const values = Array.from({ length: 48 }, (_, i) => (i * 7) % 13);
  let left = numericSource(values), right = new JoinedVector<number>([], []);
  for (let i = values.length - 1; i >= 0; i--) right = new JoinedVector([values[i]], right);
  const first = index.intern(numericPort(numericExtra(left)));
  expect(index.intern(numericPort(numericExtra(right)))).toBe(first);
  for (let i = 0; i < 16; i++) {
    left = new JoinedVector(left, [i, -i]);
    right = new JoinedVector(right, new JoinedVector([i], [-i]));
    const observed = index.intern(numericPort(numericExtra(left)));
    expect(index.intern(numericPort(numericExtra(right)))).toBe(observed);
    expect(left.values).toBeUndefined();
    expect(right.values).toBeUndefined();
  }
  const cachedRight = new JoinedVector([7], [11, 13]);
  index.intern(numericPort(numericExtra(cachedRight)));
  const joined = new JoinedVector([2, 3], cachedRight);
  expect(index.intern(numericPort(numericExtra(joined))))
    .toBe(index.intern(numericPort(numericExtra([2, 3, 7, 11, 13]))));
  expect(cachedRight.values).toBeUndefined();
  expect(joined.values).toBeUndefined();
});

it("compares numeric source values with an actual ordinary phase-array prefix alias", () => {
  const index = new NativePortIndex();
  for (const values of [[], [1]]) {
    const nativeEmptyLeft = new JoinedVector<number>([], values);
    const exportedEmptyLeft = phaseArray(nativeEmptyLeft);
    const retainedEmptyLeft = new JoinedVector<number>([], values.slice());
    expect(index.intern(numericPort(numericExtra(exportedEmptyLeft))))
      .toBe(index.intern(numericPort(numericExtra(retainedEmptyLeft))));
    expect(retainedEmptyLeft.values).toBeUndefined();
  }
  const native = numericSource([3, 1, 4]);
  // This is the ordinary export, not an observation performed by the index.
  const exported = phaseArray(native);
  const retained = numericSource([3, 1, 4]);
  const first = index.intern(numericPort(numericExtra(exported)));
  expect(index.intern(numericPort(numericExtra(retained)))).toBe(first);
  const nextNative = new JoinedVector(native, [1, 5]);
  const nextExported = phaseArray(nextNative);
  const nextRetained = new JoinedVector(retained, new JoinedVector([1], [5]));
  expect(index.intern(numericPort(numericExtra(nextRetained))))
    .toBe(index.intern(numericPort(numericExtra(nextExported))));
  expect(retained.values).toBeUndefined();
  expect(nextRetained.values).toBeUndefined();
});

it("retains numeric source value equality in the original meaning and variant partitions", () => {
  const index = new NativePortIndex();
  const reading = (value: number, numbers: number[] | JoinedVector<number>) => [
    ...numericPort(numericExtra(numbers)),
    { kind: "synsem", synsem: { ...proof("meaning").sign.synsem, head: { dose: { value } } } }
  ] as const;
  const first = index.intern(reading(1, [10, 150]));
  expect(index.intern(reading(1, numericSource([10, 150])))).toBe(first);
  const second = index.intern(reading(2, numericSource([10, 150])));
  const collision = index.intern(reading(1, numericSource([78, 0])));
  expect(new Set([first, second, collision]).size).toBe(3);
  expect(index.lookup(reading(1, numericSource([10, 150])))).toBe(first);
  expect(index.lookup(reading(2, [10, 150]))).toBe(second);
  expect(index.lookup(reading(1, [78, 0]))).toBe(collision);
  expect(index.lookup(reading(3, [10, 150]))).toBeUndefined();
});


it("bounds numeric source value hash and exact equality reads across retained prefixes", () => {
  function observe(n: number, longFirst: boolean) {
    const left = [new JoinedVector<number>([], [])], right = [new JoinedVector<number>([], [])];
    const leaves: number[][] = [];
    for (let i = 0; i < n; i++) {
      const value = (i * 7) % 13, a = [value], b = [value];
      leaves.push(a, b);
      left.push(new JoinedVector(left[i], a));
      right.push(new JoinedVector(right[i], b));
    }
    // Both independent source chains already exist. Their constructors read
    // lengths; only the original index's scalar observations are counted here.
    let reads = 0;
    const restore: { leaf: number[]; descriptor: PropertyDescriptor }[] = [];
    try {
      for (const leaf of leaves) {
        const descriptor = Object.getOwnPropertyDescriptor(leaf, "0")!;
        expect("value" in descriptor).toBe(true);
        const value: number = descriptor.value;
        restore.push({ leaf, descriptor });
        Object.defineProperty(leaf, "0", { configurable: true, enumerable: descriptor.enumerable,
          get() { reads++; return value; } });
      }
      const index = new NativePortIndex(), first = longFirst ? n / 2 : 1;
      let priorWidth = 0;
      for (let width = first; width <= n; width++) {
        const before = reads;
        const state = index.intern(numericPort(numericExtra(left[width])));
        expect(index.intern(numericPort(numericExtra(right[width])))).toBe(state);
        expect(index.lookup(numericPort(numericExtra(left[width])))).toBe(state);
        expect(index.lookup(numericPort(numericExtra(right[width])))).toBe(state);
        // Hash both new suffixes and compare their exact numbers. A fresh
        // scan of an earlier prefix on every extension exceeds this budget.
        expect(reads - before).toBeLessThanOrEqual(6 * (width - priorWidth));
        priorWidth = width;
        if (longFirst && width === first) {
          const retained = reads;
          for (let earlier = 1; earlier < first; earlier++) {
            const original = index.intern(numericPort(numericExtra(left[earlier])));
            expect(index.intern(numericPort(numericExtra(right[earlier])))).toBe(original);
          }
          // The initial long-root proof retained the actual prefix rows and
          // exact pairs; observing those shorter cuts needs no scalar reread.
          expect(reads).toBe(retained);
        }
      }
      for (const chain of [left, right]) for (const source of chain)
        expect(source.values).toBeUndefined();
      expect(reads).toBeLessThanOrEqual(6 * n);
      return reads;
    } finally {
      for (const { leaf, descriptor } of restore) Object.defineProperty(leaf, "0", descriptor);
    }
  }
  for (const longFirst of [false, true]) {
    const small = observe(32, longFirst), large = observe(64, longFirst);
    expect(small).toBeGreaterThan(0);
    expect(large).toBeGreaterThan(small);
    expect(large).toBeLessThanOrEqual(small * 2 + 12);
  }
});

it("observes published numeric coverage values after overlap or nonascending input", () => {
  const cases = [
    { left: [0, 1], right: [1, 2], values: [0, 1, 2] },
    { left: [3, 1], right: [1, 2], values: [3, 1, 2] },
    { left: [4, 2], right: [1, 3], values: [4, 2, 1, 3] },
    { left: [2, 2, 0], right: [0, 1, 1], values: [2, 0, 1] },
    { left: [2, 2, 2], right: [2], values: [2] }
  ];
  for (const sourceFirst of [false, true]) for (const item of cases) {
    const left = item.left.slice(), right = item.right.slice();
    const coverage = new JoinedCoverage(left, right), published = coverage.values;
    expect(coverage.disjoint).toBe(false);
    expect(published).toEqual(item.values);
    expect(coverage.length).toBe(item.values.length);
    const index = new NativePortIndex();
    const dense = numericPort(numericExtra(item.values.slice()));
    const source = numericPort(numericExtra(coverage));
    const first = index.intern(sourceFirst ? source : dense);
    expect(index.intern(sourceFirst ? dense : source)).toBe(first);
    expect(index.lookup(numericPort(numericExtra(coverage)))).toBe(first);
    expect(index.lookup(numericPort(numericExtra(item.values.slice())))).toBe(first);
    if (item.values.length !== left.length + right.length)
      expect(index.intern(numericPort(numericExtra(left.concat(right))))).not.toBe(first);
    expect(coverage.left).toBe(left);
    expect(coverage.right).toBe(right);
    expect(coverage.values).toBe(published);
  }
});

it("retains unforced numeric parents around an already published coverage row", () => {
  for (const childFirst of [false, true]) {
    const index = new NativePortIndex();
    const coverage = new JoinedCoverage([2, 3], [3, 4]), published = coverage.values;
    const after = new JoinedCoverage(coverage, [5, 6]);
    const before = new JoinedCoverage([0, 1], coverage);
    const repeated = new JoinedVector(coverage, coverage);
    expect(after.disjoint).toBe(true);
    expect(before.disjoint).toBe(true);
    if (childFirst) index.intern(numericPort(numericExtra(coverage)));
    expect(index.intern(numericPort(numericExtra(after))))
      .toBe(index.intern(numericPort(numericExtra([2, 3, 4, 5, 6]))));
    expect(index.intern(numericPort(numericExtra(before))))
      .toBe(index.intern(numericPort(numericExtra([0, 1, 2, 3, 4]))));
    expect(index.intern(numericPort(numericExtra(repeated))))
      .toBe(index.intern(numericPort(numericExtra([2, 3, 4, 2, 3, 4]))));
    expect(index.intern(numericPort(numericExtra(coverage))))
      .toBe(index.intern(numericPort(numericExtra([2, 3, 4]))));
    expect(coverage.values).toBe(published);
    expect(after.values).toBeUndefined();
    expect(before.values).toBeUndefined();
    expect(repeated.values).toBeUndefined();
  }
});

it("preserves published coverage phase-array aliases without changing raw child rows", () => {
  for (const sourceFirst of [false, true]) {
    const rawLeft = [1, 1], coverage = new JoinedCoverage(rawLeft, [2]);
    const published = coverage.values, alias = phaseArray(coverage);
    expect(alias).toBe(published);
    expect(alias).toEqual([1, 2]);
    const publishedParent = new JoinedVector(coverage, [3]);
    const parentAlias = phaseArray(publishedParent);
    const retained = new JoinedVector(publishedParent, [4]);
    const index = new NativePortIndex();
    // Observe the actual phaseArray alias before its published source
    // rows have been seen. Its numeric fold must stop at coverage.values.
    const independent = numericSource([1, 2, 3]);
    const ordinaryAlias = numericPort(numericExtra(parentAlias));
    const retainedAlias = numericPort(numericExtra(independent));
    const aliasState = index.intern(sourceFirst ? retainedAlias : ordinaryAlias);
    expect(index.intern(sourceFirst ? ordinaryAlias : retainedAlias)).toBe(aliasState);
    // The published [1,2] row must not seed the raw [1,1] child cache.
    const raw = new JoinedVector<number>(rawLeft, []);
    expect(index.intern(numericPort(numericExtra(raw))))
      .toBe(index.intern(numericPort(numericExtra([1, 1]))));
    const source = numericPort(numericExtra(retained));
    const dense = numericPort(numericExtra([1, 2, 3, 4]));
    const first = index.intern(sourceFirst ? source : dense);
    expect(index.intern(sourceFirst ? dense : source)).toBe(first);
    expect(index.intern(numericPort(numericExtra(coverage))))
      .toBe(index.intern(numericPort(numericExtra(alias))));
    expect(index.intern(numericPort(numericExtra(publishedParent))))
      .toBe(index.intern(numericPort(numericExtra(parentAlias))));
    expect(index.intern(numericPort(numericExtra(raw))))
      .not.toBe(index.intern(numericPort(numericExtra(coverage))));
    expect(rawLeft).toEqual([1, 1]);
    expect(coverage.values).toBe(published);
    expect(publishedParent.values).toBe(parentAlias);
    expect(retained.values).toBeUndefined();
    expect(independent.values).toBeUndefined();
    expect(raw.values).toBeUndefined();
  }
});

it("uses published numeric coverage identity and original NaN and zero value semantics", () => {
  for (const sourceFirst of [false, true]) {
    const index = new NativePortIndex();
    const coverage = new JoinedCoverage([NaN, NaN], [NaN, 1]);
    const alias = phaseArray(coverage);
    expect(alias).toEqual([NaN, 1]);
    const source = numericPort(numericExtra(coverage)), ordinary = numericPort(numericExtra(alias));
    const first = index.intern(sourceFirst ? source : ordinary);
    expect(index.intern(sourceFirst ? ordinary : source)).toBe(first);
    expect(index.intern(numericPort(numericExtra([NaN, 1])))).not.toBe(first);
    const left = new JoinedVector(coverage, [2]), right = new JoinedVector(coverage, [2]);
    expect(index.intern(numericPort(numericExtra(left))))
      .not.toBe(index.intern(numericPort(numericExtra(right))));
    expect(left.values).toBeUndefined();
    expect(right.values).toBeUndefined();
    const zero = new JoinedCoverage([-0], [0]);
    const publishedZero = phaseArray(zero);
    expect(publishedZero).toHaveLength(1);
    expect(Object.is(publishedZero[0], 0)).toBe(true);
    expect(index.intern(numericPort(numericExtra(zero))))
      .toBe(index.intern(numericPort(numericExtra([-0]))));
  }
});

it("proves ordered consecutive source columns exactly without hiding gaps", () => {
  const index = new NativePortIndex();
  const port = (source: JoinedVector<number> | number[]) => [{ kind: "value" as const, value: source }];
  const ordinary = Array.from({ length: 80 }, (_, i) => i);
  const prefix = new JoinedVector(ordinary.slice(0, 41), ordinary.slice(41));
  const differentBrackets = new JoinedVector(
    new JoinedVector(ordinary.slice(0, 3), ordinary.slice(3, 15)), ordinary.slice(15));
  const previous = index.intern(port(prefix));
  expect(index.intern(port(differentBrackets))).toBe(previous);
  expect(index.intern(port(ordinary))).toBe(previous);
  const gap = ordinary.slice();
  gap[45]++;
  expect(index.intern(port(new JoinedVector(gap.slice(0, 31), gap.slice(31))))).not.toBe(previous);
  expect(index.intern(port(new JoinedVector([Number.MAX_SAFE_INTEGER], [Number.MAX_SAFE_INTEGER + 1]))))
    .toBe(index.intern(port([Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1])));
});

it("keeps exact discontiguous coverage across several equivalent source bracketings", () => {
  const index = new NativePortIndex();
  const before = [1, 2, 3, 4], after = [16, 17, 18, 19];
  const root = new JoinedVector<number>(before, after);
  const first = index.intern(numericPort(numericExtra(root)));
  for (let cut = 1; cut < before.length; cut++) {
    const left = new JoinedVector<number>(before.slice(0, cut), before.slice(cut));
    const right = new JoinedVector<number>(after.slice(0, cut), after.slice(cut));
    const combined = new JoinedVector<number>(left, right);
    expect(index.intern(numericPort(numericExtra(combined)))).toBe(first);
    expect(combined.values).toBeUndefined();
  }
  const distinct = new JoinedVector<number>(before, [16, 17, 18, 20]);
  expect(index.intern(numericPort(numericExtra(distinct)))).not.toBe(first);
  expect(index.intern(numericPort(numericExtra(before.concat(after))))).toBe(first);
  expect(root.values).toBeUndefined();
});
