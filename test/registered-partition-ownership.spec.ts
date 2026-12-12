import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  registerMedicationLocaleDetector, toFhirR5Dosages
} from "../src";

it("keeps the Monday bedtime hold on the later position of the shared capsule schedule with a registered detector", () => {
  let calls = 0;
  registerMedicationLocaleDetector({ locale: "zz", priority: 1000,
    test(text) { calls++; return text.includes("¤zz¤"); } });
  const parsed = parseSig("Take 1 tablet every evening. Take 2 capsules in the morning and at bedtime " +
    "on Mondays and Wednesdays, hold the bedtime dose on Monday.");
  expect(calls).toBeGreaterThan(0);
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", EVE: "18:00", HS: "22:00" }, limit: 3 };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(3);
    expect(rows.map(r => r.excludedWeekdays)).toEqual([undefined, undefined, ["mon"]]);
    expect(rows.map(dosage => calculateTotalUnits({ ...query, dosage }).totalUnits)).toEqual([7, 4, 2]);
    expect(nextDueDosesDetailed(rows[1], query)[0].time).toBe("2027-01-04T08:00:00+00:00");
    expect(nextDueDosesDetailed(rows[2], query)[0].time).toBe("2027-01-06T22:00:00+00:00");
  }
});
