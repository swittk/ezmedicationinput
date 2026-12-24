import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,lexicalVocabulary,lexRead,literal,oneOf,slot,tokenText} from "../../bounded";
import {is,requiresComplement} from "../../kernel";
import {getAdviceRelationRealizations} from "../../../relation-terminology";
import {AdviceArgumentRole as Role,AdviceRelation as Rel} from "../../../types";
import {lexInput as spell} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {unresolvedLocalModifier} from "../program/residual";
import {openActionSlots} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {discharge} from "../action/discharge";
import type {Source,LocalNominal} from "../action/terms";
import {positionedDose} from "../directive-scope/dose-slot-nominal";
import {qualifiedEvent,span} from "../nominal/event-occurrence";
import type {Finding} from "../finding";
import {unclassifiedWords} from "../nominal/source";
import {nominalFinding,reasonOperand,statedReasonNoun,reasonNounLayout} from "./observation-ports";
import {quantityExtent} from "../quantity/number-ports";
// A marker denoting purpose is not every temporary sense of its surface
// preposition (e.g. ‘for ten days’). It governs a selected finding or a qualified activity; neither declares a visit.
const labels=getAdviceRelationRealizations(Rel.For)!;
const rows=Object.keys(labels).map(k=>spell(labels[k]).map(t=>t.lower));
const t=lexicalVocabulary<string[],Token>(rows,x=>x,tokenText<Token>("lower"));
export const forMarker=boundedPort<{},Source>("indication.for",{},declaredLexical(t,{},lexRead("source"),{source:"occurrence"}));
requiresComplement(forMarker);
type Purpose={finding:Finding;nominal:LocalNominal};
export const purpose=boundedPort<{literal:boolean},Purpose>("indication.stated-purpose",reasonNounLayout);
const purposeObject=boundedPort<{},LocalNominal>("nominal.qualified-purpose-object",{});
const statedPurpose=boundedPort<{separateFromNeed:boolean},LocalNominal>("nominal.stated-treatment-purpose",{separateFromNeed:oneOf(false,true)});
export const purposeRules=[
 // A selected NEED is still patient-driven when its reason is unfinished.
 // A bare FOR without a NEED never manufactures a PRN or patient finding.
 unresolvedLocalModifier("indication.unsaturated-purpose",forMarker,"dangling"),
 // The original literal occupies the authored reason position only.
 // It issues no diagnosis, IF condition, prescription, or translation.
 deriveUnary({id:"indication.registered-reason-noun",input:nominalFinding,out:statedReasonNoun,assign:{literal:literal(false)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"indication.literal-reason-noun",input:unclassifiedWords,out:statedReasonNoun,assign:{literal:literal(true)},selectedInputs:"left",realize:(_f,n)=>{
  const s=n.value;return {origin:s,input:s.input,range:s.range,normalized:s.text,argument:{role:Role.Condition,text:s.text,span:s.range}};
 }}),
 deriveBinary({id:"indication.for-nominal",left:forMarker,right:statedReasonNoun,out:purpose,assign:{literal:fromRight("literal")},selectedInputs:"both",
  realize:(_f,l,r)=>{const finding=r.value,governor=l.value,s=quantityExtent(governor,finding.last??finding.origin.last,"indication.stated-purpose");
   return {finding:{...finding,explicitNominal:true as const},nominal:{governor,source:{...s,sourceLocale:governor.sourceLocale},argument:{...finding.argument,role:Role.Condition,relation:Rel.For}}};}}),
 deriveUnary({id:"indication.reason-of-need",input:purpose,out:reasonOperand,assign:{literal:fromLeft("literal")},selectedInputs:"left",realize:(_f,p)=>p.value.finding}),
 // A genuine clinical reason is selected by NEED. A separate purpose
 // naming an activity (e.g. "for 8 pm use") can coexist with that need:
 // its embedded clock qualifies the noun, not the patient's recurrence.
 deriveUnary({id:"indication.therapeutic-purpose",input:purpose,out:statedPurpose,requires:[is(slot(purpose,"literal"),false)],
  assign:{separateFromNeed:literal(false)},selectedInputs:"left",realize:(_f,p)=>p.value.nominal}),
 deriveUnary({id:"nominal.activity-purpose-object",input:qualifiedEvent,out:purposeObject,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value.noun}),
 deriveUnary({id:"nominal.dose-position-purpose-object",input:positionedDose,out:purposeObject,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value.nominal}),
 deriveBinary({id:"nominal.purpose-of-qualified-event",left:forMarker,right:purposeObject,out:statedPurpose,assign:{separateFromNeed:literal(true)},selectedInputs:"both",realize:(_f,g,e)=>{
  const n=e.value;return {...n,governor:g.value,source:span(g.value,n.source),argument:{...n.argument,relation:Rel.For}};
 }}),
 deriveBinary({id:"action.select-therapeutic-purpose",left:openActionSlots,right:statedPurpose,out:openActionSlots,
  leftRequires:[is(slot(openActionSlots,"use"),"medication"),is(slot(openActionSlots,"selectedPurpose"),false)],
  excludes:{left:{selectedIndication:true},right:{separateFromNeed:false}},
  assign:{...forwardSlots(),selectedPurpose:literal(true)},selectedInputs:"both",realize:(_f,a,p)=>{
   const n=p.value,b=discharge({action:a.value,carrier:a.value.carrier},n,n.argument.role);
   return {...b.action,therapeuticPurpose:n};}})
];
