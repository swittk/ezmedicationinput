import {functionalSource} from "../../vocabulary";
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
function routeMeaningAt(ctx:CompositionSourceContext,i:number){
  const token=ctx.tokens[i],v=getRouteMeaning(token),code=ctx.options?.routeMap?.[token.original]??ctx.options?.routeMap?.[normalizeTokenLower(token)]??v?.code;
  if(!code)return;
  return {code,text:v?.code===code?v.text:ROUTE_TEXT[code]};
}

export function explicitRouteAt(ctx:CompositionSourceContext,i:number,source:Source){
 const r=routeMeaningAt(ctx,i);if(r)return {source,route:{...r,sourceRange:source.range}};
}
export const originalRoute=functionalSource<Token,{source:Source;route:HpsgRouteFeature},CompositionSourceContext>((_tokens,i,ctx)=>{
 const r=routeMeaningAt(ctx,i);if(!r)return;
 const source=sourceOccurrence(ctx,"route-vocabulary",i,i+1);
 return {end:i+1,row:{source,route:{...r,sourceRange:source.range}}};
});
