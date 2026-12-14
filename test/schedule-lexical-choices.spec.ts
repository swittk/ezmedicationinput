import { expect, it } from "vitest";
import { EvidenceHistory } from "../src/hpsg/evidence-history";
import { ScheduleConstituents } from "../src/hpsg/schedule-constituents";
import { emptySynsem, lexicalSign, type HpsgSign } from "../src/hpsg/signature";
import { AdviceRelation } from "../src/types";
import { tokenize } from "../src/parser";

const tokens = tokenize("clock ".repeat(32));

function position(start: number, end: number, score = 1): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.schedule = { timeOfDay: ["09:00:00"] };
  return lexicalSign({ type: "schedule-sign", rule: "time", tokens: tokens.slice(start, end), synsem, score });
}

it("matches a rebracketing only for the same lexical edges and a non-improving rank", () => {
  for (const n of [3, 4, 7, 8, 16, 31, 32]) {
    let reads = 0, compared = 0;
    const accept = Object.assign(() => true, {
      improvesKnown(_type: unknown, _value: unknown, count: number, score: number,
        evidence: number, prior: HpsgSign) {
        compared++;
        expect(evidence).toBe(2 * count - 1);
        return score > prior.score;
      }
    });
    const paths = new ScheduleConstituents(accept, n);
    function merge(left: HpsgSign, right: HpsgSign, score = left.score + right.score + 1) {
      const sign = position(left.span.start, right.span.end, score);
      const history = new EvidenceHistory(left, right, sign.evidence);
      const mother = history.attach({ ...sign, get evidence() { reads++; return history.read(); } });
      paths.record(left, right, mother);
      return mother;
    }
    const defaults = Array.from({ length: n }, (_, i) => position(i, i + 1));
    const other = Array.from({ length: n }, (_, i) => position(i, i + 1));
    for (const reading of [defaults, other]) {
      let left = reading[0];
      for (let i = 1; i < n; i++) left = merge(left, reading[i]);
    }
    let right = other[n - 1];
    for (let i = n - 2; i > 0; i--) right = merge(other[i], right);
    expect(paths.dominated(other[0], right, "clause-sign")).toBe(true);
    expect(paths.dominated(defaults[0], right, "clause-sign")).toBe(false);
    expect(compared).toBeGreaterThan(0);
    expect(reads).toBe(0);
    expect(right.evidence).toHaveLength(2 * (n - 1) - 1);
    const improved = merge(other[1], other[2], 5);
    expect(paths.dominated(other[0], improved, "clause-sign")).toBe(false);
  }
});

it("compares the same open sequence before selection without merging distinct lexical readings", () => {
  const input = tokenize("daily then daily then daily");
  const paths = new ScheduleConstituents(Object.assign(() => true, { improvesKnown: () => false }), input.length);
  function part(start: number, end: number) {
    const synsem = emptySynsem();
    synsem.head.schedule = { frequency: 1 };
    const marks = [1, 3].filter(i => start <= i && i < end).map(i => ({
      kind: AdviceRelation.Then, sourceRange: { start: input[i].sourceStart, end: input[i].sourceEnd }
    }));
    if (marks.length) synsem.cont.instructionRelationMarkers = marks;
    return lexicalSign({ type: "clause-sign", rule: "schedule", tokens: input.slice(start, end), synsem, score: 1 });
  }
  const a = part(0, 1), b = part(1, 3), c = part(3, 5);
  const left = part(0, 3), right = part(1, 5);
  paths.record(a, b, left);
  paths.record(left, c, part(0, 5));
  paths.record(b, c, right);
  expect(paths.dominated(a, right, "clause-sign", true)).toBe(true);
  expect(paths.dominated(part(0, 1), right, "clause-sign", true)).toBe(false);
});
