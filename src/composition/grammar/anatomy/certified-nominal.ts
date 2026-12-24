import {holdingNoun} from "../material/operand";
import {op} from "./locations";
import {isOneOf,is} from "../../kernel";
import {postpositiveFocus as siteFocus} from "../nominal/restrictor";
import {siteFocusLead,siteAttributeLead,siteAttributeTail,focusedSite} from "./focus";
import {registeredSiteAbbreviations} from "../../../lexer/meaning";
import {OCULAR_ROUTE_CODES,EYE_SITE_ABBREVIATIONS} from "../../../hpsg/lexical-classes";
import {inferRouteFromContext} from "../../../context";
import {productRouteHint} from "../../../hpsg/rules/product-route";
import {nominalDeterminer as det,determined} from "../nominal/determiner";
import {spatialFamily,origin,type SiteOrigin} from "./geometry";
import {relativeClause,relativeGrammar,restricted} from "./relative";
import {boundedPort,deriveBinary,deriveUnary,fromRight,fromLeft,literal,slot,declaredLexical,lexRead,lexicalVocabulary,tokenText} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {DEFAULT_BODY_SITE_SNOMED,DEFAULT_UNIT_BY_ROUTE} from "../../../maps";
import {codedSelectionKey} from "./selection-semantics";
import {lookupBodySiteDefinition,registeredBodySiteSurfaces,resolveBodySiteLexemeMeaning,routeHintFromAnatomy} from "../../../body-site-grammar";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {type ParseOptions,type RouteCode} from "../../../types";
import {registeredRoute,flag,siteIdentity} from "../action/certified-ports";
import type {Source,LocalNominal} from "../action/terms";
import {anatomicalReading,distributes} from "./nominal";
import {compartmentRoute} from "./compartment";
import {anatomicalRoute} from "./recipient";

export type SiteFacet={readonly siteIdentity:string|null;readonly ocularPermit:boolean;readonly hint:RouteCode|null;readonly compartment:RouteCode|null;readonly targetCountEligible:boolean;readonly anchored:boolean};
const layout={siteIdentity,ocularPermit:flag,targetCountEligible:flag,hint:registeredRoute,compartment:registeredRoute,anchored:flag};
type OriginFacet=SiteFacet&{interiorSiteIdentity:string|null;interiorHint:RouteCode|null;origin:SiteOrigin;spatialOpen:boolean};
const originLayout={...layout,interiorSiteIdentity:siteIdentity,interiorHint:registeredRoute,origin,spatialOpen:flag};
const bare=boundedPort<OriginFacet,LocalNominal>("anatomy.noun",originLayout);
const derivedNoun=boundedPort<OriginFacet,LocalNominal>("anatomy.spatially-composed-noun",originLayout);
const originalNP=boundedPort<OriginFacet,LocalNominal>("anatomy.lexical-noun-phrase",originLayout);
/** Evidence of a genuine exterior onset, not authorization to assign a target. */
export const originalSiteOnset=boundedPort<{},undefined>("anatomy.governed-lexical-noun-onset",{});
const coreNoun=boundedPort<OriginFacet,LocalNominal>("anatomy.core-noun-phrase",originLayout);
const qualified=boundedPort<OriginFacet,LocalNominal>("anatomy.qualified-noun",originLayout);
const nominal=boundedPort<OriginFacet,LocalNominal>("anatomy.noun-phrase",originLayout);
export const anatomicalPhrase=boundedPort<SiteFacet,LocalNominal>("anatomy.argument",layout);
/** An actual locative governor and selected noun, not a bare site code. */
export const governedAnatomicalSite=boundedPort<SiteFacet&{stative:boolean},LocalNominal>("anatomy.governed-site",{...layout,stative:flag});
/** An original shorthand may confirm an already explicitly selected anatomical
 * address. It introduces no new dose, distribution, route or spatial qualifier. */
