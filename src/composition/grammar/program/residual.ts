import {originalSegments} from "../../vocabulary";
import {hardBoundaryVocabulary,terminalDelimiters,commaVocabulary} from "./terminal";
import {connectiveVocabulary} from "./markers";
import {boundedPort,declaredLexical,deriveUnary,deriveBinary,oneOf,literal,fromLeft,fromRight,slot,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import type {Port} from "../../kernel";
import type {Token} from "../../../parser-state";
import type {CompositionProgram,OriginalResidual} from "../../domain";
import {localizedFamily,type GrammarFamily} from "../../family";
import {punctuationPort,hardBoundaryPort} from "./terminal";
import {completedUtterance,courseBody,pendingProgramBoundary,positiveLocalTerm} from "./completion";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {getMedicationLexerLocalePack} from "../../../lexer/locale";
import type {ParseOptions} from "../../../types";
import type {Source} from "../action/terms";
import {refineTerminalMember,appendAtPhase} from "./sequence";
import {is,isOneOf,uninterpretedInterval} from "../../kernel";
import {unclassifiedWords} from "../nominal/source";
const edge={closed:oneOf(true,false,"if","unless","dangling")};type Edge={readonly closed:boolean|"if"|"unless"|"dangling"};
export const unresolvedWording=uninterpretedInterval(boundedPort<Edge,OriginalResidual>("program.unresolved-wording",edge));
/** The source exists but lacks a licensed interpretation at this position.
 * Retain its exact text on the measured owner, never a positive clinical fact. */
export function unresolvedLocalModifier<I extends object,T extends Pick<Source,"range">>(id:string,input:Port<I,T>,closed:true|"dangling"=true){
 return deriveUnary({id,input,out:unresolvedWording,assign:{closed:literal(closed)},selectedInputs:"left",
  realize:(_f,x)=>({review:"adjacent" as const,range:x.value.range,tokens:{start:x.start,end:x.end}})});
}
const residualWording=boundedPort<Edge,OriginalResidual>("program.local-residual",edge);
// In each exterior sentence just one rightward, comma-delimited adjunct
// interval is offered, never every suffix or a guessed interior medication.
const tail=originalSegments(hardBoundaryVocabulary,terminalDelimiters,connectiveVocabulary,
 {start:"sourceStart",end:"sourceEnd",enclosure:"openingScope",enclosureEnd:"end",cutEvidence:"exteriorSentenceStop",raw:"original",labelEndings:[":","："]},commaVocabulary);
const commaTail=boundedPort<{},Source>("program.original-delimited-remainder",{},declaredLexical(tail,{},lexRead("source"),{source:"occurrence"}));
function registration(options?:ParseOptions):GrammarFamily{
 const spellings=getMedicationLexerLocalePack(options?.locale??"en")?.nonclinicalClosings??[];
 const words=lexicalVocabulary<string,Token>(spellings,x=>lexVocabulary(x,options).map(t=>t.lower),tokenText<Token>("lower"));
 const closing=boundedPort<{},Source>("program.original-nonclinical-closing",{},declaredLexical(words,{},lexRead("source"),{source:"occurrence"}));

 const followingLocalCondition=boundedPort<{}, {previous:CompositionProgram;marker:Token}>("program.after-local-unknown-condition",{});
 const retained=boundedPort<Edge,CompositionProgram>("program.with-local-residual",edge);
 return {lexicalPorts:[closing,commaTail],phraseRules:[
 deriveUnary({id:"program.closing-wording",input:closing,out:residualWording,assign:{closed:literal(true)},selectedInputs:"left",realize:(_f,x)=>({range:x.value.range,tokens:{start:x.start,end:x.end}})}),
 deriveBinary({id:"program.separated-closing-wording",left:punctuationPort,right:closing,out:residualWording,assign:{closed:literal(true)},selectedInputs:"right",realize:(_f,_p,x)=>({range:x.value.range,tokens:{start:x.start,end:x.end}})}),
 deriveBinary({id:"program.unresolved-delimited-wording",left:punctuationPort,right:commaTail,out:unresolvedWording,
   leftRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:{closed:literal(false)},selectedInputs:"both",
   realize:(_f,p,x)=>({review:"comma" as const,range:x.value.range,tokens:{start:x.start,end:x.end}})}),
 unresolvedLocalModifier("program.unclassified-wording",unclassifiedWords),
 deriveUnary({id:"program.retain-unresolved-wording",input:unresolvedWording,out:residualWording,assign:{closed:fromLeft("closed")},selectedInputs:"left",realize:(_f,x)=>x.value}),
 // No unsatisfied clinical dependency is a saturated original administration.
 deriveBinary({id:"program.retain-local-residual",left:courseBody,right:residualWording,out:retained,atStart:true,leftRequires:[isOneOf(slot(courseBody,"tail"),"single","qualified","immediate")],assign:{closed:fromRight("closed")},selectedInputs:"both",
   realize:(_f,b,x)=>refineTerminalMember(b.value,m=>({...m,residual:{...x.value,delimiterStart:x.start}}))}),
 // An unfinished clinical governor cannot end at this boundary. Only an
 // attested closing or a wholly unclassified local word run can stand before
 // a new independent prescription. An unclassified word run still marks its own administration provisional.
 deriveBinary({id:"program.closed-residual-boundary",left:retained,right:hardBoundaryPort,out:pendingProgramBoundary,leftRequires:[is(slot(retained,"closed"),true)],assign:{},selectedInputs:"both",realize:(_f,p,m)=>({previous:p.value,marker:m.value})}),
 // The predicate of an original postposed IF remains unknown; a real
 // sentence stop can nevertheless introduce a new, independently measured
 // prescription. Neither a pending verb nor comma-only remainder licenses it.
 deriveBinary({id:"program.period-after-local-condition",left:retained,right:hardBoundaryPort,out:followingLocalCondition,
  leftRequires:[isOneOf(slot(retained,"closed"),"if","dangling")],rightRequires:[is(slot(hardBoundaryPort,"kind"),"sentence")],
  assign:{},selectedInputs:"both",realize:(_f,p,s)=>({previous:p.value,marker:s.value})}),
 deriveBinary({id:"program.new-measured-after-local-condition",left:followingLocalCondition,right:positiveLocalTerm,out:courseBody,assign:{tail:fromRight("tail")},selectedInputs:"both",
  realize:(_f,s,p)=>{const{previous,marker}=s.value;return appendAtPhase(previous,p.value,{kind:"independent",implicit:true,sourceRange:{start:marker.sourceStart,end:marker.sourceEnd}},[marker],true);}}),
 deriveUnary({id:"program.publish-local-residual",input:retained,out:completedUtterance,atEnd:true,assign:{},selectedInputs:"left",realize:(_f,b)=>b.value}),
 deriveBinary({id:"program.punctuate-local-residual",left:retained,right:hardBoundaryPort,out:completedUtterance,atEnd:true,rightRequires:[is(slot(hardBoundaryPort,"kind"),"sentence")],assign:{},selectedInputs:"left",realize:(_f,b)=>b.value})
 ]};
}
export const residualCompletionGrammar=localizedFamily(registration,{byLocale:true,catalogKeys:[],using:registration});
