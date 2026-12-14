import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { conditionInputToken } from "../src/hpsg/condition-input";
import { JoinedCoverage, JoinedVector, materialize, sourceFirst, sourceLast,
  type SourceVector } from "../src/hpsg/source-history";

it("retains actual endpoints through empty and joined immutable sources", () => {
  const a = { value: "a" }, b = { value: "b" }, c = { value: "c" };
  const first = new JoinedVector([], [a, b]);
  const middle = new JoinedVector(first, []);
  const last = new JoinedVector(middle, [c]);
  expect(sourceFirst(last)).toBe(a);
  expect(sourceLast(last)).toBe(c);
  expect(sourceFirst([])).toBeUndefined();
  expect(sourceLast(new JoinedVector([], []))).toBeUndefined();
  expect(materialize(last)).toEqual([a, b, c]);
  expect(sourceFirst(last)).toBe(a);
  expect(sourceLast(last)).toBe(c);
  expect(first.values).toBeUndefined();
  expect(middle.values).toBeUndefined();
});

it("uses the actual deduplicated coverage endpoints", () => {
  const a = new JoinedCoverage([1, 2], [3, 1]);
  const b = new JoinedCoverage(a, [4, 2]);
  expect(sourceFirst(a)).toBe(1);
  expect(sourceLast(a)).toBe(3);
  expect(sourceFirst(b)).toBe(1);
  expect(sourceLast(b)).toBe(4);
  expect(materialize(b)).toEqual([1, 2, 3, 4]);
});

it("preserves token identity and interior indexing in both source association orders", () => {
  const tokens = tokenize("Take 1 tablet at 08:00 and at 20:00");
  let left: SourceVector<typeof tokens[number]> = [], right: SourceVector<typeof tokens[number]> = [];
  const prefixes: JoinedVector<typeof tokens[number]>[] = [];
  for (let index = 0; index < tokens.length; index++) {
    left = new JoinedVector(left, [tokens[index]]);
    right = new JoinedVector([tokens[tokens.length - index - 1]], right);
    prefixes.push(left, right);
  }
  for (const source of [left, right]) {
    for (let index = 0; index < tokens.length; index++)
      expect(conditionInputToken(source, index)).toBe(tokens[index]);
    expect(conditionInputToken(source, -1)).toBeUndefined();
    expect(conditionInputToken(source, source.length)).toBeUndefined();
  }
  for (const prefix of prefixes) expect(prefix.values).toBeUndefined();
});
