import {boundedPort,declaredLexical,deriveBinary,deriveUnary,lexicalVocabulary,lexRead,literal,slot,tokenText} from "../../bounded";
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
import {nominalFinding,reasonOperand} from "./observation-ports";
import {quantityExtent} from "../quantity/number-ports";
// A marker denoting purpose is not every temporary sense of its surface
// preposition (e.g. ‘for ten days’). Its argument here is a selected finding.
const labels=getAdviceRelationRealizations(Rel.For)!;
const rows=Object.keys(labels).map(k=>spell(labels[k]).map(t=>t.lower));
const t=lexicalVocabulary<string[],Token>(rows,x=>x,tokenText<Token>("lower"));
export const forMarker=boundedPort<{},Source>("indication.for",{},declaredLexical(t,{},lexRead("source"),{source:"occurrence"}));
requiresComplement(forMarker);
type Purpose={finding:Finding;nominal:LocalNominal};
export const purpose=boundedPort<{},Purpose>("indication.stated-purpose",{});
export const purposeRules=[
 // A selected NEED is still patient-driven when its reason is unfinished.
 // A bare FOR without a NEED never manufactures a PRN or patient finding.
 unresolvedLocalModifier("indication.unsaturated-purpose",forMarker,"dangling"),
 deriveBinary({id:"indication.for-nominal",left:forMarker,right:nominalFinding,out:purpose,assign:{},selectedInputs:"both",
  realize:(_f,l,r)=>{const finding=r.value,governor=l.value,s=quantityExtent(governor,finding.last??finding.origin.last,"indication.stated-purpose");
   return {finding:{...finding,explicitNominal:true as const},nominal:{governor,source:{...s,sourceLocale:governor.sourceLocale},argument:{...finding.argument,role:Role.Condition,relation:Rel.For}}};}}),
 deriveUnary({id:"indication.reason-of-need",input:purpose,out:reasonOperand,assign:{},selectedInputs:"left",realize:(_f,p)=>p.value.finding}),
 // An already-open NEED owns an immediately following reason. Without it,
 // the reason explains this medication; it is neither an IF nor a PRN switch.
 deriveBinary({id:"action.select-therapeutic-purpose",left:actionSlots,right:purpose,out:actionSlots,
  leftRequires:[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedIndication"),false),is(slot(actionSlots,"selectedPurpose"),false)],
  assign:{...forwardSlots(),selectedPurpose:literal(true)},selectedInputs:"both",realize:(_f,a,p)=>{
   const n=p.value.nominal,b=discharge({action:a.value,carrier:a.value.carrier},n,Role.Condition);
   return {...b.action,therapeuticPurpose:n};}})
];
