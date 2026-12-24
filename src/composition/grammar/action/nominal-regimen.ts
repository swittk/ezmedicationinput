import {selectedFormUnit} from "../quantity/unit";
import {anatomicalPhrase} from "../anatomy/certified-nominal";
import {SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR} from "../../../hpsg/lexical-classes";
import {ROUTE_TEXT} from "../../../maps";
import {standingTime,singularImmediate} from "../temporal/intersection";
import {realizeOwnedTime} from "../temporal/owned-time";
import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,oneOf,literal,slot} from "../../bounded";
import type {TimeValue} from "../temporal/values";
import {is,isOneOf} from "../../kernel";
import {siteIdentity,flag,bareMeasure,routeTerm,measuredMemberPort} from "./certified-ports";
import type {CompositionMember} from "../../domain";
import type {HpsgDoseFeature,HpsgRouteFeature,HpsgSiteFeature} from "../../../hpsg/signature";
import type {LocalNominal,Source} from "./terms";

/** Prescription NPs need no unexpressed Take. A real measured Amount and its
 * own explicit clinical Route form a nominal administration. Without a Route,
 * a measured physical quantity or registered discrete form requires a genuine visit position or cadence. */
interface Place {source:Source;route?:HpsgRouteFeature;site?:HpsgSiteFeature}
function regimen(n:LocalNominal,r?:Place):CompositionMember{
 const site=r?.site,quantity:HpsgDoseFeature={...n.dose!,attachmentClass:"administration",...(site?.distributive&&(site.administrationTargetCount??0)>1?{allocation:"per-target" as const}:{})},sourceRange=r?{start:Math.min(n.source.range.start,r.source.range.start),end:Math.max(n.source.range.end,r.source.range.end)}:n.source.range;
 return {key:r?[n.argument,r.source.first,r.source.last]:[n.argument],sourceRange,administration:{nominal:n.argument,quantity},
    synsem:{head:{dose:quantity,route:r?.route},valence:{nominalArgument:n.argument,...(site?{site:{...site,attachmentClass:"administration" as const}}:{})},cont:{clauseKind:"administration"}}};
}
/** A nominal prescription may identify its place by a separately stated
 * Route or an original, route-governed anatomical target. An unrelated Site
 * with no licensed route is not a medication holder. No verb is synthesized. */
const place=boundedPort<{siteIdentity:string|null;ocularPermit:boolean;role:"target"|"route"},Place>("action.nominal-place",{siteIdentity,ocularPermit:flag,role:oneOf("target","route")});
const assign={methodIdentity:literal(null),basis:literal("ordinary"),kind:literal("measured"),qualified:literal(false),before:literal(true),after:literal(true),negative:literal("none")};
const physical=[is(slot(bareMeasure,"positive"),true),is(slot(bareMeasure,"visitClassifier"),false)];
// The original nominal remains the one recipient until its independently
// selected Place and Time slots close. A prescribed form or physical amount
// with a visit can own an explicit non-route Site (e.g. hair); that Site,
// like a course duration alone, cannot turn an arbitrary count into medicine.
type Noun={amount:LocalNominal;place?:Place;time?:TimeValue};
type Slots={formUnit:string|null;ocularPermit:boolean;form:boolean;place:"none"|"target"|"route";siteIdentity:string|null;timeAuthority:"open-action"|"external-member";singularImmediate:boolean};
const slots={formUnit:selectedFormUnit,ocularPermit:flag,form:flag,place:oneOf("none","target","route"),siteIdentity,timeAuthority:oneOf("open-action","external-member"),singularImmediate:flag};
const nominal=boundedPort<Slots,Noun>("action.open-prescription-nominal",slots);
const forward=(f:typeof fromLeft)=>({formUnit:f("formUnit"),ocularPermit:f("ocularPermit"),form:f("form"),place:f("place"),siteIdentity:f("siteIdentity"),timeAuthority:f("timeAuthority"),singularImmediate:f("singularImmediate")});
const quantityRole=(id:string,requires:typeof physical,form:boolean)=>deriveUnary({id:"quantity.prescription-nominal/"+id,input:bareMeasure,out:nominal,requires:[...physical,...requires],assign:{formUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),form:literal(form),place:literal("none"),siteIdentity:literal(null),timeAuthority:literal("external-member"),singularImmediate:literal(false)},selectedInputs:"left",realize:(_f,n)=>({amount:n.value})});
const occurrence=boundedPort<{singularImmediate:boolean},TimeValue>("time.prescribed-occurrence",{singularImmediate:flag});
const role=(name:"cadence"|"position")=>deriveUnary({id:"time.prescribed-occurrence/"+name,input:standingTime,out:occurrence,
 requires:name==="cadence"?[is(slot(standingTime,"cadence"),true)]:[is(slot(standingTime,"cadence"),false),is(slot(standingTime,"position"),true)],
 assign:{singularImmediate},selectedInputs:"left",realize:(_f,t)=>t.value});
