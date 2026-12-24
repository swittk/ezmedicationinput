import {slotClassifier} from "./dose-slot-nominal";
import {completedEffect,outcomeRule} from "./effect";
import {modalActionRules} from "./modal";
import {addressedRestrictionRules} from "./addressed-restriction";
import {formReferenceRules} from "./form-reference";
import {modalOperator} from "./possibility";
import {localizedFamily} from "../../family";
import {lexicalSituations} from "./lexical-situation";
import {substanceOperand} from "../material/operand";
import {negativeNominal} from "./substance-ellipsis";
import {procedureNoun} from "../nominal/procedure-object";
import {discharge} from "../action/discharge";
import type {LexicalHead,LocalNominal} from "../action/terms";
import {directiveReading} from "./signed-result";
import {unmeasuredTreatment} from "../action/undosed";
import {frontedOwnerTime} from "../temporal/fronted-owner";
import {elapsedPoint} from "../temporal/elapsed-point";
import {negativeSiteEllipsis} from "./site-ellipsis";
import {offerInstruction} from "../procedure/certified-sequence";
import {initialAction} from "../action/initial";
import type {ClinicalAction} from "../action/terms";
import {signedList} from "./signed-list";
import type {SignedAction} from "./signed-result";
import {alternativeLead} from "./alternative-source";
import {boundedPort,deriveBinary,deriveUnary,slot,oneOf,literal,fromRight,fromLeft} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import {positiveCareMember} from "../action/certified-care";
import {methodReferenceRules} from "./method-reference";
import {doseReferenceRules,doseTargetCount} from "./dose-reference";
import {scopeHolder,scopeAttachmentRules} from "./scope-attachment";
import {timedMeasuredMemberPort} from "../temporal/certified";
import {publishMember} from "../program/completion";
import {lexicalMeasuredHead,actionSlots,measuredMemberPort} from "../action/certified";
import type {GrammarFamily} from "../../family";
import type {CompositionMember} from "../../domain";
import type {ParseOptions} from "../../../types";
import {registeredConditionVocabulary,stockConditionVocabulary} from "./condition";
import {negativeOperator} from "./negative-source";
import {markNegative,withSignedArguments,originalSigned,signedValence,type SignedValence} from "./signed-result";
import {careAsInstruction,instructionMember} from "./publication";

/** Overt polarity changes an original selected administration into advice
 * with its own governed arguments. It cannot leave an executable positive
 * dose in the result, or bind a different original medication. */
const signedMember=boundedPort<{},CompositionMember>("directive-scope.warning-member",{});
// Keep the genuine bare daughter as a stronger valence witness; an arbitrary
// completed Action can be negated but cannot donate polarity across bare AND.
// Both views feed exactly the same original polarity binder.
const signable=boundedPort<SignedValence&{localObject:boolean},ClinicalAction>("directive-scope.polarity-bearer",{...signedValence,localObject:oneOf(false,true)});
// The head licenses the noun; the noun alone has no polarity, amount,
// clinical code, or relationship to another original administration.
function originalObject(h:LexicalHead,n:LocalNominal){
 return discharge({action:initialAction(h)},n,n.argument.role).action;
}
const signedAction=[
 outcomeRule,
 deriveUnary({id:"directive.reported-effect",input:completedEffect,out:signedMember,assign:{},selectedInputs:"left",
  realize:(_f,a)=>warning(directiveReading(a.value,a.value.frame,a.value.frame.span.start))}),
 deriveUnary({id:"directive.signable-effect",input:completedEffect,out:signable,requires:[is(slot(completedEffect,"directiveMode"),"plain")],assign:{localObject:literal(false),bareWitness:literal(false),bareMedication:literal(false),standingTimeEligible:literal(false),selectedTime:literal(false)},selectedInputs:"left",realize:(_f,a)=>a.value}),
 deriveBinary({id:"directive-scope.signable-object",left:lexicalMeasuredHead,right:procedureNoun,out:signable,
  leftRequires:[is(slot(lexicalMeasuredHead,"procedureObject"),"direct"),isOneOf(slot(lexicalMeasuredHead,"negative"),"finite","switchable")],
  assign:{localObject:fromRight("nonmedication"),bareWitness:literal(false),bareMedication:literal(false),standingTimeEligible:fromLeft("standingTimeEligible"),selectedTime:literal(false)},
  selectedInputs:"both",realize:(_f,h,n)=>originalObject(h.value,n.value)}),
 deriveBinary({id:"directive-scope.original-avoidance-object",left:lexicalMeasuredHead,right:procedureNoun,out:signedMember,
  leftRequires:[is(slot(lexicalMeasuredHead,"procedureObject"),"avoidance")],assign:{},selectedInputs:"both",realize:(_f,h,n)=>{
   const a=originalObject(h.value,n.value);return warning(directiveReading(a,a.directive,a.frame.span.start));}}),
 deriveBinary({id:"directive-scope.overt-avoidance-substance",left:lexicalMeasuredHead,right:substanceOperand,out:signedMember,
  leftRequires:[is(slot(lexicalMeasuredHead,"procedureObject"),"avoidance")],assign:{},selectedInputs:"both",realize:(_f,h,n)=>{
   const a=originalObject(h.value,n.value);return warning(directiveReading(a,a.directive,a.frame.span.start));}}),
 deriveUnary({id:"directive-scope.signable-action",input:actionSlots,out:signable,
  requires:[isOneOf(slot(actionSlots,"negative"),"finite","switchable"),isOneOf(slot(actionSlots,"basis"),"none","ordinary")],
  assign:{localObject:literal(false),bareWitness:literal(false),bareMedication:literal(false),standingTimeEligible:fromLeft("standingTimeEligible"),selectedTime:fromLeft("selectedTime")},selectedInputs:"left",realize:(_f,a)=>a.value}),
 deriveUnary({id:"directive-scope.nonmedication-lexical-head",input:lexicalMeasuredHead,out:signable,
  requires:[isOneOf(slot(lexicalMeasuredHead,"negative"),"finite","switchable"),isOneOf(slot(lexicalMeasuredHead,"use"),"withholding","repeat","preparation","none","nonfinite")],
  assign:{localObject:literal(false),bareWitness:literal(true),bareMedication:literal(false),standingTimeEligible:fromLeft("standingTimeEligible"),selectedTime:literal(false)},selectedInputs:"left",realize:(_f,h)=>initialAction(h.value)}),
 ...methodReferenceRules,
 deriveBinary({id:"directive-scope.explicit-negative-head",left:negativeOperator,right:signable,out:originalSigned,
  assign:{bareWitness:fromRight("bareWitness"),bareMedication:fromRight("bareMedication"),standingTimeEligible:fromRight("standingTimeEligible"),selectedTime:fromRight("selectedTime")},selectedInputs:"both",realize:(_f,op,a)=>markNegative(op.value,a.value)}),
 ...frontedOwnerTime({port:originalSigned,layout:signedValence,eligible:[is(slot(originalSigned,"standingTimeEligible"),true),is(slot(originalSigned,"selectedTime"),false)],
  source:side=>({bareWitness:side("bareWitness"),bareMedication:side("bareMedication"),standingTimeEligible:side("standingTimeEligible"),selectedTime:side("selectedTime")}),
  filled:side=>({bareWitness:literal(false),bareMedication:literal(false),standingTimeEligible:side("standingTimeEligible"),selectedTime:literal(true)}),
  joined:withSignedArguments,ids:["directive-scope.negative-left-time","directive-scope.original-fronted-time","directive-scope.negative-selects-left-roles","directive-scope.negative-complementary-right-roles"]})];
