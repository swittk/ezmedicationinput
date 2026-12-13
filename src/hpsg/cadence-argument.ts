import { relationHasSemanticClass } from "../relation-terminology";
import { timingCodeForDailyFrequency } from "./timing-lexicon";
import { isElapsedRepeatReference, modalRepeat, repeatObject } from "../instruction-concept-terminology";
import { AdviceArgumentRole, AdviceRelation, EventTiming, type AdviceArgument, type AdviceFrame, type TextRange } from "../types";
import { objectValues } from "../utils/object";
import { TIMING_ABBREVIATIONS } from "../maps";
import { FHIR_GTS_TIMING_CODES, FHIR_GTS_TIMING_SYSTEM, isCadenceArgument } from "../timing-coding";
import type { HpsgScheduleFeature, HpsgSynsem } from "./signature";
export { isCadenceArgument };

/** A course bounds the whole Repeat. It is distinct from a measured
 * offset on a point or an elapsed interval from an earlier dose. */
export function repeatCourse(arg: AdviceArgument): boolean {
  return arg.role === AdviceArgumentRole.Duration && arg.relation === AdviceRelation.For &&
    !!arg.quantity?.unit;
}

/** A selected cadence between governed preparatory arguments belongs
 * to that head. A declared medium identifies its own complement even
 * when only the product carries a quantity. */
export function internalPreparationCadence(owner: AdviceFrame, recurrence: TextRange, bound?: AdviceArgument): boolean {
  return owner.span.start < recurrence.start && recurrence.end < owner.span.end &&
    owner.args.some(arg => arg.relation && arg.span && recurrence.end <= arg.span.start &&
      (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material ||
        arg.role === AdviceArgumentRole.Destination) &&
      (arg.quantity?.unit || arg.components?.some(part => part.role === "amount") ||
        arg.role !== AdviceArgumentRole.Destination && (arg.conceptId || arg.coding?.code))) &&
    !owner.args.some(arg => arg !== bound && arg.span && arg.span.start < recurrence.end && recurrence.start < arg.span.end);
}

/** One actual recurrence contributes one local Time argument. A standard code
 * belongs to it only when the selected schedule and complete source agree.
 * Both embedded Events and direct adjuncts use this same constructor. */
export function selectedCadenceTimeArgument(
  source: HpsgSynsem, recurrence: TextRange, args: readonly AdviceArgument[], text: string
): AdviceArgument {
  const temporal = source.valence.temporal, recurrences = temporal?.recurrenceRanges;
  const cadence = source.head.schedule;
  if (recurrences?.length !== 1 || !temporal?.independentCadence || !cadence ||
      !cadence.sourceRanges?.some(range => range.start === recurrence.start && range.end === recurrence.end) ||
      args.some(argument => argument.role === AdviceArgumentRole.Time && argument.span &&
        argument.span.start < recurrence.end && recurrence.start < argument.span.end))
    return { role: AdviceArgumentRole.Time, text, span: recurrence };
  return cadenceTimeArgument(cadence, recurrence, text);
}

/** A closed lexical cadence and a selected chart recurrence use the same
 * typed quantity and coding test. Neither re-parses the other's wording. */
