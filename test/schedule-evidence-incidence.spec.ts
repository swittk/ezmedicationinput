import { expect, it } from "vitest";
import { clauseProjectionPresentation, parseClauseSign, tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { projectHpsgSignToState } from "../src/hpsg/projection";
import type { HpsgEvidence, HpsgScheduleFeature } from "../src/hpsg/signature";

function project(input: string, schedule: HpsgScheduleFeature, evidence: HpsgEvidence[],
  initial?: ParserState) {
  const tokens = tokenize(input);
  const state = initial ?? new ParserState(input, tokens);
  const base = parseClauseSign("daily")!;
  const sign = { ...base, tokens, evidence, consumedTokenIndices: tokens.map(t => t.index),
    synsem: { ...base.synsem, head: { schedule } } };
  const trace: string[] = [];
  projectHpsgSignToState(sign, state, tokens, {
    addDayOfWeekList() {}, addWhen() {}, markToken() {}, refreshMethodSurface() {}, setRoute() {},
    recordEvidence(_state, rule, start, end) { trace.push(rule + "/" + start + "/" + end); }
  }, clauseProjectionPresentation());
  return { clause: state.primaryClause, trace };
}

it("retains the first rule/span, exact containment and all live record calls", () => {
  const input = "red blue green gold";
  const initial = new ParserState(input, tokenize(input));
  const prior = { rule: "word", spans: [{ start: 4, end: 8, text: "blue" }] };
  initial.primaryClause.schedule!.evidence = [prior];
  const { clause, trace } = project(input, { sourceRanges: [{ start: 4, end: 14 }, { start: 0, end: 8 }] }, [
    { rule: "word", tokenIndices: [1], scheduleFields: ["frequency"] },
    { rule: "cross", tokenIndices: [0, 2] },
    { rule: "phrase", tokenIndices: [2, 1] },
    { rule: "phrase", tokenIndices: [1, 2], scheduleFields: ["frequency"] },
    { rule: "word", tokenIndices: [3] },
    { rule: "typed", tokenIndices: [3], scheduleFields: ["duration"] }
  ], initial);
  expect(clause.schedule?.evidence).toEqual([prior,
    { rule: "phrase", spans: [{ start: 4, end: 14, text: "blue green" }] },
    { rule: "typed", spans: [{ start: 15, end: 19, text: "gold" }], scheduleFields: ["duration"] }
  ]);
  expect(trace).toEqual(["word/1/1", "cross/0/2", "phrase/1/2", "phrase/1/2", "word/3/3", "typed/3/3"]);
});

it("projects provisional ranges in source order with their own overlapping evidence in proof order", () => {
  const input = "red blue green gold";
  const { clause } = project(input, { unresolvedClock: { start: 0, end: 3 },
    sourceRanges: [{ start: 4, end: 14 }, { start: 0, end: 8 }, { start: 4, end: 8 }, { start: 0, end: 8 }] },
    [2, 0, 1, 1, 3].map(i => ({ rule: "word" + i, tokenIndices: [i] })));
  expect(clause.provisionalSchedule?.evidence?.map(e => e.rule)).toEqual(["word2", "word0", "word1"]);
  expect(clause.additionalInstructions?.map(row => [row.text, row.evidence?.map(e => e.rule)])).toEqual([
    ["red blue", ["word0", "word1"]], ["blue green", ["word2", "word1"]], ["blue", ["word1"]]
  ]);
});

it.each([1, 2, 4, 8, 16, 32])("indexes %i independent source ranges once", count => {
  const input = Array.from({ length: count }, () => "red").join(" ");
  let starts = 0;
  const sourceRanges = Array.from({ length: count }, (_, i) => ({
    get start() { starts++; return i * 4; }, end: i * 4 + 3
  }));
  const { clause } = project(input, { sourceRanges }, sourceRanges.map((_, i) =>
    ({ rule: "word", tokenIndices: [i] })));
  expect(clause.schedule?.evidence?.map(e => e.spans[0].start)).toEqual(sourceRanges.map((_, i) => i * 4));
  expect(starts).toBe(count);
});
