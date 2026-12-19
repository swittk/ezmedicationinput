import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Take 2 tablets at 08:00 and 20:00 for 7 days except Mondays", ["08:00:00", "20:00:00"], undefined],
  ["Take 2 tablets after breakfast and after dinner for 7 days except Mondays", undefined, ["PCM", "PCV"]]
] as const)("keeps explicit weekdays on the completed measured Course: %s", (input, clocks, anchors) => {
  const result = parseSig(input);
  const orderedAt = "2026-03-06T00:00:00Z";
  const query = { orderedAt, from: orderedAt, timeZone: "UTC", limit: 25 };
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(result.fhir, result.course))),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const members = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0], recurrence = member.schedule?.recurrence;
    expect(member.amounts?.[0]?.quantity?.value).toBe(2);
    expect(member.excludedWeekdays).toEqual(["mon"]);
    expect(recurrence?.clocks).toEqual(clocks);
    expect(recurrence?.anchors).toEqual(anchors);
    expect(recurrence?.courseLength?.value).toBe(7);
    const occurrences = nextDueDoses(wire, query);
    expect(occurrences).toHaveLength(12);
    expect(occurrences.some(time => time.startsWith("2026-03-09"))).toBe(false);
    expect(calculateTotalUnits({ dosage: wire, ...query, durationValue: 12, durationUnit: "d" }).totalUnits).toBe(24);
  }
});
