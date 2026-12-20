import { sourceHasAction } from "../src/hpsg/action-binding";
import { expect, it } from "vitest";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";
import { independentActionPayload, incompatibleProcedureSites, type IndependentActionSource } from "../src/hpsg/unification";
import { independentActionConstraint } from "../src/hpsg/guarded-directive-domains";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";

import { JoinedVector } from "../src/hpsg/source-history";
import type { HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { bareSiteLexicalRule } from "../src/hpsg/rules/site-rules";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { conditionLexicalRule } from "../src/hpsg/rules/condition-rules";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new TypeError("Missing original Site source");
  return value;
}

it("preserves exact Site ownership on actual retained pairs without realizing their Actions", () => {
  const fixture = nativeIndependentOwnerReadings();
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const production = required(UNIFY_ADJACENT.restricted);
  function pair(start: number, owner: number) {
    const left = owner === 0 ? fixture.bodies[start].located : fixture.bodies[start].absent;
    const body = owner === 1 ? fixture.bodies[start + 1].located : fixture.bodies[start + 1].absent;
    const right = required(UNIFY_ADJACENT.combine(fixture.context, fixture.connectors[start], body));
    const sign = required(UNIFY_ADJACENT.combine(fixture.context, left, right));
    const active = required(production.compose(fixture.context,
      required(independentActionConstraint(left)), required(independentActionConstraint(right)),
      left.span.start, right.span.start, right.span.end));
    const source = factory.compose(active, required(factory.native(left)), required(factory.native(right)),
      left.span.start, right.span.start, right.span.end);
    return { sign, source };
  }
  const left: { sign: HpsgSign; source: IndependentActionSource }[] = [];
  const right: typeof left = [];
  for (const owner of [-1, 0, 1]) {
    left.push(pair(0, owner));
    right.push(pair(2, owner));
  }
  for (const a of left) for (const b of right) {
    const expected = incompatibleProcedureSites(a.sign, b.sign);
    expect(incompatibleProcedureSites(a.source, b.source)).toBe(expected);
    expect(incompatibleProcedureSites(a.sign, b.source)).toBe(expected);
    expect(incompatibleProcedureSites(a.source, b.sign)).toBe(expected);
  }
  for (const group of [left, right]) for (const value of group) {
    const actions = required(value.sign.synsem.valence.instructionActions);
    const native = required(factory.native(value.sign));
    for (const action of actions) {
      expect(sourceHasAction(value.source, action)).toBe(true);
      expect(sourceHasAction(native, action)).toBe(true);
    }
    const owner = value.source.site?.actionOwner;
    if (owner) {
      expect(sourceHasAction(value.source, owner)).toBe(actions.indexOf(owner) >= 0);
      expect(sourceHasAction(native, owner)).toBe(actions.indexOf(owner) >= 0);
    }
    expect(value.source.sign).toBeUndefined();
    for (const slot of ["tokens", "coverage", "actions", "instructions", "events", "directives", "coordinations"] as const) {
      const source = value.source[slot];
      if (source instanceof JoinedVector) expect(source.values).toBeUndefined();
    }
  }
});


it.each([false, true])("preserves the original closed two-Site sequence exception (then %s)", sequence => {
  const source = sequence ? "wash hands then clean skin" : "wash hands clean skin";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    options: { locale: "en" }, limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  const actionRule = proceduralActionLexicalRule(), siteRule = bareSiteLexicalRule();
  function located(start: number) {
    const head = required(actionRule.match(context, start).find(sign => sign.span.end === start + 1));
    const site = required(siteRule.match(context, start + 1).find(sign => sign.span.end === start + 2));
    const sign = required(UNIFY_ADJACENT.combine(context, head, site));
    expect(sign.synsem.valence.site?.actionOwner).toBe(sign.synsem.valence.instructionActions?.[0]);
    return sign;
  }
  const left = located(0);
  let right = located(sequence ? 3 : 2);
  if (sequence) {
    const marker = required(connectorLexicalRule().match(context, 2)
      .find(sign => sign.synsem.cont.instructionRelationMarkers?.length === 1));
    right = required(UNIFY_ADJACENT.combine(context, marker, right));
  }
  expect(incompatibleProcedureSites(left, right)).toBe(!sequence);
  const byStart: { sign: HpsgSign }[][] = [];
  for (let start = 0; start < tokens.length; start++) {
    const entries: { sign: HpsgSign }[] = [];
    for (const rule of [actionRule, siteRule, connectorLexicalRule()])
      for (const sign of rule.match(context, start)) entries.push({ sign });
    byStart.push(entries);
  }
  expect(context.clinicalCache.localProcedureArguments).toBeUndefined();
  const outside = required(UNIFY_ADJACENT.outside!(context, byStart));
  expect(outside(left, right)).toBe(sequence);
});

