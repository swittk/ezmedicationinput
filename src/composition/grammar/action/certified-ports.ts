import {measuredUnitDimensions} from "../../../utils/units";
import {roleLayout,type Occupancy} from "../temporal/role-layout";
import {selectedFormUnit} from "../quantity/unit";
import {is} from "../../kernel";
import {literal,fromLeft,slot} from "../../bounded";
import {boundedPort,oneOf,original,observedScalar,mappedLexical,declaredLexical,lexCase,lexConst,lexRead} from "../../bounded";
import type {CompositionMember} from "../../domain";
import {PER_DOSE_MARKER} from "../../../hpsg/lexical-classes";
import {lexicalVocabulary,tokenText} from "../../vocabulary";
import type {Token} from "../../../parser-state";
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
export type HeadUse=Exclude<ReturnType<typeof quantityLicense>,"repeat-object">|"warning"|"nonfinite"|"dependent-medication"|"route-dependent"|"flow-dependent";
export type Guardability="care"|"requires-local-complement"|"none";
export type NegativeLicense="intrinsic"|"switchable"|"finite"|"none";
export type QuantityBasis="ordinary"|"periodTotal"|"unallocatedTotal"|"carrier"|"rate";
const product=oneOf("supply","transform","receive","neither"),basis=oneOf("ordinary","periodTotal","unallocatedTotal","carrier","rate"),emptyOrBasis=oneOf("none","ordinary","allocated","periodTotal","unallocatedTotal","carrier","rate");
const uses=oneOf("medication","withholding","repeat","repeat-defined","repeat-argument","preparation","none","warning","nonfinite","dependent-medication","route-dependent","flow-dependent");
export const ownerOccurrence=original(),yes=oneOf(true),flag=oneOf(false,true),
  negativeLicense=oneOf("intrinsic","switchable","finite","none"),guardability=oneOf("care","requires-local-complement","none");
