import { selectedActionOrigin } from "../src/action-origin";
import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
import "../src/index";
import { describe, expect, it, vi } from "vitest";
import { projectSelectedClauseSign, tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { bareSiteLexicalRule } from "../src/hpsg/rules/site-rules";
import { hasTreatmentSiteDaughters, bindTreatmentSiteDaughters } from "../src/hpsg/action-scope";
import { connectorLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { EVENT_CONSTITUENT_PHRASE_RULE, eventConstituentLexicalRule, type HpsgEventSelection } from "../src/hpsg/event-constituents";
import { UNIFY_ADJACENT, procedureEventBoundPayload, procedureMethodBoundPayload, procedureSequenceBoundPayload } from "../src/hpsg/clause-parser";
import { independentActionConstraint, procedureEventInputConstraint, composeProcedureEventConstraint } from "../src/hpsg/guarded-directive-domains";
import { commandRole, independentActionPayload, procedureMethodPayload, detachedProcedureActivity, durationProcedure } from "../src/hpsg/unification";
import type { BoundProcedureMethodSource, IndependentActionSource, NativeMarkerSource, NativeProcedureSequenceSource } from "../src/hpsg/unification";
import { procedureSequenceConstraint, procedureSequenceMarkerConstraint, procedureSequenceConstraintFromAtom,
  composeProcedureSequenceConstraint, type ProcedureSequenceInputConstraint } from "../src/hpsg/procedure-sequence-domains";
import * as selectedGraph from "../src/hpsg/feature-structure";
import { canonicalFeatureStructure, equalFeatureGraphs } from "../src/hpsg/type-system";
import { composeProcedureMethodConstraint, procedureMethodConstraint, procedureMethodInputConstraint } from "../src/hpsg/procedure-method-domains";
import { materializeProcedureMethodSource } from "../src/hpsg/procedure-method-source";
import { EvidenceHistory } from "../src/hpsg/evidence-history";
import { NativePacking, NativePortIndex, nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import { directiveDaughterRelation } from "../src/hpsg/directive-relation";
import { materialize, nativeSourceIdentity, nativeSourceMeaning, motherSources, JoinedVector, sourceLast, SourceCursor,
  type PhaseList } from "../src/hpsg/source-history";
import { ownedClinicalSourceRanges, sourceLength } from "../src/hpsg/chart";
import { hasRegisteredInstructionActionSourcePreference, hasRegisteredInstructionActionWording } from "../src/instruction-locale-providers";
import { getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter } from "../src/instruction-locale-providers";
import { selectedEventBindingClosed, inheritedActionEvent, sourceEventMatches, sourceEventRangeMatches, sourceEventEndsAt, sourceHasAction, sourceHasActionOrigin } from "../src/hpsg/action-binding";
import { utteranceCurrentQuery, utterancePhraseRule } from "../src/hpsg/utterance";
import type { UtteranceSourceCurrent } from "../src/hpsg/utterance";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign, HpsgMotherAcceptance, HpsgSynsem, HpsgInstructionRelation,
  HpsgInstructionDirective, HpsgInstructionFeature, HpsgMethodFeature, HpsgInstructionRelationMarker } from "../src/hpsg/signature";
import type { AdviceFrame, TextRange } from "../src/types";

function required<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) throw new TypeError("Missing actual " + name);
  return value;
}

function expectDirectiveOriginMembership(
  source: IndependentActionSource | NativeProcedureSequenceSource, queries: readonly AdviceFrame[]
) {
  const directives = "procedure" in source ? source.procedure.directives : source.directives;
  const origins = new Set<AdviceFrame>(), cursor = new SourceCursor(directives);
  for (let directive = cursor.next(); directive !== undefined; directive = cursor.next())
    origins.add(selectedActionOrigin(directive.frame));
  for (const query of queries) {
    const origin = selectedActionOrigin(query);
    expect(sourceHasActionOrigin(source, origin)).toBe(origins.has(origin));
  }
}

// Same actual lexical Method and two material Event readings as
// probe-method-native.cjs. The nonfinite head retains its full Action source
// while only the Method token has entered its native Sign's coverage.
function nativeMethodMaterialReadings() {
  const source = "wait for 30 seconds before rinsing with water";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    options: { locale: "en" }, limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  const methodStart = tokens.findIndex(token => token.original === "rinsing");
  const materialStart = tokens.findIndex(token => token.original === "with");
  const methods = methodLexicalRule().match(context, methodStart)
    .filter(sign => sign.type === "method-sign" && sign.span.end === materialStart);
  const rule = eventConstituentLexicalRule();
  const heads = rule.match(context, materialStart)
    .filter(sign => sign.synsem.cont.eventSyntax?.kind === "head");
  const nominals = rule.match(context, materialStart + 1).filter(sign => sign.span.end === tokens.length);
  const events: HpsgSign[] = [];
  for (const head of heads) for (const nominal of nominals) {
    const event = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
    if (event) events.push(event);
  }
  return { context, methods, events };
}

// Original native construction from the saved declaration/native counterexample.
// Both lexical Event readings stay distinct. No chart, replacement Sign,
// edited features, selected representative, or alternate technique evaluator.
function nativeWaitReadings(unframed = false, prefix = "") {
  const source = prefix + "wait for 30 seconds before rinsing with water and wait for 30 seconds after rinsing with warm water";
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    options: { locale: "en" }, limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  const actionRule = proceduralActionLexicalRule(), eventRule = eventConstituentLexicalRule();
  const and = tokens.findIndex(token => token.original === "and");
  const starts = [tokenize(prefix).length, and + 1], bodies: HpsgSign[][] = [];
  const localSources: { action: HpsgSign; event: HpsgSign; mother: HpsgSign }[] = [];
  for (let part = 0; part < starts.length; part++) {
    const start = starts[part], end = part === 0 ? and : tokens.length;
    const eventStart = tokens.findIndex((token, i) => i >= start && i < end &&
      (token.original === "before" || token.original === "after"));
    const actions = actionRule.match(context, start);
    const heads = eventRule.match(context, eventStart)
      .filter(sign => sign.synsem.cont.eventSyntax?.kind === "head");
    let nominals = actionRule.match(context, eventStart + 1).filter(sign => sign.span.end === end);
    if (unframed) {
      nominals = [];
      const withStart = tokens.findIndex((token, i) => i > eventStart && i < end && token.original === "with");
      const activities = eventRule.match(context, eventStart + 1).filter(sign => {
        const syntax = sign.synsem.cont.eventSyntax;
        return syntax?.kind === "nominal" && !syntax.nominal.actionSynsem;
      });
      const materials = eventRule.match(context, withStart + 1).filter(sign => sign.span.end === end);
      const heads = eventRule.match(context, withStart)
        .filter(sign => sign.synsem.cont.eventSyntax?.kind === "head");
      for (const head of heads) for (const material of materials) {
        const selected = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, material);
        if (!selected) continue;
        for (const activity of activities) {
          const nominal = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, activity, selected);
          if (nominal) nominals.push(nominal);
        }
      }
    }
    const events: HpsgSign[] = [];
    for (const head of heads) for (const nominal of nominals) {
      const event = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
      if (event) events.push(event);
    }
    const values: HpsgSign[] = [];
    for (const action of actions) if (action.span.end === eventStart)
      for (const event of events) {
        const value = UNIFY_ADJACENT.combine(context, action, event);
        if (value) { values.push(value); localSources.push({ action, event, mother: value }); }
      }
    bodies.push(values);
  }
  const connectors = connectorLexicalRule().match(context, and)
    .filter(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction");
  return { context, bodies, connectors, localSources };
}

