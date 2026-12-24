import {number as numericDailyFactor} from "../quantity/number-ports";
import {timesFactor,originalFactors,countedScalar,statedScalar} from "../quantity/daily-factors";
import {governedSubstance,type GovernedSubstance} from "../material/operand";
import {accompanyMember} from "../material/meaning";
import {medicationPresentationUnits} from "../../../unit-lexicon";
import {overtCommandRegion} from "../coordination/overt-command";
import {otherDays,relativeDayArm,outstandingDayRef,partition,type Arm,type Remaining} from "../coordination/weekday-contrast";
import {bindBareCourse} from "../temporal/bare-course";
import {formConnection,formOnset,type FormConnection} from "./form-obligation";
import {AdviceArgumentRole,FhirPeriodUnit} from "../../../types";
import {selectedFormUnit} from "../quantity/unit";
import {anatomicalPhrase} from "../anatomy/certified-nominal";
import {SITE_ROUTE_HINTS_ALLOWED_IN_GRAMMAR} from "../../../hpsg/lexical-classes";
import {ROUTE_TEXT} from "../../../maps";
import {selectedUnion,openPostposedTime,preposedTime,roleEquations,roleLayout,type Occupancy} from "../temporal/intersection";
import {completedIndication,beforeIndication} from "../indication/observation-ports";
import {withSelectedIndication,type Indication} from "../indication/meaning";
import {realizeOwnedTime} from "../temporal/owned-time";
import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,oneOf,literal,slot} from "../../bounded";
import {refineExposedTime} from "../temporal/fronted-owner";
import {TimeSlot,type TimeValue} from "../temporal/values";
import {is,isOneOf,present,type Port} from "../../kernel";
import {siteIdentity,flag,bareMeasure,routeTerm,primaryMeasured} from "./certified-ports";
import {keyParts,type CompositionMember,type ControlMarker} from "../../domain";
import type {HpsgDoseFeature,HpsgRouteFeature,HpsgSiteFeature} from "../../../hpsg/signature";
import type {LocalNominal,Source} from "./terms";

/** Prescription NPs need no unexpressed Take. A real measured Amount and its
 * own explicit clinical Route form a nominal administration. Without a Route,
 * a measured physical quantity or registered discrete form requires a genuine visit position or cadence. */
interface Place {source:Source;route?:HpsgRouteFeature;site?:HpsgSiteFeature}
function nominalAdministration(n:LocalNominal,r?:Place):CompositionMember{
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
export type Noun={amount:LocalNominal;accompaniment?:GovernedSubstance;relativeDay?:Remaining;ellipsis?:{marker:ControlMarker;start:number};place?:Place;time?:TimeValue;need?:Indication};
type Slots=Occupancy&{accompaniment:boolean;relative:boolean;need:boolean;fringe:boolean;formUnit:string|null;ocularPermit:boolean;form:"prescribed"|"route-only"|FormConnection;place:"none"|"target"|"route";siteIdentity:string|null;timeAuthority:"open-action"|"external-member";singularImmediate:boolean};
const slots={...roleLayout,accompaniment:flag,relative:flag,need:flag,fringe:flag,formUnit:selectedFormUnit,ocularPermit:flag,form:oneOf("prescribed","route-only","and","or","then"),place:oneOf("none","target","route"),siteIdentity,timeAuthority:oneOf("open-action","external-member"),singularImmediate:flag};
export const nominal=boundedPort<Slots,Noun>("action.open-prescription-nominal",slots);
/** Both daughters of an unmarked measured series must independently own
 * their actual stated amount and visit position; neither a bare amount
 * nor a duration supplies that evidence. Both headed and nominal forms
 * publish the same grammatical role without inventing a governing verb. */
export const positionedAmount=boundedPort<{},CompositionMember>("coordinate.independently-positioned-amount",{});

const forward=(f:typeof fromLeft)=>({...roleEquations(f),accompaniment:f("accompaniment"),relative:f("relative"),need:f("need"),fringe:f("fringe"),formUnit:f("formUnit"),ocularPermit:f("ocularPermit"),form:f("form"),place:f("place"),siteIdentity:f("siteIdentity"),timeAuthority:f("timeAuthority"),singularImmediate:f("singularImmediate")});
const nounStart={...roleEquations(()=>literal(false)),accompaniment:literal(false),relative:literal(false),need:literal(false),fringe:literal(false),place:literal("none"),siteIdentity:literal(null),timeAuthority:literal("external-member"),singularImmediate:literal(false)};
const quantityRole=(id:string,requires:typeof physical,form:"prescribed"|"route-only")=>deriveUnary({id:"quantity.prescription-nominal/"+id,input:bareMeasure,out:nominal,requires:[...physical,...requires],assign:{...nounStart,formUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),form:literal(form)},selectedInputs:"left",realize:(_f,n)=>({amount:n.value})});
/** This is an unfilled NP, not an administration. Only the coordination
 * or phase relation can supply its missing form from its immediately preceding
 * actual physical prescription. Its own magnitude and modifiers survive. */
