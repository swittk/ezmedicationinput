import {negativeNominalLeadForms} from "../../../advice";
import {AdviceForce,AdvicePolarity,type AdviceFrame} from "../../../types";
import {getMedicationInstructionAction,medicationInstructionActionCoding,medicationInstructionActionCodings} from "../../../instruction-action-terminology";
import {registerIntrinsicActionDirective} from "../../../hpsg/action-binding";
import {boundedPort,declaredLexical,deriveBinary,lexRead,lexicalVocabulary,literal,slot,tokenText} from "../../bounded";
import {is,requiresComplement} from "../../kernel";
import type {Token} from "../../../parser-state";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Source,LocalNominal} from "../action/terms";
import {substanceOperand} from "../material/operand";
import {originalSigned,type SignedAction} from "./signed-result";
const rows=negativeNominalLeadForms.map(s=>lexVocabulary(s).map(t=>t.lower)),table=lexicalVocabulary(rows,r=>r,tokenText<Token>("canonical","lower"));
export const negativeNominalLead=requiresComplement(boundedPort<{},Source>("directive-scope.original-nominal-negative",{},declaredLexical(table,{},lexRead("source"),{source:"occurrence"})));
// This construction supplies the omitted INGEST predicate. Its original
// object is the substance; it never supplies a measured drug or dose target.
function negativeIngestion(op:Source,n:LocalNominal):SignedAction{
 const d=getMedicationInstructionAction("drink")!,span={start:op.range.start,end:n.source.range.end};
 const frame:AdviceFrame={predicate:{lemma:d.code,semanticClass:d.semanticClass,display:d.display,i18n:d.i18n,codings:medicationInstructionActionCodings(d)},
  coding:medicationInstructionActionCoding(d),force:AdviceForce.Warning,polarity:AdvicePolarity.Negate,
  args:[n.argument],span,sourceText:op.input.slice(span.start,span.end),origin:"grammar"};
 return {frame,directive:registerIntrinsicActionDirective(frame,{head:op.range,explicit:true}),input:op.input,...span,operator:op};
}
export const negativeNominal={lexicalPorts:[negativeNominalLead],phraseRules:[deriveBinary({
 id:"directive-scope.elliptical-substance-prohibition",left:negativeNominalLead,right:substanceOperand,out:originalSigned,
 rightRequires:[is(slot(substanceOperand,"warning"),"implicit")],assign:{bareWitness:literal(false),bareMedication:literal(false),localActivityEligible:literal(false),standingTimeEligible:literal(false),selectedTime:literal(false)},
 selectedInputs:"both",realize:(_f,op,n)=>negativeIngestion(op.value,n.value)})]};
