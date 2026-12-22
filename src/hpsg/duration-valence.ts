import { AdviceArgumentRole, AdviceRelation, EventTiming, FhirPeriodUnit, type AdviceArgument, type TextRange } from "../types";
import type { HpsgEventSelection } from "./event-constituents";
import { licensesAdministrationDuration } from "../instruction-action-terminology";
import { INFUSION_DURATION_LEADS } from "./lexical-classes";
import { elapsedDurationInUnit } from "./rule-context";
import { hasRecurringAdministrationSchedule } from "./schedule-recurrence";
import { synsemFeatureStructure } from "./feature-structure";
import { selectedActionOccurrences, selectedActionOwnsMethod } from "./action-binding";
import type {
  HpsgAdministrationDurationValence, HpsgDurationComplement, HpsgScheduleFeature,
  HpsgSign, HpsgSynsem, HpsgTemporalValence
} from "./signature";

/** The only argument on this selected positive medication is its elapsed
 * time, not a quantity to administer or a duration shared with another head. */
export function unmeasuredRuntimeArgument({ head, valence, cont }: HpsgSynsem) {
  const method = head.method, action = valence.instructionActions?.[0], arg = action?.args[0];
  if (!head.dose && method?.headClass === "administration" && method.durationValence &&
      !method.doseReference && !method.requiresPreparation && !cont.utterance &&
      valence.instructionActions?.length === 1 && action && !action.modality && !action.polarity &&
      action.args.length === 1 && selectedActionOwnsMethod(action, method) &&
      arg?.role === AdviceArgumentRole.Duration && arg.span?.end === action.span.end) return arg;
}

export function ownedUnmeasuredRuntime(s: HpsgSynsem) {
  if (!s.head.schedule?.administrationDurationUnit || s.valence.temporal?.durations?.length !== 1) return;
  const arg = unmeasuredRuntimeArgument(s), runtime = s.valence.temporal.durations[0];
  if (arg?.span && runtime.selectedScope === "administration" && runtime.kind === "duration" &&
      runtime.relation === arg.relation && runtime.sourceRange.start === arg.span.start && runtime.sourceRange.end === arg.span.end)
    return runtime;
}

/** The elapsed daughter has the original relation, measure, and endpoint.
 * A course, civil offset, or unresolved duration cannot supply this port. */
export interface NativeElapsedPoint {
  readonly relation: AdviceRelation.After | AdviceRelation.In;
  readonly measure: NonNullable<HpsgScheduleFeature["relativeAdministrationInterval"]>;
  readonly range: TextRange;
  readonly timingReference?: "previous";
}

export function intrinsicElapsedPoint(s: HpsgSynsem): NativeElapsedPoint | undefined {
  const interval = s.valence.relativeInterval, schedule = s.head.schedule;
  const measure = schedule?.relativeAdministrationInterval, source = schedule?.sourceRanges;
  const durations = s.valence.temporal?.durations, duration = durations?.[0];
  if (!interval || !duration || durations?.length !== 1 || !measure || !source || source.length !== 1 ||
      (interval.relation !== AdviceRelation.After && interval.relation !== AdviceRelation.In) ||
      duration.kind !== "relative-interval" || duration.selectedScope || duration.phaseOrigin || duration.treatmentOrigin ||
      duration.timingReference === "actual-previous" ||
      duration.relation !== interval.relation || duration.sourceRange.start !== interval.sourceRange.start ||
      duration.sourceRange.end !== interval.sourceRange.end || source[0].start !== interval.sourceRange.start ||
      source[0].end !== interval.sourceRange.end || schedule.administrationOffsetMinutes === undefined) return;
  for (const key of Object.keys(schedule))
    if (key !== "administrationOffsetMinutes" && key !== "relativeAdministrationInterval" && key !== "sourceRanges") return;
  return { relation: interval.relation, measure, range: interval.sourceRange,
    ...(duration.timingReference ? { timingReference: duration.timingReference } : {}) };
}

/** The original elapsed IN daughter locates the start of this schedule,
 * independently of recurrence. It supplies no civil or procedure origin. */
