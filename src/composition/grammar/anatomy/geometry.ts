import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,lexRead,lexicalVocabulary,literal,oneOf,slot,tokenText} from "../../bounded";
import {is,isOneOf,requiresComplement,type Port} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import type {Token} from "../../../parser-state";
import {lexInput} from "../../../lexer/lex";
import {listBodySiteRelationDefinitions,resolveActionRelationSurfaceCandidates,relationHasSemanticClass,type BodySiteRelationDefinition} from "../../../relation-terminology";
import {argumentPresentation,type PresentationArgument} from "../../../hpsg/argument-presentation";
import {AdviceArgumentRole,type BodySiteSpatialRelation,type BodySiteCode} from "../../../types";
import type {Source,LocalNominal} from "../action/terms";
import type {SiteFacet} from "./certified-nominal";
import {flag,registeredRoute} from "../action/certified-ports";
export type SiteOrigin="registered"|"coded"|"locus"|"coded-locus";
export const origin=oneOf("registered","coded","locus","coded-locus");
type Noun=SiteFacet&{origin:SiteOrigin;spatialOpen:boolean};

const rows:{words:string[];surface:string;meaning:BodySiteRelationDefinition;inside:boolean;governed:boolean}[]=[],seen=new Set<string>();
for(const d of listBodySiteRelationDefinitions())if(d.locative){
 const spellings=new Set(d.aliases);
 for(const locale of Object.keys(d.realization)){const form=d.realization[locale];if(form?.strategy==="prefix")spellings.add(form.surface);}
 for(const surface of spellings){const words=lexInput(surface).map(t=>t.lower),key=JSON.stringify([words,surface,d.canonical]);if(!words.length||seen.has(key))continue;seen.add(key);
 rows.push({words,surface,meaning:d,inside:d.canonical==="inside",governed:d.canonical==="inside"||resolveActionRelationSurfaceCandidates(surface).some(r=>relationHasSemanticClass(r,"locative"))});}
}
// A standalone interior names the administration's anatomical destination.
 // When it modifies a different locus (skin inside the elbow), the same
 // operator preserves the directed internal relationship between the nouns.
 // Offer all original interior aliases to the existing locative governor.
export const interiorSiteSurfaces=rows.filter(r=>r.inside).map(r=>r.surface);
const table=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
export interface Operator{readonly source:Source;readonly relation:BodySiteRelationDefinition}
type SpatialHead={inside:boolean;governed:boolean};
const op=boundedPort<SpatialHead,Operator>("anatomy.original-spatial-head",{inside:flag,governed:flag},declaredLexical<typeof table,SpatialHead,Source,Operator>(table,
 {inside:lexRead("row","inside"),governed:lexRead("row","governed")},{realize:({match,source})=>({source,relation:match.row.meaning})},{source:"occurrence",preference:lexRead("row","meaning","canonical"),spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
requiresComplement(op);
function extent(a:Source,b:Source,kind:string):Source{const range={start:a.range.start,end:b.range.end};return {first:a.first,last:b.last,input:a.input,provider:kind,range,text:a.input.slice(range.start,range.end)};}
export interface Location {readonly source:Source;readonly target:LocalNominal;readonly relation:BodySiteSpatialRelation}
function landmark(op:Operator,n:LocalNominal):Location{
 const src=extent(op.source,n.source,"spatial-relation"),site=n.site!,c=site.coding;
 const targetCoding:BodySiteCode|undefined=c?.code?{...c,code:c.code}:undefined;
 return {source:src,target:n,relation:{relationText:op.relation.canonical,relationCoding:op.relation.coding,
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
 const site=base?.site?{...base.site,spatialRelation:r,range:src.range}:{source:"text" as const,locationOnly:true as const,spatialRelation:r,range:src.range};
 return {source:src,argument,site};
}
export function spatialFamily(core:Port<Noun,LocalNominal>,bare:Port<Noun,LocalNominal>){
 const landmarkPort=boundedPort<{origin:SiteOrigin;hint:SiteFacet["hint"];compartment:SiteFacet["compartment"];governed:boolean},Location>("anatomy.spatial-phrase",{origin,compartment:registeredRoute,hint:registeredRoute,governed:flag});
 const unlocated=is(slot(core,"spatialOpen"),true);
 const source=([false,true] as const).map(inside=>deriveBinary({id:"anatomy.spatial-complement/"+(inside?"interior":"exterior"),left:op,right:core,out:landmarkPort,
 leftRequires:[isOneOf(slot(op,"inside"),inside)],rightRequires:[unlocated],
 assign:{governed:fromLeft("governed"),hint:inside?fromRight("hint"):literal(null),origin:fromRight("origin"),compartment:inside?fromRight("compartment"):literal(null)},selectedInputs:"both",realize:(_f,g,t)=>landmark(g.value,t.value)}));
 // If a route is homographic with an explicit anatomical head, prefer the
 // reading that also retains that authored head as the governor of its own
 // landmark. Without both original nominals this preference cannot fire.
 const site=(id:string,head:"locus"|"coded")=>deriveBinary({id:"anatomy."+id,left:core,right:landmarkPort,out:bare,weight:1,
  leftRequires:[unlocated,head==="locus"?isOneOf(slot(core,"origin"),"locus","coded-locus"):isOneOf(slot(core,"origin"),"coded")],
  ...(head==="coded"?{rightRequires:[isOneOf(slot(landmarkPort,"origin"),"coded","coded-locus")]}:{}),
  assign:{spatialOpen:literal(false),origin:fromLeft("origin"),hint:fromLeft("hint"),compartment:fromLeft("compartment"),anchored:fromLeft("anchored")},selectedInputs:"both",realize:(_f,h,l)=>placed(l.value,h.value)});
 return {lexicalPorts:[op],phraseRules:[...source,deriveUnary({id:"anatomy.standalone-placement",input:landmarkPort,out:bare,requires:[is(slot(landmarkPort,"governed"),false)],assign:{spatialOpen:literal(false),origin:fromLeft("origin"),hint:fromLeft("hint"),compartment:fromLeft("compartment"),anchored:literal(true)},selectedInputs:"left",realize:(_f,l)=>placed(l.value)}),
  site("locate-declared-locus","locus"),site("locate-known-anatomy","coded")]};
}
