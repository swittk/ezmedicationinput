import {boundedPort,deriveBinary,deriveUnary,fromRight,fromLeft,literal,mappedLexical,slot,lexicalVocabulary,tokenText} from "../../bounded";
import {DEFAULT_BODY_SITE_SNOMED,normalizeBodySiteKey} from "../../../maps";
import {registeredBodySiteSurfaces,resolveBodySiteLexemeMeaning} from "../../../body-site-grammar";
import {listAdviceRelationDefinitions,resolveActionRelationSurfaceCandidates} from "../../../relation-terminology";
import {lexInput} from "../../../lexer/lex";
import {INSTRUCTION_NOMINAL_ARTICLES} from "../../../hpsg/lexical-classes";
import {BODY_SITE_SOURCE_LEAD_PREFIXES} from "../../../body-site-context-terminology";
import type {Token} from "../../../parser-state";
import {AdviceRelation,type ParseOptions,type RouteCode} from "../../../types";
import {is} from "../../kernel";
import type {CompositionSourceContext as C} from "../../source-context";
import {registeredRoute,flag} from "../action/certified-ports";
import type {Source,LocalNominal} from "../action/terms";
import {anatomicalReading} from "./nominal";
import {compartmentRoute} from "./compartment";
import {anatomicalRoute} from "./recipient";

export type SiteFacet={readonly hint:RouteCode|null;readonly compartment:RouteCode|null;readonly anchored:boolean};
const layout={hint:registeredRoute,compartment:registeredRoute,anchored:flag};
const bare=boundedPort<SiteFacet,LocalNominal>("anatomy.noun",layout);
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
const det=boundedPort<{},Source>("anatomy.determiner",{},mappedLexical(detTable,(_m,_ctx:C,source:Source)=>({facet:{},value:source})));
const locations:{words:string[];relation:AdviceRelation}[]=[],seen=new Set<string>();
for(const d of listAdviceRelationDefinitions())if(d.semanticClass==="locative"){
 const add=(surface:string)=>{
  if(resolveActionRelationSurfaceCandidates(surface).indexOf(d.relation)<0)return;
  const words=lexInput(surface).map(t=>t.lower),key=JSON.stringify([d.relation,words]);if(!words.length||seen.has(key))return;
  seen.add(key);locations.push({words,relation:d.relation});
 };
 for(const s of d.actionSurfaces)add(s);
 for(const lang in d.localeLexemes)for(const x of d.localeLexemes[lang]??[])if(!x.onlyBefore?.length)add(x.surface);
}
const locTable=lexicalVocabulary<typeof locations[number],Token>(locations,r=>r.words,tokenText<Token>("lower"));
const loc=boundedPort<{interior:boolean}, {source:Source;relation:AdviceRelation}>("anatomy.locative",{interior:flag},
 mappedLexical(locTable,(m,_ctx:C,source:Source)=>({facet:{interior:m.row.relation===AdviceRelation.In||m.row.relation===AdviceRelation.Into},value:{source,relation:m.row.relation},preference:m.row.relation})));
export function siteSourceFamily(options?:ParseOptions){
 const map=options?.siteCodeMap,values=new Set(registeredBodySiteSurfaces(DEFAULT_BODY_SITE_SNOMED));
 if(map)for(const n of registeredBodySiteSurfaces(map))values.add(n);
 const rows:{surface:string;words:string[];meaning:NonNullable<ReturnType<typeof resolveBodySiteLexemeMeaning>>}[]=[];
 for(const surface of values){
  if(!surface)continue;
  const meaning=resolveBodySiteLexemeMeaning(surface,map,undefined,true);if(!meaning?.definition)continue;
  const words=lexInput(surface).map(t=>t.lower);if(words.length)rows.push({surface,words,meaning});
 }
 const table=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
 const site=boundedPort<SiteFacet,LocalNominal>("anatomy.original",layout,mappedLexical(table,(m,_ctx:C,source:Source)=>{
   const v=m.row.meaning,value=anatomicalReading(v,v.definition!,source),hint=anatomicalRoute(value.site!)??null;
   return {facet:{hint,compartment:compartmentRoute(value.site!.coding)??null,anchored:hint!==null},value,preference:m.row.surface};
 },{accept:(m,local)=>normalizeBodySiteKey(local.text)===m.row.surface}));
 return {lexicalPorts:[site,det,loc],phraseRules:[
   deriveUnary({id:"anatomy.original-noun",input:site,out:bare,assign:copy(fromLeft),selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveUnary({id:"anatomy.bare-noun-phrase",input:bare,out:nominal,assign:copy(fromLeft),selectedInputs:"left",realize:(_f,n)=>n.value}),
   deriveBinary({id:"anatomy.determined-noun-phrase",left:det,right:bare,out:nominal,assign:copy(fromRight),selectedInputs:"both",realize:(_f,d,n)=>prefix(d.value,n.value)}),
   deriveUnary({id:"anatomy.ungoverned-argument",input:nominal,out:anatomicalPhrase,assign:{...copy(fromLeft),compartment:literal(null)},selectedInputs:"left",realize:(_f,n)=>n.value}),
   ...([false,true] as const).map(interior=>deriveBinary({id:"anatomy.locative-government/"+(interior?"interior":"exterior"),left:loc,right:nominal,out:anatomicalPhrase,
    leftRequires:[is(slot(loc,"interior"),interior)],assign:{hint:fromRight("hint"),compartment:interior?fromRight("compartment"):literal(null),anchored:literal(true)},selectedInputs:"both",realize:(_f,g,n)=>prefix(g.value.source,n.value,g.value.relation)}))

 ]};
}
