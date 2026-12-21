import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src/index";

describe("a comma-listed dose after a completed administration technique", () => {
  it.each([
    "1 tab bid, swallow whole, 2 tab daily",
    "1 tab bid, swallow whole, 2 tab at bedtime",
    "1 tab bid, swallow whole, and 2 tab daily"
  ])("keeps the first dose and reports the later one: %s", input => {
    const result = parseSig(input);
    expect(result.meta.canonical.course?.instruction).toBe(input);
    expect(result.meta.leftoverText).toBe(input.slice("1 tab bid, swallow whole".length));
    for (const form of [
      result.meta.canonical.course!,
      result.fhir,
      result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course)
    ]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
      const doses = course.stages.flatMap(stage => stage.administrations);
      expect(doses).toHaveLength(1);
      expect(doses[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(doses[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(doses[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "swallow" } }]);
    }
  });
});
