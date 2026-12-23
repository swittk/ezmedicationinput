import {deriveBinary,literal,slot} from "../../bounded";
import {is} from "../../kernel";
import {bareMeasure,routeTerm,measuredMemberPort} from "./certified-ports";
import type {CompositionMember} from "../../domain";
import type {HpsgDoseFeature,HpsgRouteFeature} from "../../../hpsg/signature";
import type {LocalNominal,Source} from "./terms";

/** Prescription NPs need no unexpressed Take. A real measured Amount and its
 * own explicit clinical Route form a nominal administration; cadence, a
 * comparison, a missing unit or the amount of a preparation is not one. */
function regimen(n:LocalNominal,r:{source:Source;route:HpsgRouteFeature}):CompositionMember{
 const quantity:HpsgDoseFeature={...n.dose!,attachmentClass:"administration"},sourceRange={start:Math.min(n.source.range.start,r.source.range.start),end:Math.max(n.source.range.end,r.source.range.end)};
 return {key:[n.argument,r.source.first,r.source.last],sourceRange,administration:{nominal:n.argument,quantity},
    synsem:{head:{dose:quantity,route:r.route},valence:{nominalArgument:n.argument},cont:{clauseKind:"administration"}}};
}
const assign={kind:literal("measured"),qualified:literal(false),timeAuthority:literal("external-member"),before:literal(true),after:literal(true),negative:literal("none")};
const physical=[is(slot(bareMeasure,"positive"),true),is(slot(bareMeasure,"visitClassifier"),false)];
export const nominalRegimens=[
 deriveBinary({id:"action.routed-measured-nominal",left:bareMeasure,right:routeTerm,out:measuredMemberPort,leftRequires:physical,assign,selectedInputs:"both",realize:(_f,n,r)=>regimen(n.value,r.value)}),
 deriveBinary({id:"action.route-governs-measured-nominal",left:routeTerm,right:bareMeasure,out:measuredMemberPort,rightRequires:physical,assign,selectedInputs:"both",realize:(_f,r,n)=>regimen(n.value,r.value)})];
