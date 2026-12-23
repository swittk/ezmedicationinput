import {standingTime} from "../temporal/intersection";
import {realizeOwnedTime} from "../temporal/owned-time";
import {deriveBinary,literal,slot} from "../../bounded";
import {is} from "../../kernel";
import {bareMeasure,routeTerm,measuredMemberPort} from "./certified-ports";
import type {CompositionMember} from "../../domain";
import type {HpsgDoseFeature,HpsgRouteFeature} from "../../../hpsg/signature";
import type {LocalNominal,Source} from "./terms";

/** Prescription NPs need no unexpressed Take. A real measured Amount and its
 * own explicit clinical Route form a nominal administration. Without a Route,
 * a registered discrete dosage form also requires a genuine positive cadence. */
function regimen(n:LocalNominal,r?:{source:Source;route:HpsgRouteFeature}):CompositionMember{
 const quantity:HpsgDoseFeature={...n.dose!,attachmentClass:"administration"},sourceRange=r?{start:Math.min(n.source.range.start,r.source.range.start),end:Math.max(n.source.range.end,r.source.range.end)}:n.source.range;
 return {key:r?[n.argument,r.source.first,r.source.last]:[n.argument],sourceRange,administration:{nominal:n.argument,quantity},
    synsem:{head:{dose:quantity,route:r?.route},valence:{nominalArgument:n.argument},cont:{clauseKind:"administration"}}};
}
const assign={kind:literal("measured"),qualified:literal(false),timeAuthority:literal("external-member"),before:literal(true),after:literal(true),negative:literal("none")};
const physical=[is(slot(bareMeasure,"positive"),true),is(slot(bareMeasure,"visitClassifier"),false)];
// A genuine medication presentation plus affirmative cadence is a complete
// nominal prescription. A mere maximum, duration, visit count or material is not.
const form=[...physical,is(slot(bareMeasure,"presentation"),true)];
const cadence=[is(slot(standingTime,"cadence"),true)];
const timed={...assign,timeAuthority:literal("open-action")};
export const nominalRegimens=[
 deriveBinary({id:"action.scheduled-presentation-nominal",left:bareMeasure,right:standingTime,out:measuredMemberPort,leftRequires:form,rightRequires:cadence,assign:timed,selectedInputs:"both",
  realize:(_f,n,t)=>realizeOwnedTime(regimen(n.value),t.value,n.value.argument,"administration")}),
 deriveBinary({id:"action.routed-measured-nominal",left:bareMeasure,right:routeTerm,out:measuredMemberPort,leftRequires:physical,assign,selectedInputs:"both",realize:(_f,n,r)=>regimen(n.value,r.value)}),
 deriveBinary({id:"action.route-governs-measured-nominal",left:routeTerm,right:bareMeasure,out:measuredMemberPort,rightRequires:physical,assign,selectedInputs:"both",realize:(_f,r,n)=>regimen(n.value,r.value)})];
