import { expect, it } from "vitest";
import {
  calculateTotalUnits, EventTiming, FhirDayOfWeek, FhirPeriodUnit, nextDueDoses,
  nextDueDosesDetailed, projectCanonicalCourse, type CanonicalAdministration,
  type CanonicalCourse, type CanonicalRecurrence, type CanonicalStage
} from "../src";

const orderedAt = "2027-01-02T00:00:00Z";
const start = "2027-01-02T12:00:00Z";
const visitDay = "2027-01-04";
const breakfast = "2027-01-04T08:00:00+00:00";
const later = "2027-01-05T08:00:00+00:00";
const day = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };

function dose(value: number, recurrence?: CanonicalRecurrence, explicitEvents?: string[]): CanonicalAdministration {
  return { kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }],
    schedule: { recurrence, explicitEvents } };
}

function beginning(): CanonicalStage {
  return { administrations: [dose(1, { ...day, clocks: ["08:00:00"],
    courseLength: { value: 1, unit: "d", comparator: "~" } })] };
}

function visit(recurrence: CanonicalRecurrence = {}, dates = [visitDay]): CanonicalAdministration {
  return dose(2, { anchors: [EventTiming.Breakfast], ...recurrence }, dates);
}

function check(stages: CanonicalStage[], due: string[], units: number | "timing-required", from = start) {
  const course: CanonicalCourse = { kind: "course", stages };
  const saved = structuredClone(course);
  const projected = projectCanonicalCourse(course);
  expect(course).toStrictEqual(saved);
  const query = { from, orderedAt, timeZone: "UTC", limit: 6, eventClock: { CM: "08:00", ACM: "00:15" } };
  for (const input of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
    const before = structuredClone(input);
    expect(nextDueDoses(input, query)).toEqual(due);
    const detail = nextDueDosesDetailed(input, query);
    expect(detail.map(entry => entry.time)).toEqual(due);
    const supply = () => calculateTotalUnits({ ...query, dosage: input, durationValue: 168, durationUnit: FhirPeriodUnit.Hour });
    if (units === "timing-required") expect(supply).toThrowError(expect.objectContaining({ code: units }));
    else expect(supply().totalUnits).toBe(units);
    expect(input).toStrictEqual(before);
  }
}

it("retains a complete breakfast appointment following a qualified induction", () => {
  check([beginning(), { administrations: [visit()] }], [breakfast], 2);
});

it("keeps the first qualifying appointment when the counted dates were entered in reverse", () => {
  check([beginning(), { administrations: [visit({ count: 1 }, ["2027-01-05", visitDay])] }], [breakfast], 2);
});

it("never resets a counted visit when the query moves to the second date", () => {
  check([beginning(), { administrations: [visit({ count: 1 }, [visitDay, "2027-01-05"])] }],
    [], 0, "2027-01-05T00:00:00Z");
});

it("retains both visits when both dates have remaining allowance", () => {
  check([beginning(), { administrations: [visit({ count: 2 }, [visitDay, "2027-01-05"])] }], [breakfast, later], 4);
});

it("filters the visit by its nominal weekday even when the lead crosses midnight", () => {
  const lead = { anchors: [EventTiming["Before Breakfast"]], offset: 30 };
  check([beginning(), { administrations: [visit({ ...lead, dayOfWeek: [FhirDayOfWeek.Monday] })] }],
    ["2027-01-03T23:45:00+00:00"], 2);
  check([beginning(), { administrations: [visit({ ...lead, dayOfWeek: [FhirDayOfWeek.Sunday] })] }], [], 0);
});

it("does not locate an isolated visit from an incomplete month", () => {
  check([beginning(), { administrations: [visit({}, ["2027-01"])] }], [], 0);
});

it("does not use the query floor to choose a time inside an event offset range", () => {
  check([beginning(), { administrations: [visit({ offsetMin: 15, offsetMax: 45 })] }], [], 0);
});

