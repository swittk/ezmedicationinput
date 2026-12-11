import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 20,
  eventClock: { MORN: "08:00", HS: "22:00" } };
const capsules = "Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
const first = "Rub into the scalp, then rinse the scalp once daily as needed";

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext)),
    JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course)))];
}

function checkProcedure(source: string, frequency: number, actions: string[]) {
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(3);
    const [procedure, morning, bedtime] = rows;
    expect(procedure.asNeeded).toBe(true);
    expect(procedure.amounts?.length ?? 0).toBe(0);
    expect(procedure.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
    expect(procedure.schedule?.recurrence?.dayOfWeek).toBeUndefined();
    expect(procedure.schedule?.recurrence?.anchors).toBeUndefined();
    expect(procedure.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma) ?? []).toEqual(actions);
    expect(morning.schedule?.recurrence).toMatchObject({ anchors: ["MORN"], dayOfWeek: ["thu"] });
    expect(bedtime.schedule?.recurrence).toMatchObject({ anchors: ["HS"], dayOfWeek: ["tue", "thu"] });
    for (const member of [morning, bedtime]) {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
      expect(member.asNeeded).toBeFalsy();
    }
    const week = nextDueDosesDetailed(input, query).filter(d => d.time < "2027-01-11");
    expect(week.filter(d => d.asNeeded)).toHaveLength(frequency * 7);
    expect(week.filter(d => !d.asNeeded).map(d => d.time)).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
  }
}

it("keeps the held morning and the bedtime times off a preceding indicated rinse", () => {
  checkProcedure(first + ", " + capsules, 1, ["rub", "rinse"]);
});

it("keeps the same weekday restrictions after a semicolon", () => {
  checkProcedure(first + "; " + capsules, 1, ["rub", "rinse"]);
});

it("does not copy the morning hold onto twice daily hand washing", () => {
  checkProcedure("Wash hands twice daily as needed, " + capsules, 2, []);
});

it("keeps the explicit capsule clocks off the earlier scalp procedure", () => {
  for (const input of views(first + ", Take 2 capsules at 8 am and at 8 pm.")) {
    const [procedure, dose] = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(procedure.asNeeded).toBe(true);
    expect(procedure.schedule?.recurrence?.clocks).toBeUndefined();
    expect(dose.asNeeded).toBeFalsy();
    expect(dose.schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
  }
});

it("keeps the five day course on the measured tablets alone", () => {
  for (const [index, input] of views("Rinse the scalp once daily as needed, Take 1 tablet daily for 5 days.").entries()) {
    const [procedure, dose] = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(procedure.asNeeded).toBe(true);
    expect(procedure.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(dose.asNeeded).toBeFalsy();
    expect(dose.schedule?.recurrence?.courseLength).toMatchObject(index === 0
      ? { value: 5, unit: "d" }
      : { value: 5, unit: "days", code: "d", system: "http://unitsofmeasure.org" });
  }
});
