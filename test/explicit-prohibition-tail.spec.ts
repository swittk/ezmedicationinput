import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src/index";

describe("a shared prohibition followed by an explicit prohibition", () => {
  it.each(["", " before breakfast"])("closes the bare middle member without borrowing the final Activity: %s", time => {
    const result = parseSig("Take 1 tablet daily; do not eat" + time + ", drink, or do not lie down after taking");
    for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
        ["eat-food", "negate"], ["drink", "negate"], ["lie-down", "negate"]
      ]);
      expect(actions[0].args.map(a => a.normalized)).toEqual(time ? ["CM"] : []);
      expect(actions[1].args).toEqual([]);
      expect(actions[2].args).toMatchObject([{ role: "activity", normalized: "taking medication" }]);
      expect(actions[2].args[0].relation ?? actions[2].relation).toBe("after");
    }
  });

  it.each([["", "do not "], [" before breakfast", "do not "]])("keeps the final Activity on its own directive: %s, %s", (time, prefix) => {
    const result = parseSig("Take 1 tablet daily; do not eat" + time + ", " + prefix + "drink, or do not lie down after taking");
    for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions.map(a => [a.predicate.lemma, a.polarity])).toEqual([
        ["eat-food", "negate"], ["drink", "negate"], ["lie-down", "negate"]
      ]);
      expect(actions[0].args.map(a => a.normalized)).toEqual(time ? ["CM"] : []);
      expect(actions[1].args).toEqual([]);
      expect(actions[2].args).toMatchObject([{ role: "activity", normalized: "taking medication" }]);
      expect(actions[2].args[0].relation ?? actions[2].relation).toBe("after");
    }
  });
});
