import { expect, it } from "vitest";
import { HpsgTypeSystem, canonicalFeatureStructure, equalFeatureGraphs, featureAtom, featureNode,
  unifyFeatureStructures, type HpsgFeatureNode } from "../src/hpsg/type-system";
import { parseHpsgChart } from "../src/hpsg/chart";
import { emptySynsem, lexicalSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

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
