import type {HpsgPrnFeature,HpsgInstructionDirective} from "../../../hpsg/signature";
import type {TextRange,PrnReasonLookupRequest} from "../../../types";
import {keyParts,type CompositionMember} from "../../domain";
import type {Finding} from "../finding";
export interface Indication {readonly range:TextRange;readonly phase?:"onset";readonly conditional?:true;
 readonly adjustment?:HpsgInstructionDirective;readonly finding?:Finding;readonly previous?:Indication;readonly inherited?:true}
export function realizeIndication(last:Indication):HpsgPrnFeature{
 const ordered:Indication[]=[];for(let part:Indication|undefined=last;part;part=part.previous)ordered.push(part);
 const requests:PrnReasonLookupRequest[]=[],reasons:NonNullable<HpsgPrnFeature["reasons"]>=[];
 let phase:"onset"|undefined;
 for(let i=ordered.length-1;i>=0;i--){const p=ordered[i];if(!p.inherited)phase=p.phase;
   const f=p.finding;if(!f)continue;
   const text=f.argument.text,request:PrnReasonLookupRequest={originalText:text,text,normalized:f.normalized,canonical:f.normalized,
     range:f.range,inputText:f.input,sourceText:text,isProbe:false,...(phase?{triggerPhase:phase}:{})};
   requests.push(request);reasons.push({text,lookupRequest:request,...(phase?{triggerPhase:phase}:{})});
 }
 return {enabled:true,sourceRange:last.range,...(ordered[ordered.length-1].conditional?{conditional:true}:{}),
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
