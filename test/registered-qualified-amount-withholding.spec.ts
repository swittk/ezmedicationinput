import { expect, it } from "vitest";
import { evaluateMedicationCondition, importCanonicalCourse, nextDueDoses, parseSig } from "../src/index";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4
};
function localDates(wire: Parameters<typeof nextDueDoses>[0], dizzy: boolean) {
  return nextDueDoses(wire, { ...query,
    evaluateCondition: predicate => evaluateMedicationCondition(predicate, { dizzy })
  }).filter(value => value.startsWith("2027-01-04"));
}

it("keeps both measured schedules when a conditional Hold names only the first Amount", () => {
  const parse = parseSig("Take 1-2 mL at 08:00 and 5 mL at 20:00 daily. If dizzy, skip the 1 to 2 mL dose.");
  expect(parse.meta.leftoverText).toBeFalsy();
  for (const source of [parse.meta.canonical.course!, parse.fhir, parse.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(source));
    const c = importCanonicalCourse(wire);
    expect(c.stages[0].administrations[0].amounts?.[0].range).toMatchObject({
      low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" }
    });
    expect(localDates(wire, false)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    expect(localDates(wire, true)).toEqual(["2027-01-04T20:00:00+00:00"]);
  }
});

it("keeps an overlapping, non-identical target unresolved instead of assigning its scope", () => {
  const parse = parseSig("Take 1.25-2.50 mL at 08:00 and 5 mL at 20:00 daily. If dizzy, skip the 1.25–2.25 mL dose.");
  for (const source of [parse.meta.canonical.course!, parse.fhir, parse.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(source));
    const members = importCanonicalCourse(wire).stages[0].administrations;
    expect(members[0].conditionTarget?.dose).toMatchObject({ range: { low: 1.25, high: 2.25 }, unit: "mL" });
    expect(members[0].conditionAllocationUnresolved).toBe(true);
    expect(members[1].conditionTarget).toBeUndefined();
    expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(localDates(wire, false)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    expect(() => localDates(wire, true)).toThrow(/allocation/);
  }
});
