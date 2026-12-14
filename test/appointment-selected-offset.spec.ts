import { describe, expect, it } from "vitest";
import {
  parseSig, projectCanonicalCourse, importCanonicalCourse, formatSig,
  nextDueDoses, nextDueDosesDetailed, calculateTotalUnits,
  FhirPeriodUnit, EventTiming, type CanonicalCourse
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const forms = (course: CanonicalCourse) => {
  const projected = projectCanonicalCourse(course);
  return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
};
type Member = CanonicalCourse["stages"][number]["administrations"][number];
const day = FhirPeriodUnit.Day;
const tab = (value: number): Member => ({
  kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }]
});
const induction = (): Member => ({ ...tab(1), schedule: { recurrence: {
  frequency: 1, period: 1, periodUnit: day, clocks: ["08:00:00"],
  courseLength: { value: 1, unit: "d", comparator: "~" }
} } });

describe("Selected appointment admission after a qualified predecessor", () => {
  const options = {
    orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-04T00:00:00Z",
    timeZone: "UTC", limit: 5
  };
  it("keeps overlapping date-only supply unresolved and disjoint queries empty", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [induction()] },
      { administrations: [{ ...tab(2), schedule: { explicitEvents: ["2027-01-04"] } }] }
    ] };
    for (const dosage of forms(course)) {
      expect(importCanonicalCourse(dosage).stages[1].administrations[0].schedule?.explicitEvents)
        .toEqual(["2027-01-04"]);
      expect(nextDueDoses(dosage, options)).toEqual([]);
      expect(nextDueDosesDetailed(dosage, options)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      for (const from of ["2027-01-03T00:00:00Z", "2027-01-05T00:00:00Z"])
        expect(calculateTotalUnits({ dosage, ...options, from, durationValue: 1, durationUnit: day }).totalUnits).toBe(0);
    }
  });
  it("executes the actual independently supplied clock on that appointment", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [induction()] },
      { administrations: [{ ...tab(2), schedule: {
        explicitEvents: ["2027-01-04"], recurrence: { clocks: ["09:00:00"] }
      } }] }
    ] };
    for (const dosage of forms(course)) {
      expect(nextDueDoses(dosage, options)).toEqual(["2027-01-04T09:00:00+00:00"]);
      expect(nextDueDosesDetailed(dosage, options).map(row =>
        [row.time, row.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["2027-01-04T09:00:00+00:00", 2]]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });
  it("takes the earliest independent opening beside a later absolute calendar start in either order", () => {
    const visit: Member = { ...tab(2), schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] } };
    const calendar: Member = { ...tab(3), schedule: { recurrence: {
      frequency: 1, period: 1, periodUnit: day, count: 1, clocks: ["20:00:00"],
      calendarWindow: { start: "2027-01-04T20:00:00Z" }
    } } };
    for (const members of [[visit, calendar], [calendar, visit]]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [induction()] }, { administrations: members }
      ] };
      for (const dosage of forms(course)) {
        const due = [["2027-01-04T09:00:00+00:00", 2], ["2027-01-04T20:00:00+00:00", 3]];
        expect(nextDueDoses(dosage, options)).toEqual(due.map(row => row[0]));
        expect(nextDueDosesDetailed(dosage, options).map(row =>
          [row.time, row.administration.amounts?.[0].quantity?.value])).toEqual(due);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
          .toMatchObject({ totalUnits: 5, unit: "tab" });
      }
    }
  });
  it("does not lend an isolated appointment opening to an undated sibling", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [induction()] }, { administrations: [
        { ...tab(2), schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] } },
        { ...tab(4), schedule: { recurrence: {
          frequency: 1, period: 1, periodUnit: day, count: 1, clocks: ["20:00:00"]
        } } }
      ] }
    ] };
    for (const dosage of forms(course)) {
      expect(nextDueDoses(dosage, options)).toEqual(["2027-01-04T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    const visit: Member = { ...tab(2), schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] } };
    const calendar: Member = { ...tab(3), schedule: { recurrence: {
      frequency: 1, period: 1, periodUnit: day, count: 1, clocks: ["20:00:00"],
      calendarWindow: { start: "2027-01-04T20:00:00Z" }
    } } };
    const undated: Member = { ...tab(4), schedule: { recurrence: {
      frequency: 1, period: 1, periodUnit: day, count: 1, clocks: ["12:00:00"]
    } } };
    // An unrelated dated sibling cannot erase the earlier independent visit,
    // or lend that visit's opening to an undated noon administration.
    for (const members of [[visit, calendar, undated], [undated, calendar, visit]]) {
      const mixed: CanonicalCourse = { kind: "course", stages: [
        { administrations: [induction()] }, { administrations: members }
      ] };
      for (const dosage of forms(mixed)) {
        expect(nextDueDosesDetailed(dosage, options).map(row =>
          [row.time, row.administration.amounts?.[0].quantity?.value]))
          .toEqual([["2027-01-04T09:00:00+00:00", 2], ["2027-01-04T20:00:00+00:00", 3]]);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
          .toMatchObject({ totalUnits: 5, unit: "tab" });
      }
    }
  });
});

