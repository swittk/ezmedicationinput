/** Lexical product qualifiers agree with the particular registered Activity
 * head they modify; "oral" is not by itself a product direction or a Route. */
import {BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N,PRODUCT_PURPOSE_MODIFIERS} from "../../../hpsg/lexical-classes";
import {lexInput as words} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {literalSpelling} from "../../lexical-spelling";
import {boundedPort,declaredLexical,lexicalVocabulary,lexRead,oneOf,tokenText} from "../../bounded";
import type {Source,LocalNominal} from "../action/terms";
import {productAttributeWording,attributedActivityLabels} from "../../../locale-realization";
export type ProductHead={head:string|null};
export const productHead={head:oneOf(...PRODUCT_PURPOSE_MODIFIERS.keys(),null)};
export interface Attribute {source:Source;lemma:string}
type Row={words:string[];surface:string;head:string;lemma:string;side:"before"|"after"};
const rows:Row[]=[];
for(const [head,attributes] of PRODUCT_PURPOSE_MODIFIERS)for(const lemma of attributes){
 for(const [side,surface] of productAttributeWording(lemma)){
  const tokens=words(surface).map(t=>t.lower);if(tokens.length)rows.push({words:tokens,surface,head,lemma,side});
 }
}
const t=lexicalVocabulary<Row,Token>(rows,r=>r.words,tokenText<Token>("lower"));
type Facet=ProductHead&{side:"before"|"after"};
export const productAttribute=boundedPort<Facet,Attribute>("nominal.product-attribute",{...productHead,side:oneOf("before","after")},
 declaredLexical<typeof t,Facet,Source,Attribute>(t,{head:lexRead("row","head"),side:lexRead("row","side")},{realize:({source,match})=>({source,lemma:match.row.lemma})},
  {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true})}));
export function described(n:LocalNominal,a:Attribute,focus=false):LocalNominal{
 const h=n.source,s=a.source,start=Math.min(h.range.start,s.range.start),end=Math.max(h.range.end,s.range.end),range={start,end},text=h.input.slice(start,end);
 const first=h.range.start===start?h.first:s.first,last=h.range.end===end?h.last:s.last;
 const labels=attributedActivityLabels(n.argument.i18n,a.lemma,focus?BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N[a.lemma]??{}:undefined);if(h.sourceLocale)labels[h.sourceLocale]=text;
 return {...n,source:{...h,first,last,range,text},argument:{...n.argument,span:range,text,normalized:labels.en??text,i18n:labels,
  components:[...n.argument.components??[{role:"head" as const,text:n.argument.text,coding:n.argument.coding}],{role:"qualifier",text:s.text}]}};
}
