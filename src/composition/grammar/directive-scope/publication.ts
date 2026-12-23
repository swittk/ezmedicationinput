import type {HpsgSynsem,HpsgConditionFeature,HpsgInstructionConditionDaughter} from "../../../hpsg/signature";
import type {TextRange} from "../../../types";
import type {SemanticKey} from "../../kernel";
import type {CompositionMember,ControlMarker} from "../../domain";
import type {SignedAction} from "./signed-result";
import type {ScopeTrace} from "./index";

export function memberOf(actions:readonly SignedAction[],sourceRange:TextRange,key:SemanticKey,
    scope?:HpsgInstructionConditionDaughter,links?:readonly ControlMarker[]):CompositionMember {
  const frames=actions.map(a=>a.frame), directives=actions.map(a=>a.directive);
  const holding:NonNullable<HpsgSynsem["valence"]["instructionWithholding"]>[number][]=[];
  for(const a of actions)if(a.target)holding.push(a.target);
  const valence:HpsgSynsem["valence"]={instructionActions:frames,instructionDirectives:directives,
    instructions:frames.map(frame=>({frames:[frame],attachment:"independent",text:frame.sourceText,wordingIntent:"selected-action-or-source"}))};
  if(holding.length)valence.instructionWithholding=holding;
  if(links?.length) valence.instructionCoordinations=links.map((link,i)=>({left:frames[i],right:frames[i+1],
    coordination:link.kind==="or"?"disjunction":"conjunction",sourceRange:link.sourceRange,...(link.listDelimiter?{implicit:true as const}:{})}));
  const synsem:HpsgSynsem={head:{},valence,cont:{}};
  if(scope) {
    const condition:HpsgConditionFeature={relation:scope.relation,text:scope.text,fullText:scope.text,
      predicateDaughter:scope,predicate:scope.predicate,predicateTiming:scope.predicateTiming,
      sourceStart:scope.sourceStart,sourceEnd:scope.sourceEnd,targetStart:actions[0].start,
      targetEnd:actions[actions.length-1].end,targetRanges:frames.map(f=>f.span),frames,
      safety:true};
    synsem.cont.scopedAdministrations=[{condition,head:{},instructions:valence.instructions}];
  }
  return {key,sourceRange,synsem};
}
export function scopeMember(scope:ScopeTrace):CompositionMember {
  const actions:SignedAction[]=[], links:ControlMarker[]=[];
  for(let current:ScopeTrace|undefined=scope;current;current=current.prior){
    actions.push(current.action);if(current.link)links.push(current.link);
  }
  actions.reverse();links.reverse();
  const start=Math.min(scope.condition?.sourceStart??actions[0].start,actions[0].start);
  const end=Math.max(scope.condition?.sourceEnd??scope.action.end,scope.action.end);
  return memberOf(actions,{start,end},[scope.condition,...actions.map(a=>a.frame),...links],scope.condition,links);
}
