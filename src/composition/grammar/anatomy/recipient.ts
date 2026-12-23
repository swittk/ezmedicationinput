import {SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR} from "../../../hpsg/lexical-classes";
import {ROUTE_TEXT} from "../../../maps";
import type {HpsgSiteFeature,HpsgDoseFeature,HpsgRouteFeature} from "../../../hpsg/signature";
import type {ClinicalAction} from "../action/terms";

/** The route of the original selected surface; not every body surface or
 * anatomical landmark is a route of drug administration. */
export function anatomicalRoute(s:HpsgSiteFeature) {
  return s.routeHint && SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR.has(s.routeHint) && !s.spatialRelation
    ? s.routeHint : undefined;
}

/** Both daughters are selected by this exact head. Natural transformations
 * of its frame preserve the relation in discharge(); no geometric span
 * overlap, peer amount, ordinal, or independent search can establish it. */
export function selectedRecipient(a:ClinicalAction,dose:HpsgDoseFeature|undefined) {
  const site=a.site;
  if(!site || !dose || site.actionOwner!==a.frame || dose.actionBinding?.frame!==a.frame ||
      dose.actionBinding.preparation || dose.attachmentClass!=="administration")return {site,dose,route:a.route};
  const source=anatomicalRoute(site),code=source??a.method?.defaultRoute;
  const route:HpsgRouteFeature|undefined=a.route??(code?{code,text:ROUTE_TEXT[code],sourceRange:source?site.range:a.method?.sourceRange}:undefined);
  const target=site.attachmentClass==="administration"?site:{...site,attachmentClass:"administration" as const};
  const allocation=dose.allocation??(target.distributive && (target.administrationTargetCount??0)>1 ? "per-target" :
    target.coordination?.targets.length ? a.definition.defaultGroupedDoseAllocation : undefined);
  return {site:target,route,dose:allocation===dose.allocation?dose:{...dose,allocation}};
}
