import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

function fixture(ranked: boolean) {
  const tokens = tokenize("alpha beta gamma delta"), context = { tokens };
  const make = (start: number, end: number, value: number, score = 1) =>
    lexicalSign({ type: "dose-sign", rule: "test.factor-admission", tokens: tokens.slice(start, end), score,
      synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} } });
  const left = make(0, 2, 1), right = make(2, 4, 2), root = make(0, 4, 3, 3), unowned = make(0, 4, 9, 20);
  const calls = { compose: 0, body: 0, outside: 0, forestOutside: 0, factories: 0, rejected: 0 };
  const rule: HpsgPhraseRule<typeof context> = {
    id: "test.native-admission", admission: "exhaustive",
    restricted: {
      nativeConstraintEdges: () => true,
      ranking: ranked ? { memberFeatures: () => 5, memberCount: () => 1,
        scoreIncrement: 1, evidenceIncrement: 1 } : undefined,
      classify(_context, sign) {
        return { key: sign === left ? "left" : sign === right ? "right" : "other" };
      },
      daughterRoles: active => ({ left: active.key === "left" ? 1 : 0, right: active.key === "right" ? 1 : 0 }),
      compose(_context, a, b) {
        calls.compose++;
        if (a.key === "left" && b.key === "right") return { key: "whole" };
      }
    },
    combine(_context, a, b) {
      if (a !== left || b !== right) return;
      calls.body++;
      return root;
    }
  };
  const grammar = {
    lexicalRules: [{ id: "test.parts", type: "dose-sign" as const,
      match: (_context: typeof context, start: number): HpsgSign[] =>
        start === 0 ? [left] : start === 2 ? [right] : [] }],
    phraseRules: [rule]
  };
  return { context, rule, grammar, left, right, root, unowned, calls };
}

it.each([false, true])("retains the carrier when an independent partition declines (rank %s)", ranked => {
  const f = fixture(ranked);
  const result = parseHpsgChart(f.context, f.grammar, { bestOnly: true }, {
    rule: f.rule, apply() {}, resolve: () => false,
    independentMembers: () => ({
      memberEnds: new Int32Array([2, 2, 4, 4]),
      admits: (start, end) => start >= 2 || end <= 2,
      completeProduct: () => f.unowned,
      owns(sign) {
        if (sign !== f.unowned) return true;
        f.calls.rejected++;
        return false;
      }
    })
  }, true);
  expect(f.calls.rejected).toBeGreaterThan(0);
  expect(f.calls.compose).toBeGreaterThan(0);
  expect(f.calls.body).toBeGreaterThan(0);
  expect(result.best).toBe(f.root);
});

it.each([false, true])("checks the actual outside predicate before its resolver releases it (allowed %s)", allowed => {
  const f = fixture(false);
  f.rule.outside = () => {
    f.calls.factories++;
    return (_left, _right, accept) => {
      f.calls.outside++;
      if (accept?.sharedDaughterDemand) f.calls.forestOutside++;
      return allowed;
    };
  };
  const result = parseHpsgChart(f.context, f.grammar, { bestOnly: true }, {
    rule: f.rule, apply() {}, resolve: () => false,
    adjacentSpans: () => f.left.span.end === f.right.span.start &&
      f.root.span.start === f.left.span.start && f.root.span.end === f.right.span.end
  }, true);
  expect(f.calls.factories).toBe(1);
  expect(f.calls.outside).toBeGreaterThan(0);
  expect(f.calls.compose).toBeGreaterThan(0);
  expect(f.calls.forestOutside).toBeGreaterThan(0);
  // The existing resolver drops its provisional outside restriction.
  // Its earlier refusal must not become a permanent unification failure.
  expect(f.calls.body).toBeGreaterThan(0);
  expect(result.best).toBe(f.root);
});
