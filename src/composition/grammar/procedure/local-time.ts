import type {CompositionMember} from "../../domain";
import type {ClinicalAction} from "../action";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import type {AdviceArgument,TextRange} from "../../../types";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";

/** Discharge actual selected Time/Duration arguments onto their quantity-free
 * care head. The clock/duration then remains clinical advice in every enclosing
 * list, not an extra medication due time, course length or regimen phase. */
export function bindProcedureArguments(m:CompositionMember, args:readonly AdviceArgument[],range:TextRange,
  localSchedule:HpsgScheduleFeature):CompositionMember|undefined {
  const a=m.selectedAction, v=m.synsem.valence;
  if(!a?.head || !v.instructionOnlyActions || v.instructionOnlyActions!==v.instructionActions ||
    !args.length || m.administration || a.amount || a.repeatAmount || a.withholding && !a.withholding.requiresNegation)return;
  const prior=a.frame,input=a.head.source.input;
  const frame=preserveSelectedActionOrigin(prior,{...prior,span:range,args:[...prior.args,...args],sourceText:input.slice(range.start,range.end)});
  const child:ClinicalAction={...a,frame,directive:{...a.directive,frame},
    method:a.method?{...a.method,actionOwner:frame}:undefined,site:a.site?{...a.site,actionOwner:frame}:undefined,
    receipts:[...a.receipts??[],...args],localSchedule};
  const frames=[frame];
  return {key:[m,...args],selectedAction:child,sourceRange:range,temporalBoundary:{before:frame,after:frame},
    synsem:{head:{},valence:{instructionActions:frames,instructionOnlyActions:frames,instructionDirectives:[child.directive],
      instructions:[{frames,attachment:"independent",text:frame.sourceText,wordingIntent:"selected-action-or-source"}]},
      cont:{}}};
}
