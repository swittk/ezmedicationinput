import {measuredUnitDimensions} from "../../../utils/units";
import {boundedPort,declaredLexical,deriveUnary,deriveBinary,oneOf,fromLeft,fromRight,lexRead,literal,slot,finiteMeet} from "../../bounded";
import {is} from "../../kernel";
import {lexicalVocabulary} from "../../vocabulary";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import {RANGE_CONNECTORS,RANGE_HEAD_CONNECTORS} from "../../../hpsg/lexical-classes";
import type {Source} from "../action/terms";
import {unitLayout} from "./unit";
import type {OriginalDoseUnit} from "../../../lexer/token-types";
import {point,form,formLayout,bits,integers,words,unscaledValue,fullValue,numberRange,quantityExtent,type Form,type NumberValue} from "./number-ports";
const kind=oneOf("number","measure"),plain="plain",roles=Array.from(RANGE_HEAD_CONNECTORS.values(),v=>"paired:"+v),role=oneOf(plain,...roles);
const marks=[...Array.from(RANGE_CONNECTORS,word=>({word,role:plain})),...Array.from(new Set(RANGE_HEAD_CONNECTORS.values()),word=>({word,role:"paired:"+word}))];
const heads=Array.from(RANGE_HEAD_CONNECTORS,([word,k])=>({word,role:"paired:"+k}));
function originalRole(id:string,rows:typeof marks){
 const v=lexicalVocabulary<{word:string;role:string},Token>(rows,r=>[r.word],words);
 return boundedPort<{role:string},Source>(id,{role},declaredLexical(v,{role:lexRead("row","role")},lexRead("source"),{source:"occurrence"}));
}
export const rangeConnector=originalRole("quantity.range-connector",marks);
const connector=rangeConnector,head=originalRole("quantity.range-head",heads);
const dim=oneOf("none",...measuredUnitDimensions);
type QuantityKind="number"|"measure";type Dim=OriginalDoseUnit["dimension"]|"none";
type Kind={formUnit:string|null;ocularPermit:boolean;kind:QuantityKind;unit:string;dimension:Dim;visitClassifier:boolean;presentation:boolean};
type End=Form & Kind & {scaled:boolean;positive:boolean;zeroLower:boolean;integral:"yes"|"no"|"unproved"};
const meta={formUnit:unitLayout.formUnit,ocularPermit:bits,kind,unit:unitLayout.unit,dimension:dim,visitClassifier:bits,presentation:bits},layout={...formLayout,...meta,scaled:bits,positive:bits,zeroLower:bits,integral:integers};
export const endpoint=boundedPort<End,NumberValue>("quantity.range-eligible-point",layout);
type Interval=Pick<Kind,"formUnit"|"ocularPermit"|"kind"|"dimension"|"visitClassifier"|"presentation"> & {positive:boolean;zeroLower:boolean;upperPositive:boolean;integral:"yes"|"no"|"unproved";tailNumerator:number;tailDenominator:number;tailUnscaled:boolean;scaleClosed:boolean};
export const interval=boundedPort<Interval,NumberValue>("quantity.ordered-interval",{formUnit:unitLayout.formUnit,ocularPermit:bits,kind,dimension:dim,visitClassifier:bits,presentation:bits,positive:bits,zeroLower:bits,upperPositive:bits,integral:integers,tailNumerator:formLayout.numerator,tailDenominator:formLayout.denominator,tailUnscaled:bits,scaleClosed:bits});
const lower=boundedPort<End & {role:string},NumberValue>("quantity.lower-endpoint",{...layout,role});
const open=boundedPort<End,NumberValue>("quantity.lower-with-connector",layout);
const carry=(side:typeof fromLeft)=>({...form(side),formUnit:side("formUnit"),ocularPermit:side("ocularPermit"),kind:side("kind"),unit:side("unit"),dimension:side("dimension"),visitClassifier:side("visitClassifier"),presentation:side("presentation"),scaled:side("scaled"),positive:side("positive"),zeroLower:side("zeroLower"),integral:side("integral")});
const match=[{left:slot(open,"kind"),right:slot(endpoint,"kind")},{left:slot(open,"unit"),right:slot(endpoint,"unit")}];
const asc={lower:fullValue,upper:fullValue};
const discharge=(id:string,mode:"unscaled"|"measured"|"independent-low"|"magnified-high")=>{
 const first=mode==="unscaled";
 return deriveBinary({id:"range.ordered-"+id,left:open,right:endpoint,out:interval,unify:match,
  leftRequires:mode==="measured"?[is(slot(open,"kind"),"measure")]:mode==="independent-low"?[is(slot(open,"kind"),"number"),is(slot(open,"scaled"),true)]:mode==="magnified-high"?[is(slot(open,"kind"),"number"),is(slot(open,"scaled"),false)]:undefined,
  rightRequires:[is(slot(endpoint,"scaled"),!first)],atMost:mode==="magnified-high"?[asc,{lower:fullValue,upper:unscaledValue,reverse:true,strict:true}]:asc,
  assign:{formUnit:fromRight("formUnit"),ocularPermit:fromRight("ocularPermit"),kind:fromRight("kind"),dimension:fromRight("dimension"),visitClassifier:fromRight("visitClassifier"),presentation:fromRight("presentation"),positive:fromLeft("positive"),zeroLower:fromLeft("zeroLower"),upperPositive:fromRight("positive"),integral:finiteMeet("integral","integral","no","unproved","yes"),tailNumerator:fromRight("numerator"),tailDenominator:fromRight("denominator"),tailUnscaled:literal(first),scaleClosed:first?fromLeft("scaled"):literal(true)},selectedInputs:"both",
  realize:(_f,l,r)=>({source:quantityExtent(l.value.source,r.value.source.last,"number-interval"),range:{low:l.value.value!,high:r.value.value!},selectedUnit:r.value.selectedUnit})});
};
export const intervalGrammar:GrammarFamily={lexicalPorts:[head,connector],phraseRules:[
 deriveUnary({id:"range.scalar-operand",input:point,out:endpoint,assign:{...form(),formUnit:literal(null),ocularPermit:literal(true),kind:literal("number"),unit:fromLeft("scalarUnit"),dimension:literal("none"),visitClassifier:literal(false),presentation:literal(false),scaled:fromLeft("scaled"),positive:fromLeft("positive"),zeroLower:fromLeft("zeroLower"),integral:fromLeft("integral")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"range.unmarked-low",input:endpoint,out:lower,assign:{...carry(fromLeft),role:literal(plain)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"range.marked-low",left:head,right:endpoint,out:lower,assign:{...carry(fromRight),role:fromLeft("role")},selectedInputs:"both",realize:(_f,h,n)=>({...n.value,source:quantityExtent(h.value,n.value.source.last,"number-phrase")})}),
 deriveBinary({id:"range.own-connector",left:lower,right:connector,out:open,unify:[{left:slot(lower,"role"),right:slot(connector,"role")}],assign:carry(fromLeft),selectedInputs:"left",realize:(_f,n)=>n.value}),
 discharge("bounds","unscaled"),discharge("measures","measured"),discharge("independent-scales","independent-low"),discharge("scaled-upper","magnified-high"),
 deriveUnary({id:"range.numeric-reading",input:interval,out:numberRange,requires:[is(slot(interval,"kind"),"number")],assign:{positive:fromLeft("positive"),zeroLower:fromLeft("zeroLower"),upperPositive:fromLeft("upperPositive"),integral:fromLeft("integral"),tailNumerator:fromLeft("tailNumerator"),tailDenominator:fromLeft("tailDenominator"),tailUnscaled:fromLeft("tailUnscaled"),scaleClosed:fromLeft("scaleClosed")},selectedInputs:"left",realize:(_f,n)=>n.value})
]};
