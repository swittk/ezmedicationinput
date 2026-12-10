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
  it.each(["unless", "if"] as const)("keeps the measured procedure's selected %s polarity", lead => {
    const source = "Gargle 10 mL BID for 30 seconds " + lead + " pain";
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({
        frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day
      });
      expect(Boolean(members[0].asNeeded)).toBe(lead === "if");
      if (lead === "if") {
        expect(members[0].syntax?.prn?.reason?.coding)
          .toMatchObject({ system: "http://snomed.info/sct", code: "22253000" });
        expect(preview(input, "en")).toMatch(/\bpain\b/iu);
        expect(preview(input, "th")).toMatch(/ปวด|pain/iu);
      }
      if (lead === "unless") {
        expect(members[0].predicate).toMatchObject({
          kind: "not", condition: {
            kind: "state", name: "pain", expected: true, text: "pain",
            finding: { system: "http://snomed.info/sct", code: "22253000", display: "Pain" }
          }
        });
        expect(preview(input, "en")).toBe("Gargle 10 mL for 30 seconds twice daily unless painful.");
        expect(preview(input, "th")).toBe("กลั้วคอ 10 มิลลิลิตร นาน 30 วินาที วันละ 2 ครั้ง เว้นแต่ ปวด.");
        expect(hasUntranslatedText(input, "th")).toBe(false);
        for (const pain of [false, true]) {
          const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { pain }) };
          expect(nextDueDoses(input, options)).toEqual(pain ? [] : [
            "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: pain ? 0 : 40, unit: "mL", quantityKind: "scheduled" });
        }
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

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

  it.each([
    { tail: "in the evening after 8 PM", scheduled: "every evening at 8 PM", withheld: false },
    { tail: "in the evening at 8 PM", scheduled: "every evening at 8 PM", withheld: true },
    { tail: "after dinner", scheduled: "after dinner", withheld: true }
  ])("keeps $tail at its actual medication-target scope", ({ tail, scheduled, withheld }) => {
    const source = "Take 1 tablet " + scheduled + ". If dizzy, do not take it " + tail;
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of views(parsed.meta.canonical.course!)) {
      const before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(Boolean(member.predicate)).toBe(withheld);
      if (withheld) expect(member.predicate).toMatchObject({
        kind: "not", condition: { kind: "state", finding: { code: "404640003" } }
      });
      if (tail === "in the evening after 8 PM") {
        expect(member.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
        expect(preview(input, "en")).toMatch(/do not take it[^.]*after (?:8 PM|20:00)/iu);
        const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy: true }) };
        expect(nextDueDoses(input, options)).toEqual([
          "2027-01-01T20:00:00+00:00", "2027-01-02T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});
