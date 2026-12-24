import {keyParts,type CompositionMember,type SelectedTokenSpan,type ControlMarker} from "../../domain";
import type {SignedAction} from "./signed-result";
import {AdviceRelation} from "../../../types";
export type Dated={action:SignedAction;next?:Dated;link?:ControlMarker};
/** Both a specifically addressed restriction and a uniquely received whole-dose
 * weekday exclusion project the same original prohibition. No recipient is
 * discovered here by looking among other members. */
export function attachDatedWithholding(m:CompositionMember,chain:Dated,span:SelectedTokenSpan,partial:boolean):CompositionMember{
 const v=m.synsem.valence,c=m.synsem.cont,adj=c.clinicalAdjunct;
 const actions=[...v.instructionActions??[]],directives=[...v.instructionDirectives??[]],targets=[...v.instructionWithholding??[]],relations=[...c.instructionRelations??[]];
 const days=new Set<NonNullable<NonNullable<typeof adj>["excludedWeekdays"]>[number]>(),ranges=[...adj?.localRanges??[]],evidence=[...adj?.evidence??[]],key=[...keyParts(m.key)];
 let start=m.sourceRange.start,end=m.sourceRange.end;
 for(let n:Dated|undefined=chain;n;n=n.next){
  const a=n.action,f=a.frame,w=a.target!;actions.push(f);directives.push(a.directive);targets.push(w);key.push(f);ranges.push(f.span);
  for(const day of w.target.excludedWeekdays!) days.add(day);
  evidence.push({kind:"calendar-exclusion",rule:"directive-reference.matched-calendar",ranges:[f.span]});
  start=Math.min(start,f.span.start);end=Math.max(end,f.span.end);
  if(n.next&&n.link){const nextFrame=n.next.action.frame;relations.push({kind:AdviceRelation.Then,from:{action:f,sourceRange:f.span},to:{action:nextFrame,sourceRange:nextFrame.span},sourceRange:n.link.sourceRange});}
 }
 const restriction=partial?
   {conditionTarget:{...chain.action.target!.target,excludedWeekdays:[...days],allocationUnresolved:true as const}}:
   {excludedWeekdays:[...new Set([...(adj?.excludedWeekdays??[]),...days])]};
 return {...m,key,sourceRange:{start,end},tokenSpans:[...m.tokenSpans??[],span],synsem:{...m.synsem,
  valence:{...v,instructionActions:actions,instructionDirectives:directives,instructionWithholding:targets},
  cont:{...c,instructionRelations:relations,clinicalAdjunct:{...adj,...restriction,localRanges:ranges,evidence}}}};
}
