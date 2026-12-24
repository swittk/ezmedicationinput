import {boundedPort,declaredLexical,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import type {Source} from "../action/terms";
import {requiresComplement} from "../../kernel";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {resolveCourseLanguage} from "../../../localization-registry";
import type {Token} from "../../../parser-state";
import type {ParseOptions} from "../../../types";
/** An authored alternative consequent still needs its governing condition.
 * This original lexical constituent is not itself a positive medication.
 * Only a genuine previously qualified constituent can discharge it. */
export function alternativeLead(options?:ParseOptions){
 const locale=resolveCourseLanguage(options?.locale??"en",options?.i18n);
 const source=lexicalVocabulary<string,Token>([...new Set([locale.otherwise,...(locale.alternativeIntroducers??[])])].filter((s):s is string=>typeof s==="string"&&!!s.trim()),
   s=>lexVocabulary(s,options).map(t=>t.lower),tokenText<Token>("lower"));
 return requiresComplement(boundedPort<{},Source>("directive-scope.alternative-introducer",{},declaredLexical(source,{},lexRead("source"),{source:"occurrence"})));
}
