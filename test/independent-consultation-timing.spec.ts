import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

describe("independent consultation timing", () => {
  it("keeps the earlier application twice daily when consultation follows breakfast", () => {
    const source = "Apply a thin layer to the perineal wound twice daily. After breakfast, consult a doctor.";
    const parsed = parseSig(source);
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(value)), before = structuredClone(input);
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(members[0].schedule?.recurrence?.anchors ?? []).toHaveLength(0);
      expect(nextDueDoses(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        limit: 4, frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
      })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/twice daily[^.]*\.\s*after breakfast,?\s*consult a doctor/i);
      expect(input).toStrictEqual(before);
    }
  });
});
