import { memberSigns } from "../src/hpsg/utterance-model";
import { equalSynsemMeaning } from "../src/hpsg/native-relation-admission";
import { compileDaughterPlan, DaughterRelationIndex } from "../src/hpsg/daughter-relation";
import { expect, it } from "vitest";
import { constraintForest, type ForestDeductions } from "../src/hpsg/constraint-forest";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";
import { terminalDelimiter, utterancePhraseRule } from "../src/hpsg/utterance";

it("does not multiply irrelevant structural evidence on the real Utterance production", () => {
  const source = "Take 1 tablet in the morning.";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const left = parseHpsgClause({ ...context, limit: tokens.length - 1 });
  const right = connectorLexicalRule().match(context, tokens.length - 1).find(terminalDelimiter);
  if (!left || !right) throw new Error("Expected the actual measured and terminal daughters");
  const rule = utterancePhraseRule();
  const witness = rule.combine(context, left, right);
  expect(witness?.span.end).toBe(tokens.length);
  const live = rule.restricted?.liveAdmits;
  expect(live).toBeDefined();
  nativeUnificationContext(context.deps);

  function alternative(sign: HpsgSign, i: number, position: number): HpsgSign {
    const evidence = sign.evidence.slice();
    evidence.splice(position,0,{ rule: "test.proof.step." + i, tokenIndices: sign.consumedTokenIndices });
    return { ...sign, evidence };
  }
  // The terminal extends the final member itself. Its current evidence
  // must survive on that private owner as well as on the outer phrase.
  const retained: ForestDeductions<HpsgClauseContext> = new Map();
  const pairs = [[alternative(left, 1, 0), alternative(right, 2, 0)],
    [alternative(left, 3, 0), alternative(right, 4, 0)]];
  for (const pass of [0, 1, 0]) {
    const terms = pairs[pass];
    const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
    for (let index = 0; index < terms.length; index++) {
      const event = { kind: "lexical" as const, index };
      orders.set(terms[index], { first: event, created: event });
    }
    const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      terms, tokens.length, () => 0, orders, true, undefined, undefined, undefined, undefined, retained);
    forest.all();
    expect(forest.output).toHaveLength(1);
    const output = forest.output[0], body = output.synsem.cont.utterance!;
    const owner = memberSigns.get(body.members[body.members.length - 1])!;
    for (const result of [output, owner]) {
      expect(result.evidence.filter(x => x.rule.startsWith("test.proof.step.")))
        .toEqual(terms.map(x => x.evidence[0]));
    }
  }
  for (const position of [1,0]) {
    for (const width of [1,2,4,8,16,32]) {
      const index = new DaughterRelationIndex<{sign:HpsgSign}>(compileDaughterPlan(rule, context));
      const a=Array.from({length:width},(_,i)=>({sign:alternative(left,i,position)}));
      const b=Array.from({length:width},(_,i)=>({sign:alternative(right,i,position)}));
      let visits=0;
      const ls=index.operands(a,true), rs=index.operands(b,false);
      for(const e of ls) index.select(e.sign,false,b,group=>{ visits += group.length; });
      expect(ls).toHaveLength(1);
      expect(rs).toHaveLength(1);
      expect(visits).toBe(1);
      const terms=a.concat(b).map(e=>e.sign);
      const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
      for (const [index, term] of terms.entries()) {
        const event = { kind: "lexical" as const, index };
        orders.set(term, { first: event, created: event });
      }
      if (width<=8) {
        const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
          terms, tokens.length, () => 0, orders, true, undefined, undefined, undefined, undefined, new Map());
        forest.all();
        expect(forest.stats.constructivePairs).toBe(1);
        expect(forest.output).toHaveLength(1);
        expect(equalSynsemMeaning(forest.output[0].synsem,witness!.synsem)).toBe(true);
        expect(forest.output[0].score).toBe(witness!.score);
      }
    }
  }
});
