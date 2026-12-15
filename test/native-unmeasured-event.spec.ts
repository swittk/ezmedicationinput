import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["Take 30 minutes before meals", "offset", 30],
  ["Take before meals at least half an hour", "offsetMin", 30]
] as const)("keeps the selected verb and timing without inventing an Amount: %s", (text, field, value) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].method?.text).toBe("Take");
    expect(members[0].amounts ?? []).toEqual([]);
    expect(members[0].schedule?.recurrence).toMatchObject({ anchors: ["AC"], [field]: value });
  }
});
