import { describe, expect, it } from "vitest";
import { areDosagesEquivalent, calculateTotalUnits, compareDosages, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig,
  projectCanonicalCourse, toFhirR5Dosages } from "../src";
import type { CanonicalAdministration, CanonicalCourse, CanonicalRecurrence } from "../src";
import { AdviceArgumentRole as Role, AdviceForce, AdviceRelation as Rel, EventTiming as Event,
  FhirDayOfWeek as Day, FhirPeriodUnit as Period, type AdviceFrame, type MedicationCondition } from "../src/types";
import { realizeInstructionAction } from "../src/instruction-graph";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";

const start = "2027-01-04T00:00:00Z";
const week = { from: start, orderedAt: start, timeZone: "UTC", durationValue: 7, durationUnit: Period.Day,
  limit: 16, eventClock: { MORN: "08:00", HS: "21:00", ACM: "07:30" } };
const pulse: MedicationCondition = { kind: "not", condition: { kind: "measurement", name: "pulse",
  registeredMeasurement: true, operation: "lt", value: 60, text: "pulse < 60" } };

function views(recurrence: CanonicalRecurrence, target?: CanonicalAdministration["conditionTarget"], coded = false) {
  const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
    kind: "administration", amounts: [{ quantity: { value: target?.dose?.value ?? 1, unit: "tab" } }],
    method: { text: "Take" }, schedule: { recurrence, code: coded ? { text: "QD", coding: [
      { system: "urn:ezmedicationinput:CodeSystem:timing-shorthand", code: "QD" }
    ] } : undefined }, ...(target && { conditionAllocationUnresolved: true,
      conditionTarget: { allocationUnresolved: true, dose: { value: 1, unit: "tab" }, ...target } })
  }] }] };
  const p = projectCanonicalCourse(course);
  return [course, ...[p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(wire => importCanonicalCourse(JSON.parse(JSON.stringify(wire))))];
}

