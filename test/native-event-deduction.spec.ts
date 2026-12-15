import { combineSignFeatureStructures } from "../src/hpsg/feature-structure";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { recordProcedureDependency } from "../src/hpsg/rule-context";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { connectorLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { bareSiteLexicalRule } from "../src/hpsg/rules/site-rules";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { compileDaughterPlan } from "../src/hpsg/daughter-relation";
import { independentActionConstraint } from "../src/hpsg/guarded-directive-domains";
import { eventConstituentPhraseRule } from "../src/hpsg/event-constituents";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { parseHpsgChart, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { registerIntrinsicActionDirective } from "../src/hpsg/action-binding";
import type { HpsgEventComplement, HpsgEventNominal } from "../src/hpsg/event-constituents";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame } from "../src/types";
import { expect, it } from "vitest";
import { eventContext } from "./helpers/event-chart";
import { lexInput } from "../src/lexer/lex";
import { EVENT_CONSTITUENT_PHRASE_RULE as event, eventConstituentLexicalRule, lexicalEventComplement } from "../src/hpsg/event-constituents";
import { lexicalSign, type HpsgSign, type HpsgMotherAcceptance } from "../src/hpsg/signature";
import { utteranceCurrentQuery, utterancePhraseRule } from "../src/hpsg/utterance";

it("keeps current measure, nominal, rank and live approval on the same Event equation", () => {
  const context = eventContext(lexInput("30 minutes before breakfast"));
  const lexical = eventConstituentLexicalRule();
  const offset = lexical.match(context, 0).find(sign => sign.synsem.cont.eventSyntax?.kind === "measure")!;
  const prep = lexical.match(context, offset.span.end).find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
  const noun = lexical.match(context, prep.span.end).find(sign => sign.synsem.cont.eventSyntax?.kind === "nominal")!;
  const original = offset.synsem.cont.eventSyntax, value = noun.synsem.cont.eventSyntax;
  if (original?.kind !== "measure" || value?.kind !== "nominal") throw Error("missing selected lexical sign");
  const partners = event.daughterPorts(context);
  const create = (sign: HpsgSign, eventSyntax: typeof original | typeof value, score: number) =>
    lexicalSign({ type: sign.type, rule: sign.evidence[0].rule, tokens: sign.tokens, score,
      synsem: { ...sign.synsem, cont: { eventSyntax } } });
  const firstHead = event.combine(context, offset, prep)!;
  const initial = event.combine(context, firstHead, noun)!;
  const prior = initial.synsem.cont.eventSelections![0].daughters[0];
  const quantity = { ...original.quantity }, nominal = { ...value.nominal };
  const nextHead = event.combine(context, create(offset, { ...original, quantity }, offset.score + 1), prep)!;
  const nextNoun = create(noun, { ...value, nominal }, noun.score + 2);
  expect(partners.meaning!(partners.left(firstHead))).toBe(partners.meaning!(partners.left(nextHead)));
  expect(partners.meaning!(partners.right(noun))).toBe(partners.meaning!(partners.right(nextNoun)));
  expect(event.combine(context, nextHead, nextNoun, () => false)).toBeUndefined();
  const renewed = event.combine(context, nextHead, nextNoun, () => true)!;
  const selected = renewed.synsem.cont.eventSelections![0].daughters[0];
  expect(renewed.score).toBe(initial.score + 3);
  expect(selected.quantity).toBe(quantity);
  expect(selected.nominal).toBe(nominal);
  expect(prior.quantity).toBe(original.quantity);
  expect(prior.nominal).toBe(value.nominal);
  const conflict = create(noun, { ...value, nominal: { ...nominal, siteValence: "nominal" } }, noun.score);
  expect(event.combine(context, nextHead, conflict)).toBeUndefined();
  expect(event.combine(context, firstHead, conflict)).toBeUndefined();
});


it("distinguishes an actual Method owner from an equal separate Action", () => {
  const context = eventContext(lexInput("after applying to arm daily"));
  const tokens = context.tokens;
  const range = (start: number, end = start + 1) =>
    ({ start: tokens[start].sourceStart, end: tokens[end - 1].sourceEnd });
  const argument = { role: AdviceArgumentRole.Site, text: "arm", relation: AdviceRelation.To, span: range(3) };
  const action: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "apply" }, args: [argument],
    span: range(1, 4), sourceText: "applying to arm" };
  const head = eventConstituentLexicalRule().match(context, 0)
    .find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
  const make = (owner: AdviceFrame) => lexicalSign({ type: "instruction-sign", rule: "test.selected-target",
    tokens: tokens.slice(1), synsem: {
      head: { method: { verb: "apply", headClass: "administration", sourceRange: range(1), actionOwner: owner } },
      valence: { instructionActions: [action], site: { text: "arm", range: range(3), actionOwner: action },
        temporal: { recurrenceRanges: [range(4)] } }, cont: {}
    } });
  const good = make(action), bad = make({ ...action });
  const cold = { ...context, clinicalCache: {} };
  expect(event.combine(cold, head, bad)).toBeUndefined();
  expect(event.combine(context, head, good)).toBeDefined();
  expect(event.combine(context, head, bad)).toBeUndefined();
  expect(event.combine(context, head, good)).toBeDefined();
});

