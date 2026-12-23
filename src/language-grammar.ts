/** Public, construction-time authoring surface. No callback receives a chart,
 * token vector or unfinished payload during admission. Physical source rows,
 * finite agreements and selected-only meanings use the ordinary compiler. */
export {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,oneOf,lexRead,lexConst,literal,slot} from "./composition/bounded";
export {agree,is} from "./composition/kernel";
export {literalSpelling} from "./composition/lexical-spelling";
export type {GrammarFamily} from "./composition/family";
export type {Source as OriginalLanguageSource} from "./composition/grammar/action/terms";
export {certifiedTimePort as standingTime,originalClockValue} from "./composition/grammar/temporal/certified";
export {quantityExtent as sourceThrough} from "./composition/grammar/quantity/number-ports";
import {lexInput} from "./lexer/lex";
import type {Token} from "./parser-state";
import {lexicalVocabulary,tokenText,declaredLexical,boundedPort,lexRead,deriveUnary,fromLeft} from "./composition/bounded";
import {literalSpelling} from "./composition/lexical-spelling";
import {registeredRoute,routeTerm} from "./composition/grammar/action/certified-ports";
import type {Source} from "./composition/grammar/action/terms";
import {ROUTE_TEXT} from "./maps";
import type {RouteCode} from "./types";
import type {GrammarFamily} from "./composition/family";
/** Register actual, possibly multiword, source forms. The trie matches the
 * original lowered tokens; evidence still identifies their native occurrences. */
export function surfaceTerms<R extends {readonly surface:string}>(rows:readonly R[],locale:string){
 return lexicalVocabulary<R,Token>(rows,r=>lexInput(r.surface,{locale}).map(t=>t.lower),tokenText<Token>("lower"));
}
export interface MedicationRouteForm {readonly surface:string;readonly route:RouteCode}
export function registeredRouteForms(locale:string,rows:readonly MedicationRouteForm[]):GrammarFamily{
 const table=surfaceTerms(rows,locale),terms=boundedPort<{route:RouteCode},{source:Source;route:{code:RouteCode;text:string;sourceRange:Source["range"]}}>(
  "locale."+locale+".route",{route:registeredRoute},declaredLexical<typeof table,{route:RouteCode},Source,{source:Source;route:{code:RouteCode;text:string;sourceRange:Source["range"]}}>(table,
  {route:lexRead("row","route")},{realize:({match,source})=>({source,route:{code:match.row.route,text:ROUTE_TEXT[match.row.route],sourceRange:source.range}})},
  {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true})}));
 return {lexicalPorts:[terms],phraseRules:[deriveUnary({id:"locale."+locale+".route-term",input:terms,out:routeTerm,assign:{route:fromLeft("route")},selectedInputs:"left",realize:(_f,r)=>r.value})]};
}
