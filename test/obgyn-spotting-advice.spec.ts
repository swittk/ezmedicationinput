import { describe, expect, it } from "vitest";
import {
  formatSig, importCanonicalCourse, parseInstructionGraphExtension, parseSig,
  projectCanonicalCourse, toFhirR5Dosages
} from "../src";
import { AdviceForce, AdviceModality, AdviceRelation } from "../src/types";

const source = "Take 1 tablet orally once daily. หากมีเลือดออกกะปริดกะปรอย คลื่นไส้ หรือคัดตึงเต้านม อาจเป็นผลข้างเคียงของยา หากมีเลือดออกมากผิดปกติให้กลับมาพบแพทย์.";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("original spotting counseling", () => {
  it("keeps optional side-effect advice and heavy-bleeding review independent of the dose", () => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(clause.route?.code).toBe("26643006");
    expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(clause.prn).toBeUndefined();
    expect(clause.clinicalAdjuncts?.condition).toBeUndefined();

    const inputs = [
      parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh(parsed.fhirNext)
    ];
    for (const input of inputs) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(course.stages[0].administrations[0].predicate).toBeUndefined();
      expect(course.stages[0].administrations[0].amounts?.[0].quantity?.value).toBe(1);
      const projected = projectCanonicalCourse(course);
      const graph = parseInstructionGraphExtension(projected.fhirNext.step[0].component[0].extension);
      expect(graph?.sourceText).toBe(source);
      expect(graph?.actions).toHaveLength(2);
      expect(graph?.actions[0]).toMatchObject({
        predicate: { lemma: "be-medication-adverse-effect" },
        force: AdviceForce.Warning, modality: AdviceModality.May, args: []
      });
      expect(graph?.actions[1]).toMatchObject({
        predicate: { lemma: "return-for-medical-review" }, args: []
      });
      expect(graph?.actions[1].modality).toBeUndefined();
      expect(graph?.relations).toHaveLength(2);
      expect(graph?.relations?.[0]).toMatchObject({
        kind: AdviceRelation.If, toActionIndex: 0,
        condition: {
          operator: "any",
          operands: [
            { conceptId: "spotting-unspecified-site" },
            { coding: { system: "http://snomed.info/sct", code: "422587007" } },
            { coding: { system: "http://snomed.info/sct", code: "55222007" } }
          ]
        }
      });
      expect(graph?.relations?.[1]).toMatchObject({
        kind: AdviceRelation.If, toActionIndex: 1,
        condition: { conceptId: "abnormally-heavy-bleeding" }
      });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("Take 1 tablet orally once daily.");
      expect(en).toContain("If spotting, nausea, or breast tenderness, you may have side effects from the medication");
      expect(en).toContain("if abnormally heavy bleeding, return to see a doctor");
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("หากมีเลือดออกกะปริดกะปรอย คลื่นไส้ หรือคัดตึงเต้านมอาจเป็นผลข้างเคียงของยา");
      expect(th).toContain("หากมีเลือดออกมากผิดปกติให้กลับมาพบแพทย์");
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
