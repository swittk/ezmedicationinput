import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions
} from "../src";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  expect(p.meta.canonical.course?.instruction).toBe(source);
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]
    .map(value => JSON.parse(JSON.stringify(value)));
}

describe("local PRN after a complete routine dose", () => {
  it.each([
    "1 tab po bid, 2 tabs po prn insomnia hs",
    "1 tab po bid, 2 tabs po hs prn insomnia",
    "Take 1 tablet twice daily and 2 tablets at bedtime as needed for pain",
    "กิน 1 เม็ด วันละ 2 ครั้ง และ 2 เม็ด เมื่อปวด ก่อนนอน"
  ])("retains one routine cadence and one bedtime opportunity in %s", source => {
    for (const input of views(source)) {
      const [first, second] = importCanonicalCourse(input).stages[0].administrations;
      expect(first.asNeeded).not.toBe(true);
      expect(first.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(first.schedule?.recurrence?.anchors).toBeUndefined();
      expect(second.schedule?.recurrence?.anchors).toEqual(["HS"]);
      expect(second.asNeeded).toBe(true);
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00", "2026-12-01T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab", quantityKind: "maximum" });
    }
  });

  it.each(["Take 1 tablet once daily and take 1 tablet at bedtime if needed.",
    "กิน 1 เม็ด ทุกวัน และ 2 เม็ด ก่อนนอน เมื่อจำเป็น"])("selects the conditional reading on the adjacent dose in %s", source => {
    for (const input of views(source)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(m => !!m.asNeeded)).toEqual([false, true]);
      expect(members[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    }
  });

  it("keeps the clinic's indication local", () => {
    const coding = { system: "urn:clinic", code: "ZB", display: "Zorbix" };
    for (const input of views("1 tab po bid, 2 tabs po prn Zorbix hs",
      { prnReasonMap: { zorbix: { text: "Zorbix", coding } } })) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members[0].syntax?.prn?.reason).toBeUndefined();
      expect(members[1].syntax?.prn?.reason?.coding).toMatchObject(coding);
    }
  });
});
