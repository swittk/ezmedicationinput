/** A registered activity can own a civil point without becoming a medication
 * visit. Selection of its use as a purpose or boundary belongs to its parent. */
import {boundedPort,deriveBinary,deriveUnary,literal,oneOf,slot} from "../../bounded";
import {is,agree,type Port} from "../../kernel";
import {productAttribute,described,type ProductHead} from "./event-qualification";
import {postpositiveFocus} from "./restrictor";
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
const bareQualified=boundedPort<{product:boolean},Occurrence>("nominal.attributed-event",{product:oneOf(false,true)});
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
export function originalEventNominalRules(named:Port<ProductHead,LocalNominal>){return [
 deriveBinary({id:"nominal.attributive-product-qualifier",left:productAttribute,right:named,out:bareQualified,
 leftRequires:[is(slot(productAttribute,"side"),"before")],unify:[agree(slot(productAttribute,"head"),slot(named,"head"))],assign:{product:literal(true)},selectedInputs:"both",realize:(_f,a,n)=>({noun:described(n.value,a.value)})}),
 deriveBinary({id:"nominal.postpositive-product-qualifier",left:named,right:productAttribute,out:bareQualified,
 rightRequires:[is(slot(productAttribute,"side"),"after")],unify:[agree(slot(named,"head"),slot(productAttribute,"head"))],assign:{product:literal(true)},selectedInputs:"both",realize:(_f,n,a)=>({noun:described(n.value,a.value)})}),
 deriveUnary({id:"course.original-event-nominal",input:named,out:nominal,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"course.determined-event-nominal",left:nominalDeterminer,right:named,out:nominal,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)})];}
function beforeEvent<I extends object>(position:Port<I,TimeValue>){
 return deriveBinary({id:"nominal.positioned-event/"+position.id,left:position,right:nominal,out:bareQualified,
  assign:{product:literal(false)},selectedInputs:"both",realize:(_f,t,n)=>located(n.value,t.value,true)});
}
export function eventOccurrenceRules(positions:Port<{readonly kind:TimingAtom},TimeValue>){return [
 deriveUnary({id:"course.original-event-occurrence",input:nominal,out:eventOccurrence,assign:{},selectedInputs:"left",realize:(_f,n)=>({noun:n.value})}),
 deriveBinary({id:"course.locally-positioned-event",left:nominal,right:positions,out:bareQualified,rightRequires:[is(slot(positions,"kind"),"clock")],assign:{product:literal(false)},selectedInputs:"both",realize:(_f,n,p)=>located(n.value,p.value,false)}),
 beforeEvent(civilClock),beforeEvent(originalDaypart),
 deriveBinary({id:"nominal.daypart-after-event",left:nominal,right:originalDaypart,out:bareQualified,assign:{product:literal(false)},selectedInputs:"both",realize:(_f,n,t)=>located(n.value,t.value,false)}),
 deriveUnary({id:"nominal.complete-qualified-event",input:bareQualified,out:qualifiedEvent,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 ...(["terminal","frequency"] as const).map(edge=>deriveBinary({id:edge==="terminal"?"nominal.focus-qualified-event":"nominal.focus-before-product-cadence",left:bareQualified,right:postpositiveFocus,out:qualifiedEvent,
  leftRequires:edge==="frequency"?[is(slot(bareQualified,"product"),true)]:undefined,rightRequires:[is(slot(postpositiveFocus,"activity"),edge)],assign:{},selectedInputs:"both",
  realize:(_f,n,m)=>({...n.value,noun:described(n.value.noun,m.value,true)})})),
 deriveUnary({id:"nominal.qualified-event-occurrence",input:qualifiedEvent,out:eventOccurrence,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value})];}
