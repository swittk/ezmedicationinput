import { expect, it } from "vitest";
import { calculateTotalUnits, FhirDayOfWeek, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed, projectCanonicalCourse } from "../src";
import type { CanonicalAdministration, CanonicalCourse, MedicationCondition } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4 };
const pulse: MedicationCondition = { kind: "measurement", name: "pulse", operation: "ge", value: 60, text: "pulse >= 60" };
const at = (day: string, hour = "08") => `2027-01-${day}T${hour}:00:00+00:00`;
const member = (hour: string, predicate?: MedicationCondition, count?: number): CanonicalAdministration => ({
  kind: "administration", amounts: [{ quantity: { value: predicate ? 2 : 1, unit: "tab" } }],
  schedule: { recurrence: { clocks: [hour + ":00:00"], dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Wednesday], count } }, predicate
});
const course = (...administrations: CanonicalAdministration[]): CanonicalCourse =>
  ({ kind: "course", stages: [{ administrations }] });

function views(input: CanonicalCourse): Parameters<typeof nextDueDoses>[0][] {
  const { fhir, fhirNext } = projectCanonicalCourse(input);
  return [input, JSON.parse(JSON.stringify(fhir)), JSON.parse(JSON.stringify(fhirNext))];
}

it.each([true, false])("evaluates only opportunities through the confirmed fourth dose, guard first %s", first => {
  const morning = member("08"), bedtime = member("22", pulse);
  for (const input of views(first ? course(bedtime, morning) : course(morning, bedtime))) {
    const calls: [MedicationCondition, string][] = [];
    const evaluateCondition = (condition: MedicationCondition, time: string) => {
      calls.push([condition, time]);
      if (time > at("13")) throw new Error("observation after the confirmed fourth dose");
      return time === at("11", "22") ? true : time === at("04", "22") ? undefined : false;
    };
    const expected = [at("04"), at("06"), at("11"), at("11", "22")];
    const observations = ["04", "06", "11"].map(day => [pulse, at(day, "22")]);
    expect(nextDueDoses(input, { ...query, evaluateCondition })).toEqual(expected);
    expect(calls).toEqual(observations);
    calls.length = 0;
    const detailed = nextDueDosesDetailed(input, { ...query, evaluateCondition });
    expect(detailed.map(d => d.time)).toEqual(expected);
    expect(detailed.map(d => d.source?.administrationIndex)).toEqual(first ? [1, 1, 1, 0] : [0, 0, 0, 1]);
    expect(calls).toEqual(observations);
    calls.length = 0;
    const total = calculateTotalUnits({ ...query, dosage: input, evaluateCondition,
      durationValue: 7, durationUnit: FhirPeriodUnit.Day });
    expect(total.totalUnits).toBe(2);
    expect(calls).toEqual(observations.slice(0, 2));
  }
});

it.each([true, false])("retains tied administrations and checks the inclusive endpoint, guard first %s", first => {
  const a = member("08"), b = member("08", pulse);
  for (const input of views(first ? course(b, a) : course(a, b))) {
    const seen: string[] = [];
    const result = nextDueDosesDetailed(input, { ...query, limit: 2,
      evaluateCondition: (_, time) => { seen.push(time); return true; } });
    expect(seen).toEqual([at("04"), at("06")]);
    expect(result.map(d => d.time)).toEqual([at("04"), at("04")]);
    expect(result.map(d => d.source?.administrationIndex)).toEqual([0, 1]);
    expect(result.map(d => d.administration.amounts?.[0].quantity?.value)).toEqual(first ? [2, 1] : [1, 2]);
  }
});

it("keeps searching if confirmed positions alone cannot fill the request", () => {
  const late = member("22", pulse);
  for (const input of [course(late), course(member("08", undefined, 2), late), course(late, member("08", undefined, 2))]) {
    const result = nextDueDoses(input, { ...query, evaluateCondition: (_, time) => time >= at("20") });
    const dates = [at("20", "22"), at("25", "22")];
    expect(result).toEqual(input.stages[0].administrations.length === 1
      ? [...dates, at("27", "22"), "2027-02-01T22:00:00+00:00"] : [at("04"), at("06"), ...dates]);
  }
});

it("propagates a real evaluator error before an invalid later clock, and otherwise reports that clock", () => {
  const good = member("08"), late = member("22", pulse);
  const error = new Error("third observation");
  for (const input of [course(late, good), course(good, late), course(late, member("25"))]) {
    let thrown: unknown;
    try {
      nextDueDoses(input, { ...query, evaluateCondition: (_, time) => {
        if (time === at("11", "22")) throw error;
        return false;
      } });
    } catch (e) { thrown = e; }
    expect(thrown).toBe(error);
  }
  expect(() => nextDueDoses(course(late, member("25")), { ...query, evaluateCondition: () => true })).toThrow(/clock/i);
});

it("applies exclusions before the evaluation and keeps a late eligible evening after the query floor", () => {
  const input = course(member("08"), { ...member("22", pulse), excludedWeekdays: [FhirDayOfWeek.Wednesday] });
  const seen: string[] = [];
  const due = nextDueDoses(input, { ...query, from: at("06", "18"),
    evaluateCondition: (_, time) => { seen.push(time); return time >= at("18"); } });
  expect(due).toEqual([at("11"), at("13"), at("18"), at("18", "22")]);
  expect(seen).toEqual([at("11", "22"), at("18", "22")]);
});

it.each([true, false])("stops after accepted observations fill the confirmed prefix, guard first %s", first => {
  const morning = member("08"), bedtime = member("22", pulse);
  for (const input of views(first ? course(bedtime, morning) : course(morning, bedtime))) {
    const seen: string[] = [];
    const evaluateCondition = (_: MedicationCondition, time: string) => {
      seen.push(time);
      if (time > at("06", "22")) throw new Error("irrelevant later observation");
      return true;
    };
    const expected = [at("04"), at("04", "22"), at("06"), at("06", "22")];
    expect(nextDueDoses(input, { ...query, evaluateCondition })).toEqual(expected);
    expect(seen).toEqual([at("04", "22"), at("06", "22")]);
    seen.length = 0;
    expect(nextDueDosesDetailed(input, { ...query, evaluateCondition }).map(d => d.time)).toEqual(expected);
    expect(seen).toEqual([at("04", "22"), at("06", "22")]);
  }
});

it("still evaluates a coincident dose at the reduced inclusive endpoint", () => {
  const input = course(member("08"), member("08", pulse));
  const seen: string[] = [];
  const result = nextDueDosesDetailed(input, { ...query, limit: 3,
    evaluateCondition: (_, time) => { seen.push(time); return true; } });
  expect(seen).toEqual([at("04"), at("06")]);
  expect(result.map(d => d.time)).toEqual([at("04"), at("04"), at("06")]);
  expect(result.map(d => d.source?.administrationIndex)).toEqual([0, 1, 0]);
  const error = new Error("observation at a tie");
  expect(() => nextDueDoses(input, { ...query, limit: 3, evaluateCondition: (_, time) => {
    if (time === at("06")) throw error;
    return true;
  } })).toThrow(error);
});
