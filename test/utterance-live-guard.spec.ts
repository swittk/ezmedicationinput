import { canonicalSource } from "../src/hpsg/source-history";
import { AdviceForce, AdviceArgumentRole, type AdviceFrame } from "../src/types";
import { registerIntrinsicActionDirective } from "../src/hpsg/action-binding";
import { memberSigns } from "../src/hpsg/utterance-model";
import { signFeatureStructure, synsemFeatureStructure } from "../src/hpsg/feature-structure";
import { expect, it } from "vitest";
import { constraintForest, type ForestDeductions } from "../src/hpsg/constraint-forest";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";
import { tokenize } from "../src/parser";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { lexicalSign, type HpsgSign } from "../src/hpsg/signature";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { markedAdjunctRule, terminalDelimiter, utterancePhraseRule } from "../src/hpsg/utterance";

it.each([".", ", as needed"])("rechecks the measured root on replay with %s", ending => {
  const source = "Take 1 tablet in the morning" + ending;
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const cut = tokens.findIndex(t => t.original === ending[0]);
  const left = parseHpsgClause({ ...context, limit: cut });
  const marker = connectorLexicalRule().match(context, cut).find(terminalDelimiter);
  const adjunct = cut + 1 < tokens.length ? prnLexicalRule().match(context, cut + 1).find(s => s.span.end === tokens.length) : undefined;
  const right = ending === "." ? marker : marker && adjunct && markedAdjunctRule().combine(context, marker, adjunct);
  if (!left || !right) throw new Error("Expected the measured clause and its final daughter");
  if (adjunct) expect(right.type).toBe("utterance-adjunct-phrase");
  const rule = utterancePhraseRule();
  const witness = rule.combine(context, left, right);
  expect(witness?.span.end).toBe(tokens.length);
  const live = rule.restricted?.liveAdmits;
  expect(live).toBeDefined();
  nativeUnificationContext(context.deps);
  const terms = [left, right];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  const retained: ForestDeductions<HpsgClauseContext> = new Map();
  for (const [index, term] of terms.entries()) {
    const event = { kind: "lexical" as const, index };
    orders.set(term, { first: event, created: event });
  }
  const select = () => {
    const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      terms, tokens.length, () => 0, orders, true, undefined, undefined, undefined, undefined, retained);
    forest.all();
    return forest;
  };
  const snapshot = () => rule.restricted!.unchangedAdmission!(context);
  const idle = snapshot();
  expect(idle?.()).toBe(true);
  const roots: { sign?: HpsgSign }[] = [{ sign: left }];
  context.clinicalCache.measuredOpening = Object.assign(() => roots[0].sign === left, { sources: [roots] });
  expect(idle?.()).toBe(false);
  const occupied = snapshot();
  expect(occupied?.()).toBe(true);
  roots[0].sign = undefined;
  roots.push({ sign: witness });
  expect(occupied?.()).toBe(false);
  let root: HpsgSign | undefined;
  let reads = 0;
  context.clinicalCache.measuredOpening = (a, b) => {
    if (a !== left || b !== right) return false;
    reads++;
    return root === witness;
  };
  expect(live!(context, left, right)).toBe(true);
  expect(snapshot()).toBeUndefined();
  const before = reads;
  const initial = select();
  expect(reads - before).toBe(1);
  expect(initial.output).toHaveLength(1);
  expect(initial.stats.constructivePairs).toBe(1);
  root = witness;
  expect(live!(context, left, right)).toBe(false);
  const occupiedReads = reads;
  expect(rule.combine(context, left, right)).toBeUndefined();
  // A distinct predicate is no evidence about the measured opening.
  expect(rule.combine(context, left, right, undefined, undefined, () => true)).toBeUndefined();
  expect(select().output).toHaveLength(0);
  expect(reads - occupiedReads).toBe(3);
  root = undefined;
  const resumed = select();
  expect(resumed.output[0]).toBe(initial.output[0]);
  expect(resumed.stats.constructivePairs).toBe(0);
  expect(live!(context, left, right)).toBe(true);
  const restored = rule.combine(context, left, right);
  expect(restored?.span).toEqual(witness?.span);
  const measured = (sign: HpsgSign | undefined) => sign?.synsem.cont.utterance?.members.map(({ synsem }) =>
    [synsem.head.dose?.value, synsem.head.schedule?.when]);
  expect(measured(restored)).toEqual(measured(witness));
});

