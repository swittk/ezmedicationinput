import {determined,nominalDeterminer} from "../nominal/determiner";
import {originalInstructionConceptForms,argumentFromConceptDefinition} from "../../../instruction-concept-terminology";
import {AdviceArgumentRole as R,type MedicationInstructionConceptDefinition,type ParseOptions} from "../../../types";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,literal,lexRead,lexicalVocabulary,slot,tokenText} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {is} from "../../kernel";
import {lexInput} from "../../../lexer/lex";
import type {Token} from "../../../parser-state";
import type {Source,LocalNominal} from "./terms";
import {actionSlots,lexicalMeasuredHead} from "./certified-ports";
import {initialAction} from "./initial";
import {discharge} from "./discharge";
import {freshActionSlots} from "./slot-projection";
const phrase=boundedPort<{},LocalNominal>("action.product-noun-phrase",{});
/** A selected original drug noun is a Theme, not an Amount, an unrelated
 * patient's treatment, or grounds for turning a preparation into a dose. */
export function medicationTheme(options?:ParseOptions){
 const rows:{surface:string;words:string[];definition:MedicationInstructionConceptDefinition}[]=[];
 for(const {surface,definition} of originalInstructionConceptForms(options)){
   if(definition.role!==R.Theme||definition.code!=="product")continue;
   const tokens=lexInput(surface);if(tokens.length)rows.push({surface,definition,words:tokens.map(t=>t.lower)});}
 const table=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
 const noun=boundedPort<{},LocalNominal>("action.original-product-noun",{},declaredLexical<typeof table,{},Source,LocalNominal>(table,{},
  {realize:({match,source})=>({source,argument:{...argumentFromConceptDefinition(match.row.definition,source.text),span:source.range}})},
  {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
 return {lexicalPorts:[noun],phraseRules:[
  deriveUnary({id:"action.bare-product-nominal",input:noun,out:phrase,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"action.determined-product-nominal",left:nominalDeterminer,right:noun,out:phrase,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
  deriveBinary({id:"action.govern-medication-theme",left:lexicalMeasuredHead,right:phrase,out:actionSlots,
   leftRequires:[is(slot(lexicalMeasuredHead,"use"),"medication"),is(slot(lexicalMeasuredHead,"method"),true)],
   assign:{...freshActionSlots(),namedMedication:literal(true)},selectedInputs:"both",realize:(_f,h,n)=>discharge({action:initialAction(h.value)},n.value,R.Theme).action})]};
}
