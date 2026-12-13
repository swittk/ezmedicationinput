import { expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 16, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
function orders(warning: string, options?: Parameters<typeof parseSig>[1]) {
  const p = parseSig("Take 5 mL at 8 am and 9 pm. " + warning, options);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))];
}

it.each([
  "Hold the 5 mL dose from 8 pm to 10 pm.",
  "Withhold the 5 mL dose between 8 pm and 10 pm.",
  "Hold the dose of 5 mL from 8 pm to 10 pm.",
  "Do not take the 5 mL dose from 8 pm to 10 pm.",
  "Hold the 5 mL dose from 8 pm to 10."
])("keeps a measured Object and its clock on the same warning in %s", warning => {
  for (const order of orders(warning)) {
    const rows = importCanonicalCourse(order).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(row.conditionAllocationUnresolved).toBe(true);
    if (warning.endsWith("10.")) {
      expect(row.conditionTarget?.incompleteClockWindow).toBe(true);
      expect(row.conditionTarget?.timeOfDay).toBeUndefined();
    } else expect(row.conditionTarget?.timeOfDay).toEqual(["21:00:00"]);
    const args = row.syntax!.instructionGraph!.actions[0].args;
    expect(args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Object, conceptId: "medication-dose", quantity: expect.objectContaining({ value: 5 })
    }));
    expect(args.filter(a => a.role === AdviceArgumentRole.Time)).toHaveLength(1);
    const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(order, query)).toThrowError(error);
    expect(() => nextDueDosesDetailed(order, query)).toThrowError(error);
    expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
  }
});

it.each([
  "Hold the 2 mL dose from 8 pm to 10 pm.",
  "Hold the 5 mL dose from 10 pm to 11 pm.",
  "Avoid 5 mL of alcohol from 8 pm to 10 pm.",
  "Hold the 5 mL bottle from 8 pm to 10 pm."
])("keeps both endpoints out of the regimen for %s", warning => {
  for (const order of orders(warning)) {
    const rows = importCanonicalCourse(order).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(rows[0].conditionTarget).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(70);
  }
});

it("omits only the evening dose on the selected weekday", () => {
  for (const order of orders("Hold the 5 mL dose from 8 pm to 10 pm on Friday.")) {
    const due = nextDueDoses(order, query);
    expect(due).toContain("2027-01-08T08:00:00+00:00");
    expect(due).not.toContain("2027-01-08T21:00:00+00:00");
    expect(due).toContain("2027-01-09T21:00:00+00:00");
    expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(65);
  }
});

it.each(["medication-dose", "sweets"])("respects a registered measured Object of type %s", code => {
  for (const order of orders("Hold the 5 mL portion from 8 pm to 10 pm.", {
    instructionConceptMap: { portion: { role: AdviceArgumentRole.Object, code, display: "portion" } }
  })) {
    const [row] = importCanonicalCourse(order).stages[0].administrations;
    expect(row.syntax?.instructionGraph?.actions[0].args[0].conceptId).toBe(code);
    expect(row.schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    if (code === "medication-dose") expect(row.conditionTarget?.timeOfDay).toEqual(["21:00:00"]);
    else expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(70);
  }
});
