import { expect, it } from "vitest";
import { FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed, projectCanonicalCourse } from "../src";
import type { CanonicalCourse, MedicationCondition } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };
const pulse: MedicationCondition = { kind: "measurement", name: "pulse", operation: "lt", value: 60, text: "pulse < 60" };
const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
  kind: "administration", amounts: [{ quantity: { value: 1, unit: "g" } }], predicate: pulse,
  schedule: { recurrence: { frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Day } }
}] }] };
const { fhir, fhirNext } = projectCanonicalCourse(course);
const config = { frequencyDefaults: { byFrequency: { "freq:3/d": ["20:00", "08:00", "12:00", "12:00"] } } };
const stamp = (day: number, hour: string) => `2027-01-${day < 10 ? "0" : ""}${day}T${hour}:00:00+00:00`;

it("keeps configured clocks and origins on both sides of a partial day when the condition changes", () => {
  for (const value of [course, fhir, fhirNext]) {
    const seen: string[] = [];
    const options = { ...query, config, evaluateCondition: (_: MedicationCondition, at: string) => {
      seen.push(at);
      return at >= stamp(9, "12");
    } };
    const expected = [stamp(9, "12"), stamp(9, "20")];
    expect(nextDueDoses(value, options)).toEqual(expected);
    const sequence = seen.slice();
    seen.length = 0;
    const detailed = nextDueDosesDetailed(value, options);
    expect(detailed.map(d => d.time)).toEqual(expected);
    expect(seen).toEqual(sequence);
    expect(seen.slice(-3)).toEqual([stamp(9, "08"), ...expected]);
    expect(detailed[0].origins).toContainEqual({ kind: "configured-clock", clock: "12:00:00" });
  }
});

it("keeps a live answer and propagates a provider error when a larger frequency batch revisits a clock", () => {
  for (const value of [course, fhir, fhirNext]) {
    const seen: string[] = [];
    const options = { ...query, config, evaluateCondition: (_: MedicationCondition, at: string) => {
      seen.push(at);
      return seen.length > 16 ? true : undefined;
    } };
    expect(nextDueDoses(value, options)).toEqual([stamp(4, "08"), stamp(4, "12")]);
    expect(seen.slice(15)).toEqual([stamp(9, "08"), stamp(4, "08"), stamp(4, "12")]);
    const error = new Error("second observation");
    let calls = 0, thrown: unknown;
    try {
      nextDueDosesDetailed(value, { ...query, config, evaluateCondition: () => {
        if (++calls === 17) throw error;
        return false;
      } });
    } catch (e) { thrown = e; }
    expect(thrown).toBe(error);
    expect(calls).toBe(17);
  }
});
