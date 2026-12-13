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
