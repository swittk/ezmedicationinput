import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const guarded = " if vomiting more than 3 times a day";
const once = "Take 1 tablet now, repeat ";
function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

it.each([
  [once + "Koryl 2 tablets" + guarded, "Koryl 2 tablets"],
  [once + "2 tablets of Koryl" + guarded, "2 tablets of Koryl"],
  [once + "2 mL of Koryl" + guarded, "2 mL of Koryl"],
  [once + "Koryl 2 tablets if pain persists", "Koryl 2 tablets"],
  ["กิน 1 เม็ดทันที, กินซ้ำ โคริล 2 เม็ด ถ้าอาเจียนมากกว่า 3 ครั้งต่อวัน", "โคริล 2 เม็ด"]
])("retains the unresolved measured Object under its own predicate in %s", (source, text) => {
  for (const input of views(source)) {
    const original = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: AdviceArgumentRole.Object, text }]);
    expect(row.additionalInstructions ?? []).toHaveLength(0);
    expect(row.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(input)).toBe(original);
  }
});

it("keeps an explicitly repeated noun at a different source position", () => {
  for (const input of views(once + "2 tablets of Koryl" + guarded + "; Koryl.")) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.additionalInstructions?.map(i => i.text)).toEqual(["Koryl"]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase().split("koryl")).toHaveLength(3);
  }
});

it("leaves a counted procedure intact without acquiring an extra medication amount", () => {
  for (const input of views(once + "2 blood tests" + guarded)) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: AdviceArgumentRole.Object, text: "2 blood tests" }]);
    expect(row.additionalInstructions ?? []).toHaveLength(0);
    expect(row.unresolvedFollowUpDose).toBeUndefined();
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
  }
});

it("honors a caller's object-only verb even with a medication unit", () => {
  const options: ParseOptions = { instructionActionMap: { retake: { code: "retry", display: "Retake",
    semanticClass: "repeat", procedural: true, realizer: "relation-duration", acceptsAmount: false } } };
  const saved = structuredClone(options);
  for (const input of views("Take 1 tablet now, retake 2 tablets of Koryl" + guarded, options)) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: AdviceArgumentRole.Object, text: "2 tablets of Koryl" }]);
    expect(row.unresolvedFollowUpDose).toBeUndefined();
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
  }
  expect(options).toEqual(saved);
});
