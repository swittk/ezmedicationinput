import { AdviceArgumentRole, FhirPeriodUnit, type TextRange } from "../types";
import type { HpsgSign, HpsgScheduleConstraintDaughter, HpsgScheduleFeature, HpsgSynsem, HpsgTemporalValence } from "./signature";

// Every modeled fact other than a bare clock point and its source/scope
// changes what executing a point would mean. Unknown provider annotations
// are not grammar facts. New native fields must explicitly join a category.
const additionalScheduleFacts = [
  "eventAlternatives", "cycleDayConstraint", "repeatCycle", "repeatCount", "unresolvedClock",
  "unresolvedCalendar", "unresolvedPhaseStart", "unplacedWindowVisit", "clockWindow", "weekdayOrdinal", "timingReference",
  "treatmentStartOffsetDays", "phaseStartReference", "timingCode", "count", "countMax",
  "duration", "durationMax", "durationUnit", "durationMaxUnit", "durationComparator",
  "administrationDuration", "administrationDurationMax", "administrationDurationComparator",
  "administrationDurationRange", "administrationDurationUnit", "administrationOffsetMinutes",
  "relativeAdministrationInterval", "boundsStart", "openEndedStart", "boundsEnd", "frequency",
  "frequencyWithinDay", "frequencyMax", "period", "periodMax", "periodUnit", "offset",
  "offsetMin", "offsetMax", "when", "dayOfWeek", "dayOfMonth", "calendarEvents",
  "activityTiming", "eventWindow", "occurrenceCap", "maxDosePerPeriod",
  "maxDosePerAdministration"
] as const satisfies readonly (keyof HpsgScheduleFeature)[];
type AssertComplete<T extends never> = T;
type CompleteScheduleFacts = AssertComplete<Exclude<keyof HpsgScheduleFeature,
  "attachmentClass" | "timeOfDay" | "sourceRanges" | "eventNouns" | (typeof additionalScheduleFacts)[number]>>;
const additionalFacts = new Set<string>(additionalScheduleFacts);

export function exactPointSchedule(schedule: HpsgScheduleFeature | undefined):
    schedule is HpsgScheduleFeature & { timeOfDay: string[] } {
  if (!schedule?.timeOfDay?.length) return false;
  for (const key in schedule)
    if (additionalFacts.has(key) && schedule[key as keyof HpsgScheduleFeature] !== undefined) return false;
  return true;
}

/** The original selector supplies either the weekday alone or its own
 * once-weekly cadence. A separate regimen frequency is not this daughter. */
export function selectedWeekdayDomain(s: HpsgSynsem): HpsgScheduleConstraintDaughter | undefined {
  const schedule = s.head.schedule, constraints = s.valence.temporal?.constraints;
  if (schedule?.dayOfWeek?.length !== 1 || constraints?.length !== 1) return;
  const day = constraints[0], value = day.value;
  if (day.selectedScope === "procedure" || value.dayOfWeek?.length !== 1 || value.dayOfWeek[0] !== schedule.dayOfWeek[0]) return;
  if (value.frequency === undefined && value.period === undefined && value.periodUnit === undefined ||
      value.frequency === 1 && value.period === 1 && value.periodUnit === FhirPeriodUnit.Week &&
      schedule.frequency === 1 && schedule.period === 1 && schedule.periodUnit === FhirPeriodUnit.Week) return day;
}

/** Each calendar member selects its own clock, not two occurrences of a
 * single shared clock or an undated companion. */
export function datedAndWeekdayClocks(fixed: HpsgSynsem, weekly: HpsgSynsem) {
  const one = fixed.head.schedule, other = weekly.head.schedule;
  if (one?.calendarEvents?.length !== 1 || one.dayOfWeek?.length || !other || other.calendarEvents?.length) return;
  const day = selectedWeekdayDomain(weekly), a = fixed.valence.temporal?.clocks, b = weekly.valence.temporal?.clocks;
  if (day && a?.length === 1 && b?.length === 1 && a[0].selectedScope === "administration" &&
      b[0].selectedScope === "administration" && a[0].values.length === 1 && b[0].values.length === 1 &&
      one.timeOfDay?.length === 1 && a[0].values[0] === one.timeOfDay[0] && other.timeOfDay?.length === 1 &&
      b[0].values[0] === other.timeOfDay[0] && a[0].values[0] !== b[0].values[0]) return { day, fixed: a[0], weekly: b[0] };
}

/** A labelled week may contain a shorter course or an explicit
 * whole week. Both ends of a duration range must fit that week. */