it("distinguishes the selected material nominal from an equal separate nominal", () => {
  const context = eventContext(lexInput("after mixing with 1 tablet daily"));
  const tokens = context.tokens;
  const range = (start: number, end = start + 1) =>
    ({ start: tokens[start].sourceStart, end: tokens[end - 1].sourceEnd });
  const amount = { role: AdviceArgumentRole.Amount, text: "1 tablet", span: range(3, 5),
    relation: AdviceRelation.With, quantity: { value: 1, unit: "tablet" } };
  const material = { role: AdviceArgumentRole.Material, text: "1 tablet",
    relation: AdviceRelation.With, span: amount.span };
  const action: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "mix" }, args: [amount],
    span: range(1, 5), sourceText: "mixing with 1 tablet" };
  const head = eventConstituentLexicalRule().match(context, 0)
    .find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
  const make = (argument: typeof material) => lexicalSign({ type: "instruction-sign",
    rule: "test.measured-material", tokens: tokens.slice(1), synsem: {
      head: { method: { verb: "mix", procedureHead: true, sourceRange: range(1) },
        dose: { value: 1, unit: "tablet", actionBinding: { frame: action, argument: amount, nominal: material } } },
      valence: { instructionActions: [action], temporal: { recurrenceRanges: [range(5)] } },
      cont: { eventSelections: [{ kind: "complement", start: 2, end: 5, source: range(2, 5),
        sourceText: "with 1 tablet", owner: action, arguments: [amount],
        daughters: [{ start: 2, end: 5, relation: "with", connector: "", nominal: {
          start: 3, end: 5, kind: "material", lead: "1", specificity: 1, argument
        } }] }] }
    } });
  const selected = make(material), independent = make({ ...material });
  const cold = { ...context, clinicalCache: {} };
  expect(event.combine(cold, head, independent)).toBeDefined();
  expect(event.combine(context, head, selected)).toBeUndefined();
  expect(event.combine(context, head, independent)).toBeDefined();
  expect(event.combine(context, head, selected)).toBeUndefined();
});


it("keeps the actual Time argument selected by an open clock reference", () => {
  const context = eventContext(lexInput("after taking at noon or night"));
  const tokens = context.tokens;
  const range = (start: number, end = start + 1) =>
    ({ start: tokens[start].sourceStart, end: tokens[end - 1].sourceEnd });
  const argument = { role: AdviceArgumentRole.Time, relation: AdviceRelation.On,
    text: "noon or night", normalized: "noon or night", span: range(3, 6) };
  const action: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "take" },
    args: [argument], span: range(1, 6), sourceText: "taking at noon or night" };
  const noon = { role: AdviceArgumentRole.Time, relation: AdviceRelation.On,
    text: "noon", normalized: "12:00", span: range(3) };
  const inner = {
    head: { schedule: { timeOfDay: ["12:00"], sourceRanges: [range(3)] } },
    valence: { instructionActions: [action], temporal: { clocks: [{
      sourceRange: range(3), values: ["12:00"], arguments: [noon], owner: action,
      selectedScope: "administration" as const
    }] } }, cont: {}
  };
  const make = (time: typeof argument) => lexicalSign({ type: "event-nominal-sign", rule: "test.open-clock",
    tokens: tokens.slice(0, 5), synsem: { head: {}, valence: {}, cont: { eventSyntax: {
      kind: "clock-reference", head: { start: 0, end: 1, relation: "after" },
      argument: time, components: [{ role: "head", text: "12:00" }],
      nominal: { start: 1, end: 5, kind: "activity", lead: "taking", specificity: 1, action, actionSynsem: inner },
      link: { connector: "or", range: range(4) }
    } } } });
  const values = ["21:00"];
  const right = lexicalSign({ type: "schedule-sign", rule: "test.clock", tokens: tokens.slice(5),
    synsem: { head: { schedule: { timeOfDay: values } },
      valence: { temporal: { clocks: [{ values, sourceRange: range(5), arguments: [{
        role: AdviceArgumentRole.Time, text: "night", normalized: "21:00", span: range(5)
      }] }] } }, cont: {} } });
  const good = make(argument), independent = make({ ...argument });
  const selected = (sign: HpsgSign | undefined) =>
    sign!.synsem.cont.eventSelections![0].daughters[0].nominal.action!.args[0];
  expect(selected(event.combine({ ...context, clinicalCache: {} }, independent, right))).toBe(argument);
  expect(selected(event.combine(context, good, right)).components).toHaveLength(3);
  expect(selected(event.combine(context, independent, right))).toBe(argument);
});

function liveEventPair() {
  const context = eventContext(lexInput("after washing with water")), tokens = context.tokens;
  const range = (start: number, end: number) => ({ start: tokens[start].sourceStart, end: tokens[end - 1].sourceEnd });
  const head = eventConstituentLexicalRule().match(context, 0).find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
  const argument = { role: AdviceArgumentRole.Substance, relation: AdviceRelation.With, text: "water", span: range(3, 4) };
  const part: HpsgEventComplement = { start: 2, end: 4, relation: "with", connector: "",
    nominal: { start: 3, end: 4, kind: "substance", lead: "water", specificity: 1, argument } };
  const frame: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "wash" }, args: [argument],
    span: range(1, 4), sourceText: "washing with water" };
  registerIntrinsicActionDirective(frame, { head: range(1, 2), explicit: true });
  const candidate = lexicalSign({ type: "instruction-sign", tokens: tokens.slice(1), rule: "selected-action",
    synsem: { head: {}, valence: { instructionActions: [frame] },
      cont: { eventSelections: [{ kind: "complement", start: 2, end: 4, source: range(2, 4), sourceText: "with water",
        owner: frame, arguments: [argument], daughters: [part] }] } } });
  const right = lexicalSign({ type: "event-nominal-sign", tokens: tokens.slice(1), rule: "qualified-nominal",
    synsem: { head: {}, valence: {}, cont: { eventSyntax: { kind: "nominal",
      nominal: { start: 1, end: 4, kind: "opaque", lead: "washing", specificity: 0, adjuncts: [part] } } } } });
  return { context, head, right, candidate };
}
function observeEventInputs() {
  const reads = new Map<() => unknown, unknown>();
  const accept: HpsgMotherAcceptance = Object.assign(() => true, {
    observeLive(read: () => unknown) { reads.set(read, read()); }
  });
  return { accept, changed: () => [...reads].some(([read, before]) => !Object.is(read(), before)), reads };
}
it("renews article-selected Site dependency after the original Sign table is published", () => {
  const source = "clean the skin";
  const context = eventContext(lexInput(source), undefined, { locale: "en" }, source);
  context.deps = nativeUnificationContext({ ...context.deps,
    normalizeSiteText: text => text, isCompatibleRouteRefinement: (current, next) => !current || current === next,
    sourceTokens: context.tokens, sourceLocale: "en" });
  prepareInstructionCandidates(context);
  const article = eventConstituentLexicalRule().match(context, 1).find(sign => {
    const syntax = sign.synsem.cont.eventSyntax;
    return syntax?.kind === "modifier" && syntax.article;
  })!;
  const site = bareSiteLexicalRule().match(context, 2).find(sign => sign.span.end === 3)!;
  const word = proceduralActionLexicalRule().match(context, 0).find(sign => sign.span.end === 1)!;
  expect(article).toBeDefined();
  expect(site).toBeDefined();
  expect(word).toBeDefined();
  const writes: { target: object; key: unknown; before: unknown; after: unknown }[] = [];
  context.writeLiveProperty = (target, key, before, after) => writes.push({ target, key, before, after });
  const missing = observeEventInputs();
  const first = event.combine(context, article, site, missing.accept)!;
  expect(first).toBeDefined();
  expect(context.clinicalCache.leftDependentFragments).toBeUndefined();
  expect(missing.changed()).toBe(false);
  recordProcedureDependency(context, "leftDependentFragments", word);
  const fragments = context.clinicalCache.leftDependentFragments!;
  expect(missing.changed()).toBe(true);
  expect(writes.some(write => write.target === context.clinicalCache &&
    write.key === "leftDependentFragments" && write.before === undefined && write.after === fragments)).toBe(true);
  const watching = observeEventInputs();
  const independent = event.combine(context, article, site, watching.accept)!;
  expect(independent).toBeDefined();
  expect(fragments.has(independent)).toBe(false);
  expect(watching.changed()).toBe(false);
  recordProcedureDependency(context, "leftDependentFragments", site);
  expect(watching.changed()).toBe(true);
  const dependent = event.combine(context, article, site)!;
  expect(dependent).toBeDefined();
  expect(fragments.has(dependent)).toBe(true);
  expect(fragments.has(first)).toBe(false);
  expect(writes.some(write => write.target === fragments && write.key === site &&
    write.before === false && write.after === true)).toBe(true);
  expect(writes.some(write => write.target === fragments && write.key === dependent &&
    write.before === false && write.after === true)).toBe(true);
});

