import type {GrammarFamily} from "../../family";
import {binary,field,is,recordPort,type RegisteredRule} from "../../kernel";
import {markerPort,memberPort} from "../../domain";
import {clinicalActionPort,type ClinicalAction} from "../action";
import {AdviceArgumentRole as Role,AdviceForce} from "../../../types";
import {registeredMedicationMaterialReference} from "../../../advice";
import {productLicenseForOriginalHead} from "./valence";

/** A lexical preparation amount is an unconsumed product, not a dose on the
 * patient. Only the selected exposed head, not a completed program or a
 * previously used product, can be a supplier. Its other arguments (e.g.
 * a measured vehicle) are never substitute amounts. */
const supply=field(clinicalActionPort,"preparation.original-product",a=>{
 const b=a.amount?.actionBinding,license=a.head&&productLicenseForOriginalHead(a.head);
 return (license==="supply"||license==="transform")&&!!b?.preparation&&!b.administration&&b.frame===a.frame&&a.frame.args.indexOf(b.argument)>=0&&
   !a.carrier&&!a.withholding&&!a.frame.polarity&&!a.frame.modality&&a.frame.force===AdviceForce.Sequence&&
   !a.frame.args.some(x=>x.role===Role.Site||x.role===Role.Destination&&!!x.coding&&!x.administrationSiteReference);
});
/** Only a genuinely available, original medication recipient has a product
 * slot. A mismatched explicit object, its own amount, a warning, an opaque
 * independent program, and an ordinary non-drug procedure have no slot. */
const demand=field(clinicalActionPort,"preparation.product-recipient",a=>{
 const m=a.method;
 return !!a.head && productLicenseForOriginalHead(a.head)==="receive" && !!m && m.actionOwner===a.frame &&
   !a.amount&&!a.repeatAmount&&!a.withholding&&!a.carrier && !a.frame.polarity&&!a.frame.modality &&
   !a.directive.dependent && a.directive.activityForm!=="nonfinite" && a.frame.force===AdviceForce.Sequence &&
   a.frame.args.every(x=>x.role===Role.Site || x.role===Role.Manner || !!registeredMedicationMaterialReference(x));
});
const sequential=field(markerPort,"preparation.product-link",m=>m.kind==="and"||m.kind==="then");
import {type PendingProduct as Pending,realizeProductRecipient as receive} from "./discharge";
const marked=recordPort<Pick<Pending,"action"|"link">>("preparation.available-product",{action:true,link:true});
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

export const preparationGrammar={lexicalPorts:[],lexicalReceipts:()=>[],phraseRules:preparationRules};
