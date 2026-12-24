import {boundedPort,declaredLexical,deriveUnary,deriveBinary,fromLeft,fromRight,lexCase,lexConst,lexRead,lexicalVocabulary,literal,oneOf,slot,tokenText} from "../../bounded";
import {agree,isOneOf,type Port} from "../../kernel";
import {clinicalSourceRegion} from "../program/source-region";
import {registeredCadenceArgument} from "../../../locale-realization";
import {TIMING_CODE_DAILY_FREQUENCIES} from "../../../timing-summary";
import {timingCodeForDailyFrequency} from "../../../timing-period";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {ParseOptions} from "../../../types";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import type {TimeValue} from "./values";
import sourceWords from "../../../locale-realization.json";
import {localizedValue} from "../../../localization";
import {literalSpelling} from "../../lexical-spelling";

// Reciprocal civil intervals can corroborate their own gloss, but are
// not two independently specified counts in a single day.
const dailyCodes=Object.keys(TIMING_CODE_DAILY_FREQUENCIES).filter(c=>timingCodeForDailyFrequency(TIMING_CODE_DAILY_FREQUENCIES[c])===c);
const glossCodes=[...dailyCodes,"QOD"];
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
 const lead=localizedValue(sourceWords.cadenceReviewLead,options?.locale??"en");
 const leads=lead?[{surface:lead,words:lexVocabulary(lead,options).map(t=>t.lower)}]:[];
 const reviewTable=lexicalVocabulary<typeof leads[number],Token>(leads,r=>r.words,tokenText<Token>("lower"));
 const reviewLead=boundedPort<{},Source>("time.original-cadence-review-lead",{},declaredLexical(reviewTable,{},lexRead("source"),{source:"occurrence"}));
 const reviewCode=boundedPort<F,TimeValue>("time.reviewed-code",abbreviationFacet);
 const conflict=boundedPort<{},TimeValue>("time.competing-cadence",{}),marked=boundedPort<{},TimeValue>("time.marked-competing-cadence",{});
 return {reviewLead,lexicalPorts:[gloss,reviewLead],phraseRules:[
  // Two original standard cadence codes may compete on one visit. Keep
  // the first code and the independently stated repeat, never the latter
  // as a conveniently executable replacement for the former.
  deriveBinary({id:"time.independent-cadence-codes",left:abbr,right:abbr,out:conflict,different:[["glossCode","glossCode"]],
   leftRequires:[isOneOf(slot(abbr,"glossCode"),...dailyCodes)],rightRequires:[isOneOf(slot(abbr,"glossCode"),...dailyCodes)],
   assign:{},selectedInputs:"both",weight:-1,realize:(_f,l,r)=>{
    const a=l.value,b=r.value,range={start:a.range.start,end:b.range.end};
    return {range,schedule:{...b.schedule,timingCode:a.schedule.timingCode,sourceRanges:[a.range,b.range]},
      slots:a.slots,origins:[...a.origins,...b.origins],daughters:[...a.daughters!,...b.daughters!]};
   }}),
  deriveUnary({id:"time.selected-competing-cadence",input:conflict,out,assign:{kind:literal(kind)},selectedInputs:"left",realize:(_f,c)=>c.value}),
  // An explicit review label cannot license an arbitrary or executable
  // schedule. Its complement still must prove a real incompatible pair.
  deriveBinary({id:"time.qualify-competing-cadence",left:reviewLead,right:conflict,out:marked,assign:{},selectedInputs:"right",realize:(_f,_l,c)=>c.value}),
  deriveUnary({id:"time.parenthesized-competing-cadence",input:marked,out,fromRegion:clinicalSourceRegion.exact,assign:{kind:literal(kind)},selectedInputs:"left",realize:(_f,c)=>c.value}),
  // A single reviewed abbreviation may corroborate its own original gloss.
  // No production accepts it as an independent schedule.
  deriveBinary({id:"time.review-named-code",left:reviewLead,right:abbr,out:reviewCode,
   rightRequires:[isOneOf(slot(abbr,"glossCode"),...dailyCodes)],assign:{glossCode:fromRight("glossCode")},selectedInputs:"both",realize:(_f,l,c)=>{
    const t=c.value,reviewRange={start:l.value.range.start,end:t.range.end};
    return {...t,daughters:t.daughters?.map(d=>({...d,reviewRange}))};
   }}),
  deriveUnary({id:"time.enclose-reviewed-code",input:reviewCode,out:boxed,fromRegion:clinicalSourceRegion.exact,
   assign:{glossCode:fromLeft("glossCode")},selectedInputs:"left",realize:(_f,c)=>c.value}),
  deriveUnary({id:"time.selected-parenthetical-code",input:abbr,out:boxed,fromRegion:clinicalSourceRegion.exact,assign:{glossCode:fromLeft("glossCode")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveBinary({id:"time.corroborate-gloss",left:gloss,right:boxed,out,unify:[agree(slot(gloss,"glossCode"),slot(boxed,"glossCode"))],
   assign:{kind:literal(kind)},selectedInputs:"both",realize:(_f,g,c)=>{
    const old=c.value,range={start:g.value.range.start,end:old.range.end},schedule={...old.schedule,sourceRanges:[range]};
    return {...old,range,schedule,origins:[g.value.first,...old.origins],daughters:old.daughters?.map(d=>({...d,value:schedule,sourceRange:range,
      argument:{...d.argument,span:range,text:g.value.input.slice(range.start,range.end)}}))};
  }})
 ]};
}
