import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, hasUntranslatedText, importCanonicalCourse,
  projectCanonicalCourse, type CanonicalInstructionGraph, type FhirDosage
} from "../src";

function checkTime(relation: AdviceRelation, text: string, normalized: string, inline: string, thai: string) {
  const sourceText = "Do not drive if dizzy " + relation + " " + text;
  const graph: CanonicalInstructionGraph = {
    sourceText, sourceLocale: "en",
    actions: [{
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "drive", display: "Drive", semanticClass: "activity", i18n: { th: "ขับรถ" } },
      sourceText: "Do not drive", span: { start: 0, end: 12 },
      args: [{ role: AdviceArgumentRole.Condition, text: "dizzy", relation: AdviceRelation.If,
        i18n: { th: inline } }]
    }],
    relations: [{
      kind: AdviceRelation.If, toActionIndex: 0, text: "if dizzy", span: { start: 13, end: 21 },
      condition: { role: AdviceArgumentRole.Condition, text: "dizzy" },
      conditionTiming: { role: AdviceArgumentRole.Time, relation, text, normalized,
        span: { start: sourceText.length - text.length, end: sourceText.length } }
    }]
  };
  const supplied: FhirDosage[] = [{
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    extension: [buildInstructionGraphExtension(graph)!]
  }];
  const native = importCanonicalCourse(supplied);
  for (const view of [native, supplied, projectCanonicalCourse(native).fhirNext]) {
    const admin = importCanonicalCourse(view).stages[0].administrations[0];
    expect(admin.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(admin.schedule?.recurrence).toMatchObject({ frequency: 1, clocks: ["08:00:00"] });
    expect(admin.syntax?.instructionGraph?.relations?.[0].conditionTiming)
      .toMatchObject({ role: AdviceArgumentRole.Time, relation, normalized, text });
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Use 1 tablet once daily at 8:00 am. " + sourceText + ".");
    expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ใช้ครั้งละ 1 เม็ด วันละครั้ง เวลา 08:00. ห้ามขับรถถ้าเวียนศีรษะ" + thai + ".");
    expect(hasUntranslatedText(view, "en")).toBe(false);
    expect(hasUntranslatedText(view, "th")).toBe(true);
  }
}

describe("independently qualified warning times", () => {
  it("keeps the dialysis restriction with breakfast including a translated inline meal", () => {
    checkTime(AdviceRelation.After, "breakfast on dialysis days", "CM", "เวียนศีรษะ", "หลังอาหารเช้า on dialysis days");
    checkTime(AdviceRelation.After, "breakfast on dialysis days", "CM", "เวียนศีรษะหลังอาหารเช้า", "หลังอาหารเช้า on dialysis days");
  });

  it("retains the separate qualification before lunch exactly once", () => {
    checkTime(AdviceRelation.Before, "lunch at home", "CD", "เวียนศีรษะก่อนอาหารกลางวัน", "ก่อนอาหารกลางวัน at home");
  });
});
