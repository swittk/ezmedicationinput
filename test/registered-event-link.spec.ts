import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, type ParseOptions } from "../src";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

const options: ParseOptions = { instructionConceptMap: {
  "an empty stomach": { role: AdviceArgumentRole.MealState, code: "clinic-empty", display: "Clinic-empty" },
  "clinic meal": { role: AdviceArgumentRole.MealState, code: "clinic-meal", display: "Clinic-meal" }
} };
const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };

it.each([
  ["on an empty stomach and before breakfast", "clinic-empty", "ACM", "07:30"],
  ["at bedtime and on an empty stomach", "clinic-empty", "HS", "22:00"],
  ["before breakfast and after the clinic meal", "clinic-meal", "ACM", "07:30"],
  ["after the clinic meal and before breakfast", "clinic-meal", "ACM", "07:30"]
])("retains a registered Event and its scheduled conjunct on the same dose: %s", (events, id, anchor, time) => {
  const p = parseSig("Take 3 tablets " + events + " daily", options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "tab" });
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, anchors: [anchor] });
    expect(rows[0].choice).toBeUndefined();
    const dosage = projectCanonicalCourse(course).fhir[0];
    const graphs = [parseInstructionGraphExtension(dosage.extension),
      ...(dosage.additionalInstruction ?? []).map(x => parseInstructionGraphExtension(x.extension))];
    const args = graphs.flatMap(g => g?.actions ?? []).flatMap(f => f.args);
    expect(args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.MealState, conceptId: id }));
    expect(nextDueDoses(course, timing)).toEqual(["2027-01-01T" + time + ":00+00:00", "2027-01-02T" + time + ":00+00:00"]);
  }
});

it("does not absorb a separate choice or apply another administration's bedtime", () => {
  const alternate = parseSig("Take 3 tablets after the clinic meal or at bedtime daily", options);
  const independent = parseSig("Take 3 tablets after the clinic meal; take 2 tablets at bedtime", options);
  for (const p of [alternate, independent]) {
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      expect(rows[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
      if (p === alternate) {
        expect(rows[0].choice?.groupId).toBeTruthy();
        expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
        expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
      } else {
        expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([3, 2]);
        expect(rows.map(row => row.choice)).toEqual([undefined, undefined]);
      }
    }
  }
});

it("retains a qualified lunch as provisional timing without scheduling its lexical prefix", () => {
  const source = "Take 1 tablet every day 30 minutes before lunch with yogurt";
  const parsed = parseSig(source, { instructionConceptMap: {
    "lunch with yogurt": { code: "clinic-lunch", display: "lunch with yogurt", role: AdviceArgumentRole.MealState }
  } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity.value).toBe(1);
    expect(members[0].schedule).toBeUndefined();
    expect(members[0].provisionalSchedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(course.instruction).toBe(source);
    expect(nextDueDoses(input, timing)).toEqual([]);
  }
});
