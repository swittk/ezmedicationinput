import { expect, it } from "vitest";
import { HpsgTypeSystem, canonicalFeatureStructure, equalFeatureGraphs, featureAtom, featureNode,
  unifyFeatureStructures, type HpsgFeatureNode } from "../src/hpsg/type-system";
import { parseHpsgChart } from "../src/hpsg/chart";
import { emptySynsem, lexicalSign, type HpsgActiveConstraint, type HpsgPhraseRule, type HpsgSign, type HpsgGrammar } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";
import { constraintForest } from "../src/hpsg/constraint-forest";
import type { SignAgendaOrder } from "../src/hpsg/agenda-order";

const types = new HpsgTypeSystem([
  { name: "top" }, { name: "string", parents: ["top"] },
  { name: "site", parents: ["top"] },
  { name: "left-site", parents: ["site"] }, { name: "right-site", parents: ["site"] },
  { name: "port", parents: ["top"], features: { OWNER: { valueType: "string" }, SITE: { valueType: "site" } } },
  { name: "program", parents: ["top"], features: {
    FIRST: { valueType: "port" }, SECOND: { valueType: "port" }, CONNECTOR: { valueType: "string" }
  } },
]);

function program(first: HpsgFeatureNode, second: HpsgFeatureNode, firstOwner = "0:6") {
  return featureNode("program", {
    FIRST: featureNode("port", { OWNER: featureAtom(firstOwner), SITE: first }),
    SECOND: featureNode("port", { OWNER: featureAtom("12:18"), SITE: second }),
    CONNECTOR: featureAtom("7:11"),
  });
}

function unconstrained(shared: boolean) {
  const first = featureNode("site");
  return program(first, shared ? first : featureNode("site"));
}

function late(second: "left-site" | "right-site") {
  return program(featureNode("left-site"), featureNode(second));
}

it("allows a late distinction only between independently owned Sites", () => {
  const independent = unconstrained(false), shared = unconstrained(true);
  expect(canonicalFeatureStructure(independent)).toEqual(canonicalFeatureStructure(unconstrained(false)));
  expect(canonicalFeatureStructure(independent)).not.toEqual(canonicalFeatureStructure(shared));
  expect(canonicalFeatureStructure(independent)).not.toEqual(
    canonicalFeatureStructure(program(featureNode("site"), featureNode("site"), "1:6")));
  expect(unifyFeatureStructures(shared, late("right-site"), types).value).toBeUndefined();
  expect(unifyFeatureStructures(late("right-site"), shared, types).value).toBeUndefined();
  expect(unifyFeatureStructures(independent, late("right-site"), types).value).toBeDefined();
  for (const value of [independent, shared]) {
    const unified = unifyFeatureStructures(value, late("left-site"), types).value as HpsgFeatureNode;
    expect(unified).toBeDefined();
    const first = unified.features.FIRST as HpsgFeatureNode, second = unified.features.SECOND as HpsgFeatureNode;
    expect([first.features.OWNER, second.features.OWNER, unified.features.CONNECTOR]).toEqual(
      [featureAtom("0:6"), featureAtom("12:18"), featureAtom("7:11")]);
    expect(first.features.SITE.type).toBe("left-site");
    expect(second.features.SITE.type).toBe("left-site");
    expect(first.features.SITE === second.features.SITE).toBe(value === shared);
  }
});

it("keeps a live independently bound constituent when a declared later rule observes the formal Site graph", () => {
  const tokens = tokenize("wash then left");
  const unit = lexicalSign({ type: "instruction-sign", rule: "test.late-site", tokens: tokens.slice(2), synsem: emptySynsem() });
  const sign = (shared: boolean, score: number) => ({
    ...lexicalSign({ type: "procedure-sequence-phrase", rule: "test.program", tokens: tokens.slice(0, 2), synsem: emptySynsem(), score }),
    fs: unconstrained(shared),
  });
  const shared = sign(true, 10), independent = sign(false, 8), alphaRenamed = sign(false, 9);
  const visited: number[] = [];
  const result = parseHpsgChart({ tokens }, {
    observedFeatureStructure: sign => sign.fs,
    lexicalRules: [{ id: "test.inputs", type: "instruction-sign",
      match: (_, i) => i === 0 ? [shared, independent, alphaRenamed] : i === 2 ? [unit] : [] }],
    phraseRules: [{
      admission: "exhaustive" as const,
      id: "test.bind-sites", left: "procedure-sequence-phrase", right: "instruction-sign",
      combine(_, left, right) {
        visited.push(left.score);
        const bound = unifyFeatureStructures(left.fs, late("right-site"), types).value;
        if (!bound || bound.kind !== "node") return undefined;
        return { ...lexicalSign({ type: "phrase-sign", rule: "test.bind-sites",
          tokens: left.tokens.concat(right.tokens), synsem: emptySynsem(), score: 100 }), fs: bound };
      }
    }]
  });
  const complete = result.signs.filter(s => s.span.start === 0 && s.span.end === tokens.length);
  expect(visited).toEqual([10, 9]);
  expect(complete).toHaveLength(1);
  expect(canonicalFeatureStructure(complete[0].fs)).toEqual(
    canonicalFeatureStructure(unifyFeatureStructures(independent.fs, late("right-site"), types).value!));
});

