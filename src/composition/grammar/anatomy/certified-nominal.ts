import {relativeClause,relativeGrammar,restricted} from "./relative";
import {boundedPort,deriveBinary,deriveUnary,fromRight,fromLeft,literal,declaredLexical,lexRead,slot,lexicalVocabulary,tokenText} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {DEFAULT_BODY_SITE_SNOMED} from "../../../maps";
import {registeredBodySiteSurfaces,resolveBodySiteLexemeMeaning,routeHintFromAnatomy} from "../../../body-site-grammar";
import {listAdviceRelationDefinitions,resolveActionRelationSurfaceCandidates} from "../../../relation-terminology";
import {lexInput} from "../../../lexer/lex";
import {INSTRUCTION_NOMINAL_ARTICLES} from "../../../hpsg/lexical-classes";
import {BODY_SITE_SOURCE_LEAD_PREFIXES} from "../../../body-site-context-terminology";
import type {Token} from "../../../parser-state";
import {AdviceRelation,type ParseOptions,type RouteCode} from "../../../types";
import {is} from "../../kernel";
import {registeredRoute,flag} from "../action/certified-ports";
import type {Source,LocalNominal} from "../action/terms";
import {anatomicalReading} from "./nominal";
import {compartmentRoute} from "./compartment";
import {anatomicalRoute} from "./recipient";

export type SiteFacet={readonly hint:RouteCode|null;readonly compartment:RouteCode|null;readonly anchored:boolean};
const layout={hint:registeredRoute,compartment:registeredRoute,anchored:flag};
const bare=boundedPort<SiteFacet,LocalNominal>("anatomy.noun",layout);
const coreNoun=boundedPort<SiteFacet,LocalNominal>("anatomy.core-noun-phrase",layout);
const nominal=boundedPort<SiteFacet,LocalNominal>("anatomy.noun-phrase",layout);
export const anatomicalPhrase=boundedPort<SiteFacet,LocalNominal>("anatomy.argument",layout);
const copy=(f:typeof fromLeft)=>({hint:f("hint"),compartment:f("compartment"),anchored:f("anchored")});
function prefix(s:Source,n:LocalNominal,relation?:AdviceRelation){
 const tail=n.source,range={start:s.range.start,end:tail.range.end};
 return {...n,source:{...tail,first:s.first,range,text:s.input.slice(range.start,range.end)},
  ...(relation?{governor:s,argument:{...n.argument,relation}}:{})};
}
const markers=new Set([...INSTRUCTION_NOMINAL_ARTICLES,...BODY_SITE_SOURCE_LEAD_PREFIXES]);
const detTable=lexicalVocabulary<{words:string[]},Token>([...markers].map(surface=>({words:lexInput(surface).map(t=>t.lower)})).filter(x=>x.words.length),r=>r.words,tokenText<Token>("lower"));
const det=boundedPort<{},Source>("anatomy.determiner",{},declaredLexical(detTable,{},lexRead("source"),{source:"occurrence"}));
const locations:{words:string[];relation:AdviceRelation;interior:boolean}[]=[],seen=new Set<string>();
for(const d of listAdviceRelationDefinitions())if(d.semanticClass==="locative"){
 const add=(surface:string)=>{
  if(resolveActionRelationSurfaceCandidates(surface).indexOf(d.relation)<0)return;
  const words=lexInput(surface).map(t=>t.lower),key=JSON.stringify([d.relation,words]);if(!words.length||seen.has(key))return;
  seen.add(key);locations.push({words,relation:d.relation,interior:d.relation===AdviceRelation.In||d.relation===AdviceRelation.Into});
 };
 for(const s of d.actionSurfaces)add(s);
 for(const lang in d.localeLexemes)for(const x of d.localeLexemes[lang]??[])if(!x.onlyBefore?.length)add(x.surface);
}
const locTable=lexicalVocabulary<typeof locations[number],Token>(locations,r=>r.words,tokenText<Token>("lower"));
const loc=boundedPort<{interior:boolean}, {source:Source;relation:AdviceRelation}>("anatomy.locative",{interior:flag},
 declaredLexical<typeof locTable,{interior:boolean},Source,{source:Source;relation:AdviceRelation}>(locTable,{interior:lexRead("row","interior")},{realize:({match,source})=>({source,relation:match.row.relation})},{source:"occurrence",preference:lexRead("row","relation")}));
export function siteSourceFamily(options?:ParseOptions){
 const map=options?.siteCodeMap,values=new Set(registeredBodySiteSurfaces(DEFAULT_BODY_SITE_SNOMED));
 if(map)for(const n of registeredBodySiteSurfaces(map))values.add(n);
 const rows:{surface:string;words:string[];facet:SiteFacet;meaning:NonNullable<ReturnType<typeof resolveBodySiteLexemeMeaning>>}[]=[];
 for(const surface of values){
  if(!surface)continue;
  const meaning=resolveBodySiteLexemeMeaning(surface,map,undefined,true);if(!meaning?.definition)continue;
  const words=lexInput(surface).map(t=>t.lower);if(!words.length)continue;
  const hint=anatomicalRoute({routeHint:routeHintFromAnatomy(meaning.definition,meaning.resolutionCanonical),spatialRelation:meaning.spatialRelation})??null;
  rows.push({surface,words,meaning,facet:{hint,compartment:compartmentRoute(meaning.coding)??null,anchored:hint!==null}});
 }
 const table=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
 const site=boundedPort<SiteFacet,LocalNominal>("anatomy.original",layout,
  declaredLexical<typeof table,SiteFacet,Source,LocalNominal>(table,{hint:lexRead("row","facet","hint"),compartment:lexRead("row","facet","compartment"),anchored:lexRead("row","facet","anchored")},
   {realize:({match,source})=>anatomicalReading(match.row.meaning,match.row.meaning.definition!,source)},
   {source:"occurrence",preference:lexRead("row","surface"),spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
 return {lexicalPorts:[site,det,loc,...relativeGrammar.lexicalPorts],phraseRules:[...relativeGrammar.phraseRules,
   deriveUnary({id:"anatomy.original-noun",input:site,out:bare,assign:copy(fromLeft),selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveUnary({id:"anatomy.bare-noun-phrase",input:bare,out:coreNoun,assign:copy(fromLeft),selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveBinary({id:"anatomy.determined-noun-phrase",left:det,right:bare,out:coreNoun,assign:copy(fromRight),selectedInputs:"both",realize:(_f,d,n)=>prefix(d.value,n.value)}),
   deriveUnary({id:"anatomy.unrestricted-nominal",input:coreNoun,out:nominal,assign:copy(fromLeft),selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveBinary({id:"anatomy.restrict-nominal",left:coreNoun,right:relativeClause,out:nominal,assign:copy(fromLeft),selectedInputs:"both",realize:(_f,n,r)=>restricted(n.value,r.value)}),
   deriveUnary({id:"anatomy.ungoverned-argument",input:nominal,out:anatomicalPhrase,assign:{...copy(fromLeft),compartment:literal(null)},selectedInputs:"left",realize:(_f,n)=>n.value}),
   ...([false,true] as const).map(interior=>deriveBinary({id:"anatomy.locative-government/"+(interior?"interior":"exterior"),left:loc,right:nominal,out:anatomicalPhrase,
    leftRequires:[is(slot(loc,"interior"),interior)],assign:{hint:fromRight("hint"),compartment:interior?fromRight("compartment"):literal(null),anchored:literal(true)},selectedInputs:"both",realize:(_f,g,n)=>prefix(g.value.source,n.value,g.value.relation)}))

 ]};
}
