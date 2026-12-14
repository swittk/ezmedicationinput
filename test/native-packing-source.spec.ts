import "../src/index";
import { expect, it } from "vitest";
import { NativePacking, nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import {
  independentActionPayload, combineSigns, nativeMarkerSource, nativePreparedTransferSource,
  markedPreparedTransferSource, preparedAdministrationSource, materializePreparedTransferSource,
  unificationDaughterPorts
} from "../src/hpsg/unification";
import {
  independentActionConstraint, preparedTransferConstraint, preparedConjunctionConstraint,
  composePreparedTransferConstraint
} from "../src/hpsg/guarded-directive-domains";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { JoinedVector } from "../src/hpsg/source-history";
import { connectorLexicalRule, methodLexicalRule } from "../src/hpsg/rules/core-rules";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";
import type { IndependentActionSource, PreparedTransferSource } from "../src/hpsg/unification";
import type { HpsgSign } from "../src/hpsg/signature";
import { equalFeatureGraphs, featureNode, type HpsgFeatureNode } from "../src/hpsg/type-system";

function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new TypeError("Missing original " + name);
  return value;
}

const vectorSlots = ["tokens", "coverage", "actions", "instructions", "events",
  "directives", "coordinations", "siteIndices"] as const;

it("packs actual native sources and both Site owners without realizing intermediate daughters", () => {
  const fixture = nativeIndependentOwnerReadings();
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const production = required(UNIFY_ADJACENT.restricted, "registered production");
  const packing = new NativePacking();
  const pending: IndependentActionSource[] = [];
  const outputs = new Set<IndependentActionSource>();

  function expectPending() {
    for (const source of pending) {
      if (outputs.has(source)) continue;
      expect(source.sign).toBeUndefined();
      for (const slot of vectorSlots) {
        const vector = source[slot];
        if (vector instanceof JoinedVector) expect(vector.values).toBeUndefined();
      }
    }
  }

  function observe<T>(read: () => T): T {
    const value = read();
    expectPending();
    return value;
  }

  // The original dense mother is constructed by the registered rule in the
  // existing fixture. It is never obtained by realizing the source under test.
  function expectSame(source: IndependentActionSource, original: HpsgSign) {
    const meaning = observe(() => packing.packingHash(source));
    expect(meaning).toBe(observe(() => packing.packingHash(original.synsem)));
    expect(observe(() => packing.equal(source, original.synsem))).toBe(true);
    expect(observe(() => packing.equal(original.synsem, source))).toBe(true);

    const { start, end } = original.span;
    const support = observe(() => packing.source(start, end, source));
    expect(support).toBe(observe(() => packing.source(start, end, original)));
    expect(observe(() => packing.signSource(source))).toBe(support);
    expect(observe(() => packing.signSource(original))).toBe(support);
    expect(observe(() => packing.sameTraits(source, original.type, original))).toBe(true);
    expect(observe(() => packing.sameTraits(original, source.type, source))).toBe(true);

    const key = observe(() => packing.typedHash(source.type, source, meaning ^ support));
    expect(key).toBe(observe(() => packing.typedHash(original.type, original, meaning ^ support)));
    return { meaning, support, key };
  }

  const roots: { source: IndependentActionSource; original: HpsgSign;
    keys: ReturnType<typeof expectSame> }[] = [];
  for (const arm of fixture.arms) {
    const first = arm.steps[0].left;
    let source = required(factory.native(first), "first native source");
    expect(source.nativeSign).toBe(first);
    expectSame(source, first);
    for (const step of arm.steps) {
      const right = required(factory.native(step.right), "marked native source");
      expect(right.nativeSign).toBe(step.right);
      expectSame(right, step.right);
      const active = required(production.compose(fixture.context, source.producing, right.producing,
        source.span.start, right.span.start, right.span.end), "original producing interface");
      source = factory.compose(active, source, right, source.span.start, right.span.start, right.span.end);
      pending.push(source);
      expectPending();
      expectSame(source, step.mother);

      // A separately requested native wrapper of the original dense mother
      // exercises genuine D/D comparison as well as native leaf delegation.
      const leaf = required(factory.native(step.mother), "original mother source");
      expect(leaf.nativeSign).toBe(step.mother);
      expectSame(leaf, step.mother);
      expect(observe(() => packing.equal(source, leaf))).toBe(true);
      expect(observe(() => packing.equal(leaf, source))).toBe(true);
    }
    const site = required(source.site, "selected Site");
    expect(site).toBe(arm.root.synsem.valence.site);
    expect(site).toBe(fixture.bodies[arm.owner].located.synsem.valence.site);
    roots.push({ source, original: arm.root, keys: expectSame(source, arm.root) });
  }

  expect(roots).toHaveLength(2);
  expect(independentActionConstraint(roots[0].original)).toEqual(independentActionConstraint(roots[1].original));
  expect(roots[0].source.site).not.toBe(roots[1].source.site);
  expect(roots[0].source.site!.actionOwner).not.toBe(roots[1].source.site!.actionOwner);
  for (let i = 0; i < roots.length; i++) {
    const left = roots[i], right = roots[1 - i];
    const same = observe(() => packing.equal(left.original.synsem, right.original.synsem));
    expect(same).toBe(false);
    expect(observe(() => packing.equal(left.source, right.source))).toBe(same);
    expect(observe(() => packing.equal(left.source, right.original.synsem))).toBe(same);
    expect(observe(() => packing.equal(left.original.synsem, right.source))).toBe(same);
    const traits = observe(() => packing.sameTraits(left.original, right.original.type, right.original));
    expect(observe(() => packing.sameTraits(left.source, right.source.type, right.source))).toBe(traits);
    expect(observe(() => packing.sameTraits(left.source, right.original.type, right.original))).toBe(traits);
    expect(observe(() => packing.sameTraits(left.original, right.source.type, right.source))).toBe(traits);
  }

  // The original port observes typed-variable sharing independently of the
  // semantic tuple. Split one existing Site owner occurrence while preserving
  // every typed value, using the original daughter-port graph contract.
  const root = roots[0];
  const graph = root.original.fs.features.SYNSEM as HpsgFeatureNode;
  const valence = graph.features.VALENCE as HpsgFeatureNode;
  const site = valence.features.SITE as HpsgFeatureNode;
  const owner = site.features.OWNER as HpsgFeatureNode;
  const distinctOwner = featureNode(owner.type, { ...owner.features });
  const distinctGraph = featureNode(graph.type, {
    ...graph.features,
    VALENCE: featureNode(valence.type, {
      ...valence.features,
      SITE: featureNode(site.type, { ...site.features, OWNER: distinctOwner })
    })
  });
  expect(equalFeatureGraphs(owner, distinctOwner)).toBe(true);
  expect(equalFeatureGraphs(graph, distinctGraph)).toBe(false);
  const distinct = {
    ...root.original,
    fs: featureNode(root.original.fs.type, { ...root.original.fs.features, SYNSEM: distinctGraph })
  };
  for (const sourceFirst of [true, false]) {
    const ports = nativeDaughterPorts();
    const native = () => observe(() => ports.source!(root.source, true));
    const alternate = () => observe(() => ports.left(distinct));
    const first = sourceFirst ? native() : alternate();
    const nativeClass = native(), alternateClass = alternate();
    expect(nativeClass).not.toBe(alternateClass);
    expect(observe(() => ports.left(root.original))).toBe(nativeClass);
    expect(sourceFirst ? native() : alternate()).toBe(first);
    expect(native()).toBe(nativeClass);
    expect(alternate()).toBe(alternateClass);
  }

  // Request only the final outputs. Earlier prefixes must remain unforced,
  // and an output must not change its already observed packing class.
  for (const root of roots) {
    outputs.add(root.source);
    const selected = factory.materialize(root.source);
    expectPending();
    expect(selected.siteTokenIndices).toStrictEqual(root.original.siteTokenIndices);
    expect(expectSame(root.source, selected)).toEqual(root.keys);
    const leaf = required(factory.native(selected), "published native source");
    expectSame(leaf, selected);
    expect(observe(() => packing.equal(root.source, leaf))).toBe(true);
    expect(observe(() => packing.equal(leaf, root.source))).toBe(true);
  }
});