export const completedFormDonor=boundedPort<{},CompositionMember>("coordinate.original-unit-bearing-prescription",{});
export const requiresDoseForm=boundedPort<{connection:FormConnection},Noun>("action.scheduled-quantity-requiring-form",{connection:formConnection});
const openDoseForm=deriveUnary({id:"quantity.open-prescription-form",input:formOnset,out:nominal,
 assign:{...nounStart,formUnit:literal(null),ocularPermit:literal(false),form:fromLeft("connection")},selectedInputs:"left",
 realize:(_f,q)=>{const {marker,n,start}=q.value,{source,value,range}=n,dose={value,range};return {ellipsis:{marker,start},amount:{source,dose,argument:{role:AdviceArgumentRole.Amount,span:source.range,text:source.text,quantity:dose}}};}});
const ocular={left:{ocularPermit:false},right:{ocularPermit:false}} as const;
// Both directions fill the same original slot and use the same completed
// amount. Positive timing never retargets a previously selected place.
const select=(fronted:boolean)=>{
 const f=fronted?fromRight:fromLeft,r=fronted?fromLeft:fromRight,assign={...forward(f),siteIdentity:r("siteIdentity"),place:r("role")};
 assign.fringe=literal(true);
 const statedForm=isOneOf(slot(nominal,"form"),"prescribed","route-only"),empty=[is(slot(nominal,"place"),"none"),statedForm];
 return fronted?deriveBinary({id:"action.route-governs-measured-nominal",left:place,right:nominal,out:nominal,rightRequires:empty,excludes:ocular,
 assign,selectedInputs:"both",realize:(_f,s,n)=>({...n.value,place:s.value})}):
 deriveBinary({id:"action.place-fills-nominal",left:nominal,right:place,out:nominal,leftRequires:empty,excludes:ocular,
 assign,selectedInputs:"both",realize:(_f,n,s)=>({...n.value,place:s.value})});
};

function publish(n:Noun){
 const m=nominalAdministration(n.amount,n.place),a=n.accompaniment;
 const owned=a?accompanyMember(m,a):m;
 return withSelectedIndication(n.time?realizeOwnedTime(owned,n.time,n.amount.argument,"administration"):owned,n.need);
}
/** A sourced lateral complement resolves only the missing Site. Keep the
 * other medication's actual amount, modifiers and administration address. */
export function resolveNominalSite(n:Noun,place:LocalNominal,donor:CompositionMember){
 const site=place.site!,code=site.routeHint,route=donor.synsem.head.route??(code?{code,text:ROUTE_TEXT[code],sourceRange:place.source.range}:undefined);
 const m=publish({...n,place:{source:place.source,site,route}});
 return {...m,key:[...keyParts(m.key),donor.synsem.valence.site!],
  synsem:{...m.synsem,head:{...m.synsem.head,method:donor.synsem.head.method}}};
}
export function resolveNominalForm(n:Noun,donor:CompositionMember){
 const unit=donor.administration!.quantity.unit!,dose={...n.amount.dose,unit},argument={...n.amount.argument,quantity:dose,normalized:unit};
 const member=publish({...n,amount:{...n.amount,dose,argument}});
 return {...member,key:[...keyParts(member.key),donor.administration!.quantity],
  synsem:{...member.synsem,head:{...member.synsem.head,method:donor.synsem.head.method,route:donor.synsem.head.route}}};
}
// Each positive visit basis can license the same prescription nominal.
// The disjoint guards partition legitimate witnesses rather than duplicating
// a measured row when a clock, a named day and a cadence coincide. A
// calendar *exclusion*, course start/end or maximum is not a visit basis.
const visitBases=["cadence","position","calendar"] as const;
const hasVisit=(role:typeof visitBases[number])=>[is(slot(nominal,role),true),
 ...visitBases.slice(0,visitBases.indexOf(role)).map(k=>is(slot(nominal,k),false))];
