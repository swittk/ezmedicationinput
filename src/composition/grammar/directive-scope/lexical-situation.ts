import type {GrammarFamily} from "../../family";
import type {Port} from "../../kernel";
import {is,isOneOf} from "../../kernel";
import {boundedPort,declaredLexical,deriveUnary,deriveBinary,fromLeft,lexRead,slot,lexicalVocabulary,tokenText,literal,oneOf} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole as Role,AdviceRelation,type AdviceArgument,type ParseOptions,type MedicationInstructionConceptDefinition} from "../../../types";
import type {Source} from "../action/terms";
import {localGuard} from "./scope-attachment";
import {guardPort,type Lead,type LeadFacet} from "./condition";
import {argumentFromConceptDefinition,originalInstructionConceptForms} from "../../../instruction-concept-terminology";
import {resolveSymptomDefinition} from "../../../symptom-terminology";
import {findingLayout} from "../finding";
import {unassessedState} from "../finding/finite-state";
import {indicationOperator} from "../indication";
/** Select a genuine lexical situation, preserving its registered domain.
 * Needed licenses the ordinary indication valence; an advice-context
 * reference is not an assessable diagnosis or a medication requirement. */
export function lexicalSituations(lead:Port<LeadFacet,Lead>,o?:ParseOptions):GrammarFamily{
 type Use="needed"|"advice-context"|"reported"|"medication-occurrence";
 const rows:{surface:string;tokens:string[];use:Use;definition:MedicationInstructionConceptDefinition}[]=[];
 for(const {surface,definition} of originalInstructionConceptForms(o)){
   if(definition.role!==Role.Condition||resolveSymptomDefinition(surface,o?.prnReasonMap,o?.symptomMap))continue;
   // A declared condition remains an original typed noun even when it has no
   // assessable patient state. Its spelling is not an unclassified drug name.
   const use:Use=definition.conditionDomain??(
     definition.code==="needed"?"needed":"reported");
   const tokens=lexVocabulary(surface,{locale:o?.locale}).map(t=>t.lower);if(tokens.length)rows.push({surface,tokens,use,definition});
 }
 const t=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.tokens,tokenText<Token>("lower"));
 type Situation={source:Source;argument:AdviceArgument};
 const situation=boundedPort<{source:object;use:Use},Situation>("directive-scope.lexical-situation",{source:findingLayout.source,use:oneOf("needed","advice-context","reported","medication-occurrence")},declaredLexical<typeof t,{source:object;use:Use},Source,Situation>(t,{source:lexRead("source"),use:lexRead("row","use")},
   {realize:({source,match})=>({source,argument:{...argumentFromConceptDefinition(match.row.definition,source.text),span:source.range}})},{source:"occurrence",
   spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
 return {lexicalPorts:[situation],phraseRules:[
  deriveUnary({id:"finding.original-unassessed-situation",input:situation,out:unassessedState,requires:[isOneOf(slot(situation,"use"),"reported","medication-occurrence")],
    assign:{},selectedInputs:"left",realize:(_f,n)=>n.value.source.range}),
  deriveBinary({id:"indication.condition-selects-needed",left:lead,right:situation,out:indicationOperator,rightRequires:[is(slot(situation,"use"),"needed")],
   leftRequires:[is(slot(lead,"relation"),AdviceRelation.If),is(slot(lead,"restrictive"),false)],
   assign:{kind:literal("plain"),standalone:literal(true),conditional:literal(false),finite:literal(false)},selectedInputs:"both",
   realize:(_f,l,r)=>({kind:"plain" as const,standalone:true,conditional:false,finite:false,range:{start:l.value.range.start,end:r.value.source.range.end}})}) ,
  deriveBinary({id:"directive-scope.contextual-situation",left:lead,right:situation,out:localGuard,rightRequires:[isOneOf(slot(situation,"use"),"advice-context","reported")],
   assign:{clinical:literal(false)},selectedInputs:"both",realize:(_f,l,r)=>({relation:l.value.relation,text:r.value.source.text,
    sourceStart:l.value.range.start,sourceEnd:r.value.source.range.end,predicate:r.value.argument,...(l.value.restrictive?{restrictive:true as const}:{})})}),
  ...([["unless",is(slot(lead,"relation"),AdviceRelation.Unless)],["only-if",is(slot(lead,"restrictive"),true)]] as const).map(([id,test])=>deriveBinary({
   id:"directive-scope.restricted-need/"+id,left:lead,right:situation,out:guardPort,leftRequires:[test],rightRequires:[is(slot(situation,"use"),"needed")],assign:{relation:fromLeft("relation"),known:literal(true)},
   selectedInputs:"both",realize:(_f,l,r)=>({relation:l.value.relation,text:r.value.source.text,sourceStart:l.value.range.start,
    sourceEnd:r.value.source.range.end,predicate:r.value.argument,clinicalCondition:{kind:"state" as const,name:"needed",expected:true,text:r.value.source.text},
    ...(l.value.restrictive?{restrictive:true as const}:{})})}))]
 };
}
