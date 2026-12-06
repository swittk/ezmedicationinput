import { describe, expect, it } from "vitest";
import {
  parseSig, importCanonicalCourse, nextDueDosesDetailed, calculateTotalUnits,
  toFhirR5Dosages, formatSig, projectCanonicalCourse
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("independent positions beside a measured event choice", () => {
  it.each(["native", "r5", "r6"] as const)("retains bedtime without a meal offset in %s", view => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime");
    const input = view === "native" ? parsed.meta.canonical.course!
      : view === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(3);
    const base = members.find(member => !member.choice)!;
    expect(base.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(base.schedule?.recurrence?.offset).toBeUndefined();
    const alternatives = members.filter(member => member.choice);
    expect(alternatives.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
    expect(alternatives.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
    for (const [index, time] of ["07:30", "09:00"].entries()) {
      const choice = alternatives[index].choice!;
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", eventClock: { CM: "08:00", HS: "22:00" }, limit: 2,
        alternativeChoices: { [choice.groupId]: choice.branchId }
      };
      expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual([
        "2027-01-01T" + time + ":00+00:00", "2027-01-01T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("bedtime");
    expect(JSON.stringify(input)).toBe(saved);
  });
});


describe("finite allowances beside an event choice", () => {
  it.each([
    { source: "Take 1 tablet 30 minutes before or 1 hour after breakfast at bedtime for 3 doses", unit: "tab", targets: 1, total: 3 },
    { source: "Instill 1 drop in the left eye and 2 drops in the right eye 30 minutes before or 60 minutes after breakfast at bedtime for 3 doses", unit: "drop", targets: 2, total: 9 }
  ])("shares the finite allowance for $source", ({ source, unit, targets, total }) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const saved = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(3 * targets);
      const alternatives = members.filter(member => member.choice);
      for (const [index, time] of ["07:30", "09:00"].entries()) {
        const choice = alternatives.find(member => member.choice?.branchId === "branch-" + (index + 1))!.choice!;
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00", HS: "22:00" }, limit: 10,
          alternativeChoices: { [choice.groupId]: choice.branchId }
        };
        const expected = ["2027-01-01T" + time + ":00+00:00", "2027-01-01T22:00:00+00:00", "2027-01-02T" + time + ":00+00:00"]
          .flatMap(value => Array(targets).fill(value));
        expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 3, durationUnit: "d" }))
          .toMatchObject({ totalUnits: total, unit });
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
});


describe("a timing reference after a finite phase", () => {
  it.each([
    { timing: "30 minutes before or 1 hour after breakfast", alternatives: 2 },
    { timing: "30 minutes before breakfast", alternatives: 1 }
  ])("inherits $timing with the successor amount and duration", ({ timing, alternatives }) => {
    const parsed = parseSig("Take 1 tablet " + timing + " for 7 days, then take 2 tablets at the same times");
    const native = parsed.meta.canonical.course!, projected = projectCanonicalCourse(native);
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.map(stage => stage.administrations.length)).toEqual([alternatives, alternatives]);
      const first = course.stages[0].administrations, second = course.stages[1].administrations;
      expect(second.every(member => member.amounts[0].quantity?.value === 2)).toBe(true);
      expect(second.every(member => !member.schedule?.recurrence?.courseLength)).toBe(true);
      expect(course.stages[1].end).toBeUndefined();
      for (const [index, member] of first.entries()) {
        const choice = member.choice, clock = index ? "09:00" : "07:30";
        expect(second[index].choice).toEqual(choice);
        expect(second[index].schedule?.recurrence?.anchors).toEqual(member.schedule?.recurrence?.anchors);
        expect(second[index].schedule?.recurrence?.offset).toEqual(member.schedule?.recurrence?.offset);
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 10,
          ...(choice ? { alternativeChoices: { [choice.groupId]: choice.branchId } } : {})
        };
        const due = nextDueDosesDetailed(input, options);
        expect(due.map(dose => ({ time: dose.time, quantity: dose.administration.amounts[0].quantity?.value })))
          .toEqual(Array.from({ length: 10 }, (_, day) => ({
            time: "2027-01-" + String(day + 1).padStart(2, "0") + "T" + clock + ":00+00:00",
            quantity: day < 7 ? 1 : 2
          })));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 10, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 13, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
});

it.each([{ words: "daily", frequency: 1 }, { words: "twice daily", frequency: 2 }])(
  "keeps $words authoritative when referencing a preceding event choice", ({ words, frequency }) => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast for 7 days, then take 2 tablets " + words + " at the same times");
    const native = parsed.meta.canonical.course!, projected = projectCanonicalCourse(native);
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const first = course.stages[0].administrations, second = course.stages[1].administrations;
      expect(second).toHaveLength(frequency === 1 ? 2 : 1);
      expect(second.every(member => member.schedule?.recurrence?.frequency === frequency)).toBe(true);
      expect(second.every(member => member.amounts[0].quantity?.value === 2)).toBe(true);
      for (const [index, member] of first.entries()) {
        const choice = member.choice!, clock = index ? "09:00" : "07:30";
        if (frequency === 1) expect(second[index].choice).toEqual(choice);
        else {
          expect(second[0].choice).toBeUndefined();
          expect(second[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        }
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
          timeZone: "UTC", eventClock: { CM: "08:00" }, limit: frequency,
          alternativeChoices: { [choice.groupId]: choice.branchId },
          config: { frequencyDefaults: { byCode: { BID: ["09:00", "17:00"] } } }
        };
        expect(nextDueDosesDetailed(input, options).map(dose => dose.time))
          .toEqual((frequency === 1 ? [clock] : ["09:00", "17:00"])
            .map(value => "2027-01-08T" + value + ":00+00:00"));
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });



describe("ordinary phase ellipsis shares the eligible predecessor anchor transfer", () => {
  it.each([
    { timing: "30 minutes before or 1 hour after breakfast", tail: "daily", choices: 2, clocks: ["07:30", "09:00"], supply: 13 },
    { timing: "30 minutes before breakfast", tail: "daily", choices: 1, clocks: ["07:30"], supply: 13 },
    { timing: "30 minutes before or 1 hour after breakfast", tail: "twice daily", choices: 1, clocks: ["09:00", "17:00"], supply: 19 },
    { timing: "30 minutes before or 1 hour after breakfast", tail: "daily at bedtime", choices: 1, clocks: ["22:00"], supply: 13 }
  ])("keeps the successor's $tail and the eligible $timing antecedent", ({ timing, tail, choices, clocks, supply }) => {
    const source = "Take 1 tablet " + timing + " for 7 days, then take 2 tablets " + tail;
    const parsed = parseSig(source), parsedBefore = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const first = course.stages[0].administrations, second = course.stages[1].administrations;
      expect(second).toHaveLength(choices);
      expect(second.every(member => member.amounts[0].quantity?.value === 2 && member.amounts[0].quantity?.unit === "tab")).toBe(true);
      expect(second.every(member => !member.schedule?.recurrence?.courseLength)).toBe(true);
      expect(course.stages[1].end).toBeUndefined();
      if (tail === "daily") {
        expect(second.map(member => member.schedule?.recurrence?.frequency)).toEqual(Array(choices).fill(1));
        expect(second.map(member => member.schedule?.recurrence?.anchors))
          .toEqual(first.map(member => member.schedule?.recurrence?.anchors));
        expect(second.map(member => member.schedule?.recurrence?.offset))
          .toEqual(first.map(member => member.schedule?.recurrence?.offset));
        expect(second.map(member => member.choice)).toEqual(first.map(member => member.choice));
      } else {
        expect(second[0].choice).toBeUndefined();
        expect(second[0].schedule?.recurrence?.offset).toBeUndefined();
        expect(second[0].schedule?.recurrence?.anchors ?? []).toEqual(tail === "daily at bedtime" ? ["HS"] : []);
        expect(second[0].schedule?.recurrence?.frequency).toBe(tail === "twice daily" ? 2 : 1);
      }
      for (const [index, member] of first.entries()) {
        const choice = member.choice;
        const options = {
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z", timeZone: "UTC",
          eventClock: { CM: "08:00", HS: "22:00" },
          config: { frequencyDefaults: { byCode: { BID: ["09:00", "17:00"] } } },
          ...(choice ? { alternativeChoices: { [choice.groupId]: choice.branchId } } : {})
        };
        const selectedClocks = tail === "daily" ? [clocks[index]] : clocks;
        const due = nextDueDosesDetailed(input, { ...options, limit: selectedClocks.length });
        expect(due.map(dose => dose.time)).toEqual(selectedClocks.map(clock => "2027-01-08T" + clock + ":00+00:00"));
        expect(due.every(dose => dose.administration.amounts[0].quantity?.value === 2)).toBe(true);
        expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-01T00:00:00Z", durationValue: 10, durationUnit: "d" }))
          .toMatchObject({ totalUnits: supply, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });
});


describe("FULL6206779878 ADD continuation retains one event choice", () => {
  it.each(["native", "r5", "r6"] as const)("continues the selected breakfast branch while adding bedtime in %s", view => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast for 7 days then add 1 tablet at bedtime for 7 days";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const input = view === "native" ? parsed.meta.canonical.course!
      : view === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = JSON.stringify(input), course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(2);
    const first = course.stages[0].administrations, next = course.stages[1].administrations;
    expect(first).toHaveLength(2);
    expect(next).toHaveLength(3);
    expect(next.filter(member => member.choice).map(member => member.choice))
      .toEqual(first.map(member => member.choice));
    expect(next.filter(member => member.choice).map(member => member.schedule?.recurrence?.anchors))
      .toEqual([["ACM"], ["PCM"]]);
    expect(next.filter(member => member.choice).map(member => member.schedule?.recurrence?.offset))
      .toEqual([30, 60]);
    const added = next.find(member => !member.choice)!;
    expect(added.schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(added.schedule?.recurrence?.offset).toBeUndefined();
    expect([...first, ...next].every(member => member.amounts[0].quantity?.value === 1 &&
      member.amounts[0].quantity?.unit === "tab")).toBe(true);
    for (const [index, clock] of ["07:30", "09:00"].entries()) {
      const choice = first[index].choice!;
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-08T00:00:00Z",
        timeZone: "UTC", eventClock: { CM: "08:00", HS: "22:00" },
        alternativeChoices: { [choice.groupId]: choice.branchId }, limit: 2
      };
      expect(nextDueDosesDetailed(input, options).map(dose => dose.time)).toEqual([
        "2027-01-08T" + clock + ":00+00:00", "2027-01-08T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-01T00:00:00Z",
        durationValue: 14, durationUnit: "d" })).toMatchObject({ totalUnits: 21, unit: "tab" });
    }
    for (const locale of ["en", "th"]) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text).toContain(locale === "en" ? "bedtime" : "ก่อนนอน");
      expect(text).toContain(locale === "en" ? "before breakfast" : "ก่อนอาหารเช้า");
      expect(text).toContain(locale === "en" ? "after breakfast" : "หลังอาหารเช้า");
    }
    expect(course.instruction).toBe(source);
    expect(JSON.stringify(input)).toBe(saved);
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
