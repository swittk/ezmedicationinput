import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, EventTiming, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src";

const start = "2027-01-01T00:00:00Z";
const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 2,
  durationValue: 1, durationUnit: FhirPeriodUnit.Day, eventClock: { CM: "08:00", CV: "18:00" } };
function views(source: string) {
  const p = parseSig(source);
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)];
}

describe("Complete daily positions and bounded observation", () => {
  it("retains both immediate meals at the selected time", () => {
    for (const dosage of views("Take 1 tablet daily immediately before breakfast and dinner")) {
      expect(nextDueDoses(dosage, options).map(t => t.slice(11, 16))).toEqual(["08:00", "18:00"]);
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(2);
    }
  });


  it.each([
    ["immediately before breakfast and at bedtime", "07:30", "22:00", 1],
    ["daily after breakfast and immediately after dinner", "08:30", "18:30", 1],
    ["immediately before breakfast and at noon for 7 days", "07:30", "12:00", 7],
    ["after breakfast and immediately after dinner for 7 days", "08:30", "18:30", 7],
    ["now and after breakfast", "00:00", "08:30", 1]
  ] as const)("binds an adjacent modifier and preserves a separate immediate dose in %s", (tail, first, second, days) => {
    const query = { ...options, durationValue: days, limit: 2 * days,
      eventClock: { ACM: "07:30", PCM: "08:30", PCV: "18:30", NOON: "12:00", HS: "22:00" } };
    const expected: string[] = [];
    for (let day = 1; day <= days; day++) {
      for (const time of [first, second]) expected.push("2027-01-0" + day + "T" + time + ":00+00:00");
    }
    for (const dosage of views("Take 1 tablet " + tail)) {
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, query).map(item => item.time)).toEqual(expected);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(expected.length);
    }
  });

  it.each([
    "2 times a day immediately before breakfast and at bedtime",
    "immediately before breakfast and at bedtime 2 times a day",
    "immediately before breakfast and at bedtime twice daily"
  ])("counts the two named positions once in %s", tail => {
    const source = "Take 1 tablet " + tail + " for 7 days";
    const query = { ...options, durationValue: 7, limit: 15, eventClock: { ACM: "07:30", HS: "22:00" } };
    const expected: string[] = [];
    for (let day = 1; day <= 7; day++) {
      expected.push("2027-01-0" + day + "T07:30:00+00:00", "2027-01-0" + day + "T22:00:00+00:00");
    }
    for (const dosage of views(source)) {
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, query).map(item => item.time)).toEqual(expected);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(14);
    }
  });

  it("keeps the monitoring duration separate from the dose", () => {
    for (const dosage of views("Take 1 tablet now, then monitor for bleeding every 6 hours for 3 days")) {
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/observe for bleeding for 3 days every 6 hours/i);
      expect(nextDueDoses(dosage, options)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 4 }).totalUnits).toBe(1);
    }
  });

  it("keeps a monitoring interval and its duration off both measured doses", () => {
    const source = "Take 1 tablet now, then monitor for bleeding every 6 hours for 3 days, " +
      "then take 2 tablets daily for 2 days";
    for (const dosage of views(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
      const [first, second] = stages.map(s => s.administrations[0]);
      expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(second.amounts?.[0].quantity?.value).toBe(2);
      expect(second.schedule?.recurrence?.courseLength?.value).toBe(2);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/observe for bleeding for 3 days every 6 hours/i);
    }
  });
});

describe("Referenced meal positions after a dose change", () => {
  it.each([
    [" 45 minutes before dinner", "17:15"],
    ["", "17:30"]
  ])("keeps the actual dinner offset for each option after a change%s", (offset, atDinner) => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets" + offset +
      " for 7 days, then take 3 tablets at the same times";
    for (const dosage of views(source)) {
      const course = importCanonicalCourse(dosage);
      const initial = course.stages[0].administrations;
      expect(initial).toHaveLength(2);
      for (const i of [0, 1]) {
        const choice = initial[i].choice!;
        const q = { ...options, from: "2027-01-15T00:00:00Z",
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const due = nextDueDosesDetailed(dosage, q);
        expect(due.map(dose => [dose.time, dose.administration.amounts?.[0]?.quantity?.value]))
          .toEqual((i ? ["09:00", "19:00"] : ["07:30", atDinner])
            .map(t => ["2027-01-15T" + t + ":00+00:00", 3]));
        expect(calculateTotalUnits({ dosage, ...q }).totalUnits).toBe(6);
      }
    }
  });
});

