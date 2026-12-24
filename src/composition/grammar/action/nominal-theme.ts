import {unclassifiedWords} from "../nominal/source";
import {determined,nominalDeterminer} from "../nominal/determiner";
import {originalInstructionConceptForms,argumentFromConceptDefinition} from "../../../instruction-concept-terminology";
import {AdviceArgumentRole as R,type MedicationInstructionConceptDefinition,type ParseOptions} from "../../../types";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,literal,lexRead,lexicalVocabulary,slot,tokenText} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {is} from "../../kernel";
import {MEDICATION_OBJECT_MODIFIERS} from "../../../hpsg/lexical-classes";
import {fromLeft,fromRight,oneOf} from "../../bounded";
import {lexInput} from "../../../lexer/lex";
import type {Token} from "../../../parser-state";
import type {Source,LocalNominal} from "./terms";
import {actionSlots,lexicalMeasuredHead} from "./certified-ports";
import {initialAction} from "./initial";
import {discharge} from "./discharge";
import {freshActionSlots} from "./slot-projection";
export const selectedProduct=boundedPort<{},LocalNominal>("action.selected-drug-nominal",{});
const roles=oneOf("product","medication-dose");
type MedicationNoun=LocalNominal&{readonly definition:MedicationInstructionConceptDefinition};
type Facet={concept:"product"|"medication-dose"};
export const medicationNominal=boundedPort<Facet,MedicationNoun>("action.product-noun-phrase",{concept:roles});
const modifiers=[...MEDICATION_OBJECT_MODIFIERS].map(s=>({words:lexInput(s).map(t=>t.lower)}));
const mt=lexicalVocabulary<typeof modifiers[number],Token>(modifiers,r=>r.words,tokenText<Token>("lower"));
const sameDrug=boundedPort<{},Source>("nominal.original-medication-anaphor",{},declaredLexical(mt,{},lexRead("source"),{source:"occurrence"}));
/** A selected original drug noun is a Theme, not an Amount, an unrelated
 * patient's treatment, or grounds for turning a preparation into a dose. */
export function medicationTheme(options?:ParseOptions){
 const rows:{surface:string;words:string[];definition:MedicationInstructionConceptDefinition}[]=[];
 for(const {surface,definition} of originalInstructionConceptForms(options)){
   if(!(definition.role===R.Theme&&definition.code==="product" || definition.role===R.Object&&definition.code==="medication-dose"))continue;
   const tokens=lexInput(surface);if(tokens.length)rows.push({surface,definition,words:tokens.map(t=>t.lower)});}
 const table=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
 const noun=boundedPort<Facet,MedicationNoun>("action.original-product-noun",{concept:roles},declaredLexical<typeof table,Facet,Source,MedicationNoun>(table,{concept:lexRead("row","definition","code")},
  {realize:({match,source})=>({source,definition:match.row.definition,argument:{...argumentFromConceptDefinition(match.row.definition,source.text),span:source.range}})},
  {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
 return {lexicalPorts:[noun,sameDrug],phraseRules:[
  deriveUnary({id:"action.bare-product-nominal",input:noun,out:medicationNominal,assign:{concept:fromLeft("concept")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"action.determined-product-nominal",left:nominalDeterminer,right:noun,out:medicationNominal,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{concept:fromRight("concept")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
  deriveBinary({id:"action.medication-referent-modifier",left:sameDrug,right:noun,out:medicationNominal,assign:{concept:fromRight("concept")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
  deriveUnary({id:"nominal.explicit-medication-product",input:medicationNominal,out:selectedProduct,requires:[is(slot(medicationNominal,"concept"),"product")],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  // The written medication verb can govern an uncoded product name. The
  // original word span ends before any independently recognized clinical fact.
  deriveUnary({id:"nominal.unclassified-product-wording",input:unclassifiedWords,out:selectedProduct,assign:{},selectedInputs:"left",
   realize:(_f,n)=>({source:n.value,argument:{role:R.Theme,text:n.value.text,normalized:n.value.text,i18n:n.value.sourceLocale?{[n.value.sourceLocale]:n.value.text}:undefined,components:[{role:"head" as const,text:n.value.text}],span:n.value.range}})}),
  deriveBinary({id:"action.govern-medication-theme",left:lexicalMeasuredHead,right:selectedProduct,out:actionSlots,
   leftRequires:[is(slot(lexicalMeasuredHead,"use"),"medication"),is(slot(lexicalMeasuredHead,"method"),true)],
   assign:{...freshActionSlots(),namedMedication:literal(true)},selectedInputs:"both",realize:(_f,h,n)=>discharge({action:initialAction(h.value)},n.value,R.Theme).action})]};
}
