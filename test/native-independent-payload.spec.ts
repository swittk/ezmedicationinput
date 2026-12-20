import { selectedActionOrigin } from "../src/action-origin";
import "../src/index";
import { expect, it, onTestFinished } from "vitest";
import { synsemFeatureStructure } from "../src/hpsg/feature-structure";
import { compareDerivation, canCombine, chartObservations } from "../src/hpsg/chart";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";
import { NativePacking } from "../src/hpsg/native-relation-admission";
import { constraintForest } from "../src/hpsg/constraint-forest";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { evidenceLength } from "../src/hpsg/evidence-history";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure } from "../src/hpsg/type-system";
import { independentActionPayload, nativeMarkerSource, nativePreparedTransferSource, leadingIndependentActionSource, type IndependentActionSource } from "../src/hpsg/unification";
import { nonlocalConditionTarget, selectedFinalArgumentPeriod } from "../src/hpsg/condition-source";
import { JoinedVector, motherSources, nativeSourceIdentity } from "../src/hpsg/source-history";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { connectorLexicalRule, methodLexicalRule, doseLexicalRule } from "../src/hpsg/rules/core-rules";
import { siteLexicalRule, bareSiteLexicalRule } from "../src/hpsg/rules/site-rules";
import { timingLexicalRule, countAndDurationRule } from "../src/hpsg/rules/timing-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { EVENT_CONSTITUENT_PHRASE_RULE, eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import { UNIFY_ADJACENT, UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import { independentActionConstraint, markedIndependentActionConstraint, preparedTransferConstraint, preparedConjunctionConstraint } from "../src/hpsg/guarded-directive-domains";
import { selectedEventBindingClosed, inheritedActionEvent, selectedActionOccurrences, sourceHasActionOrigin } from "../src/hpsg/action-binding";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";
import { signedMemberFactors, type SignedArgumentSpan } from "../src/hpsg/signed-member-factors";
import { clinicalDaughterDomains, coordinatedDaughterDomains, realizesClinicalDaughter, type ClinicalMemberInput } from "../src/hpsg/clinical-daughter-domains";
import type { HpsgEventSelection } from "../src/hpsg/event-constituents";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgActiveConstraint, HpsgSign, HpsgMotherAcceptance } from "../src/hpsg/signature";


function required<T>(value: T | undefined | null, name: string): T {
  if (value === undefined || value === null) throw new TypeError("Missing original " + name);
  return value;
}

// Only registered lexical/native constructors create these operands. Every
// lexical reading remains separate, and each marker is the actual source sign.
function sources(parts: string[], connector: string, locale: "en" | "th", terminal?: string) {
  const source = parts.join(" " + connector + " ") + (terminal ?? ""), tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), options: { locale },
    limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  const actionRule = proceduralActionLexicalRule(), eventRule = eventConstituentLexicalRule();
  const splits: number[] = [];
  for (let i = 0; i < tokens.length; i++) if (tokens[i].original === connector) splits.push(i);
  expect(splits.length).toBe(parts.length - 1);
  if (terminal) expect(tokens[tokens.length - 1].original).toBe(terminal);
  const bodies: HpsgSign[][] = [], marked: HpsgSign[][] = [];
  for (let i = 0; i < parts.length; i++) {
    const start = i ? splits[i - 1] + 1 : 0;
    const end = i < splits.length ? splits[i] : tokens.length - Number(Boolean(terminal));
    const eventStart = tokens.findIndex((token, j) => j >= start && j < end &&
      ["before", "after", "หลัง"].indexOf(token.original) >= 0);
    expect(eventStart).toBeGreaterThan(start);
    const values: HpsgSign[] = [];
    for (const head of eventRule.match(context, eventStart)) {
      if (head.synsem.cont.eventSyntax?.kind !== "head") continue;
      for (const nominal of actionRule.match(context, head.span.end)) {
        if (nominal.span.end !== end) continue;
        const event = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
        if (!event) continue;
        for (const action of actionRule.match(context, start)) {
          if (action.span.end !== eventStart) continue;
          const value = UNIFY_ADJACENT.combine(context, action, event);
          if (!value) continue;
          if (terminal && i === parts.length - 1) {
            for (const marker of connectorLexicalRule().match(context, end)) {
              const marked = UNIFY_ADJACENT.combine(context, value, marker);
              if (marked) values.push(marked);
            }
          } else values.push(value);
        }
      }
    }
    bodies.push(values);
    const selected: HpsgSign[] = [];
    if (i) for (const marker of connectorLexicalRule().match(context, splits[i - 1])) {
      if (marker.synsem.cont.coordinationMarker?.coordination !== "conjunction") continue;
      for (const value of values) {
        const result = UNIFY_ADJACENT.combine(context, marker, value);
        if (result) selected.push(result);
      }
    }
    marked.push(selected);
  }
  return { context, bodies, marked };
}

const slots = ["tokens", "coverage", "actions", "instructions", "events", "directives", "coordinations"] as const;

function expectNativeResult(selected: HpsgSign, actual: HpsgSign) {
  for (const key of ["type", "span", "tokens", "synsem", "construction", "consumedTokenIndices",
    "selectedScheduleDaughters", "siteTokenIndices", "warnings", "score"] as const)
    expect(selected[key]).toStrictEqual(actual[key]);
  for (const key of ["instructionActions", "instructionDirectives", "instructions"] as const) {
    const one = selected.synsem.valence[key]!, two = actual.synsem.valence[key]!;
    for (let i = 0; i < one.length; i++) expect(one[i]).toBe(two[i]);
  }
  const events = selected.synsem.cont.eventSelections!;
  for (let i = 0; i < events.length; i++) expect(events[i]).toBe(actual.synsem.cont.eventSelections![i]);
  expect(selected.synsem.cont.administrationTechnique?.head).toBe(actual.synsem.cont.administrationTechnique?.head);
  expect(selected.synsem.cont.administrationTechnique?.complement).toBe(actual.synsem.cont.administrationTechnique?.complement);
  expect(selected.synsem.cont.administrationTechnique?.continuation).toBe(actual.synsem.cont.administrationTechnique?.continuation);
  expect(selected.evidence).toStrictEqual(actual.evidence);
  expect(selected.evidence[selected.evidence.length - 1].tokenIndices).toBe(selected.consumedTokenIndices);
}

