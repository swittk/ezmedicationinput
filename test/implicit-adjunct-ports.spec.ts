import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { compileDaughterPlan, DaughterRelationIndex } from "../src/hpsg/daughter-relation";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { markedAdjunctRule, utterancePhraseRule } from "../src/hpsg/utterance";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { equalSynsemMeaning } from "../src/hpsg/native-relation-admission";

it("factors an implicit marker after the signed indication has absorbed its rank", () => {
  const source = "Take 1 tablet, as needed";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const cut = tokens.findIndex(t => t.original === ",");
  const prefix = parseHpsgClause({ ...context, limit: cut });
  if (!prefix) throw new Error("Missing measured prefix");
  nativeUnificationContext(context.deps);
  const mark = markedAdjunctRule(), phrase = utterancePhraseRule();
  const link = connectorLexicalRule().match(context, cut).find(s => s.synsem.cont.instructionRelationMarkers?.[0].implicit);
  const prn = prnLexicalRule().match(context, cut + 1).find(s => s.span.end === tokens.length);
  if (!link || !prn) throw new Error("Missing implicit delimiter or lexical PRN");
  function marked(i: number) {
    const result = mark.combine(context, { ...link!, score: link!.score + i }, { ...prn!, score: prn!.score + 32 - i });
    if (result?.type !== "utterance-adjunct-phrase") throw new Error("Missing signed indication");
    return result;
  }
  const witness = phrase.combine(context, prefix, marked(0));
  expect(witness?.span.end).toBe(tokens.length);
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const index = new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan(phrase, context));
    const rows = Array.from({ length: n }, (_, i) => ({ sign: marked(i) }));
    for (const { sign } of rows) {
      const joined = phrase.combine(context, prefix, sign)!;
      expect(equalSynsemMeaning(witness!.synsem, joined.synsem)).toBe(true);
      expect(joined.score).toBe(witness!.score);
    }
    let visits = 0;
    index.select(prefix, false, rows, group => { visits += group.length; });
    expect(visits).toBe(1);
    expect(index.operands(rows, false)).toHaveLength(1);
    const higher = { ...rows[0].sign, score: rows[0].sign.score + 1 };
    expect(index.operands([...rows, { sign: higher }], false)).toHaveLength(2);
  }
  const alternatives = [{ sign: marked(1) }, { sign: marked(2) }];
  context.clinicalCache.coveredTransfer = () => false;
  const live = new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan(phrase, context));
  expect(live.operands(alternatives, false)).toHaveLength(2);
});
