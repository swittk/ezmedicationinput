import { expect, it } from "vitest";
import { AdviceArgumentRole, getMedicationInstructionAction, importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const provider: ParseOptions = {
  instructionActionMap: { wardwarn: { ...getMedicationInstructionAction("avoid")!, code: "wardwarn", aliases: ["wardwarn"] } },
  instructionConceptMap: { blastpoint: {
    code: "custom:bell", role: AdviceArgumentRole.Time, display: "Blastpoint", i18n: { en: "Blastpoint" }
  } }
};
it.each([
  ["Avoid contact with eyes and mucous membranes", "eyes and mucous membranes", "avoid"],
  ["Wardwarn direct contact with Quorvexa", "Quorvexa", "wardwarn"]
])("keeps the complete unidentified companion and the independent measured medication: %s", (warning, text, lemma) => {
  const p = parseSig("Take 1 tablet daily. " + warning + ".", provider);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const ms = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    expect(ms).toHaveLength(1);
    expect(ms[0].amounts?.[0].quantity).toMatchObject({value: 1, unit: "tab"});
    expect(ms[0].schedule?.recurrence).toMatchObject({frequency: 1, period: 1, periodUnit: "d"});
    const frames = ms[0].syntax?.instructionGraph?.actions ?? [];
    expect(frames.map(f => f.predicate.lemma)).toEqual([lemma]);
    const f = frames[0];
    expect(f.args).toHaveLength(2);
    expect(f.args[0]).toMatchObject({role: "object"});
    expect(f.args[1]).toMatchObject({role: "object", relation: "with", text});
    expect(f.args[1].coding).toBeUndefined();
    expect(f.args[1].conceptId).toBeUndefined();
    expect(ms[0].target).toBeUndefined();
  }
});
it.each([
  ["Avoid contact with blastpoint", "time", "with", "blastpoint", "custom:bell"],
  ["Avoid contact with the left eye", "site", "with", "the left eye", "left eye"],
  ["Avoid contact with breakfast", "time", "with", "breakfast", undefined],
  ["Hold dose before Quorvexa", "time", "before", "Quorvexa", undefined]
] as const)("respects the actual governor and the provider's selected argument: %s", (text, role, relation, target, conceptId) => {
  const p = parseSig(text, provider);
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const ms = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    const args = ms.flatMap(m => m.syntax?.instructionGraph?.actions ?? []).flatMap(f => f.args);
    const governed = args.filter(a => a.relation === relation);
    expect(governed.map(a => [a.role, a.text, a.conceptId])).toEqual([[role, target, conceptId]]);
  }
});
