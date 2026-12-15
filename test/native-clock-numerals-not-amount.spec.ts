import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["Take 8 pm.", "20:00:00"],
  ["Take 8 am.", "08:00:00"],
  ["Take 8 p.m.", "20:00:00"]
])("keeps a standalone Clock from inventing an Amount: %s", (source, clock) => {
  const parsed = parseSig(source, { locale: "en" });
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
    expect(members.flatMap(member => member.schedule?.recurrence?.clocks ?? [])).toEqual([clock]);
  }
});
