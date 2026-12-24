import {composeLocalizedRecords} from "../../../localization";
import {getAdviceRelationRealizations} from "../../../relation-terminology";
import {joinLocalizedTokens} from "../../../locale-realization";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import type {ClinicalAction} from "../action/terms";
import {appendProcedureArguments} from "../procedure/local-time";
import type {HpsgPrnFeature,HpsgInstructionDirective} from "../../../hpsg/signature";
import {AdviceArgumentRole,type AdviceArgument,type TextRange,type PrnReasonLookupRequest} from "../../../types";
import {defaultSymptomForWording} from "../../../symptom-terminology";
import {localAsNeededLabels} from "../../../locale-realization";
import {keyParts,type CompositionMember} from "../../domain";
import type {Finding} from "../finding";
export interface Indication {readonly range:TextRange;readonly phase?:"onset";readonly conditional?:true;
 readonly adjustment?:HpsgInstructionDirective;readonly finding?:Finding;readonly next?:Indication;readonly join?:"or"|"and";readonly inherited?:true}
/** A local instruction's own indication has no claim on its host's dispensed medicine. */
export function localIndicationArgument(need:Indication,input:string):AdviceArgument{
 const text=input.slice(need.range.start,need.range.end),f=need.finding;
 const single=!need.next&&!need.phase&&!need.adjustment;
 const original=single&&f?.argument.coding?defaultSymptomForWording(f.argument.coding.system,f.argument.coding.code,f.argument.text):undefined;
 const reason=original?.i18n??f?.argument.i18n;
 const labels=single?(f?(reason?localAsNeededLabels(reason,original?.text??f.normalized,f.argument.text):undefined):localAsNeededLabels()):undefined;
 return {role:AdviceArgumentRole.Manner,asNeeded:true,...(labels?{i18n:labels}:{authoredPhrase:true}),span:need.range,text,
  ...(f&&single?{components:[{role:"head" as const,text:f.argument.text,coding:f.argument.coding}]}:{})};
}
export function realizeIndication(first:Indication):HpsgPrnFeature{
 const requests:PrnReasonLookupRequest[]=[],reasons:NonNullable<HpsgPrnFeature["reasons"]>=[];
 let observedFrequency:TextRange|undefined,conditional:boolean|undefined;
 let phase:"onset"|undefined,joint:PrnReasonLookupRequest[]|undefined,leaves:AdviceArgument[]|undefined;
 for(let p:Indication|undefined=first;p;p=p.next){
   if(!p.inherited){phase=p.phase;conditional=p.conditional;}
   const f=p.finding;if(!f)continue;
   if(f.observation)observedFrequency??=f.observation;
   const text=f.argument.text,request:PrnReasonLookupRequest={originalText:text,text,normalized:f.normalized,canonical:f.normalized,
     range:f.range,inputText:f.input,sourceText:text,isProbe:false,...f.location,...(phase?{triggerPhase:phase}:{})};
   if(p.join==="and"){(joint??=[]).push(request);(leaves??=[]).push(f.argument);continue;}
   if(joint){
     joint.push(request);leaves!.push(f.argument);const range={start:joint[0].range!.start,end:f.range.end},text=f.input.slice(range.start,range.end);
     const phrase={...joint[0],originalText:text,text,sourceText:text,canonical:text,normalized:text,range,
       triggerPhase:joint.every(j=>j.triggerPhase==="onset")?"onset" as const:undefined};
     requests.push(phrase);reasons.push({text,lookupRequest:phrase,triggerPhase:phrase.triggerPhase,conjuncts:joint,
       selectedConjunction:{operator:"all",operands:leaves!,text,span:range}});joint=undefined;leaves=undefined;
   }else {requests.push(request);reasons.push({text,lookupRequest:request,...(f.qualified?{selectedPredicate:f.argument,nominalState:true as const}:{}),...(f.observation?{observed:true as const,...(conditional&&!f.explicitNominal?{selectedPredicate:f.argument}:{})}:{}),...(phase?{triggerPhase:phase}:{})});}
 }
 return {enabled:true,sourceRange:first.range,...(observedFrequency?{observedFrequency}:{}),...(first.conditional?{conditional:true}:{}),
   ...(reasons.length?{reasonText:reasons[0].text,lookupRequests:requests,reasons,
     ...(requests.length===1?{lookupRequest:requests[0]}:{}),
     ...(reasons.every(r=>r.triggerPhase==="onset")?{triggerPhase:"onset" as const}:{})}:{})};
}

/** An indication belongs to the selected medication Action, irrespective of
 * which rightful measured material supplied its dose. Extend its source
 * envelope without changing the amount, method, preparations or owner. */
export function withSelectedIndication(m:CompositionMember,i:Indication|undefined):CompositionMember{
 if(!i)return m;
 const local=m.selectedAction,v=m.synsem.valence;
 if(local?.head&&v.instructionOnlyActions&&v.instructionOnlyActions===v.instructionActions){
   const range={start:Math.min(m.sourceRange.start,i.range.start),end:Math.max(m.sourceRange.end,i.range.end)};
   return appendProcedureArguments(m,local,[localIndicationArgument(i,local.head.source.input)],range);
 }
 return {...m,key:[...keyParts(m.key),i],sourceRange:{start:Math.min(m.sourceRange.start,i.range.start),end:Math.max(m.sourceRange.end,i.range.end)},
   synsem:{...m.synsem,valence:{...m.synsem.valence,prn:realizeIndication(i),...(i.adjustment?{
    patientInstruction:{text:i.adjustment.frame.sourceText,sourceRange:i.adjustment.frame.span,selectedBy:i.adjustment.head},
    instructionActions:[...(m.synsem.valence.instructionActions??[]),i.adjustment.frame],
    instructionDirectives:[...(m.synsem.valence.instructionDirectives??[]),i.adjustment]}:{})}}};
}

/** The finding code denotes the reason, not an administration trigger or
 * a code for the whole instruction. Project its original For relation. */
export function therapeuticInstruction(a:ClinicalAction){
 const n=a.therapeuticPurpose!,s=n.source,arg=n.argument,relation=arg.relation!;
 const labels=composeLocalizedRecords([getAdviceRelationRealizations(relation),arg.i18n],([g,target],loc)=>joinLocalizedTokens(loc,[g,target]))??{};
 if(s.sourceLocale)labels[s.sourceLocale]=s.text;
 const frame=preserveSelectedActionOrigin(a.frame,{...a.frame,args:[arg],span:s.range,sourceText:s.text});
 return {attachment:"administration" as const,text:s.text,i18n:labels,frames:[frame]};
}
