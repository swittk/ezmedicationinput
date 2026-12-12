import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 28,
  eventClock: { MORN: "08:00", HS: "22:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course)))];
}

it("keeps the wound indication on the procedure across the two positions of a measured calendar", () => {
  for (const v of views("Clean the wound as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.")) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.filter(a => a.predicate.lemma === "clean")).toMatchObject([{ args: [
      { role: "site", text: "the wound", conceptId: "wound" }, { role: "manner", text: "as needed" }
    ] }]);
    expect(rows.some(row => row.asNeeded)).toBe(false);
    expect(rows.map(row => row.excludedWeekdays)).toEqual([["tue"], undefined]);
    const due = nextDueDosesDetailed(v, query).filter(d => d.time < "2027-01-11");
    expect(due.map(d => d.time)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: 6, unit: "cap", quantityKind: "scheduled"
    });
  }
});

it.each([
  ["as needed for pain", "daily", 7],
  ["PRN", "every 8 hours", 21]
] as const)("keeps %s on the selected direct Site before an independent tablet regimen", (manner, schedule, count) => {
  for (const v of views(`Clean the wound ${manner}. Take 1 tablet ${schedule}.`)) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[0].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "clean")?.args)
      .toMatchObject([{ role: "site", text: "the wound" }, { role: "manner", text: manner }]);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: count, unit: "tab", quantityKind: "scheduled"
    });
  }
});

it("retains a separately authored reason on the medication", () => {
  const p = parseSig("Clean the wound as needed. Take 1 tablet daily as needed for pain.", { locale: "en" });
  expect(p.fhir).toMatchObject([{ asNeeded: true, asNeededFor: [{ text: "pain" }] }]);
  expect(p.fhir[0].site).toBeUndefined();
});
