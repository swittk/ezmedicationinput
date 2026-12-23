import {standingTime,singularImmediate} from "../temporal/intersection";
import {realizeOwnedTime} from "../temporal/owned-time";
import {boundedPort,deriveBinary,deriveUnary,literal,fromRight,oneOf,slot} from "../../bounded";
import type {TimeValue} from "../temporal/values";
import {is} from "../../kernel";
import {bareMeasure,routeTerm,measuredMemberPort} from "./certified-ports";
import type {CompositionMember} from "../../domain";
import type {HpsgDoseFeature,HpsgRouteFeature} from "../../../hpsg/signature";
import type {LocalNominal,Source} from "./terms";

/** Prescription NPs need no unexpressed Take. A real measured Amount and its
 * own explicit clinical Route form a nominal administration. Without a Route,
 * a registered discrete dosage form also requires a genuine positive visit position or cadence. */
function regimen(n:LocalNominal,r?:{source:Source;route:HpsgRouteFeature}):CompositionMember{
 const quantity:HpsgDoseFeature={...n.dose!,attachmentClass:"administration"},sourceRange=r?{start:Math.min(n.source.range.start,r.source.range.start),end:Math.max(n.source.range.end,r.source.range.end)}:n.source.range;
 return {key:r?[n.argument,r.source.first,r.source.last]:[n.argument],sourceRange,administration:{nominal:n.argument,quantity},
    synsem:{head:{dose:quantity,route:r?.route},valence:{nominalArgument:n.argument},cont:{clauseKind:"administration"}}};
}
const assign={singularImmediate:literal(false),kind:literal("measured"),qualified:literal(false),timeAuthority:literal("external-member"),before:literal(true),after:literal(true),negative:literal("none")};
const physical=[is(slot(bareMeasure,"positive"),true),is(slot(bareMeasure,"visitClassifier"),false)];
// A genuine medication presentation plus affirmative visit timing is a complete
// nominal prescription. A mere maximum, duration, visit count or material is not.
const form=[...physical,is(slot(bareMeasure,"presentation"),true)];
const occurrence=boundedPort<{singularImmediate:boolean},TimeValue>("time.prescribed-occurrence",{singularImmediate:oneOf(false,true)});
const role=(name:"cadence"|"position")=>deriveUnary({id:"time.prescribed-occurrence/"+name,input:standingTime,out:occurrence,
 requires:name==="cadence"?[is(slot(standingTime,"cadence"),true)]:[is(slot(standingTime,"cadence"),false),is(slot(standingTime,"position"),true)],
 assign:{singularImmediate},selectedInputs:"left",realize:(_f,t)=>t.value});
const timed={...assign,singularImmediate:fromRight("singularImmediate"),timeAuthority:literal("open-action")};
export const nominalRegimens=[role("cadence"),role("position"),
 deriveBinary({id:"action.scheduled-presentation-nominal",left:bareMeasure,right:occurrence,out:measuredMemberPort,leftRequires:form,assign:timed,selectedInputs:"both",
  realize:(_f,n,t)=>realizeOwnedTime(regimen(n.value),t.value,n.value.argument,"administration")}),
 deriveBinary({id:"action.routed-measured-nominal",left:bareMeasure,right:routeTerm,out:measuredMemberPort,leftRequires:physical,assign,selectedInputs:"both",realize:(_f,n,r)=>regimen(n.value,r.value)}),
 deriveBinary({id:"action.route-governs-measured-nominal",left:routeTerm,right:bareMeasure,out:measuredMemberPort,rightRequires:physical,assign,selectedInputs:"both",realize:(_f,r,n)=>regimen(n.value,r.value)})];
