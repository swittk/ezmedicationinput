import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("keeps both authored positions and their common bound inside each completed phase", () => {
  const source = Array.from({ length: 6 }, (_, phase) =>
    "Take " + (phase % 2 + 1) + " tablets at " + (phase % 4 + 7) +
    " am and 1 tablet at 8 pm for " + (phase % 3 + 1) + " days").join("; then ") + ".";
  const result = parseSig(source, { locale: "en" });
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const actual = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(actual.stages).toHaveLength(6);
    for (let i = 0; i < actual.stages.length; i++) {
      const stage = actual.stages[i], morning = String(i % 4 + 7).padStart(2, "0") + ":00:00";
      const administrations = stage.administrations;
      if (i % 2 === 0) {
        expect(administrations).toHaveLength(1);
        expect(administrations[0].amounts?.[0]?.quantity?.value).toBe(1);
        expect(administrations[0].schedule?.recurrence?.clocks).toEqual([morning, "20:00:00"]);
      } else {
        expect(administrations.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([2, 1]);
        expect(administrations.map(member => member.schedule?.recurrence?.clocks)).toEqual([[morning], ["20:00:00"]]);
      }
    }
  }
  expect(result.fhir.map(row => row.timing?.repeat?.boundsDuration?.value)).toEqual([1, 2, 2, 3, 1, 1, 2, 3, 3]);
});
