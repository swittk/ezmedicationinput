import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = (dizzy: boolean) => ({
  from: start, orderedAt: start, timeZone: "UTC", limit: 1, durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
    evaluateMedicationCondition(condition, { dizzy, "เวียนศีรษะ": dizzy })
});
function views(source: string) {
  const parsed = parseSig(source);
  const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
  return [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext), fresh(toFhirR5Dosages(parsed.fhir, parsed.course))];
}
it.each([
  ["Take 3 tablets at 9 pm. Do not take 2 tablets daily before 8 pm to 10 pm if dizzy.", 21, false],
  ["รับประทาน 3 แคปซูล เวลา 21:00. ห้ามรับประทาน 2 เม็ด วันละครั้ง ก่อน 20:00 ถึง 22:00 ถ้าเวียนศีรษะ.", 21, false],
  ["Take 500 mg at 9 pm. Do not take 1 g daily before 8 pm to 10 pm if dizzy.", 3500, false],
  ["Take 1000 mg at 9 pm. Do not take 1 g daily before 8 pm to 10 pm if dizzy.", 7000, true],
  ["Take 1 mL at 9 pm. Do not take 1 mg daily before 8 pm to 10 pm if dizzy.", 7, true]
] as const)("compares the warning's own quantity independently of its open interval: %s", (source, supply, needsAllocation) => {
  for (const order of views(source)) {
    const [row] = importCanonicalCourse(order).stages.flatMap(s => s.administrations);
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{ polarity: "negate" }]);
    expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if" }));
    for (const dizzy of [false, true]) {
      const q = query(dizzy);
      if (dizzy && needsAllocation) {
        expect(() => nextDueDoses(order, q)).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
        expect(() => calculateTotalUnits({ ...q, dosage: order })).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      } else {
        expect(nextDueDoses(order, q)).toEqual(["2027-01-04T21:00:00+00:00"]);
        expect(calculateTotalUnits({ ...q, dosage: order }).totalUnits).toBe(supply);
      }
    }
  }
});

it("does not resolve a warning at an apparent sole recipient before a second matching prescription", () => {
  const source = "Take 3 tablets at 06:00. Do not take 2 tablets daily before 20:00 to 22:00 if dizzy. Take 2 tablets at 21:00.";
  for (const order of views(source)) {
    const rows = importCanonicalCourse(order).stages.flatMap(s => s.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([3, 2]);
    expect(() => nextDueDoses(order, query(true))).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    expect(calculateTotalUnits({ ...query(false), dosage: order }).totalUnits).toBe(35);
  }
});