function preservesNativeSources(parts: string[], connector: string, locale: "en" | "th", firstReadings: number, terminal?: string) {
  const fixture = sources(parts, connector, locale, terminal), factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const production = required(UNIFY_ADJACENT.restricted, "registered production");
  const declared = required(UNIFY_ADJACENT.daughterRelation!(fixture.context), "original daughter equations");
  const relations = [...("admits" in declared ? [declared] : declared),
    daughterAlternatives(required(UNIFY_ADJACENT.daughterKeys, "original alternatives"))];
  const choice = required(UNIFY_ADJACENT.daughterKeys?.[0], "original named daughter alternative");
  expect(fixture.bodies[0]).toHaveLength(firstReadings);
  for (let i = 1; i < parts.length; i++) expect(fixture.marked[i]).toHaveLength(1);
  for (const first of fixture.bodies[0]) {
    const leaves = [first];
    for (let i = 1; i < parts.length; i++) leaves.push(fixture.marked[i][0]);
    const payloads = [];
    for (const leaf of leaves) {
      if (locale === "th") for (const event of leaf.synsem.cont.eventSelections!) {
        const owner = required(event.owner, "actual Event owner");
        expect(selectedEventBindingClosed(owner, event)).toBe(true);
        expect(inheritedActionEvent(owner, event)).toBe(false);
      }
      const native = required(factory.native(leaf), "native source certificate");
      expect(nativeSourceIdentity(native)).toBe(leaf);
      expect(nativeSourceIdentity(leaf)).toBe(leaf);
      payloads.push(native);
    }
    let payload = payloads[0];
    let active: HpsgActiveConstraint = required(independentActionConstraint(first), "initial interface");
    const prefixes: typeof payload[] = [];
    const terms: [unknown, unknown][][] = [];
    const choices: boolean[] = [];
    let nativePrefix = first;
    for (let i = 1; i < payloads.length; i++) {
      const next = payloads[i], state = required(independentActionConstraint(leaves[i]), "right interface");
      active = required(production.compose(fixture.context, active, state,
        payload.span.start, next.span.start, next.span.end), "actual producing interface");
      payload = factory.compose(active, payload, next, payload.span.start, next.span.start, next.span.end);
      prefixes.push(payload);
      const row: [unknown, unknown][] = [];
      for (const relation of relations) {
        const source = required(relation.sourceTerm, "original equation source observer");
        row.push([source(payload, true), source(payload, false)]);
      }
      terms.push(row);
      choices.push(required(choice.source, "original named-choice source observer")(payload, true));
      nativePrefix = required(UNIFY_ADJACENT.combine(fixture.context, nativePrefix, leaves[i]), "native condition mother");
      for (const end of [undefined, payload.lastToken.sourceEnd, payload.lastToken.sourceEnd + 1, payload.firstToken.sourceEnd]) {
        for (const terminalPeriod of [false, true])
          expect(nonlocalConditionTarget(payload, end, terminalPeriod))
            .toBe(nonlocalConditionTarget(nativePrefix, end, terminalPeriod));
      }
      expect(selectedFinalArgumentPeriod(payload)).toBe(selectedFinalArgumentPeriod(nativePrefix));
      if (terminal && i === payloads.length - 1)
        expect(nonlocalConditionTarget(payload, payload.lastToken.sourceEnd + 1)).toBe(true);
      expect(payload.sign).toBeUndefined();
    }
    for (const prefix of prefixes) for (const slot of slots) {
      const source = prefix[slot];
      if (source instanceof JoinedVector) expect(source.values).toBeUndefined();
    }
    const identity = nativeSourceIdentity(payload);
    expect(identity).toBe(payload);
    const selected = factory.materialize(payload);
    expect(motherSources.get(selected)?.nativePayload).toBe(payload);
    expect(nativeSourceIdentity(selected)).toBe(identity);
    expect(nativeSourceIdentity(required(factory.native(selected), "renewed native source"))).toBe(identity);
    // An ordinary final result requires only its own vectors. Explicit full
    // FS/evidence reads below can legitimately request all original prefixes.
    for (const prefix of prefixes) if (prefix !== payload) for (const slot of slots) {
      const source = prefix[slot];
      if (source instanceof JoinedVector) expect(source.values).toBeUndefined();
    }
    expect(synsemFeatureStructure(selected.synsem)).toBe(selected.fs.features.SYNSEM);
    expect(factory.materialize(payload)).toBe(selected);
    let actual = first;
    for (let i = 1; i < leaves.length; i++) {
      actual = required(UNIFY_ADJACENT.combine(fixture.context, actual, leaves[i]), "registered native mother");
      for (let r = 0; r < relations.length; r++) {
        expect(terms[i - 1][r][0]).toBe(relations[r].left(actual));
        expect(terms[i - 1][r][1]).toBe(relations[r].right(actual));
      }
      expect(choices[i - 1]).toBe(required(choice.left, "actual original left choice observer")(actual));
    }
    expectNativeResult(selected, actual);
    const rank = compareDerivation(selected.type, selected.synsem, selected.consumedTokenIndices.length,
      selected.score, evidenceLength(selected), actual);
    expect(compareDerivation.native(payload.type, payload, payload.coverage.length,
      payload.score, payload.history.proof.length, actual)).toBe(rank);
    expect(compareDerivation.native(actual.type, actual.synsem, actual.consumedTokenIndices.length,
      actual.score, evidenceLength(actual), payload)).toBe(rank ? -rank : 0);
    expect(compareDerivation.native(payload.type, payload, payload.coverage.length,
      payload.score, payload.history.proof.length, payload)).toBe(0);
    const prefixRank = compareDerivation(selected.type, selected.synsem, selected.consumedTokenIndices.length,
      selected.score, evidenceLength(selected), first);
    expect(prefixRank).not.toBe(0);
    expect(compareDerivation.native(payload.type, payload, payload.coverage.length,
      payload.score, payload.history.proof.length, first)).toBe(prefixRank);
    expect(compareDerivation.native(first.type, first.synsem, first.consumedTokenIndices.length,
      first.score, evidenceLength(first), payload)).toBe(-prefixRank);
    expect(independentActionConstraint(selected)).toEqual(active);
    if (terminal) {
      const last = leaves[leaves.length - 1].synsem.cont.instructionRelationMarkers;
      expect(last).toHaveLength(1);
      expect(last![0].implicit).toBe(true);
      const native = required(actual.synsem.cont.instructionRelationMarkers, "native terminal markers");
      const published = required(selected.synsem.cont.instructionRelationMarkers, "payload terminal markers");
      expect(native[0]).toBe(last![0]);
      // The selected source borrows the actual readonly marker column.
      // Its explicit publisher preserves that identity and every record.
      expect(published).toBe(payload.terminal);
      expect(published).toBe(last);
      expect(published[0]).toBe(last![0]);
    }
    if (parts.length === 2) {
      expect(selected.fs.features.LEFT_DTR).toBe(first.fs);
      expect(selected.fs.features.RIGHT_DTR).toBe(leaves[1].fs);
    }
    if (parts.length === 4) expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  }
}

it.each([2, 4, 8, 16])("publishes both actual %i-Action native supports without intermediate dense arrays", n => {
  const parts = ["wait for 30 seconds before rinsing with water"];
  for (let i = 1; i < n; i++) parts.push("wait for 30 seconds after rinsing with warm water");
  preservesNativeSources(parts, "and", "en", 2);
});

it("transports the registered quantity-bearing Activity despite the stronger shortcut predicate", () => {
  preservesNativeSources(["รอ 30 วินาที หลังเว้นยา 7 วัน", "รอ 30 วินาที หลังเว้นยา 7 วัน"], "และ", "th", 1);
});


it("keeps both actual Site owners across native payload composition", () => {
  const fixture = nativeIndependentOwnerReadings();
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const production = required(UNIFY_ADJACENT.restricted, "registered production");
  const selected: HpsgSign[] = [];
  for (const arm of fixture.arms) {
    let payload = required(factory.native(arm.steps[0].left), "original left source");
    let active: HpsgActiveConstraint = required(independentActionConstraint(arm.steps[0].left), "left interface");
    const prefixes: typeof payload[] = [];
    for (const step of arm.steps) {
      const next = required(factory.native(step.right), "original marked source");
      active = required(production.compose(fixture.context, active,
        required(independentActionConstraint(step.right), "right interface"),
        payload.span.start, next.span.start, next.span.end), "actual producing interface");
      payload = factory.compose(active, payload, next, payload.span.start, next.span.start, next.span.end);
      prefixes.push(payload);
    }
    for (const prefix of prefixes) for (const slot of slots) {
      const source = prefix[slot];
      if (source instanceof JoinedVector) expect(source.values).toBeUndefined();
    }
    const result = factory.materialize(payload);
    for (const prefix of prefixes) if (prefix !== payload) for (const slot of slots) {
      const source = prefix[slot];
      if (source instanceof JoinedVector) expect(source.values).toBeUndefined();
    }
    const site = required(result.synsem.valence.site, "selected Site");
    expect(site).toBe(arm.root.synsem.valence.site);
    expect(site).toBe(fixture.bodies[arm.owner].located.synsem.valence.site);
    const actions = required(result.synsem.valence.instructionActions, "selected Actions");
    expect(selectedActionOccurrences(actions).current(required(site.actionOwner, "Site owner"))).toBe(actions[arm.owner]);
    expectNativeResult(result, arm.root);
    expect(independentActionConstraint(result)).toEqual(active);
    expect(synsemFeatureStructure(result.synsem)).toBe(result.fs.features.SYNSEM);
    selected.push(result);
  }
  expect(independentActionConstraint(selected[0])).toEqual(independentActionConstraint(selected[1]));
  expect(selected[0].synsem.valence.site).not.toBe(selected[1].synsem.valence.site);
});

it("matches the original nine Site-position pairs before payload realization", () => {
  const fixture = nativeIndependentOwnerReadings();
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const production = required(UNIFY_ADJACENT.restricted, "registered production");
  const states = ["absent", "tail", "earlier"] as const;
  function pair(first: number, state: typeof states[number]) {
    const a = state === "earlier" ? fixture.bodies[first].located : fixture.bodies[first].absent;
    const b = state === "tail" ? fixture.bodies[first + 1].located : fixture.bodies[first + 1].absent;
    const marked = required(UNIFY_ADJACENT.combine(fixture.context, fixture.connectors[first], b), "marked pair body");
    return required(UNIFY_ADJACENT.combine(fixture.context, a, marked), "original pair");
  }
  const left: HpsgSign[] = [], right: HpsgSign[] = [];
  for (const state of states) {
    left.push(pair(0, state));
    right.push(required(UNIFY_ADJACENT.combine(fixture.context,
      fixture.connectors[1], pair(2, state)), "marked right pair"));
  }
  let accepted = 0;
  for (let i = 0; i < states.length; i++) for (let j = 0; j < states.length; j++) {
    const a = required(factory.native(left[i]), "left native source");
    const b = required(factory.native(right[j]), "right native source");
    const active = production.compose(fixture.context,
      required(independentActionConstraint(left[i]), "left interface"),
      required(independentActionConstraint(right[j]), "right interface"),
      left[i].span.start, right[j].span.start, right[j].span.end);
    const actual = UNIFY_ADJACENT.combine(fixture.context, left[i], right[j]);
    const source = factory.compose(required(active, "admitted original pair"), a, b,
      left[i].span.start, right[j].span.start, right[j].span.end);
    for (const slot of slots) {
      const value = source[slot];
      if (value instanceof JoinedVector) expect(value.values).toBeUndefined();
    }
    const result = factory.materialize(source);
    expectNativeResult(result, required(actual, "original native result"));
    expect(result.fs.features.LEFT_DTR).toBe(left[i].fs);
    expect(result.fs.features.RIGHT_DTR).toBe(right[j].fs);
    expect(result.synsem.valence.site).toBe(right[j].synsem.valence.site ?? left[i].synsem.valence.site);
    expect(independentActionConstraint(result)).toEqual(active);
    accepted++;
  }
  expect(accepted).toBe(states.length * states.length);
});