it("does not erase concrete leaf sharing in a declared projection", () => {
  const node = featureAtom("site");
  const shared = featureNode("pair", { LEFT: node, RIGHT: node });
  const separate = featureNode("pair", { LEFT: featureAtom("site"), RIGHT: featureAtom("site") });
  expect(equalFeatureGraphs(shared, separate)).toBe(false);
  const renamed = featureAtom("site");
  expect(equalFeatureGraphs(shared, featureNode("pair", { RIGHT: renamed, LEFT: renamed }))).toBe(true);
});


it.each([[false, false], [true, false], [false, true], [true, true]])(
  "retains observed constructed Site bindings through a late reader (early proposal %s, chart %s)", (early, chart) => {
  const tokens = tokenize("wash then left");
  const prefix = lexicalSign({ type: "instruction-sign", rule: "test.start", tokens: tokens.slice(0, 1), synsem: emptySynsem() });
  const suffix = lexicalSign({ type: "instruction-sign", rule: "test.end", tokens: tokens.slice(2), synsem: emptySynsem() });
  const leaf = (shared: boolean, score: number) => ({
    ...lexicalSign({ type: "instruction-sign", rule: "test.site-program", tokens: tokens.slice(1, 2), synsem: emptySynsem(), score }),
    fs: unconstrained(shared),
  });
  const native = [prefix, leaf(true, 10), leaf(false, 8), leaf(false, 9), suffix];
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  for (let index = 0; index < native.length; index++) {
    const order = { kind: "lexical" as const, index };
    orders.set(native[index], { created: order, first: order });
  }
  interface Active extends HpsgActiveConstraint { program?: HpsgFeatureNode }
  const active = (program: HpsgFeatureNode): Active => ({ key: JSON.stringify(canonicalFeatureStructure(program)), program });
  const rule: HpsgPhraseRule<{ tokens: typeof tokens }> = {
    admission: "exhaustive", id: "test.construct-and-bind-sites",
    restricted: {
      nativeConstraintEdges: () => true,
      classify: (_context, sign) => sign.span.start === 1 ? active(sign.fs) : { key: sign === prefix ? "prefix" : "suffix" },
      daughterRoles: (value: Active) => value.key === "prefix" ? { left: 1, right: 0 } :
        value.key === "suffix" ? { left: 0, right: 2 } : value.program ? { left: 2, right: 1 } : { left: 0, right: 0 },
      // Only the left constructed Site pair can continue to the suffix.
      constructedRoles: (_context, _producer, value: Active | undefined, end) =>
        (!value || value.program) && (end === undefined || end === 2) ? { left: 2, right: 0 } : { left: 0, right: 0 },
      compose(_context, a: Active, b: Active, start, split, end) {
        if (start === 0 && split === 1 && end === 2 && a.key === "prefix" && b.program) return b;
        if (start === 0 && split === 2 && end === 3 && a.program && b.key === "suffix") {
          const bound = unifyFeatureStructures(a.program, late("right-site"), types).value;
          if (bound?.kind === "node") return active(bound);
        }
      }
    },
    combine(_context, left, right, accept) {
      let fs: HpsgFeatureNode | undefined;
      let score: number;
      if (left === prefix && right.span.start === 1) { fs = right.fs; score = right.score; }
      else if (left.span.start === 0 && left.span.end === 2 && right === suffix) {
        const bound = unifyFeatureStructures(left.fs, late("right-site"), types).value;
        if (bound?.kind !== "node") return;
        fs = bound; score = 100;
      } else return;
      const synsem = emptySynsem();
      if (early && accept && !accept("phrase-sign", left.span.start, right.span.end, synsem,
          right.span.end - left.span.start, score, 1, undefined, undefined, {})) return;
      return { ...lexicalSign({ type: "phrase-sign", rule: "test.construct-and-bind-sites",
        tokens: left.tokens.concat(right.tokens), synsem, score }), fs };
    }
  };
  const context = { tokens };
  const grammar: HpsgGrammar<typeof context> = { phraseRules: [rule], observedFeatureStructure: sign => sign.fs,
    lexicalRules: [{ id: "test.observed-forest", type: "instruction-sign",
      match: (_context, index) => native.filter(sign => sign.span.start === index) }] };
  let output: HpsgSign[];
  if (chart) output = parseHpsgChart(context, grammar).signs;
  else {
    const forest = constraintForest(context, grammar, new Set([rule]), native, tokens.length,
      (_type, _synsem, _consumed, score, _evidence, prior) => score - prior.score, orders);
    forest.all();
    output = forest.output;
  }
  const partial = output.filter(sign => sign.span.start === 0 && sign.span.end === 2);
  expect(partial.map(sign => sign.score).sort((a, b) => a - b)).toEqual([9, 10]);
  const complete = output.filter(sign => sign.span.start === 0 && sign.span.end === 3);
  expect(complete).toHaveLength(1);
  expect(canonicalFeatureStructure(complete[0].fs)).toEqual(
    canonicalFeatureStructure(unifyFeatureStructures(unconstrained(false), late("right-site"), types).value!));
});
