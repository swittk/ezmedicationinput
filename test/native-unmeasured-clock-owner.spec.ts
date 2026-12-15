import { expect, it } from "vitest";
import { parseSig, importCanonicalCourse } from "../src";

it.each([
  ["Take 8 pm.", ["20:00:00"]],
  ["Take at 8 pm.", ["20:00:00"]],
  ["Take before 8 pm to 10 pm.", undefined]
] as const)("preserves the original Method without inventing an Amount or time: %s", (source, clocks) => {
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].method?.text).toBe("Take");
    expect(members[0].amounts ?? []).toEqual([]);
    expect(members[0].schedule?.recurrence?.clocks).toEqual(clocks);
    expect(members[0].schedule?.recurrence?.clockWindow).toBeUndefined();
  }
});
