import { describe, expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { lexicalSign, emptySynsem } from "../src/hpsg/signature";
import { combineSignFeatureStructures } from "../src/hpsg/feature-structure";
import { tokenize } from "../src/parser";

describe("HPSG structural equality hygiene", () => {
  it("keeps the lower compatible alternative when a higher scoring forest binding is impossible", () => {
    const tokens = tokenize("1 tab");
    const complete = () => {
      const result = emptySynsem();
      result.cont.utterance = {
        members: [{ synsem: emptySynsem(), sourceRange: { start: 0, end: 5 }, phase: 0 }], links: []
      };
      return result;
    };
    const make = (type: "method-sign" | "dose-sign", index: number, score: number) =>
      lexicalSign({ type, tokens: [tokens[index]], score, rule: "test.part", synsem: emptySynsem() });
    const high = make("method-sign", 0, 9), low = make("dose-sign", 0, 8.75);
    const right = make("method-sign", 1, 1);
    const incumbent = lexicalSign({
      type: "method-sign", tokens, score: 9.5, rule: "test.whole", synsem: complete()
    });
    const synsem = complete();
    const fs = combineSignFeatureStructures(low.fs, right.fs, "head-adjunct-phrase", "left", synsem);
    if (!fs) throw new Error("Expected the lower-scoring daughters to unify");
    const winner = {
      type: "head-adjunct-phrase" as const, span: { start: 0, end: 2 }, synsem, fs, tokens,
      score: low.score + right.score, consumedTokenIndices: [0, 1], evidence: low.evidence.concat(right.evidence)
    };
    for (const compiled of [false, true]) for (const seeded of [false, true]) {
      const result = parseHpsgChart({ tokens }, {
        lexicalRules: [
          { id: "test.head", type: "method-sign", match: (_, start) => start ? [right] : [high, incumbent] },
          { id: "test.amount", type: "dose-sign", match: (_, start) => start ? [] : [low] }
        ],
        phraseRules: [{
          admission: "exhaustive" as const,
          id: "test.restricted-amount",
          // An ordinary posting has a consumer only when it can seed
          // the chart. Only that posting visits the incompatible high
          // daughter. A compiled named call checks the surviving one.
          daughterKeys: [{ left: () => true }],
          daughterRelation() {
            return [{
              left: sign => sign === high ? 0 : sign === low ? 1 : undefined,
              right: sign => sign === right ? 1 : undefined,
              admits: (left, right) => left === right
            }, {
              left: sign => sign === low ? undefined : 0,
              right: () => 1,
              admits: (left, right) => left === right
            }];
          },
          restricted: {
            ranking: {
              memberFeatures: () => 0, memberCount: () => 1, ownedSourceBound: () => 0,
              scoreIncrement: 0, evidenceIncrement: 0
            },
            seed: seeded ? () => undefined : undefined,
            nativeConstraintEdges: () => compiled,
            classify: (_, sign, id) => sign === incumbent ? undefined :
              { key: (sign === right ? "right:" : "left:") + id },
            daughterRoles: active => ({ left: active.key.startsWith("left:") ? 1 : 0,
              right: active.key.startsWith("right:") ? 1 : 0 }),
            constructedRoles: () => ({ left: 0, right: 0 }),
            compose: () => ({ key: "root" })
          },
          combine: (_, l, r) => l === low && r === right ? winner : undefined
        }]
      }, {}, undefined, compiled);
      // The bound of 10 cannot exclude 9.75 in favor of the 9.5 incumbent.
      expect(result.best?.score).toBe(9.75);
      expect(result.best).toBe(winner);
      expect(result.signs).toContain(winner);
      expect(result.signs).toContain(incumbent);
    }
  });
});
