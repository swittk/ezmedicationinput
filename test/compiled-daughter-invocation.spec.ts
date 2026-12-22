import { expect, it } from "vitest";
import { compileDaughterPlan, DaughterRelationIndex, publishAdmittedChartDaughter } from "../src/hpsg/daughter-relation";
import { orderedRightOperands } from "../src/hpsg/selected-operands";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign, type HpsgMotherAcceptance, type HpsgDaughterProjectionInputs } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { utterancePhraseRule, terminalDelimiter } from "../src/hpsg/utterance";

const tokens = tokenize("one two three");
const make = (start: number, end: number, value: number, type: HpsgSign["type"] = "dose-sign") =>
  lexicalSign({ tokens: tokens.slice(start, end), type, rule: "test.compiled", score: 1,
    synsem: { head: { dose: { value } }, valence: {}, cont: {} } });

it.each(["type", "selection", "alternative"] as const)("checks %s admission for an already named pair", mode => {
  const context = { tokens }, calls: HpsgSign[][] = [];
  let equationReads = 0;
  const left = make(0, 1, 1), right = make(1, 2, 2), mother = make(0, 2, 9, "clause-sign");
  const rule: HpsgPhraseRule<typeof context> = {
    ...(mode === "selection" ? { admission: "selected" as const,
      selectedDaughters: () => [{ start: 1, end: 2 }] } : { admission: "join" as const }),
    id: "test.compiled-admission",
    left: mode === "type" ? "dose-sign" : undefined,
    daughterKeys: mode === "alternative" ? [{ left: s => s.synsem.head.dose?.value === 1,
      right: s => s.synsem.head.dose?.value === 2 }] : undefined,
    daughterPorts: () => ({ left: s => s, right: s => s }),
    daughterRelation: () => ({ left: () => { equationReads++; return 1; },
      right: () => { equationReads++; return 1; }, admits: () => true }),
    combine(_context, a, b) { calls.push([a, b]); return mother; }
  };
  const plan = compileDaughterPlan(rule, context);
  const badLeft = mode === "type" ? make(0, 1, 1, "site-sign") : left;
  const badRight = mode === "selection" ? make(1, 3, 2) : mode === "alternative" ? make(1, 2, 3) : right;
  if (mode === "alternative") {
    // Original Work uses the bound relation directly, before construction.
    const delivery = new DaughterRelationIndex(plan);
    expect(delivery.admits(badLeft, badRight)).toBe(false);
    expect(equationReads).toBe(0);
    expect(delivery.admits(left, right)).toBe(true);
  }
  expect(plan.combine(badLeft, badRight)).toBeUndefined();
  expect(calls).toHaveLength(0);
  expect(plan.combine(left, right)).toBe(mother);
  expect(calls).toEqual([[left, right]]);
});

it("retains pure deduction sharing and actual witnesses in each observation mode", () => {
  const context = { tokens }, left = make(0, 1, 1), equivalent = make(0, 1, 1), right = make(1, 2, 2);
  const a = {}, b = {}, calls: { left: HpsgSign; right: HpsgSign; key: object | undefined }[] = [];
  const rule: HpsgPhraseRule<typeof context> = {
    id: "test.compiled-deduction", admission: "join",
    daughterPorts: () => ({ left: () => a, right: () => b }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_context, l, r, _accept, key) {
      calls.push({ left: l, right: r, key });
      return make(0, 2, 9, "clause-sign");
    }
  };
  const plan = compileDaughterPlan(rule, context);
  const first = plan.combine(left, right), second = plan.combine(equivalent, right);
  expect(first).toBeDefined(); expect(second).toBeDefined(); expect(first).not.toBe(second);
  expect(calls[0].key).toBe(calls[1].key);
  expect(calls[0].left).toBe(left); expect(calls[1].left).toBe(equivalent);
  plan.combine(left, right, undefined, "ordinal");
  plan.combine(equivalent, right, undefined, "ordinal");
  expect(calls[2].key).not.toBe(calls[3].key);
  const selected = orderedRightOperands(rule, context, "ordinal");
  expect(selected.representatives([{ sign: left }, { sign: equivalent }], true)).toHaveLength(2);
  selected.combine(left, right); selected.combine(equivalent, right);
  expect(calls[4].key).not.toBe(calls[5].key);
  expect(calls[4].left).toBe(left); expect(calls[5].left).toBe(equivalent);
});

