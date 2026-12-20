import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const inspect: ParseOptions = { instructionActionMap: { inspect: {
  code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
  realizer: "object-duration", argumentParser: "object-duration"
} } };
const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationUnit: FhirPeriodUnit.Day, durationValue: 4 };
it.each([
  ["Observe for 30 minutes twice daily, take 2 tablets as needed", undefined, "twice daily", false],
  ["Observe for 30 minutes daily; take 2 tablets as needed", undefined, "daily", false],
  ["Inspect for 30 minutes daily, take 2 tablets as needed", inspect, "daily", false],
  ["ตรวจ เป็นเวลา 30 นาที วันละครั้ง, กิน 2 เม็ด เมื่อจำเป็น", undefined, "วันละครั้ง", false],
  ["Take 2 tablets twice daily, observe for 30 minutes daily", undefined, "daily", true]
] as const)("keeps the procedure's exact duration and cadence off its neighboring medication: %s", (text, options, time, scheduled) => {
  const result = parseSig(text, options);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const course = importCanonicalCourse(structuredClone(wire));
    const rows = course.stages.flatMap(stage => stage.administrations);
    const drugs = rows.filter(row => row.amounts?.length);
    expect(drugs).toHaveLength(1);
    expect(drugs[0].amounts![0].quantity?.value).toBe(2);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])).toContainEqual(
      expect.objectContaining({ args: expect.arrayContaining([
        expect.objectContaining({ role: "duration", quantity: { value: 30, unit: "min" } }),
        expect.objectContaining({ role: "time", text: time })
      ]) }));
    if (scheduled) {
      expect(drugs[0].schedule?.recurrence?.frequency).toBe(2);
      expect(drugs[0].schedule?.recurrence?.courseLength).toBeUndefined();
      expect(calculateTotalUnits({ ...query, dosage: course }).totalUnits).toBe(16);
    } else {
      expect(drugs[0].asNeeded).toBe(true);
      expect(drugs[0].schedule?.recurrence).toBeUndefined();
      expect(nextDueDoses(course, query)).toEqual([]);
    }
  }
});
