import { expect } from "vitest";
import { MedicationQuantityCalculationError, type calculateTotalUnits } from "../../src";

/** A standalone observation must contribute no medication. A wire reader
 * that cannot establish a quantity-bearing dosage may instead report it absent. */
export function expectNoMedicationSupply(calculate: () => ReturnType<typeof calculateTotalUnits>) {
  let result: ReturnType<typeof calculateTotalUnits>;
  try {
    result = calculate();
  } catch (error) {
    if (!(error instanceof MedicationQuantityCalculationError) || error.code !== "missing-dose") throw error;
    return;
  }
  expect(result.totalUnits).toBe(0);
}
