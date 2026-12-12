import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, hasUntranslatedText, importCanonicalCourse, projectCanonicalCourse,
  type CanonicalInstructionGraph, type FhirDosage
} from "../src";

function checkWarning(predicate: string, time: string | undefined, translated: string, needsReview: boolean) {
  const sourceText = "Do not drive if " + predicate + (time ? " after " + time : "");
  const graph: CanonicalInstructionGraph = {
    sourceText, sourceLocale: "en",
    actions: [{
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "drive", display: "Drive", semanticClass: "activity", i18n: { th: "ขับรถ" } },
      sourceText: "Do not drive", span: { start: 0, end: 12 },
      args: [{ role: AdviceArgumentRole.Condition, text: "dizzy", relation: AdviceRelation.If,
        i18n: { th: translated } }]
    }],
    relations: [{
      kind: AdviceRelation.If, toActionIndex: 0, text: "if " + predicate, span: { start: 13, end: 16 + predicate.length },
      condition: { role: AdviceArgumentRole.Condition, text: "dizzy" },
      ...(time ? { conditionTiming: { role: AdviceArgumentRole.Time, relation: AdviceRelation.After,
        text: time, normalized: "CM", span: { start: sourceText.length - time.length, end: sourceText.length } } } : {})
    }]
  };
  const supplied: FhirDosage[] = [{
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    extension: [buildInstructionGraphExtension(graph)!]
  }];
  const native = importCanonicalCourse(supplied);
  for (const input of [native, supplied, projectCanonicalCourse(native).fhirNext]) {
    const admin = importCanonicalCourse(input).stages[0].administrations[0];
    expect(admin.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(admin.schedule?.recurrence).toMatchObject({ frequency: 1, clocks: ["08:00:00"] });
    const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(text).toContain("ห้ามขับรถ");
    if (!needsReview) {
      expect(text).toContain("ห้ามขับรถถ้า" + translated);
      expect(text.match(/เวียนศีรษะ/gu)).toHaveLength(1);
      if (time) expect(text.match(/หลังอาหารเช้า/gu)).toHaveLength(1);
    }
    expect(hasUntranslatedText(input, "th")).toBe(needsReview);
  }
}

describe("inline warning translation coverage", () => {
  it("keeps a code-only dizziness trigger on the negative instruction", () => {
    const graph: CanonicalInstructionGraph = {
      sourceText: "", sourceLocale: "en", relations: [],
      actions: [{
        predicate: { lemma: "drive", semanticClass: "activity", display: "Drive" },
        polarity: AdvicePolarity.Negate, force: AdviceForce.Instruction, span: { start: 0, end: 0 }, sourceText: "",
        args: [{ role: AdviceArgumentRole.Condition, text: "", relation: AdviceRelation.If,
          coding: { system: "http://snomed.info/sct", code: "404640003" } }]
      }]
    };
    const dose: FhirDosage = {
      extension: [buildInstructionGraphExtension(graph)!], doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
    };
    const projected = projectCanonicalCourse(importCanonicalCourse(dose));
    for (const input of [dose, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Use 1 tablet. Do not drive if dizziness.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe("ใช้ครั้งละ 1 เม็ด. ห้ามขับรถถ้าเวียนศีรษะ.");
    }
  });

  it("accepts the standing qualification on the matching negated driving trigger", () => {
    checkWarning("dizzy", undefined, "เวียนศีรษะขณะยืน", false);
  });

  it("covers a separate translated meal anchor once with the same trigger", () => {
    checkWarning("dizzy", "breakfast", "เวียนศีรษะ", false);
    checkWarning("dizzy", "breakfast", "เวียนศีรษะหลังอาหารเช้า", false);
  });

  it("flags a partial trigger or an independently qualified meal", () => {
    checkWarning("dizzy while standing", undefined, "เวียนศีรษะ", true);
    checkWarning("dizzy", "breakfast on dialysis days", "เวียนศีรษะ", true);
  });
});
