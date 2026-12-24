import {realizeOwnedTime} from "../temporal/owned-time";
import {processGraph,type Processed} from "./process";
import {publishSelectedActionAdjuncts} from "../action/member";
import {keyParts,type ControlMarker,type CompositionMember} from "../../domain";
import type {ClinicalAction} from "../action/terms";
/** Realize the one selected producer→recipient. Hidden product and sibling
 * history are never consulted to authorize this operation. */
export interface PendingProduct extends Processed {readonly link:ControlMarker}
export function realizeProductRecipient(p:PendingProduct,b:ClinicalAction):CompositionMember{
 const step=p.step,a=p.action,link=p.link,x=a.amount!,binding=x.actionBinding!;
 const dose={...x,attachmentClass:"administration" as const,actionBinding:{...binding,administration:b.frame}};
 const {frames,directives,coord,relations:rel}=processGraph(a,step,{action:b,link});
 const member=publishSelectedActionAdjuncts({selectedAction:b,key:[a,...(step?[step]:[]),...keyParts(link.key),b],sourceRange:{start:a.frame.span.start,end:b.frame.span.end},
   administration:{owner:b.frame,quantity:dose},temporalBoundary:{before:a.frame,after:b.frame},
   synsem:{head:{dose,method:b.method,route:b.route},valence:{site:b.site,instructionActions:frames,
     instructionDirectives:directives,instructionCoordinations:coord},cont:{instructionRelations:rel}}},b,true);
 // Only this authenticated transfer has the very same measured portion
 // on supplier and patient. A separately measured patient never reaches it.
 // Its own Time/indication is not licensed by the preparation schedule.
 return p.portionCadence&&!member.synsem.head.schedule
  ?realizeOwnedTime(member,p.portionCadence,a.frame,"administration"):member;
}
