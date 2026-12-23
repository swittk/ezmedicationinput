import {fencedCalendarOperands} from "./exception";
import {boundedPort,deriveUnary,deriveBinary,slot,oneOf,literal,fromLeft,fromRight} from "../../bounded";
import {agree,is,isOneOf,type Port,type RegisteredRule} from "../../kernel";
import type {Domain} from "../../shape";
import {clinicalSourceRegion as region} from "../program/source-region";
import {punctuationPort} from "../program/terminal";
import {connectivePort} from "../program/markers";
import {occurrenceSource,keyParts,type CompositionMember,type CompositionProgram,type ControlMarker,type SelectedTokenSpan} from "../../domain";
import {availableStandingTime} from "./open-action";
import {actionSlots,completedOrdinaryAmount,measuredMemberPort} from "../action/certified-ports";
import {publishActionMember} from "../action/member";
import {positiveLocalTerm} from "../program/completion";
import {realizeOwnedTime} from "./owned-time";
import type {TimeValue} from "./values";
import {preposedTime,postposedTime,type TimingAtom} from "./intersection";
type Extent={readonly start:number;readonly end:number};
export interface TimeList {readonly sort:TimingAtom;readonly head:TimeValue;readonly position:SelectedTokenSpan;readonly marker?:ControlMarker;readonly next?:TimeList}
interface Axes{readonly kind:TimingAtom;readonly choice:boolean}
const flag=oneOf(false,true);
// Both source placements use the SAME positional class, original connector,
// homogeneous kind agreement, and disjunction state. Only the indexed
// source extension direction differs; neither loop can start at every token.
export function registeredTimeLists(atom:Port<{readonly kind:TimingAtom},TimeValue>,kind:Domain){
 const layout={kind,choice:flag},op=oneOf("and","or","then"),rules:RegisteredRule[]=[];
 const separator=boundedPort<{op:string},ControlMarker>("time.original-list-connector",{op});
 rules.push(deriveUnary({id:"time.list-marker",input:connectivePort,out:separator,requires:[isOneOf(slot(connectivePort,"kind"),"and","or")],
   assign:{op:fromLeft("kind")},selectedInputs:"left",realize:(_f,m)=>m.value}),
  deriveUnary({id:"time.list-comma",input:punctuationPort,out:separator,requires:[is(slot(punctuationPort,"kind"),"comma")],
   assign:{op:literal("and")},selectedInputs:"left",realize:(_f,m)=>({kind:"and" as const,sourceRange:{start:m.value.sourceStart,end:m.value.sourceEnd},key:[m.value]})}));
 const positional=isOneOf(slot(atom,"kind"),"clock","event","weekday","date-event");
 function spine(front:boolean){
   const name=front?"time.fronted-list":"time.list",scope={fromRegion:front?region.prefix:region.suffix};
   const tail=boundedPort<Axes,TimeList>(name+".operand",layout),group=boundedPort<Axes,TimeList>(name+".group",layout);
   type M={marker:ControlMarker;tail:TimeList};
   const marked=boundedPort<Axes&{op:string},M>(name+".with-marker",{...layout,op});
   rules.push(deriveUnary({id:name+"-final-position",input:atom,out:tail,...scope,requires:[positional],
     assign:{kind:fromLeft("kind"),choice:literal(false)},selectedInputs:"left",realize:(f,h)=>({head:h.value,sort:f.kind,position:{start:h.start,end:h.end}})}),
    deriveUnary({id:name+"-interior-tail",input:group,out:tail,...scope,
     assign:{kind:fromLeft("kind"),choice:fromLeft("choice")},selectedInputs:"left",realize:(_f,t)=>t.value}));
   const markerAssign={op:(front?fromRight:fromLeft)("op"),kind:(front?fromLeft:fromRight)("kind"),choice:(front?fromLeft:fromRight)("choice")};
   rules.push(front?deriveBinary({id:name+"-edge",left:tail,right:separator,out:marked,...scope,assign:markerAssign,
    selectedInputs:"both",realize:(_f,t,m)=>({marker:m.value,tail:t.value})}):
    deriveBinary({id:name+"-edge",left:separator,right:tail,out:marked,...scope,assign:markerAssign,selectedInputs:"both",realize:(_f,m,t)=>({marker:m.value,tail:t.value})}));
   const cons=(h:import("../../kernel").Selected<TimeValue>,m:M):TimeList=>({head:h.value,position:{start:h.start,end:h.end},sort:m.tail.sort,marker:m.marker,next:m.tail});
   for(const op of ["and","or"] as const){const requires=[is(slot(marked,"op"),op)],assign={kind:(front?fromRight:fromLeft)("kind"),
     choice:op==="or"?literal(true):(front?fromLeft:fromRight)("choice")};
     rules.push(front?deriveBinary({id:name+"/"+op,left:marked,right:atom,out:group,...scope,
       unify:[agree(slot(marked,"kind"),slot(atom,"kind"))],leftRequires:requires,assign,selectedInputs:"both",realize:(_f,m,h)=>cons(h,m.value)}):
       deriveBinary({id:name+"/"+op,left:atom,right:marked,out:group,...scope,
       unify:[agree(slot(atom,"kind"),slot(marked,"kind"))],rightRequires:requires,assign,selectedInputs:"both",realize:(_f,h,m)=>cons(h,m.value)}));}
   if(!front)return group;
   const offered=boundedPort<Axes,TimeList>("time.fronted-group",layout),assign={kind:fromLeft("kind"),choice:fromLeft("choice")};
   // One physical introductory comma may follow the finished fronted
   // clause. It is not an extra scheduled position or a new alternative.
   rules.push(deriveUnary({id:name+"-bare",input:group,out:offered,...scope,assign,selectedInputs:"left",realize:(_f,t)=>inOrder(t.value)}),
    deriveBinary({id:name+"-delimited",left:group,right:punctuationPort,out:offered,...scope,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],
     assign,selectedInputs:"left",realize:(_f,t)=>inOrder(t.value)}));
   return offered;
 }
 const after=spine(false),before=spine(true);
 for(const kind of ["weekday","date-event"] as const)rules.push(deriveUnary({id:"calendar.restrictable-series/"+kind,input:after,out:fencedCalendarOperands,fromRegion:region.suffix,requires:[is(slot(after,"kind"),kind),is(slot(after,"choice"),false)],assign:{kind:literal(kind)},selectedInputs:"left",realize:(_f,t)=>jointPositions(kind,t.value)}));
 const activeOwner=boundedPort<{before:boolean;after:boolean},CompositionMember>("time.alternative-recipient",{before:flag,after:flag});
 rules.push(deriveUnary({id:"time.choice-open-medication",input:actionSlots,out:activeOwner,requires:[...availableStandingTime,...completedOrdinaryAmount],
   assign:{before:literal(true),after:literal(true)},selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value)}),
   deriveUnary({id:"time.choice-external-medication",input:measuredMemberPort,out:activeOwner,requires:[is(slot(measuredMemberPort,"timeAuthority"),"external-member")],
   assign:{before:fromLeft("before"),after:fromLeft("after")},selectedInputs:"left",realize:(_f,a)=>a.value}));
 for(const [input,out,id,scope] of [[after,postposedTime,"time.joint-postposition",region.suffix],[before,preposedTime,"time.joint-preposition",region.prefix]] as const)
   rules.push(deriveUnary({id,input,out,fromRegion:scope,requires:[is(slot(input,"choice"),false)],assign:{},selectedInputs:"left",
     realize:(_f,t)=>jointPositions(t.value.sort,t.value)}));
 rules.push(deriveBinary({id:"time.select-alternatives",left:activeOwner,right:after,out:positiveLocalTerm,
    leftRequires:[is(slot(activeOwner,"after"),true)],rightRequires:[is(slot(after,"choice"),true)],assign:{tail:literal("group")},selectedInputs:"both",realize:(_f,a,t)=>alternatives(a.value,{start:a.start,end:a.end},t.value)}),
   deriveBinary({id:"time.fronted-alternatives",left:before,right:activeOwner,out:positiveLocalTerm,
    leftRequires:[is(slot(before,"choice"),true)],rightRequires:[is(slot(activeOwner,"before"),true)],assign:{tail:literal("group")},selectedInputs:"both",realize:(_f,t,a)=>alternatives(a.value,{start:a.start,end:a.end},t.value)}));
 return rules;
}
// The prefix grew from the opposite boundary. Reverse its chosen persistent
// spine once; no growing member arrays or historical references in admission.
function inOrder(reversed:TimeList):TimeList{let previous:TimeList|undefined,marker:ControlMarker|undefined;
 for(let n:TimeList|undefined=reversed;n;n=n.next){previous={sort:n.sort,head:n.head,position:n.position,marker,next:previous};marker=n.marker;}
 return previous!;
}
export function jointPositions(kind:TimingAtom,list:TimeList,end?:TimeList):TimeValue{
 const first=list.head,last={start:first.range.start,end:first.range.end},origins:TimeValue["origins"][number][]=[],daughters:NonNullable<TimeValue["daughters"]>[number][]=[],ranges:Extent[]=[];
 const times=new Set<string>(),days=new Set<NonNullable<TimeValue["schedule"]["dayOfWeek"]>[number]>(),events=new Set<NonNullable<TimeValue["schedule"]["when"]>[number]>();
 const dates:NonNullable<TimeValue["schedule"]["calendarEvents"]>[number][]=[];
 for(let n:TimeList|undefined=list;n&&n!==end;n=n.next){
   const t=n.head;last.end=t.range.end;for(const origin of t.origins)origins.push(origin);
   for(const d of t.daughters??[])daughters.push(d);for(const r of t.schedule.sourceRanges??[t.range])ranges.push(r);
   if(n.marker&&n.next!==end)origins.push(n.marker);
   if(kind==="clock")for(const x of t.schedule.timeOfDay!)times.add(x);
   else if(kind==="weekday")for(const x of t.schedule.dayOfWeek!)days.add(x);
   else if(kind==="date-event")for(const d of t.schedule.calendarEvents!)dates.push(d);
   else for(const x of t.schedule.when!)events.add(x);
 }
 const schedule={...(kind==="clock"?{timeOfDay:[...times]}:kind==="weekday"?{dayOfWeek:[...days]}:kind==="date-event"?{calendarEvents:dates}:{when:[...events]}),sourceRanges:ranges};
 return {slots:first.slots,range:last,origins,daughters,schedule};
}

