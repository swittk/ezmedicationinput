import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("keeps the cleansed wound as the daily application site after a bottle preparation", () => {
  const result = parseSig("Clean wound then shake the bottle and apply 1 g daily");
  for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const course = importCanonicalCourse(value);
    expect(course.stages).toHaveLength(1);
    const member = course.stages[0].administrations[0];
    expect(member.target?.text).toBe("wound");
    expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
    const actions = member.syntax?.instructionGraph?.actions;
    expect(actions?.map(a => a.predicate.lemma)).toEqual(["clean", "shake"]);
    expect(actions?.[1].args).toMatchObject([{ role: "container", conceptId: "bottle" }]);
    expect(calculateTotalUnits({ dosage: value, durationValue: 7, durationUnit: "d", timeZone: "UTC",
      from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z" }))
      .toMatchObject({ totalUnits: 7, unit: "g" });
  }
});

it("keeps an explicit application site when wound preparation has a distinct container", () => {
  const result = parseSig("Clean wound then open the bottle and apply 1 g to the left arm daily");
  for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const member = importCanonicalCourse(value).stages[0].administrations[0];
    expect(member.target?.text).toBe("left arm");
    expect(member.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "clean" }, args: [{ role: "site", text: "wound" }] },
      { predicate: { lemma: "open" }, args: [{ role: "container", conceptId: "bottle" }] }
    ]);
  }
});

it("does not transfer a wound through a container alternative", () => {
  const result = parseSig("Clean wound then open the bottle or apply 1 g daily");
  for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const member = importCanonicalCourse(value).stages[0].administrations[0];
    expect(member.target).toBeUndefined();
    expect(member.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["clean", "open"]);
  }
});
