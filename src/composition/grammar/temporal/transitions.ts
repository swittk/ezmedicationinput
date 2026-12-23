import { fixedIntervalMinutes } from "../../../timing-period";
import { elapsedPoint } from "./recurrence";
import { binary, factoredPort, port, unary, type RegisteredRule } from "../../kernel";
import { markerPort, memberPort, programPort, keyParts, type ControlMarker, type CompositionMember, type CompositionProgram } from "../../domain";
import type { HpsgDoseFeature, HpsgMethodFeature, HpsgRouteFeature, HpsgScheduleFeature } from "../../../hpsg/signature";
import { appendMember, lastProgramMember } from "../program/sequence";
import { EventTiming, FhirDayOfWeek, type AdviceFrame } from "../../../types";

interface Transition { readonly before: CompositionProgram; readonly marker: ControlMarker }
interface BoundTransition extends Transition { readonly repeat?: AdviceFrame }
interface OpenFrontier { readonly prior: CompositionMember; readonly marker: ControlMarker }
const cue=port<ControlMarker>("phase.transition",t=>t.key);
const open=factoredPort<OpenFrontier,Transition>("phase.left",{prior:true,marker:true});

/** A successor can see its own selected constituent and the preceding original
 * slots it actually consumes, never its predecessor's full derivation. */
interface Binding {
  readonly member: CompositionMember;
  readonly dose?: HpsgDoseFeature;
  readonly method?: HpsgMethodFeature;
  readonly route?: HpsgRouteFeature;
  readonly timeOwner?: object;
  readonly clocks?: HpsgScheduleFeature["timeOfDay"];
  readonly events?: HpsgScheduleFeature["when"];
  readonly days?: HpsgScheduleFeature["dayOfWeek"];
  readonly activity?: HpsgScheduleFeature["activityTiming"];
  readonly delayMinutes?:number;
  readonly offset?: number;
  readonly offsetMin?: number;
  readonly offsetMax?: number;
}
const binding=factoredPort<Binding,BoundTransition>("phase.binding",{member:true,dose:true,method:true,route:true,
  timeOwner:true,delayMinutes:true,clocks:true,events:true,days:true,activity:true,offset:true,offsetMin:true,offsetMax:true});