it("passes current acceptance on every call without retaining a mother decision", () => {
  const context = { tokens }, left = make(0, 1, 1), right = make(1, 2, 2);
  const seen: (HpsgMotherAcceptance | undefined)[] = [], keys: object[] = [];
  let allowed = false, admissions = 0;
  const accept: HpsgMotherAcceptance = () => { admissions++; return allowed; };
  const rule: HpsgPhraseRule<typeof context> = {
    id: "test.compiled-acceptance", admission: "join",
    daughterPorts: () => ({ left: s => s, right: s => s }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_context, _left, _right, acceptance, key) {
      seen.push(acceptance); keys.push(key!);
      const mother = make(0, 2, 9, "clause-sign");
      if (acceptance && !acceptance(mother.type, 0, 2, mother.synsem, 2, mother.score, 0)) return;
      return mother;
    }
  };
  const selected = orderedRightOperands(rule, context, "port");
  expect(selected.combine(left, right, accept)).toBeUndefined();
  allowed = true;
  expect(selected.combine(left, right, accept)).toBeDefined();
  allowed = false;
  expect(selected.combine(left, right, accept)).toBeUndefined();
  expect(seen).toEqual([accept, accept, accept]);
  expect(admissions).toBe(3);
  expect(new Set(keys).size).toBe(1);
});

it("requires a compiled producer for relation-index invocation", () => {
  const relation = new DaughterRelationIndex({ left: () => 1, right: () => 1, admits: () => true });
  expect(() => relation.combine(make(0, 1, 1), make(1, 2, 2))).toThrow("Missing compiled daughter invocation");
});

it("publishes an already admitted pair only through its compiled owner", () => {
  // Equal-valued tokens are still different authored daughters.
  const left = make(0, 1, 1), right = make(1, 2, 1), sibling = make(2, 3, 1);
  const selected = make(0, 2, 1, "clause-sign");
  const rule: HpsgPhraseRule<{ tokens: typeof tokens; selected: HpsgSign }> = {
    id: "test.bound-original-publication", admission: "join",
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(context, _left, _right, accept) {
      const actual = context.selected;
      return !accept || accept(actual.type, 0, 2, actual.synsem, 2, 1, 0) ? actual : undefined;
    }
  };
  const context = { tokens, selected };
  const bound = compileDaughterPlan(rule, context), source = new DaughterRelationIndex(bound);
  const distinct = new DaughterRelationIndex(compileDaughterPlan(rule, { ...context, selected: sibling }));
  const falseAuthority = new DaughterRelationIndex({ left: () => 1, right: () => 1, admits: () => true });
  const accept: HpsgMotherAcceptance = () => true;
  expect(source.admits(left, right)).toBe(true);
  const proof = source.deduction(left, right);
  expect(publishAdmittedChartDaughter(source, left, right, accept, proof)).toBe(bound.combine(left, right, accept));
  expect(() => publishAdmittedChartDaughter(source, left, sibling, accept, proof)).toThrow(TypeError);
  expect(() => publishAdmittedChartDaughter(distinct, left, right, accept, proof)).toThrow(TypeError);
  expect(() => publishAdmittedChartDaughter(falseAuthority, left, right, accept, proof)).toThrow(TypeError);
  expect(publishAdmittedChartDaughter(source, left, right, () => false, proof)).toBeUndefined();
});

