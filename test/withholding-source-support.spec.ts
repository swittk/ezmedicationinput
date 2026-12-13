import { expect, it } from "vitest";
import { AdviceArgumentRole as Role, AdviceForce, type AdviceArgument, type AdviceFrame, type TextRange } from "../src/types";
import { WithholdingSources } from "../src/hpsg/withholding-source";
import type { HpsgClinicalAdjunctFeature } from "../src/hpsg/signature";

type Target = NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>;
const a = { start: 3, end: 6 }, b = { start: 3, end: 7 };
const dose = { value: 2, unit: "tab" };
const amount: AdviceArgument = { role: Role.Amount, quantity: dose, text: "2" };
const time: AdviceArgument = { role: Role.Time, text: "bid", authoredPhrase: true };
function frame(span: TextRange, ...args: AdviceArgument[]): AdviceFrame {
  return { span, args, force: AdviceForce.Warning, sourceText: "hold", predicate: { lemma: "hold" } };
}

it("probes each exact action extent once across shared nominal selectors", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    let rangeReads = 0, frameReads = 0, amountReads = 0;
    const ranges: TextRange[] = [], frames: AdviceFrame[] = [], members: Target[] = [];
    for (let i = 0; i < n; i++) {
      ranges.push({ get start() { rangeReads++; return i; }, end: i + 1 });
      frames.push(frame({ get start() { frameReads++; return i; }, end: i + 1 },
        { ...amount, get quantity() { amountReads++; return dose; } }));
      members.push({ dose, sourceActionRanges: ranges });
    }
    const target = { members, sourceActionRanges: ranges };
    const posted = new WithholdingSources(ranges);
    for (const action of frames) expect(posted.at(action.span)).toBeDefined();
    expect(WithholdingSources.covers(frames, ranges)).toBe(true);
    const sources = WithholdingSources.nominal(frames);
    for (const member of members) expect(sources.supports(member, target)).toBe(true);
    expect(rangeReads).toBeLessThanOrEqual(3 * n);
    expect(frameReads).toBeLessThanOrEqual(4 * n);
    expect(amountReads).toBeLessThanOrEqual(n);
  }
});

it("keeps first-frame cadence separate from existential same-span evidence", () => {
  const frames = [frame(a), frame(a, time, amount), frame(b, time)];
  const sources = WithholdingSources.nominal(frames);
  expect(sources.at(a)?.cadence).toBeUndefined();
  expect(sources.at(b)?.cadence).toBe(time);
  const target = { dose, sourceActionRanges: [a, { ...a }] };
  expect(sources.supports(target, target)).toBe(true);
  const both = { dose, sourceActionRanges: [a, b] };
  expect(sources.supports(both, both)).toBe(false);
  expect(WithholdingSources.covers(frames, [b, a, a])).toBe(true);
  expect(WithholdingSources.covers(frames, [a, { ...b, start: 4 }])).toBe(false);
});

it("requires exact scalar pairs and restricts a shared nominal to its own action", () => {
  const ranges = [a, b];
  const target: Target = { sourceActionRanges: ranges, members: [], clockRanges: [{ startHour: 6, endHour: 8 }] };
  const member = { sourceActionRanges: ranges, dose };
  const sources = WithholdingSources.nominal([
    frame(a, { role: Role.Theme, text: "dose" }),
    frame(b, { ...amount, role: Role.Object, conceptId: "product" })
  ]);
  expect(sources.supports(member, target)).toBe(true);
  expect(sources.supports({ ...member, sourceActionRanges: ranges.slice() }, target)).toBe(false);
  const plain = WithholdingSources.nominal([frame(a, amount),
    frame(b, { ...amount, quantity: { ...dose, comparator: ">" } },
      { ...amount, quantity: { ...dose, unit: "ml" } }, { ...amount, quantity: { ...dose, value: 1 } })]);
  expect(plain.supports(member, member)).toBe(false);
  expect(plain.supports({ dose, sourceActionRanges: [a] }, member)).toBe(true);
  const site = { site: { coding: { code: "eye" } }, sourceActionRanges: ranges };
  expect(sources.supports(site, site)).toBe(true);
  expect(plain.supports(site, site)).toBe(false);
});
