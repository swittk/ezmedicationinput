import {boundedPort,deriveBinary} from "../../bounded";
import {scopeHolder,scopeAttachmentRules} from "./scope-attachment";
import {timedMeasuredMemberPort} from "../temporal/certified";
import {publishMember} from "../program/completion";
import {measuredMemberPort} from "../action/certified";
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
const signedMeasured=deriveBinary({id:"directive-scope.explicit-negative-quantity",left:negativeOperator,right:measuredMemberPort,out:signedMember,
  assign:{},realize:(_f,op,m)=>{
    const action=markNegative(op.value,m.value.selectedAction!);
    return instructionMember([action],{start:op.value.range.start,end:action.end},[op.value.occurrence,action.frame]);
  }});
export function createDirectiveScopeGrammar(catalog?:Pick<ParseOptions,"symptomMap"|"prnReasonMap">):GrammarFamily{
  const findings=catalog?.symptomMap || catalog?.prnReasonMap ? registeredConditionVocabulary(catalog) : stockConditionVocabulary;
  return {lexicalPorts:[conditionLeadPort,consequentPort,findings.findingPort,negativeOperator],
    lexicalReceipts:c=>[...findings.conditionLexicalReceipts(c),...operatorReceipts(c)],
    phraseRules:[...findings.conditionRules,signedMeasured,scopeHolder(signedMember,"instruction"),scopeHolder(measuredMemberPort,"medication"),scopeHolder(timedMeasuredMemberPort,"medication"),...scopeAttachmentRules,publishMember(signedMember)]};
}
export const certifiedDirectiveGrammar:GrammarFamily={...createDirectiveScopeGrammar(),configured:{
  catalogKeys:["symptomMap","prnReasonMap"],using:createDirectiveScopeGrammar
}};
