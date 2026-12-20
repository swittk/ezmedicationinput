import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const clinic = { instructionConceptMap: {
  ointment: { role: AdviceArgumentRole.Material, code: "clinic-ointment", display: "ointment" }
} };
const a = "Apply a thick strip of ointment to left eye nightly";
const b = "apply a thin line of ointment to right eye at bedtime";
const c = "take 2 tablets orally every morning";
it.each([
  [[a, b], " OR "], [[c, a], " OR "], [[a, b, c], " OR "], [[a, b], " and "], [[a, a], " OR "], [[b, b], " and "]
] as const)("preserves each independent Action with its own original arguments: %j joined by %s", (instructions, conjunction) => {
  const result = parseSig(instructions.join(conjunction), clinic);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(instructions.length);
    const groups = new Set<string>(), branches = new Set<string>();
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], source = instructions[i];
      if (conjunction === " OR ") {
        expect(row.choice).toBeDefined();
        groups.add(row.choice!.groupId);
        branches.add(row.choice!.branchId);
      } else expect(row.choice).toBeUndefined();
      expect(row.schedule?.recurrence?.anchors).toEqual([source === a ? "NIGHT" : source === b ? "HS" : "MORN"]);
      if (source === c) {
        expect(row.amounts?.[0].quantity?.value).toBe(2);
        expect(row.route?.coding?.[0].code).toBe("26643006");
        expect(row.target).toBeUndefined();
      } else {
        expect(row.method?.text).toBe("Apply");
        expect(row.amounts ?? []).toHaveLength(0);
        expect(row.target?.text).toBe(source === a ? "left eye" : "right eye");
        expect(row.patientInstruction).toBe(source === a ? "a thick strip" : "a thin line");
        expect(row.syntax?.instructionGraph?.actions?.[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Material, conceptId: "clinic-ointment"
        }));
      }
    }
    if (conjunction === " OR ") {
      expect(groups.size).toBe(1);
      expect(branches.size).toBe(rows.length);
    }
  }
});
