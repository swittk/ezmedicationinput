import { describe, expect, it } from "vitest";
import { calculateTotalUnits, nextDueDoses, nextDueDosesDetailed, projectCanonicalCourse,
  type CanonicalCourse } from "../src";
import { EventTiming as Q628Event, FhirPeriodUnit } from "../src/types";

const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input)) as T;

describe("FULL6302684421 appointment, restart and clock ownership", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day;
  const start = "2027-01-02T00:00:00Z";
  const utc = { orderedAt: start, from: start, limit: 10, timeZone: "UTC" };
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const tablet = (value: number): Member => ({ kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }] });
  const induction = (cap: boolean): Member => ({ ...tablet(1), schedule: { recurrence: {
    ...daily, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" },
    ...(cap ? { count: 2 } : {})
  } } });
  function forms(course: CanonicalCourse) {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  }
  function verify(input: ReturnType<typeof forms>[number], options: typeof utc & { eventClock?: Record<string, string> },
    expected: [string, number][], days: number, tablets: number | string) {
    const before = structuredClone({ input, options });
    expect(nextDueDoses(input, options)).toEqual(expected.map(([time]) => time));
    const details = nextDueDosesDetailed(input, options);
    expect(details.map(d => [d.time, d.administration.amounts![0].quantity?.value])).toEqual(expected);
    const supply = () => calculateTotalUnits({ dosage: input, ...options, durationValue: days, durationUnit: day });
    if (typeof tablets === "string") expect(supply).toThrowError(expect.objectContaining({ code: tablets }));
    else expect(supply()).toMatchObject({ totalUnits: tablets, unit: "tab" });
    expect({ input, options }).toStrictEqual(before);
  }

  it("I03 keeps January's precise appointment beside a later partial breakfast date", () => {
    const at = "2027-01-04T09:00:00Z", month = "2027-02";
    for (const explicitEvents of [[at, month], [month, at]]) {
      const visit: Member = { ...tablet(2), schedule: { explicitEvents, recurrence: { anchors: [Q628Event.Breakfast] } } };
      for (const input of forms({ kind: "course", stages: [
        { administrations: [induction(false)] }, { administrations: [visit] }
      ] })) {
        const options = { ...utc, from: "2027-01-04T00:00:00Z", eventClock: { CM: "08:00" } };
        verify(input, options, [["2027-01-04T09:00:00+00:00", 2]], 1, 2);
        verify(input, options, [["2027-01-04T09:00:00+00:00", 2]], 32, "timing-required");
      }
    }
  });

  it("I04 retains a treatment-relative restart across two unresolved NEXT stages", () => {
    const one = (amount: number, clock: string): Member => ({ ...tablet(amount),
      schedule: { recurrence: { ...daily, count: 1, clocks: [clock] } } });
    for (const input of forms({ kind: "course", stages: [
      { administrations: [induction(true)] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [one(2, "09:00:00")] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [one(3, "12:00:00")] },
      { start: { anchor: "treatment-start", displacement: { value: 5, unit: day } }, administrations: [one(2, "09:00:00")] }
    ] })) {
      verify(input, utc, [["2027-01-02T08:00:00+00:00", 1], ["2027-01-07T09:00:00+00:00", 2]], 6, 3);
      verify(input, { ...utc, from: "2027-01-07T00:00:00Z" }, [["2027-01-07T09:00:00+00:00", 2]], 1, 2);
    }
  });

  it("I05 keeps the evening dose after a noon order without inventing a morning time", () => {
    const dose: Member = { ...tablet(1), schedule: { recurrence: {
      ...daily, frequency: 2, count: 2, anchors: [Q628Event.Morning], clocks: ["20:00:00"]
    } } };
    for (const input of forms({ kind: "course", stages: [{ administrations: [dose] }] })) {
      const orderedAt = "2027-01-02T12:00:00Z";
      for (const from of [orderedAt, "2027-01-02T13:00:00Z"])
        verify(input, { ...utc, orderedAt, from, limit: 1 }, [["2027-01-02T20:00:00+00:00", 1]], 1, "timing-required");
      verify(input, { ...utc, orderedAt, from: "2027-01-02T13:00:00Z", limit: 2, eventClock: { MORN: "08:00" } },
        [["2027-01-02T20:00:00+00:00", 1], ["2027-01-03T08:00:00+00:00", 1]], 1, 2);
    }
  });

  it("I13 keeps zero offset and one before-breakfast clock at one daily dose", () => {
    for (const offset of [{ offset: 0 }, {}]) {
      const dose: Member = { ...tablet(1), schedule: { recurrence: {
        ...daily, anchors: [Q628Event["Before Breakfast"]], clocks: ["09:00:00"], ...offset
      } } };
      for (const input of forms({ kind: "course", stages: [{ administrations: [dose] }] })) {
        verify(input, { ...utc, limit: 2 }, [["2027-01-02T09:00:00+00:00", 1], ["2027-01-03T09:00:00+00:00", 1]], 2, 2);
      }
    }
  });
});
