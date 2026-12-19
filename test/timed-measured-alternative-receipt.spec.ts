import { expect, it } from "vitest";
import { evaluateMedicationCondition, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it("shares the guard and Method while retaining each alternative's Amount, Time and Route", () => {
  const result = parseSig("If SBP < 95, take 2 capsules every morning by mouth or 4 capsules every evening by mouth");
  const start = "2027-01-04T00:00:00Z";
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    const [first, second] = members.map(member => member.choice!);
    expect(first.groupId).toBeTruthy();
    expect(second.groupId).toBe(first.groupId);
    expect(second.branchId).not.toBe(first.branchId);
    for (const [index, member] of members.entries()) {
      expect(member).toMatchObject({
        amounts: [{ quantity: { value: index ? 4 : 2 } }],
        predicate: { name: "sbp", operation: "lt", value: 95 },
        route: { coding: [{ code: "26643006" }] },
        schedule: { recurrence: { anchors: [index ? "EVE" : "MORN"] } }
      });
      for (const sbp of [94, 95]) {
        expect(nextDueDoses(input, {
          from: start, orderedAt: start, timeZone: "UTC", limit: 1,
          eventClock: { MORN: "08:00", EVE: "18:00" },
          alternativeChoices: { [first.groupId]: member.choice!.branchId },
          evaluateCondition: condition => evaluateMedicationCondition(condition, { sbp })
        })).toEqual(sbp === 95 ? [] : [index ? "2027-01-04T18:00:00+00:00" : "2027-01-04T08:00:00+00:00"]);
      }
    }
  }
});
