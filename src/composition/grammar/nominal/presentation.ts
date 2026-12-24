import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {is} from "../../kernel";
import {INSTRUCTION_QUANTITY_UNIT_LABELS} from "../../../hpsg/lexical-classes";
import {AdviceArgumentRole,type ParseOptions} from "../../../types";
import {resolveMedicationInstructionConcept,argumentFromConceptDefinition} from "../../../instruction-concept-terminology";
import {bareDoseUnit,selectedFormUnit} from "../quantity/unit";
import {nominalDeterminer,determinedObject} from "./determiner";
import {originalReferenceMarkers,referenceable} from "./reference";
import type {LocalNominal} from "../action/terms";
const layout={unit:selectedFormUnit};
export const presentation=boundedPort<{unit:string},LocalNominal>("nominal.medication-presentation",layout);
export const presentationNP=boundedPort<{unit:string},LocalNominal>("nominal.determined-presentation",layout);
export function presentationGrammar(options?:ParseOptions){
 const source=originalReferenceMarkers(options?.locale??"en");return {lexicalPorts:source.lexicalPorts,phraseRules:[...source.phraseRules,
  deriveUnary({id:"nominal.medication-as-presentation",input:bareDoseUnit,out:presentation,requires:[is(slot(bareDoseUnit,"presentation"),true),is(slot(bareDoseUnit,"visitClassifier"),false)],assign:{unit:fromLeft("formUnit")},selectedInputs:"left",realize:(_f,n)=>{
    const {unit,source}=n.value,concept=resolveMedicationInstructionConcept(source.text,options);
    if(concept?.role===AdviceArgumentRole.Object||concept?.role===AdviceArgumentRole.Material)return {source,argument:{...argumentFromConceptDefinition(concept,source.text),span:source.range}};
    const labels=INSTRUCTION_QUANTITY_UNIT_LABELS.get(unit)?.locales,i18n:Record<string,string>={};
    if(labels)for(const locale in labels)i18n[locale]=labels[locale].other??labels[locale].one;
    // This is the original head of the selected pharmaceutical nominal,
    // not a numeric Amount. The selected head remains publishable even
    // when that locale supplies a unit alias rather than a SNOMED concept.
    if(source.sourceLocale && !i18n[source.sourceLocale])i18n[source.sourceLocale]=source.text;
    return {source,argument:{role:AdviceArgumentRole.Object,text:source.text,normalized:unit,i18n,components:[{role:"head" as const,text:source.text}],span:source.range}};
  }}),
  deriveUnary({id:"nominal.bare-presentation",input:presentation,out:presentationNP,assign:{unit:fromLeft("unit")},selectedInputs:"left",realize:(_f,n)=>n.value}),
  deriveBinary({id:"nominal.determined-presentation",left:nominalDeterminer,right:presentation,out:presentationNP,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{unit:fromRight("unit")},selectedInputs:"both",realize:(_f,d,n)=>determinedObject(d.value,n.value)}),
  deriveUnary({id:"nominal.referenceable-presentation",input:presentation,out:referenceable,assign:{kind:literal("presentation")},selectedInputs:"left",realize:(_f,n)=>n.value})
 ]};
}
