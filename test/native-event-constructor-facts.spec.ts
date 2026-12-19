import { preserveSelectedActionOrigin } from "../src/action-origin";
import { expect, it } from "vitest";
import { lexInput } from "../src/lexer/lex";
import { eventContext } from "./helpers/event-chart";
import { eventConstituentLexicalRule, EVENT_CONSTITUENT_PHRASE_RULE as eventRule } from "../src/hpsg/event-constituents";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { selectEventDaughters } from "../src/hpsg/action-scope";
import { eventHeadDaughters, refineSelectedEvent, bindSelectedActionEvents, bindSelectedDoseArgument, selectedActionOwnsMethod } from "../src/hpsg/action-binding";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";
import { lexicalSign, type HpsgDoseFeature, type HpsgMethodFeature } from "../src/hpsg/signature";

function selectedEvent() {
  const context = eventContext(lexInput("rinse after breakfast"));
  context.deps = nativeUnificationContext({ ...context.deps, sourceTokens: context.tokens });
  const lexical = eventConstituentLexicalRule();
  const head = lexical.match(context, 1).find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
  const nominal = lexical.match(context, 2).find(sign => sign.synsem.cont.eventSyntax?.kind === "nominal")!;
  const sign = eventRule.combine(context, head, nominal)!;
  const event = sign.synsem.cont.eventSelections![0];
  const owner: AdviceFrame = { force: AdviceForce.Sequence, predicate: { lemma: "rinse" },
    args: [{ role: AdviceArgumentRole.Time, text: event.sourceText, span: event.source }],
    span: { start: 0, end: context.state.input.length }, sourceText: context.state.input };
  const method: HpsgMethodFeature = { verb: "rinse", headClass: "procedure",
    procedureHead: true, sourceRange: { start: 0, end: 5 }, actionOwner: owner };
  return { context, sign, event, owner, method };
}

it("shares the selected Event constructor across proofs while retaining each actual Action owner", () => {
  const { context, sign, event, owner, method } = selectedEvent();
  const owners = [owner, { ...owner, args: owner.args.slice() }];
  const finals: AdviceFrame[] = [];
  for (const actual of owners) {
    const localMethod = { ...method, actionOwner: actual };
    let first: AdviceFrame | undefined;
    for (let proof = 0; proof < 8; proof++) {
      const scoped = selectEventDaughters(sign.synsem, [actual], undefined, localMethod,
        undefined, undefined, undefined, context.deps);
      const result = bindSelectedActionEvents([actual], scoped.cont.eventSelections,
        scoped.valence.instructions, context.deps.sourceText, undefined, false, context.deps);
      const current = result.actions![0];
      expect(current).not.toBe(actual);
      if (first) expect(current).toBe(first);
      else first = current;
      expect(result.events![0].source).toBe(event.source);
      expect(result.events![0].daughters).toBe(event.daughters);
      expect(selectedActionOwnsMethod(current, localMethod)).toBe(true);
      expect(selectedActionOwnsMethod(current, { ...method, actionOwner: owners.find(value => value !== actual)! })).toBe(false);
    }
    finals.push(first!);
  }
  expect(finals[0]).not.toBe(finals[1]);
});

it("keeps independent nominal Event daughters separate even when their values match", () => {
  const first = selectedEvent(), second = selectedEvent();
  const values: AdviceFrame[] = [];
  for (const source of [first, second]) {
    const scoped = selectEventDaughters(source.sign.synsem, [first.owner], undefined, first.method,
      undefined, undefined, undefined, first.context.deps);
    const result = bindSelectedActionEvents([first.owner], scoped.cont.eventSelections,
      scoped.valence.instructions, first.context.deps.sourceText, undefined, false, first.context.deps);
    values.push(result.actions![0]);
    expect(result.events![0].daughters).toBe(source.event.daughters);
    expect(result.events![0].source).toBe(source.event.source);
    expect(result.actions![0].args).toContain(source.event.timing!.arguments[0]);
  }
  expect(values[0]).not.toBe(values[1]);
});

