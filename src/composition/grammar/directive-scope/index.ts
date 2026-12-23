import type {GrammarFamily} from "../../family";
import type { CompositionSourceContext } from "../../source-context";
import type { HpsgInstructionConditionDaughter, HpsgConditionFeature, HpsgSynsem } from "../../../hpsg/signature";
import type { TextRange } from "../../../types";
import { binary, field, is, recordPort, unary, port, type SemanticKey } from "../../kernel";
import { keyParts, closedProgramPort, memberPort, markerPort, type CompositionMember, type ControlMarker } from "../../domain";
import {conditionRules,conditionLeadPort,findingPort,consequentPort,guardPort,conditionLexicalReceipts} from "./condition";
import { referenceRules,openMedicationReference } from "./reference";
import {clinicalActionPort} from "../action";
import {negativeTimeRule,independentTarget} from "./target";
import {directiveReading,signedPort,negativePort,ownedActionRules,negativeLexicalReceipts,type SignedAction} from "./owned-action";

export interface Scope {
  readonly condition?:HpsgInstructionConditionDaughter;
  readonly last:SignedAction;
  readonly prior?:Scope;
  readonly link?:ControlMarker;
  readonly first:SignedAction;
  readonly count:number;
  readonly proceduralOnly:boolean;
}
const scopePort=recordPort<Scope>("directive-scope.closed",{condition:true,last:true,prior:true,link:true,first:true,count:true,proceduralOnly:true});
const measuredEdge=port<{medication:CompositionMember; marker:ControlMarker}>("directive-scope.measured-adjunct-valence",
  v=>[v.medication,v.marker]);
const openedGuard=port<HpsgInstructionConditionDaughter>("directive-scope.preposed-condition",guardPort.key);
const markedScope=port<{scope:Scope; marker:ControlMarker}>("directive-scope.exterior-edge",s=>[s.scope,s.marker]);
function firstScope(condition:HpsgInstructionConditionDaughter|undefined,action:SignedAction):Scope {
  return {condition,first:action,last:action,count:1,proceduralOnly:!action.amount && (!action.target || !!action.target.adviceOnly)};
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
    coordination:"conjunction",sourceRange:link.sourceRange,...(link.listDelimiter?{implicit:true as const}:{})}));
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
function scopeMember(scope:Scope):CompositionMember {
  const actions=new Array<SignedAction>(scope.count), links=new Array<ControlMarker>(scope.count-1);
  let current:Scope|undefined=scope;
  for(let i=scope.count-1;current;--i,current=current.prior){
    actions[i]=current.last;if(i)links[i-1]=current.link!;
  }
  const start=Math.min(scope.condition?.sourceStart??scope.first.start,scope.first.start);
  const end=Math.max(scope.condition?.sourceEnd??scope.last.end,scope.last.end);
  return memberOf(actions,{start,end},[scope.condition,...actions.map(a=>a.frame),...links],scope.condition,links);
}

/** The scope closes ONLY over the actual signed daughter(s). The selected
 * independent member remains the sole source of clinical amount/time. */
