import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig
} from "../src";

describe("Bounded occurrence complements", () => {
  it("keeps an exact count while the shorter course horizon clips its last start", () => {
    const parsed = parseSig("Take 1 tablet daily at 08:00 for 3 doses within 2 days");
    const original = structuredClone(parsed);
    const query = { orderedAt: "2026-12-04T00:00:00Z", from: "2026-12-04T00:00:00Z", timeZone: "UTC", limit: 4 };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const recurrence = course.stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence).toMatchObject({ count: 3, frequency: 1, period: 1, periodUnit: "d",
        clocks: ["08:00:00"], courseLength: { value: 2, comparator: "<=" } });
      expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("d");
      expect(recurrence?.occurrenceCap).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("3 doses");
      expect(en).toContain("<=2 days");
      expect(th).toContain("3 ครั้ง");
      expect(th).toContain("<=2 วัน");
      expect(nextDueDoses(input, query)).toEqual(["2026-12-04T08:00:00+00:00", "2026-12-05T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("retains the measured breakfast offset after an exact count", () => {
    const parsed = parseSig("Take 1 tablet daily for 2 doses within 30 minutes after breakfast");
    const original = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = structuredClone(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const recurrence = course.stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence).toMatchObject({ count: 2, frequency: 1, period: 1, periodUnit: "d",
        anchors: ["PCM"], offsetMax: 30 });
      expect(recurrence?.courseLength).toBeUndefined();
      expect(recurrence?.courseLengthRange).toBeUndefined();
      expect(recurrence?.offset).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("at most 30 minutes after breakfast");
      expect(th).toContain("หลังอาหารเช้าไม่เกิน 30 นาที");
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});