describe("actual independent Action technique source and current query", () => {

  it("constructs the original single Action/Event payload from its two truthful input kinds", () => {
    const fixture = nativeWaitReadings(true);
    const production = required(UNIFY_ADJACENT.restricted, "original adjacent production");
    const equations = UNIFY_ADJACENT.daughterRelation(fixture.context);
    const payload = required(production.nativePayload?.(fixture.context,
      UNIFY_ADJACENT.daughterPorts(fixture.context),
      "left" in equations ? [equations] : equations), "original registered native factory");
    let admitted = 0;
    for (const { action, event, mother } of fixture.localSources) {
      const left = payload.native(action), right = payload.native(event);
      if (!left || !right) continue;
      if (!("kind" in left) || left.kind !== "procedure-action" ||
          !("kind" in right) || right.kind !== "procedure-event")
        throw new TypeError("Original registered factory lost its Procedure input kinds");
      const actionInput = required(production.classify(fixture.context, action, 0), "original Procedure Action interface");
      const eventInput = required(production.classify(fixture.context, event, 1), "original Procedure Event interface");
      expect(actionInput).toEqual(left.producing);
      expect(eventInput).toEqual(right.producing);
      const actionRoles = required(production.daughterRoles?.(actionInput), "actual Action roles");
      const eventRoles = required(production.daughterRoles?.(eventInput), "actual Event roles");
      expect(actionRoles.left & eventRoles.right).not.toBe(0);
      expect(eventRoles.left & actionRoles.right).toBe(0);
      const producing = required(production.compose(fixture.context, actionInput, eventInput,
        action.span.start, event.span.start, event.span.end), "original typed Action/Event equation");
      const accept: HpsgMotherAcceptance = Object.assign(() => true, { native: () => true });
      const selected: NonNullable<HpsgClauseContext["clinicalCache"]["selectedProcedureRuns"]> = { selected: new Map(), accept };
      const local = { governor: action, selected: new Set<NonNullable<HpsgSign["synsem"]["cont"]["eventSelections"]>[number]>() };
      fixture.context.clinicalCache.selectedProcedureRuns = selected;
      fixture.context.clinicalCache.localProcedureArguments = new Map([[event.span.start, local]]);
      const source = required(payload.compose(producing, left, right, action.span.start, event.span.start, event.span.end, accept),
        "original live Action/Event constructor");
      if (!("firstAction" in source) || !("semantic" in source) ||
          !("kind" in source) || source.kind !== "bound-procedure-event")
        throw new TypeError("Original registered factory lost its bound Procedure source");
      const origin = selectedActionOrigin(action.synsem.valence.instructionActions![0]);
      expect(selected.endpoints?.get(origin)).toEqual([source]);
      const sourceSelectedEvent = local.selected.has(event.synsem.cont.eventSelections![0]);
      fixture.context.clinicalCache.selectedProcedureRuns = { selected: new Map(), accept };
      fixture.context.clinicalCache.localProcedureArguments = new Map([[event.span.start, { governor: action, selected: new Set() }]]);
      const observed = required(UNIFY_ADJACENT.combine(fixture.context, action, event, accept), "original live native publication");
      expect(fixture.context.clinicalCache.localProcedureArguments.get(event.span.start)!.selected.has(event.synsem.cont.eventSelections![0]))
        .toBe(sourceSelectedEvent);
      expect(fixture.context.clinicalCache.selectedProcedureRuns.endpoints?.get(origin)).toEqual([observed]);
      expect(left.nativeSign).toBe(action);
      expect(left.semantic).toBe(action.synsem);
      expect(right.nativeSign).toBe(event);
      expect(right.semantic).toBe(event.synsem);
      expect(source.kind).toBe("bound-procedure-event");
      expect(source.nativeSign).toBeUndefined();
      expect(source.sign).toBeUndefined();
      expect(source.actions.length).toBe(1);
      expect(source.instructions.length).toBe(1);
      expect(source.events.length).toBe(1);
      expect(source.semantic).toEqual(mother.synsem);
      expect(source.firstAction).toBe(mother.synsem.valence.instructionActions![0]);
      expect(source.firstDirective).toBe(mother.synsem.valence.instructionDirectives![0]);
      expect(source.fs.features.LEFT_DTR).toBe(action.fs);
      expect(source.fs.features.RIGHT_DTR).toBe(event.fs);
      const materialized = payload.materialize(source);
      expect(independentActionConstraint(materialized)).toEqual(producing);
      expect(materialized.synsem).toBe(source.semantic);
      expect(materialized.evidence).toEqual(mother.evidence);
      expect(materialized.consumedTokenIndices).toEqual(mother.consumedTokenIndices);
      expect(materialized.score).toBe(mother.score);
      admitted++;
    }
    expect(admitted).toBe(3);
    // A nested Action must not enter the narrower ownerless Event
    // constructor. The general local-Activity grammar can still receive it.
    const framed = nativeWaitReadings();
    for (const { event } of framed.localSources)
      expect(procedureEventInputConstraint(event)).toBeUndefined();
  });


  it("continues a raw Procedure source through the original coordinate-Action operation", () => {
    const fixture = nativeWaitReadings(true);
    const first = required(fixture.localSources[0], "first actual Procedure pair");
    const body = required(fixture.bodies[1][0], "second ordinary Procedure body");
    const marker = required(fixture.connectors[0], "authored conjunction");
    const production = required(UNIFY_ADJACENT.restricted, "original adjacent production");
    const equations = UNIFY_ADJACENT.daughterRelation(fixture.context);
    const payload = required(production.nativePayload?.(fixture.context,
      UNIFY_ADJACENT.daughterPorts(fixture.context),
      "left" in equations ? [equations] : equations), "original registered native factory");
    const action = required(payload.native(first.action), "first Procedure Action source");
    const event = required(payload.native(first.event), "first Procedure Event source");
    const initial = required(production.compose(fixture.context, action.producing, event.producing,
      first.action.span.start, first.event.span.start, first.event.span.end), "first Procedure interface");
    const left = required(payload.compose(initial, action, event,
      first.action.span.start, first.event.span.start, first.event.span.end), "raw bound Procedure source");
    if (!("firstAction" in left) || !("kind" in left) || left.kind !== "bound-procedure-event")
      throw new TypeError("Original registered factory lost its raw bound Procedure source");
    expect(left.selection?.construction).toMatchObject({ kind: "head-adjunct", operation: "unify" });
    expect(left.sign).toBeUndefined();

    const marked = required(UNIFY_ADJACENT.combine(fixture.context, marker, body), "ordinary marked right Action");
    const right = required(payload.native(marked), "marked right Action source");
    if (!("firstAction" in right))
      throw new TypeError("Original registered factory lost its marked Action source");
    const producing = required(production.compose(fixture.context, left.producing, right.producing,
      left.span.start, right.span.start, right.span.end), "continued independent Action interface");
    const source = required(payload.compose(producing, left, right,
      left.span.start, right.span.start, right.span.end), "raw Procedure continuation");
    if (!("firstAction" in source))
      throw new TypeError("Original registered factory lost its continued Action source");
    expect(source.selection?.construction.operation).toBe("coordinate-actions");
    expect(source.sign).toBeUndefined();
    expect(left.sign).toBeUndefined();
    expect(source.fs.features.LEFT_DTR).toBe(left.fs);
    expect(source.fs.features.RIGHT_DTR).toBe(marked.fs);

    const originQueries = [left.firstAction, right.firstAction];
    expectDirectiveOriginMembership(left, originQueries);
    expectDirectiveOriginMembership(right, originQueries);
    expectDirectiveOriginMembership(source, originQueries);

    const ordinary = required(UNIFY_ADJACENT.combine(fixture.context, first.mother, marked),
      "original ordinary Procedure coordination");
    const materialized = payload.materialize(source);
    expect(left.sign).toBeUndefined();
    expect(materialized.type).toBe(ordinary.type);
    expect(materialized.construction).toEqual(ordinary.construction);
    expect(materialized.synsem).toEqual(ordinary.synsem);
    expect(materialized.synsem.valence.instructionActions?.[0]).toBe(left.firstAction);
    expect(materialized.synsem.valence.instructionActions?.[1]).toBe(right.firstAction);
    expect(equalFeatureGraphs(materialized.fs, ordinary.fs)).toBe(true);
    expect(materialized.tokens).toEqual(ordinary.tokens);
    expect(materialized.consumedTokenIndices).toEqual(ordinary.consumedTokenIndices);
    expect(materialized.evidence).toEqual(ordinary.evidence);
    expect(materialized.score).toBe(ordinary.score);
    expect(independentActionConstraint(materialized)).toEqual(producing);
  });

  it("retains each unframed Event and row on its own actual Action", () => {
    const fixture = nativeWaitReadings(true);
    expect(fixture.bodies.map(values => values.length)).toEqual([2, 1]);
    const left = required(fixture.bodies[0][0], "first owned unframed Event");
    const differentRow = required(fixture.bodies[0][1], "other native row witness");
    const body = required(fixture.bodies[1][0], "second unframed Event");
    for (const sign of [left, differentRow, body]) {
      const event = required(sign.synsem.cont.eventSelections?.[0], "actual selected Event");
      const owner = required(sign.synsem.valence.instructionActions?.[0], "actual Action");
      expect(event.owner).toBe(owner);
      expect(selectedEventBindingClosed(owner, event)).toBe(true);
      expect(inheritedActionEvent(owner, event)).toBe(true);
      expect(event.daughters[0].nominal.actionSynsem).toBeUndefined();
      expect(event.daughters[0].nominal.adjuncts).toHaveLength(1);
      expect(event.instruction).toBe(sign.synsem.valence.instructions![0]);
      expect(event.instruction!.frames).toBeUndefined();
      expect(owner.args[1]).toBe(event.arguments![0]);
      expect(owner.args[1].role).toBe("time");
      expect(owner.args[1].span).toEqual(event.source);
    }
    // Value-equal native readings keep distinct actual row/Event witnesses.
    // Original unification must not attach one reading's row to the other's
    // derived Action while reusing a shared semantic fact.
    expect(differentRow.synsem.valence.instructions).toEqual(left.synsem.valence.instructions);
    expect(differentRow.synsem.valence.instructions![0]).not.toBe(left.synsem.valence.instructions![0]);
    expect(differentRow.synsem.cont.eventSelections![0]).not.toBe(left.synsem.cont.eventSelections![0]);
    expect(independentActionConstraint(differentRow)).toEqual(independentActionConstraint(left));

    const marker = required(fixture.connectors[0], "authored conjunction");
    const right = required(UNIFY_ADJACENT.combine(fixture.context, marker, body), "marked right Action");
    const a = required(independentActionConstraint(left), "left source");
    const b = required(independentActionConstraint(right), "right source");
    const production = required(UNIFY_ADJACENT.restricted, "original producer");
    const predicted = required(production.compose(fixture.context, a, b,
      left.span.start, right.span.start, right.span.end), "produced source state");
    const mother = required(UNIFY_ADJACENT.combine(fixture.context, left, right), "native conjunction");
    expect(independentActionConstraint(mother)).toEqual(predicted);
    expect(mother.synsem.valence.instructionActions).toHaveLength(2);
    expect(mother.synsem.valence.instructions).toHaveLength(2);
    for (let i = 0; i < 2; i++) {
      const original = i === 0 ? left : body;
      expect(mother.synsem.valence.instructionActions![i]).toBe(original.synsem.valence.instructionActions![0]);
      expect(mother.synsem.cont.eventSelections![i]).toBe(original.synsem.cont.eventSelections![0]);
      expect(mother.synsem.valence.instructions![i]).toBe(original.synsem.valence.instructions![0]);
    }
    expect(mother.fs.features.LEFT_DTR).toBe(left.fs);
    expect(mother.fs.features.RIGHT_DTR).toBe(right.fs);
    expect(mother.score).toBe(left.score + right.score + 1);
  });


  it("retains both native Wait/Wait readings, exact technique endpoints, and the predicted receiving interface", () => {
    const fixture = nativeWaitReadings();
    const production = required(UNIFY_ADJACENT.restricted, "independent source descriptor");
    const receiver = required(utterancePhraseRule(production).restricted, "Utterance descriptor");
    const query = utteranceCurrentQuery(production, receiver, fixture.context);
    function current(sign: HpsgSign): UtteranceSourceCurrent {
      const value = required(query.native(sign), "native current source");
      if (value.stage !== "independent-source") throw new TypeError("Expected actual independent source");
      return value;
    }
    expect(fixture.bodies.map(values => values.length)).toEqual([2, 1]);
    expect(fixture.connectors).toHaveLength(1);
    let observedReadings = 0;
    for (const left of fixture.bodies[0]) for (const body of fixture.bodies[1])
      for (const marker of fixture.connectors) {
        const right = required(UNIFY_ADJACENT.combine(fixture.context, marker, body), "marked right Action");
        const a = required(independentActionConstraint(left), "left source interface");
        const b = required(independentActionConstraint(right), "right source interface");
        const predicted = required(production.compose(fixture.context, a, b,
          left.span.start, right.span.start, right.span.end), "pure source mother");
        const mother = required(UNIFY_ADJACENT.combine(fixture.context, left, right), "native mother");
        // Observe the shared native Event premises in this already-owned
        // construction. A true sample is not an induction proof; false stays
        // a recorded native mode, never a source rejection.
        const eventFacts: object[] = [];
        for (const entry of [{ side: "left", sign: left }, { side: "right", sign: right },
          { side: "mother", sign: mother }]) {
          const actions = required(entry.sign.synsem.valence.instructionActions, "selected Actions");
          const events = required(entry.sign.synsem.cont.eventSelections, "selected Events");
          for (let i = 0; i < events.length; i++) {
            const event = events[i], owner = required(event.owner, "actual Event owner");
            eventFacts.push({ reading: observedReadings, side: entry.side, event: i,
              ownerIndex: actions.indexOf(owner), bindingClosed: selectedEventBindingClosed(owner, event),
              inherited: inheritedActionEvent(owner, event) });
          }
        }
        console.log("native-technique-event-facts", JSON.stringify(eventFacts));
        const path = required(mother.synsem.cont.administrationTechnique, "native technique");
        const leftAction = required(left.synsem.valence.instructionActions, "left Actions")[0];
        const rightAction = required(right.synsem.valence.instructionActions, "right Actions")[0];
        expect(path.kind).toBe("oral-rinse-pending");
        expect(path.head).toBe(leftAction);
        expect(path.complement).toBe(rightAction);
        expect(path.continuation).toBeUndefined();
        expect(mother.synsem.valence.instructionActions).toEqual([leftAction, rightAction]);
        expect(mother.synsem.valence.instructionActions![0]).toBe(leftAction);
        expect(mother.synsem.valence.instructionActions![1]).toBe(rightAction);
        expect(mother.fs.features.LEFT_DTR).toBe(left.fs);
        expect(mother.fs.features.RIGHT_DTR).toBe(right.fs);
        expect(mother.score).toBe(left.score + right.score + 1);

        // The actual successful mother must remain in the declared source
        // family, with the same finite state, source ownership and native rank.
        const observed = required(independentActionConstraint(mother), "native mother source interface");
        expect(predicted).toEqual(observed);
        expect(observed.features).toBe(5);
        expect(observed.owned).toBe(79);
        expect(observed.technique.value).toMatchObject({
          kind: "oral-rinse-pending", head: "bridge", starts: true, ends: true
        });
        expect(observed.key).toContain(observed.technique.key);
        expect(observed.countFreeKey).toContain(observed.technique.key);

        const leftCurrent = current(left), rightCurrent = current(right), native = current(mother);
        const pure = required(query.compose(production, predicted,
          required(query.classify(leftCurrent), "left current interface"),
          required(query.classify(rightCurrent), "right current interface"),
          left.span.start, right.span.start, right.span.end), "pure current interface");
        const selected = required(query.transfer(production, predicted, leftCurrent, rightCurrent,
          left.span.start, right.span.start, right.span.end), "selected current transfer");
        expect(query.classify(selected)).toEqual(pure);
        expect(query.classify(native)).toEqual(pure);
        if (selected.stage !== "independent-source") throw new TypeError("Expected transferred source");
        expect(selected.source).toBe(predicted);
        expect(selected.owner.tail).toBe(rightAction);
        expect(native.owner.tail).toBe(rightAction);
        expect(query.project(production, predicted, pure, mother.span.start, mother.span.end))
          .not.toBeNull();
        expect(query.project(production, predicted, pure, mother.span.start, mother.span.end))
          .toBeDefined();
        observedReadings++;
      }
    expect(observedReadings).toBe(2);
  });
});




