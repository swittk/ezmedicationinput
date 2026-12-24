import {shareFinalCourse} from "./course-extent";
import {medicationPresentationUnits} from "../../../unit-lexicon";
import {actionSlots,completedOrdinaryAmount} from "../action/certified-ports";
import {formOnset} from "../action/form-obligation";
import {requiresDoseForm,resolveNominalForm} from "../action/nominal-regimen";
import {publishActionMember} from "../action/member";
import {localizedFamily} from "../../family";
import {boundedPort,deriveBinary,deriveUnary,oneOf,slot,fromLeft,fromRight,literal,finiteMeet,declaredLexical,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import {is,isOneOf,requiresComplement} from "../../kernel";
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
type Role={readonly allMeasured:boolean;readonly unitAvailable:boolean};type Requirements=Role&{readonly needsChoice:boolean};
const role={allMeasured:bit,unitAvailable:bit},requirements={...role,needsChoice:bit};
const operand=boundedPort<Role,Local>("coordinate.positive-operand",role);
const opened=boundedPort<Requirements,Local>("coordinate.measured-left",requirements);
type Ordinary={allMeasured:boolean;needsChoice:boolean};
const ordinary={allMeasured:bit,needsChoice:bit};
const continuingForm=boundedPort<Ordinary,Local>("coordinate.available-original-form",ordinary);
const regular=boundedPort<Ordinary,Local>("coordinate.ordinary-left",ordinary);
const marked=boundedPort<Ordinary&{readonly alternative:boolean},{local:Local;operator:ControlMarker}>("coordinate.open-positive-operator",{...ordinary,alternative:bit});


const joined=boundedPort<Requirements,Local>("coordinate.positive-group",requirements);
const transport=(f:Requirements,x:{value:Local})=>x.value;
const base=(p:CompositionProgram):Local=>({expr:p});
const available=fromLeft("unitAvailable");
const carryRole=fromLeft("allMeasured"),inherited=fromLeft("needsChoice");
const groupMeaning=(_f:Ordinary,l:{value:{local:Local;operator:ControlMarker}},r:{value:Local}):Local=>({expr:{left:l.value.local.expr,marker:l.value.operator,right:r.value.expr},unitDonor:r.value.unitDonor});
const punctuation=(t:Token,list=false):ControlMarker=>({kind:"boundary",...(list?{listDelimiter:true as const}:{}),sourceRange:{start:t.sourceStart,end:t.sourceEnd},key:[t]});
function installedCoordination(options?:ParseOptions):GrammarFamily{
 const heading=requiresComplement(originalHeading(options));
 const region=clinicalSourceRegion.withStarts(heading).withStartsAfter(originalSuccessor),beforeForm=clinicalSourceRegion.withEnds(formOnset).suffix,scope={fromRegion:region.through},ongoing={fromRegion:region.prefix};
 return {
 lexicalPorts:[heading,pair,firstPair],
 phraseRules:[
  deriveUnary({id:"coordinate.original-dosage-form",input:actionSlots,out:operand,fromRegion:beforeForm,
   requires:[...completedOrdinaryAmount,isOneOf(slot(actionSlots,"directiveMode"),"plain","direction"),is(slot(actionSlots,"selectedSite"),false),is(slot(actionSlots,"selectedIndication"),false),is(slot(actionSlots,"medicationTheme"),"empty"),isOneOf(slot(actionSlots,"prescribedUnit"),...medicationPresentationUnits)],
   assign:{allMeasured:literal(true),unitAvailable:literal(true)},selectedInputs:"left",realize:(_f,a)=>{const m=publishActionMember(a.value);return {expr:selectedMember({value:m,start:a.start,end:a.end}),unitDonor:m};}}),
  deriveUnary({id:"coordinate.measured-operand",input:positiveMeasuredTerm,out:operand,assign:{allMeasured:literal(true),unitAvailable:literal(false)},selectedInputs:"left",realize:(_f,m)=>base(m.value)}),
  deriveUnary({id:"coordinate.care-operand",input:positiveCareMember,out:operand,assign:{allMeasured:literal(false),unitAvailable:literal(false)},selectedInputs:"left",realize:(_f,m)=>base(selectedMember(m))}),
  deriveUnary({id:"coordinate.closed-operand",input:joined,out:operand,fromRegion:region.exact,requires:[is(slot(joined,"needsChoice"),false)],assign:{allMeasured:carryRole,unitAvailable:literal(false)},selectedInputs:"left",realize:(_f,g)=>({expr:{sealed:g.value.expr}})}),
  deriveUnary({id:"coordinate.start",input:operand,out:opened,...scope,assign:{needsChoice:literal(false),allMeasured:carryRole,unitAvailable:available},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"coordinate.stated-choice",left:heading,right:operand,out:opened,...scope,assign:{needsChoice:literal(true),allMeasured:fromRight("allMeasured"),unitAvailable:fromRight("unitAvailable")},selectedInputs:"right",realize:(_f,_h,p)=>p.value}),
  deriveUnary({id:"coordinate.extend",input:joined,out:opened,...scope,assign:{needsChoice:inherited,allMeasured:carryRole,unitAvailable:available},selectedInputs:"left",realize:transport}),
  // Ordinary overt right constituents do not inspect the left dose form.
  // Project it away before marking so alternatives with equal ordinary
  // rights are packed before any unrelated original connector is visited.
  deriveUnary({id:"coordinate.ordinary-left",input:opened,out:regular,assign:{needsChoice:inherited,allMeasured:carryRole},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"coordinate.and",left:regular,right:connectivePort,out:marked,...ongoing,rightRequires:[is(slot(connectivePort,"kind"),"and")],
   leftRequires:[is(slot(regular,"allMeasured"),true)],assign:{needsChoice:inherited,allMeasured:carryRole,alternative:literal(false)},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:r.value})}),
  deriveBinary({id:"coordinate.or",left:regular,right:connectivePort,out:marked,...ongoing,rightRequires:[is(slot(connectivePort,"kind"),"or")],
   assign:{needsChoice:literal(false),allMeasured:carryRole,alternative:literal(true)},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:r.value})}),
  deriveBinary({id:"coordinate.measured-list",left:regular,right:punctuationPort,out:marked,...ongoing,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],
   leftRequires:[is(slot(regular,"allMeasured"),true)],assign:{needsChoice:inherited,allMeasured:carryRole,alternative:literal(false)},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:punctuation(r.value,true)})}),
  deriveBinary({id:"coordinate.enclosed-separator",left:regular,right:hardBoundaryPort,out:marked,fromRegion:region.enclosedPrefix,
   leftRequires:[is(slot(regular,"allMeasured"),true)],assign:{needsChoice:inherited,allMeasured:carryRole,alternative:literal(false)},selectedInputs:"both",realize:(_f,l,r)=>({local:l.value,operator:punctuation(r.value)})}),
  deriveBinary({id:"coordinate.measured-recipient",left:marked,right:operand,out:joined,...scope,rightRequires:[is(slot(operand,"allMeasured"),true)],
   assign:{needsChoice:inherited,allMeasured:carryRole,unitAvailable:fromRight("unitAvailable")},selectedInputs:"both",realize:groupMeaning}),
  // The ordinary coordination operator supplies its authentic source edge.
  // The numerically stated right visit inherits only the left governing
  // Method/Route and discrete form, never its dose, schedule or indication.
  deriveUnary({id:"coordinate.continuing-original-form",input:opened,out:continuingForm,...ongoing,requires:[is(slot(opened,"unitAvailable"),true)],
   assign:{needsChoice:inherited,allMeasured:carryRole},selectedInputs:"left",realize:(_f,l)=>l.value}),
  deriveBinary({id:"coordinate.resolve-dose-form",left:continuingForm,right:requiresDoseForm,out:joined,...scope,
   excludes:{left:{allMeasured:false},right:{conjunctive:true}},assign:{needsChoice:finiteMeet("needsChoice","conjunctive",false,true),allMeasured:carryRole,unitAvailable:literal(true)},selectedInputs:"both",realize:(_f,l,r)=>{
    const left=l.value,unitDonor=left.unitDonor!,n=r.value,origin=n.ellipsis!,m=resolveNominalForm(n,unitDonor);
    return {unitDonor,expr:{left:left.expr,marker:origin.marker,right:selectedMember({value:m,start:origin.start,end:r.end})}};
   }}),
  // Nondispensing care is a licensed positive alternative, not a missing
  // drug amount. An additive medication list cannot promote it or donate a dose.
  deriveBinary({id:"coordinate.care-alternative-recipient",left:marked,right:operand,out:joined,...scope,leftRequires:[is(slot(marked,"alternative"),true)],rightRequires:[is(slot(operand,"allMeasured"),false)],
   assign:{needsChoice:inherited,allMeasured:literal(false),unitAvailable:literal(false)},selectedInputs:"both",realize:groupMeaning}),
  deriveUnary({id:"coordinate.discharge",input:joined,out:positiveLocalTerm,...scope,requires:[is(slot(joined,"needsChoice"),false),is(slot(joined,"allMeasured"),true)],assign:{tail:literal("group")},selectedInputs:"left",realize:(_f,g)=>shareFinalCourse(g.value,materialize(g.value))}),
  deriveUnary({id:"coordinate.discharge-care-choice",input:joined,out:completeCourse,...scope,requires:[is(slot(joined,"needsChoice"),false),is(slot(joined,"allMeasured"),false)],assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,g)=>materialize(g.value)})
 ]};}
export const certifiedCoordinationGrammar=localizedFamily(installedCoordination,{byLocale:true,catalogKeys:["i18n"],using:installedCoordination});
