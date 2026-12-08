import { describe, expect, it } from "vitest";
import { calculateTotalUnits, nextDueDoses, parseSig } from "../src/index";

describe("one-time clock continuation ownership", () => {
  const query = {
    orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
    timeZone: "UTC", limit: 5
  };
  it.each([
    "Take 1 tablet once at 08:00, then from day 3 take 2 tablets",
    "รับประทาน 1 เม็ด ครั้งเดียว เวลา 08:00 จากนั้น ในสัปดาห์ที่ 2 รับประทาน 2 เม็ด"
  ])("keeps a one-off clock out of an implicit continuation: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    expect(parsed.meta.canonical.clauses[1].schedule?.timeOfDay).toBeUndefined();
    for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const input: typeof original = JSON.parse(JSON.stringify(original));
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T08:00:00+00:00"]);
      expect(() => calculateTotalUnits({
        ...query, dosage: input, durationValue: 14, durationUnit: "d"
      })).toThrow(/Stage 2 has no executable frequency or dosing time/);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("retains the actual clock selected by an explicit previous-time reference", () => {
    const parsed = parseSig("Take 1 tablet once at 08:00, then from day 3 take 2 tablets at the same time");
    expect(parsed.meta.canonical.clauses[1].schedule?.timeOfDay).toEqual(["08:00:00"]);
    for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const input: typeof original = JSON.parse(JSON.stringify(original));
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-03T08:00:00+00:00",
        "2026-12-04T08:00:00+00:00", "2026-12-05T08:00:00+00:00",
        "2026-12-06T08:00:00+00:00"
      ]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