const emptyTime=is(slot(nominal,"timeAuthority"),"external-member"),emptyNeed=is(slot(nominal,"need"),false);
const first=(owner:typeof fromLeft,t:typeof fromLeft)=>({...forward(owner),...roleEquations(t),timeAuthority:literal("open-action"),fringe:literal(false),singularImmediate:t("singularImmediate")});
const preservedNeed=(s:typeof fromLeft)=>({...forward(s),need:literal(true),fringe:literal(true)});
type Form="prescribed"|"unfilled";
// An already open form cannot be locally supplied, so the antecedent that
// resolves it supplies both its own form and any subsequent blank form.
const partitionFormValences:ReadonlyArray<readonly [Form,boolean|undefined]>=[["prescribed",false],["prescribed",true],["unfilled",undefined]];
function arm<C extends Arm["completion"]>(n:{value:Noun;start:number;end:number},form:Form,completion:C):Arm&{completion:C}{
 return {completion,marker:n.value.ellipsis?.marker,start:n.value.ellipsis?.start??n.start,end:n.end,recipient:(donor,days)=>{
  const owned=days?{...n.value,time:n.value.time?selectedUnion(n.value.time,days):days}:n.value;
  return form==="unfilled"?resolveNominalForm(owned,donor!):publish(owned);
 }};
}
export const nominalRegimens=[
 deriveUnary({id:"action.independently-positioned-nominal",input:nominal,out:positionedAmount,
  requires:[is(slot(nominal,"form"),"prescribed"),is(slot(nominal,"relative"),false),emptyNeed,is(slot(nominal,"position"),true)],
  assign:{},selectedInputs:"left",realize:(_f,n)=>publish(n.value)}),
 deriveBinary({id:"calendar.prescription-needing-other-days",left:nominal,right:otherDays,out:nominal,
  leftRequires:[isOneOf(slot(nominal,"form"),"prescribed","and"),is(slot(nominal,"relative"),false),is(slot(nominal,"calendar"),false)],
  assign:{...forward(fromLeft),relative:literal(true)},selectedInputs:"both",realize:(_f,n,r)=>({...n.value,relativeDay:{kind:"remainder" as const,ref:r.value,tokens:{start:r.start,end:r.end}}})}),
 // Other independently licensed adjuncts can fill before or after the
 // reference. Conflicting positive calendars do not discharge that noun.
 ...(["prescribed","unfilled"] as const).map(form=>deriveUnary({id:"calendar.pending-reference/"+form,input:nominal,out:outstandingDayRef,
  requires:[is(slot(nominal,"relative"),true),is(slot(nominal,"form"),form==="unfilled"?"and":form),emptyNeed,is(slot(nominal,"calendar"),false)],
  assign:{needsForm:literal(form==="unfilled"),introduced:literal(false)},selectedInputs:"left",realize:(_f,n)=>arm(n,form,n.value.relativeDay!)})),
 // A further named prescription is an antecedent only as a daughter of
 // this same genuinely conjunctive, open weekday partition. Its local
 // Amount, any explicit new form and its clock replace no sibling's.
 ...partitionFormValences.map(([form,elided])=>deriveBinary({
  id:"calendar.named-prescription-in-partition/"+form+(elided?"/form-donor":""),
  left:nominal,right:partition,out:relativeDayArm,fromRegion:overtCommandRegion.suffix,
  leftRequires:[is(slot(nominal,"form"),form==="unfilled"?"and":form),is(slot(nominal,"relative"),false),emptyNeed,is(slot(nominal,"calendar"),false),is(slot(nominal,"exclusion"),false),
   ...(elided?[isOneOf(slot(nominal,"formUnit"),...medicationPresentationUnits),is(slot(nominal,"place"),"none")]:[])],
  rightRequires:elided===undefined?[]:[is(slot(partition,"needsForm"),elided)],excludes:{left:{cadence:true},right:{cadence:true}},
  assign:{needsForm:literal(form==="unfilled")},selectedInputs:"both",realize:(_f,n,r)=>arm(n,form,{kind:"named",rest:r.value})})),

 ...originalFactors,
 deriveUnary({id:"quantity.counted-unitless-route",input:countedScalar,out:nominal,weight:-1,requires:[present(slot(countedScalar,"route"))],
  assign:{...nounStart,fringe:literal(true),place:literal("route"),cadence:literal(true),timeAuthority:literal("open-action"),form:literal("prescribed"),formUnit:literal(null),ocularPermit:literal(false)},selectedInputs:"left",
  realize:(_f,n)=>({amount:n.value.amount,place:n.value.place!,time:n.value.time})}),
 openDoseForm,quantityRole("presentation",[is(slot(bareMeasure,"presentation"),true)],"prescribed"),
 quantityRole("physical",[is(slot(bareMeasure,"presentation"),false),isOneOf(slot(bareMeasure,"dimension"),"mass","volume","biologic-activity","weight-adjusted-active")],"prescribed"),
 quantityRole("needs-route",[is(slot(bareMeasure,"presentation"),false),is(slot(bareMeasure,"dimension"),"administration-unit")],"route-only"),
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
 // The prescription still requires its own positive visit/route; WITH is a
 // governed argument, not an implicit head or a licence for a bare quantity.
 deriveBinary({id:"material.accompany-prescription-noun",left:nominal,right:governedSubstance,out:nominal,
  leftRequires:[is(slot(nominal,"accompaniment"),false),isOneOf(slot(nominal,"form"),"prescribed","route-only")],
  assign:{...forward(fromLeft),accompaniment:literal(true),fringe:literal(true)},selectedInputs:"both",
  realize:(_f,n,pp)=>({...n.value,accompaniment:pp.value})}),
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
 ...([false,true] as const).map(timed=>deriveUnary({id:"action.routed-measured-nominal"+(timed?"/timed":""),input:nominal,out:primaryMeasured,requires:[is(slot(nominal,"relative"),false),isOneOf(slot(nominal,"form"),"prescribed","route-only"),is(slot(nominal,"place"),"route"),is(slot(nominal,"timeAuthority"),timed?"open-action":"external-member")],
  assign:{...assign,prescribedUnit:fromLeft("formUnit"),prescribedSite:fromLeft("siteIdentity"),singularImmediate:fromLeft("singularImmediate"),timeAuthority:literal(timed?"open-action":"nominal-choice")},selectedInputs:"left",realize:(_f,n)=>publish(n.value)})),
 // Only original prescription nouns with a registered discrete form and
 // their own visit can supply an elided unit. A measure or limit alone,
 // a named drug, or an anatomy-specific amount is not that antecedent.
 ...visitBases.map(role=>deriveUnary({id:"quantity.original-visit-form/"+role,input:nominal,out:completedFormDonor,
  fromRegion:overtCommandRegion.withEnds(formOnset).suffix,
  requires:[is(slot(nominal,"relative"),false),is(slot(nominal,"form"),"prescribed"),emptyNeed,is(slot(nominal,"place"),"none"),isOneOf(slot(nominal,"formUnit"),...medicationPresentationUnits),...hasVisit(role)],
  assign:{},selectedInputs:"left",realize:(_f,n)=>publish(n.value)})),
 ...visitBases.map(role=>deriveUnary({id:"action.scheduled-open-form/"+role,input:nominal,out:requiresDoseForm,
  requires:[is(slot(nominal,"relative"),false),isOneOf(slot(nominal,"form"),"and","or","then"),emptyNeed,is(slot(nominal,"place"),"none"),...hasVisit(role)],assign:{connection:fromLeft("form")},selectedInputs:"left",realize:(_f,n)=>n.value})),
 // An adjacent, originally governed ceiling is an eligibility witness, not an
 // event. Prefer the complete upper bound to two unrelated attachments
 // (a whole-course count and a standing cadence); no preference changes
 // the scope of a separately governed patient's observed finding.
 ...([...visitBases,"limit","need"] as const).map(name=>deriveUnary({id:"action.timed-prescription-nominal"+(name==="cadence"?"":"/"+name),input:nominal,out:primaryMeasured,weight:name==="limit"?1:0,requires:[is(slot(nominal,"relative"),false),is(slot(nominal,"form"),"prescribed"),...((name==="need"||name==="limit")?[is(slot(nominal,name),true),...(name==="need"?[is(slot(nominal,"limit"),false)]:[]),isOneOf(slot(nominal,"formUnit"),...medicationPresentationUnits),...visitBases.map(k=>is(slot(nominal,k),false))]:hasVisit(name)),isOneOf(slot(nominal,"place"),"none","target")],
  assign:{...assign,prescribedUnit:fromLeft("formUnit"),prescribedSite:fromLeft("siteIdentity"),singularImmediate:fromLeft("singularImmediate"),timeAuthority:literal(name==="need"?"nominal-choice":"open-action")},selectedInputs:"left",realize:(_f,n)=>publish(n.value)}))];

/** The second factor is a count, not the numerator of a physical quantity.
 * Use the original unit providers of this configured quantity vocabulary. */
export function numericPrescriptionFactors(unlessFollowedBy:readonly Port<any,any>[]){return deriveBinary({id:"quantity.numeric-dose-times-frequency",unlessFollowedBy,left:timesFactor,right:numericDailyFactor,out:nominal,
  rightRequires:[is(slot(numericDailyFactor,"precision"),"point"),is(slot(numericDailyFactor,"positive"),true),is(slot(numericDailyFactor,"integral"),"yes")],
  assign:{...nounStart,cadence:literal(true),fringe:literal(true),timeAuthority:literal("open-action"),form:literal("prescribed"),formUnit:literal(null),ocularPermit:literal(false)},selectedInputs:"both",
  realize:(_f,p,c)=>{const {n,sign}=p.value,count=c.value,schedule={frequency:count.value!,period:1,periodUnit:FhirPeriodUnit.Day};
   return {amount:statedScalar(n),time:{schedule,slots:TimeSlot.Cadence,origins:[sign.first,count.source.last],range:{start:sign.range.start,end:count.source.range.end}}};}});}
