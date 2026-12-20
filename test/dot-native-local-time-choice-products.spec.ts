import { expect, it } from "vitest";
import { AdviceRelation, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const wires = (result: ReturnType<typeof parseSig>) => [
  result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)
].map(value => JSON.parse(JSON.stringify(value)));
const due = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3,
  eventClock: { ACV: "18:00" } };

it.each([
  ["at 20:00 or before dinner", ["20:00", "18:00"]],
  ["before dinner or at 20:00", ["18:00", "20:00"]],
  ["at 20:00 or at 21:00", ["20:00", "21:00"]],
] as const)("keeps the local Time alternatives after an unrelated measured recipient: %s", (times, selectedTimes) => {
  const source = "Take 1 tablet at 08:00. Apply 2 g to skin " + times + ".";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const from of wires(result)) {
    const course = importCanonicalCourse(from);
    expect(course.instruction).toBe(source);
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity)).toMatchObject([
      { value: 1, unit: "tab" }, { value: 2, unit: "g" }, { value: 2, unit: "g" }
    ]);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[1].choice?.groupId).toBeDefined();
    expect(rows[2].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[2].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    expect(() => nextDueDosesDetailed(from, due)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, time] of selectedTimes.entries()) {
      const choice = rows[i + 1].choice!;
      const occurrences = nextDueDosesDetailed(from, { ...due,
        alternativeChoices: { [choice.groupId]: choice.branchId } });
      expect(occurrences.find(item => item.administration.amounts?.[0]?.quantity.unit === "g")?.time.slice(11, 16)).toBe(time);
      expect(occurrences[0].administration.amounts?.[0]?.quantity?.unit).toBe("tab");
    }
  }
});

it.each([". ", " then "] as const)("keeps the measured Activity before the later Time choice across %s", boundary => {
  const source = "Wash hands before applying 1 g to skin" + boundary + "Apply 2 g to skin at 20:00 or before dinner.";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const from of wires(result)) {
    const rows = importCanonicalCourse(from).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 2]);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["wash", "apply"]);
    expect(rows[0].syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.Before, fromActionIndex: 0, toActionIndex: 1
    }));
    expect(rows[1].choice?.groupId).toBeDefined();
    expect(rows[2].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[2].choice?.branchId).not.toBe(rows[1].choice?.branchId);
  }
});

it("uses one branch family for each original local Time dependency", () => {
  const source = "Take 1 tablet at 08:00. Apply 2 g to skin at 20:00 or before dinner or after breakfast. " +
    "Apply 3 g to scalp before lunch or at 18:00.";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const from of wires(result)) {
    const rows = importCanonicalCourse(from).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 2, 2, 3, 3]);
    expect(rows[0].choice).toBeUndefined();
    const groups = rows.slice(1).map(row => row.choice!.groupId);
    expect(groups).toEqual([groups[0], groups[0], groups[0], groups[3], groups[3]]);
    expect(groups[0]).not.toBe(groups[3]);
    expect(new Set(rows.slice(1, 4).map(row => row.choice?.branchId)).size).toBe(3);
  }
});
