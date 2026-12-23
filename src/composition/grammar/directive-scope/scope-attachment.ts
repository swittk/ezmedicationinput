import {AdviceRelation} from "../../../types";
import type {HpsgInstructionConditionDaughter} from "../../../hpsg/signature";
import {boundedPort,deriveBinary,deriveUnary,slot,oneOf,literal,fromLeft,fromRight} from "../../bounded";
import {is,type Port} from "../../kernel";
import {keyParts,type CompositionMember} from "../../domain";
import {publishMember} from "../program/completion";
import {withClinicalPredicate} from "./eligibility";
import {withInstructionGuard} from "./publication";
import {guardPort} from "./condition";
import {punctuationPort} from "../program/terminal";

type Member=CompositionMember;
type Role="medication"|"instruction";
type Facet={role:Role};
const roleDomain=oneOf("medication","instruction");
const subject=boundedPort<Facet,Member>("directive-scope.eligible-owner",{role:roleDomain});
const qualified=boundedPort<Facet,Member>("directive-scope.governed-member",{role:roleDomain});
/** An already selected original owner may expose this valence. This bridge
 * does not discover a medication in an arbitrary completed program. */
export function scopeHolder<I extends object>(p:Port<I,Member>,role:Role,reading?:(m:Member)=>Member){
  return deriveUnary({id:"directive-scope.offer/"+p.id,input:p,out:subject,assign:{role:literal(role)},selectedInputs:"left",realize:(_f,x)=>reading?reading(x.value):x.value});
}
function realizeScope(m:Member,g:HpsgInstructionConditionDaughter,role:Role):Member {
  const range={start:g.sourceStart,end:g.sourceEnd};
  const p=g.clinicalCondition!;
  const result=role==="medication"?withClinicalPredicate(m,
    g.relation===AdviceRelation.Unless?{kind:"not",condition:p}:p,range):withInstructionGuard(m,g);
  return {...result,key:[...keyParts(result.key),g],sourceRange:{
    start:Math.min(m.sourceRange.start,g.sourceStart),end:Math.max(m.sourceRange.end,g.sourceEnd)}};
}
const known=is(slot(guardPort,"known"),true);
const lead=boundedPort<{overt:boolean},HpsgInstructionConditionDaughter>("directive-scope.introduced-predicate",{overt:oneOf(false,true)});
export const scopeAttachmentRules=(consequentPort:Port<{},object>)=>[
 // An unpunctuated or comma-delimited antecedent, optionally followed by
 // an overt consequent introducer. These transports have no clinical say.
 deriveUnary({id:"directive-scope.bare-guard",input:guardPort,out:lead,requires:[known],
   assign:{overt:literal(false)},selectedInputs:"left",realize:(_f,g)=>g.value}),
 deriveBinary({id:"directive-scope.predicate-comma",selectedInputs:"left",left:guardPort,right:punctuationPort,out:lead,
   leftRequires:[known],rightRequires:[is(slot(punctuationPort,"kind"),"comma")],
   assign:{overt:literal(false)},realize:(_f,g)=>g.value}),
 deriveBinary({id:"directive-scope.overt-consequent",selectedInputs:"left",left:lead,right:consequentPort,out:lead,
   leftRequires:[is(slot(lead,"overt"),false)],assign:{overt:literal(true)},realize:(_f,g)=>g.value}),
 deriveBinary({id:"directive-scope.fronted",left:lead,right:subject,out:qualified,
   assign:{role:fromRight("role")},selectedInputs:"both",realize:(f,g,m)=>realizeScope(m.value,g.value,f.role)}),
 deriveBinary({id:"directive-scope.postposed",left:subject,right:guardPort,out:qualified,rightRequires:[known],
    assign:{role:fromLeft("role")},selectedInputs:"both",realize:(f,m,g)=>realizeScope(m.value,g.value,f.role)}),
 publishMember(qualified)
];
