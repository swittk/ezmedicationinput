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

it("reopens only prefixes that existed when their fixed daughter arrived", () => {
  const a = {}, b = {}, c = {}, d = {};
  const first = { sign: sign(1) }, second = { sign: sign(2) };
  const entries = [{ sign: sign(3) }];
  const terms = [undefined, a, b, c, d];
  const demand = new DaughterDemand<typeof first, string>({
    project(s) { return { left: terms[s.span.start], right: terms[s.span.start] }; },
  });
  const seen: string[] = [];
  function select(head: typeof first, name: string) {
    demand.select(head, head.sign, name, false, entries, group => {
      seen.push(name + "/" + group[0].sign.span.start + "/" + group.length);
    });
  }
  function drain() {
    demand.drain((_, name, _side, group, limit) => {
      seen.push(name + "/" + group[0].sign.span.start + "/" + limit);
    });
  }
  select(first, "early");
  entries.push({ sign: sign(4) }, { sign: sign(3) });
  select(second, "late");
  demand.support(a, a);
  demand.support(b, b);
  demand.support(d, d);
  drain();
  expect(seen).toEqual(["late/4/1"]);
  demand.support(c, c);
  demand.withdraw(c, c);
  drain();
  expect(seen).toEqual(["late/4/1"]);
  demand.support(c, c);
  select(second, "live");
  drain();
  expect(seen).toEqual(["late/4/1", "live/3/2", "live/4/1", "early/3/1", "late/3/2"]);
  seen.length = 0;
  demand.withdraw(c, c);
  select(second, "second");
  select(first, "first");
  demand.support(c, c);
  drain();
  expect(seen).toEqual(["second/4/1", "first/4/1", "first/3/2", "second/3/2"]);
});


it("keeps exact native membership observable while lexical gates are all open", () => {
  const a = {}, b = {}, excluded = {}, first = sign(0), other = sign(2), hidden = sign(4);
  const demand = new DaughterDemand<{ sign: HpsgSign }, string>({
    lexical: [a, undefined, b, undefined, excluded, undefined],
    project() { return undefined; }
  });
  demand.support(a, a);
  demand.support(b, b);
  demand.support(excluded, excluded);
  const source = demand.defer([first, other, hidden], new Set([hidden]))!;
  expect([source.has(first), source.has(other), source.has(hidden)]).toEqual([false, false, true]);
  const changes: [HpsgSign, boolean][] = [];
  const stop = source.onChange!((value, blocked) => changes.push([value, blocked]));

  demand.withdraw(a, a);
  expect(changes).toEqual([[first, true]]);
  expect([source.has(first), source.has(other)]).toEqual([true, false]);
  // An independent exclusion stays blocked when its lexical gate changes.
  demand.withdraw(excluded, excluded);
  demand.support(excluded, excluded);
  expect(changes).toEqual([[first, true]]);
  demand.support(a, a);
  demand.support(a, a);
  expect(changes).toEqual([[first, true], [first, false]]);
  demand.withdraw(b, b);
  expect(changes).toEqual([[first, true], [first, false], [other, true]]);
  stop();
  demand.support(b, b);
  expect(changes).toHaveLength(3);
});

it("transfers native cut incidence and wakes appended choices only when both original gates open", () => {
  const a = {}, b = {}, c = {};
  const old = sign(0), peer = sign(0), other = sign(2);
  const signs = [old, peer, other];
  const demand = new DaughterDemand<{ sign: HpsgSign }, string>({
    lexical: [a, b, c, undefined],
    project() { return undefined; }
  });
  const source = demand.defer(signs)!;
  const changes: [HpsgSign, boolean][] = [];
  const stop = source.onChange!((value, blocked) => changes.push([value, blocked]));
  const next = sign(0), appended = sign(0);
  expect(source.replaceBlocked!(old, next)).toBe(true);
  signs[0] = next;
  signs.push(appended);
  demand.defer(signs);
  expect(changes).toEqual([]);
  demand.support(a, a);
  expect(changes).toEqual([]);
  demand.support(b, b);
  expect(changes).toEqual([[peer, false], [next, false], [appended, false]]);
  expect([source.has(next), source.has(appended), source.has(other)]).toEqual([false, false, true]);

  changes.length = 0;
  demand.withdraw(a, a);
  demand.withdraw(b, b);
  expect(changes).toEqual([[peer, true], [next, true], [appended, true]]);
  demand.support(a, a);
  expect(changes).toHaveLength(3);
  demand.support(b, b);
  expect(changes).toEqual([
    [peer, true], [next, true], [appended, true],
    [peer, false], [next, false], [appended, false]
  ]);
  expect(changes.some(([value]) => value === old || value === other)).toBe(false);
  stop();
});
