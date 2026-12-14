import "../src/index";
import { expect, it } from "vitest";
import { synsemFeatureStructure } from "../src/hpsg/feature-structure";
import { compareDerivation } from "../src/hpsg/chart";
import { daughterAlternatives } from "../src/hpsg/daughter-relation";
import { NativePacking } from "../src/hpsg/native-relation-admission";
import { constraintForest } from "../src/hpsg/constraint-forest";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { evidenceLength } from "../src/hpsg/evidence-history";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure } from "../src/hpsg/type-system";
import { independentActionPayload, nativeMarkerSource, leadingIndependentActionSource } from "../src/hpsg/unification";
import { nonlocalConditionTarget, selectedFinalArgumentPeriod } from "../src/hpsg/condition-source";
import { JoinedVector, motherSources, nativeSourceIdentity } from "../src/hpsg/source-history";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { EVENT_CONSTITUENT_PHRASE_RULE, eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { independentActionConstraint, markedIndependentActionConstraint } from "../src/hpsg/guarded-directive-domains";
import { selectedEventBindingClosed, inheritedActionEvent, selectedActionOccurrences } from "../src/hpsg/action-binding";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgActiveConstraint, HpsgSign } from "../src/hpsg/signature";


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
      expect(native).not.toBe(last);
      expect(native[0]).toBe(last![0]);
      expect(published).not.toBe(last);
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
  let accepted = 0, excluded = 0;
  for (let i = 0; i < states.length; i++) for (let j = 0; j < states.length; j++) {
    const a = required(factory.native(left[i]), "left native source");
    const b = required(factory.native(right[j]), "right native source");
    const active = production.compose(fixture.context,
      required(independentActionConstraint(left[i]), "left interface"),
      required(independentActionConstraint(right[j]), "right interface"),
      left[i].span.start, right[j].span.start, right[j].span.end);
    const actual = UNIFY_ADJACENT.combine(fixture.context, left[i], right[j]);
    if (i > 0 && j > 0) {
      expect(active).toBeUndefined();
      expect(actual).toBeUndefined();
      excluded++;
      continue;
    }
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
    expect(result.synsem.valence.site).toBe(left[i].synsem.valence.site ?? right[j].synsem.valence.site);
    expect(independentActionConstraint(result)).toEqual(active);
    accepted++;
  }
  expect({ accepted, excluded }).toEqual({ accepted: 5, excluded: 4 });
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
  const forest = constraintForest(fixture.context, { lexicalRules: [], phraseRules: rules },
    new Set(rules), native, fixture.context.limit, compareDerivation, orders);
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
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const production = required(UNIFY_ADJACENT.restricted, "registered production");
  const marker = required(connectorLexicalRule().match(fixture.context, fixture.starts[0] - 1)
    .find(sign => sign.synsem.cont.instructionRelationMarkers?.some(value => value.implicit)),
    "actual leading punctuation");
  const markerI = required(production.classify(fixture.context, marker, 0), "original marker interface");
  const markerSource = nativeMarkerSource(marker, markerI);
  expect(markerSource.nativeSign).toBe(marker);
  expect(markerSource.semantic).toBe(marker.synsem);
  expect("firstAction" in markerSource).toBe(false);
  for (const arm of fixture.arms) {
    let body = required(factory.native(arm.steps[0].left), "original left source");
    const prefixes: typeof body[] = [];
    for (const step of arm.steps) {
      const next = required(factory.native(step.right), "original marked Action");
      const active = required(production.compose(fixture.context, body.producing, next.producing,
        body.span.start, next.span.start, next.span.end), "Action producing interface");
      body = factory.compose(active, body, next, body.span.start, next.span.start, next.span.end);
      prefixes.push(body);
    }
    const original = required(UNIFY_ADJACENT.combine(fixture.context, marker, arm.root), "native marked body");
    const expectedI = required(markedIndependentActionConstraint(original), "native marked interface");
    const producing = required(production.compose(fixture.context, markerI, body.producing,
      marker.span.start, body.span.start, body.span.end), "leading producer");
    expect(producing).toStrictEqual(expectedI);
    const source = leadingIndependentActionSource(expectedI, markerSource, body,
      marker.span.start, body.span.start, body.span.end);
    expect(source.producing).toBe(expectedI);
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
