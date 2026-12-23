/** A reference is an unsatisfied argument, not an instruction to find a
 * similar-looking row after a parse wins. Enumerate original adjacent members
 * on both sides and close the obligation only at a complete outer boundary. */
import type {Scope,ScopeTrace} from "./index";
import type {HpsgInstructionConditionDaughter} from "../../../hpsg/signature";
import {term as localTerm} from "../program/term";
import {guardPort} from "./condition";
import {AdvicePolarity,AdviceRelation,type MedicationCondition} from "../../../types";
import {field,is,unary,binary,factoredPort,type Port} from "../../kernel";
import {memberPort,markerPort,programPort,type CompositionMember,type CompositionProgram,type ControlMarker,keyParts} from "../../domain";

type M=CompositionMember;
export interface Reference {readonly scope:Scope; readonly owner:M|null; readonly many:boolean}
export type Path={readonly member:M;readonly previous?:Path;readonly before?:true;readonly marker?:ControlMarker};
export interface MarkedPath {readonly path:Path;readonly marker:ControlMarker}
const ref=factoredPort<Reference,Path>("directive-reference.live",{scope:true,owner:true,many:true});
const leftEdge=factoredPort<Reference,MarkedPath>("directive-reference.left-edge",{scope:true,owner:true,many:true});
const rightEdge=factoredPort<Reference,MarkedPath>("directive-reference.right-edge",{scope:true,owner:true,many:true});
export interface Allocation {readonly owner:M|null; readonly source:Scope}
const resolved=factoredPort<Allocation,CompositionProgram>(
  "directive-reference.resolved",{owner:true,source:true});
const edge=field(markerPort,"independent-reference",m=>m.kind==="boundary" && !m.listDelimiter);
const usable=field(memberPort,"reference.candidate",m=>!!m.administration &&
  m.administration.quantity===m.synsem.head.dose && m.administration.quantity.actionBinding?.frame===m.administration.owner &&
  !m.administration.owner.polarity && !m.administration.owner.modality && !m.choice &&
  !m.administration.quantity.actionBinding.preparation && !m.synsem.valence.instructionWithholding?.length &&
  !m.synsem.cont.utterance);
// A complete nondosing neighbor may separate the reference and its selected
// medication. It contributes its own meaning, never a candidate dose.
const neighbor=field(memberPort,"completed-reference-neighbor",m=>usable.read(m) ||
  !m.administration && !m.synsem.head.dose && !m.synsem.cont.utterance && !m.choice &&
  !!m.synsem.valence.instructionActions?.length && !m.synsem.valence.instructionWithholding?.length);
const unless=field(guardPort,"medication-exception",g=>g.relation===AdviceRelation.Unless && g.known);
const rightOwner=field(memberPort,"exterior.medication",m=>!!m.administration && m.temporalBoundary?.after===m.administration.owner);

