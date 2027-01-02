import { describe, expect, it } from "vitest";
import {
  EventTiming, FhirDayOfWeek, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  parseSig, projectCanonicalCourse,
} from "../src/index";
import type { CanonicalAdministration, CanonicalCourse, CanonicalRecurrence, DueDose,
  FhirDosage, NextDueDoseOptions } from "../src/index";

const midnight = "2026-01-05T00:00:00Z";
const utc = { from: midnight, orderedAt: midnight, timeZone: "UTC", limit: 4 };
const tablet = (value: number) => ({ value, unit: "tablet" });
const member = (value: number, recurrence: CanonicalRecurrence): CanonicalAdministration => ({
  kind: "administration", amounts: [{ quantity: tablet(value) }], schedule: { recurrence },
});
const at = (day: string, clock: string) => `${day}T${clock}:00+00:00`;

function views(course: CanonicalCourse) {
  const { fhir, fhirNext } = projectCanonicalCourse(course);
  return [course, structuredClone(fhir), structuredClone(fhirNext)];
}

function due(input: Parameters<typeof nextDueDoses>[0], options: NextDueDoseOptions): DueDose[] {
  const result = nextDueDosesDetailed(input, options);
  expect(result.map(item => item.time)).toEqual(nextDueDoses(input, options));
  return result;
}

