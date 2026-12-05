import { describe, expect, it } from "vitest";
import { parseSig, formatSig, importCanonicalCourse, toFhirR5Dosages,
  nextDueDoses, calculateTotalUnits, RouteCode } from "../src/index";

const sources = ["Apply 1 g to the left knee at 08:00 for 3 days. Do not cover the area until the gel dries.", "ทายา 1 กรัม ที่เข่าซ้าย เวลา 08:00 นาน 3 วัน ห้ามปิดคลุมบริเวณนั้นจนกว่าเจลจะแห้ง"];
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };

describe("registered input anatomy in bilingual topical directions", () => {
  it.each(sources)("preserves the selected left knee, dose and course: %s", source => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect.soft(members[0].target?.coding?.[0].code).toBe("82169009");
      expect.soft(members[0].target?.text).toBe(source.startsWith("Apply") ? "left knee" : "เข่าซ้าย");
      expect.soft(members[0].route?.coding?.[0].code).toBe(RouteCode["Topical route"]);
      expect.soft(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect.soft(members[0].schedule?.recurrence?.courseLength?.value).toBe(3);
      expect.soft(nextDueDoses(input, { ...query, limit: 10 })).toEqual([
        "2026-01-05T08:00:00+00:00", "2026-01-06T08:00:00+00:00", "2026-01-07T08:00:00+00:00"
      ]);
      expect.soft(calculateTotalUnits({ ...query, dosage: input, durationValue: 5, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "g" });
      for (const style of ["short", "long"] as const) {
        expect.soft(formatSig(input, style, { locale: "en", realizationMode: "normalized" })).toContain("left knee");
        expect.soft(formatSig(input, style, { locale: "th", realizationMode: "normalized" })).toContain("เข่าซ้าย");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
