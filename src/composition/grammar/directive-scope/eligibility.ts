import {keyParts,type CompositionMember} from "../../domain";
import type {MedicationCondition,TextRange} from "../../../types";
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
