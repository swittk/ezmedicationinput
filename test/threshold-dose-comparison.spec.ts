import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, parseSig
} from "../src";

it.each([
  ["เกิน", "gt"], ["ไม่เกิน", "le"], ["ไม่ เกิน", "le"]
])("separates the threshold in ความดันตัวบน%s from the two tablets", (operator, comparison) => {
  const parsed = parseSig("ถ้าความดันตัวบน" + operator + " 160 ให้กิน 2 เม็ดก่อนนอน", { locale: "th" });
  for (const rows of [parsed.fhir, (parsed.fhirNext.step ?? []).flatMap(step => step.component ?? [])]) {
    expect(rows).toHaveLength(1);
    expect(rows[0].doseAndRate).toMatchObject([{ doseQuantity: { value: 2, unit: "tab" } }]);
    expect(rows[0].condition).toMatchObject([{ operation: comparison, valueQuantity: { value: 160 } }]);
  }
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const [member] = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: comparison, value: 160 });
    expect([159, 160, 161].map(sbp => evaluateMedicationCondition(member.predicate!, { sbp })))
      .toEqual(comparison === "gt" ? [false, false, true] : [true, true, false]);
  }
});

it("keeps two independent comparisons on their own doses and bounds only the morning course", () => {
  const parsed = parseSig("ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 1 เม็ดทุกเช้า 7 วัน; " +
    "ถ้าความดันตัวบนเกิน 160 ให้กิน 2 เม็ดก่อนนอน", { locale: "th" });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(members.map(m => m.predicate)).toMatchObject([
      { name: "ชีพจร", operation: "lt", value: 60 }, { name: "sbp", operation: "gt", value: 160 }
    ]);
    for (const [pulse, sbp, totalUnits] of [[59, 160, 7], [60, 161, 20], [59, 161, 27], [60, 160, 0]]) {
      const total = calculateTotalUnits({
        dosage: input, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
        durationUnit: FhirPeriodUnit.Day, durationValue: 10,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { sbp, "ชีพจร": pulse })
      });
      expect(total.totalUnits).toBe(totalUnits);
    }
  }
});
