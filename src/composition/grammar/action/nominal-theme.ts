import {pharmaceuticalForm,productFormKinds,type ProductFormKind} from "../material/operand";
import {presentationGrammar,presentationNP} from "../nominal/presentation";
import {referenceable,qualifiedReference} from "../nominal/reference";
import {objectProductRole,independentObject,governedObjectRole,type ObjectProductRole} from "../preparation/object-role";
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
import {actionSlots,openActionSlots} from "./certified-ports";
import {discharge} from "./discharge";
import {forwardSlots} from "./slot-projection";
// An unclassified name can be the object of a medication verb, but cannot
// decide that an otherwise ambiguous verb itself means "administer".
type ProductEvidence={declaredProduct:boolean;form:ProductFormKind};
const evidence={declaredProduct:oneOf(false,true),form:productFormKinds};
const bareStatedProduct=boundedPort<ProductEvidence,LocalNominal>("nominal.bare-stated-product",evidence);
const namedProduct=boundedPort<ProductEvidence,LocalNominal>("nominal.named-product",evidence);
type ProductOperand=ObjectProductRole&ProductEvidence&{medicationTheme:"stated"|"anaphoric"};
export const selectedProduct=boundedPort<ProductOperand,LocalNominal>("action.selected-drug-nominal",{
 medicationTheme:oneOf("stated","anaphoric"),...evidence,...objectProductRole});
const roles=oneOf("product","anaphor","medication-dose","named-product","infusate");
type MedicationNoun=LocalNominal&{readonly definition:MedicationInstructionConceptDefinition};
type Facet={concept:"product"|"anaphor"|"medication-dose"|"named-product"|"infusate"};
export const medicationNominal=boundedPort<Facet,MedicationNoun>("action.product-noun-phrase",{concept:roles});
const modifiers=[...MEDICATION_OBJECT_MODIFIERS].map(s=>({words:lexVocabulary(s).map(t=>t.lower)}));
const mt=lexicalVocabulary<typeof modifiers[number],Token>(modifiers,r=>r.words,tokenText<Token>("lower"));
const sameDrug=boundedPort<{},Source>("nominal.original-medication-anaphor",{},declaredLexical(mt,{},lexRead("source"),{source:"occurrence"}));
function unclassifiedTheme(source:Source):LocalNominal{
 return {source,argument:{role:R.Theme,text:source.text,normalized:source.text,
  i18n:source.sourceLocale?{[source.sourceLocale]:source.text}:undefined,
  components:[{role:"head",text:source.text}],span:source.range}};
}
/** A selected original drug noun is a Theme, not an Amount, an unrelated
 * patient's treatment, or grounds for turning a preparation into a dose. */
