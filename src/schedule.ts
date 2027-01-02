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
  calculateTotalUnits as executeSupply, resolveRepeatBoundsStart,
  MedicationQuantityCalculationError } from "./execution/engine";
import { addCalendarDaysAtClock, getTimeParts } from "./execution/calendar";
import { convertQuantityValue } from "./utils/units";
import { boundedHold, chosenMembers, holdEvaluator, standingHolds, uncertainHoldOutcomes, withholdUncertainDoses } from "./regimen/uncertain-hold";
export { MedicationQuantityCalculationError };

type ScheduleInput = FhirDosage | readonly FhirDosage[] | FhirR6DosageInstructionInput |
  ParseBatchResult | CanonicalScheduleInput;

/** The course whose instructions can name an uncertain hold. */
function executionCourse(input: CanonicalScheduleInput): CanonicalCourse {
  if (Array.isArray(input)) return courseFromCanonicalRows(input);
  return "stages" in input ? input as CanonicalCourse
    : { kind: "course", stages: [{ administrations: [input as CanonicalAdministration] }] };
}
/** Resolve "next" against the ordered course, before applying the guard.
 * Supply, due visits and detailed visits all use the same admission rule. */
function boundedVisits<T extends NextDueDoseOptions>(input: CanonicalScheduleInput, options: T, supplied?: (at: string) => boolean) {
  const evaluate = options.evaluateCondition;
  const course = executionCourse(input);
  const tests = new Map<NonNullable<CanonicalAdministration["predicate"]>, (at: string) => boolean>();
  const origins = new Map<CanonicalAdministration, CanonicalAdministration>();
  const stages = course.stages.map(stage => {
    const chosen = chosenMembers(stage, options.alternativeChoices);
    const holds = chosen.map(boundedHold).filter(h => h !== undefined);
    if (!holds.length) return stage;
    // Without answers every visit stays a candidate; the guard only marks it as conditional.
    if (!evaluate) return { ...stage, administrations: stage.administrations.map(member => {
      const hold = boundedHold(member);
      if (!hold) return member;
      const copy = { ...member, predicate: member.predicate
        ? { kind: "all" as const, conditions: [member.predicate, hold.guard] } : hold.guard };
      origins.set(copy, member);
      return copy;
    }) };
    const zone = options.timeZone ?? options.config?.timeZone ?? "UTC";
    // A later query does not restart the hold; the authored start still places it.
    // A later stage without its own start follows from the start of the course.
    const startsOf = (members: readonly CanonicalAdministration[]) =>
      members.map(member => resolveRepeatBoundsStart(member.schedule?.recurrence, zone));
    let starts = startsOf(chosen);
    if (stage !== course.stages[0] && holds.every(h => h.days) && !starts.every(start => start))
      starts = startsOf(chosenMembers(course.stages[0], options.alternativeChoices));
    // A row without its own start runs from the query, unless another row already started earlier.
    const started = starts.filter(start => start).map(start => +start!);
    const order = new Date(options.orderedAt ?? (started.length
      ? Math.min(...started, ...(started.length < starts.length ? [+new Date(options.from)] : [])) : options.from));
    const first = holds.some(h => !h.days) ? executeDetailed({ ...course, stages: [stage] },
      { ...options, from: order, limit: stage.administrations.length }) : [];
    // Two strengths due together are one dose, so the hold covers both.
    const next = first[0], together = first.filter(dose => dose.time === next.time).map(dose => dose.source?.administrationIndex);
    const ranges = holds.map(({ guard, days }) => {
      const end = days && addCalendarDaysAtClock(order, days, zone, getTimeParts(order, zone));
      return { guard, end: end ? +end : days && +order + days * 86400000 };
    });
    return { ...stage, administrations: stage.administrations.map((member, index) => {
      const guards = ranges.filter(h => h.end || together.indexOf(index) >= 0);
      if (!guards.length) return member;
      const conditions = guards.map(h => h.guard);
      const predicate = { kind: "all" as const, conditions: member.predicate ? [member.predicate, ...conditions] : conditions };
      tests.set(predicate, at => {
        let unknown = false;
        const allowed = (!member.predicate || evaluate(member.predicate, at) === true) &&
          guards.every(h => {
            if (h.end ? Date.parse(at) >= h.end || Date.parse(at) < +order : at !== next?.time) return true;
            const answer = evaluate(h.guard, at);
            if (answer === undefined) unknown = true;
            return supplied ? answer !== false : answer === true;
          });
        return allowed && (!unknown || supplied!(at));
      });
      const copy = { ...member, predicate };
      origins.set(copy, member);
      return copy;
    }) };
  });
  if (!evaluate) return origins.size ? { input: { ...course, stages }, origins, options } : { input, options };
  if (!tests.size) return { input, options };
  return { input: { ...course, stages }, origins, options: { ...options,
    evaluateCondition: (condition, at) => tests.get(condition)?.(at) ?? evaluate(condition, at) } as T };
}