function nativeLivePair(source = "Take 1 tablet in the morning.") {
  const tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source), limit: tokens.length,
    dateSpans: [], clinicalCache: {},
    deps: { sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]
  };
  const cut = tokens.findIndex(token => token.original === ".");
  const left = parseHpsgClause({ ...context, limit: cut });
  const right = connectorLexicalRule().match({ ...context, tokens: tokens.slice(0, cut + 1), limit: cut + 1 }, cut).find(terminalDelimiter);
  if (!left || !right) throw new Error("Expected actual administration and terminal marker");
  nativeUnificationContext(context.deps);
  return { context, left, right, cut, rule: utterancePhraseRule() };
}
function liveReadCollector(allow = true) {
  const reads = new Map<() => unknown, unknown>();
  const accept = Object.assign(() => allow, {
    nativeInstructionRelations: true as const,
    sharedDaughterDemand: true as const,
    observeLive(read: () => unknown) { if (!reads.has(read)) reads.set(read, read()); }
  });
  return { reads, accept, changed: () => [...reads].some(([read, before]) => !Object.is(read(), before)) };
}
it.each(["crossesSelectedTime", "measuredOpening", "coveredTransfer"] as const)(
  "reports actual %s dependencies on native positive and negative calls", field => {
    for (const initial of [false, true]) {
      const { context, left, right, rule } = nativeLivePair();
      let blocked = initial, calls = 0;
      context.clinicalCache[field] = (a, b, observe) => {
        calls++;
        expect(a).toBe(left); expect(b).toBe(right);
        observe?.(() => blocked);
        return blocked;
      };
      const watching = liveReadCollector();
      expect(Boolean(rule.combine(context, left, right, watching.accept))).toBe(!initial);
      expect(calls).toBe(1);
      expect(watching.changed()).toBe(false);
      blocked = !initial;
      expect(watching.changed()).toBe(true);
      expect(calls).toBe(1);
      expect(Boolean(rule.combine(context, left, right, watching.accept))).toBe(initial);
      expect(calls).toBe(2);
    }
  });
it.each(["crossesSelectedTime", "measuredOpening", "coveredTransfer"] as const)(
  "observes first installation and replacement of the %s guard", field => {
    const { context, left, right, rule } = nativeLivePair();
    const before = liveReadCollector();
    expect(rule.combine(context, left, right, before.accept)).toBeDefined();
    expect(before.changed()).toBe(false);
    context.clinicalCache[field] = () => true;
    expect(before.changed()).toBe(true);
    const installed = liveReadCollector();
    expect(rule.combine(context, left, right, installed.accept)).toBeUndefined();
    expect(installed.changed()).toBe(false);
    context.clinicalCache[field] = () => false;
    expect(installed.changed()).toBe(true);
  });
