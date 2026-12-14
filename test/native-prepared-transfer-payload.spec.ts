import "../src/index";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { connectorLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { siteLexicalRule } from "../src/hpsg/rules/site-rules";
import { timingLexicalRule, dayRangeLexicalRule, timeOfDayRule, eventTimingPhraseRule } from "../src/hpsg/rules/timing-rules";
import { signTraits } from "../src/hpsg/constructions";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { preparedTransferConstraint, preparedConjunctionConstraint, composePreparedTransferConstraint, preparedScalarUnificationConstraint,
  scalarUnificationConstraint, scalarScopeReceivingRoles } from "../src/hpsg/guarded-directive-domains";
import { nativeMarkerSource, nativePreparedTransferSource, markedPreparedTransferSource,
  preparedAdministrationSource, materializePreparedTransferSource,
  materializeNativeScalarSource, type PreparedAdministrationSource, type NativeScalarSource, type NativeScalarUnificationSource } from "../src/hpsg/unification";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";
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

function registeredFactory(context: HpsgClauseContext) {
  const production = UNIFY_ADJACENT.restricted!;
  const declared = UNIFY_ADJACENT.daughterRelation!(context);
  const relations = [...("admits" in declared ? [declared] : declared),
    daughterAlternatives(UNIFY_ADJACENT.daughterKeys!)];
  const factory = production.nativePayload!(context, UNIFY_ADJACENT.daughterPorts(context), relations);
  type Source = Parameters<typeof factory.materialize>[0];
  function scalarContinuation(source: Source): source is NativeScalarUnificationSource {
    return "kind" in source && source.kind === "scalar-unification" &&
      source.producing.kind === "scalar-unification";
  }
  function receiving(source: Source, original: HpsgSign) {
    for (let index = 0; index < relations.length; index++) {
      const relation = relations[index];
      for (const left of [true, false]) {
        const read = left ? relation.left : relation.right;
        const expected = read(original), actual = factory.term!(source, relation, left);
        const label = "receiving " + (left ? "left " : "right ") + index;
        expect(actual, label).toStrictEqual(expected);
        // Some original position equations return fresh value records. Retain
        // identity where the original equation interns a term, and always
        // retain the actual posting-key identities that the join consumes.
        if (read(original) === expected) expect(actual, label + " identity").toBe(expected);
        if (relation.keys && expected !== undefined && actual !== undefined) {
          const expectedKeys: unknown[] = [], actualKeys: unknown[] = [];
          relation.keys(expected, left, key => { expectedKeys.push(key); });
          relation.keys(actual, left, key => { actualKeys.push(key); });
          expect(actualKeys.length, label + " keys").toBe(expectedKeys.length);
          for (let i = 0; i < actualKeys.length; i++) expect(actualKeys[i], label + " key " + i).toBe(expectedKeys[i]);
        }
      }
    }
  }
  function join(left: Source, right: Source, original: HpsgSign): NativeScalarUnificationSource {
    const leftI = required(left.producing, "left producing constraint");
    const rightI = required(right.producing, "right producing constraint");
    expect(production.daughterRoles!(leftI).left & production.daughterRoles!(rightI).right).not.toBe(0);
    const state = required(production.compose(context, leftI, rightI,
      left.span.start, right.span.start, right.span.end), "registered continuation equation");
    const result = required(factory.compose(state, left, right, left.span.start, right.span.start, right.span.end),
      "registered continuation factory");
    if (!scalarContinuation(result))
      throw new Error("Original factory selected a different continuation operation");
    expect(result.producing).toBe(state);
    expect(state).toEqual(scalarUnificationConstraint(original));
    expect(result.sign).toBeUndefined();
    receiving(result, original);
    return result;
  }
  return { production, factory, receiving, join };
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

function preservesPreparedTransfer(source: string, locale: "en" | "th", throughFactory = false,
  continuation?: (context: HpsgClauseContext, consumed: PreparedAdministrationSource, original: HpsgSign, registered: ReturnType<typeof registeredFactory>) => void) {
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
  const activePreparation = required(production.classify(context, actualPreparation, 0), "registered preparation interface");
  const activeMarker = required(production.classify(context, marker, 1), "registered marker interface");
  const activeRecipient = required(production.classify(context, recipient, 2), "registered recipient interface");
  // The same Method/marker may carry another real scalar reading. Check all
  // prepared facts while retaining the full registered input in composition.
  for (const [actual, prepared] of [[activePreparation, a], [activeMarker, m], [activeRecipient, b]] as const) {
    const { key, countFreeKey, ...facts } = prepared;
    expect(actual).toMatchObject(facts);
  }
  const markedState = required(composePreparedTransferConstraint(a, m), "marked interface");
  const consumedState = required(composePreparedTransferConstraint(markedState, b), "consumed interface");
  const declaredMarked = required(production.compose(context, activePreparation, activeMarker,
    actualPreparation.span.start, marker.span.start, marker.span.end), "registered marked interface");
  const declaredConsumed = required(production.compose(context, declaredMarked, activeRecipient,
    actualPreparation.span.start, recipient.span.start, recipient.span.end), "registered prepared interface");
  expect(declaredMarked).toEqual(markedState);
  expect(declaredConsumed).toEqual(consumedState);
  expect(production.daughterRoles!(a).left & production.daughterRoles!(m).right).not.toBe(0);
  expect(production.daughterRoles!(markedState).left & production.daughterRoles!(b).right).not.toBe(0);
  const registered = throughFactory ? registeredFactory(context) : undefined;
  const payload = registered?.factory;
  const first = payload ? required(payload.native(actualPreparation), "factory preparation")
    : nativePreparedTransferSource(actualPreparation, a, "preparation");
  const last = payload ? required(payload.native(recipient), "factory recipient")
    : nativePreparedTransferSource(recipient, b, "recipient");
  const markerSource = payload ? required(payload.native(marker), "factory conjunction") : nativeMarkerSource(marker, m);
  if (!("kind" in first) || first.kind !== "prepared-transfer" || first.stage !== "preparation" ||
      !("kind" in last) || last.kind !== "prepared-transfer" || last.stage !== "recipient" ||
      !("kind" in markerSource) || markerSource.kind !== "marker") throw new Error("Wrong actual native leaf kind");
  const marked = required(payload
    ? payload.compose(declaredMarked, first, markerSource, first.span.start, markerSource.span.start, markerSource.span.end)
    : markedPreparedTransferSource(markedState, first, markerSource, context.deps), "native preparation marker");
  if (!("kind" in marked) || marked.kind !== "prepared-transfer" || marked.stage !== "marked")
    throw new Error("Wrong actual marked source kind");
  expect(marked.sign).toBeUndefined();
  expect(marked.tokens).toBeInstanceOf(JoinedVector);
  const consumed = required(payload
    ? payload.compose(declaredConsumed, marked, last, marked.span.start, last.span.start, last.span.end)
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
  if (registered) {
    registered.receiving(marked, originalMarked);
    registered.receiving(consumed, originalConsumed);
  }
  if (continuation) continuation(context, consumed, originalConsumed, required(registered, "registered continuation factory"));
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


for (const text of [
  "Pour 2 mL into your palm and rub onto your scalp on Monday in the morning.",
  "Pour 1-2 mL into your palm and apply to your arm at 08:00."
]) it("continues the actual prepared owners through Site and Time: " + text, () => {
  preservesPreparedTransfer(text, "en", true, (context, consumed, originalConsumed, registered) => {
    let source: PreparedAdministrationSource | NativeScalarUnificationSource = consumed;
    let original = originalConsumed;
    let producing = required(preparedScalarUnificationConstraint(consumed.producing), "prepared scalar continuation");
    expect(producing.traits).toBe(signTraits(original));
    expect(producing.preparationBinding).toBe(true);
    expect(producing.scopeOwner).toBe(true);
    expect(scalarScopeReceivingRoles(producing).scopeTarget).toBe(false);
    expect(producing.sourceWidth).toBe(original.tokens.length);
    expect(producing).toEqual(scalarUnificationConstraint(original));
    const preparation = consumed.semantic.head.dose!.actionBinding!.frame;
    const recipient = consumed.semantic.head.dose!.actionBinding!.administration;
    const intermediate: (PreparedAdministrationSource | NativeScalarUnificationSource)[] = [];
    const rules = [siteLexicalRule(), dayRangeLexicalRule(), timingLexicalRule(), timeOfDayRule(), eventTimingPhraseRule()];
    while (source.span.end < context.tokens.length && context.tokens[source.span.end].original !== ".") {
      let next: HpsgSign | undefined, nextSource: NativeScalarSource | undefined;
      // A preposition and weekday use their original two lexical daughters.
      // Build the native source through the same scalar operation, never by
      // materializing the intermediate weekday phrase into another input Sign.
      for (const head of connectorLexicalRule().match(context, source.span.end)) {
        const headI = scalarUnificationConstraint(head);
        if (!headI) continue;
        for (const rule of [timingLexicalRule(), dayRangeLexicalRule()]) {
          for (const nominal of rule.match(context, head.span.end)) {
            const nominalI = scalarUnificationConstraint(nominal);
            if (!nominalI) continue;
            const candidate = UNIFY_ADJACENT.combine(context, head, nominal);
            if (!candidate || !scalarUnificationConstraint(candidate) ||
                !UNIFY_ADJACENT.combine(context, original, candidate)) continue;
            const left = required(registered.factory.native(head), "registered weekday marker source");
            const right = required(registered.factory.native(nominal), "registered weekday source");
            nextSource = registered.join(left, right, candidate);
            expect(nextSource.semantic).toStrictEqual(candidate.synsem);
            expect(nextSource.producing).toEqual(scalarUnificationConstraint(candidate));
            expect(nextSource.sign).toBeUndefined();
            next = candidate;
          }
        }
      }
      for (const rule of rules) {
        for (const candidate of rule.match(context, source.span.end)) {
          if (!scalarUnificationConstraint(candidate) || !UNIFY_ADJACENT.combine(context, original, candidate)) continue;
          if (!next || candidate.span.end > next.span.end) { next = candidate; nextSource = undefined; }
        }
      }
      const actual = required(next, "registered continuation at token " + source.span.end);
      const right = nextSource ?? required(registered.factory.native(actual), "registered continuation daughter");
      intermediate.push(source);
      original = required(UNIFY_ADJACENT.combine(context, original, actual), "original continuation");
      source = registered.join(source, right, original);
      producing = source.producing;
      expect(source.semantic).toStrictEqual(original.synsem);
      expect(producing).toEqual(scalarUnificationConstraint(original));
      expect(producing.preparationBinding).toBe(true);
      expect(producing.sourceWidth).toBe(original.tokens.length);
      expect(scalarScopeReceivingRoles(producing).scopeTarget).toBe(false);
      expect(source.semantic.head.dose!.actionBinding!.frame).toBe(preparation);
      expect(source.semantic.head.dose!.actionBinding!.administration).toBe(recipient);
      expect(source.semantic.valence.instructionActions).toHaveLength(2);
      expect(source.sign).toBeUndefined();
      expect(source.tokens).toBeInstanceOf(JoinedVector);
      if (nextSource?.kind === "scalar-unification") intermediate.push(nextSource);
    }
    if (source.kind !== "scalar-unification") throw new Error("No actual continuation selected");
    expect(source.semantic.valence.site!.actionOwner).toBe(recipient);
    expectNativeResult(materializeNativeScalarSource(source), original);
    for (const value of intermediate) expect(value.sign).toBeUndefined();
  });
});
