import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const eveningWindow = {
  recurrence: { clockWindow: { start: "20:00:00", end: "22:00:00", endInclusive: true } }
} as const;

it.each([
  ["Take 1 tablet daily on day 31 of every month.", { recurrence: { monthDays: [31] } }],
  ["Take 1 tablet daily on 5 October 2026", { explicitEvents: ["2026-10-05"] }],
  ["Take 1 tablet 8 pm-10 pm.", eveningWindow],
  ["Take 1 tablet at 8 pm-10 pm.", eveningWindow],
  ["Take 1 tablet at 20:00-22:00", eveningWindow],
  ["รับประทาน 1 เม็ด เวลา 20:00–22:00", eveningWindow]
] as const)("keeps the amount and its authored restriction together in %s", (source, schedule) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(rows[0].schedule).toMatchObject(schedule);
  }
});
