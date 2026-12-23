import {isOneOf} from "../../kernel";
import {spatialFamily,origin,type SiteOrigin} from "./geometry";
import {relativeClause,relativeGrammar,restricted} from "./relative";
import {boundedPort,deriveBinary,deriveUnary,fromRight,fromLeft,literal,declaredLexical,lexRead,slot,oneOf,lexicalVocabulary,tokenText} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {DEFAULT_BODY_SITE_SNOMED,DEFAULT_UNIT_BY_ROUTE} from "../../../maps";
import {registeredBodySiteSurfaces,resolveBodySiteLexemeMeaning,routeHintFromAnatomy} from "../../../body-site-grammar";
import {lexInput} from "../../../lexer/lex";
import {INSTRUCTION_NOMINAL_ARTICLES} from "../../../hpsg/lexical-classes";
import {BODY_SITE_SOURCE_LEAD_PREFIXES} from "../../../body-site-context-terminology";
import type {Token} from "../../../parser-state";
import {type ParseOptions,type RouteCode} from "../../../types";
import {registeredRoute,flag} from "../action/certified-ports";
import type {Source,LocalNominal} from "../action/terms";
import {anatomicalReading,distributes} from "./nominal";
import {compartmentRoute} from "./compartment";
import {anatomicalRoute} from "./recipient";

