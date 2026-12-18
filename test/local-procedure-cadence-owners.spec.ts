import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Rub into the scalp", "rub"],
  ["Massage into the scalp", "massage"],
  ["Rinse the scalp", "rinse"],
  ["Wipe the scalp", "wipe"]
])("keeps the actual anatomical Action and its independently selected cadence: %s", (instruction, lemma) => {
  const parsed = parseSig(instruction + " twice daily as needed");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view)) as typeof view)
      .stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].asNeeded).toBe(true);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    const actions = rows[0].syntax?.instructionGraph?.actions ?? [];
    expect(actions.map(action => action.predicate.lemma)).toEqual([lemma]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({
      role: "site", coding: expect.objectContaining({ code: "41695006" })
    }));
  }
});