function selectedSlots(prior:CompositionMember, member:CompositionMember):Binding|undefined {
  const {head,valence}=member.synsem, from=prior.synsem.head;
  let slots:Binding={member};
  // A temporal phase is a regimen boundary, never a reason to terminate
  // the prescription before a timed Wash or to turn an upper limit into doses.
  if(!prior.administration || head.schedule && elapsedPoint(head.schedule) && (head.schedule.countMax!==undefined || !!head.schedule.occurrenceCap || from.schedule?.countMax!==undefined || !!from.schedule?.occurrenceCap)) return;
  const ref=head.schedule?.timingReference, prev=from.schedule;
  const dt=head.schedule?.relativeAdministrationInterval;
  if(dt && head.schedule && elapsedPoint(head.schedule) && prev?.when?.length===1 && prev.when[0]===EventTiming.Immediate &&
    !prev.timeOfDay?.length && !prev.dayOfWeek?.length && !prev.period && !prior.choice && !member.choice &&
    !prior.synsem.valence.prn && !valence.prn && !prior.synsem.cont.scopedAdministrations?.length &&
    !prior.synsem.valence.unresolvedFollowUpAmount && !prior.synsem.valence.instructionWithholding?.length) {
    const minutes=fixedIntervalMinutes(dt.value,dt.unit);
    if(minutes!==undefined)slots={...slots,timeOwner:prior.administration.owner,delayMinutes:minutes};
  }
  if(ref && !prior.choice && prev){
    const owner=prior.synsem.valence.instructionActions?.[0] ?? from.dose?.actionBinding?.frame;
    if(ref==="previous-weekday-complement" && prev.dayOfWeek?.length && !head.schedule?.dayOfWeek?.length)
      slots={...slots,timeOwner:owner,days:prev.dayOfWeek};
    else if(ref==="previous" && (prev.timeOfDay?.length || prev.when?.length || prev.dayOfWeek?.length || prev.activityTiming?.length))
      slots={...slots,timeOwner:owner,clocks:prev.timeOfDay,events:prev.when,days:prev.dayOfWeek,activity:prev.activityTiming,
        offset:prev.offset,offsetMin:prev.offsetMin,offsetMax:prev.offsetMax};
  }
  const frame=valence.instructionActions?.length===1 && valence.instructionActions[0];
  const antecedent=prior.administration?.quantity;
  if(!frame || frame.predicate.semanticClass!=="repeat" || frame.polarity || frame.modality ||
     valence.instructionWithholding?.length || valence.prn || member.choice || prior.choice ||
     !antecedent || antecedent.defaulted || antecedent.attachmentClass==="procedure" || antecedent.actionBinding?.preparation ||
     head.dose || !head.schedule || prior.synsem.valence.instructionActions?.some(a=>a.polarity||a.modality)) return member.administration ? slots:undefined;
  const local=valence.instructionAmounts?.length===1 && valence.instructionAmounts[0].dose;
  const amount=!frame.args.length ? antecedent :
    local && frame.args.length===1 && local.actionBinding?.frame===frame && !local.actionBinding.preparation &&
    local.actionBinding.argument===frame.args[0] && !!local.unit && local.unit===antecedent.unit && !local.defaulted ? local:undefined;
  // An explicitly authored but incompatible repeat is still a sequenced
  // instruction. Keep the real prior prescription without dispensing the
  // other amount; the selected program does not acquire a regimen boundary.
  if(!amount) return local && local.actionBinding?.frame===frame && local.unit!==antecedent.unit ? slots:undefined;
  return {...slots,dose:amount,method:head.method??from.method,route:head.route??from.route};
}
const week=(Object.keys(FhirDayOfWeek) as (keyof typeof FhirDayOfWeek)[]).map(k=>FhirDayOfWeek[k]);
function bindSelected(b:Binding):CompositionMember{
  const {member}=b,{head,valence}=member.synsem;
  const r=head.schedule;
  let next=b.delayMinutes===undefined || !r ? r : {...r,administrationOffsetMinutes:b.delayMinutes,count:1};
  if(r?.timingReference==="previous-weekday-complement" && b.days?.length){
    const excluded=new Set(b.days), days=week.filter(day=>!excluded.has(day));
    if(days.length) next={...r,timingReference:undefined,dayOfWeek:days};
  } else if(r?.timingReference==="previous" && (b.clocks||b.events||b.days||b.activity)){
    next={...r,timingReference:undefined,timeOfDay:r.timeOfDay??b.clocks,when:r.when??b.events,
      dayOfWeek:r.dayOfWeek??b.days,activityTiming:r.activityTiming??b.activity,
      ...(r.offset===undefined && r.offsetMin===undefined && r.offsetMax===undefined ?
        {offset:b.offset,offsetMin:b.offsetMin,offsetMax:b.offsetMax}:{})};
  }
  if(!b.dose && next===r) return member;
  const amount=b.dose, dose=amount && (amount.attachmentClass==="administration" ? amount : {...amount,attachmentClass:"administration" as const});
  const repeat=dose && valence.instructionActions?.[0];
  return {...member,...(repeat && dose ? {administration:{owner:repeat,quantity:dose},selectedAction:undefined}:{}),key:[...keyParts(member.key),"phase-binding",amount,b.method,b.route,b.timeOwner,b.delayMinutes,b.clocks,b.events,b.days,b.activity,b.offset,b.offsetMin,b.offsetMax],
    synsem:{...member.synsem,head:{...head,...(next?{schedule:dose?{...next,attachmentClass:"administration"}:next}:{}),
      ...(dose?{dose,method:b.method,route:b.route}:{})},
      // Repeat owns the phase edge. Do not project another independent repeat instruction.
      valence:dose?{...valence,instructionActions:undefined,instructionDirectives:undefined,instructionAmounts:undefined}:valence}};
}
export const transitionRules:readonly RegisteredRule[]=[
  unary({id:"phase.marker",input:markerPort,out:cue,apply:m=>m.value.kind==="then"?m.value:undefined}),
  binary({id:"phase.sentence-initial-transition",left:markerPort,right:markerPort,out:cue,
    apply:(l,r)=>l.value.terminal && r.value.kind==="then" ? {...r.value,sourceRange:{start:l.value.sourceRange.start,end:r.value.sourceRange.end},
      key:[...keyParts(l.value.key),...keyParts(r.value.key)]}:undefined}),
  binary({id:"phase.predecessor",left:programPort,right:cue,out:open,atStart:true,
    apply:(p,r)=>p.value.last?.administration && !p.value.carry ? {prior:p.value.last,marker:r.value}:undefined,
    realize:(_facet,p,r)=>({before:p.value,marker:r.value})}),
  binary({id:"phase.select-successor",left:open,right:memberPort,out:binding,atStart:true,
    apply:(p,m)=>selectedSlots(p.value.prior,m.value),
    realize:(b,p,m)=>({...p.value,repeat:b.dose?m.value.synsem.valence.instructionActions![0]:undefined})}),
  unary({id:"phase.successor",input:binding,out:programPort,atStart:true,
    apply:({value:b})=>({last:bindSelected(b),carry:null}),
    realize:({last},p)=>{
      // Ordinal is output geometry, not an admission right. The live last
      // member and its original owners never change solely for this ordinal.
      const measured=!!last!.administration, before=lastProgramMember(p.value.before);
      const out={...last!,phase:(before.phase??0)+(measured?1:0)};
      const frame=p.value.repeat;
      return appendMember(p.value.before,out,{kind:"sequence",...(measured?{phaseBoundary:true}:{}),sourceRange:p.value.marker.sourceRange,
        ...(frame?{repeatedAdministration:frame}:{})},p.value.marker.key);
    }})
];