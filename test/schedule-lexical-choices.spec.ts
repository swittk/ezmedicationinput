import { expect, it } from "vitest";
import { ScheduleConstituents } from "../src/hpsg/schedule-constituents";
import { emptySynsem, lexicalSign, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

const tokens = tokenize("clock ".repeat(32));

function position(start: number, end: number, score = 1): HpsgSign {
  const synsem = emptySynsem();
  synsem.head.schedule = { timeOfDay: ["09:00:00"] };
  return lexicalSign({ type: "schedule-sign", rule: "time", tokens: tokens.slice(start, end), synsem, score });
}

it("matches a rebracketing only for the same lexical edges and a non-improving rank", () => {
  for (const n of [3, 4, 7, 8, 16, 31, 32]) {
    const accept = Object.assign(() => true, {
      improvesKnown(_type: unknown, _value: unknown, _count: number, score: number,
        _evidence: number, prior: HpsgSign) { return score > prior.score; }
    });
    const paths = new ScheduleConstituents(accept, n);
    function merge(left: HpsgSign, right: HpsgSign, score = left.score + right.score + 1) {
      const mother = position(left.span.start, right.span.end, score);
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
    const improved = merge(other[1], other[2], 5);
    expect(paths.dominated(other[0], improved, "clause-sign")).toBe(false);
  }
});
