import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["the next week", 1, "07", "08"],
  ["the next 2 weeks", 2, "14", "15"],
  ["another week", 1, "07", "08"],
  ["the following week", 1, "07", "08"]
])("qualifies the authored phase extent without losing its successor: %s", (extent, weeks, last, next) => {
  const result = parseSig("Take 1 tablet daily at 08:00 for " + extent + ", then take 2 tablets daily at 18:00.");
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire));
    const stages = importCanonicalCourse(input).stages;
    expect(stages.map(s => s.administrations.map(a => a.amounts?.[0]?.quantity?.value))).toEqual([[1], [2]]);
    const length = stages[0].administrations[0].schedule?.recurrence?.courseLength;
    expect(length?.value).toBe(weeks);
    expect(length?.code ?? length?.unit).toBe("wk");
    expect(stages[1].administrations[0].schedule?.recurrence?.courseLength).toBeUndefined();
    const due = nextDueDosesDetailed(input, {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 16
    });
    expect(due[7 * weeks - 1].time.slice(0, 16)).toBe("2027-01-" + last + "T08:00");
    expect(due[7 * weeks].time.slice(0, 16)).toBe("2027-01-" + next + "T18:00");
  }
});
