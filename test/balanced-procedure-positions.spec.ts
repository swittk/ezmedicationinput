import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("preserves each original procedure witness through a balanced fold of mixed positions", () => {
  const start = "If itching, rinse the mouth with water; then apply 2 mL to the wound twice daily";
  const steps = ["wash the face at bedtime", "rinse the mouth with water in the morning",
    "rinse the mouth with water at 8 pm", "wash the face in the morning"];
  const parsed = parseSig(start + "; then " + steps.join("; then ") + ".");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows: Array<[string | undefined, number | undefined, string, number]> = [];
    for (const stage of course.stages) for (const row of stage.administrations) {
      const timing = row.schedule?.recurrence;
      rows.push([row.method?.text, timing?.frequency, timing?.anchors?.join("|") ?? timing?.clocks?.join("|") ?? "",
        row.amounts?.length ?? 0]);
    }
    expect(rows).toEqual([
      ["Apply", 2, "", 1], ["Wash", undefined, "HS", 0], ["Rinse", undefined, "MORN", 0],
      ["Rinse", undefined, "20:00:00", 0], ["Wash", undefined, "MORN", 0]
    ]);
  }
});
