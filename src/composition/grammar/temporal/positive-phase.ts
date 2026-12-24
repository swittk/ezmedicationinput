import {resolvePreviousPosition} from "./position-reference";
import {boundedPort,deriveBinary,oneOf,fromLeft,fromRight,literal,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import {courseBody,noninitialPositive} from "../program/completion";
import {punctuationPort} from "../program/terminal";
import {transition,type Transition} from "./phase-reference";
import {appendAtPhase,lastProgramMember,terminalGroup,replaceTerminalUnit} from "../program/sequence";
import {DOSE_TARGET_DAYPART_CLOCK_RANGES} from "../../../timing-period";
import {EventTiming,type AdviceFrame} from "../../../types";
import {timeSlots,TimeSlot} from "./values";
import {sharedDailyOrigin} from "./event-window";
import {occurrenceSource,type CompositionMember,type CompositionProgram} from "../../domain";
import {standingTime} from "./intersection";
import {realizeOwnedTime} from "./owned-time";
/** A pair of selected, independently authored ordinary day positions can order
 * visits within the day. An elapsed course, cap, calendar, PRN or relative
 * onset is not a routine position. A weekday, inferred clock or another
 * branch may not be mined for a guessed position. This equation changes
 * selected link geometry only: admission and the next positive-tail
 * obligation are identical whichever way the ordered positions realize. */
function ordinaryPosition(m:CompositionMember){
 const occ=m.administration,owner=occ?.owner??occ?.nominal,s=m.synsem.head.schedule;
 if(!owner||!s||m.choice||m.synsem.valence.prn||m.synsem.cont.regimenAdjustment||
    timeSlots(s)&~(TimeSlot.Clock|TimeSlot.Anchor|TimeSlot.Cadence)||
    s.activityTiming?.length||s.offset!==undefined||s.offsetMin!==undefined||s.offsetMax!==undefined)return;
 const clocks=s.timeOfDay,events=s.when;
 if(!!clocks?.length===!!events?.length)return;
 const clockProof=new Set<string>(),eventProof=new Set<EventTiming>();
 for(const c of m.synsem.valence.temporal?.constraints??[])if((c.owner??c.nominalOwner)===owner&&c.selectedScope==="administration"){
  for(const k of c.value.timeOfDay??[])clockProof.add(k);
  for(const k of c.value.when??[])eventProof.add(k);
 }
 const cadence=!!(timeSlots(s)&TimeSlot.Cadence);
 if(clocks?.length){let first=clocks[0],last=first;for(const c of clocks){
  if(!clockProof.has(c))return;if(c<first)first=c;if(c>last)last=c;
 }return {first,last,clockCount:clocks.length,cadence};}
 if(events?.length){const seen=new Set<EventTiming>();for(const e of events){
  if(e===EventTiming.Immediate||!eventProof.has(e))return;seen.add(e);
 }return {events:seen,cadence};}
}
function intraday(a:NonNullable<ReturnType<typeof ordinaryPosition>>,b:NonNullable<ReturnType<typeof ordinaryPosition>>):boolean{
 if(a.last&&b.first)return a.last<b.first;
 if(a.events&&b.events){for(const e of a.events)if(b.events.has(e))return false;return true;}
 const days=a.events??b.events!,clock=a.last??b.first!,hour=Number(clock.slice(0,2));
 for(const e of days){const range=DOSE_TARGET_DAYPART_CLOCK_RANGES.get(e);
  if(!range||range.startHour>=range.endHour||(a.last?hour>=range.startHour:hour<range.endHour))return false;
 }return true;
}
export function selectedStep(previous:CompositionProgram,group:CompositionProgram,marker:Transition,repeatedAdministration?:AdviceFrame){
 // The right member alone can open this reference. Unrelated transitions
 // need not inspect an antecedent's schedule at all.
 const beneficiary=group.members.length===1?group.members[0]:undefined;
 if(beneficiary?.synsem.head.schedule?.timingReference==="previous"){
  const donor=terminalGroup(previous);
  if(donor.members.length===1){const next=resolvePreviousPosition(donor.members[0],beneficiary);
   if(next)group={key:next.key,members:[next],links:group.links};}
 }
 // A named previous phase is a true dependency even if both endpoints
 // happen to look like ordinary clocks. Never infer the prior completion.
 if(marker.reference){
  const {anchor,source}=marker.reference,range=source.range,delta={phaseStartReference:anchor,sourceRanges:[range]};
  const members=group.members.map(m=>{
   const s=m.synsem,temporal=s.valence.temporal,occ=m.administration!;
   const value={value:delta,sourceRange:range,...(occ.owner?{owner:occ.owner}:{nominalOwner:occ.nominal}),selectedScope:"administration" as const};
   return {...m,key:[m,marker],synsem:{...s,head:{...s.head,schedule:{...s.head.schedule,phaseStartReference:anchor,
    sourceRanges:[...(s.head.schedule?.sourceRanges??[]),range]}},
    valence:{...s.valence,temporal:{...temporal,constraints:[...(temporal?.constraints??[]),value]}}}};
  });
  return appendAtPhase(previous,{key:group.key,members,links:group.links},{kind:"sequence",phaseBoundary:true,repeatedAdministration,sourceRange:marker.sourceRange},marker.key,true);
 }
 const priorGroup=terminalGroup(previous),a=priorGroup.members.length===1?priorGroup.members[0]:undefined,
  b=group.members.length===1?group.members[0]:undefined;
 const shared=a&&b&&!repeatedAdministration&&sharedDailyOrigin(a,b,marker);
 if(shared)return replaceTerminalUnit(previous,shared);
 const x=a&&ordinaryPosition(a),y=b&&ordinaryPosition(b);
 const within=!!x&&!!y&&intraday(x,y);
 // An overt successor outside the previous ordinary day can consume a
 // single unbounded original Clock once. A written recurrence or cap, an
 // ambiguity between alternatives, or a care step cannot provide this count.
 if(!within&&x?.clockCount===1&&!x.cadence&&y&&a){
  const s=a.synsem;previous=replaceTerminalUnit(previous,{...a,key:[a,marker,"consumed-point"],synsem:{...s,head:{...s.head,schedule:{...s.head.schedule,count:1}}}});
 }
 return appendAtPhase(previous,group,{kind:"sequence",...(!within?{phaseBoundary:true}:{}),repeatedAdministration,sourceRange:marker.sourceRange},marker.key,!within);
}
/** A closed positive regimen plus authored Then expects a new complete positive
 * regimen. No amount, clock or nominal suffix may stand in for a complete
 * participant, and no earlier sibling is available as a fallback antecedent.
 * This is the same anchored course spine as ordinary independent membership.
 * At most one live yes/no per end, with zero historic offsets in admission. */
export const introducedPredecessor=boundedPort<{tail:"immediate"|"single"|"group"|"qualified"|"nonpositive";link:"overt"|"dependent"}, {previous:CompositionProgram;marker:Transition}>("phase.introduced-predecessor",{tail:oneOf("immediate","single","group","qualified","nonpositive"),link:oneOf("overt","dependent")});
export const positivePhaseRules=[
 deriveBinary({id:"phase.overt-transition",left:courseBody,right:transition,out:introducedPredecessor,atStart:true,
  assign:{tail:fromLeft("tail"),link:literal("overt")},selectedInputs:"both",realize:(_f,p,m)=>({previous:p.value,marker:m.value})}),
 // Punctuation may leave the actual antecedent visible for explicit anaphora.
 // It is NOT itself a phase operator for another independently dosed term.
 deriveBinary({id:"phase.local-reference-boundary",left:courseBody,right:punctuationPort,out:introducedPredecessor,atStart:true,
  assign:{tail:fromLeft("tail"),link:literal("dependent")},selectedInputs:"both",
  realize:(_f,p,m)=>({previous:p.value,marker:{kind:"boundary" as const,key:[m.value],sourceRange:{start:m.value.sourceStart,end:m.value.sourceEnd}}})}),
 // The new phase selects a fresh recurrence but has no authored Amount
 // of its own. Only an overt step with one original physical dose can
 // discharge it. Do not copy prior course, rate, timing, or instructions.
 deriveBinary({id:"phase.inherit-original-dose",left:introducedPredecessor,right:standingTime,out:courseBody,atStart:true,
  leftRequires:[is(slot(introducedPredecessor,"link"),"overt"),isOneOf(slot(introducedPredecessor,"tail"),"single","immediate")],
  rightRequires:[is(slot(standingTime,"cadence"),true)],assign:{tail:literal("single")},selectedInputs:"both",realize:(_f,p,t)=>{
   const {previous,marker}=p.value,prior=lastProgramMember(previous),administration=prior.administration!;
   const m:CompositionMember={key:[administration.quantity,marker],sourceRange:t.value.range,tokenSpans:[{start:t.start,end:t.end}],administration,
    synsem:{head:{dose:administration.quantity,method:prior.synsem.head.method,route:prior.synsem.head.route},valence:{site:prior.synsem.valence.site},cont:{}}};
   const next=realizeOwnedTime(m,t.value,occurrenceSource(administration),"administration");
   return selectedStep(previous,{key:next.key,members:[next],links:[]},marker);
  }}),
 deriveBinary({id:"phase.positive-successor",left:introducedPredecessor,right:noninitialPositive,out:courseBody,atStart:true,
  leftRequires:[is(slot(introducedPredecessor,"link"),"overt"),isOneOf(slot(introducedPredecessor,"tail"),"immediate","single","group","qualified")],
  assign:{tail:fromRight("tail")},selectedInputs:"both",realize:(_f,p,g)=>{
   const {previous,marker}=p.value;
   return selectedStep(previous,g.value,marker);}})
];
