import { expect, it } from "vitest";
import { DaughterDemand } from "../src/hpsg/daughter-demand";
import type { HpsgMotherAcceptance, HpsgSign } from "../src/hpsg/signature";

it("retains one staged scope while its actual open gate closes and reopens", () => {
  const key = {}, witness = {};
  const publications: { target: object; key: unknown; before: unknown; after: unknown }[] = [];
  const demand = new DaughterDemand<{ sign?: HpsgSign }, never>({
    scope: { key, admits: (start, end) => end - start <= 1 },
    project: () => undefined
  }, (target, field, before, after) => {
    // The source transition is published only after the original gate field
    // changes, so synchronous chart observers can read its new value.
    expect(Reflect.get(target, field as PropertyKey)).toBe(after);
    publications.push({ target, key: field, before, after });
  });
  demand.support(key, witness);
  const scope = demand.stagedScope();
  if (!scope) throw new Error("Missing original staged gate scope");
  expect(scope.unrestricted()).toBe(true);

  const reads: { read: () => unknown; target?: object; key?: unknown }[] = [];
  const observe: NonNullable<HpsgMotherAcceptance["observeLive"]> = (read, target, field) => {
    reads.push({ read, target, key: field });
  };
  // An inherently local span does not acquire a gate dependency.
  expect(scope(0, 1, observe)).toBe(true);
  expect(reads).toEqual([]);
  expect(scope(0, 2, observe)).toBe(true);
  expect(reads).toHaveLength(1);
  const original = reads[0];
  expect(original.key).toBe("live");
  expect(original.read()).toBe(true);
  expect(publications).toEqual([{ target: original.target, key: "live", before: false, after: true }]);

  demand.withdraw(key, witness);
  expect(demand.stagedScope()).toBe(scope);
  expect(scope.unrestricted()).toBe(false);
  expect(original.read()).toBe(false);
  expect(scope(0, 2, observe)).toBe(false);
  const afterClosedRead = reads.length;
  expect(scope(0, 1, observe)).toBe(true);
  expect(reads).toHaveLength(afterClosedRead);

  demand.support(key, witness);
  expect(demand.stagedScope()).toBe(scope);
  expect(scope.unrestricted()).toBe(true);
  expect(original.read()).toBe(true);
  expect(scope(0, 2, observe)).toBe(true);
  expect(reads.map(read => [read.target, read.key])).toEqual([
    [original.target, "live"], [original.target, "live"], [original.target, "live"]
  ]);
  expect(publications.map(event => [event.before, event.after])).toEqual([
    [false, true], [true, false], [false, true]
  ]);
  expect(publications.every(event => event.target === original.target && event.key === "live")).toBe(true);
  demand.support(key, witness);
  expect(publications).toHaveLength(3);
});
