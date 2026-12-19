import { expect, it } from "vitest";
import { clauseProjectionPresentation, parseClauseSign, tokenize } from "../src/parser";
import { parseInstructionActions } from "../src";
import { ParserState } from "../src/parser-state";
import { projectHpsgSignToState } from "../src/hpsg/projection";
import type { CanonicalAdditionalInstructionExpr as Instruction } from "../src/types";

function project(rows: Instruction[], existing: Instruction[] = []) {
  const state = new ParserState("daily", tokenize("daily"));
  state.additionalInstructions = existing;
  const base = parseClauseSign("daily")!;
  const sign = { ...base, synsem: { ...base.synsem, valence: { instructions: rows } } };
  projectHpsgSignToState(sign, state, state.tokens, {
    addDayOfWeekList() {}, addWhen() {}, markToken() {}, refreshMethodSurface() {}, setRoute() {},
    recordEvidence() {}
  }, clauseProjectionPresentation());
  return state.additionalInstructions;
}

function item(rule: string, start: number, end: number, text = "same"): Instruction {
  return { text, evidence: [{ rule, lexicalCategory: "instruction", spans: [{ start, end, text }] }] };
}

it("compares only retained occurrences, respecting partial overlap, source ties and absent positions", () => {
  const existing = [item("old", 10, 12), { text: "no position" }];
  const result = project([item("a", 0, 3), item("discard", 2, 5), item("b", 3, 7),
    item("c", 10, 12, "different"), { text: "unlocated" }, item("d", 7, 10),
    { ...item("e", 0, 3), coding: { code: "other" } }, { text: "same" }], existing);
  expect(result.map(row => row.evidence?.[0].rule ?? row.text)).toEqual([
    "a", "e", "b", "d", "old", "no position", "c", "unlocated"
  ]);
});

it("distinguishes the ordered frame spans from lexical overlap across framed and provisional rows", () => {
  const frame = parseInstructionActions("Wash hands.")[0];
  const first = { ...frame, span: { start: 0, end: 1 } };
  const second = { ...frame, span: { start: 2, end: 3 } };
  const result = project([
    { ...item("ab", 0, 4), frames: [first, second] },
    { ...item("ba", 0, 4), frames: [second, first] },
    { ...item("repeat", 7, 9), frames: [first, second] },
    item("disjoint", 5, 7), item("covered", 1, 6),
    { ...item("overlap", 5, 6), frames: [first] }
  ]);
  expect(result.map(row => row.evidence?.[0].rule)).toEqual(["ab", "ba", "disjoint"]);
});

it.each([1, 2, 4, 8, 16, 32])("does not rescan %i prior spans for each reversed offer", n => {
  let reads = 0;
  const prior = Array.from({ length: n }, (_, i) => {
    const row = item("prior", 2 * i, 2 * i + 1);
    const proof = row.evidence;
    return { text: row.text, get evidence() { reads++; return proof; } };
  });
  const rows = Array.from({ length: n }, (_, i) => item("new", 2 * (n - i) - 1, 2 * (n - i)));
  const result = project(rows, prior);
  expect(reads).toBeLessThanOrEqual(3 * n);
  expect(result.map(row => row.evidence![0].spans[0].start)).toEqual(
    Array.from({ length: 2 * n }, (_, i) => i));
});
