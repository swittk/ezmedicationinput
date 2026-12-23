import { preserveSelectedActionOrigin } from "../../../action-origin";
import { medicationInstructionActionTypedWithholdingTarget } from "../../../instruction-action-terminology";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, type AdviceFrame, type TextRange } from "../../../types";
import { type HpsgRouteFeature, type HpsgDoseFeature, type HpsgInstructionDirective, type HpsgInstructionWithholdingDaughter } from "../../../hpsg/signature";
import type { CompositionSourceContext } from "../../source-context";
import { DIRECTIVES_BY_FIRST, normalizeTokenLower } from "../../../hpsg/lexical-classes";
import { clinicalActionPort, type ClinicalAction } from "../action";
import { agree, binary, field, is, present, recordPort, same, unary, lexeme, port, type Lexeme } from "../../kernel";

export interface NegativeOperator { readonly range:TextRange; readonly occurrence:object; readonly next:number; readonly prefixText:string }
export interface SignedAction {
  readonly directive:HpsgInstructionDirective; readonly frame:AdviceFrame; readonly input?:string; readonly start:number; readonly end:number; readonly amount?:HpsgDoseFeature;
  readonly route?:HpsgRouteFeature; readonly target?:HpsgInstructionWithholdingDaughter; readonly operator:object;
}
export const negativePort=port<NegativeOperator>("directive-scope.prohibitive-marker",v=>[v.occurrence,v.range.start,v.range.end]);
export const signedPort=recordPort<SignedAction>("directive-scope.signed-head",{directive:true,frame:true,input:true,start:true,end:true,amount:true,route:true,target:true,operator:true});
export function negativeLexicalReceipts(c:CompositionSourceContext) {
  const out:Lexeme<NegativeOperator>[]=[];
  for(let i=0;i<c.limit;i++) {
    const token=c.tokens[i];
    for(const prefix of DIRECTIVES_BY_FIRST.get(normalizeTokenLower(token))??[]) {
      if(prefix.polarity!==AdvicePolarity.Negate || prefix.requiresCoordination || prefix.complement)continue;
      const end=i+prefix.parts.length;
      if(end>c.limit)continue;
      let j=i+1;
      while(j<end && normalizeTokenLower(c.tokens[j])===prefix.parts[j-i])j++;
      if(j!==end || end>=c.limit)continue;
      const next=c.tokens[end].sourceStart;
      out.push(lexeme<NegativeOperator>(negativePort,i,end,{range:{start:token.sourceStart,end:c.tokens[end-1].sourceEnd},occurrence:token,next,
        prefixText:c.state.input.slice(token.sourceStart,next)},token));
    }
  }
  return out;
}

const head=field(clinicalActionPort,"head",a=>a.frame);
const director=field(clinicalActionPort,"directive.head",a=>a.directive.frame);
const holder=field(clinicalActionPort,"target.owner",a=>a.withholding?a.withholding.frame:a.frame);
const doseOwner=field(clinicalActionPort,"amount.owner",a=>a.amount?a.amount.actionBinding?.frame:a.frame);
const polarity=field(clinicalActionPort,"polarity",a=>a.frame.polarity);
const independent=field(clinicalActionPort,"independent",a=>!a.directive.dependent);
const target=field(clinicalActionPort,"target",a=>a.withholding);
const intrinsic=field(clinicalActionPort,"intrinsic-withholding",a=>!!a.definition.argumentParserConfig?.medicationConditionEffect &&
  !a.withholding?.requiresNegation);
const nextHead=field(negativePort,"next-head.start",m=>m.next);
const headStart=field(clinicalActionPort,"head.start",a=>a.directive.head.start);
const projectedFrames=new WeakMap<object,WeakMap<AdviceFrame,AdviceFrame>>();
function markNegative(m:NegativeOperator,a:ClinicalAction):SignedAction {
  let readings=projectedFrames.get(m.occurrence);
  if(!readings)projectedFrames.set(m.occurrence,readings=new WeakMap());
  let frame=readings.get(a.frame);
  if(!frame) {
    frame=preserveSelectedActionOrigin(a.frame,{...a.frame,force:AdviceForce.Warning,polarity:AdvicePolarity.Negate,
      span:{start:m.range.start,end:a.frame.span.end},sourceText:m.prefixText+a.frame.sourceText});
    readings.set(a.frame,frame);
  }
  return {...directiveReading(a,m.occurrence,m.range.start),frame};
}
const originalOwner=[same(head,director),same(head,holder),same(head,doseOwner)];

export function directiveReading(a:ClinicalAction,operator:object,start:number):SignedAction {
  return {directive:a.directive,frame:a.frame,input:a.head?.source.input,target:a.withholding,route:a.route,amount:a.amount,operator,start,end:a.frame.span.end};
}
const namedReference=field(clinicalActionPort,"original-medication-reference",a=>{
  if(a.withholding || !a.definition.argumentParserConfig?.medicationConditionEffect ||
      medicationInstructionActionTypedWithholdingTarget(a.definition,a.frame.args)!==true)return;
  return a.frame.args.find(x=>!x.relation && (x.role===AdviceArgumentRole.Object || x.role===AdviceArgumentRole.Theme) &&
    x.conceptId==="medication-dose" && x.span);
});
export const ownedActionRules=[
  unary({id:"directive-scope.medication-reference",input:clinicalActionPort,out:signedPort,
    requires:[...originalOwner,present(namedReference),is(independent,true)],
    apply:({value:a})=>({...directiveReading(a,a.directive,a.frame.span.start),
      target:{frame:a.frame,targetComplete:true as const,targetSource:[namedReference.read(a)!.span!],target:{sourceActionRanges:[a.frame.span]}}})}),
  binary({id:"directive-scope.explicit-negative-head",left:negativePort,right:clinicalActionPort,out:signedPort,
    rightRequires:[...originalOwner,is(polarity,undefined),is(independent,true)],
    unify:[agree(nextHead,headStart)],
    apply:({value:m},{value:a})=>markNegative(m,a)}),
  unary({id:"directive-scope.intrinsic-withholding",input:clinicalActionPort,out:signedPort,
    requires:[...originalOwner,present(target),is(intrinsic,true)],
    apply:({value:a})=>directiveReading(a,a.directive,a.frame.span.start)})
];
