import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { combineSignFeatureStructures } from "../src/hpsg/feature-structure";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

for (const uncovered of ["unclassified", "outside-role"] as const)
  for (const explicitSeed of [false, true])
    for (const rank of ["accepted", "absent", "declined"] as const) {
      it("retains " + (explicitSeed ? "authored seed" : "closed family") + " outputs for " + uncovered + " inputs with " + rank + " rank", () => {
        const tokens = tokenize("alpha beta gamma"), context = { tokens };
        const make = (start: number, end: number, value: number, score = 1) =>
          lexicalSign({ type: "dose-sign",
            rule: "test.native-factor", tokens: tokens.slice(start, end), score,
            synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} } });
        const first = [make(0, 1, 1), make(0, 1, 2)], middle = make(1, 2, 10), tail = make(2, 3, 30);
        // A closed family receives its actual native left operands.
        // Partial native construction is licensed only by the explicit seed.
        const nativeLocals = explicitSeed ? [] : [make(0, 2, 11, 3), make(0, 2, 12, 3)];
        const locals: HpsgSign[] = [];
        for (const local of nativeLocals) locals.push(local);
        const roots: { mother: HpsgSign; left: HpsgSign; right: HpsgSign }[] = [];
        const seedPairs: string[] = [], bodyPairs: string[] = [];
        let compositions = 0;
        const key = (left: HpsgSign, right: HpsgSign) =>
          left.span.start + "/" + left.span.end + "/" + right.span.end;
        function classify(daughter: HpsgSign) {
          if (daughter.span.start === 0 && daughter.span.end === 2) return { key: "left" };
          if (daughter === tail) return { key: "right" };
          if (daughter.span.start === 0 && daughter.span.end === 3) return { key: "whole" };
          if (uncovered === "outside-role") return { key: "atom" };
        }
        function combine(_context: typeof context, left: HpsgSign, right: HpsgSign): HpsgSign | undefined {
          bodyPairs.push(key(left, right));
          const local = first.indexOf(left) >= 0 && right === middle;
          const root = locals.indexOf(left) >= 0 && right === tail;
          if (!local && !root) return;
          const value = left.synsem.head.dose!.value! + right.synsem.head.dose!.value!;
          const result = make(left.span.start, right.span.end, value, left.score + right.score + 1);
          const type = "head-adjunct-phrase" as const;
          const fs = combineSignFeatureStructures(left.fs, right.fs, type, "left", result.synsem);
          expect(fs).toBeDefined();
          const mother = { ...result, type, fs: fs!, evidence: left.evidence.concat(right.evidence, result.evidence) };
          if (local) locals.push(mother);
          else roots.push({ mother, left, right });
          return mother;
        }
        const rule: HpsgPhraseRule<typeof context> = {
          id: "test.partial-native-family", admission: "exhaustive",
          restricted: {
            nativeConstraintEdges: () => true,
            ranking: rank === "absent" ? undefined : {
              memberFeatures: () => rank === "declined" ? undefined : 5,
              memberCount: active => active.key === "whole" ? 2 : 1,
              scoreIncrement: 1, evidenceIncrement: 1
            },
            classify: (_context, daughter) => classify(daughter),
            daughterRoles: active => ({
              left: active.key === "left" ? 1 : 0,
              right: active.key === "right" ? 1 : 0
            }),
            compose(_context, left, right) {
              compositions++;
              if (left.key === "left" && right.key === "right") return { key: "whole" };
            },
            seed: explicitSeed ? (_context, left, right) => {
              // Existing seeds retain their own native decomposition.
              if (classify(left)?.key === "left" && classify(right)?.key === "right") return;
              seedPairs.push(key(left, right));
              return combine(_context, left, right);
            } : undefined
          },
          combine
        };
        const result = parseHpsgChart(context, {
          lexicalRules: [{ id: "test.words", type: "dose-sign", match: (_context, start) =>
            start === 0 ? first.concat(nativeLocals) : start === 1 ? [middle] : start === 2 ? [tail] : [] }],
          phraseRules: [rule]
        });
        const complete = result.signs.filter(sign => sign.span.start === 0 && sign.span.end === 3);
        expect(complete.map(sign => sign.synsem.head.dose!.value).sort()).toEqual([41, 42]);
        expect(result.best?.synsem.head.dose?.value).toBe(41);
        expect(locals).toHaveLength(2);
        expect(compositions).toBeGreaterThan(0);
        expect(bodyPairs.filter(pair => pair === "0/2/3")).toHaveLength(2);
        for (const mother of complete) {
          const edge = roots.find(root => root.mother === mother)!;
          expect(edge).toBeDefined();
          expect(locals).toContain(edge.left);
          expect(edge.right).toBe(tail);
          expect(mother.evidence).toEqual(edge.left.evidence.concat(tail.evidence,
            make(0, 3, mother.synsem.head.dose!.value!).evidence));
        }
        if (explicitSeed) expect(seedPairs.filter(pair => pair === "0/1/2")).toHaveLength(2);
        else {
          expect(seedPairs).toHaveLength(0);
          expect(bodyPairs.filter(pair => pair === "0/1/2")).toHaveLength(0);
        }
      });
    }
