import { expect, test } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";
test.each([
  "Take 1 tablet daily; do not crush or chew.",
  "Take 1 tablet daily. Do not crush or chew.",
])("keeps the complete signed adjunct on its dose: %s", text => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
    expect(rows[0].syntax?.instructionGraph?.actions.map(a => [a.predicate.lemma, a.polarity]))
      .toEqual([["crush", "negate"], ["chew", "negate"]]);
  }
});
