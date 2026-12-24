import {keyParts} from "../../domain";
import {selectOcularCompatible,opaqueOcularConflict} from "./ocular-license";
import {anatomicalRouteRefinements} from "./recipient";
import type {GrammarFamily} from "../../family";
import {agree,is,isOneOf,present} from "../../kernel";
import {boundedPort,deriveBinary,finiteMeet,deriveUnary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {AdviceArgumentRole as R,type ParseOptions,type RouteCode} from "../../../types";
import {SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR} from "../../../hpsg/lexical-classes";
import {openActionSlots,forwardMeasured,primaryMeasured,measuredMemberPort,flag,siteIdentity,registeredRoute,siteSlots,type SiteSlot} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {bindSelectedSite} from "../action/site";
import {compartmentRoutes} from "./compartment";
import {ROUTE_TEXT} from "../../../maps";
import {siteSourceFamily,anatomicalPhrase,shorthandTarget} from "./certified-nominal";
import type {LocalNominal} from "../action/terms";

type Receiver={siteIdentity:string|null;ocularPermit:boolean;wants:SiteSlot;targetCountEligible:boolean;hint:RouteCode|null};
const offered=boundedPort<Receiver,LocalNominal>("anatomy.licensed-complement",{siteIdentity,ocularPermit:flag,wants:siteSlots,targetCountEligible:flag,hint:registeredRoute});
const roles=["direct","med-site","destination","locative","compartment"] as const;
const offer=roles.map(wants=>{
 const needsLocation=wants==="locative"||wants==="compartment",medication=wants==="med-site"||needsLocation;
 return deriveUnary({id:"anatomy.offer/"+wants,input:anatomicalPhrase,out:offered,
   requires:[...(needsLocation?[is(slot(anatomicalPhrase,"anchored"),true)]:[]),
    ...(wants==="compartment"?[is(slot(anatomicalPhrase,"compartment"),null)]:[])],
   assign:{siteIdentity:medication?fromLeft("siteIdentity"):literal(null),ocularPermit:medication?fromLeft("ocularPermit"):literal(true),targetCountEligible:medication?fromLeft("targetCountEligible"):literal(false),wants:literal(wants),hint:medication?fromLeft("hint"):literal(null)},
   selectedInputs:"left",realize:(_f,n)=>n.value});
});
const internal=deriveUnary({id:"anatomy.internal-compartment",input:anatomicalPhrase,out:offered,
  requires:[isOneOf(slot(anatomicalPhrase,"compartment"),...compartmentRoutes)],assign:{siteIdentity:fromLeft("siteIdentity"),ocularPermit:literal(true),targetCountEligible:fromLeft("targetCountEligible"),wants:literal("compartment"),hint:fromLeft("compartment")},selectedInputs:"left",realize:(_f,n)=>n.value});
const selected=agree(slot(openActionSlots,"siteSlot"),slot(offered,"wants"));
const qualified=isOneOf(slot(offered,"hint"),...SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR,...compartmentRoutes);
const unfilled=is(slot(openActionSlots,"selectedSite"),false);
const assign={...forwardSlots(),prescribedSite:fromRight("siteIdentity"),ocularPermit:finiteMeet("ocularPermit","ocularPermit",false,true),targetCountEligible:fromRight("targetCountEligible"),selectedSite:literal(true)};
function bind(f:{readonly siteSlot:SiteSlot;readonly route:RouteCode|null},a:{value:Parameters<typeof bindSelectedSite>[0]["action"]},n:{value:LocalNominal}){
 const h=a.value,action=f.route&&h.route?.code!==f.route?{...h,route:{code:f.route,text:ROUTE_TEXT[f.route],sourceRange:n.value.source.range}}:h;
 return bindSelectedSite({action},n.value,f.siteSlot==="destination"?R.Destination:R.Site);
}
/** One selected original noun discharges exactly one rightful head role.
 * A Route that the noun actually constrains is the ordinary optional-variable
 * operation: fill the available value or agree with its already bound value.
 * A mere body surface/vehicle, or the object of local care, does not donate a
 * new route. Amount, cadence and target cardinality are not extra daughters. */
const receive=[
 // A postposed original abbreviation may restate the one already selected site.
 // It adds no medication, scope, distribution or independent action.
 deriveBinary({id:"anatomy.corroborate-measured-address",left:primaryMeasured,right:shorthandTarget,out:measuredMemberPort,
   leftRequires:[present(slot(primaryMeasured,"prescribedSite"))],
   unify:[agree(slot(primaryMeasured,"prescribedSite"),slot(shorthandTarget,"siteIdentity"))],assign:forwardMeasured,selectedInputs:"both",
   realize:(_f,o,n)=>{const m=o.value,s=n.value.source,site={...m.synsem.valence.site!,restatedAt:s.range};
    return {...m,key:[...keyParts(m.key),s.first,s.last],sourceRange:{start:m.sourceRange.start,end:s.range.end},
      ...(m.tokenSpans?{tokenSpans:[...m.tokenSpans,{start:n.start,end:n.end}]}:{}),
      ...(m.selectedAction?{selectedAction:{...m.selectedAction,site,receipts:[...m.selectedAction.receipts??[],n.value]}}:{}),
      synsem:{...m.synsem,valence:{...m.synsem.valence,site}}};
   }}),
 // A fluid-licensed positive administration with its actual physical Amount
 // and a genuinely governed registered internal compartment establishes both
 // the original Site and its registered Route. A free landmark/skin surface,
 // caller's homographic non-compartment, tablet, care and negative do not.
 deriveBinary({id:"anatomy.administer-selected-fluid-into-compartment",left:openActionSlots,right:offered,out:openActionSlots,weight:1,
   leftRequires:[unfilled,is(slot(openActionSlots,"siteSlot"),"locative"),is(slot(openActionSlots,"use"),"medication"),is(slot(openActionSlots,"selectedAmount"),true),
    is(slot(openActionSlots,"carrierRuntime"),true),is(slot(openActionSlots,"route"),null)],
   rightRequires:[is(slot(offered,"wants"),"compartment"),isOneOf(slot(offered,"hint"),...compartmentRoutes)],
   assign:{...assign,route:fromRight("hint")},selectedInputs:"both",realize:bind}),
 deriveBinary({id:"anatomy.select-argument",left:openActionSlots,right:offered,out:openActionSlots,
   unify:[selected],leftRequires:[unfilled],rightRequires:[is(slot(offered,"hint"),null)],assign,selectedInputs:"both",realize:bind}),
 ...selectOcularCompatible({id:"anatomy.bind-available-route",left:openActionSlots,right:offered,out:openActionSlots,
   unify:[selected],leftRequires:[unfilled,is(slot(openActionSlots,"route"),null)],rightRequires:[qualified],
   assign:{...assign,route:fromRight("hint")},selectedInputs:"both",realize:bind}),
 ...selectOcularCompatible({id:"anatomy.agree-bound-route",left:openActionSlots,right:offered,out:openActionSlots,
   unify:[selected,agree(slot(openActionSlots,"route"),slot(offered,"hint"))],leftRequires:[unfilled],rightRequires:[qualified],assign,selectedInputs:"both",realize:bind}),
 ...anatomicalRouteRefinements.map(({general,specific})=>deriveBinary({id:"anatomy.retain-specific-route/"+general,left:openActionSlots,right:offered,out:openActionSlots,excludes:opaqueOcularConflict,
  unify:[selected],leftRequires:[unfilled,is(slot(openActionSlots,"route"),specific)],rightRequires:[is(slot(offered,"hint"),general)],assign,selectedInputs:"both",realize:bind}))
];
function anatomy(options?:ParseOptions):GrammarFamily{
 const family=siteSourceFamily(options);
 return {...family,configured:{catalogKeys:["siteCodeMap","context"],using:anatomy},phraseRules:[...family.phraseRules,...offer,internal,...receive]};
}
export const certifiedAnatomyGrammar=anatomy();
