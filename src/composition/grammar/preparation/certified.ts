import {forwardSlots} from "../action/slot-projection";
import {boundedPort,deriveBinary,deriveUnary,slot,literal,fromRight,fromLeft} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {offerInstruction} from "../procedure/certified-sequence";
import {publishMember} from "../program/completion";
import {publishActionMember} from "../action/member";
import type {CompositionMember} from "../../domain";
import {connectivePort} from "../program/markers";
import {actionSlots,measuredMemberPort,quantifiedNominal,flag,ownerOccurrence,negativeLicense,type NegativeLicense} from "../action/certified";
import {bindSelectedQuantity} from "../action/quantity";
import type {ClinicalAction} from "../action/terms";
import {realizeProductRecipient,type PendingProduct} from "./discharge";
const product=boundedPort<{committedDestination:boolean},ClinicalAction>("product.selected-material",{committedDestination:flag});
const preparationInstruction=boundedPort<{},CompositionMember>("product.preparation-instruction",{});
const linked=boundedPort<Record<never,never>,PendingProduct>("product.original-linked-material",{});
// Preparation only needs the actual still-open medication owner. Site,
// Route and other prior selections remain on that original packed Action;
// none are independent evidence for a new product recipient.
const recipient=boundedPort<{owner:object;negative:NegativeLicense;qualified:boolean},ClinicalAction>("product.open-recipient",{owner:ownerOccurrence,negative:negativeLicense,qualified:flag});
/** One local dependency: the selected pharmaceutical quantity of an original
 * preparation can fill exactly one open, positive medication Method. A separate
 * quantity, disjunctive alternative, inhibitory target, or care-only Amount
 * cannot consume the product. A product is not itself a clinical member. */
export const certifiedProductGrammar:GrammarFamily={lexicalPorts:[],phraseRules:[
 deriveBinary({id:"product.prepare-material",left:actionSlots,right:quantifiedNominal,out:actionSlots,
   leftRequires:[is(slot(actionSlots,"productSlot"),"supply"),is(slot(actionSlots,"use"),"preparation"),is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"selectedTime"),false)],
   rightRequires:[is(slot(quantifiedNominal,"basis"),"ordinary")],assign:{...forwardSlots(),selectedAmount:literal(true),basis:literal("ordinary")},
   selectedInputs:"both",realize:(_f,a,n)=>bindSelectedQuantity({action:a.value},n.value,"preparation")}),
 deriveUnary({id:"product.selected-preparation",input:actionSlots,out:product,requires:[is(slot(actionSlots,"use"),"preparation"),is(slot(actionSlots,"productSlot"),"supply"),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"ordinary")],assign:{committedDestination:fromLeft("selectedSite")},selectedInputs:"left",realize:(_f,a)=>a.value}),
 // A prepared amount is also an authored instruction. Without a lawful
 // transfer it remains on the preparation, never a patient dose.
 deriveUnary({id:"product.complete-preparation-instruction",input:product,out:preparationInstruction,assign:{},selectedInputs:"left",realize:(_f,p)=>publishActionMember(p.value,"instruction-only")}),
 offerInstruction(preparationInstruction,undefined,true),publishMember(preparationInstruction),
 deriveBinary({id:"product.link",left:product,right:connectivePort,out:linked,
   leftRequires:[is(slot(product,"committedDestination"),false)],rightRequires:[isOneOf(slot(connectivePort,"kind"),"and","then")],assign:{},
   selectedInputs:"both",realize:(_f,a,m)=>({action:a.value,link:m.value})}),
 deriveUnary({id:"product.selected-recipient",input:actionSlots,out:recipient,
   requires:[is(slot(actionSlots,"productSlot"),"receive"),is(slot(actionSlots,"selectedActivity"),false),is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"selectedTime"),false)],
   assign:{owner:fromLeft("owner"),negative:fromLeft("negative"),qualified:fromLeft("selectedIndication")},selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"product.fill-open-recipient",left:linked,right:recipient,out:measuredMemberPort,
  assign:{methodIdentity:literal(null),prescribedUnit:literal(null),prescribedSite:literal(null),basis:literal("ordinary"),singularImmediate:literal(false),kind:literal("measured"),qualified:fromRight("qualified"),timeAuthority:literal("postposed-action"),before:literal(false),after:literal(true),negative:fromRight("negative")},
  selectedInputs:"both",realize:(_f,p,b)=>({...realizeProductRecipient(p.value,b.value),exteriorAction:{action:b.value,publish:(refined:ClinicalAction)=>realizeProductRecipient(p.value,refined)}})})]};