const ocular={left:{ocularPermit:false},right:{ocularPermit:false}} as const;
// Both directions fill the same original slot and use the same completed
// amount. Positive timing never retargets a previously selected place.
const select=(fronted:boolean)=>{
 const f=fronted?fromRight:fromLeft,r=fronted?fromLeft:fromRight,assign={...forward(f),siteIdentity:r("siteIdentity"),place:r("role")};
 const empty=[is(slot(nominal,"place"),"none")];
 return fronted?deriveBinary({id:"action.route-governs-measured-nominal",left:place,right:nominal,out:nominal,rightRequires:empty,excludes:ocular,
 assign,selectedInputs:"both",realize:(_f,s,n)=>({...n.value,place:s.value})}):
 deriveBinary({id:"action.place-fills-nominal",left:nominal,right:place,out:nominal,leftRequires:empty,excludes:ocular,
 assign,selectedInputs:"both",realize:(_f,n,s)=>({...n.value,place:s.value})});
};
function publish(n:Noun){const m=regimen(n.amount,n.place);return n.time?realizeOwnedTime(m,n.time,n.amount.argument,"administration"):m;}
export const nominalRegimens=[role("cadence"),role("position"),
 quantityRole("presentation",[is(slot(bareMeasure,"presentation"),true)],true),
 quantityRole("physical",[is(slot(bareMeasure,"presentation"),false),isOneOf(slot(bareMeasure,"dimension"),"mass","volume","biologic-activity","weight-adjusted-active")],true),
 quantityRole("needs-route",[is(slot(bareMeasure,"presentation"),false),is(slot(bareMeasure,"dimension"),"administration-unit")],false),
 deriveUnary({id:"action.explicit-nominal-place",input:routeTerm,out:place,assign:{siteIdentity:literal(null),ocularPermit:literal(true),role:literal("route")},selectedInputs:"left",realize:(_f,r)=>r.value}),
 deriveUnary({id:"anatomy.nominal-prescription-target",input:anatomicalPhrase,out:place,requires:[is(slot(anatomicalPhrase,"anchored"),true),isOneOf(slot(anatomicalPhrase,"hint"),...SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR)],assign:{siteIdentity:fromLeft("siteIdentity"),ocularPermit:fromLeft("ocularPermit"),role:literal("route")},selectedInputs:"left",realize:(_f,n)=>{
   const {source,site}=n.value,code=site!.routeHint!;return {source,site,route:{code,text:ROUTE_TEXT[code],sourceRange:site!.range}};
 }}),
 deriveUnary({id:"anatomy.nominal-governed-target",input:anatomicalPhrase,out:place,requires:[is(slot(anatomicalPhrase,"anchored"),true),is(slot(anatomicalPhrase,"hint"),null)],
  assign:{siteIdentity:fromLeft("siteIdentity"),ocularPermit:fromLeft("ocularPermit"),role:literal("target")},selectedInputs:"left",realize:(_f,n)=>({source:n.value.source,site:n.value.site})}),
 select(false),select(true),
 // A routed, untimed nominal already exposes its own standing Time aperture
 // through the common measured-member receiver. Do not receive it twice.
 deriveBinary({id:"action.scheduled-presentation-nominal",left:nominal,right:occurrence,out:nominal,leftRequires:[is(slot(nominal,"form"),true),is(slot(nominal,"timeAuthority"),"external-member"),isOneOf(slot(nominal,"place"),"none","target")],
   assign:{...forward(fromLeft),timeAuthority:literal("open-action"),singularImmediate:fromRight("singularImmediate")},selectedInputs:"both",realize:(_f,n,t)=>({...n.value,time:t.value})}),
 deriveUnary({id:"action.routed-measured-nominal",input:nominal,out:measuredMemberPort,requires:[is(slot(nominal,"place"),"route")],
  assign:{...assign,prescribedUnit:fromLeft("formUnit"),prescribedSite:fromLeft("siteIdentity"),singularImmediate:fromLeft("singularImmediate"),timeAuthority:fromLeft("timeAuthority")},selectedInputs:"left",realize:(_f,n)=>publish(n.value)}),
 deriveUnary({id:"action.timed-prescription-nominal",input:nominal,out:measuredMemberPort,requires:[is(slot(nominal,"form"),true),is(slot(nominal,"timeAuthority"),"open-action"),isOneOf(slot(nominal,"place"),"none","target")],
  assign:{...assign,prescribedUnit:fromLeft("formUnit"),prescribedSite:fromLeft("siteIdentity"),singularImmediate:fromLeft("singularImmediate"),timeAuthority:literal("open-action")},selectedInputs:"left",realize:(_f,n)=>publish(n.value)})];
