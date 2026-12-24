import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,lexicalVocabulary,lexRead,literal,slot,tokenText} from "../../bounded";
import {is,requiresComplement} from "../../kernel";
import {getAdviceRelationRealizations} from "../../../relation-terminology";
import {AdviceArgumentRole as Role,AdviceRelation as Rel} from "../../../types";
import {lexInput as spell} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {unresolvedLocalModifier} from "../program/residual";
import {actionSlots} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {discharge} from "../action/discharge";
import type {Source,LocalNominal} from "../action/terms";
import type {Finding} from "../finding";
import {unclassifiedWords} from "../nominal/source";
import {nominalFinding,reasonOperand,statedReasonNoun,reasonNounLayout} from "./observation-ports";
import {quantityExtent} from "../quantity/number-ports";
// A marker denoting purpose is not every temporary sense of its surface
// preposition (e.g. ‘for ten days’). Its argument here is a selected finding.
const labels=getAdviceRelationRealizations(Rel.For)!;
const rows=Object.keys(labels).map(k=>spell(labels[k]).map(t=>t.lower));
const t=lexicalVocabulary<string[],Token>(rows,x=>x,tokenText<Token>("lower"));
export const forMarker=boundedPort<{},Source>("indication.for",{},declaredLexical(t,{},lexRead("source"),{source:"occurrence"}));
requiresComplement(forMarker);
type Purpose={finding:Finding;nominal:LocalNominal};
export const purpose=boundedPort<{literal:boolean},Purpose>("indication.stated-purpose",reasonNounLayout);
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
 // An already-open NEED owns an immediately following reason. Without it,
 // the reason explains this medication; it is neither an IF nor a PRN switch.
 deriveBinary({id:"action.select-therapeutic-purpose",left:actionSlots,right:purpose,out:actionSlots,rightRequires:[is(slot(purpose,"literal"),false)],
  leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedIndication"),false),is(slot(actionSlots,"selectedPurpose"),false)],
  assign:{...forwardSlots(),selectedPurpose:literal(true)},selectedInputs:"both",realize:(_f,a,p)=>{
   const n=p.value.nominal,b=discharge({action:a.value,carrier:a.value.carrier},n,Role.Condition);
   return {...b.action,therapeuticPurpose:n};}})
];
