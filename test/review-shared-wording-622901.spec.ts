import { describe, expect, it } from "vitest";
import * as a from "../src/index";
import raw from "./fixtures/shared-wording-622901.json";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const packet = raw as unknown as {
  clockQuery: { orderedAt: string; from: string; timeZone: string; limit: number };
  conditionQuery: { orderedAt: string; from: string; timeZone: string; limit: number };
  clocks: Array<{ id: string; title: string; r5: a.FhirDosage[]; r6: a.FhirR6DosageInstruction;
    expected: { exact: Record<"en" | "th", string>; time: Partial<a.AdviceArgument>; due: string[]; detailed: unknown[] } }>;
  conditions: Array<{ id: string; locale: string; worseningHook: boolean; measurementHook: boolean;
    clauseLocalization: boolean; expected: string; graph: a.CanonicalInstructionGraph }>;
};
const doseRow = (graph: a.CanonicalInstructionGraph): a.FhirDosage => ({
  timing: { repeat: { frequency: 1, period: 1, periodUnit: a.FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
  doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  extension: [a.buildInstructionGraphExtension(graph)!]
});
function conditionViews(input: a.FhirDosage[]) {
  const native = a.importCanonicalCourse(input), projection = a.projectCanonicalCourse(native);
  return [native, fresh(a.toFhirR5Dosages(projection.fhirNext)), fresh(projection.fhirNext)];
}

// Exact corrected 032 supplied-wire fixtures; new 033 coverage, not historical restoration credit.
describe("FULL622901 complete selected wording and audit obligations", () => {
  for (const fixture of packet.clocks) it(fixture.title, () => {
    const frozen = structuredClone(fixture);
    for (const input of [a.importCanonicalCourse(fresh(fixture.r5)), fresh(fixture.r5), fresh(fixture.r6)]) {
      const inputBefore = structuredClone(input);
      const course = a.importCanonicalCourse(input), courseBefore = structuredClone(course);
      const member = course.stages[0].administrations[0], expected = fixture.expected;
      a.projectCanonicalCourse(course);
      for (const locale of ["en", "th"] as const) {
        const options = { locale, realizationMode: "normalized" as const }, optionsBefore = structuredClone(options);
        expect(a.formatSig(input, "long", options)).toBe(expected.exact[locale]);
        expect(options).toStrictEqual(optionsBefore);
      }
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject({
        role: a.AdviceArgumentRole.Time, ...expected.time
      });
      expect(a.nextDueDoses(input, packet.clockQuery)).toEqual(expected.due);
      expect(a.nextDueDosesDetailed(input, packet.clockQuery)).toEqual(expected.detailed);
      expect(() => a.calculateTotalUnits({ dosage: input, ...packet.clockQuery,
        durationValue: 7, durationUnit: a.FhirPeriodUnit.Day })).toThrow();
      expect(input).toStrictEqual(inputBefore);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(fixture).toStrictEqual(frozen);
  });
});

function checkCondition(fixture: typeof packet.conditions[number]) {
  const english = a.getInstructionActionLocaleAdapter("en");
  const provider = { ...english, locale: fixture.locale };
  if (!fixture.worseningHook) delete provider.renderConditionWorsening;
  if (!fixture.measurementHook) delete provider.renderConditionMeasurement;
  a.registerInstructionActionLocaleAdapter(provider);
  a.registerSigLocalization({ locale: fixture.locale });
  expect(a.resolveSigLocalization(fixture.locale)?.locale).toBe(fixture.locale);
  expect(typeof a.getInstructionActionLocaleAdapter(fixture.locale).renderConditionWorsening === "function")
    .toBe(fixture.worseningHook);
  expect(typeof a.getInstructionActionLocaleAdapter(fixture.locale).renderConditionMeasurement === "function")
    .toBe(fixture.measurementHook);
  const input = [doseRow(fixture.graph)], original = structuredClone(input);
  for (const value of conditionViews(input)) {
    const before = structuredClone(value);
    const graph = a.importCanonicalCourse(value).stages[0].administrations[0].syntax!.instructionGraph!;
    expect(graph.relations).toHaveLength(1);
    expect(graph.relations![0].kind).toBe(a.AdviceRelation.If);
    expect(graph.relations![0].condition).toMatchObject(fixture.graph.relations![0].condition!);
    const text = a.formatSig(value, "long", { locale: fixture.locale, realizationMode: "normalized" });
    expect(text.toLowerCase()).toContain("contact the clinic");
    if (fixture.id === "measurement-hook")
      expect(text).toMatch(/\bif\s+SBP\s*<\s*(?<![\d.])90(?!\d|\.\d)\s*mmHg\b/iu);
    else if (fixture.id === "measurement-missing-hook") {
      expect(graph.relations![0]).toMatchObject({
        toActionIndex: 0, condition: {
          text: "Low blood pressure",
          measurement: { name: "sbp", operation: "lt", value: 90, unit: "mmHg", text: "SBP below 90 mmHg" }
        }
      });
      expect(text).toBe("Use 1 tablet once daily at 8:00 am. Contact the clinic if Low blood pressure (SBP < 90 mmHg).");
    } else expect(text.toLowerCase()).toContain(fixture.expected);
    expect(a.nextDueDoses(value, packet.conditionQuery))
      .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
    expect(a.calculateTotalUnits({ dosage: value, ...packet.conditionQuery,
      durationValue: 2, durationUnit: a.FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
    expect(value).toStrictEqual(before);
  }
  expect(input).toStrictEqual(original);
}
describe("FULL622901 registered clause locale worsening companions", () => {
  for (const fixture of packet.conditions.filter(value => value.id.startsWith("registered-")))
    it("retains the trigger through " + fixture.id, () => checkCondition(fixture));
});
describe("FULL622901 registered condition hook fallbacks", () => {
  for (const fixture of packet.conditions.filter(value => value.id.startsWith("measurement-")))
    it("preserves the selected condition with " + fixture.id, () => checkCondition(fixture));
});