describe("actual Method and local material source", () => {
  it("retains both native Event readings and the original Method, Action, row and source proof", () => {
    const fixture = nativeMethodMaterialReadings();
    expect(fixture.methods).toHaveLength(1);
    expect(fixture.events).toHaveLength(2);
    const methodSign = fixture.methods[0];
    const inputMethod = required(methodSign.synsem.head.method, "native lexical Method");
    const inputAction = required(methodSign.synsem.valence.instructionActions?.[0], "Method's actual nominated Action");
    const payload = procedureMethodBoundPayload(fixture.context);
    const left = required(payload.native(methodSign), "declared actual Method source");
    expect(left.nativeSign).toBe(methodSign);
    expect(left.semantic).toBe(methodSign.synsem);
    expect(left.producing).toMatchObject({ kind: "procedure-method", members: 1, rows: 0, features: 3, owned: 7 });
    expect(inputMethod.sourceRange).toEqual({ start: 27, end: 34 });
    expect(inputAction.span).toEqual({ start: 27, end: 45 });
    const completedReadings = [];
    for (const eventSign of fixture.events) {
      const inputEvent = required(eventSign.synsem.cont.eventSelections?.[0], "native material Event");
      const argument = required(inputEvent.arguments?.[0], "selected material argument");
      const right = required(payload.native(eventSign), "declared actual material source");
      expect(right.nativeSign).toBe(eventSign);
      expect(right.semantic).toBe(eventSign.synsem);
      expect(right.producing).toMatchObject({ kind: "procedure-material", members: 0, rows: 1, features: 2, owned: 9 });
      const producing = required(composeProcedureMethodConstraint(left.producing, right.producing),
        "native Method/material equation");
      expect(producing).toMatchObject({ kind: "procedure-atom", members: 1, rows: 1, features: 4, owned: 16 });
      const ordinary = required(UNIFY_ADJACENT.combine(fixture.context, methodSign, eventSign),
        "original finalized native Method/material construction");
      const receiver = utterancePhraseRule(UNIFY_ADJACENT.restricted);
      const observer = receiver.restricted!;
      const observed = observer.classify(fixture.context, ordinary, 0, 12);
      const project = required(compileDaughterPlan(receiver, fixture.context).constraint?.project,
        "original Method/material receiving interface");
      const projected = required(project(UNIFY_ADJACENT.restricted!, producing, methodSign.span.start, eventSign.span.end),
        "nonfinite material observer");
      expect((projected as { nativeConstraints?: unknown }).nativeConstraints)
        .toEqual((observed as { nativeConstraints?: unknown }).nativeConstraints);
      expect(observer.daughterRoles?.(projected)).toEqual(observer.daughterRoles?.(observed));
      const accepted: object[] = [];
      const accept: HpsgMotherAcceptance = Object.assign(() => true, {
        native(source: object) { accepted.push(source); return true; }
      });
      const source = required(payload.compose(producing, left, right,
        methodSign.span.start, eventSign.span.start, eventSign.span.end, accept),
        "original live Method/material source");
      expect(accepted).toEqual([source]);
      expect(source.conditionInput.synsem).toBe(source.semantic);
      expect(source.conditionInput.span).toBe(source.span);
      expect(source.conditionInput.tokens).toBe(source.tokens);
      if (!("history" in source.conditionInput)) throw new Error("native Method condition input lost its history");
      expect(source.conditionInput.history).toBe(source.history);
      expect(nativeSourceMeaning(source)).toBe(source.semantic);
      expect(source.kind).toBe("bound-procedure-method");
      expect(source.nativeSign).toBeUndefined();
      expect(source.sign).toBeUndefined();
      expect(source.semantic.head.method).toBe(inputMethod);
      const retainedMethod = required(source.method, "declared growing Method range source");
      expect(materializeProcedureMethodSource(retainedMethod)).toBe(inputMethod);
      expect(retainedMethod.fields).toBe(inputMethod);
      expect(source.semantic.valence.instructionActions).toHaveLength(1);
      expect(source.semantic.valence.instructions).toHaveLength(1);
      expect(source.semantic.cont.eventSelections).toHaveLength(1);
      const action = required(source.semantic.valence.instructionActions?.[0], "completed actual Action");
      const row = required(source.semantic.valence.instructions?.[0], "completed local row");
      const local = required(row.frames?.[0], "local Event frame");
      const event = required(source.semantic.cont.eventSelections?.[0], "completed selected Event");
      expect(action.args).toHaveLength(1);
      expect(local.args).toHaveLength(1);
      expect(action.args[0]).toBe(argument);
      expect(event.arguments?.[0]).toBe(argument);
      expect(local.args[0]).toBe(argument);
      expect(event.owner).toBe(action);
      expect(event.instruction).toBe(row);
      expect(local).not.toBe(action);
      expect(selectedActionOrigin(local)).toBe(selectedActionOrigin(action));
      expect(action.span).toEqual(inputAction.span);
      expect(action.sourceText).toBe(inputAction.sourceText);
      expect(local.span).toEqual(inputEvent.source);
      expect(local.sourceText).toBe(inputEvent.sourceText);
      expect(row.attachment).toBe("administration");
      expect(row.wordingIntent).toBe("selected-action-or-source");
      const lowered = projectSelectedClauseSign(fixture.context.state.input, fixture.context.state.tokens,
        ordinary, fixture.context.options);
      expect(lowered.additionalInstructions).toContainEqual(expect.objectContaining({ text: "Rinse with water" }));
      // Compare with ordinary original finalization, including the graph and
      // source proof. The source never stands in for a fabricated mother Sign.
      expect(source.semantic).toEqual(ordinary.synsem);
      expect(source.fs).toEqual(ordinary.fs);
      expect(source.fs.features.LEFT_DTR).toBe(methodSign.fs);
      expect(source.fs.features.RIGHT_DTR).toBe(eventSign.fs);
      expect(source.type).toBe(ordinary.type);
      expect(source.span).toEqual(ordinary.span);
      expect(source.traits.construction).toEqual(ordinary.construction);
      expect(source.score).toBe(ordinary.score);
      expect(materialize(source.tokens)).toEqual(ordinary.tokens);
      expect(materialize(source.coverage)).toEqual(ordinary.consumedTokenIndices);
      if (!(source.history instanceof EvidenceHistory)) throw new TypeError("Missing original native construction history");
      expect(source.history.read()).toEqual(ordinary.evidence);
      expect(sourceLength(ownedClinicalSourceRanges(ordinary), ordinary.tokens)).toBe(producing.owned);
      const published = payload.materialize(source);
      expect(published.synsem).toBe(source.semantic);
      expect(published.fs).toBe(source.fs);
      expect(published.synsem.head.method).toBe(inputMethod);
      expect(published.synsem.cont.eventSelections?.[0]).toBe(event);
      expect(published.synsem.valence.instructions?.[0]).toBe(row);
      expect(published).toEqual(ordinary);
      expect(payload.materialize(source)).toBe(published);
      expect(motherSources.get(published)?.nativePayload).toBe(source);
      expect(nativeSourceIdentity(published)).toBe(source);
      completedReadings.push({ event, row,
        ordinaryEvent: required(ordinary.synsem.cont.eventSelections?.[0], "ordinary completed Event"),
        ordinaryRow: required(ordinary.synsem.valence.instructions?.[0], "ordinary completed row") });
    }
    expect(completedReadings).toHaveLength(2);
    expect(fixture.events[0]).not.toBe(fixture.events[1]);
    // Distinct native proof Signs may share the same selected Event. Preserve
    // exactly the alias relationships observed in their ordinary results.
    const [first, second] = completedReadings;
    expect(first.event === second.event).toBe(first.ordinaryEvent === second.ordinaryEvent);
    expect(first.row === second.row).toBe(first.ordinaryRow === second.ordinaryRow);
  });

  it("leaves a supplied authored-source preference open without invoking it", () => {
    const fixture = nativeMethodMaterialReadings();
    expect(fixture.methods).toHaveLength(1);
    const method = fixture.methods[0];
    expect(procedureMethodConstraint(fixture.context, method)).toBeDefined();
    const payload = procedureMethodPayload(fixture.context.deps,
      sign => procedureMethodInputConstraint(fixture.context, sign));
    const original = getInstructionActionLocaleAdapter("en");
    let calls = 0;
    try {
      registerInstructionActionLocaleAdapter({ ...original, prefersAuthoredAction() { calls++; return true; } });
      // The prior composite-wording check alone cannot see this source hook.
      expect(hasRegisteredInstructionActionWording("en", false)).toBe(false);
      expect(hasRegisteredInstructionActionSourcePreference("en")).toBe(true);
      expect(procedureMethodConstraint(fixture.context, method)).toBeUndefined();
      expect(payload.native(method)).toBeUndefined();
      expect(calls).toBe(0);
    } finally {
      // Registration merges optional hooks, so explicitly restore an absent
      // hook as well as the original renderer and other actual callbacks.
      registerInstructionActionLocaleAdapter({ ...original, prefersAuthoredAction: original.prefersAuthoredAction });
    }
    expect(getInstructionActionLocaleAdapter("en").prefersAuthoredAction).toBe(original.prefersAuthoredAction);
  });
});


type SparseFixtureMember =
  { kind: "action"; sign: HpsgSign } |
  { kind: "method"; method: HpsgSign; events: HpsgSign[] };

