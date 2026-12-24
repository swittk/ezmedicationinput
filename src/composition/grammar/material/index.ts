import {supplierKinds} from "../preparation/valence";
import {presentation} from "../nominal/presentation";
import {selectedFormUnit} from "../quantity/unit";
import {isDoseFormPresentationUnit,medicationPresentationUnits} from "../../../unit-lexicon";
import {vesselGrammar} from "../preparation/receptacle";
import {measuredSubstances} from "./measured";
import {op as location} from "../anatomy/locations";
import {independentObject,occupiedOtherObject} from "../preparation/object-role";
import {measuredProducts} from "../quantity/product";
import {adviceSubstanceNominals} from "../../../advice";
import {getMedicationInstructionConcept} from "../../../instruction-concept-terminology";
import {pharmaceuticalForm,substanceOperand} from "./operand";
import {unclassifiedWords} from "../nominal/source";
import {knownProcedureObject,procedureObjectRules} from "../nominal/procedure-object";
import {nominalDeterminer,determined} from "../nominal/determiner";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,lexicalVocabulary,lexRead,literal,oneOf,slot,tokenText} from "../../bounded";
import {isOneOf,is,requiresComplement} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole as R, type AdviceRelation, type MedicationInstructionConceptDefinition,type ParseOptions} from "../../../types";
import {originalInstructionConceptForms,argumentFromConceptDefinition,repeatMedicationReference,isClinicalContact} from "../../../instruction-concept-terminology";
import {getAdviceRelationSurfaceForms,getUniqueAdviceRelationByGrammarFeature,listAdviceRelationDefinitions} from "../../../relation-terminology";
import {actionSlots} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import type {LocalNominal,Source} from "../action/terms";
import {selectMaterial} from "./meaning";
import type {GrammarFamily} from "../../family";

type Kind="dietary"|"other";
const kinds=oneOf("dietary","other"),shape={material:kinds};
type OriginalKind=Kind|"object";
const originalShape={formUnit:selectedFormUnit,operation:oneOf(true,false),contact:oneOf(true,false),nonmedication:oneOf(true,false),container:oneOf(true,false),product:oneOf(true,false),warning:oneOf("implicit","explicit","none"),material:oneOf("dietary","other","object")};
type WarningKind="implicit"|"explicit"|"none";
type Row={formUnit:string|null;operation:boolean;contact:boolean;nonmedication:boolean;container:boolean;product:boolean;warning:WarningKind;surface:string;words:string[];definition:MedicationInstructionConceptDefinition;material:OriginalKind};
type Nominal=LocalNominal&{dietary:boolean};
type Mark={source:Source;relation:AdviceRelation};
const spelling=literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true});
const keys=tokenText<Token>("lower");
function originalNoun(o?:ParseOptions){
 const rows:Row[]=[],seen=new Set<string>();
 const senses=new Set(adviceSubstanceNominals.map(r=>r.conceptId));
 function add(surface:string,definition:MedicationInstructionConceptDefinition){
  if(seen.has(surface))return;seen.add(surface);
  if((definition.role!==R.Substance&&definition.role!==R.Material&&definition.role!==R.Object&&definition.role!==R.Container)||definition.impliedArgument)return;
  const words=lexVocabulary(surface).map(x=>x.lower);if(!words.length)return;
  const object=definition.role===R.Object?argumentFromConceptDefinition(definition,surface):undefined;
  rows.push({formUnit:object&&definition.doseFormUnit&&isDoseFormPresentationUnit(definition.doseFormUnit)?definition.doseFormUnit:null,operation:!!object&&definition.operationalObject===true,contact:!!object&&isClinicalContact(object),nonmedication:!object||!repeatMedicationReference(object),container:definition.role===R.Container,product:definition.role===R.Material&&definition.measuredProductForm===true,surface,words,definition,warning:definition.role!==R.Substance?"none":senses.has(definition.code)?"implicit":"explicit",material:definition.role===R.Object||definition.role===R.Container?"object":definition.dietaryMaterial?"dietary":"other"});
 }
 for(const {surface,definition} of originalInstructionConceptForms(o))add(surface,definition);
 // Short forms such as alc come from the original advice lexicon. A configured
 // spelling (even one of a different role) is never overwritten by this alias.
 for(const row of adviceSubstanceNominals){const d=getMedicationInstructionConcept(row.conceptId);if(d)add(row.surface,d);}
 const t=lexicalVocabulary<Row,Token>(rows,r=>r.words,keys);
 return boundedPort<{formUnit:string|null;material:OriginalKind;warning:WarningKind;product:boolean;container:boolean;nonmedication:boolean;contact:boolean;operation:boolean},Nominal>("material.original-substance",originalShape,
  declaredLexical<typeof t,{formUnit:string|null;material:OriginalKind;warning:WarningKind;product:boolean;container:boolean;nonmedication:boolean;contact:boolean;operation:boolean},Source,Nominal>(t,{formUnit:lexRead("row","formUnit"),operation:lexRead("row","operation"),contact:lexRead("row","contact"),nonmedication:lexRead("row","nonmedication"),container:lexRead("row","container"),product:lexRead("row","product"),warning:lexRead("row","warning"),material:lexRead("row","material")},{realize:({match,source})=>({
   source,argument:{...argumentFromConceptDefinition(match.row.definition,source.text),span:source.range},dietary:match.row.material==="dietary"
  })},{source:"occurrence",spelling,preference:lexRead("row","definition","code")}));
}
const withRelation=getUniqueAdviceRelationByGrammarFeature("accompanimentComplement")!;
const rels:{surface:string;words:string[];relation:AdviceRelation}[]=[];
for(const d of listAdviceRelationDefinitions())if(d.grammar.accompanimentComplement)
 for(const surface of getAdviceRelationSurfaceForms(d.relation)){const words=lexVocabulary(surface).map(x=>x.lower);if(words.length)rels.push({surface,words,relation:d.relation});}
