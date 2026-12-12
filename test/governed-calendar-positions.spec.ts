import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  registerMedicationLocaleDetector, toFhirR5Dosages
} from "../src";

it("keeps a separate handwash on the measured dose when every position has the same exclusion", () => {
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", PCM: "09:00" }, limit: 2 };
  for (const [directions, totalUnits, unit] of [
    ["1 tablet in the morning and after breakfast", 2, "tab"],
    ["2 capsules after breakfast and in the morning", 4, "cap"]
  ] as const) {
    const p = parseSig("Wash your hands. Take " + directions +
      " on Tuesdays and Thursdays, hold the morning dose on Tuesday.", { locale: "en" });
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const dosage = JSON.parse(JSON.stringify(input));
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row.excludedWeekdays).toEqual(["tue"]);
      expect(row.target).toBeUndefined();
      expect(row.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["wash", "hold"]);
      expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(8, 16))).toEqual(["07T08:00", "07T09:00"]);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits, unit });
    }
  }
});

it("keeps a procedure followed by separate measured Times when providers require the full chart", () => {
  let calls = 0;
  registerMedicationLocaleDetector({ locale: "zz", priority: 1000,
    test(text) { calls++; return text.includes("¤zz¤"); } });
  const parsed = parseSig("Wash your hands. Take 2 capsules at noon and at bedtime and in the morning " +
    "on Tuesdays and Thursdays, hold the morning dose on Tuesday.");
  expect(calls).toBeGreaterThan(0);
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", NOON: "12:00", HS: "22:00" }, limit: 6 };
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows.map(r => r.excludedWeekdays)).toEqual([undefined, ["tue"]]);
    expect(rows[0].syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "wash" }, args: [{ role: "site", text: "your hands" }]
    });
    const week = nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-11");
    expect(week.map(d => d.time.slice(8, 16))).toEqual([
      "05T12:00", "05T22:00", "07T08:00", "07T12:00", "07T22:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 10, unit: "cap" });
  }
}, 30000);
