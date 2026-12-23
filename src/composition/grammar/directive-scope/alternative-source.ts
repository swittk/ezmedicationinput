import {boundedPort,declaredLexical,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import {requiresComplement} from "../../kernel";
import {lexInput} from "../../../lexer/lex";
import {resolveCourseLanguage} from "../../../localization-registry";
import type {Token} from "../../../parser-state";
import type {ParseOptions} from "../../../types";
/** An authored alternative consequent still needs its governing condition.
 * This original lexical constituent is not itself a positive medication.
 * Realization of an unimplemented alternative remains intentionally absent. */
export function alternativeLead(options?:ParseOptions){
 const locale=resolveCourseLanguage(options?.locale??"en",options?.i18n);
 const source=lexicalVocabulary<string,Token>([...new Set([locale.otherwise,...(locale.alternativeIntroducers??[])])].filter((s):s is string=>typeof s==="string"&&!!s.trim()),
   s=>lexInput(s,options).map(t=>t.lower),tokenText<Token>("lower"));
 return requiresComplement(boundedPort<{},string>("directive-scope.alternative-introducer",{},declaredLexical(source,{},lexRead("row"))));
}
