import {medicationNominal} from "../action/nominal-theme";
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
import {pharmaceuticalForm,substanceOperand,governedSubstance as governed,type GovernedSubstance} from "./operand";
import {unclassifiedWords} from "../nominal/source";
import {knownProcedureObject,procedureNoun,procedureObjectRules} from "../nominal/procedure-object";
import {nominalDeterminer,determined,describedNominal} from "../nominal/determiner";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,finiteMeet,lexicalVocabulary,lexRead,literal,oneOf,slot,tokenText} from "../../bounded";
import {isOneOf,is,requiresComplement} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole as R, type AdviceRelation, type MedicationInstructionConceptDefinition,type ParseOptions} from "../../../types";
import {originalInstructionConceptForms,argumentFromConceptDefinition,repeatMedicationReference,isClinicalContact} from "../../../instruction-concept-terminology";
import {getAdviceRelationSurfaceForms,getUniqueAdviceRelationByGrammarFeature,listAdviceRelationDefinitions} from "../../../relation-terminology";
import {actionSlots,openActionSlots,primaryMeasured,measuredMemberPort,forwardMeasured} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import type {LocalNominal,Source} from "../action/terms";
import {hardBoundaryPort} from "../program/terminal";
import {accompanyMember,selectMaterial} from "./meaning";
import type {GrammarFamily} from "../../family";

