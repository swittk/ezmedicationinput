import {boundedPort,declaredLexical,deriveBinary,lexRead,lexicalVocabulary,literal,slot,tokenText} from "../../bounded";
import {agree,is} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole,type ParseOptions,type MedicationInstructionConceptDefinition} from "../../../types";
import {bareInstructionActionVocabulary} from "../../../instruction-action-terminology";
import {originalInstructionConceptForms,argumentFromConceptDefinition} from "../../../instruction-concept-terminology";
import {openActionSlots,mannerClass} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import type {LocalNominal,Source} from "../action/terms";
import type {GrammarFamily} from "../../family";
import {methodMannerClass,containerManners} from "./valence";
import {selectManner} from "./meaning";
type Row={words:string[];surface:string;definition:MedicationInstructionConceptDefinition;methodManners:string};
export function mannerGrammar(options?:ParseOptions):GrammarFamily{
 // Index each actual configured concept against distinct accepting valences, not
 // a cross product of clinical action occurrences, and never re-read the input.
 const byConcept=new Map<string,Set<string>>(),seen=new Set<string>();
 for(const {definition:d} of bareInstructionActionVocabulary(options)){
  const key=methodMannerClass(d);if(!key||seen.has(key))continue;seen.add(key);
  for(const id of d.methodBoundMannerConcepts??[]){let s=byConcept.get(id);if(!s)byConcept.set(id,s=new Set());s.add(key);}
 }
 const rows:Row[]=[];
 for(const {definition,surface} of originalInstructionConceptForms(options)){
  if(definition.role!==AdviceArgumentRole.Manner||definition.impliedArgument)continue;
  const receivers=byConcept.get(definition.code)??new Set<string>();if(seen.has(containerManners))receivers.add(containerManners);
  for(const key of receivers){const words=lexVocabulary(surface).map(t=>t.lower);if(words.length)rows.push({surface,definition,methodManners:key,words});}
 }
 const t=lexicalVocabulary<Row,Token>(rows,r=>r.words,tokenText<Token>("lower")),p=boundedPort<{methodManners:string},LocalNominal>("manner.original-operand",{methodManners:mannerClass},
  declaredLexical<typeof t,{methodManners:string},Source,LocalNominal>(t,{methodManners:lexRead("row","methodManners")},{realize:({match,source})=>({source,
    argument:{...argumentFromConceptDefinition(match.row.definition,source.text),span:source.range}})},
   {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true}),preference:lexRead("row","definition","code")}));
 return {lexicalPorts:[p],phraseRules:[deriveBinary({id:"action.discharge-method-bound-manner",left:openActionSlots,right:p,out:openActionSlots,
  leftRequires:[is(slot(openActionSlots,"selectedManner"),false)],unify:[agree(slot(openActionSlots,"methodManners"),slot(p,"methodManners"))],
  assign:{...forwardSlots(),selectedManner:literal(true)},selectedInputs:"both",realize:(_f,a,n)=>selectManner(a.value,n.value)})]};
}
