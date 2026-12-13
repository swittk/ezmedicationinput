import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { compileDaughterPlan, DaughterRelationIndex } from "../src/hpsg/daughter-relation";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { markedAdjunctRule } from "../src/hpsg/utterance";

it("shares the native marked scope decision but separately publishes each actual ranked support", () => {
  const source = ", as needed";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const rule = markedAdjunctRule();
  const index = new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan(rule, context));
  let pair: [HpsgSign, HpsgSign] | undefined;
  for (const marker of connectorLexicalRule().match(context, 0)) {
    for (const indication of prnLexicalRule().match(context, 1)) {
      if (indication.span.end === tokens.length && rule.combine(context, marker, indication))
        pair = [marker, indication];
    }
  }
  if (!pair) throw new Error("Expected the original comma + as-needed construction");
  const [marker, a] = pair;
  const b = { ...a, score: a.score + 2 };
  const x = index.deduction(marker, a), y = index.deduction(marker, b);
  expect(x).not.toBe(y);
  expect(x.meaning).toBeDefined();
  expect(x.meaning).toBe(y.meaning);
  const first = rule.combine(context, marker, a, undefined, x);
  const second = rule.combine(context, marker, b, undefined, y);
  expect(first?.span).toEqual({ start: 0, end: tokens.length });
  expect(second?.score).toBe((first?.score ?? 0) + 2);
  expect(second?.synsem.valence.prn).toEqual(first?.synsem.valence.prn);
});
