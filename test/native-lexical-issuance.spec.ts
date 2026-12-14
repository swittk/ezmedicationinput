import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { combineSignFeatureStructures } from "../src/hpsg/feature-structure";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

for (const chained of [false, true]) for (const reverse of [false, true]) {
  it("preserves actual lexical issuance before ordinary events (chain " + chained + ", reverse " + reverse + ")", () => {
    const tokens = tokenize(chained ? "alpha beta gamma delta" : "alpha beta gamma"), context = { tokens };
    const make = (start: number, end: number, value: number, score = 1) =>
      lexicalSign({ type: "dose-sign", rule: "test.issued-native", tokens: tokens.slice(start, end), score,
        synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} } });
    const first = [make(0, 1, 1), make(0, 1, 2)], middle = make(1, 2, 10);
    const next = chained ? make(2, 3, 20) : undefined;
    const tail = make(tokens.length - 1, tokens.length, 30);
    const locals: HpsgSign[] = [], issued: HpsgSign[] = [], later: HpsgSign[] = [];
    const roots: { mother: HpsgSign; left: HpsgSign; right: HpsgSign }[] = [];
    function makeMother(left: HpsgSign, right: HpsgSign, value: number, score: number) {
      const result = make(left.span.start, right.span.end, value, score), type = "head-adjunct-phrase" as const;
      const fs = combineSignFeatureStructures(left.fs, right.fs, type, "left", result.synsem);
      expect(fs).toBeDefined();
      return { ...result, type, fs: fs!, evidence: left.evidence.concat(right.evidence, result.evidence) };
    }
    const rule: HpsgPhraseRule<typeof context> = {
      id: "test.issued-family", admission: "exhaustive",
      restricted: {
        nativeConstraintEdges: () => true,
        ranking: { memberFeatures: () => undefined, memberCount: () => 1,
          scoreIncrement: 1, evidenceIncrement: 1 },
        classify: (_context, sign) => ({ key: sign === tail ? "tail" :
          sign.span.start === 0 && sign.span.end === tail.span.start ? "head" : "local" }),
        daughterRoles: active => ({ left: active.key === "head" ? 1 : 0, right: active.key === "tail" ? 1 : 0 }),
        compose: (_context, left, right) =>
          left.key === "head" && right.key === "tail" ? { key: "whole" } : undefined,
        seed: (_context, left, right, accept) => {
          if (right === tail && left.span.start === 0 && left.span.end === tail.span.start) return;
          return rule.combine(_context, left, right, accept);
        }
      },
      combine(_context, left, right) {
        const local = first.indexOf(left) >= 0 && right === middle ||
          !!next && locals.indexOf(left) >= 0 && left.span.end === next.span.start && right === next;
        const root = issued.indexOf(left) >= 0 && right === tail;
        if (!local && !root) return;
        const result = makeMother(left, right, left.synsem.head.dose!.value! + right.synsem.head.dose!.value!,
          left.score + right.score + 1);
        if (local) locals.push(result);
        else roots.push({ mother: result, left, right });
        return result;
      }
    };
    const ordinary: HpsgPhraseRule<typeof context> = {
      id: "test.later-ordinary", admission: "exhaustive",
      combine(_context, left, right) {
        if (left !== middle || right !== (next ?? tail)) return;
        const result = makeMother(left, right, 500, 0);
        later.push(result);
        return result;
      }
    };
    const native = [...first, middle, ...(next ? [next] : []), tail];
    let pending = true;
    const result = parseHpsgChart(context, {
      lexicalRules: [{ id: "test.inputs", type: "dose-sign", match: (_context, start) =>
        native.filter(sign => sign.span.start === start) }],
      phraseRules: [ordinary, rule]
    }, {}, {
      rule, pending: () => pending,
      apply(_modifiers, _end, _starts, _ends, issue) {
        pending = false;
        for (const left of reverse ? first.slice().reverse() : first) {
          let source = issue(left, middle);
          expect(source).toBeDefined();
          if (next) source = issue(source!, next);
          expect(source).toBeDefined();
          issued.push(source!);
        }
      }
    });
    const complete = result.signs.filter(sign => sign.span.start === 0 && sign.span.end === tokens.length);
    const amount = (chained ? 20 : 0) + 41;
    expect(complete.map(sign => sign.synsem.head.dose!.value!).sort((a, b) => a - b)).toEqual([amount, amount + 1]);
    expect(result.best?.synsem.head.dose?.value).toBe(amount + (reverse ? 1 : 0));
    expect(locals).toHaveLength(chained ? 4 : 2);
    expect(later).toHaveLength(1);
    expect(roots.map(edge => edge.left)).toEqual(issued);
    for (const root of roots) {
      expect(root.right).toBe(tail);
      expect(root.mother.evidence).toEqual(root.left.evidence.concat(tail.evidence,
        make(0, tokens.length, root.mother.synsem.head.dose!.value!).evidence));
    }
  });
}

