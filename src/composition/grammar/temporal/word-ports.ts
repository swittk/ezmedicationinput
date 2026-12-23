import {boundedPort,declaredLexical,lexicalVocabulary,tokenText} from "../../bounded";
import {storedToken} from "../../vocabulary";
import type {LexicalFields} from "../../lexical-equations";
import type {Source} from "../action/terms";
import type {Token} from "../../../parser-state";
import type {Domain} from "../../shape";
type Layout<I>={readonly [K in keyof Required<I>]:Domain};
type Original<W>=ReturnType<typeof storedToken<Token,W>>|ReturnType<typeof lexicalVocabulary<W,Token>>;
/** Fixed-domain receipt fields are projected by the engine. Only after a
 * winner is selected can a genuine original row become a clinical value. */
export function originalTimeWord<I extends object,R,W>(id:string,layout:Layout<I>,source:Original<W>,facets:LexicalFields<I>,
 realize:(row:W,original:Source)=>R){
 const port=boundedPort<I,R>(id,layout,declaredLexical(source,facets,{realize:({match,source:s})=>realize(match.row,s as Source)},{source:"occurrence"}));
 return {port};
}
export const tokenReading=<T>(...path:string[])=>storedToken<Token,T>("annotations",...path);
export function wordTable<T>(rows:readonly T[],text:(r:T)=>string){return lexicalVocabulary<T,Token>(rows,r=>[text(r)],tokenText<Token>("grammarText","canonical","lower"));}
