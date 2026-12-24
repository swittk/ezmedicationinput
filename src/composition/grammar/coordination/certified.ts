import {shareFinalCourse} from "./course-extent";
import {localizedFamily} from "../../family";
import {requiresComplement} from "../../kernel";
import {boundedPort,deriveBinary,deriveUnary,oneOf,slot,fromLeft,fromRight,literal,declaredLexical,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import {is} from "../../kernel";
import {clinicalSourceRegion} from "../program/source-region";
import {firstPair,pair} from "./enclosures";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext as Context} from "../../source-context";
import type {ControlMarker,CompositionProgram} from "../../domain";
import type {Token} from "../../../parser-state";
import {hardBoundaryPort,positiveMeasuredTerm,positiveLocalTerm,completeCourse,selectedMember} from "../program/completion";
import {positiveCareMember} from "../action/certified-care";
import {punctuationPort} from "../program/terminal";
import {connectivePort,originalSuccessor} from "../program/markers";
import {literalSpelling} from "../../lexical-spelling";
import {materialize,type Local} from "./realization";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {resolveCourseLanguage} from "../../../localization-registry";
import type {ParseOptions} from "../../../types";

function originalHeading(options?:ParseOptions){
 const language=resolveCourseLanguage(options?.locale??"en",options?.i18n),rows:{label:string;words:string[]}[]=[];
 for(const spelling of new Set([language.choicePrefix,...(language.choiceIntroducers??[])])){const label=spelling.trim(),words=lexVocabulary(label,options).map(t=>t.lower);if(label&&words.length)rows.push({label,words});}
 const table=lexicalVocabulary<{label:string;words:readonly string[]},Token>(rows,r=>r.words,tokenText<Token>("lower"));
 return boundedPort<{},string>("coordinate.original-choice-heading",{},declaredLexical(table,{},lexRead("row","label"),{
   spelling:literalSpelling({mode:"literal",text:["label"],caseFold:true})}));
}
const bit=oneOf(true,false);
type Role={readonly allMeasured:boolean};type Requirements=Role&{readonly needsChoice:boolean};
const role={allMeasured:bit},requirements={...role,needsChoice:bit};
const operand=boundedPort<Role,Local>("coordinate.positive-operand",role);
const opened=boundedPort<Requirements,Local>("coordinate.measured-left",requirements);
const marked=boundedPort<Requirements&{readonly alternative:boolean},{local:Local;operator:ControlMarker}>("coordinate.open-positive-operator",{...requirements,alternative:bit});
const joined=boundedPort<Requirements,Local>("coordinate.positive-group",requirements);
const transport=(f:Requirements,x:{value:Local})=>x.value;
const base=(p:CompositionProgram):Local=>({expr:p});
const carryRole=fromLeft("allMeasured"),inherited=fromLeft("needsChoice");
const groupMeaning=(_f:Requirements,l:{value:{local:Local;operator:ControlMarker}},r:{value:Local}):Local=>({expr:{left:l.value.local.expr,marker:l.value.operator,right:r.value.expr}});
const punctuation=(t:Token,list=false):ControlMarker=>({kind:"boundary",...(list?{listDelimiter:true as const}:{}),sourceRange:{start:t.sourceStart,end:t.sourceEnd},key:[t]});
function installedCoordination(options?:ParseOptions):GrammarFamily{
 const heading=requiresComplement(originalHeading(options));
 const region=clinicalSourceRegion.withStarts(heading).withStartsAfter(originalSuccessor),scope={fromRegion:region.through},ongoing={fromRegion:region.prefix};
 return {
 lexicalPorts:[heading,pair,firstPair],
 phraseRules:[
  deriveUnary({id:"coordinate.measured-operand",input:positiveMeasuredTerm,out:operand,assign:{allMeasured:literal(true)},selectedInputs:"left",realize:(_f,m)=>base(m.value)}),
  deriveUnary({id:"coordinate.care-operand",input:positiveCareMember,out:operand,assign:{allMeasured:literal(false)},selectedInputs:"left",realize:(_f,m)=>base(selectedMember(m))}),
  deriveUnary({id:"coordinate.closed-operand",input:joined,out:operand,fromRegion:region.exact,requires:[is(slot(joined,"needsChoice"),false)],assign:{allMeasured:carryRole},selectedInputs:"left",realize:(_f,g)=>({expr:{sealed:g.value.expr}})}),
  deriveUnary({id:"coordinate.start",input:operand,out:opened,...scope,assign:{needsChoice:literal(false),allMeasured:carryRole},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"coordinate.stated-choice",left:heading,right:operand,out:opened,...scope,assign:{needsChoice:literal(true),allMeasured:fromRight("allMeasured")},selectedInputs:"right",realize:(_f,_h,p)=>p.value}),
  deriveUnary({id:"coordinate.extend",input:joined,out:opened,...scope,assign:{needsChoice:inherited,allMeasured:carryRole},selectedInputs:"left",realize:transport}),
  deriveBinary({id:"coordinate.and",left:opened,right:connectivePort,out:marked,...ongoing,rightRequires:[is(slot(connectivePort,"kind"),"and")],
   leftRequires:[is(slot(opened,"allMeasured"),true)],assign:{needsChoice:inherited,allMeasured:carryRole,alternative:literal(false)},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:r.value})}),
  deriveBinary({id:"coordinate.or",left:opened,right:connectivePort,out:marked,...ongoing,rightRequires:[is(slot(connectivePort,"kind"),"or")],
   assign:{needsChoice:literal(false),allMeasured:carryRole,alternative:literal(true)},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:r.value})}),
  deriveBinary({id:"coordinate.measured-list",left:opened,right:punctuationPort,out:marked,...ongoing,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],
   leftRequires:[is(slot(opened,"allMeasured"),true)],assign:{needsChoice:inherited,allMeasured:carryRole,alternative:literal(false)},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:punctuation(r.value,true)})}),
  deriveBinary({id:"coordinate.enclosed-separator",left:opened,right:hardBoundaryPort,out:marked,fromRegion:region.enclosedPrefix,
   leftRequires:[is(slot(opened,"allMeasured"),true)],assign:{needsChoice:inherited,allMeasured:carryRole,alternative:literal(false)},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:punctuation(r.value)})}),
  deriveBinary({id:"coordinate.measured-recipient",left:marked,right:operand,out:joined,...scope,rightRequires:[is(slot(operand,"allMeasured"),true)],
   assign:{needsChoice:inherited,allMeasured:carryRole},selectedInputs:"both",realize:groupMeaning}),
  // Nondispensing care is a licensed positive alternative, not a missing
  // drug amount. An additive medication list cannot promote it or donate a dose.
  deriveBinary({id:"coordinate.care-alternative-recipient",left:marked,right:operand,out:joined,...scope,leftRequires:[is(slot(marked,"alternative"),true)],rightRequires:[is(slot(operand,"allMeasured"),false)],
   assign:{needsChoice:inherited,allMeasured:literal(false)},selectedInputs:"both",realize:groupMeaning}),
  deriveUnary({id:"coordinate.discharge",input:joined,out:positiveLocalTerm,...scope,requires:[is(slot(joined,"needsChoice"),false),is(slot(joined,"allMeasured"),true)],assign:{tail:literal("group")},selectedInputs:"left",realize:(_f,g)=>shareFinalCourse(g.value,materialize(g.value))}),
  deriveUnary({id:"coordinate.discharge-care-choice",input:joined,out:completeCourse,...scope,requires:[is(slot(joined,"needsChoice"),false),is(slot(joined,"allMeasured"),false)],assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,g)=>materialize(g.value)})
 ]};}
export const certifiedCoordinationGrammar=localizedFamily(installedCoordination,{byLocale:true,catalogKeys:["i18n"],using:installedCoordination});
