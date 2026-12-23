import {boundedPort,deriveUnary,deriveBinary,slot,oneOf,literal,fromLeft,fromRight} from "../../bounded";
import {agree,is,isOneOf,type Port,type RegisteredRule} from "../../kernel";
import type {Domain} from "../../shape";
import {clinicalSourceRegion as region} from "../program/source-region";
import {punctuationPort} from "../program/terminal";
import {connectivePort} from "../program/markers";
import {keyParts,type CompositionMember,type CompositionProgram,type ControlMarker,type SelectedTokenSpan} from "../../domain";
import {availableStandingTime} from "./open-action";
import {actionSlots,completedOrdinaryAmount,measuredMemberPort} from "../action/certified-ports";
import {publishActionMember} from "../action/member";
import {positiveLocalTerm} from "../program/completion";
import {realizeOwnedTime} from "./owned-time";
import type {TimeValue} from "./values";
import type {TimingAtom} from "./intersection";
type Extent={readonly start:number;readonly end:number};
export interface TimeList {readonly head:TimeValue;readonly position:SelectedTokenSpan;readonly marker?:ControlMarker;readonly next?:TimeList}
interface Axes{readonly kind:TimingAtom;readonly choice:boolean}
const flag=oneOf(false,true);
// A true source time list is a chain of genuine original positions and
// coordinators. Only its own grammar category and presence of disjunction
// stay live. The winning list is visited once, never extended array copies.
export function registeredTimeLists(atom:Port<{readonly kind:TimingAtom},TimeValue>,kind:Domain){
 const layout={kind,choice:flag},tail=boundedPort<Axes,TimeList>("time.local-list-tail",layout),
   group=boundedPort<Axes,TimeList>("time.local-list",layout),op=oneOf("and","or","then");
 const marked=boundedPort<Axes&{op:string},{marker:ControlMarker;tail:TimeList}>("time.local-list-continuation",{...layout,op});
 const ordinary=boundedPort<{kind:TimingAtom},TimeValue>("time.additive-positions",{kind});
 const positional=isOneOf(slot(atom,"kind"),"clock","event","weekday");
 const suffix={fromRegion:region.suffix},lawful=agree(slot(atom,"kind"),slot(marked,"kind"));
 const activeOwner=boundedPort<{},CompositionMember>("time.alternative-recipient",{});
 const rules:RegisteredRule[]=[
  deriveUnary({id:"time.list-final-position",input:atom,out:tail,...suffix,requires:[positional],
   assign:{kind:fromLeft("kind"),choice:literal(false)},selectedInputs:"left",realize:(_f,h)=>({head:h.value,position:{start:h.start,end:h.end}})}),
  deriveUnary({id:"time.list-interior-tail",input:group,out:tail,...suffix,
   assign:{kind:fromLeft("kind"),choice:fromLeft("choice")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveBinary({id:"time.list-marker",left:connectivePort,right:tail,out:marked,...suffix,leftRequires:[isOneOf(slot(connectivePort,"kind"),"and","or")],
   assign:{op:fromLeft("kind"),kind:fromRight("kind"),choice:fromRight("choice")},selectedInputs:"both",realize:(_f,m,t)=>({marker:m.value,tail:t.value})}),
  deriveBinary({id:"time.list-comma",left:punctuationPort,right:tail,out:marked,...suffix,leftRequires:[is(slot(punctuationPort,"kind"),"comma")],
   assign:{op:literal("and"),kind:fromRight("kind"),choice:fromRight("choice")},selectedInputs:"both",realize:(_f,m,t)=>({marker:{kind:"and" as const,sourceRange:{start:m.value.sourceStart,end:m.value.sourceEnd},key:[m.value]},tail:t.value})}),
  ...(["and","or"] as const).map(oper=>deriveBinary({id:"time.list/"+oper,left:atom,right:marked,out:group,...suffix,
   unify:[lawful],rightRequires:[is(slot(marked,"op"),oper)],assign:{kind:fromLeft("kind"),choice:oper==="or"?literal(true):fromRight("choice")},
   selectedInputs:"both",realize:(_f,h,t)=>({head:h.value,position:{start:h.start,end:h.end},marker:t.value.marker,next:t.value.tail})})),
  deriveUnary({id:"time.additive-list",input:group,out:ordinary,...suffix,requires:[is(slot(group,"choice"),false)],
    assign:{kind:fromLeft("kind")},selectedInputs:"left",realize:(f,t)=>jointPositions(f.kind,t.value)}),
  deriveUnary({id:"time.choice-open-medication",input:actionSlots,out:activeOwner,requires:[...availableStandingTime,...completedOrdinaryAmount],
    assign:{},selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value)}),
  deriveUnary({id:"time.choice-external-medication",input:measuredMemberPort,out:activeOwner,requires:[
    is(slot(measuredMemberPort,"timeAuthority"),"external-member"),is(slot(measuredMemberPort,"after"),true)],
    assign:{},selectedInputs:"left",realize:(_f,a)=>a.value}),
  deriveBinary({id:"time.select-alternatives",left:activeOwner,right:group,out:positiveLocalTerm,
    rightRequires:[is(slot(group,"choice"),true)],assign:{tail:literal("group")},selectedInputs:"both",realize:(_f,a,t)=>alternatives(a.value,{start:a.start,end:a.end},t.value)})
 ];
 return {rules,ordinary,group};
}
export function jointPositions(kind:TimingAtom,list:TimeList,end?:TimeList):TimeValue{
 const first=list.head,last={start:first.range.start,end:first.range.end},origins:TimeValue["origins"][number][]=[],daughters:NonNullable<TimeValue["daughters"]>[number][]=[],ranges:Extent[]=[];
 const times=new Set<string>(),days=new Set<NonNullable<TimeValue["schedule"]["dayOfWeek"]>[number]>(),events=new Set<NonNullable<TimeValue["schedule"]["when"]>[number]>();
 for(let n:TimeList|undefined=list;n&&n!==end;n=n.next){
   const t=n.head;last.end=t.range.end;for(const origin of t.origins)origins.push(origin);
   for(const d of t.daughters??[])daughters.push(d);for(const r of t.schedule.sourceRanges??[t.range])ranges.push(r);
   if(n.marker&&n.next!==end)origins.push(n.marker);
   if(kind==="clock")for(const x of t.schedule.timeOfDay!)times.add(x);
   else if(kind==="weekday")for(const x of t.schedule.dayOfWeek!)days.add(x);
   else for(const x of t.schedule.when!)events.add(x);
 }
 const schedule={...(kind==="clock"?{timeOfDay:[...times]}:kind==="weekday"?{dayOfWeek:[...days]}:{when:[...events]}),sourceRanges:ranges};
 return {slots:first.slots,range:last,origins,daughters,schedule};
}

/** The selected owner remains the same positive administration on every
 * permitted branch. AND within a branch retains jointly due Events; an OR
 * starts a new clinical alternative, never a second concurrent dose. */
function alternatives(member:CompositionMember,recipient:SelectedTokenSpan,list:TimeList):CompositionProgram {
 const members:CompositionMember[]=[],links:CompositionProgram["links"][number][]=[];
 const kind=list.head.schedule.timeOfDay?"clock":list.head.schedule.dayOfWeek?"weekday":"event";
 let split:ControlMarker|undefined,start=list,groupId:string|undefined;
 function append(last:TimeList,end?:TimeList){
   const t=start.next===end?start.head:jointPositions(kind,start,end);
   const m=realizeOwnedTime(member,t,member.administration!.owner,"administration");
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
