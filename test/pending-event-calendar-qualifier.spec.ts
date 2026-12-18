import { expect, test } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

test.each([
  "Take 1 tablet 30 minutes before breakfast and with dinner for 2 days except Sunday",
  "Take 1 tablet twice daily 30 minutes before breakfast and with dinner for 2 days except Sunday",
])("preserves both local positions and their shared calendar: %s", source => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const format of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(format))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 1]);
    const schedules = rows.map(row => row.schedule?.recurrence);
    expect(schedules.map(s => s?.anchors)).toEqual([["ACM"], ["CV"]]);
    expect(schedules[0]?.offset).toBe(30);
    expect(schedules[1]?.offset ?? undefined).toBeUndefined();
    for (const schedule of schedules) {
      expect(schedule?.dayOfWeek).toEqual(["mon", "tue", "wed", "thu", "fri", "sat"]);
      expect(schedule?.courseLength?.value).toBe(2);
    }
  }
});
