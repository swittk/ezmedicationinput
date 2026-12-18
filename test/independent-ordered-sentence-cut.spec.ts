import { expect, test } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

test.each([2, 4, 8, 16])("preserves every separately ordered instruction at width %i", width => {
  const text = Array.from({ length: width }, (_, index) =>
    "Swish " + (index + 1) + " mL twice daily for 30 seconds then spit.").join(" ");
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(width);
    for (let index = 0; index < width; index++) {
      expect(members[index].amounts?.[0].quantity).toMatchObject({ value: index + 1, unit: "mL" });
      expect(members[index].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const actions = members[index].syntax?.instructionGraph?.actions;
      expect(actions?.map(action => action.predicate.lemma)).toEqual(["swish", "spit"]);
      const duration = actions?.[0].args.find(argument => argument.role === "duration");
      expect(duration?.quantity).toMatchObject({ value: 30, unit: "s" });
      expect(duration?.span && text.slice(duration.span.start, duration.span.end)).toBe("for 30 seconds");
    }
  }
});
