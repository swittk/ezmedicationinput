import {requiresComplement} from "../../kernel";
import {boundedPort,deriveBinary,deriveUnary,oneOf,slot,fromLeft,literal,declaredLexical,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import {is} from "../../kernel";
import {clinicalSourceRegion} from "../program/source-region";
import {firstPair,pair} from "./enclosures";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext as Context} from "../../source-context";
import type {ControlMarker,CompositionProgram} from "../../domain";
import type {Token} from "../../../parser-state";
import {hardBoundaryPort,positiveMeasuredTerm,positiveLocalTerm} from "../program/completion";
import {punctuationPort} from "../program/terminal";
import {connectivePort} from "../program/markers";
import {literalSpelling} from "../../lexical-spelling";
import {materialize,type Local} from "./realization";
import {lexInput} from "../../../lexer/lex";
import {resolveCourseLanguage} from "../../../localization-registry";
import type {ParseOptions} from "../../../types";

function originalHeading(options?:ParseOptions){
 const language=resolveCourseLanguage(options?.locale??"en",options?.i18n),rows:{label:string;words:string[]}[]=[];
 for(const spelling of new Set([language.choicePrefix,...(language.choiceIntroducers??[])])){const label=spelling.trim(),words=lexInput(label,options).map(t=>t.lower);if(label&&words.length)rows.push({label,words});}
 const table=lexicalVocabulary<{label:string;words:readonly string[]},Token>(rows,r=>r.words,tokenText<Token>("lower"));
 return boundedPort<{},string>("coordinate.original-choice-heading",{},declaredLexical(table,{},lexRead("row","label"),{
   spelling:literalSpelling({mode:"literal",text:["label"],caseFold:true})}));
}
const bit=oneOf(true,false);type Requirements={readonly needsChoice:boolean};

const operand=boundedPort<{},Local>("coordinate.positive-operand",{});
const opened=boundedPort<Requirements,Local>("coordinate.measured-left",{needsChoice:bit});
const marked=boundedPort<Requirements,{local:Local;operator:ControlMarker}>("coordinate.open-positive-operator",{needsChoice:bit});
const joined=boundedPort<Requirements,Local>("coordinate.positive-group",{needsChoice:bit});
const transport=(f:Requirements,x:{value:Local})=>x.value;
const base=(p:CompositionProgram):Local=>({expr:p});
const punctuation=(t:Token):ControlMarker=>({kind:"boundary",sourceRange:{start:t.sourceStart,end:t.sourceEnd},key:[t]});
function installedCoordination(options?:ParseOptions):GrammarFamily{
 const heading=requiresComplement(originalHeading(options));
 const region=clinicalSourceRegion.withStarts(heading),scope={fromRegion:region.through},ongoing={fromRegion:region.prefix};
 return {configured:{byLocale:true,catalogKeys:["i18n"],using:installedCoordination},
 lexicalPorts:[heading,pair,firstPair],
 phraseRules:[
  deriveUnary({id:"coordinate.measured-operand",input:positiveMeasuredTerm,out:operand,assign:{},selectedInputs:"left",realize:(_f,m)=>base(m.value)}),
  deriveUnary({id:"coordinate.closed-operand",input:joined,out:operand,fromRegion:region.exact,requires:[is(slot(joined,"needsChoice"),false)],assign:{},selectedInputs:"left",realize:(_f,g)=>({expr:{sealed:g.value.expr}})}),
  deriveUnary({id:"coordinate.start",input:operand,out:opened,...scope,assign:{needsChoice:literal(false)},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"coordinate.stated-choice",left:heading,right:operand,out:opened,...scope,assign:{needsChoice:literal(true)},selectedInputs:"right",realize:(_f,_h,p)=>p.value}),
  deriveUnary({id:"coordinate.extend",input:joined,out:opened,...scope,assign:{needsChoice:fromLeft("needsChoice")},selectedInputs:"left",realize:transport}),
  deriveBinary({id:"coordinate.and",left:opened,right:connectivePort,out:marked,...ongoing,rightRequires:[is(slot(connectivePort,"kind"),"and")],
   assign:{needsChoice:fromLeft("needsChoice")},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:r.value})}),
  deriveBinary({id:"coordinate.or",left:opened,right:connectivePort,out:marked,...ongoing,rightRequires:[is(slot(connectivePort,"kind"),"or")],
   assign:{needsChoice:literal(false)},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:r.value})}),
  deriveBinary({id:"coordinate.measured-list",left:opened,right:punctuationPort,out:marked,...ongoing,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],
   assign:{needsChoice:fromLeft("needsChoice")},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:punctuation(r.value)})}),
  deriveBinary({id:"coordinate.enclosed-separator",left:opened,right:hardBoundaryPort,out:marked,fromRegion:region.enclosedPrefix,
   assign:{needsChoice:fromLeft("needsChoice")},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:punctuation(r.value)})}),
  deriveBinary({id:"coordinate.measured-recipient",left:marked,right:operand,out:joined,...scope,
   assign:{needsChoice:fromLeft("needsChoice")},selectedInputs:"both",realize:(_f,l,r)=>({expr:{left:l.value.local.expr,marker:l.value.operator,right:r.value.expr}})}),
  deriveUnary({id:"coordinate.discharge",input:joined,out:positiveLocalTerm,...scope,requires:[is(slot(joined,"needsChoice"),false)],assign:{tail:literal("group")},selectedInputs:"left",realize:(_f,g)=>materialize(g.value)})
 ]};}
export const certifiedCoordinationGrammar=installedCoordination();
