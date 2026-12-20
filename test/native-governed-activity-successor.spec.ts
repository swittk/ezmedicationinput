import { expect, it } from "vitest";
import { AdviceRelation, getMedicationInstructionAction, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const custom: ParseOptions = { instructionActionMap: {
  "wipe down": { ...getMedicationInstructionAction("wash")!, code: "decontaminate",
    display: "Wipe down", aliases: ["wipe down"], i18n: {} }
} };
const dates = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 1 };
const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

it.each([
  ["Wash hands before applying to left knee apply 1 g to left knee at 15:00",
    "wash", "applying to left knee", AdviceRelation.Before, "apply", "left knee", 1, "g", true, undefined],
  ["Wipe down hands after instilling into left eye instill 2 drops into left eye",
    "decontaminate", "instilling into left eye", AdviceRelation.After, "instill", "left eye", 2, "drop", false, custom]
] as const)("puts the selected Activity on its procedure, not on a second dose: %s",
  (source, governor, activity, relation, primary, target, value, unit, timed, options) => {
    const p = parseSig(source, options);
    expect(p.meta.leftoverText).toBeUndefined();
    for (const wire of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))]) {
      const course = importCanonicalCourse(wire);
      expect(course.instruction).toBe(source);
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const [row] = rows;
      expect(row.target?.text).toBe(target);
      expect(row.amounts?.map(amount => amount.quantity)).toMatchObject([{ value, unit }]);
      const graph = row.syntax?.instructionGraph;
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual([governor, primary]);
      expect(graph!.actions[0].args.map(arg => [arg.role, arg.text])).toEqual([["site", "hands"], ["activity", activity]]);
      expect(graph!.actions[1].args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value, unit } }));
      expect(graph!.relations).toContainEqual(expect.objectContaining({ kind: relation, fromActionIndex: 0, toActionIndex: 1 }));
      expect(nextDueDoses(wire, dates)).toEqual(timed ? ["2027-01-01T15:00:00+00:00"] : []);
    }
  });

it("keeps a different nested site's Action independent of the measured recipient", () => {
  const source = "Wash hands before applying to right knee apply 2 g to left knee";
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  for (const wire of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].target?.text).toBe("left knee");
    expect(rows[0].amounts?.map(a => a.quantity)).toMatchObject([{ value: 2, unit: "g" }]);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(a => [a.predicate.lemma, a.args.map(v => [v.role, v.text])]))
      .toEqual([["wash", [["site", "hands"]]], ["apply", [["site", "right knee"]]]]);
    expect(graph!.relations).toContainEqual(expect.objectContaining({ kind: "before", fromActionIndex: 0, toActionIndex: 1 }));
  }
});
