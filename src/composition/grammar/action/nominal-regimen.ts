import {bindBareCourse} from "../temporal/bare-course";
import {selectedFormUnit} from "../quantity/unit";
import {anatomicalPhrase} from "../anatomy/certified-nominal";
import {SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR} from "../../../hpsg/lexical-classes";
import {ROUTE_TEXT} from "../../../maps";
import {openPostposedTime,preposedTime,roleEquations,roleLayout,type Occupancy} from "../temporal/intersection";
import {completedIndication,beforeIndication} from "../indication/observation-ports";
import {withSelectedIndication,type Indication} from "../indication/meaning";
import {realizeOwnedTime} from "../temporal/owned-time";
import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,oneOf,literal,slot} from "../../bounded";
import {refineExposedTime} from "../temporal/fronted-owner";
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
    synsem:{head:{dose:quantity,route:r?.route??n.formRoute},valence:{nominalArgument:n.argument,...(site?{site:{...site,attachmentClass:"administration" as const}}:{})},cont:{clauseKind:"administration"}}};
}
/** A nominal prescription may identify its place by a separately stated
 * Route or an original, route-governed anatomical target. An unrelated Site
 * with no licensed route is not a medication holder. No verb is synthesized. */
const place=boundedPort<{siteIdentity:string|null;ocularPermit:boolean;role:"target"|"route"},Place>("action.nominal-place",{siteIdentity,ocularPermit:flag,role:oneOf("target","route")});
const assign={methodIdentity:literal(null),basis:literal("ordinary"),kind:literal("measured"),qualified:fromLeft("need"),before:literal(true),after:literal(true),negative:literal("none")};
const physical=[is(slot(bareMeasure,"positive"),true),is(slot(bareMeasure,"visitClassifier"),false)];
// The original nominal remains the one recipient until its independently
// selected Place and Time slots close. A prescribed form or physical amount
// with a visit can own an explicit non-route Site (e.g. hair); that Site,
// like a course duration alone, cannot turn an arbitrary count into medicine.
type Noun={amount:LocalNominal;place?:Place;time?:TimeValue;need?:Indication};
type Slots=Occupancy&{need:boolean;fringe:boolean;formUnit:string|null;ocularPermit:boolean;form:boolean;place:"none"|"target"|"route";siteIdentity:string|null;timeAuthority:"open-action"|"external-member";singularImmediate:boolean};
const slots={...roleLayout,need:flag,fringe:flag,formUnit:selectedFormUnit,ocularPermit:flag,form:flag,place:oneOf("none","target","route"),siteIdentity,timeAuthority:oneOf("open-action","external-member"),singularImmediate:flag};
const nominal=boundedPort<Slots,Noun>("action.open-prescription-nominal",slots);
const forward=(f:typeof fromLeft)=>({...roleEquations(f),need:f("need"),fringe:f("fringe"),formUnit:f("formUnit"),ocularPermit:f("ocularPermit"),form:f("form"),place:f("place"),siteIdentity:f("siteIdentity"),timeAuthority:f("timeAuthority"),singularImmediate:f("singularImmediate")});
const quantityRole=(id:string,requires:typeof physical,form:boolean)=>deriveUnary({id:"quantity.prescription-nominal/"+id,input:bareMeasure,out:nominal,requires:[...physical,...requires],assign:{...roleEquations(()=>literal(false)),need:literal(false),fringe:literal(false),formUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),form:literal(form),place:literal("none"),siteIdentity:literal(null),timeAuthority:literal("external-member"),singularImmediate:literal(false)},selectedInputs:"left",realize:(_f,n)=>({amount:n.value})});
const ocular={left:{ocularPermit:false},right:{ocularPermit:false}} as const;
// Both directions fill the same original slot and use the same completed
// amount. Positive timing never retargets a previously selected place.
const select=(fronted:boolean)=>{
 const f=fronted?fromRight:fromLeft,r=fronted?fromLeft:fromRight,assign={...forward(f),siteIdentity:r("siteIdentity"),place:r("role")};
 assign.fringe=literal(true);
 const empty=[is(slot(nominal,"place"),"none")];
 return fronted?deriveBinary({id:"action.route-governs-measured-nominal",left:place,right:nominal,out:nominal,rightRequires:empty,excludes:ocular,
 assign,selectedInputs:"both",realize:(_f,s,n)=>({...n.value,place:s.value})}):
 deriveBinary({id:"action.place-fills-nominal",left:nominal,right:place,out:nominal,leftRequires:empty,excludes:ocular,
 assign,selectedInputs:"both",realize:(_f,n,s)=>({...n.value,place:s.value})});
};
function publish(n:Noun){const m=regimen(n.amount,n.place);return withSelectedIndication(n.time?realizeOwnedTime(m,n.time,n.amount.argument,"administration"):m,n.need);}
const emptyTime=is(slot(nominal,"timeAuthority"),"external-member"),emptyNeed=is(slot(nominal,"need"),false);
const first=(owner:typeof fromLeft,t:typeof fromLeft)=>({...forward(owner),...roleEquations(t),timeAuthority:literal("open-action"),fringe:literal(false),singularImmediate:t("singularImmediate")});
const preservedNeed=(s:typeof fromLeft)=>({...forward(s),need:literal(true),fringe:literal(true)});
export const nominalRegimens=[
 quantityRole("presentation",[is(slot(bareMeasure,"presentation"),true)],true),
 quantityRole("physical",[is(slot(bareMeasure,"presentation"),false),isOneOf(slot(bareMeasure,"dimension"),"mass","volume","biologic-activity","weight-adjusted-active")],true),
 quantityRole("needs-route",[is(slot(bareMeasure,"presentation"),false),is(slot(bareMeasure,"dimension"),"administration-unit")],false),
 deriveUnary({id:"action.explicit-nominal-place",input:routeTerm,out:place,assign:{siteIdentity:literal(null),ocularPermit:literal(true),role:literal("route")},selectedInputs:"left",realize:(_f,r)=>r.value}),
 deriveUnary({id:"anatomy.nominal-prescription-target",input:anatomicalPhrase,out:place,requires:[is(slot(anatomicalPhrase,"anchored"),true),isOneOf(slot(anatomicalPhrase,"hint"),...SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR)],assign:{siteIdentity:fromLeft("siteIdentity"),ocularPermit:fromLeft("ocularPermit"),role:literal("route")},selectedInputs:"left",realize:(_f,n)=>{
   const {source,site}=n.value,code=site!.routeHint!;return {source,site,route:{code,text:ROUTE_TEXT[code],sourceRange:site!.range}};
 }}),
 // An explicit visit licenses the measured noun, not its Site. A true
 // original unrouted anatomical NP may therefore fill its target even
 // without a preposition; it cannot close a prescription on its own.
 deriveUnary({id:"anatomy.nominal-unrouted-target",input:anatomicalPhrase,out:place,requires:[is(slot(anatomicalPhrase,"hint"),null)],
  assign:{siteIdentity:fromLeft("siteIdentity"),ocularPermit:fromLeft("ocularPermit"),role:literal("target")},selectedInputs:"left",realize:(_f,n)=>({source:n.value.source,site:n.value.site})}),
 select(false),select(true),
 // Local slots stay on the noun until it closes. The same registered
 // admissible Time union is used whether a Need or a Place separates them.
 deriveBinary({id:"action.scheduled-presentation-nominal",left:nominal,right:openPostposedTime,out:nominal,leftRequires:[emptyTime],
  assign:{...first(fromLeft,fromRight),fringe:fromRight("sourceClosed")},selectedInputs:"both",realize:(_f,n,t)=>({...n.value,time:t.value})}),
 deriveBinary({id:"action.fronted-prescription-nominal-time",left:preposedTime,right:nominal,out:nominal,rightRequires:[emptyTime],
  assign:first(fromRight,fromLeft),selectedInputs:"both",realize:(_f,t,n)=>({...n.value,time:t.value})}),
 bindBareCourse({id:"bound.unmarked-prescription-nominal",port:nominal,
  eligible:[is(slot(nominal,"timeAuthority"),"open-action"),is(slot(nominal,"course"),false)],
  assign:{...forward(fromLeft),course:literal(true),singularImmediate:literal(false),fringe:literal(false)},time:n=>n.time,bind:(n,t)=>({...n,time:t})}),
 refineExposedTime({id:"time.refine-exposed-nominal",port:nominal,eligible:[is(slot(nominal,"timeAuthority"),"open-action"),is(slot(nominal,"fringe"),true)],
  filled:roles=>({...forward(fromLeft),...roles,singularImmediate:literal(false),fringe:literal(false)}),
  original:n=>n.time!,joined:(n,t)=>({...n,time:t})}),
 deriveBinary({id:"indication.postposed-prescription-nominal",left:nominal,right:completedIndication,out:nominal,leftRequires:[emptyNeed],
  assign:preservedNeed(fromLeft),selectedInputs:"both",realize:(_f,n,r)=>({...n.value,need:r.value})}),
 deriveBinary({id:"indication.fronted-prescription-nominal",left:beforeIndication,right:nominal,out:nominal,rightRequires:[emptyNeed],
  assign:preservedNeed(fromRight),selectedInputs:"both",realize:(_f,r,n)=>({...n.value,need:r.value})}),
 ...([false,true] as const).map(timed=>deriveUnary({id:"action.routed-measured-nominal"+(timed?"/timed":""),input:nominal,out:measuredMemberPort,requires:[is(slot(nominal,"place"),"route"),is(slot(nominal,"timeAuthority"),timed?"open-action":"external-member")],
  assign:{...assign,prescribedUnit:fromLeft("formUnit"),prescribedSite:fromLeft("siteIdentity"),singularImmediate:fromLeft("singularImmediate"),timeAuthority:literal(timed?"open-action":"nominal-choice")},selectedInputs:"left",realize:(_f,n)=>publish(n.value)})),
 ...(["cadence","position"] as const).map(name=>deriveUnary({id:"action.timed-prescription-nominal"+(name==="position"?"/position":""),input:nominal,out:measuredMemberPort,requires:[is(slot(nominal,"form"),true),is(slot(nominal,name),true),...(name==="position"?[is(slot(nominal,"cadence"),false)]:[]),isOneOf(slot(nominal,"place"),"none","target")],
  assign:{...assign,prescribedUnit:fromLeft("formUnit"),prescribedSite:fromLeft("siteIdentity"),singularImmediate:fromLeft("singularImmediate"),timeAuthority:literal("open-action")},selectedInputs:"left",realize:(_f,n)=>publish(n.value)}))];
