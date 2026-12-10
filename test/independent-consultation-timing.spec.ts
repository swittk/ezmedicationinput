import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

describe("independent consultation timing", () => {
  it("keeps the earlier application twice daily when consultation follows breakfast", () => {
    const source = "Apply a thin layer to the perineal wound twice daily. After breakfast, consult a doctor.";
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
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
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      // The consultation owns the meal relation. Normalization realizes it
      // after the action while the typed graph retains its authored position.
      const graph = members[0].syntax?.instructionGraph!;
      expect(graph.sourceText).toBe(source);
      expect(graph.primaryAdministrationSpan).toEqual({ start: 0, end: 5 });
      expect(graph.actions).toMatchObject([{
        predicate: { lemma: "consult", semanticClass: "medical_advice" },
        span: { start: 54, end: 87 }, sourceText: "After breakfast, consult a doctor",
        args: [{ role: "time", relation: "after", text: "breakfast", normalized: "CM",
          span: { start: 60, end: 69 } }]
      }]);
      expect(graph.relations).toMatchObject([{
        kind: "then", administrationSource: true, toActionIndex: 0,
        implicit: true, span: { start: 52, end: 53 }
      }]);
      expect(en).toBe("Apply a thin layer twice daily to the perineal wound. Consult a doctor after breakfast.");
      expect(th).toBe("ทาบางๆ บริเวณแผลฝีเย็บ วันละ 2 ครั้ง. ปรึกษาแพทย์หลังอาหารเช้า.");
      expect(input).toStrictEqual(before);
    }
  });
});
