import { expect, it } from "vitest";
import { DaughterDemand } from "../src/hpsg/daughter-demand";
import type { HpsgSign } from "../src/hpsg/signature";

function sign(start: number): HpsgSign {
  return { span: { start, end: start + 1 } } as HpsgSign;
}

it("keeps an independent product in shared postings until a specific obligation opens", () => {
  const allow = {}, witness = {};
  let projections = 0;
  const demand = new DaughterDemand<{ sign: HpsgSign }, string>({
    project(s) { projections++; return s.span.start === 1 ? { right: allow } : undefined; },
  });
  const left = Array.from({ length: 120 }, () => ({ sign: sign(0) }));
  const right = Array.from({ length: 200 }, () => ({ sign: sign(1) }));
  right.push({ sign: sign(2) });
  let immediate = 0;
  for (const head of left)
    demand.select(head, head.sign, "bind", false, right, group => { immediate += group.length; });
  expect([projections, immediate]).toEqual([321, 120]);
  right.push({ sign: sign(1) });
  demand.select(left[0], left[0].sign, "extend", false, right, group => { immediate += group.length; });
  demand.select(right[0], right[0].sign, "inverse", true, left, () => { throw new Error("unexpected"); });
  expect([projections, immediate]).toEqual([444, 121]);
  const seen: number[] = [];
  function drain() {
    demand.drain((_, rule, onLeft, entries, limit) => {
      expect(onLeft).toBe(rule === "inverse");
      expect(entries.length).toBe(onLeft ? 120 : 201);
      seen.push(limit);
    });
  }
  demand.support(allow, witness);
  demand.withdraw(allow, witness);
  drain();
  expect(seen).toEqual([]);
  demand.support(allow, witness);
  drain();
  demand.withdraw(allow, witness);
  demand.support(allow, {});
  drain();
  expect(seen).toEqual([...Array(120).fill(200), 201, 120]);
  demand.select(left[0], left[0].sign, "extend", false, right, group => { immediate += group.length; });
  expect(immediate).toBe(323);
});

it("waits for both incident terms when a join crosses two obligations", () => {
  const a = {}, b = {}, head = { sign: sign(0) }, other = { sign: sign(1) };
  const demand = new DaughterDemand<typeof head, string>({
    project(s) { return s === head.sign ? { left: a } : { right: b }; },
  });
  const seen: string[] = [];
  demand.select(head, head.sign, "span", false, [other], () => { throw new Error("unexpected"); });
  demand.support(a, a);
  demand.drain((_, rule) => seen.push(rule));
  expect(seen).toEqual([]);
  demand.support(b, b);
  demand.drain((_, rule) => seen.push(rule));
  expect(seen).toEqual(["span"]);
});
