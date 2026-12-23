import {preserveSelectedActionOrigin} from "../../../action-origin";
import {AdviceForce,AdvicePolarity,type AdviceFrame,type TextRange} from "../../../types";
import type {HpsgInstructionDirective,HpsgInstructionWithholdingDaughter,HpsgDoseFeature,HpsgRouteFeature} from "../../../hpsg/signature";
import type {ClinicalAction} from "../action/terms";

export interface NegativeOperator { readonly range:TextRange; readonly occurrence:object; readonly next:number; readonly prefixText:string }
export interface SignedAction {
  readonly directive:HpsgInstructionDirective; readonly frame:AdviceFrame; readonly input?:string; readonly start:number; readonly end:number; readonly amount?:HpsgDoseFeature;
  readonly route?:HpsgRouteFeature; readonly target?:HpsgInstructionWithholdingDaughter; readonly operator:object;
}
const projectedFrames=new WeakMap<object,WeakMap<AdviceFrame,AdviceFrame>>();
export function markNegative(m:NegativeOperator,a:ClinicalAction):SignedAction {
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
/** A syntactically bound bare conjunct keeps its own source frame and every
 * argument. Only directive polarity is shared with the original overt marker. */
export function inheritOperator(witness:object,a:ClinicalAction):SignedAction {
  const frame=preserveSelectedActionOrigin(a.frame,{...a.frame,
    force:AdviceForce.Warning,polarity:AdvicePolarity.Negate,polaritySource:"shared"});
  return {...directiveReading(a,witness,a.frame.span.start),frame};
}
export function directiveReading(a:ClinicalAction,operator:object,start:number):SignedAction {
  return {directive:a.directive,frame:a.frame,input:a.head?.source.input,target:a.withholding,route:a.route,amount:a.amount,operator,start,end:a.frame.span.end};
}
