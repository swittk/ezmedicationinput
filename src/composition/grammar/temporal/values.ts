import {occurrenceCountLabels} from "../../../locale-realization";
import {getRegisteredSigLocalizations,registeredNativeClauseRendering} from "../../../localization-registry";
import {eventTimingNominalFacts} from "../../../event-timing-expression";
import {registeredInstructionActionLocaleAdapters} from "../../../instruction-locale-providers";
import {cadenceTimeArgument} from "../../../hpsg/cadence-argument";
import {compatibleDomains,timeDomain} from "./domain";
import type { HpsgScheduleFeature } from "../../../hpsg/signature";
import type { AdviceArgument, TextRange } from "../../../types";
import {port,type KeyPart} from "../../kernel";
import type {CompositionMember} from "../../domain";
export const timedMemberPort=port<CompositionMember>("time.bound-member",m=>m.key);

/** Civil periods have named daily positions, unlike an elapsed interval in hours. */
export const isCivilFrequencyUnit=(u:import("../../../types").FhirPeriodUnit)=>u==="d"||u==="wk"||u==="mo"||u==="a";
/** Independent modifier slots; a dose ceiling is neither a dose nor a frequency. */
export const enum TimeSlot {
  Cadence=1, Clock=2, Anchor=4, Calendar=8, Count=16, Course=32,
  OccurrenceDuration=64, OccurrenceLimit=128, DoseLimit=256, Window=512,
  Relative=1024, Reference=2048, Cycle=4096, Start=8192, End=16384, Exclusion=32768
}
export interface TimeDaughter { readonly coordinatedClock?:import("../../../hpsg/signature").HpsgScheduleConstraintDaughter["coordinatedClock"]; readonly nonCalendarOutcome?:(import("../../../hpsg/signature").HpsgInstructionFeature & {readonly text:string}); /** Explicitly marked as requiring review; not an independently executable cadence. */
  readonly reviewRange?:TextRange; readonly courseOrigin?:import("../../../hpsg/signature").HpsgDurationComplement; readonly value:HpsgScheduleFeature; readonly sourceRange:TextRange; readonly argument:AdviceArgument }
/** An authored interval measures the distance between positions, not how
 * many actions may occur in it. A weekday may supply the unit of "every"
 * even when the operator's own surface contains neither a number nor unit. */
export function measuredIntervalTime(t:TimeValue):TimeValue{
 const interval=t.magnitude;
 if(!interval||!t.daughters)return t;
 const quantity=interval.high===undefined?{value:interval.value,unit:interval.unit}:
   {range:{low:interval.value,high:interval.high},unit:interval.unit};
 return {...t,daughters:t.daughters.map(d=>({...d,argument:{...d.argument,normalized:"recurrence-interval",quantity}}))};
}
/** A cadence attached to a local instruction is still its complete original
 * recurrence, not a point Event. Construct the same typed argument used for
 * lexical and composed cadences without reading the patient's text again. */
