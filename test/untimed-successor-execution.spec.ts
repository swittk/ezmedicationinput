import { describe, expect, it } from "vitest";
import { calculateTotalUnits, nextDueDoses, parseSig } from "../src/index";

describe("untimed successor execution ownership", () => {
  it.each([
    "Take 1 tablet daily for 3 days, then take 2 tablets",
    "Dissolve 1 tablet in 30 mL water, then drink daily for 3 days, then dissolve 2 tablets in 60 mL water, then drink",
    "ละลาย1เม็ดในน้ำ30มล. แล้วดื่มวันละครั้งนาน3วัน จากนั้นละลาย2เม็ดในน้ำ60มล. แล้วดื่ม"
  ])("does not invent successor due doses or a supply maximum: %s", source => {
    const parsed = parseSig(source, { context: { dosageForm: "effervescent tablet" } });
    const query = {
      orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
      timeZone: "UTC", limit: 8
    };
    for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const input: typeof original = JSON.parse(JSON.stringify(original));
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, query).map(time => time.slice(0, 10)))
        .toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
      expect(() => calculateTotalUnits({
        ...query, dosage: input, durationValue: 7, durationUnit: "d"
      })).toThrow(/Stage 2 has no executable frequency or dosing time/);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
