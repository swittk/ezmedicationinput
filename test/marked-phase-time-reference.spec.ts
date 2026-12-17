import { expect, it } from "vitest";
import { nextDueDosesDetailed, parseSig } from "../src";

it.each([
  ["at 08:00 and 20:00", ["08:00", "20:00"]],
  ["before breakfast and at bedtime", ["07:30", "22:00"]]
])("inherits the full %s timing into a new measured phase", (selector, positions) => {
  const parsed = parseSig("Take 1 tablet " + selector + " for 3 days, then take 2 tablets at the same times.");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const course of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const due = nextDueDosesDetailed(course, {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 8,
      eventClock: { ACM: "07:30", HS: "22:00" }
    });
    expect(due.map(dose => [dose.time, dose.administration.amounts?.[0]?.quantity?.value])).toEqual(
      ["01", "02", "03", "04"].flatMap(day =>
        positions.map(time => ["2027-01-" + day + "T" + time + ":00+00:00", day === "04" ? 2 : 1]))
    );
  }
});
