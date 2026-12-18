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

it.each([
  ["Rub into the scalp twice daily. Take 2 tablets at 8 pm.", "rub", 2, undefined, { clocks: ["20:00:00"] }],
  ["Rinse the scalp twice daily as needed. Take 1 capsule at noon on Tuesday.", "rinse", 1, true,
    { anchors: ["NOON"], dayOfWeek: ["tue"] }],
  ["Wipe the scalp twice daily as needed, then take 1 capsule at bedtime.", "wipe", 1, true,
    { anchors: ["HS"] }]
])("keeps the local qualifiers off a following independently timed administration: %s",
  (source, lemma, quantity, asNeeded, recurrence) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view)) as typeof view)
        .stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      const [procedure, medication] = rows;
      expect(procedure.amounts?.length ?? 0).toBe(0);
      expect(procedure.asNeeded || undefined).toBe(asNeeded);
      expect(procedure.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const actions = procedure.syntax?.instructionGraph?.actions ?? [];
      expect(actions.map(action => action.predicate.lemma)).toEqual([lemma]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        role: "site", coding: expect.objectContaining({ code: "41695006" })
      }));
      expect(medication.amounts?.[0]?.quantity?.value).toBe(quantity);
      expect(medication.asNeeded ?? false).toBe(false);
      expect(medication.schedule?.recurrence).toMatchObject(recurrence);
      expect(medication.syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
    }
  });
