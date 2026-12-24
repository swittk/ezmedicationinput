import {requiresOcularRoute} from "../anatomy/ocular-license";
import {anatomicalRouteRefinements} from "../anatomy/recipient";
import {deriveBinary,deriveUnary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {agree,is} from "../../kernel";
import {openActionSlots,routeAtom,routePhrase,routeTerm} from "./certified-ports";
import type {ClinicalAction} from "./terms";
import type {HpsgRouteFeature} from "../../../hpsg/signature";
import {forwardSlots} from "./slot-projection";

/** Filling a route and confirming the same intrinsic route are the two
 * substitutions of one optional variable. Neither can consume a second
 * explicit Route or reach backwards over an independent member. The Action
 * can already own an Amount or can acquire one later; no separate recipe. */
export function bindRoute(a:ClinicalAction,r:HpsgRouteFeature):ClinicalAction {
  return {...a,route:r,explicitRouteDaughter:r,receipts:[...a.receipts??[],r]};
}
const available=[is(slot(openActionSlots,"method"),true),is(slot(openActionSlots,"explicitRoute"),false)];
const after={...forwardSlots(),ocularPermit:literal(true),route:fromRight("route"),explicitRoute:literal(true)};
// The less specific stock gloss remains available when it is the only
// complete reading (e.g. IN daily). A genuine competing governed phrase
// can instead consume its own preposition. Neither scans a following noun.
export const nominateRoutes=(routePhrases:typeof routePhrase)=>[
 ...[false,true].map(homograph=>deriveUnary({id:"route.nominal/"+routeAtom.id+(homograph?"/governor-homograph":""),input:routeAtom,out:routeTerm,
  requires:[is(slot(routeAtom,"homograph"),homograph)],weight:homograph?-1:0,assign:{route:fromLeft("route")},selectedInputs:"left",realize:(_f,r)=>r.value})),
 deriveUnary({id:"route.nominal/"+routePhrases.id,input:routePhrases,out:routeTerm,assign:{route:fromLeft("route")},selectedInputs:"left",realize:(_f,r)=>r.value})];
const corroborate=(left:typeof openActionSlots,id:string)=>deriveBinary({id,left,right:routeTerm,out:openActionSlots,
    leftRequires:[is(slot(left,"method"),true),is(slot(left,"explicitRoute"),false)],unify:[agree(slot(left,"route"),slot(routeTerm,"route"))],assign:after,selectedInputs:"both",realize:(_f,l,r)=>bindRoute(l.value,r.value.route)});
export const routeEquations=[
  deriveBinary({id:"action.fill-route",left:openActionSlots,right:routeTerm,out:openActionSlots,
    leftRequires:[...available,is(slot(openActionSlots,"route"),null)],assign:after,selectedInputs:"both",realize:(_f,l,r)=>bindRoute(l.value,r.value.route)}),
  corroborate(openActionSlots,"action.unify-route"),corroborate(requiresOcularRoute,"action.satisfy-pending-route"),
 ...anatomicalRouteRefinements.map(({general,specific})=>deriveBinary({id:"action.refine-selected-site-route/"+general,left:openActionSlots,right:routeTerm,out:openActionSlots,
  leftRequires:[...available,is(slot(openActionSlots,"selectedSite"),true),is(slot(openActionSlots,"route"),general)],rightRequires:[is(slot(routeTerm,"route"),specific)],assign:after,selectedInputs:"both",realize:(_f,l,r)=>bindRoute(l.value,r.value.route)}))
];
