import {ROUTE_TEXT} from "../../../maps";
import {getRouteMeaning} from "../../../lexer/meaning";
import {normalizeTokenLower} from "../../../hpsg/lexical-classes";
import type {CompositionSourceContext} from "../../source-context";
import type {Source} from "./terms";

/** Caller route declaration or the original registered token annotation.
 * A Route is neither a Method nor a recipient; no action inferred here. */
export function explicitRouteAt(ctx:CompositionSourceContext,i:number,source:Source){
  const token=ctx.tokens[i],v=getRouteMeaning(token),code=ctx.options?.routeMap?.[token.original]??ctx.options?.routeMap?.[normalizeTokenLower(token)]??v?.code;
  if(!code)return;
  return {source,route:{code,text:v?.code===code?v.text:ROUTE_TEXT[code],sourceRange:source.range}};
}
