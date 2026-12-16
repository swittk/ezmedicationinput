import { expect, it } from "vitest";
import { DaughterRoleRows, visitDaughterRoleDelta } from "../src/hpsg/daughter-role-incidence";

it("publishes each compatible receipt exactly once in original order as either source grows", () => {
  const left = new DaughterRoleRows(), right = new DaughterRoleRows();
  const a = [2, 1 | 4, 0, 4 | 1, 8, -2147483648, 3, 16];
  const b = [1 | 4, 8, 2, 1, 32, -2147483648, 2 | 4, 0, 16, 3];
  let oldLeft = 0, oldRight = 0;
  for (const [endLeft, endRight] of [[0, 0], [0, 1], [1, 1], [2, 4], [6, 4], [6, 5], [8, 10], [8, 10]]) {
    left.extend(endLeft, i => a[i]); right.extend(endRight, i => b[i]);
    const expected: string[] = [], actual: string[] = [];
    for (let i = 0; i < endLeft; i++)
      for (let j = i < oldLeft ? oldRight : 0; j < endRight; j++)
        if (a[i] & b[j]) expected.push(i + ":" + j);
    // The native graph publishes the new-left rectangle before the old-left
    // rectangle even when new rows were appended on both sides.
    const retained: string[] = [], published: string[] = [];
    for (const pair of expected) (Number(pair.split(":")[0]) < oldLeft ? retained : published).push(pair);
    visitDaughterRoleDelta(left, right, oldLeft, oldRight, endLeft, endRight, (i, j) => actual.push(i + ":" + j));
    expect(actual).toEqual(published.concat(retained));
    oldLeft = endLeft; oldRight = endRight;
  }
});

it("keeps the announced row cuts when a receiver publishes another row synchronously", () => {
  const left = new DaughterRoleRows(), right = new DaughterRoleRows();
  left.extend(2, () => 3); right.extend(2, () => 3);
  const first: number[][] = [], second: number[][] = [];
  visitDaughterRoleDelta(left, right, 0, 0, 2, 2, (i, j) => {
    first.push([i, j]);
    if (!i && !j) right.extend(3, () => 1);
  });
  visitDaughterRoleDelta(left, right, 2, 2, 2, 3, (i, j) => second.push([i, j]));
  expect(first).toEqual([[0, 0], [0, 1], [1, 0], [1, 1]]);
  expect(second).toEqual([[0, 2], [1, 2]]);
});