it.each([";", "."])("retains the original trailing %s marker and its evidence", terminal => {
  preservesNativeSources([
    "wait for 30 seconds before rinsing with water",
    "wait for 30 seconds after rinsing with warm water"
  ], "and", "en", 2, terminal);
});

it.each([4, 8])("publishes only requested roots through the actual %i-Action Work chain", n => {
  const parts = ["wait for 30 seconds before rinsing with water"];
  for (let i = 1; i < n; i++) parts.push("wait for 30 seconds after rinsing with warm water");
  const fixture = sources(parts, "and", "en");
  const native = fixture.bodies[0].slice();
  for (let i = 1; i < n; i++) for (const sign of fixture.marked[i]) native.push(sign);
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let i = 0; i < native.length; i++) {
    const order = { kind: "lexical" as const, index: i };
    orders.set(native[i], { created: order, first: order });
  }
  const rules = [UNIFY_ADJACENT];
  const observations = chartObservations(fixture.context);
  onTestFinished(observations.close);
  const currentPair = Object.assign((...args: Parameters<typeof canCombine>) => canCombine(...args), {
    native: canCombine, observe: observations.observeWork,
    writeLiveProperty: fixture.context.writeLiveProperty
  });
  const forest = constraintForest(fixture.context, { lexicalRules: [], phraseRules: rules },
    new Set(rules), native, fixture.context.limit, compareDerivation, orders, false, undefined, undefined, undefined, undefined, undefined, currentPair);
  const roots: HpsgSign[] = [];
  forest.selectComplete(sign => roots.push(sign), () => false);
  expect(roots.length).toBeGreaterThan(0);
  expect(forest.stats.payloads).toBeGreaterThan(roots.length);
  expect(forest.stats.payloadPublications).toBe(roots.length);
  const expected: HpsgSign[] = [];
  for (const first of fixture.bodies[0]) {
    let root = first;
    for (let i = 1; i < n; i++)
      root = required(UNIFY_ADJACENT.combine(fixture.context, root, fixture.marked[i][0]), "original complete native mother");
    expected.push(root);
  }
  for (const root of roots) {
    const source = required(motherSources.get(root)?.nativePayload, "Work-owned source publication");
    if (!("firstAction" in source)) throw new Error("The actual Action Work root must retain its Action source");
    expect(source.sign).toBe(root);
    const original = required(expected.find(value => value.score === root.score &&
      evidenceLength(value) === evidenceLength(root) &&
      value.synsem.valence.instructionActions?.[0] === source.firstAction), "same native selected proof");
    expectNativeResult(root, original);
  }
});

it("matches native source traits before publication when no Site indices exist", () => {
  const fixture = sources(["wait for 30 seconds before rinsing with water",
    "wait for 30 seconds after rinsing with warm water"], "and", "en");
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const production = required(UNIFY_ADJACENT.restricted, "registered production");
  const packing = new NativePacking();
  for (const first of fixture.bodies[0]) {
    const left = required(factory.native(first), "original left source");
    const rightSign = fixture.marked[1][0];
    const right = required(factory.native(rightSign), "original right source");
    const active = required(production.compose(fixture.context, left.producing, right.producing,
      left.span.start, right.span.start, right.span.end), "original producing interface");
    const source = factory.compose(active, left, right, left.span.start, right.span.start, right.span.end);
    const actual = required(UNIFY_ADJACENT.combine(fixture.context, first, rightSign), "original mother");
    expect(source.siteIndices).toBeUndefined();
    expect(actual.siteTokenIndices).toBeUndefined();
    expect(packing.sameTraits(source, actual.type, actual)).toBe(true);
    expect(packing.sameTraits(actual, source.type, source)).toBe(true);
    expect(source.sign).toBeUndefined();
    for (const field of slots) if (source[field] instanceof JoinedVector)
      expect((source[field] as JoinedVector<unknown>).values).toBeUndefined();
  }
});


it("carries the original leading marker over both constructed Site-owner sources", () => {
  const fixture = nativeIndependentOwnerReadings(false, true, false, "1 tablet and 2 tablets;");
  const production = required(UNIFY_ADJACENT.restricted, "registered production");
  const declared = required(UNIFY_ADJACENT.daughterRelation!(fixture.context), "original daughter equations");
  const relations = [...("admits" in declared ? [declared] : declared),
    daughterAlternatives(required(UNIFY_ADJACENT.daughterKeys, "original alternatives"))];
  const factory = required(production.nativePayload, "registered native factory")(
    fixture.context, UNIFY_ADJACENT.daughterPorts(fixture.context), relations);
  function actionSource(value: ReturnType<typeof factory.native>, name: string): IndependentActionSource {
    const source = required(value, name);
    if (!("firstAction" in source)) throw new TypeError("Expected the original Action source");
    return source;
  }
  const marker = required(connectorLexicalRule().match(fixture.context, fixture.starts[0] - 1)
    .find(sign => sign.synsem.cont.instructionRelationMarkers?.some(value => value.implicit)),
    "actual leading punctuation");
  const markerI = required(production.classify(fixture.context, marker, 0), "original marker interface");
  const markerSource = required(factory.native(marker), "registered marker source");
  expect(markerSource.nativeSign).toBe(marker);
  if (!("semantic" in markerSource)) throw new TypeError("Expected the original marker semantic record");
  expect(markerSource.semantic).toBe(marker.synsem);
  expect("firstAction" in markerSource).toBe(false);
  for (const arm of fixture.arms) {
    let body = actionSource(factory.native(arm.steps[0].left), "original left source");
    const prefixes: typeof body[] = [];
    for (const step of arm.steps) {
      const next = actionSource(factory.native(step.right), "original marked Action");
      const active = required(production.compose(fixture.context, body.producing, next.producing,
        body.span.start, next.span.start, next.span.end), "Action producing interface");
      body = actionSource(factory.compose(active, body, next, body.span.start, next.span.start, next.span.end),
        "registered Action composition");
      prefixes.push(body);
    }
    const original = required(UNIFY_ADJACENT.combine(fixture.context, marker, arm.root), "native marked body");
    const expectedI = required(markedIndependentActionConstraint(original), "native marked interface");
    const producing = required(production.compose(fixture.context, markerI, body.producing,
      marker.span.start, body.span.start, body.span.end), "leading producer");
    expect(producing).toStrictEqual(expectedI);
    const source = actionSource(factory.compose(producing, markerSource, body,
      marker.span.start, body.span.start, body.span.end), "registered leading composition");
    expect(source.producing).toBe(producing);
    const sourceTerm = required(factory.term, "registered source equation");
    for (const relation of relations) {
      expect(sourceTerm(source, relation, true)).toBe(relation.left(original));
      expect(sourceTerm(source, relation, false)).toBe(relation.right(original));
    }
    expect(source.nativeSign).toBeUndefined();
    expect(source.sign).toBeUndefined();
    expect(body.sign).toBeUndefined();
    for (const slot of ["actions", "instructions", "events", "directives", "coordinations"] as const)
      expect(source[slot]).toBe(body[slot]);
    expect(source.site).toBe(body.site);
    expect(source.siteIndices).toBe(body.siteIndices);
    expect(source.terminal).toBe(marker.synsem.cont.instructionRelationMarkers);
    for (const prefix of prefixes) for (const slot of slots) {
      const vector = prefix[slot];
      if (vector instanceof JoinedVector) expect(vector.values).toBeUndefined();
    }
    const result = factory.materialize(source);
    expectNativeResult(result, original);
    expect(markedIndependentActionConstraint(result)).toStrictEqual(expectedI);
    expect(result.fs.features.LEFT_DTR).toBe(marker.fs);
    expect(result.fs.features.RIGHT_DTR).toBe(body.fs);
    expect(result.fs.features.HEAD_DTR).toBe(body.fs);
    expect(result.fs.features.NON_HEAD_DTR).toBe(marker.fs);
    expect(synsemFeatureStructure(result.synsem)).toBe(result.fs.features.SYNSEM);
    expect(result.synsem.valence.site).toBe(arm.root.synsem.valence.site);
    expect(result.synsem.cont.instructionRelationMarkers![0]).toBe(marker.synsem.cont.instructionRelationMarkers![0]);
    expect(motherSources.get(result)?.nativePayload).toBe(source);
    expect(factory.materialize(source)).toBe(result);
  }
});



