import {functionalTokenSource} from "../../vocabulary";
import {sourceOccurrence} from "../../original-source";
import type {Token} from "../../../parser-state";
import type {HpsgRouteFeature} from "../../../hpsg/signature";
import {ROUTE_TEXT} from "../../../maps";
import {getRouteMeaning} from "../../../lexer/meaning";
import {normalizeTokenLower} from "../../../hpsg/lexical-classes";
import type {CompositionSourceContext} from "../../source-context";
import type {Source} from "./terms";

/** Caller route declaration or the original registered token annotation.
 * A Route is neither a Method nor a recipient; no action inferred here. */
function routeMeaningAt(token:Token,ctx:CompositionSourceContext){
  const v=getRouteMeaning(token),code=ctx.options?.routeMap?.[token.original]??ctx.options?.routeMap?.[normalizeTokenLower(token)]??v?.code;
  if(!code)return;
  return {code,text:v?.code===code?v.text:ROUTE_TEXT[code]};
}

export function explicitRouteAt(ctx:CompositionSourceContext,i:number,source:Source){
 const r=routeMeaningAt(ctx.tokens[i],ctx);if(r)return {source,route:{...r,sourceRange:source.range}};
}
export const originalRoute=functionalTokenSource<Token,{source:Source;route:HpsgRouteFeature},CompositionSourceContext>((token,i,ctx)=>{
 const r=routeMeaningAt(token,ctx);if(!r)return;
 const source=sourceOccurrence(ctx,"route-vocabulary",i,i+1);
 return {source,route:{...r,sourceRange:source.range}};
});
