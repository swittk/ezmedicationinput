import type { HpsgScheduleFeature, HpsgSign } from "../../../hpsg/signature";
import type { TextRange } from "../../../types";
import type { KeyPart } from "../../kernel";

/** Independent modifier slots; a dose ceiling is neither a dose nor a frequency. */
export const enum TimeSlot {
  Cadence=1, Clock=2, Anchor=4, Calendar=8, Count=16, Course=32,
  OccurrenceDuration=64, OccurrenceLimit=128, DoseLimit=256, Window=512,
  Relative=1024, Reference=2048, Cycle=4096
}
export interface TimeValue {
  readonly schedule: HpsgScheduleFeature;
  readonly slots: number;
  readonly range: TextRange;
  /** Original lexical source object(s), in source order. */
  readonly origins: readonly KeyPart[];
}
export function timeSlots(t: HpsgScheduleFeature): number {
  let m=0;
  if (t.period !== undefined || t.frequency !== undefined || t.frequencyMax !== undefined || t.periodMax !== undefined || t.timingCode) m |= TimeSlot.Cadence;
  if (t.timeOfDay?.length || t.unresolvedClock) m |= TimeSlot.Clock;
  if (t.when?.length || t.activityTiming?.length || t.offset !== undefined || t.offsetMin !== undefined || t.offsetMax !== undefined) m |= TimeSlot.Anchor;
  if (t.dayOfWeek?.length || t.dayOfMonth?.length || t.calendarEvents?.length || t.weekdayOrdinal || t.unresolvedCalendar) m |= TimeSlot.Calendar;
  if (t.count !== undefined || t.countMax !== undefined) m |= TimeSlot.Count;
  if (t.duration !== undefined || t.durationMax !== undefined || t.boundsStart || t.boundsEnd || t.openEndedStart) m |= TimeSlot.Course;
  if (t.administrationDuration !== undefined || t.administrationDurationMax !== undefined || t.administrationDurationRange) m |= TimeSlot.OccurrenceDuration;
  if (t.occurrenceCap) m |= TimeSlot.OccurrenceLimit;
  if (t.maxDosePerPeriod?.length || t.maxDosePerAdministration) m |= TimeSlot.DoseLimit;
  if (t.clockWindow || t.eventWindow) m |= TimeSlot.Window;
  if (t.relativeAdministrationInterval || t.administrationOffsetMinutes !== undefined || t.phaseStartReference || t.treatmentStartOffsetDays !== undefined || t.unresolvedPhaseStart) m |= TimeSlot.Relative;
  if (t.timingReference) m |= TimeSlot.Reference;
  if (t.repeatCycle || t.repeatCount !== undefined || t.cycleDayConstraint) m |= TimeSlot.Cycle;
  return m;
}
/** A selector's generated weekly default is not an authored cadence. Meeting an
 * independent Q8/BID keeps it and the Day, rather than overwriting either. */
export function timeFromLexical(sign: HpsgSign): TimeValue | undefined {
  const s=sign.synsem.head.schedule, t=sign.synsem.valence.temporal;
  if (sign.type !== "schedule-sign" || !s || s.eventAlternatives?.length ||
      sign.synsem.head.dose || sign.synsem.valence.instructionActions?.length || !sign.tokens.length) return;
  const schedule=t?.weeklySelectorFrequency && s.dayOfWeek?.length && !t.independentCadence
    ? omitCadence(s) : s;
  const slots=timeSlots(schedule);
  if (!slots) return;
  const range={start:sign.tokens[0].sourceStart,end:sign.tokens[sign.tokens.length-1].sourceEnd};
  return { schedule,slots,range,origins:[sign] };
}
function omitCadence(s: HpsgScheduleFeature): HpsgScheduleFeature {
  const {frequency, frequencyMax,period,periodMax,periodUnit,timingCode, ...rest}=s;
  return rest;
}
export function timeMeet(a: TimeValue,b: TimeValue): TimeValue | undefined {
  if (a.slots & b.slots) return;
  const x=a.schedule, y=b.schedule;
  if (x.attachmentClass && y.attachmentClass && x.attachmentClass !== y.attachmentClass) return;
  if (x.timingReference === "previous-weekday-complement" && y.dayOfWeek || y.timingReference === "previous-weekday-complement" && x.dayOfWeek) return;
  // Unresolved temporal references bind only after the predecessor is selected.
  // Never flatten a completed dated clock into another unrelated dated group.
  const schedule={...x};
  for (const field of Object.keys(y) as (keyof HpsgScheduleFeature)[]) {
    if (field === "sourceRanges" || y[field] === undefined) continue;
    Object.assign(schedule,{[field]:y[field]});
  }
  schedule.sourceRanges=[...(x.sourceRanges??[a.range]),...(y.sourceRanges??[b.range])];
  return {schedule,slots:a.slots|b.slots,range:{start:Math.min(a.range.start,b.range.start),end:Math.max(a.range.end,b.range.end)},
    origins:[...a.origins,...b.origins]};
}
/** Only genuinely list-valued operands may be jointly selected. A range, an
 * event-relative offset and a calendar choice are not lists of point visits. */
export function timeConjunct(a: TimeValue,b: TimeValue, marker: object): TimeValue | undefined {
  const x=a.schedule,y=b.schedule;
  let schedule:HpsgScheduleFeature;
  if (a.slots!==b.slots) return;
  if (a.slots===TimeSlot.Calendar && x.dayOfWeek?.length && y.dayOfWeek?.length && !x.weekdayOrdinal && !y.weekdayOrdinal)
    schedule={dayOfWeek:orderedUnion(x.dayOfWeek,y.dayOfWeek)};
  else if (a.slots===TimeSlot.Clock && x.timeOfDay?.length && y.timeOfDay?.length)
    schedule={timeOfDay:orderedUnion(x.timeOfDay,y.timeOfDay)};
  else if (a.slots===TimeSlot.Anchor && x.when?.length && y.when?.length && x.offset===y.offset && x.offsetMin===y.offsetMin && x.offsetMax===y.offsetMax)
    schedule={...x,when:orderedUnion(x.when,y.when)};
  else return;
  schedule.sourceRanges=[...(x.sourceRanges??[a.range]),...(y.sourceRanges??[b.range])];
  return {schedule,slots:a.slots,range:{start:a.range.start,end:b.range.end},origins:[...a.origins,marker,...b.origins]};
}
function orderedUnion<T>(a:T[],b:T[]):T[] {
  const result=a.slice(),known=new Set(a);
  for(const x of b) if(!known.has(x)){result.push(x);known.add(x);}
  return result;
}
