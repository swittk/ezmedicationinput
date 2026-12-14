import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import { connectorLexicalRule, doseLexicalRule } from "../src/hpsg/rules/core-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { combineSigns } from "../src/hpsg/unification";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgMotherAcceptance } from "../src/hpsg/signature";

const rule = "hpsg.phrase.unify-adjacent";

for (const [prefix, word] of [["1 tablet", "then"], ["ล้างมือ", "แล้ว"], ["rinse mouth", ","]]) {
  for (const deferred of [true, false]) {
    it(`keeps the selected ${word} witness on ${prefix} (deferred ${deferred})`, () => {
      const source = `${prefix} ${word} rinse mouth`;
      const tokens = tokenize(source);
      const context: HpsgClauseContext = {
        state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
        limit: tokens.length, dateSpans: [], clinicalCache: {},
        deps: { sourceText: (start: number, end: number) => source.slice(start, end),
          sourceTokens: tokens } as HpsgClauseContext["deps"]
      };
      const index = tokens.findIndex(t => t.sourceStart === prefix.length + 1);
      const left = prefix === "1 tablet"
        ? doseLexicalRule().match(context, 0).find(s => s.span.end === index)!
        : parseHpsgClause({ ...context, limit: index })!;
      function connector() {
        return connectorLexicalRule().match({ ...context, clinicalCache: {} }, index)
          .find(s => s.synsem.cont.instructionRelationMarkers?.length)!;
      }
      const first = connector(), next = connector();
      const replacement = { ...next, score: next.score + 1 };
      const original = first.synsem.cont.instructionRelationMarkers![0];
      const renewed = next.synsem.cont.instructionRelationMarkers![0];
      expect(renewed).toEqual(original);
      expect(renewed).not.toBe(original);
      expect(renewed.sourceRange).not.toBe(original.sourceRange);
      const live = nativeUnificationContext({ ...context.deps });
      const observed: unknown[] = [];
      const observe: HpsgMotherAcceptance = (_type, _start, _end, meaning, _count, _score, _size, view) => {
        const { cont } = view ? view.materialize(meaning) : meaning;
        observed.push(cont.instructionRelationMarkers?.[0] ?? cont.instructionRelations?.[0].sourceRange);
        return true;
      };
      const accept = deferred ? Object.assign(observe, { nativeInstructionRelations: true as const }) : observe;
      const open = [first, replacement, first].map(sign => combineSigns(left, sign, live, rule, accept)!);
      for (const [i, marker] of [original, renewed, original].entries()) {
        expect(observed[i]).toBe(marker);
        expect(open[i].synsem.cont.instructionRelationMarkers![0]).toBe(marker);
      }
      expect(open[1].score).toBe(open[0].score + 1);
      if (word === ",") return;
      const rest = proceduralActionLexicalRule().match(context, index + 1).find(s => s.span.end === tokens.length)!;
      const closed = open.map(sign => combineSigns(sign, rest, live, rule, accept)!);
      for (const [i, marker] of [original, renewed, original].entries()) {
        expect(observed[i + open.length]).toBe(marker.sourceRange);
        expect(closed[i].synsem.cont.instructionRelations![0].sourceRange).toBe(marker.sourceRange);
      }
    });
  }
}