it("re-evaluates the actual native Utterance live guard on named calls", () => {
  const source = "Take 1 tablet in the morning.", words = tokenize(source);
  const context: HpsgClauseContext = { state: new ParserState(source, words), tokens: words,
    rawTokens: lexInput(source), limit: words.length, dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"] };
  const cut = words.findIndex(word => word.original === ".");
  const left = parseHpsgClause({ ...context, limit: cut });
  const right = connectorLexicalRule().match({ ...context, tokens: words.slice(0, cut + 1), limit: cut + 1 }, cut).find(terminalDelimiter);
  if (!left || !right) throw new Error("Expected actual administration and terminal marker");
  nativeUnificationContext(context.deps);
  let blocked = false, calls = 0;
  context.clinicalCache.coveredTransfer = (a, b, observe) => {
    expect(a).toBe(left); expect(b).toBe(right); calls++;
    observe?.(() => blocked);
    return blocked;
  };
  const reads = new Map<() => unknown, unknown>();
  const accept = Object.assign(() => true, { nativeInstructionRelations: true as const,
    sharedDaughterDemand: true as const, observeLive(read: () => unknown) { reads.set(read, read()); } });
  const plan = compileDaughterPlan(utterancePhraseRule(), context);
  expect(plan.combine(left, right, accept)).toBeDefined();
  expect(calls).toBe(1);
  blocked = true;
  expect([...reads].some(([read, before]) => !Object.is(read(), before))).toBe(true);
  expect(plan.combine(left, right, accept)).toBeUndefined();
  expect(calls).toBe(2);
  blocked = false;
  expect(plan.combine(left, right, accept)).toBeDefined();
  expect(calls).toBe(3);
});

it.each(([1, 4, 16, 64].map(size => ({ size, observation: "port" as const })) as { size: number; observation: "port" | "ordinal" }[]).concat([1, 4, 16, 64].map(size => ({ size, observation: "ordinal" as const }))))(
  "reuses indexed projections for $size named $observation calls", ({ size, observation }) => {
    const context = { tokens }, left = make(0, 1, 1);
    const row = Array.from({ length: size }, (_, i) => ({ sign: make(1, 2, i + 1) }));
    let ports = 0, equations = 0, decisions = 0, calls = 0;
    const keys = new Set<object>(), witnesses: HpsgSign[] = [];
    const rule: HpsgPhraseRule<typeof context> = {
      id: "test.compiled-index-reuse", admission: "join",
      daughterPorts: () => ({
        left: sign => { ports++; return sign; },
        right: sign => { ports++; return sign; }
      }),
      daughterRelation: () => ({
        left: () => { equations++; return 1; },
        right: () => { equations++; return 1; },
        admits: () => { decisions++; return true; }
      }),
      combine(_context, actualLeft, right, _accept, key) {
        expect(actualLeft).toBe(left);
        calls++; keys.add(key!); witnesses.push(right);
        return make(0, 2, 9, "clause-sign");
      }
    };
    const selected = orderedRightOperands(rule, context, observation);
    const partners = selected(left, row);
    expect(partners.map(entry => entry.sign)).toEqual(row.map(entry => entry.sign));
    const projected = equations;
    for (let repeat = 0; repeat < 2; repeat++)
      for (const entry of partners) expect(selected.combine(left, entry.sign)).toBeDefined();
    expect(projected).toBe(size + 1);
    expect(equations).toBe(size + 1);
    expect(decisions).toBe(1);
    expect(ports).toBe(observation === "port" ? size + 1 : 0);
    expect(calls).toBe(2 * size);
    expect(keys.size).toBe(size);
    expect(witnesses).toEqual([...row, ...row].map(entry => entry.sign));
    console.log(JSON.stringify({ compiledInvocationCount: true, size, observation, projected, equations, decisions, ports, calls, deductions: keys.size }));
  });

import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame } from "../src/types";
import { registerIntrinsicActionDirective } from "../src/hpsg/action-binding";
import type { HpsgEventComplement } from "../src/hpsg/event-constituents";
import { EVENT_CONSTITUENT_PHRASE_RULE as event, eventConstituentLexicalRule } from "../src/hpsg/event-constituents";
import { eventContext } from "./helpers/event-chart";

