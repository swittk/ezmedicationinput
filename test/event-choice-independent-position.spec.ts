import { describe, expect, it } from "vitest";
import {
  parseSig, importCanonicalCourse, nextDueDosesDetailed, calculateTotalUnits,
  toFhirR5Dosages, formatSig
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