const rt=lexicalVocabulary<typeof rels[number],Token>(rels,r=>r.words,keys);
const governor=boundedPort<{},Mark>("material.accompaniment-governor",{},declaredLexical<typeof rt,{},Source,Mark>(rt,{},
 {realize:({match,source})=>({source,relation:match.row.relation})},{source:"occurrence",spelling,score:-1}));
// An original lexical event (e.g. with meals) is more specific than a freely
// composed accompaniment of the same words. Neither reading invents a time.
requiresComplement(governor);
const governed=boundedPort<{material:Kind},Nominal>("material.governed-substance",shape);
const medium=boundedPort<{material:Kind},Nominal>("material.located-substance",shape);
function govern(h:Source,relation:AdviceRelation,n:Nominal):Nominal{
 const s=n.source,range={start:h.range.start,end:s.range.end};
 return {...n,governor:h,source:{...s,first:h.first,range,text:s.input.slice(range.start,range.end)},argument:{...n.argument,relation}};
}
const unfilled=is(slot(actionSlots,"selectedMaterial"),false);
const both=[unfilled,isOneOf(slot(actionSlots,"material"),"governed","direct-or-governed")];
export function materialGrammar(o?:ParseOptions):GrammarFamily{
 const vessels=vesselGrammar(o),products=measuredProducts(o),base=originalNoun(o),noun=boundedPort<{material:Kind},Nominal>("material.noun-phrase",shape),assignment={...forwardSlots(),material:fromRight("material"),selectedMaterial:literal(true)};
 const measured=measuredSubstances(noun,shape);
 return {lexicalPorts:[base,governor,unclassifiedWords,...vessels.lexicalPorts,...products.lexicalPorts],phraseRules:[
  ...procedureObjectRules,...vessels.phraseRules,...products.phraseRules,...measured.rules,
  deriveUnary({id:"nominal.original-coded-presentation",input:base,out:presentation,requires:[isOneOf(slot(base,"formUnit"),...medicationPresentationUnits)],assign:{unit:fromLeft("formUnit")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"material.original-product-form",input:base,out:pharmaceuticalForm,requires:[is(slot(base,"product"),true)],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"material.original-warning-substance",input:base,out:substanceOperand,requires:[isOneOf(slot(base,"warning"),"implicit","explicit")],
   assign:{warning:fromLeft("warning")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"nominal.select-original-object",input:base,out:knownProcedureObject,requires:[is(slot(base,"material"),"object")],assign:{operation:fromLeft("operation"),contact:fromLeft("contact"),containerEligible:fromLeft("container"),nonmedication:fromLeft("nonmedication")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"material.bare-noun",input:base,out:noun,requires:[isOneOf(slot(base,"material"),"dietary","other")],assign:{material:fromLeft("material")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"material.determined-noun",left:nominalDeterminer,right:base,out:noun,rightRequires:[isOneOf(slot(base,"material"),"dietary","other")],leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{material:fromRight("material")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
  deriveBinary({id:"material.govern-substance",left:governor,right:noun,out:governed,assign:{material:fromRight("material")},selectedInputs:"both",
   realize:(_f,g,n)=>govern(g.value.source,g.value.relation,n.value)}),
  // An unclassified original noun may name a vehicle, but only an actual
  // preparer can select this governed operand. It is never itself a drug.
  deriveBinary({id:"material.literal-preparation-vehicle",left:governor,right:unclassifiedWords,out:medium,assign:{material:literal("other")},selectedInputs:"both",
   realize:(_f,g,n)=>{const source=n.value;return govern(g.value.source,g.value.relation,{source,dietary:false,argument:{role:R.Substance,text:source.text,normalized:source.text,span:source.range}});}}),
  deriveBinary({id:"material.measured-medium",left:governor,right:measured.measured,out:medium,assign:{material:fromRight("material")},selectedInputs:"both",
   realize:(_f,g,n)=>govern(g.value.source,g.value.relation,n.value)}),
  deriveBinary({id:"material.locative-medium",left:location,right:measured.full,out:medium,leftRequires:[is(slot(location,"use"),"interior")],assign:{material:fromRight("material")},selectedInputs:"both",
   realize:(_f,g,n)=>govern(g.value.source,g.value.governor!,n.value)}),
  ...[governed,medium].map(operand=>deriveBinary({id:operand===medium?"action.select-preparation-medium":"action.select-material-oblique",left:actionSlots,right:operand,out:actionSlots,
    leftRequires:operand===medium?[...both,isOneOf(slot(actionSlots,"productSlot"),...supplierKinds)]:both,assign:{...assignment,material:literal("accompaniment")},
    selectedInputs:"both",realize:(_f,a,n)=>selectMaterial(a.value,n.value,n.value.dietary)})),
  deriveBinary({id:"action.select-incorporated-material",left:actionSlots,right:noun,out:actionSlots,
    leftRequires:[unfilled,is(slot(actionSlots,"material"),"incorporated")],assign:{...assignment,material:literal("accompaniment")},selectedInputs:"both",
    realize:(_f,a,n)=>selectMaterial(a.value,{...n.value,governor:a.value.head!.source,argument:{...n.value.argument,relation:withRelation}},n.value.dietary)}),
  deriveBinary({id:"action.select-material-object",left:actionSlots,right:measured.full,out:actionSlots,
    leftRequires:[unfilled,is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"medicationTheme"),"empty"),is(slot(actionSlots,"material"),"direct-or-governed")],assign:{...assignment,use:literal("none"),...independentObject,...occupiedOtherObject},selectedInputs:"both",
    realize:(_f,a,n)=>selectMaterial(a.value,n.value,n.value.dietary)})
 ]};
}