// The actual lexical/construction path used by probe-sparse-method-current.cjs.
// Only the ordinary control below constructs intermediate mother Signs.
function nativeSparseProcedureReadings(parts: readonly string[], links: readonly string[], prefix = "", suffix = "") {
  const text = prefix + parts.map((part, i) => part + (i < links.length ? " " + links[i] + " " : "")).join("") + suffix;
  const tokens = tokenize(text);
  const context: HpsgClauseContext = {
    state: new ParserState(text, tokens), tokens, rawTokens: lexInput(text),
    options: { locale: "en" }, limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => text.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  const actions = proceduralActionLexicalRule(), methods = methodLexicalRule();
  const events = eventConstituentLexicalRule(), connectors = connectorLexicalRule();
  const members: SparseFixtureMember[] = [], markers: HpsgSign[] = [];
  const prefixLength = tokenize(prefix).length;
  let start = prefixLength;
  for (let i = 0; i < parts.length; i++) {
    const end = start + tokenize(parts[i]).length;
    const actionReadings = actions.match(context, start).filter(sign => sign.span.end === end &&
      procedureSequenceConstraint(context, sign) !== undefined);
    if (actionReadings.length) {
      const complete = actionReadings.find(sign => sign.evidence.some(value =>
        value.rule === "hpsg.lex.patientInstruction.procedure")) ?? actionReadings[0];
      members.push({ kind: "action", sign: complete });
    } else {
      const heads = methods.match(context, start).filter(sign => sign.span.end === start + 1);
      const withHeads = events.match(context, start + 1)
        .filter(sign => sign.synsem.cont.eventSyntax?.kind === "head");
      const nominals = events.match(context, start + 2).filter(sign => sign.span.end === end);
      const readings: HpsgSign[] = [];
      for (const head of withHeads) for (const nominal of nominals) {
        const event = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
        if (event?.span.end === end) readings.push(event);
      }
      expect(heads).toHaveLength(1);
      expect(readings).toHaveLength(2);
      expect(readings[0]).not.toBe(readings[1]);
      members.push({ kind: "method", method: heads[0], events: readings });
    }
    if (i < links.length) {
      const readings = connectors.match(context, end).filter(sign => sign.span.end === end + 1);
      expect(readings).toHaveLength(1);
      markers.push(readings[0]);
    }
    start = end + (i < links.length ? 1 : 0);
  }
  const bodyEnd = tokens.length - tokenize(suffix).length;
  expect(start).toBe(bodyEnd);
  return { context, tokens: prefixLength || suffix ? tokens.slice(prefixLength, bodyEnd) : tokens, members, markers };
}

function expectRetainedColumn<T>(source: PhaseList<T> | undefined, expected: readonly T[]): void {
  const cursor = new SourceCursor(source ?? []);
  for (const value of expected) expect(cursor.next()).toBe(value);
  expect(cursor.next()).toBeUndefined();
}

function expectUnmaterializedVector(source: unknown): void {
  const pending = [source];
  while (pending.length) {
    const value = pending.pop();
    if (!(value instanceof JoinedVector)) continue;
    expect(value.values).toBeUndefined();
    pending.push(value.right, value.left);
  }
}

function expectUnpublishedProcedureColumns(source: NativeProcedureSequenceSource): void {
  const body = source.procedure;
  for (const column of [body.actions, body.directives, body.instructions, body.events,
    body.relations, body.method?.ranges]) expectUnmaterializedVector(column);
  if (body.method?.kind === "merged-method") expect(body.method.method).toBeUndefined();
}

type SparseNativeOperand = NativeProcedureSequenceSource | NativeMarkerSource | BoundProcedureMethodSource;
type SparseNativeStep = { source: SparseNativeOperand; producing: ProcedureSequenceInputConstraint };

function compareSparseProcedure(
  fixture: ReturnType<typeof nativeSparseProcedureReadings>, eventReading: number,
  association: "left" | "right" | "prepend", features: number,
  inspect?: (source: NativeProcedureSequenceSource, ordinary: HpsgSign) => void,
  observeSource?: (source: NativeProcedureSequenceSource, actions: readonly AdviceFrame[],
    events: readonly HpsgEventSelection[], rows: readonly HpsgInstructionFeature[]) => void,
  observeConstructed?: (source: NativeProcedureSequenceSource) => void
) {
  const { context } = fixture;
  const payload = procedureSequenceBoundPayload(context), methods = procedureMethodBoundPayload(context);
  const accepted: object[] = [], publications: unknown[] = [];
  const accept: HpsgMotherAcceptance = Object.assign(() => true, {
    native(source: object) { accepted.push(source); return true; }
  });
  const constructions: NativeProcedureSequenceSource[] = [], atoms: BoundProcedureMethodSource[] = [];
  const bodies: HpsgSynsem[] = [], inherited: HpsgInstructionRelation[] = [];
  const originalDeferred = selectedGraph.deferSelectedSynsem;
  const deferred = vi.spyOn(selectedGraph, "deferSelectedSynsem").mockImplementation((publish, native) =>
    originalDeferred(() => {
      publications.push(native?.());
      return publish();
    }, native));
  let result: SparseNativeStep | undefined;
  try {
    const leaves: SparseNativeStep[] = fixture.members.map(member => {
      if (member.kind === "action") {
        const producing = required(procedureSequenceConstraint(context, member.sign), "native Action sequence interface");
        const source = required(payload.native(member.sign), "actual Action source");
        if (source.kind !== "procedure-sequence") throw new TypeError("Expected actual Action body");
        expect(source.nativeSign).toBe(member.sign);
        bodies.push(member.sign.synsem);
        return { source, producing };
      }
      const eventSign = required(member.events[eventReading], "selected native material proof");
      const left = required(methods.native(member.method), "actual Method input");
      const right = required(methods.native(eventSign), "actual material input");
      const atom = required(composeProcedureMethodConstraint(left.producing, right.producing), "Method/material interface");
      const before = accepted.length;
      const source = required(methods.compose(atom, left, right,
        member.method.span.start, eventSign.span.start, eventSign.span.end, accept), "actual Method/material source");
      expect(accepted.length).toBe(before + 1);
      expect(accepted[before]).toBe(source);
      expect(source.nativeSign).toBeUndefined();
      expect(source.sign).toBeUndefined();
      expect(source.fs.features.LEFT_DTR).toBe(member.method.fs);
      expect(source.fs.features.RIGHT_DTR).toBe(eventSign.fs);
      expect(source.semantic.head.method).toBe(member.method.synsem.head.method);
      const action = required(source.semantic.valence.instructionActions?.[0], "selected Method Action");
      const row = required(source.semantic.valence.instructions?.[0], "selected local material row");
      const local = required(row.frames?.[0], "Event-local material frame");
      const event = required(source.semantic.cont.eventSelections?.[0], "completed material Event");
      const originalEvent = required(eventSign.synsem.cont.eventSelections?.[0], "original material Event");
      const argument = required(originalEvent.arguments?.[0], "actual selected material argument");
      expect(action.args[0]).toBe(argument);
      expect(local.args[0]).toBe(argument);
      expect(event.arguments?.[0]).toBe(argument);
      expect(event.owner).toBe(action);
      expect(event.instruction).toBe(row);
      expect(event.source).toBe(originalEvent.source);
      expect(local).not.toBe(action);
      expect(action.span).toEqual(member.method.synsem.valence.instructionActions![0].span);
      expect(local.span).toEqual(originalEvent.source);
      expect(selectedActionOrigin(local)).toBe(selectedActionOrigin(action));
      atoms.push(source);
      bodies.push(source.semantic);
      return { source, producing: required(procedureSequenceConstraintFromAtom(atom), "completed Method sequence interface") };
    });
    const markers: SparseNativeStep[] = fixture.markers.map(sign => {
      const producing = required(procedureSequenceMarkerConstraint(sign), "actual Before/After interface");
      const source = required(payload.native(sign), "actual Before/After source");
      if (source.kind !== "marker") throw new TypeError("Expected the actual connector source");
      expect(source.nativeSign).toBe(sign);
      expect(source.semantic).toBe(sign.synsem);
      return { source, producing };
    });
    function join(left: SparseNativeStep, right: SparseNativeStep): SparseNativeStep {
      const producing = required(composeProcedureSequenceConstraint(context, left.producing, right.producing),
        "original sparse sequence interface");
      const before = accepted.length;
      const source = required(payload.compose(producing, left.source, right.source,
        left.source.span.start, right.source.span.start, right.source.span.end, accept), "live sparse sequence source");
      expect(accepted.length).toBe(before + 1);
      expect(accepted[before]).toBe(source);
      expect(source.nativeSign).toBeUndefined();
      expect(source.sign).toBeUndefined();
      expect(source.fs.features.LEFT_DTR).toBe(left.source.fs);
      expect(source.fs.features.RIGHT_DTR).toBe(right.source.fs);
      expect(selectedGraph.selectedFeatureSource(required(source.fs.features.SYNSEM, "selected source AVM"))).toBe(source);
      expectUnpublishedProcedureColumns(source);
      const relations = new SourceCursor(source.procedure.relations ?? []);
      for (let edge = relations.next(); edge !== undefined; edge = relations.next()) inherited.push(edge);
      constructions.push(source);
      observeConstructed?.(source);
      expectUnpublishedProcedureColumns(source);
      expect(publications).toEqual([]);
      return { source, producing };
    }
    if (association === "prepend") {
      result = leaves[leaves.length - 1];
      for (let i = leaves.length - 2; i >= 0; i--)
        result = join(leaves[i], join(markers[i], result));
    } else {
      result = leaves[0];
      for (let i = 1; i < leaves.length; i++) result = association === "right"
        ? join(result, join(markers[i - 1], leaves[i]))
        : join(join(result, markers[i - 1]), leaves[i]);
    }
    const originQueries: AdviceFrame[] = [];
    for (const body of bodies)
      for (const action of body.valence.instructionActions ?? []) originQueries.push(action);
    expect(deferred).toHaveBeenCalled();
    expect(publications).toEqual([]);
    for (const source of constructions) {
      expectDirectiveOriginMembership(source, originQueries);
      expect(source.sign).toBeUndefined();
      expectUnpublishedProcedureColumns(source);
    }
  } finally {
    deferred.mockRestore();
  }

  const selected = required(result, "complete retained sequence");
  if (selected.source.kind !== "procedure-sequence" || selected.producing.kind !== "procedure-sequence")
    throw new TypeError("Expected the completed sparse sequence");
  const source = selected.source, producing = selected.producing;
  const actions: AdviceFrame[] = [], directives: HpsgInstructionDirective[] = [];
  const rows: HpsgInstructionFeature[] = [], events: HpsgEventSelection[] = [];
  for (const body of bodies) {
    for (const action of body.valence.instructionActions ?? []) actions.push(action);
    for (const directive of body.valence.instructionDirectives ?? []) directives.push(directive);
    for (const row of body.valence.instructions ?? []) rows.push(row);
    for (const event of body.cont.eventSelections ?? []) events.push(event);
  }
  const originalMethods: HpsgMethodFeature[] = [], ranges: TextRange[] = [];
  for (const member of fixture.members) {
    if (member.kind !== "method") continue;
    const method = required(member.method.synsem.head.method, "lexical Method record");
    originalMethods.push(method);
    if (method.sourceRanges) {
      for (const range of method.sourceRanges) ranges.push(range);
    } else ranges.push(required(method.sourceRange, "lexical Method source"));
  }
  expect(producing).toMatchObject({ members: actions.length, directives: actions.length,
    rows: rows.length, events: events.length, relations: actions.length - 1, features });
  expectRetainedColumn(source.procedure.actions, actions);
  expectRetainedColumn(source.procedure.directives, directives);
  expectRetainedColumn(source.procedure.instructions, rows);
  expectRetainedColumn(source.procedure.events, events);
  expectRetainedColumn(source.procedure.method?.ranges, ranges);
  const methodSources = source.procedure.method ? [source.procedure.method] : [];
  const retainedMethods: typeof originalMethods = [];
  while (methodSources.length) {
    const method = methodSources.pop()!;
    if (method.kind === "native-method") retainedMethods.push(method.method);
    else methodSources.push(method.right, method.left);
  }
  expectRetainedColumn(retainedMethods, originalMethods);
  expect(source.procedure.firstAction).toBe(actions[0]);
  expect(source.procedure.lastAction).toBe(actions[actions.length - 1]);
  const lastDirective = required(sourceLast(source.procedure.directives), "actual final retained Directive");
  expect(lastDirective).toBe(directives[directives.length - 1]);
  expect(lastDirective.frame).toBe(source.procedure.lastAction);
  expect(source.procedure.firstActionRange).toBe(selectedActionOrigin(actions[0]).span);
  expect(source.procedure.lastActionRange).toBe(selectedActionOrigin(actions[actions.length - 1]).span);
  expect(source.terminal).toBeUndefined();

  if (observeSource) {
    // Expected records above came from the actual lexical/bound atoms before
    // composition. The observer must not publish the retained source to read them.
    expectUnpublishedProcedureColumns(source);
    expect(publications).toEqual([]);
    observeSource(source, actions, events, rows);
    expectUnpublishedProcedureColumns(source);
    expect(publications).toEqual([]);
    expect(source.sign).toBeUndefined();
  }

  // Build the ordinary control independently, using only the same actual
  // lexical leaves. No retained prefix is published to construct this side.
  const ordinaryJoin = (left: HpsgSign, right: HpsgSign) =>
    required(UNIFY_ADJACENT.combine(context, left, right), "ordinary original sequence operation");
  const ordinaryBodies = fixture.members.map(member => member.kind === "action" ? member.sign
    : ordinaryJoin(member.method, member.events[eventReading]));
  const receiving = required(directiveDaughterRelation(context), "original directive receiving relation");
  const term = required(receiving.sourceTerm, "original native directive projection");
  let nextSource = 0;
  function ordinarySequenceJoin(left: HpsgSign, right: HpsgSign): HpsgSign {
    const ordinary = ordinaryJoin(left, right);
    const native = required(constructions[nextSource++], "matching retained construction");
    expect(native.span).toEqual(ordinary.span);
    expect(term(native, true), "original left directive term").toBe(receiving.left(ordinary));
    expect(term(native, false), "original right directive term").toBe(receiving.right(ordinary));
    expect(native.sign).toBeUndefined();
    return ordinary;
  }
  let ordinary: HpsgSign;
  if (association === "prepend") {
    ordinary = ordinaryBodies[ordinaryBodies.length - 1];
    for (let i = ordinaryBodies.length - 2; i >= 0; i--)
      ordinary = ordinarySequenceJoin(ordinaryBodies[i], ordinarySequenceJoin(fixture.markers[i], ordinary));
  } else {
    ordinary = ordinaryBodies[0];
    for (let i = 1; i < ordinaryBodies.length; i++) ordinary = association === "right"
      ? ordinarySequenceJoin(ordinary, ordinarySequenceJoin(fixture.markers[i - 1], ordinaryBodies[i]))
      : ordinarySequenceJoin(ordinarySequenceJoin(ordinary, fixture.markers[i - 1]), ordinaryBodies[i]);
  }
  expect(nextSource).toBe(constructions.length);
  expect(publications).toEqual([]);
  for (const prefix of constructions) expect(prefix.sign).toBeUndefined();
  expect(producing.owned).toBe(sourceLength(ownedClinicalSourceRanges(ordinary), ordinary.tokens));
  const ordinaryDirectives = required(ordinary.synsem.valence.instructionDirectives, "ordinary closed Directive heads");
  for (const directive of ordinaryDirectives) {
    for (const boundary of [directive.head.start, directive.head.start + 1]) {
      expect(lastDirective.head.start >= boundary)
        .toBe(ordinaryDirectives.some(candidate => candidate.head.start >= boundary));
    }
  }

  for (const before of [false, true])
    expect(commandRole(source, before)).toBe(commandRole(ordinary, before));
  inspect?.(source, ordinary);
  expect(publications).toEqual([]);
  expectUnpublishedProcedureColumns(source);
  const published = payload.materialize(source);
  expect(publications).toEqual([source]);
  expect(published.synsem).toEqual(ordinary.synsem);
  expect(canonicalFeatureStructure(published.fs)).toEqual(canonicalFeatureStructure(ordinary.fs));
  expect(published.fs).toBe(source.fs);
  expect(published.type).toBe(ordinary.type);
  expect(published.span).toEqual(ordinary.span);
  expect(published.construction).toEqual(ordinary.construction);
  expect(published.score).toBe(ordinary.score);
  expect(published.evidence).toEqual(ordinary.evidence);
  expect(published.consumedTokenIndices).toEqual(ordinary.consumedTokenIndices);
  expect(published.consumedTokenIndices).toEqual(fixture.tokens.map(token => token.index));
  expect(published.tokens).toEqual(ordinary.tokens);
  for (let i = 0; i < fixture.tokens.length; i++) expect(published.tokens[i]).toBe(fixture.tokens[i]);
  expect(published.warnings).toEqual(ordinary.warnings);
  expect(published.siteTokenIndices).toEqual(ordinary.siteTokenIndices);
  expect(published.selectedScheduleDaughters).toEqual(ordinary.selectedScheduleDaughters);
  expectRetainedColumn(published.synsem.valence.instructionActions, actions);
  expectRetainedColumn(published.synsem.valence.instructionDirectives, directives);
  expectRetainedColumn(published.synsem.valence.instructions, rows);
  expectRetainedColumn(published.synsem.cont.eventSelections, events);
  const relations = required(published.synsem.cont.instructionRelations, "published native Before/After edges");
  expect(relations).toHaveLength(actions.length - 1);
  for (const edge of inherited) expect(relations.indexOf(edge) >= 0).toBe(true);
  for (let i = 0; i < relations.length; i++) {
    const marker = fixture.markers[i].synsem.cont.instructionRelationMarkers![0];
    expect(relations[i].kind).toBe(marker.kind);
    expect(relations[i].sourceRange).toBe(marker.sourceRange);
    expect(relations[i].from.action).toBe(actions[i]);
    expect(relations[i].to.action).toBe(actions[i + 1]);
    expect(relations[i].from.sourceRange).toBe(selectedActionOrigin(actions[i]).span);
    expect(relations[i].to.sourceRange).toBe(selectedActionOrigin(actions[i + 1]).span);
  }
  if (!originalMethods.length) {
    expect(published.synsem.head.method).toBeUndefined();
    expect(ordinary.synsem.head.method).toBeUndefined();
  } else {
    const method = required(published.synsem.head.method, "published original Method selection");
    expect(method).toEqual(ordinary.synsem.head.method);
    expect(method.sourceRange).toBe(ordinary.synsem.head.method!.sourceRange);
    if (originalMethods.length === 1) {
      expect(method).toBe(originalMethods[0]);
      expect(method.sourceRanges).toBeUndefined();
    } else expectRetainedColumn(method.sourceRanges, ranges);
  }
  const path = source.procedure.path;
  expect(published.synsem.cont.administrationTechnique).toBe(path);
  expect(path).toEqual(ordinary.synsem.cont.administrationTechnique);
  expect(source.procedure.technique.key).toBe(producing.technique.key);
  if (producing.technique.path) {
    const selectedPath = required(path, "original selected technique path");
    const points = producing.technique.path;
    expect(selectedPath.head).toBe(actions[points.head.position]);
    expect(selectedPath.complement).toBe(actions[points.complement.position]);
    expect(selectedPath.continuation).toBe(points.continuation ? actions[points.continuation.position] : undefined);
  } else expect(path).toBeUndefined();
  for (const atom of atoms) expect(atom.sign).toBeUndefined();
  for (const prefix of constructions) if (prefix !== source) {
    expect(prefix.sign).toBeUndefined();
    if (association !== "prepend") expectUnpublishedProcedureColumns(prefix);
    else {
      // A leading Wait adds no Event/row/Method. Only exact final-column
      // aliases can be published by the one real final publication above.
      for (const key of ["actions", "directives", "instructions", "events", "relations"] as const)
        if (prefix.procedure[key] !== source.procedure[key]) expectUnmaterializedVector(prefix.procedure[key]);
      if (prefix.procedure.method !== source.procedure.method) {
        expectUnmaterializedVector(prefix.procedure.method?.ranges);
        if (prefix.procedure.method?.kind === "merged-method") expect(prefix.procedure.method.method).toBeUndefined();
      }
    }
  }
  expect(publications).toEqual([source]);
  expect(payload.materialize(source)).toBe(published);
  expect(motherSources.get(published)?.nativePayload).toBe(source);
  expect(nativeSourceIdentity(published)).toBe(source);
  return { published, ordinary, source, producing };
}

describe("actual sparse Before/After procedure source", () => {
  it("preserves both associations and both native material proof readings", () => {
    const fixture = nativeSparseProcedureReadings(["wait for 30 seconds", "rinsing with water"], ["before"]);
    for (const association of ["left", "right"] as const) {
      const results = [0, 1].map(reading => compareSparseProcedure(fixture, reading, association, 5));
      // The two Event proof Signs can share their selected Event and row.
      // Preserve the original alias pattern rather than requiring fresh records.
      expect(results[0].published.synsem.cont.eventSelections![0] === results[1].published.synsem.cont.eventSelections![0])
        .toBe(results[0].ordinary.synsem.cont.eventSelections![0] === results[1].ordinary.synsem.cont.eventSelections![0]);
      expect(results[0].published.synsem.valence.instructions![0] === results[1].published.synsem.valence.instructions![0])
        .toBe(results[0].ordinary.synsem.valence.instructions![0] === results[1].ordinary.synsem.valence.instructions![0]);
    }
  });

  it.each([[4, 8], [8, 14]])("retains sparse records and Method ranges across %i real members", (count, features) => {
    const fixture = nativeSparseProcedureReadings(
      Array.from({ length: count }, (_, i) => i % 2 ? "rinsing with water" : "wait for 30 seconds"),
      Array.from({ length: count - 1 }, (_, i) => i % 2 ? "after" : "before"));
    compareSparseProcedure(fixture, 0, "right", features);
  });

  it("bounds owner interning while prepending actual Procedure suffixes", () => {
    const work: number[] = [];
    for (const [count, features] of [[2, 5], [4, 8], [8, 14]]) {
      const fixture = nativeSparseProcedureReadings(
        Array.from({ length: count }, (_, i) => i % 2 ? "rinsing with water" : "wait for 30 seconds"),
        Array.from({ length: count - 1 }, (_, i) => i % 2 ? "after" : "before"));
      const packing = new NativePacking();
      const ports = nativeDaughterPorts(undefined, false, undefined, fixture.tokens);
      const sourcePort = required(ports.source, "original source port observer");
      const intern = vi.spyOn(NativePortIndex.prototype, "intern");
      let calls = 0, observed = 0;
      let lastPort: unknown;
      try {
        const observe = (source: NativeProcedureSequenceSource, ordinary?: HpsgSign): void => {
          function read<T>(operation: () => T): T {
            const value = operation();
            expect(source.sign).toBeUndefined();
            expectUnpublishedProcedureColumns(source);
            expectUnmaterializedVector(source.tokens);
            expectUnmaterializedVector(source.coverage);
            return value;
          }
          if (!ordinary) {
            // Count only the original observers' interning, excluding fixture
            // construction, ordinary controls and the final publication.
            const before = intern.mock.calls.length;
            read(() => packing.packingHash(source));
            read(() => packing.signSource(source));
            lastPort = read(() => sourcePort(source, true));
            calls += intern.mock.calls.length - before;
            observed++;
            return;
          }
          const meaning = read(() => packing.packingHash(source));
          expect(meaning).toBe(read(() => packing.packingHash(ordinary.synsem)));
          expect(read(() => packing.equal(source, ordinary.synsem))).toBe(true);
          expect(read(() => packing.equal(ordinary.synsem, source))).toBe(true);
          expect(read(() => packing.signSource(source))).toBe(read(() => packing.signSource(ordinary)));
          expect(read(() => packing.sameTraits(source, ordinary.type, ordinary))).toBe(true);
          expect(read(() => packing.sameTraits(ordinary, source.type, source))).toBe(true);
          expect(lastPort).toBe(read(() => ports.left(ordinary)));
        };
        const result = compareSparseProcedure(fixture, 0, "prepend", features,
          observe, undefined, observe);
        expect(observed).toBe(2 * (count - 1));
        expect(lastPort).toBe(ports.left(result.published));
        expect(packing.equal(result.source, result.published.synsem)).toBe(true);
        expect(calls).toBeGreaterThan(0);
        work.push(calls);
      } finally {
        intern.mockRestore();
      }
    }
    // A prepend visits the same growing suffix under a different prior.
    // The old owner-row fold re-interned that suffix at every step. Allow
    // linear setup/marker overhead while rejecting that quadratic growth.
    expect(work[1], "Owner interning 2/4/8: " + work.join(", ")).toBeLessThanOrEqual(3 * work[0]);
    expect(work[2], "Owner interning 2/4/8: " + work.join(", ")).toBeLessThanOrEqual(3 * work[1]);
  });

  it.each(["before", "after"] as const)("retains the original positive %s technique through both marker associations", relation => {
    const fixture = nativeSparseProcedureReadings(["wait for 30 seconds", "wait for 30 seconds"], [relation]);
    for (const association of ["left", "right"] as const) {
      const { published, source, producing } = compareSparseProcedure(fixture, 0, association, 3);
      const actions = published.synsem.valence.instructionActions!;
      expect(source.procedure.path?.kind).toBe("oral-rinse-pending");
      expect(source.procedure.path?.head).toBe(actions[relation === "after" ? 1 : 0]);
      expect(source.procedure.path?.complement).toBe(actions[relation === "after" ? 0 : 1]);
      expect(producing.technique.path?.head.position).toBe(relation === "after" ? 1 : 0);
      expect(producing.technique.path?.complement.position).toBe(relation === "after" ? 0 : 1);
    }
  });

  it.each([4, 8])("retains the original reversed technique across %i actual duration Actions", count => {
    const fixture = nativeSparseProcedureReadings(
      Array.from({ length: count }, () => "wait for 30 seconds"),
      Array.from({ length: count - 1 }, () => "after"));
    for (const association of ["left", "right"] as const) {
      const { source, producing } = compareSparseProcedure(fixture, 0, association, count + 1);
      expect(source.procedure.path?.kind).toBe("oral-rinse-pending");
      expect(producing.technique.path?.head.position).toBe(count - 1);
      expect(producing.technique.path?.complement.position).toBe(0);
    }
  });

  it("admits a genuine argumentless native procedure through sequence roles only", () => {
    const fixture = nativeSparseProcedureReadings(
      ["wait for 30 seconds", "spit out", "wait for 30 seconds"], ["before", "before"]);
    const member = fixture.members[1];
    if (member.kind !== "action") throw new TypeError("Expected the actual argumentless procedure");
    const sign = member.sign;
    expect(sign.synsem.valence.instructionActions).toHaveLength(1);
    expect(sign.synsem.valence.instructionActions![0].args).toEqual([]);
    expect(sign.synsem.valence.instructionDirectives).toHaveLength(1);
    expect(sign.synsem.valence.instructions).toBeUndefined();
    expect(sign.synsem.cont.eventSelections).toBeUndefined();
    expect(procedureEventInputConstraint(sign)).toBeUndefined();
    const production = required(UNIFY_ADJACENT.restricted, "original adjacent production");
    const producing = required(production.classify(fixture.context, sign, 0), "actual sequence-only leaf interface");
    expect(producing).toMatchObject({ kind: "procedure-sequence", members: 1, directives: 1,
      rows: 0, events: 0, features: 2 });
    const roles = required(production.daughterRoles?.(producing), "actual sequence roles");
    const before = required(production.classify(fixture.context, fixture.markers[0], 0), "leading marker");
    const after = required(production.classify(fixture.context, fixture.markers[1], 1), "trailing marker");
    const beforeRoles = required(production.daughterRoles?.(before), "leading marker roles");
    const afterRoles = required(production.daughterRoles?.(after), "trailing marker roles");
    expect(beforeRoles.left & roles.right).not.toBe(0);
    expect(roles.left & afterRoles.right).not.toBe(0);
    const equations = UNIFY_ADJACENT.daughterRelation(fixture.context);
    const payload = required(production.nativePayload?.(fixture.context,
      UNIFY_ADJACENT.daughterPorts(fixture.context),
      "left" in equations ? [equations] : equations), "original registered native factory");
    const source = required(payload.native(sign), "genuine sequence-only source ingress");
    if (!("kind" in source)) throw new TypeError("Expected the actual sparse Procedure source");
    expect(source.kind).toBe("procedure-sequence");
    expect(source.nativeSign).toBe(sign);
    expect(source.producing).toEqual(producing);
  });

  it.each(["before", "after"] as const)("retains the actual argumentless disposition through %s and both associations", relation => {
    const fixture = nativeSparseProcedureReadings(
      ["wait for 30 seconds", "spit out", "wait for 30 seconds"], ["before", relation]);
    for (const association of ["left", "right"] as const) {
      const { producing } = compareSparseProcedure(fixture, 0, association, 4);
      expect(producing.technique.path?.kind).toBe("oral-rinse-tail-spit");
      expect(producing.technique.path?.head.position).toBe(relation === "before" ? 0 : 2);
      expect(producing.technique.path?.complement.position).toBe(1);
      expect(producing.technique.path?.continuation?.position).toBe(relation === "before" ? 2 : undefined);
    }
  });

  it("retains the genuine argumentless Action with the actual Method/material Before/After source", () => {
    const fixture = nativeSparseProcedureReadings(
      ["wait for 30 seconds", "spit out", "rinsing with water", "wait for 30 seconds"],
      ["before", "before", "after"]);
    for (const association of ["left", "right"] as const) {
      const { producing } = compareSparseProcedure(fixture, 0, association, 7);
      expect(producing.technique.path?.kind).toBe("oral-rinse-tail-spit");
      expect(producing.technique.path?.head.position).toBe(0);
      expect(producing.technique.path?.complement.position).toBe(1);
    }
  });

  it("retains the original earlier path when later Method boundaries cannot extend it", () => {
    const fixture = nativeSparseProcedureReadings(
      ["wait for 30 seconds", "wait for 30 seconds", "rinsing with water", "wait for 30 seconds"],
      ["before", "before", "before"]);
    for (const association of ["left", "right"] as const) {
      const { producing } = compareSparseProcedure(fixture, 0, association, 7);
      expect(producing.technique.path?.kind).toBe("oral-rinse-pending");
      expect(producing.technique.path?.head.position).toBe(0);
      expect(producing.technique.path?.complement.position).toBe(1);
    }
  });
});


describe("actual sparse procedure treatment-Site reader", () => {
  it.each([
    ["rinsing with water", true, 6],
    ["wait for 30 seconds", false, 5]
  ] as const)("observes the original mixed Site dependency before publication (%s)", (first, expected, features) => {
    const fixture = nativeSparseProcedureReadings(
      [first, "rinsing with water"], ["before"], "clean the wound before ");
    const { context } = fixture;
    const word = required(proceduralActionLexicalRule().match(context, 0)
      .find(sign => sign.span.end === 1), "original cleansing head");
    const site = required(bareSiteLexicalRule().match(context, 2)
      .find(sign => sign.span.end === 3), "original wound Site");
    let articleSite: HpsgSign | undefined;
    for (const article of eventConstituentLexicalRule().match(context, 1)) {
      const candidate = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, article, site);
      if (candidate?.synsem.valence.site) { articleSite = candidate; break; }
    }
    const located = required(UNIFY_ADJACENT.combine(context, word,
      required(articleSite, "original selected article Site")), "original located cleansing Action");
    const marker = required(connectorLexicalRule().match(context, 3)
      .find(sign => sign.span.end === 4), "original Before marker");
    const left = required(UNIFY_ADJACENT.combine(context, located, marker), "original marked treatment Site");
    expect(left.synsem.valence.site?.treatmentLocus).toBe(true);
    compareSparseProcedure(fixture, 0, "right", features, (source, ordinary) => {
      expect(left.span.end).toBe(source.span.start);
      const original = hasTreatmentSiteDaughters(left, ordinary);
      expect(original).toBe(expected);
      expect(hasTreatmentSiteDaughters(left, source)).toBe(original);
      const selected = bindTreatmentSiteDaughters(left, ordinary);
      expect(Boolean(selected)).toBe(original);
      if (selected) {
        expect(selected.left.valence.site?.actionOwner).toBe(left.synsem.valence.site?.actionOwner);
        expect(selected.left.valence.site?.preparationHeads).toEqual(ordinary.synsem.valence.instructionActions);
      }
      expect(source.sign).toBeUndefined();
      expect(source.nativeSign).toBeUndefined();
      expectUnpublishedProcedureColumns(source);
    });
  });
});


