import {measuredUnitDimensions} from "../../../utils/units";
import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {AdviceArgumentRole} from "../../../types";
import {bareMeasure} from "../action/certified-ports";
import {number,point,pointLayout,magnitude,numberRange,bits,marker,fullValue,form,quantityExtent,type PointFacet,type NumberValue} from "./number-ports";
import {endpoint,interval} from "./interval";
import {DOSE_PARTITIVE_CONNECTORS} from "../../../hpsg/lexical-classes";
import type {Source} from "../action/terms";
import {doseUnitTerm,unitBeginning,type Unit} from "./unit";
/** A point retains its genuine unit incidence while it can be a range
 * endpoint. A closed range has no comparable point, so cannot start a second range. */
export function physical(n:NumberValue,u:Unit){
 const unit=u.unit,source=quantityExtent(n.source,u.last,"measured-nominal"),dose={value:n.value,range:n.range,unit};
 return {source,dose,formRoute:u.formRoute,argument:{role:AdviceArgumentRole.Amount,normalized:unit,span:source.range,text:source.text,quantity:dose}};
}

export const partitive=marker("quantity.unit-of",DOSE_PARTITIVE_CONNECTORS);
const ofOne=boundedPort<{},Source>("quantity.unit-singular-partitive",{}),eligible=boundedPort<PointFacet,NumberValue>("quantity.measure-point",pointLayout);
const eligibleRange=boundedPort<{positive:boolean},NumberValue>("quantity.measure-range",{positive:bits});
const tail=(n:string,d:string)=>({op:"divide",left:n,right:d} as const);
const carry={...form(),zeroLower:fromLeft("zeroLower"),positive:fromLeft("positive"),integral:fromLeft("integral"),scaled:fromLeft("scaled"),scalarUnit:fromLeft("scalarUnit")};
export const measuredOnset=boundedPort<{},undefined>("quantity.original-measured-onset",{});
export const measurementGrammar:GrammarFamily={lexicalPorts:[partitive],phraseRules:[
 deriveBinary({id:"quantity.measured-operand-onset",left:magnitude,right:unitBeginning,out:measuredOnset,assign:{},selectedInputs:"none",realize:()=>undefined}),
 deriveBinary({id:"quantity.singular-partitive",left:partitive,right:number,out:ofOne,rightRequires:[is(slot(number,"precision"),"point")],
  // Original article ‘one’ is licensed only when its complete selected value is one.
  atMost:[{lower:1,upper:"numerator"},{lower:1,upper:"numerator",reverse:true}],assign:{},selectedInputs:"both",realize:(_f,a,n)=>quantityExtent(a.value,n.value.source.last,"unit-partitive")}),
 deriveUnary({id:"quantity.ordinary-measure-point",input:point,out:eligible,assign:carry,selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"quantity.fraction-of-one",left:point,right:ofOne,out:eligible,leftRequires:[is(slot(point,"scaled"),false)],atMost:[{lower:tail("numerator","denominator"),upper:1,strict:true},{lower:"numerator",upper:0,reverse:true,strict:true}],assign:carry,selectedInputs:"both",
  realize:(_f,n,d)=>({...n.value,source:quantityExtent(n.value.source,d.value.last,"measured-fraction")})}),
 deriveBinary({id:"quantity.number-and-unit",left:eligible,right:doseUnitTerm,out:endpoint,
  assign:{...form(),formUnit:fromRight("formUnit"),kind:literal("measure"),zeroLower:fromLeft("zeroLower"),unit:fromRight("unit"),dimension:fromRight("dimension"),ocularPermit:fromRight("ocularPermit"),visitClassifier:fromRight("visitClassifier"),presentation:fromRight("presentation"),positive:fromLeft("positive"),scaled:fromLeft("scaled"),integral:fromLeft("integral")},
  selectedInputs:"both",realize:(_f,n,u)=>({...n.value,source:quantityExtent(n.value.source,u.value.last,"measured-nominal"),selectedUnit:u.value})}),
 deriveUnary({id:"quantity.single-physical-measure",input:endpoint,out:bareMeasure,
  requires:[is(slot(endpoint,"kind"),"measure"),isOneOf(slot(endpoint,"dimension"),...measuredUnitDimensions)],
  assign:{formUnit:fromLeft("formUnit"),quantity:literal(true),positive:fromLeft("positive"),ocularPermit:fromLeft("ocularPermit"),visitClassifier:fromLeft("visitClassifier"),presentation:fromLeft("presentation"),dimension:fromLeft("dimension"),precision:literal("point")},selectedInputs:"left",
  realize:(_f,m)=>physical(m.value,m.value.selectedUnit!)}),
 deriveUnary({id:"quantity.same-unit-interval",input:interval,out:bareMeasure,
  requires:[is(slot(interval,"kind"),"measure"),isOneOf(slot(interval,"dimension"),...measuredUnitDimensions)],
  assign:{formUnit:fromLeft("formUnit"),quantity:literal(true),positive:fromLeft("positive"),ocularPermit:fromLeft("ocularPermit"),visitClassifier:fromLeft("visitClassifier"),presentation:fromLeft("presentation"),dimension:fromLeft("dimension"),precision:literal("range")},selectedInputs:"left",
  realize:(_f,m)=>physical(m.value,m.value.selectedUnit!)}),
 deriveUnary({id:"quantity.ordinary-measure-range",input:magnitude,out:eligibleRange,requires:[is(slot(magnitude,"precision"),"range")],assign:{positive:fromLeft("positive")},selectedInputs:"left",realize:(_f,m)=>m.value}),
 deriveBinary({id:"quantity.range-final-fraction-of-one",left:numberRange,right:ofOne,out:eligibleRange,leftRequires:[is(slot(numberRange,"tailUnscaled"),true)],
  atMost:[{lower:tail("tailNumerator","tailDenominator"),upper:1,strict:true},{lower:"tailNumerator",upper:0,reverse:true,strict:true}],
  assign:{positive:fromLeft("positive")},selectedInputs:"both",realize:(_f,m,d)=>({...m.value,source:quantityExtent(m.value.source,d.value.last,"measured-fraction")})}),
 deriveBinary({id:"quantity.range-and-unit",left:eligibleRange,right:doseUnitTerm,out:bareMeasure,
  assign:{formUnit:fromRight("formUnit"),quantity:literal(true),positive:fromLeft("positive"),ocularPermit:fromRight("ocularPermit"),visitClassifier:fromRight("visitClassifier"),presentation:fromRight("presentation"),dimension:fromRight("dimension"),precision:literal("range")},selectedInputs:"both",
  realize:(_f,n,u)=>physical(n.value,u.value)})
]};