export function fixedElapsedStartUnit(unit: string | undefined): boolean {
  return unit === FhirPeriodUnit.Second || unit === FhirPeriodUnit.Minute || unit === FhirPeriodUnit.Hour;
}

/** An explicit treatment origin is available to the scalar taking the
 * schedule, never to a pending Site suffix. */
export function selectedElapsedStart(s: HpsgSynsem, owner: "scalar" | "recipient"): HpsgDurationComplement | undefined {
  const schedule = s.head.schedule, measure = schedule?.relativeAdministrationInterval;
  if (!measure || !schedule || schedule.attachmentClass === "procedure" ||
      schedule.administrationOffsetMinutes === undefined || schedule.phaseStartReference ||
      !fixedElapsedStartUnit(measure.unit))
    return;
  const treatment = schedule.treatmentStartOffsetDays !== undefined;
  if (treatment && (owner !== "scalar" || schedule.treatmentStartOffsetDays !== 0 ||
      !s.valence.temporal?.independentPhaseOrigin)) return;
  let selected: HpsgDurationComplement | undefined;
  for (const value of s.valence.temporal?.durations ?? []) if (value.kind === "relative-interval") {
    if (selected || !!value.treatmentOrigin !== treatment || value.phaseOrigin ||
        value.relation !== AdviceRelation.In && !(treatment && (value.relation === AdviceRelation.After || value.relation === undefined))) return;
    selected = value;
  }
  const open = s.valence.relativeInterval;
  if (!selected || open && (open.relation !== selected.relation ||
      open.sourceRange.start !== selected.sourceRange.start || open.sourceRange.end !== selected.sourceRange.end)) return;
  return selected;
}

export function elapsedPointSelects(point: NativeElapsedPoint, argument: AdviceArgument): boolean {
  const span = argument.span, quantity = argument.quantity;
  return !!span && !!quantity && argument.relation === point.relation &&
    span.start > point.range.start && span.end === point.range.end &&
    !quantity.range && !quantity.comparator && quantity.value === point.measure.value && quantity.unit === point.measure.unit;
}

interface DurationHeadSelection {
  valence?: HpsgAdministrationDurationValence;
  end: number;
  inherited?: true;
  completeClause?: true;
  hasDose: boolean;
  asNeeded: boolean;
  interval?: HpsgScheduleFeature["relativeAdministrationInterval"];
}

export function singleDurationComplement(
  temporal: HpsgTemporalValence | undefined, kind: HpsgDurationComplement["kind"]
): HpsgDurationComplement | undefined {
  let selected: HpsgDurationComplement | undefined;
  if (temporal?.durations) for (const value of temporal.durations) if (value.kind === kind) {
    if (selected) return;
    selected = value;
  }
  return selected;
}

/** One independently governed scalar treatment length. An administration
 * runtime, a qualified range or the origin of a following phase is not this fact. */
export function explicitScalarTreatmentCourse(synsem: HpsgSynsem): HpsgDurationComplement | undefined {
  const course = singleDurationComplement(synsem.valence.temporal, "duration"), schedule = synsem.head.schedule;
  if (course?.relation === AdviceRelation.For && !course.selectedScope && !course.pairedRange &&
      !course.timingReference && !course.phaseOrigin && !course.treatmentOrigin && !course.followsCourse &&
      schedule?.duration !== undefined && schedule.durationUnit && schedule.durationMax === undefined && !schedule.durationComparator)
    return course;
}

/** A civil interval carries its measure on the selected schedule and its origin
 * on the actual temporal daughter. No elapsed-unit conversion supplies an origin. */
export function selectedRelativePhaseInterval(synsem: HpsgSynsem): {
  interval: NonNullable<HpsgScheduleFeature["relativeAdministrationInterval"]>;
  daughter: HpsgDurationComplement;
} | undefined {
  const interval = synsem.head.schedule?.relativeAdministrationInterval;
  if (!interval || interval.unit !== FhirPeriodUnit.Month ||
      !Number.isInteger(interval.value) || interval.value <= 0 || !synsem.valence.temporal) return undefined;
  const daughter = singleDurationComplement(synsem.valence.temporal, "relative-interval");
  return daughter?.phaseOrigin ? { interval, daughter } : undefined;
}

