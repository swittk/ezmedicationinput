import { expect, it, vi } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const calls = vi.hoisted(() => [] as { scopes: number; roots: number; joins: number }[]);
vi.mock("../src/hpsg/closed-native-product", async load => {
  const native = await load<typeof import("../src/hpsg/closed-native-product")>();
  const run: typeof native.completeClosedNativeProduct =
    (scopes, inventory, compatible, unique, link, reduce, alternatives) => {
      if (!alternatives) return native.completeClosedNativeProduct(scopes, inventory, compatible, unique, link, reduce);
      let joins = 0;
      return native.completeClosedNativeProduct(scopes, inventory, compatible, unique, (...args) => {
        joins++;
        return link(...args);
      }, reduce, { ...alternatives, publish(roots) {
        calls.push({ scopes: scopes.length, roots: roots.length, joins });
        alternatives.publish(roots);
      } });
    };
  return { ...native, completeClosedNativeProduct: run };
});

it("does not rebuild fixed sentence intervals for each unresolved local reading", () => {
  const sentences: string[] = ["Rinse the mouth with clean water; then rinse the mouth with saline if pain."];
  for (let i = 0; i < 16; i++) sentences.push("Take " + (i % 3 + 1) + " tablets daily.");
  const result = parseSig(sentences.join(" "));
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(17);
    expect(rows[0].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["rinse", "rinse"]);
    for (let i = 1; i < rows.length; i++) expect(rows[i].amounts?.[0]?.quantity?.value).toBe((i - 1) % 3 + 1);
  }
  const resultFold = calls.find(item => item.scopes === sentences.length);
  expect(resultFold).toBeDefined();
  const { scopes, roots, joins } = resultFold!;
  expect(roots).toBeGreaterThan(1);
  // Each fixed internal interval requires at most two registered joins. Each
  // other reading can affect only one interval per level of the ordered tree.
  // Include a terminal marker check per choice.
  expect(joins).toBeLessThanOrEqual(2 * (scopes - 1) + 2 * (roots - 1) * Math.ceil(Math.log2(scopes)) + roots);
});

it("keeps both original regimens when an independent signed instruction receives their common local scope", () => {
  const course = parseSig("Take 6 tablets at 06:00. At 08:00, do not crush or chew. " +
    "Take 1 tablet at 20:00 and take 2 tablets at 21:00 or take 3 tablets at 22:00. Take 7 tablets at noon.");
  expect(course.meta.leftoverText).toBeUndefined();
  // This registered shared fold must expose both true clinical readings
  // before normal final ranking, not pick an arbitrary association to seal.
  expect(calls.find(item => item.scopes === 4 && item.roots === 2)).toBeDefined();
});
