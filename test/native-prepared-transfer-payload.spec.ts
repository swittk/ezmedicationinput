import "../src/index";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { connectorLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { preparedTransferConstraint, preparedConjunctionConstraint, composePreparedTransferConstraint } from "../src/hpsg/guarded-directive-domains";
import { nativeMarkerSource, nativePreparedTransferSource, markedPreparedTransferSource,
  preparedAdministrationSource, materializePreparedTransferSource } from "../src/hpsg/unification";
import { compareDerivation } from "../src/hpsg/chart";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { evidenceLength } from "../src/hpsg/evidence-history";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure } from "../src/hpsg/type-system";
import { JoinedVector } from "../src/hpsg/source-history";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";

function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error("Missing actual " + label);
  return value;
}

function expectNativeResult(selected: HpsgSign, original: HpsgSign) {
  for (const key of ["type", "span", "tokens", "synsem", "construction", "consumedTokenIndices",
    "selectedScheduleDaughters", "siteTokenIndices", "warnings", "score"] as const)
    expect(selected[key], key).toStrictEqual(original[key]);
  expect(selected.evidence).toStrictEqual(original.evidence);
  expect(selected.synsem.head.dose!.actionBinding!.frame).toBe(original.synsem.head.dose!.actionBinding!.frame);
  expect(selected.synsem.head.dose!.actionBinding!.argument).toBe(original.synsem.head.dose!.actionBinding!.argument);
  expect(selected.synsem.head.dose!.actionBinding!.administration).toBe(original.synsem.head.dose!.actionBinding!.administration);
  const a = selected.synsem.valence.instructionActions!, b = original.synsem.valence.instructionActions!;
  for (let i = 0; i < a.length; i++) expect(a[i]).toBe(b[i]);
  expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
}

