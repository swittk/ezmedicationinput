import { FhirPeriodUnit } from "../types";
import type { HpsgScheduleFeature, HpsgTemporalValence } from "./signature";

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
