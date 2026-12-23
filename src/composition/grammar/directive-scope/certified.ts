import {signedList} from "./signed-list";
import type {SignedAction} from "./signed-result";
import {alternativeLead} from "./alternative-source";
import {boundedPort,deriveBinary,deriveUnary,slot} from "../../bounded";
import {isOneOf} from "../../kernel";
import {positiveCareMember} from "../action/certified-care";
import {scopeHolder,scopeAttachmentRules} from "./scope-attachment";
import {timedMeasuredMemberPort} from "../temporal/certified";
import {publishMember} from "../program/completion";
import {actionSlots,measuredMemberPort} from "../action/certified";
import type {GrammarFamily} from "../../family";
import type {CompositionMember} from "../../domain";
import type {ParseOptions} from "../../../types";
import {registeredConditionVocabulary,stockConditionVocabulary} from "./condition";
import {negativeOperator} from "./negative-source";
import {markNegative} from "./signed-result";
import {careAsInstruction,instructionMember} from "./publication";

/** Overt polarity changes an original selected administration into advice
 * with its own governed arguments. It cannot leave an executable positive
 * dose in the result, or bind a different original medication. */
const signedMember=boundedPort<{},CompositionMember>("directive-scope.warning-member",{});
const originalSigned=boundedPort<{},SignedAction>("directive-scope.selected-negative",{});
const signedAction=deriveBinary({id:"directive-scope.explicit-negative-head",left:negativeOperator,right:actionSlots,out:originalSigned,
  rightRequires:[isOneOf(slot(actionSlots,"negative"),"finite","switchable"),isOneOf(slot(actionSlots,"basis"),"none","ordinary")],
  assign:{},selectedInputs:"both",realize:(_f,op,a)=>markNegative(op.value,a.value)});
const scalar=deriveUnary({id:"directive-scope.original-warning",input:originalSigned,out:signedMember,assign:{},selectedInputs:"left",
 realize:(_f,x)=>{const a=x.value;return instructionMember([a],{start:a.start,end:a.end},[a.operator,a.frame]);}});
export function createDirectiveScopeGrammar(catalog?:ParseOptions):GrammarFamily{
  const {conditionLeadPort,consequentPort,findingPort,conditionRules}=catalog?registeredConditionVocabulary(catalog):stockConditionVocabulary;
  const alt=alternativeLead(catalog);
  return {lexicalPorts:[conditionLeadPort,consequentPort,findingPort,negativeOperator,alt],phraseRules:[...conditionRules,signedAction,scalar,...signedList(originalSigned,signedMember),
    scopeHolder(signedMember,"instruction"),scopeHolder(positiveCareMember,"instruction",careAsInstruction),scopeHolder(measuredMemberPort,"medication"),scopeHolder(timedMeasuredMemberPort,"medication"),
    ...scopeAttachmentRules(consequentPort,alt),publishMember(signedMember)]};
}
export const certifiedDirectiveGrammar:GrammarFamily={...createDirectiveScopeGrammar(),configured:{
  catalogKeys:["symptomMap","prnReasonMap","i18n"],byLocale:true,using:createDirectiveScopeGrammar
}};