it("reports a newly selected Activity for the same Event daughter pair", () => {
  const { context, head, right, candidate } = liveEventPair(), initial = observeEventInputs();
  expect(event.combine(context, head, right, initial.accept)).toBeDefined();
  expect(initial.changed()).toBe(false);
  context.clinicalCache.activityComplements = new Map([[right, candidate]]);
  // The new Map establishes the actual key subscription for subsequent writes.
  expect(initial.changed()).toBe(true);
  const watching = observeEventInputs();
  expect(event.combine(context, head, right, watching.accept)).toBeDefined();
  context.clinicalCache.activityComplements.set(candidate, candidate);
  expect(watching.changed()).toBe(false);
  context.clinicalCache.activityComplements.set(head, candidate);
  expect(event.combine(context, head, right)).toBeUndefined();
  expect(watching.changed()).toBe(true);
});

it("renews an actual lexical Event offer after selected Activity changes", () => {
  const { context, head, right, candidate } = liveEventPair();
  const receipts: (HpsgSign | undefined)[] = [];
  const closure: HpsgLexicalClosure<typeof context> = {
    rule: event, pending: () => true,
    apply(_m, _n, _s, _e, offer) {
      receipts.push(offer(head, right));
      const priorComplements = context.clinicalCache.activityComplements;
      context.clinicalCache.activityComplements = new Map([[head, candidate]]);
      context.writeLiveProperty?.(context.clinicalCache, "activityComplements",
        priorComplements, context.clinicalCache.activityComplements);
      receipts.push(offer(head, right));
      context.clinicalCache.activityComplements.delete(head);
      context.writeLiveProperty?.(context.clinicalCache.activityComplements, head, candidate, undefined);
      receipts.push(offer(head, right));
    }
  };
  parseHpsgChart(context, {
    lexicalRules: [{ id: "selected-event-input", type: "sign",
      match: (_, start) => start === 0 ? [head] : start === 1 ? [right, candidate] : [] }],
    phraseRules: [event]
  }, { bestOnly: true }, closure, true);
  expect(receipts[0]).toBeDefined();
  expect(receipts[1]).toBeUndefined();
  expect(receipts[2]).toBe(receipts[0]);
});

it("tracks pending Activity admission and retirement in the queried boundary", () => {
  const { context, head, right, candidate } = liveEventPair();
  const witness = event.combine(context, head, candidate);
  expect(witness).toBeDefined();
  const boundary: { sign?: HpsgSign }[] = [];
  context.clinicalCache.pendingActivities = new Map([[head, { start: head.span.start,
    relation: "after", candidate, boundary }]]);
  const missing = observeEventInputs();
  expect(event.combine(context, head, right, missing.accept)).toBeDefined();
  expect(missing.changed()).toBe(false);
  boundary.push({ sign: witness });
  expect(missing.changed()).toBe(true);
  const present = observeEventInputs();
  expect(event.combine(context, head, right, present.accept)).toBeUndefined();
  expect(present.changed()).toBe(false);
  boundary[0].sign = undefined;
  // Retirement must reopen the actual Event without relying on a later append.
  expect(present.changed()).toBe(true);
  expect(event.combine(context, head, right)).toBeDefined();
  boundary.push({ sign: right });
  expect(present.changed()).toBe(true);
  expect(event.combine(context, head, right)).toBeDefined();
});

