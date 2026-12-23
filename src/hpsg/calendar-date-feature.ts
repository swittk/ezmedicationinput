import type { MedicationDateListMatch } from "../date-interpretation";
import type { HpsgScheduleFeature } from "./signature";

export function shiftCalendarIsoDate(value: string, days: number): string | undefined {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/u);
  if (!match) return undefined;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return undefined;
  date.setUTCDate(date.getUTCDate() + days);
  const year = String(date.getUTCFullYear());
  const monthValue = String(date.getUTCMonth() + 1);
  const dayValue = String(date.getUTCDate());
  const month = monthValue.length < 2 ? `0${monthValue}` : monthValue;
  const day = dayValue.length < 2 ? `0${dayValue}` : dayValue;
  return `${year}-${month}-${day}`;
}

/** The same resolved dates and inclusive bounds serve schedule and action Time. */
export function calendarDateSchedule(match: MedicationDateListMatch): HpsgScheduleFeature | undefined {
  let schedule: HpsgScheduleFeature | undefined;
  if (match.relation === "event") {
    schedule = { calendarEvents: match.events };
  } else {
    const event = match.events.length === 1 ? match.events[0] : undefined;
    if (!event) return;
    if (match.relation === "start-inclusive") {
      schedule = { boundsStart: event.isoDate };
    } else if (match.relation === "start-exclusive") {
      const start = shiftCalendarIsoDate(event.isoDate, 1);
      if (!start) return;
      schedule = { boundsStart: start };
    } else if (match.relation === "end-inclusive") {
      schedule = { boundsEnd: event.isoDate };
    } else if (match.relation === "end-exclusive") {
      const end = shiftCalendarIsoDate(event.isoDate, -1);
      if (!end) return;
      schedule = { boundsEnd: end };
    }
  }
  return schedule;
}

