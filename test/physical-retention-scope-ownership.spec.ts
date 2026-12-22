import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
  timeZone: "UTC", limit: 4, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const liquid = "Take 5 mL at 8 am and 9 pm.";

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))];
}

it.each([
  ["en", liquid + " Hold 5 mL in the mouth for 30 seconds."],
  ["th", "รับประทาน 5 มล. เวลา 08:00 และ 21:00. กลั้น 5 มิลลิลิตร ในปาก นาน 30 วินาที."]
] as const)("keeps only the actual directed fluid dose beside physical retention (%s)", (locale, source) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of views(parsed)) {
    const rows = importCanonicalCourse(view).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(rows[0].conditionTarget).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{
      predicate: { semanticClass: "retain" },
      args: [
        { role: "object" },
        { role: "duration", quantity: { value: 30, unit: "s" } },
        { role: "site", conceptId: "mouth" }
      ]
    }]);
    expect(nextDueDosesDetailed(view, query).map(d => new Date(d.time).toISOString())).toEqual([
      "2027-01-04T08:00:00.000Z", "2027-01-04T21:00:00.000Z",
      "2027-01-05T08:00:00.000Z", "2027-01-05T21:00:00.000Z"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 70, unit: "mL" });
  }
});

it("preserves a real dose withholding clause even when its bounded duration uses seconds", () => {
  const parsed = parseSig("Take 1 tablet at 8 am and 9 pm. Hold the dose for 30 seconds if pulse below 60.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of views(parsed)) {
    const row = importCanonicalCourse(view).stages[0].administrations[0];
    expect(row.conditionTarget).toMatchObject({ durationBounded: true, allocationUnresolved: true,
      condition: { kind: "not", condition: { kind: "measurement", name: "pulse", operation: "lt", value: 60 } } });
    expect(nextDueDosesDetailed.bind(undefined, view, query)).toThrowError(
      expect.objectContaining({ code: "condition-allocation-unresolved" }));
    expect(() => calculateTotalUnits({ ...query, dosage: view })).toThrowError(
      expect.objectContaining({ code: "condition-allocation-unresolved" }));
  }
});

it("does not issue the dosage inside a physical maneuver's nonfinite Before reference", () => {
  const parsed = parseSig(liquid + " Hold 5 mL in the mouth for 30 seconds before taking 3 capsules at 6 am.");
  expect(parsed.meta.leftoverText).toContain("before taking 3 capsules at 6 am");
  for (const view of views(parsed)) {
    const rows = importCanonicalCourse(view).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { semanticClass: "retain" } }]);
    expect(nextDueDosesDetailed(view, query).map(d => d.administration.amounts?.[0].quantity?.value)).toEqual([5, 5, 5, 5]);
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 70, unit: "mL" });
  }
});

it("keeps independently authored fluid doses and their separate physical holds", () => {
  const parsed = parseSig("Take 4 mL at 8 am. Hold 3 mL in the mouth for 25 seconds. " +
    "Take 7 mL at 9 pm. Hold 6 mL in the mouth for 35 seconds.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of views(parsed)) {
    const rows = importCanonicalCourse(view).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([4, 7]);
    expect(rows.map(row => row.syntax?.instructionGraph?.actions[0].args.find(arg => arg.role === "duration")?.quantity?.value))
      .toEqual([25, 35]);
    expect(nextDueDosesDetailed(view, query).map(d => d.administration.amounts?.[0].quantity?.value)).toEqual([4, 7, 4, 7]);
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 77, unit: "mL" });
  }
});
