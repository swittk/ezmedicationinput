import {keyParts,type CompositionMember,type SelectedTokenSpan,type ControlMarker} from "../../domain";
import type {SignedAction} from "./signed-result";
import {convertQuantityValue,sameConvertedQuantityValue} from "../../../utils/units";
import {AdviceRelation} from "../../../types";
export type Dated={action:SignedAction;next?:Dated;link?:ControlMarker};
/** Both a specifically addressed restriction and a uniquely received whole-dose
 * weekday exclusion project the same original prohibition. No recipient is
 * discovered here by looking among other members. */
export function attachDatedWithholding(m:CompositionMember,chain:Dated,span:SelectedTokenSpan,partial:boolean):CompositionMember{
 return attachRestriction(m,chain,span,partial?"partial-weekday":"whole-weekday");
}
export function attachVisitWithholding(m:CompositionMember,action:SignedAction,span:SelectedTokenSpan,uncertainAddress=false):CompositionMember{
 const bound=attachRestriction(m,{action},span,"selected-visit");
 return uncertainAddress?{...bound,synsem:{...bound.synsem,valence:{...bound.synsem.valence,
   unresolvedAdministrationScope:"adjacent"}}}:bound;
}
export function disjointStatedDose(m:CompositionMember,action:SignedAction):boolean{
 const wanted=action.target!.target.dose,actual=m.synsem.head.dose;
 // This instruction still concerns the selected medication. A wholly distinct
 // stated dose cannot suppress one of its visits; retain the note itself.
 // Never infer a dose value for a default, range, allocation, or incomparable unit.
 if(wanted?.value!==undefined&&actual?.value!==undefined&&wanted.unit&&actual.unit&&
   !actual.defaulted&&!actual.unresolvedAmount&&!actual.divisionCount&&!actual.clinicalQuantity&&!wanted.range&&!actual.range&&!wanted.comparator&&!actual.comparator&&!actual.allocation&&!wanted.allocation){
   const from=wanted.unitIdentity?{unit:wanted.unitIdentity}:wanted;
   const selected=convertQuantityValue(wanted.value,from,actual);
   return selected!==null&&!sameConvertedQuantityValue(selected,actual.value,from,actual);
 }
 return false;
}
function attachRestriction(m:CompositionMember,chain:Dated,span:SelectedTokenSpan,mode:"whole-weekday"|"partial-weekday"|"selected-visit"):CompositionMember{
 const v=m.synsem.valence,c=m.synsem.cont,adj=c.clinicalAdjunct;
 const actions=[...v.instructionActions??[]],directives=[...v.instructionDirectives??[]],targets=[...v.instructionWithholding??[]],relations=[...c.instructionRelations??[]];
 const days=new Set<NonNullable<NonNullable<typeof adj>["excludedWeekdays"]>[number]>(),ranges=[...adj?.localRanges??[]],evidence=[...adj?.evidence??[]],key=[...keyParts(m.key)];
 let start=m.sourceRange.start,end=m.sourceRange.end;
 for(let n:Dated|undefined=chain;n;n=n.next){
  const a=n.action,f=a.frame,w=a.target!;actions.push(f);directives.push(a.directive);targets.push(w);key.push(f);ranges.push(f.span);
  for(const day of w.target.excludedWeekdays??[]) days.add(day);
  evidence.push({kind:mode==="selected-visit"?"unresolved":"calendar-exclusion",rule:mode==="selected-visit"?"directive-reference.withhold-selected-visit":"directive-reference.matched-calendar",ranges:[f.span]});
  start=Math.min(start,f.span.start);end=Math.max(end,f.span.end);
  if(n.next&&n.link){const nextFrame=n.next.action.frame;relations.push({kind:AdviceRelation.Then,from:{action:f,sourceRange:f.span},to:{action:nextFrame,sourceRange:nextFrame.span},sourceRange:n.link.sourceRange});}
 }
 const t=chain.action.target!.target,positionOnly=mode==="selected-visit"&&t.when?.length&&!days.size&&!t.timeOfDay?.length;
 const restriction=mode!=="whole-weekday"?
   {conditionTarget:{...t,...(days.size?{excludedWeekdays:[...days]}:{}),allocationUnresolved:true as const}}:
   {excludedWeekdays:[...new Set([...(adj?.excludedWeekdays??[]),...days])]};
 return {...m,key,sourceRange:{start,end},tokenSpans:[...m.tokenSpans??[],span],synsem:{...m.synsem,
  valence:{...v,...(positionOnly?{unresolvedAdministrationScope:"adjacent" as const}:{}),instructionActions:actions,instructionDirectives:directives,instructionWithholding:targets},
  cont:{...c,instructionRelations:relations,clinicalAdjunct:{...adj,...restriction,localRanges:ranges,evidence}}}};
}
