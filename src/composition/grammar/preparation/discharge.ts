import {publishSelectedActionAdjuncts} from "../action/member";
import {keyParts,type ControlMarker,type CompositionMember} from "../../domain";
import type {ClinicalAction} from "../action/terms";
import {AdviceRelation} from "../../../types";
/** Realize the one selected producer→recipient. Hidden product and sibling
 * history are never consulted to authorize this operation. */
export interface PendingProduct {readonly action:ClinicalAction;readonly link:ControlMarker}
export function realizeProductRecipient(p:PendingProduct,b:ClinicalAction):CompositionMember{
 const a=p.action,link=p.link,x=a.amount!,binding=x.actionBinding!;
 const dose={...x,attachmentClass:"administration" as const,actionBinding:{...binding,administration:b.frame}};
 const coord=link.kind==="and" ? [{left:a.frame,right:b.frame,coordination:"conjunction" as const,sourceRange:link.sourceRange}] : undefined;
 const rel=link.kind==="then" ? [{kind:AdviceRelation.Then,from:{action:a.frame,sourceRange:a.frame.span},to:{action:b.frame,sourceRange:b.frame.span},sourceRange:link.sourceRange}]:undefined;
 return publishSelectedActionAdjuncts({selectedAction:b,key:[a,...keyParts(link.key),b],sourceRange:{start:a.frame.span.start,end:b.frame.span.end},
   administration:{owner:b.frame,quantity:dose},temporalBoundary:{before:a.frame,after:b.frame},
   synsem:{head:{dose,method:b.method,route:b.route},valence:{site:b.site,instructionActions:[a.frame,b.frame],
     instructionDirectives:[a.directive,b.directive],instructionCoordinations:coord},cont:{instructionRelations:rel}}},b,true);
}