export function cadenceTimeArgument(
  cadence: HpsgScheduleFeature, recurrence: TextRange, text: string
): AdviceArgument {
  const cadenceCode = cadence.timingCode ?? (cadence?.period === 1 && cadence.periodUnit === "d" &&
    cadence.frequency !== undefined ? timingCodeForDailyFrequency(cadence.frequency) : undefined);
  const codedCadence = cadenceCode && FHIR_GTS_TIMING_CODES.has(cadenceCode)
    ? TIMING_ABBREVIATIONS[cadenceCode.toLowerCase()] : undefined;
  const complete = cadence.period !== undefined && cadence.periodUnit && !cadence.frequencyWithinDay;
  // An interval need not have a GTS code. Preserve its quantity and
  // recurrence meaning without fabricating a standard abbreviation.
  const completeCadence = complete && codedCadence?.period && codedCadence.periodUnit &&
    !codedCadence.when?.length && cadence.frequencyMax === undefined && cadence.periodMax === undefined &&
    (cadence.frequency ?? 1) === (codedCadence.frequency ?? 1) &&
    cadence.period === codedCadence.period && cadence.periodUnit === codedCadence.periodUnit;
  // An explicit count per calendar unit is not an evenly spaced interval.
  // Retain the count separately from the period without inventing a GTS code.
  if (complete && !completeCadence && cadence.frequency !== undefined && cadence.frequency > 1 &&
      cadence.period === 1 && cadence.periodMax === undefined && !cadence.dayOfWeek?.length &&
      !cadence.when?.length && !cadence.timeOfDay?.length &&
      (cadence.periodUnit === "d" || cadence.periodUnit === "wk" ||
        cadence.periodUnit === "mo" || cadence.periodUnit === "a")) {
    const quantity = cadence.frequencyMax === undefined ? { value: cadence.frequency }
      : { range: { low: cadence.frequency, high: cadence.frequencyMax } };
    return { role: AdviceArgumentRole.Time, text, span: recurrence,
      normalized: "frequency/" + cadence.periodUnit, quantity };
  }
  if (complete && !completeCadence && (cadence.frequency ?? 1) === 1 &&
      cadence.frequencyMax === undefined && !cadence.dayOfWeek?.length &&
      !cadence.when?.length && !cadence.timeOfDay?.length) {
    const quantity = cadence.periodMax !== undefined
      ? { range: { low: cadence.period, high: cadence.periodMax }, unit: cadence.periodUnit }
      : { value: cadence.period, unit: cadence.periodUnit };
    return { role: AdviceArgumentRole.Time, text, span: recurrence, normalized: "recurrence-interval", quantity };
  }
  // A count per measured interval has two independent quantities.
  // A single interval or a daily code would discard one of them.
  // Preserve the selected compound recurrence as a complete Time.
  if (complete && !completeCadence && (cadence.frequencyMax ?? cadence.frequency ?? 1) > 1 &&
      !cadence.dayOfWeek?.length && !cadence.when?.length && !cadence.timeOfDay?.length)
    return { role: AdviceArgumentRole.Time, text, span: recurrence, authoredPhrase: true };
  return {
    role: AdviceArgumentRole.Time, text, span: recurrence,
    ...(completeCadence ? { normalized: cadenceCode,
      coding: { system: FHIR_GTS_TIMING_SYSTEM, code: cadenceCode } } : {})
  };
}

const eventTimings = new Set<string>(objectValues(EventTiming));

/** Preserve a calendar or treatment origin as a Time of the selected action. */
export function onsetArgument(schedule: HpsgScheduleFeature, span: TextRange, text: string): AdviceArgument {
  const events = schedule.calendarEvents;
  if (events?.length)
    return { role: AdviceArgumentRole.Time, text, span, authoredPhrase: true, relation: AdviceRelation.On,
      normalized: events.length === 1 ? events[0].isoDate : text };
  if (schedule.boundsStart || schedule.boundsEnd)
    return { role: AdviceArgumentRole.Time, text, span, authoredPhrase: true,
      normalized: (schedule.boundsStart ?? "..") + "/" + (schedule.boundsEnd ?? "..") };
  return { role: AdviceArgumentRole.Time, text, span, authoredPhrase: true, normalized: schedule.phaseStartReference,
    quantity: { value: schedule.treatmentStartOffsetDays, unit: "d" } };
}

/** A governed point restricts a recurrence. A quantified Event also
 * supplies its recurrence, but remains a single local Time on Repeat. */
