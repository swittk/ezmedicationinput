import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("closes the prepared application on its own site before the next measured application", () => {
  const result = parseSig("Pour 2 mL into the palm and rub into the scalp, then apply 1 mL to the left arm at bedtime");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    const [first, second] = stages.map(stage => stage.administrations[0]);
    expect(first).toMatchObject({ amounts: [{ quantity: { value: 2, unit: "mL" } }], target: { text: "scalp" } });
    expect(first.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["pour", "rub"]);
    expect(first.schedule?.recurrence?.anchors).toBeUndefined();
    expect(second).toMatchObject({ amounts: [{ quantity: { value: 1, unit: "mL" } }],
      target: { text: "left arm" }, schedule: { recurrence: { anchors: ["HS"] } } });
  }
});
