import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it.each(["Tuesdays Thursdays Fridays", "Tuesdays and Thursdays and Fridays"])(
  "retains all selected days in %s when only one morning is withheld", days => {
    const input = "Pour 2 mL into the palm. Apply to the wound in the morning and at bedtime on " +
      days + ", hold the morning dose on Tuesday.";
    const parsed = parseSig(input);
    const from = "2027-01-04T00:00:00Z";
    const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
      durationValue: 7, durationUnit: FhirPeriodUnit.Day };
    for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const dosage = JSON.parse(JSON.stringify(value));
      expect(nextDueDoses(dosage, { ...query, limit: 5 })).toEqual([
        "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00",
        "2027-01-08T08:00:00+00:00", "2027-01-08T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 10, unit: "mL" });
    }
  }
);

it.each(["the palm", "waste"])("only uses a known topical preparation destination for the jointly scheduled application: %s", destination => {
  const parsed = parseSig("Pour 2 mL into " + destination +
    ". Apply to the wound in the morning and at bedtime on Tuesdays and Thursdays and Fridays.");
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(value));
    if (destination === "the palm")
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 12, unit: "mL" });
    else
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

const preparedTuesdayHold = "Pour 2 mL into the palm. Apply to the wound in the morning and at bedtime on " +
  "Tuesdays and Thursdays and Fridays, hold the morning dose on Tuesday";
const independentFriday = "Give 3 mL at 18:00 on Friday";
function preparedCalendarViews(input: string) {
  const parsed = parseSig(input);
  return [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([false, true])("keeps the complete prepared hold beside a separate Friday dose (reverse=%s)", reverse => {
  const source = (reverse ? [independentFriday, preparedTuesdayHold] : [preparedTuesdayHold, independentFriday]).join(". ");
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const dosage of preparedCalendarViews(source)) {
    expect(nextDueDoses(dosage, { ...query, limit: 6 })).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00",
      "2027-01-08T08:00:00+00:00", "2027-01-08T18:00:00+00:00", "2027-01-08T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 13, unit: "mL" });
  }
});

it("preserves each authored preparation and its own local weekday hold in an independent program", () => {
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  const source = preparedTuesdayHold + ". " + preparedTuesdayHold.replace("2 mL", "3 mL");
  const expected = ["2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00",
    "2027-01-08T08:00:00+00:00", "2027-01-08T22:00:00+00:00"].flatMap(time => [time, time]);
  for (const dosage of preparedCalendarViews(source)) {
    expect(nextDueDoses(dosage, { ...query, limit: 10 })).toEqual(expected);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 25, unit: "mL" });
  }
});
