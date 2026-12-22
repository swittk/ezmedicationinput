import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

it.each([
  ["กิน 2 เม็ด เวลา 11:00 ทุกวัน. ถ้าชีพจร < 60 งดยา มิฉะนั้นกิน 1 เม็ด วันละ 2 ครั้ง", [2, 1]],
  ["ถ้าชีพจร < 60 งดยา มิฉะนั้น 1 เม็ด วันละ 2 ครั้ง. กิน 2 เม็ด เวลา 11:00 ทุกวัน", [1, 2]]
] as const)("keeps the original otherwise predicate off the independently clocked tablets: %s", (source, expected) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(expected);
    expect(rows.every(row => !row.asNeeded && !row.choice)).toBe(true);
    const independent = rows[expected.indexOf(2)];
    expect(independent.schedule?.recurrence?.clocks).toEqual(["11:00:00"]);
    expect(independent.predicate).toBeUndefined();
    const selected = rows[expected.indexOf(1)];
    expect(selected.schedule?.recurrence?.frequency).toBe(2);
    expect(selected.predicate).toMatchObject({
      kind: "not", condition: { kind: "measurement", name: "ชีพจร", operation: "lt", value: 60 }
    });
    for (const pulse of [50, 80]) {
      const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 12,
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { "ชีพจร": pulse }) };
      const due = nextDueDosesDetailed(input, options).filter(dose => dose.time < "2027-01-03");
      expect(due).toHaveLength(pulse < 60 ? 2 : 6);
      expect(due.filter(dose => dose.time.slice(11, 19) === "11:00:00")).toHaveLength(2);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: pulse < 60 ? 4 : 8, unit: "tab" });
    }
  }
});
