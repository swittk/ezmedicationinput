import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const clinic = { instructionConceptMap: {
  ointment: { role: AdviceArgumentRole.Material, code: "clinic-ointment", display: "ointment" }
} };

it.each([
  ["Apply a thick ribbon of ointment to the left eye nightly as needed for itching", "a thick ribbon", "left eye", "NIGHT", true],
  ["Apply a thin line of ointment to the right elbow at bedtime", "a thin line", "right elbow", "HS", false]
] as const)("retains the selected local wording, registered Material and original timing: %s", (source, wording, site, time, prn) => {
  const result = parseSig(source, clinic);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.amounts ?? []).toHaveLength(0);
    expect(member.target?.text).toBe(site);
    expect(member.schedule?.recurrence?.anchors).toEqual([time]);
    expect(!!member.asNeeded).toBe(prn);
    const actions = member.syntax?.instructionGraph?.actions ?? [];
    expect(actions).toHaveLength(1);
    expect(actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Material, conceptId: "clinic-ointment" }),
      expect.objectContaining({ role: AdviceArgumentRole.Manner, text: wording })
    ]));
  }
});