it.each([2, 3, 4])("queries actual pending origins without rescanning the %i-Action source", count => {
  const fixture = nativeIndependentOwnerReadings(false, true, false, "1 tablet and 2 tablets;");
  const production = required(UNIFY_ADJACENT.restricted, "registered production");
  const declared = required(UNIFY_ADJACENT.daughterRelation!(fixture.context), "original daughter equations");
  const relations = [...("admits" in declared ? [declared] : declared),
    daughterAlternatives(required(UNIFY_ADJACENT.daughterKeys, "original alternatives"))];
  const factory = required(production.nativePayload, "registered native factory")(
    fixture.context, UNIFY_ADJACENT.daughterPorts(fixture.context), relations);
  function actionSource(value: ReturnType<typeof factory.native>, name: string): IndependentActionSource {
    const source = required(value, name);
    if (!("firstAction" in source)) throw new TypeError("Expected the original Action source");
    return source;
  }
  const arm = fixture.arms[0];
  let body = actionSource(factory.native(arm.steps[0].left), "original left source");
  for (let i = 0; i < count - 1; i++) {
    const next = actionSource(factory.native(arm.steps[i].right), "original marked Action");
    const active = required(production.compose(fixture.context, body.producing, next.producing,
      body.span.start, next.span.start, next.span.end), "Action producing interface");
    body = actionSource(factory.compose(active, body, next, body.span.start, next.span.start, next.span.end),
      "registered Action composition");
  }
  const ordinaryBody = arm.steps[count - 2].mother;
  const marker = required(connectorLexicalRule().match(fixture.context, fixture.starts[0] - 1)
    .find(sign => sign.synsem.cont.instructionRelationMarkers?.some(value => value.implicit)),
    "actual leading punctuation");
  const markerI = required(production.classify(fixture.context, marker, 0), "original marker interface");
  const markerSource = required(factory.native(marker), "registered marker source");
  const producing = required(production.compose(fixture.context, markerI, body.producing,
    marker.span.start, body.span.start, body.span.end), "leading producer");
  const directives = required(ordinaryBody.synsem.valence.instructionDirectives, "original directive column");
  const events = required(ordinaryBody.synsem.cont.eventSelections, "original Event column");
  expect(directives).toHaveLength(count);
  expect(events).toHaveLength(count);
  const origins = directives.map(directive => selectedActionOrigin(directive.frame));
  expect(new Set(origins).size).toBe(count);
  const nominal = events[0].daughters[0].nominal;
  const nested = required(nominal.action ?? nominal.actionSynsem?.valence.instructionActions?.[0],
    "actual nested rinsing Action");
  const missing = selectedActionOrigin(nested);
  expect(origins.indexOf(missing)).toBe(-1);
  const queries = [...origins, missing];
  expect(body.nativeSign).toBeUndefined();
  expect(body.sign).toBeUndefined();
  expect(body.events).toBeInstanceOf(JoinedVector);
  expect(body.directives).toBeInstanceOf(JoinedVector);
  for (const slot of slots) if (body[slot] instanceof JoinedVector)
    expect((body[slot] as JoinedVector<unknown>).values).toBeUndefined();

  // Supply the original successor input with actual selected origins. This
  // exercises its factory equation, not the lexical binder's publication order.
  const previous = fixture.context.clinicalCache.argumentSuccessors;
  const successors = new Map(previous);
  fixture.context.clinicalCache.argumentSuccessors = successors;
  const expected: (HpsgSign | undefined)[] = [];
  const directiveDescriptors = directives.map(directive =>
    required(Object.getOwnPropertyDescriptor(directive, "frame"), "original Directive frame property"));
  const eventFields = ["start", "end", "source", "owner"] as const;
  const eventDescriptors = events.map(event => eventFields.map(field =>
    required(Object.getOwnPropertyDescriptor(event, field), "original Event " + field + " property")));
  let directiveReads = 0, eventReads = 0, sourceReads = 0;
  let result: IndependentActionSource | undefined;
  try {
    for (let i = 0; i < queries.length; i++) {
      successors.set(marker.span.start, { origin: queries[i] });
      expected.push(UNIFY_ADJACENT.combine(fixture.context, marker, ordinaryBody));
      expect(Boolean(expected[i])).toBe(i === count);
    }
    for (let i = 0; i < directives.length; i++) {
      const value = directives[i].frame, descriptor = directiveDescriptors[i];
      Object.defineProperty(directives[i], "frame", {
        configurable: descriptor.configurable, enumerable: descriptor.enumerable,
        get() { directiveReads++; return value; }
      });
    }
    for (let i = 0; i < events.length; i++) for (let j = 0; j < eventFields.length; j++) {
      const field = eventFields[j], value = events[i][field], descriptor = eventDescriptors[i][j];
      Object.defineProperty(events[i], field, {
        configurable: descriptor.configurable, enumerable: descriptor.enumerable,
        get() { eventReads++; if (field === "source") sourceReads++; return value; }
      });
    }
    for (let i = 0; i < queries.length; i++) {
      successors.set(marker.span.start, { origin: queries[i] });
      const selected = factory.compose(producing, markerSource, body,
        marker.span.start, body.span.start, body.span.end);
      expect(Boolean(selected)).toBe(Boolean(expected[i]));
      if (selected) result = actionSource(selected, "accepted leading Action source");
      expect(body.sign).toBeUndefined();
    }
    // One source traversal plus one operation per actual query is sufficient.
    // Charge the existing Event index's cold construction and candidate reads.
    expect(directiveReads).toBeLessThanOrEqual(count + queries.length);
    expect(sourceReads).toBe(count);
    expect(eventReads).toBeLessThanOrEqual(5 * count + queries.length);
    console.info(JSON.stringify({ control: "original factory pending origins", actions: count,
      queries: queries.length, directiveReads, eventReads, sourceReads }));
  } finally {
    fixture.context.clinicalCache.argumentSuccessors = previous;
    for (let i = 0; i < directives.length; i++)
      Object.defineProperty(directives[i], "frame", directiveDescriptors[i]);
    for (let i = 0; i < events.length; i++) for (let j = 0; j < eventFields.length; j++)
      Object.defineProperty(events[i], eventFields[j], eventDescriptors[i][j]);
  }
  for (const slot of slots) if (body[slot] instanceof JoinedVector)
    expect((body[slot] as JoinedVector<unknown>).values).toBeUndefined();
  const source = required(result, "accepted original leading source");
  expect(source.nativeSign).toBeUndefined();
  expect(source.sign).toBeUndefined();
  for (const slot of ["actions", "instructions", "events", "directives", "coordinations"] as const)
    expect(source[slot]).toBe(body[slot]);
  expect(source.fs.features.LEFT_DTR).toBe(marker.fs);
  expect(source.fs.features.RIGHT_DTR).toBe(body.fs);
  expect(source.fs.features.HEAD_DTR).toBe(body.fs);
  expect(source.fs.features.NON_HEAD_DTR).toBe(marker.fs);
  expectNativeResult(factory.materialize(source), required(expected[count], "ordinary leading result"));
  expect(body.sign).toBeUndefined();
});

function composeFactorSource(context: HpsgClauseContext,
  factory: ReturnType<typeof independentActionPayload>, left: IndependentActionSource, right: HpsgSign) {
  const next = required(factory.native(right), "actual marked factor source");
  const production = required(UNIFY_ADJACENT.restricted, "registered factor production");
  const active = required(production.compose(context, left.producing, next.producing,
    left.span.start, next.span.start, next.span.end), "original factor source interface");
  return factory.compose(active, left, next, left.span.start, next.span.start, next.span.end);
}

function expectFactorSourceUnforced(source: IndependentActionSource) {
  expect(source.sign).toBeUndefined();
  for (const slot of slots) {
    const vector = source[slot];
    if (vector instanceof JoinedVector) expect(vector.values).toBeUndefined();
  }
}

function factorOwnerStarts(fixture: ReturnType<typeof nativeIndependentOwnerReadings>) {
  const starts: { sign: HpsgSign }[][] = [];
  for (const body of fixture.bodies) for (const sign of
    [body.word, body.bare, body.articleSite, body.event, body.absent, body.located])
    (starts[sign.span.start] ??= []).push({ sign });
  for (const sign of fixture.connectors) (starts[sign.span.start] ??= []).push({ sign });
  return starts;
}

