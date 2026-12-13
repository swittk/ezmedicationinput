import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { statedWindowClocks } from "../src/hpsg/unification";
import { signedAdministrationClocks } from "../src/hpsg/signed-clock-support";
import type { HpsgSynsem, HpsgClockDaughter } from "../src/hpsg/signature";
import { AdviceArgumentRole, AdviceForce, type AdviceArgument, type AdviceFrame } from "../src/types";

const span = { start: 0, end: 4 };
const amount = { role: AdviceArgumentRole.Amount, text: "1", quantity: { value: 1, unit: "tab" } };
const owner: AdviceFrame = { span, force: AdviceForce.Sequence, predicate: { lemma: "take" },
  sourceText: "take", args: [amount] };
const windowTarget = { clockWindow: { start: "06:00", end: "08:00", endInclusive: false } };

function stated(times: string[], clocks: HpsgClockDaughter[]) {
  const member: HpsgSynsem = {
    head: { dose: { ...amount.quantity, actionBinding: { frame: owner, argument: amount } },
      schedule: { timeOfDay: times } },
    valence: { temporal: { clocks } }, cont: {}
  };
  return statedWindowClocks(windowTarget, member);
}

it("checks every stated position without crossing schedule, Clock and Time histories", () => {
  expect(tokenize(owner.sourceText)).toHaveLength(1);
  for (const n of [1, 2, 4, 8, 16, 32]) {
    let owners = 0, normalized = 0;
    const times = Array.from({ length: n }, (_, i) => "07:" + (i < 10 ? "0" : "") + i);
    const args: AdviceArgument[] = times.map(time => ({
      role: AdviceArgumentRole.Time, text: time,
      get normalized() { normalized++; return time; }
    }));
    const clocks: HpsgClockDaughter[] = times.map((time, i) => ({
      sourceRange: span, values: [time], arguments: [args[i]], selectedScope: "administration",
      get owner() { owners++; return owner; }
    }));
    const ordered = times.slice().reverse().concat(times[0]);
    expect(stated(ordered, clocks)).toEqual(ordered);
    expect(stated([...ordered, "09:00"], clocks)).toBeUndefined();
    expect(owners).toBeLessThanOrEqual(4 * n);
    expect(normalized).toBeLessThanOrEqual(2 * n);
    const grouped: HpsgClockDaughter = {
      values: times, arguments: args, owner, sourceRange: span, selectedScope: "administration"
    };
    normalized = 0;
    expect(stated(ordered, times.map(() => ({ ...grouped })))).toEqual(ordered);
    expect(normalized).toBeLessThanOrEqual(n);
  }
});

it("retains same-daughter evidence and requires the selected administration owner", () => {
  const argument = { role: AdviceArgumentRole.Time, text: "seven", normalized: "07:00" };
  const times = ["07:00"];
  const good: HpsgClockDaughter = { sourceRange: span, selectedScope: "administration",
    owner, values: times, arguments: [argument] };
  const rivals: HpsgClockDaughter[] = [
    { ...good, values: ["09:00"] },
    { ...good, arguments: [{ ...argument, normalized: "09:00" }] },
    { ...good, arguments: [{ ...argument, role: AdviceArgumentRole.Duration }] },
    { ...good, selectedScope: "procedure" },
    { ...good, owner: undefined },
    { ...good, owner: { ...owner } }
  ];
  expect(stated(times, rivals)).toBeUndefined();
  expect(stated(times, [...rivals, good])).toEqual(times);
  expect(signedAdministrationClocks(rivals.slice(0, 4)).size).toBe(0);
  expect(signedAdministrationClocks(rivals).has(times[0])).toBe(true);
  expect(signedAdministrationClocks(rivals, clock => clock.owner === owner).size).toBe(0);
});
