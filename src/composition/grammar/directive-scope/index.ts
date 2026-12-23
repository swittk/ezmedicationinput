import type {GrammarFamily} from "../../family";
import type { CompositionSourceContext } from "../../source-context";
import type { HpsgInstructionConditionDaughter, HpsgConditionFeature, HpsgSynsem } from "../../../hpsg/signature";
import { AdvicePolarity,type TextRange } from "../../../types";
import { binary, field, is, factoredPort, unary, port, type SemanticKey } from "../../kernel";
import { keyParts, memberPort, markerPort, type CompositionMember, type ControlMarker, type CompositionProgram } from "../../domain";
import {term as localTerm,type LocalTerm} from "../program/term";
import {type GuardFacet,conditionRules,conditionLeadPort,findingPort,consequentPort,guardPort,conditionLexicalReceipts} from "./condition";
import { referenceRules,openMedicationReference } from "./reference";
import {clinicalActionPort} from "../action";
import {negativeTimeRule,independentTarget} from "./target";
import {directiveReading,inheritOperator,signedPort,negativePort,ownedActionRules,negativeLexicalReceipts,type SignedAction} from "./owned-action";

/** Completed lists expose no interior member, count, previous list or link.
 * Only a singleton can still supply an actual medication-target nominal. */
export interface Scope {
  readonly guard?:GuardFacet;
  readonly singleton?:SignedAction;
  readonly operator?:object;
  readonly bareHead:boolean;
  readonly fronted:boolean;
  readonly proceduralOnly:boolean;
}
export interface ScopeTrace {
  readonly condition?:HpsgInstructionConditionDaughter;
  readonly action:SignedAction;
  readonly prior?:ScopeTrace;
  readonly link?:ControlMarker;
}
export interface ScopeEdge extends Scope {readonly marker:ControlMarker}
export interface SelectedScopeEdge {readonly scope:ScopeTrace;readonly marker:ControlMarker}
const slots={guard:true,singleton:true,operator:true,bareHead:true,fronted:true,proceduralOnly:true} as const;
const scopePort=factoredPort<Scope,ScopeTrace>("directive-scope.closed",slots);
const markedScope=factoredPort<ScopeEdge,SelectedScopeEdge>("directive-scope.exterior-edge",{...slots,marker:true});
const measuredEdge=port<{medication:CompositionMember; marker:ControlMarker}>("directive-scope.measured-adjunct-valence",
  v=>[v.medication,v.marker]);
