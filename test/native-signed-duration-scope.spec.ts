import { expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, parseSig } from "../src";

it.each([
  ["eat or drink or drive", ["eat", "drink", "drive"]],
  ["eat or drink or shake or lie down or drive", ["eat", "drink", "shake", "lie down", "drive"]]
] as const)("retains the actual signed duration without creating medication doses for %s", (list, actions) => {
  const result = parseSig("Take 1 tablet daily; do not " + list + " for 30 minutes");
  expect(result.meta.leftoverText).toBeUndefined();
  const signed = result.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
    .filter(action => action.polarity === AdvicePolarity.Negate);
  expect(signed).toHaveLength(actions.length);
  for (const action of signed)
    expect(action.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity).toMatchObject({ value: 30 });
  for (const dosage of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(dosage));
    const course = importCanonicalCourse(copy);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    expect(course.stages[0].administrations[0].additionalInstructions?.map(instruction => instruction.text))
      .toEqual(actions.map(action => "Do not " + (action === "eat" ? "eat food" : action) + " for 30 minutes"));
    expect(calculateTotalUnits({ orderedAt: "2027-01-01T00:00:00Z", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC", from: "2027-01-01T00:00:00Z", dosage: copy }).totalUnits).toBe(7);
  }
});

it("keeps different locally signed durations across the terminal delimiter", () => {
  const result = parseSig("Take 1 tablet daily. Do not shake for 30 minutes or rinse for 20 minutes or stir for 10 minutes.");
  expect(result.meta.leftoverText).toBeUndefined();
  const signed = result.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
    .filter(action => action.polarity === AdvicePolarity.Negate);
  expect(signed.map(action => action.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity?.value))
    .toEqual([30, 20, 10]);
  for (const dosage of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(dosage));
    const course = importCanonicalCourse(copy);
    expect(course.stages[0].administrations).toHaveLength(1);
    expect(course.stages[0].administrations[0].additionalInstructions?.map(item => item.text)).toEqual([
      "Do not shake for 30 minutes", "Do not rinse for 20 minutes", "Do not stir for 10 minutes"
    ]);
    expect(calculateTotalUnits({ dosage: copy, timeZone: "UTC", orderedAt: "2027-01-01T00:00:00Z",
      from: "2027-01-01T00:00:00Z", durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(7);
  }
});