/** Read an authored civil phase boundary without selecting its treatment
 * origin. A procedural elapsed duration is never a phase scalar. */
export function civilPhaseIntervalDaughter(synsem: HpsgSynsem): HpsgDurationComplement | undefined {
  const daughter = selectedRelativePhaseInterval(synsem)?.daughter;
  // Following-date indices and elapsed intervals already have their own
  // selected Time/Delay ports. This port is for an unresolved civil origin.
  if (daughter?.phaseOrigin !== "unresolved" || daughter.selectedScope ||
      daughter.relation !== AdviceRelation.After && daughter.relation !== AdviceRelation.In) return;
  const open = synsem.valence.relativeInterval;
  if (open && (open.relation !== daughter.relation || open.sourceRange.start !== daughter.sourceRange.start ||
      open.sourceRange.end !== daughter.sourceRange.end)) return;
  return daughter;
}

/** Only day and week intervals can supply a fixed civil-day index. */
export function relativeDayOffset(schedule: HpsgScheduleFeature | undefined): number | undefined {
  const measure = schedule?.relativeAdministrationInterval;
  if (!schedule || !measure ||
      measure.unit !== FhirPeriodUnit.Day && measure.unit !== FhirPeriodUnit.Week ||
      schedule.treatmentStartOffsetDays !== undefined || schedule.phaseStartReference !== undefined) return undefined;
  return elapsedDurationInUnit(measure.value, measure.unit, FhirPeriodUnit.Day);
}

/** Discharge one selected interval as a civil day index. Both the adjustment
 * head and the explicitly recurring successor retain their own Course and
 * allowance. The interval locates the phase once, never each administration. */
export function bindCivilDayOnset(source: HpsgSynsem, duration: HpsgDurationComplement): HpsgSynsem | undefined {
  const schedule = source.head.schedule, temporal = source.valence.temporal;
  const days = relativeDayOffset(schedule);
  if (days === undefined || !temporal?.durations) return undefined;
  const selected = { ...schedule, treatmentStartOffsetDays: days, phaseStartReference: "treatment-day-start" as const };
  delete selected.administrationOffsetMinutes;
  delete selected.relativeAdministrationInterval;
  return { ...source, head: { ...source.head, schedule: selected },
    valence: { ...source.valence, relativeInterval: undefined, temporal: { ...temporal,
      durations: temporal.durations.filter(value => value !== duration),
      independentPhaseOrigin: true, dayOnset: { sourceRange: duration.sourceRange } } } };
}

/** The lexical elapsed complement may precede its measured administration.
 * A relative delay or a course introduced by FOR has a different valence. */
export function elapsedComplement(d: HpsgDurationComplement): boolean {
  return d.kind === "duration" && Boolean(d.introducer && INFUSION_DURATION_LEADS.get(d.introducer)?.unheaded);
}

export function frontedElapsedComplement(d: HpsgDurationComplement, temporal: HpsgTemporalValence): boolean {
  return elapsedComplement(d) && Boolean(temporal.doseRanges?.length &&
    temporal.doseRanges.every(amount => d.sourceRange.end <= amount.start));
}

/** The authored Amount remains selected even if its actual Method cannot
 * accept the leading elapsed complement. Keep the original Duration daughter
 * available for review; it supplies neither a runtime nor a medication course. */
export function keepMeasuredWithoutUnlicensedDuration(s: HpsgSynsem): HpsgSynsem | undefined {
  const { method, dose, schedule } = s.head, temporal = s.valence.temporal;
  const daughter = singleDurationComplement(temporal, "duration");
  if (method?.headClass !== "administration" || method.doseReference || method.requiresPreparation ||
      !dose?.unit || dose.value === undefined || dose.defaulted || dose.unresolvedAmount || dose.clinicalQuantity ||
      dose.attachmentClass === "procedure" || s.valence.instructionActions?.some(a => a.polarity || a.modality) ||
      !temporal || !daughter || daughter.selectedScope || !daughter.introducer ||
      !frontedElapsedComplement(daughter, temporal) || schedule?.duration === undefined || !schedule.durationUnit ||
      licensesAdministrationDuration(method.durationValence, daughter.introducer, schedule.durationUnit)) return;
  const range = schedule.sourceRanges?.[0];
  if (!range || schedule.sourceRanges!.length !== 1 ||
      range.start !== daughter.sourceRange.start || range.end !== daughter.sourceRange.end) return;
  for (const key in schedule) if (key !== "duration" && key !== "durationUnit" && key !== "sourceRanges" &&
      schedule[key as keyof HpsgScheduleFeature] !== undefined) return;
  return { ...s, head: { ...s.head, schedule: undefined } };
}

