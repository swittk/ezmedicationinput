import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src/index";

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  return [p.meta.canonical.course!, p.fhir, p.fhirNext].map(value => {
    const wire = JSON.parse(JSON.stringify(value));
    const c = importCanonicalCourse(wire);
    expect(c.stages).toHaveLength(1);
    const members = c.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].choice).toBeUndefined();
    const graph = members[0].syntax!.instructionGraph!;
    const label = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
    return { graph, label };
  });
}

describe("prohibitions before guarded coordinated actions", () => {
  it("keeps the leading directive and trailing exception on all three actual heads", () => {
    const source = "Do not rinse the eye or wash the face or wash your hands unless told otherwise.";
    for (const { graph, label } of views(source)) {
      expect(graph.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
        ["rinse", "negate"], ["wash", "negate"], ["wash", "negate"]
      ]);
      expect(graph.relations?.map(r => [r.kind, r.toActionIndex, r.text])).toEqual([
        ["unless", 0, "unless told otherwise"],
        ["unless", 1, "unless told otherwise"],
        ["unless", 2, "unless told otherwise"]
      ]);
      expect(label).toBe("Do not rinse the eye unless told otherwise; do not wash the face unless told otherwise; do not wash your hands unless told otherwise.");
    }
  });

  it("keeps the separate guarded command affirmative after a complete prohibition", () => {
    const source = "Do not rinse the eye. Wash the face unless told otherwise.";
    for (const { graph, label } of views(source)) {
      expect(graph.actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
        ["rinse", "negate"], ["wash", undefined]
      ]);
      expect(graph.relations?.map(r => [r.kind, r.toActionIndex])).toEqual([["unless", 1]]);
      expect(label).toBe("Do not rinse the eye; wash the face unless told otherwise.");
    }
  });
});
