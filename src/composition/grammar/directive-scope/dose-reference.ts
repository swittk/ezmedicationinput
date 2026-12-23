import {boundedPort,deriveUnary,deriveBinary,slot,literal} from "../../bounded";
import {is} from "../../kernel";
import type {CompositionMember,CompositionProgram} from "../../domain";
import {lexicalMeasuredHead} from "../action/certified-ports";
import {medicationNominal} from "../action/nominal-theme";
import {initialAction} from "../action/initial";
import {discharge} from "../action/discharge";
import {hardBoundaryPort,positiveMeasuredTerm} from "../program/completion";
import {scopeHolder,qualified} from "./scope-attachment";
import {instructionMember} from "./publication";
import {directiveReading} from "./signed-result";
import {AdviceRelation, type TextRange} from "../../../types";
import {withClinicalPredicate,withBoundWithholding} from "./eligibility";

const target=boundedPort<{},CompositionMember>("directive-reference.actual-dose-object",{});
const pending=boundedPort<{},CompositionProgram>("directive-reference.single-antecedent",{});
/** A selected medication-dose noun realizes the intrinsic Withhold argument.
 * The unresolved instruction is not a medicine, nor a reason to look backward
 * over a whole chart for an arbitrary matching nominal or administration. */
export function doseReferenceRules(){return [
 deriveBinary({id:"directive-reference.original-dose-object",left:lexicalMeasuredHead,right:medicationNominal,out:target,
  leftRequires:[is(slot(lexicalMeasuredHead,"use"),"withholding")],rightRequires:[is(slot(medicationNominal,"concept"),"medication-dose")],assign:{},selectedInputs:"both",
  realize:(_f,h,n)=>{
   const {action,selected}=discharge({action:initialAction(h.value)},n.value,n.value.argument.role);
   const frame=action.frame,t={frame,targetComplete:true as const,targetSource:[selected.span!],target:{sourceActionRanges:[frame.span]}};
   return instructionMember([{...directiveReading(action,frame,frame.span.start),target:t}],frame.span,[h.value.source,n.value.source]);
  }}),
 scopeHolder(target,"dose-reference"),
 deriveBinary({id:"directive-reference.adjacent-antecedent",left:positiveMeasuredTerm,right:hardBoundaryPort,out:pending,
  leftRequires:[is(slot(positiveMeasuredTerm,"qualified"),false),is(slot(positiveMeasuredTerm,"plural"),false)],
  assign:{},selectedInputs:"left",realize:(_f,a)=>a.value}),
 deriveBinary({id:"directive-reference.bind-selected-dose",left:pending,right:qualified,out:positiveMeasuredTerm,
  rightRequires:[is(slot(qualified,"role"),"dose-reference")],assign:{singularImmediate:literal(false),qualified:literal(true),plural:literal(false)},selectedInputs:"both",
  realize:(_f,a,b)=>{
   const prior=a.value.members[0],warning=b.value,guard=warning.governingGuard,p=guard.clinicalCondition!;
   const range:TextRange={start:guard.sourceStart,end:guard.sourceEnd};
   const m=withClinicalPredicate(prior,guard.relation===AdviceRelation.Unless?p:{kind:"not",condition:p},range);
   const combined={...withBoundWithholding(m,warning),tokenSpans:[...prior.tokenSpans??[],{start:b.start,end:b.end}]};
   return {key:combined.key,members:[combined],links:[]};
  }})
];}