describe("One limit for the following phase across its meal positions", () => {
  it.each([1, 3, 4])("counts %i doses in the chosen option", count => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 3 tablets at the same times for " + count + (count === 1 ? " dose" : " doses");
    for (const dosage of views(source)) {
      const initial = importCanonicalCourse(dosage).stages[0].administrations;
      expect(initial).toHaveLength(2);
      for (const [index, member] of initial.entries()) {
        const choice = member.choice!;
        const q = { ...options, from: "2027-01-15T00:00:00Z", limit: 8, durationValue: 7,
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const positions: string[] = [];
        for (const day of ["15", "16"]) for (const at of index ? ["09:00", "19:00"] : ["07:30", "17:15"])
          positions.push("2027-01-" + day + "T" + at + ":00+00:00");
        const expected = positions.slice(0, count);
        expect(nextDueDoses(dosage, q)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, q).map(dose => dose.time)).toEqual(expected);
        expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(3 * count);
      }
    }
  });
});

describe("Referenced meal times with a new cadence or selected weekdays", () => {
  it.each([
    ["twice daily at the same times", "15", "16", 84],
    ["at the same times on Mondays", "18", "25", 12],
    ["on Monday at the same times", "18", "25", 12],
    ["at the same times on Tuesday and Thursday", "19", "21", 24]
  ] as const)("uses the chosen meals %s", (tail, firstDay, nextDay, total) => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 3 tablets " + tail;
    for (const dosage of views(source)) {
      const members = importCanonicalCourse(dosage).stages[0].administrations;
      expect(members).toHaveLength(2);
      for (const [i, member] of members.entries()) {
        const choice = member.choice!;
        const q = { ...options, from: "2027-01-15T00:00:00Z", limit: 4, durationValue: 14,
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const expected: string[] = [];
        for (const day of [firstDay, nextDay]) for (const at of i ? ["09:00", "19:00"] : ["07:30", "17:15"])
          expected.push("2027-01-" + day + "T" + at + ":00+00:00");
        expect(nextDueDoses(dosage, q)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, q).map(dose => dose.time)).toEqual(expected);
        expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(total);
      }
    }
  });
});