describe("Selected reference exclusions preserve actual offset ownership", () => {
  it.each(["before-breakfast", "20:00"] as const)("subtracts only the %s dose from the successor", target => {
    const source = "Take 1 tablet 30 minutes before breakfast and at 20:00 for 7 days, " +
      "then take 2 tablets at the same times except the " + target + " dose for 7 days.";
    const parsed = parseSig(source);
    const projected = [parsed.meta.canonical!.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)];
    for (const dosage of projected) {
      const course = importCanonicalCourse(dosage);
      expect(course.stages).toHaveLength(2);
      const last = course.stages[1], members = last.administrations;
      expect(members).toHaveLength(1);
      const member = members[0], repeat = member.schedule?.recurrence;
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      if (target === "before-breakfast") {
        expect(repeat?.clocks).toEqual(["20:00:00"]);
        expect(repeat?.anchors).toBeUndefined();
        expect(repeat?.offset).toBeUndefined();
        expect(repeat?.offsetMin).toBeUndefined();
        expect(repeat?.offsetMax).toBeUndefined();
      } else {
        expect(repeat?.anchors).toEqual([EventTiming["Before Breakfast"]]);
        expect(repeat?.clocks).toBeUndefined();
        expect(repeat?.offset).toBe(30);
      }
      const query = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
        timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2
      };
      const clock = target === "before-breakfast" ? "20:00" : "07:30";
      expect(nextDueDoses(dosage, query)).toEqual([
        "2027-01-08T" + clock + ":00+00:00", "2027-01-09T" + clock + ":00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: day }))
        .toMatchObject({ totalUnits: 14, unit: "tab" });
      const selectedStage: CanonicalCourse = { kind: "course", stages: [last] };
      const en = formatSig(selectedStage, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(selectedStage, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("2 tablets");
      expect(th).toMatch(/2\s*เม็ด/u);
      if (target === "before-breakfast") {
        expect(en).toContain("8:00 pm");
        expect(en.toLowerCase()).not.toContain("before breakfast");
        expect(th).toContain("20:00");
        expect(th).not.toContain("ก่อนอาหารเช้า");
      } else {
        expect(en).toContain("30 minutes before breakfast");
        expect(th).toContain("ก่อนอาหารเช้า");
      }
    }
  });
  it("preserves an independently supplied clock displacement across plain wire projections", () => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      ...tab(2), schedule: { recurrence: { frequency: 1, period: 1, periodUnit: day,
        clocks: ["20:00:00"], offset: 15 } }
    }] }] };
    for (const dosage of forms(course)) {
      const repeat = importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence;
      expect(repeat?.clocks).toEqual(["20:00:00"]);
      expect(repeat?.anchors).toBeUndefined();
      expect(repeat?.offset).toBe(15);
    }
  });
});