export const registeredRoute=oneOf(null,...Object.keys(ROUTE_TEXT)),measured=oneOf("measured");
export type SiteSlot="compartment"|"med-site"|"direct"|"locative"|"destination"|"none";
export const siteSlots=oneOf("compartment","med-site","direct","locative","destination","none");
export type MaterialState='none'|'governed'|'direct-or-governed'|'incorporated'|'dietary'|'other'|'accompaniment';
export const materialState=oneOf('none','governed','direct-or-governed','incorporated','dietary','other','accompaniment');
export const mannerClass=observedScalar("string"),methodIdentity=observedScalar("string",true);
export interface HeadFacet {readonly expels:boolean;readonly acceptsModal:boolean;readonly durationValence:"none"|"flow"|"contact"|"neutral";readonly methodRouteSense:string;readonly methodIdentity:string|null;readonly implicitDoseReference:boolean;readonly verbalActivity:boolean;readonly methodManners:string;readonly procedureObject:"operation"|"recipient"|"none"|"care"|"container"|"direct"|"avoidance"|"effect";readonly material:MaterialState;readonly courseOperator:"pause"|"repeat"|"repeat-object"|"none";readonly adjustment:boolean;readonly carrierRuntime:boolean;readonly standingTimeEligible:boolean;readonly siteSlot:SiteSlot;readonly owner:object;readonly use:HeadUse;readonly guard:Guardability;readonly negative:NegativeLicense;readonly route:RouteCode|null;readonly method:boolean;readonly productSlot:ProductLicense}
export const headLayout={expels:flag,acceptsModal:flag,durationValence:oneOf("none","flow","contact","neutral"),methodRouteSense:mannerClass,methodIdentity,implicitDoseReference:flag,verbalActivity:flag,methodManners:mannerClass,procedureObject:oneOf("operation","recipient","none","care","container","direct","avoidance","effect"),material:materialState,courseOperator:oneOf("pause","repeat","repeat-object","none"),adjustment:flag,carrierRuntime:flag,standingTimeEligible:flag,siteSlot:siteSlots,owner:ownerOccurrence,use:uses,guard:guardability,negative:negativeLicense,route:registeredRoute,method:flag,productSlot:product};
export const lexicalMeasuredHead=boundedPort<HeadFacet,LexicalHead>("action.finite-head",headLayout);
export type DirectiveMode="plain"|"permission"|"direction";
const directiveModes=oneOf("plain","permission","direction");
const dimensionDomain=oneOf(...measuredUnitDimensions),precision=oneOf("point","range");
export type MeasureFacet={formUnit:string|null;ocularPermit:boolean;positive:boolean;visitClassifier:boolean;presentation:boolean;quantity:true;dimension:typeof measuredUnitDimensions[number];precision:"point"|"range"};
const quantityLayout={formUnit:selectedFormUnit,ocularPermit:flag,positive:flag,visitClassifier:flag,presentation:flag,quantity:yes,dimension:dimensionDomain,precision};
export const bareMeasure=boundedPort<MeasureFacet,LocalNominal>("action.bare-measure",quantityLayout);
export const lexicalPerDose=boundedPort<{marker:true},Source>("action.per-dose-atom",{marker:yes},declaredLexical(lexicalVocabulary<string,Token>([PER_DOSE_MARKER],row=>[row],tokenText<Token>("canonical","lower")),{marker:lexConst(true)},lexRead("source"),{source:"occurrence"}));
// The original stated unit can itself name a distinct counted medication form.
export type ProductMeasure="measure"|"distinct-form"|"length";
export const productMeasure=oneOf("measure","distinct-form","length");
export const measureComplementLayout={formUnit:selectedFormUnit,ocularPermit:flag,quantity:yes,basis,runtime:flag,physical:productMeasure};
export type MeasureComplement={formUnit:string|null;ocularPermit:boolean;quantity:true;basis:QuantityBasis;runtime:boolean;physical:ProductMeasure};
export const unmarkedQuantifiedNominal=boundedPort<MeasureComplement,LocalNominal>("action.unmarked-measured-complement",measureComplementLayout);
export const markedMeasure=boundedPort<MeasureComplement,LocalNominal>("quantity.originally-measured-nominal",measureComplementLayout);
export const quantifiedNominal=boundedPort<MeasureComplement,LocalNominal>("action.measured-complement",measureComplementLayout);
type RouteFacet={route:RouteCode};type RouteReading={source:Source;route:HpsgRouteFeature};
const routeFields={route:lexRead("row","code")};
function selectedRoute(row:{code:RouteCode;text:string},source:Source):RouteReading{
 return {source,route:{code:row.code,text:row.text,sourceRange:source.range}};
}
type OriginalRouteFacet=RouteFacet&{homograph:boolean};
export const routeAtom=boundedPort<OriginalRouteFacet,RouteReading>("action.explicit-route",{route:registeredRoute,homograph:flag},
 declaredLexical<typeof originalRoute,OriginalRouteFacet,Source,RouteReading>(originalRoute,{...routeFields,homograph:lexCase(lexRead("row","governorHomograph"),[[true,lexConst(true)]],lexConst(false))},{realize:({match,source})=>selectedRoute(match.row,source)},{source:"occurrence"}));
export function routePhrasePort(map?:import("../../../types").ParseOptions["routeMap"]){
 const table=routeVocabulary(map);
 return boundedPort<RouteFacet,RouteReading>("action.route-phrase",{route:registeredRoute},
  declaredLexical<typeof table,RouteFacet,Source,RouteReading>(table,routeFields,{realize:({match,source})=>selectedRoute(match.row,source)},{source:"occurrence"}));
}
export const routePhrase=routePhrasePort();
export const routeTerm=boundedPort<{route:RouteCode},{source:Source;route:HpsgRouteFeature}>("action.route-term",{route:registeredRoute});
export type OpenHeadFacet=Pick<HeadFacet,keyof typeof openHeadLayout>;
export interface ActionSlots extends OpenHeadFacet,Occupancy,PrescriptionAddress {readonly sharedPositions:boolean;readonly directiveMode:DirectiveMode;readonly selectedOccurrenceWord:boolean;readonly temporalFringe:boolean;readonly selectedRuntime:boolean;readonly singularImmediate:boolean;readonly ocularPermit:boolean;readonly suppliedOcularPermit:boolean;readonly selectedPurpose:boolean;readonly selectedManner:boolean;readonly selectedActivity:boolean;readonly medicationTheme:"empty"|"stated"|"anaphoric"|"occupied-other"|"liquid";readonly selectedMaterial:boolean;readonly targetCountEligible:boolean;readonly selectedGuard:boolean;readonly selectedIndication:boolean;readonly selectedTime:boolean;readonly selectedSite:boolean;readonly selectedAmount:boolean;readonly explicitRoute:boolean;readonly basis:"none"|"allocated"|QuantityBasis}
const {expels:_dispositionHeadOnly,acceptsModal:_modalHeadOnly,implicitDoseReference:_targetHeadOnly,verbalActivity:_nounHeadOnly,procedureObject:_objectHeadOnly,adjustment:_headOnly,...openHeadLayout}=headLayout;
export {openHeadLayout};
/** A finite predicate before its governed nominal. Modal force refines the
 * same valences as the original unmarked predicate. */
