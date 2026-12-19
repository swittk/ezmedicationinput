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

it.each([
  ["Swallow whole without crushing", ["crush"]],
  ["Swallow whole without crushing and not chewing", ["crush", "chew"]],
  ["กลืนทั้งเม็ดโดยไม่บดและเคี้ยว", ["crush", "chew"]]
] as const)("retains the undosed Method's own Manner and governed Actions: %s", (source, negative) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.length ?? 0).toBe(0);
    const actions = members[0].syntax?.instructionGraph?.actions ?? [];
    expect(actions.map(a => a.predicate.lemma)).toEqual(["swallow", ...negative]);
    expect(actions[0].args).toMatchObject([{ role: AdviceArgumentRole.Manner, conceptId: "whole" }]);
    expect(actions[0].polarity).not.toBe(AdvicePolarity.Negate);
    for (const action of actions.slice(1)) expect(action.polarity).toBe(AdvicePolarity.Negate);
  }
});

it("attaches the complete governed Manner to its nearest compatible measured administration", () => {
  const parsed = parseSig("Take 1 tablet at 08:00; take 2 tablets at 14:00; swallow whole without chewing");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members.map(a => a.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(members.map(a => a.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["14:00:00"]]);
    expect(members[0].syntax?.instructionGraph?.actions?.some(a => a.predicate.lemma === "chew") ?? false).toBe(false);
    const instructions = members[1].syntax?.instructionGraph?.actions ?? [];
    expect(instructions.find(a => a.predicate.lemma === "swallow")?.args).toEqual([
      expect.objectContaining({ role: AdviceArgumentRole.Manner, conceptId: "whole" })
    ]);
    expect(instructions.find(a => a.predicate.lemma === "chew")?.polarity).toBe(AdvicePolarity.Negate);
  }
});

it("does not make an oral administration instruction modify an ophthalmic dose", () => {
  const parsed = parseSig("Apply 1 drop in the left eye; swallow whole without chewing");
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    const eye = members.find(m => m.amounts?.[0].quantity?.unit === "drop");
    expect(eye?.amounts?.[0].quantity?.value).toBe(1);
    expect(eye?.syntax?.instructionGraph?.actions?.some(a => a.predicate.lemma === "swallow") ?? false).toBe(false);
  }
});

it.each([
  ["and drink water", false],
  ["and drinking water", true]
] as const)("distinguishes an independent finite Act from a selected nonfinite Activity: %s", (ending, negative) => {
  const parsed = parseSig("Take 1 tablet daily; swallow whole without chewing " + ending);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    const actions = members[0].syntax?.instructionGraph?.actions ?? [];
    expect(actions.map(f => f.predicate.lemma)).toEqual(["swallow", "chew", "drink"]);
    expect(actions[1].polarity).toBe(AdvicePolarity.Negate);
    expect(actions[2].polarity === AdvicePolarity.Negate).toBe(negative);
    expect(actions[2].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance, conceptId: "water" }));
  }
});

it("keeps a registered Substance on the independent finite instruction, not as another dose", () => {
  const parsed = parseSig("Take 1 tablet daily and drink nectar", { instructionConceptMap: {
    nectar: { role: AdviceArgumentRole.Substance, display: "nectar", code: "nectar-local" }
  } });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence?.frequency).toBe(1);
    expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "drink" }, args: [{ role: AdviceArgumentRole.Substance, conceptId: "nectar-local" }] }
    ]);
  }
});