function actualLocalArgumentFixture() {
  const fixture = nativeWaitReadings(false, "rinsing with water before ");
  const { context } = fixture;
  const method = required(methodLexicalRule().match(context, 0).find(sign => sign.span.end === 1), "original Method head");
  const eventRule = eventConstituentLexicalRule();
  const materialHead = required(eventRule.match(context, 1).find(sign => sign.synsem.cont.eventSyntax?.kind === "head"),
    "original material head");
  const material = required(eventRule.match(context, 2).find(sign => sign.span.end === 3), "original material nominal");
  const event = required(EVENT_CONSTITUENT_PHRASE_RULE.combine(context, materialHead, material), "original material Event");
  const governor = required(UNIFY_ADJACENT.combine(context, method, event), "original completed Method");
  const marker = required(connectorLexicalRule().match(context, 3).find(sign => sign.span.end === 4), "original local marker");
  const conjunction = fixture.connectors[0], next = fixture.bodies[0][0], last = fixture.bodies[1][0];
  const marked = required(UNIFY_ADJACENT.combine(context, conjunction, last), "original marked Procedure");
  const group = required(UNIFY_ADJACENT.combine(context, next, marked), "original coordinated Procedures");
  const production = required(UNIFY_ADJACENT.restricted, "original adjacent production");
  const equations = UNIFY_ADJACENT.daughterRelation(context);
  const payload = required(production.nativePayload?.(context, UNIFY_ADJACENT.daughterPorts(context),
    "left" in equations ? [equations] : equations), "original registered factory");
  const firstSource = required(payload.native(next), "actual first Procedure source");
  const markedSource = required(payload.native(marked), "actual marked Procedure source");
  const coordinating = required(production.compose(context, firstSource.producing, markedSource.producing,
    next.span.start, markedSource.span.start, markedSource.span.end), "actual coordination interface");
  const groupSource = required(payload.compose(coordinating, firstSource, markedSource,
    next.span.start, markedSource.span.start, markedSource.span.end), "actual duration group source");
  expect(markedSource.nativeSign).toBe(marked);
  expect(groupSource.nativeSign).toBeUndefined();
  expect(groupSource.sign).toBeUndefined();
  const byStart: { sign: HpsgSign }[][] = [];
  for (let start = 0; start < context.tokens.length; start++) {
    const entries: { sign: HpsgSign }[] = [];
    for (const rule of [proceduralActionLexicalRule(), methodLexicalRule(), bareSiteLexicalRule(),
      connectorLexicalRule(), eventConstituentLexicalRule()])
      for (const sign of rule.match(context, start)) entries.push({ sign });
    byStart.push(entries);
  }
  return { context, governor, marker, next, last, marked, group,
    firstSource, markedSource, groupSource, byStart };
}

