import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  registerMedicationLocaleDetector, toFhirR5Dosages
} from "../src";

it("keeps the Monday bedtime hold on the later position of the shared capsule schedule with a registered detector", () => {
  registerMedicationLocaleDetector({ locale: "zz", priority: 1000,
    test(text) { return text.includes("¤zz¤"); } });
  const parsed = parseSig("Take 1 tablet every evening. Take 2 capsules in the morning and at bedtime " +
    "on Mondays and Wednesdays, hold the bedtime dose on Monday.");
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

it("keeps a comma-linked procedure off the measured schedule with a registered detector", () => {
  registerMedicationLocaleDetector({ locale: "zz", priority: 1000,
    test(text) { return text.includes("¤zz¤"); } });
  const parsed = parseSig("Wash hands, take 2 capsules in the morning and after breakfast on Tuesdays and Thursdays, hold the morning dose on Tuesday.");
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", PCM: "09:00" }, limit: 2 };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.site).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "wash" }, args: [{ role: "site", text: "hands" }]
    });
    expect(nextDueDosesDetailed(input, query).map(d => d.time)).toEqual([
      "2027-01-07T08:00:00+00:00", "2027-01-07T09:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 4, unit: "cap" });
  }
});

it("keeps the only scheduled day visible when the hold removes its last bedtime dose", () => {
  const parsed = parseSig("Take 1 tablet every evening. Take 2 capsules in the morning and at bedtime " +
    "on Monday, hold the bedtime dose on Monday.");
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", EVE: "18:00", HS: "22:00" }, limit: 1 };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(3);
    expect(rows[2].schedule?.recurrence).toMatchObject({ dayOfWeek: ["mon"], anchors: ["HS"] });
    expect(rows[2].excludedWeekdays).toEqual(["mon"]);
    expect(rows.map(dosage => calculateTotalUnits({ ...query, dosage }).totalUnits)).toEqual([7, 2, 0]);
    expect(nextDueDosesDetailed(rows[1], query)[0].time).toBe("2027-01-04T08:00:00+00:00");
    expect(nextDueDosesDetailed(rows[2], query)).toEqual([]);
  }
});

it("applies the selected afternoon hold only to that position after an untimed procedure", () => {
  const parsed = parseSig("Wash hands, take 2 capsules in the morning and in the afternoon " +
    "on Tuesdays and Thursdays, hold the afternoon dose on Tuesday.");
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", AFT: "15:00" }, limit: 3 };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows.map(row => row.excludedWeekdays)).toEqual([undefined, ["tue"]]);
    expect(nextDueDosesDetailed(input, query).map(d => d.time)).toEqual([
      "2027-01-05T08:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T15:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 6, unit: "cap" });
  }
});
