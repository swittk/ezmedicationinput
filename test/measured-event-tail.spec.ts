import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig } from "../src";

it("keeps a provider meal instruction beside its independent Event on the measured Action", () => {
  const p = parseSig("Take 3 tablets on an empty stomach 15 minutes before dinner", {
    instructionConceptMap: { "an empty stomach": { role: AdviceArgumentRole.MealState,
      code: "clinic-meal", display: "Clinic-selected meal" } }
  });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "tab" });
    expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: ["ACV"], offset: 15 });
    expect(rows[0].additionalInstructions?.map(x => x.text)).toEqual(["Take on Clinic-selected meal"]);
  }
});

it("does not turn a prohibited measured Event into an executable dose", () => {
  const p = parseSig("Do not take 2 tablets between 30 and 60 minutes before breakfast");
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(rows.flatMap(row => row.additionalInstructions ?? []).map(x => x.text))
      .toContain("Do not take 2 tablets between 30 and 60 minutes before breakfast");
  }
});

it("keeps both conjunctive qualifiers when the known event precedes the authored one", () => {
  const p = parseSig("Take 3 tablets at bedtime and before the staff meal daily");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "tab" });
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, anchors: ["HS"] });
    expect(rows[0].additionalInstructions?.map(x => x.text)).toEqual(["before the staff meal"]);
    expect(rows[0].choice).toBeUndefined();
  }
});