describe("Named exceptions and alternate weeks on a new dose", () => {
  const base = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-18T00:00:00Z",
    timeZone: "UTC", durationValue: 14, durationUnit: FhirPeriodUnit.Day,
    eventClock: { CM: "08:00", CV: "18:00" } };
  it.each([
    ["every Monday except the morning dose", "dinner"],
    ["every Monday except the evening dose", "breakfast"],
    ["every other Monday", "both"],
    ["every 2 weeks on Monday", "both"]
  ] as const)("keeps the chosen phase positions %s", (tail, retained) => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 3 tablets at the same times " + tail;
    for (const dosage of views(source)) {
      const original = importCanonicalCourse(dosage).stages[0].administrations;
      expect(original).toHaveLength(2);
      for (const [i, member] of original.entries()) {
        const choice = member.choice!;
        const options = { ...base, limit: 2, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const breakfast = i ? "09:00" : "07:30", dinner = i ? "19:00" : "17:15";
        const times = retained === "both" ? [breakfast, dinner] : [retained === "dinner" ? dinner : breakfast];
        const days = retained === "both" ? ["01-18", "02-01"] : ["01-18", "01-25"];
        const expected: string[] = [];
        for (const day of days) for (const t of times) expected.push("2027-" + day + "T" + t + ":00+00:00");
        const query = { ...options, limit: expected.length };
        expect(nextDueDoses(dosage, query)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, query).map(item => item.time)).toEqual(expected);
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(6);
        expect(nextDueDoses(dosage, { ...options, from: "2027-01-11T00:00:00Z" })).toEqual(
          [breakfast, dinner].map(t => "2027-01-11T" + t + ":00+00:00"));
      }
    }
  });

  it("retains every additive meal time through a named change and its continuation", () => {
    const source = "Take 1 tablet 30 minutes before and 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 3 tablets at the same times";
    for (const dosage of views(source)) {
      const course = importCanonicalCourse(dosage);
      expect(course.stages).toHaveLength(3);
      for (const stage of course.stages)
        for (const member of stage.administrations) expect(member.choice).toBeUndefined();
      for (const [day, dinner, total] of [["04", "17:30", 4], ["11", "17:15", 5], ["18", "17:15", 12]] as const) {
        const date = "2027-01-" + day + "T";
        const query = { ...base, from: date + "00:00:00Z", durationValue: 1, limit: 4 };
        expect(nextDueDoses(dosage, query)).toEqual(["07:30", "09:00", dinner, "19:00"].map(t => date + t + ":00+00:00"));
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
      }
    }
  });

  it("takes noon from the earlier week without carrying its three weekly doses onto Sunday", () => {
    const source = "Take 1 tablet at noon 3 times a week on Monday Wednesday and Friday, " +
      "then take 2 tablets at the same times on Sunday";
    for (const dosage of views(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(2);
      const [prior, next] = stages.map(stage => stage.administrations[0].schedule!.recurrence!);
      expect(prior).toMatchObject({ dayOfWeek: ["mon", "wed", "fri"], anchors: ["NOON"] });
      expect(next).toMatchObject({ dayOfWeek: ["sun"], anchors: ["NOON"] });
      expect(next.frequency).not.toBe(3);
    }
  });

  it.each([["Monday", "18"], ["Tuesday", "19"]])("keeps %s or Thursday independent of the meal choice", (day, date) => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 3 tablets at the same times on " + day + " or Thursday";
    for (const dosage of views(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(3);
      const days = new Map<string, string>();
      for (const member of stages[2].administrations) {
        const choice = member.choice!;
        days.set(choice.branchId, choice.groupId);
      }
      expect(days.size).toBe(2);
      expect(stages[0].administrations).toHaveLength(2);
      for (const [i, member] of stages[0].administrations.entries()) {
        const meal = member.choice!;
        const times = i ? ["09:00", "19:00"] : ["07:30", "17:15"];
        for (const [j, [branch, group]] of Array.from(days).entries()) {
          expect(group).not.toBe(meal.groupId);
          const query = { ...base, limit: 2, alternativeChoices: { [meal.groupId]: meal.branchId, [group]: branch } };
          const expected = times.map(t => "2027-01-" + (j ? "21" : date) + "T" + t + ":00+00:00");
          expect(nextDueDoses(dosage, query)).toEqual(expected);
          expect(nextDueDosesDetailed(dosage, query).map(d => d.time)).toEqual(expected);
          expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(12);
          expect(nextDueDoses(dosage, { ...query, from: "2027-01-11T00:00:00Z" }))
            .toEqual(times.map(t => "2027-01-11T" + t + ":00+00:00"));
        }
      }
    }
  });

  it("leaves an incompatible breakfast modifier unresolved on a dinner-only change", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 15 minutes before breakfast for 7 days, " +
      "then take 3 tablets at the same times";
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toContain("15 minutes before breakfast");
    expect(parsed.meta.leftoverText).toContain("take 3 tablets at the same times");
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)]) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(2);
      const replacement = stages[1].administrations.filter(member =>
        member.schedule?.recurrence?.anchors?.some(anchor => anchor === "ACV"));
      expect(replacement).toHaveLength(1);
      expect(replacement[0].schedule?.recurrence).toMatchObject({ anchors: ["ACV"], offset: 30 });
    }
  });

  it("limits as-needed use to the new weekday dose in both meal choices", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 3 tablets at the same times every Monday and Friday if needed";
    for (const dosage of views(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(3);
      expect(stages[0].administrations).toHaveLength(2);
      for (const stage of stages.slice(0, 2))
        for (const member of stage.administrations) expect(member.asNeeded).toBeFalsy();
      for (const member of stages[2].administrations) expect(member.asNeeded).toBe(true);
      for (const [i, member] of stages[0].administrations.entries()) {
        const choice = member.choice!;
        const query = { ...base, limit: 4, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const times = i ? ["09:00", "19:00"] : ["07:30", "17:15"];
        const expected: string[] = [];
        for (const day of ["01-18", "01-22"]) for (const time of times) expected.push("2027-" + day + "T" + time + ":00+00:00");
        expect(nextDueDoses(dosage, query)).toEqual(expected);
        expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 24, quantityKind: "maximum" });
      }
    }
  });

  it("removes the named dose from the local clock pair", () => {
    for (const dosage of views("Take 1 tablet at 8 am and 8 pm every Monday except the morning dose")) {
      expect(nextDueDoses(dosage, { ...base, limit: 2 })).toEqual([
        "2027-01-18T20:00:00+00:00", "2027-01-25T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...base, dosage }).totalUnits).toBe(2);
    }
  });

  it("keeps a dose exception unallocated when no schedule position is available", () => {
    const source = "Take 1 tablet daily except the morning dose";
    for (const dosage of views(source)) {
      expect(nextDueDoses(dosage, { ...base, limit: 2 })).toEqual([]);
      expect(() => calculateTotalUnits({ ...base, dosage })).toThrow(
        /no executable frequency or dosing time/);
    }
  });
});

