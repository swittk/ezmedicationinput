import {registerMedicationGrammarFamilies} from "./composition/language-families";
import {registerDeclaredMedicationLexer} from "./lexer/locale";
import type {DeclaredMedicationLexicon} from "./lexer/declared-locale";
import {registerDeclaredClauseRendering} from "./localization-registry";
import type {MedicationClauseTemplate} from "./locales/declared-clause";
import {baseLanguageTag} from "./localization";
import type {GrammarFamily} from "./composition/family";
import {registeredRouteForms,type MedicationRouteForm} from "./language-grammar";
export type {DeclaredMedicationLexicon,LanguageLexeme} from "./lexer/declared-locale";
export type {MedicationRouteForm} from "./language-grammar";
export interface MedicationLanguagePack {
 readonly locale:string;
 readonly lexicon:DeclaredMedicationLexicon;
 readonly routes?:readonly MedicationRouteForm[];
 /** Construct only declarations at registration, not an input-dependent
  * grammar. The ordinary checked compiler admits every installed relation. */
 readonly grammar?:()=>readonly GrammarFamily[];
 readonly rendering:MedicationClauseTemplate;
}
export function registerMedicationLanguagePack(pack:MedicationLanguagePack):void{
 const locale=baseLanguageTag(pack.locale)??pack.locale.toLowerCase();
 registerDeclaredMedicationLexer(locale,pack.lexicon);
 const grammar=pack.grammar?.()??[];
 registerMedicationGrammarFamilies(locale,pack.routes?.length?[registeredRouteForms(locale,pack.routes),...grammar]:grammar);
 registerDeclaredClauseRendering(locale,pack.rendering);
}

export type {MedicationClauseTemplate,ClauseWord} from "./locales/declared-clause";
