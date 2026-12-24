import {localizedFamily} from "../../family";
import {distributionForms} from "./observation-period";
import {observationGrammar} from "./observation";
import {completedIndication as completed,beforeIndication as beforeAction,markedIndication as markedFinding,reasonOperand as reason,nominalFinding,measuredConditional} from "./observation-ports";
import {punctuationPort} from "../program/terminal";
import {adjustmentBasis,adjustIndication} from "./adjustment";
import {requiresComplement} from "../../kernel";
import {onsetSources,pairedOnset} from "./onset";
import {coordinatedReasons} from "./coordination";
import type {GrammarFamily} from "../../family";
import type {sourceOccurrence} from "../../original-source";
import {is,type Port} from "../../kernel";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromRight,lexRead,lexicalVocabulary,literal,oneOf,slot,tokenText} from "../../bounded";
import type {LexToken} from "../../../lexer/token-types";
import {AS_NEEDED_LEAD_PHRASES,EMBEDDED_VERBAL_NEED,PRN_LEADS,SYMPTOM_ONSET_PREFIX_PATTERNS} from "../../../hpsg/lexical-classes";
import {resolveActionRelationSurface,relationHasGrammarFeature} from "../../../relation-terminology";
import {clinicalFindingPort,predicatedFinding,type Finding} from "../finding";
import {actionSlots} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import type {Indication} from "./meaning";
import type {TextRange} from "../../../types";
type Physical=ReturnType<typeof sourceOccurrence>;
export type IndicationLead={kind:"plain"|"onset";standalone:boolean;conditional:boolean;finite:boolean;range:TextRange};
const markKind=oneOf("plain","onset"),flag=oneOf(false,true),wordFields=tokenText<LexToken>("canonical","lower");
const heads:{words:readonly string[];kind:IndicationLead["kind"];standalone:boolean;conditional:boolean;finite:boolean}[]=[];
function head(words:readonly string[],kind:IndicationLead["kind"],standalone=false){
 const conditional=relationHasGrammarFeature(resolveActionRelationSurface(words[0]),"conditionalTail");
 const finite=relationHasGrammarFeature(resolveActionRelationSurface(words[words.length-1]),"conditionalTail");
 heads.push({words,kind,standalone,conditional,finite});
}
for(const w of PRN_LEADS)head([w],"plain",true);
for(const phrase of AS_NEEDED_LEAD_PHRASES){const parts=phrase.split(" ");head(parts,"plain",parts[parts.length-1]==="needed");}
for(const parts of SYMPTOM_ONSET_PREFIX_PATTERNS)head(parts,"onset");
const table=lexicalVocabulary<typeof heads[number],LexToken>(heads,r=>r.words,wordFields);
export const indicationLeadLayout={kind:markKind,standalone:flag,conditional:flag,finite:flag};
export const indicationOperator=boundedPort<Pick<IndicationLead,"kind"|"standalone"|"conditional"|"finite">,IndicationLead>("indication.licensing-head",indicationLeadLayout,
 declaredLexical<typeof table,Pick<IndicationLead,"kind"|"standalone"|"conditional"|"finite">,Physical,IndicationLead>(table,
  {kind:lexRead("row","kind"),standalone:lexRead("row","standalone"),conditional:lexRead("row","conditional"),finite:lexRead("row","finite")},
  {realize:({match,source})=>({...match.row,range:source.range})},{source:"occurrence"}));
const marker=indicationOperator;
const forTable=lexicalVocabulary<string,LexToken>(["for"],w=>[w],wordFields);
const forMarker=boundedPort<{},Physical>("indication.for",{ },declaredLexical(forTable,{},lexRead("source"),{source:"occurrence"}));
requiresComplement(marker);requiresComplement(forMarker);requiresComplement(adjustmentBasis);

export {completed as completedIndication};
const neutral=deriveUnary({id:"indication.nominal",selectedInputs:"left",input:clinicalFindingPort,out:nominalFinding,assign:{},realize:(_f,n)=>n.value});
const bare=deriveUnary({id:"indication.unmarked-reason",input:nominalFinding,out:reason,assign:{},selectedInputs:"left",realize:(_f,r)=>r.value});
const governed=deriveBinary({id:"indication.for-nominal",selectedInputs:"right",left:forMarker,right:nominalFinding,out:reason,assign:{},realize:(_f,l,r)=>({...r.value,explicitNominal:true as const})});
const phrase=deriveBinary({id:"indication.governed-reason",selectedInputs:"both",left:marker,right:reason,out:markedFinding,assign:{},
 realize:(_f,m,r)=>({range:{start:m.value.range.start,end:r.value.range.end},finding:r.value,
   ...(m.value.kind==="onset"?{phase:"onset" as const}:{}),...(m.value.conditional?{conditional:true as const}:{})})});
// In an original verbal suffix the same physical temporal conjunction has
// a second reading: its actual affirmative host selects a nominal reason.
// An explicit IF, a fronted condition and a signed warning are not that host.
const verbalTable=lexicalVocabulary<string,LexToken>(Object.keys(EMBEDDED_VERBAL_NEED).map(k=>EMBEDDED_VERBAL_NEED[k as keyof typeof EMBEDDED_VERBAL_NEED]),s=>[s],tokenText<LexToken>("lower"));
const verbalSuffix=boundedPort<{},Physical>("indication.medication-verb-suffix",{},declaredLexical(verbalTable,{},lexRead("source"),{source:"occurrence"}));
const verbalNeed=boundedPort<{},Indication>("indication.verbal-local-need",{});
// WHEN can introduce a present symptom or a genuinely observed threshold,
// not an arbitrary numerical condition, an onset, or an unresolved clause.
// Its argument is the same already-registered finding used in predication.
const verbalSymptom=boundedPort<{},Finding>("indication.verbal-symptom",{});
const verbalOperands=[
 deriveUnary({id:"indication.present-symptom",input:predicatedFinding,out:verbalSymptom,requires:[is(slot(predicatedFinding,"presence"),true)],assign:{},selectedInputs:"left",realize:(_f,v)=>v.value}),
 deriveUnary({id:"indication.nominal-verbal-symptom",input:nominalFinding,out:verbalSymptom,assign:{},selectedInputs:"left",realize:(_f,v)=>v.value})];