function addCandidate(s:Reference,m:M):Reference {
  if(s.many||!m.administration)return s;
  const target=s.scope.singleton!.target!.target,a=m.administration!,amount=target.dose;
  if(amount && (amount.comparator||amount.range||!amount.unit || amount.value===undefined ||
    a.quantity.range || a.quantity.comparator || a.quantity.value!==amount.value || a.quantity.unit!==amount.unit))return s;
  if(s.scope.singleton!.target!.requiresNegation && s.scope.singleton!.directive.frame.predicate.lemma!==a.owner.predicate.lemma)return s;
  const route=s.scope.singleton!.route;
  if(route?.code && route.code!==m.synsem.head.route?.code)return s;
  const schedule=m.synsem.head.schedule;
  if(target.timeOfDay?.length && (schedule?.timeOfDay?.length!==1||target.timeOfDay.length!==1 || schedule.timeOfDay[0]!==target.timeOfDay[0]))return s;
  if(target.when?.length && (schedule?.when?.length!==1 || target.when.length!==1 || schedule.when[0]!==target.when[0]))return s;
  return s.owner?{scope:s.scope,owner:null,many:true}:{...s,owner:m};
}
function sameState(a:MedicationCondition,b:MedicationCondition) {
  return a.kind==="state" && b.kind==="state" && a.expected===b.expected &&
    (a.name===b.name || !!a.finding && !!b.finding && a.finding.system===b.finding.system && a.finding.code===b.finding.code);
}
function exclusion(m:M,c:MedicationCondition,range:{start:number;end:number}):M {
  const prior=m.synsem.cont.clinicalAdjunct;
  if(prior?.condition?.kind==="not" && sameState(prior.condition.condition,c))return m;
  const not:MedicationCondition={kind:"not",condition:c};
  const pred:MedicationCondition=prior?.condition?{kind:"all",conditions:[prior.condition,not]}:not;
  return {...m,key:[...keyParts(m.key),c],synsem:{...m.synsem,cont:{...m.synsem.cont,
    clinicalAdjunct:{...prior,condition:pred,localRanges:[...prior?.localRanges??[],range],evidence:[
      ...prior?.evidence??[],{rule:"directive-reference.exclusion",kind:"condition",ranges:[range]}]}}}};
}
/** Project the proven binding onto the chosen original advice occurrence. */
function realizedOwner(restricted:M,signed:NonNullable<Scope["singleton"]>,w:M,g:HpsgInstructionConditionDaughter):M{
  const warning=w.synsem;
  const source=warning.cont.scopedAdministrations![0];
  const boundScope={...source,condition:{...source.condition,boundWithholdingActions:[signed.frame]}};
  const syn=restricted.synsem;
  const bound:M={...restricted,key:[...keyParts(restricted.key),signed.frame,g],
    sourceRange:{start:Math.min(w.sourceRange.start,restricted.sourceRange.start),end:Math.max(w.sourceRange.end,restricted.sourceRange.end)},
    synsem:{...syn,valence:{...syn.valence,
      instructionActions:[...syn.valence.instructionActions??[],signed.frame],instructionDirectives:[
        ...syn.valence.instructionDirectives??[],signed.directive],instructionWithholding:[
        ...syn.valence.instructionWithholding??[],signed.target!]},
      cont:{...syn.cont,scopedAdministrations:[...syn.cont.scopedAdministrations??[],boundScope]}}};
  return bound;
}
/** Materialize an already-bound exact constituent. No matching, target
 * inference, or clinical classification of a preceding program is allowed. */
