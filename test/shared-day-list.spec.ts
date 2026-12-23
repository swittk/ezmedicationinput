import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it("keeps the procedure outside a measured Event with shared weekdays", () => {
  const p = parseSig("Wash your hands. Take 1 tablet at noon and at bedtime and in the morning on Sundays and Thursdays.",
    { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    const doses = rows.filter(row => row.amounts?.length);
    expect(doses).toHaveLength(1);
    expect(doses[0].schedule?.recurrence).toMatchObject({ anchors: ["MORN", "NOON", "HS"], dayOfWeek: ["sun", "thu"] });
    expect(doses[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toMatchObject([{ predicate: { lemma: "wash" }, args: [{ role: "site", text: "your hands" }] }]);
    for (const row of rows) if (!row.amounts?.length) {
      expect(row.syntax?.instructionGraph?.actions).toContain(actions[0]);
      expect(row.schedule?.recurrence).toBeUndefined();
    }
    const events = nextDueDosesDetailed(input, { orderedAt: "2027-01-04", from: "2027-01-04", timeZone: "UTC",
      eventClock: { MORN: "08:00", NOON: "12:00", HS: "22:00" }, limit: 6 });
    expect(events.map(event => event.time)).toEqual(["07","10"].flatMap(day => ["08", "12", "22"].map(hour =>
      "2027-01-" + day + "T" + hour + ":00:00+00:00")));
    expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-04T00:00:00Z",
      from: "2027-01-04T00:00:00Z", timeZone: "UTC",
      eventClock: { MORN: "08:00", NOON: "12:00", HS: "22:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 6, unit: "tab" });
  }
});
