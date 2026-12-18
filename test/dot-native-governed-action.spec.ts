import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation } from "../src/types";

it.each([
  ["Do not take without eating", "eating"],
  ["Do not take without eating and drinking", "eating and drinking"],
  ["ห้ามรับประทานโดยไม่เคี้ยวหรือบด", "เคี้ยวหรือบด"]
] as const)("keeps the subordinate Activity under the negative command: %s", (source, activity) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const dose = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages[0].administrations[0];
    expect(dose.amounts?.length ?? 0).toBe(0);
    const actions = dose.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    expect(actions?.[0].polarity).toBe(AdvicePolarity.Negate);
    expect(actions?.[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Activity, relation: AdviceRelation.Without, text: activity
    }));
  }
});

it("adds the scoped prohibition without changing the measured dose or cadence", () => {
  const parsed = parseSig("Take 1 tablet daily without chewing");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const dose = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages[0].administrations[0];
    expect(dose.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(dose.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(dose.syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
      predicate: expect.objectContaining({ lemma: "chew" }), polarity: AdvicePolarity.Negate
    }));
  }
});

it("keeps a finite command outside the earlier prohibition's Activity", () => {
  const parsed = parseSig("Take 1 tablet daily; do not take without eating and wash hands");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const dose = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages[0].administrations[0];
    expect(dose.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    const actions = dose.syntax?.instructionGraph?.actions;
    const prohibition = actions?.find(frame => frame.predicate.lemma === "take" && frame.polarity === AdvicePolarity.Negate);
    const wash = actions?.find(frame => frame.predicate.lemma === "wash");
    expect(prohibition?.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Activity, relation: AdviceRelation.Without, text: "eating"
    }));
    expect(wash).toBeDefined();
    expect(wash?.polarity).not.toBe(AdvicePolarity.Negate);
  }
});