export const valenceHead=boundedPort<OpenHeadFacet&Pick<HeadFacet,"procedureObject">&{directiveMode:DirectiveMode},LexicalHead>("action.valence-head",{...openHeadLayout,procedureObject:headLayout.procedureObject,directiveMode:directiveModes});
export const siteIdentity=observedScalar("string",true);
export type PrescriptionAddress={prescribedUnit:string|null;prescribedSite:string|null};
export const addressLayout={prescribedUnit:selectedFormUnit,prescribedSite:siteIdentity};
export const absentAddress={prescribedUnit:literal(null),prescribedSite:literal(null)};
export const copyAddress=(side:typeof fromLeft)=>({prescribedUnit:side("prescribedUnit"),prescribedSite:side("prescribedSite")});
/** A selected medication can be addressed by its actual Method, presentation
 * and anatomical Site; an authored headless phrase supplies no Method. */
export type SelectedAddress=PrescriptionAddress&{methodIdentity:string|null};
export const selectedAddressLayout={...addressLayout,methodIdentity};
export const copySelectedAddress=(side:typeof fromLeft)=>({...copyAddress(side),methodIdentity:side("methodIdentity")});
export const actionLayout={...openHeadLayout,...addressLayout,...roleLayout,sharedPositions:flag,directiveMode:directiveModes,selectedOccurrenceWord:flag,temporalFringe:flag,selectedRuntime:flag,singularImmediate:flag,ocularPermit:flag,suppliedOcularPermit:flag,selectedPurpose:flag,selectedManner:flag,selectedActivity:flag,medicationTheme:oneOf("empty","stated","anaphoric","occupied-other","liquid"),selectedMaterial:flag,targetCountEligible:flag,selectedGuard:flag,selectedIndication:flag,selectedTime:flag,selectedSite:flag,selectedAmount:flag,explicitRoute:flag,basis:emptyOrBasis};
/** An ordinary consumer needs one administration, not merely one lexical
 * head. Only valence-preserving deductions consume the unspecialized owner;
 * its true positional alternatives are closed by shared-prescription publication. */
export const openActionSlots=boundedPort<ActionSlots,ClinicalAction>("action.valences",actionLayout);
export const actionSlots=boundedPort<ActionSlots,ClinicalAction>("action.constituent",actionLayout);
export const timeAuthority=oneOf("open-action","external-member","postposed-action","nominal-choice");
export interface MeasuredFrontier extends SelectedAddress {readonly singularImmediate:boolean;readonly qualified:boolean;readonly timeAuthority:"open-action"|"external-member"|"postposed-action"|"nominal-choice";readonly kind:"measured";readonly before:boolean;readonly after:boolean;readonly negative:NegativeLicense}
/** Identity transport for the exact original measured member; authentication
 * of its optional address never changes medication, cadence or other rights. */
export const forwardMeasured={...copySelectedAddress(fromLeft),basis:fromLeft("basis"),singularImmediate:fromLeft("singularImmediate"),kind:fromLeft("kind"),qualified:fromLeft("qualified"),
 timeAuthority:fromLeft("timeAuthority"),before:fromLeft("before"),after:fromLeft("after"),negative:fromLeft("negative")};
type MeasuredAddress=MeasuredFrontier&{readonly basis:"ordinary"|"allocated"|"rate"};
const measuredLayout={...selectedAddressLayout,basis:oneOf("ordinary","allocated","rate"),singularImmediate:flag,kind:measured,qualified:flag,timeAuthority,before:flag,after:flag,negative:negativeLicense};
export const primaryMeasured=boundedPort<MeasuredAddress,CompositionMember>("action.primary-measured-term",measuredLayout);
export const measuredMemberPort=boundedPort<MeasuredAddress,CompositionMember>("action.measured-member",measuredLayout);


/** Ordinary measured completion and structure-preserving choice lifts must
 * observe the same original dose valence, not their own interpretation. */
export const completedOrdinaryAmount=[is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"ordinary")];