it.each([";", "."])("compares the actual final %s marker before native source publication", terminal => {
  const fixture = nativeIndependentOwnerReadings(false, false, false, "1 tablet", terminal);
  const arm = fixture.arms[0], last = arm.steps[arm.steps.length - 1];
  const marker = required(connectorLexicalRule().match(fixture.context, fixture.bodyEnd)
    .find(sign => sign.span.end === fixture.tokens.length && sign.synsem.cont.instructionRelationMarkers?.length === 1),
  "terminal punctuation");
  const body = required(UNIFY_ADJACENT.combine(fixture.context, last.body, marker), "terminal Action");
  const marked = required(UNIFY_ADJACENT.combine(fixture.context, last.marker, body), "marked terminal Action");
  const original = required(UNIFY_ADJACENT.combine(fixture.context, last.left, marked), "terminal native mother");
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const left = required(factory.native(last.left), "original left source");
  const right = required(factory.native(marked), "original terminal source");
  const production = required(UNIFY_ADJACENT.restricted, "registered production");
  const active = required(production.compose(fixture.context, left.producing, right.producing,
    left.span.start, right.span.start, right.span.end), "terminal producing interface");
  const source = factory.compose(active, left, right, left.span.start, right.span.start, right.span.end);
  const packing = new NativePacking();

  function observe<T>(read: () => T): T {
    const value = read();
    expect(source.sign).toBeUndefined();
    for (const slot of vectorSlots) {
      const vector = source[slot];
      if (vector instanceof JoinedVector) expect(vector.values).toBeUndefined();
    }
    return value;
  }

  expect(source.terminal).toHaveLength(1);
  expect(source.terminal![0]).toBe(original.synsem.cont.instructionRelationMarkers![0]);
  // The original relation-result constructor omits an empty relation list;
  // passing [] to it is not a defined empty field in the resulting SYNSEM.
  expect(original.synsem.cont.instructionRelations).toBeUndefined();
  expect(observe(() => packing.packingHash(source))).toBe(observe(() => packing.packingHash(original.synsem)));
  expect(observe(() => packing.equal(source, original.synsem))).toBe(true);
  expect(observe(() => packing.equal(original.synsem, source))).toBe(true);
  const leaf = required(factory.native(original), "original terminal mother source");
  expect(observe(() => packing.equal(source, leaf))).toBe(true);
  expect(observe(() => packing.equal(leaf, source))).toBe(true);

  // The same registered Action group without the authored final marker is a
  // different meaning even though ordinary bucket hashes omit these fields.
  expect(observe(() => packing.equal(original.synsem, arm.root.synsem))).toBe(false);
  expect(observe(() => packing.equal(source, arm.root.synsem))).toBe(false);
  expect(observe(() => packing.equal(arm.root.synsem, source))).toBe(false);
  const selected = factory.materialize(source);
  expect(selected.synsem.cont.instructionRelationMarkers).toStrictEqual(original.synsem.cont.instructionRelationMarkers);
  expect(selected.synsem.cont.instructionRelations).toBeUndefined();
  expect(packing.equal(source, selected.synsem)).toBe(true);
  expect(packing.equal(selected.synsem, source)).toBe(true);
});


