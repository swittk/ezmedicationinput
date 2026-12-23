import {boundedPort,deriveBinary,slot} from "../../bounded";
import {isOneOf} from "../../kernel";
import {scopeHolder,scopeAttachmentRules} from "./scope-attachment";
import {timedMeasuredMemberPort} from "../temporal/certified";
import {publishMember} from "../program/completion";
import {actionSlots,measuredMemberPort} from "../action/certified";
import type {GrammarFamily} from "../../family";
import type {CompositionMember} from "../../domain";
import type {ParseOptions} from "../../../types";
import {conditionLeadPort,consequentPort,registeredConditionVocabulary,stockConditionVocabulary} from "./condition";
import {operatorReceipts,negativeOperator} from "./negative-source";
import {markNegative} from "./signed-result";
import {instructionMember} from "./publication";

/** Overt polarity changes an original selected administration into advice
 * with its own governed arguments. It cannot leave an executable positive
 * dose in the result, or bind a different original medication. */
const signedMember=boundedPort<{},CompositionMember>("directive-scope.warning-member",{});
const signedAction=deriveBinary({id:"directive-scope.explicit-negative-head",left:negativeOperator,right:actionSlots,out:signedMember,
  rightRequires:[isOneOf(slot(actionSlots,"negative"),"finite","switchable"),isOneOf(slot(actionSlots,"basis"),"none","ordinary")],
  assign:{},realize:(_f,op,a)=>{
    const action=markNegative(op.value,a.value);
    return instructionMember([action],{start:op.value.range.start,end:action.end},[op.value.occurrence,action.frame]);
  }});
export function createDirectiveScopeGrammar(catalog?:Pick<ParseOptions,"symptomMap"|"prnReasonMap">):GrammarFamily{
  const findings=catalog?.symptomMap || catalog?.prnReasonMap ? registeredConditionVocabulary(catalog) : stockConditionVocabulary;
  return {lexicalPorts:[conditionLeadPort,consequentPort,findings.findingPort,negativeOperator],
    lexicalReceipts:c=>[...findings.conditionLexicalReceipts(c),...operatorReceipts(c)],
    phraseRules:[...findings.conditionRules,signedAction,scopeHolder(signedMember,"instruction"),scopeHolder(measuredMemberPort,"medication"),scopeHolder(timedMeasuredMemberPort,"medication"),...scopeAttachmentRules,publishMember(signedMember)]};
}
export const certifiedDirectiveGrammar:GrammarFamily={...createDirectiveScopeGrammar(),configured:{
  catalogKeys:["symptomMap","prnReasonMap"],using:createDirectiveScopeGrammar
}};
