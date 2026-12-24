import {originalSegments} from "../../vocabulary";
import {hardBoundaryVocabulary,terminalDelimiters,commaVocabulary} from "./terminal";
import {connectiveVocabulary} from "./markers";
import {boundedPort,declaredLexical,deriveUnary,deriveBinary,slot,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import type {Token} from "../../../parser-state";
import type {CompositionProgram} from "../../domain";
import {localizedFamily,type GrammarFamily} from "../../family";
import {punctuationPort,hardBoundaryPort} from "./terminal";
import {completedUtterance,courseBody} from "./completion";
import {lexInput} from "../../../lexer/lex";
import {getMedicationLexerLocalePack} from "../../../lexer/locale";
import type {ParseOptions} from "../../../types";
import type {Source} from "../action/terms";
import {lastProgramMember} from "./sequence";
import {is,isOneOf,uninterpretedInterval} from "../../kernel";
import {unclassifiedWords} from "../nominal/source";
export const unresolvedWording=uninterpretedInterval(boundedPort<{},NonNullable<CompositionProgram["residual"]>>("program.unresolved-wording",{}));
const residualWording=boundedPort<{},NonNullable<CompositionProgram["residual"]>>("program.local-residual",{});
// In each exterior sentence just one rightward, comma-delimited adjunct
// interval is offered, never every suffix or a guessed interior medication.
const tail=originalSegments(hardBoundaryVocabulary,terminalDelimiters,connectiveVocabulary,
 {start:"sourceStart",end:"sourceEnd",enclosure:"parenthesis",enclosureEnd:"end",cutEvidence:"exteriorSentenceStop",raw:"original",labelEndings:[":","："]},commaVocabulary);
const commaTail=boundedPort<{},Source>("program.original-delimited-remainder",{},declaredLexical(tail,{},lexRead("source"),{source:"occurrence"}));
function registration(options?:ParseOptions):GrammarFamily{
 const spellings=getMedicationLexerLocalePack(options?.locale??"en")?.nonclinicalClosings??[];
 const words=lexicalVocabulary<string,Token>(spellings,x=>lexInput(x,options).map(t=>t.lower),tokenText<Token>("lower"));
 const closing=boundedPort<{},Source>("program.original-nonclinical-closing",{},declaredLexical(words,{},lexRead("source"),{source:"occurrence"}));

 const retained=boundedPort<{},CompositionProgram>("program.with-local-residual",{});
 return {lexicalPorts:[closing,commaTail],phraseRules:[
 deriveUnary({id:"program.closing-wording",input:closing,out:residualWording,assign:{},selectedInputs:"left",realize:(_f,x)=>({range:x.value.range,tokens:{start:x.start,end:x.end}})}),
 deriveBinary({id:"program.separated-closing-wording",left:punctuationPort,right:closing,out:residualWording,assign:{},selectedInputs:"right",realize:(_f,_p,x)=>({range:x.value.range,tokens:{start:x.start,end:x.end}})}),
 deriveBinary({id:"program.unresolved-delimited-wording",left:punctuationPort,right:commaTail,out:unresolvedWording,
   leftRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:{},selectedInputs:"both",
   realize:(_f,p,x)=>({review:"comma" as const,range:x.value.range,tokens:{start:x.start,end:x.end}})}),
 deriveUnary({id:"program.unclassified-wording",input:unclassifiedWords,out:unresolvedWording,assign:{},selectedInputs:"left",realize:(_f,x)=>({review:"adjacent" as const,range:x.value.range,tokens:{start:x.start,end:x.end}})}),
 deriveUnary({id:"program.retain-unresolved-wording",input:unresolvedWording,out:residualWording,assign:{},selectedInputs:"left",realize:(_f,x)=>x.value}),
 // No unsatisfied clinical dependency is a saturated original administration.
 deriveBinary({id:"program.retain-local-residual",left:courseBody,right:residualWording,out:retained,atStart:true,leftRequires:[isOneOf(slot(courseBody,"tail"),"single","qualified","immediate")],assign:{},selectedInputs:"both",
   realize:(_f,b,x)=>{const program=b.value;return {key:[program,x.value],members:program.members,links:program.links,residual:{...x.value,delimiterStart:x.start,owner:lastProgramMember(program)}};}}),
 deriveUnary({id:"program.publish-local-residual",input:retained,out:completedUtterance,atEnd:true,assign:{},selectedInputs:"left",realize:(_f,b)=>b.value}),
 deriveBinary({id:"program.punctuate-local-residual",left:retained,right:hardBoundaryPort,out:completedUtterance,atEnd:true,rightRequires:[is(slot(hardBoundaryPort,"kind"),"sentence")],assign:{},selectedInputs:"left",realize:(_f,b)=>b.value})
 ]};
}
export const residualCompletionGrammar=localizedFamily(registration,{byLocale:true,catalogKeys:[],using:registration});
