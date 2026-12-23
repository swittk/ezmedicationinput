import type {GrammarFamily} from "../../family";
import {binary,field,is,recordPort,type RegisteredRule} from "../../kernel";
import {keyParts,markerPort,memberPort,type ControlMarker,type CompositionMember} from "../../domain";
import {clinicalActionPort,type ClinicalAction} from "../action";
import {AdviceArgumentRole as Role,AdviceForce,AdviceRelation} from "../../../types";
import {registeredMedicationMaterialReference} from "../../../advice";
import {definitionCanRepresentPrimaryAdministration} from "../../../instruction-action-terminology";

/** A lexical preparation amount is an unconsumed product, not a dose on the
 * patient. Only the selected exposed head, not a completed program or a
 * previously used product, can be a supplier. Its other arguments (e.g.
 * a measured vehicle) are never substitute amounts. */
const supply=field(clinicalActionPort,"preparation.original-product",a=>{
 const b=a.amount?.actionBinding;
 return !!a.head&&!!b?.preparation&&!b.administration&&b.frame===a.frame&&a.frame.args.indexOf(b.argument)>=0&&
   !a.carrier&&!a.withholding&&!a.frame.polarity&&!a.frame.modality&&a.frame.force===AdviceForce.Sequence&&
   (a.definition.semanticClass==="prepare"||a.definition.semanticClass==="measure"||a.definition.semanticClass==="transfer")&&
   !a.frame.args.some(x=>x.role===Role.Site||x.role===Role.Destination&&!!x.coding&&!x.administrationSiteReference);
});
/** Only a genuinely available, original medication recipient has a product
 * slot. A mismatched explicit object, its own amount, a warning, an opaque
 * independent program, and an ordinary non-drug procedure have no slot. */
const demand=field(clinicalActionPort,"preparation.product-recipient",a=>{
 const m=a.method;
 return !!a.head && !!m && m.actionOwner===a.frame && m.headClass==="administration" &&
   definitionCanRepresentPrimaryAdministration(a.definition) && a.definition.definesDose===true &&
   !a.amount&&!a.repeatAmount&&!a.withholding&&!a.carrier && !a.frame.polarity&&!a.frame.modality &&
   !a.directive.dependent && a.directive.activityForm!=="nonfinite" && a.frame.force===AdviceForce.Sequence &&
   a.frame.args.every(x=>x.role===Role.Site || x.role===Role.Manner || !!registeredMedicationMaterialReference(x));
});
const sequential=field(markerPort,"preparation.product-link",m=>m.kind==="and"||m.kind==="then");
interface Pending {readonly action:ClinicalAction;readonly link:ControlMarker}
const marked=recordPort<Pending>("preparation.available-product",{action:true,link:true});
function receive(p:Pending,b:ClinicalAction):CompositionMember{
 const a=p.action,link=p.link,x=a.amount!,binding=x.actionBinding!;
 const dose={...x,attachmentClass:"administration" as const,actionBinding:{...binding,administration:b.frame}};
 const coord=link.kind==="and" ? [{left:a.frame,right:b.frame,coordination:"conjunction" as const,sourceRange:link.sourceRange}] : undefined;
 const rel=link.kind==="then" ? [{kind:AdviceRelation.Then,from:{action:a.frame,sourceRange:a.frame.span},to:{action:b.frame,sourceRange:b.frame.span},sourceRange:link.sourceRange}]:undefined;
 return {key:[a,...keyParts(link.key),b],sourceRange:{start:a.frame.span.start,end:b.frame.span.end},
   administration:{owner:b.frame,quantity:dose},temporalBoundary:{before:a.frame,after:b.frame},
   synsem:{head:{dose,method:b.method,route:b.route},valence:{site:b.site,instructionActions:[a.frame,b.frame],
     instructionDirectives:[a.directive,b.directive],instructionCoordinations:coord},cont:{instructionRelations:rel}}};
}
/** Two joins form one product-argument discharge; no schedule, choice,
 * preceding program, or conjunction history can enter either operand.
 * For a fixed pair of original action heads every supplier exposes one exact
 * selected amount and each recipient one empty slot. The marker must be
 * incident to both; distinct heads or provider readings remain distinct. */
export const preparationRules:readonly RegisteredRule[]=[
 binary({id:"product.marked-supply",left:clinicalActionPort,right:markerPort,out:marked,
  leftRequires:[is(supply,true)],rightRequires:[is(sequential,true)],apply:({value:action},{value:link})=>({action,link})}),
 binary({id:"product.consume",left:marked,right:clinicalActionPort,out:memberPort,rightRequires:[is(demand,true)],
  apply:({value:p},{value:b})=>receive(p,b)})
];

export const preparationGrammar:GrammarFamily={lexicalPorts:[],lexicalReceipts:()=>[],phraseRules:preparationRules};
