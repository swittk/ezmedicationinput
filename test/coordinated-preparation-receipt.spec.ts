import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each(["", " BID"])("keeps the dissolved tablet through stirring and immediate use%s", suffix => {
  const source = "Dissolve 1 tablet in water, stir well, and drink immediately" + suffix;
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(rows[0].schedule?.recurrence?.frequency).toBe(suffix ? 2 : undefined);
    const actions = rows[0].syntax?.instructionGraph?.actions;
    expect(actions?.map(frame => frame.predicate.lemma)).toEqual(["dissolve", "stir", "drink"]);
    expect(actions?.[1].args).toMatchObject([{ role: "manner", text: "well" }]);
    expect(actions?.[2].args).toMatchObject([{ role: "time", text: "immediately" }]);
  }
});
