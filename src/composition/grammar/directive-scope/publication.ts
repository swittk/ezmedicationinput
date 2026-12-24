import type {HpsgSynsem,HpsgConditionFeature,HpsgInstructionConditionDaughter} from "../../../hpsg/signature";
import type {AdviceFrame,TextRange} from "../../../types";
import type {SemanticKey} from "../../kernel";
import type {CompositionMember,ControlMarker} from "../../domain";
import {directiveReading,type SignedAction} from "./signed-result";
import type {ScopeTrace} from "./index";

const originalInstructions=(frames:readonly AdviceFrame[]):NonNullable<HpsgSynsem["valence"]["instructions"]>=>
  frames.map(frame=>({frames:[frame],attachment:"independent",text:frame.sourceText,wordingIntent:"selected-action-or-source"}));

export function instructionMember(actions:readonly SignedAction[],sourceRange:TextRange,key:SemanticKey,
    scope?:HpsgInstructionConditionDaughter,links?:readonly ControlMarker[]):CompositionMember {
  const frames=actions.map(a=>a.frame), directives=actions.map(a=>a.directive);
  const holding:NonNullable<HpsgSynsem["valence"]["instructionWithholding"]>[number][]=[];
  for(const a of actions)if(a.target)holding.push(a.target);
  const valence:HpsgSynsem["valence"]={instructionActions:frames,instructionOnlyActions:frames,instructionDirectives:directives,
    instructions:originalInstructions(frames)};
  if(holding.length)valence.instructionWithholding=holding;
  if(links?.length) valence.instructionCoordinations=links.map((link,i)=>({left:frames[i],right:frames[i+1],
    coordination:link.kind==="or"?"disjunction":"conjunction",sourceRange:link.sourceRange,...(link.listDelimiter||link.implicit?{implicit:true as const}:{})}));
  const synsem:HpsgSynsem={head:{},valence,cont:{}};
  const member={key,sourceRange,synsem};
  return scope?withInstructionGuard(member,scope):member;
}
/** The positive care production has already established the original finite
 * nondosing Action. Publish its semantic arguments in one instruction graph
 * when accepted as a directive target, not again as a medication Method. */
export function careAsInstruction(m:CompositionMember):CompositionMember {
 const a=m.selectedAction!;
 return instructionMember([directiveReading(a,a.frame,a.frame.span.start)],m.sourceRange,m.key);
}
/** A scoped non-administering Action or action-group retains every original
 * signed/positive frame; never select another action by serialized wording. */
export function selectedInstructionCondition(frames:AdviceFrame[],g:HpsgInstructionConditionDaughter):HpsgConditionFeature{
 return {relation:g.relation,text:g.text,fullText:g.text,
   predicateDaughter:g,predicate:g.predicate,predicateTiming:g.predicateTiming,
   sourceStart:g.sourceStart,sourceEnd:g.sourceEnd,targetStart:frames[0].span.start,
   targetEnd:frames[frames.length-1].span.end,targetRanges:frames.map(f=>f.span),frames,safety:true};
}
export function withInstructionGuard(m:CompositionMember,g:HpsgInstructionConditionDaughter):CompositionMember{
 const syn=m.synsem,frames=syn.valence.instructionActions!;
 const condition=selectedInstructionCondition(frames,g);
 const valence=g.consequentMarker?{...syn.valence,instructionConditionAntecedents:[...syn.valence.instructionConditionAntecedents??[],
  {...g,frames,targetStart:condition.targetStart,targetEnd:condition.targetEnd}]}:syn.valence;
 return {...m,synsem:{...syn,valence,cont:{...syn.cont,scopedAdministrations:[
   ...syn.cont.scopedAdministrations??[],{head:{},instructions:syn.valence.instructions,condition}]}}};
}
export function scopeMember(scope:ScopeTrace):CompositionMember {
  const actions:SignedAction[]=[], links:ControlMarker[]=[];
  for(let current:ScopeTrace|undefined=scope;current;current=current.prior){
    actions.push(current.action);if(current.link)links.push(current.link);
  }
  actions.reverse();links.reverse();
  const start=Math.min(scope.condition?.sourceStart??actions[0].start,actions[0].start);
  const end=Math.max(scope.condition?.sourceEnd??scope.action.end,scope.action.end);
  return instructionMember(actions,{start,end},[scope.condition,...actions.map(a=>a.frame),...links],scope.condition,links);
}
