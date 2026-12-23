import {boundedPort,oneOf,original,mappedLexical} from "../../bounded";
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
export type QuantityBasis="ordinary"|"periodTotal";
const product=oneOf("supply","receive","neither"),basis=oneOf("ordinary","periodTotal"),emptyOrBasis=oneOf("none","ordinary","periodTotal");
const uses=oneOf("medication","withholding","repeat","preparation","none","nonfinite");
export const ownerOccurrence=original(),yes=oneOf(true),flag=oneOf(false,true),
  negativeLicense=oneOf("intrinsic","switchable","finite","none"),guardability=oneOf("care","requires-local-complement","none");
export const registeredRoute=oneOf(null,...Object.keys(ROUTE_TEXT)),measured=oneOf("measured");
export interface HeadFacet {readonly owner:object;readonly use:HeadUse;readonly guard:Guardability;readonly negative:NegativeLicense;readonly route:RouteCode|null;readonly method:boolean;readonly productSlot:ProductLicense}
export const headLayout={owner:ownerOccurrence,use:uses,guard:guardability,negative:negativeLicense,route:registeredRoute,method:flag,productSlot:product};
export const lexicalMeasuredHead=boundedPort<HeadFacet,LexicalHead>("action.finite-head",headLayout);
export const lexicalMeasure=boundedPort<{quantity:true},LocalNominal>("action.quantity-atom",{quantity:yes},mappedLexical(originalQuantity,m=>({facet:{quantity:true as const},value:m.row}),{source:m=>m.row.source}));
export const lexicalDottedMeasure=boundedPort<{quantity:true},LocalNominal>("action.dotted-quantity-atom",{quantity:yes},mappedLexical(dottedQuantity,m=>({facet:{quantity:true as const},value:m.row}),{source:m=>m.row.source}));
export const bareMeasure=boundedPort<{quantity:true},LocalNominal>("action.bare-measure",{quantity:yes});
export const lexicalPerDose=boundedPort<{marker:true},Source>("action.per-dose-atom",{marker:yes},mappedLexical(perDoseVocabulary,(_m,_ctx:CompositionSourceContext,source:Source)=>({facet:{marker:true as const},value:source})));
export const quantifiedNominal=boundedPort<{quantity:true;basis:QuantityBasis},LocalNominal>("action.measured-complement",{quantity:yes,basis});
export const routeAtom=boundedPort<{route:RouteCode},{source:Source;route:HpsgRouteFeature}>("action.explicit-route",{route:registeredRoute},mappedLexical(originalRoute,m=>({facet:{route:m.row.route.code},value:m.row}),{source:m=>m.row.source}));
export const routePhrase=boundedPort<{route:RouteCode},{source:Source;route:HpsgRouteFeature}>("action.route-phrase",{route:registeredRoute},mappedLexical(routeVocabulary,(m,ctx:CompositionSourceContext,source:Source)=>{
  const code=ctx.options?.routeMap?.[source.text]??ctx.options?.routeMap?.[source.text.toLowerCase()]??m.row.code;
  return {facet:{route:code},value:{source,route:{code,text:code===m.row.code?m.row.text:ROUTE_TEXT[code],sourceRange:source.range}}};
}));
export const routeTerm=boundedPort<{route:RouteCode},{source:Source;route:HpsgRouteFeature}>("action.route-term",{route:registeredRoute});
export interface ActionSlots extends HeadFacet {readonly selectedAmount:boolean;readonly explicitRoute:boolean;readonly basis:"none"|QuantityBasis}
export const actionSlots=boundedPort<ActionSlots,ClinicalAction>("action.constituent",
  {...headLayout,selectedAmount:flag,explicitRoute:flag,basis:emptyOrBasis});
export interface MeasuredFrontier {readonly kind:"measured";readonly before:boolean;readonly after:boolean;readonly owner:object;readonly negative:NegativeLicense}
export const measuredMemberPort=boundedPort<MeasuredFrontier,CompositionMember>("action.measured-member",
  {kind:measured,before:flag,after:flag,owner:ownerOccurrence,negative:negativeLicense});
