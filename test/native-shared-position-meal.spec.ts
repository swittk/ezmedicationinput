import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
const q = { from: "2026-11-02T00:00:00+07:00", orderedAt: "2026-11-02T00:00:00+07:00",
  timeZone: "Asia/Bangkok", limit: 30, durationValue: 14, durationUnit: FhirPeriodUnit.Day,
  eventClock: { CM: "08:00", CD: "12:30", CV: "18:30" }, mealOffsets: { PCM: 30, PCD: 30, PCV: 30 } };
function fresh<T>(x: T): T {return JSON.parse(JSON.stringify(x)) as T;}
describe("one meal relation on explicitly listed dayparts", () => {
  it.each([
    ["Take 1 tablet morning evening after meals x3d", ["PCM", "PCV"], 6],
    ["Take 1 tablet morning evening before meals x3d", ["ACM", "ACV"], 6],
    ["รับประทาน 1 เม็ด เช้า กลางวัน เย็น หลังอาหาร x3d", ["PCM", "PCD", "PCV"], 9],
    ["รับประทาน 1 เม็ด เช้า เย็น ก่อนอาหาร x3d", ["ACM", "ACV"], 6]
  ] as const)("keeps exactly the prescribed positions: %s", (source, when, count) => {
    const p = parseSig(source);
    for (const rows of [p.fhir, toFhirR5Dosages(fresh(p.fhirNext))]) {
      expect(rows).toHaveLength(1);
      expect(rows[0].timing?.repeat?.when).toEqual(when);
      expect(rows[0].timing?.repeat?.boundsDuration).toMatchObject({ value: 3, code: "d" });
      expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    }
    for (const d of [p.meta.canonical!.course, fresh(p.fhir), fresh(p.fhirNext), toFhirR5Dosages(fresh(p.fhirNext))]) {
      expect(nextDueDoses(d, q)).toHaveLength(count);
      expect(calculateTotalUnits({ ...q, dosage: d }).totalUnits).toBe(count);
    }
  });
  it("retains a real choice instead of scheduling both dayparts", () => {
    const p = parseSig("Take 1 tablet morning or evening after meals x3d");
    for (const d of [fresh(p.fhir), fresh(p.fhirNext), toFhirR5Dosages(fresh(p.fhirNext))]) {
      expect(() => calculateTotalUnits({ ...q, dosage: d })).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
    }
  });
  it("keeps a locally indicated course optional", () => {
    const p = parseSig("If dizzy, take 1 tablet morning evening after meals x3d");
    for (const rows of [p.fhir, toFhirR5Dosages(fresh(p.fhirNext))]) {
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].asNeededFor?.[0].coding?.[0]?.code).toBe("404640003");
      expect(rows[0].timing?.repeat?.when).toEqual(["PCM", "PCV"]);
    }
  });
});
