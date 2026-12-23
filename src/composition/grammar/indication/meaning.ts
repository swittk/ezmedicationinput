import type {HpsgPrnFeature,HpsgInstructionDirective} from "../../../hpsg/signature";
import type {AdviceArgument,TextRange,PrnReasonLookupRequest} from "../../../types";
import {keyParts,type CompositionMember} from "../../domain";
import type {Finding} from "../finding";
export interface Indication {readonly range:TextRange;readonly phase?:"onset";readonly conditional?:true;
 readonly adjustment?:HpsgInstructionDirective;readonly finding?:Finding;readonly next?:Indication;readonly join?:"or"|"and";readonly inherited?:true}
export function realizeIndication(first:Indication):HpsgPrnFeature{
 const requests:PrnReasonLookupRequest[]=[],reasons:NonNullable<HpsgPrnFeature["reasons"]>=[];
 let observedFrequency:TextRange|undefined,conditional:boolean|undefined;
 let phase:"onset"|undefined,joint:PrnReasonLookupRequest[]|undefined,leaves:AdviceArgument[]|undefined;
 for(let p:Indication|undefined=first;p;p=p.next){
   if(!p.inherited){phase=p.phase;conditional=p.conditional;}
   const f=p.finding;if(!f)continue;
   if(f.observation)observedFrequency??=f.observation;
   const text=f.argument.text,request:PrnReasonLookupRequest={originalText:text,text,normalized:f.normalized,canonical:f.normalized,
     range:f.range,inputText:f.input,sourceText:text,isProbe:false,...(phase?{triggerPhase:phase}:{})};
   if(p.join==="and"){(joint??=[]).push(request);(leaves??=[]).push(f.argument);continue;}
   if(joint){
     joint.push(request);leaves!.push(f.argument);const range={start:joint[0].range!.start,end:f.range.end},text=f.input.slice(range.start,range.end);
     const phrase={...joint[0],originalText:text,text,sourceText:text,canonical:text,normalized:text,range,
       triggerPhase:joint.every(j=>j.triggerPhase==="onset")?"onset" as const:undefined};
     requests.push(phrase);reasons.push({text,lookupRequest:phrase,triggerPhase:phrase.triggerPhase,conjuncts:joint,
       selectedConjunction:{operator:"all",operands:leaves!,text,span:range}});joint=undefined;leaves=undefined;
   }else {requests.push(request);reasons.push({text,lookupRequest:request,...(f.observation?{observed:true as const,...(conditional&&!f.explicitNominal?{selectedPredicate:f.argument}:{})}:{}),...(phase?{triggerPhase:phase}:{})});}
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
 return {...m,key:[...keyParts(m.key),i],sourceRange:{start:Math.min(m.sourceRange.start,i.range.start),end:Math.max(m.sourceRange.end,i.range.end)},
   synsem:{...m.synsem,valence:{...m.synsem.valence,prn:realizeIndication(i),...(i.adjustment?{
    patientInstruction:{text:i.adjustment.frame.sourceText,sourceRange:i.adjustment.frame.span,selectedBy:i.adjustment.head},
    instructionActions:[...(m.synsem.valence.instructionActions??[]),i.adjustment.frame],
    instructionDirectives:[...(m.synsem.valence.instructionDirectives??[]),i.adjustment]}:{})}}};
}
