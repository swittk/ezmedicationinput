import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC",
  eventClock: { MORN: "08:00", HS: "22:00" }, limit: 4,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course)))];
}

function checkWash(source: string) {
  for (const v of views(source)) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const wash = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .find(a => a.predicate.lemma === "wash");
    expect(wash?.sourceText).toBe("Wash your hands as needed");
    expect(rows.some(row => row.asNeeded)).toBe(false);
    expect(rows.map(row => row.amounts?.[0]?.quantity)).toMatchObject([
      { value: 2, unit: "cap" }, { value: 2, unit: "cap" }
    ]);
    expect(rows.map(row => row.excludedWeekdays)).toEqual([["tue"], undefined]);
    const points = nextDueDosesDetailed(v, query);
    expect(points.some(point => point.asNeeded)).toBe(false);
    expect(points.slice(0, 3).map(point => point.time)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: 6, unit: "cap", quantityKind: "scheduled"
    });
  }
}

it("keeps the indication on handwashing before a capsule calendar with a Tuesday hold", () => {
  checkWash("Wash your hands as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.");
});

it("keeps a capsule calendar fixed across a comma after handwashing as needed", () => {
  checkWash("Wash your hands as needed, Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.");
});

it("retains the targeted morning hold even without final punctuation", () => {
  checkWash("Wash your hands as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday");
});

it("retains the complete initial pain indication and its eight-hour recipient", () => {
  for (const v of views("As needed for pain, take 2 capsules every 8 hours.")) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].asNeeded).toBe(true);
    expect(rows[0].syntax?.prn?.reason).toMatchObject({ text: "pain", coding: { code: "22253000" } });
    expect(rows[0].schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "cap" });
    const points = nextDueDosesDetailed(v, query);
    expect(points).toHaveLength(4);
    expect(points.every(point => point.asNeeded)).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage: v })).toMatchObject({
      totalUnits: 42, unit: "cap", quantityKind: "maximum"
    });
  }
});

it("keeps the initial indication on its phase before a later scheduled administration", () => {
  for (const v of views("As needed for pain, take 1 tablet daily, then take 2 tablets daily.")) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => Boolean(row.asNeeded))).toEqual([true, false]);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
  }
});
