import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const first = "2027-01-04T00:00:00Z";
const q = { orderedAt: first, timeZone: "UTC", limit: 2, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const initial = "Take 1 tablet at 08:30 and 20:30 for 7 days, then take 2 tablets at the same times";
const forms = (source: string) => {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(p.fhir),
    structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
};
it.each(["as needed", "if dizzy"])("keeps the post-bound exclusion-to-need ownership only on the middle phase: %s", need => {
  const source = initial + " except the 20:30 dose for 7 days " + need + ", then take 3 tablets at the same times";
  for (const dosage of forms(source)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2, 3]);
    expect(rows.map(m => !!m.asNeeded)).toEqual([false, true, false]);
    expect(rows.map(m => m.schedule?.recurrence?.clocks)).toEqual([["08:30:00", "20:30:00"], ["08:30:00"], ["08:30:00"]]);
    for (const [day, amount, units, kind] of [["04", 1, 14, "scheduled"], ["11", 2, 14, "maximum"],
      ["18", 3, 21, "scheduled"]] as const) {
      const options = {...q, from: "2027-01-" + day + "T00:00:00Z"};
      expect(nextDueDosesDetailed(dosage, options)[0].administration.amounts?.[0].quantity?.value).toBe(amount);
      expect(calculateTotalUnits({...options, dosage})).toMatchObject({totalUnits: units, quantityKind: kind});
    }
  }
});

it("does not invent a matching clock through post-bound exclusion-to-need ownership", () => {
  const source = initial.replace("20:30", "17:30") + " except the 20:30 dose for 7 days as needed";
  for (const dosage of forms(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages[0].administrations[0].schedule?.recurrence?.clocks).toEqual(["08:30:00", "17:30:00"]);
    expect(stages[1].administrations[0].amounts?.[0].quantity?.value).toBe(2);
    expect(stages[1].administrations[0].schedule?.recurrence?.clocks).toBeUndefined();
    const options = {...q, from: "2027-01-11T00:00:00Z"};
    expect(nextDueDosesDetailed(dosage, options)).toEqual([]);
    expect(() => calculateTotalUnits({...options, dosage})).toThrowError(expect.objectContaining({code: "timing-required"}));
  }
});
