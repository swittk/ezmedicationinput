import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { DaughterDemand } from "../src/hpsg/daughter-demand";
import { nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import { lexicalSign, type HpsgSign, type HpsgPhraseRule } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

const tokens = tokenize("alpha beta gamma delta");
const context = { tokens };
type Rule = HpsgPhraseRule<typeof context>;
function seed(type: HpsgSign["type"], start: number, end: number, value: number, score = 1) {
  return lexicalSign({ type, tokens: tokens.slice(start, end), score, rule: "seed",
    synsem: { head: { dose: { value } }, valence: {}, cont: {} } });
}

it("reads a dormant signed cut once per leaf across successive ranked releases", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const left = Array.from({ length: n }, (_, i) => seed("method-sign", 0, 2, i + 1));
    const sites = Array.from({ length: n }, (_, i) => seed("site-sign", 1, 3, i + 1));
    const right = seed("dose-sign", 2, 4, 2), weak = seed("clause-sign", 0, 4, 1);
    const rows = [[weak, ...left], sites, [right], []];
    let reads = 0, visits = 0, checks = 0;
    const join: Rule = {
      admission: "join", id: "test.join", left: "method-sign", right: "dose-sign",
      daughterPorts: () => nativeDaughterPorts(),
      daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
      combine(_, head) {
        visits++;
        const next = head.synsem.head.dose!.value! + 1;
        return seed("clause-sign", 0, 4, next, next);
      }
    };
    const staged: Rule = {
      admission: "exhaustive", id: "test.restricted",
      restricted: {
        nativeConstraintEdges: () => true, stableDaughters: () => true,
        ranking: { memberFeatures: () => 5, memberCount: () => 2, scoreIncrement: 0, evidenceIncrement: 0 },
        classify(_, sign) {
          expect(sign.type).not.toBe("site-sign");
          return undefined;
        },
        daughterRoles: () => ({ left: 0, right: 0 }), compose: () => undefined
      },
      combine: () => undefined
    };
    const gates = left.map(() => ({})), inactive = {};
    const lexical: (object | undefined)[] = [];
    Object.defineProperty(lexical, 1, { get() { reads++; return inactive; } });
    lexical[3] = inactive;
    const result = parseHpsgChart(context, {
      lexicalRules: [{ id: "test.seed", type: "word-sign", match: (_, i) => rows[i] }],
      phraseRules: [join, staged]
    }, { bestOnly: true }, {
      rule: join, apply() {},
      daughterFactors: () => ({
        dependencies: [...gates, inactive], lexical,
        project: sign => sign.type === "method-sign" ? { left: gates[sign.synsem.head.dose!.value! - 1] } : undefined,
        unmet(root, visit) {
          checks++;
          if (root.score <= n) visit(gates[root.score - 1]);
        }
      })
    }, true);
    expect(result.best?.score).toBe(n + 1);
    expect(visits).toBe(n);
    expect(checks).toBe(n + 1);
    expect(reads).toBeLessThanOrEqual(n);
  }
});

it("transfers a two-ended cut without transferring independent domain exclusions", () => {
  const a = {}, b = {}, other = {};
  const lexical = [undefined, a, undefined, b];
  const demand = new DaughterDemand({ lexical, project: () => undefined });
  const first = seed("site-sign", 1, 3, 1), second = seed("site-sign", 1, 3, 1, 2);
  const third = seed("site-sign", 1, 3, 1, 3), peer = seed("site-sign", 1, 3, 2);
  const signs = [first], prior = new Set([second]);
  const blocked = () => demand.defer(signs, prior);
  const drain = () => demand.drain(() => { throw new Error("No pair is pending"); });
  expect(blocked()?.has(first)).toBe(true);
  demand.support(a, a);
  expect(drain()).toBe(false);
  demand.replaceLeaf(first, second);
  signs[0] = second;
  signs.push(peer);
  expect(blocked()?.has(first)).toBe(false);
  expect(blocked()?.has(peer)).toBe(true);
  demand.support(b, b);
  expect(drain()).toBe(true);
  expect(drain()).toBe(false);
  expect(blocked()).toBe(prior);
  demand.replaceLeaf(second, third);
  signs[0] = third;
  expect(blocked()?.has(third)).toBe(false);
  demand.support(a, other);
  demand.withdraw(a, a);
  expect(blocked()).toBe(prior);
  demand.withdraw(a, other);
  expect(blocked()?.has(second)).toBe(true);
  expect(blocked()?.has(peer)).toBe(true);
  expect(blocked()?.has(third)).toBe(true);
  demand.support(a, a);
  expect(drain()).toBe(true);
  expect(blocked()).toBe(prior);
  expect(demand.defer(signs)).toBeUndefined();
});
