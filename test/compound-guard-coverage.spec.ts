import { expectLocalGuardedStopRoundtrip } from "./helpers/scoped-stop-public";
import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, hasUntranslatedText, importCanonicalCourse, parseSig, toFhirR5Dosages,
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

it.each([
  ["Do not take if needed or if dizzy", "do not take if needed or if dizzy", "ห้ามรับประทานถ้าจำเป็น หรือ เวียนศีรษะ"],
  ["Hold dose if dizzy and if fever", "hold medication dose if dizzy and if fever", "งดการให้ยาถ้าเวียนศีรษะ และ มีไข้"],
  ["Repeat if dizzy or if fever persists", "repeat if dizzy or if fever persists", "ทำซ้ำถ้าเวียนศีรษะ หรือ ยังมีไข้"],
  ["Stop if dizzy or if Zorbix", "stop if dizzy or if zorbix", "หยุดใช้ถ้าเวียนศีรษะ หรือ ซอร์บิกซ์"]
])("translates the full marked group while keeping the selected action in %s", (instruction, english, expected) => {
  const p = parseSig("Take 1 tablet daily. " + instruction + ".", { locale: "en",
    instructionConceptMap: { Zorbix: { code: "vendor-state", display: "Zorbix", role: AdviceArgumentRole.Condition,
      i18n: { th: "ซอร์บิกซ์" } } } });
  for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const input = structuredClone(view);
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(th.split(expected)).toHaveLength(2);
    expect(hasUntranslatedText(input, "th")).toBe(false);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
      .toContain(english);
    expect(input).toEqual(view);
  }
});

it("recognizes a repeated Thai marker without a space", () => {
  const p = parseSig("กิน 1 เม็ดทุกเช้า หยุดยาถ้าเวียนศีรษะหรือถ้ามีไข้", { locale: "th" });
  expectLocalGuardedStopRoundtrip(p, "dizziness-or-fever");
  const explicit = parseSig("กิน 1 เม็ดทุกเช้า จากนั้นหยุดยาถ้าเวียนศีรษะหรือถ้ามีไข้", { locale: "th" });
  expectLocalGuardedStopRoundtrip(explicit, "dizziness-or-fever", true);
});

it("keeps an unknown marked operand visible and flagged", () => {
  const p = parseSig("Take 1 tablet daily. Stop if dizzy or if blorg.");
  for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toContain("blorg");
    expect(hasUntranslatedText(view, "th")).toBe(true);
  }
});

it.each([" or unless ", " or only if ", " and if ", " or if severe ", " orif "])(
  "preserves unaccounted wording or a different connector in %s", connector => {
    const { body, forms } = supplied("any", connector, "", true);
    for (const input of forms) {
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(body);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });
