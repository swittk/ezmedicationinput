import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";

it("keeps the preparation with the dose and the weekday hold inside its own phase", () => {
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", HS: "22:00" }, limit: 12 };
  for (const [site, event, hold] of [[",", ",", ","], ["", ",", ","], [".", "", ","], [";", ".", ";"]]) {
    const source = "Wash your hands" + site + " Take 1 tablet in the morning and at bedtime on Tuesdays and Thursdays" +
      event + " hold the morning dose on Tuesday" + hold + " then take 2 tablets daily.";
    const p = parseSig(source, { locale: "en" });
    expect(p.input).toBe(source);
    expect(p.meta.leftoverText).toBeFalsy();
    expect(p.fhir).toHaveLength(3);
    expect(p.fhir[2].additionalInstruction).toBeUndefined();
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
      toFhirR5Dosages(p.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(2);
      const first = stages[0].administrations;
      expect(first.map(r => r.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
      expect(first.map(r => r.excludedWeekdays)).toEqual([["tue"], undefined]);
      expect(first[0].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toContain("wash");
      expect(first[0].syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toContain("hold");
      for (const row of first) expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const due = nextDueDosesDetailed(dosage, query).filter(x => x.time < "2027-01-11");
      expect(due.map(x => x.time.slice(8, 16))).toEqual(["05T22:00", "07T08:00", "07T22:00"]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(3);

      // Start this phase independently because the first has no duration.
      expect(stages[1].administrations).toHaveLength(1);
      const daily = stages[1].administrations[0];
      expect(daily.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(daily.excludedWeekdays).toBeUndefined();
      expect(daily.syntax?.instructionGraph?.actions.length ?? 0).toBe(0);
      expect(calculateTotalUnits({ ...query, dosage: daily }).totalUnits).toBe(14);
    }
  }
}, 30000);
