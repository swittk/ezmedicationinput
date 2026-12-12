import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse, parseSig,
  toFhirR5Dosages
} from "../src";

it.each([
  ["If pulse < 60, wait 5 minutes then take 2 tablets at bedtime", "en", "wait", "pulse"],
  ["If pulse < 60, call the doctor and take 2 tablets at bedtime", "en", "call", "pulse"],
  ["If pulse < 60, wash hands then take 2 tablets at bedtime", "en", "wash", "pulse"],
  ["ถ้าชีพจรต่ำกว่า 60 หยุดยา แล้วกิน 2 เม็ดก่อนนอน", "th", "stop", "ชีพจร"]
] as const)("selects one measured consequent in %s", (source, locale, action, variable) => {
  const result = parseSig(source, { locale });
  const clause = result.meta.canonical.clauses[0];
  expect(clause.leftovers).toEqual([]);
  expect(clause.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: action } }]);
  if (action === "wait")
    expect(clause.instructionGraph?.actions[0].args).toMatchObject([{ role: "duration", quantity: { value: 5 } }]);
  const full = toFhirR5Dosages(result.fhir, result.course);
  for (const input of [result.meta.canonical.course!, result.fhir, full, result.fhirNext]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toMatchObject([{ amounts: [{ quantity: { value: 2, unit: "tab" } }],
      schedule: { recurrence: { anchors: ["HS"] } },
      predicate: { name: variable, operation: "lt", value: 60 } }]);
    for (const pulse of [59, 60, 61]) {
      const total = calculateTotalUnits({
        dosage: input, orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", eventClock: { HS: "22:00" }, durationUnit: FhirPeriodUnit.Day, durationValue: 1,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { [variable]: pulse })
      });
      expect(total.totalUnits).toBe(pulse < 60 ? 2 : 0);
    }
  }
});

it("ends a condition at an independent sentence boundary", () => {
  const result = parseSig("If pulse < 60, stop. Take 1 tablet at bedtime.");
  const row = result.fhir.find(item => item.doseAndRate?.[0].doseQuantity?.value === 1);
  expect(row).toBeDefined();
  expect(row?.condition ?? []).toEqual([]);
});
