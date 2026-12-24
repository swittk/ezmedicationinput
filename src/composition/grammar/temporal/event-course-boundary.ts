/** A named clinical activity can bound treatment without supplying a civil
 * date or a standing clock. Only an original registered noun is eligible.
 * "at dialysis" alone is not "starting at dialysis". */
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,lexRead,lexicalVocabulary,literal,oneOf,slot,tokenText} from "../../bounded";
import {is,type Port} from "../../kernel";
import {OPEN_ENDED_COURSE_END_LEADS} from "../../../hpsg/lexical-classes";
import {AdviceArgumentRole as R} from "../../../types";
import type {CanonicalBoundary} from "../../../canonical/course";
import type {Token} from "../../../parser-state";
import type {LocalNominal,Source} from "../action/terms";
import {nominalDeterminer,determined} from "../nominal/determiner";
import {courseStartGovernor} from "./phase-reference";
import type {TimingAtom} from "./intersection";
import {TimeSlot,type TimeValue} from "./values";
type Edge="date-start"|"date-end";
const nominal=boundedPort<{},LocalNominal>("course.registered-event-nominal",{});
type Occurrence={noun:LocalNominal;position?:TimeValue};
const occurrence=boundedPort<{},Occurrence>("course.selected-event-occurrence",{});
export function courseEventNominalRules(named:Port<{},LocalNominal>){return [
 deriveUnary({id:"course.original-event-nominal",input:named,out:nominal,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"course.determined-event-nominal",left:nominalDeterminer,right:named,out:nominal,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)})];}
const vocabulary=lexicalVocabulary([...OPEN_ENDED_COURSE_END_LEADS],s=>[s],tokenText<Token>("canonical","lower"));
export const until=boundedPort<{},Source>("course.original-event-end",{},declaredLexical(vocabulary,{},lexRead("source"),{source:"occurrence"}));
export const eventBoundGovernors=[until];
const lead=boundedPort<{kind:Edge},Source>("course.event-boundary-head",{kind:oneOf("date-start","date-end")});
function span(a:Source,b:Source):Source{const range={start:a.range.start,end:b.range.end};return {...a,last:b.last,range,text:a.input.slice(range.start,range.end)};}
function meaning(start:boolean,op:Source,{noun:n,position:p}:Occurrence):TimeValue{
 const range={start:op.range.start,end:p?.range.end??n.source.range.end};
 const text=op.input.slice(range.start,range.end),a=n.argument;
 const eventText=p?op.input.slice(n.source.range.start,range.end):a.text;
 const source=p?p.lexicalSource&&{...span(op,p.lexicalSource),range,text}:span(op,n.source);
 const bound:CanonicalBoundary={anchor:a.coding?.code?"coded-event":"unresolved",description:text,
  ...(a.coding?.code?{selectedEventSpan:{...range,coding:{system:a.coding.system,code:a.coding.code}},contextCode:{text:eventText,i18n:p?undefined:a.i18n,coding:a.codings??[a.coding]}}:{})};
 const schedule={sourceRanges:[range]};
 return {range,schedule,lexicalSource:source,origins:[op.first,n.source.first,n.source.last,...p?.origins??[]],slots:start?TimeSlot.Start:TimeSlot.End,
  calendarRestriction:{...(start?{courseStart:bound}:{courseEnd:bound}),localRanges:[range],evidence:[{rule:"course.event-boundary",kind:"course-boundary",ranges:[range]}]},
  daughters:[{value:schedule,sourceRange:range,argument:{role:R.Time,text,span:range,authoredPhrase:true}}]};
}
export function eventBoundRules(out:Port<{readonly kind:TimingAtom},TimeValue>,prep:Port<{readonly kind:TimingAtom},Source>,positions:Port<{readonly kind:TimingAtom},TimeValue>){return [
 deriveUnary({id:"course.original-event-occurrence",input:nominal,out:occurrence,assign:{},selectedInputs:"left",realize:(_f,n)=>({noun:n.value})}),
 // Attachment to a named event is local. A preceding independent clock
 // or a clock outside the event noun cannot qualify this occurrence.
 deriveBinary({id:"course.locally-positioned-event",left:nominal,right:positions,out:occurrence,rightRequires:[is(slot(positions,"kind"),"clock")],assign:{},selectedInputs:"both",realize:(_f,n,p)=>({noun:n.value,position:p.value})}),
 deriveUnary({id:"course.event-start-head",input:courseStartGovernor,out:lead,assign:{kind:literal("date-start")},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveUnary({id:"course.event-end-head",input:until,out:lead,assign:{kind:literal("date-end")},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveBinary({id:"course.event-start-preposition",left:courseStartGovernor,right:prep,out:lead,assign:{kind:literal("date-start")},selectedInputs:"both",realize:(_f,h,p)=>span(h.value,p.value)}),
 deriveBinary({id:"course.event-boundary",left:lead,right:occurrence,out,assign:{kind:fromLeft("kind")},selectedInputs:"both",realize:(f,h,n)=>meaning(f.kind==="date-start",h.value,n.value)})];}
