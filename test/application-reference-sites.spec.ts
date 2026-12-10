import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig } from "../src";

describe("application locus and temporal preference", () => {
  it.each([
    ["ทายา 1 กรัม บริเวณเดิมทุกวัน", true, false],
    ["ทายา 1 กรัม เวลาเดิมทุกวัน", false, true],
    ["ทายา 1 กรัม บริเวณเดิม เวลาเดิมทุกวัน", true, true],
    ["Apply 1 g to the same site daily", true, false]
  ] as const)("keeps the authored references once without inventing anatomy or time in %s", (source, site, time) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const first = course.stages[0].administrations[0];
      expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(Boolean(first.target?.text)).toBe(site);
      expect(first.target?.coding?.[0]?.code).toBeUndefined();
      expect(first.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(first.schedule?.recurrence?.timeOfDay).toBeUndefined();
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(th.split("บริเวณเดิม")).toHaveLength(site ? 2 : 1);
      expect(th.split("เวลาเดิม")).toHaveLength(time ? 2 : 1);
      expect(en.split("the same time")).toHaveLength(time ? 2 : 1);
      expect(en.split("the same area")).toHaveLength(site ? 2 : 1);
    }
  });

  it.each([["เข่า", "knees"], ["ข้อศอก", "elbows"], ["ข้อเท้า", "ankles"], ["เต้านม", "breasts"]])(
    "keeps a total metric amount with the paired anatomy %s", (name, english) => {
      const parsed = parseSig("ทา 1 กรัม บริเวณ" + name + "ทั้งสองข้าง วันละ 2 ครั้ง", { locale: "th" });
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const course = importCanonicalCourse(input);
        expect(course.stages[0].administrations[0]).toMatchObject({
          target: { text: "both " + english }, doseAllocation: "total", targetCount: 2,
          amounts: [{ quantity: { value: 1, unit: "g" } }]
        });
        expect(calculateTotalUnits({ dosage: course, durationValue: 2, durationUnit: "d",
          orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" }).totalUnits).toBe(4);
      }
    });
});
