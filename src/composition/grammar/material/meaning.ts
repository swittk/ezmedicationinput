import type {GovernedSubstance} from "./operand";
import {keyParts,type CompositionMember} from "../../domain";
import {selectedArgumentPresenter} from "../../../selected-argument-wording";
import {getAdviceRelationRealizations} from "../../../relation-terminology";
import {governedSubstanceWording} from "../../../instruction-action-locale-adapter";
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
 // The dose already publishes its Action. An uncoded governed phrase is
 // its adjunct, not a second independent command headed by that Action.
 if(administration&&!a.procedureObject&&!instruction.coding&&"nounSource" in n)
   return {...nominalAccompaniment(n as GovernedSubstance),frames:[local]};
 return {...instruction,text:instruction.text||local.sourceText,frames:[local],
   attachment:administration?"administration":"independent",wordingIntent:instruction.coding?"selected-action-with-locales":"selected-action-or-source"};
}

/** The noun prescription has no verb. Preserve the explicitly attached PP as
 * an administration instruction; its substance code is not a code for the PP. */
function nominalAccompaniment(n:GovernedSubstance):HpsgInstructionFeature{
 const s=n.source,arg=selectedArgumentPresenter(s.sourceLocale).argument(n.argument);
 const relations=getAdviceRelationRealizations(arg.relation,"complement"),labels:Record<string,string>={};
 // An untranslated descriptive noun still has its original wording. It is
 // the complement alone that remains untranslated; the selected governor
 // must not be regenerated as another standalone dosing command.
 if(relations)for(const locale of Object.keys(relations)){
  const wording=governedSubstanceWording(arg,locale);if(wording)labels[locale]=wording;
 }
 if(s.sourceLocale)labels[s.sourceLocale]=s.text;
 const {governor,nounSource}=n;
 return {attachment:"administration",text:s.text,i18n:labels,evidence:[{rule:"material.govern-substance",lexicalCategory:"instruction",
  spans:[{...governor.range,text:governor.text},{...nounSource.range,text:nounSource.text}]}]};
}

/** The sole selected original medication noun or affirmative predicate receives
 * this advice. Keep existing eligibility, restrictions and any other notes. */
export function accompanyMember(m:CompositionMember,n:GovernedSubstance):CompositionMember{
 return {...m,key:[...keyParts(m.key),n.argument],sourceRange:{start:Math.min(m.sourceRange.start,n.source.range.start),end:Math.max(m.sourceRange.end,n.source.range.end)},
   synsem:{...m.synsem,valence:{...m.synsem.valence,instructions:[...(m.synsem.valence.instructions??[]),nominalAccompaniment(n)]}}};
}