export function fitsNumberedWeek(course: HpsgScheduleFeature | undefined): boolean {
  if (!course?.duration || course.durationComparator !== undefined ||
      course.boundsStart !== undefined || course.boundsEnd !== undefined ||
      course.durationMaxUnit !== undefined) return false;
  if (course.durationUnit === FhirPeriodUnit.Week)
    return course.duration === 1 && course.durationMax === undefined;
  const end = course.durationMax ?? course.duration;
  return course.durationUnit === FhirPeriodUnit.Day && Number.isInteger(course.duration) &&
    Number.isInteger(end) && course.duration >= 1 && course.duration <= end && end <= 7;
}

/** Event choices locate the same occurrence as clock or event anchors.
 * Presence by itself does not establish an independent cadence. */
export function hasEventScheduleAnchor(schedule: HpsgScheduleFeature | undefined): boolean {
  return Boolean(schedule && (schedule.when?.length || schedule.timeOfDay?.length || schedule.eventAlternatives?.length));
}

/** Cadence or selected occurrence positions. A named-cycle maximum with no
 * authored days/start ordinal constrains treatment but does not locate it. */
export function hasRecurringTiming(
  schedule: HpsgScheduleFeature | undefined, positionsRepeat = true, includeWeekdays = true
): boolean {
  return Boolean(schedule && (
    schedule.frequency !== undefined ||
    schedule.frequencyMax !== undefined ||
    schedule.period !== undefined ||
    schedule.periodMax !== undefined ||
    includeWeekdays && schedule.dayOfWeek?.length ||
    positionsRepeat && hasEventScheduleAnchor(schedule) ||
    schedule.dayOfMonth?.length ||
    schedule.calendarEvents?.length && (positionsRepeat || schedule.calendarEvents.length !== 1) ||
    schedule.weekdayOrdinal !== undefined ||
    schedule.cycleDayConstraint?.days?.length ||
    schedule.cycleDayConstraint?.startDay !== undefined ||
    schedule.repeatCycle !== undefined
  ));
}

/** General recurrence presence also retains a named-cycle constraint without
 * local day positions. Keep this existing contract for recurrence consumers;
 * temporal attachment uses the narrower timing predicate above. */
export function hasRecurringSchedule(
  schedule: HpsgScheduleFeature | undefined, positionsRepeat = true, includeWeekdays = true
): boolean {
  return hasRecurringTiming(schedule, positionsRepeat, includeWeekdays) ||
    schedule?.cycleDayConstraint !== undefined;
}

/** A single dated clock locates an elapsed administration, including its
 * authored start date; it does not supply a repeat cadence. Independent
 * cadence, course bounds and additional slots retain recurring ownership. */
export function hasRecurringAdministrationSchedule(
  schedule: HpsgScheduleFeature | undefined, positionsRepeat = true
): boolean {
  const datedPoint = (schedule?.boundsStart?.length === 10 || schedule?.calendarEvents?.length === 1) &&
    !schedule.openEndedStart && schedule.timeOfDay?.length === 1 &&
    !schedule.when?.length && !schedule.boundsEnd && schedule.duration === undefined &&
    schedule.durationMax === undefined && schedule.durationUnit === undefined;
  return hasRecurringSchedule(schedule, positionsRepeat && !datedPoint);
}


/** An ordinal weekday's lexical frequency selects the calendar date, not
 * the number of separately declared doses on that date. */
export function ordinalWeekdaySelectorDefault(schedule: HpsgScheduleFeature,
  temporal: HpsgTemporalValence | undefined): temporal is HpsgTemporalValence {
  return schedule.frequency === 1 && schedule.weekdayOrdinal !== undefined &&
    (schedule.periodUnit === FhirPeriodUnit.Month || schedule.periodUnit === FhirPeriodUnit.Year) &&
    !!temporal?.weeklySelectorFrequency && !temporal.independentFrequency;
}

/** A fully recognized source nominal whose value cannot be executed. */
export function unresolvedAuthoredTime(row: HpsgScheduleConstraintDaughter): TextRange | undefined {
  const argument = row.argument, range = row.sourceRange;
  if (!argument?.authoredPhrase || argument.role !== AdviceArgumentRole.Time || !argument.text ||
      argument.span?.start !== range.start || argument.span.end !== range.end) return;
  for (const field in row.value) if (row.value[field as keyof HpsgScheduleFeature] !== undefined) return;
  return range;
}

/** Only original lexical Clock/Event values qualify this adjacency. It
 * does not resolve a selected Action or transfer its cadence. */
