import { describe, expect, it } from "vitest";
import { AdviceRelation, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
const views = (source: string) => {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]
    .map(v => JSON.parse(JSON.stringify(v)));
};
const actions = (v: ReturnType<typeof views>[number]) => importCanonicalCourse(v).stages.flatMap(s =>
  s.administrations.flatMap(r => r.syntax?.instructionGraph?.actions ?? []));

describe("original signed Event followed by an independent finite command", () => {
  for (const relation of [AdviceRelation.Without, AdviceRelation.Before, AdviceRelation.After] as const) {
    for (const boundary of [". ", "; ", ", then "] as const) {
      it(`preserves the selected ${relation} Activity across ${JSON.stringify(boundary)}`, () => {
        const source = `Do not take ${relation} eating${boundary}drink water`;
        for (const v of views(source)) {
          const [warning, following] = actions(v);
          expect(actions(v).map(a => a.predicate.lemma)).toEqual(["take", "drink"]);
          expect(warning.polarity).toBe("negate");
          expect(warning.args).toEqual([expect.objectContaining({ role: "activity", relation, text: "eating" })]);
          expect(following.polarity).toBeUndefined();
          expect(following.args).toEqual([expect.objectContaining({ role: "substance", text: "water" })]);
          expect(warning.span.end).toBeLessThan(following.span.start);
          expect(nextDueDosesDetailed(v, query)).toEqual([]);
        }
      });
    }
  }
  it("does not turn a subordinate nonfinite conjunction into a positive command", () => {
    for (const v of views("Do not take without eating and drinking water")) {
      const [warning] = actions(v);
      expect(actions(v).map(a => a.predicate.lemma)).toEqual(["take"]);
      expect(warning.polarity).toBe("negate");
      expect(warning.args).toEqual([expect.objectContaining({ role: "activity", relation: "without", text: "eating and drinking water" })]);
      expect(nextDueDosesDetailed(v, query)).toEqual([]);
    }
  });
  it("keeps the original Thai Activity when the independently authored command changes language", () => {
    for (const v of views("ห้ามรับประทานโดยไม่กินอาหาร; drink water")) {
      const [warning, following] = actions(v);
      expect(warning.args).toEqual([expect.objectContaining({ role: "activity", relation: "without", text: "กินอาหาร" })]);
      expect(warning.polarity).toBe("negate");
      expect(following.predicate.lemma).toBe("drink");
      expect(following.polarity).toBeUndefined();
      expect(nextDueDosesDetailed(v, query)).toEqual([]);
    }
  });
});