it("observes only the actual dependent-fragment membership", () => {
  const pair = nativeLivePair(), { context, right, rule } = pair;
  const synsem = { ...pair.left.synsem,
    valence: { ...pair.left.synsem.valence, instructionManners: [] } };
  const left = { ...pair.left, synsem,
    fs: { ...pair.left.fs, features: { ...pair.left.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
  expect(rule.combine(context, left, right)).toBeDefined();
  context.clinicalCache.leftDependentFragments = new Set([right]);
  const watching = liveReadCollector();
  expect(rule.combine(context, left, right, watching.accept)).toBeDefined();
  // An unrelated entry in the current registry does not change the
  // original dependent-fragment membership for this combine.
  context.clinicalCache.leftDependentFragments.add(pair.left);
  expect(watching.changed()).toBe(false);
  context.clinicalCache.leftDependentFragments.add(left);
  expect(watching.changed()).toBe(true);
  expect(rule.combine(context, left, right, watching.accept)).toBeUndefined();
});
it("observes only the current recipient cell while its registry grows", () => {
  const { context, left, right, cut, rule } = nativeLivePair("Take 1 tablet. then");
  const phrase = rule.combine({ ...context, limit: right.span.end }, left, right);
  const marker = connectorLexicalRule().match(context, cut + 1).find(sign =>
    sign.synsem.cont.instructionRelationMarkers?.length);
  if (!phrase || !marker) throw new Error("Expected native phrase and pending sequence");
  const watching = liveReadCollector(false);
  const table = context.clinicalCache.procedureSpans = {
    accept: watching.accept, source: canonicalSource(context.tokens), shareQualifiedEdges: true, runs: new Map(), admitted: new Map(),
    tails: new Map(), recipients: new Map<number, HpsgSign[]>()
  };
  const key = phrase.span.start * (context.limit + 1) + marker.span.end;
  rule.combine(context, phrase, marker, watching.accept);
  expect(watching.changed()).toBe(false);
  table.recipients.set(key + 1, [phrase]);
  expect(watching.changed()).toBe(false);
  table.recipients.set(key, []);
  expect(watching.changed()).toBe(true);
  const current = liveReadCollector(false);
  table.accept = current.accept;
  rule.combine(context, phrase, marker, current.accept);
  expect(current.changed()).toBe(false);
  table.recipients.get(key)!.push(phrase);
  expect(current.changed()).toBe(true);
});



it("observes measured request aliases without replaying its own idempotent write", () => {
  const source = "pour 2 mL; use 1 tablet", tokens = tokenize(source);
  const boundary = tokens.findIndex(token => token.original === ";");
  const context: HpsgClauseContext = { state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({ sourceText: (start: number, end: number) => source.slice(start, end) } as HpsgClauseContext["deps"]) };
  const amount = { role: AdviceArgumentRole.Amount, text: "2 mL", quantity: { value: 2, unit: "mL" },
    span: { start: tokens[1].sourceStart, end: tokens[boundary - 1].sourceEnd } };
  const frame: AdviceFrame = { sourceText: source.slice(0, tokens[boundary].sourceStart), force: AdviceForce.Instruction,
    predicate: { lemma: "pour", semanticClass: "transfer" }, args: [amount],
    span: { start: 0, end: tokens[boundary - 1].sourceEnd } };
  registerIntrinsicActionDirective(frame, { head: { start: 0, end: tokens[0].sourceEnd }, explicit: true });
  const left = lexicalSign({ type: "dose-sign", tokens: tokens.slice(0, boundary), rule: "test.preparation",
    synsem: { head: { dose: { value: 2, unit: "mL", actionBinding: { frame, argument: amount, preparation: "amount" } } },
      valence: { instructionActions: [frame] }, cont: {} } });
  const tail = lexicalSign({ type: "dose-sign", tokens: tokens.slice(boundary + 1), rule: "test.amount",
    synsem: { head: { dose: { value: 1, unit: "tablet" } }, valence: {}, cont: {} } });
  const marker = connectorLexicalRule().match(context, boundary).find(sign =>
    sign.synsem.cont.instructionRelationMarkers?.some(link => link.implicit));
  const rule = utterancePhraseRule();
  const right = marker && rule.combine(context, marker, tail);
  if (!right?.synsem.cont.utterance?.pending) throw new Error("Expected native pending recipient");
  expect(right.synsem.cont.utterance.pending.kind).toBe("independent");
  const member = { synsem: left.synsem, sourceRange: frame.span, phase: 0 };
  memberSigns.set(member, left);
  const synsem = { ...left.synsem, cont: { ...left.synsem.cont, utterance: { members: [member], links: [] } } };
  const projection: HpsgSign = { ...left, type: "utterance-phrase", synsem, fs: signFeatureStructure("utterance-phrase", synsem) };
  const watching = liveReadCollector(false);
  rule.combine(context, projection, right, watching.accept);
  expect(watching.changed()).toBe(false);
  rule.combine(context, left, right, watching.accept);
  const rows = context.clinicalCache.measuredJoins?.byDose.get(left.synsem.head.dose!);
  expect(rows).toHaveLength(1);
  expect(watching.changed()).toBe(true);
  watching.reads.clear();
  rule.combine(context, projection, right, watching.accept);
  expect(rows![0].projection).toBe(projection);
  expect(watching.changed()).toBe(false);
  const other = { ...right };
  rule.combine(context, left, other, watching.accept);
  expect(watching.changed()).toBe(true);
  watching.reads.clear();
  rule.combine(context, left, right, watching.accept);
  expect(rows![0].right).toBe(right);
  expect(watching.changed()).toBe(false);
  rule.combine(context, left, right, watching.accept);
  expect(watching.changed()).toBe(false);
});
