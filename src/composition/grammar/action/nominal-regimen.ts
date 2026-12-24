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
interface Place {source:Source;route:HpsgRouteFeature;site?:HpsgSiteFeature}
function regimen(n:LocalNominal,r?:Place):CompositionMember{
 const site=r?.site,quantity:HpsgDoseFeature={...n.dose!,attachmentClass:"administration",...(site?.distributive&&(site.administrationTargetCount??0)>1?{allocation:"per-target" as const}:{})},sourceRange=r?{start:Math.min(n.source.range.start,r.source.range.start),end:Math.max(n.source.range.end,r.source.range.end)}:n.source.range;
 return {key:r?[n.argument,r.source.first,r.source.last]:[n.argument],sourceRange,administration:{nominal:n.argument,quantity},
    synsem:{head:{dose:quantity,route:r?.route},valence:{nominalArgument:n.argument,...(site?{site:{...site,attachmentClass:"administration" as const}}:{})},cont:{clauseKind:"administration"}}};
}
/** A nominal prescription may identify its place by a separately stated
 * Route or an original, route-governed anatomical target. An unrelated Site
 * with no licensed route is not a medication holder. No verb is synthesized. */
const place=boundedPort<{siteIdentity:string|null;ocularPermit:boolean},Place>("action.nominal-place",{siteIdentity,ocularPermit:flag});
const assign={basis:literal("ordinary"),singularImmediate:literal(false),kind:literal("measured"),qualified:literal(false),timeAuthority:literal("external-member"),before:literal(true),after:literal(true),negative:literal("none")};
const physical=[is(slot(bareMeasure,"positive"),true),is(slot(bareMeasure,"visitClassifier"),false)];
// A genuine medication presentation plus affirmative visit timing is a complete
// nominal prescription. A mere maximum, duration, visit count or material is not.
const prescriptionAmount=boundedPort<{formUnit:string|null},LocalNominal>("action.nominal-dose-quantity",{formUnit:selectedFormUnit});
const quantityRole=(id:string,requires:typeof physical)=>deriveUnary({id:"quantity.prescription-nominal/"+id,input:bareMeasure,out:prescriptionAmount,
 requires:[...physical,...requires],assign:{formUnit:fromLeft("formUnit")},selectedInputs:"left",realize:(_f,n)=>n.value});
const occurrence=boundedPort<{singularImmediate:boolean},TimeValue>("time.prescribed-occurrence",{singularImmediate:oneOf(false,true)});
const role=(name:"cadence"|"position")=>deriveUnary({id:"time.prescribed-occurrence/"+name,input:standingTime,out:occurrence,
 requires:name==="cadence"?[is(slot(standingTime,"cadence"),true)]:[is(slot(standingTime,"cadence"),false),is(slot(standingTime,"position"),true)],
 assign:{singularImmediate},selectedInputs:"left",realize:(_f,t)=>t.value});
const timed={...assign,prescribedUnit:fromLeft("formUnit"),prescribedSite:literal(null),singularImmediate:fromRight("singularImmediate"),timeAuthority:literal("open-action")};
export const nominalRegimens=[role("cadence"),role("position"),
 quantityRole("presentation",[is(slot(bareMeasure,"presentation"),true)]),
 quantityRole("physical",[is(slot(bareMeasure,"presentation"),false),isOneOf(slot(bareMeasure,"dimension"),"mass","volume","biologic-activity")]),
 deriveUnary({id:"action.explicit-nominal-place",input:routeTerm,out:place,assign:{siteIdentity:literal(null),ocularPermit:literal(true)},selectedInputs:"left",realize:(_f,r)=>r.value}),
 deriveUnary({id:"anatomy.nominal-prescription-target",input:anatomicalPhrase,out:place,requires:[is(slot(anatomicalPhrase,"anchored"),true),isOneOf(slot(anatomicalPhrase,"hint"),...SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR)],assign:{siteIdentity:fromLeft("siteIdentity"),ocularPermit:fromLeft("ocularPermit")},selectedInputs:"left",realize:(_f,n)=>{
   const {source,site}=n.value,code=site!.routeHint!;return {source,site,route:{code,text:ROUTE_TEXT[code],sourceRange:site!.range}};
 }}),
 deriveBinary({id:"action.scheduled-presentation-nominal",left:prescriptionAmount,right:occurrence,out:measuredMemberPort,assign:timed,selectedInputs:"both",
  realize:(_f,n,t)=>realizeOwnedTime(regimen(n.value),t.value,n.value.argument,"administration")}),
 deriveBinary({id:"action.routed-measured-nominal",left:bareMeasure,right:place,out:measuredMemberPort,leftRequires:physical,excludes:{left:{ocularPermit:false},right:{ocularPermit:false}},assign:{...assign,prescribedUnit:fromLeft("formUnit"),prescribedSite:fromRight("siteIdentity")},selectedInputs:"both",realize:(_f,n,r)=>regimen(n.value,r.value)}),
 deriveBinary({id:"action.route-governs-measured-nominal",left:place,right:bareMeasure,out:measuredMemberPort,rightRequires:physical,excludes:{left:{ocularPermit:false},right:{ocularPermit:false}},assign:{...assign,prescribedUnit:fromRight("formUnit"),prescribedSite:fromLeft("siteIdentity")},selectedInputs:"both",realize:(_f,r,n)=>regimen(n.value,r.value)})];
