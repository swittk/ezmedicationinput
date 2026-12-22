import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", limit: 4, durationValue: 8, durationUnit: "d" as const };

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(data => JSON.parse(JSON.stringify(data)));
}

it.each([
  ["Give 0.6 g in 3 divided doses.", { quantity: { value: 0.6, unit: "g" } }, "in 3 divided doses"],
  ["Take 600 mg po in 3 equally divided doses", { quantity: { value: 600, unit: "mg" } }, "in 3 equally divided doses"],
  ["Take 1-2 tablets in 3 divided doses", { range: {
    low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" }
  } }, "in 3 divided doses"],
  ["กิน 600 mg in 3 divided doses", { quantity: { value: 600, unit: "mg" } }, "in 3 divided doses"],
  ["รับประทาน 600 มก. แบ่งเป็น 3 ครั้ง", { quantity: { value: 600, unit: "mg" } }, "แบ่งเป็น 3 ครั้ง"]
] as const)("retains an unperiodized amount without scheduling the total in %s", (source, amount, tail) => {
  for (const dosage of views(source)) {
    const { instruction, stages } = importCanonicalCourse(dosage);
    expect(instruction).toBe(source);
    const rows = stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toMatchObject([amount]);
    expect(rows[0].additionalInstructions?.map(a => a.text)).toContain(tail);
    expect(rows[0].schedule?.recurrence?.frequency).toBeUndefined();
    expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  "Give 600 mg/day in 2 or 3 divided doses",
  "Give 600 mg/day in 2-3 equally divided doses",
  "Take 600 mg in 2 or 3 divided doses twice daily at 08:00 and 20:00"
])("does not release an unresolved total as supply in %s", source => {
  for (const dosage of views(source)) {
    expect(importCanonicalCourse(dosage).instruction).toBe(source);
    expect(() => calculateTotalUnits({ dosage, ...query }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
    if (source.includes("/day")) expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
  }
});
