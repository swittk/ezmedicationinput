import {boundedPort,functionalTokenSource,mappedLexical} from "../../bounded";
import {originalMatch,sourceOccurrence} from "../../original-source";
import type {CompositionSourceContext} from "../../source-context";
import type {Token} from "../../../parser-state";
import type {Domain} from "../../shape";
import type {Lexeme} from "../../kernel";

type Source=ReturnType<typeof sourceOccurrence>;
type Layout<I>={readonly [K in keyof Required<I>]:Domain};
/** A true one-token annotator issues at most one reading per original token and
 * interpretation channel. The immutable match, not a caller's proposed row,
 * fixes its facet and selected clinical meaning. A homographic token remains
 * eligible through each actual channel, not whichever annotator runs first. */
export function originalTimeWord<I extends object,R,W>(id:string,layout:Layout<I>,read:(token:Token)=>W|undefined,
 project:(row:W,original:Source)=>{facet:I;value:R}){
 const vocabulary=functionalTokenSource<Token,W,CompositionSourceContext>(read);
 const port=boundedPort<I,R>(id,layout,mappedLexical(vocabulary,(m,_ctx,source:Source)=>project(m.row as W,source)));
 return {port,emit(ctx:CompositionSourceContext,i:number,out:Lexeme<any>[]){
  const match=vocabulary.at(ctx.tokens,i,ctx);
  if(match)out.push(originalMatch(ctx,port,match,sourceOccurrence(ctx,id,i,i+1)));
 }};
}
