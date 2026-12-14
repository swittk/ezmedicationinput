import "../src/index";
import { describe, expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { EVENT_CONSTITUENT_PHRASE_RULE, eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { independentActionConstraint } from "../src/hpsg/guarded-directive-domains";
import { selectedEventBindingClosed, inheritedActionEvent } from "../src/hpsg/action-binding";
import { utteranceCurrentQuery, utterancePhraseRule } from "../src/hpsg/utterance";
import type { UtteranceSourceCurrent } from "../src/hpsg/utterance";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgSign } from "../src/hpsg/signature";

function required<T>(value: T | null | undefined, name: string): T {
  if (value === null || value === undefined) throw new TypeError("Missing actual " + name);
  return value;
}

// Original native construction from the saved declaration/native counterexample.
// Both lexical Event readings stay distinct. No chart, replacement Sign,
// edited features, selected representative, or alternate technique evaluator.
function nativeWaitReadings() {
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
  for (let part = 0; part < starts.length; part++) {
    const start = starts[part], end = part === 0 ? and : tokens.length;
    const eventStart = tokens.findIndex((token, i) => i >= start && i < end &&
      (token.original === "before" || token.original === "after"));
    const actions = actionRule.match(context, start);
    const heads = eventRule.match(context, eventStart)
      .filter(sign => sign.synsem.cont.eventSyntax?.kind === "head");
    const nominals = actionRule.match(context, eventStart + 1).filter(sign => sign.span.end === end);
    const events: HpsgSign[] = [];
    for (const head of heads) for (const nominal of nominals) {
      const event = EVENT_CONSTITUENT_PHRASE_RULE.combine(context, head, nominal);
      if (event) events.push(event);
    }
    const values: HpsgSign[] = [];
    for (const action of actions) if (action.span.end === eventStart)
      for (const event of events) {
        const value = UNIFY_ADJACENT.combine(context, action, event);
        if (value) values.push(value);
      }
    bodies.push(values);
  }
  const connectors = connectorLexicalRule().match(context, and)
    .filter(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction");
  return { context, bodies, connectors };
}

describe("actual independent Action technique source and current query", () => {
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
