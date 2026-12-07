import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, calculateTotalUnits, evaluateMedicationCondition,
  formatSig, hasUntranslatedText, importCanonicalCourse, nextDueDoses,
  parseSig, projectCanonicalCourse, toFhirR5Dosages,
  type CanonicalCourse, type CanonicalInstructionGraph, type FhirCoding, type FhirDosage
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2 };
function views(course: CanonicalCourse) {
  const projected = projectCanonicalCourse(course);
  return [course, fresh(toFhirR5Dosages(projected.fhirNext)), fresh(projected.fhirNext)];
}
const preview = (input: Parameters<typeof formatSig>[0], locale: string) =>
  formatSig(input, "long", { locale, realizationMode: "normalized" });

describe("FULL621388 selected conditions and rendered audit ownership", () => {
  it.each([false, true])("audits actual uncoded graph condition wording, translated=%s", translated => {
    const body = "menstrual bleeding is present";
    const source = "If " + body + ", call the clinic.";
    const start = source.indexOf("call");
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      actions: [{ force: AdviceForce.Instruction,
        predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "ติดต่อ" } },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
        span: { start, end: source.length - 1 }, sourceText: "call the clinic" }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "If " + body,
        span: { start: 0, end: 3 + body.length },
        condition: { role: AdviceArgumentRole.Condition, text: body, conceptId: "menstruation-present",
          span: { start: 3, end: 3 + body.length }, ...(translated ? { i18n: { th: "มีเลือดประจำเดือน" } } : {}) }
      }] };
    const sourceDose: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [buildInstructionGraphExtension(graph)!] };
    const saved = JSON.stringify(sourceDose);
    for (const input of views(importCanonicalCourse(sourceDose))) {
      const before = JSON.stringify(input);
      expect(preview(input, "th")).toContain(translated ? "มีเลือดประจำเดือน" : body);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      expect(hasUntranslatedText(input, "en")).toBe(false);
      const retained = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.relations![0].condition!;
      expect(retained).toMatchObject({ text: body, conceptId: "menstruation-present" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(sourceDose)).toBe(saved);
  });
});