function attachScope(scope:Scope,marker:ControlMarker,standing:CompositionMember):CompositionMember|undefined {
  const med=standing.administration;
  if(!med || med.quantity!==standing.synsem.head.dose)return;
  if(marker.listDelimiter){
    const before=scope.last.end<=standing.sourceRange.start;
    if(standing.temporalBoundary?.[before?"before":"after"]!==med.owner || !before && !scope.condition)return;
  }
  if(openMedicationReference(scope))return;
  if(!scope.proceduralOnly && (scope.count!==1 || !independentTarget(scope.first,standing)))return;
  const warning=scopeMember(scope),w=warning.synsem,s=standing.synsem;
  // The signed/guarded constituent occupies its own exterior edge. Its
  // neighbor retains the other original temporal slot, never both.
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
const listConjunct=field(markedScope,"guarded-list-edge",e=>!!e.scope.condition &&
  e.scope.condition.sourceEnd<=e.scope.first.start && (e.marker.listDelimiter===true || e.marker.kind==="and"));
const scopeTarget=port<SignedAction>("directive-scope.target",signedPort.key);
const positiveCare=field(clinicalActionPort,"guardable-nondosing-action",a=>
  (a.attachmentClass==="procedure" || !!a.site && a.site.actionOwner===a.frame) && !!a.definition.procedural && !a.frame.polarity && !a.frame.modality && !a.withholding && !a.amount && !a.repeatAmount &&
  a.directive.frame===a.frame && !a.directive.dependent && a.directive.activityForm!=="nonfinite");
const executable=field(memberPort,"selected-medication",m=>!!m.synsem.head.dose &&
  m.synsem.head.dose.attachmentClass!=="procedure"&&!m.synsem.cont.utterance);
const awaitsTarget=field(scopePort,"open-medication-selector",openMedicationReference);
const guardedLeft=field(markedScope,"first-guard",s=>!!s.marker.listDelimiter && !!s.scope.condition && !openMedicationReference(s.scope));
const guardedRight=field(scopePort,"second-guard",s=>!!s.condition && !openMedicationReference(s));
export const directiveScopeRules=[
  binary({id:"directive-scope.independently-guarded-conjunct",left:markedScope,right:scopePort,out:closedProgramPort,
    leftRequires:[is(guardedLeft,true)],rightRequires:[is(guardedRight,true)],apply:(l,r)=>{
      const {scope,marker}=l.value;if(scope.condition===r.value.condition)return;
      const a=scopeMember(scope),b=scopeMember(r.value);
      return {key:[scope,marker,r.value],members:[a,b],links:[{from:0,to:1,kind:"independent" as const,implicit:true as const,sourceRange:marker.sourceRange}]};
    }}),
  ...conditionRules,...ownedActionRules,negativeTimeRule,...referenceRules(scopePort,scopeMember),
  unary({id:"directive-scope.signed-target",input:signedPort,out:scopeTarget,apply:s=>s.value}),
  unary({id:"directive-scope.procedural-target",input:clinicalActionPort,out:scopeTarget,requires:[is(positiveCare,true)],
    apply:({value:a})=>directiveReading(a,a.directive,a.frame.span.start)}),
  binary({id:"directive-scope.overt-consequent",left:guardPort,right:consequentPort,out:openedGuard,apply:g=>g.value}),
  binary({id:"directive-scope.predicate-comma",left:guardPort,right:markerPort,out:openedGuard,
    rightRequires:[is(isComma,true)],apply:g=>g.value}),
  unary({id:"directive-scope.bare-guard",input:guardPort,out:openedGuard,apply:g=>g.value}),
  binary({id:"directive-scope.fronted",left:openedGuard,right:scopeTarget,out:scopePort,
    apply:(g,a)=>firstScope(g.value,a.value)}),
  binary({id:"directive-scope.postposed",left:scopeTarget,right:guardPort,out:scopePort,
    apply:(a,g)=>firstScope(g.value,a.value)}),
  binary({id:"directive-scope.signed-conjunct",left:markedScope,right:signedPort,out:scopePort,
    leftRequires:[is(listConjunct,true)],
    apply:({value:{scope,marker}},a)=>({condition:scope.condition,first:scope.first,last:a.value,prior:scope,
      count:scope.count+1,link:marker,proceduralOnly:scope.proceduralOnly && !a.value.amount && (!a.value.target || !!a.value.target.adviceOnly)})}),
  binary({id:"directive-scope.exterior-marker",left:scopePort,right:markerPort,out:markedScope,
    apply:(s,m)=>({scope:s.value,marker:m.value})}),
  binary({id:"directive-scope.independent-medication",left:markedScope,right:memberPort,out:memberPort,
    // This exact typed attachment leaves one medication; generic coordination
    // is less informative than an actual independently guarded advice adjunct.
    weight:1,
    leftRequires:[is(edgeAdjunct,true)],rightRequires:[is(executable,true)],
    apply:({value:{scope,marker}},right)=>attachScope(scope,marker,right.value)}),
  binary({id:"directive-scope.measured-marker",left:memberPort,right:markerPort,out:measuredEdge,
    leftRequires:[is(executable,true)],rightRequires:[is(separateEdge,true)],
    apply:(m,e)=>({medication:m.value,marker:e.value})}),
  binary({id:"directive-scope.trailing-nondosing-adjunct",left:measuredEdge,right:scopePort,out:memberPort,
    weight:1,
    apply:({value:{medication,marker}},s)=>attachScope(s.value,marker,medication)}),
  unary({id:"directive-scope.signed-advice",input:signedPort,out:scopePort,apply:a=>firstScope(undefined,a.value)}),
  unary({id:"directive-scope.scoped-member",input:scopePort,out:memberPort,requires:[is(awaitsTarget,false)],
    apply:({value:s})=>scopeMember(s)})
];
export const directiveScopeLexicalPorts=[conditionLeadPort,findingPort,consequentPort,negativePort];
export function directiveScopeLexicalReceipts(c:CompositionSourceContext) {
  return [...conditionLexicalReceipts(c),...negativeLexicalReceipts(c)];
}

export const directiveScopeGrammar: GrammarFamily = {lexicalPorts:directiveScopeLexicalPorts, lexicalReceipts:directiveScopeLexicalReceipts, phraseRules:directiveScopeRules};
