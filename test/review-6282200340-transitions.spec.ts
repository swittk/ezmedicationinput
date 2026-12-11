import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, parseSig, importCanonicalCourse, toFhirR5Dosages, toDosageDetails,
  nextDueDoses, nextDueDosesDetailed, calculateTotalUnits, type FhirDosage, type CanonicalCourse
} from "../src";
import * as Q901 from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const forms = ["native", "r5", "r6"] as const;
const independentInput = (row: FhirDosage, form: typeof forms[number]) =>
  form === "native" ? importCanonicalCourse(row) : form === "r6" ? fresh(toDosageDetails([row])) : fresh(row);
const parsedViews = (source: string) => {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
};
describe("FULL6282200340 complete transition and cadence ownership", () => {
  const day = FhirPeriodUnit.Day, hour = FhirPeriodUnit.Hour;
  const daily = () => ({ frequency: 1, period: 1, periodUnit: day });
  const start = "2027-01-02T00:00:00Z";
  const utc = { orderedAt: start, from: start, timeZone: "UTC", limit: 8 };
  const clip = (value = 1) => ({ value, unit: "d", comparator: "~" as const });
  const first = "2027-01-02T08:00:00+00:00", appointment = "2027-01-04T09:00:00+00:00";
  const views = (course: CanonicalCourse) => {
    const output = Q901.projectCanonicalCourse(course);
    return [course, fresh(output.fhir), fresh(output.fhirNext)];
  };
  const due = (input: ReturnType<typeof views>[number], options: typeof utc & {
    priorDoseTimes?: string[]; priorCount?: number
  }, points: [string, number][], unit: string) => {
    const saved = structuredClone(options);
    expect(nextDueDoses(input, options)).toStrictEqual(points.map(([time]) => time));
    expect(nextDueDosesDetailed(input, options).map(item => [
      item.time, item.administration.amounts?.[0].quantity?.value, item.administration.amounts?.[0].quantity?.unit
    ])).toStrictEqual(points.map(([time, value]) => [time, value, unit]));
    expect(options).toStrictEqual(saved);
  };

  it("I05 keeps the exact January appointment before an unresolved February in either list order", () => {
    for (const reverse of [false, true]) {
      const events = ["2027-01-04T09:00:00Z", "2027-02"];
      if (reverse) events.reverse();
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{
          kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
          schedule: { recurrence: { ...daily(), clocks: ["08:00:00"], courseLength: clip() } }
        }] },
        { administrations: [{
          kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
          schedule: { explicitEvents: events }
        }] }
      ] };
      const original = structuredClone(course);
      for (const input of views(course)) {
        const saved = structuredClone(input);
        expect(importCanonicalCourse(input).stages[1].administrations[0].schedule?.explicitEvents).toEqual(events);
        due(input, utc, [[first, 1], [appointment, 2]], "tab");
        due(input, { ...utc, from: "2027-02-01T00:00:00Z" }, [], "tab");
        expect(calculateTotalUnits({ dosage: input, ...utc, durationValue: 72, durationUnit: hour }))
          .toMatchObject({ totalUnits: 3, unit: "tab" });
        expect(() => calculateTotalUnits({ dosage: input, ...utc, from: "2027-02-01T00:00:00Z",
          durationValue: 24, durationUnit: hour })).toThrowError(expect.objectContaining({ code: "timing-required" }));
        expect(input).toStrictEqual(saved);
      }
      expect(course).toStrictEqual(original);
    }
  });

  it("I06 distinguishes a clipped shared-count subtotal from an unresolved NEXT and disjoint zero", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { ...daily(), clocks: ["08:00:00"], courseLength: clip(),
          sharedCount: { groupId: "induction", count: 2 } } }
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
        schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const original = structuredClone(course);
    for (const input of views(course)) {
      const saved = structuredClone(input);
      const supply = (from: string, durationValue: number) => calculateTotalUnits({
        dosage: input, ...utc, from, durationValue, durationUnit: hour
      });
      due(input, utc, [[first, 1]], "tab");
      const known = supply(start, 48);
      expect(known).toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(known.explanation).toContain("Later stages were not counted");
      expect(supply("2027-01-02T12:00:00Z", 12).totalUnits).toBe(0);
      expect(() => supply("2027-01-03T00:00:00Z", 24))
        .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect(input).toStrictEqual(saved);
    }
    expect(course).toStrictEqual(original);
  });

  it("I07 spends dated use once and closes the phase after the last admitted twelve-hour infusion", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", sourceMember: 0, amounts: [{ quantity: { value: 250, unit: "mL" } }],
        schedule: { explicitEvents: ["2027-01-02T14:00:00Z", "2027-01-03T14:00:00Z"],
          recurrence: { courseLength: clip(2), occurrenceDuration: 12, occurrenceDurationUnit: hour, countMax: 2 } }
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 500, unit: "mL" } }],
        schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const original = structuredClone(course), dose = "2027-01-02T14:00:00+00:00";
    for (const input of views(course)) {
      const saved = structuredClone(input);
      for (const history of ["in-phase", "absent", "earlier", "explicit-zero"]) {
        const selected = { ...utc, from: "2027-01-02T01:00:00Z",
          ...(history === "absent" ? {} : {
            priorDoseTimes: [history === "earlier" ? "2027-01-01T23:30:00Z" : "2027-01-02T00:30:00Z"]
          }), ...(history === "explicit-zero" ? { priorCount: 0 } : {}) };
        const prior = structuredClone(selected);
        if (history === "in-phase") due(input, selected, [[dose, 250], [appointment, 500]], "mL");
        else due(input, selected, [[dose, 250], ["2027-01-03T14:00:00+00:00", 250],
          ["2027-01-05T09:00:00+00:00", 500]], "mL");
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 72, durationUnit: hour }))
          .toMatchObject({ totalUnits: history === "in-phase" ? 750 : 500, unit: "mL" });
        expect(selected).toStrictEqual(prior);
      }
      expect(input).toStrictEqual(saved);
    }
    expect(course).toStrictEqual(original);
  });

  it("I12 restores a complete three-position same-times successor after a selective breakfast hold", () => {
    const source = "Take 1 tablet three times daily 30 minutes before or 1 hour after breakfast and dinner at 20:00 for 7 days; hold the before-breakfast dose if dizzy; then take 2 tablets at the same times for 7 days.";
    for (const input of parsedViews(source)) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const prior = course.stages[0].administrations, next = course.stages[1].administrations;
      expect(prior.find(x => x.schedule?.recurrence?.anchors?.[0] === "ACM")?.predicate)
        .toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
      expect(prior.filter(x => x.predicate)).toHaveLength(1);
      expect(next.every(x => !x.predicate)).toBe(true);
      expect(next.filter(x => !x.choice)).toHaveLength(1);
      expect(next.find(x => !x.choice)?.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      for (const member of next) {
        expect(member.amounts[0].quantity).toMatchObject({ value: 2, unit: "tab" });
        expect(member.schedule?.recurrence?.courseLength?.value).toBe(7);
      }
      for (const after of [false, true]) {
        const anchors = after ? ["PCM", "PCV"] : ["ACM", "ACV"];
        const branch = prior.find(member => member.schedule?.recurrence?.anchors?.[0] === anchors[0])!.choice!;
        const members = next.filter(member => member.choice?.branchId === branch.branchId);
        // The targeted hold partitions rows, not the chronological order of administrations.
        const positions = members.map(item => item.schedule!.recurrence!.anchors!).reduce((a, b) => a.concat(b), [] as string[]);
        expect(positions).toHaveLength(2);
        expect(positions).toEqual(expect.arrayContaining(anchors));
        for (const member of members) {
          expect(member.choice).toStrictEqual(branch);
          expect(member.schedule?.recurrence?.offset).toBe(after ? 60 : 30);
        }
        const times = after ? ["09:00", "19:00", "20:00"] : ["07:30", "17:30", "20:00"];
        const options = { from: "2027-01-08T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3,
          eventClock: { CM: "08:00", CV: "18:00" }, alternativeChoices: { [branch.groupId]: branch.branchId } };
        const before = structuredClone(options);
        const dueTimes = times.map(t => "2027-01-08T" + t + ":00+00:00");
        expect(nextDueDoses(input, options)).toStrictEqual(dueTimes);
        expect(nextDueDosesDetailed(input, options).map(item => [
          item.time, item.administration.amounts[0].quantity?.value, item.administration.amounts[0].quantity?.unit
        ])).toStrictEqual(dueTimes.map(time => [time, 2, "tab"]));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: day }))
          .toMatchObject({ totalUnits: 42, unit: "tab" });
        expect(options).toStrictEqual(before);
      }
      expect(input).toStrictEqual(saved);
    }
  });

  it("I14 preserves independent twice-daily bedtime and clock positions and an unqualified clock", () => {
    for (const independent of [true, false]) {
      const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: independent ? 2 : 1, period: 1, periodUnit: day,
          timeOfDay: ["22:00:00"], ...(independent ? { when: [Q901.EventTiming["Before Sleep"]] } : {}) } } };
      for (const form of forms) {
        const input = independentInput(row, form), before = structuredClone(input);
        const options = { ...utc, limit: independent ? 2 : 1, eventClock: { HS: "21:00" } };
        const expected = independent ? ["21:00", "22:00"] : ["22:00"];
        expect(nextDueDoses(input, options)).toEqual(expected.map(t => "2027-01-02T" + t + ":00+00:00"));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: day }))
          .toMatchObject({ totalUnits: independent ? 2 : 1, unit: "tab" });
        expect(input).toStrictEqual(before);
      }
    }
  });
});

