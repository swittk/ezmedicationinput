import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-04T00:00:00Z", query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };
const inspect: ParseOptions = { instructionActionMap: { inspect: {
  code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
  realizer: "object-duration", argumentParser: "object-duration"
} } };

it.each([
  ["Take 1 tablet now, check blood pressure on Mondays at 08:00", undefined, "blood pressure", "Mondays", "08:00", ["2027-01-04T00:00:00+00:00"]],
  ["Take 1 tablet now; check blood pressure on Mondays at 08:00", undefined, "blood pressure", "Mondays", "08:00", ["2027-01-04T00:00:00+00:00"]],
  ["Take 1 tablet now, inspect temperature on Fridays at 10:00", inspect, "temperature", "Fridays", "10:00", ["2027-01-04T00:00:00+00:00"]],
  ["กิน 1 เม็ด ทันที, ตรวจความดันโลหิต ในวันจันทร์ เวลา 08:00", undefined, "ความดันโลหิต", "วันจันทร์", "08:00", ["2027-01-04T00:00:00+00:00"]],
  ["Take 1 tablet as needed, check blood pressure on Mondays at 08:00", undefined, "blood pressure", "Mondays", "08:00", []],
  ["Take 1 tablet at 21:00, check blood pressure on Mondays at 08:00", undefined, "blood pressure", "Mondays", "08:00",
    ["2027-01-04T21:00:00+00:00", "2027-01-05T21:00:00+00:00"]]
] as const)("preserves the measured administration before an independently timed procedure: %s", (text, options, target, weekday, clock, due) => {
  const parsed = parseSig(text, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const course = importCanonicalCourse(structuredClone(wire));
    const rows = course.stages.flatMap(s => s.administrations);
    const amounts = rows.flatMap(row => row.amounts ?? []);
    expect(amounts).toHaveLength(1);
    expect(amounts[0].quantity?.value).toBe(1);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])).toContainEqual(expect.objectContaining({
      args: expect.arrayContaining([expect.objectContaining({ role: "object", text: target }),
        expect.objectContaining({ role: "time", text: weekday }), expect.objectContaining({ role: "time", text: clock })])
    }));
    expect(nextDueDoses(course, query)).toEqual(due);
  }
});
