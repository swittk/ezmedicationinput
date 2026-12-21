import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const q = { orderedAt: "2026-11-02T00:00:00+07:00", from: "2026-11-02T00:00:00+07:00",
  timeZone: "Asia/Bangkok", limit: 60, durationValue: 28, durationUnit: FhirPeriodUnit.Day,
  eventClock: { CM: "08:00", CD: "12:30", CV: "18:30" }, mealOffsets: { PCM: 30, PCD: 30, PCV: 30 } };
const th = "รับประทาน 1 เม็ด หลังอาหารเช้าและเย็น";
function fresh<T>(object: T): T { return JSON.parse(JSON.stringify(object)) as T; }
function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical!.course, fresh(p.fhir), fresh(p.fhirNext), toFhirR5Dosages(fresh(p.fhirNext))];
}

describe("the marked treatment course and its coordinated meal positions", () => {
  it.each([
    [th + " x3d", 6], [th + " *4d", 8], [th + " x2wk", 28], [th + " 3 วัน", 6],
    ["Take 1 tablet after breakfast and dinner x3d", 6], [th, 56]
  ] as const)("preserves the actual treatment extent: %s", (source, units) => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeUndefined();
    for (const dose of views(p)) {
      expect(nextDueDoses(dose, q)).toHaveLength(source === th ? q.limit : units);
      expect(calculateTotalUnits({ ...q, dosage: dose }).totalUnits).toBe(units);
    }
    expect(p.fhir[0].timing?.repeat?.when).toEqual(["PCM", "PCV"]);
  });
  it("retains a real relative offset rather than making it a course length", () => {
    const p = parseSig("Take 1 tablet after breakfast and dinner 30 minutes");
    for (const rows of [p.fhir, toFhirR5Dosages(fresh(p.fhirNext))]) {
      expect(rows[0].timing?.repeat).toMatchObject({ when: ["PCM", "PCV"], offset: 30 });
      expect(rows[0].timing?.repeat?.boundsDuration).toBeUndefined();
    }
  });
  it("does not make conditionally authorized administrations mandatory", () => {
    const p = parseSig("ถ้าเวียนศีรษะ " + th + " x3d");
    for (const rows of [p.fhir, toFhirR5Dosages(fresh(p.fhirNext))]) {
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].asNeededFor?.[0].coding?.[0]?.code).toBe("404640003");
      expect(rows[0].timing?.repeat?.boundsDuration).toMatchObject({ value: 3, code: "d" });
    }
  });
  it("the second independently quantified course retains its own clock and finish", () => {
    const p = parseSig(th + " x3d. กิน 2 เม็ด ก่อนนอน x4d.");
    for (const rows of [p.fhir, toFhirR5Dosages(fresh(p.fhirNext))]) {
      expect(rows.map(r => r.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
      expect(rows.map(r => r.timing?.repeat?.boundsDuration?.value)).toEqual([3, 4]);
      expect(rows.map(r => r.timing?.repeat?.when)).toEqual([["PCM", "PCV"], ["HS"]]);
    }
    for (const dose of views(p)) expect(calculateTotalUnits({ ...q, dosage: dose }).totalUnits).toBe(14);
  });
});