it("observes the original prepared transfer semantic and ports before publishing its native sources", () => {
  // The registered lexical path and source are the first original
  // native-prepared-transfer-payload control, with one actual temporal tail.
  const text = "Pour 2 mL into your palm and rub onto your scalp in the morning on Monday and at 08:00 on Friday.";
  const tokens = tokenize(text);
  const context: HpsgClauseContext = {
    state: new ParserState(text, tokens), tokens, rawTokens: lexInput(text), options: { locale: "en" },
    limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => text.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  const preparation = required(proceduralActionLexicalRule().match(context, 0)
    .filter(sign => preparedTransferConstraint(sign)?.stage === "preparation").pop(), "prepared Amount");
  const marker = required(connectorLexicalRule().match(context, preparation.span.end)
    .find(sign => preparedConjunctionConstraint(sign)), "prepared conjunction");
  const recipient = required(methodLexicalRule().match(context, marker.span.end)
    .find(sign => preparedTransferConstraint(sign)?.stage === "recipient"), "prepared recipient");
  const a = required(preparedTransferConstraint(preparation), "preparation interface");
  const m = required(preparedConjunctionConstraint(marker), "conjunction interface");
  const b = required(preparedTransferConstraint(recipient), "recipient interface");
  const markedState = required(composePreparedTransferConstraint(a, m), "marked interface");
  const marked = required(markedPreparedTransferSource(markedState,
    nativePreparedTransferSource(preparation, a, "preparation"), nativeMarkerSource(marker, m), context.deps),
  "marked transfer source");
  const state = required(composePreparedTransferConstraint(markedState, b), "consuming interface");
  const consumed = required(preparedAdministrationSource(state, marked,
    nativePreparedTransferSource(recipient, b, "recipient"), context.deps), "consumed transfer source");
  const originalMarked = required(combineSigns(preparation, marker, context.deps,
    "hpsg.phrase.unify-adjacent"), "original marked transfer");
  const originalConsumed = required(combineSigns(originalMarked, recipient, context.deps,
    "hpsg.phrase.unify-adjacent"), "original consumed transfer");
  const pending = [marked, consumed], published = new Set<PreparedTransferSource>();
  const packing = new NativePacking();
  const interfaces = [nativeDaughterPorts(undefined, false, undefined, tokens),
    unificationDaughterPorts(context.deps, false)];

  function expectPending() {
    for (const source of pending) if (!published.has(source)) {
      expect(source.sign).toBeUndefined();
      for (const vector of [source.tokens, source.coverage, source.actions])
        if (vector instanceof JoinedVector) expect(vector.values).toBeUndefined();
    }
  }
  function observe<T>(read: () => T): T {
    const result = read();
    expectPending();
    return result;
  }
  function expectSame(source: PreparedTransferSource, original: HpsgSign) {
    const meaning = observe(() => packing.packingHash(source));
    expect(meaning).toBe(observe(() => packing.packingHash(original.synsem)));
    expect(observe(() => packing.equal(source, original.synsem))).toBe(true);
    expect(observe(() => packing.equal(original.synsem, source))).toBe(true);
    const { start, end } = original.span;
    const support = observe(() => packing.source(start, end, source));
    expect(support).toBe(observe(() => packing.source(start, end, original)));
    expect(observe(() => packing.signSource(source))).toBe(support);
    expect(observe(() => packing.signSource(original))).toBe(support);
    expect(observe(() => packing.sameTraits(source, original.type, original))).toBe(true);
    expect(observe(() => packing.sameTraits(original, source.type, source))).toBe(true);
    const key = observe(() => packing.typedHash(source.type, source, meaning ^ support));
    expect(key).toBe(observe(() => packing.typedHash(original.type, original, meaning ^ support)));
    for (const ports of interfaces) for (const left of [true, false]) {
      const native = () => observe(() => ports.source!(source, left));
      const dense = () => observe(() => left ? ports.left(original) : ports.right(original));
      // Each original side starts with the opposite representation.
      const first = left ? native() : dense();
      expect(left ? dense() : native()).toBe(first);
    }
    return { meaning, support, key };
  }

  expectPending();
  expectSame(marked, originalMarked);
  const before = expectSame(consumed, originalConsumed);
  expect(observe(() => packing.equal(marked, consumed))).toBe(false);
  const selected = materializePreparedTransferSource(consumed);
  published.add(consumed);
  expectPending();
  expect(selected.synsem).toBe(consumed.semantic);
  expect(expectSame(consumed, selected)).toEqual(before);
});