export function selectedLocalTimeArgument(d:TimeDaughter):AdviceArgument{
 const a=d.argument,when=d.value.when,window=d.value.clockWindow;
 if(window?.endInclusive){
  // A complete, selected civil range is a local Time argument, not two
  // independent visits. Let each locale render the same two actual values.
  const labels:Record<string,string>={};for(const l of getRegisteredSigLocalizations()){
   const timing=registeredNativeClauseRendering(l)?.timing;
   if(timing)labels[l.locale]=timing.unmeasuredClockWindow(window.start,window.end);
  }
  if(Object.keys(labels).length)return {...a,normalized:window.start+"–"+window.end,i18n:labels,authoredPhrase:true};
 }
 // A procedural cap is a true Number per period, not a point with unit "1".
 // Selected Time and ordinary capped Repeat share the same wire argument.
 if(d.value.occurrenceCap)return {...a,quantity:undefined,occurrenceCap:d.value.occurrenceCap,authoredPhrase:true};
 const count=d.value.count??d.value.countMax;
 if(count!==undefined&&a.quantity){
  // A number of visits is not a dose or clock unit. Preserve the selected
  // whole-course vs upper-bound distinction on this original local instruction.
  const upper=d.value.countMax!==undefined,labels=occurrenceCountLabels(count,upper?"maximum":"bounded");
  return {...a,authoredPhrase:true,normalized:labels.en,i18n:labels,quantity:upper?{value:count,comparator:"<="}:{value:count}};
 }

 // These registered event codes encode the complete governed position
 // (e.g. ACV = before dinner), not the nominal that follows “before”.
 // Leave quantities, offsets, ranges and caller-supplied wording alone.
 // The graph has no dedicated dosage-maximum argument. Keep the entire
 // selected local bound, including the denominator, instead of rendering
 // its numerator as if it were a clock. This is never a standing dosage cap.
 if(d.value.maxDosePerPeriod?.length||d.value.maxDosePerAdministration)return {...a,authoredPhrase:true};
 if(when?.length===1&&a.normalized===when[0]&&a.relation&&!a.quantity&&!a.authoredPhrase&&!a.i18n&&
    d.value.offset===undefined&&d.value.offsetMin===undefined&&d.value.offsetMax===undefined){
  const labels:Record<string,string>={},nominal=eventTimingNominalFacts(when[0]);
  // An ungoverned position such as HS does not itself encode "before".
  // Its registered full position ("at bedtime") cannot replace a distinct
  // authored governor. The ordinary renderer composes that relation and noun.
  if(nominal.relation!==a.relation)return a;
  for(const provider of registeredInstructionActionLocaleAdapters()){
   const label=provider.eventPositionTerms?.[when[0]];if(label)labels[provider.locale]=label;
  }
  if(Object.keys(labels).length)return {...a,normalized:nominal.nominalEvent,authoredPhrase:true,i18n:labels};
 }
 return timeSlots(d.value)===TimeSlot.Cadence&&!a.relation&&!a.quantity&&!a.normalized
   ?cadenceTimeArgument(d.value,d.sourceRange,a.text):a;
}
export interface TimeValue {
  /** Original meal noun and, for an overtly governed event, its selected
   * preposition. Only a bare argument in this same coordination can reuse it. */
  readonly mealArgument?:{
    readonly meal:import("../../../types").EventTiming;
    readonly noun:import("../action/terms").Source;
    readonly requiresMealHead?:true;
    readonly governor?:{readonly relation:import("./events").MealRelation;readonly source:import("../action/terms").Source;readonly compoundMealHead?:import("../action/terms").Source["first"];readonly displacement?:TimeValue["magnitude"]};
  };
  readonly calendarRestriction?:import("../../../hpsg/signature").HpsgClinicalAdjunctFeature;
  /** Source-qualified selector supplies this cadence only in the absence of
   * a separately authored frequency. It is not an occupied cadence slot. */
  readonly defaultCadence?:HpsgScheduleFeature;
  /** The civil period alone supplied its default visit count/code. Explicit
   * visit positions fill that slot; an authored count or code never yields. */
  readonly implicitCivilVisits?:boolean;
  /** Bare serial punctuation lists timing opportunities; it does not alone
   * require several visits in a non-daily period. */
  readonly serialOpportunities?:boolean;
  /** Distinct authored clock and named positions joined within ONE conjunctive arm. */
  readonly jointVisitCount?:number;
  /** An ordinal civil position (e.g. last Friday) is relative to its
   * named calendar unit, unlike ordinary weekday or month-day membership. */
  readonly calendarBasis?:{readonly cadence:HpsgScheduleFeature;readonly firstDate?:string;readonly obligatoryDays?:number};
  readonly lexicalSource?:import("../action/terms").Source;
  readonly daughters?:readonly TimeDaughter[];
  /** Original quantified period; a course retains its authored unit, not its frequency-normalized equivalent. */
  readonly magnitude?:{readonly comparator?:"<="|">=";readonly value:number;readonly high?:number;readonly unit:import("../../../types").FhirPeriodUnit;readonly source:import("../action/terms").Source};
  readonly schedule: HpsgScheduleFeature;
  readonly slots: number;
  readonly range: TextRange;
  /** Original lexical source object(s), in source order. */
  readonly eventHead?:string;
  readonly origins: readonly KeyPart[];
}
export function timeSlots(t: HpsgScheduleFeature): number {
  let m=0;
  if (t.period !== undefined || t.frequency !== undefined || t.frequencyMax !== undefined || t.periodMax !== undefined || t.timingCode) m |= TimeSlot.Cadence;
  if (t.timeOfDay?.length || t.unresolvedClock) m |= TimeSlot.Clock;
  if (t.when?.length || t.activityTiming?.length || t.offset !== undefined || t.offsetMin !== undefined || t.offsetMax !== undefined) m |= TimeSlot.Anchor;
  if (t.dayOfWeek?.length || t.dayOfMonth?.length || t.calendarEvents?.length || t.weekdayOrdinal || t.unresolvedCalendar) m |= TimeSlot.Calendar;
  if (t.count !== undefined || t.countMax !== undefined) m |= TimeSlot.Count;
  if (t.duration !== undefined || t.durationMax !== undefined) m |= TimeSlot.Course;
  if (t.boundsStart || t.openEndedStart) m |= TimeSlot.Start;
  if (t.boundsEnd) m |= TimeSlot.End;
  if (t.administrationDuration !== undefined || t.administrationDurationMax !== undefined || t.administrationDurationRange) m |= TimeSlot.OccurrenceDuration;
  if (t.occurrenceCap) m |= TimeSlot.OccurrenceLimit;
  if (t.maxDosePerPeriod?.length || t.maxDosePerAdministration) m |= TimeSlot.DoseLimit;
  if (t.clockWindow || t.eventWindow) m |= TimeSlot.Window;
  if (t.relativeAdministrationInterval || t.administrationOffsetMinutes !== undefined || t.phaseStartReference || t.treatmentStartOffsetDays !== undefined || t.unresolvedPhaseStart) m |= TimeSlot.Relative;
  if (t.timingReference) m |= TimeSlot.Reference;
  if (t.repeatCycle || t.repeatCount !== undefined || t.cycleDayConstraint) m |= TimeSlot.Cycle;
  return m;
}
export function timeMeet(a: TimeValue,b: TimeValue): TimeValue | undefined {
  const x=a.schedule, y=b.schedule;
  if (!compatibleDomains(timeDomain(x,a.slots),timeDomain(y,b.slots)))return;
  // Unresolved temporal references bind only after the predecessor is selected.
  // Never flatten a completed dated clock into another unrelated dated group.
  const schedule={...x};
  for (const field of Object.keys(y) as (keyof HpsgScheduleFeature)[]) {
    if (field === "sourceRanges" || y[field] === undefined) continue;
    Object.assign(schedule,{[field]:y[field]});
  }
  if(schedule.boundsStart && schedule.boundsEnd && schedule.boundsStart>schedule.boundsEnd)return;
  schedule.sourceRanges=[...(x.sourceRanges??[a.range]),...(y.sourceRanges??[b.range])];
  return {schedule,slots:a.slots|b.slots,range:{start:Math.min(a.range.start,b.range.start),end:Math.max(a.range.end,b.range.end)},
    daughters:joinDaughters(a,b),origins:[...a.origins,...b.origins]};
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
  return {schedule,slots:a.slots,range:{start:a.range.start,end:b.range.end},daughters:joinDaughters(a,b),origins:[...a.origins,marker,...b.origins]};
}
function orderedUnion<T>(a:T[],b:T[]):T[] {
  const result=a.slice(),known=new Set(a);
  for(const x of b) if(!known.has(x)){result.push(x);known.add(x);}
  return result;
}

function joinDaughters(a:TimeValue,b:TimeValue){return a.daughters && b.daughters ? [...a.daughters,...b.daughters] : a.daughters??b.daughters;}