/** Bind the already selected temporal daughter to its local or inherited head.
 * Quantities stay on the selected schedule; lexical text and provenance rule
 * names play no part in this construction.
 */
export function bindAdministrationDuration<T extends HpsgScheduleFeature>(
  schedule: T | undefined, temporal: HpsgTemporalValence | undefined, head: DurationHeadSelection
): T | undefined {
  if (!schedule || !temporal || !head.valence?.administrationDurationIntroducers?.length ||
      schedule.administrationDuration !== undefined || schedule.administrationDurationUnit !== undefined)
    return schedule;
  const duration = singleDurationComplement(temporal, "duration");
  // The adjacent recurrence may be the other daughter of this construction.
  // Its selected temporal fact, rather than this duration-only schedule record,
  // determines whether FOR closes a course after an independent recurrence.
  const courseBound = duration?.relation === AdviceRelation.For &&
    temporal.recurrenceRanges?.some(range => range.end <= duration.sourceRange.start);
  // An inherited head has no local source position; its selected complement
  // may precede the amount while retaining the same introducer license.
  const ownedDuration = duration && (head.inherited || duration.sourceRange.start > head.end ||
    head.hasDose && frontedElapsedComplement(duration, temporal)) &&
    duration.introducer && schedule.duration !== undefined && schedule.durationUnit &&
    licensesAdministrationDuration(head.valence, duration.introducer, schedule.durationUnit) && !courseBound;
  const interval = singleDurationComplement(temporal, "relative-interval");
  const intervalUnit = head.interval?.unit;
  const civilDelay = intervalUnit === FhirPeriodUnit.Day || intervalUnit === FhirPeriodUnit.Week ||
    intervalUnit === FhirPeriodUnit.Month || intervalUnit === FhirPeriodUnit.Year;
  const doseEnd = temporal.doseRanges?.reduce((end, range) => Math.max(end, range.end), -1) ?? -1;
  const selectedInterval = !ownedDuration && interval && !interval.treatmentOrigin &&
    !civilDelay && schedule.administrationOffsetMinutes !== undefined && doseEnd >= 0 &&
    interval.sourceRange.start >= Math.max(head.end, doseEnd) && interval.introducer &&
    licensesAdministrationDuration(head.valence, interval.introducer, intervalUnit);
  if (!ownedDuration && !selectedInterval) return schedule;

  const result = { ...schedule };
  if (selectedInterval) {
    result.administrationDuration = head.interval!.value;
    result.administrationDurationUnit = head.interval!.unit;
    delete result.administrationOffsetMinutes;
    delete result.relativeAdministrationInterval;
  } else {
    result.administrationDuration = schedule.duration;
    result.administrationDurationUnit = schedule.durationUnit;
    result.administrationDurationComparator = schedule.durationComparator;
    if (schedule.durationMax !== undefined) {
      const upperUnit = schedule.durationMaxUnit ?? schedule.durationUnit!;
      result.administrationDurationRange = {
        low: { value: schedule.duration!, unit: schedule.durationUnit! },
        high: { value: schedule.durationMax, unit: upperUnit }
      };
      if (duration?.pairedRange) result.administrationDurationMax =
        elapsedDurationInUnit(schedule.durationMax, upperUnit, schedule.durationUnit!);
      else if (!schedule.durationMaxUnit) result.administrationDurationMax = schedule.durationMax;
    } else result.administrationDurationMax = schedule.durationMax;
    delete result.duration;
    delete result.durationMax;
    delete result.durationUnit;
    delete result.durationMaxUnit;
    delete result.durationComparator;
  }
  if (head.completeClause && (head.hasDose || ownedDuration && duration?.pairedRange) &&
      !hasRecurringAdministrationSchedule(result) && !head.asNeeded && !temporal.continuingOnset &&
      result.timingReference !== "previous" && result.count === undefined && result.countMax === undefined)
    result.count = 1;
  return result;
}

