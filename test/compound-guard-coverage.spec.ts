import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, hasUntranslatedText, importCanonicalCourse,
  projectCanonicalCourse, setDosageCondition, type CanonicalInstructionGraph, type FhirDosage
} from "../src";

function supplied(operator: "any" | "all", connector: string, detail: string, ranges: boolean, thai = false) {
  const left = thai ? "เวียนศีรษะ" : "dizziness", right = thai ? "คลื่นไส้" : "nausea";
  const body = left + detail + connector + right, prefix = thai ? "ถ้า" : "If ";
  const relation = prefix + body + (thai ? "" : ","), action = thai ? "งดยา" : "skip";
  const sourceText = relation + " " + action;
  const operands = [left, right].map((text, index) => {
    const start = sourceText.indexOf(text);
    return {
      role: AdviceArgumentRole.Condition, text,
      coding: { system: "http://snomed.info/sct", code: index ? "422587007" : "404640003",
        display: index ? "Nausea" : "Dizziness" },
      i18n: index ? { en: "nausea", th: "คลื่นไส้" } : { en: "dizziness", th: "เวียนศีรษะ" },
      ...(ranges ? { span: { start, end: start + text.length } } : {})
    };
  });
  const graph: CanonicalInstructionGraph = {
    sourceText, sourceLocale: thai ? "th" : "en",
    actions: [{
      force: AdviceForce.Instruction, polarity: AdvicePolarity.Affirm,
      predicate: { lemma: "withhold-administration", semanticClass: "withhold-administration",
        display: "Withhold administration", i18n: { th: "งดการให้ยา" }, realizer: "object-duration" },
      sourceText: action, span: { start: relation.length + 1, end: sourceText.length }, args: []
    }],
    relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: relation, span: { start: 0, end: relation.length },
      condition: { operator, operands, text: body, span: { start: prefix.length, end: prefix.length + body.length } } }]
  };
  const row: FhirDosage = {
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } },
    extension: [buildInstructionGraphExtension(graph)!]
  };
  setDosageCondition(row, { kind: "not", condition: { kind: operator, conditions: operands.map(operand => ({
    kind: "state" as const, expected: true, text: operand.text, name: operand.text, finding: operand.coding
  })) } });
  const course = importCanonicalCourse([row]), projected = projectCanonicalCourse(course);
  return { body, forms: [row, [row], course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)] };
}

it("keeps the complete qualified withholding condition when only the Boolean label contains the qualifier", () => {
  for (const operator of ["any", "all"] as const) for (const ranges of [true, false]) {
    const { body, forms } = supplied(operator, operator === "any" ? " or " : " and ", " while standing", ranges);
    for (const input of forms) {
      const before = structuredClone(input);
      const entry = importCanonicalCourse(input).stages[0].administrations[0];
      expect(entry.predicate).toMatchObject({ kind: "not", condition: { kind: operator, conditions: [
        { name: "dizziness", expected: true }, { name: "nausea", expected: true }
      ] } });
      expect(entry.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      for (const locale of ["en", "th"]) {
        const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(label).toContain(body);
        expect(label.match(/while standing/g)).toHaveLength(1);
      }
      expect(hasUntranslatedText(input, "th")).toBe(true);
      expect(input).toStrictEqual(before);
    }
  }
});

it("shares a complete matching trigger once and retains independent wording on a different connective", () => {
  for (const ranges of [false, true]) {
    for (const input of supplied("any", " or ", "", ranges).forms) {
      const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(label.match(/dizziness or nausea/gu)).toHaveLength(1);
      expect(label).not.toMatch(/withhold/iu);
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
    for (const input of supplied("any", " and ", "", ranges).forms) {
      const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(label).toContain("dizziness or nausea");
      expect(label).toContain("dizziness and nausea");
    }
  }
});

it("preserves a Thai posture qualifier outside the coded observations", () => {
  const { body, forms } = supplied("any", "หรือ", "ขณะยืน", true, true);
  for (const input of forms) {
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(body);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(body);
    expect(hasUntranslatedText(input, "en")).toBe(true);
  }
});
