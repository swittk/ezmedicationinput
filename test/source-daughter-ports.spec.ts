import type { HpsgUtterance, HpsgUtteranceMember, HpsgUtteranceLink, HpsgUtteranceAdjunct } from "../src/hpsg/utterance-model";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { lexicalSign, type HpsgSign, type HpsgSynsem } from "../src/hpsg/signature";
import { NativePacking, NativeRelationAdmissionHash, nativeDaughterPorts, sourceDaughterPorts } from "../src/hpsg/native-relation-admission";
import { PROCEDURE_DURATION_RULE } from "../src/hpsg/rules/instruction-rules";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { type AdviceArgument, AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";

it("factors closed source predicates while preserving coverage and actual proof support", () => {
  const tokens = tokenize("one two three four five");
  const ports = sourceDaughterPorts(tokens, sign => sign.tokens[0].sourceStart,
    sign => sign.tokens[sign.tokens.length - 1].sourceEnd);
  const terms = Array.from({ length: 32 }, (_, i) => lexicalSign({
    type: "instruction-sign", tokens, rule: "test.predicate", score: 5,
    synsem: { head: { dose: { value: i } }, valence: {}, cont: {} }
  }));
  for (const project of [ports.left, ports.right]) {
    expect(new Set(terms.map(project)).size).toBe(1);
    const a = terms[0], base = project(a);
    expect(project({ ...a, tokens: tokens.slice() })).toBe(base);
    expect(project({ ...a, tokens: tokens.map(t => ({ ...t })) })).not.toBe(base);
    expect(project({ ...a, consumedTokenIndices: [0, 1, 3, 4] })).not.toBe(base);
    expect(project({ ...a, tokens: [tokens[0], tokens[2], tokens[1], tokens[3], tokens[4]] })).not.toBe(base);
    expect(project({ ...a, score: 7 })).not.toBe(base);
    expect(project({ ...a, evidence: [{ rule: "test.authored", lexicalCategory: "site", tokenIndices: [2] }] })).not.toBe(base);
  }
});

it("keeps exact warning observations when native trait hashes collide", () => {
  const tokens = tokenize("one");
  const original = lexicalSign({ type: "instruction-sign", tokens, rule: "test.warning",
    synsem: { head: {}, valence: {}, cont: {} } });
  // These distinct strings collide under the original string hash. The trait
  // bucket is shared, but each original warning remains an observed value.
  const a = { ...original, warnings: ["warning-5593f92d"] };
  const b = { ...original, warnings: ["warning-680c1fc2"] };
  const packing = new NativePacking();
  expect(packing.typedHash(a.type, a, 0)).toBe(packing.typedHash(b.type, b, 0));
  expect(packing.sameTraits(a, b.type, b)).toBe(false);
  for (const reverse of [false, true]) {
    const first = reverse ? b : a, second = reverse ? a : b;
    const ports = nativeDaughterPorts();
    for (const project of [ports.left, ports.right]) {
      const firstPort = project(first), secondPort = project(second);
      expect(secondPort).not.toBe(firstPort);
      expect(project(first)).toBe(firstPort);
      expect(project({ ...first, warnings: first.warnings.slice() })).toBe(firstPort);
      expect(project(second)).toBe(secondPort);
    }
  }
});

it("uses the actual licensed Duration and ignores private predicates on its supplier", () => {
  const tokens = tokenize("five minutes");
  const duration = { role: AdviceArgumentRole.Duration, text: "five minutes",
    quantity: { value: 5, unit: "min" }, span: { start: 0, end: 12 } };
  const project = PROCEDURE_DURATION_RULE.daughterPorts({ tokens } as HpsgClauseContext).right;
  const signs: HpsgSign[] = Array.from({ length: 32 }, (_, value) => lexicalSign({
    type: "procedure-duration-sign", tokens, rule: "hpsg.lex.action.elapsedNominal", score: 14,
    lexicalCategory: "instruction",
    synsem: { head: { dose: { value } }, valence: { nominalArgument: duration }, cont: {} }
  }));
  expect(new Set(signs.map(project)).size).toBe(1);
  const a = signs[0];
  expect(project({ ...a, synsem: { ...a.synsem, valence: { nominalArgument: { ...duration } } } })).not.toBe(project(a));
});

it("indexes each selected Duration once and keeps distinct pause witnesses", () => {
  for (const days of [2, 3]) {
    const input = "stop " + days + " days", tokens = tokenize(input);
    const context = { tokens, limit: tokens.length, state: { input }, clinicalCache: {} } as HpsgClauseContext;
    const duration: AdviceArgument = { role: AdviceArgumentRole.Duration, text: input.slice(5),
      span: { start: 5, end: input.length }, quantity: { value: days, unit: "d" } };
    const frame: AdviceFrame = { force: AdviceForce.Sequence, predicate: { lemma: "stop" },
      args: [duration], span: { start: 0, end: input.length }, sourceText: input };
    const directive = { frame, head: { start: 0, end: 4 } };
    const left = lexicalSign({ type: "instruction-sign", tokens: tokens.slice(0, 1), rule: "test.pause",
      synsem: { head: {}, valence: { instructionActions: [frame],
        instructionDirectives: Array.from({ length: 32 }, () => directive) }, cont: {} } });
    const right = (nominalArgument: AdviceArgument) => lexicalSign({
      type: "procedure-duration-sign", tokens: tokens.slice(1), rule: "test.duration",
      synsem: { head: {}, valence: { nominalArgument }, cont: {} }
    });
    const relation = PROCEDURE_DURATION_RULE.daughterRelation(context);
    if (!("left" in relation)) throw new Error("Missing elapsed join");
    const licenses = relation.left(left), emitted: (object | number)[] = [];
    relation.keys!(licenses, true, key => emitted.push(key));
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toBe(duration);
    const selected = right(duration), unrelated = right({ ...duration });
    expect(relation.admits(licenses, relation.right(selected))).toBe(true);
    expect(relation.admits(licenses, relation.right(unrelated))).toBe(false);
    expect(PROCEDURE_DURATION_RULE.combine(context, left, unrelated)).toBeUndefined();
    for (const current of [selected, right(duration)]) {
      const phrase = PROCEDURE_DURATION_RULE.combine(context, left, current)!;
      expect(phrase.synsem.cont.clinicalAdjunct?.treatmentPause).toEqual({ durationDays: days, range: frame.span });
      expect(phrase.fs.features.LEFT_DTR).toBe(left.fs);
      expect(phrase.fs.features.RIGHT_DTR).toBe(current.fs);
    }
  }
});

it.each(["members", "links", "adjuncts"] as const)("hashes each shared Utterance %s list once", field => {
  for (const n of [1, 2, 4, 8, 16, 32, 64]) {
    let reads = 0;
    function observed<T>(values: T[]): T[] {
      const list: T[] = [];
      for (let i = 0; i < values.length; i++) Object.defineProperty(list, i, {
        enumerable: true, get() { reads++; return values[i]; }
      });
      return list;
    }
    const member = (i: number): HpsgUtteranceMember => ({
      synsem: { head: { dose: { value: i + 1, unit: "tablet" } }, valence: {}, cont: {} },
      sourceRange: { start: 2 * i, end: 2 * i + 1 }, phase: 0
    });
    const members = Array.from({ length: n + 1 }, (_, i) => member(i));
    const links: HpsgUtteranceLink[] = Array.from({ length: n }, (_, i) => ({
      from: i, to: i + 1, kind: "sequence", sourceRange: { start: 2 * i + 1, end: 2 * i + 2 }
    }));
    const adjuncts: HpsgUtteranceAdjunct[] = Array.from({ length: n }, (_, i) => ({
      synsem: { head: {}, valence: {}, cont: {} }, from: i, to: i,
      sourceRange: { start: 2 * i, end: 2 * i + 1 }
    }));
    const body: HpsgUtterance = {
      members: field === "members" ? observed(members) : members,
      links: field === "links" ? observed(links) : links,
      adjuncts: field === "adjuncts" ? observed(adjuncts) : adjuncts
    };
    const hashes = new NativeRelationAdmissionHash();
    for (let j = 0; j < n; j++) {
      const utterance: HpsgUtterance = { ...body,
        pending: { kind: "sequence", sourceRange: { start: 3 * n + j, end: 3 * n + j + 1 } } };
      const value: HpsgSynsem = { head: {}, valence: {}, cont: { utterance } };
      expect(Number.isInteger(hashes.hash(value))).toBe(true);
      expect(hashes.chartPartition(value)).toBe(hashes.chartPartition(value));
    }
    expect(reads).toBe(field === "members" ? n + 1 : n);
  }
});

it("keeps typed list projections separate when member and adjunct arrays share objects", () => {
  const shared = [{ synsem: { head: {}, valence: {}, cont: {} },
    sourceRange: { start: 0, end: 1 }, phase: 3, from: 0, to: 2 }];
  const hashes = new NativeRelationAdmissionHash();
  for (const mode of [0, 1, 2, 1, 0, 2]) {
    const body: HpsgUtterance = {
      members: mode === 1 ? [] : shared, links: [], adjuncts: mode === 0 ? undefined : shared
    };
    const value: HpsgSynsem = { head: {}, valence: {}, cont: { utterance: body } };
    const copied: HpsgSynsem = { ...value, cont: { utterance: { ...body,
      members: body.members.slice(), adjuncts: body.adjuncts?.slice() } } };
    const reference = new NativeRelationAdmissionHash();
    expect(hashes.hash(value)).toBe(reference.hash(copied));
    expect(hashes.chartPartition(value)).toBe(reference.chartPartition(copied));
  }
});

it("rechecks changed shared values in a fresh native parse hash", () => {
  const synsem: HpsgSynsem = { head: { dose: { value: 1, unit: "tablet" } }, valence: {}, cont: {} };
  const value: HpsgSynsem = { head: {}, valence: {}, cont: { utterance: {
    members: [{ synsem, sourceRange: { start: 0, end: 1 }, phase: 0 }], links: []
  } } };
  const previous = new NativeRelationAdmissionHash().hash(value);
  synsem.head.dose!.value = 2;
  expect(new NativeRelationAdmissionHash().hash(value)).not.toBe(previous);
});

it("keeps consumed coverage distinct from a full lexical schedule witness", () => {
  const tokens = tokenize("at 08:00 and 20:00");
  const term = lexicalSign({ type: "schedule-sign", rule: "test.clock", tokens,
    synsem: { head: { schedule: { timeOfDay: ["08:00:00", "20:00:00"] } }, valence: {}, cont: {} } });
  const packing = new NativePacking(), ports = sourceDaughterPorts(tokens, () => 0, () => 4);
  expect(packing.signSource(term)).toBe(0);
  for (const indices of [[0, 1, 1, 3], [0, 2, 1, 3]]) {
    const other = { ...term, consumedTokenIndices: indices };
    expect(packing.signSource(other)).not.toBe(0);
    expect(ports.right(other)).not.toBe(ports.right(term));
  }
});
