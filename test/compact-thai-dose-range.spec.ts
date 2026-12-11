import { describe, it, expect } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig } from "../src";

describe("Thai post-unit half on a compact medication range", () => {
  function check(source: string, high: number, totalUnits: number, locale: "en" | "th" = "th") {
    const parsed = parseSig(source, { locale });
    const original = JSON.stringify(parsed);
    const fresh = <T>(x: T): T => JSON.parse(JSON.stringify(x));
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ range: {
        low: { value: 1, unit: "tab" }, high: { value: high, unit: "tab" }
      } }]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("1 to " + high + " tablets");
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2027-01-04T00:00:00Z",
        from: "2027-01-04T00:00:00Z", timeZone: "UTC", durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
    return parsed;
  }

  it("uses the upper endpoint for a half after the shared tablet unit", () => {
    check("กิน 1-2 เม็ดครึ่ง วันละครั้ง", 2.5, 5);
    check("กิน 1-2 เม็ดครึ่งวันละครั้ง", 2.5, 5);
    check("กิน 1-2 เม็ดครึ่งทุก 6 ชั่วโมง", 2.5, 20);
  });

  it("agrees with explicit Thai endpoints and the English mixed range", () => {
    check("กิน 1 ถึง 2 เม็ดครึ่ง วันละครั้ง", 2.5, 5);
    check("กิน ๑-๒ เม็ดครึ่ง วันละครั้ง", 2.5, 5);
    check("Take 1-2 1/2 tablets daily", 2.5, 5, "en");
  });

  it("keeps a following half hour on the meal offset", () => {
    for (const source of ["กิน 1-2 เม็ด ครึ่งชั่วโมงก่อนอาหาร วันละ 2 ครั้ง",
      "กิน 1-2 เม็ดครึ่งชั่วโมงก่อนอาหาร วันละ 2 ครั้ง"]) {
      const parsed = check(source, 2, 8);
      expect(parsed.fhir[0].timing?.repeat).toMatchObject({ frequency: 2, offset: 30, when: ["AC"] });
    }
  });
});