export const shorthandTarget=boundedPort<{siteIdentity:string|null},LocalNominal>("anatomy.abbreviated-address",{siteIdentity});
const geometry=spatialFamily(coreNoun,derivedNoun,nominal,anatomicalPhrase,governedAnatomicalSite);
const copy=(f:typeof fromLeft)=>({siteIdentity:f("siteIdentity"),ocularPermit:f("ocularPermit"),targetCountEligible:f("targetCountEligible"),hint:f("hint"),compartment:f("compartment"),anchored:f("anchored")});
function nominalForm(input:typeof bare,out:typeof originalNP,scope:string){return [
 deriveUnary({id:"anatomy."+scope+"bare-noun-phrase",input,out,assign:{...copy(fromLeft),interiorSiteIdentity:fromLeft("interiorSiteIdentity"),interiorHint:fromLeft("interiorHint"),spatialOpen:fromLeft("spatialOpen"),origin:fromLeft("origin")},selectedInputs:"left",realize:(_f,n)=>n.value}),
    deriveBinary({id:"anatomy."+scope+"determined-noun-phrase",left:det,right:input,out,assign:{...copy(fromRight),interiorSiteIdentity:fromRight("interiorSiteIdentity"),interiorHint:fromRight("interiorHint"),spatialOpen:fromRight("spatialOpen"),origin:fromRight("origin")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)})];}
