import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import { connectorLexicalRule, doseLexicalRule } from "../src/hpsg/rules/core-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { compileDaughterPlan, DaughterRelationIndex } from "../src/hpsg/daughter-relation";
import { utterancePhraseRule } from "../src/hpsg/utterance";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";

function setup(word: string) {
  const source = "Take 1 tablet in the morning " + word + " 2 tablets and 3 tablets";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const rule = utterancePhraseRule();
  const cut = tokens.findIndex(t => t.sourceStart === source.indexOf(" " + word + " ") + 1);
  const last = tokens.findIndex(t => t.sourceStart === source.lastIndexOf("and"));
  const prefix = parseHpsgClause({ ...context, limit: cut });
  if (!prefix) throw new Error("Missing measured prefix");
  nativeUnificationContext(context.deps);
  function slot(start: number, end: number) {
    const heads = connectorLexicalRule().match(context, start);
    const amounts = doseLexicalRule().match(context, start + 1);
    for (const head of heads) for (const amount of amounts) {
      if (amount.span.end !== end) continue;
      const sign = rule.combine(context, head, amount);
      if (sign?.synsem.cont.utterance?.pending) return { head, amount };
    }
    throw new Error("Missing measured constituent");
  }
  const first = slot(cut, last), second = slot(last, tokens.length);
  function mark({ head, amount }: typeof first, changed = false) {
    const daughter = changed ? { ...head, warnings: ["review"] } : { ...head };
    return rule.combine(context, daughter, amount)!;
  }
  const index = () => new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan(rule, context));
  return { context, rule, prefix, first, second, mark, index };
}

it("factors equivalent completed and pending coordination witnesses on both sides", () => {
  const { context, rule, prefix, first, second, mark, index } = setup("and");
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const a = Array.from({ length: n }, () => ({ sign: rule.combine(context, prefix, mark(first))! }));
    const b = Array.from({ length: n }, () => ({ sign: mark(second) }));
    expect(a[0].sign.synsem.cont.utterance!.links[0].kind).toBe("coordination");
    expect(b[0].sign.synsem.cont.utterance!.pending!.kind).toBe("coordination");
    expect(rule.combine(context, a[0].sign, b[0].sign)?.span.end).toBe(context.limit);
    const rows = index();
    let ordinary = 0, inverse = 0;
    for (const entry of rows.operands(a, true))
      rows.select(entry.sign, false, b, group => { ordinary += group.length; });
    for (const entry of rows.operands(b, false))
      rows.select(entry.sign, true, a, group => { inverse += group.length; });
    expect([ordinary, inverse]).toEqual([1, 1]);
  }
});

it("retains the explicit sequence identity and the actual live marker watch", () => {
  const { context, mark, first, second, index } = setup("then");
  const sequence = [{ sign: mark(first) }, { sign: mark(first) }];
  expect(sequence[0].sign.synsem.cont.utterance!.pending!.kind).toBe("sequence");
  expect(index().operands(sequence, false)).toHaveLength(2);
  const copies = [{ sign: mark(second) }, { sign: mark(second) }];
  expect(index().operands(copies, false)).toHaveLength(1);
  expect(index().operands([copies[0], { sign: mark(second, true) }], false)).toHaveLength(2);
  context.clinicalCache.coveredTransfer = () => false;
  expect(index().operands(copies, false)).toHaveLength(2);
});