/** Generic meals expand to the caller's configured daily positions at execution. */
export function hasGenericMealAnchor(positions: readonly EventTiming[] | undefined): boolean {
  return positions?.some(position => position === EventTiming.Meal ||
    position === EventTiming["Before Meal"] || position === EventTiming["After Meal"]) ?? false;
}

/** A single NEXT day can acquire its Event conjunction after an initial
 * occurrence allowance. Count only the positions actually selected together
 * by the measured administration. Clock qualifications and options have
 * their own constructors, and generic meals depend on caller configuration. */
export function selectedNextDayEventCount(synsem: HpsgSynsem): number | undefined {
  const { dose, schedule } = synsem.head, temporal = synsem.valence.temporal;
  const onset = temporal?.dayOnset, when = schedule?.when, binding = dose?.actionBinding;
  if (!binding || !onset || onset.event || !temporal?.singleDayOnset ||
      temporal.independentPhaseOrigin || temporal.doseRanges?.length !== 1 ||
      temporal.doseRanges[0].end > onset.sourceRange.start || synsem.valence.prn ||
      !schedule || !when || when.length < 2 || hasGenericMealAnchor(when) ||
      schedule.timeOfDay?.length || schedule.eventAlternatives?.length || schedule.activityTiming?.length ||
      schedule.clockWindow || schedule.eventWindow || schedule.offset !== undefined ||
      schedule.offsetMin !== undefined || schedule.offsetMax !== undefined) return undefined;
  const occurrences = selectedActionOccurrences(synsem.valence.instructionActions ?? []);
  const owner = occurrences.current(binding.administration ?? binding.frame);
  if (!owner) return undefined;
  for (const event of synsem.cont.eventSelections ?? []) {
    if (event.coordination !== "conjunction" || event.representation !== "schedule" ||
        event.source.start < onset.sourceRange.end || !event.owner || occurrences.current(event.owner) !== owner ||
        !event.administration || event.timing?.schedule.when !== when ||
        event.timing.anchors?.length !== when.length) continue;
    if (event.timing.anchors.every((source, index) => source.event === when[index] &&
        temporal.eventAnchors?.some(anchor => anchor.event === source.event &&
          anchor.sourceRange === source.sourceRange && anchor.administration === event.administration)))
      return when.length;
  }
  return undefined;
}

export const RELATIVE_ADMINISTRATION_POINT_RULE = "hpsg.cx.relative-administration-point";

/** Complete clause constructions close one actual measured administration at its
 * selected relative interval. Partial daughters remain open to later cadence.
 */
export function closeRelativeAdministrationPoint(synsem: HpsgSynsem): HpsgSynsem {
  const { dose, schedule, method } = synsem.head;
  const temporal = synsem.valence.temporal;
  if (!dose || dose.attachmentClass === "procedure" || !schedule?.relativeAdministrationInterval ||
      schedule.count !== undefined || schedule.countMax !== undefined ||
      hasRecurringAdministrationSchedule(schedule) || schedule.timingCode ||
      schedule.duration !== undefined || schedule.durationMax !== undefined || schedule.durationUnit !== undefined ||
      schedule.boundsEnd || schedule.openEndedStart || temporal?.continuingOnset ||
      schedule.timingReference === "previous" || synsem.valence.prn) return synsem;
  const interval = temporal && singleDurationComplement(temporal, "relative-interval");
  const binding = dose.actionBinding, owner = binding?.administration ?? binding?.frame;
  if (!interval || !owner || !method || !selectedActionOwnsMethod(owner, method) ||
      synsem.valence.relativeInterval &&
        !(owner.span.start <= interval.sourceRange.start && interval.sourceRange.end <= owner.span.end))
    return synsem;
  return { ...synsem, head: { ...synsem.head, schedule: { ...schedule, count: 1 } } };
}

