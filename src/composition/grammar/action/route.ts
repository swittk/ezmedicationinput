import {deriveBinary,deriveUnary,fromLeft,fromRight,literal,slot} from "../../bounded";
import {agree,is} from "../../kernel";
import {actionSlots,routeAtom,routePhrase,routeTerm} from "./certified-ports";
import type {ClinicalAction} from "./terms";
import type {HpsgRouteFeature} from "../../../hpsg/signature";
import {forwardHead} from "./slot-projection";

/** Filling a route and confirming the same intrinsic route are the two
 * substitutions of one optional variable. Neither can consume a second
 * explicit Route or reach backwards over an independent member. The Action
 * can already own an Amount or can acquire one later; no separate recipe. */
function bindRoute(a:ClinicalAction,r:HpsgRouteFeature):ClinicalAction {
  return {...a,route:r,receipts:[...a.receipts??[],r]};
}
const available=[is(slot(actionSlots,"method"),true),is(slot(actionSlots,"explicitRoute"),false)];
const after={...forwardHead(),route:fromRight("route"),selectedAmount:fromLeft("selectedAmount"),basis:fromLeft("basis"),explicitRoute:literal(true)};
export const routeEquations=[
  ...[routeAtom,routePhrase].map(input=>deriveUnary({id:"route.nominal/"+input.id,input,out:routeTerm,assign:{route:fromLeft("route")},selectedInputs:"left",realize:(_f,r)=>r.value})),
  deriveBinary({id:"action.fill-route",left:actionSlots,right:routeTerm,out:actionSlots,
    leftRequires:[...available,is(slot(actionSlots,"route"),null)],assign:after,selectedInputs:"both",realize:(_f,l,r)=>bindRoute(l.value,r.value.route)}),
  deriveBinary({id:"action.unify-route",left:actionSlots,right:routeTerm,out:actionSlots,
    leftRequires:available,unify:[agree(slot(actionSlots,"route"),slot(routeTerm,"route"))],
    assign:after,selectedInputs:"both",realize:(_f,l,r)=>bindRoute(l.value,r.value.route)})
];