describe("selecting an existing administration without splitting its dose", () => {
  it("keeps all seven bedtimes and evaluates only morning visits", () => {
    for (const dosage of views({ anchors: [Event["Before Sleep"]], clocks: ["08:00:00"] },
      { dose: { value: 3, unit: "tab" }, timeOfDay: ["08:00:00"], condition: pulse })) {
      expect(dosage.stages[0].administrations[0].conditionTarget?.condition).toEqual(pulse);
      for (const allowed of [true, false, undefined]) {
        const query = { ...week, evaluateCondition: (_: MedicationCondition, at: string) => {
          expect(at.slice(11, 16)).toBe("08:00");
          return allowed;
        } };
        const due = nextDueDoses(dosage, query).filter(t => t < "2027-01-11");
        expect(due.map(t => t.slice(11, 16))).toEqual(Array(7).fill(allowed ? ["08:00", "21:00"] : ["21:00"]).flat());
        const supply = () => calculateTotalUnits({ dosage, ...query });
        if (allowed === undefined) expect(supply).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
        else expect(supply().totalUnits).toBe(allowed ? 42 : 21);
      }
    }
  });

  it("selects Monday bedtime without affecting Monday morning or Thursday", () => {
    for (const dosage of views({ anchors: [Event.Morning, Event["Before Sleep"]], dayOfWeek: [Day.Monday, Day.Thursday] },
      { when: [Event["Before Sleep"]], excludedWeekdays: [Day.Monday], condition: pulse })) {
      const options = { ...week, evaluateCondition: () => false };
      expect(nextDueDoses(dosage, options).slice(0, 3).map(t => t.slice(8, 16))).toEqual(["04T08:00", "07T08:00", "07T21:00"]);
      expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(3);
      expect(calculateTotalUnits({ dosage, ...week, evaluateCondition: () => true }).totalUnits).toBe(4);
    }
  });

  it("leaves a morning dose unresolved whichever of two morning clocks the query reaches", () => {
    const weekly = { frequency: 1, period: 1, periodUnit: Period.Week, dayOfWeek: [Day.Monday, Day.Tuesday] };
    const daily = { frequency: 2, period: 1, periodUnit: Period.Day };
    const clocks = ["08:00:00", "09:00:00"], target = { when: [Event.Morning], condition: pulse };
    const at = (time: string) => "2027-01-04T" + time + ":00Z";
    const supply = (dosage: CanonicalCourse, from: string, orderedAt: string | undefined, hours: number) =>
      calculateTotalUnits({ ...week, dosage, from: at(from), orderedAt, durationValue: hours, durationUnit: Period.Hour,
        evaluateCondition: () => false }).totalUnits;
    // The weekly allowance or the query start hides one of the two visits.
    for (const [recurrence, from, orderedAt] of [[weekly, "07:30", start], [daily, "08:30", undefined]] as const)
      for (const hours of [1, 2, 5]) for (const dosage of views({ ...recurrence, clocks }, target))
        expect(() => supply(dosage, from, orderedAt, hours))
          .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    // An order after the first clock, or a single morning clock, leaves one candidate.
    for (const dosage of views({ ...daily, clocks }, target)) expect(supply(dosage, "08:30", at("08:30"), 1)).toBe(0);
    for (const dosage of views({ ...weekly, clocks: clocks.slice(0, 1) }, target)) expect(supply(dosage, "07:30", start, 1)).toBe(0);
    for (const dosage of views({ ...daily, clocks: ["09:00:00", "20:00:00"] }, target))
      expect(supply(dosage, "08:30", undefined, 12)).toBe(1);
  });

  it("stops weekly evaluation once the requested visit is admitted", () => {
    const recurrence = { frequency: 1, period: 1, periodUnit: Period.Week,
      dayOfWeek: [Day.Monday, Day.Thursday], clocks: ["08:00:00"] };
    for (const dosage of views(recurrence, { when: [Event.Morning], condition: pulse })) {
      const evaluated: string[] = [];
      const visits = nextDueDosesDetailed(dosage, { ...week, limit: 1, evaluateCondition: (_, at) => {
        evaluated.push(at.slice(8, 16));
        return evaluated.length > 1;
      } });
      expect(visits.map(visit => visit.time.slice(8, 16))).toEqual(["07T08:00"]);
      expect(evaluated).toEqual(["04T08:00", "07T08:00"]);
    }
  });

  it.each([
    { target: { when: [Event["Before Breakfast"]] }, time: "07:30:00" },
    { target: { when: [Event["Before Breakfast"]], offset: 15 }, time: "07:15:00" },
    { target: { clockLimit: { relation: Rel.Before, time: "20:00:00", quantity: { value: 30, unit: "min" } } }, time: "19:30:00" },
    { target: { clockLimit: { relation: Rel.After, time: "19:00:00", quantity: { value: 30, unit: "min" } } }, time: "19:30:00" },
    { target: { timeOfDay: ["08:00:00"] }, time: "08:00:00" },
  ] as { target: NonNullable<CanonicalAdministration["conditionTarget"]>; time: string }[])(
    "applies only the selected time $time and honors weekday restrictions", ({ target, time }) => {
      for (const day of [undefined, Day.Friday]) for (const dosage of views({ clocks: [time, "21:00:00"] },
        { ...target, excludedWeekdays: day ? [day] : undefined })) {
        const due = nextDueDoses(dosage, week).filter(t => t < "2027-01-11");
        expect(due.filter(t => t.includes("T21:00"))).toHaveLength(7);
        expect(due.filter(t => !t.includes("T21:00")).map(t => t.slice(8, 10)))
          .toEqual(day ? ["04", "05", "06", "07", "09", "10"] : []);
        expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(day ? 13 : 7);
      }
    });

  it("does not choose one of two morning doses or withhold an undivided partial amount", () => {
    for (const dosage of views({ clocks: ["08:00:00", "09:00:00"] }, { when: [Event.Morning] }))
      expect(() => nextDueDoses(dosage, week)).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    for (const dosage of views({ clocks: ["08:00:00", "21:00:00"] }, { timeOfDay: ["08:00:00"] })) {
      const dose = dosage.stages[0].administrations[0];
      const partial = { ...dose, amounts: [{ quantity: { value: 2, unit: "tab" } }] };
      expect(() => calculateTotalUnits({ ...week, dosage: { kind: "course", stages: [{ administrations: [partial] }] } }))
        .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });

  it("never guesses a missing event clock or drops an unrelated visit", () => {
    for (const dosage of views({ clocks: ["08:00:00", "21:00:00"] }, { when: [Event["Before Breakfast"]] })) {
      expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(14);
      for (const read of [() => nextDueDoses(dosage, { ...week, eventClock: {} }),
        () => calculateTotalUnits({ dosage, ...week, eventClock: {} })])
        expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });

  it("selects the written morning clock when the clinic's morning default differs", () => {
    for (const clocks of [["09:00:00", "21:00:00"], ["09:00:00"]])
      for (const dosage of views({ clocks }, { when: [Event.Morning] })) {
        const due = nextDueDoses(dosage, week).filter(t => t < "2027-01-11");
        expect(due.map(t => t.slice(11, 16))).toEqual(clocks.length > 1 ? Array(7).fill("21:00") : []);
        expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(clocks.length > 1 ? 7 : 0);
      }
    // A named morning visit still uses the clinic's own morning clock.
    for (const dosage of views({ anchors: [Event.Morning], clocks: ["09:00:00"] }, { when: [Event.Morning] }))
      expect(nextDueDoses(dosage, week).slice(0, 2).map(t => t.slice(8, 16))).toEqual(["04T09:00", "05T09:00"]);
  });

  it("withholds a dated morning only on that date after conversion", () => {
    for (const target of [{ timeOfDay: ["08:00:00"] }, { when: [Event.Morning] },
      { timeOfDay: ["08:00:00"], excludedWeekdays: [Day.Monday] }])
      for (const dosage of views({ clocks: ["08:00:00", "21:00:00"] }, { ...target, excludedDates: ["2027-01-04"] })) {
        expect(nextDueDoses(dosage, week).slice(0, 2).map(t => t.slice(8, 16))).toEqual(["04T21:00", "05T08:00"]);
        expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(13);
      }
  });

  it("treats an explicit single target as one whole dose, but not a split dose", () => {
    const [course] = views({ clocks: ["08:00:00", "21:00:00"] }, { timeOfDay: ["08:00:00"] });
    const dose = course.stages[0].administrations[0];
    const withFacts = (facts: Partial<CanonicalAdministration>): CanonicalCourse =>
      ({ kind: "course", stages: [{ administrations: [{ ...dose, ...facts }] }] });
    for (const facts of [{ doseAllocation: "total" }, { targetCount: 1 }, { targetCount: 1, doseAllocation: "per-target" }] as const)
      expect(nextDueDoses(withFacts(facts), week).slice(0, 2).map(t => t.slice(8, 16))).toEqual(["04T21:00", "05T21:00"]);
    for (const facts of [{ targetCount: 2 }, { doseAllocation: "per-target" }, { targetCount: 2, doseAllocation: "total" }] as const)
      expect(() => nextDueDoses(withFacts(facts), week))
        .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  });

  it("reports the condition on the selected visit and not on its neighbor", () => {
    for (const dosage of views({ clocks: ["08:00:00", "21:00:00"] },
      { timeOfDay: ["08:00:00"], excludedWeekdays: [Day.Monday], condition: pulse }))
      for (const evaluateCondition of [undefined, () => true])
        expect(nextDueDosesDetailed(dosage, { ...week, evaluateCondition }).slice(0, 3)
          .map(dose => [dose.time.slice(8, 16), dose.condition])).toEqual([
          ["04T08:00", evaluateCondition ? "evaluated" : "assumed"], ["04T21:00", "none"], ["05T08:00", "none"]]);
  });

  it("selects the clinic round of an untimed frequency", () => {
    const query = { ...week, eventClock: { MORN: "07:00", HS: "21:00" }, frequencyDefaults: {
      byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"], "freq:3/d": ["06:00", "10:00", "20:00"] } } };
    const morning = { when: [Event.Morning], condition: pulse };
    for (const [frequency, left] of [[1, 0], [2, 7]])
      for (const dosage of views({ frequency, period: 1, periodUnit: Period.Day }, morning)) {
        const held = { ...query, evaluateCondition: () => false };
        expect(nextDueDoses(dosage, held).filter(t => t < "2027-01-11")).toHaveLength(left);
        expect(calculateTotalUnits({ dosage, ...held }).totalUnits).toBe(left);
        expect(calculateTotalUnits({ dosage, ...query, evaluateCondition: () => true }).totalUnits).toBe(7 * frequency);
        expect(() => calculateTotalUnits({ dosage, ...query, evaluateCondition: () => undefined }))
          .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    for (const dosage of views({ frequency: 3, period: 1, periodUnit: Period.Day }, morning))
      expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    // The bedtime of a morning-and-night order is not a daily round.
    for (const dosage of views({ frequency: 1, period: 1, periodUnit: Period.Day }, { when: [Event["Before Sleep"]] }))
      expect(nextDueDoses(dosage, query).filter(t => t < "2027-01-11")).toHaveLength(7);
  });

  it("selects the visit after an administration delay, in scheduling and supply", () => {
    const written = { clocks: ["08:00:00", "20:00:00"] };
    const query = { ...week, eventClock: { MORN: "07:00", HS: "21:00" },
      frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
    const cases: [Parameters<typeof views>[0], Parameters<typeof views>[1], number, string[], number][] = [
      [written, { when: [Event.Morning] }, 60, ["04T21:00", "05T21:00"], 7],
      [written, { timeOfDay: ["09:00:00"] }, 60, ["04T21:00", "05T21:00"], 7],
      [written, { timeOfDay: ["08:00:00"] }, 60, ["04T09:00", "04T21:00"], 14],
      [{ frequency: 2, period: 1, periodUnit: Period.Day }, { when: [Event.Morning] }, 60, ["04T21:00", "05T21:00"], 7],
      [{ anchors: [Event.Morning, Event["Before Sleep"]] }, { when: [Event.Morning] }, 60, ["04T22:00", "05T22:00"], 7],
      // The evening visit is given after midnight; Tuesday names its actual date.
      [written, { timeOfDay: ["01:00:00"], excludedWeekdays: [Day.Tuesday] }, 300, ["04T13:00", "05T13:00"], 12]
    ];
    for (const [recurrence, target, delayMinutes, first, left] of cases) {
      const [course] = views(recurrence, target);
      const delayed: CanonicalCourse = { kind: "course", stages: [{ administrations: [
        { ...course.stages[0].administrations[0], delayMinutes }] }] };
      const { fhir, fhirNext } = projectCanonicalCourse(delayed);
      const next = importCanonicalCourse(fhirNext);
      for (const dosage of [delayed, importCanonicalCourse(fhir), next, importCanonicalCourse(projectCanonicalCourse(next).fhir)]) {
        const due = nextDueDoses(dosage, query).filter(t => t < "2027-01-11");
        expect(due.slice(0, 2).map(t => t.slice(8, 16))).toEqual(first);
        expect(due).toHaveLength(left);
        expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(left);
      }
    }
    const [close] = views({ clocks: ["08:00:00", "09:00:00"] }, { when: [Event.Morning] });
    expect(() => nextDueDoses({ kind: "course", stages: [{ administrations: [
      { ...close.stages[0].administrations[0], delayMinutes: 60 }] }] }, query))
      .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  });

  it("finds the scheduled visit of another anchor, a fraction or a clock change", () => {
    const night = { clocks: ["01:30:00", "13:30:00"] };
    const spring = { from: "2027-03-13T00:00:00-05:00", orderedAt: "2027-03-13T00:00:00-05:00",
      timeZone: "America/New_York", durationValue: 3, durationUnit: Period.Day, limit: 14, eventClock: { MORN: "01:30", HS: "21:00" } };
    const clinic = { ...week, eventClock: { MORN: "08:00", ACM: "07:30", CM: "08:00", HS: "21:00" } };
    const meals = { anchors: [Event["Before Breakfast"], Event["Before Sleep"]] };
    const cases: [Parameters<typeof views>[0], Parameters<typeof views>[1], number | undefined, typeof clinic | typeof spring, string[], number][] = [
      [meals, { when: [Event.Morning] }, undefined, clinic, ["04T21:00", "05T21:00"], 7],
      [meals, { when: [Event.Morning] }, 60, clinic, ["04T22:00", "05T22:00"], 7],
      [{ ...meals, offset: 30 }, { when: [Event.Morning] }, undefined, clinic, ["04T20:30", "05T20:30"], 7],
      [{ clocks: ["08:00:00.500", "21:00:00"] }, { timeOfDay: ["08:00:00.500"] }, undefined, clinic, ["04T21:00", "05T21:00"], 7],
      // One elapsed hour after 01:30 is 03:30 when the clocks go forward.
      [night, { when: [Event.Night] }, 60, spring, ["13T14:30", "14T14:30"], 3],
      [night, { timeOfDay: ["02:30:00"] }, 60, spring, ["13T14:30", "14T14:30"], 3],
      [{ anchors: [Event.Morning, Event["Before Sleep"]] }, { when: [Event.Morning] }, 60, spring, ["13T22:00", "14T22:00"], 3]
    ];
    for (const [recurrence, target, delayMinutes, query, first, left] of cases) {
      const [course] = views(recurrence, { ...target, condition: pulse });
      const source: CanonicalCourse = { kind: "course", stages: [{ administrations: [
        { ...course.stages[0].administrations[0], delayMinutes }] }] };
      const { fhir, fhirNext } = projectCanonicalCourse(source);
      const next = importCanonicalCourse(fhirNext);
      const held = { ...query, evaluateCondition: () => false };
      const end = Date.parse(query.from) + query.durationValue * 86400000;
      for (const dosage of [source, importCanonicalCourse(fhir), next, importCanonicalCourse(projectCanonicalCourse(next).fhir)]) {
        const due = nextDueDoses(dosage, held).filter(t => Date.parse(t) < end);
        expect(due.slice(0, 2).map(t => t.slice(8, 16))).toEqual(first);
        expect(due).toHaveLength(left);
        expect(calculateTotalUnits({ dosage, ...held }).totalUnits).toBe(left);
      }
    }
    // Two morning anchors leave the named visit unresolved.
    for (const dosage of views({ anchors: [Event["Before Breakfast"], Event.Breakfast, Event["Before Sleep"]] }, { when: [Event.Morning] }))
      expect(() => nextDueDoses(dosage, clinic)).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  });

  it("spends a total count only on visits that the hold allows", () => {
    const clocks = ["08:00:00", "21:00:00"];
    const held = { ...week, evaluateCondition: () => false };
    for (const count of [{ countMax: 2 }, { count: 2 }]) {
      const [course] = views({ clocks, ...count }, { timeOfDay: ["09:00:00"], condition: pulse });
      const { fhir, fhirNext } = projectCanonicalCourse({ kind: "course", stages: [{ administrations: [
        { ...course.stages[0].administrations[0], delayMinutes: 60 }] }] });
      for (const dosage of [importCanonicalCourse(fhir), importCanonicalCourse(fhirNext)]) {
        expect(nextDueDoses(dosage, held).map(t => t.slice(8, 16))).toEqual(["04T22:00", "05T22:00"]);
        expect(calculateTotalUnits({ dosage, ...held }).totalUnits).toBe(2);
      }
    }
    // An administration already given leaves one of the two.
    for (const dosage of views({ clocks, count: 2 }, { timeOfDay: ["08:00:00"], condition: pulse }))
      expect(nextDueDoses(dosage, { ...held, from: "2027-01-04T12:00:00Z", priorDoseTimes: ["2027-01-04T10:00:00Z"] })
        .map(t => t.slice(8, 16))).toEqual(["04T21:00"]);
  });

  it("selects the clinic round of a cadence known only from its code", () => {
    const query = { ...week, eventClock: { MORN: "08:00" } };
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] };
    for (const recurrence of [{ sharedCount: { groupId: "G", count: 2 } }, {}]) {
      const [course] = views(recurrence, { when: [Event.Morning], condition: pulse });
      const dose = course.stages[0].administrations[0];
      const { fhir, fhirNext } = projectCanonicalCourse({ kind: "course", stages: [{ administrations: [
        { ...dose, schedule: { ...dose.schedule, code } }] }] });
      for (const dosage of [importCanonicalCourse(fhir), importCanonicalCourse(fhirNext)]) {
        const held = { ...query, evaluateCondition: () => false };
        expect(nextDueDoses(dosage, held).filter(t => t < "2027-01-11")).toEqual([]);
        expect(calculateTotalUnits({ dosage, ...held }).totalUnits).toBe(0);
        const given = nextDueDosesDetailed(dosage, { ...query, evaluateCondition: () => true });
        expect(given.slice(0, 2).map(visit => [visit.time.slice(8, 16), visit.condition]))
          .toEqual([["04T09:00", "evaluated"], ["05T09:00", "evaluated"]]);
      }
    }
  });

  describe("visits whose clocks follow the order", () => {
    const from = "2027-01-04T09:00:00Z";
    const heldQuery = (days: number) =>
      ({ ...week, from, orderedAt: from, limit: 60, durationValue: days, evaluateCondition: () => false });
    // Each API must refuse on its own; one error must not hide the other's answer.
    const expectAmbiguous = (dosage: CanonicalCourse, days: number) => {
      const query = heldQuery(days);
      for (const read of [() => nextDueDoses(dosage, query), () => calculateTotalUnits({ dosage, ...query })])
        expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    };
    const held = (dosage: CanonicalCourse, days: number) => {
      const query = heldQuery(days);
      const end = new Date(Date.parse(from) + days * 86400000);
      const due = nextDueDoses(dosage, query).filter(at => new Date(at) < end).map(at => at.slice(8, 16));
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(due.length);
      return due;
    };
    const every = (period: number, periodUnit = Period.Hour, frequency = 1) => ({ frequency, period, periodUnit });
    const window = { start: "08:00:00", end: "20:00:00", endInclusive: false };

    it.each([
      { name: "q12h", recurrence: every(12), when: Event.Morning, days: 3, due: ["04T21:00", "05T21:00", "06T21:00"] },
      { name: "q8h", recurrence: every(8), when: Event.Night, days: 2, due: ["04T09:00", "04T17:00", "05T09:00", "05T17:00"] },
      { name: "q36h", recurrence: every(36), when: Event.Morning, days: 6, due: ["05T21:00", "08T21:00"] },
      { name: "weekly", recurrence: every(1, Period.Week), when: Event.Morning, days: 15, due: [] },
      { name: "Thursdays", recurrence: { dayOfWeek: [Day.Thursday] }, when: Event.Morning, days: 7, due: [] },
      { name: "three doses per two days", recurrence: every(2, Period.Day, 3), when: Event.Morning, days: 4,
        due: ["05T17:00", "07T17:00"] },
      { name: "q4h in a window", recurrence: { ...every(4), clockWindow: window }, when: Event.Morning, days: 2,
        due: ["04T12:00", "04T16:00", "05T12:00", "05T16:00"] },
    ] as { name: string; recurrence: CanonicalRecurrence; when: Event; days: number; due: string[] }[])(
      "holds the actual $name visits in the daypart", ({ recurrence, when, days, due }) => {
        for (const dosage of views(recurrence, { when: [when] })) expect(held(dosage, days)).toEqual(due);
      });

    it("follows an elapsed interval that starts from one written clock", () => {
      for (const dosage of views({ ...every(8), clocks: ["09:00:00"] }, { when: [Event.Night], condition: pulse })) {
        expect(held(dosage, 3)).toEqual(["04T09:00", "04T17:00", "05T09:00", "05T17:00", "06T09:00", "06T17:00"]);
        expect(() => calculateTotalUnits({ dosage, ...week, from, orderedAt: from, evaluateCondition: () => undefined }))
          .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    });

    it("checks only real neighbors inside the course, even when the query clips one", () => {
      // The order starts at 09:00. There was no 03:00 dose in this 12-hour course.
      for (const dosage of views({ ...every(6), courseLength: { value: 12, unit: Period.Hour } }, { when: [Event.Morning] }))
        expect(held(dosage, 1)).toEqual(["04T15:00"]);

      // With an earlier start, 03:00 and 09:00 really are two morning
      // doses. Asking for one result from 08:00 cannot pick between them.
      const late = { ...week, from: "2027-01-04T08:00:00Z", orderedAt: "2027-01-04T03:00:00Z", limit: 1 };
      for (const dosage of views(every(6), { when: [Event.Morning] })) {
        expect(() => nextDueDoses(dosage, late)).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
        expect(() => calculateTotalUnits({ dosage, ...late })).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    });

    it("uses the prescription start when a later query supplies no separate order time", () => {
      const recurrence = { clocks: ["06:00:00", "09:00:00"], calendarWindow: { start } };
      const query = { timeZone: "UTC", from: "2027-01-04T08:00:00Z", limit: 1,
        durationUnit: Period.Hour, durationValue: 2, evaluateCondition: () => true };
      for (const dosage of views(recurrence, { when: [Event.Morning], condition: pulse })) {
        for (const read of [() => nextDueDoses(dosage, query), () => calculateTotalUnits({ dosage, ...query })])
          expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    });

    it("finds the other morning visit whichever query or weekly allowance offers the first", () => {
      const early = "2027-01-04T03:00:00Z";
      const weekly = { ...every(1, Period.Week, 5), dayOfWeek: [Day.Monday, Day.Tuesday],
        clockWindow: { start: "06:00:00", end: "18:00:00", endInclusive: false } };
      for (const [recurrence, orderedAt, hours] of [[every(6), early, 3], [every(6), early, 12],
        [weekly, start, 168]] as const) for (const dosage of views(recurrence, { when: [Event.Morning], condition: pulse })) {
        const query = { ...week, from: orderedAt, orderedAt, durationValue: hours, durationUnit: Period.Hour,
          evaluateCondition: () => false };
        for (const read of [() => nextDueDoses(dosage, query), () => calculateTotalUnits({ dosage, ...query })])
          expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    });

    it("uses the course's own end to tell whether a morning has one visit", () => {
      const early = "2027-01-04T03:00:00Z", late = "2027-01-04T08:00:00Z", clocks = ["06:00:00", "09:00:00"];
      const lasts = (value: number, unit: string) => ({ courseLength: { value, unit } });
      for (const [recurrence, orderedAt, unique] of [
        [{ ...every(6), ...lasts(5, "h") }, early, true], [{ clocks, ...lasts(4, "h") }, late, true],
        [{ clocks, ...lasts(2, "d") }, late, false]] as const)
        for (const dosage of views(recurrence as CanonicalRecurrence, { when: [Event.Morning], condition: pulse })) {
          const query = { ...week, from: orderedAt, orderedAt, durationValue: 2, evaluateCondition: () => false };
          const due = () => nextDueDoses(dosage, query), supply = () => calculateTotalUnits({ dosage, ...query }).totalUnits;
          if (unique) {
            expect(due()).toEqual([]);
            expect(supply()).toBe(0);
          } else for (const read of [due, supply])
            expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
        }
    });

    it("checks a dated daypart for two visits only on the days that the hold names", () => {
      const explicitEvents = ["2027-01-05T08:00:00Z", "2027-01-05T09:00:00Z", "2027-01-08T10:00:00Z"];
      for (const named of [{ excludedWeekdays: [Day.Friday] }, { excludedDates: ["2027-01-08"] },
        { excludedWeekdays: [Day.Tuesday] }]) {
        const [course] = views({}, { when: [Event.Morning], ...named });
        course.stages[0].administrations[0].schedule = { explicitEvents };
        const wire = projectCanonicalCourse(course);
        for (const dosage of [course, wire.fhir, wire.fhirNext].map(value => importCanonicalCourse(value)))
          if (named.excludedWeekdays?.[0] === Day.Tuesday) expectAmbiguous(dosage, 7);
          else expect(held(dosage, 7)).toEqual(["05T08:00", "05T09:00"]);
      }
    });

    it("does not choose between two order-following visits in one daypart", () => {
      for (const recurrence of [every(6), { ...every(6), clocks: ["06:00:00"] }, { ...every(1, Period.Day, 4), clockWindow: window }])
        for (const dosage of views(recurrence, { when: [Event.Morning] }))
          expectAmbiguous(dosage, 3);
    });

    it("keeps a delayed interval and dated visits on their own grid", () => {
      const [delayed] = views(every(12), { when: [Event.Morning] });
      delayed.stages[0].administrations[0].delayMinutes = 60;
      const [dated] = views({}, { when: [Event.Morning] });
      dated.stages[0].administrations[0].schedule = {
        explicitEvents: ["2027-01-05T10:00:00Z", "2027-01-05T20:00:00Z", "2027-01-06T10:00:00Z"] };
      for (const [course, due] of [[delayed, ["04T22:00", "05T22:00", "06T22:00"]], [dated, ["05T20:00"]]] as const) {
        const wire = projectCanonicalCourse(course);
        for (const dosage of [course, wire.fhir, wire.fhirNext].map(value => importCanonicalCourse(value)))
          expect(held(dosage, 3)).toEqual(due);
      }
    });
  });

  it("holds a whole dose at one referenced site only when its allocation is known", () => {
    for (const [targetCount, doseAllocation] of [[1, "total"], [1, "per-target"], [1, undefined],
      [undefined, "per-target"], [undefined, undefined]] as const) {
      const [course] = views({ clocks: ["08:00:00", "21:00:00"] }, { timeOfDay: ["08:00:00"] });
      Object.assign(course.stages[0].administrations[0], { siteReference: { reference: "BodyStructure/1" },
        targetCount, doseAllocation });
      const wire = projectCanonicalCourse(course);
      for (const dosage of [course, wire.fhir, wire.fhirNext, toFhirR5Dosages(wire.fhirNext)]
        .map(value => importCanonicalCourse(JSON.parse(JSON.stringify(value))))) {
        expect(dosage.stages[0].administrations[0].targetCount).toBe(targetCount);
        const query = { ...week, durationValue: 3, limit: 3, evaluateCondition: () => false };
        const due = () => nextDueDoses(dosage, query).map(at => at.slice(8, 16));
        const supply = () => calculateTotalUnits({ dosage, ...query }).totalUnits;
        if (targetCount === 1) {
          expect(due()).toEqual(["04T21:00", "05T21:00", "06T21:00"]);
          expect(supply()).toBe(3);
        } else for (const read of [due, supply])
          expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    }
  });

  const measurement = { kind: "measurement" as const, name: "pulse", registeredMeasurement: true as const,
    operation: "ge" as const, value: 60, unit: "bpm", text: "pulse >= 60 bpm" };

  it("carries a registered measurement through direct R6 and follows its native edits", () => {
    const [course] = views({ clocks: ["08:00:00"] });
    const { fhir, fhirNext } = projectCanonicalCourse({ kind: "course", stages: [{ administrations: [
      { ...course.stages[0].administrations[0], predicate: measurement }] }] });
    const read = (dosage: Parameters<typeof importCanonicalCourse>[0]) =>
      importCanonicalCourse(dosage).stages[0].administrations[0].predicate;
    for (const dosage of [fhir, fhirNext, projectCanonicalCourse(importCanonicalCourse(fhirNext)).fhir])
      expect(read(dosage)).toEqual(measurement);
    const edited = JSON.parse(JSON.stringify(fhirNext).replace(/("valueQuantity":\{"value":)60/, "$155"));
    expect(read(edited)).toMatchObject({ value: 55, registeredMeasurement: true });

    // The kind code names no observation. Another observation's identity still wins.
    type Condition = { code?: unknown; operation?: string; valueQuantity?: { value: number; unit?: string } };
    const relabel = (edit: (condition: Condition) => void) => {
      const wire = JSON.parse(JSON.stringify(fhirNext));
      const visit = (value: unknown): void => {
        if (!value || typeof value !== "object") return;
        const condition = value as Condition;
        if (condition.operation && condition.valueQuantity) edit(condition);
        else Object.values(value).forEach(visit);
      };
      visit(wire);
      return read(wire);
    };
    const kind = { system: "urn:ezmedicationinput:CodeSystem:medication-condition", code: "measurement" };
    expect(relabel(condition => Object.assign(condition, { code: { coding: [kind] }, operation: "lt",
      valueQuantity: { value: 90, unit: "/min" } })))
      .toMatchObject({ kind: "measurement", name: "pulse", registeredMeasurement: true, operation: "lt", value: 90, unit: "/min" });
    expect(relabel(condition => { condition.code = { coding: [kind], text: "temperature" }; }))
      .toEqual(expect.not.objectContaining({ registeredMeasurement: true }));
    expect(relabel(condition => { condition.code = { coding: [kind, { system: "http://loinc.org", code: "9999-9" }] }; }))
      .toEqual(expect.not.objectContaining({ name: "pulse" }));
  });

  it("keeps a registered measurement in a structured instruction", () => {
    const sourceText = "Hold if pulse >= 60 bpm", span = { start: 0, end: sourceText.length };
    const action: AdviceFrame = { force: AdviceForce.Instruction, sourceText, span,
      predicate: { lemma: "hold", semanticClass: "administration" }, args: [] };
    const row = { extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [action],
      relations: [{ kind: Rel.If, toActionIndex: 0, span,
        condition: { role: Role.Condition, text: measurement.text, measurement } }] })!] };
    const { fhir, fhirNext } = projectCanonicalCourse(importCanonicalCourse(row));
    for (const wire of [row, fhir, fhirNext, toFhirR5Dosages(fhirNext)]) {
      const read = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages[0].administrations[0];
      expect(read.syntax?.instructionGraph?.relations?.[0].condition).toMatchObject({ measurement });
    }
  });

  it("stops looking when a hold rejects every visit of a shared count", () => {
    const [dosage] = views({ clocks: ["08:00:00"], sharedCount: { groupId: "G", count: 2 } },
      { timeOfDay: ["08:00:00"], condition: pulse });
    const due = (evaluateCondition: () => boolean) => nextDueDoses(dosage, { ...week, evaluateCondition });
    expect(due(() => false)).toEqual([]);
    expect(due(() => true).map(t => t.slice(8, 16))).toEqual(["04T08:00", "05T08:00"]);
    let asked = 0;
    expect(due(() => ++asked > 3).map(t => t.slice(8, 16))).toEqual(["07T08:00", "08T08:00"]);
  });

  it("writes a complete FHIR time and reads a dose that has only a coded unit", () => {
    const [course] = views({ clocks: ["08:00", "21:00"] }, { timeOfDay: ["08:00"] });
    const projected = projectCanonicalCourse(course);
    for (const wire of [projected.fhir, projected.fhirNext])
      expect(JSON.stringify(wire)).toContain('"targetClock","valueTime":"08:00:00"');
    expect(course.stages[0].administrations[0].conditionTarget?.timeOfDay).toEqual(["08:00"]);
    const dose = course.stages[0].administrations[0];
    const metric = projectCanonicalCourse({ kind: "course", stages: [{ administrations: [{ ...dose,
      amounts: [{ quantity: { value: 5, unit: "mg", system: "http://unitsofmeasure.org", code: "mg" } }],
      conditionTarget: { ...dose.conditionTarget!, dose: { value: 5, unit: "mg" } } }] }] });
    for (const wire of [metric.fhir, metric.fhirNext]) {
      const uncaptioned = JSON.parse(JSON.stringify(wire, (key, value) => key === "unit" && value === "mg" ? undefined : value));
      const dosage = importCanonicalCourse(uncaptioned), again = projectCanonicalCourse(dosage);
      for (const input of [dosage, importCanonicalCourse(again.fhir), importCanonicalCourse(again.fhirNext)]) {
        expect(nextDueDoses(input, week).slice(0, 2).map(t => t.slice(8, 16))).toEqual(["04T21:00", "05T21:00"]);
        expect(calculateTotalUnits({ dosage: input, ...week }).totalUnits).toBe(35);
      }
    }
  });

  it("finds a Monday night visit after the Sunday visits that share its night", () => {
    for (const dosage of views({ frequency: 1, period: 3, periodUnit: Period.Hour },
      { when: [Event.Night], excludedWeekdays: [Day.Monday], condition: pulse })) {
      const query = { ...week, orderedAt: "2027-01-03T00:00:00Z", evaluateCondition: () => false };
      const unresolved = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(dosage, query)).toThrowError(unresolved);
      for (const durationValue of [1, 4])
        expect(() => calculateTotalUnits({ dosage, ...query, durationValue, durationUnit: Period.Hour })).toThrowError(unresolved);
      // Sunday 18:00 and 21:00 are outside the target and stay available.
      expect(calculateTotalUnits({ dosage, ...query, from: "2027-01-03T18:00:00Z", durationValue: 6,
        durationUnit: Period.Hour }).totalUnits).toBe(2);
    }
  });

  it("sees the visit after a short supply when that supply completes a stage", () => {
    const { fhir, fhirNext } = projectCanonicalCourse({ kind: "course", stages: [
      { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }], method: { text: "Take" },
        schedule: { recurrence: { frequency: 1, period: 6, periodUnit: Period.Hour, count: 2 } }, conditionAllocationUnresolved: true,
        conditionTarget: { allocationUnresolved: true, dose: { value: 1, unit: "tab" }, when: [Event.Morning], condition: pulse } }] },
      { start: { anchor: "previous-phase-end", displacement: { value: 1, unit: "h" } }, administrations: [{ kind: "administration",
        amounts: [{ quantity: { value: 2, unit: "tab" } }], method: { text: "Take" }, schedule: { recurrence: { count: 1 } } }] }
    ] });
    for (const wire of [fhir, fhirNext]) for (const durationValue of [3, 12])
      expect(() => calculateTotalUnits({ ...week, dosage: importCanonicalCourse(JSON.parse(JSON.stringify(wire))),
        orderedAt: "2027-01-03T21:00:00Z", from: "2027-01-04T03:00:00Z", durationValue, durationUnit: Period.Hour,
        evaluateCondition: () => true })).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  });

  it("ignores a neighboring night visit that the prescription excludes", () => {
    const { fhir, fhirNext } = projectCanonicalCourse({ kind: "course", stages: [{ administrations: [
      { kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }], method: { text: "Take" },
        excludedWeekdays: [Day.Tuesday], schedule: { recurrence: { frequency: 1, period: 8, periodUnit: Period.Hour,
          courseLength: { value: 12, unit: "h" } } }, conditionAllocationUnresolved: true,
        conditionTarget: { allocationUnresolved: true, dose: { value: 1, unit: "tab" }, when: [Event.Night], condition: pulse } },
      { kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }], method: { text: "Take" },
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Period.Day, clocks: ["12:00:00"] } } }
    ] }] });
    for (const wire of [fhir, fhirNext]) for (const single of [true, false]) for (const allowed of [true, false]) {
      const dosage = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      if (single) dosage.stages[0].administrations.length = 1;
      const query = { ...week, orderedAt: "2027-01-04T21:00:00Z", from: "2027-01-04T21:00:00Z", limit: 1, evaluateCondition: () => allowed };
      expect(nextDueDoses(dosage, query).map(t => t.slice(8, 16))).toEqual(allowed ? ["04T21:00"] : single ? [] : ["05T12:00"]);
      for (const durationValue of [1, 12])
        expect(calculateTotalUnits({ dosage, ...query, durationValue, durationUnit: Period.Hour }).totalUnits).toBe(allowed ? 1 : 0);
    }
  });

  it("sees the upper plan's second morning visit after a short supply", () => {
    for (const dosage of views({ frequency: 2, frequencyMax: 3, period: 1, periodUnit: Period.Day,
      clockWindow: { start: "06:00:00", end: "18:00:00", endInclusive: true } }, { when: [Event.Morning], condition: pulse }))
      for (const durationValue of [2, 12])
        expect(() => calculateTotalUnits({ dosage, ...week, orderedAt: "2027-01-04T06:00:00Z", from: "2027-01-04T06:00:00Z",
          durationValue, durationUnit: Period.Hour, evaluateCondition: () => false }))
          .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  });

  it.each([{ offset: -30 }, { offsetMin: -30, offsetMax: -30 }])("keeps a target 30 minutes before a named meal: %j", offset => {
    for (const dosage of views({ frequency: 2, period: 1, periodUnit: Period.Day, clocks: ["07:30:00", "21:00:00"] },
      { when: [Event.Breakfast], ...offset, condition: pulse })) {
      expect(dosage.stages[0].administrations[0].conditionTarget).toMatchObject(offset);
      const query = { ...week, eventClock: { CM: "08:00" }, evaluateCondition: () => false };
      expect(nextDueDoses(dosage, query).filter(at => at < "2027-01-11"))
        .toEqual([4, 5, 6, 7, 8, 9, 10].map(day => `2027-01-${String(day).padStart(2, "0")}T21:00:00+00:00`));
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(7);
    }
  });

  it.each([{ offset: 0 }, { offsetMin: 0, offsetMax: 0 }])("does not take a displaced slot for the event's own time: %j", zero => {
    const recurrence = { frequency: 2, period: 1, periodUnit: Period.Day, anchors: [Event.Breakfast], offset: -30, clocks: ["08:00:00"] };
    // At breakfast is the 08:00 visit. Naming breakfast alone, or 30 minutes before it, is the 07:30 visit.
    for (const [target, kept] of [[zero, "07:30"], [{}, "08:00"], [{ offset: -30 }, "08:00"]] as const)
      for (const dosage of views(recurrence, { when: [Event.Breakfast], ...target, condition: pulse })) {
        const query = { ...week, eventClock: { CM: "08:00" }, evaluateCondition: () => false, limit: 2 };
        expect(nextDueDoses(dosage, query)).toEqual([`2027-01-04T${kept}:00+00:00`, `2027-01-05T${kept}:00+00:00`]);
        expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(7);
      }
    // A schedule that does not move the event still answers to both forms.
    for (const when of [Event.Breakfast, Event.Morning])
      for (const dosage of views({ frequency: 1, period: 1, periodUnit: Period.Day, anchors: [when] }, { when: [when], ...zero, condition: pulse }))
        expect(nextDueDoses(dosage, { ...week, evaluateCondition: () => false })).toEqual([]);
  });

  it.each([
    // 01:30 plus four elapsed hours is 06:30 when the clocks go forward, so it is no longer at night.
    { date: "2027-01-14", delay: 240, kept: ["17:30"] }, { date: "2027-03-14", delay: 240, kept: ["06:30", "17:30"] },
    // Five hours is normally 06:30, but 05:30 when the clocks go back.
    { date: "2027-01-14", delay: 300, kept: ["06:30"] }, { date: "2027-11-07", delay: 300, kept: [] }
  ])("places a delayed visit in a daypart by its actual time: $date, $delay minutes", ({ date, delay, kept }) => {
    const [course] = views({ clocks: ["01:30:00", "13:30:00"] }, { when: [Event.Night], condition: pulse });
    course.stages[0].administrations[0].delayMinutes = delay;
    const wire = projectCanonicalCourse(course);
    for (const dosage of [course, ...[wire.fhir, wire.fhirNext].map(value => importCanonicalCourse(value))]) {
      const query = { timeZone: "America/New_York", from: date + "T05:00:00Z", orderedAt: date + "T05:00:00Z", limit: 4,
        durationValue: 1, durationUnit: Period.Day, evaluateCondition: () => false };
      expect(nextDueDoses(dosage, query).filter(at => at.startsWith(date)).map(at => at.slice(11, 16))).toEqual(kept);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(kept.length);
    }
  });

  it("ignores interval positions from before the phase that gives them", () => {
    const daily = { frequency: 1, period: 1, periodUnit: Period.Day };
    const [first] = views({ ...daily, clocks: ["08:00:00"], count: 1 }, {});
    const loading = first.stages[0].administrations[0];
    delete loading.conditionTarget;
    delete loading.conditionAllocationUnresolved;
    loading.amounts![0].quantity!.value = 2;
    const phased = (hours: number): CanonicalCourse => {
      const [next] = views({ frequency: 1, period: hours, periodUnit: Period.Hour, courseLength: { value: 12, unit: Period.Hour } },
        { when: [Event.Morning], condition: pulse });
      next.stages[0].administrations[0].phaseStart = { anchor: "treatment-start", displacement: { value: 3, unit: Period.Hour } };
      return { ...first, stages: [...first.stages, ...next.stages] };
    };
    const courses = (course: CanonicalCourse) => {
      const wire = projectCanonicalCourse(course);
      return [course, ...[wire.fhir, wire.fhirNext].map(value => importCanonicalCourse(value))];
    };
    // The six-hour grid starts at 03:00, but this phase opens after the 08:00 dose.
    for (const dosage of courses(phased(6))) for (const [allowed, times, units] of [
      [true, ["08:00", "09:00"], 3], [false, ["08:00"], 2]] as const) {
      const query = { ...week, durationValue: 1, evaluateCondition: () => allowed };
      expect(nextDueDoses(dosage, query).map(at => at.slice(11, 16))).toEqual(times);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(units);
    }
    // 09:00 and 11:00 both belong to a two-hourly phase.
    for (const dosage of courses(phased(2))) {
      const query = { ...week, durationValue: 1, evaluateCondition: () => false };
      for (const read of [() => nextDueDoses(dosage, query), () => calculateTotalUnits({ dosage, ...query })])
        expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });

  it("matches the event behind a coded clock without detailed output", () => {
    const [course] = views({ frequency: 1, period: 1, periodUnit: Period.Day }, { when: [Event["Before Sleep"]], condition: pulse });
    course.stages[0].administrations[0].schedule!.code = {
      coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BED" }] };
    const wire = projectCanonicalCourse(course);
    for (const dosage of [course, ...[wire.fhir, wire.fhirNext].map(value => importCanonicalCourse(value))]) {
      const query = { ...week, eventClock: { HS: "21:00" }, frequencyDefaults: { byCode: { BED: ["22:00"] } } };
      const refused = { ...query, evaluateCondition: () => false };
      expect(nextDueDoses(dosage, { ...query, limit: 1 })).toEqual(["2027-01-04T22:00:00+00:00"]);
      expect(nextDueDoses(dosage, refused)).toEqual([]);
      expect(nextDueDosesDetailed(dosage, refused)).toEqual([]);
      expect(calculateTotalUnits({ dosage, ...refused }).totalUnits).toBe(0);
      expect(() => calculateTotalUnits({ dosage, ...query }))
        .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      // One clinic clock still cannot supply two daily doses.
      const twice: CanonicalCourse = JSON.parse(JSON.stringify(dosage));
      twice.stages[0].administrations[0].schedule!.recurrence!.frequency = 2;
      expect(() => calculateTotalUnits({ dosage: twice, ...refused }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("holds a coded or offset event on doses spread through the week", () => {
    const query = { ...week, eventClock: { HS: "21:00", CM: "08:00" }, frequencyDefaults: { byCode: { BED: ["22:00"] } } };
    const cases = [[Event["Before Sleep"], {}, "22:00"], [Event.Breakfast, { anchors: [Event.Breakfast], offset: -30 }, "07:30"]] as const;
    for (const frequency of [2, 3]) for (const [event, position, clock] of cases) for (const named of [true, false]) {
      const [course] = views({ frequency, period: 1, periodUnit: Period.Week, ...position, anchors: "anchors" in position ? [...position.anchors] : undefined },
        named ? { when: [event], condition: pulse } : { timeOfDay: ["12:00:00"], condition: pulse });
      if (!("anchors" in position)) course.stages[0].administrations[0].schedule!.code = {
        coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BED" }] };
      const wire = projectCanonicalCourse(course);
      for (const dosage of [course, ...[wire.fhir, wire.fhirNext].map(value => importCanonicalCourse(value))]) {
        const units = (evaluateCondition: () => boolean | undefined) =>
          calculateTotalUnits({ dosage, ...query, evaluateCondition }).totalUnits;
        const kept = units(() => true);
        expect(kept).toBe(frequency);
        const due = nextDueDoses(dosage, { ...query, limit: frequency + 1, evaluateCondition: () => true });
        expect(due.filter(time => time < "2027-01-11").map(time => time.slice(11, 16))).toEqual(Array(frequency).fill(clock));
        // A hold on another time of day leaves these doses alone.
        expect(units(() => false)).toBe(named ? 0 : kept);
        if (named) expect(() => units(() => undefined))
          .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    }
  });

  it("does not assume that an unevaluated hold let an earlier stage finish", () => {
    const [first] = views({ frequency: 1, period: 1, periodUnit: Period.Day, clocks: ["08:00:00"], count: 1 },
      { timeOfDay: ["08:00:00"], condition: pulse });
    const [second] = views({ frequency: 1, period: 1, periodUnit: Period.Day, clocks: ["21:00:00"] }, {});
    const nightly = second.stages[0].administrations[0];
    delete nightly.conditionTarget;
    delete nightly.conditionAllocationUnresolved;
    nightly.amounts![0].quantity!.value = 2;
    const course: CanonicalCourse = { ...first, stages: [...first.stages, ...second.stages] };
    const dated: CanonicalCourse = JSON.parse(JSON.stringify(course));
    dated.stages[0].administrations[0].schedule = { explicitEvents: ["2027-01-04T08:00:00Z"] };
    for (const source of [course, dated]) {
      const wire = projectCanonicalCourse(source);
      for (const dosage of [source, ...[wire.fhir, wire.fhirNext].map(value => importCanonicalCourse(value))]) {
        const query = { ...week, from: "2027-01-05T00:00:00Z", durationValue: 1 };
        expect(() => calculateTotalUnits({ dosage, ...query }))
          .toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
        // Due times still show the opportunity; an answer or a record settles supply.
        expect(nextDueDoses(dosage, { ...query, limit: 1 })).toEqual(["2027-01-05T21:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage, ...query, evaluateCondition: () => true }).totalUnits).toBe(2);
        expect(calculateTotalUnits({ dosage, ...query, priorDoseTimes: ["2027-01-04T08:00:00Z"] }).totalUnits).toBe(2);
      }
    }
  });
});

describe("structured labels", () => {
  it.each([false, true])("keeps separate clinic defaults for calendar QD and numeric frequency (coded %s)", coded => {
    const query = { ...week, frequencyDefaults: { byCode: { QD: ["06:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
    for (const dosage of views({ frequency: 1, period: 1, periodUnit: Period.Day,
      dayOfWeek: [Day.Monday, Day.Thursday] }, undefined, coded)) for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      const times = nextDueDoses(parseSig(label, { locale }), query);
      expect(times.slice(0, 2).map(t => t.slice(8, 16))).toEqual(coded ? ["04T06:00", "07T06:00"] : ["04T08:00", "07T08:00"]);
    }
  });

  it("does not turn uncoded QD text into the clinic's QD clock", () => {
    const query = { ...week, frequencyDefaults: { byCode: { QD: ["06:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
    const [plain] = views({ frequency: 1, period: 1, periodUnit: Period.Day, dayOfWeek: [Day.Monday, Day.Thursday] });
    const dose = plain.stages[0].administrations[0];
    // A coding that has only a display is also text, not a code.
    for (const code of [{ text: "QD" }, { text: "QD", coding: [{ display: "once daily" }] }]) {
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ ...dose,
        schedule: { ...dose.schedule, code } }] }] };
      const { fhir, fhirNext } = projectCanonicalCourse(course);
      expect(fhir[0].timing?.code).toEqual(code);
      for (const dosage of [course, importCanonicalCourse(fhir), importCanonicalCourse(fhirNext)])
        for (const locale of ["en", "th"]) {
          const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
          for (const input of [dosage, parseSig(label, { locale })])
            expect(nextDueDoses(input, query)[0].slice(8, 16)).toBe("04T08:00");
        }
    }
  });

  it("keeps numeric daily and QD clocks distinct beside an excluded weekday", () => {
    const query = { ...week, frequencyDefaults: { byCode: { QD: ["06:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
    for (const [source, time] of [["Take 1 tablet daily except Monday", "05T08:00"], ["Take 1 tablet QD except Monday", "05T06:00"]])
      for (const locale of ["en", "th"]) {
        const parsed = parseSig(source);
        const label = formatSig(parsed.meta.canonical.course!, "long", { locale, realizationMode: "normalized" });
        for (const input of [parsed, parseSig(label, { locale })])
          expect(nextDueDoses(input, query)[0].slice(8, 16)).toBe(time);
      }
  });

  it.each([Rel.Before, Rel.After])("distinguishes %s dialysis from elapsed contact time", relation => {
    const quantity = { value: 30, unit: "min" };
    const activity = { role: Role.Activity, relation, conceptId: "dialysis-procedure", text: "dialysis",
      normalized: "dialysis", i18n: { en: "dialysis", th: "การฟอกไต" } };
    const render = (args: AdviceFrame["args"], locale = "en") => {
      const sourceText = "Soak gauze " + (args[0].relation === Rel.For ? "for " : "") + "30 minutes " + relation + " dialysis";
      return realizeInstructionAction({
        force: AdviceForce.Instruction, span: { start: 0, end: sourceText.length }, sourceText,
        predicate: { lemma: "soak", semanticClass: "prepare", display: "Soak", i18n: { th: "แช่" } },
        args: [{ role: Role.Object, text: "gauze", conceptId: "gauze", i18n: { en: "gauze", th: "ผ้าก๊อซ" } }, ...args]
      }, locale, undefined, false);
    };
    for (const args of [[{ ...activity, quantity }], [{ role: Role.Duration, relation, text: "30 minutes", quantity }, activity]]) {
      expect(render(args)).toContain("30 minutes " + relation + " dialysis");
      expect(render(args, "th")).toContain("30 นาที" + (relation === Rel.Before ? "ก่อน" : "หลัง") + "การฟอกไต");
    }
    // An unknown value cannot displace the activity, but its relation remains.
    expect(render([{ ...activity, quantity: { unit: "min" } }])).toContain("Soak gauze " + relation + " dialysis");
    expect(render([{ ...activity, quantity: { unit: "min" } }], "th"))
      .toContain((relation === Rel.Before ? "ก่อน" : "หลัง") + "การฟอกไต");
    // A local unit label stays as written beside the activity it measures.
    for (const local of [{ value: 30, unit: "นาที" }, { value: 30, unit: "local-min", system: "urn:local", code: "m30" }])
      expect(render([{ role: Role.Duration, relation, text: "30 " + local.unit, quantity: local }, activity]))
        .toContain("30 " + local.unit + " " + relation + " dialysis");
    expect(render([{ role: Role.Duration, relation: Rel.For, text: "30 minutes", quantity }, activity]))
      .toContain("for 30 minutes " + relation + " dialysis");
  });

  it("keeps an elapsed break with its activity and a separate displacement before it", () => {
    const quantity = { value: 7, unit: "d" };
    const render = (args: AdviceFrame["args"], locale: string) => {
      const sourceText = "Start a new pack";
      return realizeInstructionAction({ force: AdviceForce.Instruction, span: { start: 0, end: sourceText.length }, sourceText,
        predicate: { lemma: "start", semanticClass: "administration", display: "Start", i18n: { th: "เริ่ม" } },
        args: [{ role: Role.Object, text: "pack", i18n: { en: "pack", th: "แผงยา" } }, ...args] }, locale, undefined, false);
    };
    for (const [conceptId, text, th] of [["medication-break", "a medication break", "เว้นยา"],
      ["clinic-treatment-pause", "a treatment pause", "พักการรักษา"]]) {
      const activity = { role: Role.Activity, relation: Rel.After, conceptId, text, normalized: text, i18n: { en: text, th } };
      expect(render([{ ...activity, quantity }], "en")).toContain("after " + text + " for 7 days");
      expect(render([{ ...activity, quantity }], "th")).toContain("หลัง" + th + " 7 วัน");
      expect(render([{ role: Role.Duration, relation: Rel.After, text: "7 days", quantity }, activity], "en"))
        .toContain("7 days after " + text);
    }
  });

  it("keeps the medication when a measured activity supplies the timing", () => {
    const sourceText = "Stop aspirin";
    const frame: AdviceFrame = {
      force: AdviceForce.Instruction, span: { start: 0, end: sourceText.length }, sourceText, relation: Rel.Before,
      predicate: { lemma: "stop", semanticClass: "administration", display: "Stop", i18n: { th: "หยุด" } },
      args: [{ role: Role.Object, text: "aspirin", i18n: { th: "แอสไพริน" } },
        { role: Role.Activity, relation: Rel.Before, text: "surgery", normalized: "surgery",
          i18n: { th: "ผ่าตัด" }, quantity: { value: 7, unit: "d" } }]
    };
    const row = { extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [frame] })!] };
    for (const input of [row, projectCanonicalCourse(importCanonicalCourse(row)).fhirNext]) {
      const wire = JSON.parse(JSON.stringify(input));
      expect(formatSig(wire, "long", { locale: "en", realizationMode: "normalized" })).toBe("Stop aspirin 7 days before surgery.");
      expect(formatSig(wire, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/หยุดแอสไพริน\s*7 วันก่อนผ่าตัด/);
    }
  });

  it("keeps a separate offset on the first activity that owns its direction", () => {
    const sourceText = "Stop metformin";
    for (const relation of [Rel.Before, Rel.After]) {
      const frame: AdviceFrame = {
        force: AdviceForce.Instruction, span: { start: 0, end: sourceText.length }, sourceText, relation,
        predicate: { lemma: "stop", semanticClass: "administration", display: "Stop", i18n: { th: "หยุด" } },
        args: [{ role: Role.Object, text: "metformin", i18n: { th: "เมตฟอร์มิน" } },
          { role: Role.Duration, relation: Rel.Before, text: "48 hours", quantity: { value: 48, unit: "h" } },
          { role: Role.Activity, relation, text: "surgery", normalized: "surgery", i18n: { th: "ผ่าตัด" } },
          { role: Role.Activity, relation: Rel.Before, text: "contrast administration", normalized: "contrast administration",
            i18n: { th: "ฉีดสารทึบรังสี" } }]
      };
      const row = { extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [frame] })!] };
      const { fhir, fhirNext } = projectCanonicalCourse(importCanonicalCourse(row));
      for (const input of [fhir, fhirNext]) {
        const wire = JSON.parse(JSON.stringify(input));
        const english = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
        const thai = formatSig(wire, "long", { locale: "th", realizationMode: "normalized" });
        if (relation === Rel.Before) {
          expect(english).toBe("Stop metformin 48 hours before surgery before contrast administration.");
          expect(thai).toMatch(/48 ชั่วโมงก่อนผ่าตัดก่อนฉีดสารทึบรังสี/);
        } else {
          expect(english).toBe("Stop metformin after surgery 48 hours before contrast administration.");
          expect(thai).toMatch(/หลังผ่าตัด\s*48 ชั่วโมงก่อนฉีดสารทึบรังสี/);
        }
      }
    }
  });

  it("states a preparation's activity offset once when the frame shares its direction", () => {
    const sourceText = "Dilute the solution with water before dialysis";
    const render = (role: Role, relation: Rel | undefined, locale: string) => realizeInstructionAction({
      force: AdviceForce.Instruction, span: { start: 0, end: sourceText.length }, sourceText, relation,
      predicate: { lemma: "dilute", semanticClass: "preparation", display: "Dilute", i18n: { th: "เจือจาง" } },
      args: [{ role, text: "solution", i18n: { th: "สารละลาย" } },
        { role: Role.Material, relation: Rel.With, text: "water", i18n: { th: "น้ำ" } },
        { role: Role.Activity, relation: Rel.Before, text: "dialysis", normalized: "dialysis", i18n: { th: "ฟอกไต" },
          quantity: { value: 30, unit: "min" } }] }, locale, undefined, false);
    for (const role of [Role.Substance, Role.Object]) for (const locale of ["en", "th"]) {
      const shared = render(role, Rel.Before, locale);
      expect(shared).toBe(render(role, undefined, locale));
      expect(shared.split(locale === "en" ? "dialysis" : "ฟอกไต")).toHaveLength(2);
      if (locale === "en") expect(shared).toMatch(/solution with water 30 minutes before dialysis$/);
    }
  });

  it("reads a daily code given only as text at the numeric clinic time", () => {
    const query = { ...week, limit: 1, frequencyDefaults: { byCode: { QD: ["06:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } };
    for (const coded of [false, true]) for (const locale of ["en", "th"]) {
      const dosage = { timing: { repeat: { frequency: 1, period: 1, periodUnit: Period.Day, dayOfWeek: [Day.Monday, Day.Thursday] },
        code: { text: "QD", ...(coded && { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] }) } },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
      const label = formatSig(dosage, "long", { locale });
      expect(label.includes("(QD)")).toBe(coded);
      for (const input of [dosage, parseSig(label, { locale }).fhir])
        expect(nextDueDoses(input, query)[0].slice(11, 16)).toBe(coded ? "06:00" : "08:00");
    }
  });

  it("states a dilution's separate activity offset once", () => {
    const sourceText = "Dilute the solution";
    const quantity = { value: 30, unit: "min" };
    for (const relation of [Rel.Before, Rel.After]) for (const shared of [true, false]) {
      const label = (duration: Rel, locale: string, wire: "fhir" | "fhirNext") => {
        const frame: AdviceFrame = { force: AdviceForce.Instruction, span: { start: 0, end: sourceText.length }, sourceText,
          relation: shared ? relation : undefined,
          predicate: { lemma: "dilute", semanticClass: "preparation", display: "Dilute", i18n: { th: "เจือจาง" } },
          args: [{ role: Role.Substance, text: "solution", i18n: { th: "สารละลาย" } },
            { role: Role.Material, relation: Rel.With, text: "water", i18n: { th: "น้ำ" } },
            { role: Role.Duration, relation: duration, text: "30 minutes", quantity },
            { role: Role.Activity, relation, text: "dialysis", normalized: "dialysis", i18n: { th: "ฟอกไต" } }] };
        const row = { extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [frame] })!] };
        return formatSig(JSON.parse(JSON.stringify(projectCanonicalCourse(importCanonicalCourse(row))[wire])), "long",
          { locale, realizationMode: "normalized" });
      };
      for (const wire of ["fhir", "fhirNext"] as const) {
        expect(label(relation, "en", wire)).toBe("Dilute solution with water 30 minutes " + relation + " dialysis.");
        expect(label(relation, "th", wire)).toMatch(relation === Rel.Before ? /น้ำ\s*30 นาทีก่อนฟอกไต/ : /น้ำ\s*30 นาทีหลังฟอกไต/);
        expect(label(Rel.For, "en", wire)).toContain("for 30 minutes");
      }
    }
  });

  it.each([["exercise", "exercise"], ["dialysis", "dialysis-procedure"], ["exercise", "clinic-exercise"]])(
    "keeps the caller's measured meaning of %s under the code %s", (name, code) => {
      const measured = { instructionConceptMap: { [name]: { code, role: Role.Activity, measuredActivity: true as const } } };
      for (const relation of ["before", "after"]) {
        const { longText, fhir, fhirNext } = parseSig(`Stop medication ${relation} ${name} for 30 minutes`, measured);
        const expected = `Stop ${relation} ${name} for 30 minutes.`;
        expect(longText).toBe(expected);
        for (const wire of [fhir, fhirNext]) {
          const saved = JSON.parse(JSON.stringify(wire));
          expect(formatSig(saved, "long", { locale: "en" })).toBe(expected);
          expect(formatSig(saved, "long", { locale: "th" })).toMatch(/30 นาที\.?$/);
        }
        // An authored offset stays an offset.
        expect(parseSig(`Stop medication 30 minutes ${relation} ${name}`, measured).longText).toBe(`Stop 30 minutes ${relation} ${name}.`);
      }
    });

  it("compares an activity's duration and offset as different orders", () => {
    const marker = '{"url":"measuredActivity","valueBoolean":true},';
    const orders = (name: string, code: string, relation: string) => {
      const marked = JSON.stringify(parseSig(`1 tab po daily; stop medication ${relation} ${name} for 30 minutes`,
        { instructionConceptMap: { [name]: { code, role: Role.Activity, measuredActivity: true } } }).fhirNext);
      expect(marked).toContain(marker);
      return [JSON.parse(marked), JSON.parse(marked.replace(marker, ""))];
    };
    for (const relation of ["before", "after"]) {
      const [lasting, offset] = orders("dialysis", "dialysis-procedure", relation);
      expect(formatSig(lasting, "long", { locale: "en" })).toContain(`Stop ${relation} dialysis for 30 minutes.`);
      expect(formatSig(offset, "long", { locale: "en" })).toContain(`Stop 30 minutes ${relation} dialysis.`);
      for (const [left, right] of [[lasting, offset], [offset, lasting]]) {
        expect(compareDosages(left, right).status).toBe("different");
        expect(areDosagesEquivalent(left, right)).toBe(false);
      }
      expect(areDosagesEquivalent(lasting, JSON.parse(JSON.stringify(lasting)))).toBe(true);
      // A unit the library cannot read, or a missing one, settles neither meaning.
      for (const [order, other] of [[offset, lasting], [lasting, offset]]) for (const unit of ['{"url":"unit","valueString":"นาที"}', ""]) {
        const saved = JSON.stringify(order), known = '{"url":"unit","valueString":"min"}';
        expect(saved).toContain("," + known);
        const unclear = JSON.parse(saved.replace("," + known, unit && "," + unit));
        expect(compareDosages(order, unclear).status).toBe("indeterminate");
        expect(compareDosages(unclear, order).status).toBe("indeterminate");
        // The marker itself still separates them.
        expect(compareDosages(unclear, other).status).toBe("different");
        expect(compareDosages(other, unclear).status).toBe("different");
      }
      // The marker adds nothing when the concept alone already reads as a duration.
      for (const [name, code] of [["medication break", "medication-break"], ["exercise", "clinic-exercise"]]) {
        const [marked, bare] = orders(name, code, relation);
        expect(formatSig(bare, "long", { locale: "en" })).toBe(formatSig(marked, "long", { locale: "en" }));
        expect(compareDosages(marked, bare).status).toBe("equivalent");
      }
    }
  });

  it("states whether a condition follows an activity's duration or its offset", () => {
    const sourceText = "Take medication";
    const label = (conceptId: string | undefined, relation: Rel, locale: string, measuredActivity?: true, quantity: AdviceFrame["args"][0]["quantity"] = { value: 30, unit: "min" }) => {
      const row = { method: { text: "Take" }, extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en",
        actions: [{ force: AdviceForce.Instruction, span: { start: 0, end: sourceText.length }, sourceText,
          predicate: { lemma: "take", semanticClass: "administration", display: "Take", i18n: { th: "รับประทาน" } },
          args: [{ role: Role.Object, text: "medication", i18n: { th: "ยา" } }] }],
        relations: [{ kind: Rel.If, toActionIndex: 0, condition: { role: Role.Condition, text: "pain", i18n: { th: "ปวด" } },
          conditionTiming: { role: Role.Activity, relation, text: "exercise", conceptId, measuredActivity, quantity } }] })!] };
      const saved = projectCanonicalCourse(importCanonicalCourse(JSON.parse(JSON.stringify(row))));
      const labels = [saved.fhir, saved.fhirNext].map(wire =>
        formatSig(JSON.parse(JSON.stringify(wire)), "long", { locale, realizationMode: "normalized" }));
      expect(labels[1]).toBe(labels[0]);
      return labels[0];
    };
    for (const relation of [Rel.Before, Rel.After]) for (const conceptId of ["exercise", undefined]) {
      const thai = relation === Rel.Before ? "ก่อน" : "หลัง";
      expect(label(conceptId, relation, "en")).toContain(`if pain 30 minutes ${relation} exercise.`);
      expect(label(conceptId, relation, "th")).toContain(`30 นาที${thai}ออกกำลังกาย`);
      expect(label(conceptId, relation, "en", true)).toContain(`if pain ${relation} exercise for 30 minutes.`);
      expect(label(conceptId, relation, "th", true)).toContain(`${thai}ออกกำลังกาย 30 นาที`);
      // An unknown amount leaves the relation and names the activity once.
      for (const measured of [undefined, true] as const) {
        expect(label(conceptId, relation, "en", measured, { unit: "min" })).toContain(`if pain ${relation} exercise.`);
        const text = label(conceptId, relation, "th", measured, { unit: "min" });
        expect(text).toContain(`${thai}ออกกำลังกาย`);
        expect(text).not.toMatch(/exercise|นาที/);
      }
    }
  });

  it("names a stopped medicine beside its therapy and another activity's offset", () => {
    const sourceText = "Stop warfarin";
    const warfarin = { role: Role.Object, text: "warfarin", i18n: { th: "วาร์ฟาริน" } };
    const therapy = { role: Role.Activity, text: "therapy", i18n: { th: "การรักษา" } };
    for (const relation of [Rel.Before, Rel.After]) for (const shared of [relation, undefined]) {
      const thai = relation === Rel.Before ? "ก่อน" : "หลัง";
      const surgery = { role: Role.Activity, relation, text: "surgery", i18n: { th: "ผ่าตัด" }, quantity: { value: 5, unit: "d" } };
      const cases: Array<[AdviceFrame["args"], string, string]> = [
        [[warfarin, surgery, therapy], `Stop warfarin therapy 5 days ${relation} surgery.`, `หยุดการรักษาด้วยวาร์ฟาริน 5 วัน${thai}ผ่าตัด.`],
        [[warfarin, therapy, surgery], `Stop warfarin therapy 5 days ${relation} surgery.`, `หยุดการรักษาด้วยวาร์ฟาริน 5 วัน${thai}ผ่าตัด.`],
        [[warfarin, surgery], `Stop warfarin 5 days ${relation} surgery.`, `หยุดวาร์ฟาริน 5 วัน${thai}ผ่าตัด.`]
      ];
      for (const [args, english, thaiText] of cases) {
        const frame: AdviceFrame = { force: AdviceForce.Instruction, span: { start: 0, end: sourceText.length }, sourceText,
          relation: shared, predicate: { lemma: "stop", semanticClass: "administration", display: "Stop", i18n: { th: "หยุด" } }, args };
        const row = { extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [frame] })!] };
        const { fhir, fhirNext } = projectCanonicalCourse(importCanonicalCourse(row));
        for (const wire of [fhir, fhirNext]) for (const [locale, text] of [["en", english], ["th", thaiText]])
          expect(formatSig(JSON.parse(JSON.stringify(wire)), "long", { locale, realizationMode: "normalized" })).toBe(text);
      }
    }
  });

  it("names each of a dilution's two activities once", () => {
    const sourceText = "Dilute the solution";
    for (const relation of [Rel.Before, Rel.After]) for (const shared of [true, false]) {
      const frame: AdviceFrame = { force: AdviceForce.Instruction, span: { start: 0, end: sourceText.length }, sourceText,
        relation: shared ? relation : undefined,
        predicate: { lemma: "dilute", semanticClass: "preparation", display: "Dilute", i18n: { th: "เจือจาง" } },
        args: [{ role: Role.Substance, text: "solution", i18n: { th: "สารละลาย" } },
          { role: Role.Material, relation: Rel.With, text: "water", i18n: { th: "น้ำ" } },
          { role: Role.Duration, relation, text: "30 minutes", quantity: { value: 30, unit: "min" } },
          { role: Role.Activity, relation, text: "infusion", normalized: "infusion", i18n: { th: "การให้ยา" } },
          { role: Role.Activity, relation, text: "dialysis", normalized: "dialysis", i18n: { th: "ฟอกไต" } }] };
      const row = { extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [frame] })!] };
      const { fhir, fhirNext } = projectCanonicalCourse(importCanonicalCourse(row));
      for (const wire of [fhir, fhirNext]) {
        const label = (locale: string) => formatSig(JSON.parse(JSON.stringify(wire)), "long", { locale, realizationMode: "normalized" });
        const english = label("en"), thai = label("th");
        expect(english).toContain("Dilute solution with water");
        expect(english).toContain("30 minutes " + relation + " infusion");
        for (const [text, name] of [[english, "infusion"], [english, "dialysis"], [thai, "การให้ยา"], [thai, "ฟอกไต"]])
          expect(text.split(name)).toHaveLength(2);
      }
    }
  });

  it("keeps a measured activity's own duration beside a separate offset", () => {
    const sourceText = "Prepare the solution";
    for (const relation of [Rel.Before, Rel.After]) for (const shared of [true, false]) for (const lemma of ["dilute", "soak"])
      for (const own of [{ conceptId: "clinic-infusion" }, { measuredActivity: true as const }]) for (const separate of [true, false]) {
      const frame: AdviceFrame = { force: AdviceForce.Instruction, span: { start: 0, end: sourceText.length }, sourceText,
        relation: shared ? relation : undefined,
        predicate: lemma === "dilute" ? { lemma, semanticClass: "preparation", display: "Dilute", i18n: { th: "เจือจาง" } }
          : { lemma, semanticClass: "prepare", display: "Soak", i18n: { th: "แช่" } },
        args: [{ role: Role.Substance, text: "solution", i18n: { th: "สารละลาย" } },
          ...(separate ? [{ role: Role.Duration, relation, text: "30 minutes", quantity: { value: 30, unit: "min" } }] : []),
          { role: Role.Activity, relation, ...own, text: "infusion", normalized: "infusion",
            i18n: { en: "infusion", th: "การให้ยา" }, quantity: { value: 2, unit: "h" } }] };
      const row = { extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [frame] })!] };
      const { fhir, fhirNext } = projectCanonicalCourse(importCanonicalCourse(row));
      for (const wire of [fhir, fhirNext]) {
        const label = (locale: string) => formatSig(JSON.parse(JSON.stringify(wire)), "long", { locale, realizationMode: "normalized" });
        expect(label("en")).toContain((separate ? "30 minutes " : "") + relation + " infusion for 2 hours");
        expect(label("th")).toContain((separate ? "30 นาที" : "") + (relation === Rel.Before ? "ก่อน" : "หลัง") + "การให้ยา 2 ชั่วโมง");
      }
    }
  });
});