describe("detailed scheduled opportunities", () => {
  it("identifies the last morning of a three-dose course on the clinic's daily rounds", () => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member(1, {
      frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, count: 3,
      anchors: [EventTiming.Evening, EventTiming.Morning],
    })] }] };
    for (const input of views(course)) {
      const result = due(input, { ...utc, from: at("2026-01-06", "00:00") });
      expect(result.map(dose => [dose.time, dose.origins])).toEqual([
        [at("2026-01-06", "08:00"), [{ kind: "anchor", code: EventTiming.Morning }]],
      ]);
    }
  });

  it("retains the mobile and day-table dose across a saved titration, pause, and restart", () => {
    const row = (sequence: number, value: number, when: EventTiming[], start: string, end?: string): FhirDosage => ({
      sequence, doseAndRate: [{ doseQuantity: tablet(value) }],
      timing: { repeat: { when, boundsPeriod: { start, end } } },
    });
    const saved = [
      row(1, 1, [EventTiming.Morning, EventTiming.Evening], "2026-11-21", "2026-12-04"),
      row(2, 1, [EventTiming.Morning], "2026-12-05", "2026-12-18"),
      row(2, 0.25, [EventTiming.Evening], "2026-12-05", "2026-12-18"),
      row(3, 1, [EventTiming.Morning], "2027-01-02"),
      row(3, 0.75, [EventTiming.Evening], "2027-01-02"),
    ];
    const expected = [
      ["2026-12-18T07:10:00+07:00", 1, EventTiming.Morning, 1, 0],
      ["2026-12-18T18:00:00+07:00", 0.25, EventTiming.Evening, 1, 1],
      ["2027-01-02T07:10:00+07:00", 1, EventTiming.Morning, 2, 0],
      ["2027-01-02T18:00:00+07:00", 0.75, EventTiming.Evening, 2, 1],
    ];
    const options = {
      from: "2026-12-18T00:00:00+07:00", orderedAt: "2026-11-21T08:00:00+07:00",
      timeZone: "Asia/Bangkok", eventClock: { [EventTiming.Morning]: "07:10", [EventTiming.Evening]: "18:00" }, limit: 4,
    };
    for (const input of [...views(importCanonicalCourse(saved)), structuredClone(saved)]) {
      expect(due(input, options).map(dose => [
        dose.time, dose.administration.amounts?.[0].quantity?.value,
        dose.origins?.[0]?.kind === "anchor" && dose.origins[0].code,
        dose.source?.stageIndex, dose.source?.administrationIndex,
      ])).toEqual(expected);
    }
  });

  it("keeps distinct doses with the same clock and coalesces the selectors of only one dose", () => {
    const first = member(1, { anchors: [EventTiming.Breakfast, EventTiming.Lunch], clocks: ["08:00:00"] });
    const second = member(2, { anchors: [EventTiming.Morning] });
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [first, second] }] };
    const options = { ...utc, limit: 2, eventClock: {
      [EventTiming.Breakfast]: "08:00", [EventTiming.Lunch]: "08:00", [EventTiming.Morning]: "08:00",
    } };
    for (const input of views(course)) {
      const result = due(input, options);
      expect(result.map(dose => dose.time)).toEqual([at("2026-01-05", "08:00"), at("2026-01-05", "08:00")]);
      expect(result.map(dose => dose.administration.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(result.map(dose => dose.source?.administrationIndex)).toEqual([0, 1]);
      expect(result[0].origins).toEqual([
        { kind: "anchor", code: EventTiming.Breakfast },
        { kind: "anchor", code: EventTiming.Lunch },
        { kind: "clock", clock: "08:00:00" },
      ]);
      expect(result[1].origins).toEqual([{ kind: "anchor", code: EventTiming.Morning }]);
      if (input === course) expect(result[0].administration).toBe(first);
    }
  });

  it("keeps two offset anchors resolving to the first accepted instant", () => {
    const timing = { anchors: [EventTiming["After Breakfast"], EventTiming["Before Lunch"]], offset: 60 };
    const options = { ...utc, limit: 1, eventClock: {
      [EventTiming.Breakfast]: "08:00", [EventTiming.Lunch]: "10:00",
    } };
    const result = due(member(1, timing), options);
    expect(result.map(dose => [dose.time, dose.origins])).toEqual([[
      at("2026-01-05", "09:00"), [
        { kind: "anchor", code: EventTiming["After Breakfast"], event: EventTiming.Breakfast },
        { kind: "anchor", code: EventTiming["Before Lunch"], event: EventTiming.Lunch },
      ],
    ]]);
  });

  it("retains coincident offset origins in a multi-day frequency distribution", () => {
    const first = member(1, {
      anchors: [EventTiming["After Breakfast"], EventTiming["Before Lunch"]], offset: 60,
      frequency: 4, period: 2, periodUnit: "d",
    });
    const before = structuredClone(first);
    const result = due(first, { ...utc, limit: 1, eventClock: {
      [EventTiming.Breakfast]: "08:00", [EventTiming.Lunch]: "10:00",
    } });
    expect(result.map(dose => [dose.time, dose.origins])).toEqual([[
      at("2026-01-05", "09:00"), [
        { kind: "anchor", code: EventTiming["After Breakfast"], event: EventTiming.Breakfast },
        { kind: "anchor", code: EventTiming["Before Lunch"], event: EventTiming.Lunch },
      ],
    ]]);
    expect(first).toEqual(before);
  });

  it.each([
    { period: 1, periodUnit: FhirPeriodUnit.Week, day: FhirDayOfWeek.Monday, date: "2026-01-05" },
    { period: 7, periodUnit: FhirPeriodUnit.Day, day: FhirDayOfWeek.Tuesday, date: "2026-01-06" },
  ])("places all three weekly doses on the selected weekday ($date)", ({ date, day, ...period }) => {
    const recurrence: CanonicalRecurrence = { ...period, frequency: 3, dayOfWeek: [day] };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ quantity: { value: 200, unit: "mg" } }], schedule: { recurrence },
    }] }] };
    const before = structuredClone(course);
    for (const dosage of views(course)) {
      const options = { ...utc, limit: 3 };
      expect(due(dosage, options).map(d => d.time)).toEqual(["08:00", "14:00", "20:00"].map(t => at(date, t)));
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 600, unit: "mg" });
    }
    expect(course).toEqual(before);
  });

  it.each(["between 10:00 and 18:00", "while awake"])("spaces Monday doses inside the window %s", window => {
    const parsed = parseSig(`Take 1 tablet three times a week on Monday ${window}`, { locale: "en" });
    const options = { ...utc, eventClock: { WAKE: "10:00", HS: "18:00" } };
    for (const dosage of views(parsed.meta.canonical!.course!)) {
      expect(due(dosage, options).map(d => d.time)).toEqual([
        at("2026-01-05", "10:00"), at("2026-01-05", "12:40"), at("2026-01-05", "15:20"), at("2026-01-12", "10:00"),
      ]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 13, durationUnit: FhirPeriodUnit.Hour }).totalUnits)
        .toBe(2);
    }
  });

  it("keeps overnight rounds on the opening weekday and respects the weekly total on a later query", () => {
    const dosage = member(1, { frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Week,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday],
      clockWindow: { start: "20:00", end: "08:00", endInclusive: false } });
    const options = { ...utc, from: "2026-01-06T00:00:00Z", limit: 3 };
    expect(due(dosage, options).map(d => d.time)).toEqual([
      at("2026-01-06", "02:00"), at("2026-01-08", "20:00"), at("2026-01-12", "20:00"),
    ]);
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 6, durationUnit: FhirPeriodUnit.Day }).totalUnits)
      .toBe(2);
  });

  it("keeps a registered eight-hour interval across a full week of selected days", () => {
    const dosage = member(1, { frequency: 21, period: 1, periodUnit: FhirPeriodUnit.Week,
      dayOfWeek: Object.values(FhirDayOfWeek) });
    dosage.schedule!.code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "Q8H" }] };
    expect(due(dosage, utc).map(d => d.time)).toEqual([
      at("2026-01-05", "00:00"), at("2026-01-05", "08:00"), at("2026-01-05", "16:00"), at("2026-01-06", "00:00"),
    ]);
    expect(calculateTotalUnits({ dosage, ...utc, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(21);
  });

  it("keeps a coded bedtime ahead of default weekday rounds", () => {
    const dosage: CanonicalAdministration = { kind: "administration", schedule: {
      recurrence: { frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Week, dayOfWeek: [FhirDayOfWeek.Monday] },
      code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BED" }] },
    } };
    expect(nextDueDoses(dosage, { ...utc, limit: 2, eventClock: { [EventTiming["Before Sleep"]]: "22:00" } }))
      .toEqual([at("2026-01-05", "22:00"), at("2026-01-12", "22:00")]);
  });

  it("shares clinic rounds across weekdays without reopening a spent weekly allowance", () => {
    const dosage = member(1, { frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Week,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday] });
    const options = { ...utc, frequencyDefaults: { byFrequency: { "freq:2/d": ["07:30", "18:30"] } } };
    const result = due(dosage, options);
    expect(result.map(d => d.time)).toEqual([
      at("2026-01-05", "07:30"), at("2026-01-05", "18:30"), at("2026-01-08", "07:30"), at("2026-01-12", "07:30"),
    ]);
    expect(result[0].origins).toEqual([{ kind: "configured-clock", clock: "07:30:00" }]);
    const late = { ...options, from: "2026-01-06T00:00:00Z", limit: 2 };
    expect(due(dosage, late).map(d => d.time)).toEqual([at("2026-01-08", "07:30"), at("2026-01-12", "07:30")]);
    expect(calculateTotalUnits({ dosage, ...late, durationValue: 6, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
  });

  it("excludes an exhausted source-period origin from an accepted coincident clock", () => {
    const first = member(1, {
      frequency: 1, period: 1, periodUnit: "wk",
      dayOfWeek: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      clocks: ["00:30:00"], anchors: [EventTiming["After Dinner"]],
    });
    const before = structuredClone(first);
    const result = due(first, { ...utc, limit: 2,
      eventClock: { [EventTiming.Dinner]: "23:30" },
      mealOffsets: { [EventTiming["After Dinner"]]: 60 },
    });
    expect(result.map(dose => [dose.time, dose.origins])).toEqual([
      [at("2026-01-05", "00:30"), [{ kind: "clock", clock: "00:30:00" }]],
      [at("2026-01-12", "00:30"), [{ kind: "clock", clock: "00:30:00" }]],
    ]);
    expect(first).toEqual(before);
  });

  it("coalesces a shifted meal and clock admitted to the same source-period occurrence", () => {
    const first = member(1, {
      frequency: 2, period: 1, periodUnit: "wk",
      dayOfWeek: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      clocks: ["00:30:00"], anchors: [EventTiming["After Dinner"]],
    });
    const before = structuredClone(first);
    const result = due(first, { ...utc, limit: 2,
      eventClock: { [EventTiming.Dinner]: "23:30" },
      mealOffsets: { [EventTiming["After Dinner"]]: 60 },
    });
    expect(result.map(dose => [dose.time, dose.origins])).toEqual([
      [at("2026-01-05", "00:30"), [{ kind: "clock", clock: "00:30:00" }]],
      [at("2026-01-06", "00:30"), [
        { kind: "anchor", code: EventTiming["After Dinner"], event: EventTiming.Dinner },
        { kind: "clock", clock: "00:30:00" },
      ]],
    ]);
    expect(first).toEqual(before);
  });

  it("matches legacy condition evaluations across coalesced source periods", () => {
    const first = member(1, {
      frequency: 8, period: 1, periodUnit: "wk",
      dayOfWeek: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      clocks: ["00:30:00"], anchors: [EventTiming["After Dinner"]],
    });
    first.predicate = { kind: "text", text: "Only when directed" };
    const before = structuredClone(first), legacyCalls: string[] = [], detailedCalls: string[] = [];
    const options = { ...utc, from: "2026-01-11T00:00:00Z", limit: 1,
      eventClock: { [EventTiming.Dinner]: "23:30" },
      mealOffsets: { [EventTiming["After Dinner"]]: 60 },
    };
    const detailed = nextDueDosesDetailed(first, { ...options, evaluateCondition: (_, time) => {
      detailedCalls.push(time); return true;
    } });
    const legacy = nextDueDoses(first, { ...options, evaluateCondition: (_, time) => {
      legacyCalls.push(time); return true;
    } });
    expect(legacy).toEqual([at("2026-01-11", "00:30")]);
    expect(detailed.map(dose => dose.time)).toEqual(legacy);
    expect(detailed[0].origins).toEqual([
      { kind: "anchor", code: EventTiming["After Dinner"], event: EventTiming.Dinner },
      { kind: "clock", clock: "00:30:00" },
    ]);
    expect(detailedCalls, JSON.stringify({ legacyCalls, detailedCalls })).toEqual(legacyCalls);
    expect(first).toEqual(before);
  });

  it("supports matching authored or selected meal identities across medication schedules", () => {
    const eventClock = { [EventTiming.Breakfast]: "08:00", [EventTiming.Lunch]: "12:00" };
    const options = { ...utc, eventClock, mealOffsets: { [EventTiming["Before Meal"]]: -30 }, limit: 2 };
    const daily = { period: 1, periodUnit: "d" as const };
    const levodopa = member(100, { ...daily, anchors: [EventTiming["Before Meal"]] });
    levodopa.amounts = [{ quantity: { value: 100, unit: "mg" } }];
    const adjunct = member(1, { ...daily, anchors: [EventTiming.Breakfast] });
    const doses = due(levodopa, options);
    expect(doses.map(dose => [dose.time, dose.administration.amounts?.[0].quantity])).toEqual([
      [at("2026-01-05", "07:30"), { value: 100, unit: "mg" }],
      [at("2026-01-05", "11:30"), { value: 100, unit: "mg" }],
    ]);
    expect(doses.map(dose => dose.origins)).toEqual([
      [{ kind: "anchor", code: EventTiming["Before Meal"], event: EventTiming.Breakfast }],
      [{ kind: "anchor", code: EventTiming["Before Meal"], event: EventTiming.Lunch }],
    ]);
    expect(due(adjunct, options)[0].origins).toEqual([{ kind: "anchor", code: EventTiming.Breakfast }]);
    const rounds = member(1, { ...daily, frequency: 1 });
    expect(due(rounds, { ...options, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } })[0].origins)
      .toEqual([{ kind: "configured-clock", clock: "08:00:00" }]);
    expect(due(rounds, options)[0].origins).toBeUndefined();
  });

  it("preserves the selected alternative's original slot and the finite successor", () => {
    const parsed = parseSig("Instill 1 drop right eye at 08:00 once or 2 drops right eye at 09:00 once, then 3 drops right eye at 10:00 once");
    const course = parsed.meta.canonical!.course!;
    const branch = course.stages[0].administrations[1];
    const choice = branch.choice!;
    const options = { ...utc, alternativeChoices: { [choice.groupId]: choice.branchId } };
    for (const input of views(course)) {
      const result = due(input, options);
      expect(result.map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value,
        dose.source?.stageIndex, dose.source?.administrationIndex])).toEqual([
        [at("2026-01-05", "09:00"), 2, 0, 1], [at("2026-01-05", "10:00"), 3, 1, 0],
      ]);
      expect(result[0].origins).toEqual([{ kind: "clock", clock: "09:00:00" }]);
      if (input === course) expect(result[0].administration).toBe(branch);
    }
  });

  it("retains an explicit date under displacement without treating a partial date as an occurrence", () => {
    const first = member(1, { clocks: ["20:00:00"] });
    first.delayMinutes = 300;
    first.schedule!.explicitEvents = ["2026-01", "2026-01-05", "2026-01-06T01:00:00Z"];
    const result = due(first, utc);
    expect(result.map(dose => [dose.time, dose.origins])).toEqual([
      [at("2026-01-06", "01:00"), [{ kind: "date", value: "2026-01-05" }, { kind: "clock", clock: "20:00:00" }]],
      [at("2026-01-06", "06:00"), [{ kind: "date", value: "2026-01-06T01:00:00Z" }]],
    ]);
    expect(result[0].administration).toBe(first);
    expect(result[0].source).toBeUndefined();
  });

  it("keeps opportunity flags and quantities through condition, exclusion, and count admission", () => {
    const first = member(1, { clocks: ["08:00:00", "20:00:00"], count: 2 });
    first.predicate = { kind: "text", text: "Only when directed" };
    first.excludedDates = ["2026-01-05"];
    first.asNeeded = true;
    first.amounts = [{ range: { low: tablet(1), high: tablet(3) } }];
    const assumed = due(first, utc);
    expect(assumed.map(dose => [dose.time, dose.condition, dose.asNeeded])).toEqual([
      [at("2026-01-06", "08:00"), "assumed", true], [at("2026-01-06", "20:00"), "assumed", true],
    ]);
    const legacy: string[] = [], detailed: string[] = [];
    const guarded = nextDueDosesDetailed(first, { ...utc, evaluateCondition: (_, time) => {
      detailed.push(time); return time.includes("T20:");
    } });
    expect(guarded.map(dose => dose.time)).toEqual(nextDueDoses(first, { ...utc, evaluateCondition: (_, time) => {
      legacy.push(time); return time.includes("T20:");
    } }));
    expect(detailed).toEqual(legacy);
    expect(guarded.map(dose => [dose.time, dose.condition, dose.asNeeded])).toEqual([
      [at("2026-01-06", "20:00"), "evaluated", true], [at("2026-01-07", "20:00"), "evaluated", true],
    ]);
    expect(guarded[0].administration.amounts?.[0]).toEqual({ range: { low: tablet(1), high: tablet(3) } });
  });

  it("preserves source identity through independent cycles and simultaneous selection", () => {
    const qd = { clocks: ["08:00:00"], period: 1, periodUnit: "d" as const, courseLength: { value: 1, code: "d" } };
    const first = { ...member(1, qd), sourceMember: 5 };
    const second = { ...member(2, qd), sourceMember: 9 };
    const course: CanonicalCourse = {
      kind: "course", stages: [{ administrations: [first, second] }],
      trackCycles: [{ members: [5], interval: { value: 2, code: "d" }, count: 2 },
        { members: [9], interval: { value: 3, code: "d" }, count: 2 }],
    };
    const result = due(course, utc);
    expect(result.map(dose => [dose.time, dose.source?.trackIndex, dose.source?.sourceMember])).toEqual([
      [at("2026-01-05", "08:00"), 0, 5], [at("2026-01-05", "08:00"), 1, 9],
      [at("2026-01-07", "08:00"), 0, 5], [at("2026-01-08", "08:00"), 1, 9],
    ]);
    expect(result.map(dose => dose.administration)).toEqual([first, second, first, second]);
  });

  it("keeps provenance at chronological shared-count acceptance", () => {
    const sharedCount = { groupId: "meal cap", countMax: 2 };
    const quantities = [1, 2, 3];
    const anchors = [EventTiming.Breakfast, EventTiming.Lunch, EventTiming.Dinner];
    const course: CanonicalCourse = {
      kind: "course", stages: [{ administrations: anchors.map((anchor, index) =>
        member(quantities[index], { anchors: [anchor], sharedCount })) }],
    };
    const options = { ...utc, eventClock: { [EventTiming.Breakfast]: "08:00",
      [EventTiming.Lunch]: "12:00", [EventTiming.Dinner]: "18:00" } };
    for (const input of views(course)) {
      const result = due(input, options);
      expect(result.map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value,
        dose.source?.administrationIndex, dose.origins])).toEqual([
        [at("2026-01-05", "08:00"), 1, 0, [{ kind: "anchor", code: EventTiming.Breakfast }]],
        [at("2026-01-05", "12:00"), 2, 1, [{ kind: "anchor", code: EventTiming.Lunch }]],
      ]);
    }
  });
});
