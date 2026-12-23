import {LexKind,type LexToken} from "./token-types";
import {normalizeTokenLower} from "./clock-reading";
import terms from "../hpsg/lexical-classes.json";
const words:Readonly<Record<string,number>>=terms.frequencyNumberWords;
/** An exact occurrence cardinal is not a duration range or a fractional dose. */
export function originalPositiveCardinal(token:LexToken,word=normalizeTokenLower(token)):number|undefined{
 if(token.kind===LexKind.NumberRange)return;
 const n=token.kind===LexKind.Number?token.value:words[word];
 return n!==undefined&&n>0&&Number.isInteger(n)?n:undefined;
}
