import {slotClassifier} from "./dose-slot-nominal";
import {completedEffect,outcomeRule} from "./effect";
import {modalActionRules} from "./modal";
import {addressedRestrictionRules} from "./addressed-restriction";
import {formReferenceRules} from "./form-reference";
import {selectedConsequent} from "./guard-source";
import {modalOperator,directiveAddressee} from "./possibility";
import {localizedFamily} from "../../family";
import {lexicalSituations} from "./lexical-situation";
import {negativeNominal} from "./substance-ellipsis";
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
import {boundedPort,deriveBinary,deriveUnary,slot,literal,fromRight,fromLeft} from "../../bounded";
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
import {frontedActivity} from "../nominal/activity";
import {markNegative,withSignedActivity,withSignedArguments,originalSigned,signedValence,type SignedValence} from "./signed-result";
import {careAsInstruction,instructionMember} from "./publication";

/** Overt polarity changes an original selected administration into advice
 * with its own governed arguments. It cannot leave an executable positive
 * dose in the result, or bind a different original medication. */
const signedMember=boundedPort<{},CompositionMember>("directive-scope.warning-member",{});
// Keep the genuine bare daughter as a stronger valence witness; an arbitrary
// completed Action can be negated but cannot donate polarity across bare AND.
// Both views feed exactly the same original polarity binder.
const signable=boundedPort<SignedValence,ClinicalAction>("directive-scope.polarity-bearer",signedValence);
const signedAction=[
 outcomeRule,
 deriveUnary({id:"directive.reported-effect",input:completedEffect,out:signedMember,assign:{},selectedInputs:"left",
  realize:(_f,a)=>warning(directiveReading(a.value,a.value.frame,a.value.frame.span.start))}),
 deriveUnary({id:"directive.signable-effect",input:completedEffect,out:signable,requires:[is(slot(completedEffect,"directiveMode"),"plain")],assign:{bareWitness:literal(false),bareMedication:literal(false),selectedActivity:literal(false),standingTimeEligible:literal(false),selectedTime:literal(false)},selectedInputs:"left",realize:(_f,a)=>a.value}),
 deriveUnary({id:"directive-scope.publish-intrinsic-warning",input:actionSlots,out:signedMember,
  requires:[is(slot(actionSlots,"use"),"warning")],assign:{},selectedInputs:"left",realize:(_f,h)=>{
   const a=h.value,retained=directiveReading(a,a.directive,a.frame.span.start);
   return warning(a.standingTime?withSignedArguments(retained,a.standingTime):retained);}}),
 deriveUnary({id:"directive-scope.signable-action",input:actionSlots,out:signable,
  requires:[isOneOf(slot(actionSlots,"negative"),"finite","switchable"),isOneOf(slot(actionSlots,"basis"),"none","ordinary")],
  assign:{bareWitness:literal(false),bareMedication:literal(false),selectedActivity:fromLeft("selectedActivity"),standingTimeEligible:fromLeft("standingTimeEligible"),selectedTime:fromLeft("selectedTime")},selectedInputs:"left",realize:(_f,a)=>a.value}),
 deriveUnary({id:"directive-scope.nonmedication-lexical-head",input:lexicalMeasuredHead,out:signable,
  requires:[isOneOf(slot(lexicalMeasuredHead,"negative"),"finite","switchable"),isOneOf(slot(lexicalMeasuredHead,"use"),"withholding","repeat","preparation","none","nonfinite")],
  assign:{bareWitness:literal(true),bareMedication:literal(false),selectedActivity:literal(false),standingTimeEligible:fromLeft("standingTimeEligible"),selectedTime:literal(false)},selectedInputs:"left",realize:(_f,h)=>initialAction(h.value)}),
 ...methodReferenceRules,
 deriveBinary({id:"directive-scope.explicit-negative-head",left:negativeOperator,right:signable,out:originalSigned,
  assign:{bareWitness:fromRight("bareWitness"),bareMedication:fromRight("bareMedication"),selectedActivity:fromRight("selectedActivity"),standingTimeEligible:fromRight("standingTimeEligible"),selectedTime:fromRight("selectedTime")},selectedInputs:"both",realize:(_f,op,a)=>markNegative(op.value,a.value)}),
 deriveBinary({id:"directive-scope.select-fronted-activity",left:frontedActivity,right:originalSigned,out:originalSigned,
  rightRequires:[is(slot(originalSigned,"standingTimeEligible"),true),is(slot(originalSigned,"selectedActivity"),false)],assign:{bareWitness:literal(false),bareMedication:literal(false),
   selectedActivity:literal(true),standingTimeEligible:fromRight("standingTimeEligible"),selectedTime:fromRight("selectedTime")},selectedInputs:"both",
  realize:(_f,n,a)=>withSignedActivity(a.value,n.value)}),
 ...frontedOwnerTime({port:originalSigned,layout:signedValence,eligible:[is(slot(originalSigned,"standingTimeEligible"),true),is(slot(originalSigned,"selectedTime"),false)],
  source:side=>({bareWitness:side("bareWitness"),bareMedication:side("bareMedication"),selectedActivity:side("selectedActivity"),standingTimeEligible:side("standingTimeEligible"),selectedTime:side("selectedTime")}),
  filled:side=>({bareWitness:literal(false),bareMedication:literal(false),selectedActivity:side("selectedActivity"),standingTimeEligible:side("standingTimeEligible"),selectedTime:literal(true)}),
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
  return {lexicalPorts:[...statePorts,doseTargetCount,slotClassifier,modalOperator,directiveAddressee,...situations.lexicalPorts,...negativeNominal.lexicalPorts,conditionLeadPort,consequentPort,findingPort,negativeOperator,alt,...negativeSiteEllipsis.lexicalPorts],phraseRules:[...modalActionRules,...situations.phraseRules,...negativeNominal.phraseRules,...negativeSiteEllipsis.phraseRules,...conditionRules,...signedAction,scalar,...signedElapsed,...signedList(originalSigned,signedMember,conditionLeadPort),
    scopeHolder(unmeasuredTreatment,"unmeasured-treatment"),scopeHolder(signedMember,"instruction"),scopeHolder(positiveCareMember,"instruction",careAsInstruction),scopeHolder(measuredMemberPort,"medication"),scopeHolder(timedMeasuredMemberPort,"medication"),
    ...scopeAttachmentRules(selectedConsequent,alt),...doseReferenceRules(),...formReferenceRules(signedMember),...addressedRestrictionRules,offerInstruction(signedMember),publishMember(signedMember)]};
}
export const certifiedDirectiveGrammar:GrammarFamily=localizedFamily(()=>createDirectiveScopeGrammar(),{
  catalogKeys:["symptomMap","prnReasonMap","instructionConceptMap","i18n"],byLocale:true,using:createDirectiveScopeGrammar
});
