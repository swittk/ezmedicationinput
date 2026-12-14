import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { compileDaughterPlan, DaughterRelationIndex, retireDaughter } from "../src/hpsg/daughter-relation";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { markedAdjunctRule, utterancePhraseRule } from "../src/hpsg/utterance";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { equalSynsemMeaning } from "../src/hpsg/native-relation-admission";
import { synsemFeatureStructure } from "../src/hpsg/feature-structure";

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
  // A marked input has already absorbed the delimiter. A live guard
  // reads the actual input. This PRN has no transported marker operand.
  expect(live.operands(alternatives, false)).toHaveLength(1);
  // Direct connector inputs still expose the real alias read by the guard.
  const direct = [{ sign: link }, { sign: { ...link } }];
  expect(live.operands(direct, true)).toHaveLength(2);
});

function markedSource(source: string) {
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: { sourceText: (a: number, b: number) => source.slice(a, b),
      sourceTokens: tokens } as HpsgClauseContext["deps"]
  };
  nativeUnificationContext(context.deps);
  context.state.consumed.add(tokens[0].index);
  const right = parseHpsgClause(context);
  context.state.consumed.delete(tokens[0].index);
  if (!right || right.span.start !== 1 || right.span.end !== tokens.length)
    throw new Error("Expected the actual closed right daughter");
  function connector() {
    const sign = connectorLexicalRule().match({ ...context, clinicalCache: {} }, 0)
      .find(s => s.synsem.cont.instructionRelationMarkers?.length === 1);
    if (!sign) throw new Error("Expected an actual lexical delimiter");
    return sign;
  }
  return { context, right, connector, mark: markedAdjunctRule(), phrase: utterancePhraseRule() };
}

it.each([", do not crush", ", hold on Mondays"])(
  "retains the actual future marker alias from the native marked daughter in %s", source => {
    const { context, right, connector, mark, phrase } = markedSource(source);
    for (const width of [1, 2, 4, 8, 16, 32]) {
      const rows: { sign: HpsgSign; live: boolean }[] = [];
      const markers: object[] = [];
      for (let i = 0; i < width; i++) {
        const left = connector(), marker = left.synsem.cont.instructionRelationMarkers![0];
        const sign = mark.combine(context, left, right)!;
        expect(sign?.type).toBe("utterance-adjunct-phrase");
        expect(sign.fs.features.LEFT_DTR).toBe(left.fs);
        expect(sign.fs.features.RIGHT_DTR).toBe(right.fs);
        if (source === ", do not crush")
          expect(sign.synsem.cont.clinicalAdjunct?.programBoundary).toBe(marker);
        markers.push(marker);
        rows.push({ sign, live: true });
      }
      expect(new Set(markers).size).toBe(width);
      for (const row of rows) expect(equalSynsemMeaning(rows[0].sign.synsem, row.sign.synsem)).toBe(true);
      context.clinicalCache.coveredTransfer = undefined;
      const closed = new DaughterRelationIndex<{ sign: HpsgSign; live: boolean }>(compileDaughterPlan(phrase, context));
      expect(closed.operands(rows, false)).toHaveLength(1);
      context.clinicalCache.coveredTransfer = () => false;
      const observed = new DaughterRelationIndex<{ sign: HpsgSign; live: boolean }>(compileDaughterPlan(phrase, context));
      expect(observed.operands(rows, false)).toHaveLength(width);
      if (width > 1) {
        rows[0].live = false;
        retireDaughter(rows[0]);
        expect(closed.operands(rows, false)[0]).toBe(rows[1]);
        expect(observed.operands(rows, false)).toHaveLength(width - 1);
        expect(observed.operands(rows, false)[0]).toBe(rows[1]);
      }
    }
  }
);

it("retains the originating delimiter predicate on structurally equal program boundaries", () => {
  const { context, right, connector, mark, phrase } = markedSource(", do not crush");
  const first = connector(), second = connector();
  const synsem = { ...second.synsem, cont: { ...second.synsem.cont, coordinationMarker: undefined } };
  const separator = { ...second, synsem, fs: { ...second.fs,
    features: { ...second.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
  const a = mark.combine(context, first, right)!, b = mark.combine(context, separator, right)!;
  expect(a?.synsem.cont.clinicalAdjunct?.programBoundary).toBe(first.synsem.cont.instructionRelationMarkers![0]);
  expect(b?.synsem.cont.clinicalAdjunct?.programBoundary).toBe(second.synsem.cont.instructionRelationMarkers![0]);
  expect(equalSynsemMeaning(a.synsem, b.synsem)).toBe(true);
  const index = new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan(phrase, context));
  expect(index.operands([{ sign: a }, { sign: b }], false)).toHaveLength(2);
});
