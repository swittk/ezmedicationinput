import {is} from "../../kernel";
import {slot} from "../../bounded";
import {dimension} from "../quantity-division/numeric-values";
import {boundedPort,oneOf,original,mappedLexical,declaredLexical,lexConst,lexRead} from "../../bounded";
import type {CompositionMember} from "../../domain";
import {originalQuantity,dottedQuantity,perDoseVocabulary} from "./quantity-source";
import type {CompositionSourceContext} from "../../source-context";
import {originalRoute} from "./route-source";
import {routeVocabulary} from "./route-vocabulary";
import {ROUTE_TEXT} from "../../../maps";
import type {RouteCode} from "../../../types";
import type {ClinicalAction,LexicalHead,LocalNominal,Source} from "./terms";
import type {ProductLicense} from "../preparation/valence";
import type {quantityLicense} from "./quantity";
import type {HpsgRouteFeature} from "../../../hpsg/signature";

/** Original lexical identity is a token incidence, with its actual alias row, not a predicate code or a
 * license to peek at the selected output. Distinct reading capabilities stay
 * live as explicit finite dimensions when another registered rule needs them. */
export type HeadUse=ReturnType<typeof quantityLicense>|"nonfinite";
export type Guardability="care"|"requires-local-complement"|"none";
export type NegativeLicense="intrinsic"|"switchable"|"finite"|"none";
export type QuantityBasis="ordinary"|"periodTotal"|"infusion";
const product=oneOf("supply","receive","neither"),basis=oneOf("ordinary","periodTotal","infusion"),emptyOrBasis=oneOf("none","ordinary","periodTotal","infusion");
const uses=oneOf("medication","withholding","repeat","preparation","none","nonfinite");
export const ownerOccurrence=original(),yes=oneOf(true),flag=oneOf(false,true),
  negativeLicense=oneOf("intrinsic","switchable","finite","none"),guardability=oneOf("care","requires-local-complement","none");
export const registeredRoute=oneOf(null,...Object.keys(ROUTE_TEXT)),measured=oneOf("measured");
export type SiteSlot="compartment"|"med-site"|"direct"|"locative"|"destination"|"none";
export const siteSlots=oneOf("compartment","med-site","direct","locative","destination","none");
export interface HeadFacet {readonly carrierRuntime:boolean;readonly standingTimeEligible:boolean;readonly siteSlot:SiteSlot;readonly owner:object;readonly use:HeadUse;readonly guard:Guardability;readonly negative:NegativeLicense;readonly route:RouteCode|null;readonly method:boolean;readonly productSlot:ProductLicense}
export const headLayout={carrierRuntime:flag,standingTimeEligible:flag,siteSlot:siteSlots,owner:ownerOccurrence,use:uses,guard:guardability,negative:negativeLicense,route:registeredRoute,method:flag,productSlot:product};
export const lexicalMeasuredHead=boundedPort<HeadFacet,LexicalHead>("action.finite-head",headLayout);
const dimensionDomain=oneOf("mass","volume","biologic-activity","administration-unit"),precision=oneOf("point","range");
export type MeasureFacet={positive:boolean;visitClassifier:boolean;quantity:true;dimension:ReturnType<typeof dimension>;precision:"point"|"range"};
const quantityLayout={positive:flag,visitClassifier:flag,quantity:yes,dimension:dimensionDomain,precision};
const measureFields={positive:lexRead("row","positive"),visitClassifier:lexRead("row","visitClassifier"),quantity:lexConst(true),dimension:lexRead("row","dimension"),precision:lexRead("row","precision")};
export const lexicalMeasure=boundedPort<MeasureFacet,LocalNominal>("action.quantity-atom",quantityLayout,declaredLexical(originalQuantity,measureFields,lexRead("row"),{source:"row.source"}));
export const lexicalDottedMeasure=boundedPort<MeasureFacet,LocalNominal>("action.dotted-quantity-atom",quantityLayout,declaredLexical(dottedQuantity,measureFields,lexRead("row"),{source:"row.source"}));
export const bareMeasure=boundedPort<MeasureFacet,LocalNominal>("action.bare-measure",quantityLayout);
export const lexicalPerDose=boundedPort<{marker:true},Source>("action.per-dose-atom",{marker:yes},declaredLexical(perDoseVocabulary,{marker:lexConst(true)},lexRead("source"),{source:"occurrence"}));
export const unmarkedQuantifiedNominal=boundedPort<{quantity:true;basis:QuantityBasis},LocalNominal>("action.unmarked-measured-complement",{quantity:yes,basis});
export const quantifiedNominal=boundedPort<{quantity:true;basis:QuantityBasis},LocalNominal>("action.measured-complement",{quantity:yes,basis});
type RouteFacet={route:RouteCode};type RouteReading={source:Source;route:HpsgRouteFeature};
const routeFields={route:lexRead("row","code")};
function selectedRoute(row:{code:RouteCode;text:string},source:Source):RouteReading{
 return {source,route:{code:row.code,text:row.text,sourceRange:source.range}};
}
export const routeAtom=boundedPort<RouteFacet,RouteReading>("action.explicit-route",{route:registeredRoute},
 declaredLexical<typeof originalRoute,RouteFacet,Source,RouteReading>(originalRoute,routeFields,{realize:({match,source})=>selectedRoute(match.row,source)},{source:"occurrence"}));
export function routePhrasePort(map?:import("../../../types").ParseOptions["routeMap"]){
 const table=routeVocabulary(map);
 return boundedPort<RouteFacet,RouteReading>("action.route-phrase",{route:registeredRoute},
  declaredLexical<typeof table,RouteFacet,Source,RouteReading>(table,routeFields,{realize:({match,source})=>selectedRoute(match.row,source)},{source:"occurrence"}));
}
export const routePhrase=routePhrasePort();
export const routeTerm=boundedPort<{route:RouteCode},{source:Source;route:HpsgRouteFeature}>("action.route-term",{route:registeredRoute});
export interface ActionSlots extends HeadFacet {readonly selectedIndication:boolean;readonly selectedTime:boolean;readonly selectedSite:boolean;readonly selectedAmount:boolean;readonly explicitRoute:boolean;readonly basis:"none"|QuantityBasis}
export const actionLayout={...headLayout,selectedIndication:flag,selectedTime:flag,selectedSite:flag,selectedAmount:flag,explicitRoute:flag,basis:emptyOrBasis};
export const actionSlots=boundedPort<ActionSlots,ClinicalAction>("action.constituent",actionLayout);
export const timeAuthority=oneOf("open-action","external-member");
export interface MeasuredFrontier {readonly timeAuthority:"open-action"|"external-member";readonly kind:"measured";readonly before:boolean;readonly after:boolean;readonly owner:object;readonly negative:NegativeLicense}
export const measuredMemberPort=boundedPort<MeasuredFrontier,CompositionMember>("action.measured-member",
  {kind:measured,timeAuthority,before:flag,after:flag,owner:ownerOccurrence,negative:negativeLicense});

/** Ordinary measured completion and structure-preserving choice lifts must
 * observe the same original dose valence, not their own interpretation. */
export const completedOrdinaryAmount=[is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"ordinary")];