function undated() {
  return dose(3, { ...day, count: 1, clocks: ["10:00:00"] });
}
function restart(): CanonicalStage {
  return { start: { anchor: "treatment-start", displacement: { value: 4, unit: "d" } },
    administrations: [dose(4, { ...day, count: 1, clocks: ["11:00:00"] })] };
}
const restartTime = "2027-01-06T11:00:00+00:00";

it("reaches the authored restart without opening a parallel undated member", () => {
  check([beginning(), { administrations: [visit(), undated()] }, restart()], [breakfast, restartTime], 6);
});

it("does not use a dated sibling as the completion of the previous phase", () => {
  check([beginning(), { administrations: [visit(), undated()] },
    { start: { anchor: "previous-phase-next-day" }, administrations: [undated()] }],
    [breakfast], 2);
});

it("continues to independently timed visits across a gap and then a treatment-relative start", () => {
  const second = dose(4, undefined, ["2027-01-05T11:00:00Z"]);
  check([beginning(), { administrations: [visit(), undated()] },
    { administrations: [undated(), second] }, restart()],
    [breakfast, "2027-01-05T11:00:00+00:00", restartTime], 10);
});

const datedAtNine = "2027-01-05T09:00:00Z";
const visitAtNine = "2027-01-05T09:00:00+00:00";
const followup = "2027-01-06T09:00:00+00:00";
function nextDay(): CanonicalStage {
  return { start: { anchor: "previous-phase-next-day" },
    administrations: [dose(3, { ...day, count: 1, clocks: ["09:00:00"] })] };
}

it("supplies the breakfast date and independent timestamp in the same visit schedule", () => {
  const course: CanonicalCourse = { kind: "course", stages: [
    beginning(), { administrations: [visit({}, [visitDay, datedAtNine])] }
  ] };
  const projected = projectCanonicalCourse(course);
  const query = { from: "2027-01-04T00:00:00Z", orderedAt, timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 3 };
  for (const input of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
    const saved = structuredClone(input);
    expect(nextDueDoses(input, query)).toEqual([breakfast, visitAtNine]);
    expect(nextDueDosesDetailed(input, query)).toMatchObject([
      { time: breakfast, origins: [{ kind: "date", value: visitDay }, { kind: "anchor", code: "CM" }] },
      { time: visitAtNine, origins: [{ kind: "date", value: datedAtNine }] }
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 48, durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(4);
    expect(input).toStrictEqual(saved);
  }
});

it("opens the next morning after an independently resolved breakfast visit", () => {
  check([beginning(), { administrations: [visit()] }, nextDay()], [breakfast, visitAtNine], 5);
});

it("uses the last actual appointment for a next-day phase even when the timestamp is listed first", () => {
  check([beginning(), { administrations: [visit({}, [datedAtNine, visitDay])] }, nextDay()],
    [breakfast, visitAtNine, followup], 7);
});

it("remembers a completed visit before the requested interval without restarting the count", () => {
  check([beginning(), { administrations: [visit({ count: 1 }, [visitDay, datedAtNine])] }, nextDay()],
    [visitAtNine], 3, "2027-01-04T15:00:00Z");
});

it("does not treat the last known visit as the completion of an unfinished three-dose course", () => {
  check([beginning(), { administrations: [visit({ count: 3 }, [visitDay, datedAtNine])] }, nextDay()],
    [breakfast, visitAtNine], 4);
});

it("keeps the exact visit without completing a phase that still has an unclocked date", () => {
  const stages = [beginning(), { administrations: [dose(2, {}, [visitDay, datedAtNine])] }, nextDay()];
  check(stages, [visitAtNine], "timing-required");
  check(stages, [visitAtNine], 2, "2027-01-05T00:00:00Z");
});

it("requires a resolved first visit before assigning a shared one-visit allowance", () => {
  check([beginning(), { administrations: [dose(2, { count: 1 }, [visitDay, datedAtNine])] }, nextDay()], [], 0);
});