it("binds current Event rank, selected quantity and nominal through the compiled entry", () => {
  const context = eventContext(lexInput("30 minutes before breakfast"));
  const lexical = eventConstituentLexicalRule();
  const offset = lexical.match(context, 0).find(sign => sign.synsem.cont.eventSyntax?.kind === "measure")!;
  const prep = lexical.match(context, offset.span.end).find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
  const noun = lexical.match(context, prep.span.end).find(sign => sign.synsem.cont.eventSyntax?.kind === "nominal")!;
  const original = offset.synsem.cont.eventSyntax, value = noun.synsem.cont.eventSyntax;
  if (original?.kind !== "measure" || value?.kind !== "nominal") throw Error("Missing selected lexical sign");
  const create = (sign: HpsgSign, eventSyntax: typeof original | typeof value, score: number) =>
    lexicalSign({ type: sign.type, rule: sign.evidence[0].rule, tokens: sign.tokens, score,
      synsem: { ...sign.synsem, cont: { eventSyntax } } });
  const plan = compileDaughterPlan(event, context);
  const firstHead = plan.combine(offset, prep)!;
  const initial = plan.combine(firstHead, noun)!;
  const prior = initial.synsem.cont.eventSelections![0].daughters[0];
  const quantity = { ...original.quantity }, nominal = { ...value.nominal };
  const nextHead = plan.combine(create(offset, { ...original, quantity }, offset.score + 1), prep)!;
  const nextNoun = create(noun, { ...value, nominal }, noun.score + 2);
  expect(plan.combine(nextHead, nextNoun, () => false)).toBeUndefined();
  const renewed = plan.combine(nextHead, nextNoun, () => true)!;
  const selected = renewed.synsem.cont.eventSelections![0].daughters[0];
  expect(renewed.score).toBe(initial.score + 3);
  expect(selected.quantity).toBe(quantity); expect(selected.nominal).toBe(nominal);
  expect(prior.quantity).toBe(original.quantity); expect(prior.nominal).toBe(value.nominal);
  const conflict = create(noun, { ...value, nominal: { ...nominal, siteValence: "nominal" } }, noun.score);
  expect(plan.combine(nextHead, conflict)).toBeUndefined();
  expect(plan.combine(firstHead, conflict)).toBeUndefined();
});

function compiledEventPair() {
  const context = eventContext(lexInput("after washing with water")), words = context.tokens;
  const range = (start: number, end: number) => ({ start: words[start].sourceStart, end: words[end - 1].sourceEnd });
  const head = eventConstituentLexicalRule().match(context, 0).find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
  const argument = { role: AdviceArgumentRole.Substance, relation: AdviceRelation.With, text: "water", span: range(3, 4) };
  const part: HpsgEventComplement = { start: 2, end: 4, relation: "with", connector: "",
    nominal: { start: 3, end: 4, kind: "substance", lead: "water", specificity: 1, argument } };
  const frame: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "wash" }, args: [argument],
    span: range(1, 4), sourceText: "washing with water" };
  registerIntrinsicActionDirective(frame, { head: range(1, 2), explicit: true });
  const candidate = lexicalSign({ type: "instruction-sign", tokens: words.slice(1), rule: "selected-action",
    synsem: { head: {}, valence: { instructionActions: [frame] },
      cont: { eventSelections: [{ kind: "complement", start: 2, end: 4, source: range(2, 4), sourceText: "with water",
        owner: frame, arguments: [argument], daughters: [part] }] } } });
  const right = lexicalSign({ type: "event-nominal-sign", tokens: words.slice(1), rule: "qualified-nominal",
    synsem: { head: {}, valence: {}, cont: { eventSyntax: { kind: "nominal",
      nominal: { start: 1, end: 4, kind: "opaque", lead: "washing", specificity: 0, adjuncts: [part] } } } } });
  return { context, head, right, candidate };
}

it("keeps actual Event Activity admission live across compiled invocations", () => {
  const { context, head, right, candidate } = compiledEventPair();
  const plan = compileDaughterPlan(event, context);
  expect(plan.combine(head, right)).toBeDefined();
  // Installing the source table is a different observation from changing
  // the already-bound source cell. Re-observe the actual current table.
  context.clinicalCache.activityComplements = new Map([[right, candidate]]);
  const reads = new Map<() => unknown, unknown>();
  const accept: HpsgMotherAcceptance = Object.assign(() => true, {
    observeLive(read: () => unknown) { reads.set(read, read()); }
  });
  const changed = () => [...reads].some(([read, before]) => !Object.is(read(), before));
  expect(plan.combine(head, right, accept)).toBeDefined();
  context.clinicalCache.activityComplements.set(candidate, candidate);
  expect(changed()).toBe(false);
  context.clinicalCache.activityComplements.set(head, candidate);
  expect(changed()).toBe(true);
  expect(plan.combine(head, right, accept)).toBeUndefined();
  context.clinicalCache.activityComplements.delete(head);
  expect(plan.combine(head, right, accept)).toBeDefined();
});