const openedGuard=factoredPort<GuardFacet,HpsgInstructionConditionDaughter>("directive-scope.preposed-condition",{relation:true,source:true,known:true});
const procedure=(action:SignedAction)=>!action.amount && (!action.target || !!action.target.adviceOnly);
function firstScope(guard:GuardFacet|undefined,action:SignedAction,fronted=false):Scope {
  const operator=action.frame.polarity===AdvicePolarity.Negate && !action.frame.modality && !action.directive.dependent &&
    !action.directive.complementRelation? action.operator:undefined;
  return {guard,singleton:action,operator,bareHead:!!operator && !action.frame.args.length,fronted,proceduralOnly:procedure(action)};
}
function memberOf(actions:readonly SignedAction[],sourceRange:TextRange,key:SemanticKey,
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
function scopeMember(scope:ScopeTrace):CompositionMember {
  const actions:SignedAction[]=[], links:ControlMarker[]=[];
  for(let current:ScopeTrace|undefined=scope;current;current=current.prior){
    actions.push(current.action);if(current.link)links.push(current.link);
  }
  actions.reverse();links.reverse();
  const start=Math.min(scope.condition?.sourceStart??actions[0].start,actions[0].start);
  const end=Math.max(scope.condition?.sourceEnd??scope.action.end,scope.action.end);
  return memberOf(actions,{start,end},[scope.condition,...actions.map(a=>a.frame),...links],scope.condition,links);
}
const nonMedicationTerm:LocalTerm={last:null,measured:false,exclusive:false};
const sole=(m:CompositionMember):CompositionProgram=>({key:m.key,members:[m],links:[]});
function attachable(scope:Scope,marker:ControlMarker,standing:CompositionMember,before:boolean):LocalTerm|undefined {
  const med=standing.administration;
  if(!med || med.quantity!==standing.synsem.head.dose || openMedicationReference(scope))return;
  if(marker.listDelimiter && (standing.temporalBoundary?.[before?"before":"after"]!==med.owner || !before && !scope.guard))return;
  if(!scope.proceduralOnly && (!scope.singleton || !independentTarget(scope.singleton,standing)))return;
  return {last:before?standing:null,measured:true,exclusive:false};
}
/** Replay one already licensed adjunct, after the local term wins. */
function attachScope(scope:ScopeTrace,marker:ControlMarker,standing:CompositionMember):CompositionMember {
  const warning=scopeMember(scope),w=warning.synsem,s=standing.synsem;
  const temporalBoundary=warning.sourceRange.end<=standing.sourceRange.start?
    {after:standing.temporalBoundary?.after}:{before:standing.temporalBoundary?.before};
  return { ...standing,temporalBoundary,key:[...keyParts(warning.key),...keyParts(marker.key),...keyParts(standing.key)],
    sourceRange:{start:Math.min(warning.sourceRange.start,standing.sourceRange.start),end:Math.max(warning.sourceRange.end,standing.sourceRange.end)},synsem:{...s,
      valence:{...s.valence, instructionActions:[...w.valence.instructionActions!,...(s.valence.instructionActions??[])],
       instructionDirectives:[...w.valence.instructionDirectives!,...(s.valence.instructionDirectives??[])],
       instructions:[...w.valence.instructions!,...(s.valence.instructions??[])],
       instructionCoordinations:[...(w.valence.instructionCoordinations??[]),...(s.valence.instructionCoordinations??[])]},
      cont:{...s.cont,scopedAdministrations:[...(w.cont.scopedAdministrations??[]),...(s.cont.scopedAdministrations??[])]}}};
}
const isComma=field(markerPort,"list-delimiter",m=>!!m.listDelimiter);
const exterior=(m:ControlMarker)=>m.kind==="boundary"||m.kind==="then";
const separateEdge=field(markerPort,"separate-action",exterior);
const edgeAdjunct=field(markedScope,"adjunct-edge",e=>exterior(e.marker));
const listMarker=(m:ControlMarker)=>m.listDelimiter===true || m.kind==="and" || m.kind==="or";
const listConjunct=field(markedScope,"guarded-list-edge",e=>(e.fronted||!!e.operator) && listMarker(e.marker));
const openNegative=field(markedScope,"open-negative-edge",e=>!!e.operator && listMarker(e.marker) &&
  (e.marker.kind==="or" || e.bareHead));
const bareFinite=field(clinicalActionPort,"unmarked-conjunct",a=>!a.carrier && !!a.head && a.frame===a.directive.frame &&
  !a.frame.polarity && !a.frame.modality && !a.amount && !a.repeatAmount && !a.withholding &&
  !a.directive.explicit && !a.directive.dependent && !a.directive.complementRelation && a.directive.activityForm!=="nonfinite");
function nextScope(e:ScopeEdge,a:SignedAction):Scope {
  const own=firstScope(e.guard,a);
  return {guard:e.guard,fronted:e.fronted,operator:own.operator,bareHead:own.bareHead,
    proceduralOnly:e.proceduralOnly && own.proceduralOnly};
}
const scopeTarget=port<SignedAction>("directive-scope.target",signedPort.key);
const positiveCare=field(clinicalActionPort,"guardable-nondosing-action",a=>
  (a.attachmentClass==="procedure" || !!a.site && a.site.actionOwner===a.frame) && !!a.definition.procedural && !a.frame.polarity && !a.frame.modality && !a.withholding && !a.amount && !a.repeatAmount &&
  a.directive.frame===a.frame && !a.directive.dependent && a.directive.activityForm!=="nonfinite");
const executable=field(memberPort,"selected-medication",m=>!!m.synsem.head.dose &&
  m.synsem.head.dose.attachmentClass!=="procedure"&&!m.synsem.cont.utterance);
const awaitsTarget=field(scopePort,"open-medication-selector",openMedicationReference);
const guardedLeft=field(markedScope,"first-guard",s=>!!s.marker.listDelimiter && !!s.guard && !openMedicationReference(s));
const guardedRight=field(scopePort,"second-guard",s=>!!s.guard && !openMedicationReference(s));
export const directiveScopeRules=[
  binary({id:"directive-scope.independently-guarded-conjunct",left:markedScope,right:scopePort,out:localTerm,
    leftRequires:[is(guardedLeft,true)],rightRequires:[is(guardedRight,true)],
    apply:(l,r)=>l.value.guard?.source!==r.value.guard?.source?nonMedicationTerm:undefined,
    realize:(_f,l,r)=>{
      const {scope,marker}=l.value,a=scopeMember(scope),b=scopeMember(r.value);
      return {key:[scope,marker,r.value],members:[a,b],links:[{from:0,to:1,kind:"independent" as const,implicit:true as const,sourceRange:marker.sourceRange}]};
    }}),
  ...conditionRules,...ownedActionRules,negativeTimeRule,...referenceRules(scopePort,scopeMember),
  unary({id:"directive-scope.signed-target",input:signedPort,out:scopeTarget,apply:s=>s.value}),
  unary({id:"directive-scope.procedural-target",input:clinicalActionPort,out:scopeTarget,requires:[is(positiveCare,true)],
    apply:({value:a})=>directiveReading(a,a.directive,a.frame.span.start)}),
  binary({id:"directive-scope.overt-consequent",left:guardPort,right:consequentPort,out:openedGuard,apply:g=>g.value,realize:(_f,g)=>g.value}),
  binary({id:"directive-scope.predicate-comma",left:guardPort,right:markerPort,out:openedGuard,
    rightRequires:[is(isComma,true)],apply:g=>g.value,realize:(_f,g)=>g.value}),
  unary({id:"directive-scope.bare-guard",input:guardPort,out:openedGuard,apply:g=>g.value,realize:(_f,g)=>g.value}),
  binary({id:"directive-scope.fronted",left:openedGuard,right:scopeTarget,out:scopePort,
    apply:(g,a)=>firstScope(g.value,a.value,true),realize:(_f,g,a)=>({condition:g.value,action:a.value})}),
  binary({id:"directive-scope.postposed",left:scopeTarget,right:guardPort,out:scopePort,
    apply:(a,g)=>firstScope(g.value,a.value),realize:(_f,a,g)=>({condition:g.value,action:a.value})}),
  binary({id:"directive-scope.signed-conjunct",left:markedScope,right:signedPort,out:scopePort,
    leftRequires:[is(listConjunct,true)],
    apply:({value:e},a)=>nextScope(e,a.value),
    realize:(f,e,a)=>({condition:e.value.scope.condition,action:a.value,prior:e.value.scope,link:e.value.marker})}),
  binary({id:"directive-scope.share-negative-operator",left:markedScope,right:clinicalActionPort,out:scopePort,
    leftRequires:[is(openNegative,true)],rightRequires:[is(bareFinite,true)],
    apply:({value:e},{value:a})=>{
      // An asyndetic, fully qualified new finite command is not a bare
      // middle head. An overt OR can instead introduce its own arguments.
      if(e.marker.kind!=="or" && a.frame.args.length)return;
      return {guard:e.guard,fronted:e.fronted,operator:e.operator,bareHead:!a.frame.args.length,proceduralOnly:e.proceduralOnly};
    },
    realize:(f,e,a)=>({condition:e.value.scope.condition,action:inheritOperator(f.operator!,a.value),prior:e.value.scope,link:e.value.marker})}),
  binary({id:"directive-scope.exterior-marker",left:scopePort,right:markerPort,out:markedScope,
    apply:(s,m)=>({...s.value,marker:m.value}),realize:(_f,s,m)=>({scope:s.value,marker:m.value})}),
  binary({id:"directive-scope.independent-medication",left:markedScope,right:memberPort,out:localTerm,
    weight:1,leftRequires:[is(edgeAdjunct,true)],rightRequires:[is(executable,true)],
    apply:(e,m)=>attachable(e.value,e.value.marker,m.value,true),
    realize:(_f,e,m)=>sole(attachScope(e.value.scope,e.value.marker,m.value))}),
  binary({id:"directive-scope.measured-marker",left:memberPort,right:markerPort,out:measuredEdge,
    leftRequires:[is(executable,true)],rightRequires:[is(separateEdge,true)],
    apply:(m,e)=>({medication:m.value,marker:e.value})}),
  binary({id:"directive-scope.trailing-nondosing-adjunct",left:measuredEdge,right:scopePort,out:localTerm,
    weight:1,
    apply:({value:{medication,marker}},s)=>attachable(s.value,marker,medication,false),
    realize:(_f,m,s)=>sole(attachScope(s.value,m.value.marker,m.value.medication))}),
  unary({id:"directive-scope.signed-advice",input:signedPort,out:scopePort,apply:a=>firstScope(undefined,a.value),realize:(_f,a)=>({action:a.value})}),
  unary({id:"directive-scope.scoped-member",input:scopePort,out:localTerm,requires:[is(awaitsTarget,false)],
    apply:()=>nonMedicationTerm,realize:(_f,s)=>sole(scopeMember(s.value))})
];
export const directiveScopeLexicalPorts=[conditionLeadPort,findingPort,consequentPort,negativePort];
export function directiveScopeLexicalReceipts(c:CompositionSourceContext) {
  return [...conditionLexicalReceipts(c),...negativeLexicalReceipts(c)];
}

export const directiveScopeGrammar: GrammarFamily = {lexicalPorts:directiveScopeLexicalPorts, lexicalReceipts:directiveScopeLexicalReceipts, phraseRules:directiveScopeRules};
