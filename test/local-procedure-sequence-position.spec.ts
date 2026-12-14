import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

function administrations(course: ReturnType<typeof importCanonicalCourse>) {
  const result: Array<(typeof course.stages)[number]["administrations"][number]> = [];
  for (const stage of course.stages)
    for (const administration of stage.administrations) result.push(administration);
  return result;
}

it("keeps a selected procedure's authored time separate from the preceding recurring administration", () => {
  for (const [source, firstMethod, secondMethod] of [
    ["Take 1 tablet twice daily; then rinse the mouth with water at bedtime.", "Take", "Rinse"],
    ["Apply 2 mL to the wound twice daily; then wash the face at bedtime.", "Apply", "Wash"]
  ] as const) {
    const result = parseSig(source);
    expect(result.meta.leftoverText).toBeFalsy();
    for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const restored = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const rows = administrations(restored);
      expect(rows).toHaveLength(2);
      const [first, second] = rows;
      expect(first.method?.text).toBe(firstMethod);
      expect(first.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(second.method?.text).toBe(secondMethod);
      expect(second.amounts?.length ?? 0).toBe(0);
      expect(second.schedule?.recurrence?.anchors).toEqual(["HS"]);
      expect(second.schedule?.recurrence?.frequency).toBeUndefined();
      expect(second.schedule?.recurrence?.period).toBeUndefined();
    }
  }
});

it("retains the procedure's own daily recurrence if it is written", () => {
  const result = parseSig("Apply 2 mL to the wound twice daily; then rinse the mouth with water nightly.");
  const course = importCanonicalCourse(result.fhirNext);
  const rows = administrations(course);
  expect(rows).toHaveLength(2);
  const [first, second] = rows;
  expect(first.schedule?.recurrence?.frequency).toBe(2);
  expect(second.schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "d", anchors: ["NIGHT"] });
});