const scalar=deriveUnary({id:"directive-scope.original-warning",input:originalSigned,out:signedMember,assign:{},selectedInputs:"left",
 realize:(_f,x)=>warning(x.value)});
function warning(a:SignedAction){return instructionMember([a],{start:a.start,end:a.end},[a.operator,a.frame]);}
const signedElapsed=[
 deriveBinary({id:"directive-scope.local-elapsed-postposed",left:originalSigned,right:elapsedPoint,out:signedMember,
  assign:{},selectedInputs:"both",realize:(_f,a,t)=>warning(withSignedArguments(a.value,t.value))}),
 deriveBinary({id:"directive-scope.local-elapsed-fronted",left:elapsedPoint,right:originalSigned,out:signedMember,
  assign:{},selectedInputs:"both",realize:(_f,t,a)=>warning(withSignedArguments(a.value,t.value))})];
export function createDirectiveScopeGrammar(catalog?:ParseOptions):GrammarFamily{
  const {conditionLeadPort,consequentPort,findingPort,conditionRules,statePorts}=catalog?registeredConditionVocabulary(catalog):stockConditionVocabulary;
  const alt=alternativeLead(catalog),situations=lexicalSituations(conditionLeadPort,catalog);
  return {lexicalPorts:[...statePorts,doseTargetCount,slotClassifier,modalOperator,...situations.lexicalPorts,...negativeNominal.lexicalPorts,conditionLeadPort,consequentPort,findingPort,negativeOperator,alt,...negativeSiteEllipsis.lexicalPorts],phraseRules:[...modalActionRules,...situations.phraseRules,...negativeNominal.phraseRules,...negativeSiteEllipsis.phraseRules,...conditionRules,...signedAction,scalar,...signedElapsed,...signedList(originalSigned,signedMember,signable,conditionLeadPort),
    scopeHolder(unmeasuredTreatment,"unmeasured-treatment"),scopeHolder(signedMember,"instruction"),scopeHolder(positiveCareMember,"instruction",careAsInstruction),scopeHolder(measuredMemberPort,"medication"),scopeHolder(timedMeasuredMemberPort,"medication"),
    ...scopeAttachmentRules(consequentPort,alt),...doseReferenceRules(),...formReferenceRules(signedMember),...addressedRestrictionRules,offerInstruction(signedMember),publishMember(signedMember)]};
}
export const certifiedDirectiveGrammar:GrammarFamily=localizedFamily(()=>createDirectiveScopeGrammar(),{
  catalogKeys:["symptomMap","prnReasonMap","instructionConceptMap","i18n"],byLocale:true,using:createDirectiveScopeGrammar
});
