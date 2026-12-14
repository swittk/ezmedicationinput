import "../src/index";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { conditionLexicalRule } from "../src/hpsg/rules/condition-rules";
import { connectorLexicalRule, doseLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import type { HpsgNativeRankSource, HpsgSign } from "../src/hpsg/signature";

const ranking = UTTERANCE_RULE.restricted!.ranking!;

function required<T>(value: T | undefined | null, stage: string): T {
  if (value === undefined || value === null) throw new Error("Expected actual original " + stage);
  return value;
}

function contextFor(source: string): HpsgClauseContext {
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    options: { locale: "en" }, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  return context;
}

function at(context: HpsgClauseContext, word: string, from = 0): number {
  const index = context.tokens.findIndex((token, index) => index >= from && token.original === word);
  if (index < 0) throw new Error("Missing original token " + word);
  return index;
}

function conjunction(context: HpsgClauseContext): HpsgSign {
  return required(connectorLexicalRule().match(context, at(context, "and"))
    .find(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction"), "AND");
}

function amount(context: HpsgClauseContext, start: number, end: number): HpsgSign {
  return required(doseLexicalRule().match(context, start)
    .find(sign => sign.span.end === end && !!sign.synsem.head.dose?.unit), "Amount");
}

function guard(context: HpsgClauseContext): HpsgSign {
  return required(conditionLexicalRule().match(context, at(context, "if"))
    .find(sign => !!sign.synsem.valence.instructionCondition?.clinicalCondition), "clinical guard");
}

function head(context: HpsgClauseContext, relation: "before" | "after"): HpsgSign {
  return required(eventConstituentLexicalRule().match(context, at(context, relation))
    .find(sign => sign.synsem.cont.eventSyntax?.kind === "head" &&
      sign.synsem.cont.eventSyntax.heads.some(value => value.relation === relation)), relation + " Event head");
}

// Each source is an actual registered lexical Sign. Only the original array's
// slots are instrumented: after the provider fold, even a single prefix read
// fails, while exact publication still receives its actual previous/next Sign.
function inventory(initial: readonly HpsgSign[]) {
  const signs: HpsgSign[] = [];
  let sealed = false, reads = 0;
  for (let i = 0; i < initial.length; i++) {
    const sign = initial[i];
    Object.defineProperty(signs, i, { enumerable: true, configurable: true, get() {
      reads++;
      if (sealed) throw new Error("Retired native rank prefix was reread");
      return sign;
    } });
  }
  return { signs, seal() { sealed = true; reads = 0; }, get reads() { return reads; } };
}

function capture(context: HpsgClauseContext, signs: readonly HpsgSign[]) {
  let source: HpsgNativeRankSource | undefined;
  const bound = ranking.memberFeatures(context, signs, (_unchanged, retained) => { source = retained; });
  return { bound, source };
}

it("updates the original GENERAL rank reduction from exact head, replacement and connector publications", () => {
  const context = contextFor("1 tablet and 2 tablets; if BP > 160 call the clinic before 10:00 after 12:00");
  const and = conjunction(context), first = amount(context, 0, at(context, "and"));
  const second = amount(context, at(context, "2"), at(context, ";"));
  const condition = guard(context), before = head(context, "before"), after = head(context, "after");
  const original = inventory([and, first, condition]);
  const retained = capture(context, original.signs);
  expect(retained.bound).toBe(12);
  const source = required(retained.source, "GENERAL native rank owner");
  original.seal();
  source.publish(undefined, before);
  expect(source.bound).toBeUndefined();
  source.publish(undefined, after);
  source.publish(before, second);
  expect(source.bound).toBeUndefined();
  source.publish(after, undefined);
  expect(source.bound).toBe(12);
  source.publish(and, undefined);
  expect(source.bound).toBeUndefined();
  source.publish(undefined, and);
  expect(source.bound).toBe(12);
  expect(original.reads).toBe(0);
});

it("rejects loss of the actual finite-mode counterexample and keeps genuine clock certificates distinct", () => {
  const context = contextFor("1 tablet and 2 tablets; if BP > 160 call the clinic before 10:00");
  const condition = guard(context), before = head(context, "before");
  const original = inventory([conjunction(context), amount(context, 0, at(context, "and")), condition]);
  const retained = capture(context, original.signs);
  expect(retained.bound).toBe(12);
  const source = required(retained.source, "GENERAL native rank owner");
  original.seal();
  source.publish(undefined, before);
  expect(source.bound).toBeUndefined();
  expect(() => source.publish(condition, undefined))
    .toThrow("Missing original Utterance finite-mode counterexample after rank publication");
  // The refused event has not half-mutated the original proof.
  source.publish(before, undefined);
  expect(source.bound).toBe(12);
  expect(original.reads).toBe(0);

  const clocks = contextFor("Take 1 tablet and 2 tablets; before breakfast");
  const method = required(methodLexicalRule().match(clocks, 0)
    .find(sign => sign.span.end === 1 && !!sign.synsem.valence.instructionActions?.length), "Method/Action");
  const clockRank = capture(clocks, [conjunction(clocks), method]);
  expect(clockRank.bound).toBe(6);
  expect(clockRank.source).toBeUndefined();
});
