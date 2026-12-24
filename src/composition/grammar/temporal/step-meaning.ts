import type {Transition} from "./phase-reference";
import {withPhaseReference} from "./phase-reference";
import {resolvePreviousPosition} from "./position-reference";
import {appendAtPhase,terminalGroup,replaceTerminalUnit} from "../program/sequence";
import {DOSE_TARGET_DAYPART_CLOCK_RANGES} from "../../../timing-period";
import {FhirPeriodUnit,EventTiming,type AdviceFrame} from "../../../types";
import {timeSlots,TimeSlot} from "./values";
import {civilDayStart} from "./civil-day-origin";
import {sharedDailyOrigin} from "./event-window";
import type {CompositionMember,CompositionProgram,ControlMarker} from "../../domain";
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
/** A definite civil day may govern a contiguous same-head list of
 * original measured visits. Copy the day extent alone, never the first
 * position, amount, method or a duration authored on another recipient. */
function inheritCivilDay(group:CompositionProgram):CompositionProgram{
 if(group.members.length<2)return group;
 const first=group.members[0],s=first.synsem.head.schedule,owner=first.administration;
 if(!owner||s?.phaseStartReference!=="previous-phase-next-day"||s.duration!==1||s.durationUnit!==FhirPeriodUnit.Day||
   first.choice||first.synsem.cont.guard||first.synsem.valence.prn||first.residual)return group;
 const proof=first.synsem.valence.temporal?.constraints?.find(c=>c.value.phaseStartReference===s.phaseStartReference&&c.value.duration===1&&
    c.selectedScope==="administration"&&(c.owner??c.nominalOwner)===(owner.owner??owner.nominal));
 if(!proof)return group;
 const members=group.members.slice();
 for(let i=1;i<members.length;i++){
  const m=members[i],r=m.administration,edge=group.links[i-1],pos=ordinaryPosition(m);
  if(!edge||edge.kind!=="coordination"||edge.implicit||edge.from!==i-1||edge.to!==i||
    !r?.nominal||r.owner||r.quantity.unit!==owner.quantity.unit||first.synsem.valence.site||m.synsem.valence.site||m.synsem.cont.guard||!pos||pos.cadence||m.residual||!m.synsem.head.schedule)break;
  const value={phaseStartReference:"previous-phase-next-day" as const,duration:1,durationUnit:FhirPeriodUnit.Day,sourceRanges:[proof.sourceRange]};
  const syn=m.synsem,t=syn.valence.temporal;
  members[i]={...m,key:[m,proof],synsem:{...syn,head:{...syn.head,schedule:{...syn.head.schedule,...value}},
   valence:{...syn.valence,temporal:{...t,constraints:[...t?.constraints??[],{value,nominalOwner:r.nominal,selectedScope:"administration",sourceRange:proof.sourceRange}]}}}};
 }
 return {key:group.key,members,links:group.links};
}
export function selectedStep(previous:CompositionProgram,group:CompositionProgram,marker:Transition,repeatedAdministration?:AdviceFrame){
 // The right member alone can open this reference. Unrelated transitions
 // need not inspect an antecedent's schedule at all.
 group=inheritCivilDay(group);
 const beneficiary=group.members.length===1?group.members[0]:undefined;
 if(beneficiary?.synsem.head.schedule?.timingReference==="previous"){
  const donor=terminalGroup(previous);
  if(donor.members.length===1){const next=resolvePreviousPosition(donor.members[0],beneficiary);
   if(next)group={key:next.key,members:[next],links:group.links};}
 }
 // A named previous phase is a true dependency even if both endpoints
 // happen to look like ordinary clocks. Never infer the prior completion.
 if(marker.reference){
  return appendAtPhase(previous,withPhaseReference(group,marker.reference),{kind:"sequence",phaseBoundary:true,repeatedAdministration,sourceRange:marker.sourceRange},marker.key,true);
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
 const definiteFollowing=b?.synsem.head.schedule?.phaseStartReference==="previous-phase-next-day";
 // An explicitly named following day can close the initial, unbounded
 // civil schedule of positive clocked members joined by genuine AND. Never
 // turn an independent, recurring or alternative regimen into that first day.
 if(definiteFollowing&&priorGroup===previous&&priorGroup.members.length>1&&
    priorGroup.links.length===priorGroup.members.length-1&&priorGroup.links.every(e=>e.kind==="coordination"&&!e.implicit&&!e.phaseBoundary)&&
    priorGroup.members.every((m,i)=>{const q=ordinaryPosition(m),d=m.administration;return q?.clockCount&&!q.cadence&&!m.residual&&!m.synsem.cont.guard&&!m.synsem.valence.prn&&!m.synsem.valence.site&&
      d?.quantity.unit===priorGroup.members[0].administration?.quantity.unit&&(!i||d?.nominal&&!d.owner);})){
   previous={...priorGroup,members:priorGroup.members.map(m=>({...m,key:[m,marker,"initial-civil-group"],
    synsem:{...m.synsem,head:{...m.synsem.head,schedule:{...m.synsem.head.schedule,...civilDayStart(0,marker.sourceRange),duration:1,durationUnit:FhirPeriodUnit.Day}}}}))};
 }
 if(!within&&x?.clockCount&&!x.cadence&&(y&&x.clockCount===1||definiteFollowing)&&a){
  const s=a.synsem;previous=replaceTerminalUnit(previous,{...a,key:[a,marker,"consumed-point"],synsem:{...s,head:{...s.head,schedule:{...s.head.schedule,count:x.clockCount}}}});
 }
 return appendAtPhase(previous,group,{kind:"sequence",...(!within?{phaseBoundary:true}:{}),repeatedAdministration,sourceRange:marker.sourceRange},marker.key,!within);
}
/** A genuinely named relative onset can impose chronological order on two
 * affirmative conjuncts without turning an ordinary AND into Then. No dated
 * antecedent is guessed from a choice, a negative, or an unresolved group. */
export function directlyReferencedCivilStep(a:CompositionProgram,b:CompositionProgram,m:ControlMarker){
 if(m.kind!=="and"||m.implicit||b.members.length!==1)return;
 const preceding=terminalGroup(a);if(preceding.members.length!==1)return;
 const prior=preceding.members[0],target=b.members[0];
 if(!prior.administration||!target.administration||prior.choice||target.choice||prior.residual||target.residual||
    prior.synsem.valence.prn||prior.synsem.cont.clinicalAdjunct||prior.synsem.cont.scopedAdministrations?.length||
    target.synsem.head.schedule?.phaseStartReference!=="previous-phase-next-day")return;
 return selectedStep(a,b,m);
}
