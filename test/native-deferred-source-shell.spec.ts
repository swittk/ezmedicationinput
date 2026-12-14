import { expect, it } from "vitest";
import { EvidenceHistory, evidenceHistory } from "../src/hpsg/evidence-history";
import {
  combineSignFeatureStructures, deferSelectedSynsem, signFeatureStructure, synsemFeatureStructure
} from "../src/hpsg/feature-structure";
import { emptySynsem, lexicalSign } from "../src/hpsg/signature";
import type { HpsgEvidence } from "../src/hpsg/signature";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure } from "../src/hpsg/type-system";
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
  expect(current.first).toBe(seed.evidence[0]);
  expect(current.proof.length).toBe(expected.length);
  expect(tokenReads).toBe(0);
  const result = current.read();
  expect(result.every((item,index) => item === expected[index])).toBe(true);
  expect(current.read()).toBe(result);
  expect(tokenReads).toBe(0);
  expect(result[result.length - 1].tokenIndices).toEqual([63]);
  expect(tokenReads).toBe(1);
});
