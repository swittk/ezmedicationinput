import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, getMedicationInstructionAction,
  importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const before = "Wash hands before applying 1 g to skin apply 2 g to skin at 20:00.";
const after = "Wash hands before applying 2 g to skin apply 3 g to skin at 21:00.";
const custom = { instructionActionMap: { crimp: { ...getMedicationInstructionAction("chew")!,
  code: "crimp", display: "Crimp", aliases: ["crimp"], i18n: {} } } };
const today = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };

it.each([
  ["Do not chew the tablet.", "chew", true, true, "the tablet", undefined],
  ["Do not crush the tablet.", "crush", false, true, "the tablet", undefined],
  ["Do not split the tablet.", "split", true, false, "the tablet", undefined],
  ["ห้ามเคี้ยวยาเม็ด.", "chew", true, true, "ยาเม็ด", undefined],
  ["Do not crimp the tablet.", "crimp", true, true, "the tablet", custom],
] as const)("retains %s once alongside original measured Event scopes", (instruction, predicate, hasBefore, hasAfter, object, options) => {
  const source = [hasBefore ? before : "", instruction, hasAfter ? after : ""].filter(Boolean).join(" ");
  const sig = parseSig(source, options);
  expect(sig.meta.leftoverText).toBeUndefined();
  for (const wire of [sig.meta.canonical.course!, sig.fhir, sig.fhirNext, toFhirR5Dosages(sig.fhir, sig.course)]) {
    const current = JSON.parse(JSON.stringify(wire));
    const course = importCanonicalCourse(current);
    expect(course.instruction).toBe(source);
    const members = course.stages.flatMap(stage => stage.administrations);
    const measured = members.filter(member => member.amounts?.length);
    expect(measured.map(member => member.amounts?.[0].quantity && { value: member.amounts[0].quantity.value, unit: member.amounts[0].quantity.unit }))
      .toEqual([...(hasBefore ? [{ value: 2, unit: "g" }] : []), ...(hasAfter ? [{ value: 3, unit: "g" }] : [])]);
    const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    const warnings = actions.filter(action => action.predicate.lemma === predicate);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].polarity).toBe(AdvicePolarity.Negate);
    expect(warnings[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Object, text: object }));
    expect(warnings[0].args.some(arg => arg.role === AdviceArgumentRole.Amount || arg.role === AdviceArgumentRole.Time)).toBe(false);
    for (const [i, member] of measured.entries()) {
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions[0].predicate.lemma).toBe("wash");
      expect(graph?.actions[1].predicate.lemma).toBe("apply");
      expect(graph?.actions[1].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: i + (hasBefore ? 1 : 2), unit: "g" }
      }));
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.Before, fromActionIndex: 0, toActionIndex: 1
      }));
    }
    expect(nextDueDoses(current, { ...today, limit: hasBefore && hasAfter ? 2 : 1 })).toEqual([
      ...(hasBefore ? ["2027-01-01T20:00:00+00:00"] : []),
      ...(hasAfter ? ["2027-01-01T21:00:00+00:00"] : [])
    ]);
  }
});
