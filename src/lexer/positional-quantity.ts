import {scanMedicationDateListSpans,type MedicationDateListMatch} from "../date-interpretation";
import {inferUnitFromContext} from "../context";
import type {ParseOptions,TextRange} from "../types";
import type {LexToken} from "./token-types";
export interface PositionalQuantity {readonly entries:readonly {readonly value:number;readonly span:TextRange}[];readonly unit?:string}
const dates=new WeakMap<readonly LexToken[],{readonly input:string;readonly options?:ParseOptions;readonly matches:MedicationDateListMatch[]}>();
/** Original date interpretation is shared by numeric exclusion and grammar
 * consumers; a caller's date resolver is never invoked a second time. */
export function originalMedicationDates(tokens:readonly LexToken[],input:string,options?:ParseOptions){
 const old=dates.get(tokens);if(old&&old.input===input&&old.options===options)return old.matches;
 const matches=scanMedicationDateListSpans(input,options,false,undefined,true);dates.set(tokens,{input,options,matches});return matches;
}
/** Morphology only: no medication occurrence or event is chosen by the
 * lexer. Calendar dates outrank the same physical digits as positional
 * notation. O(N+dates+authored bytes), at most four number daughters. */
export function annotatePositionalQuantities(tokens:LexToken[],input:string,options?:ParseOptions):LexToken[]{
 if(!options?.enableMealDashSyntax)return tokens;
 const unit=inferUnitFromContext(options.context??undefined);
 let matches:MedicationDateListMatch[]|undefined,j=0;
 for(const t of tokens){
  if(!/^[0-9]+(?:\.[0-9]+)?(?:-[0-9]+(?:\.[0-9]+)?){2,3}$/u.test(t.original))continue;
  matches??=originalMedicationDates(tokens,input,options);
  while(j<matches.length&&matches[j].end<=t.sourceStart)j++;
  if(j<matches.length&&matches[j].start<t.sourceEnd)continue;
  const entries:{value:number;span:TextRange}[]=[];let at=t.sourceStart,positive=false;
  for(const raw of t.original.split("-")){const value=Number(raw);if(!Number.isFinite(value))break;
   const end=at+raw.length;entries.push({value,span:{start:at,end}});positive||=value>0;at=end+1;}
  if(positive&&at===t.sourceEnd+1)t.positionalQuantity={entries,unit};
 }
 return tokens;
}