export function isLocalRepeatEvent(arg: AdviceArgument): boolean {
  if (arg.role !== AdviceArgumentRole.Time) return false;
  if (arg.relation) return !isCadenceArgument(arg) ||
    arg.relation === AdviceRelation.On && !!arg.authoredPhrase && !arg.quantity && !!arg.normalized;
  if (!arg.authoredPhrase) return false;
  // A selected temporal phrase can restrict an indicated action
  // even when no calendar value or recurrence code resolves. Its
  // source remains local without licensing any execution timing.
  if (!arg.normalized) return !!arg.span && !arg.quantity && !arg.coding && !arg.components;
  if (arg.quantity) return arg.normalized === "treatment-day-start" &&
    arg.quantity.value !== undefined && arg.quantity.unit === "d";
  if (eventTimings.has(arg.normalized)) return true;
  // A dated boundary keeps its open endpoint. It never denotes an
  // occurrence count or a period on the preceding medication.
  if (/^(?:\.\.|\d{4}-\d\d-\d\d)\/(?:\.\.|\d{4}-\d\d-\d\d)$/u.test(arg.normalized)) return true;
  const parts = arg.components;
  if (!parts || parts.length < 3 || parts.length % 2 === 0) return false;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i % 2 ? part.role !== "qualifier" : part.role !== "head" || !eventTimings.has(part.text)) return false;
  }
  return true;
}

/** A period-free count is a local temporal complement of Repeat.
 * Neither a clock nor a measure with a unit can fill this slot. */
export function isRepeatOccurrence(arg: AdviceArgument): boolean {
  return arg.role === AdviceArgumentRole.Time && !!arg.authoredPhrase && !!arg.quantity?.value && !arg.quantity.unit;
}

/** A period ceiling, optionally bounded by a course, does not
 * specify a dosing interval. An elapsed point can have a ceiling
 * with or without a denominator and still refers to the prior dose. */
export function dependentRepeatLimit(limit: AdviceArgument | undefined, complement?: AdviceArgument): boolean {
  if (!limit?.authoredPhrase || limit.relation) return false;
  const elapsed = complement && isElapsedRepeatReference(complement);
  if (isRepeatOccurrence(limit)) return !!elapsed && limit.quantity?.comparator === "<=";
  return !limit.normalized && isLocalRepeatEvent(limit) &&
    (!complement || !!elapsed || repeatCourse(complement));
}

/** A measured activity locates the follow-up relative to an
 * external event. Its ceiling supplies no activity frequency. */
export function boundedRepeatActivity(frame: AdviceFrame): boolean {
  const [, limit, offset, activity] = frame.args;
  return frame.args.length <= 4 && (activity ?? offset)?.role === AdviceArgumentRole.Activity &&
    (!activity || offset.role === AdviceArgumentRole.Duration && offset.relation === activity.relation) &&
    dependentRepeatLimit(limit);
}

/** An indication can scope over an Activity, point or occurrence count. */
export function isIndicatedRepeatEvent(arg: AdviceArgument): boolean {
  return isLocalRepeatEvent(arg) || isRepeatOccurrence(arg) || arg.role === AdviceArgumentRole.Activity && isRepeatTime(arg);
}

/** The dependent action has selected an actual event or cadence. */
export function isRepeatTime(argument: AdviceArgument): boolean {
  return isCadenceArgument(argument) ||
    // A meal selected as Time can be governed by WITH. A material
    // selected by the same preposition keeps its own nominal role.
    argument.role === AdviceArgumentRole.Time &&
      (argument.relation === AdviceRelation.On || argument.relation === AdviceRelation.With) ||
    (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Activity) &&
    relationHasSemanticClass(argument.relation, "temporal");
}

/** The selected recurrence immediately follows the optional direct
 * nominal. A later duration, limit or manner does not replace it. */
export function modalRepeatCadence(frame: AdviceFrame): AdviceArgument | undefined {
  if (!modalRepeat(frame)) return;
  const first = frame.args[0];
  const time = first && (first.role === AdviceArgumentRole.Amount || repeatObject(first)) ? frame.args[1] : first;
  return time && isCadenceArgument(time) ? time : undefined;
}

/** A governed companion remains local to Repeat. An open
 * nominal needs no guessed Substance code or inferred Time. */
export function repeatAccompaniment(arg: AdviceArgument): boolean {
  return arg.relation === AdviceRelation.With && (arg.role === AdviceArgumentRole.Substance ||
    arg.role === AdviceArgumentRole.Object && !!arg.span && !arg.quantity);
}

export function repeatCadenceAdjunct(arg: AdviceArgument): boolean {
  return isIndicatedRepeatEvent(arg) || repeatAccompaniment(arg);
}
