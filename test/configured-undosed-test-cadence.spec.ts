import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages,
  type ParseOptions
} from "../src";

const test = { code: "retry", display: "Retake", semanticClass: "test", procedural: true,
  realizer: "relation-duration" as const, definesDose: false };
const query = { orderedAt: "2026-10-21T01:00:00Z", from: "2026-10-21T01:00:00Z", timeZone: "UTC",
  durationValue: 1, durationUnit: FhirPeriodUnit.Day };
function views(source: string, options: ParseOptions) {
  const parsed = parseSig(source, options);
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))];
}

describe("configured non-medication test with an independently authored cadence", () => {
  it.each([
    ["Take 1 tablet at 08:00, PRN retake every 6 hours", "retake", "every 6 hours", 1, "tab", ["08:00", "08:00"]],
    ["Take 1 tablet now, PRN retake every 6 hours", "retake", "every 6 hours", 1, "tab", ["01:00"]],
    ["Take 1 tablet at 08:00 then PRN retake every 6 hours", "retake", "every 6 hours", 1, "tab", ["08:00", "08:00"]],
    ["Take 2 capsules at 22:00, PRN retake every 12 hours.", "retake", "every 12 hours", 2, "cap", ["22:00", "22:00"]],
    ["กิน 1 เม็ด เวลา 08:00, ถ้าจำเป็นตรวจซ้ำทุก 6 ชั่วโมง", "ตรวจซ้ำ", "ทุก 6 ชั่วโมง", 1, "tab", ["08:00", "08:00"]]
  ] as const)("keeps the medication and the test's separate condition and cadence for %s", (source, alias, time, value, unit, clocks) => {
    for (const dosage of views(source, { instructionActionMap: { [alias]: test } })) {
      const course = importCanonicalCourse(dosage);
      const members = course.stages.flatMap(stage => stage.administrations);
      const prescribed = members.filter(member => member.amounts?.some(amount => amount.quantity));
      expect(prescribed.map(member => member.amounts?.[0]?.quantity)).toMatchObject([{ value, unit }]);
      expect(prescribed[0].asNeeded).not.toBe(true);
      expect(prescribed[0].unresolvedFollowUpDose).not.toBe(true);
      const graphs = members.flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []);
      const graph = graphs.find(candidate => candidate.actions.some(action => action.predicate.lemma === "retry"));
      const index = graph?.actions.findIndex(action => action.predicate.lemma === "retry");
      expect(index).toBeGreaterThanOrEqual(0);
      expect(graph?.actions[index!]).toMatchObject({
        predicate: { lemma: "retry", semanticClass: "test" }, args: [{ role: "time", text: time }]
      });
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: index }));
      const due = nextDueDosesDetailed(dosage, { ...query, limit: 2 })
        .filter(dose => dose.administration.amounts?.some(amount => amount.quantity));
      expect(due.map(dose => dose.time.slice(11, 16))).toEqual(clocks);
      expect(due.every(dose => !dose.asNeeded)).toBe(true);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: value, unit, quantityKind: "scheduled" });
    }
  });

  it.each([
    ["Take 1 tablet now then retake after 2 hours if Zorbix flares", "retake", "Zorbix flares", ["01:00"], false],
    ["Take 1 tablet at 08:00 then retake after 2 hours if dizzy", "retake", "dizzy", ["08:00", "08:00", "08:00"], true],
    ["กิน 1 เม็ด ทันที แล้วตรวจซ้ำหลัง 2 ชั่วโมงถ้าเวียนศีรษะ", "ตรวจซ้ำ", "เวียนศีรษะ", ["01:00"], true]
  ] as const)("keeps a postfix predicate on the separate elapsed test in %s", (source, alias, reason, clocks, coded) => {
    for (const dosage of views(source, { instructionActionMap: { [alias]: test } })) {
      const course = importCanonicalCourse(dosage);
      const members = course.stages.flatMap(stage => stage.administrations);
      const prescribed = members.filter(member => member.amounts?.some(amount => amount.quantity));
      expect(prescribed.map(member => member.amounts?.[0]?.quantity)).toMatchObject([{ value: 1, unit: "tab" }]);
      expect(prescribed[0].unresolvedFollowUpDose).not.toBe(true);
      const graph = members.map(member => member.syntax?.instructionGraph)
        .find(candidate => candidate?.actions.some(action => action.predicate.lemma === "retry"));
      const index = graph?.actions.findIndex(action => action.predicate.lemma === "retry");
      expect(index).toBeGreaterThanOrEqual(0);
      expect(graph?.actions[index!]).toMatchObject({
        predicate: { lemma: "retry", semanticClass: "test" },
        args: [{ role: "duration", relation: "after", quantity: { value: 2, unit: "h" } }]
      });
      const predicate = graph?.relations?.find(relation => relation.kind === "if" && relation.toActionIndex === index)?.condition;
      expect(predicate?.text).toBe(reason);
      expect(!!predicate?.coding).toBe(coded);
      const due = nextDueDosesDetailed(dosage, { ...query, limit: 3 })
        .filter(dose => dose.administration.amounts?.some(amount => amount.quantity));
      expect(due.map(dose => dose.time.slice(11, 16))).toEqual(clocks);
      expect(due.every(dose => !dose.asNeeded)).toBe(true);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "scheduled" });
    }
  });

  it("does not erase review-only dependency when the same word denotes a medication Repeat", () => {
    for (const dosage of views("Take 1 tablet at 08:00, PRN retake every 6 hours", {
      instructionActionMap: { retake: { ...test, semanticClass: "repeat", definesDose: true } }
    })) {
      const course = importCanonicalCourse(dosage);
      expect(course.stages[0].administrations[0].unresolvedFollowUpDose).toBe(true);
      const due = nextDueDosesDetailed(dosage, { ...query, limit: 2 });
      expect(due.map(dose => dose.time.slice(11, 16))).toEqual(["08:00", "08:00"]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });
});
