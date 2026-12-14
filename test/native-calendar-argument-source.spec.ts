import "../src/index";
import { expect, it } from "vitest";
import { clauseProjectionDependencies, tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { timingLexicalRule, dayRangeLexicalRule } from "../src/hpsg/rules/timing-rules";
import { parseHpsgClause, UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";

function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error("Missing actual " + label);
  return value;
}

it("retains the original selected calendar argument after native weekday construction", () => {
  const text = "Skip the drops in the right eye on Mondays, then skip the drops in the right eye on Fridays.";
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  parseHpsgClause(context);
  const bounds = required(context.clinicalCache.calendarArguments, "original calendar argument publications");
  expect(bounds.size).toBeGreaterThan(0);
  const production = UNIFY_ADJACENT.restricted!;
  const declared = UNIFY_ADJACENT.daughterRelation!(context);
  const relations = [...("admits" in declared ? [declared] : declared),
    daughterAlternatives(UNIFY_ADJACENT.daughterKeys!)];
  const factory = production.nativePayload!(context, UNIFY_ADJACENT.daughterPorts(context), relations);
  let checked = 0;
  for (let at = 0; at < context.tokens.length; at++) {
    for (const head of connectorLexicalRule().match(context, at)) {
      for (const rule of [timingLexicalRule(), dayRangeLexicalRule()]) {
        for (const nominal of rule.match(context, head.span.end)) {
          if (!bounds.has(nominal.span.end)) continue;
          const ordinary = UNIFY_ADJACENT.combine(context, head, nominal);
          if (!ordinary?.synsem.valence.temporal?.constraints?.length) continue;
          const left = required(factory.native(head), "registered calendar connector source");
          const right = required(factory.native(nominal), "registered weekday source");
          const state = required(production.compose(context, required(left.producing, "connector interface"),
            required(right.producing, "weekday interface"), head.span.start, nominal.span.start, nominal.span.end),
            "original weekday producing equation");
          const source = required(factory.compose(state, left, right, head.span.start, nominal.span.start, nominal.span.end),
            "original native weekday factory");
          expect(source.sign).toBeUndefined();
          for (const relation of relations) {
            expect(factory.term!(source, relation, true)).toStrictEqual(relation.left(ordinary));
            expect(factory.term!(source, relation, false)).toStrictEqual(relation.right(ordinary));
          }
          expect(factory.materialize(source).synsem).toStrictEqual(ordinary.synsem);
          checked++;
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(0);
});
