import {functionalSource,boundedPort,mappedLexical} from "../../bounded";
import type {CompositionSourceContext as Context} from "../../source-context";
import type {Token} from "../../../parser-state";
import {tokenBoundaryAtOrAfter} from "../../../lexer/lex";
type Enclosure=NonNullable<Token["parenthesis"]>;
/** Multiple true nested pairs may close on the same token; their
 * corresponding first-token annotations retain the other original spans. */
export const firstPairSource=functionalSource<Token,Enclosure,Context>((tokens,start,c)=>{
 const p=tokens[start].parenthesis;if(!p||p.start!==tokens[start].sourceStart)return;
 const last=tokenBoundaryAtOrAfter(tokens,"sourceEnd",p.end,start);if(last<c.limit&&tokens[last].sourceEnd===p.end)return {row:p,end:last+1};
});
export const firstPair=boundedPort<{},Enclosure>("coordinate.original-opening",{},mappedLexical(firstPairSource,m=>({facet:{},value:m.row}),{source:"match"}));