describe("A named exception across a meal choice and a fixed clock", () => {
  const entry = "30 minutes before or 1 hour after breakfast and dinner at 20:00 for 7 days, ";
  const base = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-18T00:00:00Z",
    timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { CM: "08:00", CV: "18:00" }, limit: 2 };

  it.each([
    ["Take 1 tablet " + entry + "then take 2 tablets at the same times every Monday", "17:30", 2, 4],
    ["Take 1 tablet three times daily " + entry + "then take 3 tablets at the same times", "17:30", 3, 42],
    ["Take 1 tablet three times daily " + entry +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 4 tablets at the same times every Monday", "17:15", 4, 8],
  ] as const)("retains the shared clock after %s except the morning dose", (prefix, before, amount, total) => {
    for (const dosage of views(prefix + " except the morning dose")) {
      const initial = importCanonicalCourse(dosage).stages[0].administrations;
      const choices = initial.filter(member => member.choice);
      expect(choices).toHaveLength(2);
      expect(() => calculateTotalUnits({ ...base, dosage })).toThrow(/choose one branch/i);
      for (const [index, member] of choices.entries()) {
        const choice = member.choice!;
        const query = { ...base, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const expected = [index ? "19:00" : before, "20:00"].map(time => "2027-01-18T" + time + ":00+00:00");
        expect(nextDueDoses(dosage, query)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, query).map(item =>
          [item.time, item.administration.amounts?.[0]?.quantity?.value])).toEqual(expected.map(time => [time, amount]));
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
        const earlier = { ...query, from: base.orderedAt, limit: 3 };
        expect(nextDueDoses(dosage, earlier)).toEqual(
          (index ? ["09:00", "19:00", "20:00"] : ["07:30", "17:30", "20:00"])
            .map(time => "2027-01-04T" + time + ":00+00:00"));
        expect(calculateTotalUnits({ ...earlier, dosage }).totalUnits).toBe(21);
      }
    }
  });

  it.each([
    { source: "Take 1 tablet at 20:00 30 minutes before or 1 hour after breakfast and dinner" },
    { source: "Take 1 tablet 30 minutes before or 1 hour after wardbell and restbell at 20:00",
      instructionConceptMap: {
        wardbell: { code: "wardbell", display: "Ward bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Breakfast },
        restbell: { code: "restbell", display: "Rest bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Dinner }
      } }
  ])("keeps both linked alternatives and the independent fixed clock for $source", ({ source, instructionConceptMap }) => {
    const parsed = parseSig(source + " for 7 days, then take 2 tablets at the same times every Monday except the morning dose",
      { instructionConceptMap });
    expect(parsed.meta.leftoverText).toBeFalsy();
    const native = parsed.meta.canonical.course!, fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
    for (const dosage of [native, fresh(projectCanonicalCourse(native).fhir), fresh(parsed.fhirNext),
        fresh(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
      const [initial, later] = importCanonicalCourse(dosage).stages;
      expect(initial.administrations.filter(row => !row.choice).map(row => row.schedule?.recurrence?.clocks))
        .toEqual([["20:00:00"]]);
      expect(later.administrations.filter(row => !row.choice).map(row => row.schedule?.recurrence?.clocks))
        .toEqual([["20:00:00"]]);
      const alternatives = initial.administrations.filter(row => row.choice);
      expect(alternatives.map(row => row.schedule?.recurrence?.anchors)).toEqual([["ACM", "ACV"], ["PCM", "PCV"]]);
      expect(later.administrations.filter(row => row.choice).map(row => row.schedule?.recurrence?.anchors))
        .toEqual([["ACV"], ["PCV"]]);
      expect(() => calculateTotalUnits({ ...base, dosage })).toThrow(/choose one branch/i);
      for (const row of alternatives) {
        const choice = row.choice!, after = row.schedule?.recurrence?.offset === 60;
        const query = { ...base, eventClock: { CM: "08:00", CV: "18:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(dosage, query).map(dose =>
          [dose.time, dose.administration.amounts?.[0]?.quantity?.value])).toEqual([
          ["2027-01-18T" + (after ? "19:00" : "17:30") + ":00+00:00", 2],
          ["2027-01-18T20:00:00+00:00", 2]
        ]);
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(4);
      }
    }
  });

  it.each([
    { timing: "at 20:00 three times daily 30 minutes before or 1 hour after breakfast and dinner" },
    { timing: "three times daily 30 minutes before or 1 hour after wardbell and restbell at 20:00",
      instructionConceptMap: {
        wardbell: { code: "wardbell", display: "Ward bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Breakfast },
        restbell: { code: "restbell", display: "Rest bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Dinner }
      } }
  ])("changes only the chosen dinner amount and keeps the fixed time through $timing", ({ timing, instructionConceptMap }) => {
    const source = "Take 1 tablet " + timing + " for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 4 tablets at the same times every Monday except the morning dose";
    const result = parseSig(source, { instructionConceptMap });
    expect(result.meta.leftoverText).toBeFalsy();
    const native = result.meta.canonical.course!, fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
    for (const dosage of [native, fresh(projectCanonicalCourse(native).fhir), fresh(result.fhirNext),
        fresh(toFhirR5Dosages(result.fhir, result.course))]) {
      const course = importCanonicalCourse(dosage);
      expect(course.stages).toHaveLength(3);
      const alternatives = course.stages[0].administrations.filter(row => row.choice);
      expect(alternatives.map(row => row.schedule?.recurrence?.offset)).toEqual([30, 60]);
      for (const [i, row] of alternatives.entries()) {
        const choice = row.choice!, query = { ...base, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const due = { ...query, from: "2027-01-11T00:00:00Z", limit: 3 };
        expect(nextDueDosesDetailed(dosage, due).map(dose =>
          [dose.time.slice(11, 16), dose.administration.amounts?.[0]?.quantity?.value])).toEqual(
          i ? [["09:00", 1], ["19:00", 1], ["20:00", 1]] : [["07:30", 1], ["17:15", 2], ["20:00", 1]]);
        expect(nextDueDosesDetailed(dosage, query).map(dose =>
          [dose.time.slice(11, 16), dose.administration.amounts?.[0]?.quantity?.value])).toEqual([
          [i ? "19:00" : "17:15", 4], ["20:00", 4]
        ]);
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
      }
    }
  });

  it.each([
    { start: "Take 1 tablet at 20:00 30 minutes before or 1 hour after breakfast and dinner", separate: false },
    { start: "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner at 20:00 three times daily", separate: false },
    { start: "Take 1 tablet at 20:00 for 7 days, then take 1 tablet 30 minutes before or 1 hour after breakfast and dinner", separate: true }
  ])("resolves only the original shared Amount's previous times from $start", ({ start, separate }) => {
    const result = parseSig(start + " for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 4 tablets at the same times every Monday except the morning dose");
    expect(result.meta.leftoverText).toBeFalsy();
    const native = result.meta.canonical.course!, fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
    for (const dosage of [native, fresh(projectCanonicalCourse(native).fhir), fresh(result.fhirNext),
        fresh(toFhirR5Dosages(result.fhir, result.course))]) {
      const { stages } = importCanonicalCourse(dosage);
      expect(stages).toHaveLength(separate ? 4 : 3);
      const alternatives = stages[separate ? 1 : 0].administrations.filter(row => row.choice);
      expect(alternatives.map(row => row.schedule?.recurrence?.offset)).toEqual([30, 60]);
      const from = separate ? "2027-01-25T00:00:00Z" : base.from;
      for (const [i, row] of alternatives.entries()) {
        const choice = row.choice!, query = { ...base, from,
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const expected = separate ? [i ? "19:00" : "17:15"] : [i ? "19:00" : "17:15", "20:00"];
        expect(nextDueDosesDetailed(dosage, { ...query, limit: expected.length }).map(dose =>
          [dose.time, dose.administration.amounts?.[0]?.quantity?.value])).toEqual(
          expected.map(at => [from.slice(0, 10) + "T" + at + ":00+00:00", 4]));
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(separate ? 4 : 8);
      }
    }
  });

  it.each([2, 4, 8])("retains the fixed clock and each selected branch through %i consecutive edits", count => {
    let source = "Take 1 tablet at 20:00 30 minutes before or 1 hour after breakfast and dinner for 7 days";
    for (let i = 0; i < count; i++)
      source += ", then increase only the before-dinner dose to " + (i + 2) + " tablets " +
        (35 + i) + " minutes before dinner for 7 days";
    source += ", then take 4 tablets at the same times every Monday except the morning dose";
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const native = parsed.meta.canonical.course!, fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));
    for (const dosage of [native, fresh(projectCanonicalCourse(native).fhir), fresh(parsed.fhirNext),
        fresh(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
      const course = importCanonicalCourse(dosage);
      expect(course.stages).toHaveLength(count + 2);
      const branches = course.stages[0].administrations.filter(row => row.choice);
      expect(branches.map(row => row.schedule?.recurrence?.offset)).toEqual([30, 60]);
      for (let i = 0; i < count; i++) {
        const stage = course.stages[i + 1];
        const changed = stage.administrations.find(row =>
          row.choice?.branchId === branches[0].choice?.branchId && row.schedule?.recurrence?.anchors?.[0] === "ACV");
        expect(changed?.schedule?.recurrence?.offset).toBe(35 + i);
        expect(changed?.amounts?.[0]?.quantity?.value).toBe(i + 2);
        const fixed = stage.administrations.find(row => !row.choice);
        expect(fixed?.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
        expect(fixed?.amounts?.[0]?.quantity?.value).toBe(1);
      }
      const from = new Date(Date.UTC(2027, 0, 4 + 7 * (count + 1))).toISOString();
      for (const [i, row] of branches.entries()) {
        const choice = row.choice!, query = { ...base, from, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const dinner = i ? "19:00" : "17:" + (26 - count);
        expect(nextDueDosesDetailed(dosage, query).map(dose =>
          [dose.time, dose.administration.amounts?.[0]?.quantity?.value])).toEqual(
          [dinner, "20:00"].map(at => [from.slice(0, 10) + "T" + at + ":00+00:00", 4]));
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(8);
      }
    }
  });

  it("keeps an ambiguous exception unresolved in both meal choices", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner at 08:00 for 7 days, " +
      "then take 2 tablets at the same times every Monday except the morning dose";
    for (const dosage of views(source)) {
      const initial = importCanonicalCourse(dosage).stages[0].administrations;
      const choices = initial.filter(member => member.choice);
      expect(choices).toHaveLength(2);
      for (const member of choices) {
        const choice = member.choice!;
        const query = { ...base, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/no executable frequency or dosing time/);
      }
    }
  });
});

describe("Excluding the exact clock of a dose", () => {
  const options = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-18T00:00:00Z", limit: 5,
    timeZone: "UTC", durationValue: 21, durationUnit: FhirPeriodUnit.Day, eventClock: { CM: "08:00", CV: "18:00" } };

  it.each(["20:30", "8:30 pm"])("keeps both chosen meals and excludes only the %s dose", clock => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner at 20:30 for 7 days, " +
      "then take 2 tablets at the same times for 7 days, " +
      "then take 3 tablets at the same times every Monday except the " + clock + " dose for 14 days";
    for (const dosage of views(source)) {
      const initial = importCanonicalCourse(dosage).stages[0].administrations.filter(m => m.choice);
      expect(initial).toHaveLength(2);
      for (const [i, member] of initial.entries()) {
        const choice = member.choice!;
        const query = { ...options, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const times = i ? ["09:00", "19:00"] : ["07:30", "17:30"];
        const expected: string[] = [];
        for (const day of ["18", "25"]) for (const time of times) expected.push("2027-01-" + day + "T" + time + ":00+00:00");
        expect(nextDueDoses(dosage, query)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, query).map(dose => dose.time)).toEqual(expected);
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(12);
        expect(nextDueDoses(dosage, { ...query, from: "2027-01-11T00:00:00Z", limit: 3 })).toEqual(
          [...times, "20:30"].map(time => "2027-01-11T" + time + ":00+00:00"));
      }
    }
  });

  it("leaves an unmatched clock unresolved even if the hour agrees", () => {
    for (const dosage of views("Take 1 tablet at 08:30 and 20:30 every Monday except the 8 pm dose")) {
      expect(nextDueDoses(dosage, options)).toEqual([]);
      expect(() => calculateTotalUnits({ ...options, dosage })).toThrow(/no executable frequency or dosing time/);
    }
  });
});

describe("The schedule after a bounded dose exception", () => {
  const query = { orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
    eventClock: { CM: "08:00", CV: "18:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

  it.each(["", "three times daily "])("keeps the dinner choice and clock after %sa morning exclusion", cadence => {
    const source = "Take 1 tablet " + cadence + "30 minutes before or 1 hour after breakfast and dinner at 20:30 for 7 days, " +
      "then take 2 tablets at the same times except the morning dose for 7 days, then take 3 tablets at the same times";
    for (const dosage of views(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(3);
      const alternatives = stages[0].administrations.filter(m => m.choice);
      expect(alternatives).toHaveLength(2);
      for (const [i, member] of alternatives.entries()) {
        const choice = member.choice!;
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(calculateTotalUnits({ ...selected, from: query.orderedAt, dosage }).totalUnits).toBe(21);
        for (const [day, amount] of [["11", 2], ["18", 3]] as const) {
          const date = "2027-01-" + day + "T";
          const current = { ...selected, from: date + "00:00:00Z" };
          expect(nextDueDosesDetailed(dosage, current).map(dose =>
            [dose.time, dose.administration.amounts?.[0]?.quantity?.value])).toEqual(
            [i ? "19:00" : "17:30", "20:30"].map(time => [date + time + ":00+00:00", amount]));
          expect(calculateTotalUnits({ ...current, dosage }).totalUnits).toBe(14 * amount);
        }
      }
    }
  });

  it("honors a newly specified clock after the exclusion", () => {
    const source = "Take 1 tablet at 08:00 and 20:00 for 7 days, " +
      "then take 2 tablets at the same times except the morning dose for 7 days, then take 3 tablets at 15:00";
    for (const dosage of views(source)) {
      expect(nextDueDoses(dosage, { ...query, from: "2027-01-11T00:00:00Z", limit: 1 }))
        .toEqual(["2027-01-11T20:00:00+00:00"]);
      expect(nextDueDoses(dosage, { ...query, from: "2027-01-18T00:00:00Z", limit: 1 }))
        .toEqual(["2027-01-18T15:00:00+00:00"]);
    }
  });

  it("leaves the following reference unresolved when a named exclusion cannot be located", () => {
    const source = "Take 1 tablet at 08:00 and 20:00 for 7 days, " +
      "then take 2 tablets at the same times except the 20:30 dose for 7 days, then take 3 tablets at the same times";
    for (const dosage of views(source)) {
      const next = { ...query, from: "2027-01-18T00:00:00Z" };
      expect(nextDueDoses(dosage, next)).toEqual([]);
      expect(() => calculateTotalUnits({ ...next, dosage })).toThrow(/no executable frequency or dosing time/);
    }
  });
});

describe("A dose exception before a guarded course ending", () => {
  const query = { orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
    eventClock: { CM: "08:00", CV: "18:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

  it("keeps dizziness and its maximum in the middle phase only", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner at 20:30 for 7 days, " +
      "then take 2 tablets at the same times except the morning dose for 7 days if dizzy, " +
      "then take 3 tablets at the same times";
    for (const dosage of views(source)) {
      const { stages } = importCanonicalCourse(dosage);
      expect(stages).toHaveLength(3);
      expect(stages.map(stage => stage.administrations.map(m => !!m.asNeeded))).toEqual([
        [false, false, false], [true, true, true], [false, false, false]
      ]);
      const choices = stages[0].administrations.filter(m => m.choice);
      expect(choices).toHaveLength(2);
      for (const [i, member] of choices.entries()) {
        const choice = member.choice!;
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        for (const [day, total, kind] of [["04", 21, "scheduled"], ["11", 28, "maximum"], ["18", 42, "scheduled"]] as const) {
          const date = "2027-01-" + day + "T";
          const current = { ...selected, from: date + "00:00:00Z" };
          expect(calculateTotalUnits({ ...current, dosage })).toMatchObject({ totalUnits: total, quantityKind: kind });
          if (day !== "04") expect(nextDueDoses(dosage, current)).toEqual(
            [i ? "19:00" : "17:30", "20:30"].map(time => date + time + ":00+00:00"));
        }
      }
      for (const [locale, reason] of [["en", "dizziness"], ["th", "เวียนศีรษะ"]] as const)
        expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" })).toContain(reason);
    }
  });

  it.each(["as needed", "when needed"])("honors the retained clock %s", need => {
    const source = "Take 1 tablet at 08:30 and 20:30 for 7 days, " +
      "then take 2 tablets at the same times except the 20:30 dose for 7 days " + need;
    for (const dosage of views(source)) {
      const current = { ...query, from: "2027-01-11T00:00:00Z" };
      expect(nextDueDoses(dosage, current)).toEqual(["2027-01-11T08:30:00+00:00", "2027-01-12T08:30:00+00:00"]);
      expect(calculateTotalUnits({ ...current, dosage })).toMatchObject({ totalUnits: 14, quantityKind: "maximum" });
    }
  });
});

describe("An exclusion with unresolved scope", () => {
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-11T00:00:00Z",
    timeZone: "UTC", limit: 2, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  it.each(["the morning dose if dizzy for 7 days", "the 19:30 dose if dizzy for 7 days",
    "the morning dose for 7 days after surgery"])("keeps the qualification in except %s", phrase => {
    const source = "Take 1 tablet at 07:30 and 19:30 for 7 days, then take 2 tablets at the same times " +
      "except " + phrase + ", then take 3 tablets at the same times";
    for (const dosage of views(source)) {
      const { stages } = importCanonicalCourse(dosage);
      expect(stages).toHaveLength(3);
      expect(stages[2].administrations[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...query })).toThrow(
        expect.objectContaining({ code: "timing-required" }));
      const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(label).toMatch(phrase.includes("19:30") ? /except the 19:30 dose/i : /except the morning dose/i);
      expect(label).toMatch(phrase.includes("surgery") ? /after surgery/i : /dizz/i);
      expect(label).not.toContain("in the morning");
    }
  });

  it("keeps the explicit exception and a separately selected successor time", () => {
    const source = "Take 1 tablet at 07:30 and 19:30 for 7 days, then take 2 tablets at the same times " +
      "except the morning dose for 7 days, then take 3 tablets at 14:30";
    for (const dosage of views(source)) {
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-11T19:30:00+00:00", "2027-01-12T19:30:00+00:00"]);
      const next = { ...query, from: "2027-01-18T00:00:00Z" };
      expect(nextDueDoses(dosage, next)).toEqual(["2027-01-18T14:30:00+00:00", "2027-01-19T14:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...next })).toMatchObject({ totalUnits: 21, unit: "tab" });
    }
  });
});

describe("Clock positions after a named dose change", () => {
  const base = { orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
    durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 2 };

  it.each([
    ["1 tablet at 08:30 and 20:30", 1],
    ["1 tablet twice daily at 08:30 and 20:30", 1],
    ["1 tablet at 08:30 and take 2 tablets at 20:30", 2],
    ["1 tablet at 08:30 for 7 days and take 2 tablets at 20:30", 2]
  ] as const)("retains the other clock and its own amount from %s", (initial, evening) => {
    const source = "Take " + initial + " for 7 days, then increase only the 20:30 dose to 3 tablets " +
      "for 7 days, then take 4 tablets at the same times";
    for (const dosage of views(source)) {
      const { stages } = importCanonicalCourse(dosage);
      expect(stages).toHaveLength(3);
      for (const [i, day, morning, later] of [
        [0, "04", 1, evening], [1, "11", 1, 3], [2, "18", 4, 4]
      ] as const) {
        const times = ["08:30:00", "20:30:00"];
        const selected: string[] = [];
        for (const m of stages[i].administrations) for (const clock of m.schedule?.recurrence?.clocks ?? []) selected.push(clock);
        expect(selected.sort()).toEqual(times);
        const date = "2027-01-" + day + "T", query = { ...base, from: date + "00:00:00Z" };
        const due = nextDueDosesDetailed(dosage, query);
        expect(due.map(item => item.time)).toEqual(times.map(time => date + time + "+00:00"));
        expect(due.map(item => item.administration.amounts?.[0]?.quantity)).toMatchObject([
          { value: morning, unit: "tab" }, { value: later, unit: "tab" }
        ]);
        expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({
          totalUnits: (morning + later) * 7, unit: "tab"
        });
      }
    }
  });

  it.each([
    ["at 14:30", "14:30"],
    ["at the same times except the morning dose", "20:30"]
  ])("keeps the successor's own restriction %s", (tail, time) => {
    const source = "Take 1 tablet at 08:30 and 20:30 for 7 days, then increase only the 20:30 dose " +
      "to 3 tablets for 7 days, then take 4 tablets " + tail;
    const query = { ...base, from: "2027-01-18T00:00:00Z" };
    for (const dosage of views(source)) {
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-18T", "2027-01-19T"].map(start => start + time + ":00+00:00"));
      expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 28, unit: "tab" });
    }
  });
});

it.each([2, 4, 8, 16])("inherits the current chosen Event positions after %i bounded changes", count => {
  const first = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days";
  const parts = [first];
  for (let i = 0; i < count; i++)
    parts.push("increase only the before-dinner dose to " + (i + 2) + " tablets " +
      (i % 2 ? "20" : "45") + " minutes before dinner for 7 days");
  parts.push("take 3 tablets at the same times");
  const source = parts.join(", then ");
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const from = new Date(Date.UTC(2027, 0, 1 + 7 * (count + 1))).toISOString();
  for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const fresh = JSON.parse(JSON.stringify(dosage));
    const { stages } = importCanonicalCourse(fresh);
    expect(stages).toHaveLength(count + 2);
    const original = stages[0].administrations;
    expect(original).toHaveLength(2);
    expect(stages[stages.length - 1].administrations).toHaveLength(3);
    for (let i = 0; i < original.length; i++) {
      const { groupId, branchId } = original[i].choice!;
      const query = { ...options, from, alternativeChoices: { [groupId]: branchId } };
      expect(nextDueDosesDetailed(fresh, query).map(item => [
        item.time.slice(11, 16), item.administration.amounts?.[0]?.quantity?.value
      ])).toEqual(i ? [["09:00", 3], ["19:00", 3]] : [["07:30", 3], ["17:40", 3]]);
      expect(calculateTotalUnits({ ...query, dosage: fresh }).totalUnits).toBe(6);
    }
  }
});

describe("An explicit occurrence count on a referenced schedule", () => {
  it.each([
    ["at 08:00 and 20:00", [["08:00", "20:00", "08:00"]]],
    ["at breakfast and dinner", [["08:00", "18:00", "08:00"]]],
    ["30 minutes before breakfast and dinner", [["07:30", "17:30", "07:30"]]],
    ["30 minutes before or 1 hour after breakfast and dinner",
      [["07:30", "17:30", "07:30"], ["09:00", "19:00", "09:00"]]]
  ] as const)("counts across the selected positions %s", (timing, expected) => {
    const source = "Take 1 tablet " + timing + " for 7 days, then take 3 tablets at the same times for 3 doses";
    for (const dosage of views(source)) {
      const course = importCanonicalCourse(dosage);
      expect(course.stages).toHaveLength(2);
      const first = course.stages[0].administrations;
      expect(first).toHaveLength(expected.length);
      for (let i = 0; i < first.length; i++) {
        const choice = first[i].choice;
        const q = { ...options, from: "2027-01-08T00:00:00Z", durationValue: 7, limit: 8,
          alternativeChoices: choice ? { [choice.groupId]: choice.branchId } : undefined };
        const doses = nextDueDosesDetailed(dosage, q);
        expect(doses.map(dose => dose.time.slice(11, 16))).toEqual(expected[i]);
        expect(doses.map(dose => dose.administration.amounts?.[0]?.quantity?.value)).toEqual([3, 3, 3]);
        expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(9);
      }
    }
  });
});
