import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceForce, AdvicePolarity, type AdviceFrame } from "../src/types";
import { lexicalSign, type HpsgSign, type HpsgSynsem } from "../src/hpsg/signature";
import { signedMemberFactors } from "../src/hpsg/signed-member-factors";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";

it("admits the earlier signed operand inside the predicate without releasing the second prohibition", () => {
  const tokens = tokenize("if dizzy avoid 1 and avoid 2");
  const range = (a: number, b: number) => ({ start: tokens[a].sourceStart, end: tokens[b - 1].sourceEnd });
  const context = { tokens, limit: tokens.length, clinicalCache: {} } as HpsgClauseContext;
  const starts: { sign: HpsgSign }[][] = tokens.map(() => []);
  const marker = lexicalSign({ type: "connector-sign", tokens: [tokens[4]], rule: "test.and",
    synsem: { head: {}, valence: {}, cont: {
      coordinationMarker: { coordination: "conjunction", sourceRange: range(4, 5) }
    } } as HpsgSynsem });
  function warning(start: number, positive = false, extended = false, open = false) {
    const frame = { force: AdviceForce.Warning, predicate: { lemma: "avoid" },
      polarity: positive ? undefined : AdvicePolarity.Negate,
      args: [], span: range(extended ? start - 1 : start, start + 2), sourceText: "avoid " + tokens[start + 1].original } as AdviceFrame;
    return lexicalSign({ type: "instruction-sign", tokens: tokens.slice(start, start + 2),
      rule: "test.warning", synsem: { head: {}, valence: {
        instructionActions: [frame],
        instructionWithholding: [{ frame, target: { dose: { value: start === 2 ? 1 : 2 } },
          ...(open ? { requiresNegation: true as const } : {}) }]
      }, cont: {} } });
  }
  const second = warning(5), owner = second.synsem.valence.instructionActions![0];
  starts[4].push({ sign: marker });
  starts[5].push({ sign: second });
  const factors = signedMemberFactors(context, [{ start: 5, end: 7, owner, marker,
    link: "coordination", daughters: [second], prohibition: [7, 7] }], starts, () => undefined);
  const prior = warning(2);
  expect(factors.dependencies).toHaveLength(1);
  expect(factors.project(prior)?.left).toBeUndefined();
  expect(factors.missing(prior)).toBe(factors.dependencies[0]);
  expect(factors.project(warning(2, true))?.left).toBe(factors.dependencies[0]);
  expect(factors.project(warning(2, false, false, true))?.left).toBe(factors.dependencies[0]);
  const incomplete = warning(2, false, true);
  expect(factors.project(incomplete)?.left).toBe(factors.dependencies[0]);
});
