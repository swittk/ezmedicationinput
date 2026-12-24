import {compartmentMethod} from "./compartment";
import {definitionCanRepresentPrimaryAdministration} from "../../../instruction-action-terminology";
import {SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR} from "../../../hpsg/lexical-classes";
import {RouteCode} from "../../../types";
import {ROUTE_TEXT} from "../../../maps";
import type {HpsgSiteFeature,HpsgDoseFeature,HpsgRouteFeature} from "../../../hpsg/signature";
import type {ClinicalAction} from "../action/terms";

/** Intrinsic complete-complement port. A generic administration needs an
 * actual locative or registered route; coverage of the same surface alone
 * does not make it a destination for a drug. */
export function siteSelectionRole(d:ClinicalAction["definition"],m:ClinicalAction["method"]){
 const profile=d.argumentParser;
 return profile==="theme-destination-amount"||profile==="amount-material-destination"?"destination":
   d.applicationVerb||profile==="site"||profile==="site-relation"||m?.usesSiteRoute?
     d.definesDose&&definitionCanRepresentPrimaryAdministration(d)?"med-site":"direct":
   d.semanticClass==="administration"?(compartmentMethod(m?.coding)?"compartment":"locative"):"none";
}

/** The route of the original selected surface; not every body surface or
 * anatomical landmark is a route of drug administration. */
export function anatomicalRoute(s:Pick<HpsgSiteFeature,"routeHint"|"spatialRelation">) {
  return s.routeHint && SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR.has(s.routeHint) && !s.spatialRelation
    ? s.routeHint : undefined;
}

/** Both daughters are selected by this exact head. Natural transformations
 * of its frame preserve the relation in discharge(); no geometric span
 * overlap, peer amount, ordinal, or independent search can establish it. */
export function selectedRecipient(a:ClinicalAction,dose:HpsgDoseFeature|undefined) {
  const site=a.site;
  if(!dose || dose.actionBinding?.frame!==a.frame || dose.actionBinding.preparation ||
      dose.attachmentClass!=="administration")return {site,dose,route:a.route};
  // A qualified physical form is a default on its actual measured recipient,
  // not an explicit Route slot, and not evidence about any other Action.
  const ownRoute=a.route??a.selectedQuantity?.formRoute;
  if(!site || site.actionOwner!==a.frame)return {site,dose,route:ownRoute};
  const source=anatomicalRoute(site),code=source??a.method?.defaultRoute;
  const route:HpsgRouteFeature|undefined=ownRoute??(code?{code,text:ROUTE_TEXT[code],sourceRange:source?site.range:a.method?.sourceRange}:undefined);
  const target=site.attachmentClass==="administration"?site:{...site,attachmentClass:"administration" as const};
  const allocation=dose.allocation??(target.distributive && (target.administrationTargetCount??0)>1 ? "per-target" :
    target.coordination?.targets.length ? a.definition.defaultGroupedDoseAllocation : undefined);
  return {site:target,route,dose:allocation===dose.allocation?dose:{...dose,allocation}};
}

/** Establish cross-slot receipt exactly once both actual complements exist;
 * never ask a projector to synthesize a site, route or medication count. */
export function completeRecipient(a:ClinicalAction):ClinicalAction{
 const x=selectedRecipient(a,a.amount);
 return x.site===a.site&&x.dose===a.amount&&x.route===a.route?a:{...a,site:x.site,amount:x.dose,route:x.route};
}

/** A general eye Site is compatible with a separately selected specific
 * ocular route; the anatomical hint must not erase the vitreous route. */
export const anatomicalRouteRefinements=Array.from([RouteCode["Ophthalmic route"],RouteCode["Ocular route (qualifier value)"]],general=>({general,specific:RouteCode["Intravitreal route (qualifier value)"]}));
