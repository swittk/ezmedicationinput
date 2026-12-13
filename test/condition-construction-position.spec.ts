import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceRelation } from "../src/types";
import { constructionDaughterJoin } from "../src/hpsg/constructions";
import { DaughterRelationIndex } from "../src/hpsg/daughter-relation";
import { combineSignFeatureStructures } from "../src/hpsg/feature-structure";
import { lexicalSign, type HpsgSign } from "../src/hpsg/signature";

it("keeps the position equation for indications but shares ordinary predicate rejection", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const tokens = tokenize("if ".repeat(n) + "pain " + "and ".repeat(n) + "1 tablet if pain");
    const split = n + 1, stop = tokens.length - 2;
    function predicate(i: number, indication = false) {
      const end = i < split ? split : tokens.length;
      return lexicalSign({ type: "instruction-sign", rule: "predicate", tokens: tokens.slice(i, end),
        synsem: { head: {}, cont: {}, valence: { instructionCondition: {
          relation: AdviceRelation.If, text: "pain", sourceStart: tokens[i].sourceStart,
          sourceEnd: tokens[end - 1].sourceEnd, prnReading: indication ? { enabled: true } : undefined
        } } } });
    }
    function marked(i: number): HpsgSign {
      const edge = lexicalSign({ type: "connector-sign", rule: "marker", tokens: tokens.slice(split, split + i + 1),
        synsem: { head: {}, valence: {}, cont: { coordinationMarker: { coordination: "conjunction",
          sourceRange: { start: tokens[split].sourceStart, end: tokens[split + i].sourceEnd }
        } } } });
      const dose = lexicalSign({ type: "dose-sign", rule: "amount", tokens: tokens.slice(split + i + 1, stop),
        synsem: { head: { dose: { value: 1, unit: "tab" } }, valence: {}, cont: {} } });
      const synsem = { ...dose.synsem, cont: edge.synsem.cont };
      const type = "head-marker-phrase";
      const fs = combineSignFeatureStructures(edge.fs, dose.fs, type, "right", synsem);
      if (!fs) throw new Error("Expected a marked Amount");
      return { type, synsem, fs, score: 1, tokens: tokens.slice(split, stop), span: { start: split, end: stop },
        consumedTokenIndices: edge.consumedTokenIndices.concat(dose.consumedTokenIndices),
        evidence: edge.evidence.concat(dose.evidence),
        construction: { kind: "head-marker", operation: "scope", headSide: "right",
          leftType: "connector-sign", rightType: "dose-sign" } };
    }
    const guards = Array.from({ length: n }, (_, i) => ({ sign: predicate(i) }));
    const targets = Array.from({ length: n }, (_, i) => ({ sign: marked(i) }));
    for (const mode of ["adjacent", "fragment"] as const) for (const left of [true, false]) {
      const join = constructionDaughterJoin(mode, tokens);
      let calls = 0;
      const index = new DaughterRelationIndex<{ sign: HpsgSign }>({
        ...join, admits(a, b) { calls++; return join.admits(a, b); }
      });
      for (const { sign } of left ? targets : guards)
        index.select(sign, left, left ? guards : targets, () => { throw new Error("Unlicensed scope"); });
      expect(calls).toBeLessThanOrEqual(n);
      const early = predicate(0, true), late = predicate(stop, true);
      const target = join.left(targets[0].sign);
      expect(join.admits(target, join.right(early))).toBe(false);
      expect(join.admits(target, join.right(late))).toBe(true);
      expect(join.admits(target, join.right(predicate(stop)))).toBe(false);
    }
  }
});
