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

type Rows = ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"];
function checkWoundCare(rows: Rows) {
  const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
    .filter(action => action.predicate.lemma === "clean");
  expect(actions).toHaveLength(1);
  expect(actions[0].args).toMatchObject([
    { role: "site", text: "the wound" },
    { role: "time", normalized: "BID", coding: { code: "BID" } },
    { role: "manner", text: "as needed" }
  ]);
  const measured = rows.filter(row => row.amounts?.length);
  expect(measured.length).toBeGreaterThan(0);
  for (const row of measured) {
    expect(row.asNeeded).toBeFalsy();
    expect(row.target).toBeUndefined();
    expect(row.amounts).toMatchObject([{ quantity: { value: 2, unit: "cap" } }]);
  }
  return measured;
}

function woundCalendar(source: string) {
  for (const v of views(source)) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    checkWoundCare(rows);
    const events = nextDueDosesDetailed(v, query);
    expect(events.every(e => !e.asNeeded && e.administration.amounts?.[0]?.quantity?.unit === "cap")).toBe(true);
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
    for (const dose of checkWoundCare(rows))
      expect(dose.schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
    const due = nextDueDosesDetailed(v, query);
    expect(due.every(e => !e.asNeeded && e.administration.amounts?.[0]?.quantity?.unit === "cap")).toBe(true);
    expect(due.map(e => e.time)).toEqual([
      "2027-01-04T00:00:00+00:00", "2027-01-04T08:00:00+00:00", "2027-01-04T16:00:00+00:00",
      "2027-01-05T00:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: 42, unit: "cap", quantityKind: "scheduled"
    });
  }
});
