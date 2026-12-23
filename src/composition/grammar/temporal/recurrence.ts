import { binary, field, is, port, unary, type RegisteredRule } from "../../kernel";
import { markerPort, memberPort, keyParts, type CompositionMember, type ControlMarker } from "../../domain";
import type { HpsgScheduleFeature } from "../../../hpsg/signature";
import { preserveSelectedActionOrigin } from "../../../action-origin";
import { AdviceArgumentRole as Role, AdviceRelation, type AdviceArgument, type AdviceFrame } from "../../../types";

export function elapsedPoint(s:HpsgScheduleFeature):boolean{
  return !!s.relativeAdministrationInterval && s.count===undefined && s.period===undefined &&
    s.frequency===undefined && !s.when?.length && !s.timeOfDay?.length && !s.dayOfWeek?.length;
}
interface FollowUp { readonly source:CompositionMember; readonly frame:AdviceFrame; readonly amount?:AdviceArgument;
 readonly delay:AdviceArgument; readonly cap?:AdviceArgument; readonly schedule:HpsgScheduleFeature }
const follow=port<FollowUp>("repeat.bounded-follow-up",f=>[f.source,f.amount,f.delay,f.cap]);
const linked=port<{owner:CompositionMember;edge:ControlMarker}>("repeat.possible-host",v=>[v.owner,v.edge]);
const active=field(memberPort,"repeat.observable-antecedent",m=>!!m.administration && m.administration.quantity===m.synsem.head.dose &&
 !m.choice && !m.synsem.valence.unresolvedFollowUpAmount && !m.synsem.cont.scopedAdministrations?.length);
const joining=field(markerPort,"repeat.possible-link",k=>k.kind==="then" || k.kind==="boundary");
const local=field(memberPort,"repeat.capped-delay",m=>!!m.synsem.head.schedule && elapsedPoint(m.synsem.head.schedule));
export const recurrenceRules:readonly RegisteredRule[]=[
 unary({id:"repeat.selected-capped-delay",input:memberPort,out:follow,requires:[is(local,true)],apply:({value:m})=>{
   const a=m.selectedAction,v=m.synsem.valence,s=m.synsem.head.schedule;
   if(!a || !s || a.frame.predicate.semanticClass!=="repeat" || a.frame.polarity || a.frame.modality || m.administration ||
     a.directive.frame!==a.frame || m.choice || v.prn || v.instructionWithholding?.length) return;
   // Both parts must be authored daughters on the same actual Repeat. No
   // span or computed upper number can stand in for these two source rights.
   let delay:AdviceArgument|undefined,cap:AdviceArgument|undefined;
   for(const c of v.temporal?.constraints??[]){
     if(c.owner!==a.frame || c.selectedScope!=="procedure" || !c.argument)continue;
     if(c.argument.role===Role.Duration && (c.argument.relation===AdviceRelation.After || c.argument.relation===AdviceRelation.In) &&
        c.argument.quantity?.value===s.relativeAdministrationInterval!.value &&
        c.argument.quantity?.unit===s.relativeAdministrationInterval!.unit)delay=c.argument;
     if(c.argument.role===Role.Time && c.argument.quantity?.comparator==="<=" &&
        (c.value.countMax===s.countMax && c.value.countMax!==undefined || c.value.occurrenceCap===s.occurrenceCap && !!s.occurrenceCap))cap=c.argument;
   }
   if(!delay || (s.countMax!==undefined||s.occurrenceCap) && !cap)return;
   const amount=a.repeatAmount?.argument;
   if(amount && (a.repeatAmount!.amount.actionBinding?.frame!==a.frame || a.frame.args.indexOf(amount)<0))return;
   return {source:m,frame:a.frame,amount,delay,cap,schedule:s};
 }}),
 binary({id:"repeat.host-link",left:memberPort,right:markerPort,out:linked,leftRequires:[is(active,true)],rightRequires:[is(joining,true)],
  apply:(m,k)=>({owner:m.value,edge:k.value})}),
 binary({id:"repeat.dependent-instruction",left:linked,right:follow,out:memberPort,
   apply:({value:{owner,edge}},{value:f}):CompositionMember|undefined=>{
     const d=owner.administration!, prior=owner.synsem, source=f.source.selectedAction?.head?.source.input;
     if(!source || !prior.head.schedule || f.amount && f.amount.quantity?.unit!==d.quantity.unit) return;
     const range={start:f.frame.span.start,end:f.source.sourceRange.end};
     const frame=preserveSelectedActionOrigin(f.frame,{...f.frame,args:[...f.frame.args,f.delay],span:range,sourceText:source.slice(range.start,range.end)});
     const pv=prior.head.schedule, oldBound=pv.countMax!==undefined || !!pv.occurrenceCap;
     // A normalized instruction can express the same upper bound on the
     // preceding medication. Require its original selected limit argument.
     const inherited=oldBound && prior.valence.temporal?.constraints?.some(c=>c.owner===d.owner &&
       c.argument?.quantity?.comparator==="<=" && (c.value.countMax!==undefined || !!c.value.occurrenceCap));
     if(pv.count!==undefined || f.cap && oldBound || !f.cap && !inherited)return;
     const cap=!f.cap?{}:f.schedule.countMax===undefined?{occurrenceCap:f.schedule.occurrenceCap}:{countMax:f.schedule.countMax};
     const v=prior.valence, directive=f.source.selectedAction!.directive;
     const medReference=!!f.amount || !f.frame.args.length;
     return {...owner,selectedAction:undefined,temporalBoundary:{before:owner.temporalBoundary?.before},
       key:[...keyParts(owner.key),edge,...keyParts(f.source.key),f.delay,f.cap],
       sourceRange:{start:owner.sourceRange.start,end:range.end},
       synsem:{...prior,head:{...prior.head,schedule:{...prior.head.schedule,...cap}},valence:{...v,
         instructionActions:[...(v.instructionActions??[]),frame],instructionDirectives:[...(v.instructionDirectives??[]),{...directive,frame}],
         instructions:[...(v.instructions??[]),{frames:[frame],attachment:"independent",text:frame.sourceText,wordingIntent:"selected-action-or-source"}],
         ...(medReference?{unresolvedFollowUpAmount:frame}:{})}}};
   }})
];
