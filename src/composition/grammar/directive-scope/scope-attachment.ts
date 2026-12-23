import {AdviceRelation} from "../../../types";
import type {HpsgInstructionConditionDaughter} from "../../../hpsg/signature";
import {boundedPort,deriveBinary,deriveUnary,slot,oneOf,literal,fromLeft} from "../../bounded";
import {is,type Port} from "../../kernel";
import {keyParts,type CompositionMember} from "../../domain";
import {publishMember} from "../program/completion";
import {withClinicalPredicate} from "./eligibility";
import {withInstructionGuard} from "./publication";
import {guardPort} from "./condition";

type Member=CompositionMember;
type Role="medication"|"instruction";
type Facet={role:Role};
const roleDomain=oneOf("medication","instruction");
const subject=boundedPort<Facet,Member>("directive-scope.eligible-owner",{role:roleDomain});
const qualified=boundedPort<Facet,Member>("directive-scope.governed-member",{role:roleDomain});
/** An already selected original owner may expose this valence. This bridge
 * does not discover a medication in an arbitrary completed program. */
export function scopeHolder<I extends object>(p:Port<I,Member>,role:Role){
  return deriveUnary({id:"directive-scope.offer/"+p.id,input:p,out:subject,assign:{role:literal(role)},realize:(_f,x)=>x.value});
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
export const scopeAttachmentRules=[
 deriveBinary({id:"directive-scope.postposed",left:subject,right:guardPort,out:qualified,rightRequires:[known],
    assign:{role:fromLeft("role")},realize:(f,m,g)=>realizeScope(m.value,g.value,f.role)}),
 publishMember(qualified)
];
