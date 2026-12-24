import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import {bareMeasure} from "../action/certified-ports";
import type {LocalNominal,Source} from "../action/terms";
import {partitive} from "../quantity/measurement";
import {quantityExtent} from "../quantity/number-ports";

type Facet={material:"dietary"|"other"};
export type Substance=LocalNominal&{dietary:boolean};
type Noun=Port<Facet,Substance>;
/** A physical measure may quantify the substance itself, in either source
 * order. This never creates a medication Amount or a free-standing dose. */
export function measuredSubstances(bare:Noun,layout:Parameters<typeof boundedPort<Facet,Substance>>[1]){
 const full=boundedPort<Facet,Substance>("material.qualified-substance",layout),measured=boundedPort<Facet,Substance>("material.measured-substance",layout);
 const after=boundedPort<Facet,Substance>("material.measure-complement",layout),positive=is(slot(bareMeasure,"positive"),true);
 const selected=(n:Substance,q:LocalNominal,first:Source,last:Source):Substance=>{
  const source=quantityExtent(first,last.last,"measured-substance");
  return {...n,source,argument:{...n.argument,span:source.range,text:source.text,quantity:q.argument.quantity}};
 };
 const lift=(p:Noun,id:string)=>deriveUnary({id,input:bare,out:p,assign:{material:fromLeft("material")},selectedInputs:"left",realize:(_f,n)=>n.value});
 return {full,measured,rules:[lift(full,"material.unmeasured-substance"),deriveUnary({id:"material.qualified-measured-substance",input:measured,out:full,assign:{material:fromLeft("material")},selectedInputs:"left",realize:(_f,n)=>n.value}),lift(after,"material.bare-measure-complement"),
  deriveBinary({id:"material.partitive-substance",left:partitive,right:bare,out:after,assign:{material:fromRight("material")},selectedInputs:"both",
   realize:(_f,p,n)=>({...n.value,source:quantityExtent(p.value,n.value.source.last,"partitive-substance")})}),
  deriveBinary({id:"material.preposed-physical-measure",left:bareMeasure,right:after,out:measured,leftRequires:[positive],assign:{material:fromRight("material")},selectedInputs:"both",
   realize:(_f,q,n)=>selected(n.value,q.value,q.value.source,n.value.source)}),
  deriveBinary({id:"material.postposed-physical-measure",left:bare,right:bareMeasure,out:measured,rightRequires:[positive],assign:{material:fromLeft("material")},selectedInputs:"both",
   realize:(_f,n,q)=>selected(n.value,q.value,n.value.source,q.value.source)})]};
}