it("preserves actual Site and Event factor fulfillment before native payload realization", () => {
  const fixture = nativeIndependentOwnerReadings();
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  // These are the actual adjacent word, article/Site, and Event daughters.
  // The two native arms select different Site owners at the same source cuts.
  const inputs: ClinicalMemberInput[] = fixture.bodies.map((body, i) => ({
    start: body.word.span.start, end: body.event.span.end,
    owner: selectedActionOrigin(required(body.located.synsem.valence.instructionActions, "located Actions")[0]),
    marker: i ? fixture.connectors[i - 1] : undefined,
    link: i ? "coordination" : undefined,
    time: body.event, daughters: [body.word, body.articleSite, body.event]
  }));
  const factors = signedMemberFactors(fixture.context, inputs, factorOwnerStarts(fixture), () => undefined);
  expect(factors.dependencies).toHaveLength(4);
  for (const arm of fixture.arms) {
    let payload = required(factory.native(arm.steps[0].left), "first actual factor source");
    let terminal: ReturnType<typeof factors.project>;
    for (let at = 0; at < arm.steps.length; at++) {
      const step = arm.steps[at];
      payload = composeFactorSource(fixture.context, factory, payload, step.right);
      // The ordinary mother was constructed independently of payload materialization.
      // Its identity is different, so a shared source-position cache cannot supply the oracle.
      expect(nativeSourceIdentity(step.mother)).toBe(step.mother);
      expect(nativeSourceIdentity(step.mother)).not.toBe(payload);
      const expected = required(factors.project(step.mother), "ordinary factor projection");
      terminal = factors.source(payload);
      expect(terminal).toBe(expected);
      if (!at) {
        expect(expected.left).toBe(arm.owner === 1 ? undefined : factors.dependencies[1]);
        expect(expected.right).toBeUndefined();
      }
      for (const native of [step.left, step.right, step.mother]) {
        const wrapper = required(factory.native(native), "native factor delegation");
        expect(factors.source(wrapper)).toBe(factors.project(native));
      }
      for (let i = 0; i < fixture.bodies.length; i++) {
        const body = fixture.bodies[i];
        const selectedSite = realizesClinicalDaughter(fixture.context, body.articleSite.synsem, step.mother.synsem,
          undefined, true, false);
        expect(selectedSite).toBe(i === arm.owner && i <= at + 1);
        expect(realizesClinicalDaughter(fixture.context, body.articleSite.synsem, payload, undefined, true, false)).toBe(selectedSite);
        const selectedEvent = realizesClinicalDaughter(fixture.context, body.absent.synsem, step.mother.synsem,
          undefined, true, false);
        expect(selectedEvent).toBe(i <= at + 1);
        expect(realizesClinicalDaughter(fixture.context, body.absent.synsem, payload, undefined, true, false)).toBe(selectedEvent);
      }
      const events = required(step.mother.synsem.cont.eventSelections, "ordinary selected Events");
      const owner = selectedActionOrigin(required(events[0].owner, "first actual Event owner"));
      const other = selectedActionOrigin(required(events[1].owner, "second actual Event owner"));
      expect(realizesClinicalDaughter(fixture.context, fixture.bodies[0].absent.synsem, step.mother.synsem, owner, false, false)).toBe(true);
      expect(realizesClinicalDaughter(fixture.context, fixture.bodies[0].absent.synsem, payload, owner, false, false)).toBe(true);
      expect(realizesClinicalDaughter(fixture.context, fixture.bodies[0].absent.synsem, step.mother.synsem, other, false, false)).toBe(false);
      expect(realizesClinicalDaughter(fixture.context, fixture.bodies[0].absent.synsem, payload, other, false, false)).toBe(false);
      expect(sourceHasActionOrigin(payload, owner)).toBe(true);
      expectFactorSourceUnforced(payload);
    }
    const selected = factory.materialize(payload);
    const imported = required(factory.native(selected), "reimported actual factor source");
    expect(nativeSourceIdentity(selected)).toBe(payload);
    expect(nativeSourceIdentity(imported)).toBe(payload);
    expect(factors.project(selected)).toBe(terminal);
    expect(factors.source(imported)).toBe(terminal);
  }
});

it("retains the nonempty original signed Action obligation on an interior native group", () => {
  const fixture = nativeIndependentOwnerReadings();
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const arguments_: SignedArgumentSpan[] = [];
  for (const body of fixture.bodies) {
    const owner = selectedActionOrigin(required(body.absent.synsem.valence.instructionActions, "actual Action")[0]);
    arguments_.push({ start: body.bare.span.start, end: body.event.span.start, owner });
    arguments_.push({ start: body.event.span.start, end: body.event.span.end, event: body.event, selectedBy: owner });
  }
  const factors = signedMemberFactors(fixture.context, [], factorOwnerStarts(fixture), () => undefined, arguments_);
  const first = fixture.bodies[1].absent, right = fixture.arms[0].steps[1].right;
  const ordinary = required(UNIFY_ADJACENT.combine(fixture.context, first, right), "ordinary interior group");
  const payload = composeFactorSource(fixture.context, factory,
    required(factory.native(first), "interior native input"), right);
  const expected = required(factors.project(ordinary), "nonempty original factor projection");
  expect(expected.left).toBe(arguments_[2]);
  expect(expected.right).toBe(arguments_[2]);
  expect(nativeSourceIdentity(ordinary)).toBe(ordinary);
  expect(factors.source(payload)).toBe(expected);
  expect(factors.source(required(factory.native(ordinary), "ordinary interior delegation"))).toBe(expected);
  expectFactorSourceUnforced(payload);
  const selected = factory.materialize(payload);
  expect(nativeSourceIdentity(selected)).toBe(payload);
  expect(factors.project(selected)).toBe(expected);
  expect(factors.source(required(factory.native(selected), "interior reimport"))).toBe(expected);
});

it("keeps actual Event observations bounded across changing native prefix queries", () => {
  function observe(n: number) {
    const parts = ["wait for 30 seconds before rinsing with water"];
    for (let i = 1; i < n; i++) parts.push("wait for 30 seconds after rinsing with warm water");
    const fixture = sources(parts, "and", "en");
    const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
    const leaves = [fixture.bodies[0][0], ...fixture.marked.slice(1).map(row => row[0])];
    const prefixes: { payload: IndependentActionSource; ordinary: HpsgSign; reading: HpsgSign }[] = [];
    let ordinary = leaves[0], payload = required(factory.native(ordinary), "first query source");
    for (let i = 1; i < leaves.length; i++) {
      ordinary = required(UNIFY_ADJACENT.combine(fixture.context, ordinary, leaves[i]), "ordinary growing prefix");
      payload = composeFactorSource(fixture.context, factory, payload, leaves[i]);
      // This actual two-Action mother has the next distinct Event at its front.
      // No SYNSEM shell, replacement predicate, or synthetic Event is supplied.
      const first = i === 1 ? leaves[0] : fixture.bodies[i - 1][0];
      const reading = required(UNIFY_ADJACENT.combine(fixture.context, first, leaves[i]), "ordinary query mother");
      expect(realizesClinicalDaughter(fixture.context, reading.synsem, ordinary.synsem, undefined, true, false)).toBe(true);
      prefixes.push({ payload, ordinary, reading });
    }
    const early = prefixes[0], late = prefixes[prefixes.length - 1];
    expect(realizesClinicalDaughter(fixture.context, late.reading.synsem, early.ordinary.synsem, undefined, true, false)).toBe(false);
    const events = required(ordinary.synsem.cont.eventSelections, "original Event rows");
    expect(events).toHaveLength(n);
    for (let i = 0; i < n; i++)
      expect(events[i]).toBe(required(leaves[i].synsem.cont.eventSelections, "original input Event")[0]);
    const observed = new Set(events);
    for (const row of prefixes)
      observed.add(required(row.reading.synsem.cont.eventSelections, "actual query Event")[0]);
    let reads = 0;
    const restore: { event: HpsgEventSelection; key: "start" | "end"; descriptor: PropertyDescriptor }[] = [];
    try {
      // Only observation is instrumented. Original Event, daughter, owner and
      // source identities and every returned property value remain unchanged.
      for (const event of observed) for (const key of ["start", "end"] as const) {
        const descriptor = required(Object.getOwnPropertyDescriptor(event, key), "actual Event extent property");
        expect("value" in descriptor).toBe(true);
        const value: number = descriptor.value;
        restore.push({ event, key, descriptor });
        Object.defineProperty(event, key, { configurable: true, enumerable: descriptor.enumerable,
          get() { reads++; return value; } });
      }
      for (const row of prefixes) {
        expect(realizesClinicalDaughter(fixture.context, row.reading.synsem, row.payload, undefined, true, false)).toBe(true);
        const owner = selectedActionOrigin(row.payload.lastAction);
        expect(sourceHasActionOrigin(row.payload, owner)).toBe(true);
        expectFactorSourceUnforced(row.payload);
      }
      const growthReads = reads;
      // Reusing an old prefix after the longest lookup must keep its old cut.
      expect(realizesClinicalDaughter(fixture.context, late.reading.synsem, early.payload, undefined, true, false)).toBe(false);
      expect(realizesClinicalDaughter(fixture.context, early.reading.synsem, early.payload, undefined, true, false)).toBe(true);
      expect(sourceHasActionOrigin(early.payload, selectedActionOrigin(late.payload.lastAction))).toBe(false);
      expectFactorSourceUnforced(early.payload);
      return growthReads;
    } finally {
      for (const { event, key, descriptor } of restore) Object.defineProperty(event, key, descriptor);
    }
  }
  const small = observe(8), large = observe(16);
  // These count original Event extent reads, including candidate validation.
  // A fresh prefix scan for each new terminal query exceeds the 16-row bound.
  expect(small).toBeGreaterThan(0);
  expect(small).toBeLessThanOrEqual(80);
  expect(large).toBeLessThanOrEqual(160);
  expect(large).toBeLessThanOrEqual(small * 2 + 16);
});