export function lexicalCompanionTime(sign: HpsgSign): boolean {
  const { head, valence, cont } = sign.synsem;
  const schedule = head.schedule;
  if (!schedule || head.dose || head.method || head.route || valence.site || valence.prn ||
      valence.instructionActions?.length || cont.coordinationMarker || cont.clinicalAdjunct ||
      schedule.timingReference || schedule.attachmentClass === "procedure" ||
      !schedule.when?.length && !schedule.timeOfDay?.length &&
      schedule.frequency === undefined && schedule.period === undefined && schedule.duration === undefined) return false;
  for (const selection of cont.eventSelections ?? [])
    if (selection.representation !== "schedule" || !selection.timing || selection.condition) return false;
  return true;
}

/** An occurrence constraint is its own original medication-wide feature.
 * Its cap cannot provide a cadence or satisfy a local procedure limit. */
export function selectedOccurrenceBoundRange(synsem: HpsgSynsem, scope: "medication" | "generic" = "medication"): TextRange | undefined {
  const cap = synsem.head.schedule?.occurrenceCap, maximum = synsem.head.schedule?.countMax;
  const constraints = synsem.valence.temporal?.constraints;
  if ((!cap && maximum === undefined) || !constraints) return;
  let selected: TextRange | undefined;
  for (const constraint of constraints) {
    const value = constraint.value.occurrenceCap, countMax = constraint.value.countMax;
    if (!value && countMax === undefined) continue;
    if (selected || constraint.occurrenceScope !== scope || scope === "generic" &&
        (constraint.owner || constraint.selectedScope || constraint.argument?.role !== AdviceArgumentRole.Time ||
         !constraint.argument.authoredPhrase || constraint.argument.span?.start !== constraint.sourceRange.start ||
         constraint.argument.span.end !== constraint.sourceRange.end) ||
        (value ? !cap || maximum !== undefined || countMax !== undefined || value.max !== cap.max ||
          value.period !== cap.period || value.periodUnit !== cap.periodUnit :
          cap || maximum === undefined || maximum !== countMax)) return;
    selected = constraint.sourceRange;
  }
  return selected;
}

/** A temporal nominal may carry its own bounded course. Both source
 * ranges must match the selected daughters, in their authored order. */
export function completeProcedureTimeRanges(
  ranges: readonly TextRange[] | undefined, duration?: TextRange
): ranges is readonly TextRange[] {
  return ranges?.length === (duration ? 2 : 1) &&
    (!duration || ranges[0].end <= duration.start &&
      ranges[1].start === duration.start && ranges[1].end === duration.end);
}

/** Only the actual selected date nominal can supply its authored range.
 * Its optional ordered duration or clock remains a distinct operand.
 * An explicit date coordinator belongs to this nominal when both selected
 * event daughters flank it, not to a free-standing positive dose choice. */
export function selectedProcedureDate(
  calendar: HpsgSynsem, schedule: HpsgScheduleFeature, duration?: TextRange, clock?: TextRange
): TextRange | undefined {
  const temporal = calendar.valence.temporal, events = schedule.calendarEvents;
  const ranges = schedule.sourceRanges, marker = calendar.cont.coordinationMarker;
  if (!ranges?.length || !(schedule.boundsStart || schedule.boundsEnd || events?.length) ||
      !Object.keys(schedule).every(key => schedule[key as keyof HpsgScheduleFeature] === undefined ||
        key === "sourceRanges" || key === "boundsStart" || key === "boundsEnd" || key === "calendarEvents" ||
        key === "attachmentClass" || clock && key === "timeOfDay" ||
        duration && (key === "duration" || key === "durationMax" || key === "durationUnit")) ||
      temporal && !Object.keys(temporal).every(key => temporal[key as keyof typeof temporal] === undefined ||
        duration && key === "durations" || clock && key === "clocks" ||
        key === "recurrenceRanges" && events?.length && temporal.recurrenceRanges?.length === 1 &&
          temporal.recurrenceRanges[0].start === ranges[0].start && temporal.recurrenceRanges[0].end === ranges[0].end))
    return undefined;
  const nominal = clock ? ranges.filter(range => range.start !== clock.start || range.end !== clock.end) : ranges;
  if (!marker && completeProcedureTimeRanges(nominal, duration)) return nominal[0];
  if (nominal.length !== 2 || duration || clock || nominal[0].end > nominal[1].start) return undefined;
  const link = marker?.sourceRange;
  if (marker ? marker.implicit || !link || events?.length !== 2 ||
        nominal[0].end > link.start || link.end > nominal[1].start :
      !schedule.boundsStart || !schedule.boundsEnd || events?.length) return undefined;
  return { start: nominal[0].start, end: nominal[1].end };
}
