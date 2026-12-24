import {boundedPort,lexicalVocabulary,declaredLexical,tokenText,lexRead} from "../../bounded";
import {BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N,BODY_SITE_POSTPOSITIVE_MODIFIERS,BODY_SITE_ATTRIBUTIVE_MODIFIERS} from "../../../hpsg/lexical-classes";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {argumentPresentation,type PresentationArgument} from "../../../hpsg/argument-presentation";
import type {NominalSiteWording} from "../../../body-site-nominal-wording";
import type {Token} from "../../../parser-state";
import type {LocalNominal,Source} from "../action/terms";
const rows:{words:string[];lemma:string}[]=[];
for(const lemma of BODY_SITE_POSTPOSITIVE_MODIFIERS){
 const aliases=BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N[lemma]??{};
 for(const surface of [lemma,...Object.keys(aliases).map(k=>aliases[k])]){
  const words=lexVocabulary(surface).map(t=>t.lower);if(words.length)rows.push({lemma,words});
 }
}
const table=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
export interface Focus{source:Source;lemma:string}
const pre=lexicalVocabulary<typeof rows[number],Token>([...BODY_SITE_POSTPOSITIVE_MODIFIERS].filter(m=>BODY_SITE_ATTRIBUTIVE_MODIFIERS.has(m)).map(lemma=>({lemma,words:[lemma]})),r=>r.words,tokenText<Token>("canonical","lower"));
const mark=(id:string,v:typeof table)=>boundedPort<{},Focus>(id,{},declaredLexical<typeof table,{},Source,Focus>(v,{},
 {realize:({source,match})=>({source,lemma:match.row.lemma})},{source:"occurrence",preference:lexRead("row","lemma")}));
export const siteFocus=mark("anatomy.postpositive-focus",table),siteFocusLead=mark("anatomy.preposed-focus",pre);
/** Restricts the already selected noun; cannot become a second Site, a dose,
 * or an independent time restriction. Keep the exact native target coding. */
export function focusedSite(n:LocalNominal,f:Focus):LocalNominal{
 const before=f.source.range.end<=n.source.range.start,first=before?f.source:n.source,last=before?n.source:f.source;
 const s=n.site!,range={start:first.range.start,end:last.range.end},text=n.source.input.slice(range.start,range.end),
  source={...n.source,range,text,first:first.first,last:last.last},head=s.i18n??{en:s.text??n.argument.normalized??n.argument.text},
  base=head.en??s.text??n.argument.normalized??n.argument.text,canonical=base+" "+f.lemma,
  wording:NominalSiteWording={canonical,source:canonical,includeHeadLabels:true,focus:{head,canonical:base,modifiers:[f.lemma],preserveOrder:false}};
 const arg:PresentationArgument={...n.argument,text,span:range,normalized:canonical,[argumentPresentation]:{kind:"nominal-site",wording}};
 return {...n,source,argument:arg,site:{...s,text:canonical,range,nominalWording:wording}};
}
