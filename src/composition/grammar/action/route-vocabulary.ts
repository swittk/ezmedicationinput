import {lexicalVocabulary,tokenText} from "../../bounded";
import {DEFAULT_ROUTE_SYNONYMS,ROUTE_TEXT} from "../../../maps";
import {ROUTE_TERMS} from "../../../locales/route-terms";
import {lexInput} from "../../../lexer/lex";
import type {LexToken} from "../../../lexer/token-types";
import type {RouteCode} from "../../../types";
interface RegisteredRoutePhrase {readonly words:readonly string[];readonly code:RouteCode;readonly text:string}
const rows:RegisteredRoutePhrase[]=[],seen=new Set<string>();
const add=(surface:string,code:RouteCode,text:string,includeSingle:boolean)=>{
  const words=lexInput(surface).map(t=>t.original.toLowerCase());
  if(!words.length||!includeSingle&&words.length===1)return;
  const key=JSON.stringify([code,...words]);if(seen.has(key))return;seen.add(key);
  rows.push({words,code,text});
};
for(const surface in DEFAULT_ROUTE_SYNONYMS){
  const r=DEFAULT_ROUTE_SYNONYMS[surface];add(surface,r.code,r.text,false);
}
for(const k of Object.keys(ROUTE_TERMS) as (keyof typeof ROUTE_TERMS)[]){
  const table=ROUTE_TERMS[k];
  for(const code of Object.keys(table) as RouteCode[]){
    const phrase=table[code]?.routePhrase;
    // No verb/site preposition masquerades as a Route: only the registered
    // complete route wording is a possible independent lexical reading.
    if(phrase)add(phrase,code,ROUTE_TEXT[code],!DEFAULT_ROUTE_SYNONYMS[phrase]);
  }
}
export const routeVocabulary=lexicalVocabulary<RegisteredRoutePhrase,LexToken>(rows,r=>r.words,tokenText<LexToken>("lower"));
