import { expect, test } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

test.each([2, 4, 8, 16])("preserves every separately ordered instruction at width %i", width => {
  const text = Array.from({ length: width }, (_, index) =>
    "Swish " + (index + 1) + " mL twice daily for 30 seconds then spit.").join(" ");
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(width);
    for (let index = 0; index < width; index++) {
      expect(members[index].amounts?.[0].quantity).toMatchObject({ value: index + 1, unit: "mL" });
      expect(members[index].syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["swish", "spit"]);
    }
  }
});
