import { EvidenceHistory, evidenceAt, evidenceHistory, evidenceLength, TimingEvidenceIndex } from "../src/hpsg/evidence-history";
import { expect, it } from "vitest";
import { parseMedicationGuard, selectedGuardInstructionPredicate } from "../src/hpsg/constructions";
import { guardEvidenceBounds, guardSupport } from "../src/hpsg/guard-support";
import { tokenize } from "../src/parser";
import { lexicalSign, type HpsgSign } from "../src/hpsg/signature";

it.each([2, 8, 32])("keeps the full Boolean proof and its actual last head over %i operands", n => {
  const source = "If " + Array.from({ length: n }, (_, i) =>
    (i % 2 ? "pulse" : "SBP") + " > " + (60 + i)).join(" and ") + ", take 1 tablet.";
  const tokens = tokenize(source);
  const guard = parseMedicationGuard(source, tokens)!;
  expect(guard.condition).toMatchObject({ kind: "all", conditions: Array.from({ length: n }, (_, i) =>
    ({ kind: "measurement", name: i % 2 ? "pulse" : "sbp", value: 60 + i })) });
  const { sign } = guard;
  const proofs = sign.evidence.filter(item => item.rule === "hpsg.cx.guard.predicate-coordination");
  expect(proofs).toHaveLength(n - 1);
  for (const [i, proof] of proofs.entries()) {
    const first = 1, last = 4 * (i + 2) - 1;
    expect(guardEvidenceBounds(proof)).toEqual({ first, last });
    expect(proof.tokenIndices).toEqual(tokens.slice(first, last + 1).map(t => t.index));
  }
  expect(sign.evidence[sign.evidence.length - 1].tokenIndices).toBe(sign.consumedTokenIndices);
  expect(sign.tokens.every(token => token === tokens[token.index])).toBe(true);
});

it("resolves an elliptical measurement inside a tighter conjunction without flattening the disjunction", () => {
  const guard = parseMedicationGuard("If SBP < 95 or pulse > 60 and < 90, take 1 tablet.")!;
  expect(guard.condition).toMatchObject({ kind: "any", conditions: [
    { kind: "measurement", name: "sbp", value: 95 },
    { kind: "all", conditions: [{ name: "pulse", value: 60 }, { name: "pulse", value: 90 }] }
  ] });
});

it("retains separate measurement heads across coordinated comparison groups", () => {
  const guard = parseMedicationGuard(
    "If SBP < 95 or pulse > 60 and < 90 or temperature > 38 and < 40, take 1 tablet."
  )!;
  expect(guard.condition).toMatchObject({ kind: "any", conditions: [
    { kind: "measurement", name: "sbp", value: 95 },
    { kind: "all", conditions: [{ name: "pulse", value: 60 }, { name: "pulse", value: 90 }] },
    { kind: "all", conditions: [{ name: "temperature", value: 38 }, { name: "temperature", value: 40 }] }
  ] });
});

it("retains the configured finding catalog on each projected Boolean guard", () => {
  for (const code of ["nausea-a", "nausea-b"]) {
    const guard = parseMedicationGuard("Only if nausea or dizziness, take 1 tablet.", undefined, undefined,
      { locale: "en", symptomMap: { nausea: { coding: { system: "urn:findings", code } } } })!;
    expect(guard.condition).toMatchObject({ kind: "any", conditions: [
      { kind: "state", name: "nausea", finding: { system: "urn:findings", code } },
      { kind: "state", name: "dizziness" }
    ] });
    expect(JSON.parse(JSON.stringify(guard.condition))).toEqual(guard.condition);
  }
});

import { guardNominalCount, withGuardNominals, withoutGuardNominals } from "../src/hpsg/guard-support";
import { synsemFeatureStructure } from "../src/hpsg/feature-structure";
import type { HpsgGuardFeature, HpsgGuardNominalComplement } from "../src/hpsg/signature";
import { resolveMedicationInstructionAction } from "../src/instruction-action-terminology";