export function medicationTheme(options?:ParseOptions){
 const rows:{surface:string;words:string[];definition:MedicationInstructionConceptDefinition;kind:Facet["concept"];reference?:Readonly<Record<string,string>>}[]=[],declared=new Set<string>();
 function add(surface:string,definition:MedicationInstructionConceptDefinition,kind:Facet["concept"],reference?:Readonly<Record<string,string>>){
  const words=lexVocabulary(surface).map(t=>t.lower);if(words.length)rows.push({surface,definition,kind,words,reference});}
 for(const {surface,definition} of originalInstructionConceptForms(options)){
  declared.add(surface);
  if(definition.infusionMaterial&&definition.role===R.Substance)add(surface,definition,"infusate");
  else if(definition.role===R.Theme)add(surface,definition,definition.code==="product"?"product":"named-product");
  else if(definition.role===R.Object&&definition.code==="medication-dose")add(surface,definition,"medication-dose");
 }
 // These are the original locale's declared medication referents, not every
 // unresolved noun or each preceding substance. An explicit terminology
 // override still owns its spelling.
 const generic=getMedicationInstructionConcept("product")!;
 for(const [surface,reference] of getAdviceLocaleAdapter(options?.locale??"en").medicationConditions?.medicationTargetReferences??[])
  if(!declared.has(surface))add(surface,generic,"anaphor",reference);
 const table=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
 const noun=boundedPort<Facet,MedicationNoun>("action.original-product-noun",{concept:roles},declaredLexical<typeof table,Facet,Source,MedicationNoun>(table,{concept:lexRead("row","kind")},
  {realize:({match,source})=>({source,definition:match.row.definition,argument:{...argumentFromConceptDefinition(match.row.definition,source.text),...(match.row.reference?{i18n:match.row.reference}:{}),span:source.range}})},
  {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
 const forms=presentationGrammar(options);
 return {lexicalPorts:[noun,sameDrug,...forms.lexicalPorts],phraseRules:[...forms.phraseRules,
  deriveUnary({id:"nominal.stated-drug-form/"+presentationNP.id,input:presentationNP,out:selectedProduct,assign:{form:literal("named"),medicationTheme:literal("stated"),declaredProduct:literal(true),...independentObject},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"nominal.referenced-liquid-product",input:qualifiedReference,out:selectedProduct,requires:[is(slot(qualifiedReference,"kind"),"liquid-product")],assign:{form:literal("liquid"),medicationTheme:literal("stated"),declaredProduct:literal(false),...independentObject},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"nominal.referenced-product",input:qualifiedReference,out:selectedProduct,requires:[isOneOf(slot(qualifiedReference,"kind"),"product","presentation")],assign:{form:literal("named"),medicationTheme:literal("stated"),declaredProduct:literal(false),...independentObject},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"nominal.stated-independent-product",input:namedProduct,out:selectedProduct,assign:{form:fromLeft("form"),medicationTheme:literal("stated"),declaredProduct:fromLeft("declaredProduct"),...independentObject},selectedInputs:"left",realize:(_f,n)=>n.value}),
  ...[false,true].map(fluid=>deriveUnary({id:fluid?"nominal.referenceable-liquid-product":"nominal.referenceable-product-name",input:namedProduct,out:referenceable,
   requires:[fluid?is(slot(namedProduct,"form"),"liquid"):isOneOf(slot(namedProduct,"form"),"named","general")],assign:{kind:literal(fluid?"liquid-product":"product")},selectedInputs:"left",realize:(_f,n)=>n.value})) ,
  deriveUnary({id:"action.bare-product-nominal",input:noun,out:medicationNominal,assign:{concept:fromLeft("concept")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"action.determined-product-nominal",left:nominalDeterminer,right:noun,out:medicationNominal,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{concept:fromRight("concept")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
  deriveBinary({id:"action.medication-referent-modifier",left:sameDrug,right:noun,out:medicationNominal,assign:{concept:fromRight("concept")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
  // Source properties of this nominal, not three different verb receivers:
  // a stated medicine, an antecedent-dependent reference, or a separate name.
  ...([["product","stated","receive","nominal.explicit-medication-product"],
       ["anaphor","anaphoric","receive","nominal.anaphoric-medication-product"]] as const).map(([kind,theme,product,id])=>
   deriveUnary({id,input:medicationNominal,out:selectedProduct,requires:[is(slot(medicationNominal,"concept"),kind)],
    assign:{form:literal("named"),medicationTheme:literal(theme),declaredProduct:literal(kind==="product"),productSlot:literal(product)},selectedInputs:"left",realize:(_f,n)=>n.value})),
  deriveUnary({id:"nominal.registered-medication-theme",input:medicationNominal,out:namedProduct,requires:[is(slot(medicationNominal,"concept"),"named-product")],assign:{form:literal("named"),declaredProduct:literal(true)},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"nominal.pharmaceutical-product",input:pharmaceuticalForm,out:bareStatedProduct,assign:{form:fromLeft("form"),declaredProduct:literal(true)},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"nominal.unclassified-product-wording",input:unclassifiedWords,out:bareStatedProduct,
   assign:{form:literal("named"),declaredProduct:literal(false)},selectedInputs:"left",
   realize:(_f,n)=>unclassifiedTheme(n.value)}),
  deriveUnary({id:"nominal.stated-product-name",input:bareStatedProduct,out:namedProduct,assign:{form:fromLeft("form"),declaredProduct:fromLeft("declaredProduct")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"nominal.determined-stated-product",left:nominalDeterminer,right:bareStatedProduct,out:selectedProduct,
   leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{form:fromRight("form"),medicationTheme:literal("stated"),declaredProduct:fromRight("declaredProduct"),...independentObject},selectedInputs:"both",
   realize:(_f,d,n)=>determined(d.value,n.value)}),
  // An oral dietary fluid is not intrinsically a drug. Only a flow head may
  // select this substance as an infusate and the separately stated rate is
  // still necessary before a dependent flow verb can be published.
  deriveBinary({id:"action.govern-infusion-material",left:actionSlots,right:medicationNominal,out:openActionSlots,
   leftRequires:[is(slot(actionSlots,"durationValence"),"flow"),is(slot(actionSlots,"medicationTheme"),"empty"),is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"selectedTime"),false)],
   rightRequires:[is(slot(medicationNominal,"concept"),"infusate")],assign:{...forwardSlots(),...independentObject,medicationTheme:literal("stated")},
   selectedInputs:"both",realize:(_f,h,n)=>discharge({action:h.value},n.value,R.Theme).action}),
  // The same selected Theme fills this actual head. Only a true receiving
  // head plus an eligible generic/anaphoric object leaves a transfer open.
  ...[false,true].map(fluid=>deriveBinary({id:fluid?"action.govern-liquid-medication-theme":"action.govern-medication-theme",left:actionSlots,right:selectedProduct,out:openActionSlots,
   leftRequires:[isOneOf(slot(actionSlots,"use"),"medication","flow-dependent"),is(slot(actionSlots,"method"),true),is(slot(actionSlots,"medicationTheme"),"empty"),is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"selectedTime"),false)],
   rightRequires:[fluid?is(slot(selectedProduct,"form"),"liquid"):isOneOf(slot(selectedProduct,"form"),"named","general")],excludes:{left:{use:"flow-dependent"},right:{declaredProduct:false}},
   assign:{...forwardSlots(),...governedObjectRole,medicationTheme:fluid?literal("liquid"):fromRight("medicationTheme")},
   selectedInputs:"both",realize:(_f,h,n)=>discharge({action:h.value},n.value,n.value.argument.role).action}))]};
}
