import {anatomicalLookup} from "./nominal";
import {normalizeBodySiteKey} from "../../../maps";
import {boundedPort,deriveBinary,deriveUnary,fromLeft,fromRight,literal,oneOf,slot} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import {spatialNominalLabels} from "../../../selected-argument-wording";
import {op,usage,type Operator,type LocationUse} from "./locations";
import {argumentPresentation,type PresentationArgument} from "../../../hpsg/argument-presentation";
import {AdviceArgumentRole,type BodySiteSpatialRelation,type BodySiteCode} from "../../../types";
import type {Source,LocalNominal} from "../action/terms";
import type {SiteFacet} from "./certified-nominal";
import {flag,registeredRoute,siteIdentity} from "../action/certified-ports";
export type SiteOrigin="shorthand"|"registered"|"coded"|"locus"|"coded-locus";
export const origin=oneOf("shorthand","registered","coded","locus","coded-locus");
type Noun=SiteFacet&{interiorSiteIdentity:string|null;interiorHint:SiteFacet["hint"];origin:SiteOrigin;spatialOpen:boolean};

function extent(a:Source,b:Source,kind:string):Source{const range={start:a.range.start,end:b.range.end};return {first:a.first,last:b.last,input:a.input,sourceLocale:a.sourceLocale??b.sourceLocale,provider:kind,range,text:a.input.slice(range.start,range.end)};}
export interface Location {readonly source:Source;readonly target:LocalNominal;readonly operator:Operator;readonly relation:BodySiteSpatialRelation}
function landmark(op:Operator,n:LocalNominal):Location{
 const src=extent(op.source,n.source,"spatial-relation"),site=n.site!,c=site.coding;
 const targetCoding:BodySiteCode|undefined=c?.code?{...c,code:c.code,i18n:c.i18n??site.i18n}:undefined;
 return {source:src,target:n,operator:op,relation:{relationText:op.spatial?.canonical??op.governor!,relationCoding:op.spatial?.coding,
  targetText:site.text??n.argument.text,targetCoding,sourceText:src.text}};
}
function placed(l:Location,base?:LocalNominal):LocalNominal{
 const n=l.target,r=l.relation,src=base?extent(base.source,l.source,"located-site"):l.source;
 const target=r.targetText!,role=AdviceArgumentRole.Site;
 const components:PresentationArgument["components"]=base
  ?[{role:"head",text:base.argument.text,coding:base.argument.coding},{role:"qualifier",text:r.relationText,coding:r.relationCoding},{role:"qualifier",text:target,coding:r.targetCoding}]
  :[{role:"head",text:target,coding:r.targetCoding},{role:"qualifier",text:r.relationText,coding:r.relationCoding}];
 const argument:PresentationArgument={...(base?.argument??{role}),text:src.text,span:src.range,normalized:src.text,
  components,
  [argumentPresentation]:{kind:"spatial-site",base:base?.argument,relation:r,targetLabels:n.site?.i18n,targetWording:n.site?.nominalWording}};
 // A localized head names the head, not the whole located expression.
 const h=base?.site;
 const request=h?.lookupRequest??anatomicalLookup(src,normalizeBodySiteKey(src.text));
 const lookupRequest={...request,spatialRelation:r,...(h?{headOfSpatialSite:true as const}:{})};
 const site=h?{...h,lookupRequest,i18n:undefined,coding:h.coding?{...h.coding,i18n:h.coding.i18n??h.i18n}:undefined,spatialRelation:r,range:src.range}:{source:"text" as const,lookupRequest,locationOnly:true as const,spatialRelation:r,range:src.range};
 return {source:src,argument,site};
}
export function spatialFamily(core:Port<Noun,LocalNominal>,bare:Port<Noun,LocalNominal>,nominal:Port<Noun,LocalNominal>,clinical:Port<SiteFacet,LocalNominal>,governedAnatomicalSite:Port<SiteFacet&{stative:boolean},LocalNominal>){
 const location=boundedPort<Noun&{use:LocationUse;stative:boolean},Location>("anatomy.locative-phrase",{siteIdentity,interiorSiteIdentity:siteIdentity,interiorHint:registeredRoute,ocularPermit:flag,origin,compartment:registeredRoute,hint:registeredRoute,anchored:flag,targetCountEligible:flag,spatialOpen:flag,use:usage,stative:flag});
 const source=deriveBinary({id:"anatomy.preposition-selects-landmark",left:op,right:nominal,out:location,
  assign:{siteIdentity:fromRight("siteIdentity"),interiorSiteIdentity:fromRight("interiorSiteIdentity"),interiorHint:fromRight("interiorHint"),ocularPermit:fromRight("ocularPermit"),targetCountEligible:fromRight("targetCountEligible"),use:fromLeft("use"),stative:fromLeft("stative"),hint:fromRight("hint"),origin:fromRight("origin"),compartment:fromRight("compartment"),anchored:fromRight("anchored"),spatialOpen:fromRight("spatialOpen")},selectedInputs:"both",realize:(_f,g,t)=>landmark(g.value,t.value)});
 const openHead=is(slot(core,"spatialOpen"),true),openTarget=is(slot(location,"spatialOpen"),true);
 // The original head and the landmark have different owners. The relation
 // closes exactly one location slot and cannot overwrite or recursively
 // invent another location on the same head.
 const site=(id:string,head:"locus"|"coded")=>deriveBinary({id:"anatomy."+id,left:core,right:location,out:bare,
  // Prefer retaining both independently named anatomical terms over the
  // reading where the first word merely restates the administration route.
  weight:2,
  leftRequires:[openHead,head==="locus"?isOneOf(slot(core,"origin"),"locus","coded-locus"):isOneOf(slot(core,"origin"),"coded")],
  rightRequires:head==="coded"?[openTarget,isOneOf(slot(location,"origin"),"coded","coded-locus","shorthand")]:[openTarget],
  assign:{siteIdentity:literal(null),interiorSiteIdentity:literal(null),interiorHint:fromLeft("hint"),ocularPermit:fromLeft("ocularPermit"),targetCountEligible:literal(false),spatialOpen:literal(false),origin:fromLeft("origin"),hint:fromLeft("hint"),compartment:fromLeft("compartment"),anchored:fromLeft("anchored")},selectedInputs:"both",realize:(_f,h,l)=>placed(l.value,h.value)});
 const argument=(use:"interior"|"exterior")=>deriveUnary({id:"anatomy.locative-government/"+use,input:location,out:governedAnatomicalSite,weight:1,
  requires:[is(slot(location,"use"),use)],assign:{stative:fromLeft("stative"),siteIdentity:use==="interior"?fromLeft("interiorSiteIdentity"):fromLeft("siteIdentity"),ocularPermit:fromLeft("ocularPermit"),targetCountEligible:fromLeft("targetCountEligible"),hint:use==="interior"?fromLeft("interiorHint"):fromLeft("hint"),compartment:use==="interior"?fromLeft("compartment"):literal(null),anchored:literal(true)},selectedInputs:"left",
  realize:(f,l)=>{const {target,operator,source}=l.value;
   // If this governor establishes a different route than the bare body
   // surface, its interior relation is a clinical fact, not display glue.
   if(use==="interior"&&f.hint&&f.hint!==target.site?.routeHint){
    const located=placed(l.value),i18n=spatialNominalLabels(l.value.relation,undefined,target.site?.i18n,target.site?.nominalWording);
    return {...located,governor:operator.source,site:{...target.site,...located.site!,nominalWording:undefined,i18n,text:i18n.en??source.text,routeHint:f.hint},argument:{...located.argument,relation:operator.governor}};
   }
   return {...target,source,governor:operator.source,argument:{...target.argument,relation:operator.governor}};}});
 return {lexicalPorts:[op],phraseRules:[source,argument("interior"),argument("exterior"),
  deriveUnary({id:"anatomy.offer-governed-site",input:governedAnatomicalSite,out:clinical,assign:{siteIdentity:fromLeft("siteIdentity"),ocularPermit:fromLeft("ocularPermit"),targetCountEligible:fromLeft("targetCountEligible"),hint:fromLeft("hint"),compartment:fromLeft("compartment"),anchored:fromLeft("anchored")},selectedInputs:"left",realize:(_f,x)=>x.value}),
  deriveUnary({id:"anatomy.standalone-placement",input:location,out:bare,requires:[openTarget,is(slot(location,"use"),"spatial")],assign:{siteIdentity:literal(null),interiorSiteIdentity:literal(null),interiorHint:literal(null),ocularPermit:literal(true),targetCountEligible:literal(false),spatialOpen:literal(false),origin:fromLeft("origin"),hint:literal(null),compartment:literal(null),anchored:literal(true)},selectedInputs:"left",realize:(_f,l)=>placed(l.value)}),
  site("locate-declared-locus","locus"),site("locate-known-anatomy","coded")]};
}
