import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("keeps the procedure outside a measured Event with shared weekdays", () => {
  const p = parseSig("Wash your hands. Take 1 tablet at noon and at bedtime and in the morning on Sundays and Thursdays.",
    { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: ["MORN", "NOON", "HS"], dayOfWeek: ["sun", "thu"] });
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["wash"]);
    expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-04T00:00:00Z",
      from: "2027-01-04T00:00:00Z", timeZone: "UTC",
      eventClock: { MORN: "08:00", NOON: "12:00", HS: "22:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 6, unit: "tab" });
  }
});
