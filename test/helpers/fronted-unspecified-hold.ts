import { expect } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses } from "../../src";

export function expectFrontedHoldReading(input: Parameters<typeof importCanonicalCourse>[0]) {
  // The standalone “Hold on Monday and Wednesday” does not name a drug.
  // A displayed independent warning or a displayed restriction on the following
  // capsules is coherent. Executed dates and total must match that reading.
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 10,
    durationValue: 7, durationUnit: "d" as const };
  const measured = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
    .filter(member => member.amounts?.length);
  expect(measured).toHaveLength(1);
  expect(measured[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "cap" });
  const days = measured[0].schedule?.recurrence?.dayOfWeek;
  if (days?.length) expect([...days].sort()).toEqual(["fri", "sat", "sun", "thu", "tue"]);
  const omitted = measured[0].excludedWeekdays;
  if (omitted?.length) expect([...omitted].sort()).toEqual(["mon", "wed"]);
  const restricted = !!(days?.length || omitted?.length);
  const expectedDays = restricted ? [5, 7, 8, 9, 10] : [4, 5, 6, 7, 8, 9, 10];
  const display = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
  if (restricted) expect(display).toMatch(/except.*Monday.*Wednesday/i);
  else expect(display).toMatch(/hold.*Monday.*Wednesday/i);
  expect(nextDueDoses(input, query).filter(at => at < "2027-01-11")).toEqual(
    expectedDays.map(day => "2027-01-" + String(day).padStart(2, "0") + "T06:00:00+00:00"));
  expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({
    totalUnits: 3 * expectedDays.length, unit: "cap", quantityKind: "scheduled"
  });
}
