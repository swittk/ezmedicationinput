import {lexInput} from "../lexer/lex";
import type {Token} from "../parser-state";
import {lexicalVocabulary,tokenText} from "./vocabulary";
/** Genuine possibly multiword terms, using the selected language's own
 * tokenizer after pack registration; original surface/reading stay intact. */
export function surfaceTerms<R extends {readonly surface:string}>(rows:readonly R[],locale:string){
 return lexicalVocabulary<R,Token>(rows,r=>lexInput(r.surface,{locale}).map(t=>t.lower),tokenText<Token>("lower"));
}