it("reuses an equivalent lexical slot and issues its real stronger replacement", () => {
  const tokens = tokenize("alpha beta gamma delta"), context = { tokens };
  const make = (rule: string, start: number, end: number, value: number, score = 1) =>
    lexicalSign({ type: "dose-sign", rule, tokens: tokens.slice(start, end), score,
      synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} } });
  const head = make("head", 0, 2, 1), tail = make("tail", 2, 4, 2);
  const a = make("part", 0, 1, 4), b = make("part", 1, 2, 5);
  const c = make("part", 0, 1, 6), d = make("part", 1, 2, 7);
  const native = [a, c, head, b, d, tail], offered: HpsgSign[] = [];
  const actual: { left: HpsgSign; right: HpsgSign }[] = [];
  let stronger: HpsgSign | undefined, pending = true;
  const lexical: HpsgPhraseRule<typeof context> = {
    id: "test.lexical-replacement", admission: "exhaustive",
    combine(_context, left, right) {
      if (!(left === a && right === b || left === c && right === d)) return;
      actual.push({ left, right });
      const result = make("head", 0, 2, 1, left === c ? 8 : 1);
      offered.push(result);
      return result;
    }
  };
  const selected: HpsgSign[] = [];
  const carrier: HpsgPhraseRule<typeof context> = {
    id: "test.replaced-source", admission: "exhaustive",
    restricted: {
      nativeConstraintEdges: () => true,
      classify: (_context, sign) => ({ key: sign.evidence[0].rule }),
      daughterRoles: active => ({ left: active.key === "head" ? 1 : 0, right: active.key === "tail" ? 1 : 0 }),
      compose: () => ({ key: "complete" })
    },
    combine(_context, left, right) {
      if (right !== tail || left.span.start !== 0 || left.span.end !== 2 ||
          left.synsem.head.dose?.value !== 1) return;
      selected.push(left);
      return make("complete", 0, 4, 3, left.score + right.score);
    }
  };
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.parts", type: "dose-sign", match: (_context, start) =>
      native.filter(sign => sign.span.start === start) }],
    phraseRules: [lexical, carrier]
  }, { bestOnly: true }, {
    rule: lexical, pending: () => pending,
    apply(_modifiers, _end, _starts, _ends, issue) {
      pending = false;
      expect(issue(a, b)).toBe(head);
      stronger = issue(c, d);
      expect(stronger).toBe(offered[1]);
      expect(stronger?.score).toBe(8);
      expect(issue(a, b)).toBe(stronger);
      expect(issue(c, d)).toBe(stronger);
    }
  });
  expect(actual).toEqual([{ left: a, right: b }, { left: c, right: d }]);
  expect(offered).toHaveLength(2);
  expect(selected).toContain(stronger);
  expect(result.best?.synsem.head.dose?.value).toBe(3);
  expect(result.best?.score).toBe(9);
});