/** A selected administration quantity supplies its occurrence duration and
 * cardinality. NEXT contributes a typed single-day or continuing onset;
 * projection does not reinterpret rule names to supply these meanings.
 */
function composeOccurrenceSchedule(source: HpsgSynsem, closeRuntime: boolean): {
  schedule: HpsgScheduleFeature; singleDayDefault?: HpsgTemporalValence["singleDayDefault"]
} | undefined {
  const dose = source.head.dose;
  const schedule = source.head.schedule;
  const temporal = source.valence.temporal;
  const clinical = dose?.attachmentClass !== "procedure" ? dose?.clinicalQuantity : undefined;
  const dividedCount = clinical?.dividedDoseCount;
  const clinicalDuration = clinical?.administrationDuration;
  let result = schedule;
  let singleDayDefault: HpsgTemporalValence["singleDayDefault"];
  const writable = () => result = result === schedule ? { ...schedule } : result!;
  // Inherited cadence cannot turn the selected single NEXT occurrence into
  // a continuing course. Authored recurrence keeps its own temporal valence.
  if (temporal?.singleDayOnset && schedule?.phaseStartReference === "treatment-day-start" &&
      schedule.count === undefined && schedule.countMax === undefined &&
      !temporal.independentFrequency && !temporal.recurrenceRanges?.length &&
      (!schedule.timingReference || schedule.timingReference === "previous") &&
      !schedule.dayOfWeek?.length && !schedule.dayOfMonth?.length &&
      !schedule.calendarEvents?.length && schedule.weekdayOrdinal === undefined &&
      !schedule.cycleDayConstraint && !schedule.repeatCycle && !schedule.activityTiming?.length &&
      schedule.duration === undefined && schedule.durationMax === undefined && schedule.durationUnit === undefined &&
      !schedule.boundsEnd && !source.valence.prn) {
    const target = writable();
    if (schedule.timingReference === "previous" ||
        dividedCount === undefined && (hasGenericMealAnchor(schedule.when) ||
          schedule.eventAlternatives?.some(alternative => hasGenericMealAnchor(alternative.when)))) {
      // Generic or inherited positions close over one civil day; their
      // cardinality is resolved from the selected configured positions.
      target.duration = 1;
      target.durationUnit = FhirPeriodUnit.Day;
      singleDayDefault = "duration";
    } else {
      target.count = dividedCount ??
        Math.max(1, (schedule.when?.length ?? 0) + (schedule.timeOfDay?.length ?? 0));
      if (dividedCount === undefined) singleDayDefault = "count";
      if (dividedCount === undefined && schedule.eventAlternatives?.length) {
        // The selected single-day onset locates each option's own positions once.
        target.eventAlternatives = schedule.eventAlternatives.map(alternative => ({
          ...alternative, count: Math.max(1, alternative.when?.length ?? 0)
        }));
      }
    }
  }
  // Revisit only the provisional allowance when positions arrived after
  // the NEXT daughter. Explicit counts and divided quantities remain final.
  if (temporal?.singleDayDefault === "count" && schedule?.count === 1 &&
      schedule.countMax === undefined && dividedCount === undefined) {
    const positions = selectedNextDayEventCount(source);
    if (positions !== undefined) writable().count = positions;
  }
  if (clinicalDuration || schedule?.administrationDuration !== undefined || dividedCount !== undefined) {
    const target = writable();
    if (clinicalDuration) {
      target.administrationDuration = clinicalDuration.value;
      target.administrationDurationUnit = clinicalDuration.unit;
      target.administrationDurationComparator = clinicalDuration.comparator;
    }
    if (dividedCount !== undefined && target.frequency === 1 &&
        target.period === 1 && target.periodUnit === FhirPeriodUnit.Day) {
      target.frequency = dividedCount;
      target.timingCode = undefined;
    }
    const selectedRuntime = temporal?.durations?.find(value => value.selectedScope === "administration");
    const finiteOccurrence = dividedCount !== undefined || !selectedRuntime ||
      Boolean(dose && dose.attachmentClass !== "procedure") || selectedRuntime.pairedRange;
    // A measured run time states how long one administration takes. Its
    // default count must wait for the complete occurrence, whereas an
    // explicit divided count already belongs to the selected quantity.
    if ((closeRuntime || dividedCount !== undefined) && finiteOccurrence &&
        !hasRecurringAdministrationSchedule(target, dividedCount === undefined) &&
        !source.valence.prn && (dividedCount !== undefined || !temporal?.continuingOnset) &&
        (dividedCount !== undefined || target.timingReference !== "previous") &&
        target.count === undefined && target.countMax === undefined) target.count = dividedCount ?? 1;
  }
  return result === schedule ? undefined : { schedule: result!, singleDayDefault };
}

