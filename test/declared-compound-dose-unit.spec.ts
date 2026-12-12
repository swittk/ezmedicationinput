import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const options = { locale: "th", unitMap: {
  "แคปพิเศษ": "cap", "แคปพิเศษมาก": "tab", "ซีซีพิเศษ": "mL", "ช้อนยาพิเศษ": "tsp"
} } as const;
const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z",
  timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

describe("registered units spanning adjacent words", () => {
  it("keeps each authored quantity with its clock and counts the same capsules across imports", () => {
    const source = "กิน 1 แคปพิเศษ เวลา 08:30 และ 2 แคปพิเศษ เวลา 20:30";
    const p = parseSig(source, options);
    for (const view of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const detached = structuredClone(view);
      expect(importCanonicalCourse(detached).instruction).toBe(source);
      expect(nextDueDosesDetailed(detached, query).map(d => [
        d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.value
      ])).toEqual([["08:30", 1], ["20:30", 2]]);
      expect(calculateTotalUnits({ dosage: detached, ...query })).toMatchObject({ totalUnits: 3, unit: "cap" });
    }
  });

  it("uses the same registered spelling after an attached numeral", () => {
    const source = "กิน 1แคปพิเศษ เวลา 08:30 และ 2แคปพิเศษ เวลา 20:30";
    const p = parseSig(source, options);
    for (const view of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const detached = structuredClone(view);
      expect(importCanonicalCourse(detached).instruction).toBe(source);
      expect(nextDueDosesDetailed(detached, query).map(d => [
        d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.value
      ])).toEqual([["08:30", 1], ["20:30", 2]]);
      expect(calculateTotalUnits({ dosage: detached, ...query })).toMatchObject({ totalUnits: 3, unit: "cap" });
    }
    const meal = parseSig("กิน 1แคปพิเศษหลังอาหาร", options);
    expect(meal.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "cap" });
    expect(meal.longText).toContain("หลังอาหาร");
    for (const source of ["กิน 1แคป พิเศษ", "กิน 1/0แคปพิเศษ", "กิน 1ไม่รู้จัก"]) {
      expect(parseSig(source, options).fhir[0].doseAndRate?.[0].doseQuantity).toBeUndefined();
    }
  });

  it("selects the full spelling and leaves following timing words to their owner", () => {
    const p = parseSig("กิน 1 แคปพิเศษมาก เช้าเย็น", options);
    expect(p.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    const v = parseSig("กิน 1 ซีซีพิเศษหลังอาหาร", options);
    expect(v.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "mL" });
    expect(v.longText).toContain("หลังอาหาร");
  });

  it("requires the registered surface without a gap and retains household unit policy", () => {
    for (const source of ["กิน 1 แคป พิเศษ วันละ 2 ครั้ง", "กิน 1 แคป,พิเศษ วันละ 2 ครั้ง"]) {
      expect(parseSig(source, options).fhir[0].doseAndRate?.[0].doseQuantity).toBeUndefined();
    }
    const p = parseSig("กิน 1 แคปพิเศษ วันละ 2 ครั้ง", { locale: "th" });
    expect(p.fhir[0].doseAndRate?.[0].doseQuantity).toBeUndefined();
    const restricted = parseSig("กิน 1 ช้อนยาพิเศษ เช้าเย็น", { ...options, allowHouseholdVolumeUnits: false });
    expect(restricted.fhir[0].doseAndRate?.[0].doseQuantity?.unit).not.toBe("tsp");
  });
});
