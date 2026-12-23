import {boundedPort,declaredLexical,deriveUnary,deriveBinary,oneOf,fromLeft,fromRight,lexConst,lexRead,literal,slot} from "../../bounded";
import {is} from "../../kernel";
import {storedToken,lexicalVocabulary,tokenText} from "../../vocabulary";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import type {OriginalNumber} from "../../../lexer/token-types";
import {DOSE_ADDITIVE_QUANTITY_CONNECTORS,DOSE_FRACTION_ARTICLES,DOSE_FRACTION_DENOMINATOR_WORDS,MILLION_DOSE_MULTIPLIER_TOKENS} from "../../../hpsg/lexical-classes";
import type {Source} from "../action/terms";
type Prec={precision:"point"|"range"};
type Original=Prec & {numberKind:OriginalNumber["numberKind"]};
interface NumberValue{readonly source:Source;readonly value?:number;readonly range?:{readonly low:number;readonly high:number}}
const precision=oneOf("point","range"),layout={precision};
const words=tokenText<Token>("grammarText"),numberTable=storedToken<Token,OriginalNumber>("originalNumber");
const number=boundedPort<Original,NumberValue>("quantity.native-number",{precision,numberKind:oneOf("whole","fraction","other")},
 declaredLexical<typeof numberTable,Original,Source,NumberValue>(numberTable,{precision:lexRead("row","precision"),numberKind:lexRead("row","numberKind")},
 {realize:({source,match})=>match.row.precision==="point"?{source,value:match.row.value}:{source,range:match.row.range}},{source:"occurrence"}));
/** Join only already selected daughters. No chart/global source scan, source tokens remain the original ones. */
export function quantityExtent(left:Source,last:Token,provider:string):Source{
 const range={start:left.range.start,end:last.sourceEnd};
 return {first:left.first,last,range,input:left.input,provider,get text(){return left.input.slice(range.start,range.end);}};
}
function marker(id:string,entries:ReadonlySet<string>){
 const table=lexicalVocabulary<string,Token>([...entries],s=>[s],words);
 return boundedPort<Record<never,never>,Source>(id,{},declaredLexical(table,{},lexRead("source"),{source:"occurrence"}));
}
const and=marker("quantity.additive-connector",DOSE_ADDITIVE_QUANTITY_CONNECTORS),article=marker("quantity.fraction-article",DOSE_FRACTION_ARTICLES),
 scale=marker("quantity.million-multiplier",MILLION_DOSE_MULTIPLIER_TOKENS);
const denomTable=lexicalVocabulary<{word:string;factor:number},Token>(Array.from(DOSE_FRACTION_DENOMINATOR_WORDS,([word,factor])=>({word,factor})),r=>[r.word],words);
const denominator=boundedPort<Record<never,never>,{factor:number;source:Source}>("quantity.denominator-morph",{},declaredLexical<typeof denomTable,{},Source,{factor:number;source:Source}>(denomTable,{},
 {realize:({match,source})=>({factor:match.row.factor,source})},{source:"occurrence"}));
const proper=boundedPort<{},NumberValue>("quantity.proper-fraction",{}),fractionPart=boundedPort<{},NumberValue>("quantity.fraction-part",{}),
 plus=boundedPort<{},NumberValue>("quantity.added-fraction",{}),base=boundedPort<Prec,NumberValue>("quantity.unscaled-magnitude",layout);
export const magnitude=boundedPort<Prec,NumberValue>("quantity.magnitude",layout);
export const magnitudeGrammar:GrammarFamily={lexicalPorts:[number,denominator,and,article,scale],phraseRules:[
 deriveUnary({id:"number.atomic",input:number,out:base,assign:{precision:fromLeft("precision")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"number.fractional-numerator",left:number,right:denominator,out:base,leftRequires:[is(slot(number,"precision"),"point")],assign:{precision:literal("point")},selectedInputs:"both",
  realize:(_f,n,d)=>({source:quantityExtent(n.value.source,d.value.source.last,"number-phrase"),value:n.value.value!*d.value.factor})}),
 deriveUnary({id:"number.proper-fraction",input:number,out:proper,requires:[is(slot(number,"numberKind"),"fraction")],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"number.fraction-part",input:proper,out:fractionPart,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"number.mark-fraction",left:article,right:proper,out:fractionPart,assign:{},selectedInputs:"both",realize:(_f,a,n)=>({...n.value,source:quantityExtent(a.value,n.value.source.last,"number-phrase")})}),
 deriveBinary({id:"number.additive-fraction",left:and,right:fractionPart,out:plus,assign:{},selectedInputs:"both",realize:(_f,a,n)=>({...n.value,source:quantityExtent(a.value,n.value.source.last,"number-phrase")})}),
 deriveBinary({id:"number.mixed",left:number,right:plus,out:base,leftRequires:[is(slot(number,"numberKind"),"whole")],assign:{precision:literal("point")},selectedInputs:"both",
  realize:(_f,a,b)=>({value:a.value.value!+b.value.value!,source:quantityExtent(a.value.source,b.value.source.last,"number-phrase")})}),
 deriveUnary({id:"number.unscaled",input:base,out:magnitude,assign:{precision:fromLeft("precision")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"number.million",left:base,right:scale,out:magnitude,assign:{precision:fromLeft("precision")},selectedInputs:"both",
  realize:(_f,n,s)=>({source:quantityExtent(n.value.source,s.value.last,"number-phrase"),...(n.value.range?{range:{low:n.value.range.low*1e6,high:n.value.range.high*1e6}}:{value:n.value.value!*1e6})})})
]};