// Overt NEED+WHEN/IF also selects the original finite present finding;
// a plain nominal introducer (e.g. FOR) has no predicative complement.
const markedFinite=deriveBinary({id:"indication.licensed-finite-reason",left:marker,right:predicatedFinding,out:markedFinding,
 leftRequires:[is(slot(marker,"finite"),true)],rightRequires:[is(slot(predicatedFinding,"presence"),true)],assign:{},selectedInputs:"both",
 realize:(_f,l,r)=>({range:{start:l.value.range.start,end:r.value.range.end},finding:r.value,...(l.value.conditional?{conditional:true as const}:{})})});
const embedded=deriveBinary({id:"indication.verbal-finding",left:verbalSuffix,right:verbalSymptom,out:verbalNeed,assign:{},selectedInputs:"both",
 realize:(_f,l,r)=>({range:{start:l.value.range.start,end:r.value.range.end},finding:r.value})});
const unsigned=is(slot(actionSlots,"use"),"medication"),open=is(slot(actionSlots,"selectedIndication"),false);
const nondosing=[is(slot(actionSlots,"use"),"none"),is(slot(actionSlots,"guard"),"care"),is(slot(actionSlots,"selectedAmount"),false),open];
function attachRight<I extends object>(p:Port<I,Indication>,id:string,verbal=false,care=false){return deriveBinary({id,left:actionSlots,right:p,out:actionSlots,selectedInputs:"both",
 leftRequires:care?nondosing:[unsigned,open],
 assign:{...forwardSlots(),selectedIndication:literal(true),...(verbal?{negative:literal("none")}:{})},
 realize:(_f,a,r)=>({...a.value,indication:r.value})});}
// A comma may close a preposed modifier; it cannot make an indication
// into an independent order, or shift a terminal-only series to the front.
const frontable=is(slot(completed,"before"),true);
const local=[
 deriveUnary({id:"indication.frontable-operand",input:completed,out:beforeAction,requires:[frontable],assign:{},selectedInputs:"left",realize:(_f,i)=>i.value}),
 deriveBinary({id:"indication.comma-closes-preposed-operand",left:completed,right:punctuationPort,out:beforeAction,
  leftRequires:[frontable],rightRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:{},selectedInputs:"left",realize:(_f,i)=>i.value}),
 attachRight(completed,"indication.postposed"),attachRight(completed,"indication.postposed-care",false,true),attachRight(verbalNeed,"indication.medication-verbal-complement",true),
 ...[false,true].map(care=>deriveBinary({id:care?"indication.fronted-care":"indication.fronted",selectedInputs:"both",left:beforeAction,right:actionSlots,out:actionSlots,rightRequires:care?nondosing:[unsigned,open],
   assign:{...forwardSlots(fromRight),negative:literal("none"),selectedIndication:literal(true)},realize:(_f,r,a)=>({...a.value,indication:r.value})}))
];
const baseIndication:GrammarFamily={lexicalPorts:[...observationGrammar.lexicalPorts,marker,forMarker,verbalSuffix,adjustmentBasis,...onsetSources],phraseRules:[
 ...observationGrammar.phraseRules,
 deriveUnary({id:"indication.condition-supplies-need",input:measuredConditional,out:markedFinding,assign:{},selectedInputs:"left",realize:(_f,c)=>c.value}),
 deriveBinary({id:"indication.need-selects-condition",left:marker,right:measuredConditional,out:markedFinding,leftRequires:[is(slot(marker,"standalone"),true)],assign:{},selectedInputs:"both",
   realize:(_f,m,c)=>({...c.value,range:{start:m.value.range.start,end:c.value.range.end}})}),
 neutral,deriveUnary({id:"indication.graded-finding-nominal",input:predicatedFinding,out:nominalFinding,requires:[is(slot(predicatedFinding,"degree"),true)],assign:{},selectedInputs:"left",realize:(_f,x)=>x.value}),bare,governed,phrase,...verbalOperands,markedFinite,embedded,...adjustIndication(markedFinding),...pairedOnset(markedFinding),...coordinatedReasons(markedFinding,completed),...local,
 deriveUnary({id:"indication.single-reason",input:markedFinding,out:completed,assign:{before:literal(true)},selectedInputs:"left",realize:(_f,m)=>m.value}),
 deriveUnary({id:"indication.unqualified-need",selectedInputs:"left",input:marker,out:completed,requires:[is(slot(marker,"standalone"),true)],
  assign:{before:literal(true)},realize:(_f,m)=>({range:m.value.range})})
]};
function installedIndication(locale:string):GrammarFamily{
 const d=distributionForms(locale);
 return {lexicalPorts:[...baseIndication.lexicalPorts,...d.lexicalPorts],phraseRules:[...baseIndication.phraseRules,...d.phraseRules]};
}
export const indicationGrammar:GrammarFamily=localizedFamily(()=>installedIndication("en"),{catalogKeys:[],byLocale:true,using:opts=>installedIndication(opts.locale??"en")});
