import {localizedIndexEdge} from "../temporal/section-domain";
import {selectedStep} from "../temporal/step-meaning";
import {originalReferences,onwardHeading} from "../temporal/phase-reference";
import {sharedAllowance} from "./shared-allowance";
import {lateralObligation,lateralGroup} from "../anatomy/lateral-obligation";
import {shareFinalCourse} from "./course-extent";
import {actionSlots,completedOrdinaryAmount} from "../action/certified-ports";
import {formOnset,originalFormOnsets,suppliesOriginalDoseForm} from "../action/form-obligation";
import {completedFormDonor,requiresDoseForm,resolveNominalForm,positionedAmount} from "../action/nominal-regimen";
import {publishActionMember} from "../action/member";
import {localizedFamily} from "../../family";
import {boundedPort,deriveBinary,deriveUnary,oneOf,slot,fromLeft,fromRight,literal,declaredLexical,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import {is,isOneOf,requiresComplement} from "../../kernel";
import {clinicalSourceRegion} from "../program/source-region";
import {enclosureSources,physicalEnclosures} from "./enclosures";
import type {GrammarFamily} from "../../family";
import type {CompositionSourceContext as Context} from "../../source-context";
import type {ControlMarker,CompositionProgram} from "../../domain";
import type {Token} from "../../../parser-state";
import {hardBoundaryPort,positiveMeasuredTerm,positiveLocalTerm,completeCourse,selectedMember} from "../program/completion";
import {positiveCareMember} from "../action/certified-care";
import {punctuationPort} from "../program/terminal";
import {connectivePort,originalSuccessor} from "../program/markers";
import {literalSpelling} from "../../lexical-spelling";
import {materialize,localOperand as base,coordinateOperands,type Local} from "./realization";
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
type NextOffer="none"|"form"|"position";
type Role={readonly allMeasured:boolean;readonly next:NextOffer};type Requirements=Role&{readonly needsChoice:boolean};
const role={allMeasured:bit,next:oneOf("none","form","position")},requirements={...role,needsChoice:bit};
const operand=boundedPort<Role,Local>("coordinate.positive-operand",role);
const opened=boundedPort<Requirements,Local>("coordinate.measured-left",requirements);
type Ordinary={allMeasured:boolean;needsChoice:boolean};
const ordinary={allMeasured:bit,needsChoice:bit};
// At an unmarked split the prior term must be the current prefix, not
// a previously closed box. Only the pending choice survives that test:
// at most two left states per physical split, independently of list length.
const positionedPrefix=boundedPort<{needsChoice:boolean},Local>("coordinate.open-positioned-prefix",{needsChoice:bit});
const precedingPhaseForm=boundedPort<{},Local>("phase.single-form-predecessor",{});
const continuingForm=boundedPort<Ordinary,Local>("coordinate.available-original-form",ordinary);
const regular=boundedPort<Ordinary,Local>("coordinate.ordinary-left",ordinary);
const marked=boundedPort<Ordinary&{readonly alternative:boolean},{local:Local;operator:ControlMarker}>("coordinate.open-positive-operator",{...ordinary,alternative:bit});


const joined=boundedPort<Requirements,Local>("coordinate.positive-group",requirements);
const transport=(f:Requirements,x:{value:Local})=>x.value;
const available=fromLeft("next");
const carryRole=fromLeft("allMeasured"),inherited=fromLeft("needsChoice");
const groupMeaning=(_f:Ordinary,l:{value:{local:Local;operator:ControlMarker}},r:{value:Local}):Local=>coordinateOperands(l.value.local,l.value.operator,r.value);
const punctuation=(t:Token,list=false):ControlMarker=>({kind:"boundary",...(list?{listDelimiter:true as const}:{}),sourceRange:{start:t.sourceStart,end:t.sourceEnd},key:[t]});
function installedCoordination(options?:ParseOptions):GrammarFamily{
 const heading=requiresComplement(originalHeading(options)),laterality=lateralObligation(options),budget=sharedAllowance(options);
 const region=clinicalSourceRegion.withStarts(heading).withStartsAfter(originalSuccessor,originalReferences(options).heading,onwardHeading,localizedIndexEdge(options?.locale)),beforeForm=clinicalSourceRegion.withEnds(formOnset).suffix,scope={fromRegion:region.through},ongoing={fromRegion:region.prefix};
 return {
 lexicalPorts:[heading,...enclosureSources,...laterality.lexicalPorts,...budget.lexicalPorts],
 phraseRules:[...laterality.phraseRules,...budget.phraseRules,...originalFormOnsets(options?.locale??"en"),
  deriveUnary({id:"action.independently-positioned-command",input:actionSlots,out:positionedAmount,
   requires:[...completedOrdinaryAmount,isOneOf(slot(actionSlots,"directiveMode"),"plain","direction"),is(slot(actionSlots,"guard"),"none"),is(slot(actionSlots,"selectedIndication"),false),is(slot(actionSlots,"selectedGuard"),false),is(slot(actionSlots,"position"),true)],
   assign:{},selectedInputs:"left",realize:(_f,a)=>publishActionMember(a.value)}),
  deriveUnary({id:"coordinate.independent-visit-operand",input:positionedAmount,out:operand,
   assign:{allMeasured:literal(true),next:literal("position")},selectedInputs:"left",realize:(_f,m)=>base(selectedMember(m))}),
  deriveUnary({id:"coordinate.resolved-lateral-group",input:lateralGroup,out:joined,fromRegion:region.prefix,assign:{needsChoice:literal(false),allMeasured:literal(true),next:literal("none")},selectedInputs:"left",realize:(_f,l)=>l.value}),
  deriveUnary({id:"coordinate.original-nominal-form",input:completedFormDonor,out:operand,fromRegion:beforeForm,
   assign:{allMeasured:literal(true),next:literal("form")},selectedInputs:"left",realize:(_f,m)=>({expr:selectedMember(m),unitDonor:m.value})}),
  deriveUnary({id:"coordinate.original-dosage-form",input:actionSlots,out:operand,fromRegion:beforeForm,
   requires:suppliesOriginalDoseForm,
   assign:{allMeasured:literal(true),next:literal("form")},selectedInputs:"left",realize:(_f,a)=>{const m=publishActionMember(a.value);return {expr:selectedMember({value:m,start:a.start,end:a.end}),unitDonor:m};}}),
  deriveUnary({id:"coordinate.measured-operand",input:positiveMeasuredTerm,out:operand,assign:{allMeasured:literal(true),next:literal("none")},selectedInputs:"left",realize:(_f,m)=>base(m.value)}),
  deriveUnary({id:"coordinate.care-operand",input:positiveCareMember,out:operand,assign:{allMeasured:literal(false),next:literal("none")},selectedInputs:"left",realize:(_f,m)=>base(selectedMember(m))}),
  deriveUnary({id:"coordinate.closed-operand",input:joined,out:operand,fromRegion:region.exact,requires:[is(slot(joined,"needsChoice"),false)],assign:{allMeasured:carryRole,next:literal("none")},selectedInputs:"left",realize:(_f,g)=>({expr:{sealed:g.value.expr}})}),
  deriveUnary({id:"coordinate.start",input:operand,out:opened,...scope,assign:{needsChoice:literal(false),allMeasured:carryRole,next:available},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"coordinate.stated-choice",left:heading,right:operand,out:opened,...scope,assign:{needsChoice:literal(true),allMeasured:fromRight("allMeasured"),next:fromRight("next")},selectedInputs:"right",realize:(_f,_h,p)=>p.value}),
  deriveUnary({id:"coordinate.extend",input:joined,out:opened,...scope,assign:{needsChoice:inherited,allMeasured:carryRole,next:available},selectedInputs:"left",realize:transport}),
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
   assign:{needsChoice:inherited,allMeasured:carryRole,next:fromRight("next")},selectedInputs:"both",realize:groupMeaning}),
  // Juxtaposition is licensed by two positive, independently positioned
  // quantities, not by punctuation or an invented zero-width lexical item.
  deriveUnary({id:"coordinate.positioned-prefix",input:opened,out:positionedPrefix,...ongoing,
   requires:[is(slot(opened,"allMeasured"),true),is(slot(opened,"next"),"position")],assign:{needsChoice:inherited},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveBinary({id:"coordinate.adjacent-positioned-amount",left:positionedPrefix,right:positionedAmount,out:joined,...scope,withoutEnclosureSeam:physicalEnclosures,
   assign:{needsChoice:inherited,allMeasured:literal(true),next:literal("position")},selectedInputs:"both",realize:(_f,l,r)=>{
    const m=r.value,k=m.sourceRange.start;
    return coordinateOperands(l.value,{kind:"and",implicit:true,sourceRange:{start:k,end:k},key:m.key},base(selectedMember(r)));
   }}),
  // The ordinary coordination operator supplies its authentic source edge.
  // The numerically stated right visit inherits only the left governing
  // Method/Route and discrete form, never its dose, schedule or indication.
  deriveUnary({id:"coordinate.continuing-original-form",input:opened,out:continuingForm,...ongoing,requires:[is(slot(opened,"next"),"form")],
   assign:{needsChoice:inherited,allMeasured:carryRole},selectedInputs:"left",realize:(_f,l)=>l.value}),
  ...(["and","or"] as const).map(op=>deriveBinary({id:"coordinate.resolve-dose-form"+(op==="or"?"/or":""),left:continuingForm,right:requiresDoseForm,out:joined,...scope,
   rightRequires:[is(slot(requiresDoseForm,"connection"),op)],leftRequires:op==="and"?[is(slot(continuingForm,"allMeasured"),true)]:[],
   assign:{needsChoice:op==="and"?inherited:literal(false),allMeasured:carryRole,next:literal("form")},selectedInputs:"both",realize:(_f,l,r)=>{
    const left=l.value,unitDonor=left.unitDonor!,n=r.value,origin=n.ellipsis!,m=resolveNominalForm(n,unitDonor);
    return {...coordinateOperands(left,origin.marker,base(selectedMember({value:m,start:origin.start,end:r.end}))),unitDonor};
   }})),
  // A sequencer selects the same explicitly numbered, timed noun, but
  // opens a new stage. A closed prior list has no unique original form.
  // This inter-stage ellipsis needs a single original donor. A closed group
  // cannot offer next=form. Charge the prior open phase once per original
  // source split, not once for every possible inner left constituent.
  deriveUnary({id:"phase.single-form-predecessor",input:operand,out:precedingPhaseForm,fromRegion:clinicalSourceRegion.prefix,
   requires:[is(slot(operand,"next"),"form")],assign:{},selectedInputs:"left",realize:(_f,l)=>l.value}),
  deriveBinary({id:"phase.resolve-original-form",left:precedingPhaseForm,right:requiresDoseForm,out:positiveLocalTerm,fromRegion:clinicalSourceRegion.through,
   rightRequires:[is(slot(requiresDoseForm,"connection"),"then")],
   assign:{tail:literal("single")},selectedInputs:"both",realize:(_f,l,r)=>{
    const n=r.value,origin=n.ellipsis!,m=resolveNominalForm(n,l.value.unitDonor!);
    return selectedStep(materialize(l.value),selectedMember({value:m,start:origin.start,end:r.end}),origin.marker);
   }}),
  // Nondispensing care is a licensed positive alternative, not a missing
  // drug amount. An additive medication list cannot promote it or donate a dose.
  deriveBinary({id:"coordinate.care-alternative-recipient",left:marked,right:operand,out:joined,...scope,leftRequires:[is(slot(marked,"alternative"),true)],rightRequires:[is(slot(operand,"allMeasured"),false)],
   assign:{needsChoice:inherited,allMeasured:literal(false),next:literal("none")},selectedInputs:"both",realize:groupMeaning}),
  deriveUnary({id:"coordinate.discharge",input:joined,out:positiveLocalTerm,...scope,requires:[is(slot(joined,"needsChoice"),false),is(slot(joined,"allMeasured"),true)],assign:{tail:literal("group")},selectedInputs:"left",realize:(_f,g)=>shareFinalCourse(g.value,materialize(g.value))}),
  deriveUnary({id:"coordinate.discharge-care-choice",input:joined,out:completeCourse,...scope,requires:[is(slot(joined,"needsChoice"),false),is(slot(joined,"allMeasured"),false)],assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,g)=>materialize(g.value)})
 ]};}
export const certifiedCoordinationGrammar=localizedFamily(installedCoordination,{byLocale:true,catalogKeys:["i18n","siteCodeMap"],using:installedCoordination});