it("retains nominated nominal support until its actual typed list is requested", () => {
  const tokens = tokenize("take 1 tablet"), definition = resolveMedicationInstructionAction("take")!;
  const selected: HpsgGuardNominalComplement = { category: "finite-administration",
    head: { lexeme: { definition, length: 1 }, tokens: tokens.slice(0, 1) },
    amount: { lexeme: { end: 3, unit: "tab" }, tokens: tokens.slice(1) }, marker: { start: 0, end: 4 } };
  let visits = 0;
  const leaf: HpsgGuardNominalComplement[] = [];
  Object.defineProperty(leaf, 0, { enumerable: true, get() { visits++; return selected; } });
  let guard: HpsgGuardFeature = {};
  for (let i = 0; i < 256; i++) {
    guard = withGuardNominals({ marker: "if" }, guard, { nominalComplements: leaf });
    const marked = withGuardNominals({ ...withoutGuardNominals(guard), operator: "all" }, guard);
    expect(guardNominalCount(marked)).toBe(i + 1);
    synsemFeatureStructure({ head: {}, valence: {}, cont: { guard: marked } });
  }
  expect(visits).toBe(0);
  const proof = synsemFeatureStructure({ head: {}, valence: {}, cont: { guard } });
  const content = proof.features.CONT;
  expect(content?.kind).toBe("node");
  if (content?.kind !== "node") throw new Error("Missing guard content");
  const selectedGuard = content.features.GUARD;
  expect(selectedGuard?.kind).toBe("node");
  if (selectedGuard?.kind !== "node") throw new Error("Missing selected guard");
  let list = selectedGuard.features.NOMINAL_COMPLEMENTS, count = 0;
  while (list?.kind === "node" && list.type === "guard-nominal-list-cell") {
    count++;
    list = list.features.REST;
  }
  expect(count).toBe(256);
  expect(visits).toBe(256);
  const same = withGuardNominals({ operator: "not" }, guard);
  expect(same.nominalComplements).toBe(guard.nominalComplements);
  expect(visits).toBe(256);
  expect(guard.nominalComplements?.every(value => value === selected)).toBe(true);
});


it.each(["and", "or"])("keeps a closing aspect within its selected %s predicate", join => {
  for (const repeated of [false, true]) {
    const source = "Only if fever " + join + (repeated ? " if" : "") + " nausea worsens, take 1 tablet.";
    const guard = parseMedicationGuard(source)!;
    const predicate = selectedGuardInstructionPredicate(source, guard);
    expect(predicate && "operator" in predicate && predicate.operator).toBe(join === "and" ? "all" : "any");
    if (!predicate || !("operator" in predicate)) throw new Error("Missing coordinated guard");
    expect(predicate.operands.map(part => "role" in part && part.aspect))
      .toEqual([repeated ? undefined : "worsens", "worsens"]);
  }
});


it.each([4, 8, 12])("visits each shared proof once when projecting token coverage at depth %i", depth => {
  const tokens = tokenize("fever");
  const leaf = lexicalSign({ type: "guard-predicate-sign", rule: "hpsg.lex.guard.predicate-atom",
    tokens, synsem: { head: {}, valence: {}, cont: {} } });
  let visits = 0;
  Object.defineProperty(leaf, "tokens", { enumerable: true, get() { visits++; return tokens; } });
  let sign: HpsgSign = leaf;
  for (let i = 0; i < depth; i++) sign = guardSupport(sign, sign, "hpsg.cx.guard.predicate-coordination", {
    type: "guard-predicate-phrase", synsem: sign.synsem, fs: sign.fs, span: sign.span, score: sign.score + 1
  });
  visits = 0;
  expect(sign.tokens).toEqual(tokens);
  expect(sign.tokens[0]).toBe(tokens[0]);
  expect(sign.consumedTokenIndices).toEqual(tokens.map(token => token.index));
  expect(visits).toBe(1);
  if (depth === 4) expect(sign.evidence).toHaveLength(2 ** (depth + 1) - 1);
});