type Kind="dietary"|"other";
const kinds=oneOf("dietary","other"),shape={material:kinds};
type OriginalKind=Kind|"object"|"qualitative";
const originalShape={wholeCaller:oneOf(false,true),formUnit:selectedFormUnit,operation:oneOf(true,false),contact:oneOf(true,false),nonmedication:oneOf(true,false),container:oneOf(true,false),product:oneOf("none","general","liquid"),warning:oneOf("implicit","explicit","none"),material:oneOf("dietary","other","object","qualitative")};
type WarningKind="implicit"|"explicit"|"none";
type Row={wholeCaller:boolean;formUnit:string|null;operation:boolean;contact:boolean;nonmedication:boolean;container:boolean;product:"none"|"general"|"liquid";warning:WarningKind;surface:string;words:string[];definition:MedicationInstructionConceptDefinition;material:OriginalKind};
type Nominal=LocalNominal&{dietary:boolean};
type Mark={source:Source;relation:AdviceRelation};
const spelling=literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true});
const keys=tokenText<Token>("lower");
function originalNoun(o?:ParseOptions){
 const rows:Row[]=[],seen=new Set<string>();
 const senses=new Set(adviceSubstanceNominals.map(r=>r.conceptId));
 function add(surface:string,definition:MedicationInstructionConceptDefinition,configured=false){
  if(seen.has(surface))return;seen.add(surface);
  if((definition.role!==R.Substance&&definition.role!==R.Material&&definition.role!==R.Object&&definition.role!==R.Container&&definition.role!==R.Amount)||definition.impliedArgument)return;
  const words=lexVocabulary(surface).map(x=>x.lower);if(!words.length)return;
  const object=definition.role===R.Object?argumentFromConceptDefinition(definition,surface):undefined;
  rows.push({wholeCaller:configured&&(definition.role===R.Material||definition.role===R.Substance||!!object&&!repeatMedicationReference(object)),formUnit:object&&definition.doseFormUnit&&isDoseFormPresentationUnit(definition.doseFormUnit)?definition.doseFormUnit:null,operation:!!object&&definition.operationalObject===true,contact:!!object&&isClinicalContact(object),nonmedication:!object||!repeatMedicationReference(object),container:definition.role===R.Container,product:definition.role===R.Material&&definition.measuredProductForm?(definition.measuredProductForm===true?"general":"liquid"):"none",surface,words,definition,warning:definition.role!==R.Substance?"none":senses.has(definition.code)?"implicit":"explicit",material:definition.role===R.Amount?"qualitative":definition.role===R.Object||definition.role===R.Container?"object":definition.dietaryMaterial?"dietary":"other"});
 }
 for(const {surface,definition,configured} of originalInstructionConceptForms(o))add(surface,definition,configured);
 // Short forms such as alc come from the original advice lexicon. A configured
 // spelling (even one of a different role) is never overwritten by this alias.
 for(const row of adviceSubstanceNominals){const d=getMedicationInstructionConcept(row.conceptId);if(d)add(row.surface,d);}
 const t=lexicalVocabulary<Row,Token>(rows,r=>r.words,keys);
 return boundedPort<{wholeCaller:boolean;formUnit:string|null;material:OriginalKind;warning:WarningKind;product:"none"|"general"|"liquid";container:boolean;nonmedication:boolean;contact:boolean;operation:boolean},Nominal>("material.original-substance",originalShape,
  declaredLexical<typeof t,{wholeCaller:boolean;formUnit:string|null;material:OriginalKind;warning:WarningKind;product:"none"|"general"|"liquid";container:boolean;nonmedication:boolean;contact:boolean;operation:boolean},Source,Nominal>(t,{wholeCaller:lexRead("row","wholeCaller"),formUnit:lexRead("row","formUnit"),operation:lexRead("row","operation"),contact:lexRead("row","contact"),nonmedication:lexRead("row","nonmedication"),container:lexRead("row","container"),product:lexRead("row","product"),warning:lexRead("row","warning"),material:lexRead("row","material")},{realize:({match,source})=>({
   source,argument:{...argumentFromConceptDefinition(match.row.definition,source.text),span:source.range},dietary:match.row.material==="dietary"
  })},{source:"occurrence",spelling,preference:lexRead("row","definition","code")}));
}
const withRelation=getUniqueAdviceRelationByGrammarFeature("accompanimentComplement")!;
const rels:{surface:string;words:string[];relation:AdviceRelation}[]=[];
for(const d of listAdviceRelationDefinitions())if(d.semanticClass==="accompaniment"){
 // Phrases restricted to a particular next noun (e.g. “not with” food)
 // are not free governors for an arbitrary implement.
 const conditional=new Set<string>();for(const locale of Object.keys(d.localeLexemes))for(const r of d.localeLexemes[locale]??[])if(r.onlyBefore?.length)conditional.add(r.surface);
 for(const surface of getAdviceRelationSurfaceForms(d.relation))if(!conditional.has(surface)){const words=lexVocabulary(surface).map(x=>x.lower);if(words.length)rels.push({surface,words,relation:d.relation});}
}
function relationSource(id:string,rows:typeof rels){
 const table=lexicalVocabulary<typeof rels[number],Token>(rows,r=>r.words,keys);
 const p=boundedPort<{},Mark>(id,{},declaredLexical<typeof table,{},Source,Mark>(table,{},
  {realize:({match,source})=>({source,relation:match.row.relation})},{source:"occurrence",spelling,score:-1}));
 requiresComplement(p);return p;
}
// A present medium may transform a preparation. An explicitly absent
// implement can be reported but is not an ingredient or an ingestion.
const governor=relationSource("material.accompaniment-governor",rels.filter(r=>r.relation===withRelation));
const absent=relationSource("material.absent-accompaniment-governor",rels.filter(r=>r.relation!==withRelation));
const accompanimentGovernor=boundedPort<{present:boolean},Mark>("material.instrument-governor",{present:oneOf(false,true)});
const qualifiedPP=boundedPort<{material:Kind;suppliedMeasure:boolean},GovernedSubstance>("material.accompaniment",{...shape,suppliedMeasure:oneOf(false,true)});
const sentencePP=boundedPort<{},GovernedSubstance>("material.detached-accompaniment",{});
const medium=boundedPort<{material:Kind},Nominal>("material.located-substance",shape);
function govern(h:Source,relation:AdviceRelation,n:Nominal):GovernedSubstance{
 const s=n.source,range={start:h.range.start,end:s.range.end};
 return {...n,governor:h,nounSource:s,source:{...s,first:h.first,range,text:s.input.slice(range.start,range.end)},argument:{...n.argument,relation}};
}
const unfilled=is(slot(actionSlots,"selectedMaterial"),false);
const both=[unfilled,isOneOf(slot(actionSlots,"material"),"governed","direct-or-governed")];
export function materialGrammar(o?:ParseOptions):GrammarFamily{
 const vessels=vesselGrammar(o),products=measuredProducts(o),base=originalNoun(o),noun=boundedPort<{material:Kind;wholeCaller:boolean},Nominal>("material.noun-phrase",{...shape,wholeCaller:oneOf(false,true)}),assignment={...forwardSlots(),material:fromRight("material"),selectedMaterial:literal(true)};
 // A concrete implement is a governed procedural companion, never the
 // substance of an ungoverned patient dose. Preserve the actual noun role.
 const instrument=boundedPort<{},LocalNominal>("material.original-procedure-companion",{});
 const measured=measuredSubstances(noun,{...shape,wholeCaller:oneOf(false,true)});
 return {lexicalPorts:[base,governor,absent,unclassifiedWords,...vessels.lexicalPorts,...products.lexicalPorts],phraseRules:[
  deriveUnary({id:"material.original-quantity-description",input:base,out:measured.quantifier,requires:[is(slot(base,"material"),"qualitative")],assign:{distinct:literal(false),physical:literal(false)},selectedInputs:"left",realize:(_f,n)=>n.value}),
  ...procedureObjectRules,...vessels.phraseRules,...products.phraseRules,...measured.rules,
  deriveUnary({id:"nominal.original-coded-presentation",input:base,out:presentation,requires:[isOneOf(slot(base,"formUnit"),...medicationPresentationUnits)],assign:{unit:fromLeft("formUnit")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"material.original-product-form",input:base,out:pharmaceuticalForm,requires:[isOneOf(slot(base,"product"),"general","liquid")],assign:{form:fromLeft("product")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"material.original-warning-substance",input:base,out:substanceOperand,requires:[isOneOf(slot(base,"warning"),"implicit","explicit")],
   assign:{warning:fromLeft("warning")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"nominal.select-original-object",input:base,out:knownProcedureObject,requires:[is(slot(base,"material"),"object")],assign:{wholeCaller:fromLeft("wholeCaller"),operation:fromLeft("operation"),contact:fromLeft("contact"),containerEligible:fromLeft("container"),nonmedication:fromLeft("nonmedication")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"material.bare-noun",input:base,out:noun,requires:[isOneOf(slot(base,"material"),"dietary","other")],assign:{wholeCaller:fromLeft("wholeCaller"),material:fromLeft("material")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"material.described-substance",declaredArgument:{side:"right",slot:"wholeCaller"},left:unclassifiedWords,right:base,out:noun,
   rightRequires:[isOneOf(slot(base,"material"),"dietary","other")],assign:{wholeCaller:literal(false),material:fromRight("material")},selectedInputs:"both",realize:(_f,m,n)=>describedNominal(m.value,n.value)}),
  deriveBinary({id:"material.determined-noun",declaredArgument:{side:"right",slot:"wholeCaller"},left:nominalDeterminer,right:base,out:noun,rightRequires:[isOneOf(slot(base,"material"),"dietary","other")],leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{wholeCaller:literal(false),material:fromRight("material")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
  ...[governor,absent].map(input=>deriveUnary({id:"material.instrument-relation/"+input.id,input,out:accompanimentGovernor,assign:{present:literal(input===governor)},selectedInputs:"left",realize:(_f,g)=>g.value})),
  deriveUnary({id:"material.registered-procedural-operand",input:procedureNoun,out:instrument,requires:[is(slot(procedureNoun,"declared"),true),is(slot(procedureNoun,"nonmedication"),true),is(slot(procedureNoun,"contact"),false)],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveUnary({id:"material.named-procedural-operand",input:medicationNominal,out:instrument,requires:[is(slot(medicationNominal,"concept"),"named-product")],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"material.govern-concrete-operand",left:accompanimentGovernor,right:instrument,out:medium,assign:{material:literal("other")},selectedInputs:"both",
    realize:(_f,g,n)=>govern(g.value.source,g.value.relation,{...n.value,dietary:false})}),
  deriveBinary({id:"material.govern-substance",declaredArgument:{side:"right",slot:"wholeCaller"},left:accompanimentGovernor,right:measured.full,out:qualifiedPP,assign:{material:fromRight("material"),suppliedMeasure:finiteMeet("present","physical",false,true)},selectedInputs:"both",
   realize:(_f,g,n)=>govern(g.value.source,g.value.relation,n.value)}),
  // A positive preparation can own the stated vehicle quantity. An
  // accompaniment with no physical magnitude cannot supply or replace a
  // missing medicine quantity, even when it has a descriptive Amount.
  ...([false,true] as const).map(physical=>deriveUnary({id:physical?"material.measured-medium":"material.descriptive-accompaniment",input:qualifiedPP,out:physical?medium:governed,requires:[is(slot(qualifiedPP,"suppliedMeasure"),physical)],assign:{material:fromLeft("material")},selectedInputs:"left",realize:(_f,n)=>n.value})),
  // Prefer a completed, explicitly governed substance measure to detaching
  // its number as a new patient dose. No actual drug Amount is required
  // for an advice-only direction to take this adjunct.
  deriveBinary({id:"action.select-measured-accompaniment",weight:1,left:actionSlots,right:qualifiedPP,out:openActionSlots,
    leftRequires:[...both,is(slot(actionSlots,"use"),"medication")],
    rightRequires:[is(slot(qualifiedPP,"suppliedMeasure"),true)],
    assign:{...assignment,material:literal("accompaniment")},selectedInputs:"both",
    realize:(_f,a,n)=>selectMaterial(a.value,n.value,n.value.dietary)}),
  // In an elliptical continuation, a free PP after a stop belongs only to
  // the preceding selected medication with an exposed right edge. A new
  // predicate, negative, unknown noun or separate measured liquid is not one.
  deriveBinary({id:"material.detached-governed-phrase",left:hardBoundaryPort,right:governed,out:sentencePP,assign:{},selectedInputs:"right",realize:(_f,_p,n)=>n.value}),
  deriveBinary({id:"material.attached-elliptical-advice",left:primaryMeasured,right:sentencePP,out:measuredMemberPort,
    leftRequires:[is(slot(primaryMeasured,"after"),true)],assign:{...forwardMeasured,after:literal(false)},selectedInputs:"both",realize:(_f,m,n)=>accompanyMember(m.value,n.value)}),
  // An unclassified original noun may name a vehicle, but only an actual
  // preparer can select this governed operand. It is never itself a drug.
  deriveBinary({id:"material.literal-preparation-vehicle",left:governor,right:unclassifiedWords,out:medium,assign:{material:literal("other")},selectedInputs:"both",
   realize:(_f,g,n)=>{const source=n.value;return govern(g.value.source,g.value.relation,{source,dietary:false,argument:{role:R.Substance,text:source.text,normalized:source.text,span:source.range}});}}),
  deriveBinary({id:"material.locative-medium",declaredArgument:{side:"right",slot:"wholeCaller"},left:location,right:measured.full,out:medium,leftRequires:[is(slot(location,"use"),"interior")],assign:{material:fromRight("material")},selectedInputs:"both",
   realize:(_f,g,n)=>govern(g.value.source,g.value.governor!,n.value)}),
  ...[governed,medium].map(operand=>deriveBinary({id:operand===medium?"action.select-preparation-medium":"action.select-material-oblique",left:actionSlots,right:operand,out:openActionSlots,
    leftRequires:operand===medium?[...both,isOneOf(slot(actionSlots,"productSlot"),...supplierKinds)]:both,assign:{...assignment,material:literal("accompaniment")},
    selectedInputs:"both",realize:(_f,a,n)=>selectMaterial(a.value,n.value,n.value.dietary)})),
  deriveBinary({id:"action.select-incorporated-material",declaredArgument:{side:"right",slot:"wholeCaller"},left:actionSlots,right:noun,out:openActionSlots,
    leftRequires:[unfilled,is(slot(actionSlots,"material"),"incorporated")],assign:{...assignment,material:literal("accompaniment")},selectedInputs:"both",
    realize:(_f,a,n)=>selectMaterial(a.value,{...n.value,governor:a.value.head!.source,argument:{...n.value.argument,relation:withRelation}},n.value.dietary)}),
  deriveBinary({id:"action.select-material-object",declaredArgument:{side:"right",slot:"wholeCaller"},left:actionSlots,right:measured.full,out:openActionSlots,
    leftRequires:[unfilled,is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"medicationTheme"),"empty"),is(slot(actionSlots,"material"),"direct-or-governed")],assign:{...assignment,use:literal("none"),...independentObject,...occupiedOtherObject},selectedInputs:"both",
    realize:(_f,a,n)=>selectMaterial(a.value,n.value,n.value.dietary)})
 ]};
}
