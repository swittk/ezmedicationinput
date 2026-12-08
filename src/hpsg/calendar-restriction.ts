import { FhirDayOfWeek } from "../types";
import { equalStructuredValues } from "../stable-structure";
import { hasRecurringSchedule } from "./schedule-recurrence";
import type {
  HpsgClinicalAdjunctFeature,
  HpsgScheduleConstraintDaughter,
  HpsgScheduleFeature
} from "./signature";

const ALL_DAYS: readonly FhirDayOfWeek[] = [
  FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday,
  FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday, FhirDayOfWeek.Saturday,
  FhirDayOfWeek.Sunday
];

/** The selected calendar adjunct restricts this mother's administration schedule.
 * Authored positive weekdays remain on their actual constraint daughters, so
 * a later weekday daughter cannot union with an earlier derived complement.
 * The negative facts remain independently available on the selected adjunct.
 */
export function selectCalendarRestriction(
  schedule: HpsgScheduleFeature | undefined,
  adjunct: HpsgClinicalAdjunctFeature | undefined,
  constraints: readonly HpsgScheduleConstraintDaughter[] | undefined
): HpsgScheduleFeature | undefined {
  if (!schedule || schedule.attachmentClass === "procedure" || !adjunct) return schedule;
  let selected = schedule;
  if (adjunct.excludedWeekdays?.length) {
    let authoredDays: FhirDayOfWeek[] | undefined;
    for (const constraint of constraints ?? []) {
      if (constraint.selectedScope === "procedure") continue;
      for (const day of constraint.value.dayOfWeek ?? []) {
        authoredDays ??= [];
        if (authoredDays.indexOf(day) < 0) authoredDays.push(day);
      }
    }
    const domain = authoredDays ?? (hasRecurringSchedule(schedule, true, false)
      ? ALL_DAYS : undefined);
    const allowed = domain?.filter(day => adjunct.excludedWeekdays!.indexOf(day) < 0);
    // Keep a fully excluded authored domain visible. The selected exclusion
    // still makes it non-executable; an empty complement cannot create a cadence.
    const dayOfWeek = allowed?.length ? allowed : authoredDays;
    if (!equalStructuredValues(dayOfWeek, schedule.dayOfWeek)) {
      selected = { ...selected };
      if (dayOfWeek) selected.dayOfWeek = dayOfWeek;
      else delete selected.dayOfWeek;
    }
  }
  if (adjunct.excludedDates?.length && schedule.calendarEvents?.length) {
    const calendarEvents = schedule.calendarEvents.filter(event =>
      adjunct.excludedDates!.indexOf(event.isoDate) < 0);
    // A fully excluded explicit date list stays bounded by its authored dates.
    if (calendarEvents.length && calendarEvents.length !== schedule.calendarEvents.length) {
      if (selected === schedule) selected = { ...schedule };
      selected.calendarEvents = calendarEvents;
    }
  }
  return selected;
}