it("shares proved dose-reference wording without accepting a different administration owner", () => {
  const context = selectedEvent().context;
  const argument = { role: AdviceArgumentRole.Object, text: "it", span: { start: 20, end: 22 } };
  const drink: AdviceFrame = { force: AdviceForce.Sequence, predicate: { lemma: "drink" }, args: [argument],
    span: { start: 14, end: 22 }, sourceText: "drink it" };
  const amount = { role: AdviceArgumentRole.Amount, text: "1 packet", quantity: { value: 1, unit: "packet" },
    span: { start: 4, end: 12 } };
  const mix: AdviceFrame = { force: AdviceForce.Sequence, predicate: { lemma: "mix" }, args: [amount],
    span: { start: 0, end: 12 }, sourceText: "mix 1 packet" };
  const dose: HpsgDoseFeature = { value: 1, unit: "packet",
    actionBinding: { frame: mix, argument: amount, administration: drink } };
  const method: HpsgMethodFeature = { verb: "drink", headClass: "administration", sourceRange: { start: 14, end: 19 },
    actionOwner: drink, doseReference: { frame: drink, argument } };
  let first: AdviceFrame | undefined;
  for (let proof = 0; proof < 8; proof++) {
    const current = bindSelectedDoseArgument([drink], dose, method, undefined, context.deps)![0];
    expect(current.args[0].text).toBe("it");
    expect(current.args[0].medicationReferenceI18n).toBeDefined();
    expect(selectedActionOwnsMethod(current, method)).toBe(true);
    if (first) expect(current).toBe(first);
    else first = current;
  }
  const other: AdviceFrame = { ...drink, args: drink.args.slice() };
  const unbound = bindSelectedDoseArgument([drink], {
    ...dose, actionBinding: { ...dose.actionBinding!, administration: other }
  }, method, undefined, context.deps)![0];
  expect(unbound).toBe(drink);
  expect(unbound.args[0].medicationReferenceI18n).toBeUndefined();
});


it("completes retained Event ownership before publishing a shared Action constructor", () => {
  const context = eventContext(lexInput("rinse with water at bedtime"));
  context.deps = nativeUnificationContext({ ...context.deps, sourceTokens: context.tokens });
  const lexical = eventConstituentLexicalRule();
  const complement = (start: number) => {
    const head = lexical.match(context, start).find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
    const nominal = lexical.match(context, start + 1).find(sign => sign.synsem.cont.eventSyntax?.kind === "nominal")!;
    return eventRule.combine(context, head, nominal)!;
  };
  const material = complement(1), temporal = complement(3);
  const materialEvent = material.synsem.cont.eventSelections![0];
  const timeEvent = temporal.synsem.cont.eventSelections![0];
  const water = materialEvent.arguments![0], time = timeEvent.timing!.arguments[0];
  const owner: AdviceFrame = { force: AdviceForce.Sequence,
    predicate: { lemma: "rinse", semanticClass: "cleanse" }, args: [
      { role: AdviceArgumentRole.Substance, text: water.text, span: water.span, relation: water.relation },
      { role: AdviceArgumentRole.Time, text: time.text, span: time.span, normalized: time.normalized, relation: time.relation }
    ], span: { start: 0, end: context.state.input.length }, sourceText: context.state.input };
  const first = bindSelectedActionEvents([owner], [{ ...materialEvent, owner }],
    material.synsem.valence.instructions, context.deps.sourceText, undefined, false, context.deps);
  const selected = first.actions![0], retained = first.events![0];
  expect(selected).not.toBe(owner);
  expect(retained.owner).toBe(selected);
  const event = { ...timeEvent, owner: selected, representation: "instruction" as const,
    arguments: timeEvent.timing!.arguments, instruction: timeEvent.timing!.instruction };
  let firstAction: AdviceFrame | undefined, firstRetained = retained;
  for (let proof = 0; proof < 8; proof++) {
    const result = bindSelectedActionEvents([selected], [retained, event],
      [...(first.instructions ?? []), event.instruction!], context.deps.sourceText,
      undefined, false, context.deps);
    const current = result.actions![0];
    const completed = result.events!.find(value => value.source === retained.source)!;
    expect(current).not.toBe(selected);
    expect(current.args).toContain(time);
    expect(completed.owner).toBe(current);
    expect(completed.source).toBe(retained.source);
    expect(completed.daughters).toBe(retained.daughters);
    expect(retained.owner).toBe(selected);
    expect(selectedActionOwnsMethod(current, { verb: "rinse", headClass: "procedure",
      sourceRange: { start: 0, end: 5 }, actionOwner: selected })).toBe(true);
    if (firstAction) {
      expect(current).toBe(firstAction);
      expect(completed).toBe(firstRetained);
    } else {
      firstAction = current;
      firstRetained = completed;
    }
  }
});