it("rechecks a lexical Event when its actual pending Activity enters the chart", () => {
  const { context, head, right, candidate } = liveEventPair();
  const receipts: (HpsgSign | undefined)[] = [];
  const closure: HpsgLexicalClosure<typeof context> = {
    rule: event, pending: () => true,
    apply(_m, _n, starting, _e, offer) {
      const boundary = starting(head.span.start)!;
      context.clinicalCache.pendingActivities = new Map([[head, { start: head.span.start,
        relation: "after", candidate, boundary }]]);
      receipts.push(offer(head, right));
      receipts.push(offer(head, candidate));
      receipts.push(offer(head, right));
    }
  };
  parseHpsgChart(context, {
    lexicalRules: [{ id: "pending-event-input", type: "sign",
      match: (_, start) => start === 0 ? [head] : start === 1 ? [right, candidate] : [] }],
    phraseRules: [event]
  }, { bestOnly: true }, closure, true);
  expect(receipts[0]).toBeDefined();
  expect(receipts[1]?.synsem.cont.eventSelections?.[0].daughters[0].nominal.kind).toBe("activity");
  expect(receipts[2]).toBeUndefined();
});

function sharedNativeEventNominal(depth: number, governed = false) {
  const offset = governed ? 1 : 0;
  const input = (governed ? "after " : "") + "sample with or with ".repeat(depth) + "water";
  const context = eventContext(lexInput(input)), lexical = eventConstituentLexicalRule();
  const at = (start: number, kind: string) => {
    const sign = lexical.match(context, start).find(s =>
      s.synsem.cont.eventSyntax?.kind === kind && s.span.end === start + 1);
    if (!sign) throw Error("missing native Event daughter");
    return sign;
  };
  const join = (left: HpsgSign, right: HpsgSign) => {
    const sign = event.combine(context, left, right);
    if (!sign) throw Error("native Event construction declined");
    return sign;
  };
  let noun = at(offset + depth * 4, "nominal");
  for (let level = depth - 1; level >= 0; level--) {
    const start = offset + level * 4;
    const tail = join(at(start + 2, "connector"), at(start + 3, "head"));
    const heads = join(at(start + 1, "head"), tail);
    noun = join(at(start, "nominal"), join(heads, noun));
  }
  const syntax = noun.synsem.cont.eventSyntax;
  if (syntax?.kind !== "nominal") throw Error("missing constructed nominal");
  const seen = new Set<object>();
  let reads = 0;
  function count(nominal: HpsgEventNominal) {
    if (seen.has(nominal)) return;
    seen.add(nominal);
    const adjuncts = nominal.adjuncts;
    if (!adjuncts) return;
    expect(adjuncts).toHaveLength(2);
    expect(adjuncts[0].nominal).toBe(adjuncts[1].nominal);
    Object.defineProperty(nominal, "adjuncts", {
      enumerable: true, get() { reads++; return adjuncts; }
    });
    for (const daughter of adjuncts) count(daughter.nominal);
  }
  count(syntax.nominal);
  expect(seen.size).toBe(depth + 1);
  return { noun, context: eventContext(lexInput(input)), reads: () => reads };
}

it("observes each shared nominal node once in an actual native Event", () => {
  const depth = 4, probe = sharedNativeEventNominal(depth);
  const ports = event.daughterPorts(probe.context);
  expect(ports.right(probe.noun)).toBeDefined();
  expect(probe.reads()).toBeLessThanOrEqual(4 * depth);
});

it("shares immutable Event observations across actual rank witnesses", () => {
  const probe = sharedNativeEventNominal(4), ports = event.daughterPorts(probe.context);
  const original = ports.right(probe.noun), before = probe.reads();
  for (let rank = 1; rank <= 16; rank++) {
    const witness: HpsgSign = { ...probe.noun, score: probe.noun.score + rank };
    const offered = ports.right(witness);
    expect(offered).not.toBe(original);
    expect(ports.meaning!(offered)).toBe(ports.meaning!(original));
  }
  expect(probe.reads()).toBe(before);
});


it("rebinds a shared nominal graph to the current native occurrence", () => {
  const { context, noun } = sharedNativeEventNominal(3, true);
  const head = eventConstituentLexicalRule().match(context, 0).find(sign =>
    sign.synsem.cont.eventSyntax?.kind === "head" && sign.span.end === 1)!;
  const syntax = noun.synsem.cont.eventSyntax;
  if (syntax?.kind !== "nominal") throw Error("missing nominal");
  const copies = new Map<HpsgEventNominal, HpsgEventNominal>();
  function copy(nominal: HpsgEventNominal): HpsgEventNominal {
    const prior = copies.get(nominal);
    if (prior) return prior;
    const current = { ...nominal };
    copies.set(nominal, current);
    if (nominal.adjuncts) current.adjuncts = nominal.adjuncts.map(daughter =>
      ({ ...daughter, nominal: copy(daughter.nominal) }));
    return current;
  }
  const currentNominal = copy(syntax.nominal);
  const current = lexicalSign({
    type: "event-nominal-sign", rule: "test.selected-native-nominal", tokens: noun.tokens,
    score: noun.score + 1, synsem: { head: {}, valence: {},
      cont: { eventSyntax: { kind: "nominal", nominal: currentNominal } } }
  });
  const ports = event.daughterPorts(context);
  expect(ports.meaning!(ports.right(current))).toBe(ports.meaning!(ports.right(noun)));
  const first = event.combine(context, head, noun)!;
  expect(event.combine(context, head, current, () => false)).toBeUndefined();
  const next = event.combine(context, head, current)!;
  expect(first.synsem.cont.eventSelections![0].daughters[0].nominal).toBe(syntax.nominal);
  expect(next.synsem.cont.eventSelections![0].daughters[0].nominal).toBe(currentNominal);
  expect(next.score).toBe(first.score + 1);
  for (const [original, selected] of copies) {
    expect(selected).not.toBe(original);
    if (!selected.adjuncts) continue;
    expect(selected.adjuncts[0].nominal).toBe(selected.adjuncts[1].nominal);
    expect(selected.adjuncts[0].nominal).toBe(copies.get(original.adjuncts![0].nominal));
  }
});

