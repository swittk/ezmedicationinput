import {boundedPort,declaredLexical,oneOf,fromLeft,fromRight,lexRead,lexConst,lexCase,observedScalar} from "../../bounded";
import {storedToken,lexicalVocabulary,tokenText} from "../../vocabulary";
import type {Token} from "../../../parser-state";
import type {OriginalNumber} from "../../../lexer/token-types";
import {unitIdentity,type Unit} from "./unit";
import type {Source} from "../action/terms";
export interface Precision{precision:"point"|"range";upperPositive:boolean;zeroLower:boolean;positive:boolean;integral:"yes"|"no"|"unproved"}
export interface NumberValue{readonly source:Source;readonly value?:number;readonly range?:{readonly low:number;readonly high:number};readonly selectedUnit?:Unit}
export const bits=oneOf(false,true),integers=oneOf("yes","no","unproved");
export const precisionLayout={precision:oneOf("point","range"),positive:bits,zeroLower:bits,upperPositive:bits,integral:integers};
export const witnessedNumber=observedScalar("number");
export type Form={whole:number;numerator:number;denominator:number;scale:number};
export const formLayout={whole:witnessedNumber,numerator:witnessedNumber,denominator:witnessedNumber,scale:witnessedNumber};
/** Fixed original factor coordinates, never a growing numeric expression, unsealed history or computed chart key. */
export const unscaledValue={op:"add",left:"whole",right:{op:"divide",left:"numerator",right:"denominator"}} as const;
export const fullValue={op:"multiply",left:unscaledValue,right:"scale"} as const;
export const form=(side:typeof fromLeft=fromLeft)=>({whole:side("whole"),numerator:side("numerator"),denominator:side("denominator"),scale:side("scale")});
export const words=tokenText<Token>("grammarText");
type Atom=Precision & Form & {upperEndpoint:number;scalarUnit:string;numberKind:OriginalNumber["numberKind"]};
const numTable=storedToken<Token,OriginalNumber>("originalNumber");
export const number=boundedPort<Atom,NumberValue>("quantity.native-number",{...precisionLayout,...formLayout,upperEndpoint:witnessedNumber,scalarUnit:unitIdentity,numberKind:oneOf("whole","fraction","other")},
 declaredLexical<typeof numTable,Atom,Source,NumberValue>(numTable,{precision:lexRead("row","precision"),positive:lexRead("row","positive"),zeroLower:lexCase(lexRead("row","low"),[[0,lexConst(true)]],lexConst(false)),upperPositive:lexRead("row","upperPositive"),integral:lexRead("row","integral"),upperEndpoint:lexCase(lexRead("row","precision"),[["point",lexRead("row","low")]],lexRead("row","range","high")),whole:lexConst(0),numerator:lexRead("row","low"),denominator:lexConst(1),scale:lexConst(1),scalarUnit:lexConst(""),numberKind:lexRead("row","numberKind")},
 {realize:({source,match})=>match.row.precision==="point"?{source,value:match.row.value}:{source,range:match.row.range}},{source:"occurrence"}));
export type PointFacet=Pick<Precision,"positive"|"zeroLower"|"integral"> & Form & {scaled:boolean;scalarUnit:string};
export const pointLayout={zeroLower:bits,positive:bits,integral:integers,...formLayout,scaled:bits,scalarUnit:unitIdentity};
export const point=boundedPort<PointFacet,NumberValue>("quantity.point",pointLayout);
export type RangeFacet={zeroLower:boolean;positive:boolean;upperPositive:boolean;integral:Precision["integral"];scaleClosed:boolean;tailNumerator:number;tailDenominator:number;tailUnscaled:boolean};
export const rangeLayout={positive:bits,zeroLower:bits,upperPositive:bits,integral:integers,scaleClosed:bits,tailNumerator:witnessedNumber,tailDenominator:witnessedNumber,tailUnscaled:bits};
export const numberRange=boundedPort<RangeFacet,NumberValue>("quantity.numeric-range",rangeLayout);
/** Only these two scalar properties are needed once numeric shape is actually closed. */
export const magnitude=boundedPort<Precision,NumberValue>("quantity.magnitude",precisionLayout);
export function quantityExtent(left:Source,last:Token,provider:string):Source{
 const range={start:left.range.start,end:last.sourceEnd};
 return {first:left.first,last,range,input:left.input,provider,get text(){return left.input.slice(range.start,range.end);}};
}
export function marker(id:string,entries:ReadonlySet<string>){
 const table=lexicalVocabulary<string,Token>([...entries],r=>[r],words);
 return boundedPort<Record<never,never>,Source>(id,{},declaredLexical(table,{},lexRead("source"),{source:"occurrence"}));
}