export type SiteFacet={readonly hint:RouteCode|null;readonly compartment:RouteCode|null;readonly anchored:boolean};
const layout={hint:registeredRoute,compartment:registeredRoute,anchored:flag};
type OriginFacet=SiteFacet&{origin:SiteOrigin;spatialOpen:boolean};
const originLayout={...layout,origin,spatialOpen:flag};
const targetUnits=[...new Set((Object.keys(DEFAULT_UNIT_BY_ROUTE) as RouteCode[]).map(k=>DEFAULT_UNIT_BY_ROUTE[k]!))],unit=oneOf(...targetUnits),maybeUnit=oneOf(null,...targetUnits);
type LexicalSite=OriginFacet&{distributiveUnit:string|null};
export interface DistributiveNoun {readonly nominal:LocalNominal;readonly unit:string;readonly route:RouteCode}
export const distributiveSite=boundedPort<{unit:string},DistributiveNoun>("anatomy.distributive-receiver",{unit});
const bare=boundedPort<OriginFacet,LocalNominal>("anatomy.noun",originLayout);
const coreNoun=boundedPort<OriginFacet,LocalNominal>("anatomy.core-noun-phrase",originLayout);
const nominal=boundedPort<OriginFacet,LocalNominal>("anatomy.noun-phrase",originLayout);
export const anatomicalPhrase=boundedPort<SiteFacet,LocalNominal>("anatomy.argument",layout);
const geometry=spatialFamily(coreNoun,bare,nominal,anatomicalPhrase);
const copy=(f:typeof fromLeft)=>({hint:f("hint"),compartment:f("compartment"),anchored:f("anchored")});
function determined(s:Source,n:LocalNominal){
 const tail=n.source,range={start:s.range.start,end:tail.range.end};
 return {...n,source:{...tail,first:s.first,range,text:s.input.slice(range.start,range.end)}};
}
const markers=new Set([...INSTRUCTION_NOMINAL_ARTICLES,...BODY_SITE_SOURCE_LEAD_PREFIXES]);
const detTable=lexicalVocabulary<{words:string[]},Token>([...markers].map(surface=>({words:lexInput(surface).map(t=>t.lower)})).filter(x=>x.words.length),r=>r.words,tokenText<Token>("lower"));
const det=boundedPort<{},Source>("anatomy.determiner",{},declaredLexical(detTable,{},lexRead("source"),{source:"occurrence"}));
export function siteSourceFamily(options?:ParseOptions){
 const map=options?.siteCodeMap,values=new Set(registeredBodySiteSurfaces(DEFAULT_BODY_SITE_SNOMED));
 if(map)for(const n of registeredBodySiteSurfaces(map))values.add(n);
 const rows:{surface:string;words:string[];facet:LexicalSite;meaning:NonNullable<ReturnType<typeof resolveBodySiteLexemeMeaning>>}[]=[];
 for(const surface of values){
  if(!surface)continue;
  const meaning=resolveBodySiteLexemeMeaning(surface,map,undefined,true);if(!meaning?.definition)continue;
  const words=lexInput(surface).map(t=>t.lower);if(!words.length)continue;
  const hint=anatomicalRoute({routeHint:routeHintFromAnatomy(meaning.definition,meaning.resolutionCanonical),spatialRelation:meaning.spatialRelation})??null;
  const distributiveUnit=hint&&distributes(meaning.definition,surface)?DEFAULT_UNIT_BY_ROUTE[hint]??null:null;
  rows.push({surface,words,meaning,facet:{distributiveUnit,hint,compartment:compartmentRoute(meaning.coding)??null,anchored:hint!==null,spatialOpen:!meaning.spatialRelation,origin:meaning.definition.treatmentLocus?meaning.coding?.code?"coded-locus":"locus":meaning.coding?.code?"coded":"registered"}});
 }
 const table=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
 const site=boundedPort<LexicalSite,LocalNominal>("anatomy.original",{...originLayout,distributiveUnit:maybeUnit},
  declaredLexical<typeof table,LexicalSite,Source,LocalNominal>(table,{distributiveUnit:lexRead("row","facet","distributiveUnit"),spatialOpen:lexRead("row","facet","spatialOpen"),origin:lexRead("row","facet","origin"),hint:lexRead("row","facet","hint"),compartment:lexRead("row","facet","compartment"),anchored:lexRead("row","facet","anchored")},
   {realize:({match,source})=>anatomicalReading(match.row.meaning,match.row.meaning.definition!,source)},
   {source:"occurrence",preference:lexRead("row","surface"),spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
 return {lexicalPorts:[site,det,...relativeGrammar.lexicalPorts,...geometry.lexicalPorts],phraseRules:[...relativeGrammar.phraseRules,...geometry.phraseRules,
   deriveUnary({id:"anatomy.classified-target-license",input:site,out:distributiveSite,requires:[isOneOf(slot(site,"distributiveUnit"),...targetUnits)],
    assign:{unit:fromLeft("distributiveUnit")},selectedInputs:"left",realize:(f,n)=>({nominal:n.value,unit:f.unit,route:n.value.site!.routeHint!})}),
   deriveUnary({id:"anatomy.original-noun",input:site,out:bare,assign:{...copy(fromLeft),spatialOpen:fromLeft("spatialOpen"),origin:fromLeft("origin")},selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveUnary({id:"anatomy.bare-noun-phrase",input:bare,out:coreNoun,assign:{...copy(fromLeft),spatialOpen:fromLeft("spatialOpen"),origin:fromLeft("origin")},selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveBinary({id:"anatomy.determined-noun-phrase",left:det,right:bare,out:coreNoun,assign:{...copy(fromRight),spatialOpen:fromRight("spatialOpen"),origin:fromRight("origin")},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
   deriveUnary({id:"anatomy.unrestricted-nominal",input:coreNoun,out:nominal,assign:{...copy(fromLeft),spatialOpen:fromLeft("spatialOpen"),origin:fromLeft("origin")},selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveBinary({id:"anatomy.restrict-nominal",left:coreNoun,right:relativeClause,out:nominal,assign:{...copy(fromLeft),spatialOpen:literal(false),origin:fromLeft("origin")},selectedInputs:"both",realize:(_f,n,r)=>restricted(n.value,r.value)}),
   deriveUnary({id:"anatomy.ungoverned-argument",input:nominal,out:anatomicalPhrase,assign:{...copy(fromLeft),compartment:literal(null)},selectedInputs:"left",realize:(_f,n)=>n.value}),

 ]};
}
