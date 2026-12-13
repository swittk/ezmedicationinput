import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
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
        const expected = ["15", "16"].flatMap(day =>
          (index ? ["09:00", "19:00"] : ["07:30", "17:15"]).map(at =>
            "2027-01-" + day + "T" + at + ":00+00:00")).slice(0, count);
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
        const expected = [firstDay, nextDay].flatMap(day =>
          (i ? ["09:00", "19:00"] : ["07:30", "17:15"]).map(at => "2027-01-" + day + "T" + at + ":00+00:00"));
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
        const expected = days.flatMap(day => times.map(t => "2027-" + day + "T" + t + ":00+00:00"));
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
        expect(nextDueDoses(dosage, query)).toEqual(["01-18", "01-22"].flatMap(day =>
          times.map(time => `2027-${day}T${time}:00+00:00`)));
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
