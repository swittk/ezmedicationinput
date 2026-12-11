import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, nextDueDoses,
  nextDueDosesDetailed, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", limit: 7, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["Take 1 tablet daily at bedtime.", 7],
  ["รับประทาน 1 เม็ด วันละครั้ง ก่อนนอน", 7],
  ["Do not take 1 tablet on Friday. Take 1 tablet daily at bedtime.", 6]
] as const)("preserves the bedtime event on eligible days in %s", (source, count) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    for (const hs of [undefined, "21:35"]) {
      const options = { ...week, limit: count, eventClock: hs ? { HS: hs } : undefined };
      const dates = ["04", "05", "06", "07", "08", "09", "10"].filter(d => count === 7 || d !== "08");
      const expected = dates.map(d => `2027-01-${d}T${hs ?? "22:00"}:00+00:00`);
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      const detailed = nextDueDosesDetailed(dosage, options);
      expect(detailed.map(d => d.time)).toEqual(expected);
      for (const d of detailed) expect(d.origins).toEqual([{ kind: "anchor", code: EventTiming["Before Sleep"] }]);
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(count);
    }
  }
});

it("keeps the configured round for an unqualified daily dose and a precise clock for a timed bedtime", () => {
  const options = { ...week, limit: 1, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:15"] } } };
  for (const [source, at] of [
    ["Take 1 tablet daily.", "08:15"],
    ["Take 1 tablet daily at bedtime at 21:10.", "21:10"],
    ["Take 1 tablet daily at bedtime.", "22:00"]
  ]) {
    const parsed = parseSig(source);
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext])
      expect(nextDueDoses(dosage, options)).toEqual([`2027-01-04T${at}:00+00:00`]);
  }
});
