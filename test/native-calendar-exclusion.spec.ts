import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["1 tab daily except Mondays, 20/10/2026 and 22/10/2026", ["mon"], ["2026-10-20", "2026-10-22"]],
  ["กินยา 1 เม็ด ทุกวันยกเว้นวันจันทร์และวันพุธ", ["mon", "wed"], []]
] as const)("retains the original dose and calendar exclusions through both FHIR versions: %s", (input, weekdays, dates) => {
  const parsed = parseSig(input);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const administrations = course.stages.flatMap(stage => stage.administrations);
    expect(administrations).toHaveLength(1);
    expect(administrations[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    const administration = administrations[0];
    expect(administration.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(administration.excludedWeekdays ?? []).toEqual(weekdays);
    expect(administration.excludedDates ?? []).toEqual(dates);
  }
});