it("preserves original factor boundaries and clinical owners across a leading marker", () => {
  const fixture = nativeIndependentOwnerReadings(false, true, false, "1 tablet and 2 tablets;");
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const production = required(UNIFY_ADJACENT.restricted, "registered leading production");
  const marker = required(connectorLexicalRule().match(fixture.context, fixture.starts[0] - 1)
    .find(sign => sign.synsem.cont.instructionRelationMarkers?.some(value => value.implicit)),
    "actual leading marker");
  const markerI = required(production.classify(fixture.context, marker, 0), "actual marker interface");
  const markerSource = nativeMarkerSource(marker, markerI);
  const starts = factorOwnerStarts(fixture);
  (starts[marker.span.start] ??= []).push({ sign: marker });
  const arguments_: SignedArgumentSpan[] = [];
  for (const body of fixture.bodies) {
    const owner = selectedActionOrigin(required(body.absent.synsem.valence.instructionActions, "actual body Action")[0]);
    arguments_.push({ start: body.bare.span.start, end: body.event.span.start, owner });
    arguments_.push({ start: body.event.span.start, end: body.event.span.end, event: body.event, selectedBy: owner });
  }
  const factors = signedMemberFactors(fixture.context, [], starts, () => undefined, arguments_);
  const markerProjection = required(factors.project(marker), "ordinary marker factor");
  expect(markerSource.nativeSign).toBe(marker);
  expect(markerSource.semantic).toBe(marker.synsem);
  expect(nativeSourceIdentity(markerSource)).toBe(marker);
  expect("actions" in markerSource).toBe(false);
  expect("events" in markerSource).toBe(false);
  expect(factors.source(markerSource)).toBe(markerProjection);
  const firstOwner = selectedActionOrigin(required(fixture.bodies[0].absent.synsem.valence.instructionActions,
    "first native owner")[0]);
  expect(realizesClinicalDaughter(fixture.context, marker.synsem, marker.synsem, undefined, true, false)).toBe(true);
  expect(realizesClinicalDaughter(fixture.context, marker.synsem, markerSource, undefined, true, false)).toBe(true);
  expect(realizesClinicalDaughter(fixture.context, fixture.bodies[0].absent.synsem, marker.synsem, firstOwner, false, false)).toBe(false);
  expect(realizesClinicalDaughter(fixture.context, fixture.bodies[0].absent.synsem, markerSource, firstOwner, false, false)).toBe(false);
  expect(sourceHasActionOrigin(markerSource, firstOwner)).toBe(false);

  for (const arm of fixture.arms) {
    let body = required(factory.native(arm.steps[0].left), "first actual unmarked source");
    const prefixes: IndependentActionSource[] = [];
    for (const step of arm.steps) {
      body = composeFactorSource(fixture.context, factory, body, step.right);
      prefixes.push(body);
    }
    const ordinary = required(UNIFY_ADJACENT.combine(fixture.context, marker, arm.root), "original leading mother");
    const expectedI = required(markedIndependentActionConstraint(ordinary), "original marked source interface");
    const producing = required(production.compose(fixture.context, markerI, body.producing,
      marker.span.start, body.span.start, body.span.end), "actual leading source operation");
    expect(producing).toStrictEqual(expectedI);
    const source = leadingIndependentActionSource(expectedI, markerSource, body,
      marker.span.start, body.span.start, body.span.end);

    // Both oracles are actual native mothers, constructed before source
    // materialization. Sharing their body vectors does not share their cuts.
    const unmarked = required(factors.project(arm.root), "ordinary body factor");
    const marked = required(factors.project(ordinary), "ordinary leading factor");
    expect(unmarked.left).toBe(arguments_[0]);
    expect(unmarked.right).toBe(arguments_[0]);
    expect(marked.left).toBeUndefined();
    expect(marked.right).toBeUndefined();
    expect(marked).not.toBe(unmarked);
    expect(nativeSourceIdentity(ordinary)).toBe(ordinary);
    expect(nativeSourceIdentity(ordinary)).not.toBe(source);
    expect(factors.source(body)).toBe(unmarked);
    expect(factors.source(source)).toBe(marked);
    expect(source.type).toBe("head-marker-phrase");
    expect(source.span).toStrictEqual(ordinary.span);
    expect(source.span.start).toBe(marker.span.start);
    expect(source.span.start).not.toBe(body.span.start);
    expect(source.terminal).toBe(marker.synsem.cont.instructionRelationMarkers);
    expect(body.terminal).toBeUndefined();
    for (const field of ["actions", "instructions", "events", "directives", "coordinations"] as const)
      expect(source[field]).toBe(body[field]);
    expect(source.site).toBe(body.site);
    expect(source.siteIndices).toBe(body.siteIndices);

    const events = required(ordinary.synsem.cont.eventSelections, "actual marked Events");
    for (let i = 0; i < fixture.bodies.length; i++) {
      const reading = fixture.bodies[i], event = events[i];
      const owner = selectedActionOrigin(required(event.owner, "actual marked Event owner"));
      const other = selectedActionOrigin(required(events[(i + 1) % events.length].owner, "different actual owner"));
      const site = realizesClinicalDaughter(fixture.context, reading.articleSite.synsem, ordinary.synsem, owner, true, false);
      expect(site).toBe(i === arm.owner);
      expect(realizesClinicalDaughter(fixture.context, reading.articleSite.synsem, source, owner, true, false)).toBe(site);
      expect(realizesClinicalDaughter(fixture.context, reading.absent.synsem, ordinary.synsem, owner, false, false)).toBe(true);
      expect(realizesClinicalDaughter(fixture.context, reading.absent.synsem, source, owner, false, false)).toBe(true);
      expect(realizesClinicalDaughter(fixture.context, reading.absent.synsem, ordinary.synsem, other, false, false)).toBe(false);
      expect(realizesClinicalDaughter(fixture.context, reading.absent.synsem, source, other, false, false)).toBe(false);
      expect(sourceHasActionOrigin(source, owner)).toBe(true);
    }
    expect(independentActionConstraint(ordinary)).toBeUndefined();
    expectFactorSourceUnforced(source);
    for (const prefix of prefixes) expectFactorSourceUnforced(prefix);

    const selected = factory.materialize(source);
    expectNativeResult(selected, ordinary);
    expect(nativeSourceIdentity(selected)).toBe(source);
    expect(factors.project(selected)).toBe(marked);
    expect(markedIndependentActionConstraint(selected)).toStrictEqual(expectedI);
    expect(independentActionConstraint(selected)).toBeUndefined();
    expect(body.sign).toBeUndefined();
  }
});

