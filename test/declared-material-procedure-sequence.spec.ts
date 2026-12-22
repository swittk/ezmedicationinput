import { expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages
} from "../src";
import type { ParseOptions } from "../src/types";

const water = { role: AdviceArgumentRole.Material, code: "water-local", display: "water", i18n: { th: "น้ำ" } };
const warm = { ...water, code: "warm-water-local", display: "warm water", i18n: { th: "น้ำอุ่น" } };
const concepts = { water, "warm water": warm, น้ำอุ่น: warm };
const from = "2027-01-01T00:00:00Z";
const q = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: "d" } as const;
const fresh = <T>(x: T): T => JSON.parse(JSON.stringify(x));

function parsedViews(source: string, instructionConceptMap: ParseOptions["instructionConceptMap"] = concepts) {
  const p = parseSig(source, { instructionConceptMap });
  const r6 = fresh(p.fhirNext);
  return { p, views: [p.meta.canonical.course!, fresh(p.fhir), r6, fresh(toFhirR5Dosages(r6))] };
}

it.each([
  ["Mix with warm water then wash hands", "mix", "wash", "warm-water-local"],
  ["Warm water and mix with the powder", "warm", "mix", "water-local"],
  ["ผสมด้วยน้ำอุ่น แล้วล้างมือ", "mix", "wash", "warm-water-local"]
])("keeps the chosen Material within its procedure and preserves the following action: %s", (source, initial, following, code) => {
  const { p, views } = parsedViews(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of views) {
    const administrations = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    const actions = administrations.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual([initial, following]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Material, conceptId: code }));
    expect(administrations.every(row => !row.amounts?.length)).toBe(true);
    expect(nextDueDoses(view, q)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: view, ...q })).toThrow(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("does not split a registered complete Material at an internal sequence word", () => {
  const { views } = parsedViews("Mix with warm water then wash hands", {
    ...concepts,
    "warm water then wash hands": { ...warm, code: "whole-material", display: "clinic preparation" }
  });
  for (const view of views) {
    const administrations = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(administrations.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .some(action => action.predicate.lemma === "wash")).toBe(false);
    expect(administrations.every(row => !row.amounts?.length)).toBe(true);
    expect(nextDueDoses(view, q)).toEqual([]);
  }
});