function preservesPreparedTransfer(source: string, locale: "en" | "th", throughFactory = false) {
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), options: { locale },
    limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  const preparations = proceduralActionLexicalRule().match(context, 0);
  let preparation: HpsgSign | undefined;
  for (const sign of preparations) if (preparedTransferConstraint(sign)?.stage === "preparation") preparation = sign;
  expect(preparation, JSON.stringify(preparations.map(s => ({ type:s.type, span:s.span,
    head:Object.keys(s.synsem.head), valence:Object.keys(s.synsem.valence), cont:Object.keys(s.synsem.cont) })))).toBeDefined();
  const actualPreparation = required(preparation, "measured preparation");
  const marker = required(connectorLexicalRule().match(context, actualPreparation.span.end)
    .find(sign => preparedConjunctionConstraint(sign)), "conjunction");
  const recipient = required(methodLexicalRule().match(context, marker.span.end)
    .find(sign => preparedTransferConstraint(sign)?.stage === "recipient"), "recipient Method");
  const a = required(preparedTransferConstraint(actualPreparation), "preparation interface");
  const m = required(preparedConjunctionConstraint(marker), "marker interface");
  const b = required(preparedTransferConstraint(recipient), "recipient interface");
  const production = UNIFY_ADJACENT.restricted!;
  expect(production.classify(context, actualPreparation, 0)).toEqual(a);
  expect(production.classify(context, marker, 1)).toEqual(m);
  expect(production.classify(context, recipient, 2)).toEqual(b);
  const markedState = required(composePreparedTransferConstraint(a, m), "marked interface");
  const consumedState = required(composePreparedTransferConstraint(markedState, b), "consumed interface");
  expect(production.compose(context, a, m, actualPreparation.span.start, marker.span.start, marker.span.end)).toEqual(markedState);
  expect(production.compose(context, markedState, b, actualPreparation.span.start, recipient.span.start, recipient.span.end)).toEqual(consumedState);
  expect(production.daughterRoles!(a).left & production.daughterRoles!(m).right).not.toBe(0);
  expect(production.daughterRoles!(markedState).left & production.daughterRoles!(b).right).not.toBe(0);
  const payload = throughFactory ? production.nativePayload!(context, undefined, []) : undefined;
  const first = payload ? required(payload.native(actualPreparation), "factory preparation")
    : nativePreparedTransferSource(actualPreparation, a, "preparation");
  const last = payload ? required(payload.native(recipient), "factory recipient")
    : nativePreparedTransferSource(recipient, b, "recipient");
  const markerSource = payload ? required(payload.native(marker), "factory conjunction") : nativeMarkerSource(marker, m);
  if (!("kind" in first) || first.kind !== "prepared-transfer" || first.stage !== "preparation" ||
      !("kind" in last) || last.kind !== "prepared-transfer" || last.stage !== "recipient" ||
      !("kind" in markerSource) || markerSource.kind !== "marker") throw new Error("Wrong actual native leaf kind");
  const marked = required(payload
    ? payload.compose(markedState, first, markerSource, first.span.start, markerSource.span.start, markerSource.span.end)
    : markedPreparedTransferSource(markedState, first, markerSource, context.deps), "native preparation marker");
  if (!("kind" in marked) || marked.kind !== "prepared-transfer" || marked.stage !== "marked")
    throw new Error("Wrong actual marked source kind");
  expect(marked.sign).toBeUndefined();
  expect(marked.tokens).toBeInstanceOf(JoinedVector);
  const consumed = required(payload
    ? payload.compose(consumedState, marked, last, marked.span.start, last.span.start, last.span.end)
    : preparedAdministrationSource(consumedState, marked, last, context.deps), "native prepared recipient");
  if (!("kind" in consumed) || consumed.kind !== "prepared-transfer" || consumed.stage !== "administration")
    throw new Error("Wrong actual administration source kind");
  expect(marked.sign).toBeUndefined();
  expect(consumed.sign).toBeUndefined();
  expect(consumed.tokens).toBeInstanceOf(JoinedVector);
  const originalMarked = required(UNIFY_ADJACENT.combine(context, actualPreparation, marker),
    "original marked native constructor");
  const originalConsumed = required(UNIFY_ADJACENT.combine(context, originalMarked, recipient),
    "original consuming native constructor");
  const selectedMarked = materializePreparedTransferSource(marked), selectedConsumed = materializePreparedTransferSource(consumed);
  expectNativeResult(selectedMarked, originalMarked);
  expectNativeResult(selectedConsumed, originalConsumed);
  expect(compareDerivation(selectedMarked.type, selectedMarked.synsem, selectedMarked.consumedTokenIndices.length,
    selectedMarked.score, evidenceLength(selectedMarked), originalMarked)).toBe(0);
  expect(compareDerivation(selectedConsumed.type, selectedConsumed.synsem, selectedConsumed.consumedTokenIndices.length,
    selectedConsumed.score, evidenceLength(selectedConsumed), originalConsumed)).toBe(0);
  expect(consumed.semantic.head.dose!.value).toBe(actualPreparation.synsem.head.dose!.value);
  expect(consumed.semantic.head.dose!.range).toEqual(actualPreparation.synsem.head.dose!.range);
  expect(consumed.semantic.head.dose!.unit).toBe(actualPreparation.synsem.head.dose!.unit);
  expect(consumed.semantic.head.dose!.actionBinding!.frame).toBe(actualPreparation.synsem.head.dose!.actionBinding!.frame);
  expect(consumed.semantic.head.dose!.actionBinding!.administration).toBe(recipient.synsem.valence.instructionActions![0]);
}


for (const temporal of [
  "in the morning on Monday and at 08:00 on Friday",
  "at 18:00 on Friday and in the evening on Saturday",
  "on Monday in the morning and on Friday at 08:00",
  "on Friday at 18:00 and on Saturday in the evening"
]) it("retains the actual prepared Amount and recipient before " + temporal, () => {
  preservesPreparedTransfer("Pour 2 mL into your palm and rub onto your scalp " + temporal + ".", "en");
});

for (const source of [
  "Pour 1-2 mL into your palm and rub onto your scalp in the morning.",
  "Pour 2 mL into your palm and apply to your arm at night."
]) it("retains the authored preparation and Method: " + source, () => {
  preservesPreparedTransfer(source, "en");
});

it("uses the actual Thai preparation, conjunction and recipient", () => {
  preservesPreparedTransfer("เทยา 2 มิลลิลิตรลงบนฝ่ามือ และทาที่แผลตอนเช้าวันจันทร์", "th");
});

it("runs the actual prepared producing rule and original native factory", () => {
  preservesPreparedTransfer("Pour 2 mL into your palm and rub onto your scalp on Monday in the morning.", "en", true);
});
