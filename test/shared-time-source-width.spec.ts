import { expect, it } from "vitest";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { lexicalSign, type HpsgSourceBoundProof } from "../src/hpsg/signature";
import { utterancePhraseRule } from "../src/hpsg/utterance";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame, type TextRange } from "../src/types";

it("counts overlapping shared Time only once inside each leaf and refreshes a changed inventory", () => {
  const source = "take noon dusk", tokens = tokenize(source);
  const context: HpsgClauseContext = {
    tokens, state: new ParserState(source, tokens), limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({ sourceText: (a: number, b: number) => source.slice(a, b) } as HpsgClauseContext["deps"])
  };
  const production = utterancePhraseRule().restricted!, rank = production.ranking!;
  function projected(times: TextRange[]) {
    const action: AdviceFrame = {
      predicate: { lemma: "take", semanticClass: "administration" }, force: AdviceForce.Sequence,
      span: { start: 0, end: source.length }, sourceText: source,
      args: times.map(span => ({ role: AdviceArgumentRole.Time, span, text: source.slice(span.start, span.end) }))
    };
    const head = lexicalSign({ type: "method-sign", tokens: tokens.slice(0, 1), rule: "test.action",
      synsem: { head: {}, valence: { instructionActions: [action] }, cont: {} } });
    const shared = rank.sharedSources!([head], 8);
    return (start: number, end: number, doseRanges: TextRange[] = []) => {
      const leaf = lexicalSign({ type: "word-sign", tokens: tokens.slice(start, end), rule: "test.source",
        synsem: { head: {}, valence: { temporal: { doseRanges } }, cont: {} } });
      return rank.ownedSourceBound!(production.classify(context, leaf, 0, 8, shared)!);
    };
  }
  const early = projected([{ start: 10, end: 13 }, { start: 7, end: 8 },
    { start: 6, end: 12 }, { start: 10, end: 13 }]);
  expect([early(1, 2), early(2, 3), early(1, 3)]).toEqual([3, 3, 6]);
  expect(early(1, 3, [{ start: 5, end: 7 }, { start: 12, end: 14 }])).toBe(8);
  expect(early(1, 2, [{ start: 4, end: 7 }])).toBeUndefined();
  const late = projected([{ start: 10, end: 14 }]);
  expect([late(1, 2), late(2, 3), early(1, 3)]).toEqual([0, 4, 6]);
});

it("rechecks literal Action coverage on new source and a replacement with different schedule evidence", () => {
  const source = "first second third", tokens = tokenize(source);
  const context: HpsgClauseContext = {
    tokens, state: new ParserState(source, tokens), limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({ sourceText: (a: number, b: number) => source.slice(a, b) } as HpsgClauseContext["deps"])
  };
  const word = (index: number, start: number, end: number) => lexicalSign({
    type: "word-sign", tokens: [tokens[index]], rule: "test.literal",
    synsem: { head: {}, valence: { temporal: { doseRanges: [{ start, end }] } }, cont: {} }
  });
  const family = utterancePhraseRule().restricted!.ranking!.familyOwnedSourceBound!;
  const partial = word(1, 6, 9), signs = [word(0, 0, 5), partial];
  let proof: HpsgSourceBoundProof | undefined;
  expect(family(context, signs, 7, read => { proof = read; })).toBe(8);
  const promoted = { ...partial, score: partial.score + 1 };
  expect(proof!.sameInput(partial, promoted)).toBe(true);
  const extended = { ...promoted, evidence: [...promoted.evidence,
    { rule: "test.clock", tokenIndices: [1], scheduleFields: ["timeOfDay" as const] }] };
  expect(proof!.sameInput(partial, extended)).toBe(false);
  expect(family(context, [signs[0], extended], 7)).toBe(11);
  signs.push(word(1, 1, 8));
  expect(proof!.unchanged(2)).toBe(true);
  signs.push(word(1, 8, 10));
  expect(proof!.unchanged(3)).toBe(false);
  expect(family(context, signs, 7)).toBe(9);
});