describe("actual local-argument reader slots", () => {
  it("observes actual local-argument marker selection at the original Set key", () => {
    const fixture = actualLocalArgumentFixture();
    const { context, governor, marker } = fixture;
    const selected = new Set<HpsgInstructionRelationMarker | HpsgEventSelection>();
    context.clinicalCache.localProcedureArguments = new Map([[marker.span.start, { governor, selected }]]);
    const reads: { read: () => unknown; target?: object; key?: unknown; value: unknown }[] = [];
    const writes: { target: object; key: unknown; before: unknown; after: unknown }[] = [];
    context.writeLiveProperty = (target, key, before, after) => writes.push({ target, key, before, after });
    const accept: HpsgMotherAcceptance = Object.assign(() => true, {
      observeLive(read: () => unknown, target?: object, key?: unknown) {
        reads.push({ read, target, key, value: read() });
      }
    });
    const outside = required(UNIFY_ADJACENT.outside!(context, fixture.byStart), "actual original admission");
    const markerSource = required(procedureSequenceBoundPayload(context).native(marker), "original temporal marker source");
    required(outside.native, "actual native admission")(markerSource, fixture.groupSource, accept);
    const record = required(marker.synsem.cont.instructionRelationMarkers?.[0], "original temporal marker record");
    expect(selected.has(record)).toBe(false);
    expect(reads.some(read => read.target === selected && read.key === record && read.value === false)).toBe(true);
    const markedGovernor = required(UNIFY_ADJACENT.combine(context, governor, marker), "actual local marker publication");
    expect(markedGovernor.synsem.cont.instructionRelationMarkers).toContain(record);
    expect(selected.has(record)).toBe(true);
    expect(writes.some(write => write.target === selected && write.key === record &&
      write.before === false && write.after === true)).toBe(true);
    expect(reads.find(read => read.target === selected && read.key === record)!.read()).toBe(true);
    expect(fixture.groupSource.sign).toBeUndefined();
  });

  it("observes actual local-argument endpoint and sibling slots on original marked sources", () => {
    const fixture = actualLocalArgumentFixture();
    const { context } = fixture;
    const first = required(fixture.next.synsem.valence.instructionActions?.[0], "original endpoint Action");
    const last = required(fixture.last.synsem.valence.instructionActions?.[0], "original sibling Action");
    const edge = required(fixture.group.synsem.valence.instructionCoordinations?.find(edge =>
      edge.left === first && edge.right === last), "original admitted coordination edge");
    const governor = required(fixture.governor.synsem.valence.instructionActions?.[0], "original governor Action");
    const temporal = required(fixture.marker.synsem.cont.instructionRelationMarkers?.[0], "original temporal marker");
    const siblings = new Map([[last, edge]]);
    context.clinicalCache.temporalEndpoints = new Map([[first, {
      governor, start: temporal.sourceRange.start, kind: temporal.kind, siblings
    }]]);
    context.clinicalCache.localProcedureArguments = new Map([[fixture.marker.span.start, {
      governor: fixture.governor, selected: new Set<HpsgInstructionRelationMarker | HpsgEventSelection>()
    }]]);
    const reads: { target?: object; key?: unknown }[] = [];
    const accept: HpsgMotherAcceptance = Object.assign(() => true, {
      observeLive(_read: () => unknown, target?: object, key?: unknown) { reads.push({ target, key }); }
    });
    const outside = required(UNIFY_ADJACENT.outside!(context, fixture.byStart), "actual original admission");
    const original = outside(fixture.next, fixture.marked);
    expect(original).toBe(false);
    expect(required(outside.native, "actual native admission")(fixture.firstSource, fixture.markedSource, accept)).toBe(original);
    expect(reads.some(read => read.target === siblings && read.key === last)).toBe(true);
    expect(fixture.markedSource.nativeSign).toBe(fixture.marked);
    expect(fixture.groupSource.sign).toBeUndefined();
    expectUnmaterializedVector("actions" in fixture.groupSource ? fixture.groupSource.actions : undefined);
  });
});


it("retains the original detached Activity owner on an unpublished Procedure source", () => {
  const fixture = nativeSparseProcedureReadings(["rinsing with water", "rinsing with water"],
    ["before"], "", " before rinsing with water");
  const { context } = fixture;
  const start = fixture.tokens[fixture.tokens.length - 1].index + 1;
  const heads = eventConstituentLexicalRule().match(context, start)
    .filter(sign => sign.synsem.cont.eventSyntax?.kind === "head");
  const nominals = proceduralActionLexicalRule().match(context, start + 1)
    .filter(sign => sign.span.end === context.tokens.length);
  const events: HpsgSign[] = [];
  for (const head of heads) for (const nominal of nominals) {
    const event = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
    if (event) events.push(event);
  }
  expect(events.length).toBeGreaterThan(0);
  compareSparseProcedure(fixture, 0, "right", 6, (source, ordinary) => {
    for (const event of events) {
      const original = detachedProcedureActivity(ordinary, event, ordinary.synsem, event.synsem, context.deps);
      expect(original).toBe(true);
      expect(detachedProcedureActivity(source, event, nativeSourceMeaning(source), event.synsem, context.deps)).toBe(original);
      expect(source.nativeSign).toBeUndefined();
      expect(source.sign).toBeUndefined();
      expectUnpublishedProcedureColumns(source);
    }
  });
});