it("keeps actual nominal bindings within a shared complete Event offer", () => {
  const { context, noun } = sharedNativeEventNominal(3, true);
  const head = eventConstituentLexicalRule().match(context, 0).find(sign =>
    sign.synsem.cont.eventSyntax?.kind === "head" && sign.span.end === 1)!;
  const syntax = noun.synsem.cont.eventSyntax;
  if (syntax?.kind !== "nominal") throw Error("missing nominal");
  const nominal = { ...syntax.nominal };
  const synsem = { ...noun.synsem, cont: { ...noun.synsem.cont,
    eventSyntax: { kind: "nominal" as const, nominal } } };
  const leftDaughter = noun.fs.features.LEFT_DTR, rightDaughter = noun.fs.features.RIGHT_DTR;
  const headDaughter = noun.fs.features.HEAD_DTR;
  if (leftDaughter?.kind !== "node" || rightDaughter?.kind !== "node" ||
      (headDaughter !== leftDaughter && headDaughter !== rightDaughter))
    throw Error("missing original nominal phrase daughters");
  const fs = combineSignFeatureStructures(leftDaughter, rightDaughter, noun.type,
    headDaughter === leftDaughter ? "left" : "right", synsem);
  expect(fs).toBeDefined();
  const current = { ...noun, synsem, fs: fs! };
  const ports = event.daughterPorts(context);
  expect(ports.right(current)).toBe(ports.right(noun));
  const plan = compileDaughterPlan(event, context);
  const first = plan.combine(head, noun, undefined, "ordinal")!;
  const rebound = plan.combine(head, current, undefined, "ordinal")!;
  expect(first.synsem.cont.eventSelections![0].daughters[0].nominal).toBe(syntax.nominal);
  expect(rebound.synsem.cont.eventSelections![0].daughters[0].nominal).toBe(nominal);
  const repeated = plan.combine(head, noun, undefined, "ordinal")!;
  expect(repeated.synsem.cont.eventSelections![0]).toBe(first.synsem.cont.eventSelections![0]);
  const canonical = compileDaughterPlan(event, context);
  const canonicalFirst = canonical.combine(head, noun)!;
  const canonicalRebound = canonical.combine(head, current)!;
  expect(canonicalFirst.synsem.cont.eventSelections![0].daughters[0].nominal).toBe(syntax.nominal);
  expect(canonicalRebound.synsem.cont.eventSelections![0].daughters[0].nominal).toBe(nominal);
  const restored = canonical.combine(head, noun)!;
  expect(restored.synsem.cont.eventSelections![0].daughters[0].nominal).toBe(syntax.nominal);
  expect(canonical.combine(head, noun)!.synsem.cont.eventSelections![0])
    .toBe(restored.synsem.cont.eventSelections![0]);
  let approvals = 0;
  expect(canonical.combine(head, noun, () => { approvals++; return false; })).toBeUndefined();
  expect(approvals).toBe(1);
});

it("refreshes the current material occurrence on each retained native Event demand", () => {
  const text = "wait for 30 seconds before rinsing with water";
  const context = eventContext(lexInput(text), undefined, { locale: "en" }, text);
  context.deps = nativeUnificationContext({ ...context.deps, sourceTokens: context.tokens });
  prepareInstructionCandidates(context);
  const inventory: NonNullable<typeof context.clinicalCache.eventDaughters> = { words: [] };
  context.clinicalCache.eventDaughters = inventory;
  const methodStart = context.tokens.findIndex(token => token.original === "rinsing");
  const materialStart = context.tokens.findIndex(token => token.original === "with");
  const methods = methodLexicalRule().match(context, methodStart)
    .filter(sign => sign.type === "method-sign" && sign.span.end === materialStart);
  expect(methods).toHaveLength(1);
  const lexical = eventConstituentLexicalRule();
  const head = lexical.match(context, materialStart)
    .find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
  const noun = lexical.match(context, materialStart + 1).find(sign => {
    const syntax = sign.synsem.cont.eventSyntax;
    return sign.span.end === context.limit && syntax?.kind === "nominal" &&
      syntax.nominal.argument?.relation === AdviceRelation.With &&
      (syntax.nominal.argument.role === AdviceArgumentRole.Material ||
       syntax.nominal.argument.role === AdviceArgumentRole.Substance);
  })!;
  expect(head).toBeDefined();
  expect(noun).toBeDefined();
  const other: typeof context = { ...context, clinicalCache: { eventDaughters: inventory } };
  const plan = compileDaughterPlan(event, context);
  const selected = (sign: HpsgSign | undefined) => {
    expect(sign).toBeDefined();
    expect(sign!.synsem.cont.eventSelections).toHaveLength(1);
    const selection = sign!.synsem.cont.eventSelections![0];
    expect(sign!.synsem.valence.instructions?.[0]).toBe(selection.instruction);
    return selection;
  };
  const first = selected(plan.combine(head, noun, undefined, "ordinal"));
  expect(first.arguments).toHaveLength(1);
  const material = first.arguments![0];
  expect(material.relation).toBe(AdviceRelation.With);
  expect([AdviceArgumentRole.Material, AdviceArgumentRole.Substance]).toContain(material.role);
  expect(first.daughters[0].nominal.argument).toBe(material);
  const expectCurrent = (owner: typeof context, selection: typeof first) => {
    expect(selection.arguments).toHaveLength(1);
    expect(selection.arguments![0]).toBe(material);
    const occurrence = inventory.materials?.get(material);
    expect(occurrence?.context).toBe(owner);
    expect(occurrence?.selection).toBe(selection);
  };
  expectCurrent(context, first);
  const foreign = selected(event.combine(other, head, noun));
  expect(foreign).not.toBe(first);
  expectCurrent(other, foreign);
  const resumed = selected(plan.combine(head, noun, undefined, "ordinal"));
  expect(resumed).toBe(first);
  expectCurrent(context, first);
  const secondForeign = selected(event.combine(other, head, noun));
  expectCurrent(other, secondForeign);
  const fresh = selected(event.combine(context, head, noun));
  // A fresh demand restores the correct owner, even when reusing its selection.
  expectCurrent(context, fresh);
  const reused = selected(plan.combine(head, noun, undefined, "ordinal"));
  expect(reused).toBe(fresh);
  expectCurrent(context, fresh);
});

