import {boundedPort,declaredLexical,deriveUnary,deriveBinary,oneOf,fromLeft,fromRight,lexConst,lexRead,literal,slot,observedScalar} from "../../bounded";
import {is} from "../../kernel";
import {storedToken,lexicalVocabulary,tokenText} from "../../vocabulary";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import type {OriginalNumber} from "../../../lexer/token-types";
import {DOSE_ADDITIVE_QUANTITY_CONNECTORS,DOSE_FRACTION_ARTICLES,DOSE_FRACTION_DENOMINATOR_WORDS,MILLION_DOSE_MULTIPLIER_TOKENS,RANGE_CONNECTORS,RANGE_HEAD_CONNECTORS} from "../../../hpsg/lexical-classes";
import type {Source} from "../action/terms";
type Prec={precision:"point"|"range";positive:boolean;integral:"yes"|"no"|"unproved"};
type Original=Prec & {numberKind:OriginalNumber["numberKind"];low:number};
interface NumberValue{readonly source:Source;readonly value?:number;readonly range?:{readonly low:number;readonly high:number}}
const precision=oneOf("point","range"),positive=oneOf(true,false),integral=oneOf("yes","no","unproved"),layout={precision,positive,integral};
export const witnessedNumber=observedScalar("number");
const words=tokenText<Token>("grammarText"),numberTable=storedToken<Token,OriginalNumber>("originalNumber");
const number=boundedPort<Original,NumberValue>("quantity.native-number",{...layout,low:witnessedNumber,numberKind:oneOf("whole","fraction","other")},
 declaredLexical<typeof numberTable,Original,Source,NumberValue>(numberTable,{precision:lexRead("row","precision"),positive:lexRead("row","positive"),integral:lexRead("row","integral"),low:lexRead("row","low"),numberKind:lexRead("row","numberKind")},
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
// An upper bound belongs to the same original connector frame. Plain
// 'to' and headed 'between ... and ...' are different licensed incidences.
const role=(s:string)=>"head:"+s;
const connectors=[...Array.from(RANGE_CONNECTORS,word=>({word,role:"plain"})),...Array.from(new Set(RANGE_HEAD_CONNECTORS.values()),word=>({word,role:role(word)}))];
const kind=oneOf("plain",...new Set(connectors.map(r=>r.role)));
const connectorTable=lexicalVocabulary<{word:string;role:string},Token>(connectors,r=>[r.word],words),
 headTable=lexicalVocabulary<{word:string;role:string},Token>(Array.from(RANGE_HEAD_CONNECTORS,([word,k])=>({word,role:role(k)})),r=>[r.word],words);
const connector=boundedPort<{role:string},Source>("quantity.range-connector",{role:kind},declaredLexical(connectorTable,{role:lexRead("row","role")},lexRead("source"),{source:"occurrence"})),
 head=boundedPort<{role:string},Source>("quantity.range-head",{role:kind},declaredLexical(headTable,{role:lexRead("row","role")},lexRead("source"),{source:"occurrence"}));
type Endpoint={low:number;positive:boolean};
const endpointLayout={low:witnessedNumber,positive};
const lower=boundedPort<Endpoint & {role:string},NumberValue>("quantity.lower-endpoint",{...endpointLayout,role:kind});
const open=boundedPort<Endpoint,NumberValue>("quantity.lower-with-connector",endpointLayout);
export const magnitudeGrammar:GrammarFamily={lexicalPorts:[number,denominator,and,article,scale,connector,head],phraseRules:[
 deriveUnary({id:"range.unmarked-low",input:number,out:lower,requires:[is(slot(number,"precision"),"point")],assign:{low:fromLeft("low"),positive:fromLeft("positive"),role:literal("plain")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"range.marked-low",left:head,right:number,out:lower,rightRequires:[is(slot(number,"precision"),"point")],
  assign:{low:fromRight("low"),positive:fromRight("positive"),role:fromLeft("role")},selectedInputs:"both",realize:(_f,h,n)=>({...n.value,source:quantityExtent(h.value,n.value.source.last,"number-phrase")})}),
 deriveBinary({id:"range.own-connector",left:lower,right:connector,out:open,unify:[{left:slot(lower,"role"),right:slot(connector,"role")}],
  assign:{low:fromLeft("low"),positive:fromLeft("positive")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"range.ordered-bounds",left:open,right:number,out:base,rightRequires:[is(slot(number,"precision"),"point")],atMost:{lower:"low",upper:"low"},
  assign:{precision:literal("range"),positive:fromLeft("positive"),integral:literal("unproved")},selectedInputs:"both",realize:(_f,l,r)=>({source:quantityExtent(l.value.source,r.value.source.last,"number-phrase"),range:{low:l.value.value!,high:r.value.value!}})}),
 deriveUnary({id:"number.atomic",input:number,out:base,assign:{precision:fromLeft("precision"),positive:fromLeft("positive"),integral:fromLeft("integral")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"number.fractional-numerator",left:number,right:denominator,out:base,leftRequires:[is(slot(number,"precision"),"point")],assign:{precision:literal("point"),positive:fromLeft("positive"),integral:literal("unproved")},selectedInputs:"both",
  realize:(_f,n,d)=>({source:quantityExtent(n.value.source,d.value.source.last,"number-phrase"),value:n.value.value!*d.value.factor})}),
 deriveUnary({id:"number.proper-fraction",input:number,out:proper,requires:[is(slot(number,"numberKind"),"fraction")],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"number.fraction-part",input:proper,out:fractionPart,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"number.mark-fraction",left:article,right:proper,out:fractionPart,assign:{},selectedInputs:"both",realize:(_f,a,n)=>({...n.value,source:quantityExtent(a.value,n.value.source.last,"number-phrase")})}),
 deriveBinary({id:"number.additive-fraction",left:and,right:fractionPart,out:plus,assign:{},selectedInputs:"both",realize:(_f,a,n)=>({...n.value,source:quantityExtent(a.value,n.value.source.last,"number-phrase")})}),
 deriveBinary({id:"number.mixed",left:number,right:plus,out:base,leftRequires:[is(slot(number,"numberKind"),"whole")],assign:{precision:literal("point"),positive:fromLeft("positive"),integral:literal("unproved")},selectedInputs:"both",
  realize:(_f,a,b)=>({value:a.value.value!+b.value.value!,source:quantityExtent(a.value.source,b.value.source.last,"number-phrase")})}),
 deriveUnary({id:"number.unscaled",input:base,out:magnitude,assign:{precision:fromLeft("precision"),positive:fromLeft("positive"),integral:fromLeft("integral")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"number.million",left:base,right:scale,out:magnitude,assign:{precision:fromLeft("precision"),positive:fromLeft("positive"),integral:literal("unproved")},selectedInputs:"both",
  realize:(_f,n,s)=>({source:quantityExtent(n.value.source,s.value.last,"number-phrase"),...(n.value.range?{range:{low:n.value.range.low*1e6,high:n.value.range.high*1e6}}:{value:n.value.value!*1e6})})})
]};
