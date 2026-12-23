import {preserveSelectedActionOrigin} from "../../../action-origin";
import {selectNativeAdditionalInstruction} from "../../../hpsg/instruction-wording";
import type {HpsgInstructionFeature} from "../../../hpsg/signature";
import type {ClinicalAction,LocalNominal} from "../action/terms";
import {discharge} from "../action/discharge";
export function selectManner(a:ClinicalAction,n:LocalNominal):ClinicalAction{
 const bound=discharge({action:a,carrier:a.carrier},n,n.argument.role).action;
 return {...bound,manner:n};
}
export function mannerInstruction(a:ClinicalAction):HpsgInstructionFeature{
 const {source,argument}=a.manner!;
 const local=preserveSelectedActionOrigin(a.frame,{...a.frame,args:[argument],relation:argument.relation,span:source.range,sourceText:source.text});
 const selected=selectNativeAdditionalInstruction(source.text,[local]);
 return {...selected,coding:selected.coding??argument.coding,frames:[local],attachment:a.attachmentClass==="administration"?"administration":"independent"};
}
