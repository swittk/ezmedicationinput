import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, toFhirR5Dosages(result.fhir, result.course)];
}

describe("a comma between a daypart and its own measured meal offset", () => {
  it.each([
    ["Take 1 tablet every morning, 30 minutes before breakfast", "ACM", 30],
    ["Take 1 tablet in the morning, 30 minutes before breakfast", "ACM", 30],
    ["Take 1 tablet every night, 2 hours after dinner", "PCV", 120]
  ] as const)("keeps one dose on one occurrence: %s", (source, anchor, offset) => {
    const parsed = parseSig(source);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.items[0].fhir.timing?.repeat).toMatchObject({ when: [anchor], offset });
    for (const input of views(parsed)) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(rows[0].schedule?.recurrence?.anchors).toEqual([anchor]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }).totalUnits).toBe(7);
    }
  });

  it("keeps the comma-separated offset with the dose when a Meal State follows", () => {
    const parsed = parseSig("Take 1 tablet once daily in the morning on an empty stomach, 30 minutes before breakfast");
    expect(parsed.items).toHaveLength(1);
    for (const input of views(parsed)) {
      const [row] = importCanonicalCourse(input).stages[0].administrations;
      expect(row.schedule?.recurrence?.anchors).toEqual(["ACM"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }).totalUnits).toBe(7);
    }
  });

  it.each([
    "Take 1 tablet at bedtime, 30 minutes before breakfast",
    "Take 1 tablet every morning and 30 minutes before dinner"
  ])("does not merge unrelated occurrences: %s", source => {
    const parsed = parseSig(source);
    const anchors = importCanonicalCourse(parsed.fhir).stages.flatMap(stage => stage.administrations)
      .flatMap(row => row.schedule?.recurrence?.anchors ?? []);
    expect(anchors.length).toBeGreaterThanOrEqual(2);
  });
});
