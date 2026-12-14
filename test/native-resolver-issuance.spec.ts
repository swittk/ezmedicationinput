import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { combineSignFeatureStructures } from "../src/hpsg/feature-structure";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it("retains the actual balanced resolver witnesses after their chart admissions are declined", () => {
  const tokens = tokenize("alpha beta gamma delta"), context = { tokens };
  const leaf = (index: number, value: number) => lexicalSign({
    type: "dose-sign", rule: "test.resolver-leaf", tokens: tokens.slice(index, index + 1), score: 1,
    synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} }
  });
  const [a, b, c, d] = [leaf(0, 1), leaf(1, 2), leaf(2, 4), leaf(3, 8)];
  function mother(left: HpsgSign, right: HpsgSign, score = left.score + right.score + 1): HpsgSign {
    const value = lexicalSign({ type: "dose-sign", rule: "test.resolver-mother",
      tokens: left.tokens.concat(right.tokens), score,
      synsem: { head: { dose: { value: left.synsem.head.dose!.value! + right.synsem.head.dose!.value!, unit: "tab" } },
        valence: {}, cont: {} } });
    const type = "head-adjunct-phrase" as const;
    const fs = combineSignFeatureStructures(left.fs, right.fs, type, "left", value.synsem);
    if (!fs) throw new TypeError("Expected actual typed resolver daughters");
    return { ...value, type, fs, evidence: left.evidence.concat(right.evidence, value.evidence) };
  }
  const leftIncumbent = mother(a, b, 20), rightIncumbent = mother(c, d, 20);
  const rootIncumbent = mother(leftIncumbent, rightIncumbent, 100);
  const native = [a, leftIncumbent, rootIncumbent, b, c, rightIncumbent, d];
  const productions: { left: HpsgSign; right: HpsgSign; mother: HpsgSign }[] = [];
  const rule: HpsgPhraseRule<typeof context> = {
    id: "test.resolver-production", admission: "exhaustive",
    combine(_context, left, right) {
      if (!(left === a && right === b || left === c && right === d ||
          left.span.start === 0 && left.span.end === 2 && right.span.start === 2 && right.span.end === 4)) return;
      const result = mother(left, right);
      productions.push({ left, right, mother: result });
      return result;
    }
  };
  const carrier: HpsgPhraseRule<typeof context> = {
    id: "test.resolver-order-carrier", admission: "exhaustive",
    restricted: { nativeConstraintEdges: () => true, classify: () => undefined,
      daughterRoles: () => ({ left: 0, right: 0 }), compose: () => undefined },
    combine: () => undefined
  };
  let selectedLeft: HpsgSign | undefined, selectedRight: HpsgSign | undefined, selectedRoot: HpsgSign | undefined;
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.resolver-inputs", type: "sign",
      match: (_context, start) => native.filter(sign => sign.span.start === start) }],
    phraseRules: [rule, carrier]
  }, {}, {
    rule, apply() {},
    resolve(_context, _starts, _ends, offer) {
      selectedLeft = offer(rule, a, b);
      selectedRight = offer(rule, c, d);
      expect(selectedLeft).toBeDefined();
      expect(selectedRight).toBeDefined();
      selectedRoot = offer(rule, selectedLeft!, selectedRight!);
      return true;
    }
  });
  expect(selectedLeft).not.toBe(leftIncumbent);
  expect(selectedRight).not.toBe(rightIncumbent);
  expect(selectedRoot?.synsem.head.dose?.value).toBe(15);
  expect(selectedRoot?.score).toBe(7);
  expect(productions.find(edge => edge.mother === selectedRoot)).toEqual({
    left: selectedLeft, right: selectedRight, mother: selectedRoot
  });
  expect(selectedRoot?.evidence).toEqual(selectedLeft!.evidence.concat(selectedRight!.evidence,
    lexicalSign({ type: "dose-sign", rule: "test.resolver-mother", tokens,
      synsem: selectedRoot!.synsem }).evidence));
  expect(result.best).toBe(rootIncumbent);
  expect(result.signs).toHaveLength(native.length);
  for (const witness of [selectedLeft, selectedRight, selectedRoot]) expect(result.signs).not.toContain(witness);
});
