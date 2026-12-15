import { expect, it } from "vitest";
import { parseSig, importCanonicalCourse } from "../src";

it("does not turn a coordinated Event offset into a separate Duration", () => {
  const source = "Take 1 tablet before breakfast and dinner 30 minutes twice daily";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence).toMatchObject({
      anchors: ["ACM", "ACV"], offset: 30, frequency: 2, period: 1, periodUnit: "d"
    });
    expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
  }
});
