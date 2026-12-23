import {boundedPort,deriveBinary,slot,literal,fromRight} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {connectivePort} from "../program/markers";
import {actionSlots,measuredMemberPort,quantifiedNominal} from "../action/certified";
import {bindSelectedQuantity} from "../action/quantity";
import type {ClinicalAction} from "../action/terms";
import {realizeProductRecipient,type PendingProduct} from "./discharge";
const product=boundedPort<Record<never,never>,ClinicalAction>("product.selected-material",{});
const linked=boundedPort<Record<never,never>,PendingProduct>("product.original-linked-material",{});
/** One local dependency: the selected pharmaceutical quantity of an original
 * preparation can fill exactly one open, positive medication Method. A separate
 * quantity, disjunctive alternative, inhibitory target, or care-only Amount
 * cannot consume the product. A product is not itself a clinical member. */
export const certifiedProductGrammar:GrammarFamily={lexicalPorts:[],phraseRules:[
 deriveBinary({id:"product.prepare-material",left:actionSlots,right:quantifiedNominal,out:product,
   leftRequires:[is(slot(actionSlots,"productSlot"),"supply"),is(slot(actionSlots,"selectedAmount"),false)],
   rightRequires:[is(slot(quantifiedNominal,"basis"),"ordinary")],assign:{},
   selectedInputs:"both",realize:(_f,a,n)=>bindSelectedQuantity({action:a.value},n.value,"preparation")}),
 deriveBinary({id:"product.link",left:product,right:connectivePort,out:linked,
   rightRequires:[isOneOf(slot(connectivePort,"kind"),"and","then")],assign:{},
   selectedInputs:"both",realize:(_f,a,m)=>({action:a.value,link:m.value})}),
 deriveBinary({id:"product.fill-open-recipient",left:linked,right:actionSlots,out:measuredMemberPort,
  rightRequires:[is(slot(actionSlots,"productSlot"),"receive"),is(slot(actionSlots,"selectedAmount"),false)],
  assign:{kind:literal("measured"),before:literal(false),after:literal(true),owner:fromRight("owner"),negative:fromRight("negative")},
  selectedInputs:"both",realize:(_f,p,b)=>realizeProductRecipient(p.value,b.value)})]};
