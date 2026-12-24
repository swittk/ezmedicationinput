import {boundedPort,deriveBinary,deriveUnary,literal,oneOf,slot} from "../../bounded";
import {is,isOneOf,type Selected} from "../../kernel";
import type {ControlMarker,SelectedTokenSpan} from "../../domain";
import {clinicalSourceRegion} from "../program/source-region";
import {connectivePort} from "../program/markers";
import {eventGovernor,sharedEventNoun,selectOriginalEvent,type SharedEventNoun} from "./events";
import {courseBoundOperator} from "./course-bounds";
import {offsetMeasure} from "./elapsed-displacement";
import type {TimeValue} from "./values";
import type {Source} from "../action/terms";
import type {TimeList} from "./homogeneous";
type Head={source:Source;relation:"before"|"after"|"with";measure?:TimeValue};
type Series={head:Head;span:SelectedTokenSpan;next?:Series;marker?:ControlMarker};
const head=boundedPort<{},Head>("event.open-relation-head",{});
const scope={fromRegion:clinicalSourceRegion.withEnds(sharedEventNoun).suffix};
const series=boundedPort<{plural:boolean},Series>("event.relations-for-one-noun",{plural:oneOf(false,true)});
const edge=boundedPort<{}, {marker:ControlMarker;series:Series}>("event.link-to-open-relation",{});
export const sharedEventPositions=boundedPort<{},TimeList>("event.related-positions-of-one-noun",{});
function headNode(x:Selected<Head>,next?:Series,marker?:ControlMarker):Series{return {head:x.value,span:{start:x.start,end:x.end},next,marker};}
type Nouns={noun:SharedEventNoun;previous?:Nouns};
const inNominals={fromRegion:clinicalSourceRegion.withStartsAfter(eventGovernor).prefix},endNominals={fromRegion:clinicalSourceRegion.withEnds(courseBoundOperator).suffix};
const nominals=boundedPort<{plural:boolean},Nouns>("event.shared-nominal-series",{plural:oneOf(false,true)});
const plus=boundedPort<{},Nouns>("event.open-nominal-conjunct",{});
const argument=boundedPort<{},Nouns>("event.completed-nominal-argument",{});
function close(l:Series,n:Selected<Nouns>):TimeList{
 const arr:TimeList[]=[],sharedArgument={start:n.start,end:n.end};
 // The decoded calendar-event universe is finite, while the original list
 // is unlimited. Duplicate mentions do not create duplicate visits. Bind each
 // head to one selected noun group; do not build a product of administrations.
 const ordinary:SharedEventNoun[]=[],seen=new Set<SharedEventNoun["meal"]>();
 for(let v:Nouns|undefined=n.value;v;v=v.previous){if(!seen.has(v.noun.meal)){seen.add(v.noun.meal);ordinary.push(v.noun);}}
 ordinary.reverse();
 for(let s:Series|undefined=l;s;s=s.next){
  const h=s.head,first=selectOriginalEvent(h,ordinary[0]);let t=first;
  if(ordinary.length>1){
   const when=[...first.schedule.when!],sourceRanges=[...first.schedule.sourceRanges!],daughters=[...first.daughters!];
   let end=first.range.end;
   for(let i=1;i<ordinary.length;i++){const v=selectOriginalEvent(h,ordinary[i]);
    when.push(...v.schedule.when!);sourceRanges.push(...v.schedule.sourceRanges!);daughters.push(...v.daughters!);end=v.range.end;}
   t={...first,mealArgument:undefined,range:{start:first.range.start,end},origins:[h,n.value],
    schedule:{...first.schedule,when,sourceRanges},daughters};
  }
  arr.push({sort:"event",head:t,position:s.span,marker:s.marker,sharedArgument});
 }
 let out:TimeList|undefined;for(let i=arr.length-1;i>=0;i--)out={...arr[i],next:out};
 return out!;
}
/** Coordinate original temporal relation heads before discharging their
 * common nominal. An open head never denotes an executable visit by itself.
 * The suffix is indexed at the original supported nominal, not every split
 * of an arbitrary phrase; earlier selected relations remain a packed spine. */
export const sharedEventRules=[
 deriveUnary({id:"event.open-position-relation",input:eventGovernor,out:head,assign:{},selectedInputs:"left",realize:(_f,g)=>g.value}),
 deriveBinary({id:"event.physical-elapsed-relation",left:offsetMeasure,right:eventGovernor,out:head,rightRequires:[isOneOf(slot(eventGovernor,"physicalRelation"),"before","after")],assign:{},selectedInputs:"both",realize:(_f,m,g)=>({...g.value,measure:m.value})}),
 deriveUnary({id:"event.last-open-relation",input:head,out:series,...scope,assign:{plural:literal(false)},selectedInputs:"left",realize:(_f,g)=>headNode(g)}),
 deriveBinary({id:"event.coordinated-relation-marker",left:connectivePort,right:series,out:edge,...scope,leftRequires:[isOneOf(slot(connectivePort,"kind"),"and","or")],assign:{},selectedInputs:"both",realize:(_f,c,s)=>({marker:c.value,series:s.value})}),
 deriveBinary({id:"event.coordinated-open-relation",left:head,right:edge,out:series,...scope,assign:{plural:literal(true)},selectedInputs:"both",realize:(_f,g,s)=>headNode(g,s.value.series,s.value.marker)}),
 deriveUnary({id:"event.original-nominal-operand",input:sharedEventNoun,out:argument,assign:{},selectedInputs:"left",realize:(_f,n)=>({noun:n.value})}),
 deriveUnary({id:"event.first-related-noun",input:sharedEventNoun,out:nominals,...inNominals,assign:{plural:literal(false)},selectedInputs:"left",realize:(_f,n)=>({noun:n.value})}),
 deriveBinary({id:"event.additive-noun-conjunction",left:nominals,right:connectivePort,out:plus,...inNominals,rightRequires:[is(slot(connectivePort,"kind"),"and")],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"event.select-related-noun",left:plus,right:sharedEventNoun,out:nominals,...inNominals,assign:{plural:literal(true)},selectedInputs:"both",realize:(_f,p,n)=>({noun:n.value,previous:p.value})}),
 deriveUnary({id:"event.joint-nominal-operand",input:nominals,out:argument,...endNominals,requires:[is(slot(nominals,"plural"),true)],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"event.select-one-noun-for-relations",left:series,right:argument,out:sharedEventPositions,leftRequires:[is(slot(series,"plural"),true)],assign:{},selectedInputs:"both",realize:(_f,s,n)=>close(s.value,n)})
];
