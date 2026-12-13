import { expect, it } from "vitest";
import { parseHpsgChart, type HpsgLexicalClosure } from "../src/hpsg/chart";
import { nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it("checks outstanding arguments before accepting a connected full root", () => {
  for (const adjacent of [false, true]) for (const local of [false, true]) {
    const tokens = tokenize("alpha beta gamma delta");
    const context = { tokens };
    type Rule = HpsgPhraseRule<typeof context>;
    const seed = (type: HpsgSign["type"], start: number, end: number, value: number, score = 1) =>
      lexicalSign({ type, tokens: tokens.slice(start, end), score, rule: "seed",
        synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
    const left = seed("method-sign", 0, 2, 1), right = seed("dose-sign", 2, 4, 2);
    // This constituent ends at a connected boundary but has no lexical
    // path from the left edge. The complete path still needs its argument.
    const middle = seed("method-sign", 1, 2, 4);
    const weak = seed("clause-sign", 0, 4, 5), strong = seed("clause-sign", 0, 4, 6, 20);
    const seeds = [weak, left, middle, right];
    const checks: number[] = [];
    let joins = 0;
    const join: Rule = {
      admission: "join", id: "test.join", left: left.type, right: right.type,
      daughterPorts: () => nativeDaughterPorts(),
      daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
      combine(_, a, b) {
        if (a === left && b === right) {
          joins++;
          return strong;
        }
      }
    };
    const staged: Rule = {
      admission: "exhaustive", id: "test.restricted",
      restricted: {
        nativeConstraintEdges: () => true, stableDaughters: () => true,
        ranking: { memberFeatures: () => 5, memberCount: () => 2, scoreIncrement: 0, evidenceIncrement: 0 },
        classify: () => undefined, daughterRoles: () => ({ left: 0, right: 0 }), compose: () => undefined
      },
      combine: () => undefined
    };
    const gate = {};
    const result = parseHpsgChart(context, {
      lexicalRules: [{ id: "test.seed", type: "word-sign", match: (_, i) => seeds.filter(s => s.span.start === i) }],
      phraseRules: [join, staged]
    }, { bestOnly: true }, {
      rule: join, apply() {}, adjacentSpans: () => adjacent,
      daughterFactors: () => ({
        localArguments: local, dependencies: [gate],
        project: sign => sign === left ? { left: gate } : undefined,
        unmet(root, visit) {
          checks.push(root.score);
          if (root === weak) visit(gate);
        }
      })
    }, true);
    expect(result.best).toBe(strong);
    expect(checks).toEqual([weak.score, strong.score]);
    expect(joins).toBe(1);
  }
});

it("visits only newly arrived native operands when full roots release further arguments", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) for (const observed of [false, true]) {
    const tokens = tokenize("alpha beta gamma delta");
    const context = { tokens };
    type Rule = HpsgPhraseRule<typeof context>;
    const seed = (type: HpsgSign["type"], start: number, end: number, value: number, score = 1) =>
      lexicalSign({ type, tokens: tokens.slice(start, end), score, rule: "seed",
        synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
    const left = Array.from({ length: n }, (_, i) => seed("method-sign", 0, 2, i + 10));
    const unrelated = Array.from({ length: n }, (_, i) => seed("site-sign", 1, 3, i + 100));
    const seeds = [seed("clause-sign", 0, 4, 1), ...left, ...unrelated, seed("dose-sign", 2, 4, 2)];
    let classified = 0, compared = 0, visits = 0, checks = 0;
    const join: Rule = {
      admission: "join", id: "test.join", left: "method-sign", right: "dose-sign",
      daughterPorts: () => nativeDaughterPorts(),
      daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
      combine(_, a) {
        visits++;
        const next = a.synsem.head.dose!.value! - 8;
        return seed("clause-sign", 0, 4, next, next);
      }
    };
    const staged: Rule = {
      admission: "exhaustive", id: "test.restricted",
      restricted: {
        nativeConstraintEdges: () => true, stableDaughters: () => true,
        ranking: { memberFeatures: () => 5, memberCount: () => 2, scoreIncrement: 0, evidenceIncrement: 0 },
        classify() { classified++; return undefined; },
        daughterRoles: () => ({ left: 0, right: 0 }), compose: () => undefined
      },
      combine: () => undefined
    };
    const gates = left.map(() => ({}));
    const result = parseHpsgChart(context, {
      lexicalRules: [{ id: "test.seed", type: "word-sign", match: (_, i) => seeds.filter(s => s.span.start === i) }],
      phraseRules: [join, staged]
    }, { bestOnly: true }, {
      rule: join, apply() {},
      compareOwnedRoots: observed ? () => { compared++; return 0; } : undefined,
      daughterFactors: () => ({
        dependencies: gates,
        project: sign => sign.type === "method-sign" ? { left: gates[sign.synsem.head.dose!.value! - 10] } : undefined,
        unmet(root, visit) {
          checks++;
          if (root.score <= n) visit(gates[root.score - 1]);
        }
      })
    }, true);
    expect(result.best?.score).toBe(n + 1);
    expect(visits).toBe(n);
    expect(checks).toBe(n + 1);
    expect(classified).toBe(seeds.length + n);
    expect(compared).toBe(observed ? n * (n + 1) / 2 : 0);
  }
});

it.each(["neutral", "override", "withdraw", "activated", "incumbent", "arrival"])(
  "checks the owner comparison before extending a native prefix (%s)", mode => {
    const tokens = tokenize("alpha beta gamma delta");
    const context = { tokens, released: false };
    type Rule = HpsgPhraseRule<typeof context>;
    type RootOrder = (ctx: typeof context, a: HpsgSign, b: HpsgSign) => number;
    const seed = (type: HpsgSign["type"], start: number, end: number, value: number, score = 1) =>
      lexicalSign({ type, tokens: tokens.slice(start, end), score, rule: "seed",
        synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
    const weak = seed("clause-sign", 0, 4, 1);
    const strong = seed("clause-sign", 0, 4, 2, 2);
    const rival = seed("clause-sign", 0, 4, 3, mode === "withdraw" ? 1 : 3);
    const left = seed("method-sign", 0, 2, 4);
    const seeds = [weak, strong, left, seed("dose-sign", 2, 4, 5)];
    const order: RootOrder = (ctx, a, b) => {
      if (mode === "neutral" || !ctx.released && mode !== "withdraw") return 0;
      if (mode === "arrival") return Number(b === rival) - Number(a === rival);
      return Number(a === weak) - Number(b === weak);
    };
    const gate = {};
    const join: Rule = {
      admission: "join", id: "test.join", left: "method-sign", right: "dose-sign",
      daughterPorts: () => nativeDaughterPorts(),
      daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
      combine() {
        context.released = true;
        if (mode === "withdraw") closure.compareOwnedRoots = undefined;
        if (mode === "override") closure.compareOwnedRoots = order;
        return rival;
      }
    };
    const staged: Rule = {
      admission: "exhaustive", id: "test.restricted",
      restricted: {
        nativeConstraintEdges: () => true, stableDaughters: () => true,
        ranking: { memberFeatures: () => 5, memberCount: () => 2, scoreIncrement: 0, evidenceIncrement: 0 },
        classify: () => undefined,
        daughterRoles: () => ({ left: 0, right: 0 }), compose: () => undefined
      },
      combine: () => undefined
    };
    const paired = mode === "override" || mode === "withdraw" ? () => 0 : order;
    const visits: HpsgSign[] = [];
    const closure: HpsgLexicalClosure<typeof context> = {
      rule: join, apply() {},
      compareOwnedRoots: mode === "withdraw" ? order : paired,
      neutralOwnedRoots: {
        compare: paired,
        current: ctx => mode !== "activated" || !ctx.released,
        admits: root => !(mode === "incumbent" && root === weak || mode === "arrival" && root === rival)
      },
      daughterFactors: () => ({
        dependencies: [gate],
        project: sign => sign === left ? { left: gate } : undefined,
        unmet(root, visit) {
          visits.push(root);
          if (!context.released) visit(gate);
        }
      })
    };
    const result = parseHpsgChart(context, {
      lexicalRules: [{ id: "test.seed", type: "word-sign", match: (_, i) => seeds.filter(s => s.span.start === i) }],
      phraseRules: [join, staged]
    }, { bestOnly: true }, closure, true);
    const expected = mode === "neutral" ? rival : mode === "withdraw" || mode === "arrival" ? strong : weak;
    expect(visits).toEqual([mode === "withdraw" ? weak : strong, expected]);
    expect(result.best).toBe(expected);
  }
);
