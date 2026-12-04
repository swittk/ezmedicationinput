/**
 * Public medication execution boundary.
 *
 * Accept the established R5/R6/batch inputs and normalize them ONCE to the
 * canonical course. All calendar, phase, occurrence and supply semantics are
 * implemented in execution/engine, which has no import/export dependency.
 * Canonical callers bypass interchange completely.
 */
import type { FhirDosage, FhirR6DosageInstructionInput, ParseBatchResult,
  DueDose, NextDueDoseOptions, TotalUnitsOptions, TotalUnitsResult } from "./types";
import type { CanonicalScheduleInput, CanonicalSupplyOptions } from "./canonical/course";
import { inputToCanonical } from "./adapters/canonical-course";
import { nextDueDoses as executeDue, nextDueDosesDetailed as executeDetailed,
  calculateTotalUnits as executeSupply,
  MedicationQuantityCalculationError } from "./execution/engine";
export { MedicationQuantityCalculationError };

type ScheduleInput = FhirDosage | readonly FhirDosage[] | FhirR6DosageInstructionInput |
  ParseBatchResult | CanonicalScheduleInput;

export function nextDueDoses(
  input: ScheduleInput,
  options: NextDueDoseOptions
): string[] {
  if (Array.isArray(input) && input.length === 0) return [];
  if (options.limit !== undefined && options.limit <= 0) return [];
  return executeDue(inputToCanonical(input, options.alternativeChoices), options);
}
/** Schedule the same opportunities with the selected administration and known source facts. */
export function nextDueDosesDetailed(input: ScheduleInput, options: NextDueDoseOptions): DueDose[] {
  if (Array.isArray(input) && input.length === 0) return [];
  if (options.limit !== undefined && options.limit <= 0) return [];
  return executeDetailed(inputToCanonical(input, options.alternativeChoices), options);
}
export function calculateTotalUnits(options: TotalUnitsOptions | CanonicalSupplyOptions): TotalUnitsResult {
  if (!options || !options.dosage)
    throw new MedicationQuantityCalculationError("missing-regimen",
      "A medication dosage or complete treatment course is required for supply calculation.");
  return executeSupply({ ...options, dosage: inputToCanonical(options.dosage, options.alternativeChoices) });
}
