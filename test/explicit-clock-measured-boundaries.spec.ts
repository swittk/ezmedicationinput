import { expect, test } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";
test.each([
  "รับประทาน 1 เม็ด เวลา 08:00 และ 0.5 เม็ด เวลา 20:00 นาน 7 วัน",
  "รับประทาน 1 เม็ด เวลา 08:00 และ 0.5 เม็ด เวลา 20:00 เป็นเวลา 7 วัน",
  "Take 1 tablet at 08:00 and 0.5 tablet at 20:00 for 7 days",
])("preserves each measured amount on its explicit clock: %s", text => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 0.5]);
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
    expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual([7, 7]);
  }
});