it("preserves proof scores while sharing a selected Event and its nominal body", () => {
  const probe = sharedNativeEventNominal(4, true), { context, noun } = probe;
  const head = eventConstituentLexicalRule().match(context, 0).find(sign =>
    sign.synsem.cont.eventSyntax?.kind === "head" && sign.span.end === 1)!;
  const ports = event.daughterPorts(context), meanings = new Set<object>();
  const bodies = new Set<object>();
  let observations = 0;
  for (let rank = 0; rank < 16; rank++) {
    const selected = event.combine(context, { ...head, score: head.score + rank }, noun)!;
    const syntax = selected.synsem.cont.eventSyntax;
    if (syntax?.kind !== "phrase") throw Error("missing realized Event");
    expect(selected.score).toBe(head.score + rank + noun.score + 8);
    bodies.add(syntax.selection.daughters);
    const before = probe.reads();
    meanings.add(ports.meaning!(ports.right(selected)));
    observations += probe.reads() - before;
  }
  expect(bodies.size).toBe(1);
  expect(meanings.size).toBe(1);
  expect(observations).toBeLessThanOrEqual(8);
});

it("retains each selected owner above a shared Event body", () => {
  const { context, noun } = sharedNativeEventNominal(2, true);
  const head = eventConstituentLexicalRule().match(context, 0).find(sign =>
    sign.synsem.cont.eventSyntax?.kind === "head" && sign.span.end === 1)!;
  const original = event.combine(context, head, noun)!.synsem.cont.eventSyntax;
  if (original?.kind !== "phrase") throw Error("missing realized Event");
  const owner: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "take" }, args: [],
    span: { start: context.tokens[0].sourceStart, end: context.tokens[context.tokens.length - 1].sourceEnd },
    sourceText: context.state.input };
  const make = (selectedOwner: AdviceFrame) => lexicalSign({
    type: "event-nominal-sign", rule: "test.selected-event-owner", tokens: context.tokens,
    synsem: { head: {}, valence: {}, cont: { eventSyntax: {
      ...original, selection: { ...original.selection, owner: selectedOwner }
    } } }
  });
  const ports = event.daughterPorts(context);
  const first = ports.meaning!(ports.right(make(owner)));
  expect(ports.meaning!(ports.right(make({ ...owner })))).not.toBe(first);
  expect(ports.meaning!(ports.right(make(owner)))).toBe(first);
});

it("renews a nominated lexical complement after its selected Activity changes", () => {
  const { context, head, right, candidate } = liveEventPair();
  context.clinicalCache.eventDaughters = { words: [] };
  const first = lexicalEventComplement(context, head, right);
  expect(first).toBeDefined();
  expect(lexicalEventComplement(context, head, right)).toBe(first);
  context.clinicalCache.activityComplements = new Map([[head, candidate]]);
  expect(event.combine(context, head, right)).toBeUndefined();
  expect(lexicalEventComplement(context, head, right)).toBeUndefined();
  context.clinicalCache.activityComplements.delete(head);
  expect(lexicalEventComplement(context, head, right)).toBeDefined();
});

it("renews a nominated complement after its pending Activity enters and leaves the chart", () => {
  const { context, head, right, candidate } = liveEventPair();
  context.clinicalCache.eventDaughters = { words: [] };
  const witness = event.combine(context, head, candidate)!;
  const boundary: { sign?: HpsgSign }[] = [];
  context.clinicalCache.pendingActivities = new Map([[head, { start: head.span.start,
    relation: "after", candidate, boundary }]]);
  const first = lexicalEventComplement(context, head, right);
  expect(first).toBeDefined();
  expect(lexicalEventComplement(context, head, right)).toBe(first);
  boundary.push({ sign: witness });
  expect(lexicalEventComplement(context, head, right)).toBeUndefined();
  boundary[0].sign = undefined;
  boundary.push({ sign: right });
  const renewed = lexicalEventComplement(context, head, right);
  expect(renewed).toBeDefined();
  expect(lexicalEventComplement(context, head, right)).toBe(renewed);
});


it("keeps selected conjunction source ownership in Event closure deductions", () => {
  const context = eventContext(lexInput("after taking at noon and night"));
  const tokens = context.tokens;
  const range = (start: number, end = start + 1) =>
    ({ start: tokens[start].sourceStart, end: tokens[end - 1].sourceEnd });
  const noon = { role: AdviceArgumentRole.Time, relation: AdviceRelation.On,
    text: "noon", normalized: "12:00", span: range(3) };
  const night = { role: AdviceArgumentRole.Time, relation: AdviceRelation.On,
    text: "night", normalized: "21:00", span: range(5) };
  const action: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "take" },
    args: [noon, night], span: range(1, 6), sourceText: "taking at noon and night" };
  registerIntrinsicActionDirective(action, { head: range(1), explicit: true });
  const method = { verb: "take", sourceRange: range(1), actionOwner: action };
  const clocks = [noon, night].map(argument => ({
    sourceRange: argument.span, values: [argument.normalized], arguments: [argument],
    owner: action, selectedScope: "administration" as const
  }));
  const head = eventConstituentLexicalRule().match(context, 0)
    .find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
  const make = (covered: boolean) => lexicalSign({ type: "instruction-sign",
    rule: "test.selected-clock-conjunction", tokens: tokens.slice(1), synsem: {
      head: { method }, valence: { instructionActions: [action],
        temporal: { clocks, ...(covered ? { coordinationRanges: [{ ...range(4), coordination: "conjunction" as const }] } : {}) } }, cont: {}
    } });
  const covered = make(true), unowned = make(false);
  expect(event.combine({ ...context, clinicalCache: {} }, head, covered)).toBeDefined();
  expect(event.combine({ ...context, clinicalCache: {} }, head, unowned)).toBeUndefined();
  for (const firstCovered of [true, false]) {
    const current = { ...context, clinicalCache: {} };
    const first = event.combine(current, head, firstCovered ? covered : unowned);
    const second = event.combine(current, head, firstCovered ? unowned : covered);
    expect(firstCovered ? first : second).toBeDefined();
    expect(firstCovered ? second : first).toBeUndefined();
  }
});


