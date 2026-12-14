import "../src/index";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { methodLexicalRule, doseLexicalRule, connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { countFrequencyRule, cadenceFirstFrequencyRule } from "../src/hpsg/rules/timing-rules";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { preparedTransferConstraint, preparedConjunctionConstraint, scalarUnificationConstraint } from "../src/hpsg/guarded-directive-domains";
import { selectedActionOrigin } from "../src/hpsg/action-binding";
import type { HpsgSign } from "../src/hpsg/signature";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";
import { canonicalFeatureStructure } from "../src/hpsg/type-system";

function required<T>(value: T | undefined | null, label: string): T {
  if (value === undefined || value === null) throw new TypeError("Missing original " + label);
  return value;
}

function contextFor(text: string) {
  const context = eventContext(tokenize(text));
  context.deps = nativeUnificationContext({
    ...context.deps, sourceTokens: context.tokens,
    normalizeSiteText: value => value,
    isCompatibleRouteRefinement: (current, next) => current === undefined || current === next
  });
  prepareInstructionCandidates(context);
  return context;
}

function registeredFactory(context: ReturnType<typeof contextFor>) {
  const production = required(UNIFY_ADJACENT.restricted, "registered declaration");
  const declared = required(UNIFY_ADJACENT.daughterRelation!(context), "original daughter equations");
  const relations = [...("admits" in declared ? [declared] : declared),
    daughterAlternatives(required(UNIFY_ADJACENT.daughterKeys, "original alternatives"))];
  const factory = required(production.nativePayload, "registered native factory")(
    context, UNIFY_ADJACENT.daughterPorts(context), relations);
  function receiving(source: Parameters<typeof factory.materialize>[0], ordinary: HpsgSign) {
    const term = required(factory.term, "registered receiving equation");
    for (const relation of relations) {
      expect(term(source, relation, true)).toBe(relation.left(ordinary));
      expect(term(source, relation, false)).toBe(relation.right(ordinary));
    }
  }
  function publication(source: Parameters<typeof factory.materialize>[0], ordinary: HpsgSign) {
    expect(source.sign).toBeUndefined();
    const selected = factory.materialize(source);
    expect(selected.synsem).toEqual(ordinary.synsem);
    expect(canonicalFeatureStructure(selected.fs)).toEqual(canonicalFeatureStructure(ordinary.fs));
    expect(selected.tokens).toEqual(ordinary.tokens);
    expect(selected.consumedTokenIndices).toEqual(ordinary.consumedTokenIndices);
    expect(selected.evidence).toEqual(ordinary.evidence);
    expect(selected.score).toBe(ordinary.score);
    expect(selected.construction).toEqual(ordinary.construction);
    expect(factory.materialize(source)).toBe(selected);
  }
  return { production, factory, receiving, publication };
}

it.each([
  { text: "Take 1 tablet twice daily", cadence: countFrequencyRule, prepared: true },
  { text: "กิน 1 เม็ด วันละ 2 ครั้ง", cadence: cadenceFirstFrequencyRule, prepared: false }
])("retains ordinary administration when its Method also has a prepared-recipient role: $text", ({ text, cadence, prepared }) => {
  const context = contextFor(text);
  const method = required(methodLexicalRule().match(context, 0)[0], "Method");
  const amount = required(doseLexicalRule().match(context, 1)[0], "Amount");
  const schedule = required(cadence().match(context, 3)[0], "cadence");
  expect(preparedTransferConstraint(method)?.stage).toBe(prepared ? "recipient" : undefined);
  expect(scalarUnificationConstraint(method)?.members).toBe(1);
  const { production, factory, receiving, publication } = registeredFactory(context);
  let source = required(factory.native(method), "registered Method source");
  const prefixes: typeof source[] = [];
  const owner = required(method.synsem.valence.instructionActions?.[0], "Method owner");
  let ordinary = method;
  let active = required(production.classify(context, method, 0), "shared Method interface");
  const roles = required(production.daughterRoles, "original incidence roles");
  for (const next of [amount, schedule]) {
    const right = required(production.classify(context, next, 0), "scalar daughter");
    expect(roles(active).left & roles(right).right).not.toBe(0);
    const composed = required(production.compose(context, active, right,
      ordinary.span.start, next.span.start, next.span.end), "original scalar equation");
    const nextSource = required(factory.native(next), "registered scalar daughter source");
    const previous = source;
    source = required(factory.compose(composed, source, nextSource,
      source.span.start, nextSource.span.start, nextSource.span.end), "registered scalar composition");
    expect(source.producing).toBe(composed);
    expect(source.nativeSign).toBeUndefined();
    expect(source.sign).toBeUndefined();
    if (!previous.nativeSign) expect(previous.sign).toBeUndefined();
    prefixes.push(source);
    ordinary = required(UNIFY_ADJACENT.combine(context, ordinary, next), "original scalar construction");
    receiving(source, ordinary);
    expect(composed).toStrictEqual(production.classify(context, ordinary, 0));
    active = composed;
  }
  expect(ordinary.synsem.head.dose).toMatchObject({ value: 1, unit: "tab" });
  expect(ordinary.synsem.head.schedule).toMatchObject({ frequency: 2, period: 1 });
  expect(ordinary.synsem.valence.instructionActions).toHaveLength(1);
  expect(selectedActionOrigin(ordinary.synsem.valence.instructionActions![0])).toBe(selectedActionOrigin(owner));
  publication(source, ordinary);
  expect(prefixes[0].sign).toBeUndefined();
});

it("retains the original scalar head-marker join when AND also has a prepared-transfer role", () => {
  const context = contextFor("1 tablet and 2 tablets");
  const amount = required(doseLexicalRule().match(context, 0)[0], "Amount");
  const marker = required(connectorLexicalRule().match(context, amount.span.end)
    .find(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction"), "AND");
  expect(preparedConjunctionConstraint(marker)).toBeDefined();
  expect(scalarUnificationConstraint(marker)).toBeDefined();
  const { production, factory, receiving, publication } = registeredFactory(context);
  const left = required(production.classify(context, amount, 0), "Amount interface");
  const right = required(production.classify(context, marker, 0), "shared AND interface");
  const roles = required(production.daughterRoles, "original incidence roles");
  expect(roles(left).left & roles(right).right).not.toBe(0);
  const active = required(production.compose(context, left, right,
    amount.span.start, marker.span.start, marker.span.end), "scalar marker equation");
  const amountSource = required(factory.native(amount), "registered Amount source");
  const markerSource = required(factory.native(marker), "registered shared AND source");
  const source = required(factory.compose(active, amountSource, markerSource,
    amount.span.start, marker.span.start, marker.span.end), "registered scalar marker composition");
  expect(source.producing).toBe(active);
  const mother: HpsgSign = required(UNIFY_ADJACENT.combine(context, amount, marker), "original scalar marker");
  receiving(source, mother);
  publication(source, mother);
  expect(production.classify(context, mother, 0)).toStrictEqual(active);
  expect(mother.synsem.head.dose).toBe(amount.synsem.head.dose);
  expect(mother.synsem.cont.coordinationMarker).toBe(marker.synsem.cont.coordinationMarker);
});
