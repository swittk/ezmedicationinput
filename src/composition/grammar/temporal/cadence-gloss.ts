import {boundedPort,declaredLexical,deriveUnary,deriveBinary,fromLeft,lexCase,lexConst,lexRead,lexicalVocabulary,literal,oneOf,slot,tokenText} from "../../bounded";
import {agree,type Port} from "../../kernel";
import {clinicalSourceRegion} from "../program/source-region";
import {registeredCadenceArgument} from "../../../locale-realization";
import {TIMING_CODE_DAILY_FREQUENCIES} from "../../../timing-summary";
import {timingCodeForDailyFrequency} from "../../../timing-period";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {ParseOptions} from "../../../types";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import type {TimeValue} from "./values";
import {literalSpelling} from "../../lexical-spelling";

const glossCodes=Object.keys(TIMING_CODE_DAILY_FREQUENCIES).filter(c=>c==="QOD"||timingCodeForDailyFrequency(TIMING_CODE_DAILY_FREQUENCIES[c])===c);
const field=oneOf(...glossCodes,null);
export const abbreviationFacet={glossCode:field};
type F={readonly glossCode:string|null};
export const abbreviationCode:ReturnType<typeof lexCase>=lexCase(lexRead("row","descriptor","code"),glossCodes.map(c=>[c,lexConst(c)] as const),lexConst(null));
/** A parenthetical code may annotate its matching registered plain-language
 * gloss. Neither a doubled frequency nor an independent instruction is
 * licensed. Numeric wording without the code remains a numeric recurrence. */
export function corroboratedCadence<K extends string>(abbr:Port<F&{kind:K},TimeValue>,out:Port<{kind:K},TimeValue>,kind:K,options?:ParseOptions){
 const rows:{code:string;text:string;parts:string[]}[]=[];
 for(const code of glossCodes){const text=registeredCadenceArgument(code,options?.locale??"en");
   if(text)rows.push({code,text,parts:lexVocabulary(text,options).map(t=>t.lower)});}
 const table=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.parts,tokenText<Token>("lower"));
 const gloss=boundedPort<F,Source>("time.original-code-gloss",abbreviationFacet,declaredLexical(table,{glossCode:lexRead("row","code")},lexRead("source"),{source:"occurrence",spelling:literalSpelling({text:["text"],mode:"fold-whitespace",caseFold:true})}));
 const boxed=boundedPort<F,TimeValue>("time.parenthesized-abbreviation",abbreviationFacet);
 return {lexicalPorts:[gloss],phraseRules:[
  deriveUnary({id:"time.selected-parenthetical-code",input:abbr,out:boxed,fromRegion:clinicalSourceRegion.exact,assign:{glossCode:fromLeft("glossCode")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveBinary({id:"time.corroborate-gloss",left:gloss,right:boxed,out,unify:[agree(slot(gloss,"glossCode"),slot(boxed,"glossCode"))],
   assign:{kind:literal(kind)},selectedInputs:"both",realize:(_f,g,c)=>{
    const old=c.value,range={start:g.value.range.start,end:old.range.end},schedule={...old.schedule,sourceRanges:[range]};
    return {...old,range,schedule,origins:[g.value.first,...old.origins],daughters:old.daughters?.map(d=>({...d,value:schedule,sourceRange:range,
      argument:{...d.argument,span:range,text:g.value.input.slice(range.start,range.end)}}))};
  }})
 ]};
}
