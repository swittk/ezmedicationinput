import type {GrammarFamily} from "../../family";
import type {Port} from "../../kernel";
import {is} from "../../kernel";
import {boundedPort,declaredLexical,deriveBinary,original,fromLeft,fromRight,lexRead,slot,lexicalVocabulary,tokenText,literal} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole as Role,AdviceRelation,type AdviceArgument,type ParseOptions,type MedicationInstructionConceptDefinition} from "../../../types";
import type {Source} from "../action/terms";
import {guardPort,type Lead,type LeadFacet} from "../directive-scope/condition";
import {argumentFromConceptDefinition,originalInstructionConceptForms} from "../../../instruction-concept-terminology";
import {resolveSymptomDefinition} from "../../../symptom-terminology";
import {findingLayout} from "../finding";
import {indicationOperator} from "./index";
/** The IF selects a real Condition concept (Needed), not a disease and
 * not the quantity of a following medication. The resulting ordinary Need
 * takes exactly the same optional reason/recipient as any other Need. */
export function conditionalNeed(lead:Port<LeadFacet,Lead>,o?:ParseOptions):GrammarFamily{
 const rows:{surface:string;tokens:string[];definition:MedicationInstructionConceptDefinition}[]=[];
 for(const {surface,definition} of originalInstructionConceptForms(o)){
   if(definition.role!==Role.Condition||definition.code!=="needed"||resolveSymptomDefinition(surface,o?.prnReasonMap,o?.symptomMap))continue;
   const tokens=lexVocabulary(surface,{locale:o?.locale}).map(t=>t.lower);if(tokens.length)rows.push({surface,tokens,definition});
 }
 const t=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.tokens,tokenText<Token>("lower"));
 type Needed={source:Source;argument:AdviceArgument};
 const need=boundedPort<{source:object},Needed>("indication.original-needed-predicate",{source:findingLayout.source},declaredLexical<typeof t,{source:object},Source,Needed>(t,{source:lexRead("source")},
   {realize:({source,match})=>({source,argument:{...argumentFromConceptDefinition(match.row.definition,source.text),span:source.range}})},{source:"occurrence",
   spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
 return {lexicalPorts:[need],phraseRules:[deriveBinary({id:"indication.condition-selects-needed",left:lead,right:need,out:indicationOperator,
   leftRequires:[is(slot(lead,"relation"),AdviceRelation.If),is(slot(lead,"restrictive"),false)],
   assign:{kind:literal("plain"),standalone:literal(true),conditional:literal(false),finite:literal(false)},selectedInputs:"both",
   realize:(_f,l,r)=>({kind:"plain" as const,standalone:true,conditional:false,finite:false,range:{start:l.value.range.start,end:r.value.source.range.end}})}) ,
  ...([["unless",is(slot(lead,"relation"),AdviceRelation.Unless)],["only-if",is(slot(lead,"restrictive"),true)]] as const).map(([id,test])=>deriveBinary({
   id:"directive-scope.restricted-need/"+id,left:lead,right:need,out:guardPort,leftRequires:[test],assign:{relation:fromLeft("relation"),known:literal(true)},
   selectedInputs:"both",realize:(_f,l,r)=>({relation:l.value.relation,text:r.value.source.text,sourceStart:l.value.range.start,
    sourceEnd:r.value.source.range.end,predicate:r.value.argument,clinicalCondition:{kind:"state" as const,name:"needed",expected:true,text:r.value.source.text},
    ...(l.value.restrictive?{restrictive:true as const}:{})})}))]
 };
}
