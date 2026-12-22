import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { constraintForest, type ForestDeductions } from "../src/hpsg/constraint-forest";
import { DaughterDemand } from "../src/hpsg/daughter-demand";
import { fixedRankFeatures, signedDaughterPorts } from "./helpers/signed-daughter-ports";
import { lexicalSign, type HpsgPhraseRule, type HpsgSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

const tokens = tokenize("alpha beta gamma delta");
const context = { tokens };
type Rule = HpsgPhraseRule<typeof context>;
function seed(type: HpsgSign["type"], start: number, end: number, value: number, score = 1, open = false) {
  return lexicalSign({ type, tokens: tokens.slice(start, end), score, rule: "seed",
    synsem: { head: { dose: { value } }, valence: {}, cont: open ?
      { coordinationMarker: { coordination: "conjunction", sourceRange: { start: 0, end: 5 } } } : {} } });
}

function family(observe: (sign: HpsgSign) => void, features = fixedRankFeatures): Rule {
  return {
    admission: "exhaustive", id: "test.staged",
    restricted: {
      nativeConstraintEdges: () => true, stableDaughters: () => true,
      ranking: { memberFeatures: features, memberCount: () => 2, scoreIncrement: 0, evidenceIncrement: 0 },
      classify(_, sign) { observe(sign); return undefined; },
      daughterRoles: () => ({ left: 0, right: 0 }), compose: () => undefined
    },
    combine: () => undefined
  };
}

it("keeps independent leaves classified once across releases behind a dormant cut", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const left = Array.from({ length: n }, (_, i) => seed("method-sign", 0, 2, i + 1));
    const visible = Array.from({ length: n }, (_, i) => seed("word-sign", 0, 2, i + 1));
    const right = seed("dose-sign", 2, 4, 2), weak = seed("clause-sign", 0, 4, 1);
    const blocked = seed("site-sign", 1, 3, 1);
    const rows = [[weak, ...left, ...visible], [blocked], [right], []];
    let attemptedDeductions = 0;
    const join: Rule = {
      admission: "join", id: "test.join", left: "method-sign", right: "dose-sign",
      daughterPorts: signedDaughterPorts,
      daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
      combine(_, head) {
        attemptedDeductions++;
        const next = head.synsem.head.dose!.value! + 1;
        return seed("clause-sign", 0, 4, next, next);
      }
    };
    const staged = family(sign => {
      expect(sign).not.toBe(blocked);
    });
    const gates = left.map(() => ({})), cut = {};
    const result = parseHpsgChart(context, {
      lexicalRules: [{ id: "test.seed", type: "word-sign", match: (_, i) => rows[i] }],
      phraseRules: [join, staged]
    }, { bestOnly: true }, {
      rule: join, apply() {},
      daughterFactors: () => ({
        dependencies: [...gates, cut], lexical: [undefined, cut],
        project: sign => sign.type === "method-sign" ? { left: gates[sign.synsem.head.dose!.value! - 1] } : undefined,
        unmet(root, visit) {
          if (root.score <= n) visit(gates[root.score - 1]);
        }
      })
    }, true);
    expect(result.best?.score).toBe(n + 1);
    expect(attemptedDeductions).toBeLessThanOrEqual(2 * n);
  }
});

it("invalidates retained inventory only on a changed cut or rank and keeps prior exclusions live", () => {
  const a = {}, b = {}, other = {};
  const demand = new DaughterDemand({ lexical: [undefined, a, b], project: () => undefined });
  const head = seed("site-sign", 0, 1, 1), tail = seed("site-sign", 2, 4, 2);
  const signs = [head, tail], prior = new Set<HpsgSign>();
  let features = 5;
  const seen: HpsgSign[] = [];
  const rule = family(sign => seen.push(sign), () => features);
  const deductions: ForestDeductions<typeof context> = new Map();
  function read(exclusions?: ReadonlySet<HpsgSign>) {
    const deferred = demand.defer(signs, exclusions);
    const forest = constraintForest(context, { lexicalRules: [], phraseRules: [rule] }, new Set([rule]),
      signs, 4, () => 0, new WeakMap(), true, undefined, deferred, undefined, undefined, deductions);
    forest.selectComplete(() => {}, () => false);
    return { deferred, extend: forest.extendClosed };
  }
  const initial = read();
  const extra = seed("site-sign", 1, 3, 4);
  signs.push(extra);
  demand.defer(signs);
  expect(initial.extend!()).toBe(true);
  expect(seen).toEqual([]);
  demand.support(a, a);
  expect(initial.extend!()).toBe(false);
  const active = read();
  expect(seen).toEqual([head, extra]);
  demand.support(a, other);
  demand.withdraw(a, a);
  expect(active.extend!()).toBe(true);
  demand.withdraw(a, other);
  expect(active.extend!()).toBe(false);
  const blocked = read();
  signs[0] = seed("site-sign", 0, 1, 1, 2);
  demand.replaceLeaf(head, signs[0]);
  expect(blocked.extend!()).toBe(false);
  const ranked = read();
  features++;
  expect(ranked.extend!()).toBe(false);
  demand.support(a, a);
  const independent = read(prior);
  expect(independent.extend).toBeUndefined();
  expect(independent.deferred?.has(extra)).toBe(false);
  prior.add(extra);
  expect(independent.deferred?.has(extra)).toBe(true);
});

