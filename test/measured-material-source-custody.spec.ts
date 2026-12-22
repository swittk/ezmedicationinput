import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, FhirPeriodUnit,
  calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day };

function fresh<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = fresh(parsed.fhirNext);
  return [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!),
    fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), r6, fresh(toFhirR5Dosages(r6))];
}

it.each([
  ["Gargle with 15 mL water at 08:00", "water"],
  ["กลั้วคอด้วยน้ำเกลือ 15 มล. เวลา 08:00", "น้ำเกลือ"]
])("keeps the exact measured material on its own clocked action: %s", (source, nominal) => {
  for (const input of views(source)) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
    const actions = members[0].syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    expect(actions?.[0].predicate.lemma).toBe("gargle");
    expect(actions?.[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Substance, relation: AdviceRelation.With, normalized: nominal,
      quantity: { value: 15, unit: "mL" }
    }));
    expect(actions?.[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Time, normalized: "08:00:00"
    }));
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(30);
  }
});

it("keeps quantified material on a signed action out of standing medication supply", () => {
  const source = "Take 2 capsules at 06:00. Do not gargle with 15 mL water at 08:00.";
  for (const input of views(source)) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "cap" });
    const actions = members[0].syntax?.instructionGraph?.actions;
    expect(actions?.find(action => action.predicate.lemma === "gargle")).toMatchObject({
      polarity: "negate", args: expect.arrayContaining([expect.objectContaining({
        role: AdviceArgumentRole.Substance, relation: AdviceRelation.With,
        quantity: { value: 15, unit: "mL" }
      })])
    });
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T06:00:00+00:00", "2027-01-02T06:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(4);
  }
});
