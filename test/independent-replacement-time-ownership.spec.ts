import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const orderedAt = "2027-01-01T00:00:00Z";
const a = "Take half a tablet at 07:00 and 19:00 for 7 days; increase to one tablet at the same times thereafter";
const b = "Take 2 tablets at 09:00 and 21:00 for 3 days; increase to 3 tablets at those times thereafter";
const c = "Take 4 capsules at 13:00";

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)].map(v => JSON.parse(JSON.stringify(v)));
}

function hits(input: ReturnType<typeof importCanonicalCourse>, day: number) {
  const from = new Date(Date.parse(orderedAt) + day * 86_400_000).toISOString();
  return nextDueDosesDetailed(input, { orderedAt, from, timeZone: "UTC", limit: 5 })
    .filter(hit => hit.time.slice(0, 10) === from.slice(0, 10))
    .map(hit => [hit.time.slice(11, 16), hit.administration.amounts?.[0]?.quantity?.value]);
}

it.each([a + ". " + b + ".", b + ". " + a])(
  "each replacement reuses only its own preceding clocks and course endpoint: %s", source => {
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      expect(hits(course, 0)).toEqual([["07:00", 0.5], ["09:00", 2], ["19:00", 0.5], ["21:00", 2]]);
      expect(hits(course, 3)).toEqual([["07:00", 0.5], ["09:00", 3], ["19:00", 0.5], ["21:00", 3]]);
      expect(hits(course, 7)).toEqual([["07:00", 1], ["09:00", 3], ["19:00", 1], ["21:00", 3]]);
      expect(calculateTotalUnits({ dosage: input, orderedAt, from: orderedAt, timeZone: "UTC",
        durationValue: 14, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 99, unit: "tab" });
    }
  });

it.each([a + ". " + c + ".", c + ". " + a])(
  "keeps a separately timed capsule independent of an explicit replacement: %s", source => {
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      expect(hits(course, 0)).toEqual([["07:00", 0.5], ["13:00", 4], ["19:00", 0.5]]);
      expect(hits(course, 7)).toEqual([["07:00", 1], ["13:00", 4], ["19:00", 1]]);
    }
  });

it("does not infer an endpoint or replacement clock from a reference alone", () => {
  for (const input of views("Take half a tablet at 07:00 and 19:00; increase to one tablet at the same times thereafter.")) {
    const course = importCanonicalCourse(input);
    expect(hits(course, 0)).toEqual([["07:00", 0.5], ["19:00", 0.5]]);
    expect(hits(course, 7)).toEqual([["07:00", 0.5], ["19:00", 0.5]]);
  }
});
