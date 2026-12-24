import {otherMeasures,distinctPresentations} from "../quantity/product-compatibility";
import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,slot,oneOf,literal} from "../../bounded";
import {argumentPresentation,type PresentationArgument} from "../../../hpsg/argument-presentation";
import {is,isOneOf,type Port} from "../../kernel";
import {bareMeasure} from "../action/certified-ports";
import type {LocalNominal,Source} from "../action/terms";
import {partitive} from "../quantity/measurement";
import {quantityExtent} from "../quantity/number-ports";

type Facet={material:"dietary"|"other";wholeCaller:boolean};
export type Substance=LocalNominal&{dietary:boolean};
type Noun=Port<Facet,Substance>;
/** A physical measure may quantify the substance itself, in either source
 * order. This never creates a medication Amount or a free-standing dose. */
export function measuredSubstances(bare:Noun,layout:Parameters<typeof boundedPort<Facet,Substance>>[1]){
 const quantityMeaning={physical:oneOf(true,false)};
 const qualified={...layout,...quantityMeaning};
 const full=boundedPort<Facet&{physical:boolean},Substance>("material.qualified-substance",qualified),measured=boundedPort<Facet&{physical:boolean},Substance>("material.measured-substance",qualified);
 const after=boundedPort<Facet,Substance>("material.measure-complement",layout),positive=is(slot(bareMeasure,"positive"),true);
 // A numerical amount and a lexical amount ("a little") can modify the
 // same substance. Only the first supplies a number or a unit.
 const quantifier=boundedPort<{physical:boolean;distinct:boolean},LocalNominal>("material.quantity-modifier",{...quantityMeaning,distinct:oneOf(false,true)});
 const selected=(n:Substance,q:LocalNominal,first:Source,last:Source):Substance=>{
  const source={...quantityExtent(first,last.last,"measured-substance"),sourceLocale:n.source.sourceLocale??q.source.sourceLocale};
  if(q.argument.quantity)return {...n,source,argument:{...n.argument,span:source.range,text:source.text,quantity:q.argument.quantity}};
  const a=n.argument,v=q.argument;
  const argument:PresentationArgument={...a,text:source.text,span:source.range,
    components:[{role:"head",text:a.text,coding:a.coding},{role:"amount",text:v.text,coding:v.coding}],
    [argumentPresentation]:{kind:"material-qualifier",partitive:true,noun:a.i18n??{},modifier:v.i18n??{},sourceLocale:source.sourceLocale,source:source.text}};
  return {...n,source,argument};
 };
 const lift=(p:Noun,id:string)=>deriveUnary({id,input:bare,out:p,assign:{wholeCaller:fromLeft("wholeCaller"),material:fromLeft("material")},selectedInputs:"left",realize:(_f,n)=>n.value});
 return {full,quantifier,rules:[
  ...[false,true].map(distinct=>deriveUnary({id:distinct?"material.counted-form-quantity-modifier":"material.physical-quantity-modifier",input:bareMeasure,out:quantifier,
   requires:[positive,isOneOf(slot(bareMeasure,"formUnit"),...(distinct?distinctPresentations:otherMeasures))],assign:{distinct:literal(distinct),physical:literal(true)},selectedInputs:"left",realize:(_f,q)=>q.value})),
  deriveUnary({id:"material.unmeasured-substance",input:bare,out:full,assign:{wholeCaller:fromLeft("wholeCaller"),material:fromLeft("material"),physical:literal(false)},selectedInputs:"left",realize:(_f,n)=>n.value}),deriveUnary({id:"material.qualified-measured-substance",input:measured,out:full,assign:{wholeCaller:fromLeft("wholeCaller"),material:fromLeft("material"),physical:fromLeft("physical")},selectedInputs:"left",realize:(_f,n)=>n.value}),lift(after,"material.bare-measure-complement"),
  deriveBinary({id:"material.partitive-substance",declaredArgument:{side:"right",slot:"wholeCaller"},left:partitive,right:bare,out:after,assign:{wholeCaller:literal(false),material:fromRight("material")},selectedInputs:"both",
   realize:(_f,p,n)=>({...n.value,source:quantityExtent(p.value,n.value.source.last,"partitive-substance")})}),
  deriveBinary({id:"material.preposed-quantity",declaredArgument:{side:"right",slot:"wholeCaller"},left:quantifier,right:after,out:measured,excludes:{left:{distinct:true},right:{material:"dietary"}},assign:{wholeCaller:literal(false),material:fromRight("material"),physical:fromLeft("physical")},selectedInputs:"both",
   realize:(_f,q,n)=>selected(n.value,q.value,q.value.source,n.value.source)}),
  deriveBinary({id:"material.postposed-quantity",declaredArgument:{side:"left",slot:"wholeCaller"},left:bare,right:quantifier,out:measured,excludes:{left:{material:"dietary"},right:{distinct:true}},assign:{wholeCaller:literal(false),material:fromLeft("material"),physical:fromRight("physical")},selectedInputs:"both",
   realize:(_f,n,q)=>selected(n.value,q.value,n.value.source,q.value.source)})]};
}
