import { describe, expect, it } from "vitest";
import {
  EventTiming as Q628Event, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, projectCanonicalCourse, type CanonicalCourse
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6296828592 appointment and clock ownership", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day;
  const start = "2027-01-02T00:00:00Z";
  const utc = { orderedAt: start, from: start, timeZone: "UTC", limit: 10 };
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const tab = (value: number): Member => ({ kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }] });
  function projected(course: CanonicalCourse) {
    const result = projectCanonicalCourse(course);
    return [course, fresh(result.fhir), fresh(result.fhirNext)];
  }
  type Input = ReturnType<typeof projected>[number];
  function verify(input: Input, options: typeof utc & { eventClock?: Record<string, string> },
    expected: [string, number][], days: number, tablets: number) {
    const before = structuredClone({ input, options });
    expect(nextDueDoses(input, options)).toEqual(expected.map(([time]) => time));
    const doses = nextDueDosesDetailed(input, options);
    expect(doses.map(dose => [dose.time, dose.administration.amounts[0].quantity?.value])).toEqual(expected);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: days, durationUnit: day }))
      .toMatchObject({ totalUnits: tablets, unit: "tab" });
    expect({ input, options }).toStrictEqual(before);
    return doses.map(dose => dose.origins);
  }

  it("FULL6300431421 I07 keeps one morning dose with an equal frequency maximum", () => {
    for (const maxima of [{}, { frequencyMax: 1 }, { periodMax: 1 }, { frequencyMax: 1, periodMax: 1 }]) {
      const member: Member = { ...tab(1), additionalInstructions: [{ coding: [
        { system: "http://snomed.info/sct", code: "73775008", display: "Morning" }
      ] }], schedule: { recurrence: { ...daily, ...maxima, clockQualifier: Q628Event.Morning,
          clocks: ["09:00:00"], anchors: [Q628Event.Morning] } } };
      for (const input of projected({ kind: "course", stages: [{ administrations: [member] }] })) {
        verify(input, { ...utc, limit: 2, eventClock: { MORN: "08:30" } },
          [["2027-01-02T09:00:00+00:00", 1], ["2027-01-03T09:00:00+00:00", 1]], 1, 1);
      }
    }
  });

  it("FULL6300431421 I17 keeps an early lunch clock without collapsing two prescribed positions", () => {
    for (const [time, frequency] of [["11:30:00", 1], ["12:30:00", 1], ["11:30:00", 2]] as const) {
      const row = { method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { ...daily, frequency, timeOfDay: [time], when: [Q628Event.Lunch] } } };
      const anchor = { kind: "anchor", code: "CD" }, clock = { kind: "clock", clock: time };
      for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })]) {
        const first = "2027-01-02T" + time + "+00:00";
        const second = frequency === 1 ? "2027-01-03T" + time + "+00:00" : "2027-01-02T12:30:00+00:00";
        expect(verify(input, { ...utc, limit: 2, eventClock: { CD: "12:30" } },
          [[first, 1], [second, 1]], 1, frequency))
          .toEqual(frequency === 1 ? [[anchor, clock], [anchor, clock]] : [[clock], [anchor]]);
      }
    }
  });

  it("keeps the qualified morning clock on supplied core fields and distinguishes a genuine range", () => {
    for (const maxima of [{ frequencyMax: 1 }, { periodMax: 1 }, { frequencyMax: 1, periodMax: 1 }]) {
      const row = {
        additionalInstruction: [{ coding: [{ system: "http://snomed.info/sct", code: "73775008", display: "Morning" }] }],
        timing: { repeat: { ...daily, ...maxima, timeOfDay: ["09:00:00"], when: [Q628Event.Morning] } },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
      };
      for (const input of [fresh([row]), fresh({ step: [{ component: [row] }] })]) {
        const before = structuredClone(input);
        const order = importCanonicalCourse(input);
        expect(order.stages[0].administrations[0].schedule?.recurrence)
          .toMatchObject({ ...maxima, clockQualifier: Q628Event.Morning });
        expect(verify(input, { ...utc, limit: 2, eventClock: { MORN: "08:30" } },
          [["2027-01-02T09:00:00+00:00", 1], ["2027-01-03T09:00:00+00:00", 1]], 1, 1))
          .toEqual([0, 1].map(() => [{ kind: "anchor", code: "MORN" }, { kind: "clock", clock: "09:00:00" }]));
        expect(input).toStrictEqual(before);
      }
    }
    const timing = { repeat: { ...daily, frequencyMax: 2, when: [Q628Event.Morning], timeOfDay: ["09:00:00"] } };
    expect(importCanonicalCourse([{ timing }]).stages[0].administrations[0].schedule?.recurrence)
      .not.toHaveProperty("clockQualifier");
  });

  it("keeps an independent lunch clock bridge separate from an early lunch qualifier", () => {
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { ...daily, frequency: 2, when: [Q628Event.Lunch], extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-timing-additional-clock", valueTime: "11:30:00"
      }] } } };
    for (const input of [fresh([row]), fresh({ step: [{ component: [row] }] })]) {
      expect(verify(input, { ...utc, limit: 2, eventClock: { CD: "12:30" } },
        [["2027-01-02T11:30:00+00:00", 1], ["2027-01-02T12:30:00+00:00", 1]], 1, 2))
        .toEqual([[{ kind: "clock", clock: "11:30:00" }], [{ kind: "anchor", code: "CD" }]]);
    }
  });
});