it.each(["index", "plan"] as const)("keeps signed-port refinement on the copied %s invocation", route => {
  const context = { tokens }, left = make(0, 1, 1), otherLeft = make(0, 1, 1);
  const right = make(1, 2, 2), otherRight = make(1, 2, 2);
  const leftPort = {}, rightPort = {}, leftMeaning = {}, rightMeaning = {};
  const pure = new Map([[leftPort, leftMeaning], [rightPort, rightMeaning]]);
  const calls: { left: HpsgSign; right: HpsgSign; key: object & { meaning?: object } }[] = [];
  let allowed = true, admissions = 0;
  const accept: HpsgMotherAcceptance = () => { admissions++; return allowed; };
  const plan = compileDaughterPlan({
    id: "test.refined-invocation", admission: "join",
    daughterPorts: () => ({ left: () => leftPort, right: () => rightPort, meaning: port => pure.get(port)! }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine(_context, a, b, approval, key) {
      calls.push({ left: a, right: b, key: key! });
      const mother = make(0, 2, 9, "clause-sign");
      return !approval || approval(mother.type, 0, 2, mother.synsem, 2, mother.score, 0) ? mother : undefined;
    }
  }, context);
  expect(plan.combine(left, right, accept)).toBeDefined();
  const base = calls[0].key;
  const factors = new Map<HpsgSign, { left?: object; right?: object }>([
    [left, { left: {} }], [otherLeft, { left: {} }],
    [right, { right: {} }], [otherRight, { right: {} }]
  ]);
  // Match the chart's existing signed-demand refinement, including the
  // pure meaning projection and its actual plan copy.
  const ports = plan.ports!;
  const terms = new WeakMap<object, WeakMap<object, object>>();
  const meaning = ports.meaning!;
  const original = new WeakMap<object, object>();
  const refine = (port: object, term?: object): object => {
    if (!term) return port;
    let row = terms.get(port);
    if (!row) terms.set(port, row = new WeakMap());
    let key = row.get(term);
    if (!key) { row.set(term, key = {}); original.set(key, port); }
    return key;
  };
  const copied = { ...plan, ports: {
    meaning: (port: object) => meaning(original.get(port) ?? port),
    left: (sign: HpsgSign) => refine(ports.left(sign), factors.get(sign)?.left),
    right: (sign: HpsgSign) => refine(ports.right(sign), factors.get(sign)?.right)
  } };
  const index = new DaughterRelationIndex(copied);
  const invoke = (a: HpsgSign, b: HpsgSign) => route === "index"
    ? index.combine(a, b, accept) : copied.combine(a, b, accept);
  allowed = false;
  expect(invoke(left, right)).toBeUndefined();
  allowed = true;
  expect(invoke(otherLeft, otherRight)).toBeDefined();
  expect(invoke(left, otherRight)).toBeDefined();
  expect(invoke(left, right)).toBeDefined();
  const first = calls[1].key, second = calls[2].key, mixed = calls[3].key;
  expect(new Set([base, first, second, mixed]).size).toBe(4);
  expect(calls[4].key).toBe(first);
  for (const key of [first, second, mixed]) expect(key.meaning).toBe(base.meaning);
  expect(base.meaning).toBeDefined();
  expect(calls.map(call => [call.left, call.right])).toEqual([
    [left, right], [left, right], [otherLeft, otherRight], [left, otherRight], [left, right]
  ]);
  expect(plan.combine(otherLeft, otherRight, accept)).toBeDefined();
  expect(calls[5].key).toBe(base);
  expect(admissions).toBe(6);
});

it("forwards only the current native guard witness through the compiled index", () => {
  const source = "Take 1 tablet in the morning.", words = tokenize(source);
  const context: HpsgClauseContext = { state: new ParserState(source, words), tokens: words,
    rawTokens: lexInput(source), limit: words.length, dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"] };
  const cut = words.findIndex(word => word.original === ".");
  const left = parseHpsgClause({ ...context, limit: cut });
  const right = connectorLexicalRule().match({ ...context, tokens: words.slice(0, cut + 1), limit: cut + 1 }, cut).find(terminalDelimiter);
  if (!left || !right) throw new Error("Expected actual administration and terminal marker");
  nativeUnificationContext(context.deps);
  let blocked = false, calls = 0;
  context.clinicalCache.coveredTransfer = (a, b) => {
    expect(a).toBe(left); expect(b).toBe(right); calls++;
    return blocked;
  };
  const accept: HpsgMotherAcceptance = Object.assign(() => true, {
    nativeInstructionRelations: true as const, sharedDaughterDemand: true as const
  });
  const rule = utterancePhraseRule(), guard = rule.restricted!.liveAdmits!;
  const delivery = new DaughterRelationIndex(compileDaughterPlan(rule, context));
  expect(guard(context, left, right)).toBe(true);
  expect(calls).toBe(1);
  expect(delivery.combine(left, right, accept, guard)).toBeDefined();
  expect(calls).toBe(1);
  blocked = true;
  expect(delivery.combine(left, right, accept)).toBeUndefined();
  expect(calls).toBe(2);
  blocked = false;
  expect(delivery.combine(left, right, accept)).toBeDefined();
  expect(calls).toBe(3);
});

it.each([false, true])("shares immutable decisions with omitted refinements on side %s", onLeft => {
  const context = { tokens };
  const row = [1, 2, 0].map(value => ({ sign: make(onLeft ? 0 : 1, onLeft ? 1 : 2, value) }));
  const comparisons = new Map<string, number>();
  let primaryChecks = 0, bodies = 0;
  const value = (sign: HpsgSign) => sign.synsem.head.dose!.value!;
  const index = new DaughterRelationIndex<{ sign: HpsgSign }>(compileDaughterPlan({
    id: "test.compiled-partial-equations", admission: "join",
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    daughterRelation: () => [{
      left: () => 1, right: () => 1,
      admits() { primaryChecks++; return true; }
    }, {
      left: sign => value(sign) || undefined,
      right: sign => value(sign) || undefined,
      admits(a, b) {
        const key = a + "/" + b;
        comparisons.set(key, (comparisons.get(key) ?? 0) + 1);
        return a === b;
      }
    }],
    combine() { bodies++; return make(0, 2, 9, "clause-sign"); }
  }, context));
  for (const amount of [1, 2, 0]) {
    const fixed = make(onLeft ? 1 : 0, onLeft ? 2 : 1, amount);
    const selected: HpsgSign[] = [];
    index.select(fixed, onLeft, row, group => {
      for (const entry of group) selected.push(entry.sign);
    });
    const expected = row.filter(entry => !amount || !value(entry.sign) || value(entry.sign) === amount);
    expect(selected).toEqual(expected.map(entry => entry.sign));
    for (const entry of row) {
      const result = onLeft ? index.combine(entry.sign, fixed) : index.combine(fixed, entry.sign);
      expect(!!result).toBe(expected.indexOf(entry) >= 0);
    }
  }
  expect(primaryChecks).toBe(1);
  expect(comparisons.size).toBe(4);
  expect([...comparisons.values()]).toEqual([1, 1, 1, 1]);
  expect(bodies).toBe(7);
});

it("preserves exact numeric terms in cached positive and negative decisions", () => {
  const positive = make(0, 1, 0), negative = make(0, 1, -0);
  expect(Object.is(negative.synsem.head.dose!.value, -0)).toBe(true);
  let decisions = 0;
  const relation = new DaughterRelationIndex({
    left: sign => sign.synsem.head.dose!.value!,
    right: sign => sign.synsem.head.dose!.value!,
    admits(left, right) { decisions++; return Object.is(left, right); }
  });
  for (let repeat = 0; repeat < 3; repeat++) {
    expect(relation.admits(positive, positive)).toBe(true);
    expect(relation.admits(negative, positive)).toBe(false);
    expect(relation.admits(positive, negative)).toBe(false);
    expect(relation.admits(negative, negative)).toBe(true);
  }
  expect(decisions).toBe(4);
});

it("shares exact immutable terms and positive and negative decisions across recreated indexes", () => {
  const terms = [0, -0, {}, {}];
  const left = terms.map((_term, index) => make(0, 1, index));
  const right = terms.map((_term, index) => make(1, 2, index));
  let leftReads = 0, rightReads = 0, decisions = 0, leftPorts = 0, rightPorts = 0;
  const plan = compileDaughterPlan({
    id: "test.retained-equations", admission: "join",
    daughterPorts: () => ({ left(sign) { leftPorts++; return sign; }, right(sign) { rightPorts++; return sign; } }),
    daughterRelation: () => ({
      left(sign) { leftReads++; return terms[sign.synsem.head.dose!.value!]; },
      right(sign) { rightReads++; return terms[sign.synsem.head.dose!.value!]; },
      admits(a, b) { decisions++; return Object.is(a, b); }
    }), combine: () => undefined
  }, undefined);
  for (const observation of ["port", "ordinal", "port"] as const) {
    const index = new DaughterRelationIndex(plan, observation);
    for (let a = 0; a < left.length; a++) for (let b = 0; b < right.length; b++) {
      expect(index.admits(left[a], right[b])).toBe(a === b);
      expect(index.port(left[a], true)).toBe(left[a]);
      expect(index.port(right[b], false)).toBe(right[b]);
    }
  }
  expect({ leftReads, rightReads, decisions, leftPorts, rightPorts })
    .toEqual({ leftReads: 4, rightReads: 4, decisions: 16, leftPorts: 4, rightPorts: 4 });
});

it("keeps immutable observations inside their actual compiled lexical context", () => {
  let decisions = 0;
  const rule: HpsgPhraseRule<{ allowed: boolean }> = {
    id: "test.bound-equations", admission: "join",
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    daughterRelation: context => ({
      left: () => 0, right: () => 0,
      admits() { decisions++; return context.allowed; }
    }), combine: () => undefined
  };
  const permitted = compileDaughterPlan(rule, { allowed: true });
  const rejected = compileDaughterPlan(rule, { allowed: false });
  const left = make(0, 1, 1), right = make(1, 2, 2);
  for (let pass = 0; pass < 3; pass++) {
    expect(new DaughterRelationIndex(permitted).admits(left, right)).toBe(true);
    expect(new DaughterRelationIndex(rejected).admits(left, right)).toBe(false);
  }
  expect(decisions).toBe(2);
});

it("shares equations across signed ports while preserving actual acceptance and deduction keys", () => {
  const left = make(0, 1, 1), right = make(1, 2, 2), mother = make(0, 2, 3, "clause-sign");
  const a = {}, b = {}, signedA = {}, signedB = {};
  const ports = [0, 0], signedPorts = [0, 0];
  const calls: { left: HpsgSign; right: HpsgSign; key: object | undefined }[] = [];
  let leftReads = 0, rightReads = 0, decisions = 0, acceptances = 0, allowed = true;
  const accept: HpsgMotherAcceptance = () => { acceptances++; return allowed; };
  const plan = compileDaughterPlan({
    id: "test.signed-equations", admission: "join",
    daughterPorts: () => ({ left: () => { ports[0]++; return a; }, right: () => { ports[1]++; return b; } }),
    daughterRelation: () => ({
      left() { leftReads++; return 0; }, right() { rightReads++; return 0; },
      admits() { decisions++; return true; }
    }),
    combine(_context, l, r, acceptance, key) {
      calls.push({ left: l, right: r, key });
      if (!acceptance || acceptance(mother.type, 0, 2, mother.synsem, 2, mother.score, 0)) return mother;
    }
  }, undefined);
  const refined = { ...plan, ports: {
    left: () => { signedPorts[0]++; return signedA; }, right: () => { signedPorts[1]++; return signedB; }
  } };
  expect(new DaughterRelationIndex(plan).combine(left, right, accept)).toBe(mother);
  allowed = false;
  expect(new DaughterRelationIndex(refined).combine(left, right, accept)).toBeUndefined();
  allowed = true;
  expect(new DaughterRelationIndex(refined).combine(left, right, accept)).toBe(mother);
  expect(calls.map(call => [call.left, call.right])).toEqual([[left, right], [left, right], [left, right]]);
  expect(calls[0].key).not.toBe(calls[1].key);
  expect(calls[1].key).toBe(calls[2].key);
  expect({ leftReads, rightReads, decisions, acceptances })
    .toEqual({ leftReads: 1, rightReads: 1, decisions: 1, acceptances: 3 });
  expect(ports).toEqual([1, 1]);
  expect(signedPorts).toEqual([1, 1]);
});

it("keeps a copied equation view separate from deductions shared with its original plan", () => {
  let originalChecks = 0, changedChecks = 0;
  const plan = compileDaughterPlan({
    id: "test.copied-equations", admission: "join",
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    daughterRelation: () => ({
      left: () => 0, right: () => 0,
      admits() { originalChecks++; return true; }
    }), combine: () => undefined
  }, undefined);
  const changed = { ...plan, equations: [{
    left: () => 0, right: () => 0,
    admits() { changedChecks++; return false; }
  }] };
  const left = make(0, 1, 1), right = make(1, 2, 2);
  for (let pass = 0; pass < 3; pass++) {
    expect(new DaughterRelationIndex(plan).admits(left, right)).toBe(true);
    expect(new DaughterRelationIndex(changed).admits(left, right)).toBe(false);
  }
  expect({ originalChecks, changedChecks }).toEqual({ originalChecks: 1, changedChecks: 1 });
});

it("keeps primary totality separate from a sparse observation of the same equation view", () => {
  const plan = compileDaughterPlan({
    id: "test.primary-equations", admission: "join",
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    combine: () => undefined
  }, undefined);
  const equations = [{ left: () => undefined, right: () => 0, admits: () => false }];
  const sparse = { ...plan, production: undefined, equations };
  const total = { ...plan, equations };
  const left = make(0, 1, 1), right = make(1, 2, 2);
  expect(new DaughterRelationIndex(sparse).admits(left, right)).toBe(true);
  expect(() => new DaughterRelationIndex(total).admits(left, right)).toThrow("Missing primary daughter term");
  expect(new DaughterRelationIndex(sparse).admits(left, right)).toBe(true);
});


it("preserves exact own-edge current obligations through compiled projection", () => {
  const context = { tokens }, active = { key: "source" };
  const left = { key: "left" }, right = { key: "right" }, current = { key: "current" };
  const seen: (HpsgDaughterProjectionInputs | undefined)[] = [];
  const rule: HpsgPhraseRule<typeof context> = {
    id: "test.compiled-projection-inputs", admission: "join",
    daughterPorts: () => ({ left: sign => sign, right: sign => sign }),
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine: () => undefined,
    restricted: {
      classify: () => active, compose: () => active,
      project(actualContext, producer, value, start, end, inputs) {
        expect(actualContext).toBe(context); expect(producer).toBe(rule.restricted);
        expect(value).toBe(active); expect([start, end]).toEqual([0, 2]);
        seen.push(inputs);
        if (!inputs || inputs.leftCurrent !== undefined || inputs.rightCurrent !== undefined) return null;
        return value;
      }
    }
  };
  const project = compileDaughterPlan(rule, context).constraint!.project!;
  const plain: HpsgDaughterProjectionInputs = { left, right };
  const cases: (HpsgDaughterProjectionInputs | undefined)[] = [
    plain, { left, right, leftCurrent: null }, { left, right, rightCurrent: null },
    { left, right, leftCurrent: current }, { left, right, rightCurrent: current }, undefined, plain
  ];
  for (const inputs of cases) {
    expect(project(rule.restricted!, active, 0, 2, inputs)).toBe(inputs === plain ? active : null);
    expect(seen[seen.length - 1]).toBe(inputs);
  }
});


it("shares immutable ports while each reader retains its own live supports", () => {
  let reads = 0;
  const plan = compileDaughterPlan({
    id: "test.shared-port-support", admission: "join",
    daughterPorts: () => ({ left(sign) { reads++; return sign; }, right: sign => sign }),
    daughterRelation: () => ({ left: () => 0, right: () => 0, admits: () => true }),
    combine: () => undefined
  }, undefined);
  const sign = make(0, 1, 1);
  const early = { sign, live: true }, late = { sign, live: true };
  const a = new DaughterRelationIndex<typeof early>(plan).factor(early, true);
  const b = new DaughterRelationIndex<typeof late>(plan).factor(late, true);
  expect(a.port).toBe(b.port);
  expect(a).not.toBe(b);
  early.live = false;
  expect(a.current()).toBeUndefined();
  expect(b.current()).toBe(late);
  expect(reads).toBe(1);
});
