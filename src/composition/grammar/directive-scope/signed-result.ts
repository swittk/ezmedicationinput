import {TimeSlot,selectedLocalTimeArgument,type TimeValue} from "../temporal/values";
import {ROUTE_SNOMED,routeAdjunctLabels} from "../../../maps";
import {SNOMED_SYSTEM} from "../../../snomed";
import {boundedPort,oneOf} from "../../bounded";
import {preserveSelectedActionOrigin} from "../../../action-origin";
import {AdviceArgumentRole,AdviceForce,AdvicePolarity,type AdviceModality,type AdviceArgument,type AdviceFrame,type TextRange} from "../../../types";
import type {HpsgInstructionDirective,HpsgInstructionWithholdingDaughter,HpsgDoseFeature,HpsgRouteFeature} from "../../../hpsg/signature";
import type {ClinicalAction,LocalNominal} from "../action/terms";

export interface NegativeOperator { readonly modality?:AdviceModality; readonly range:TextRange; readonly occurrence:object; readonly next:number; readonly prefixText:string }
export interface SignedAction {
  readonly directive:HpsgInstructionDirective; readonly frame:AdviceFrame; readonly input?:string; readonly start:number; readonly end:number; readonly amount?:HpsgDoseFeature;
  readonly route?:HpsgRouteFeature; readonly target?:HpsgInstructionWithholdingDaughter; readonly operator:object;
}
/** Only a genuine negative on the original bare medication head can
 * select a governed duration ceiling; a completed or nonmedication Action
 * retains ordinary signed semantics but cannot offer that unused valence. */
export type SignedValence={bareWitness:boolean;bareMedication:boolean;selectedActivity:boolean;standingTimeEligible:boolean;selectedTime:boolean};
export const signedValence={bareWitness:oneOf(false,true),bareMedication:oneOf(false,true),selectedActivity:oneOf(false,true),standingTimeEligible:oneOf(false,true),selectedTime:oneOf(false,true)};
export const originalSigned=boundedPort<SignedValence,SignedAction>("directive-scope.selected-negative",signedValence);
/** Project the selected Action, not a cache keyed only by its lexical frame.
 * Two completions of the same verb can have different owned Time/Need.
 * Nothing here can make a withholding target an executable administration. */
function scopedReading(a:ClinicalAction,operator:object,start:number,shared:boolean,markerText?:string,modality?:AdviceModality):SignedAction {
  const input=a.head?.source.input,t=a.standingTime,need=a.indication;
  const args:AdviceArgument[]=a.frame.args.slice();
  // Only an actually selected physical-form qualifier can contribute its
  // route: a bare patch, method default or another member is not evidence.
  const form=a.selectedQuantity?.formRoute;
  const route=a.explicitRouteDaughter??(a.route===form?form:undefined),routeSpan=route?.sourceRange;
  if(input!==undefined&&route&&!route.productFormKey&&routeSpan){
    const text=input.slice(routeSpan.start,routeSpan.end);
    args.push({role:AdviceArgumentRole.Route,text,normalized:route.code,span:routeSpan,i18n:routeAdjunctLabels(route.code,text),
      coding:{system:SNOMED_SYSTEM,...ROUTE_SNOMED[route.code]}});
  }
  if(t?.daughters)for(const d of t.daughters)args.push(selectedLocalTimeArgument(d));
  if(need && input!==undefined)args.push({role:AdviceArgumentRole.Manner,asNeeded:true,authoredPhrase:true,
    text:input.slice(need.range.start,need.range.end),span:need.range});
  const end=Math.max(a.frame.span.end,routeSpan?.end??0,t?.range.end??0,need?.range.end??0);
  const span={start:Math.min(start,t?.range.start??start,need?.range.start??start),end};
  const frame=preserveSelectedActionOrigin(a.frame,{...a.frame,span,args,...(modality?{modality}:{}),force:AdviceForce.Warning,polarity:AdvicePolarity.Negate,
    ...(shared?{polaritySource:"shared" as const}:{}),sourceText:input?.slice(span.start,end)??((markerText??"")+a.frame.sourceText)});
  const target=signedTemporalTarget(a.withholding,frame,t);
  return {...directiveReading(a,operator,span.start),directive:{...a.directive,frame},frame,target,end};
}
export function markNegative(m:NegativeOperator,a:ClinicalAction):SignedAction {
  return scopedReading(a,m.occurrence,m.range.start,false,m.prefixText,m.modality);
}
export function inheritOperator(witness:object,a:ClinicalAction):SignedAction {
  return scopedReading(a,witness,a.frame.span.start,true);
}
export function directiveReading(a:ClinicalAction,operator:object,start:number):SignedAction {
  return {directive:a.directive,frame:a.frame,input:a.head?.source.input,target:a.withholding,route:a.route,amount:a.amount,operator,start,end:a.frame.span.end};
}

function signedTemporalTarget(target:SignedAction["target"],frame:AdviceFrame,t?:TimeValue):SignedAction["target"]{
  const sched=t?.schedule;
  return target && {...target,frame,target:{...target.target,
    ...(sched?.dayOfWeek?.length && !sched.weekdayOrdinal && t && !t.calendarRestriction && !(t.slots&~(TimeSlot.Calendar|TimeSlot.Clock|TimeSlot.Anchor|TimeSlot.Window))?{excludedWeekdays:sched.dayOfWeek}:{}),
    ...(sched?.timeOfDay?{timeOfDay:sched.timeOfDay}:{}),...(sched?.when?{when:sched.when}:{}),
    ...(sched?.offset!==undefined?{offset:sched.offset}:{}),...(sched?.offsetMin!==undefined?{offsetMin:sched.offsetMin}:{}),
    ...(sched?.offsetMax!==undefined?{offsetMax:sched.offsetMax}:{}),...(sched?.clockWindow?{clockWindow:sched.clockWindow}:{}),...(sched?.unresolvedClock?.intervalProof?{incompleteClockWindow:true as const}:{})},
    ...(t?{targetSource:[...(target.targetSource??[]),t.range]}:{})};
}
/** A selected local modifier belongs to the same signed occurrence, never
 * an executable medication or an independently selected dose. */
export function withSignedArguments(a:SignedAction,t:TimeValue):SignedAction{
 return appendSignedArguments(a,t.range,t.daughters?.map(selectedLocalTimeArgument)??[],t);
}
export function withSignedActivity(a:SignedAction,n:LocalNominal):SignedAction{
 return appendSignedArguments(a,n.source.range,[n.argument]);
}
function appendSignedArguments(a:SignedAction,range:TextRange,args:readonly AdviceArgument[],timing?:TimeValue):SignedAction{
 const span={start:Math.min(a.start,range.start),end:Math.max(a.end,range.end)};
 const frame=preserveSelectedActionOrigin(a.frame,{...a.frame,span,args:[...a.frame.args,...args],
  sourceText:a.input?.slice(span.start,span.end)??a.frame.sourceText});
 return {...a,...span,frame,directive:{...a.directive,frame},target:signedTemporalTarget(a.target,frame,timing)};
}
