import type {Source} from "../action/terms";
import {markedPostposedCondition} from "../finding/coordination";
import {coordinatedConsequents} from "./coordinated-consequent";
import {offerInstruction} from "../procedure/certified-sequence";
import {AdviceRelation,type TextRange} from "../../../types";
import type {HpsgInstructionConditionDaughter} from "../../../hpsg/signature";
import {boundedPort,deriveBinary,deriveUnary,slot,oneOf,literal,fromLeft,fromRight} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import {keyParts,type CompositionMember,type CompositionProgram} from "../../domain";
import {publishMember,publishMeasuredMember,completeCourse,positiveMeasuredTerm,selectedMember,type MemberRequirements} from "../program/completion";
import {openActionSlots} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {selectedClinicalCondition,withClinicalPredicate} from "./eligibility";
import {withInstructionGuard} from "./publication";
import {guardPort} from "./condition";
import {clinicalSourceRegion as region} from "../program/source-region";
import {appendAtPhase} from "../program/sequence";
import {punctuationPort} from "../program/terminal";

type Member=CompositionMember;
export type ScopeRole="medication"|"instruction"|"care"|"unmeasured-treatment"|"dose-reference"|"subset-reference"|"implicit-dose-reference";
type Role=ScopeRole;
type Facet={role:Role};
const completeRoles=["medication","instruction","care","unmeasured-treatment","dose-reference","subset-reference"] as const;
const roleDomain=oneOf(...completeRoles,"implicit-dose-reference");
const subject=boundedPort<Facet,Member>("directive-scope.eligible-owner",{role:roleDomain}),
 scopedSubject=boundedPort<Facet,Member>("directive-scope.consequent",{role:roleDomain}),
 frontableSubject=boundedPort<Facet,Member>("directive-scope.preposable-consequent",{role:roleDomain});
export type Governed=Member&{readonly governingGuard:HpsgInstructionConditionDaughter};
export const qualified=boundedPort<Facet&{preposed:boolean},Governed>("directive-scope.governed-member",{role:roleDomain,preposed:oneOf(true,false)});
/** An already selected original owner may expose this valence. This bridge
 * does not discover a medication in an arbitrary completed program. */
export function scopeHolder<I extends object>(p:Port<I,Member>,role:Role,reading?:(m:Member)=>Member){
  return deriveUnary({id:"directive-scope.offer/"+p.id,input:p,out:subject,assign:{role:literal(role)},selectedInputs:"left",realize:(_f,x)=>reading?reading(x.value):x.value});
}
export function realizeScope(m:Member,g:HpsgInstructionConditionDaughter,role:Role,fronted=false):Governed {
  const result=role==="medication" || role==="unmeasured-treatment"?selectedClinicalCondition(m,g):withInstructionGuard(m,g);
  return {...result,...(fronted&&role==="medication"&&m.administration?.owner?{frontedMedicationGuard:g}:{}),governingGuard:g,key:[...keyParts(result.key),g],sourceRange:{
    start:Math.min(m.sourceRange.start,g.sourceStart),end:Math.max(m.sourceRange.end,g.sourceEnd)}};
}
const known=is(slot(guardPort,"known"),true);
const truth=oneOf(false,true);
export const localGuard=boundedPort<{clinical:boolean},HpsgInstructionConditionDaughter>("directive-scope.local-qualifier",{clinical:truth});
const receivableGuard=boundedPort<{clinical:boolean},HpsgInstructionConditionDaughter>("directive-scope.postposable-predicate",{clinical:truth});
const lead=boundedPort<{overt:boolean;clinical:boolean},HpsgInstructionConditionDaughter>("directive-scope.introduced-predicate",{overt:truth,clinical:truth});
const adviceRoles=["instruction","care"] as const;
const qualifiedAdvice=boundedPort<{role:typeof adviceRoles[number]},CompositionMember>("directive-scope.context-qualified-instruction",{role:oneOf(...adviceRoles)});
/** A genuine guard refines only the adjacent subject which exposed it.
 * A caller may preserve an original agreement feature, but cannot supply
 * another predicate scanner, move the guard or inspect another reading. */
