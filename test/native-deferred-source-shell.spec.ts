import { expect, it } from "vitest";
import { ArgumentEvidenceIndex, EventEvidenceIndex, EvidenceHistory, TimingEvidenceIndex, evidenceAt, evidenceHistory, evidenceLength } from "../src/hpsg/evidence-history";
import {
  combineSignFeatureStructures, deferSelectedSynsem, signFeatureStructure, synsemFeatureStructure
} from "../src/hpsg/feature-structure";
import { emptySynsem, lexicalSign } from "../src/hpsg/signature";
import type { HpsgEvidence } from "../src/hpsg/signature";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure } from "../src/hpsg/type-system";
import { joinedCoverage, type JoinedCoverage } from "../src/hpsg/source-history";
import { tokenize } from "../src/parser";

it("retains the original typed daughters while deferring selected SYNSEM until an actual read", () => {
  const leaf = signFeatureStructure("method-sign", emptySynsem());
  let root = signFeatureStructure("dose-sign", emptySynsem());
  let materialized = 0;
  const sources = [];
  for (let i = 0; i < 64; i++) {
    const selected = deferSelectedSynsem(() => {
      materialized++;
      const value = emptySynsem();
      value.cont.utterance = {
        members: [{ synsem: emptySynsem(), sourceRange: {start: 0, end: i + 1}, phase: 0 }], links: []
      };
      return value;
    });
    const mother = combineSignFeatureStructures(root, leaf, "head-adjunct-phrase", "left", selected)!;
    expect(mother.features.LEFT_DTR).toBe(root);
    expect(mother.features.RIGHT_DTR).toBe(leaf);
    expect(mother.features.HEAD_DTR).toBe(root);
    expect(mother.features.NON_HEAD_DTR).toBe(leaf);
    expect(mother.features.SYNSEM).toBe(selected.featureNode);
    root = mother;
    sources.push(selected);
  }
  expect(materialized).toBe(0);
  const selected = sources[sources.length - 1];
  const publicValue = selected();
  expect(materialized).toBe(1);
  expect(synsemFeatureStructure(publicValue)).toBe(root.features.SYNSEM);
  expect(selected()).toBe(publicValue);
  expect(selected.featureNode.features.CONT).toBeDefined();
  expect(materialized).toBe(1);
  expect(validateFeatureStructure(root, HPSG_TYPE_SYSTEM)).toEqual([]);
  expect(materialized).toBe(64);
  expect(validateFeatureStructure(root, HPSG_TYPE_SYSTEM)).toEqual([]);
  expect(materialized).toBe(64);
});

it("joins real retained evidence histories without fabricating a sign or opening token arrays", () => {
  const tokens = tokenize("daily");
  const seed = lexicalSign({type: "schedule-sign", rule: "seed", tokens, synsem: emptySynsem()});
  const lexical = evidenceHistory(seed);
  const expected: HpsgEvidence[] = [seed.evidence[0]];
  let current = new EvidenceHistory(lexical, lexical, []);
  expected.push(seed.evidence[0]);
  let tokenReads = 0;
  for (let i = 0; i < 64; i++) {
    const tail = {rule: "join", get tokenIndices() { tokenReads++; return [i]; }};
    current = new EvidenceHistory(current, lexical, [tail]);
    expected.push(seed.evidence[0], tail);
  }
  expect(evidenceAt(current.attach({ ...seed }), 0)).toBe(seed.evidence[0]);
  expect(current.proof.length).toBe(expected.length);
  expect(tokenReads).toBe(0);
  const result = current.read();
  expect(result.every((item,index) => item === expected[index])).toBe(true);
  expect(current.read()).toBe(result);
  expect(tokenReads).toBe(0);
  expect(result[result.length - 1].tokenIndices).toEqual([63]);
  expect(tokenReads).toBe(1);
});

it("transports the native rule tail and original coverage until an evidence item is read", () => {
  const tokens = tokenize("daily");
  const seed = lexicalSign({ type: "schedule-sign", rule: "seed", tokens, synsem: emptySynsem() });
  const lexical = evidenceHistory(seed);
  const roots: JoinedCoverage[] = [];
  let current = lexical;
  const orderedRule = "hpsg.cx.utterance.ordered-administration-point";
  for (let i = 1; i <= 64; i++) {
    const coverage = joinedCoverage(roots[i - 2] ?? seed.consumedTokenIndices, [i]);
    current = EvidenceHistory.withRule(current, lexical, i === 1 ? orderedRule : "join", coverage);
    roots.push(coverage);
  }
  const sign = current.attach({ ...seed, get evidence() { return current.read(); } });
  expect(evidenceLength(sign)).toBe(129);
  expect(evidenceAt(sign, 0)).toBe(seed.evidence[0]);
  const argumentsIndex = new ArgumentEvidenceIndex();
  expect(argumentsIndex.read(sign)).toEqual([undefined, true, false, false, false]);
  new EventEvidenceIndex(tokens).read(sign);
  new TimingEvidenceIndex().read(sign);
  expect(roots.every(value => value.values === undefined)).toBe(true);

  const chosen = evidenceAt(sign, 64)!;
  expect(chosen).toEqual({ rule: "join", tokenIndices: Array.from({ length: 33 }, (_, i) => i) });
  expect(roots.filter(value => value.values !== undefined)).toEqual([roots[31]]);
  expect(evidenceAt(sign, 64)).toBe(chosen);

  const expected: HpsgEvidence[] = [seed.evidence[0]];
  for (let i = 1; i <= 64; i++) {
    expected.push(seed.evidence[0], { rule: i === 1 ? orderedRule : "join",
      tokenIndices: Array.from({ length: i + 1 }, (_, j) => j) });
  }
  const all = sign.evidence;
  expect(all).toEqual(expected);
  expect(all[64]).toBe(chosen);
  expect(sign.evidence).toBe(all);

  // Empty evidence daughters are legal: the first-item observer then opens
  // the same original tail exactly once, not a reconstructed evidence item.
  const empty = new EvidenceHistory({ ...seed, evidence: [] }, { ...seed, evidence: [] }, []);
  const firstCoverage = joinedCoverage([0], [2]);
  const first = EvidenceHistory.withRule(empty, empty, "first", firstCoverage);
  const firstSign = first.attach({ ...seed, get evidence() { return first.read(); } });
  expect(firstCoverage.values).toBeUndefined();
  expect(evidenceAt(firstSign, 0)).toBe(firstSign.evidence[0]);
  expect(firstSign.evidence[0]).toEqual({ rule: "first", tokenIndices: [0, 2] });
});
