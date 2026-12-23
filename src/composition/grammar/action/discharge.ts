import {field,is,port,unary} from "../../kernel";
import {memberPort,type CompositionMember} from "../../domain";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import {type AdviceArgument, type AdviceArgumentRole as Role} from "../../../types";
import {clinicalActionPort,nominalPort,type ClinicalAction,type LocalNominal} from "./terms";

export interface Open {readonly action:ClinicalAction; readonly carrier?:CompositionMember}
export const openPort=port<Open>("action.open-complements",o=>[o.action,o.carrier??null]);
const finite=field(clinicalActionPort,"finite",a=>!!a.head&&a.directive.activityForm!=="nonfinite");
const retained=field(memberPort,"retained.exterior-complements",m=>!!m.selectedAction &&
  m.temporalBoundary?.after===m.selectedAction.frame && m.sourceRange.end>m.selectedAction.frame.span.end);
export const openRules=[
  unary({id:"action.intrinsic-slots",input:clinicalActionPort,out:openPort,requires:[is(finite,true)],
    apply:a=>({action:a.value,carrier:a.value.carrier})}),
  unary({id:"action.retained-slots",input:memberPort,out:openPort,requires:[is(retained,true)],
    apply:m=>({action:m.value.selectedAction!,carrier:m.value})})
];
export const quantity=field(nominalPort,"quantity",n=>!!n.dose);
export const anatomy=field(nominalPort,"anatomy",n=>!!n.site);
export function discharge(o:Open,n:LocalNominal,role:Role) {
  const a=o.action,arg=n.argument,original=a.frame,span={start:Math.min(original.span.start,n.source.range.start),end:Math.max(original.span.end,n.source.range.end)};
  const selected:AdviceArgument=role===arg.role?arg:{...arg,role};
  const frame=preserveSelectedActionOrigin(original,{...original,args:[...original.args,selected],span,sourceText:n.source.input.slice(span.start,span.end)});
  const dose=a.amount,b=dose?.actionBinding;
  const action:ClinicalAction={...a,carrier:o.carrier,frame,directive:{...a.directive,frame},
    method:a.method?{...a.method,actionOwner:frame}:undefined,
    amount:b?{...dose,actionBinding:{...b,frame}}:dose,
    withholding:a.withholding?{...a.withholding,frame}:undefined,
    site:a.site?{...a.site,actionOwner:frame}:undefined,
    receipts:[...a.receipts??[],n]};
  return {selected,action};
}