function nativeClinicalDomainFixture() {
  const source = "Apply 1 g to the left calf before breakfast", tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), options: { locale: "en" },
    limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  const at = (text: string) => tokens.findIndex(token => token.sourceStart === source.indexOf(text));
  const amountAt = at("1 g"), siteAt = at("to the"), eventAt = at("before");
  const method = required(methodLexicalRule().match(context, 0).find(sign =>
    sign.span.end === amountAt && sign.synsem.head.method && sign.synsem.valence.instructionActions?.length === 1),
    "actual clinical Method");
  const amount = required(doseLexicalRule().match(context, amountAt).find(sign =>
    sign.span.end === siteAt && sign.synsem.head.dose?.unit), "actual clinical Amount");
  const site = required(siteLexicalRule().match(context, siteAt).find(sign =>
    sign.span.end === eventAt && sign.synsem.valence.site), "actual clinical Site");
  const eventRule = eventConstituentLexicalRule();
  let event = eventRule.match(context, eventAt).find(sign =>
    sign.span.end === tokens.length && sign.synsem.cont.eventSelections?.length === 1);
  if (!event) for (const head of eventRule.match(context, eventAt)) {
    if (head.synsem.cont.eventSyntax?.kind !== "head") continue;
    for (const nominal of eventRule.match(context, head.span.end)) {
      if (nominal.span.end !== tokens.length) continue;
      const actual = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
      if (actual?.synsem.cont.eventSelections?.length === 1) { event = actual; break; }
    }
    if (event) break;
  }
  const selectedEvent = required(event, "actual clinical Event");
  const starts: { sign: HpsgSign }[][] = [];
  for (const sign of [method, amount, site, selectedEvent])
    (starts[sign.span.start] ??= []).push({ sign });
  return { context, method, amount, site, event: selectedEvent, starts };
}

it("retains real clinical slot ownership through the native daughter callback", () => {
  const fixture = nativeClinicalDomainFixture(), alternate = nativeClinicalDomainFixture();
  const domain = required(clinicalDaughterDomains(fixture.context, fixture.starts), "actual clinical daughter domain");
  const native = required(domain.admitsDaughters.native, "clinical native daughter callback");
  for (const [left, right] of [
    [fixture.method, fixture.amount], [fixture.amount, fixture.site], [fixture.site, fixture.event]
  ]) {
    expect(left.span.end).toBe(right.span.start);
    expect(domain.admitsDaughters(left, right)).toBe(true);
    expect(native(left, right)).toBe(true);
  }

  // A fresh lexical read has its own actual Action. Equal wording, span and
  // Method coding cannot replace the Method selected by this domain's Amount.
  expect(alternate.method.span).toStrictEqual(fixture.method.span);
  const owner = selectedActionOrigin(required(fixture.method.synsem.valence.instructionActions, "clinical owner")[0]);
  const other = selectedActionOrigin(required(alternate.method.synsem.valence.instructionActions, "other clinical owner")[0]);
  expect(other).not.toBe(owner);
  expect(domain.admitsDaughters(alternate.method, fixture.amount)).toBe(false);
  expect(native(alternate.method, fixture.amount)).toBe(false);

  function recipient(sign: HpsgSign) {
    const producing = required(preparedTransferConstraint(sign), "actual native Method interface");
    if (producing.stage !== "recipient") throw new TypeError("Expected the original recipient Method");
    return nativePreparedTransferSource(sign, producing, producing.stage);
  }
  const source = recipient(fixture.method), otherSource = recipient(alternate.method);
  expect(source.nativeSign).toBe(fixture.method);
  expect(source.semantic).toBe(fixture.method.synsem);
  expect(nativeSourceIdentity(source)).toBe(fixture.method);
  expect(native(source, fixture.amount)).toBe(true);
  expect(native(otherSource, fixture.amount)).toBe(false);
});

