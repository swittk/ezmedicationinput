import {lexicalVocabulary,tokenText} from "../../bounded";
import {DEFAULT_ROUTE_SYNONYMS,ROUTE_TEXT} from "../../../maps";
import {ROUTE_TERMS} from "../../../locales/route-terms";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {LexToken} from "../../../lexer/token-types";
import type {ParseOptions,RouteCode} from "../../../types";
type Entry={readonly words:readonly string[];readonly code:RouteCode;readonly text:string};
const stock:{surface:string;code:RouteCode;text:string;single:boolean}[]=[];
for(const surface in DEFAULT_ROUTE_SYNONYMS){
 const r=DEFAULT_ROUTE_SYNONYMS[surface];stock.push({surface,code:r.code,text:r.text,single:false});
}
for(const locale of Object.keys(ROUTE_TERMS) as (keyof typeof ROUTE_TERMS)[]){
 const terms=ROUTE_TERMS[locale];for(const code of Object.keys(terms) as RouteCode[]){
  for(const surface of [terms[code]?.routePhrase,terms[code]?.explicitRoutePhrase])if(surface)stock.push({surface,code,text:ROUTE_TEXT[code],single:!DEFAULT_ROUTE_SYNONYMS[surface]});
 }
}
/** An original spelling offered as a Route phrase is a terminal. Install
 * the actual caller's terminology once; never consult a dictionary from an
 * active or deferred handler or synthesize a Route from a preposition. */
export function routeVocabulary(map?:ParseOptions["routeMap"]){
 const rows:Entry[]=[],seen=new Set<string>();
 const add=(surface:string,code:RouteCode,text:string,single:boolean)=>{
  const words=lexVocabulary(surface).map(t=>t.lower);if(!words.length||words.length===1&&!single)return;
  const key=JSON.stringify([code,...words]);if(!seen.has(key)){seen.add(key);rows.push({words,code,text});}
 };
 const configured=new Map<string,RouteCode>();if(map)for(const name of Object.keys(map))configured.set(name.toLowerCase(),map[name]);
 for(const {surface,code,text,single} of stock){
  const replacement=configured.get(surface.toLowerCase());
  add(surface,replacement??code,replacement!==undefined&&replacement!==code?ROUTE_TEXT[replacement]:text,single);
 }
 if(map)for(const name of Object.keys(map))add(name,map[name],ROUTE_TEXT[map[name]],false);
 return lexicalVocabulary<Entry,LexToken>(rows,r=>r.words,tokenText<LexToken>("lower"));
}
