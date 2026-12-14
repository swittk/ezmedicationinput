import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { utterancePhraseRule, isConstructedUtterance } from "../src/hpsg/utterance";
import { connectorLexicalRule, doseLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import type { HpsgActiveConstraint, HpsgSign } from "../src/hpsg/signature";
import { siteLexicalRule } from "../src/hpsg/rules/site-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";

it("retains the native fronted preparation license when rank bounds are unavailable", () => {
  const source = "Dissolve in water. Take 1 tablet.";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const preparation = parseHpsgClause({ ...context, limit: 3 });
  if (!preparation) throw new Error("Expected the actual native preparation");
  expect(preparation.span).toEqual({ start: 0, end: 3 });
  expect(preparation.synsem.valence.instructionActions).toHaveLength(1);

  const rule = utterancePhraseRule(), production = rule.restricted!;
  const relation = rule.daughterRelation!(context);
  if (Array.isArray(relation)) throw new Error("Unexpected additional relation without measured intervals");
  const nativeLeft = (relation as { left(sign: typeof preparation): unknown }).left(preparation) as number;
  const general = production.classify(context, preparation, 1, 12)!;
  const unranked = production.classify(context, preparation, 1)!;
  const generalRoles = production.daughterRoles!(general);
  const unrankedRoles = production.daughterRoles!(unranked);
  expect(nativeLeft).not.toBe(0);
  expect(unrankedRoles).toEqual(generalRoles);
  expect(unrankedRoles.left & nativeLeft).toBe(nativeLeft);
});


it("retains the general rank bound after an unranked native continuation", () => {
  const source = "1 tablet and 2 tablets and 3 tablets";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const rule = utterancePhraseRule(), production = rule.restricted!;
  function leaf(start: number, connector: boolean, rank?: number) {
    const lexical = connector ? connectorLexicalRule() : doseLexicalRule();
    const sign = lexical.match(context, start).find(sign => connector
      ? !!sign.synsem.cont.coordinationMarker
      : typeof sign.synsem.head.dose?.value === "number");
    if (!sign) throw new Error("Expected the actual lexical daughter at " + start);
    const active = production.classify(context, sign, start + 1, rank)!;
    return { sign, active };
  }
  function join(left: { sign: HpsgSign; active: HpsgActiveConstraint },
    right: { sign: HpsgSign; active: HpsgActiveConstraint }) {
    const sign = rule.combine(context, left.sign, right.sign);
    const active = production.compose(context, left.active, right.active,
      left.sign.span.start, left.sign.span.end, right.sign.span.end);
    if (!sign || !active) throw new Error("Expected the actual native and factored coordination");
    return { sign, active };
  }
  const first = leaf(0, false, 12), second = leaf(3, false, 12), third = leaf(6, false);
  const marked = join(leaf(2, true), second);
  const pair = join(first, marked);
  const featureBound = production.ranking?.featureBound;
  if (!featureBound) throw new Error("Expected the existing feature rank observer");
  expect(featureBound(pair.active)).toBe(Infinity);
  const continued = join(pair, join(leaf(5, true), third));
  expect(continued.sign.synsem.cont.utterance?.members).toHaveLength(3);
  expect(isConstructedUtterance(continued.active)).toBe(true);
  expect(featureBound(continued.active)).toBe(Infinity);
  const bound = production.constructedRoles?.(context, production);
  if (!bound) throw new Error("Expected the actual producer's constructed role bound");
  for (const result of [marked, pair, continued]) {
    const actual = production.daughterRoles!(result.active);
    expect(actual.left & bound.left).toBe(actual.left);
    expect(actual.right & bound.right).toBe(actual.right);
  }
});


it("keeps a marked native application outside the constructed Utterance carrier", () => {
  const source = "Mix with water. Rub it onto the skin.";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    limit: tokens.length, dateSpans: [], clinicalCache: {}, options: { locale: "en" },
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  nativeUnificationContext(context.deps);
  prepareInstructionCandidates(context);
  const start = tokens.findIndex(token => token.original.toLowerCase() === "rub");
  const head = methodLexicalRule().match(context, start)
    .find(sign => sign.synsem.head.method?.requiresPreparation);
  if (!head) throw new Error("Expected the actual open application Method");
  let right: HpsgSign | undefined;
  for (const site of siteLexicalRule(start).match(context, head.span.end)) {
    const bound = UNIFY_ADJACENT.combine(context, head, site);
    if (bound?.synsem.valence.site?.actionOwner) { right = bound; break; }
  }
  const left = connectorLexicalRule().match(context, start - 1)[0];
  if (!left || !right) throw new Error("Expected the actual delimiter and located application");
  const rule = utterancePhraseRule(UNIFY_ADJACENT.restricted), production = rule.restricted!;
  const native = rule.combine(context, left, right);
  if (!native) throw new Error("Expected the native marked application");
  const seed = production.seed!(context, left, right);
  expect(seed).toBe(native);
  expect(seed?.type).toBe("coordination-phrase");
  expect(seed?.synsem.cont.utterance).toBeUndefined();
  const a = production.classify(context, left, 1, 12)!;
  const b = production.classify(context, right, 2, 12)!;
  expect(production.compose(context, a, b, left.span.start, left.span.end, right.span.end)).toBeUndefined();
  expect(isConstructedUtterance(production.classify(context, native, 3, 12)!)).toBe(false);
});
