import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC",
  eventClock: { MORN: "08:00", HS: "22:00", EVE: "18:00" }, limit: 10,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course)))];
}

function checkCapsules(source: string, code: string) {
  for (const v of views(source)) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    const procedural = rows[rows.length - 3], capsules = rows.slice(-2);
    expect(procedural.asNeeded).toBe(true);
    expect(procedural.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["rub", "rinse"]);
    expect(procedural.amounts?.length ?? 0).toBe(0);
    expect(capsules.some(row => row.asNeeded)).toBe(false);
    expect(capsules.map(row => row.amounts?.[0]?.quantity)).toMatchObject([
      { value: 2, unit: "cap" }, { value: 2, unit: "cap" }
    ]);
    expect(capsules.map(row => row.excludedWeekdays)).toEqual([["tue"], undefined]);
    const points = nextDueDosesDetailed(v, query);
    const required = points.filter(point => !point.asNeeded);
    expect(required.slice(0, 3).map(point => point.time)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(required.slice(0, 3).map(point => point.administration.amounts?.[0]?.quantity?.value)).toEqual([2, 2, 2]);
    expect(() => calculateTotalUnits({ ...query, dosage: v })).toThrowError(expect.objectContaining({ code }));
  }
}

it("keeps the ordered scalp rinse as needed and the subsequent capsule calendar fixed", () => {
  checkCapsules("Shake well. Pour 2 mL into the palm. Rub into the scalp, then rinse the scalp once daily as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.", "timing-required");
});

it("excludes only Tuesday morning after an undosed procedure sequence", () => {
  checkCapsules("Rub into the scalp, then rinse the scalp once daily as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.", "missing-dose");
});

it("retains a rightward shared indication on both administrations", () => {
  for (const v of views("Take 1 tablet in the morning and 2 tablets at bedtime as needed for pain.")) {
    const rows = importCanonicalCourse(v).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.asNeeded)).toEqual([true, true]);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
  }
});

it("preserves the named Tuesday omission after a separate wound instruction", () => {
  for (const v of views("Clean the wound twice daily as needed. Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.")) {
    const points = nextDueDosesDetailed(v, query).filter(point =>
      point.administration.amounts?.[0]?.quantity?.unit === "cap");
    expect(points.slice(0, 3).map(point => point.time)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
  }
});
