import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceArgumentRole, AdviceForce } from "../src/types";
import type { HpsgSign, HpsgSynsem } from "../src/hpsg/signature";
import { lexicalSign } from "../src/hpsg/signature";
import type { HpsgConditionInput } from "../src/hpsg/condition-input";
import { JoinedCoverage, JoinedVector, nativeSourceIdentity } from "../src/hpsg/source-history";
import { coversConditionTarget, nonlocalConditionTarget, selectedFinalArgumentPeriod } from "../src/hpsg/condition-source";

function joinedInput(sign: HpsgSign, split: number) {
  const tokens = new JoinedVector(sign.tokens.slice(0, split), sign.tokens.slice(split));
  const coverage = new JoinedCoverage(sign.consumedTokenIndices.slice(0, split), sign.consumedTokenIndices.slice(split));
  const input: HpsgConditionInput = {
    type: sign.type, span: sign.span, synsem: sign.synsem, tokens, coverage,
    choiceClockStops: sign.choiceClockStops, selectedScheduleDaughters: sign.selectedScheduleDaughters
  };
  return { input, tokens, coverage };
}

function source(text: string, synsem: HpsgSynsem): HpsgSign {
  return lexicalSign({ type: "instruction-sign", rule: "condition-source", tokens: tokenize(text), synsem });
}

it("retains exact amount and clock ownership across native token-vector boundaries", () => {
  const text = "take 5 mL. daily", tokens = tokenize(text);
  const dot = tokens.findIndex(token => token.original === ".");
  const end = tokens[dot].sourceEnd, last = tokens[tokens.length - 1].sourceEnd;
  for (const unit of ["mL", "mg"]) for (const actionEnd of [end, last]) {
    const sign = source(text, { head: {}, cont: {}, valence: { instructionActions: [{
      force: AdviceForce.Sequence, predicate: { lemma: "take" }, sourceText: "take 5 mL.",
      span: { start: 0, end: actionEnd }, args: [{
        role: AdviceArgumentRole.Amount, text: "5 mL.", quantity: { unit },
        span: { start: tokens[1].sourceStart, end }
      }]
    }] } });
    for (let split = 1; split < tokens.length; split++) {
      const { input, tokens: joined, coverage } = joinedInput(sign, split);
      expect(nativeSourceIdentity(input)).toBe(input);
      expect(nonlocalConditionTarget(input)).toBe(unit !== "mL");
      expect(nonlocalConditionTarget(input, last, false)).toBe(unit !== "mL" || actionEnd === end);
      expect(selectedFinalArgumentPeriod(input)).toBe(false);
      expect(nonlocalConditionTarget(input)).toBe(nonlocalConditionTarget(sign));
      expect(joined.values).toBeUndefined();
      expect(coverage.values).toBeUndefined();
    }
  }

  const clockText = "take 08:00 น. daily", clockTokens = tokenize(clockText);
  const period = clockTokens.findIndex(token => token.original === ".");
  const range = { start: clockTokens[1].sourceStart, end: clockTokens[period].sourceEnd };
  for (const kind of ["none", "clock", "choice", "calendar"] as const) {
    const sign = source(clockText, {
      head: kind === "calendar" ? { schedule: { unresolvedCalendar: range, sourceRanges: [range] } } : {},
      cont: {}, valence: kind === "clock" ? { temporal: { clocks: [{ sourceRange: range, values: ["08:00:00"] }] } } : {}
    });
    if (kind === "choice") sign.choiceClockStops = [{ sourceRange: range, values: ["08:00:00"] }];
    for (let split = 1; split < clockTokens.length; split++) {
      const { input, tokens: joined, coverage } = joinedInput(sign, split);
      expect(nonlocalConditionTarget(input)).toBe(kind === "none");
      expect(nonlocalConditionTarget(input)).toBe(nonlocalConditionTarget(sign));
      expect(joined.values).toBeUndefined();
      expect(coverage.values).toBeUndefined();
    }
  }
});

it("requires complete lexical interval coverage while preserving punctuation and source boundaries", () => {
  const sign = source("take; daily.", { head: {}, cont: {}, valence: {} });
  const lexical = sign.tokens.filter(token => !/^[,;.!?:]$/u.test(token.original));
  expect(lexical).toHaveLength(2);
  const first = { start: lexical[0].sourceStart, end: lexical[0].sourceEnd };
  const last = { start: lexical[1].sourceStart, end: lexical[1].sourceEnd };
  for (let split = 1; split < sign.tokens.length; split++) {
    const { input, tokens, coverage } = joinedInput(sign, split);
    expect(coversConditionTarget(input.tokens, [last, first])).toBe(true);
    expect(coversConditionTarget(input.tokens, [first])).toBe(false);
    expect(coversConditionTarget(input.tokens, [last, { start: first.start + 1, end: first.end }])).toBe(false);
    expect(coversConditionTarget(input.tokens, [{ start: first.start, end: last.end }])).toBe(true);
    expect(tokens.values).toBeUndefined();
    expect(coverage.values).toBeUndefined();
  }
});
