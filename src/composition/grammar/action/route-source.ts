import {storedToken} from "../../vocabulary";
import type {Token} from "../../../parser-state";
import type {RouteSynonym} from "../../../maps";
import type {CompositionSourceContext} from "../../source-context";
import type {Source} from "./terms";
/** Only the genuine typed Route word; a default on a Method isn't an
 * independent adjunct. The tokenizer's ordinary per-token annotation already
 * resolves the caller's vocabulary without scanning neighbors. */
export const originalRoute=storedToken<Token,RouteSynonym>("annotations","explicitRoute");
export function explicitRouteAt(ctx:CompositionSourceContext,i:number,source:Source){
 const r=ctx.tokens[i].annotations?.explicitRoute;
 if(r)return {source,route:{code:r.code,text:r.text,sourceRange:source.range}};
}
