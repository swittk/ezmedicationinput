import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

function views(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext].map(value =>
    importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(stage => stage.administrations));
}

it.each([
  ["Before use, wash hands", "before", "use", "hands"],
  ["หลังใช้, ล้างมือ", "after", "ใช้", "มือ"],
  ["After exercise, wash the face", "after", "exercise", "the face"],
])("keeps the initial Activity on its own selected Site in %s", (source, relation, activity, site) => {
  for (const rows of views(source)) {
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "wash" }, args: [{ role: "site", text: site }, { role: "activity", relation, text: activity }] }
    ]);
  }
});

it.each([
  ["Take 1 tablet daily. After use, wash hands", 0],
  ["After use, wash hands. Take 1 tablet daily", 1],
] as const)("keeps the daily tablet separate in %s", (source, index) => {
  for (const rows of views(source)) {
    expect(rows).toHaveLength(2);
    expect(rows[index].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[index].schedule?.recurrence?.frequency).toBe(1);
    expect(rows[1 - index].amounts?.length ?? 0).toBe(0);
    expect(rows[1 - index].syntax?.instructionGraph?.actions[0].args[1]).toMatchObject({ role: "activity", relation: "after" });
  }
});

it.each([
  ["After exercise, wash the face and rinse mouth", "rinse_mouth", undefined],
  ["After use, wash hands and clean the wound", "clean", "site"],
  ["After use, wash hands. Repeat in 5 minutes", "repeat", "duration"],
])("retains the next independent Action in %s", (source, lemma, argument) => {
  for (const rows of views(source!)) {
    expect(rows.every(row => !row.amounts?.length)).toBe(true);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["wash", lemma]);
    expect(actions[0].args[1]).toMatchObject({ role: "activity", relation: "after" });
    if (argument) expect(actions[1].args[0].role).toBe(argument);
    if (lemma === "repeat") expect(actions[1].args[0]).toMatchObject({ relation: "in", text: "5 minutes" });
  }
});
