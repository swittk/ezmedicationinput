import { expect, it } from "vitest";
import "../src/index";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { connectorLexicalRule, doseLexicalRule } from "../src/hpsg/rules/core-rules";
import { UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { constraintForest, type ConstraintPairAdmission } from "../src/hpsg/constraint-forest";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";

const scalarText = "1 tablet and 2 tablets and 3 tablets and 4 tablets";
function required<T>(value: T | null | undefined, stage: string): T {
  if (value === null || value === undefined) throw new TypeError("Missing actual " + stage);
  return value;
}
function scalarContext(source: string): HpsgClauseContext {
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    options: { locale: "en" }, limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  return context;
}
function scalarInputs(context: HpsgClauseContext, end: number) {
  const amounts: HpsgSign[] = [], markers: HpsgSign[] = [], native: HpsgSign[] = [];
  let start = 0;
  while (start < end) {
    let amount: HpsgSign | undefined;
    for (const candidate of doseLexicalRule().match(context, start)) {
      if (candidate.synsem.head.dose?.unit && candidate.span.end <= end &&
        (!amount || candidate.span.end < amount.span.end)) amount = candidate;
    }
    const selected = required(amount, "lexical scalar Amount");
    amounts.push(selected); native.push(selected); start = selected.span.end;
    if (start < end) {
      const marker = required(connectorLexicalRule().match(context, start)
        .find(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction"), "lexical scalar AND");
      markers.push(marker); native.push(marker); start = marker.span.end;
    }
  }
  expect(start).toBe(end);
  expect(amounts).toHaveLength(4);
  expect(markers).toHaveLength(3);
  return { amounts, markers, native };
}
function originalForest(context: HpsgClauseContext, native: HpsgSign[]) {
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let i = 0; i < native.length; i++) {
    const order = { kind: "lexical" as const, index: i };
    orders.set(native[i], { created: order, first: order });
  }
  const attempts: { left: HpsgSign; right: HpsgSign }[] = [];
  const observe: ConstraintPairAdmission<HpsgClauseContext> = (_rule, left, right) => {
    attempts.push({ left, right }); return true;
  };
  const rules = [UTTERANCE_RULE];
  const forest = constraintForest(context, { lexicalRules: [], phraseRules: rules },
    new Set(rules), native, context.limit, () => 0, orders, true,
    undefined, undefined, undefined, undefined, undefined, observe);
  return { forest, attempts };
}
function assertOriginalAmounts(sign: HpsgSign, amounts: readonly HpsgSign[]) {
  const value = required(sign.synsem.cont.utterance, "native scalar members");
  expect(value.pending).toBeUndefined();
  expect(value.members).toHaveLength(amounts.length);
  expect(value.links).toHaveLength(amounts.length - 1);
  for (let i = 0; i < amounts.length; i++) {
    expect(value.members[i].synsem).toBe(amounts[i].synsem);
    expect(value.members[i].synsem.head.dose).toBe(amounts[i].synsem.head.dose);
  }
}

it("delivers actual scalar coordination through own-output Work while its receiving projection remains unknown", () => {
  const context = scalarContext(scalarText), input = scalarInputs(context, context.limit);
  const { forest } = originalForest(context, input.native);
  const output: HpsgSign[] = [];
  forest.selectComplete(sign => output.push(sign), () => false);
  const scalars = output.filter(sign => sign.span.start === 0 && sign.span.end === context.limit &&
    !sign.synsem.cont.utterance?.pending && sign.synsem.cont.utterance?.members.length === input.amounts.length);
  expect(scalars.length).toBeGreaterThan(0);
  const query = required(UTTERANCE_RULE.currentQuery?.(context), "registered current query");
  const receiver = required(UTTERANCE_RULE.restricted, "registered producing operation");
  for (const sign of scalars) {
    assertOriginalAmounts(sign, input.amounts);
    const current = required(query.native(sign), "actual scalar current");
    const active = required(receiver.classify(context, sign, 100), "native scalar observation");
    expect(query.project(receiver, active, required(query.classify(current), "scalar current interface"),
      sign.span.start, sign.span.end)).toBeNull();
  }
});

it("excludes the actual coordinated scalar receiver before native execution and preserves its raw source readings", () => {
  const f = nativeIndependentOwnerReadings(true, true, false, scalarText);
  const sequence = required(f.sequence, "original sequence marker");
  const input = scalarInputs(f.context, sequence.span.start);

  // Reuse one original native association from the approved V11 witness as
  // the oracle. The forest below starts with the actual lexical Amounts and
  // ANDs, so it must transport their current values through real Work.
  let scalar = input.amounts[0];
  for (let i = 1; i < input.amounts.length; i++) {
    const marked = required(UTTERANCE_RULE.combine(f.context, input.markers[i - 1], input.amounts[i]), "native marked scalar");
    scalar = required(UTTERANCE_RULE.combine(f.context, scalar, marked), "native scalar coordination");
  }
  assertOriginalAmounts(scalar, input.amounts);
  for (const arm of f.arms) {
    const pending = required(UTTERANCE_RULE.combine(f.context, sequence, arm.root), "native pending Site source");
    expect(UTTERANCE_RULE.combine(f.context, scalar, pending)).toBeUndefined();
  }

  const native = input.native.concat([sequence], f.arms.map(arm => arm.root));
  const { forest, attempts } = originalForest(f.context, native);
  forest.selectComplete(() => undefined, () => false);
  const targeted = attempts.filter(attempt => attempt.left.span.start === 0 &&
    attempt.left.span.end === sequence.span.start && attempt.right.span.start === sequence.span.start &&
    attempt.right.span.end === f.tokens.length && Boolean(attempt.right.synsem.cont.utterance?.pending));
  const detail = targeted.map(attempt => ({
    left: attempt.left.span, right: attempt.right.span,
    quantities: attempt.left.synsem.cont.utterance?.members.map(member => member.synsem.head.dose?.value)
  }));
  expect(detail, JSON.stringify({ stats: forest.stats })).toEqual([]);

  // A separate raw request retains positive scalar fragments and both
  // exact original Site readings; it does not inherit the first scope.
  forest.all();
  const output = forest.output;
  const scalars = output.filter(sign => sign.span.start === 0 && sign.span.end === sequence.span.start &&
    !sign.synsem.cont.utterance?.pending && sign.synsem.cont.utterance?.members.length === input.amounts.length);
  expect(scalars.length).toBeGreaterThan(0);
  for (const sign of scalars) assertOriginalAmounts(sign, input.amounts);
  for (const arm of f.arms) {
    const pending = required(output.find(sign => sign.span.start === sequence.span.start &&
      sign.span.end === f.tokens.length && Boolean(sign.synsem.cont.utterance?.pending) &&
      sign.fs.features.RIGHT_DTR === arm.root.fs), "delivered original pending Site reading");
    expect(pending.fs.features.LEFT_DTR).toBe(sequence.fs);
    const member = pending.synsem.cont.utterance!.members[0];
    expect(member.synsem).toBe(arm.root.synsem);
    expect(member.synsem.valence.site).toBe(arm.root.synsem.valence.site);
  }
});