const eventConfig = (options: Pick<NextDueDoseOptions, "config" | "eventClock" | "mealOffsets">) => ({
  eventClock: { ...options.config?.eventClock, ...options.eventClock },
  mealOffsets: { ...options.config?.mealOffsets, ...options.mealOffsets } });

/** Doses that might be the withheld one are left out of the confirmed schedule. */
function confirmedDoses(input: CanonicalScheduleInput, options: NextDueDoseOptions) {
  const zone = options.timeZone ?? options.config?.timeZone;
  const held = withholdUncertainDoses(executionCourse(input), zone, eventConfig(options),
    options.alternativeChoices);
  return { held, ...boundedVisits(held?.course ?? input, held && options.evaluateCondition
    ? { ...options, evaluateCondition: holdEvaluator(held.guards, options.evaluateCondition, zone) } : options) };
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
  return held || confirmed.origins ? doses.map(dose => {
    const original = confirmed.origins?.get(dose.administration as CanonicalAdministration);
    const origin = held?.origins.get(original ?? dose.administration as CanonicalAdministration);
    if (origin) return { ...dose, administration: origin.administration as DueDose["administration"],
      source: dose.source && { ...dose.source, administrationIndex: origin.administrationIndex,
        ...(dose.source.sourceMember !== undefined ? { sourceMember: origin.administration.sourceMember } : {}) } };
    return original ? { ...dose, administration: original as DueDose["administration"] } : dose;
  }) : doses;
}
/** A hold whose condition is unknown may not apply, so its doses are still supplied. */
function supplyAnswers<T extends NextDueDoseOptions>(input: CanonicalScheduleInput, options: T, supplied: (at: string) => boolean): T {
  const evaluate = options.evaluateCondition;
  if (!evaluate) return options;
  const holds = standingHolds(executionCourse(input));
  if (!holds.size) return options;
  const answer: typeof evaluate = (condition, at) => {
    const parts = holds.has(condition) ? [condition]
      : condition.kind === "all" && condition.conditions.some(part => holds.has(part)) ? condition.conditions : undefined;
    if (!parts) return evaluate(condition, at);
    let unknown = false;
    const allowed = parts.every(part => {
      const value = evaluate(part, at);
      if (value === undefined && holds.has(part)) unknown = true;
      return holds.has(part) ? value !== false : value === true;
    });
    return allowed && (!unknown || supplied(at));
  };
  return { ...options, evaluateCondition: answer };
}
export function calculateTotalUnits(options: TotalUnitsOptions | CanonicalSupplyOptions): TotalUnitsResult {
  if (!options || !options.dosage)
    throw new MedicationQuantityCalculationError("missing-regimen",
      "A medication dosage or complete treatment course is required for supply calculation.");
  const dosage = inputToCanonical(options.dosage, options.alternativeChoices);
  // Doses kept for an unanswered hold may not be needed, so their total is a maximum.
  let unanswered = false, unansweredHistory = false, historyGiven = true;
  const from = options.from === undefined ? undefined : +new Date(options.from);
  const supplied = (at: string) => {
    unanswered = true;
    if (from === undefined || Date.parse(at) >= from) return true;
    unansweredHistory = true;
    return historyGiven;
  };
  const kept = (result: TotalUnitsResult): TotalUnitsResult =>
    unanswered && !result.incomplete ? { ...result, quantityKind: "maximum" } : result;
  const guarded = boundedVisits(dosage, supplyAnswers(dosage, options, supplied), supplied);
  // One of the named doses is withheld. Supply the most any of those outcomes needs.
  const outcomes = options.timeZone ? uncertainHoldOutcomes(executionCourse(guarded.input), options.timeZone,
    eventConfig(options), options.alternativeChoices) : undefined;
  const evaluate = guarded.options.evaluateCondition;
  const needed = (): TotalUnitsResult => {
    const total = executeSupply({ ...guarded.options, dosage: guarded.input });
    return outcomes ? mostSupply(outcomes.map(outcome => executeSupply({ ...guarded.options, dosage: outcome.course,
      ...(evaluate ? { evaluateCondition: holdEvaluator(outcome.guards, evaluate, options.timeZone, supplied) } : {}) }))) ?? total : total;
  };
  const total = needed();
  if (!unansweredHistory) return kept(total);
  // An earlier dose with no answer may not have been given, so its counted phase may still be running.
  historyGiven = false;
  return kept(mostSupply([total, needed()]) ?? total);
}

/** "500 mg or 1 g": compare both in one unit. Amounts that cannot be compared have no largest. */
function mostSupply(totals: readonly TotalUnitsResult[]): TotalUnitsResult | undefined {
  let most = totals[0];
  for (const next of totals.slice(1)) {
    const amount = next.unit === most.unit ? next.totalUnits
      : next.totalUnits === 0 ? 0 : convertQuantityValue(next.totalUnits, { unit: next.unit }, { unit: most.unit });
    if (amount === null && most.totalUnits) return undefined;
    if (amount === null || amount > most.totalUnits) most = next;
  }
  return most;
}
