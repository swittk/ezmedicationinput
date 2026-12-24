import type {CompositionMember} from "../../domain";
import type {ClinicalAction} from "../action";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import type {AdviceArgument,TextRange} from "../../../types";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";

/** Discharge actual selected Time/Duration arguments onto their quantity-free
 * care head. The clock/duration then remains clinical advice in every enclosing
 * list, not an extra medication due time, course length or regimen phase. */
export function bindProcedureArguments(m:CompositionMember, args:readonly AdviceArgument[],range:TextRange,
  localSchedule?:HpsgScheduleFeature):CompositionMember|undefined {
  const a=m.selectedAction, v=m.synsem.valence;
  if(!a?.head || !v.instructionOnlyActions || v.instructionOnlyActions!==v.instructionActions ||
    !args.length || m.administration || a.amount || a.repeatAmount || a.withholding && !a.withholding.requiresNegation)return;
  return appendProcedureArguments(m,a,args,range,localSchedule);
}
/** The original nondispensing holder has already been selected. Both a
 * temporal qualifier and an indication belong to that exact frame. */
export function appendProcedureArguments(m:CompositionMember,a:ClinicalAction,args:readonly AdviceArgument[],range:TextRange,
  localSchedule?:HpsgScheduleFeature):CompositionMember {
  const v=m.synsem.valence,prior=a.frame,input=a.head!.source.input;
  const frame=preserveSelectedActionOrigin(prior,{...prior,span:range,args:[...prior.args,...args],sourceText:input.slice(range.start,range.end)});
  const child:ClinicalAction={...a,frame,directive:{...a.directive,frame},
    method:a.method?{...a.method,actionOwner:frame}:undefined,site:a.site?{...a.site,actionOwner:frame}:undefined,
    receipts:[...a.receipts??[],...args],localSchedule:localSchedule??a.localSchedule};
  const frames=[frame];
  // Rebind any already selected complete instruction to the same newly
  // refined original care frame. A duration must not discard an independently
  // coded material, or make a second wording source hide Site or Activity.
  const instructions=v.instructions?.map(row=>row.frames?.length===1&&row.frames[0]===prior
    ? {...row,frames,text:frame.sourceText}:row);

  return {key:[m,...args],selectedAction:child,sourceRange:range,temporalBoundary:{before:frame,after:frame},
    synsem:{head:{},valence:{...v,site:child.site??v.site,instructionActions:frames,instructionOnlyActions:frames,instructionDirectives:[child.directive],instructions},
      cont:m.synsem.cont}};
}
