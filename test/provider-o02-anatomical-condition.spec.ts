import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const source = "Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2
};

describe("provider O02 selected anatomical condition", () => {
  it("keeps the named right-eye condition on both selected event alternatives", () => {
    const authored = source + "; if eye pain, omit the right eye.";
    const parsed = parseSig(authored), beforeParsed = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const groupIds = [...new Set(members.map(member => member.choice?.groupId))];
      expect(groupIds).toHaveLength(1);
      expect(groupIds[0]).toBeDefined();
      for (const [anchor, offset, clock] of [["ACM", 30, "07:30"], ["PCM", 60, "09:00"]] as const) {
        const branch = members.filter(member => member.schedule?.recurrence?.anchors?.includes(anchor));
        const left = branch.find(member => member.target?.coding?.some(coding => coding.code === "1290031003"));
        const right = branch.find(member => member.target?.coding?.some(coding => coding.code === "1290032005"));
        expect(left).toBeDefined();
        expect(right).toBeDefined();
        expect(left!.predicate).toBeUndefined();
        expect(left!.additionalInstructions ?? []).toEqual([]);
        expect(right!.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "eye pain", expected: true } });
        expect(left!.choice).toEqual(right!.choice);
        for (const member of branch) {
          expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "drop" });
          expect(member.schedule?.recurrence?.offset).toBe(offset);
        }
        const choice = right!.choice!;
        for (const painful of [true, false]) {
          const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { "eye pain": painful }) };
          const due = nextDueDosesDetailed(input, options).filter(dose => dose.time.startsWith("2027-01-01"));
          expect(due.map(dose => dose.time)).toEqual(Array(painful ? 1 : 2).fill("2027-01-01T" + clock + ":00+00:00"));
          expect(due.map(dose => dose.administration.target?.coding?.[0].code))
            .toEqual(painful ? ["1290031003"] : ["1290031003", "1290032005"]);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
            .toMatchObject({ totalUnits: painful ? 1 : 2, unit: "drop" });
        }
      }
      expect(course.instruction).toBe(authored);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(beforeParsed);
    const rightItems = parsed.items.filter(item => item.meta.canonical.clauses.some(clause =>
      clause.site?.coding?.code === "1290032005"));
    expect(rightItems.length).toBeGreaterThan(0);
    for (const item of rightItems) {
      expect(item.shortText).toContain("unless eye pain");
      expect(item.shortText).toContain("right eye");
      expect(item.meta.canonical.clauses.every(clause => clause.sourceProjectionVerified === false)).toBe(true);
    }
  });

  it("retains the authored bilateral target when no side is selected", () => {
    const authored = source + ".", parsed = parseSig(authored);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.length).toBeGreaterThan(0);
      expect(members.every(member => member.target?.coding?.some(coding => coding.code === "40638003"))).toBe(true);
      expect(members.every(member => !member.predicate)).toBe(true);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      expect(members.every(member => member.amounts[0].quantity?.value === 1 && member.amounts[0].quantity.unit === "drop")).toBe(true);
      expect(course.instruction).toBe(authored);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