it("keeps actual selected material membership in Event closure deductions", () => {
  const context = eventContext(lexInput("after mixing with 1 tablet daily"));
  const tokens = context.tokens;
  const range = (start: number, end = start + 1) =>
    ({ start: tokens[start].sourceStart, end: tokens[end - 1].sourceEnd });
  const amount = { role: AdviceArgumentRole.Amount, text: "1 tablet", span: range(3, 5),
    relation: AdviceRelation.With, quantity: { value: 1, unit: "tablet" } };
  const material = { role: AdviceArgumentRole.Material, text: "1 tablet",
    relation: AdviceRelation.With, span: amount.span };
  const action: AdviceFrame = { force: AdviceForce.Instruction, predicate: { lemma: "mix" },
    args: [amount, material], span: range(1, 5), sourceText: "mixing with 1 tablet" };
  const method = { verb: "mix", procedureHead: true as const, sourceRange: range(1) };
  const head = eventConstituentLexicalRule().match(context, 0)
    .find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
  const make = (nominal: typeof material) => lexicalSign({ type: "instruction-sign",
    rule: "test.measured-material-membership", tokens: tokens.slice(1), synsem: {
      head: { method, dose: { value: 1, unit: "tablet",
        actionBinding: { frame: action, argument: amount, nominal } } },
      valence: { instructionActions: [action], temporal: { recurrenceRanges: [range(5)] } }, cont: {}
    } });
  const selected = make(material), independent = make({ ...material });
  expect(event.combine({ ...context, clinicalCache: {} }, head, selected)).toBeUndefined();
  expect(event.combine({ ...context, clinicalCache: {} }, head, independent)).toBeDefined();
  for (const firstSelected of [true, false]) {
    const current = { ...context, clinicalCache: {} };
    const first = event.combine(current, head, firstSelected ? selected : independent);
    const second = event.combine(current, head, firstSelected ? independent : selected);
    expect(firstSelected ? first : second).toBeUndefined();
    expect(firstSelected ? second : first).toBeDefined();
  }
});


it("preserves alternative complement incidences through actual Event support rebinding", () => {
  const context = eventContext(lexInput("30 minutes before or after breakfast and lunch"));
  const lexical = eventConstituentLexicalRule();
  const at = (start: number, kind: string) => lexical.match(context, start)
    .find(sign => sign.synsem.cont.eventSyntax?.kind === kind)!;
  const combine = (left: HpsgSign, right: HpsgSign) => {
    const result = event.combine(context, left, right);
    expect(result).toBeDefined();
    return result!;
  };
  const measure = at(0, "measure");
  const heads = combine(at(2, "head"), combine(at(3, "connector"), at(4, "head")));
  const breakfast = at(5, "nominal"), tail = combine(at(6, "connector"), at(7, "nominal"));
  const firstNouns = combine(breakfast, tail), currentNouns = combine(breakfast, tail);
  expect(currentNouns).not.toBe(firstNouns);
  const first = combine(heads, firstNouns), current = combine(heads, currentNouns);
  const selected = (sign: HpsgSign) => {
    const value = sign.synsem.cont.eventSyntax;
    if (value?.kind !== "phrase") throw Error("missing native selected Event");
    return value.selection;
  };
  for (const sign of [first, current]) {
    const choice = selected(sign);
    expect(choice.alternativeDaughters).toHaveLength(2);
    for (const group of choice.alternativeDaughters!) {
      expect(group).toHaveLength(2);
      for (const daughter of group) expect(choice.daughters).toContain(daughter);
    }
  }
  const measured = selected(combine(measure, current));
  expect(measured.alternativeDaughters!.map(group => group.map(daughter => daughter.relation)))
    .toEqual([["before", "before"], ["after", "after"]]);
  const syntax = measure.synsem.cont.eventSyntax;
  if (syntax?.kind !== "measure") throw Error("missing native offset");
  for (const group of measured.alternativeDaughters!) for (const daughter of group) {
    expect(measured.daughters).toContain(daughter);
    expect(daughter.quantity).toBe(syntax.quantity);
  }
});


it.each([
  ["before or after breakfast and lunch 30 minutes", false, 30],
  ["immediately before or after breakfast and lunch", true, 0]
] as const)("retains each selected Event alternative while refining %s", (source, fronted, minutes) => {
  const context = eventContext(lexInput(source));
  const lexical = eventConstituentLexicalRule();
  const at = (start: number, kind: string) => lexical.match(context, start)
    .find(sign => sign.synsem.cont.eventSyntax?.kind === kind)!;
  const combine = (left: HpsgSign, right: HpsgSign) => {
    const result = event.combine(context, left, right);
    expect(result).toBeDefined();
    return result!;
  };
  const start = fronted ? 1 : 0;
  const heads = combine(at(start, "head"), combine(at(start + 1, "connector"), at(start + 2, "head")));
  const nouns = combine(at(start + 3, "nominal"), combine(at(start + 4, "connector"), at(start + 5, "nominal")));
  const phrase = combine(heads, nouns);
  const original = phrase.synsem.cont.eventSyntax;
  if (original?.kind !== "phrase") throw Error("missing native Event choice");
  expect(original.selection.alternativeDaughters).toHaveLength(2);
  const refined = fronted ? combine(at(0, "nominal"), phrase) : combine(phrase, at(6, "measure"));
  const syntax = refined.synsem.cont.eventSyntax;
  if (syntax?.kind !== "phrase") throw Error("missing refined Event choice");
  expect(syntax.selection.alternativeDaughters).toHaveLength(2);
  expect(syntax.selection.alternativeDaughters!.map(group => group.map(daughter => daughter.relation)))
    .toEqual([["before", "before"], ["after", "after"]]);
  for (const group of syntax.selection.alternativeDaughters!) for (const daughter of group) {
    expect(syntax.selection.daughters).toContain(daughter);
    expect(daughter.quantity?.minutes).toBe(minutes);
  }
  expect(refined.synsem.head.schedule?.eventAlternatives).toMatchObject([
    { when: ["ACM", "ACD"], offset: minutes },
    { when: ["PCM", "PCD"], offset: minutes }
  ]);
  for (const daughter of original.selection.daughters) expect(daughter.quantity).toBeUndefined();
});

