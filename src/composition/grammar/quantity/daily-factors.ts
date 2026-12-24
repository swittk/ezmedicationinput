import {boundedPort,deriveBinary,deriveUnary,slot,literal,fromLeft,fromRight} from "../../bounded";
import {is} from "../../kernel";
import type {Source} from "../action/terms";
import {number,marker,type NumberValue} from "./number-ports";
import {AdviceArgumentRole} from "../../../types";
import type {LocalNominal} from "../action/terms";
import {lexicalPerDose} from "../action/certified-ports";
import {routeTerm,registeredRoute} from "../action/certified-ports";
import type {RouteCode} from "../../../types";
import type {HpsgRouteFeature} from "../../../hpsg/signature";
import {openPostposedTime,occupiedRoleNames} from "../temporal/intersection";
import type {TimeValue} from "../temporal/values";

export const factorOperator=marker("quantity.multiplication-sign",new Set(["x","*","×"]));
export const timesFactor=boundedPort<{},{n:NumberValue;sign:Source}>("quantity.first-written-factor",{});
export const originalFactors=[deriveBinary({id:"quantity.original-first-factor",left:number,right:factorOperator,out:timesFactor,
 leftRequires:[is(slot(number,"precision"),"point"),is(slot(number,"positive"),true)],assign:{},selectedInputs:"both",realize:(_f,n,s)=>({n:n.value,sign:s.value})})];

/** A written scalar still has no dosage-form or unit. A real original
 * medication predicate or explicit administration route must select it. */
export function statedScalar(n:NumberValue):LocalNominal{
 const dose={value:n.value!};return {source:n.source,dose,argument:{role:AdviceArgumentRole.Amount,span:n.source.range,text:n.source.text,quantity:dose}};
}
export const scalarArgument=boundedPort<{},LocalNominal>("quantity.original-unitless-scalar",{});
const positive=[is(slot(number,"precision"),"point"),is(slot(number,"positive"),true)];
export const scalarArguments=[deriveUnary({id:"quantity.numeric-scalar",input:number,out:scalarArgument,requires:positive,assign:{},selectedInputs:"left",realize:(_f,n)=>statedScalar(n.value)}),
deriveBinary({id:"quantity.per-dose-scalar",left:lexicalPerDose,right:number,out:scalarArgument,rightRequires:positive,assign:{},selectedInputs:"right",realize:(_f,_p,n)=>statedScalar(n.value)})];
type Scalar={amount:LocalNominal;place?:{source:Source;route:HpsgRouteFeature}};
const layout={route:registeredRoute};
const selected=boundedPort<{route:RouteCode|null},Scalar>("quantity.scalar-with-place",layout);
export const countedScalar=boundedPort<{route:RouteCode|null},Scalar&{time:TimeValue}>("quantity.scalar-with-cadence",layout);
/** A naked numeral is not free-standing medication. The denominator is a
 * real independent cadence, not another dose, clock, or a container count. */
export const countedScalarRules=[
 deriveUnary({id:"quantity.scalar-pending-cadence",input:scalarArgument,out:selected,assign:{route:literal(null)},selectedInputs:"left",realize:(_f,n)=>({amount:n.value})}),
 deriveBinary({id:"quantity.scalar-original-route",left:scalarArgument,right:routeTerm,out:selected,assign:{route:fromRight("route")},selectedInputs:"both",realize:(_f,n,r)=>({amount:n.value,place:r.value})}),
 deriveBinary({id:"quantity.scalar-stated-cadence",left:selected,right:openPostposedTime,out:countedScalar,
  rightRequires:occupiedRoleNames.map(k=>is(slot(openPostposedTime,k),k==="cadence")),assign:{route:fromLeft("route")},selectedInputs:"both",realize:(_f,n,t)=>({...n.value,time:t.value})})
];
