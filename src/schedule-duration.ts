import type { CanonicalSigClause } from "./types";

// Pure calendar arithmetic over a canonical schedule, shared by every producer
// and projector; it owns no sequencing or source wording.

/** Whether the authored endpoints identify one exact course duration. */
export function hasExactScheduleDuration(
  schedule: CanonicalSigClause["schedule"]
): schedule is NonNullable<CanonicalSigClause["schedule"]> & { duration: number } {
  return Boolean(schedule && schedule.duration !== undefined &&
    !schedule.durationComparator && !schedule.durationMaxComparator &&
    (!schedule.durationIsRange || schedule.durationMax !== undefined) &&
    (schedule.durationMax === undefined || schedule.durationMax === schedule.duration &&
      (!schedule.durationMaxUnit || schedule.durationMaxUnit === schedule.durationUnit)));
}

/**
 * A date-anchored whole-day or calendar-month duration has one inclusive window.
 * Its exclusive end is also the next phase's start on a selected sequence.
 */
export function anchoredScheduleDurationEnd(
  schedule: CanonicalSigClause['schedule'],
  boundary: "inclusive" | "exclusive" = "inclusive"
): string | undefined {
  if (!hasExactScheduleDuration(schedule) || !schedule.boundsStart) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(schedule.boundsStart) || schedule.duration <= 0) {
    return undefined;
  }
  const date = new Date(`${schedule.boundsStart}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return undefined;
  const lastDayOffset = boundary === "inclusive" ? 1 : 0;
  const months = schedule.durationUnit === 'mo' ? schedule.duration :
    schedule.durationUnit === 'a' ? schedule.duration * 12 : undefined;
  if (months !== undefined) {
    if (!Number.isInteger(months)) return undefined;
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + months);
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    // Clamp the exclusive anniversary before converting it to an inclusive day.
    date.setUTCDate(Math.min(day, lastDay) - lastDayOffset);
  } else {
    const factor = schedule.durationUnit === 'd' ? 1 : schedule.durationUnit === 'wk' ? 7 : undefined;
    if (factor === undefined || !Number.isInteger(schedule.duration * factor)) return undefined;
    date.setUTCDate(date.getUTCDate() + schedule.duration * factor - lastDayOffset);
  }
  return date.toISOString().slice(0, 10);
}