/** The selected owner remains the same positive administration on every
 * permitted branch. AND within a branch retains jointly due Events; an OR
 * starts a new clinical alternative, never a second concurrent dose. */
function alternatives(member:CompositionMember,recipient:SelectedTokenSpan,list:TimeList):CompositionProgram {
 const members:CompositionMember[]=[],links:CompositionProgram["links"][number][]=[];
 const kind=list.sort;
 let split:ControlMarker|undefined,start=list,groupId:string|undefined;
 function append(last:TimeList,end?:TimeList){
   const t=start.next===end?start.head:jointPositions(kind,start,end);
   const m=realizeOwnedTime(member,t,occurrenceSource(member.administration!),"administration");
   const choice={groupId:groupId!,branchId:"branch-"+(members.length+1),...(member.choice?{nested:member.choice}:{})};
   if(split)links.push({from:members.length-1,to:members.length,kind:"alternative",sourceRange:split.sourceRange});
   // The shared recipient and the selected continuous AND arm are original
   // daughters. Other OR arms lie inside the text envelope but have no claim here.
   const common=member.tokenSpans??[recipient],arm={start:start.position.start,end:last.position.end};
   members.push({...m,choice,tokenSpans:arm.end<=recipient.start?[arm,...common]:[...common,arm]});
 }
 let last=list;
 for(let n:TimeList|undefined=list;n;n=n.next){last=n;if(n.marker?.kind==="or"){
   const edge=n.marker.sourceRange;if(!groupId)groupId="time-choice-"+edge.start+"-"+edge.end;
   append(n,n.next);split=n.marker;start=n.next!;
 }
 }
 append(last);return {key:[...keyParts(member.key),list],members,links};
}
