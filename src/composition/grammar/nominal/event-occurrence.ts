/** A registered activity can own a civil point without becoming a medication
 * visit. Selection of its use as a purpose or boundary belongs to its parent. */
import {boundedPort,deriveBinary,deriveUnary,literal,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import {nominalDeterminer,determined} from "./determiner";
import {originalDaypart} from "../temporal/events";
import {civilClock} from "../temporal/civil-window";
import type {TimingAtom} from "../temporal/intersection";
import type {TimeValue} from "../temporal/values";
import type {LocalNominal,Source} from "../action/terms";
import {positionedActivityLabels} from "../../../locale-realization";
export interface Occurrence {noun:LocalNominal;position?:TimeValue}
const nominal=boundedPort<{},LocalNominal>("course.registered-event-nominal",{});
export const eventOccurrence=boundedPort<{},Occurrence>("course.selected-event-occurrence",{});
export const qualifiedEvent=boundedPort<{},Occurrence>("nominal.position-qualified-event",{});
export function span(a:Source,b:Source):Source{const range={start:a.range.start,end:b.range.end};return {...a,last:b.last,range,text:a.input.slice(range.start,range.end)};}
function located(n:LocalNominal,t:TimeValue,preposed:boolean):Occurrence{
 const time=t.lexicalSource!,first=preposed?time:n.source,last=preposed?n.source:time,s=span(first,last);
 // The selected position may include its own governor outside the clock's
 // lexical nucleus. Its original selected range owns those characters too.
 const range={start:Math.min(n.source.range.start,t.range.start),end:Math.max(n.source.range.end,t.range.end)},text=s.input.slice(range.start,range.end);
 const labels=positionedActivityLabels(n.argument.i18n,t.schedule.timeOfDay?.[0],t.schedule.when?.[0]);
 if(labels&&s.sourceLocale)labels[s.sourceLocale]=text;
 const qualifier=t.daughters?.[0]?.argument;
 const argument={...n.argument,text,span:range,normalized:labels?.en??text,i18n:labels,components:[{role:"head" as const,text:n.argument.text,coding:n.argument.coding},{role:"qualifier" as const,text:s.input.slice(t.range.start,t.range.end),coding:qualifier?.coding}]};
 return {noun:{...n,source:{...s,text,range},argument},position:t};
}
export function originalEventNominalRules(named:Port<{},LocalNominal>){return [
 deriveUnary({id:"course.original-event-nominal",input:named,out:nominal,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"course.determined-event-nominal",left:nominalDeterminer,right:named,out:nominal,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)})];}
function beforeEvent<I extends object>(position:Port<I,TimeValue>){
 return deriveBinary({id:"nominal.positioned-event/"+position.id,left:position,right:nominal,out:qualifiedEvent,
  assign:{},selectedInputs:"both",realize:(_f,t,n)=>located(n.value,t.value,true)});
}
export function eventOccurrenceRules(positions:Port<{readonly kind:TimingAtom},TimeValue>){return [
 deriveUnary({id:"course.original-event-occurrence",input:nominal,out:eventOccurrence,assign:{},selectedInputs:"left",realize:(_f,n)=>({noun:n.value})}),
 deriveBinary({id:"course.locally-positioned-event",left:nominal,right:positions,out:qualifiedEvent,rightRequires:[is(slot(positions,"kind"),"clock")],assign:{},selectedInputs:"both",realize:(_f,n,p)=>located(n.value,p.value,false)}),
 beforeEvent(civilClock),beforeEvent(originalDaypart),
 deriveBinary({id:"nominal.daypart-after-event",left:nominal,right:originalDaypart,out:qualifiedEvent,assign:{},selectedInputs:"both",realize:(_f,n,t)=>located(n.value,t.value,false)}),
 deriveUnary({id:"nominal.qualified-event-occurrence",input:qualifiedEvent,out:eventOccurrence,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value})];}
