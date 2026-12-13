import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceArgumentRole, AdviceForce, FhirDayOfWeek, type AdviceFrame, type TextRange } from "../src/types";
import { eventCalendarTargetMatches } from "../src/hpsg/utterance";
import { preserveSelectedActionOrigin } from "../src/hpsg/action-binding";
import { WithholdingSources } from "../src/hpsg/withholding-source";
import type { HpsgSynsem, HpsgInstructionWithholdingDaughter } from "../src/hpsg/signature";

const dose = { value: 1, unit: "tab" };
const first = { start: 0, end: 4 }, other = { start: 0, end: 5 };
const member = { phase: 0, sourceRange: first,
  synsem: { head: { dose, schedule: { frequency: 1 } }, valence: {}, cont: {} } };
function hold(span: TextRange, timed = false): AdviceFrame {
  return { force: AdviceForce.Warning, predicate: { lemma: "hold" }, sourceText: "hold", span,
    args: timed ? [{ role: AdviceArgumentRole.Time, text: "daily", authoredPhrase: true }] : [] };
}
function matches(frames: AdviceFrame[], sourceActionRanges: TextRange[], daughters?: HpsgInstructionWithholdingDaughter[]) {
  const target = { dose, sourceActionRanges, excludedWeekdays: [FhirDayOfWeek.Monday] };
  const adjunct: HpsgSynsem = { head: {}, valence: { instructionWithholding: daughters },
    cont: { clinicalAdjunct: { conditionTarget: target, localRanges: [], evidence: [],
      withholding: { frames, antecedent: { kind: "text", text: "dizzy" } } } } };
  return eventCalendarTargetMatches(target, member, false, adjunct);
}

it("keeps the first actual frame independently of source order, then honors the selected dose identity", () => {
  const a = hold(first), b = hold(other, true), c = hold(first, true);
  expect(matches([a, b], [other, first])).toBe(true);
  expect(matches([b, a], [first, other])).toBe(false);
  expect(matches([a, c], [first])).toBe(true);
  expect(matches([c, a], [first])).toBe(false);
  expect(matches([b], [first])).toBe(true);
  const exact = { frame: a, target: { dose } };
  const rival = { frame: b, target: { dose } };
  expect(matches([b], [other], [exact, rival])).toBe(true);
  expect(matches([b], [other], [{ ...exact, adviceOnly: true }, rival])).toBe(false);
  expect(matches([b], [other], [{ frame: a, target: { dose: { ...dose } } }])).toBe(false);
});

it("retains all selected origins at a matching extent without licensing a copied occurrence", () => {
  const a = hold(first), b = hold(first), copy = preserveSelectedActionOrigin(a, hold(first));
  const result = WithholdingSources.selected([copy, b, hold(other)], [first, first])!;
  expect(result.first).toBe(copy);
  expect(result.origins).toEqual(new Set([a, b]));
  expect(result.origins.has(copy)).toBe(false);
  expect(result.origins.has(hold(first))).toBe(false);
});

it("posts signed action extents once for both last and absent weekday owners", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) for (const last of [false, true]) {
    let reads = 0;
    const tokens = tokenize("hold ".repeat(n));
    const frames = tokens.map((_, i) => hold({ start: 5 * i, end: 5 * i + 4 }, true));
    const ranges = frames.map((frame, i) => ({
      get start() { reads++; return frame.span.start; },
      end: frame.span.end + (last && i === n - 1 ? 0 : 1)
    }));
    for (let i = 0; i < n; i++) expect(matches(frames, ranges)).toBe(!last);
    expect(reads).toBeLessThanOrEqual(n);
  }
});
