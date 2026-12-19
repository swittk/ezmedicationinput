import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("keeps configured preparation Sites on their original Actions across a measured successor", () => {
  const result = parseSig("Wash hands then rill scalp then take 1 tablet daily", {
    instructionActionMap: { rill: {
      code: "rill", display: "Rill", semanticClass: "cleanse", procedural: true,
      aliases: ["rill"], argumentParser: "site-relation", realizer: "site-relation",
      administrationMethod: { system: "urn:local:care", code: "rll", display: "Rill" }
    } }
  });
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(rows[0].target).toBeUndefined();
    const actions = rows[0].syntax?.instructionGraph?.actions!;
    expect(actions.map(action => [action.predicate.lemma, action.args[0].role, action.args[0].text]))
      .toEqual([["wash", "site", "hands"], ["rill", "site", "scalp"]]);
  }
});

it("preserves a separately stated site's owner when the next sentence is a measured administration", () => {
  const result = parseSig("Wash left elbow. Apply 1 g to the right knee.");
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "wash" }, args: [expect.objectContaining({ role: "site", text: "left elbow" })]
    });
    expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(rows[1].target?.text).toBe("right knee");
  }
});

it.each([
  ["Open container then shake bottle then take 1 tablet daily", ["open", "shake"], ["object", "container"]],
  ["เขย่าขวดแล้วกิน 1 เม็ด วันละครั้ง", ["shake"], ["container"]]
] as const)("keeps the preparation and independently measured administration in %s", (source, verbs, roles) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    const actions = rows[0].syntax?.instructionGraph?.actions ?? [];
    expect(actions.map(action => action.predicate.lemma)).toEqual(verbs);
    expect(actions.map(action => action.args[0].role)).toEqual(roles);
    expect(rows[0].target).toBeUndefined();
  }
});
