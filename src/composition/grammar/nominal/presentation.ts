import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,slot} from "../../bounded";
import {is} from "../../kernel";
import {INSTRUCTION_QUANTITY_UNIT_LABELS} from "../../../hpsg/lexical-classes";
import {AdviceArgumentRole,type ParseOptions} from "../../../types";
import {resolveMedicationInstructionConcept,argumentFromConceptDefinition} from "../../../instruction-concept-terminology";
import {bareDoseUnit,selectedFormUnit} from "../quantity/unit";
import {nominalDeterminer,determined} from "./determiner";
import {originalReferenceMarkers,referenceMarker as marker,qualifyReference} from "./reference";
import type {LocalNominal} from "../action/terms";
const layout={unit:selectedFormUnit};
export const presentation=boundedPort<{unit:string},LocalNominal>("nominal.medication-presentation",layout);
export const presentationNP=boundedPort<{unit:string},LocalNominal>("nominal.determined-presentation",layout);
// A possessive or explicitly contrasting reference has its own authored
// address; it is not the context's same-dose/selected-location comparator.
export const referencedPresentation=boundedPort<{unit:string},LocalNominal>("nominal.referenced-presentation",layout);
export function presentationGrammar(options?:ParseOptions){
 const source=originalReferenceMarkers(options?.locale??"en");return {lexicalPorts:source.lexicalPorts,phraseRules:[...source.phraseRules,
  deriveUnary({id:"nominal.medication-as-presentation",input:bareDoseUnit,out:presentation,requires:[is(slot(bareDoseUnit,"presentation"),true),is(slot(bareDoseUnit,"visitClassifier"),false)],assign:{unit:fromLeft("formUnit")},selectedInputs:"left",realize:(_f,n)=>{
    const {unit,source}=n.value,concept=resolveMedicationInstructionConcept(source.text,options);
    if(concept?.role===AdviceArgumentRole.Object||concept?.role===AdviceArgumentRole.Material)return {source,argument:{...argumentFromConceptDefinition(concept,source.text),span:source.range}};
    const labels=INSTRUCTION_QUANTITY_UNIT_LABELS.get(unit)?.locales,i18n:Record<string,string>={};
    if(labels)for(const locale in labels)i18n[locale]=labels[locale].other??labels[locale].one;
    return {source,argument:{role:AdviceArgumentRole.Object,text:source.text,normalized:unit,i18n,span:source.range}};
  }}),
  deriveUnary({id:"nominal.bare-presentation",input:presentation,out:presentationNP,assign:{unit:fromLeft("unit")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"nominal.determined-presentation",left:nominalDeterminer,right:presentation,out:presentationNP,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{unit:fromRight("unit")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
  deriveBinary({id:"nominal.reference-before-presentation",left:marker,right:presentation,out:referencedPresentation,leftRequires:[is(slot(marker,"order"),"before")],assign:{unit:fromRight("unit")},selectedInputs:"both",realize:(_f,d,n)=>qualifyReference(d.value,n.value,true)}),
  deriveBinary({id:"nominal.reference-after-presentation",left:presentation,right:marker,out:referencedPresentation,rightRequires:[is(slot(marker,"order"),"after")],assign:{unit:fromLeft("unit")},selectedInputs:"both",realize:(_f,n,d)=>qualifyReference(d.value,n.value,false)})
 ]};
}
