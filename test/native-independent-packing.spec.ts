import "../src/index";
import { expect, it } from "vitest";
import { NativePacking, NativePortIndex, equalSynsemMeaning, nativeDaughterPorts } from "../src/hpsg/native-relation-admission";
import { independentActionPayload, unificationDaughterPorts, type IndependentActionSource } from "../src/hpsg/unification";
import { independentActionConstraint } from "../src/hpsg/guarded-directive-domains";
import { UNIFY_ADJACENT } from "../src/hpsg/clause-parser";
import { JoinedVector } from "../src/hpsg/source-history";
import { nativeIndependentOwnerReadings } from "./helpers/native-independent-owner";

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new TypeError("Missing original native source");
  return value;
}

const vectors = ["tokens", "coverage", "actions", "instructions", "events", "directives", "coordinations"] as const;
function unforced(source: IndependentActionSource) {
  expect(source.sign).toBeUndefined();
  for (const field of vectors) {
    const vector = source[field];
    if (vector instanceof JoinedVector) expect(vector.values, field).toBeUndefined();
  }
}

it("uses the same exact packing and port namespace for retained sources and actual native mothers", () => {
  const fixture = nativeIndependentOwnerReadings();
  const factory = independentActionPayload(fixture.context.deps, independentActionConstraint);
  const production = required(UNIFY_ADJACENT.restricted);
  const packing = new NativePacking(), ports = new NativePortIndex();
  const directPorts = nativeDaughterPorts();
  const reverseDirectPorts = nativeDaughterPorts();
  // Direct callers may omit the canonical inventory. Observe the same actual
  // token objects through the nominal-token path as well as the canonical one.
  const portPairs = [fixture.context.deps, { ...fixture.context.deps, sourceTokens: undefined }]
    .map(deps => ({
      daughterPorts: unificationDaughterPorts(deps, false),
      reverseDaughterPorts: unificationDaughterPorts(deps, false)
    }));
  const roots: IndependentActionSource[] = [];
  for (const arm of fixture.arms) {
    let left = required(factory.native(arm.steps[0].left));
    for (const step of arm.steps) {
      const right = required(factory.native(step.right));
      const active = required(production.compose(fixture.context, left.producing, right.producing,
        left.span.start, right.span.start, right.span.end));
      const source = factory.compose(active, left, right, left.span.start, right.span.start, right.span.end);
      const actual = step.mother;
      expect(packing.hash(source)).toBe(packing.hash(actual.synsem));
      expect(equalSynsemMeaning(source, actual.synsem)).toBe(true);
      expect(equalSynsemMeaning(actual.synsem, source)).toBe(true);
      expect(packing.packingHash(source)).toBe(packing.packingHash(actual.synsem));
      expect(packing.equal(actual.synsem, source)).toBe(true);
      expect(packing.equal(source, actual.synsem)).toBe(true);
      expect(packing.signSource(source)).toBe(packing.signSource(actual));
      expect(packing.sameTraits(actual, source.type, source)).toBe(true);
      expect(packing.sameTraits(source, actual.type, actual)).toBe(true);
      expect(packing.typedHash(source.type, source, packing.packingHash(source)))
        .toBe(packing.typedHash(actual.type, actual, packing.packingHash(actual.synsem)));
      expect(ports.intern([{ kind: "synsem", synsem: source }]))
        .toBe(ports.intern([{ kind: "synsem", synsem: actual.synsem }]));
      const directSourceLeft = directPorts.source!(source, true);
      unforced(source);
      const directActualLeft = directPorts.left(actual);
      unforced(source);
      expect(directSourceLeft).toBe(directActualLeft);
      for (const { daughterPorts } of portPairs) {
        const sourceLeft = daughterPorts.source!(source, true);
        unforced(source);
        const actualLeft = daughterPorts.left(actual);
        unforced(source);
        expect(sourceLeft).toBe(actualLeft);
        const sourceRight = daughterPorts.source!(source, false);
        unforced(source);
        const actualRight = daughterPorts.right(actual);
        unforced(source);
        expect(sourceRight).toBe(actualRight);
      }
      const reverseDirectActual = reverseDirectPorts.left(actual);
      unforced(source);
      const reverseDirectSource = reverseDirectPorts.source!(source, true);
      unforced(source);
      expect(reverseDirectSource).toBe(reverseDirectActual);
      for (const { reverseDaughterPorts } of portPairs) {
        const reverseActual = reverseDaughterPorts.left(actual);
        unforced(source);
        const reverseSource = reverseDaughterPorts.source!(source, true);
        unforced(source);
        expect(reverseSource).toBe(reverseActual);
      }
      left = source;
    }
    roots.push(left);
  }
  // The two native roots share their control state but select different Site owners.
  expect(packing.equal(roots[0], roots[1]))
    .toBe(packing.equal(fixture.arms[0].root.synsem, fixture.arms[1].root.synsem));
  expect(packing.equal(roots[0], roots[1])).toBe(false);
  for (const root of roots) unforced(root);
});
