import {dateLexicalFeatures,resolveOriginalDateLiteral,resolveNamedDateFields} from "../date-interpretation";
import type {LexToken} from "./token-types";
import type {ParseOptions} from "../types";
/** Source grammar: compact numeric literal; month/day; month/day/year or
 * day/month/year; optional original comma before MDY year. No suffix scan. */
export function annotateLiteralDates(tokens:LexToken[],input:string,locale:string,options?:ParseOptions){
 if(!/[0-9]/u.test(input))return;
 const lexicon=dateLexicalFeatures(locale);
 for(let i=0;i<tokens.length;i++){
  // A normalized fraction still spans an authored slash date. The date
  // governor, not numeric preprocessing, decides whether this reading is used.
  const first=tokens[i],physical=input.slice(first.sourceStart,first.sourceEnd);for(const width of [1,2,3,4,5] as const){
   const last=tokens[i+width-1];if(!last)break;
   if(width===5&&(!/^[-/]$/u.test(tokens[i+1].original)||tokens[i+1].original!==tokens[i+3].original))continue;
   if(width===1&&!/[/-]/u.test(physical)||width===4&&tokens[i+2].original!==",")continue;
   if(width>1&&!/^\d{1,2}$/u.test(first.original)&&!/^\d{1,4}$/u.test(last.original))continue;
   const source=input.slice(first.sourceStart,last.sourceEnd),row=resolveOriginalDateLiteral(source,locale,options);
   if(row)(first.originalCalendar??={})[width]=row;
  }
  for(let k=0;k<lexicon.namedLayouts.length;k++){
   const layout=lexicon.namedLayouts[k],last=tokens[i+layout.length-1];if(!last)continue;
   let day:number|undefined,month:number|undefined,year:string|undefined,ok=true;
   for(let j=0;j<layout.length;j++){
    const part=layout[j],token=tokens[i+j];
    if(part==="day"){if(!/^\d{1,2}$/u.test(token.original)){ok=false;break;}day=Number(token.original);}
    else if(part==="year"){if(!/^(?:\d{2}|\d{4})$/u.test(token.original)){ok=false;break;}year=token.original;}
    else if(part==="month"){month=lexicon.namedMonths.get(token.original.toLowerCase());if(month===undefined){ok=false;break;}}
    else if(token.original.toLowerCase()!==part.literal.toLowerCase()){ok=false;break;}
    if(j>0&&!/^\s*$/u.test(input.slice(tokens[i+j-1].sourceEnd,token.sourceStart))){ok=false;break;}
   }
   if(!ok||day===undefined||month===undefined)continue;
   const row=resolveNamedDateFields(day,month,year,input.slice(first.sourceStart,last.sourceEnd),locale,options);
   if(row)(first.originalCalendar??={})["layout"+k]=row;
  }
 }
}