function materialize(f:Allocation,path:Path):CompositionProgram {
  const front:Path[]=[],tail:Path[]=[];
  let center=path;
  for(let p:Path|undefined=path;p?.previous;p=p.previous) {
    center=p.previous;
    (p.before?front:tail).push(p);
  }
  tail.reverse();
  const selectedScope=center.member.synsem.cont.scopedAdministrations?.[0].condition.predicateDaughter;
  const ordered=front.concat(f.owner?[]:[center],tail), members=ordered.map(p=>{
    // Admission already selected this occurrence. Realization only decorates
    // its original (potentially independently qualified) winning reading.
    return f.owner && selectedScope && p.member.administration?.owner===f.owner.administration!.owner?
      realizedOwner(exclusion(p.member,selectedScope.clinicalCondition!,{start:selectedScope.sourceStart,end:selectedScope.sourceEnd}),
        f.source.singleton!,center.member,selectedScope):p.member;
  });
  return {key:[f.source,...members],members,links:members.slice(1).map((_m,i)=>({
    kind:"independent",implicit:true,from:i,to:i+1,
    sourceRange:(ordered[i+1].before||ordered[i+1]===center?ordered[i].marker!:ordered[i+1].marker!).sourceRange
  }))};
}
export function openMedicationReference(s:Scope):boolean {
    const a=s.singleton;if(!a)return false;const t=a.target;
    return s.guard?.relation===AdviceRelation.If && s.guard.known &&
      !!t?.targetComplete && !!t.targetSource?.length && a.frame.args.every(arg=>!!arg.span &&
        t.targetSource!.some(range=>range.start<=arg.span!.start && arg.span!.end<=range.end)) && !t.adviceOnly && !t.calendarAdviceOnly && !t.target.hasUnconsumedSource &&
      (!t.requiresNegation || a.frame.polarity===AdvicePolarity.Negate);
}
export interface Candidate {readonly member:M;readonly qualified:boolean}
const candidate=factoredPort<Candidate,M>("directive-reference.medication-candidate",{member:true,qualified:true});
export function referenceRules(scopePort:Port<Scope,ScopeTrace>,scopeMember:(scope:ScopeTrace)=>M) {
  const held=field(scopePort,"original-guarded-medication-selector",openMedicationReference);
  return [
    unary({id:"directive-reference.available-neighbor",input:memberPort,out:candidate,requires:[is(neighbor,true)],
      apply:m=>({member:m.value,qualified:false}),realize:(_f,m)=>m.value}),
    binary({id:"directive-reference.local-unless",left:memberPort,right:guardPort,out:candidate,
      leftRequires:[is(usable,true),is(rightOwner,true)],rightRequires:[is(unless,true)],
      apply:m=>({member:m.value,qualified:true}),realize:(_f,m,g)=>{
        const v=exclusion(m.value,g.value.clinicalCondition!,{start:g.value.sourceStart,end:g.value.sourceEnd});
        return {...v,sourceRange:{start:m.value.sourceRange.start,end:g.value.sourceEnd}};
      }}),
    unary({id:"directive-reference.qualified-medication",input:candidate,out:localTerm,
      requires:[is(field(candidate,"explicit-qualification",c=>c.qualified),true)],
      apply:c=>({last:c.value.member,measured:true,exclusive:false}),realize:(_f,c)=>({key:c.value.key,members:[c.value],links:[]})}),
    unary({id:"directive-reference.open",input:scopePort,out:ref,requires:[is(held,true)],
      apply:({value:scope})=>({scope,owner:null,many:false}),realize:(_f,{value:s})=>({member:scopeMember(s)})}),
    binary({id:"directive-reference.preceding-marker",left:markerPort,right:ref,out:leftEdge,
      leftRequires:[is(edge,true)],apply:(_m,s)=>s.value,realize:(_f,m,s)=>({path:s.value,marker:m.value})}),
    binary({id:"directive-reference.preceding-candidate",left:candidate,right:leftEdge,out:ref,
      apply:(m,s)=>addCandidate(s.value,m.value.member),
      realize:(_f,m,s)=>({member:m.value,previous:s.value.path,marker:s.value.marker,before:true as const})}),
    binary({id:"directive-reference.following-marker",left:ref,right:markerPort,out:rightEdge,atStart:true,
      rightRequires:[is(edge,true)],apply:(s,_m)=>s.value,realize:(_f,s,m)=>({path:s.value,marker:m.value})}),
    binary({id:"directive-reference.following-candidate",left:rightEdge,right:candidate,out:ref,atStart:true,
      apply:(s,m)=>addCandidate(s.value,m.value.member),
      realize:(_f,s,m)=>({member:m.value,previous:s.value.path,marker:s.value.marker})}),
    binary({id:"directive-reference.trailing-stop",left:ref,right:markerPort,out:ref,atStart:true,atEnd:true,
      rightRequires:[is(field(markerPort,"terminal",m=>!!m.terminal),true)],apply:s=>s.value,realize:(_f,s)=>s.value}),
    // Only this original source-domain close may decide whether the open
    // reference has one compatible recipient; absent/ambiguous keeps advice.
    unary({id:"directive-reference.saturate",input:ref,out:resolved,atStart:true,atEnd:true,
      apply:({value:s})=>({owner:s.many?null:s.owner,source:s.scope}),
      realize:(f,s)=>materialize(f,s.value)}),
    unary({id:"directive-reference.complete",input:resolved,out:programPort,atStart:true,atEnd:true,
      apply:()=>({last:null,carry:null}),realize:(_f,s)=>s.value})
  ];
}
