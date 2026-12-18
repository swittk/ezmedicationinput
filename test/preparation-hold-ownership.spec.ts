import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";
it.each([
  ["Measure 5 mL with oral syringe. Take 2.5 mL twice daily; hold if dizzy.", false],
  ["Shake well; measure 5 mL with oral syringe. Take 2.5 mL by mouth twice daily; hold if dizzy.", true],
] as const)("preserves the requested prep volume without scheduling it (%s)", (text, shake) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const obj of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const doses = importCanonicalCourse(JSON.parse(JSON.stringify(obj))).stages.flatMap(stage => stage.administrations);
    expect(doses).toHaveLength(1);
    expect(doses[0].amounts).toMatchObject([{ quantity: { value: 2.5, unit: "mL" } }]);
    expect(doses[0].predicate).toMatchObject({ kind: "not", condition: { name: "dizzy" } });
    expect(doses[0].schedule?.recurrence).toMatchObject({ frequency: 2 });
    const actions = doses[0].syntax?.instructionGraph?.actions;
    expect(actions?.map(a => a.predicate.semanticClass)).toEqual(shake
      ? ["prepare", "measure", "withhold-administration"] : ["measure", "withhold-administration"]);
    if (shake) {
      expect(actions?.[0]?.args[0]).toMatchObject({ role: "manner", conceptId: "thoroughly" });
      expect(doses[0].route?.coding?.[0]?.code).toBe("26643006");
    }
    const measure = actions?.find(a => a.predicate.semanticClass === "measure");
    expect(measure?.args).toMatchObject([{ role: "amount", quantity: { value: 5, unit: "mL" } }, { role: "material" }]);
  }
});
