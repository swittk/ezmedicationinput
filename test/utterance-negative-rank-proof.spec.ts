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
import { connectorLexicalRule, doseLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import type { HpsgSign } from "../src/hpsg/signature";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";

const ranking = UTTERANCE_RULE.restricted!.ranking!;
type SuffixProof = (from: number) => boolean;

function required(sign: HpsgSign | undefined, stage: string): HpsgSign {
  if (!sign) throw new Error("Expected actual native " + stage);
  return sign;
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

function conjunction(context: HpsgClauseContext, start: number) {
  return required(connectorLexicalRule().match(context, start)
    .find(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction"), "AND");
}

function dose(context: HpsgClauseContext, start: number) {
  return required(doseLexicalRule().match(context, start)
    .find(sign => !!sign.synsem.head.dose?.unit && sign.span.end === start + 2), "scalar Amount");
}

// Only the original inventory slots are instrumented. Every value comes from
// the registered lexical/native rules, and the production is not replaced.
function observedInventory(initial: readonly HpsgSign[]) {
  const signs: HpsgSign[] = [], reads: number[] = [];
  function append(...values: HpsgSign[]) {
    for (const sign of values) {
      const index = signs.length;
      Object.defineProperty(signs, index, { enumerable: true, configurable: true,
        get() { reads.push(index); return sign; } });
    }
  }
  append(...initial);
  return { signs, reads, append };
}

function capture(context: HpsgClauseContext, signs: readonly HpsgSign[]) {
  let unchanged: SuffixProof | undefined;
  const bound = ranking.memberFeatures(context, signs, proof => { unchanged = proof; });
  expect(unchanged).toBeTypeOf("function");
  return { bound, unchanged: unchanged! };
}

it("checks only new native sources before a missing Utterance connector arrives", () => {
  const context = contextFor("1 tablet and 2 tablets and 3 tablets");
  const first = dose(context, 0), second = dose(context, 3), and = conjunction(context, 2);
  const inventory = observedInventory([first]), proof = capture(context, inventory.signs);
  expect(proof.bound).toBeUndefined();
  inventory.reads.length = 0;
  inventory.append(second);
  expect(proof.unchanged(1)).toBe(true);
  expect(inventory.reads).toEqual([1]);
  inventory.reads.length = 0;
  expect(proof.unchanged(2)).toBe(true);
  expect(inventory.reads).toEqual([]);
  inventory.append(and);
  expect(proof.unchanged(2)).toBe(false);
  expect(inventory.reads).toEqual([2]);
  expect(ranking.memberFeatures(context, inventory.signs)).toBe(4);
});

it("checks only new original sources before a closed procedure gains an administration", () => {
  const f = nativeIndependentOwnerReadings(false, true, false, "1 tablet and 2 tablets;");
  f.context.clinicalCache.closedProcedureCover = true;
  const inventory = observedInventory([f.connectors[0], f.bodies[0].word]);
  const proof = capture(f.context, inventory.signs);
  expect(proof.bound).toBeUndefined();
  inventory.reads.length = 0;
  inventory.append(f.bodies[1].word);
  expect(proof.unchanged(2)).toBe(true);
  expect(inventory.reads).toEqual([2]);
  inventory.reads.length = 0;
  inventory.append(required(f.amount, "administration Amount"));
  expect(proof.unchanged(3)).toBe(false);
  expect(inventory.reads).toEqual([3]);
  expect(ranking.memberFeatures(f.context, inventory.signs)).toBe(12);
});

it("invalidates the declined procedure proof when its original cover premise is cleared", () => {
  const f = nativeIndependentOwnerReadings();
  f.context.clinicalCache.closedProcedureCover = true;
  const inventory = observedInventory([f.connectors[0], f.bodies[0].word]);
  const proof = capture(f.context, inventory.signs);
  expect(proof.bound).toBeUndefined();
  inventory.reads.length = 0;
  f.context.clinicalCache.closedProcedureCover = undefined;
  expect(proof.unchanged(inventory.signs.length)).toBe(false);
  expect(inventory.reads).toEqual([]);
  expect(ranking.memberFeatures(f.context, inventory.signs)).toBe(12);
});

it("retains the original general contradiction against a genuine finite clock alternative", () => {
  // BEFORE remains an actual original native Event head, outside the
  // administration Action's intrinsic span and frame relation.
  const context = contextFor("Take 1 tablet and 2 tablets; before breakfast");
  const and = conjunction(context, 3);
  const method = required(methodLexicalRule().match(context, 0)
    .find(sign => sign.span.end === 1 && !!sign.synsem.valence.instructionActions?.length), "selected Method/Action");
  expect(method.synsem.valence.instructionActions![0].relation).toBeUndefined();
  const before = required(eventConstituentLexicalRule().match(context, 7)
    .find(sign => sign.synsem.cont.eventSyntax?.kind === "head" &&
      sign.synsem.cont.eventSyntax.heads.some(head => head.relation === "before")), "BEFORE Event head");
  const first = dose(context, 1), second = dose(context, 4);
  // Without the old Event contradiction, these exact sources certify the
  // earlier clock branch. Appending them cannot erase that old counterexample.
  expect(ranking.memberFeatures(context, [and, method])).toBe(6);
  expect([6, 7]).toContain(ranking.memberFeatures(context, [and, method, first, second]));
  const inventory = observedInventory([and, before, method]);
  const proof = capture(context, inventory.signs);
  expect(proof.bound).toBeUndefined();
  inventory.reads.length = 0;
  inventory.append(first, second);
  expect(proof.unchanged(3)).toBe(true);
  expect(inventory.reads).toEqual([]);
  expect(proof.unchanged(5)).toBe(true);
  expect(inventory.reads).toEqual([]);
  expect(ranking.memberFeatures(context, inventory.signs)).toBeUndefined();
});
