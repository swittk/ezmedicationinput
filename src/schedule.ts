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
import type { CanonicalAdministration, CanonicalCourse, CanonicalScheduleInput, CanonicalSupplyOptions } from "./canonical/course";
import { inputToCanonical } from "./adapters/canonical-course";
import { courseFromCanonicalRows, nextDueDoses as executeDue, nextDueDosesDetailed as executeDetailed,
  calculateTotalUnits as executeSupply,
  MedicationQuantityCalculationError } from "./execution/engine";
import { holdEvaluator, uncertainHoldOutcomes, withholdUncertainDoses } from "./regimen/uncertain-hold";
export { MedicationQuantityCalculationError };

type ScheduleInput = FhirDosage | readonly FhirDosage[] | FhirR6DosageInstructionInput |
  ParseBatchResult | CanonicalScheduleInput;

/** The course whose instructions can name an uncertain hold. */
function executionCourse(input: CanonicalScheduleInput): CanonicalCourse {
  if (Array.isArray(input)) return courseFromCanonicalRows(input);
  return "stages" in input ? input as CanonicalCourse
    : { kind: "course", stages: [{ administrations: [input as CanonicalAdministration] }] };
}
/** Doses that might be the withheld one are left out of the confirmed schedule. */
function confirmedDoses(input: CanonicalScheduleInput, options: NextDueDoseOptions) {
  const held = withholdUncertainDoses(executionCourse(input));
  return { held, input: held?.course ?? input, options: held && options.evaluateCondition
    ? { ...options, evaluateCondition: holdEvaluator(held.guards, options.evaluateCondition) } : options };
}

export function nextDueDoses(
  input: ScheduleInput,
  options: NextDueDoseOptions
): string[] {
  if (Array.isArray(input) && input.length === 0) return [];
  if (options.limit !== undefined && options.limit <= 0) return [];
  const confirmed = confirmedDoses(inputToCanonical(input, options.alternativeChoices), options);
  return executeDue(confirmed.input, confirmed.options);
}
/** Schedule the same opportunities with the selected administration and known source facts. */
export function nextDueDosesDetailed(input: ScheduleInput, options: NextDueDoseOptions): DueDose[] {
  if (Array.isArray(input) && input.length === 0) return [];
  if (options.limit !== undefined && options.limit <= 0) return [];
  const { held, ...confirmed } = confirmedDoses(inputToCanonical(input, options.alternativeChoices), options);
  const doses = executeDetailed(confirmed.input, confirmed.options);
  // Report the administration as the caller supplied it, not the divided part.
  return held ? doses.map(dose => {
    const origin = held.origins.get(dose.administration as CanonicalAdministration);
    return origin ? { ...dose, administration: origin.administration as DueDose["administration"],
      source: dose.source && { ...dose.source, administrationIndex: origin.administrationIndex } } : dose;
  }) : doses;
}
export function calculateTotalUnits(options: TotalUnitsOptions | CanonicalSupplyOptions): TotalUnitsResult {
  if (!options || !options.dosage)
    throw new MedicationQuantityCalculationError("missing-regimen",
      "A medication dosage or complete treatment course is required for supply calculation.");
  const dosage = inputToCanonical(options.dosage, options.alternativeChoices);
  const total = executeSupply({ ...options, dosage });
  // One of the named doses is withheld. Supply the most any of those outcomes needs.
  const outcomes = options.timeZone ? uncertainHoldOutcomes(executionCourse(dosage)) : undefined;
  if (!outcomes) return total;
  const totals = outcomes.map(outcome => executeSupply({ ...options, dosage: outcome.course,
    ...(options.evaluateCondition ? { evaluateCondition: holdEvaluator(outcome.guards, options.evaluateCondition) } : {}) }));
  return totals.reduce((most, next) => next.totalUnits > most.totalUnits ? next : most);
}
