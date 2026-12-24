import {keyParts,type CompositionMember} from "../../domain";
import type {HpsgInstructionConditionDaughter} from "../../../hpsg/signature";
import {AdviceRelation,type MedicationCondition,type TextRange} from "../../../types";
/** Project the already selected positive prescription's clinical predicate.
 * This is not a search for a suitable recipient, and never creates a dose. */
function sameState(a:MedicationCondition,b:MedicationCondition){
 return a.kind==="state" && b.kind==="state" && a.expected===b.expected &&
  (a.name===b.name || !!a.finding && !!b.finding && a.finding.system===b.finding.system && a.finding.code===b.finding.code);
}
export function withClinicalPredicate(m:CompositionMember,p:MedicationCondition,range:TextRange):CompositionMember {
 const prior=m.synsem.cont.clinicalAdjunct;
 if(prior?.condition?.kind==="not"&&p.kind==="not"&&sameState(prior.condition.condition,p.condition))return m;
 const condition:MedicationCondition=prior?.condition?{kind:"all",conditions:[prior.condition,p]}:p;
 return {...m,key:[...keyParts(m.key),p],synsem:{...m.synsem,cont:{...m.synsem.cont,clinicalAdjunct:{
   ...prior,condition,localRanges:[...prior?.localRanges??[],range],evidence:[...prior?.evidence??[],{kind:"condition",rule:"directive-scope.qualify",ranges:[range]}]}}}};
}

/** The original scoped directive has exactly one authorized dose target.
 * Preserve its own frame, original condition occurrence and selected predicate
 * on the bound receiver. Selection precedes realization. */
export function withBoundWithholding(restricted:CompositionMember,warning:CompositionMember):CompositionMember {
 const w=warning.synsem,v=w.valence,scope=w.cont.scopedAdministrations![0],frame=v.instructionActions![0];
 const syn=restricted.synsem,mv=syn.valence;
 return {...restricted,key:[...keyParts(restricted.key),frame,scope.condition.predicateDaughter!],
   sourceRange:{start:Math.min(restricted.sourceRange.start,warning.sourceRange.start),end:Math.max(restricted.sourceRange.end,warning.sourceRange.end)},
   synsem:{...syn,valence:{...mv,instructionActions:[...mv.instructionActions??[],...v.instructionActions!],
     ...(v.instructionConditionAntecedents?.length?{instructionConditionAntecedents:[...mv.instructionConditionAntecedents??[],...v.instructionConditionAntecedents]}:{}),
     ...(v.instructionCoordinations?.length?{instructionCoordinations:[...mv.instructionCoordinations??[],...v.instructionCoordinations]}:{}),
     instructionDirectives:[...mv.instructionDirectives??[],...v.instructionDirectives!],
     instructionWithholding:[...mv.instructionWithholding??[],...v.instructionWithholding!]},
    cont:{...syn.cont,scopedAdministrations:[...syn.cont.scopedAdministrations??[],{...scope,condition:{...scope.condition,boundWithholdingActions:[frame]}}]}}};
}

/** The registered conditional operator, not its underlying comparison alone,
 * controls the medication's eligibility. Both existing envelopes use it. */
export function selectedClinicalCondition(m:CompositionMember,g:HpsgInstructionConditionDaughter){
 const p=g.clinicalCondition!,range={start:g.sourceStart,end:g.sourceEnd},out=withClinicalPredicate(m,g.relation===AdviceRelation.Unless?{kind:"not",condition:p}:p,range);
 return {...out,sourceRange:{start:Math.min(m.sourceRange.start,range.start),end:Math.max(m.sourceRange.end,range.end)}};
}
