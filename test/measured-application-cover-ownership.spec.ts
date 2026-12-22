import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it("keeps each explicitly timed application and its own separate Cover material", () => {
  const source = "Apply 1 g of cream daily and cover with dressing. Apply 2 g of cream daily and cover with sterile gauze.";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
    durationValue: 2, durationUnit: FhirPeriodUnit.Day, limit: 4,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const course = importCanonicalCourse(input);
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(course.instruction).toBe(source);
    expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], graph = row.syntax?.instructionGraph;
      const cover = graph?.actions.find(action => action.predicate.lemma === "cover");
      expect(cover?.args).toMatchObject([{ role: "material", relation: "with", text: i === 0 ? "dressing" : "sterile gauze" }]);
      expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
    expect(nextDueDoses(input, query).map(time => time.slice(11, 16))).toEqual(Array(4).fill("08:00"));
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 6, unit: "g" });
  }
});
