import {registerDeclaredSourceObservation,type MedicationSourceObservation} from "./locale-detection";
export type {MedicationSourceObservation} from "./locale-detection";
import {registerMedicationGrammarFamilies} from "./composition/language-families";
import {registerDeclaredMedicationLexer} from "./lexer/locale";
import type {DeclaredMedicationLexicon} from "./lexer/declared-locale";
import {registerDeclaredClauseRendering} from "./localization-registry";
import type {MedicationClauseTemplate} from "./locales/declared-clause";
import {baseLanguageTag} from "./localization";
import type {GrammarFamily} from "./composition/family";
import {registeredRouteForms,registeredScopeForms,registeredFindingForms,type MedicationStateForm,type MedicationRouteForm,type MedicationIndicationLead,type MedicationProhibitionForm} from "./language-grammar";
export type {DeclaredMedicationLexicon,LanguageLexeme} from "./lexer/declared-locale";
export type {MedicationRouteForm,MedicationIndicationLead,MedicationProhibitionForm,MedicationStateForm} from "./language-grammar";
export interface MedicationLanguagePack {
 readonly locale:string;
 readonly sourceObservation?:MedicationSourceObservation;
 readonly lexicon:DeclaredMedicationLexicon;
 readonly routes?:readonly MedicationRouteForm[];
 readonly prohibitions?:readonly MedicationProhibitionForm[];
 readonly indicationLeads?:readonly MedicationIndicationLead[];
 readonly findingStateForms?:readonly MedicationStateForm[];
 /** Construct only declarations at registration, not an input-dependent
  * grammar. The ordinary checked compiler admits every installed relation. */
 readonly grammar?:()=>readonly GrammarFamily[];
 readonly rendering:MedicationClauseTemplate;
}
export function registerMedicationLanguagePack(pack:MedicationLanguagePack):void{
 const locale=baseLanguageTag(pack.locale)??pack.locale.toLowerCase();
 registerDeclaredSourceObservation(locale,pack.sourceObservation);
 registerDeclaredMedicationLexer(locale,pack.lexicon);
 const grammar:GrammarFamily[]=[];
 if(pack.routes?.length)grammar.push(registeredRouteForms(locale,pack.routes));
 if(pack.prohibitions?.length||pack.indicationLeads?.length)grammar.push(registeredScopeForms(locale,pack.prohibitions??[],pack.indicationLeads??[]));
 if(pack.findingStateForms?.length)grammar.push(registeredFindingForms(locale,pack.findingStateForms));
 if(pack.grammar)grammar.push(...pack.grammar());
 registerMedicationGrammarFamilies(locale,grammar);
 registerDeclaredClauseRendering(locale,pack.rendering);
}

export type {MedicationClauseTemplate,ClauseWord} from "./locales/declared-clause";