function rinseScopeFixture() {
  const context = eventContext(lexInput("rinse with water at bedtime"));
  context.deps = nativeUnificationContext({ ...context.deps, sourceTokens: context.tokens });
  const lexical = eventConstituentLexicalRule();
  const complement = (start: number) => {
    const head = lexical.match(context, start).find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
    const nominal = lexical.match(context, start + 1).find(sign => sign.synsem.cont.eventSyntax?.kind === "nominal")!;
    return eventRule.combine(context, head, nominal)!;
  };
  const material = complement(1), temporal = complement(3);
  const materialEvent = material.synsem.cont.eventSelections![0], timeEvent = temporal.synsem.cont.eventSelections![0];
  const water = materialEvent.arguments![0], time = timeEvent.timing!.arguments[0];
  const owner: AdviceFrame = { force: AdviceForce.Sequence,
    predicate: { lemma: "rinse", semanticClass: "cleanse" }, args: [
      { role: AdviceArgumentRole.Substance, text: water.text, span: water.span, relation: water.relation },
      { role: AdviceArgumentRole.Time, text: time.text, span: time.span, normalized: time.normalized, relation: time.relation }
    ], span: { start: 0, end: context.state.input.length }, sourceText: context.state.input };
  const first = bindSelectedActionEvents([owner], [{ ...materialEvent, owner }],
    material.synsem.valence.instructions, context.deps.sourceText, undefined, false, context.deps);
  const current = first.actions![0];
  const change = (selected: AdviceFrame) => ({ owner: selected, representation: "instruction" as const,
    arguments: timeEvent.timing!.arguments, instruction: timeEvent.timing!.instruction, administration: undefined });
  return { context, owner, current, first, timeEvent, time, change, temporal };
}

it("reuses a native Event scope reached directly or through an earlier owner", () => {
  const f = rinseScopeFixture();
  const earlier = refineSelectedEvent(f.context.deps, f.timeEvent, f.change(f.owner));
  const direct = refineSelectedEvent(f.context.deps, f.timeEvent, f.change(f.current));
  const continued = refineSelectedEvent(f.context.deps, earlier, f.change(f.current));
  expect(continued).toBe(direct);
  expect(continued.source).toBe(f.timeEvent.source);
  expect(continued.daughters).toBe(f.timeEvent.daughters);
  expect(continued.timing).toBe(f.timeEvent.timing);
  expect(continued.arguments).toBe(f.timeEvent.timing!.arguments);
  expect(earlier.owner).toBe(f.owner);
});

it("binds an earlier and current Event scope to one actual completed Action", () => {
  const f = rinseScopeFixture(), retained = f.first.events![0];
  const earlier = refineSelectedEvent(f.context.deps, f.timeEvent, f.change(f.owner));
  const current = refineSelectedEvent(f.context.deps, f.timeEvent, f.change(f.current));
  const bind = (event: typeof earlier) => bindSelectedActionEvents([f.current], [retained, event],
    [...(f.first.instructions ?? []), event.instruction!], f.context.deps.sourceText,
    undefined, false, f.context.deps);
  const first = bind(earlier), second = bind(current);
  expect(first.actions![0]).toBe(second.actions![0]);
  expect(first.actions![0].args).toContain(f.time);
  const a = first.events!.find(event => event.source === f.timeEvent.source)!;
  const b = second.events!.find(event => event.source === f.timeEvent.source)!;
  expect(a).toBe(b);
  expect(a.owner).toBe(first.actions![0]);
  expect(a.source).toBe(f.timeEvent.source);
  expect(a.daughters).toBe(f.timeEvent.daughters);
  // A sibling has no actual predecessor relation to the selected binding target.
  const sibling = preserveSelectedActionOrigin(f.owner, { ...f.owner, args: f.owner.args.slice() });
  const independent = refineSelectedEvent(f.context.deps, f.timeEvent, f.change(sibling));
  expect(bind(independent).actions![0]).not.toBe(first.actions![0]);
});

it("retains the actual Event source through its headed constructor and later scope", () => {
  const f = rinseScopeFixture();
  const headed = (owner: AdviceFrame) => {
    const sign = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction",
      tokens: f.context.tokens.slice(0, 3),
      synsem: { head: { method: { verb: "rinse", headClass: "procedure",
        sourceRange: { start: 0, end: 5 }, actionOwner: owner } },
        valence: { instructionActions: [owner] }, cont: {} } });
    const result = eventHeadDaughters(sign, f.temporal, "left", undefined, undefined,
      f.context.deps.sourceText, f.context.tokens, f.context.deps);
    expect(result).toBeDefined();
    const event = result!.right.cont.eventSelections![0];
    expect(event.owner).toBe(owner);
    expect(event.source).toBe(f.timeEvent.source);
    expect(event.daughters).toBe(f.timeEvent.daughters);
    return event;
  };
  const oldHead = headed(f.owner), currentHead = headed(f.current);
  const first = refineSelectedEvent(f.context.deps, oldHead, f.change(f.current));
  const second = refineSelectedEvent(f.context.deps, currentHead, f.change(f.current));
  expect(first).toBe(second);
});