it("reuses the completed token bounds of a shared guard daughter", () => {
  const tokens = tokenize("fever and nausea or dizziness");
  const selected = [tokens[4], tokens[0], tokens[2], tokens[0]];
  const leaf = lexicalSign({ type: "guard-predicate-sign", rule: "hpsg.lex.guard.predicate-atom",
    tokens: selected, synsem: { head: {}, valence: {}, cont: {} } });
  let reads = 0;
  Object.defineProperty(leaf, "tokens", { enumerable: true, get() { reads++; return selected; } });
  const parents: HpsgSign[] = [];
  for (const token of tokens) {
    const marker = lexicalSign({ type: "guard-operator-sign", rule: "hpsg.lex.guard.coordinator",
      tokens: [token], synsem: { head: {}, valence: {}, cont: {} } });
    parents.push(guardSupport(marker, leaf, "hpsg.cx.guard.coordinator-complement", {
      type: "guard-coordination-tail", synsem: leaf.synsem, fs: leaf.fs, span: leaf.span, score: 1
    }));
  }
  expect(reads).toBe(1);
  for (const parent of parents) {
    const contribution = parent.evidence[parent.evidence.length - 1];
    expect(guardEvidenceBounds(contribution)).toEqual({ first: 0, last: 4 });
    expect(parent.tokens.every(token => token === tokens[token.index])).toBe(true);
    expect(parent.consumedTokenIndices).toEqual(parent.tokens.map(token => token.index));
  }
});

it("visits one token array shared by distinct completed guard daughters once", () => {
  const tokens = tokenize("fever and nausea or dizziness");
  let walks = 0;
  const iterate = tokens[Symbol.iterator];
  Object.defineProperty(tokens, Symbol.iterator, { value() { walks++; return iterate.call(tokens); } });
  const leaves = Array.from({ length: 16 }, () => lexicalSign({
    type: "guard-predicate-sign", rule: "hpsg.lex.guard.predicate-atom",
    tokens, synsem: { head: {}, valence: {}, cont: {} }
  }));
  walks = 0;
  let sign = leaves[0];
  for (let i = 1; i < leaves.length; i++) sign = guardSupport(sign, leaves[i],
    "hpsg.cx.guard.predicate-coordination", {
      type: "guard-predicate-phrase", synsem: sign.synsem, fs: sign.fs, span: sign.span, score: 1
    });
  expect(walks).toBe(1);
  walks = 0;
  const actual = sign.tokens;
  expect(walks).toBe(1);
  expect(actual).toEqual(tokens);
  expect(sign.tokens.every(token => token === tokens[token.index])).toBe(true);
  expect(sign.evidence).toHaveLength(2 * leaves.length - 1);
  expect(guardEvidenceBounds(sign.evidence[sign.evidence.length - 1])).toEqual({ first: 0, last: 4 });
});

it("keeps guard proof counts and timing observations on the shared history", () => {
  const tokens = tokenize("fever");
  const leaf = lexicalSign({ type: "guard-predicate-sign", rule: "hpsg.lex.guard.predicate-atom",
    tokens, synsem: { head: {}, valence: {}, cont: {} } });
  const first = leaf.evidence[0], signs: HpsgSign[] = [leaf];
  let reads = 0, sign = leaf;
  for (let i = 0; i < 8; i++) {
    sign = guardSupport(sign, sign, "hpsg.cx.guard.predicate-coordination", {
      type: "guard-predicate-phrase", synsem: sign.synsem, fs: sign.fs, span: sign.span, score: i + 1
    });
    const get = Object.getOwnPropertyDescriptor(sign, "evidence")!.get!;
    Object.defineProperty(sign, "evidence", { enumerable: true, get() { reads++; return get.call(this); } });
    signs.push(sign);
  }
  const timing = new TimingEvidenceIndex();
  for (let i = 1; i < signs.length; i++) {
    expect(evidenceLength(signs[i])).toBe(2 ** (i + 1) - 1);
    expect(evidenceAt(signs[i], 0)).toBe(first);
    expect(timing.read(signs[i])).toEqual({});
  }
  const ordinary = new EvidenceHistory(sign, leaf, []);
  const mother = ordinary.attach({ ...leaf, get evidence() { return ordinary.read(); } });
  expect(evidenceLength(mother)).toBe(512);
  expect(evidenceAt(mother, 0)).toBe(first);
  expect(reads).toBe(0);
  expect(sign.evidence).toHaveLength(511);
  expect(reads).toBe(1);
  const copied = evidenceHistory(sign).attach({ ...leaf,
    get evidence() { return evidenceHistory(sign).read(); }
  });
  expect(evidenceLength(copied)).toBe(511);
  expect(copied.evidence).toBe(sign.evidence);
});
