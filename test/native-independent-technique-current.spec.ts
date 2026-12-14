import "../src/index";
import { describe, expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { connectorLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { EVENT_CONSTITUENT_PHRASE_RULE, eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import { UNIFY_ADJACENT, procedureMethodBoundPayload } from "../src/hpsg/clause-parser";
import { independentActionConstraint, procedureEventInputConstraint } from "../src/hpsg/guarded-directive-domains";
import { equalFeatureGraphs } from "../src/hpsg/type-system";
import { procedureMethodPayload } from "../src/hpsg/unification";
import { composeProcedureMethodConstraint, procedureMethodConstraint, procedureMethodInputConstraint } from "../src/hpsg/procedure-method-domains";
import { materializeProcedureMethodSource } from "../src/hpsg/procedure-method-source";
import { EvidenceHistory } from "../src/hpsg/evidence-history";
import { materialize, nativeSourceIdentity, nativeSourceMeaning, motherSources } from "../src/hpsg/source-history";
import { ownedClinicalSourceRanges, sourceLength } from "../src/hpsg/chart";
import { getInstructionActionLocaleAdapter, hasRegisteredInstructionActionSourcePreference,
  hasRegisteredInstructionActionWording, registerInstructionActionLocaleAdapter } from "../src/instruction-action-locale-adapter";
import { selectedEventBindingClosed, inheritedActionEvent, selectedActionOrigin } from "../src/hpsg/action-binding";
import { utteranceCurrentQuery, utterancePhraseRule } from "../src/hpsg/utterance";
import type { UtteranceSourceCurrent } from "../src/hpsg/utterance";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign, HpsgMotherAcceptance } from "../src/hpsg/signature";

function required<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) throw new TypeError("Missing actual " + name);
  return value;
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
function nativeWaitReadings(unframed = false) {
  const source = "wait for 30 seconds before rinsing with water and wait for 30 seconds after rinsing with warm water";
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
  const starts = [0, and + 1], bodies: HpsgSign[][] = [];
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
      expect(production.daughterRoles?.(actionInput)).toEqual({ left: 16, right: 0 });
      expect(production.daughterRoles?.(eventInput)).toEqual({ left: 0, right: 16 });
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
    // Native nested-Action Event readings retain a different source obligation.
    const framed = nativeWaitReadings();
    for (const { event } of framed.localSources) {
      expect(procedureEventInputConstraint(event)).toBeUndefined();
      expect(production.classify(framed.context, event, 1)).toBeUndefined();
    }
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
    const query = utteranceCurrentQuery(production, receiver);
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
      expect(materializeProcedureMethodSource(source.method)).toBe(inputMethod);
      expect(source.method.fields).toBe(inputMethod);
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
      expect(row.text).toBe("Rinse with water");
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