/** An authored recurrence refines this selected occurrence's provisional day
 * allowance. The constructor flag distinguishes it from an explicit count, so
 * an authored once/count daughter is never erased by a later cadence. */
export function refineSingleDayDefault(
  schedule: HpsgScheduleFeature | undefined, temporal: HpsgTemporalValence,
  explicit: HpsgScheduleFeature | undefined, explicitTemporal: HpsgTemporalValence | undefined
): { schedule: HpsgScheduleFeature; temporal: HpsgTemporalValence } | undefined {
  const kind = temporal.singleDayDefault;
  if (!kind || !schedule || !explicit || explicitTemporal?.singleDayDefault) return undefined;
  // Alternative Events have their own selected option allowances. This scalar
  // refinement leaves that separate constructor's option/Time identity intact.
  if (schedule.eventAlternatives?.length) return undefined;
  const recurrence = explicitTemporal?.independentCadence &&
    (explicitTemporal.independentFrequency || explicitTemporal.recurrenceRanges?.length) &&
    explicit.period !== undefined && explicit.periodUnit !== undefined;
  const allowance = kind === "count"
    ? explicit.count !== undefined || explicit.countMax !== undefined
    : explicit.duration !== undefined || explicit.durationMax !== undefined;
  if (!recurrence && !allowance) return undefined;
  const selected = { ...schedule };
  if (kind === "count") {
    delete selected.count;
  } else {
    delete selected.duration;
    delete selected.durationUnit;
  }
  return { schedule: selected, temporal: { ...temporal, singleDayDefault: undefined } };
}

/** The clause construction resolves occurrence and local duration valence before projection. */
export function selectClauseDurationSynsem(source: HpsgSynsem, closeRuntime = true): HpsgSynsem {
  const selected = composeOccurrenceSchedule(source, closeRuntime);
  if (!selected) return source;
  const { schedule, singleDayDefault } = selected;
  const previousOptions = source.head.schedule?.eventAlternatives;
  const currentOptions = schedule?.eventAlternatives;
  let events: HpsgEventSelection[] | undefined;
  if (previousOptions && currentOptions && currentOptions !== previousOptions) {
    const selected = source.cont.eventSelections;
    for (let index = 0; index < (selected?.length ?? 0); index++) {
      const event = selected![index];
      if (event.representation !== "schedule" ||
          event.timing?.schedule.eventAlternatives !== previousOptions) continue;
      // This constructor refines the very option array selected by this Event.
      // Keep its actual daughters/arguments/owner; only its option projection
      // acquires the occurrence allowance already present on the current HEAD.
      events ??= selected!.slice();
      events[index] = { ...event, timing: { ...event.timing,
        schedule: { ...event.timing.schedule, eventAlternatives: currentOptions } } };
    }
  }
  const synsem = { ...source, head: { ...source.head, schedule },
    ...(singleDayDefault ? { valence: { ...source.valence,
      temporal: { ...source.valence.temporal, singleDayDefault } } } : {}),
    ...(events ? { cont: { ...source.cont, eventSelections: events } } : {}) };
  return synsem;
}

/** Publish the original selected meaning on a Sign only when it changed. */
export function selectClauseDurationValence(sign: HpsgSign, closeRuntime = true): HpsgSign {
  const synsem = selectClauseDurationSynsem(sign.synsem, closeRuntime);
  if (synsem === sign.synsem) return sign;
  return { ...sign, synsem, fs: { ...sign.fs,
    features: { ...sign.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
}
