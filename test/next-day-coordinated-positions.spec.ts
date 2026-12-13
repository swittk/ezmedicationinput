import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

describe("coordinated positions on a relative day", () => {
  const from = "2026-12-01T23:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { HS: "21:15" }, limit: 5 };
  const prior = "Take 1 tablet at 22:30 and take 2 tablets the next day ";
  const clock = "2026-12-03T09:30:00+00:00", bedtime = "2026-12-03T21:15:00+00:00";

  it.each([
    { tail: "at bedtime", times: [bedtime] },
    { tail: "bedtime", times: [bedtime] },
    { tail: "at 09:30 and bedtime", times: [clock, bedtime] },
    { tail: "at 09:30 and at 21:15", times: [clock, bedtime] },
    { tail: "at 09:30 and 21:15", times: [clock, bedtime] },
    { tail: "at bedtime and at 09:30", times: [clock, bedtime] },
    { tail: "at 09:30 and at bedtime", times: [clock, bedtime] },
    { tail: "at 09:30 and at bedtime.", times: [clock, bedtime] },
    { tail: "at 09:30", times: [clock] }
  ])("keeps each selected position once for $tail", ({ tail, times }) => {
    const source = prior + tail;
    const parsed = parseSig(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir),
      structuredClone(parsed.fhirNext), structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
      expect(nextDueDoses(dosage, query)).toEqual(["2026-12-02T22:30:00+00:00", ...times]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day })
        .totalUnits).toBe(1 + 2 * times.length);
    }
  });
});
