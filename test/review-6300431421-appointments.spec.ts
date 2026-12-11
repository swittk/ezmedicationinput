import { describe, expect, it } from "vitest";
import {
  EventTiming as Q628Event, FhirPeriodUnit, calculateTotalUnits,
  nextDueDoses, nextDueDosesDetailed, projectCanonicalCourse, type CanonicalCourse
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6296828592 appointment and clock ownership", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day;
  const start = "2027-01-02T00:00:00Z", jan4 = "2027-01-04T00:00:00Z";
  const utc = { orderedAt: start, from: start, timeZone: "UTC", limit: 10 };
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const tab = (value: number): Member => ({ kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }] });
  const induction = (): Member => ({ ...tab(1), schedule: { recurrence: {
    ...daily, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" }
  } } });
  const breakfast = (explicitEvents: string[]): Member => ({ ...tab(2), schedule: {
    explicitEvents, recurrence: { anchors: [Q628Event.Breakfast] }
  } });
  const visitOptions = { ...utc, from: jan4, eventClock: { CM: "08:00" } };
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

  it("FULL6300431421 I05 keeps exact appointments beside an unresolved dated breakfast range", () => {
    const jan5 = "2027-01-05", appointment = "2027-01-04T09:00:00Z";
    for (const explicitEvents of [[appointment, jan5], [jan5, appointment]]) {
      const visit: Member = { ...tab(2), schedule: { explicitEvents,
        recurrence: { anchors: [Q628Event["After Breakfast"]], offsetMin: 30, offsetMax: 60 } } };
      for (const input of projected({ kind: "course", stages: [
        { administrations: [induction()] }, { administrations: [visit] }
      ] })) {
        verify(input, visitOptions, [["2027-01-04T09:00:00+00:00", 2]], 1, 2);
        const request = { dosage: input, ...visitOptions, durationValue: 2, durationUnit: day };
        const before = structuredClone(request);
        expect(() => calculateTotalUnits(request)).toThrowError(expect.objectContaining({ code: "timing-required" }));
        expect(request).toStrictEqual(before);
      }
    }
  });

  it("FULL6300431421 I06 crosses unresolved NEXT only for a later independent treatment start", () => {
    const first: Member = { ...tab(1), schedule: { recurrence: { ...daily, count: 2, clocks: ["08:00:00"],
      courseLength: { value: 1, unit: "d", comparator: "~" } } } };
    const dependent: Member = { ...tab(4), schedule: { recurrence: { ...daily, count: 1, clocks: ["12:00:00"] } } };
    const last: Member = { ...tab(2), schedule: { recurrence: { ...daily, count: 1, clocks: ["09:00:00"] } } };
    for (const input of projected({ kind: "course", stages: [
      { administrations: [first] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [dependent] },
      { start: { anchor: "treatment-start", displacement: { value: 3, unit: day } }, administrations: [last] }
    ] })) {
      verify(input, utc, [["2027-01-02T08:00:00+00:00", 1], ["2027-01-05T09:00:00+00:00", 2]], 4, 3);
      verify(input, { ...utc, from: "2027-01-05T00:00:00Z" }, [["2027-01-05T09:00:00+00:00", 2]], 1, 2);
    }
  });
});