function independentEventInputs() {
  const source = "clean the skin before rinsing with water and clean the wound after rinsing with water";
  const context = eventContext(lexInput(source), undefined, { locale: "en" }, source);
  context.deps = nativeUnificationContext({ ...context.deps,
    normalizeSiteText: text => text, isCompatibleRouteRefinement: (current, next) => !current || current === next,
    sourceTokens: context.tokens, sourceLocale: "en" });
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  const actionRule = proceduralActionLexicalRule(), eventLexical = eventConstituentLexicalRule();
  function body(start: number, end: number, located: boolean) {
    const actions = actionRule.match(context, start);
    const word = actions.find(sign => sign.span.end === start + 1)!;
    const bare = actions.find(sign => sign.span.end === start + 3)!;
    const head = eventLexical.match(context, start + 3).find(sign => sign.synsem.cont.eventSyntax?.kind === "head")!;
    const reference = actionRule.match(context, start + 4).find(sign => sign.span.end === end)!;
    expect(reference, "complete original reference Action").toBeDefined();
    const selected = event.combine(context, head, reference)!;
    expect(selected, "original selected Event").toBeDefined();
    let base = bare;
    if (located) {
      const site = bareSiteLexicalRule().match(context, start + 2).find(sign => sign.span.end === start + 3)!;
      const article = eventLexical.match(context, start + 1).find(sign => {
        const syntax = sign.synsem.cont.eventSyntax;
        return syntax?.kind === "modifier" && syntax.article;
      })!;
      expect(site, "original Site lexical daughter").toBeDefined();
      expect(article, "original Site article").toBeDefined();
      const nominal = event.combine(context, article, site)!;
      expect(nominal, "original article-selected Site").toBeDefined();
      base = UNIFY_ADJACENT.combine(context, word, nominal)!;
    }
    expect(base, "original Action body").toBeDefined();
    const value = UNIFY_ADJACENT.combine(context, base, selected)!;
    expect(value, "original Event-qualified Action").toBeDefined();
    return { value, head, reference };
  }
  const first = body(0, 7, true), following = body(8, 15, false);
  const marker = connectorLexicalRule().match(context, 7)
    .find(sign => sign.synsem.cont.coordinationMarker?.coordination === "conjunction")!;
  const right = UNIFY_ADJACENT.combine(context, marker, following.value)!;
  expect(right?.type).toBe("head-marker-phrase");
  const production = UNIFY_ADJACENT.restricted!;
  const current = utteranceCurrentQuery(production, utterancePhraseRule(production).restricted!, context);
  const bound = eventConstituentPhraseRule(() => current);
  const plan = compileDaughterPlan(bound, context);
  return { context, left: first.value, right, bound, plan, head: first.head, reference: first.reference };
}

it("excludes the certified native Action group without selecting its closed payload", () => {
  const { context, left, right, plan } = independentEventInputs();
  const source = UNIFY_ADJACENT.restricted!, a = independentActionConstraint(left), b = independentActionConstraint(right);
  expect(a).toMatchObject({ kind: "independent-actions", members: 1, incoming: false });
  expect(b).toMatchObject({ kind: "independent-actions", members: 1, incoming: true });
  const active = source.compose(context, a!, b!, left.span.start, left.span.end, right.span.end)!;
  expect(active).toMatchObject({ kind: "independent-actions", members: 2 });
  const mother = UNIFY_ADJACENT.combine(context, left, right)!;
  expect(mother).toBeDefined();
  expect(independentActionConstraint(mother)?.key).toBe(active.key);
  expect(plan.constraint).toBeUndefined();
  const query = plan.currentQuery!;
  expect(query).toBeDefined();
  const l = query.native(left)!, r = query.native(right)!;
  const value = query.compose(source, active, query.classify(l)!, query.classify(r)!,
    left.span.start, left.span.end, right.span.end)!;
  expect(value).toBeDefined();
  expect(query.project(source, active, value, left.span.start, right.span.end)).toBeUndefined();
  const current = query.transfer(source, active, l, r, left.span.start, left.span.end, right.span.end)!;
  expect(query.classify(current)?.key).toBe(value.key);
  expect(mother.synsem.valence.instructionActions).toEqual([
    left.synsem.valence.instructionActions![0], right.synsem.valence.instructionActions![0]
  ]);
  expect(mother.synsem.valence.site?.actionOwner).toBe(left.synsem.valence.site!.actionOwner);
});

it("retains native Event admission and unknown source modes beside the proved group exclusion", () => {
  const { context, left, right, bound, plan, head, reference } = independentEventInputs();
  const source = UNIFY_ADJACENT.restricted!, single = independentActionConstraint(left)!;
  const query = plan.currentQuery!, native = query.native(left)!, input = query.classify(native)!;
  expect(bound.combine(context, head, reference)).toBeDefined();
  expect(query.project(source, single, input, left.span.start, left.span.end)).toBeNull();
  // Sharing the current relation can observe this source without certifying
  // a constructed multi-Action Event exclusion.
  const unchanged = query.compose(source, single, input, input, left.span.start, left.span.end, right.span.end)!;
  expect(unchanged).toBeDefined();
  expect(query.project(source, single, unchanged, left.span.start, left.span.end)).toBeNull();
  const active = source.compose(context, single, independentActionConstraint(right)!,
    left.span.start, left.span.end, right.span.end)!;
  expect(query.project(source, active, input, left.span.start, right.span.end)).toBeNull();
  expect(query.compose({ ...source }, active, input, input, left.span.start, left.span.end, right.span.end)).toBeNull();
  const closed = query.compose(source, active, input, input, left.span.start, left.span.end, right.span.end)!;
  expect(query.project({ ...source }, active, closed, left.span.start, right.span.end)).toBeNull();
});
