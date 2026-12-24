import {boundedPort,deriveBinary,deriveUnary,slot,literal} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import {actionSlots,openActionSlots} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import type {OccurrenceCount} from "../quantity/occurrence-count";
import type {Source} from "../action/terms";
import {AdviceArgumentRole} from "../../../types";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";
import {type TimeValue,timeSlots,TimeSlot} from "./values";

/** An unqualified occurrence adverb modifies the same positive Action's
 * visits. It is not a free-standing whole-course ceiling. An overt
 * “only once” remains the independent, unconditional whole-course count. */
interface OccurrenceWord {readonly source:Source;readonly exclusive:boolean}
const selectedWord=boundedPort<{},OccurrenceWord>("time.occurrence-adverb",{});
export function unmarkedOccurrenceWord(word:Port<{single:boolean},OccurrenceCount>,exclusive:Port<Record<never,never>,Source>){
 return [
  deriveUnary({id:"bound.single-adverb",input:word,out:selectedWord,requires:[is(slot(word,"single"),true)],assign:{},selectedInputs:"left",realize:(_f,w)=>({source:w.value.source,exclusive:false})}),
  deriveUnary({id:"bound.exclusive-adverb",input:exclusive,out:selectedWord,assign:{},selectedInputs:"left",realize:(_f,w)=>({source:w.value,exclusive:true})}),
  deriveBinary({id:"bound.unqualified-one-treatment",left:actionSlots,right:selectedWord,out:openActionSlots,
   leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),true),isOneOf(slot(actionSlots,"basis"),"ordinary","allocated"),is(slot(actionSlots,"selectedOccurrenceWord"),false)],
   assign:{...forwardSlots(),selectedOccurrenceWord:literal(true)},selectedInputs:"both",realize:(_f,a,n)=>({...a.value,occurrenceWord:n.value})})
 ];
}
/** With a real period the adverb distributes over the period; with no
 * period it denotes one treatment. Actual bound, rate, clock and runtime
 * daughters retain their own owners and are never inferred from the word. */
export function withOccurrenceWord(standing:TimeValue|undefined,{source,exclusive}:OccurrenceWord):TimeValue{
 const measured=standing?.schedule,perPeriod=!exclusive&&!!(standing&&((standing.slots&TimeSlot.Cadence)||standing.calendarBasis||standing.defaultCadence));
 const atom:HpsgScheduleFeature=perPeriod?{frequency:1}:{count:1},range=source.range;
 const evidence={value:atom,sourceRange:range,argument:{role:AdviceArgumentRole.Time,span:range,text:source.text}};
 const before=!standing||range.start<standing.range.start;
 const ds=standing?.daughters??[],origins=standing?.origins??[],ranges=standing?.schedule.sourceRanges??[];
 const schedule={...atom,...measured,sourceRanges:before?[range,...ranges]:[...ranges,range]};
 return {...standing,schedule,slots:timeSlots(schedule),range:standing?{start:Math.min(range.start,standing.range.start),end:Math.max(range.end,standing.range.end)}:range,
  origins:before?[source.first,...origins]:[...origins,source.first],daughters:before?[evidence,...ds]:[...ds,evidence]};
}
