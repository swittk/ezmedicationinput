import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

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

  it("keeps the finite consultation's Before-use qualifier and any guard off an independent measured dose", () => {
    const wires = (p: ReturnType<typeof parseSig>) => [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)];
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
      timeZone: "UTC", durationValue: 2, durationUnit: "d" as const, limit: 2 };
    for (const [source, guard, doses, relation = "before", conceptId = "use"] of [
      ["Consult your doctor before use.", false, 0],
      ["Consult your doctor before taking the medication.", false, 0, "before", "medication-administration"],
      ["Take 1 tablet at bedtime. Consult your doctor before taking the medication.", false, 2, "before", "medication-administration"],
      ["Consult your doctor after taking medicine. Take 1 tablet at bedtime.", false, 2, "after", "medication-administration"],
      ["Consult your doctor before use. Take 1 tablet every morning.", false, 2],
      ["Take 1 tablet every morning. Consult doctor before use.", false, 2],
      ["Take 1 tablet orally once daily at bedtime. หากตั้งครรภ์หรือสงสัยว่าตั้งครรภ์ ให้ปรึกษาแพทย์ก่อนใช้ยา.", true, 2]
    ] as const) {
      const first = parseSig(source), readings = [first];
      for (const locale of ["en", "th"] as const) {
        const labels = new Set(wires(first).map(wire => formatSig(structuredClone(wire), "long", { locale, realizationMode: "normalized" })));
        for (const text of labels) readings.push(parseSig(text, { locale }));
      }
      for (const parsed of readings) for (const value of wires(parsed)) {
        const dosage = structuredClone(value), rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        let found = false;
        for (const row of rows) {
          if (row.amounts?.length) expect(row.schedule?.recurrence?.activityTiming ?? []).toEqual([]);
          const graph = row.syntax?.instructionGraph;
          const index = graph?.actions.findIndex(action => action.predicate.lemma === "consult") ?? -1;
          if (index < 0 || !graph) continue;
          found = true;
          if (source.includes("your doctor")) expect(graph.actions[index].args).toContainEqual(
            expect.objectContaining({ role: "object", coding: expect.objectContaining({ code: "158965000" }) }));
          expect(graph.actions[index].args).toContainEqual(expect.objectContaining({ role: "activity", relation, conceptId }));
          expect(graph.relations?.some(relation => relation.kind === "if" && relation.toActionIndex === index) ?? false).toBe(guard);
        }
        expect(found).toBe(true);
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(doses);
        const due = nextDueDoses(dosage, query);
        expect(due).toHaveLength(doses);
        if (source.includes("at bedtime")) expect(due.every(iso => iso.slice(11, 16) === "22:00")).toBe(true);
      }
    }
  });
});
