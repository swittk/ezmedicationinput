import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig as parsePublicSig } from "../src";
import { EventTiming, FhirPeriodUnit } from "../src/types";

describe("FULL6300431421 daily position ownership", () => {
  const start = "2027-01-01T00:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 3 };

  it("I14 keeps the two other daily positions after a seven-day evening clock replacement", () => {
    const source = "Take 1 tablet at 8 AM and in the morning and at 8 PM in the evening every day for 7 days, " +
      "then increase only the 20:00 dose to 2 tablets for 7 days.";
    const parsed = parsePublicSig(source);
    const options = { ...query, from: "2027-01-08T00:00:00Z", eventClock: { MORN: "09:00", EVE: "18:00" } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input);
      const continuation = importCanonicalCourse(input).stages[1].administrations
        .find(member => member.schedule?.recurrence?.anchors?.includes(EventTiming.Morning));
      expect(continuation?.schedule?.recurrence).toMatchObject({
        frequency: 2, period: 1, periodUnit: "d", anchors: [EventTiming.Morning], clocks: [expect.stringMatching(/^08:00(?::00)?$/u)]
      });
      const expected = [["2027-01-08T08:00:00+00:00", 1], ["2027-01-08T09:00:00+00:00", 1],
        ["2027-01-08T20:00:00+00:00", 2]];
      expect(nextDueDoses(input, options)).toEqual(expected.map(([time]) => time));
      expect(nextDueDosesDetailed(input, options).map(d => [d.time, d.administration.amounts[0].quantity?.value]))
        .toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, ...options, from: start, durationValue: 14, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 49, unit: "tab" });
      expect(input).toStrictEqual(before);
    }
  });
});
