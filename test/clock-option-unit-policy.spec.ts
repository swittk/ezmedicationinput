import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, buildInstructionGraphExtension, compareDosages,
  FhirPeriodUnit, type FhirDosage
} from "../src";

function rinse(value: number, unit: string): FhirDosage {
  const text = "30 minutes before 08:00 or after 17:00";
  const sourceText = "Rinse 10 mL for 30 seconds twice daily " + text;
  return {
    doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
    timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } },
    extension: [buildInstructionGraphExtension({
      sourceText, sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
      actions: [{
        force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" },
        sourceText, span: { start: 0, end: sourceText.length },
        args: [{ role: AdviceArgumentRole.Time, text, clockAlternatives: [
          { relation: AdviceRelation.Before, time: "08:00:00", quantity: { value, unit } },
          { relation: AdviceRelation.After, time: "17:00:00" }
        ] }]
      }]
    })!]
  };
}

it("compares a clock option by elapsed time while preserving an exact unit policy", () => {
  const minutes = rinse(30, "min");
  for (const sameLead of [rinse(0.5, "h"), rinse(1800, "s")]) {
    expect(compareDosages(minutes, sameLead).status).toBe("equivalent");
    expect(compareDosages(minutes, sameLead, { mode: "custom", policy: { units: "exact" } }).status).toBe("different");
  }
  expect(compareDosages(minutes, rinse(0.25, "h")).status).toBe("different");
});
