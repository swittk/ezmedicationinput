import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { FhirDayOfWeek } from "../src/types";
import { mergeConditionTargets, unifySynsem } from "../src/hpsg/unification";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { HpsgClinicalAdjunctFeature, HpsgSynsem } from "../src/hpsg/signature";

type Target = NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>;
const source = "alpha beta ".repeat(32);
const context = nativeUnificationContext({
  sourceTokens: tokenize(source), sourceText: (a: number, b: number) => source.slice(a, b),
  normalizeSiteText: (text: string) => text, isCompatibleRouteRefinement: () => false
});
function unify(a: Target, b: Target) {
  const value = (conditionTarget: Target): HpsgSynsem => ({
    head: {}, valence: {}, cont: { clinicalAdjunct: { conditionTarget, localRanges: [], evidence: [] } }
  });
  return unifySynsem(value(a), value(b), context)?.cont.clinicalAdjunct?.conditionTarget;
}

const widths = [[1, 1], [2, 2], [4, 4], [8, 8], [16, 16], [32, 32], [1, 32], [32, 1]];
it("unions distinct source occurrences without comparing every pair", () => {
  for (const [n, m] of widths) {
    let reads = 0;
    function target(start: number, length: number): Target {
      return { dose: { value: 2, unit: "tab" },
        sourceActionRanges: Array.from({ length }, (_, i) => ({
          get start() { reads++; return start + i; }, end: start + i + 1
        })) };
    }
    const left = target(0, n), right = target(n, m);
    const ranges = unify(left, right)?.sourceActionRanges;
    expect(reads).toBeLessThanOrEqual(8 * (n + m));
    expect(ranges).toHaveLength(n + m);
    for (let i = 0; i < n + m; i++)
      expect(ranges![i]).toBe(i < n ? left.sourceActionRanges![i] : right.sourceActionRanges![i - n]);
  }
});

it("keeps occurrence unions at their own target, including repeated left occurrences", () => {
  const first = { start: 1, end: 3 }, repeat = { ...first }, extra = { start: 1, end: 5 };
  const child = { start: 3, end: 4 }, last = { start: 4, end: 5 };
  const left = { sourceActionRanges: [first, repeat], members: [{ sourceActionRanges: [child] }] };
  const right = { sourceActionRanges: [{ ...first }, extra, { ...extra }],
    members: [{ sourceActionRanges: [last, { ...child }] }] };
  const result = mergeConditionTargets(left, right);
  expect(result?.sourceActionRanges).toEqual([first, repeat, extra]);
  expect(result?.sourceActionRanges?.[2]).toBe(extra);
  expect(result?.members?.[0].sourceActionRanges).toEqual([child, last]);
  expect(left.sourceActionRanges).toHaveLength(2);
  expect(right.sourceActionRanges).toHaveLength(3);
});

it("visits independent calendar selectors without a prefix scan per member", () => {
  for (const [n, m] of widths) {
    let reads = 0;
    function target(start: number, length: number): Target {
      return { members: Array.from({ length }, (_, i) => {
        const dose = { value: start + i + 1, unit: "tab" };
        return { get dose() { reads++; return dose; }, excludedWeekdays: [FhirDayOfWeek.Monday] };
      }) };
    }
    const left = target(0, n), right = target(n, m);
    const members = unify(left, right)?.members;
    expect(reads).toBeLessThanOrEqual(16 * (n + m));
    expect(members).toHaveLength(n + m);
    for (let i = 0; i < n + m; i++)
      expect(members![i]).toBe(i < n ? left.members![i] : right.members![i - n]);
  }
});

it("flattens bare groups only, keeps order and checks equal calendar hashes structurally", () => {
  const member = (value: number) => ({ dose: { value }, excludedWeekdays: [FhirDayOfWeek.Tuesday] });
  // Different values with a shared numeric FNV-1a digest.
  const a = member(31.0186), b = member(41.2891);
  const joint = { members: [member(7), member(8)], excludedWeekdays: [FhirDayOfWeek.Wednesday] };
  const extra = [1, 2, 3, 4, 5, 6].map(member);
  const result = mergeConditionTargets({ members: [{ members: [a, b] }, ...extra] },
    { members: [joint, member(31.0186), member(41.2891), { ...a, offset: undefined }] });
  expect(result?.members).toEqual([a, b, ...extra, joint]);
  expect(result?.members?.[0]).toBe(a);
  expect(result?.members?.[1]).toBe(b);
  expect(result?.members?.[8]).toBe(joint);
});

it("unions a shared daypart source once and preserves independent member sources", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    let reads = 0;
    function make(offset: number): Target {
      const sourceActionRanges = Array.from({ length: n }, (_, i) => ({
        get start() { reads++; return i + offset; }, end: i + offset + 1
      }));
      const clockRanges = Array.from({ length: n }, (_, i) => ({
        startHour: i % 24, endHour: (i + 1) % 24
      }));
      return { sourceActionRanges, clockRanges, members: clockRanges.map((range, i) => ({
        clockRanges: [range], dose: { value: i + 1, unit: "tab" }, sourceActionRanges
      })) };
    }
    const a = make(0), b = make(n);
    const joint = unify(a, b)!;
    expect(reads).toBeLessThanOrEqual(8 * n);
    expect(joint.sourceActionRanges).toHaveLength(2 * n);
    for (const member of joint.members!) expect(member.sourceActionRanges).toBe(joint.sourceActionRanges);
    a.members![0].sourceActionRanges = a.sourceActionRanges!.slice();
    for (const [left, right] of [[a, b], [b, a]]) {
      const distinct = unify(left, right)!;
      const source = distinct.members![0].sourceActionRanges;
      expect(source).toEqual(distinct.sourceActionRanges);
      expect(source).not.toBe(distinct.sourceActionRanges);
    }
  }
});