it("never rejects a valid original guarded two-Site combination", () => {
  for (const guard of [false, true]) for (const link of ["", "then ", "and ", "or "]) {
    const source = (guard ? "If irritated " : "") + "wash hands " + link + "clean skin";
    const tokens = tokenize(source);
    const context: HpsgClauseContext = {
      state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
      options: { locale: "en" }, limit: tokens.length, dateSpans: [], clinicalCache: {},
      deps: nativeUnificationContext({
        sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
      } as HpsgClauseContext["deps"])
    };
    prepareInstructionCandidates(context);
    const actionRule = proceduralActionLexicalRule(), siteRule = bareSiteLexicalRule();
    const wash = tokens.findIndex(token => token.original.toLowerCase() === "wash");
    const clean = tokens.findIndex(token => token.original.toLowerCase() === "clean");
    function located(start: number) {
      const head = required(actionRule.match(context, start).find(sign => sign.span.end === start + 1));
      const site = required(siteRule.match(context, start + 1).find(sign => sign.span.end === start + 2));
      return required(UNIFY_ADJACENT.combine(context, head, site));
    }
    let left = located(wash), right = located(clean);
    const conditions = guard ? conditionLexicalRule().match(context, 0) : [];
    const cond = conditions.find(sign => sign.span.end === wash);
    if (guard) {
      expect(required(cond).type).toBe("medication-guard-phrase");
      left = required(UNIFY_ADJACENT.combine(context, required(cond), left));
    }
    const markers = link ? connectorLexicalRule().match(context, clean - 1) : [];
    const marker = markers.find(sign => link === "then " ? sign.synsem.cont.instructionRelationMarkers?.length === 1 :
      sign.synsem.cont.coordinationMarker?.coordination === (link === "and " ? "conjunction" : "disjunction"));
    if (link) right = required(UNIFY_ADJACENT.combine(context, required(marker), right));
    const incompatible = incompatibleProcedureSites(left, right);
    expect(incompatible).toBe(!guard && link === "");
    const combined = UNIFY_ADJACENT.combine(context, left, right);
    if (incompatible) expect(combined).toBeUndefined();
    if (!guard && (link === "and " || link === "or ")) {
      expect(required(combined).synsem.valence.instructionCoordinations?.map(edge => edge.coordination))
        .toEqual([link === "and " ? "conjunction" : "disjunction"]);
      const actions = required(combined).synsem.valence.instructionActions!;
      expect(actions.map(action => action.args.find(arg => arg.role === "site")?.text)).toEqual(["hands", "skin"]);
      expect(combined!.synsem.valence.site?.actionOwner).toBe(actions[1]);
    }
    if (combined) {
      expect(incompatible).toBe(false);
      const byStart: { sign: HpsgSign }[][] = [];
      for (let start = 0; start < tokens.length; start++) {
        const entries: { sign: HpsgSign }[] = [];
        for (const rule of [actionRule, siteRule, connectorLexicalRule(), conditionLexicalRule()])
          for (const sign of rule.match(context, start)) entries.push({ sign });
        byStart.push(entries);
      }
      const outside = required(UNIFY_ADJACENT.outside!(context, byStart));
      expect(outside(left, right)).toBe(true);
    }
    // These registered guard constructions must actually remain reachable.
    if (guard && (link === "" || link === "and ")) expect(combined).toBeDefined();
  }
});

it("retains two original selected Sites in the packed and ordinary coordination equations", () => {
  const fixture = nativeIndependentOwnerReadings();
  const left = fixture.bodies[0].located;
  const right = required(UNIFY_ADJACENT.combine(fixture.context, fixture.connectors[0], fixture.bodies[1].located));
  const ordinary = required(UNIFY_ADJACENT.combine(fixture.context, left, right));
  const rule = required(UNIFY_ADJACENT.restricted);
  const fact = required(rule.compose(fixture.context,
    required(independentActionConstraint(left)), required(independentActionConstraint(right)),
    left.span.start, right.span.start, right.span.end));
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const packed = factory.compose(fact, required(factory.native(left)), required(factory.native(right)),
    left.span.start, right.span.start, right.span.end);
  const actual = factory.materialize(packed);
  expect(actual.synsem.valence.instructionActions).toEqual(ordinary.synsem.valence.instructionActions);
  expect(actual.synsem.valence.site).toEqual(ordinary.synsem.valence.site);
  expect(actual.siteTokenIndices).toEqual(ordinary.siteTokenIndices);
  expect(packed.site?.actionOwner).toBe(right.synsem.valence.site?.actionOwner);
});