// A registered Activity Time supplies the patient-complement identity arm.
// A provisional nonfinite Activity instead needs a final administration;
// both inventories below come only from the original lexical/native rules.
function nativeCoordinatedClinicalDomainFixture(opaque: boolean) {
  const source = opaque ? "rinse the skin before rinsing and apply to wound after bathing" :
    "rinse the skin before bathing and rinse the wound after bathing";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), options: { locale: "en" },
    limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  const eventRule = eventConstituentLexicalRule(), actionRule = proceduralActionLexicalRule();
  const starts: { sign: HpsgSign }[][] = [];
  const members: {
    method: HpsgSign; site: HpsgSign; time: HpsgSign; located: HpsgSign;
    event: HpsgSign; body: HpsgSign; bare: HpsgSign; candidate?: HpsgSign;
  }[] = [];
  const push = (sign: HpsgSign) => (starts[sign.span.start] ??= []).push({ sign });
  const positions: number[] = [];
  for (let i = 0; i < tokens.length; i++)
    if (tokens[i].original === "rinse" || tokens[i].original === "apply") positions.push(i);
  for (const at of positions) {
    const open = opaque && tokens[at].original === "rinse";
    const method = required(methodLexicalRule().match(context, at).find(sign =>
      sign.span.end === at + 1 && sign.synsem.head.method?.headClass === "administration"), "actual coordinated Method");
    const siteNoun = required(bareSiteLexicalRule().match(context, at + 2)
      .find(sign => sign.span.end === at + 3), "actual coordinated Site noun");
    let site: HpsgSign | undefined;
    if (tokens[at + 1].original === "to") site = siteLexicalRule().match(context, at + 1)
      .find(sign => sign.span.end === at + 3 && !!sign.synsem.valence.site);
    else for (const article of eventRule.match(context, at + 1)) {
      const actual = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, article, siteNoun);
      if (actual?.synsem.valence.site) { site = actual; break; }
    }
    const actualSite = required(site, "actual coordinated Site");
    const head = required(eventRule.match(context, at + 3).find(sign =>
      sign.synsem.cont.eventSyntax?.kind === "head"), "actual coordinated Event head");
    let time: HpsgSign | undefined;
    for (const nominal of eventRule.match(context, at + 4)) {
      if (nominal.span.end !== at + 5) continue;
      const syntax = nominal.synsem.cont.eventSyntax;
      if (syntax?.kind !== "nominal" || syntax.nominal.kind !== (open ? "opaque" : "activity")) continue;
      const actual = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
      if (actual && (open ? !actual.synsem.cont.eventSelections : !!actual.synsem.head.schedule)) {
        time = actual; break;
      }
    }
    const actualTime = required(time, "actual coordinated Time or provisional Activity");
    const located = required(UNIFY_ADJACENT.combine(context, method, actualSite), "original located Method");
    const candidate = open ? required(actionRule.match(context, at + 4).find(sign =>
      sign.span.end === at + 5 && !!sign.synsem.valence.instructionDirectives?.[0]?.activityForm),
    "original nonfinite Activity") : undefined;
    const event = open
      ? required(EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, candidate!), "original selected Activity Event")
      : actualTime;
    const bare = actionRule.match(context, at).find(sign => sign.span.end === at + 3) ?? located;
    const actualBody = required(UNIFY_ADJACENT.combine(context, bare, event), "original coordinated body");
    push(method); push(actualSite);
    if (open) { push(head); push(candidate!); }
    push(actualTime);
    members.push({ method, site: actualSite, time: actualTime, located, candidate, event, body: actualBody, bare });
  }
  const connector = required(connectorLexicalRule().match(context, 5)
    .find(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction"), "actual clinical AND");
  push(connector);
  const domain = required(coordinatedDaughterDomains(context, starts, UNIFY_ADJACENT),
    "actual coordinated clinical daughter domain");
  return { context, starts, members, connector, domain };
}

it("keeps the original selected Event identity in a real coordinated clinical domain", () => {
  const fixture = nativeCoordinatedClinicalDomainFixture(false);
  const alternate = nativeCoordinatedClinicalDomainFixture(false);
  const domain = fixture.domain, native = required(domain.admitsDaughters.native, "coordinated native daughter callback");
  expect(fixture.members).toHaveLength(2);
  for (let i = 0; i < fixture.members.length; i++) {
    const member = fixture.members[i], other = alternate.members[i].event;
    expect(member.time.synsem.head.schedule?.activityTiming).toHaveLength(1);
    expect(member.method.synsem.valence.instructionActions?.[0].args).toHaveLength(2);
    expect(member.located.span.end).toBe(member.event.span.start);
    expect(domain.admitsDaughters(member.located, member.event)).toBe(true);
    expect(native(member.located, member.event)).toBe(true);
    expect(other.span).toStrictEqual(member.event.span);
    expect(other).not.toBe(member.event);
    expect(domain.admitsDaughters(member.located, other)).toBe(false);
    expect(native(member.located, other)).toBe(false);

    const producing = required(preparedTransferConstraint(member.method), "actual recipient Method interface");
    if (producing.stage !== "recipient") throw new TypeError("Expected the original recipient Method");
    const recipient = nativePreparedTransferSource(member.method, producing, producing.stage);
    expect(recipient.nativeSign).toBe(member.method);
    expect(recipient.semantic).toBe(member.method.synsem);
    expect(nativeSourceIdentity(recipient)).toBe(member.method);
    expect(domain.admitsDaughters(member.method, member.site)).toBe(true);
    expect(native(recipient, member.site)).toBe(true);
  }
});

it("keeps eligible native source and marker cuts in the original procedural recipient domain", () => {
  const fixture = nativeCoordinatedClinicalDomainFixture(true);
  const alternate = nativeCoordinatedClinicalDomainFixture(true);
  const domain = fixture.domain, native = required(domain.admitsDaughters.native, "coordinated native daughter callback");
  const first = fixture.members[0], last = fixture.members[1];
  expect(first.candidate?.synsem.valence.instructionDirectives?.[0]?.activityForm).toBe("nonfinite");
  expect(first.time.synsem.cont.eventSelections).toBeUndefined();
  expect(last.method.synsem.head.method?.procedureHead).toBeUndefined();
  expect(last.time.synsem.head.schedule?.activityTiming).toHaveLength(1);

  // This original admission arm permits the separate Event attachment.
  // Its exact completed Activity witness is checked when the whole body joins.
  for (let i = 0; i < fixture.members.length; i++) {
    const member = fixture.members[i], other = alternate.members[i].event;
    expect(other).not.toBe(member.event);
    expect(domain.admitsDaughters(member.located, member.event)).toBe(true);
    expect(native(member.located, member.event)).toBe(true);
    expect(domain.admitsDaughters(member.located, other)).toBe(true);
    expect(native(member.located, other)).toBe(true);
  }

  const right = required(UNIFY_ADJACENT.combine(fixture.context, fixture.connector, last.body),
    "original marked administration");
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const left = required(factory.native(first.body), "actual eligible native Activity body");
  expect(left.nativeSign).toBe(first.body);
  expect(nativeSourceIdentity(left)).toBe(first.body);
  // The final scheduled administration is kept as its actual ordinary daughter.
  // It is outside this producing family's declared source domain.
  expect(independentActionConstraint(last.body)).toBeUndefined();
  const publication = left.sign;
  const columns = slots.map(slot => left[slot]);
  for (const column of columns) if (column instanceof JoinedVector) expect(column.values).toBeUndefined();
  expect(domain.admitsDaughters(first.body, right)).toBe(true);
  expect(native(left, right)).toBe(true);

  const changed = required(UNIFY_ADJACENT.combine(fixture.context, first.bare, alternate.members[0].event),
    "original body containing the other actual Event");
  expect(changed.span).toStrictEqual(first.body.span);
  expect(domain.admitsDaughters(changed, right)).toBe(false);
  expect(native(changed, right)).toBe(false);

  const markerI = required(preparedConjunctionConstraint(fixture.connector), "actual conjunction source interface");
  const marker = nativeMarkerSource(fixture.connector, markerI);
  expect(marker.nativeSign).toBe(fixture.connector);
  expect(nativeSourceIdentity(marker)).toBe(fixture.connector);
  expect("actions" in marker).toBe(false);
  expect(domain.admitsDaughters(first.body, fixture.connector)).toBe(true);
  expect(native(left, fixture.connector)).toBe(true);
  expect(native(first.body, marker)).toBe(true);
  expect(native(left, marker)).toBe(true);
  const markerExpected = domain.admitsDaughters(fixture.connector, last.body);
  expect(native(marker, last.body)).toBe(markerExpected);

  expect(left.sign).toBe(publication);
  for (let i = 0; i < slots.length; i++) {
    expect(left[slots[i]]).toBe(columns[i]);
    const column = columns[i];
    if (column instanceof JoinedVector) expect(column.values).toBeUndefined();
  }
});


it("reopens original measured daughters when their coordinated provisional proof is discarded", () => {
  // The bare measured coordination is already covered by r6-primary; its
  // trailing Course uses the same original duration construction as the
  // competing measured coordination in hpsg-type-system. No Method owner is
  // invented, and only the domain's original complete/discard writers act.
  const source = "1 tablet morning and 2 tablets evening for 7 days", tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), options: { locale: "en" },
    limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  const at = (word: string) => tokens.findIndex(token => token.original === word);
  const morningAt = at("morning"), markerAt = at("and"), secondAt = at("2");
  const eveningAt = at("evening"), courseAt = at("for");
  const amountRule = doseLexicalRule(), timeRule = timingLexicalRule();
  const firstAmount = required(amountRule.match(context, 0).find(sign =>
    sign.span.end === morningAt && !!sign.synsem.head.dose?.unit), "first original bare Amount");
  const firstTime = required(timeRule.match(context, morningAt).find(sign =>
    sign.span.end === markerAt && sign.synsem.head.schedule?.when?.length === 1), "first original Time");
  const marker = required(connectorLexicalRule().match(context, markerAt).find(sign =>
    sign.span.end === secondAt && sign.synsem.cont.coordinationMarker?.coordination === "conjunction"),
  "original measured conjunction");
  const secondAmount = required(amountRule.match(context, secondAt).find(sign =>
    sign.span.end === eveningAt && !!sign.synsem.head.dose?.unit), "second original bare Amount");
  const secondTime = required(timeRule.match(context, eveningAt).find(sign =>
    sign.span.end === courseAt && sign.synsem.head.schedule?.when?.length === 1), "second original Time");
  const course = required(countAndDurationRule().match(context, courseAt).find(sign =>
    sign.span.end === tokens.length && sign.synsem.head.schedule?.duration === 7), "original trailing Course");
  expect(firstAmount.synsem.head.dose?.actionBinding).toBeUndefined();
  expect(secondAmount.synsem.head.dose?.actionBinding).toBeUndefined();
  const starts: { sign: HpsgSign }[][] = [];
  for (const sign of [firstAmount, firstTime, marker, secondAmount, secondTime, course])
    (starts[sign.span.start] ??= []).push({ sign });
  const domain = required(coordinatedDaughterDomains(context, starts, UNIFY_ADJACENT),
    "original measured coordination with a trailing Course");
  const native = required(domain.admitsDaughters.native, "original native daughter admission");
  const publications: {
    target: object; key: unknown; before: unknown; after: unknown;
    actualProvisional: typeof domain.provisional;
  }[] = [];
  // The public context hook observes the original writer after its mutation.
  // It records actual values and does not replace any grammar operation.
  context.writeLiveProperty = (target, key, before, after) => {
    if (target === domain) publications.push({ target, key, before, after,
      actualProvisional: domain.provisional });
  };
  type Read = { current: () => unknown; target?: object; key?: unknown };
  const ordinaryReads: Read[] = [], nativeReads: Read[] = [], intervalReads: Read[] = [];
  function observe(reads: Read[]): NonNullable<HpsgMotherAcceptance["observeLive"]> {
    return (current, target, key) => { reads.push({ current, target, key }); };
  }
  expect(domain.provisional).toBeUndefined();
  expect(domain.admitsDaughters(firstAmount, firstTime, starts, observe(ordinaryReads))).toBe(true);
  expect(native(firstAmount, firstTime, starts, observe(nativeReads))).toBe(true);
  expect(domain.admits(firstAmount.span.start, firstAmount.span.end, observe(intervalReads))).toBe(true);
  const retained = [ordinaryReads, nativeReads, intervalReads].map(reads => required(reads.find(read =>
    read.target === domain && read.key === "provisional"), "actual coordinated provisional observation").current);
  for (const current of retained) expect(current()).toBeUndefined();

  // Complete uses the original registered productions. The common Course
  // stays outside both actual local members, so this writer retains them.
  expect(domain.complete(UNIFY_ADJACENT, UTTERANCE_RULE)).toBeUndefined();
  const provisional = required(domain.provisional, "original provisional measured proof");
  expect(provisional.signs.map(sign => sign.span)).toStrictEqual([
    { start: firstAmount.span.start, end: firstTime.span.end },
    { start: secondAmount.span.start, end: secondTime.span.end }
  ]);
  for (const current of retained) expect(current()).toBe(provisional);
  const created = publications.filter(row => row.key === "provisional");
  expect(created).toHaveLength(1);
  expect(created[0].target).toBe(domain);
  expect(created[0].before).toBeUndefined();
  expect(created[0].after).toBe(provisional);
  expect(created[0].actualProvisional).toBe(provisional);
  expect(domain.admitsDaughters(firstAmount, firstTime)).toBe(false);
  expect(native(firstAmount, firstTime)).toBe(false);
  expect(domain.admits(firstAmount.span.start, firstAmount.span.end)).toBe(false);

  provisional.discard();
  expect(domain.provisional).toBeUndefined();
  for (const current of retained) expect(current()).toBeUndefined();
  const transitions = publications.filter(row => row.key === "provisional");
  expect(transitions).toHaveLength(2);
  expect(transitions[1].target).toBe(domain);
  expect(transitions[1].before).toBe(provisional);
  expect(transitions[1].after).toBeUndefined();
  expect(transitions[1].actualProvisional).toBeUndefined();
  expect(domain.admitsDaughters(firstAmount, firstTime)).toBe(true);
  expect(native(firstAmount, firstTime)).toBe(true);
  expect(domain.admits(firstAmount.span.start, firstAmount.span.end)).toBe(true);
});