describe("FULL6292439675 known doses across a clipped transition", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const start = "2027-01-02T00:00:00Z";
  const noon = "2027-01-02T12:00:00Z";
  const jan4 = "2027-01-04T00:00:00Z";
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const tablets = (value: number) => [{ quantity: { value, unit: "tab" } }];
  const induction = (shared = false): Member => ({
    kind: "administration", amounts: tablets(1), schedule: { recurrence: {
      ...daily, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" },
      ...(shared ? { sharedCount: { groupId: "induction", count: 2 } } : {})
    } }
  });
  const later = (): Member => ({ kind: "administration", amounts: tablets(3),
    schedule: { recurrence: { ...daily, clocks: ["20:00:00"], count: 1 } } });
  const parallel = (member: Member): CanonicalCourse => ({ kind: "course", stages: [
    { administrations: [induction(true), member] },
    { start: { anchor: "previous-phase-next-day" }, administrations: [later()] }
  ] });
  function views(course: CanonicalCourse) {
    const projection = Q901.projectCanonicalCourse(course);
    return [course, fresh(projection.fhir), fresh(projection.fhirNext)];
  }
  type Input = ReturnType<typeof views>[number];
  const utc = { timeZone: "UTC", orderedAt: start, limit: 8 };
  function due(input: Input, from: string, expected: [string, number][]) {
    const options = { ...utc, from };
    const before = structuredClone(options);
    expect(nextDueDoses(input, options)).toEqual(expected.map(([time]) => time));
    expect(nextDueDosesDetailed(input, options).map(item => [
      item.time, item.administration.amounts?.[0].quantity?.value, item.administration.amounts?.[0].quantity?.unit
    ])).toEqual(expected.map(([time, amount]) => [time, amount, "tab"]));
    expect(options).toStrictEqual(before);
  }
  function supply(input: Input, from: string, durationValue = 24, frequencyDefaults?: typeof query.frequencyDefaults) {
    const options = { ...utc, from, durationValue, durationUnit: FhirPeriodUnit.Hour, frequencyDefaults };
    const before = structuredClone(options);
    try {
      return calculateTotalUnits({ dosage: input, ...options });
    } finally {
      expect(options).toStrictEqual(before);
    }
  }
  const unresolved = expect.objectContaining({ code: "course-duration-unresolved" });

  it("I05 keeps the February visit and January uncertainty in either event order", () => {
    const exact = "2027-02-04T09:00:00Z", feb4 = "2027-02-04T00:00:00Z";
    for (const events of [["2027-01", exact], [exact, "2027-01"]]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [induction()] },
        { administrations: [{ kind: "administration", amounts: tablets(2), schedule: { explicitEvents: events } }] }
      ] };
      for (const input of views(course)) {
        const saved = structuredClone(input);
        expect(importCanonicalCourse(input).stages[1].administrations[0].schedule?.explicitEvents).toEqual(events);
        due(input, feb4, [["2027-02-04T09:00:00+00:00", 2]]);
        expect(supply(input, feb4)).toMatchObject({ totalUnits: 2, unit: "tab" });
        expect(() => supply(input, jan4)).toThrowError(expect.objectContaining({ code: "timing-required" }));
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("I06 requires a real predecessor for an appointment's relative end", () => {
    const visit: Member = { kind: "administration", amounts: tablets(2),
      schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] } };
    const bounded: Member = { ...visit, phaseEnd: {
      anchor: "previous-phase-end", displacement: { value: 1, unit: "d" }
    } };
    for (const group of [[bounded, later()], [later(), bounded], [bounded]]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [induction()] }, { administrations: group }
      ] };
      for (const input of views(course)) {
        const saved = structuredClone(input);
        due(input, start, [["2027-01-02T08:00:00+00:00", 1]]);
        expect(supply(input, start, 72)).toMatchObject({ totalUnits: 1, unit: "tab" });
        expect(() => supply(input, jan4)).toThrowError(unresolved);
        expect(input).toStrictEqual(saved);
      }
    }
    for (const proved of [true, false]) {
      const first = induction();
      if (proved) first.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [first] }, { administrations: proved ? [bounded] : [visit, later()] }
      ] };
      for (const input of views(course)) {
        const saved = structuredClone(input);
        due(input, jan4, [["2027-01-04T09:00:00+00:00", 2]]);
        expect(supply(input, jan4)).toMatchObject({ totalUnits: 2, unit: "tab" });
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("I07 counts available PRN tablets before rejecting empty timed supply", () => {
    const course = parallel({ kind: "administration", amounts: tablets(2), asNeeded: true,
      schedule: { recurrence: { occurrenceCap: { max: 1, period: 1, periodUnit: FhirPeriodUnit.Day },
        courseLength: { value: 1, unit: "d" } } } });
    for (const input of views(course)) {
      const saved = structuredClone(input);
      due(input, start, [["2027-01-02T08:00:00+00:00", 1]]);
      const known = supply(input, noon);
      expect(known).toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "maximum" });
      expect(known.explanation?.match(/Later stages were not counted/g)).toHaveLength(1);
      expect(() => supply(input, "2027-01-03T00:00:00Z")).toThrowError(unresolved);
      expect(input).toStrictEqual(saved);
    }
  });

  it("I08 compares the authored 14:00 visit with an empty upper clock plan", () => {
    const frequencyDefaults = { byFrequency: { "freq:2/d": ["08:00", "10:00"] } };
    const course = parallel({ kind: "administration", amounts: tablets(2),
      schedule: { recurrence: { ...daily, frequencyMax: 2, clocks: ["14:00:00"],
        courseLength: { value: 1, unit: "d" } } } });
    for (const input of views(course)) {
      const saved = structuredClone(input);
      due(input, noon, [["2027-01-02T14:00:00+00:00", 2]]);
      const known = supply(input, noon, 24, frequencyDefaults);
      expect(known).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(known.explanation?.match(/Later stages were not counted/g)).toHaveLength(1);
      expect(() => supply(input, "2027-01-02T15:00:00Z", 24, frequencyDefaults)).toThrowError(unresolved);
      expect(supply(input, start, 24, frequencyDefaults)).toMatchObject({ totalUnits: 5, unit: "tab" });
      expect(input).toStrictEqual(saved);
    }
  });
});