export function guardAttachments<I extends object,O extends object,A,B>(subject:Port<I,A>,out:Port<O,B>,
 project:(side:typeof fromLeft,preposed:boolean)=>{readonly [K in keyof Required<O>]:ReturnType<typeof fromLeft>},
 apply:(f:O,v:A,g:HpsgInstructionConditionDaughter)=>B,id:string,clinical=true,eligible?:MemberRequirements<I>,frontable:Port<I,A>=subject) {return [
 deriveBinary({id:id+".fronted",left:lead,right:frontable,out,leftRequires:[is(slot(lead,"clinical"),clinical)],rightRequires:frontable===subject?eligible:undefined,
   assign:project(fromRight,true),selectedInputs:"both",realize:(f,g,m)=>apply(f,m.value,g.value)}),
 deriveBinary({id:id+".postposed",left:subject,right:receivableGuard,out,leftRequires:eligible,rightRequires:[is(slot(receivableGuard,"clinical"),clinical)],
   assign:project(fromLeft,false),selectedInputs:"both",realize:(f,m,g)=>apply(f,m.value,g.value)})
];}
export const scopeAttachmentRules=(consequentPort:Port<{},{readonly range:TextRange}>,alternative:Port<{},Source>)=>[
 ...oppositeRules(alternative,consequentPort),
 // A complete marked antecedent can be separated from its still-missing
 // consequent by a comma or sentence stop. No opaque fragment is eligible.
 // That antecedent may optionally be followed by
 // an overt consequent introducer. These transports have no clinical say.
 deriveUnary({id:"directive-scope.assessable-predicate",input:guardPort,out:localGuard,requires:[known],
   assign:{clinical:literal(true)},selectedInputs:"left",realize:(_f,g)=>g.value}),
 deriveUnary({id:"directive-scope.postposable-guard",input:localGuard,out:receivableGuard,assign:{clinical:fromLeft("clinical")},selectedInputs:"left",realize:(_f,g)=>g.value}),
 deriveUnary({id:"directive-scope.postposable-clauses",input:markedPostposedCondition,out:receivableGuard,assign:{clinical:literal(true)},selectedInputs:"left",realize:(_f,g)=>g.value}),
 deriveUnary({id:"directive-scope.bare-guard",input:localGuard,out:lead,
   assign:{overt:literal(false),clinical:fromLeft("clinical")},selectedInputs:"left",realize:(_f,g)=>g.value}),
 deriveBinary({id:"directive-scope.predicate-comma",selectedInputs:"left",left:localGuard,right:punctuationPort,out:lead,
   rightRequires:[isOneOf(slot(punctuationPort,"kind"),"comma","sentence")],
   assign:{overt:literal(false),clinical:fromLeft("clinical")},realize:(_f,g)=>g.value}),
 deriveBinary({id:"directive-scope.overt-consequent",selectedInputs:"both",left:lead,right:consequentPort,out:lead,
   leftRequires:[is(slot(lead,"overt"),false)],assign:{overt:literal(true),clinical:fromLeft("clinical")},realize:(_f,g,m)=>({...g.value,consequentMarker:{kind:AdviceRelation.Then,sourceRange:m.value.range}})}),
 // A measured positive predicate can still receive orthogonal arguments.
 // Mark its genuine guard here, before projection; a final signed directive,
 // an unmeasured procedure or an independent next prescription is not this owner.
 deriveBinary({id:"directive-scope.select-open-clinical-qualifier",left:openActionSlots,right:receivableGuard,out:openActionSlots,
  leftRequires:[is(slot(openActionSlots,"use"),"medication"),is(slot(openActionSlots,"selectedAmount"),true),is(slot(openActionSlots,"selectedGuard"),false)],rightRequires:[is(slot(receivableGuard,"clinical"),true)],
  assign:{...forwardSlots(),selectedGuard:literal(true),negative:literal("none")},selectedInputs:"both",realize:(_f,a,g)=>({...a.value,clinicalGuard:g.value})}),
 deriveUnary({id:"directive-scope.single-consequent",input:subject,out:scopedSubject,assign:{role:fromLeft("role")},selectedInputs:"left",realize:(_f,m)=>m.value}),
 ...coordinatedConsequents(subject,scopedSubject),
 // A postposed clinical adjunct did not fill the preposed valence. The
 // selected positive administration and its first condition remain intact.
 // Once the fronted scope closes, it cannot reopen this same receiving port.
 deriveUnary({id:"directive-scope.open-fronted-valence",input:scopedSubject,out:frontableSubject,requires:[isOneOf(slot(scopedSubject,"role"),...completeRoles)],assign:{role:fromLeft("role")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"directive-scope.postposed-opens-front",input:qualified,out:frontableSubject,
   requires:[is(slot(qualified,"preposed"),false),is(slot(qualified,"role"),"medication")],
   assign:{role:fromLeft("role")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 ...guardAttachments(scopedSubject,qualified,(side,preposed)=>({role:side("role"),preposed:literal(preposed)}),(f,m,g)=>realizeScope(m,g,f.role,f.preposed),"directive-scope",true,[isOneOf(slot(scopedSubject,"role"),...completeRoles)],frontableSubject),
 // An authored contextual predicate (e.g. "if affected") can scope a
 // genuine instruction. No diagnosis, medication eligibility or opposite
 // ELSE branch may be produced by that non-evaluable observation.
 ...guardAttachments(scopedSubject,qualifiedAdvice,side=>({role:side("role")}),(f,m,g)=>realizeScope(m,g,f.role),"directive-scope.context-advice",false,[isOneOf(slot(scopedSubject,"role"),...adviceRoles)]),
 offerInstruction(qualifiedAdvice,undefined,fromLeft("role")),publishMember(qualifiedAdvice),
 // A guard refines the admitted subject. Guarding a measured prescription
 // does not turn it into a warning; guarding a warning does not make it a dose.
 offerInstruction(qualified,[isOneOf(slot(qualified,"role"),...adviceRoles)],fromLeft("role")),
 publishMember(qualified,[isOneOf(slot(qualified,"role"),...adviceRoles,"unmeasured-treatment")]),
 publishMeasuredMember(qualified,literal(true),[is(slot(qualified,"role"),"medication")])
];

/** An explicit alternative is a reference to the original *adjacent* governed
 * condition, not an independent medicine or an invitation to reuse an earlier
 * condition across another action. No marker means no complement. */
function oppositeRules(lexical:Port<{},Source>,consequent:Port<{}, {readonly range:TextRange}>){
 const ready=boundedPort<{overt:boolean},Source>("directive-scope.else-introduction",{overt:truth});
 type PriorRole=Role|"unconditioned";
 const priorRole=oneOf(...completeRoles,"unconditioned");
 type Antecedent={program:CompositionProgram;guard?:HpsgInstructionConditionDaughter};
 const prior=boundedPort<{role:PriorRole},Antecedent>("directive-scope.before-else",{role:priorRole}),
  previous=boundedPort<{role:PriorRole},Antecedent>("directive-scope.else-antecedent",{role:priorRole});
 const branch=boundedPort<Facet, {recipient:Member;role:Role;cue:Source}>("directive-scope.alternative-consequent",{role:roleDomain});
 // The anaphoric medication in bare “otherwise hold” is the prior governed
 // prescription itself. Unrelated advice cannot donate a drug. A complete
 // independent care or medication consequent needs no dose reference.
 const pairs: Array<readonly [PriorRole,Role]>=[["unconditioned","care"],["unconditioned","instruction"]];
 for(const prior of [...adviceRoles,"medication","unmeasured-treatment"] as const){
  for(const next of [...adviceRoles,"medication","unmeasured-treatment"] as const)pairs.push([prior,next]);
  if(prior==="medication")pairs.push([prior,"dose-reference"],[prior,"implicit-dose-reference"]);
 }
 return [
  deriveUnary({id:"directive-scope.original-alternative",input:lexical,out:ready,assign:{overt:literal(false)},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"directive-scope.delimited-alternative",left:lexical,right:punctuationPort,out:ready,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:{overt:literal(false)},selectedInputs:"both",realize:(_f,c,p)=>{
   const source=c.value,range={start:source.range.start,end:p.value.sourceEnd};return {...source,last:p.value,range,text:source.input.slice(range.start,range.end)};}}),
  deriveBinary({id:"directive-scope.introduced-alternative",left:ready,right:consequent,out:ready,leftRequires:[is(slot(ready,"overt"),false)],assign:{overt:literal(true)},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveUnary({id:"directive-scope.known-alternative-antecedent",input:qualified,out:prior,requires:[isOneOf(slot(qualified,"role"),"medication",...adviceRoles,"unmeasured-treatment")],assign:{role:fromLeft("role")},selectedInputs:"left",realize:(_f,a)=>({program:selectedMember(a),guard:a.value.governingGuard})}),
  // A complete unqualified prescription can retain an explicitly marked
  // nondosing alternative. Its missing condition stays missing: the cue
  // cannot qualify a new drug, unfilled Hold, or the original prescription.
  deriveUnary({id:"directive-scope.unqualified-before-alternative-advice",input:positiveMeasuredTerm,out:prior,requires:[is(slot(positiveMeasuredTerm,"qualified"),false)],assign:{role:literal("unconditioned")},selectedInputs:"left",realize:(_f,a)=>({program:a.value})}),
  deriveUnary({id:"directive-scope.else-bare",input:prior,out:previous,assign:{role:fromLeft("role")},selectedInputs:"left",realize:(_f,a)=>a.value}),
  deriveBinary({id:"directive-scope.else-delimited",left:prior,right:punctuationPort,out:previous,assign:{role:fromLeft("role")},selectedInputs:"left",realize:(_f,a)=>a.value}),
  deriveBinary({id:"directive-scope.else-reference",left:ready,right:scopedSubject,out:branch,
    fromRegion:region.suffix,assign:{role:fromRight("role")},selectedInputs:"both",
    realize:(f,m,r)=>({role:f.role,recipient:r.value,cue:m.value})}),
  deriveBinary({id:"directive-scope.opposite-consequent",left:previous,right:branch,out:completeCourse,categorical:{left:"role",right:"role",rows:pairs},
    assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,l,r):CompositionProgram=>{
     const {recipient,role,cue}=r.value,marker=cue.range,{program,guard:g}=l.value,p=g?.clinicalCondition;
     const opposite=g?.relation===AdviceRelation.Unless?AdviceRelation.If:AdviceRelation.Unless;
     const b=role==="medication"||role==="unmeasured-treatment"?withClinicalPredicate(recipient,opposite===AdviceRelation.If?p!:{kind:"not",condition:p!},marker):
       withInstructionGuard(recipient,{...g,relation:opposite,sourceStart:marker.start,sourceEnd:marker.end,text:cue.text,alternative:true,restrictive:undefined,consequentMarker:undefined});
     const term={...b,sourceRange:{start:marker.start,end:b.sourceRange.end}};
     return appendAtPhase(program,{key:b.key,members:[term],links:[]},{kind:"independent",sourceRange:marker},[cue],false);
    }})
 ];
}
