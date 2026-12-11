import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
  limit: 4, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course)))];
}

function woundCalendar(source: string) {
  for (const v of views(source)) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const clean = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .find(a => a.predicate.lemma === "clean");
    expect(clean?.args).toMatchObject([
      { role: "site", text: "the wound" },
      { role: "time", normalized: "BID", coding: { code: "BID" } },
      { role: "manner", text: "as needed" }
    ]);
    expect(rows.some(row => row.asNeeded)).toBe(false);
    expect(rows.map(row => row.amounts?.[0]?.quantity)).toMatchObject([
      { value: 2, unit: "cap" }, { value: 2, unit: "cap" }
    ]);
    expect(rows.map(row => row.excludedWeekdays)).toEqual([["tue"], undefined]);
    const events = nextDueDosesDetailed(v, query);
    expect(events.some(e => e.asNeeded)).toBe(false);
    expect(events.slice(0, 3).map(e => e.time)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: 6, unit: "cap", quantityKind: "scheduled"
    });
  }
}

it("keeps twice daily as needed on wound care before a fixed capsule calendar", () => {
  woundCalendar("Clean the wound twice daily as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.");
});

it("retains a separate elapsed capsule regimen after wound care as needed", () => {
  for (const v of views("Clean the wound twice daily as needed. Take 2 capsules every 8 hours.")) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[0].schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
    expect(rows[0].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "clean")?.args)
      .toMatchObject([{ role: "site" }, { role: "time", normalized: "BID" }, { role: "manner", text: "as needed" }]);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: 42, unit: "cap", quantityKind: "scheduled"
    });
  }
});
