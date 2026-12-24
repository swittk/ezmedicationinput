import {boundedPort,declaredLexical,deriveUnary,deriveBinary,fromLeft,fromRight,lexRead,lexConst,literal,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import {lexicalVocabulary} from "../../vocabulary";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import {DOSE_ADDITIVE_QUANTITY_CONNECTORS,DOSE_FRACTION_ARTICLES,DOSE_FRACTION_DENOMINATOR_WORDS,MILLION_DOSE_MULTIPLIER_TOKENS,DOSE_UNIT_CONNECTORS} from "../../../hpsg/lexical-classes";
import type {Source} from "../action/terms";
import {number,point,pointLayout,form,fullValue,marker,words,witnessedNumber,numberRange,magnitude,quantityExtent,type PointFacet,type NumberValue} from "./number-ports";
import {intervalGrammar} from "./interval";
export {magnitude,quantityExtent,witnessedNumber} from "./number-ports";
const and=marker("quantity.additive-connector",DOSE_ADDITIVE_QUANTITY_CONNECTORS),article=marker("quantity.fraction-article",DOSE_FRACTION_ARTICLES),partitive=marker("quantity.scale-partitive",DOSE_UNIT_CONNECTORS);
const scaleTable=lexicalVocabulary<string,Token>([...MILLION_DOSE_MULTIPLIER_TOKENS],s=>[s],words);
const scale=boundedPort<{factor:number},Source>("quantity.million-multiplier",{factor:witnessedNumber},declaredLexical(scaleTable,{factor:lexConst(1000000)},lexRead("source"),{source:"occurrence"}));
const denTable=lexicalVocabulary<{word:string;divisor:number},Token>(Array.from(DOSE_FRACTION_DENOMINATOR_WORDS,([word,x])=>({word,divisor:Math.round(1/x)})),r=>[r.word],words);
const den=boundedPort<{divisor:number},{divisor:number;source:Source}>("quantity.denominator-morph",{divisor:witnessedNumber},declaredLexical<typeof denTable,{divisor:number},Source,{divisor:number;source:Source}>(denTable,{divisor:lexRead("row","divisor")},{realize:({match,source})=>({divisor:match.row.divisor,source})},{source:"occurrence"}));
const numberPort=(name:string)=>boundedPort<PointFacet,NumberValue>(name,pointLayout);
const simple=numberPort("quantity.simple-point"),proper=numberPort("quantity.proper-fraction"),part=numberPort("quantity.fraction-part"),
 plus=numberPort("quantity.added-fraction"),whole=numberPort("quantity.unscaled-point"),scale1=numberPort("quantity.scale-partitive-once"),scale2=numberPort("quantity.scale-partitive-twice");
const carry=(side:typeof fromLeft=fromLeft)=>({...form(side),positive:side("positive"),zeroLower:side("zeroLower"),integral:side("integral"),scaled:side("scaled"),scalarUnit:side("scalarUnit")});
const mark=(p:typeof scale1,out:typeof scale2,id:string)=>deriveBinary({id,left:p,right:partitive,out,assign:carry(),selectedInputs:"both",realize:(_f,v,m)=>({...v.value,source:quantityExtent(v.value.source,m.value.last,"number-phrase")})});
const scaled=(p:typeof whole,id:string)=>deriveBinary({id,left:p,right:scale,out:point,assign:{...carry(),scale:fromRight("factor"),scaled:literal(true),integral:literal("unproved")},selectedInputs:"both",
 realize:(_f,n,s)=>({value:n.value.value!*1e6,source:quantityExtent(n.value.source,s.value.last,"number-phrase")})});
export const magnitudeGrammar:GrammarFamily={lexicalPorts:[number,den,and,article,scale,partitive,...intervalGrammar.lexicalPorts],phraseRules:[
 deriveUnary({id:"number.atomic",input:number,out:simple,requires:[is(slot(number,"precision"),"point")],assign:{...form(),positive:fromLeft("positive"),zeroLower:fromLeft("zeroLower"),integral:fromLeft("integral"),scaled:literal(false),scalarUnit:fromLeft("scalarUnit")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"number.fractional-numerator",left:number,right:den,out:simple,leftRequires:[is(slot(number,"precision"),"point")],
  assign:{...form(),denominator:fromRight("divisor"),positive:fromLeft("positive"),zeroLower:fromLeft("zeroLower"),integral:literal("unproved"),scaled:literal(false),scalarUnit:fromLeft("scalarUnit")},selectedInputs:"both",
  realize:(_f,n,d)=>({source:quantityExtent(n.value.source,d.value.source.last,"number-phrase"),value:n.value.value!/d.value.divisor})}),
 deriveUnary({id:"number.proper-fraction",input:simple,out:proper,requires:[is(slot(simple,"positive"),true),isOneOf(slot(simple,"integral"),"no","unproved")],atMost:{lower:fullValue,upper:1,strict:true},assign:carry(),selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"number.fraction-part",input:proper,out:part,assign:carry(),selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"number.mark-fraction",left:article,right:proper,out:part,assign:carry(fromRight),selectedInputs:"both",realize:(_f,a,n)=>({...n.value,source:quantityExtent(a.value,n.value.source.last,"number-phrase")})}),
 deriveBinary({id:"number.additive-fraction",left:and,right:part,out:plus,assign:carry(fromRight),selectedInputs:"both",realize:(_f,a,n)=>({...n.value,source:quantityExtent(a.value,n.value.source.last,"number-phrase")})}),
 deriveUnary({id:"number.simple-point",input:simple,out:whole,assign:carry(),selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"number.mixed",left:number,right:plus,out:whole,leftRequires:[is(slot(number,"numberKind"),"whole")],assign:{...carry(fromRight),whole:fromLeft("numerator"),positive:literal(true),zeroLower:literal(false),integral:literal("no")},selectedInputs:"both",
  realize:(_f,a,b)=>({value:a.value.value!+b.value.value!,source:quantityExtent(a.value.source,b.value.source.last,"number-phrase")})}),
 deriveUnary({id:"number.unscaled",input:whole,out:point,assign:carry(),selectedInputs:"left",realize:(_f,n)=>n.value}),
 mark(proper,scale1,"number.fraction-scale-introducer"),mark(scale1,scale2,"number.fraction-scale-article"),
 scaled(whole,"number.million"),scaled(scale1,"number.partitive-scale"),scaled(scale2,"number.partitive-article-scale"),
 deriveUnary({id:"number.complete-point",input:point,out:magnitude,assign:{precision:literal("point"),positive:fromLeft("positive"),zeroLower:fromLeft("zeroLower"),upperPositive:fromLeft("positive"),integral:fromLeft("integral")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"range.original-token",input:number,out:numberRange,requires:[is(slot(number,"precision"),"range")],assign:{positive:fromLeft("positive"),zeroLower:fromLeft("zeroLower"),upperPositive:fromLeft("upperPositive"),integral:fromLeft("integral"),tailNumerator:fromLeft("numerator"),tailDenominator:fromLeft("denominator"),tailUnscaled:literal(false),scaleClosed:literal(false)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 ...intervalGrammar.phraseRules,
 deriveUnary({id:"range.complete",input:numberRange,out:magnitude,assign:{precision:literal("range"),positive:fromLeft("positive"),zeroLower:fromLeft("zeroLower"),upperPositive:fromLeft("upperPositive"),integral:fromLeft("integral")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"range.shared-multiplier",left:numberRange,right:scale,out:magnitude,leftRequires:[is(slot(numberRange,"scaleClosed"),false)],assign:{precision:literal("range"),positive:fromLeft("positive"),zeroLower:fromLeft("zeroLower"),upperPositive:fromLeft("upperPositive"),integral:literal("unproved")},selectedInputs:"both",
  realize:(_f,n,s)=>({source:quantityExtent(n.value.source,s.value.last,"number-phrase"),range:{low:n.value.range!.low*1e6,high:n.value.range!.high*1e6}})})
]};
