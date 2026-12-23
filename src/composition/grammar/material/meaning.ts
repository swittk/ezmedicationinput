import {preserveSelectedActionOrigin} from "../../../action-origin";
import {planAdditionalInstructionFromFrames} from "../../../advice";
import type {HpsgInstructionFeature} from "../../../hpsg/signature";
import {discharge} from "../action/discharge";
import type {ClinicalAction,LocalNominal} from "../action/terms";
export function selectMaterial(a:ClinicalAction,n:LocalNominal,dietary:boolean):ClinicalAction{
 const selected=discharge({action:a},n,n.argument.role).action;
 return {...selected,selectedMaterial:{operand:n,dietary}};
}
/** Material is an instruction argument. The local published advice excludes
 * the medication's Amount, Route and clock; its original Action remains the
 * owner. Use the existing typed coding registry, not a second scanner. */
export function materialInstruction(a:ClinicalAction,administration=!!a.amount):HpsgInstructionFeature {
 const n=a.selectedMaterial!.operand,source=n.source,local=preserveSelectedActionOrigin(a.frame,{...a.frame,
   args:a.procedureObject?[a.procedureObject.argument,n.argument]:[n.argument],relation:n.argument.relation,span:{start:a.frame.span.start,end:source.range.end},
   sourceText:a.procedureObject?a.frame.sourceText:n.governor?source.text:n.argument.text});
 const {instruction}=planAdditionalInstructionFromFrames(local.sourceText,[local]);
 return {...instruction,text:instruction.text||local.sourceText,frames:[local],
   attachment:administration?"administration":"independent",wordingIntent:instruction.coding?"selected-action-with-locales":"selected-action-or-source"};
}
