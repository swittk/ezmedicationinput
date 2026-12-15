import "../src/index";
import { expect, it } from "vitest";
import { clauseProjectionDependencies, tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { countFrequencyRule, timeOfDayRule } from "../src/hpsg/rules/timing-rules";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { UNIFY_ADJACENT, UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";
function requireActual<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Missing original native operand/equation");
  return value;
}
it("preserves the actual ordered current interface of Clock/PRN/Cadence plus AND", () => {
  const text = "Take 1 tablet once daily as needed at 08:00 and 30 minutes before or 1 hour after dinner for 1 day";
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  const production = UNIFY_ADJACENT.restricted!, receiver = UTTERANCE_RULE.restricted!;
  const current = UTTERANCE_RULE.currentQuery!(context)!;
  const rule = UNIFY_ADJACENT.daughterRelation!(context);
  const relations = [...("admits" in rule ? [rule] : rule), daughterAlternatives(UNIFY_ADJACENT.daughterKeys!)];
  const factory = production.nativePayload!(context, UNIFY_ADJACENT.daughterPorts(context), relations);
  const receiverRelations = UTTERANCE_RULE.daughterRelation!(context);
  const roles = "admits" in receiverRelations ? receiverRelations : receiverRelations[0];
  const cadence = requireActual(countFrequencyRule().match(context, 3).find(s => s.span.end === 5 && s.synsem.head.schedule?.frequency === 1));
  const need = requireActual(prnLexicalRule().match(context, 5).find(s => s.span.end === 7 && s.synsem.valence.prn?.enabled && !s.synsem.valence.instructionCondition));
  const clock = requireActual(timeOfDayRule().match(context, 7).find(s => s.span.end === 9 && s.synsem.head.schedule?.timeOfDay?.includes("08:00:00")));
  const marker = requireActual(connectorLexicalRule().match(context, 9).find(s => s.span.end === 10 && s.synsem.cont.coordinationMarker?.coordination === "conjunction"));
  function leaf(sign: typeof cadence) {
    const source = requireActual(factory.native(sign));
    const state = requireActual(source.producing);
    const value = requireActual(current.native(sign));
    return { sign, source, state, value, query: requireActual(current.classify(value)) };
  }
  function join(left: ReturnType<typeof leaf>, right: ReturnType<typeof leaf>): ReturnType<typeof leaf> {
    const { start } = left.sign.span, { start: split, end } = right.sign.span;
    const state = requireActual(production.compose(context, left.state, right.state, start, split, end));
    const query = requireActual(current.compose(production, state, left.query, right.query, start, split, end));
    const value = requireActual(current.transfer(production, state, left.value, right.value, start, split, end));
    const source = requireActual(factory.compose(state, left.source, right.source, start, split, end));
    const sign = requireActual(UNIFY_ADJACENT.combine(context, left.sign, right.sign));
    expect(current.classify(value)?.key).toBe(query.key);
    expect(source.sign).toBeUndefined();
    return { sign, source, state, value, query };
  }
  const body = join(join(leaf(cadence), leaf(need)), leaf(clock));
  const marked = join(body, leaf(marker));
  expect(marked.sign.synsem.cont.coordinationMarker).toBe(marker.synsem.cont.coordinationMarker);
  expect(marked.sign.synsem.cont.utterance?.pending).toBeUndefined();
  expect(marked.sign.synsem.head.schedule?.timeOfDay).toEqual(["08:00:00"]);
  expect(marked.sign.synsem.valence.prn?.enabled).toBe(true);
  const projected = current.project(production, marked.state, marked.query, 3, 10);
  expect(projected, "original open marked-scalar receiving observation").toBeTruthy();
  expect(receiver.daughterRoles!(projected!)).toEqual({ left: roles.left(marked.sign), right: roles.right(marked.sign) });
});
