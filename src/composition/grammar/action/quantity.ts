import {runtimeOf} from "../dimensional/meaning";
import {completeRecipient} from "../anatomy/recipient";
import {binary,is} from "../../kernel";
import {clinicalActionPort,nominalPort,type LocalNominal,type ClinicalAction} from "./terms";
import {openPort,quantity,discharge,type Open} from "./discharge";
import {AdviceArgumentRole as R} from "../../../types";
import {acceptsElidedRepeatDose,definitionCanRepresentPrimaryAdministration,isMedicationWithholdingHeadCandidate,
  medicationInstructionActionTypedWithholdingTarget} from "../../../instruction-action-terminology";
import type {HpsgDoseFeature,HpsgInstructionWithholdingDaughter} from "../../../hpsg/signature";

/** A lexical quantity by itself is not a dose. The actual head's valence
 * distinguishes a preparation material, repeat reference, signed target and
 * a positive independent administration. No later carrier can choose again. */
export const selectQuantity=binary({id:"action.selected-quantity",left:openPort,right:nominalPort,out:clinicalActionPort,
  rightRequires:[is(quantity,true)],apply:({value:o},{value:n})=>receiveQuantity(o,n)});
export function receiveQuantity(o:Open,n:LocalNominal) {
    const a=o.action,license=quantityLicense(a.definition);
    if(license==="none" || a.amount || a.repeatAmount || a.frame.args.some(x=>x.quantity && x.role===R.Amount))return;
    if(license==="medication" && o.carrier?.synsem.head.schedule?.attachmentClass==="procedure")return;
    if(license==="preparation" && a.definition.argumentParser==="mix-substance" && a.frame.args.some(x=>x.role===R.Theme))return;
    return bindSelectedQuantity(o,n,license);
}
/** Intrinsic lexical selection, independent of the sentence or target. */
export function quantityLicense(def:ClinicalAction["definition"]):"preparation"|"withholding"|"repeat"|"medication"|"none" {
  if(def.argumentParserConfig?.medicationConditionEffect)return "withholding";
  if(def.semanticClass==="repeat" && acceptsElidedRepeatDose(def))return "repeat";
  if(def.acceptsAmount && (def.semanticClass==="prepare" || def.procedural && def.definesDose && !definitionCanRepresentPrimaryAdministration(def)))return "preparation";
  return def.definesDose && def.acceptsAmount!==false?"medication":"none";
}
/** Realization of the selected relation; its intrinsic license and original two
 * daughters are already selected. No chart admission or winner choice here. */
export function bindSelectedQuantity(o:Open,n:LocalNominal,license:Exclude<ReturnType<typeof quantityLicense>,"none">):ClinicalAction {
    const def=o.action.definition,prep=license==="preparation",repeat=license==="repeat",signed=license==="withholding";
    const role=prep && def.argumentParser==="mix-substance"?R.Theme:n.argument.role;
    const part=discharge(o,n,role),selected=part.selected;
    const action=n.productForm?discharge({...o,action:part.action},n.productForm,n.productForm.argument.role).action:part.action,frame=action.frame;
    const d:HpsgDoseFeature={...n.dose!,attachmentClass:prep||signed||repeat?"procedure":"administration",
      actionBinding:{frame,argument:selected,...(prep?{preparation:role===R.Theme?"theme" as const:"amount" as const}:{})}};
    let withholding:HpsgInstructionWithholdingDaughter|undefined=action.withholding;
    const conditional=medicationInstructionActionTypedWithholdingTarget(def,frame.args)===true;
    if(conditional || isMedicationWithholdingHeadCandidate(def,true)&&medicationInstructionActionTypedWithholdingTarget(def,frame.args,true)===true){
      withholding={frame,target:{dose:{value:d.value,range:d.range,unit:d.unit},sourceActionRanges:[frame.span]},targetComplete:true,
        targetSource:selected.span?[selected.span]:[],...(!conditional?{requiresNegation:true as const}:{})};
    }
    const selectedAction=completeRecipient({...action,selectedQuantity:n,withholding,amount:!repeat&&!signed?d:action.amount,repeatAmount:repeat?{argument:selected,amount:d}:action.repeatAmount});
    return selectedAction.pendingRuntime?runtimeOf(selectedAction,selectedAction.pendingRuntime):selectedAction;
}