function attributeModifier<T extends import("./focus").Focus>(id:string,before:import("../../kernel").Port<{},T>,after:import("../../kernel").Port<{},T>){return [
deriveBinary({id:"anatomy.leading-"+id+"-modifies-head",left:before,right:bare,out:qualified,
     assign:{...copy(fromRight),siteIdentity:literal(null),interiorSiteIdentity:literal(null),interiorHint:fromRight("interiorHint"),spatialOpen:fromRight("spatialOpen"),origin:fromRight("origin")},selectedInputs:"both",realize:(_f,m,n)=>focusedSite(n.value,m.value)}),
    deriveBinary({id:"anatomy.trailing-"+id+"-modifies-head",left:bare,right:after,out:qualified,
     assign:{...copy(fromLeft),siteIdentity:literal(null),interiorSiteIdentity:literal(null),interiorHint:fromLeft("interiorHint"),spatialOpen:fromLeft("spatialOpen"),origin:fromLeft("origin")},selectedInputs:"both",realize:(_f,n,m)=>focusedSite(n.value,m.value)})
];}
export function siteSourceFamily(options?:ParseOptions){
 const map=options?.siteCodeMap,values=new Set(registeredBodySiteSurfaces(DEFAULT_BODY_SITE_SNOMED));
 if(map)for(const n of registeredBodySiteSurfaces(map))values.add(n);
 const rows:{holding:boolean;surface:string;abbreviation?:RouteCode;words:string[];facet:OriginFacet;meaning:NonNullable<ReturnType<typeof resolveBodySiteLexemeMeaning>>}[]=[];
 const add=(surface:string,canonical:string,abbreviation?:RouteCode)=>{
  if(!surface)return;
  const context={bodySiteContext:options?.context?.bodySiteContext};
  const registered=lookupBodySiteDefinition(map,canonical)??lookupBodySiteDefinition(DEFAULT_BODY_SITE_SNOMED,canonical);
  // A declared localized alias denotes the same registered nominal, including
  // deliberately uncoded anatomical landmarks. It need not itself be English.
  const meaning=resolveBodySiteLexemeMeaning(canonical,map,context,true)??(registered?.text&&registered.text!==canonical?resolveBodySiteLexemeMeaning(registered.text,map,context,true):undefined);
  if(!meaning?.definition)return;
  const words=lexVocabulary(surface).map(t=>t.lower);if(!words.length)return;
  const hint=abbreviation??anatomicalRoute({routeHint:routeHintFromAnatomy(meaning.definition,meaning.resolutionCanonical),spatialRelation:meaning.spatialRelation})??null;
  const interiorHint=meaning.definition.internalRouteHint??hint;
  const coding=meaning.coding,targetCount=meaning.definition.administrationTargetCount;
  // Do not turn a caller's additional target count into the bare code's
  // standard containment relation. Only the exact same count may unify.
  const identity=meaning.spatialRelation?null:codedSelectionKey(coding,targetCount);
  const interiorIdentity=identity&&hint!==interiorHint?JSON.stringify([identity,interiorHint]):identity;
  const distributiveUnit=!abbreviation&&hint&&distributes(meaning.definition,surface)?DEFAULT_UNIT_BY_ROUTE[hint]??null:null;
  rows.push({holding:meaning.definition.preparationSurface===true&&!abbreviation&&!meaning.spatialRelation,surface,words,meaning,abbreviation,facet:{siteIdentity:identity,interiorSiteIdentity:interiorIdentity,interiorHint,ocularPermit:!abbreviation||!OCULAR_ROUTE_CODES.has(abbreviation),targetCountEligible:distributiveUnit!==null,hint,compartment:compartmentRoute(meaning.coding)??null,anchored:hint!==null,spatialOpen:!meaning.spatialRelation,origin:abbreviation?"shorthand":meaning.definition.treatmentLocus?meaning.coding?.code?"coded-locus":"locus":meaning.coding?.code?"coded":"registered"}});
 };
 for(const surface of values)add(surface,surface);
 const route=inferRouteFromContext(options?.context??undefined)??productRouteHint(options?.context?.dosageForm?.trim().toLowerCase());
 for(const {surface,candidate} of registeredSiteAbbreviations()){
  if(candidate.route && !(route&&!OCULAR_ROUTE_CODES.has(route)&&EYE_SITE_ABBREVIATIONS.has(surface)))
   add(surface,candidate.text,candidate.route);
 }
 const sourcePort=(id:string,subset:typeof rows,score:number)=>{
 const table=lexicalVocabulary<typeof rows[number],Token>(subset,r=>r.words,tokenText<Token>("lower"));
 return boundedPort<OriginFacet&{holding:boolean},LocalNominal>(id,{...originLayout,holding:flag},
  declaredLexical<typeof table,OriginFacet&{holding:boolean},Source,LocalNominal>(table,{holding:lexRead("row","holding"),siteIdentity:lexRead("row","facet","siteIdentity"),interiorSiteIdentity:lexRead("row","facet","interiorSiteIdentity"),interiorHint:lexRead("row","facet","interiorHint"),ocularPermit:lexRead("row","facet","ocularPermit"),targetCountEligible:lexRead("row","facet","targetCountEligible"),spatialOpen:lexRead("row","facet","spatialOpen"),origin:lexRead("row","facet","origin"),hint:lexRead("row","facet","hint"),compartment:lexRead("row","facet","compartment"),anchored:lexRead("row","facet","anchored")},
   {realize:({match,source})=>{
    const n=anatomicalReading(match.row.meaning,match.row.meaning.definition!,source),route=match.row.abbreviation;
    return route?{...n,site:{...n.site!,source:"abbreviation",routeHint:route,distributive:undefined}}:n;
   }},
   {source:"occurrence",score,preference:lexRead("row","surface"),spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
 };
 const words=sourcePort("anatomy.original",rows.filter(r=>!r.abbreviation),0);
 // Shorthand competes with a frequency reading of the same token. Its
 // local terminology preference can never override incompatible valence.
 const short=sourcePort("anatomy.original-abbreviation",rows.filter(r=>!!r.abbreviation),1);
 const noun=(input:typeof words,id:string)=>deriveUnary({id,input,out:bare,
   assign:{...copy(fromLeft),interiorSiteIdentity:fromLeft("interiorSiteIdentity"),interiorHint:fromLeft("interiorHint"),spatialOpen:fromLeft("spatialOpen"),origin:fromLeft("origin")},selectedInputs:"left",realize:(_f,n)=>n.value});
 return {lexicalPorts:[words,short,siteFocus,siteFocusLead,siteAttributeLead,siteAttributeTail,det,...relativeGrammar.lexicalPorts,...geometry.lexicalPorts],phraseRules:[...relativeGrammar.phraseRules,...geometry.phraseRules,
   deriveUnary({id:"anatomy.abbreviation-as-address",input:short,out:shorthandTarget,assign:{siteIdentity:fromLeft("siteIdentity")},selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveUnary({id:"anatomy.original-holding-surface",weight:1,input:words,out:holdingNoun,requires:[is(slot(words,"holding"),true)],assign:{},selectedInputs:"left",realize:(_f,x)=>x.value}),
   noun(words,"anatomy.original-noun"),noun(short,"anatomy.abbreviated-noun"),
   ...nominalForm(bare,originalNP,""),...nominalForm(derivedNoun,coreNoun,"spatial-"),
   deriveUnary({id:"anatomy.select-lexical-noun-phrase",input:originalNP,out:coreNoun,assign:{...copy(fromLeft),interiorSiteIdentity:fromLeft("interiorSiteIdentity"),interiorHint:fromLeft("interiorHint"),spatialOpen:fromLeft("spatialOpen"),origin:fromLeft("origin")},selectedInputs:"left",realize:(_f,n)=>n.value}),
   // This is a finite, real start of the same Site constituent used by the
   // complete grammar, even if further spatial qualifications follow. It
   // contains neither a guessed 'in' nor a recursive all-Site prepass.
   deriveBinary({id:"anatomy.original-locative-onset",left:op,right:originalNP,out:originalSiteOnset,
    leftRequires:[isOneOf(slot(op,"use"),"interior","exterior")],assign:{},selectedInputs:"none",realize:()=>undefined}),
   deriveUnary({id:"anatomy.unrestricted-nominal",input:coreNoun,out:nominal,assign:{...copy(fromLeft),interiorSiteIdentity:fromLeft("interiorSiteIdentity"),interiorHint:fromLeft("interiorHint"),spatialOpen:fromLeft("spatialOpen"),origin:fromLeft("origin")},selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveBinary({id:"anatomy.focus-nominal",left:coreNoun,right:siteFocus,out:nominal,rightRequires:[is(slot(siteFocus,"site"),true)],
    assign:{...copy(fromLeft),siteIdentity:literal(null),interiorSiteIdentity:literal(null),interiorHint:fromLeft("interiorHint"),spatialOpen:fromLeft("spatialOpen"),origin:fromLeft("origin")},selectedInputs:"both",realize:(_f,n,r)=>focusedSite(n.value,r.value)}),
   deriveBinary({id:"anatomy.fronted-focus-nominal",left:siteFocusLead,right:coreNoun,out:nominal,
    assign:{...copy(fromRight),siteIdentity:literal(null),interiorSiteIdentity:literal(null),interiorHint:fromRight("interiorHint"),spatialOpen:fromRight("spatialOpen"),origin:fromRight("origin")},selectedInputs:"both",realize:(_f,r,n)=>focusedSite(n.value,r.value)}),
   // The adjective restricts the anatomical N, inside the article. A true
   // focus particle outside the determined NP is a different constituent.
   ...attributeModifier("attribute",siteAttributeLead,siteAttributeTail),
   ...nominalForm(qualified,coreNoun,"qualified-"),
   deriveBinary({id:"anatomy.restrict-nominal",left:coreNoun,right:relativeClause,out:nominal,assign:{...copy(fromLeft),siteIdentity:literal(null),interiorSiteIdentity:literal(null),interiorHint:fromLeft("interiorHint"),targetCountEligible:literal(false),spatialOpen:literal(false),origin:fromLeft("origin")},selectedInputs:"both",realize:(_f,n,r)=>restricted(n.value,r.value)}),
   deriveUnary({id:"anatomy.ungoverned-argument",input:nominal,out:anatomicalPhrase,assign:{...copy(fromLeft),compartment:literal(null)},selectedInputs:"left",realize:(_f,n)=>n.value}),

 ]};
}
