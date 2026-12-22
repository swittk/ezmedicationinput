import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig
} from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 2 };

function prescriptions(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
}

describe("Material inside a temporal Activity", () => {
  it.each([
    ["After washing hands with soap and water, instill 1 drop OS BID", "left eye", "After washing hands with soap and water"],
    ["After washing hands with soap, instill 1 drop OD BID", "right eye", "After washing hands with soap"],
    ["Apply 1 drop after washing with water to right eye BID", "right eye", "after washing with water"],
    ["หยอด 1 หยด ก่อนล้างหน้าด้วยน้ำสบู่ ที่ตาซ้าย วันละ 2 ครั้ง", "left eye", "ก่อนล้างหน้าด้วยน้ำสบู่"]
  ])("keeps the target and Amount on the measured recipient in %s", (source, site, preparation) => {
    for (const input of prescriptions(source)) {
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].target?.text).toBe(site);
      expect(rows[0].route?.coding).toContainEqual(expect.objectContaining({ code: "54485002" }));
      expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "drop" } }]);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "drop" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.toLowerCase().split(preparation.toLowerCase())).toHaveLength(2);
        expect(text).not.toMatch(/take with|orally|รับประทาน/iu);
      }
    }
  });

  it("preserves the complete instruction without moving an internal site onto the gel", () => {
    const preparation = "Before cleaning wound with saline";
    for (const input of prescriptions(preparation + ", apply 2 g gel BID")) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.target).toBeUndefined();
      expect(row.amounts).toMatchObject([{ quantity: { value: 2, unit: "g" } }]);
      expect(row.syntax?.instructionGraph?.opaqueSpans).toMatchObject([
        { start: 0, end: preparation.length, text: preparation }
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 8, unit: "g" });
    }
  });

  it("keeps a local preparation distinct from a recurrence", () => {
    for (const input of prescriptions("After washing hands with soap, apply 2 g gel")) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts)
        .toMatchObject([{ quantity: { value: 2, unit: "g" } }]);
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });

  it("retains water as an accompaniment when the medication selects it directly", () => {
    for (const input of prescriptions("Take 1 tablet with water twice daily")) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(row.schedule?.recurrence?.frequency).toBe(2);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/take with water/iu);
    }
  });
});
