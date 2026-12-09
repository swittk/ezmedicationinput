import type { HpsgScheduleFeature } from "./signature";

/** Event choices locate the same occurrence as clock or event anchors.
 * Presence by itself does not establish an independent cadence. */
export function hasEventScheduleAnchor(schedule: HpsgScheduleFeature | undefined): boolean {
  return Boolean(schedule && (schedule.when?.length || schedule.timeOfDay?.length || schedule.eventAlternatives?.length));
}

/** Read the selected schedule directly; calendar restriction can ignore only
 * its derived weekday field without copying the native schedule. */
export function hasRecurringSchedule(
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
    schedule.cycleDayConstraint !== undefined ||
    schedule.repeatCycle !== undefined
  ));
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

