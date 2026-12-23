import type {GrammarFamily} from "../../family";
import type {sourceOccurrence} from "../../original-source";
import {is} from "../../kernel";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromRight,lexRead,lexicalVocabulary,literal,oneOf,slot,tokenText} from "../../bounded";
import type {LexToken} from "../../../lexer/token-types";
import {AS_NEEDED_LEAD_PHRASES,PRN_LEADS,SYMPTOM_ONSET_PREFIX_PATTERNS} from "../../../hpsg/lexical-classes";
import {resolveActionRelationSurface,relationHasGrammarFeature} from "../../../relation-terminology";
import {clinicalFindingPort,type Finding} from "../finding";
import {actionSlots} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import type {Indication} from "./meaning";
import type {TextRange} from "../../../types";
type Physical=ReturnType<typeof sourceOccurrence>;
type Mark={kind:"plain"|"onset";standalone:boolean;conditional:boolean;range:TextRange};
const markKind=oneOf("plain","onset"),flag=oneOf(false,true),wordFields=tokenText<LexToken>("canonical","lower");
const heads:{words:readonly string[];kind:Mark["kind"];standalone:boolean;conditional:boolean}[]=[];
function head(words:readonly string[],kind:Mark["kind"],standalone=false){
 const conditional=relationHasGrammarFeature(resolveActionRelationSurface(words[0]),"conditionalTail");
 heads.push({words,kind,standalone,conditional});
}
for(const w of PRN_LEADS)head([w],"plain",true);
for(const phrase of AS_NEEDED_LEAD_PHRASES){const parts=phrase.split(" ");head(parts,"plain",parts[parts.length-1]==="needed");}
for(const parts of SYMPTOM_ONSET_PREFIX_PATTERNS)head(parts,"onset");
const table=lexicalVocabulary<typeof heads[number],LexToken>(heads,r=>r.words,wordFields);
const marker=boundedPort<Pick<Mark,"kind"|"standalone"|"conditional">,Mark>("indication.licensing-head",{kind:markKind,standalone:flag,conditional:flag},
 declaredLexical<typeof table,Pick<Mark,"kind"|"standalone"|"conditional">,Physical,Mark>(table,
  {kind:lexRead("row","kind"),standalone:lexRead("row","standalone"),conditional:lexRead("row","conditional")},
  {realize:({match,source})=>({...match.row,range:source.range})},{source:"occurrence"}));
const forTable=lexicalVocabulary<string,LexToken>(["for"],w=>[w],wordFields);
const forMarker=boundedPort<{},Physical>("indication.for",{ },declaredLexical(forTable,{},lexRead("source"),{source:"occurrence"}));
const reason=boundedPort<{},Finding>("indication.symptom",{});
const completed=boundedPort<{},Indication>("indication.licensed",{});
const neutral=deriveUnary({id:"indication.nominal",selectedInputs:"left",input:clinicalFindingPort,out:reason,assign:{},realize:(_f,n)=>n.value});
const governed=deriveBinary({id:"indication.for-nominal",selectedInputs:"right",left:forMarker,right:clinicalFindingPort,out:reason,assign:{},realize:(_f,l,r)=>r.value});
const phrase=deriveBinary({id:"indication.governed-reason",selectedInputs:"both",left:marker,right:reason,out:completed,assign:{},
 realize:(_f,m,r)=>({range:{start:m.value.range.start,end:r.value.range.end},finding:r.value,
   ...(m.value.kind==="onset"?{phase:"onset" as const}:{}),...(m.value.conditional?{conditional:true as const}:{})})});
const unsigned=is(slot(actionSlots,"use"),"medication"),open=is(slot(actionSlots,"selectedIndication"),false);
const local=[
 deriveBinary({id:"indication.postposed",selectedInputs:"both",left:actionSlots,right:completed,out:actionSlots,leftRequires:[unsigned,open],
   assign:{...forwardSlots(),selectedIndication:literal(true)},realize:(_f,a,r)=>({...a.value,indication:r.value})}),
 deriveBinary({id:"indication.fronted",selectedInputs:"both",left:completed,right:actionSlots,out:actionSlots,rightRequires:[unsigned,open],
   assign:{...forwardSlots(fromRight),selectedIndication:literal(true)},realize:(_f,r,a)=>({...a.value,indication:r.value})})
];
export const indicationGrammar:GrammarFamily={lexicalPorts:[marker,forMarker],phraseRules:[
 neutral,governed,phrase,...local,
 deriveUnary({id:"indication.unqualified-need",selectedInputs:"left",input:marker,out:completed,requires:[is(slot(marker,"standalone"),true)],
  assign:{},realize:(_f,m)=>({range:m.value.range})})
]};
