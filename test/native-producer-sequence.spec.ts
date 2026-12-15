import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
import "../src/index";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceRelation } from "../src/types";
import { eventContext } from "./helpers/event-chart";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { connectorLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { EVENT_CONSTITUENT_PHRASE_RULE, eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import { UNIFY_ADJACENT, UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { signTraits } from "../src/hpsg/constructions";
import { ownedClinicalSourceRanges, sourceLength } from "../src/hpsg/chart";
import type { HpsgActiveConstraint, HpsgSign } from "../src/hpsg/signature";

function required<T>(value: T | undefined | null, label: string): T {
  if (value === undefined || value === null) throw new TypeError("Missing original " + label);
  return value;
}

it("retains both duration operations and composes the actual sparse sequence in both associations", () => {
  const text = "wait for 30 seconds before rinsing with water";
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  context.deps = nativeUnificationContext({
    ...context.deps, sourceTokens: context.tokens, sourceText: (start, end) => text.slice(start, end)
  });
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  const before = context.tokens.findIndex(token => token.original === "before");
  const methodStart = context.tokens.findIndex(token => token.original === "rinsing");
  const materialStart = context.tokens.findIndex(token => token.original === "with");
  const production = required(UNIFY_ADJACENT.restricted, "registered declaration");
  const roles = required(production.daughterRoles, "original incidence");
  function input(sign: HpsgSign) { return required(production.classify(context, sign, 0), "registered interface"); }
  function join(a: HpsgActiveConstraint, b: HpsgActiveConstraint, left: HpsgSign, right: HpsgSign) {
    expect(roles(a).left & roles(b).right).not.toBe(0);
    const active = required(production.compose(context, a, b, left.span.start, right.span.start, right.span.end),
      "registered sparse equation");
    const sign = required(UNIFY_ADJACENT.combine(context, left, right), "original sparse construction");
    return { active, sign };
  }
  const duration = required(proceduralActionLexicalRule().match(context, 0)
    .find(sign => sign.span.end === before && production.classify(context, sign, 0)), "duration Action");
  const durationI = input(duration);
  expect(durationI).toMatchObject({ kind: "procedure-action", sequence: { kind: "procedure-sequence", members: 1, rows: 0 } });
  expect(roles(durationI).left & 16).toBe(16);
  expect(roles(durationI).left & 256).toBe(256);
  expect(roles(durationI).right & 512).toBe(512);
  const marker = required(connectorLexicalRule().match(context, before).find(sign =>
    sign.span.end === methodStart && sign.synsem.cont.instructionRelationMarkers?.[0].kind === AdviceRelation.Before &&
    production.classify(context, sign, 0)), "actual Before");
  const markerI = input(marker);
  expect(markerI).toMatchObject({ kind: "procedure-sequence-marker", relation: AdviceRelation.Before });
  const method = required(methodLexicalRule().match(context, methodStart)
    .find(sign => sign.span.end === materialStart && production.classify(context, sign, 0)), "actual Method");
  const eventRule = eventConstituentLexicalRule();
  const events: HpsgSign[] = [];
  for (const head of eventRule.match(context, materialStart)) {
    if (head.synsem.cont.eventSyntax?.kind !== "head") continue;
    for (const nominal of eventRule.match(context, head.span.end)) {
      if (nominal.span.end !== context.limit) continue;
      const event = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
      if (event && production.classify(context, event, 0)) events.push(event);
    }
  }
  expect(events).toHaveLength(2);
  for (const event of events) {
    const atom = join(input(method), input(event), method, event);
    expect(atom.active).toMatchObject({ kind: "procedure-atom", members: 1, rows: 1 });
    const trailing = join(durationI, markerI, duration, marker);
    const left = join(trailing.active, atom.active, trailing.sign, atom.sign);
    const leading = join(markerI, atom.active, marker, atom.sign);
    const right = join(durationI, leading.active, duration, leading.sign);
    const u = UTTERANCE_RULE.restricted!;
    const project = required(compileDaughterPlan(UTTERANCE_RULE, context).constraint?.project,
      "original procedure receiving equation");
    for (const result of [leading, right]) {
      const ordinary = u.classify(context, result.sign, 0, 12);
      const projected = required(project(production, result.active, result.sign.span.start, result.sign.span.end),
        "declared nonfinite procedure projection");
      expect((projected as { nativeConstraints?: unknown }).nativeConstraints)
        .toEqual((ordinary as { nativeConstraints?: unknown }).nativeConstraints);
      expect(u.daughterRoles?.(projected)).toEqual(u.daughterRoles?.(ordinary));
    }
    expect(left.active).toEqual(right.active);
    for (const result of [left, right]) {
      expect(result.active).toMatchObject({ kind: "procedure-sequence", members: 2, rows: 1, events: 1, relations: 1, features: 5 });
      expect(result.active).toMatchObject({ type: result.sign.type, traits: signTraits(result.sign) });
      expect(production.ranking!.ownedSourceBound?.(result.active))
        .toBe(sourceLength(ownedClinicalSourceRanges(result.sign), result.sign.tokens));
      expect(result.sign.synsem.valence.instructionActions).toHaveLength(2);
      expect(result.sign.synsem.valence.instructions).toHaveLength(1);
      expect(result.sign.synsem.cont.instructionRelations).toHaveLength(1);
    }
  }
});
