import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

it("closes the selected weekday hold before a separately measured daily phase", () => {
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", NOON: "12:00", HS: "22:00" }, limit: 12 };
  for (const [times, expected] of [
    ["at noon and at bedtime and in the morning", ["05T12:00", "05T22:00", "07T08:00", "07T12:00", "07T22:00"]],
    ["in the morning and at bedtime", ["05T22:00", "07T08:00", "07T22:00"]]
  ] as const) {
    const p = parseSig("Wash your hands. Take 1 tablet " + times + " on Tuesdays and Thursdays, " +
      "hold the morning dose on Tuesday, then take 2 tablets daily.", { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const dosage = JSON.parse(JSON.stringify(input));
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(2);
      const first = stages[0].administrations;
      expect(first).toHaveLength(2);
      const morning = first.find(row => row.schedule?.recurrence?.anchors?.[0] === "MORN");
      expect(morning?.excludedWeekdays).toEqual(["tue"]);
      const hold = morning?.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "hold");
      expect(hold?.args).toMatchObject([{ role: "object", text: "the morning dose" }, { role: "time", text: "Tuesday" }]);
      expect(first[0].syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("wash");
      const week = nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-11");
      expect(week.map(d => d.time.slice(8, 16))).toEqual(expected);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: expected.length, unit: "tab" });

      // No duration was authored for the first stage. Evaluate the new
      // administration from its own start without inventing a transition.
      expect(stages[1].administrations).toHaveLength(1);
      const daily = stages[1].administrations[0];
      expect(daily.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(daily.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(daily.excludedWeekdays).toBeUndefined();
      expect(daily.syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
      const dailyWeek = nextDueDosesDetailed(daily, query).filter(d => d.time < "2027-01-11");
      expect(dailyWeek.map(d => d.time.slice(8, 10))).toEqual(["04", "05", "06", "07", "08", "09", "10"]);
      expect(calculateTotalUnits({ ...query, dosage: daily })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  }
}, 30000);
