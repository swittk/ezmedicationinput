import {resolveOriginalDateLiteral} from "../date-interpretation";
import type {LexToken} from "./token-types";
import type {ParseOptions} from "../types";
/** Source grammar: compact numeric literal; month/day; month/day/year or
 * day/month/year; optional original comma before MDY year. No suffix scan. */
export function annotateLiteralDates(tokens:LexToken[],input:string,locale:string,options?:ParseOptions){
 if(!/[0-9]/u.test(input))return;
 for(let i=0;i<tokens.length;i++){
  const first=tokens[i];for(const width of [1,2,3,4] as const){
   const last=tokens[i+width-1];if(!last)break;
   if(width===1&&!/[/-]/u.test(first.original)||width===4&&tokens[i+2].original!==",")continue;
   if(width>1&&!/^\d{1,2}$/u.test(first.original)&&!/^\d{1,4}$/u.test(last.original))continue;
   const source=input.slice(first.sourceStart,last.sourceEnd),row=resolveOriginalDateLiteral(source,locale,options);
   if(row)(first.originalCalendar??={})[width]=row;
  }
 }
}