it("reads a sparse Procedure through the original interior admission before publication", () => {
  const duration = "wait for 30 seconds", exterior = "shake the bottle";
  const prefix = [exterior, exterior, exterior, exterior, exterior].join("; ") + "; " + duration + " before ";
  const fixture = nativeSparseProcedureReadings([duration, "rinsing with water"], ["before"], prefix);
  compareSparseProcedure(fixture, 0, "right", 5, (source, ordinary) => {
    const { context } = fixture;
    const starts: { sign: HpsgSign }[][] = new Array(context.limit + 1);
    const actions = proceduralActionLexicalRule(), links = connectorLexicalRule();
    const width = tokenize(exterior).length;
    let start = 0;
    for (let member = 0; member < 5; member++) {
      const action = required(actions.match(context, start).find(sign => sign.span.end === start + width),
        "closed exterior Action");
      starts[start] = [{ sign: action }];
      start = action.span.end;
      const marker = required(links.match(context, start).find(sign => sign.span.end === start + 1 &&
        sign.synsem.cont.instructionRelationMarkers?.[0]?.implicit), "implicit exterior link");
      starts[start] = [{ sign: marker }];
      start = marker.span.end;
    }
    const left = required(actions.match(context, start)
      .find(sign => sign.span.end === start + tokenize(duration).length), "adjacent duration Action");
    starts[start] = [{ sign: left }];
    const marker = required(links.match(context, left.span.end)
      .find(sign => sign.span.end === left.span.end + 1), "adjacent Before marker");
    expect(marker.span.end).toBe(source.span.start);
    starts[marker.span.start] = [{ sign: marker }];
    starts[source.span.start] = [{ sign: ordinary }];
    const payload = procedureSequenceBoundPayload(context);
    const leftSource = required(payload.native(left), "actual native duration Action");
    const markerSource = required(payload.native(marker), "actual native Before marker");
    if (markerSource.kind !== "marker") throw new TypeError("Expected the original Before source");
    const producing = required(composeProcedureSequenceConstraint(context,
      required(procedureSequenceMarkerConstraint(marker), "original Before interface"), source.producing),
      "original leading-marker equation");
    const rightSource = required(payload.compose(producing, markerSource, source,
      marker.span.start, source.span.start, source.span.end), "actual native leading Procedure");
    const right = required(UNIFY_ADJACENT.combine(context, marker, ordinary), "original leading Procedure");
    required(UNIFY_ADJACENT.outside, "original outside-admission constructor")
      .call(UNIFY_ADJACENT, context, starts);
    const interior = required(context.clinicalCache.procedureInterior, "original closed interior admission");
    const native = required(interior.native, "original native interior observation");
    expect(leftSource.nativeSign).toBe(left);
    expect(left.span.end).toBe(rightSource.span.start);
    expect(rightSource.span).toEqual(right.span);
    expect(rightSource.sign).toBeUndefined();
    expect(native(leftSource, rightSource)).toBe(interior(left, right));
    expect(rightSource.sign).toBeUndefined();
    expectUnpublishedProcedureColumns(rightSource);
    expect(source.sign).toBeUndefined();
    expectUnpublishedProcedureColumns(source);
  });
});

describe("clinical observers over actual sparse procedure columns", () => {
  it("retains a duration Action without inventing an Event-based owner pairing", () => {
    const fixture = nativeSparseProcedureReadings(["wait for 30 seconds", "wait for 30 seconds"], ["before"]);
    const [left, right] = fixture.members;
    if (left.kind !== "action" || right.kind !== "action") throw new TypeError("Expected actual duration Actions");
    const action = required(right.sign.synsem.valence.instructionActions?.[0], "actual selected duration Action");
    const foreign = required(left.sign.synsem.valence.instructionActions?.[0], "other actual duration Action");
    expect(right.sign.synsem.cont.eventSelections).toBeUndefined();
    const payload = procedureSequenceBoundPayload(fixture.context);
    const marker = required(payload.native(fixture.markers[0]), "actual Before source");
    const body = required(payload.native(right.sign), "actual duration source");
    if (marker.kind !== "marker" || body.kind !== "procedure-sequence")
      throw new TypeError("Expected the real marker and duration source kinds");
    const markerInterface = required(procedureSequenceMarkerConstraint(fixture.markers[0]), "original Before interface");
    const bodyInterface = required(procedureSequenceConstraint(fixture.context, right.sign), "original duration interface");
    const producing = required(composeProcedureSequenceConstraint(fixture.context, markerInterface, bodyInterface),
      "original marked duration equation");
    const accepted: object[] = [];
    const accept: HpsgMotherAcceptance = Object.assign(() => true, {
      native(source: object) { accepted.push(source); return true; }
    });
    const source = required(payload.compose(producing, marker, body,
      marker.span.start, body.span.start, body.span.end, accept), "constructed marked duration");
    expect(accepted).toEqual([source]);
    expect(source.nativeSign).toBeUndefined();
    expect(source.sign).toBeUndefined();
    expect(source.procedure.actions).toBe(body.procedure.actions);
    expectRetainedColumn(source.procedure.actions, [action]);
    expect(source.procedure.events).toBeUndefined();
    expect(source.terminal).toBe(fixture.markers[0].synsem.cont.instructionRelationMarkers);
    expectUnpublishedProcedureColumns(source);

    expect(sourceHasAction(source, action)).toBe(true);
    expect(sourceHasActionOrigin(source, selectedActionOrigin(action))).toBe(true);
    expect(sourceHasAction(source, foreign)).toBe(false);
    expect(sourceHasActionOrigin(source, selectedActionOrigin(foreign))).toBe(false);
    expect(sourceEventMatches(source, action.span.start, action.span.end, () => true)).toBe(false);
    expect(sourceEventRangeMatches(source, action.span.start, action.span.end, () => true)).toBe(false);
    expect(sourceEventEndsAt(source, action.span.end, action.span.start)).toBe(false);

    expectUnpublishedProcedureColumns(source);
    expect(source.sign).toBeUndefined();
  });

  it.each([[2, 5], [4, 8], [8, 14]])(
    "reads exact Action and Event identities from %i real sparse members without publishing columns",
    (count, features) => {
      const fixture = nativeSparseProcedureReadings(
        Array.from({ length: count }, (_, i) => i % 2 ? "rinsing with water" : "wait for 30 seconds"),
        Array.from({ length: count - 1 }, (_, i) => i % 2 ? "after" : "before"));
      // These actual lexical material Events precede the Method binding and
      // survive as source witnesses, not as the selected owned Event records.
      const unowned: HpsgEventSelection[] = [];
      for (const member of fixture.members) if (member.kind === "method")
        unowned.push(required(member.events[0].synsem.cont.eventSelections?.[0], "actual unbound material Event"));

      compareSparseProcedure(fixture, 0, "right", features, undefined, (source, actions, events, rows) => {
        expect(actions).toHaveLength(count);
        expect(events).toHaveLength(count / 2);
        expect(events).not.toHaveLength(actions.length);
        // Count reads on the actual selected Event records. A new query for
        // each range, including a miss, must not scan the retained suffix.
        const ranges = events.map(event => event.source);
        const descriptors = events.map(event => required(
          Object.getOwnPropertyDescriptor(event, "source"), "original Event source property"));
        let rangeReads = 0;
        for (let i = 0; i < events.length; i++) Object.defineProperty(events[i], "source", {
          configurable: descriptors[i].configurable, enumerable: descriptors[i].enumerable,
          get() { rangeReads++; return ranges[i]; }
        });
        try {
          for (let i = 0; i < events.length; i++) {
            const range = ranges[i];
            for (const latestStart of [range.start - 1, range.start, range.start + 1]) {
              const expected = ranges.some(value => value.end === range.end && value.start <= latestStart);
              expect(sourceEventEndsAt(source, range.end, latestStart)).toBe(expected);
            }
            expect(sourceEventEndsAt(source, range.end + 1, range.start)).toBe(
              ranges.some(value => value.end === range.end + 1 && value.start <= range.start));
            expect(sourceEventEndsAt(source, range.end, -1)).toBe(false);
            expect(sourceEventRangeMatches(source, ranges[i].start, ranges[i].end,
              candidate => candidate === events[i])).toBe(true);
            expect(sourceEventRangeMatches(source, ranges[i].start, ranges[i].end + 1,
              candidate => candidate === events[i])).toBe(false);
          }
          expect(rangeReads).toBeLessThanOrEqual(4 * events.length);
          console.info(JSON.stringify({ control: "original Event character ranges", actions: count,
            events: events.length, queries: 2 * events.length, endStartQueries: 5 * events.length, rangeReads }));
        } finally {
          for (let i = 0; i < events.length; i++) Object.defineProperty(events[i], "source", descriptors[i]);
        }
        expect(source.procedure.actions).toBeInstanceOf(JoinedVector);
        expectUnpublishedProcedureColumns(source);
        for (const action of actions) {
          expect(sourceHasAction(source, action)).toBe(true);
          expect(sourceHasActionOrigin(source, selectedActionOrigin(action))).toBe(true);
        }
        for (let i = 0; i < events.length; i++) {
          const event = events[i], original = unowned[i];
          const owner = required(event.owner, "actual selected material owner");
          const row = required(event.instruction, "actual selected local row");
          const local = required(row.frames?.[0], "actual same-origin Event-local frame");
          expect(actions.indexOf(owner)).toBeGreaterThanOrEqual(0);
          expect(rows.indexOf(row)).toBeGreaterThanOrEqual(0);
          expect(original.owner).toBeUndefined();
          expect(original).not.toBe(event);
          expect(original.start).toBe(event.start);
          expect(original.end).toBe(event.end);
          expect(sourceEventMatches(source, event.start, event.end, candidate => candidate === event)).toBe(true);
          expect(sourceEventMatches(source, event.start, event.end, candidate => candidate === original)).toBe(false);
          expect(sourceEventRangeMatches(source, event.source.start, event.source.end,
            candidate => candidate === event)).toBe(true);
          expect(sourceEventRangeMatches(source, event.source.start, event.source.end,
            candidate => candidate === original)).toBe(false);
          expect(sourceEventRangeMatches(source, event.source.start, event.source.end,
            candidate => !!candidate.owner && selectedActionOrigin(candidate.owner) === selectedActionOrigin(owner))).toBe(true);
          // These real material Events have distinct token and character ranges.
          expect(sourceEventRangeMatches(source, event.start, event.end, candidate => candidate === event)).toBe(false);
          expect(sourceEventMatches(source, event.source.start, event.source.end, candidate => candidate === event)).toBe(false);
          expect(sourceHasAction(source, owner)).toBe(true);
          // The real Method binder retains a separate local frame with the
          // same lexical origin. It is not a current Action in this column.
          expect(local).not.toBe(owner);
          expect(selectedActionOrigin(local)).toBe(selectedActionOrigin(owner));
          expect(sourceHasAction(source, local)).toBe(false);
          expect(sourceHasActionOrigin(source, selectedActionOrigin(local))).toBe(true);
        }
        expectUnpublishedProcedureColumns(source);
      });
    });
});


describe("clinical fixed indexes over actual prepended Procedure suffixes", () => {
  it.each([[2, 5], [4, 8], [8, 14]])(
    "retains exact Action/Event queries at every right-grown %i-Action source", (count, features) => {
      const fixture = nativeSparseProcedureReadings(
        Array.from({ length: count }, (_, i) => i % 2 ? "rinsing with water" : "wait for 30 seconds"),
        Array.from({ length: count - 1 }, (_, i) => i % 2 ? "after" : "before"));
      let previous: PhaseList<AdviceFrame> | undefined;
      const lengths: number[] = [];
      let finalSource: NativeProcedureSequenceSource | undefined;
      let finalActions: readonly AdviceFrame[] = [], finalEvents: readonly HpsgEventSelection[] = [];
      const checkRecords = (source: NativeProcedureSequenceSource,
        actions: readonly AdviceFrame[], events: readonly HpsgEventSelection[]) => {
        for (const action of actions) {
          expect(sourceHasAction(source, action)).toBe(true);
          expect(sourceHasActionOrigin(source, selectedActionOrigin(action))).toBe(true);
        }
        for (const event of events) {
          expect(sourceEventMatches(source, event.start, event.end, value => value === event)).toBe(true);
          const seen: HpsgEventSelection[] = [];
          expect(sourceEventMatches(source, event.start, event.end, value => {
            seen.push(value); return false;
          })).toBe(false);
          const expected = events.filter(value => value.start === event.start && value.end === event.end);
          expect(seen).toHaveLength(expected.length);
          for (let i = 0; i < seen.length; i++) expect(seen[i]).toBe(expected[i]);
          const ranged: HpsgEventSelection[] = [];
          expect(sourceEventEndsAt(source, event.source.end, event.source.start)).toBe(true);
          expect(sourceEventEndsAt(source, event.source.end, -1)).toBe(false);
          expect(sourceEventRangeMatches(source, event.source.start, event.source.end, value => value === event)).toBe(true);
          expect(sourceEventRangeMatches(source, event.source.start, event.source.end, value => {
            ranged.push(value); return false;
          })).toBe(false);
          const expectedRanges = events.filter(value => value.source.start === event.source.start && value.source.end === event.source.end);
          expect(ranged).toHaveLength(expectedRanges.length);
          for (let i = 0; i < ranged.length; i++) expect(ranged[i]).toBe(expectedRanges[i]);
        }
      };
      compareSparseProcedure(fixture, 0, "prepend", features, undefined, (source, actions, events) => {
        finalSource = source; finalActions = actions; finalEvents = events;
        checkRecords(source, actions, events);
      }, source => {
        const column = source.procedure.actions;
        if (column !== previous) {
          if (previous) {
            expect(column).toBeInstanceOf(JoinedVector);
            if (column instanceof JoinedVector) expect(column.right).toBe(previous);
          }
          lengths.push(column.length);
          previous = column;
        }
        for (const action of [source.procedure.firstAction, source.procedure.lastAction]) {
          expect(sourceHasAction(source, action)).toBe(true);
          expect(sourceHasActionOrigin(source, selectedActionOrigin(action))).toBe(true);
        }
        const event = new SourceCursor(source.procedure.events ?? []).next();
        if (event) {
          expect(sourceEventMatches(source, event.start, event.end, value => value === event)).toBe(true);
          expect(sourceEventRangeMatches(source, event.source.start, event.source.end, value => value === event)).toBe(true);
          expect(sourceEventEndsAt(source, event.source.end, event.source.start)).toBe(true);
        }
        expect(source.sign).toBeUndefined();
        expectUnpublishedProcedureColumns(source);
      });
      expect(lengths).toEqual(Array.from({ length: count }, (_, i) => i + 1));
      const source = required(finalSource, "actual final prepended Procedure source");
      expect(source.sign).toBeDefined();
      // Use the existing materializer only after the actual final output.
      // These authoritative arrays still contain the same original records.
      if (source.procedure.actions instanceof JoinedVector) materialize(source.procedure.actions);
      if (source.procedure.events instanceof JoinedVector) materialize(source.procedure.events);
      checkRecords(source, finalActions, finalEvents);
    });
});


