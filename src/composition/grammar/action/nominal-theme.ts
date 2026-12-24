import {getAdviceLocaleAdapter} from "../../../advice-locale-adapter";
import {unclassifiedWords} from "../nominal/source";
import {determined,nominalDeterminer} from "../nominal/determiner";
import {originalInstructionConceptForms,argumentFromConceptDefinition,getMedicationInstructionConcept} from "../../../instruction-concept-terminology";
import {AdviceArgumentRole as R,type MedicationInstructionConceptDefinition,type ParseOptions} from "../../../types";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,literal,lexRead,lexicalVocabulary,slot,tokenText} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {is,isOneOf} from "../../kernel";
import {MEDICATION_OBJECT_MODIFIERS} from "../../../hpsg/lexical-classes";
import {fromLeft,fromRight,oneOf} from "../../bounded";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import type {Source,LocalNominal} from "./terms";
import {actionSlots} from "./certified-ports";
import {discharge} from "./discharge";
import {forwardSlots} from "./slot-projection";
export const selectedProduct=boundedPort<{},LocalNominal>("action.selected-drug-nominal",{});
const roles=oneOf("product","medication-dose","named-product");
const referentialProduct=boundedPort<{},LocalNominal>("action.referential-product",{}),
 namedProduct=boundedPort<{},LocalNominal>("action.named-product",{});
type MedicationNoun=LocalNominal&{readonly definition:MedicationInstructionConceptDefinition};
type Facet={concept:"product"|"medication-dose"|"named-product"};
export const medicationNominal=boundedPort<Facet,MedicationNoun>("action.product-noun-phrase",{concept:roles});
const modifiers=[...MEDICATION_OBJECT_MODIFIERS].map(s=>({words:lexVocabulary(s).map(t=>t.lower)}));
const mt=lexicalVocabulary<typeof modifiers[number],Token>(modifiers,r=>r.words,tokenText<Token>("lower"));
const sameDrug=boundedPort<{},Source>("nominal.original-medication-anaphor",{},declaredLexical(mt,{},lexRead("source"),{source:"occurrence"}));
/** A selected original drug noun is a Theme, not an Amount, an unrelated
 * patient's treatment, or grounds for turning a preparation into a dose. */
export function medicationTheme(options?:ParseOptions){
 const rows:{surface:string;words:string[];definition:MedicationInstructionConceptDefinition;kind:Facet["concept"];reference?:Readonly<Record<string,string>>}[]=[],declared=new Set<string>();
 function add(surface:string,definition:MedicationInstructionConceptDefinition,kind:Facet["concept"],reference?:Readonly<Record<string,string>>){
  const words=lexVocabulary(surface).map(t=>t.lower);if(words.length)rows.push({surface,definition,kind,words,reference});}
 for(const {surface,definition} of originalInstructionConceptForms(options)){
  declared.add(surface);
  if(definition.role===R.Theme)add(surface,definition,definition.code==="product"?"product":"named-product");
  else if(definition.role===R.Object&&definition.code==="medication-dose")add(surface,definition,"medication-dose");
 }
 // These are the original locale's declared medication referents, not every
 // unresolved noun or each preceding substance. An explicit terminology
 // override still owns its spelling.
 const generic=getMedicationInstructionConcept("product")!;
 for(const [surface,reference] of getAdviceLocaleAdapter(options?.locale??"en").medicationConditions?.medicationTargetReferences??[])
  if(!declared.has(surface))add(surface,generic,"product",reference);
 const table=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
 const noun=boundedPort<Facet,MedicationNoun>("action.original-product-noun",{concept:roles},declaredLexical<typeof table,Facet,Source,MedicationNoun>(table,{concept:lexRead("row","kind")},
  {realize:({match,source})=>({source,definition:match.row.definition,argument:{...argumentFromConceptDefinition(match.row.definition,source.text),...(match.row.reference?{i18n:match.row.reference}:{}),span:source.range}})},
  {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
 return {lexicalPorts:[noun,sameDrug],phraseRules:[
  deriveUnary({id:"action.bare-product-nominal",input:noun,out:medicationNominal,assign:{concept:fromLeft("concept")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"action.determined-product-nominal",left:nominalDeterminer,right:noun,out:medicationNominal,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{concept:fromRight("concept")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
  deriveBinary({id:"action.medication-referent-modifier",left:sameDrug,right:noun,out:medicationNominal,assign:{concept:fromRight("concept")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
  deriveUnary({id:"nominal.explicit-medication-product",input:medicationNominal,out:referentialProduct,requires:[is(slot(medicationNominal,"concept"),"product")],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  // The written medication verb can govern an uncoded product name. The
  // original word span ends before any independently recognized clinical fact.
  deriveUnary({id:"nominal.registered-medication-theme",input:medicationNominal,out:namedProduct,requires:[is(slot(medicationNominal,"concept"),"named-product")],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"nominal.unclassified-product-wording",input:unclassifiedWords,out:namedProduct,assign:{},selectedInputs:"left",
   realize:(_f,n)=>({source:n.value,argument:{role:R.Theme,text:n.value.text,normalized:n.value.text,i18n:n.value.sourceLocale?{[n.value.sourceLocale]:n.value.text}:undefined,components:[{role:"head" as const,text:n.value.text}],span:n.value.range}})}),
  ...[referentialProduct,namedProduct].map(p=>deriveUnary({id:"nominal.product-operand/"+p.id,input:p,out:selectedProduct,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value})),
  // A specifically named medicine already fills its own Theme. It does
  // not take a quantity from an earlier different preparation. A generic
  // product or actual anaphor leaves the intrinsic receiving role intact.
  ...[referentialProduct,namedProduct].map(p=>deriveBinary({id:p===namedProduct?"action.govern-named-medication":"action.govern-medication-theme",left:actionSlots,right:p,out:actionSlots,
   leftRequires:[isOneOf(slot(actionSlots,"use"),"medication","flow-dependent"),is(slot(actionSlots,"method"),true),is(slot(actionSlots,"namedMedication"),false),is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"selectedTime"),false)],
   assign:{...forwardSlots(),...(p===namedProduct?{productSlot:literal("neither")}:{}),namedMedication:literal(true)},selectedInputs:"both",realize:(_f,h,n)=>discharge({action:h.value},n.value,R.Theme).action}))]};
}
