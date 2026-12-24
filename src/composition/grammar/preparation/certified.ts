import {qualifiedAction} from "../action/slot-projection";
import {openActionSlots} from "../action/certified-ports";
import {localPreparation,processSteps,preparationInstructions,type Processed} from "./process";
import {opaqueOcularConflict} from "../anatomy/ocular-license";
import {supplierKinds} from "./valence";
import {forwardSlots} from "../action/slot-projection";
import {boundedPort,deriveBinary,deriveUnary,slot,literal,fromRight,fromLeft} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {offerInstruction} from "../procedure/certified-sequence";
import {publishMember} from "../program/completion";
import type {CompositionMember} from "../../domain";
import {clinicalSourceRegion} from "../program/source-region";
import {connectivePort} from "../program/markers";
import {actionSlots,measuredMemberPort,quantifiedNominal,flag,negativeLicense,type NegativeLicense} from "../action/certified";
import {bindSelectedQuantity} from "../action/quantity";
import type {ClinicalAction} from "../action/terms";
import {realizeProductRecipient,type PendingProduct} from "./discharge";
const product=boundedPort<{committedDestination:boolean;ocularPermit:boolean},Processed>("product.selected-material",{committedDestination:flag,ocularPermit:flag});
const preparationInstruction=boundedPort<{},CompositionMember>("product.preparation-instruction",{});
const linked=boundedPort<{ocularPermit:boolean},PendingProduct>("product.original-linked-material",{ocularPermit:flag});
// Preparation only needs the actual still-open medication owner. Site,
// Route and other prior selections remain on that original packed Action;
// none are independent evidence for a new product recipient.
interface Patient {ocularPermit:boolean;explicitRoute:boolean;negative:NegativeLicense;qualified:boolean;singularImmediate:boolean}
const patientLayout={ocularPermit:flag,explicitRoute:flag,negative:negativeLicense,qualified:flag,singularImmediate:flag};
const recipient=boundedPort<Patient,ClinicalAction>("product.open-recipient",patientLayout);
const scopedPatient=boundedPort<Patient,ClinicalAction>("product.selected-final-patient",patientLayout);
const patientRequirements=[is(slot(actionSlots,"productSlot"),"receive"),is(slot(actionSlots,"selectedAmount"),false)];
const patientFields={ocularPermit:fromLeft("ocularPermit"),explicitRoute:fromLeft("explicitRoute"),negative:fromLeft("negative"),qualified:qualifiedAction,singularImmediate:fromLeft("singularImmediate")};
function discharge(id:string,right:typeof recipient,open:boolean){return deriveBinary({id,left:linked,right,out:measuredMemberPort,weight:1,
  excludes:{left:opaqueOcularConflict.right,right:opaqueOcularConflict.left},
  assign:{methodIdentity:literal(null),prescribedUnit:literal(null),prescribedSite:literal(null),basis:literal("ordinary"),singularImmediate:fromRight("singularImmediate"),kind:literal("measured"),qualified:fromRight("qualified"),timeAuthority:literal(open?"postposed-action":"open-action"),before:literal(false),after:literal(true),negative:fromRight("negative")},
  selectedInputs:"both",realize:(_f,p,b)=>({...realizeProductRecipient(p.value,b.value),exteriorAction:{action:b.value,publish:(refined:ClinicalAction)=>realizeProductRecipient(p.value,refined)}})});}
/** One local dependency: the selected pharmaceutical quantity of an original
 * preparation can fill exactly one open, positive medication Method. A separate
 * quantity, disjunctive alternative, inhibitory target, or care-only Amount
 * cannot consume the product. A product is not itself a clinical member. */
export const certifiedProductGrammar:GrammarFamily={lexicalPorts:[],phraseRules:[
 deriveBinary({id:"product.prepare-material",left:actionSlots,right:quantifiedNominal,out:openActionSlots,
   leftRequires:[isOneOf(slot(actionSlots,"productSlot"),...supplierKinds),is(slot(actionSlots,"use"),"preparation"),is(slot(actionSlots,"selectedAmount"),false)],
   rightRequires:[is(slot(quantifiedNominal,"basis"),"ordinary")],assign:{...forwardSlots(),suppliedOcularPermit:fromRight("ocularPermit"),selectedAmount:literal(true),basis:literal("ordinary")},
   selectedInputs:"both",realize:(_f,a,n)=>bindSelectedQuantity({action:a.value},n.value,"preparation")}),
 deriveUnary({id:"product.selected-preparation",input:actionSlots,out:product,requires:[is(slot(actionSlots,"use"),"preparation"),isOneOf(slot(actionSlots,"productSlot"),...supplierKinds),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"ordinary")],assign:{committedDestination:fromLeft("selectedSite"),ocularPermit:fromLeft("suppliedOcularPermit")},selectedInputs:"left",realize:(_f,a)=>localPreparation(a.value)}),
 ...processSteps(product),
 // A prepared amount is also an authored instruction. Without a lawful
 // transfer it remains on the preparation, never a patient dose.
 deriveUnary({id:"product.complete-preparation-instruction",input:product,out:preparationInstruction,assign:{},selectedInputs:"left",realize:(_f,p)=>preparationInstructions(p.value)}),
 offerInstruction(preparationInstruction,undefined,true),publishMember(preparationInstruction),
 deriveBinary({id:"product.link",left:product,right:connectivePort,out:linked,
   leftRequires:[is(slot(product,"committedDestination"),false)],rightRequires:[isOneOf(slot(connectivePort,"kind"),"and","then")],assign:{ocularPermit:fromLeft("ocularPermit")},
   selectedInputs:"both",realize:(_f,a,m)=>({...a.value,link:m.value})}),
 deriveUnary({id:"product.selected-recipient",input:actionSlots,out:recipient,
   requires:[...patientRequirements,is(slot(actionSlots,"selectedActivity"),false),is(slot(actionSlots,"selectedTime"),false)],
   assign:patientFields,selectedInputs:"left",realize:(_f,x)=>x.value}),
 // A complete patient can retain a locally attached Time (irrespective of
 // the order of its Site, indications or other valence) at the real clause
 // end. It does not get a second exterior Time slot. The untouched opening
 // above remains available anywhere to consume a future postposed adjunct.
 deriveUnary({id:"product.selected-final-patient",input:actionSlots,out:scopedPatient,fromRegion:clinicalSourceRegion.suffix,
   requires:[...patientRequirements,is(slot(actionSlots,"selectedTime"),true)],assign:patientFields,selectedInputs:"left",realize:(_f,x)=>x.value}),
 discharge("product.fill-open-recipient",recipient,true),discharge("product.fill-final-patient",scopedPatient,false)]};