it.each(["activate", "open", "replace", "rerank"])("rechecks a changed chart behind a second cut (%s)", mode => {
  const gate = {}, blocked = {};
  const weak = seed("clause-sign", 0, 4, 1), other = seed("clause-sign", 0, 4, 2, 2);
  const left = seed("method-sign", 0, 2, 3), right = seed("dose-sign", 2, 4, 4);
  const active = seed("site-sign", 1, 2, 5), dormant = seed("site-sign", 2, 3, 6);
  const proposal = seed("clause-sign", 0, 4, mode === "replace" ? 1 : 7, 9, mode === "open");
  const rows = [[weak, left], [active], [right, dormant], []];
  if (mode === "rerank") rows[0].push(other);
  let released = false, activated = false;
  const join: Rule = {
    admission: "join", id: "test.release", left: "method-sign", right: "dose-sign",
    daughterPorts: signedDaughterPorts,
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine() { released = true; return proposal; }
  };
  const staged = family(sign => {
    expect(sign).not.toBe(dormant);
    if (sign === active) {
      expect(released).toBe(true);
      activated = true;
    }
  });
  const winners: HpsgSign[] = [];
  const result = parseHpsgChart(context, {
    lexicalRules: [{ id: "test.seed", type: "word-sign", match: (_, i) => rows[i] }],
    phraseRules: [join, staged]
  }, { bestOnly: true }, {
    rule: join, apply() {},
    compareOwnedRoots: mode === "rerank" ? (_, a, b) => released ? b.score - a.score : 0 : undefined,
    daughterFactors: () => ({
      dependencies: [gate, blocked], lexical: [undefined, mode === "activate" ? gate : blocked, undefined, blocked],
      project: sign => sign === left ? { left: gate } : undefined,
      unmet(root, visit) { winners.push(root); if (!released) visit(gate); }
    })
  }, true);
  const final = mode === "open" || mode === "rerank" ? weak : proposal;
  expect(result.best).toBe(final);
  expect(winners[0]).toBe(mode === "rerank" ? other : weak);
  expect(activated).toBe(mode === "activate");
});

it.each(["same", "changed", "unproved"])("checks the earlier rank when a blocked chart leaf is replaced (%s)", mode => {
  const gate = {}, cut = {};
  const root = seed("clause-sign", 0, 4, 1), visible = seed("word-sign", 0, 2, 1);
  const hidden = seed("site-sign", 1, 3, 1), preferred = seed("site-sign", 1, 3, 1, 2);
  const left = seed("method-sign", 1, 2, 1), right = seed("dose-sign", 2, 3, 1);
  const rows = [[root, visible], [hidden, left], [right], []];
  let promoted = false;
  const join: Rule = {
    admission: "join", id: "test.promote", left: "method-sign", right: "dose-sign",
    daughterPorts: signedDaughterPorts,
    daughterRelation: () => ({ left: () => 1, right: () => 1, admits: () => true }),
    combine() { promoted = true; return preferred; }
  };
  const observedBounds: (number | undefined)[] = [];
  let published: { sign: HpsgSign; bound: number } | undefined;
  const contribution = (sign: HpsgSign) => mode === "same" ? 1 : sign.score;
  const rule = family(() => {}), base = rule.restricted!;
  const staged: Rule = {
    ...rule, restricted: {
      ...base,
      ranking: {
        ...base.ranking!,
        memberFeatures(_, signs, retain) {
          const original = signs.find(sign => sign.type === "site-sign")!;
          const bound = 4 + contribution(original);
          if (mode !== "changed") {
            retain?.(from => !signs.slice(from).some(sign => sign.type === "site-sign"));
          } else {
            let selected = original;
            const source = {
              get bound() { return 4 + contribution(selected); },
              publish(previous: HpsgSign | undefined, next: HpsgSign | undefined) {
                if (previous === selected && next?.type === "site-sign") {
                  selected = next;
                  published = { sign: selected, bound: this.bound };
                }
              }
            };
            retain?.(() => source.bound === bound, source);
          }
          return bound;
        },
        sameMemberRankInput: mode === "unproved" ? undefined : (a, b) => contribution(a) === contribution(b)
      },
      classify(_, sign, _id, features) {
        expect(sign.type).not.toBe("site-sign");
        if (sign === visible) observedBounds.push(features);
        return undefined;
      }
    }
  };
  const run = () => parseHpsgChart(context, {
    lexicalRules: [{ id: "test.seed", type: "word-sign", match: (_, i) => rows[i] }],
    phraseRules: [join, staged]
  }, { bestOnly: true }, {
    rule: join, apply() {},
    daughterFactors: () => ({
      dependencies: [gate, cut], lexical: [undefined, cut],
      project: sign => sign === left ? { left: gate } : undefined,
      unmet(_, visit) { if (!promoted) visit(gate); }
    })
  }, true);
  if (mode === "unproved") {
    expect(run).toThrowError(/Missing original native rank replacement proof/u);
    expect(promoted).toBe(true);
    return;
  }
  expect(run().best).toBe(root);
  expect(promoted).toBe(true);
  expect(observedBounds[0]).toBe(5);
  if (mode === "changed") {
    expect(published?.sign).toBe(preferred);
    expect(published?.bound).toBe(6);
  } else {
    expect(observedBounds.every(bound => bound === 5)).toBe(true);
  }
});
