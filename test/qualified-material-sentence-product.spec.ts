import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const clinic = { instructionConceptMap: {
  ointment: { role: AdviceArgumentRole.Material, code: "clinic-ointment", display: "ointment" }
} };
const apply = "Apply a thick strip of ointment";
const take = "Take 1 tablet orally every morning";
it.each([
  [apply + ". " + take, true, undefined, undefined],
  [apply + " to left eye nightly. " + take + ".", true, "left eye", "NIGHT"],
  [take + ". " + apply + " to the right elbow at bedtime.", false, "right elbow", "HS"]
] as const)("keeps a selected unmeasured product and an independent measured sentence: %s", (source, applyFirst, site, time) => {
  const result = parseSig(source, clinic);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const product = rows[applyFirst ? 0 : 1], oral = rows[applyFirst ? 1 : 0];
    expect(product.amounts ?? []).toHaveLength(0);
    expect(product.method?.text).toBe("Apply");
    expect(product.target?.text).toBe(site);
    expect(product.schedule?.recurrence?.anchors ?? []).toEqual(time ? [time] : []);
    expect(product.syntax?.instructionGraph?.actions?.[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Material, conceptId: "clinic-ointment" }),
      expect.objectContaining({ role: AdviceArgumentRole.Manner, text: "a thick strip" })
    ]));
    expect(oral.method?.text).toBe("Take");
    expect(oral.amounts?.[0].quantity?.value).toBe(1);
    expect(oral.route?.coding?.[0].code).toBe("26643006");
    expect(oral.schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(oral.target).toBeUndefined();
  }
});