it("publishes the original local Activity selection and endpoint birth at their exact keys", () => {
  const fixture = nativeSparseProcedureReadings(["rinsing with water"], [], "", " before rinsing with water");
  const { context } = fixture, member = fixture.members[0];
  if (member.kind !== "method") throw new TypeError("Expected original Method source");
  const governor = required(UNIFY_ADJACENT.combine(context, member.method, member.events[0]), "original local governor");
  const start = fixture.tokens[fixture.tokens.length - 1].index + 1;
  const eventRule = eventConstituentLexicalRule();
  const heads = eventRule.match(context, start).filter(sign => sign.synsem.cont.eventSyntax?.kind === "head");
  const nominals = proceduralActionLexicalRule().match(context, start + 1)
    .filter(sign => sign.span.end === context.tokens.length);
  let dependent: HpsgSign | undefined;
  for (const head of heads) for (const nominal of nominals) {
    const event = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
    if (event && detachedProcedureActivity(governor, event, governor.synsem, event.synsem, context.deps)) {
      dependent = event; break;
    }
  }
  const right = required(dependent, "original free Activity daughter");
  const event = required(right.synsem.cont.eventSelections?.[0], "original free Activity record");
  const endpoint = required(event.daughters[0].nominal.actionSynsem?.valence.instructionActions?.[0], "original nested endpoint Action");
  const selected = new Set<HpsgInstructionRelationMarker | HpsgEventSelection>();
  context.clinicalCache.localProcedureArguments = new Map([[right.span.start, { governor, selected }]]);
  expect(context.clinicalCache.temporalEndpoints).toBeUndefined();
  const writes: { target: object; key: unknown; before: unknown; after: unknown }[] = [];
  context.writeLiveProperty = (target, key, before, after) => writes.push({ target, key, before, after });
  const bound = required(UNIFY_ADJACENT.combine(context, governor, right), "original admitted Activity binding");
  expect(bound.synsem.cont.eventSelections?.some(record => record.source === event.source && record.owner)).toBe(true);
  expect(selected.has(event)).toBe(true);
  const endpoints = required(context.clinicalCache.temporalEndpoints, "original endpoint table");
  const entry = required(endpoints.get(endpoint), "original endpoint entry");
  expect(entry.governor).toBe(governor.synsem.valence.instructionActions?.[0]);
  expect(entry.start).toBe(right.tokens[0].sourceStart);
  expect(entry.kind).toBe(event.arguments?.[0].relation);
  expect(writes.some(write => write.target === selected && write.key === event &&
    write.before === false && write.after === true)).toBe(true);
  expect(writes.some(write => write.target === context.clinicalCache && write.key === "temporalEndpoints" &&
    write.before === undefined && write.after === endpoints)).toBe(true);
  expect(writes.some(write => write.target === endpoints && write.key === endpoint &&
    write.before === undefined && write.after === entry)).toBe(true);
});


it("publishes original local endpoint siblings at the actual Map birth and Action key", () => {
  const fixture = nativeSparseProcedureReadings(["rinsing with water"], [], "",
    " before rinsing with water and rinsing with water");
  const { context } = fixture, member = fixture.members[0];
  if (member.kind !== "method") throw new TypeError("Expected original Method source");
  const governor = required(UNIFY_ADJACENT.combine(context, member.method, member.events[0]), "original local governor");
  const start = fixture.tokens[fixture.tokens.length - 1].index + 1;
  const conjunctionStart = context.tokens.findIndex(token => token.original === "and");
  expect(conjunctionStart).toBeGreaterThan(start);
  const eventRule = eventConstituentLexicalRule(), actionRule = proceduralActionLexicalRule();
  const heads = eventRule.match(context, start).filter(sign => sign.synsem.cont.eventSyntax?.kind === "head");
  const nominals = actionRule.match(context, start + 1).filter(sign => sign.span.end === conjunctionStart);
  let dependent: HpsgSign | undefined, selectedNominal: HpsgSign | undefined;
  for (const head of heads) for (const nominal of nominals) {
    const event = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
    if (event && detachedProcedureActivity(governor, event, governor.synsem, event.synsem, context.deps)) {
      dependent = event; selectedNominal = nominal; break;
    }
  }
  const right = required(dependent, "original free Activity daughter");
  const nominal = required(selectedNominal, "original selected Activity nominal");
  const event = required(right.synsem.cont.eventSelections?.[0], "original free Activity record");
  const endpoint = required(event.daughters[0].nominal.actionSynsem?.valence.instructionActions?.[0], "original nested endpoint Action");
  context.clinicalCache.localProcedureArguments = new Map([[right.span.start, {
    governor, selected: new Set<HpsgInstructionRelationMarker | HpsgEventSelection>()
  }]]);
  required(UNIFY_ADJACENT.combine(context, governor, right), "original admitted Activity binding");
  const endpoints = required(context.clinicalCache.temporalEndpoints, "original endpoint table");
  const entry = required(endpoints.get(endpoint), "original endpoint entry");
  expect(entry.siblings).toBeUndefined();
  const temporal = required(connectorLexicalRule().match(context, start).find(sign => sign.span.end === start + 1), "original temporal connector");
  const markedEndpoint = required(UNIFY_ADJACENT.combine(context, temporal, nominal), "original marked endpoint Action");
  const sequence = required(UNIFY_ADJACENT.combine(context, governor, markedEndpoint), "original admitted two-Action sequence");
  expect(sequence.synsem.valence.instructionActions).toHaveLength(2);
  expect(sequence.synsem.valence.instructionActions?.[1]).toBe(endpoint);
  const conjunction = required(connectorLexicalRule().match(context, conjunctionStart)
    .find(sign => sign.span.end === conjunctionStart + 1), "original conjunction");
  const body = required(actionRule.match(context, conjunctionStart + 1)
    .find(sign => sign.span.end === context.tokens.length), "original sibling Action");
  const marked = required(UNIFY_ADJACENT.combine(context, conjunction, body), "original marked sibling");
  const sibling = required(body.synsem.valence.instructionActions?.[0], "original sibling Action record");
  const writes: { target: object; key: unknown; before: unknown; after: unknown }[] = [];
  context.writeLiveProperty = (target, key, before, after) => writes.push({ target, key, before, after });
  const mother = required(UNIFY_ADJACENT.combine(context, sequence, marked), "original admitted sibling coordination");
  const edge = required(mother.synsem.valence.instructionCoordinations?.find(edge =>
    edge.left === endpoint && edge.right === sibling), "original admitted endpoint edge");
  const siblings = required(entry.siblings, "original endpoint siblings Map");
  expect(siblings.get(sibling)).toBe(edge);
  expect(writes.some(write => write.target === entry && write.key === "siblings" &&
    write.before === undefined && write.after === siblings)).toBe(true);
  expect(writes.some(write => write.target === siblings && write.key === sibling &&
    write.before === undefined && write.after === edge)).toBe(true);
});

it("preserves the original registered single Action/Event receiving observation", () => {
  const fixture = nativeWaitReadings(true);
  const production = required(UNIFY_ADJACENT.restricted, "original adjacent production");
  const equations = UNIFY_ADJACENT.daughterRelation(fixture.context);
  const payload = required(production.nativePayload?.(fixture.context,
    UNIFY_ADJACENT.daughterPorts(fixture.context),
    "left" in equations ? [equations] : equations), "original registered native factory");
  const receiver = required(utterancePhraseRule(production).restricted, "original Utterance descriptor");
  const query = utteranceCurrentQuery(production, receiver, fixture.context);
  const rows: { actionStage: string | null; eventStage: string | null; currentStage: string;
    actual: unknown; expected: unknown; actualRoles: unknown; expectedRoles: unknown;
    projected: unknown; projectedRoles: unknown; start: number; duration: boolean; sourceKind: string; rank: number; selectedAction: boolean; selectedEvent: boolean }[] = [];
  for (const { action, event, mother } of fixture.localSources) {
    const left = payload.native(action), right = payload.native(event);
    if (!left || !right) continue;
    const a = required(production.classify(fixture.context, action, 0), "original Action interface");
    const b = required(production.classify(fixture.context, event, 1), "original Event interface");
    const producing = required(production.compose(fixture.context, a, b,
      action.span.start, event.span.start, event.span.end), "original typed Action/Event equation");
    const accept: HpsgMotherAcceptance = Object.assign(() => true, { native: () => true });
    fixture.context.clinicalCache.selectedProcedureRuns = { selected: new Map(), accept };
    fixture.context.clinicalCache.localProcedureArguments = new Map([[event.span.start,
      { governor: action, selected: new Set<NonNullable<HpsgSign["synsem"]["cont"]["eventSelections"]>[number]>() }]]);
    const source = required(payload.compose(producing, left, right,
      action.span.start, event.span.start, event.span.end, accept), "original live Action/Event constructor");
    const actual = payload.materialize(source);
    expect(independentActionConstraint(actual)).toEqual(producing);
    expect((producing as { durationProcedure?: boolean }).durationProcedure).toBe(!!durationProcedure(mother.synsem));
    expect(actual.synsem).toEqual(mother.synsem);
    expect(actual.evidence).toEqual(mother.evidence);
    expect(actual.score).toBe(mother.score);
    expect(actual.fs.features.LEFT_DTR).toBe(action.fs);
    expect(actual.fs.features.RIGHT_DTR).toBe(event.fs);
    const current = required(query.native(actual), "completed original current source");
    const currentInput = required(query.classify(current), "completed original current interface");
    const projected = query.project(production, producing, currentInput, actual.span.start, actual.span.end);
    const ordinary = required(receiver.classify(fixture.context, mother, rows.length, 12),
      "original native receiving interface");
    const plain = receiver.project?.(fixture.context, production, producing, actual.span.start, actual.span.end);
    rows.push({ actionStage: query.native(action)?.stage ?? null, eventStage: query.native(event)?.stage ?? null,
      currentStage: current.stage,
      actual: projected ? (projected as { nativeConstraints?: unknown }).nativeConstraints : null,
      expected: (ordinary as { nativeConstraints?: unknown }).nativeConstraints,
      actualRoles: projected ? receiver.daughterRoles?.(projected) : null,
      expectedRoles: receiver.daughterRoles?.(ordinary),
      projected: plain ? (plain as { nativeConstraints?: unknown }).nativeConstraints : null,
      projectedRoles: plain ? receiver.daughterRoles?.(plain) : null, start: actual.span.start,
      duration: !!durationProcedure(mother.synsem),
      sourceKind: "kind" in source ? String(source.kind) : "unknown", rank: actual.score,
      selectedAction: actual.synsem.valence.instructionActions?.[0] === mother.synsem.valence.instructionActions?.[0],
      selectedEvent: actual.synsem.cont.eventSelections?.[0] === mother.synsem.cont.eventSelections?.[0] });
  }
  expect(rows).toHaveLength(3);
  for (const row of rows) {
    expect(row.selectedAction).toBe(true);
    expect(row.selectedEvent).toBe(true);
    expect(row.actual, JSON.stringify(rows)).toEqual(row.expected);
    expect(row.actualRoles, JSON.stringify(rows)).toEqual(row.expectedRoles);
    expect(row.projected, JSON.stringify(rows)).toEqual(row.expected);
    expect(row.projectedRoles, JSON.stringify(rows)).toEqual(row.expectedRoles);
  }
});
